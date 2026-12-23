import { isDue, retrievability, type ReviewState } from './scheduler'
import type { WordFlag } from './types'
import type { WordId } from './wordId'

/** Defaults and bounds for the learner's settings (spec §7.4). Tuning values (§15). */
export const DEFAULT_NEW_WORD_LIMIT = 10
export const MAX_NEW_WORD_LIMIT = 30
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
  readonly reviewCap: number
  /**
   * Distinct words, introduced before today, whose first scheduled
   * (non-practice) review of the day has been answered. Same-day repeats and
   * follow-ups of words introduced today do not count.
   */
  readonly reviewsDoneToday: number
  readonly newWordsDoneToday: number
  /**
   * New-word sources, each in serve order. The personal source is the words the learner chose to learn
   * (`learnQueue`); Phase 2 adds the personal dictionary's words to it.
   */
  readonly personalNew: readonly WordId[]
  /**
   * The new `u:` card words, in serve order. They draw on the same daily limit as every other new word: while course
   * words wait they may take at most half of it, so a large import never crowds the course out.
   */
  readonly personalCardNew: readonly WordId[]
  /** Distinct `u:` card words introduced today; counted against the daily limit with `newWordsDoneToday`. */
  readonly personalCardsDoneToday: number
  /** Null when no collection is active. */
  readonly collectionNew: readonly WordId[] | null
  readonly pathNew: readonly WordId[]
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

export function composeSession(input: SessionInput): SessionPlan {
  // Words rated Again earlier today are a repeat of work already started: the
  // daily cap and the backlog are about words the schedule brought up today.
  const scheduled: DueWord[] = []
  const relearning: DueWord[] = []
  for (const [wordId, state] of input.states) {
    if (input.flags.has(wordId)) continue
    if (!isDue(state, input.retention, input.now, input.today)) continue
    const due: DueWord = { wordId, r: retrievability(state, input.now) }
    // `>=`: a device whose clock runs behind another's may see a review from a later local day.
    if (state.lastReviewDay >= input.today) relearning.push(due)
    else scheduled.push(due)
  }
  scheduled.sort(weakestFirst)
  relearning.sort(weakestFirst)

  const capLeft = Math.max(0, input.reviewCap - input.reviewsDoneToday)
  const newWordsPaused = scheduled.length > capLeft
  const limit = Math.min(Math.max(input.newWordLimit, 0), MAX_NEW_WORD_LIMIT)
  const quota = newWordsPaused ? 0 : Math.max(0, limit - input.newWordsDoneToday - input.personalCardsDoneToday)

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

  // Personal cards may use at most half the daily limit while a course word waits, and the whole remainder when none does.
  const cardCap = course.some((wordId) => !personal.includes(wordId) && !personalCards.includes(wordId))
    ? Math.max(0, Math.floor(limit / 2) - input.personalCardsDoneToday)
    : Infinity

  const newWords: WordId[] = []
  const fill = (source: readonly WordId[], room: number) => {
    const stop = Math.min(room, quota)
    for (const wordId of source) {
      if (newWords.length >= stop) break
      if (!newWords.includes(wordId)) newWords.push(wordId)
    }
  }
  fill(personal, Infinity)
  fill(personalCards, newWords.length + cardCap)
  fill(course, Infinity)

  return {
    reviews: [...scheduled.slice(0, capLeft), ...relearning].map((d) => d.wordId),
    newWords,
    backlogTotal: scheduled.length,
    newWordsPaused,
  }
}
