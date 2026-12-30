import { isDue, retrievability, type ReviewState } from './scheduler'
import type { Card } from './card'
import type { WordFlag } from './types'
import type { WordId } from './wordId'

/** Defaults and bounds for the learner's settings (spec §7.4). Tuning values (§15). */
export const DEFAULT_NEW_WORD_LIMIT = 10
export const MAX_NEW_WORD_LIMIT = 30
export const DEFAULT_NEW_CARD_LIMIT = 5
export const MAX_NEW_CARD_LIMIT = 20
export const DEFAULT_REVIEW_CAP = 100

export interface SessionInput {
  readonly now: number
  /**
   * The learner's local day number: `localDay(now, tzOffsetMin)`. Due-ness is a
   * question about the calendar day (spec §8.4), so the home screen's count and
   * the session it starts are the same call and give the same numbers.
   */
  readonly today: number
  readonly states: ReadonlyMap<WordId, ReviewState>
  readonly flags: ReadonlyMap<WordId, WordFlag>
  /** Desired retention, e.g. RETENTION_TARGETS.standard. */
  readonly retention: number
  readonly newWordLimit: number
  /** New personal cards a day, apart from `newWordLimit`. */
  readonly newCardLimit: number
  readonly reviewCap: number
  /**
   * Distinct words, introduced before today, whose first scheduled
   * (non-practice) review of the day has been answered. Same-day repeats and
   * follow-ups of words introduced today do not count.
   */
  readonly reviewsDoneToday: number
  /** Distinct new words introduced today, card words excluded; charged against `newWordLimit`. */
  readonly newWordsDoneToday: number
  /**
   * New-word sources, each in serve order. The personal source is the words the learner chose to learn
   * (`learnQueue`); Phase 2 adds the personal dictionary's words to it.
   */
  readonly personalNew: readonly WordId[]
  /** The new `u:` card words in daily study, in serve order; they have their own daily limit, `newCardLimit`. */
  readonly personalCardNew: readonly WordId[]
  /** Distinct `u:` card words introduced today; charged against `newCardLimit` only. */
  readonly personalCardsDoneToday: number
  /** Null when no collection is active. */
  readonly collectionNew: readonly WordId[] | null
  readonly pathNew: readonly WordId[]
  /** Words an import brought back: due regardless of the schedule. */
  readonly studyAgain?: ReadonlySet<WordId>
}

export interface SessionPlan {
  /**
   * Due words to review now: today's scheduled reviews, weakest first, within
   * today's cap, followed by words rated Again earlier today that are back.
   */
  readonly reviews: readonly WordId[]
  readonly newWords: readonly WordId[]
  /** Everything scheduled for today, ignoring the cap: the home screen's secondary number. */
  readonly backlogTotal: number
  /** True when the backlog exceeds the cap, so new words wait. */
  readonly newWordsPaused: boolean
}

interface DueWord {
  readonly wordId: WordId
  readonly r: number
}

/** Weakest memory first, with a stable tie-break so every device agrees. */
function weakestFirst(a: DueWord, b: DueWord): number {
  return a.r - b.r || (a.wordId < b.wordId ? -1 : 1)
}

/**
 * The words the learner chose to learn (spec §7.4), in the order chosen: each `word_learn` mark with the time it
 * was made. A mark is spent once its word is started, and is left out; two made at the same instant are ordered
 * by word, so every device agrees.
 */
export function learnQueue(marks: ReadonlyMap<WordId, number>, states: ReadonlyMap<WordId, ReviewState>): WordId[] {
  return [...marks]
    .filter(([wordId]) => !states.has(wordId))
    .sort(([a, atA], [b, atB]) => atA - atB || (a < b ? -1 : a > b ? 1 : 0))
    .map(([wordId]) => wordId)
}

/** Whether an import's marker still makes a word due: it has a review state and has not been answered past the marker. */
export function studyAgainDue(marker: number | null | undefined, state: ReviewState | undefined): boolean {
  return state !== undefined && typeof marker === 'number' && state.reps <= marker
}

/** The cards an import brought back that are still due. */
export function studyAgainWords(cards: Iterable<Card>, states: ReadonlyMap<WordId, ReviewState>): Set<WordId> {
  const out = new Set<WordId>()
  for (const card of cards) if (studyAgainDue(card.studyAgainReps, states.get(card.wordId))) out.add(card.wordId)
  return out
}

export function composeSession(input: SessionInput): SessionPlan {
  // Words rated Again earlier today are a repeat of work already started: the
  // daily cap and the backlog are about words the schedule brought up today.
  const marked: DueWord[] = []
  const scheduled: DueWord[] = []
  const relearning: DueWord[] = []
  for (const [wordId, state] of input.states) {
    if (input.flags.has(wordId)) continue
    const again = input.studyAgain?.has(wordId) ?? false
    if (!again && !isDue(state, input.retention, input.now, input.today)) continue
    const due: DueWord = { wordId, r: retrievability(state, input.now) }
    // `>=`: a device whose clock runs behind another's may see a review from a later local day.
    if (state.lastReviewDay >= input.today) relearning.push(due)
    else if (again) marked.push(due)
    else scheduled.push(due)
  }
  marked.sort(weakestFirst)
  scheduled.sort(weakestFirst)
  relearning.sort(weakestFirst)
  const scheduledAll = [...marked, ...scheduled]

  const capLeft = Math.max(0, input.reviewCap - input.reviewsDoneToday)
  const newWordsPaused = scheduledAll.length > capLeft
  const wordLimit = Math.min(Math.max(input.newWordLimit, 0), MAX_NEW_WORD_LIMIT)
  const cardLimit = Math.min(Math.max(input.newCardLimit, 0), MAX_NEW_CARD_LIMIT)
  const wordQuota = newWordsPaused ? 0 : Math.max(0, wordLimit - input.newWordsDoneToday)
  const cardQuota = newWordsPaused ? 0 : Math.max(0, cardLimit - input.personalCardsDoneToday)

  // Only words that can still be introduced decide which source is live: a
  // collection whose remaining words are all introduced or flagged is spent,
  // and the path resumes (spec §7.4).
  const servable = (wordId: WordId) => !input.states.has(wordId) && !input.flags.has(wordId)
  const personal = input.personalNew.filter(servable)
  const personalCards = input.personalCardNew.filter(servable)
  const collection = (input.collectionNew ?? []).filter(servable)
  const path = input.pathNew.filter(servable)
  // An active collection with words left takes the whole quota; the path waits.
  const course = collection.length > 0 ? collection : path

  // Each source fills from its own quota: chosen words and course words from the word limit, cards from the card limit.
  const newWords: WordId[] = []
  const fill = (source: readonly WordId[], quota: number) => {
    let taken = 0
    for (const wordId of source) {
      if (taken >= quota) break
      if (newWords.includes(wordId)) continue
      newWords.push(wordId)
      taken++
    }
    return taken
  }
  const personalTaken = fill(personal, wordQuota)
  fill(personalCards, cardQuota)
  fill(course, wordQuota - personalTaken)

  return {
    reviews: [...scheduledAll.slice(0, capLeft), ...relearning].map((d) => d.wordId),
    newWords,
    backlogTotal: scheduledAll.length,
    newWordsPaused,
  }
}
