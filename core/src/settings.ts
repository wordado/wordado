import { isCardDeck } from './cardDeck'
import { RETENTION_TARGETS, type RetentionSetting } from './scheduler'
import { DEFAULT_NEW_CARD_LIMIT, DEFAULT_NEW_WORD_LIMIT, DEFAULT_REVIEW_CAP, MAX_NEW_CARD_LIMIT, MAX_NEW_WORD_LIMIT } from './session'
import { isTarget, type Target } from './target'
import { CEFR_LEVELS, type CefrLevel } from './types'

/** The learners' native languages (spec §3): a course is taught from one of them. A new L1 adds its code here. */
export const SUPPORTED_L1S = ['bg', 'de', 'es', 'en'] as const
export type L1 = (typeof SUPPORTED_L1S)[number]
export const isSupportedL1 = (v: unknown): v is L1 => typeof v === 'string' && (SUPPORTED_L1S as readonly string[]).includes(v)

/** The L1s each course is taught from (spec §3, §5.5), in the order the setup lists them. */
export const COURSE_L1S: Readonly<Record<Target, readonly L1[]>> = { en: ['bg', 'de', 'es'], de: ['bg', 'es', 'en'] }
export const isCourseL1 = (target: string, l1: unknown): l1 is L1 =>
  isTarget(target) && typeof l1 === 'string' && (COURSE_L1S[target] as readonly string[]).includes(l1)

/** The learner's settings document (spec §6.2, §7.4, §8.4). Validated before any rule reads it. */
export interface Settings {
  readonly declaredLevel: CefrLevel
  readonly newWordLimit: number
  /** New personal cards a day, apart from `newWordLimit`. */
  readonly newCardLimit: number
  /** Imported decks (`card.deck`) that bring no new cards; a deck not listed is in daily study. Own cards have no deck and are always in. A name with no cards left is ignored. */
  readonly pausedDecks: readonly string[]
  readonly reviewCap: number
  readonly retention: RetentionSetting
  /** Answers per day; null for no goal. */
  readonly dailyGoal: number | null
  /** The active theme collection (spec §8.9); null for path order. */
  readonly activeTheme: string | null
  readonly audio: boolean
  /** Slow correct answers count as Hard (spec §7.3); off grades on correctness alone (spec §11.1). */
  readonly latencyGrading: boolean
  /** The learner's L1 for the current course (spec §6.2, §8.6); null until chosen. */
  readonly l1: L1 | null
  /** The course being studied (spec §8.6): its target. `l1`, `declaredLevel` and `activeTheme` are that course's; another course's wait in its `course` document. */
  readonly course: Target
  /**
   * The date of the terms of use whose notice the learner last dismissed (#184), as the website dates them
   * (`YYYY-MM-DD`); null until one is dismissed. In the account, so one dismissal covers every device.
   */
  readonly termsSeen: string | null
  /** The same for the privacy policy. */
  readonly privacySeen: string | null
}

export const MAX_REVIEW_CAP = 1000
/** Most decks that may be paused at once; far below the document size limit. */
export const MAX_PAUSED_DECKS = 100

export const DEFAULT_SETTINGS: Settings = {
  declaredLevel: 'A1',
  newWordLimit: DEFAULT_NEW_WORD_LIMIT,
  newCardLimit: DEFAULT_NEW_CARD_LIMIT,
  pausedDecks: [],
  reviewCap: DEFAULT_REVIEW_CAP,
  retention: 'standard',
  dailyGoal: null,
  activeTheme: null,
  audio: true,
  latencyGrading: true,
  l1: null,
  course: 'en',
  termsSeen: null,
  privacySeen: null,
}

export type SettingsValidation =
  | { readonly ok: true; readonly fields: Partial<Settings> }
  | { readonly ok: false; readonly errors: readonly string[] }

const isInt = (v: unknown, min: number, max: number): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max

const isDeckList = (v: unknown): v is string[] =>
  Array.isArray(v) && v.length <= MAX_PAUSED_DECKS && v.every(isCardDeck) && new Set(v).size === v.length

/** A calendar date as the website writes one: `YYYY-MM-DD`. Such dates compare as text. */
const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)

/**
 * Checks a settings patch field by field (roadmap contract: settings are
 * validated before they reach `core`). Unknown fields are errors; the result
 * names only the fields the patch set.
 */
export function validateSettingsPatch(patch: Record<string, unknown>): SettingsValidation {
  const fields: Record<string, unknown> = {}
  const errors: string[] = []
  for (const [key, value] of Object.entries(patch)) {
    const valid =
      key === 'declaredLevel'
        ? typeof value === 'string' && (CEFR_LEVELS as readonly string[]).includes(value)
        : key === 'newWordLimit'
          ? isInt(value, 0, MAX_NEW_WORD_LIMIT)
          : key === 'newCardLimit'
            ? isInt(value, 0, MAX_NEW_CARD_LIMIT)
            : key === 'pausedDecks'
              ? isDeckList(value)
              : key === 'reviewCap'
            ? isInt(value, 0, MAX_REVIEW_CAP)
            : key === 'retention'
              ? typeof value === 'string' && value in RETENTION_TARGETS
              : key === 'dailyGoal'
                ? value === null || isInt(value, 1, Number.MAX_SAFE_INTEGER)
                : key === 'activeTheme'
                  ? value === null || (typeof value === 'string' && value !== '')
                  : key === 'audio' || key === 'latencyGrading'
                    ? typeof value === 'boolean'
                    : key === 'l1'
                      ? value === null || isSupportedL1(value)
                      : key === 'course'
                        ? isTarget(value)
                        : key === 'termsSeen' || key === 'privacySeen'
                          ? value === null || isDate(value)
                          : false
    if (valid) fields[key] = value
    else errors.push(key)
  }
  return errors.length > 0 ? { ok: false, errors } : { ok: true, fields: fields as Partial<Settings> }
}

/** Bounds of a real UTC offset in minutes (roadmap contract). */
export const TZ_OFFSET_MIN = -720
export const TZ_OFFSET_MAX = 840

/** A NaN offset would turn a word's stability into NaN for good; check before recording an event. */
export function isValidTzOffset(minutes: number): boolean {
  return isInt(minutes, TZ_OFFSET_MIN, TZ_OFFSET_MAX)
}

/**
 * A stored settings document read as Settings: the defaults, overlaid with
 * every stored field that validates. A field this build does not know or
 * cannot accept (a newer client's) is ignored, never trusted.
 */
export function settingsFromFields(fields: Readonly<Record<string, unknown>>): Settings {
  const out: Record<string, unknown> = { ...DEFAULT_SETTINGS }
  for (const [key, value] of Object.entries(fields)) {
    const result = validateSettingsPatch({ [key]: value })
    if (result.ok) Object.assign(out, result.fields)
  }
  return out as unknown as Settings
}
