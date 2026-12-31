import {
  cardInDailyStudy,
  composeSession,
  studyAgainWords,
  computeUnlocks, earnedUnlocks,
  compareDecks,
  corpusWordId,
  currentUnit,
  dueDay,
  entryClips,
  isLive,
  learnQueue,
  levelCompletion,
  localDay,
  masteryTier,
  MAX_NEW_WORD_LIMIT,
  parseWordId,
  pathNewWords,
  RETENTION_TARGETS,
  retentionRate,
  streakStatus,
  studyUnits,
  themeEntries,
  openThemeLeft,
  trialFinished,
  unitProgress,
  type AudioClip,
  type Card,
  type CefrLevel,
  type Corpus,
  type CorpusEntry,
  type DayCompleteInput,
  type LevelCompletion,
  type MasteryTier,
  type Mode,
  type PathContext,
  type ReviewState,
  type SessionPlan,
  type Settings,
  type StreakStatus,
  type UnitProgress,
  type WordFlag,
  type WordId,
} from '@wordado/core'
import { allSummaries, provisionalXp, todayCounts, type Learner } from './learner'

/** Everything a study rule reads, captured once per call so every number agrees (roadmap contract). */
export interface StudyContext {
  readonly corpus: Corpus
  readonly learner: Learner
  readonly settings: Settings
  readonly flags: ReadonlyMap<WordId, WordFlag>
  /** The persisted grow-only unlock set. */
  readonly unlocked: ReadonlySet<string>
  /** Words the learner chose to learn, each with the time it was chosen (spec §7.4). */
  readonly toLearn: ReadonlyMap<WordId, number>
  /** The learner's live personal cards by word ID, in serve order; deleted cards are not in it. Absent where there are none. */
  readonly cards?: ReadonlyMap<WordId, Card>
  readonly now: number
  readonly tzOffsetMin: number
}

export function today(ctx: StudyContext): number {
  return localDay(ctx.now, ctx.tzOffsetMin)
}

export function pathContext(ctx: StudyContext): PathContext {
  return {
    units: studyUnits(ctx.corpus, ctx.settings.declaredLevel),
    retired: ctx.corpus.retired,
    notTaught: ctx.corpus.notTaught,
    flags: ctx.flags,
    // A word has review state only after a scheduled review, which is what "introduced" means (spec §7.2).
    introduced: new Set(ctx.learner.states.keys()),
    declaredLevel: ctx.settings.declaredLevel,
    unlocked: ctx.unlocked,
  }
}

/**
 * The words the learner chose to learn that are still to be started, in the order chosen (spec §7.4): the planner's
 * personal source. A word the corpus no longer holds, retired or never taught, is left out; a word set aside stays
 * listed and is simply not served.
 */
export function toLearnWords(ctx: Pick<StudyContext, 'corpus' | 'learner' | 'toLearn'>): WordId[] {
  return learnQueue(ctx.toLearn, ctx.learner.states).filter((wordId) => entryOf(ctx.corpus, wordId) !== null && !ctx.corpus.retired.has(wordId) && !ctx.corpus.notTaught.has(wordId))
}

/**
 * The review states a session can serve: a corpus word the loaded corpus lacks (a device that began on the sample,
 * spec 2026-10-12 §4.6) keeps its state and is never due here, or the home screen would count it for ever and no
 * day could complete. So does a word started before the corpus stopped teaching it (issue #285): its history stays,
 * and it no longer comes up. A word of another kind is the run's to skip.
 */
function servableStates(ctx: Pick<StudyContext, 'corpus' | 'learner'>): ReadonlyMap<WordId, ReviewState> {
  const { states } = ctx.learner
  const held = (wordId: WordId) => parseWordId(wordId).kind !== 'corpus' || (entryOf(ctx.corpus, wordId) !== null && !ctx.corpus.notTaught.has(wordId))
  // The usual case keeps the learner's own map.
  return [...states.keys()].every(held) ? states : new Map([...states].filter(([wordId]) => held(wordId)))
}

/**
 * The live cards in daily study that the learner has not started and has not set aside, in serve order (S1): the
 * planner's personal-card source. A card of a deck not in daily study brings no new card, but keeps its reviews. A card with review state is the schedule's now; a deleted card is not in `ctx.cards`.
 */
export function newCardWords(ctx: Pick<StudyContext, 'cards' | 'learner' | 'flags' | 'settings'>): WordId[] {
  return [...(ctx.cards ?? [])]
    .filter(([wordId, card]) => !ctx.learner.states.has(wordId) && !ctx.flags.has(wordId) && cardInDailyStudy(card, ctx.settings.studyDecks))
    .map(([wordId]) => wordId)
}

/**
 * Distinct personal cards first answered today (S2). The day's count of new words takes in these answers too, so the
 * session subtracts them from it: each word is counted once, in one bucket. Course words are charged to
 * `newWordsDoneToday` (the day's first answers minus today's cards), cards to `personalCardsDoneToday`, and each bucket
 * to its own limit. Read from the review states, which hold what other devices introduced as well.
 */
export function cardsIntroducedToday(ctx: Pick<StudyContext, 'learner'>, day: number): number {
  let count = 0
  for (const [wordId, state] of ctx.learner.states) if (parseWordId(wordId).kind === 'user' && state.introducedDay === day) count += 1
  return count
}

/** The session, from the same inputs the home screen shows (spec §7.4). */
export function sessionPlan(ctx: StudyContext): SessionPlan {
  const day = today(ctx)
  const counts = todayCounts(ctx.learner, day)
  const cardsDone = cardsIntroducedToday(ctx, day)
  // A trial serves no theme collection but its open theme, whatever the settings name: any other would bring in the
  // other levels' units (spec 2026-10-12 §4.4). The open theme chosen is served first; once all started, the unit follows (#290).
  const theme = ctx.corpus.trial === null || ctx.settings.activeTheme === ctx.corpus.trial.openTheme ? ctx.settings.activeTheme : null
  return composeSession({
    now: ctx.now,
    today: day,
    states: servableStates(ctx),
    flags: ctx.flags,
    retention: RETENTION_TARGETS[ctx.settings.retention],
    newWordLimit: ctx.settings.newWordLimit,
    newCardLimit: ctx.settings.newCardLimit,
    reviewCap: ctx.settings.reviewCap,
    reviewsDoneToday: counts.reviewsDone,
    newWordsDoneToday: Math.max(0, counts.newWordsDone - cardsDone),
    personalNew: toLearnWords(ctx),
    personalCardNew: newCardWords(ctx),
    personalCardsDoneToday: cardsDone,
    // A theme lists its words that are never taught too (they are found and shown as known), but serves none of them.
    collectionNew: theme === null ? null : themeEntries(ctx.corpus, theme).filter((e) => e.taught).map((e) => corpusWordId(e.entryId)),
    pathNew: pathNewWords(pathContext(ctx), MAX_NEW_WORD_LIMIT),
    studyAgain: studyAgainWords(ctx.cards?.values() ?? [], ctx.learner.states),
  })
}

/** What `isDayComplete` reads, after the latest answer (spec §8.4). */
export function dayCompleteInput(ctx: StudyContext, plan: SessionPlan): DayCompleteInput {
  const counts = todayCounts(ctx.learner, today(ctx))
  return {
    backlogTotal: plan.backlogTotal,
    reviewCap: ctx.settings.reviewCap,
    reviewsDoneToday: counts.reviewsDone,
    answeredToday: counts.answered,
    dailyGoal: ctx.settings.dailyGoal,
  }
}

/** Unit IDs the current state unlocks beyond the persisted set, in path order (spec §7.2). */
export function newUnlocks(ctx: StudyContext): string[] {
  return computeUnlocks(pathContext(ctx))
}

/** Those of `newUnlocks` that study opened, the ones worth telling the learner about (spec §7.2). */
export function newlyOpened(ctx: StudyContext): string[] {
  return earnedUnlocks(pathContext(ctx))
}

export interface ProgressView {
  /** The home screen's primary figure: today's reviews within the cap (spec §8.3). */
  readonly dueToday: number
  readonly backlogTotal: number
  readonly newWordsPaused: boolean
  /** Live corpus entries by tier; flagged words are neither counted nor mature (spec §7.4). */
  readonly tiers: Readonly<Record<MasteryTier, number>>
  readonly levels: Readonly<Partial<Record<CefrLevel, LevelCompletion>>>
  readonly units: ReadonlyMap<string, UnitProgress>
  readonly retention: number | null
  readonly streak: StreakStatus
  /** XP the server has not confirmed: provisional (spec §8.7). */
  readonly xpProvisional: number
  /** The learner's personal cards, counted apart from `tiers` and `levels`; null in a trial or without an unflagged card. */
  readonly cards: CardsProgress | null
}

export type CardDeckRow =
  | { readonly kind: 'own'; readonly mature: number; readonly total: number }
  | { readonly kind: 'mistakes'; readonly mature: number; readonly total: number }
  | { readonly kind: 'deck'; readonly deck: string; readonly inDailyStudy: boolean; readonly mature: number; readonly total: number }

export interface CardsProgress {
  /** Unflagged live personal cards by tier; never mixed into `ProgressView.tiers`. */
  readonly tiers: Readonly<Record<MasteryTier, number>>
  /** Own cards, Mistake hunt, then imported decks A–Z; a row only with total > 0. */
  readonly decks: readonly CardDeckRow[]
}

/** Null in a trial, or when the learner has no unflagged card. A Mistake hunt row counts every mistake card, own or imported. */
export function cardsProgress(ctx: Pick<StudyContext, 'corpus' | 'learner' | 'flags' | 'settings' | 'cards'>): CardsProgress | null {
  if (ctx.corpus.trial !== null) return null
  const tiers: Record<MasteryTier, number> = { new: 0, learning: 0, young: 0, mature: 0 }
  const own = { mature: 0, total: 0 }
  const mistakes = { mature: 0, total: 0 }
  const byDeck = new Map<string, { mature: number; total: number }>()
  const add = (row: { mature: number; total: number }, mature: boolean) => {
    row.total += 1
    if (mature) row.mature += 1
  }
  let total = 0
  for (const [wordId, card] of ctx.cards ?? []) {
    if (ctx.flags.has(wordId)) continue
    const tier = masteryTier(ctx.learner.states.get(wordId))
    const mature = tier === 'mature'
    tiers[tier] += 1
    total += 1
    if (card.deck === undefined) add(own, mature)
    else {
      let row = byDeck.get(card.deck)
      if (!row) byDeck.set(card.deck, (row = { mature: 0, total: 0 }))
      add(row, mature)
    }
    if (card.content.type === 'error') add(mistakes, mature)
  }
  if (total === 0) return null
  const decks: CardDeckRow[] = []
  if (own.total > 0) decks.push({ kind: 'own', ...own })
  if (mistakes.total > 0) decks.push({ kind: 'mistakes', ...mistakes })
  const named = [...byDeck].sort((a, b) => compareDecks(a[0], b[0]))
  for (const [deck, row] of named) decks.push({ kind: 'deck', deck, inDailyStudy: ctx.settings.studyDecks.includes(deck), ...row })
  return { tiers, decks }
}

export function progressView(ctx: StudyContext, plan: SessionPlan): ProgressView {
  const day = today(ctx)
  const visibility = { retired: ctx.corpus.retired, notTaught: ctx.corpus.notTaught, flags: ctx.flags, declaredLevel: ctx.settings.declaredLevel }
  // A trial shows the one unit it studies, not the other levels' units it cannot (spec 2026-10-12 §4.4), and the words
  // of the theme it opens, which the unit may not hold (#290).
  const shown = studyUnits(ctx.corpus, ctx.settings.declaredLevel)
  const openTheme = ctx.corpus.trial?.openTheme ?? null
  const words =
    ctx.corpus.trial === null
      ? [...ctx.corpus.entries.values()].map((entry) => corpusWordId(entry.entryId))
      : [...new Set([...shown.flatMap((u) => u.wordIds), ...(openTheme === null ? [] : themeEntries(ctx.corpus, openTheme).map((e) => corpusWordId(e.entryId)))])]
  const tiers: Record<MasteryTier, number> = { new: 0, learning: 0, young: 0, mature: 0 }
  for (const wordId of words) {
    if (!isLive(wordId, visibility)) continue
    tiers[masteryTier(ctx.learner.states.get(wordId))] += 1
  }
  const levels: Partial<Record<CefrLevel, LevelCompletion>> = {}
  for (const level of new Set(shown.map((u) => u.level))) {
    levels[level] = levelCompletion(level, shown, ctx.learner.states, visibility)
  }
  const units = new Map(shown.map((u) => [u.unitId, unitProgress(u, ctx.learner.states, visibility)]))
  return {
    dueToday: plan.reviews.length,
    backlogTotal: plan.backlogTotal,
    newWordsPaused: plan.newWordsPaused,
    tiers,
    levels,
    units,
    retention: retentionRate(allSummaries(ctx.learner).values(), day),
    streak: streakStatus(ctx.learner.completeDays, day),
    xpProvisional: provisionalXp(ctx.learner).total,
    cards: cardsProgress(ctx),
  }
}

export function entryOf(corpus: Corpus, wordId: WordId): CorpusEntry | null {
  const { kind, key } = parseWordId(wordId)
  return kind === 'corpus' ? (corpus.entries.get(key) ?? null) : null
}

/**
 * The modes one item can run in right now (spec §7.5, §9.3): listening only
 * with audio on and a clip either cached or fetchable. Matching is a practice
 * game and is never a session mode.
 */
export function availableModes(ctx: StudyContext, wordId: WordId, cachedClips: ReadonlySet<string>, online: boolean): Set<Mode> {
  const modes = new Set<Mode>(['flashcard', 'multiple_choice'])
  const entry = entryOf(ctx.corpus, wordId)
  if (!entry || !ctx.settings.audio) return modes
  const clips = entryClips(ctx.corpus, entry)
  if (clips.length > 0 && (online || clips.some((c) => cachedClips.has(c.clipId)))) modes.add('listening_select')
  return modes
}

/** What the path screen draws (spec §7.2): every unit open to the learner, and where new words come from. */
export interface PathView {
  /** The persisted grow-only set plus what the rules unlock now, so the first unit shows before any answer. */
  readonly unlocked: ReadonlySet<string>
  /** Null once every live word on the path has been introduced. */
  readonly currentUnitId: string | null
  /** A trial whose unit has no word left to start; always false for a course (spec 2026-10-12 §4.4). */
  readonly trialFinished: boolean
  /** The ID of the theme a finished trial opens and the learner has not chosen, with words left to start; else null (#290). */
  readonly trialOpenTheme: string | null
}

export function pathView(ctx: StudyContext): PathView {
  const path = pathContext(ctx)
  const currentUnitId = currentUnit(path)?.unitId ?? null
  const finished = trialFinished(ctx.corpus, currentUnitId, ctx.settings.activeTheme, ctx.learner.states, ctx.flags)
  const openTheme = ctx.corpus.trial?.openTheme ?? null
  return {
    unlocked: new Set([...ctx.unlocked, ...computeUnlocks(path)]),
    currentUnitId,
    trialFinished: finished,
    trialOpenTheme: finished && ctx.settings.activeTheme !== openTheme && openThemeLeft(ctx.corpus, ctx.learner.states, ctx.flags) ? openTheme : null,
  }
}

/** Days of upcoming reviews whose audio is fetched ahead (spec §9.3). Tuning (§15). */
export const AUDIO_PREFETCH_DAYS = 3

/**
 * The clips of the words the learner is about to meet (spec §9.3): today's
 * session, and every unflagged word due within the horizon. Each clip once.
 */
export function upcomingClips(ctx: StudyContext, plan: SessionPlan, horizonDays: number = AUDIO_PREFETCH_DAYS): AudioClip[] {
  const day = today(ctx)
  const retention = RETENTION_TARGETS[ctx.settings.retention]
  const words = new Set<WordId>([...plan.reviews, ...plan.newWords])
  for (const [wordId, state] of ctx.learner.states) {
    if (!ctx.flags.has(wordId) && !ctx.corpus.notTaught.has(wordId) && dueDay(state, retention) <= day + horizonDays) words.add(wordId)
  }
  const clips = new Map<string, AudioClip>()
  for (const wordId of words) {
    const entry = entryOf(ctx.corpus, wordId)
    if (entry) for (const clip of entryClips(ctx.corpus, entry)) clips.set(clip.clipId, clip)
  }
  return [...clips.values()]
}

/** Every clip of the live words of one level: the whole-level download over Wi-Fi (spec §9.3). */
export function levelClips(ctx: StudyContext, level: CefrLevel): AudioClip[] {
  const seen = new Map<string, AudioClip>()
  for (const entry of ctx.corpus.entries.values()) {
    if (entry.level !== level || entry.retired) continue
    for (const clip of entryClips(ctx.corpus, entry)) seen.set(clip.clipId, clip)
  }
  return [...seen.values()]
}
