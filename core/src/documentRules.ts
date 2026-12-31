import { validateCardFields } from './card'
import { isCourseL1, isSupportedL1, validateSettingsPatch } from './settings'
import { isTarget } from './target'
import { CEFR_LEVELS } from './types'
import type { DocumentWrite } from './syncProtocol'
import { ID } from './validation'
import { isWordId } from './wordId'

/** The document types of Phase 1a (spec §6.2, §8.8, §8.10). Client and server read them from here. */
export const DOCUMENT_TYPES = {
  settings: 'settings',
  wordFlag: 'word_flag',
  /** A word the learner chose to learn (spec §7.4): one document per word, apart from its flag. */
  wordLearn: 'word_learn',
  unitUnlock: 'unit_unlock',
  wordAlias: 'word_alias',
  entitlement: 'entitlement',
  contentReport: 'content_report',
  /** Another course's level, theme and L1 (spec §8.6), keyed by its target. */
  course: 'course',
  /** A learner's own phrase or error card, keyed by its user word ID. */
  card: 'card',
} as const
export type DocumentType = (typeof DOCUMENT_TYPES)[keyof typeof DOCUMENT_TYPES]

/** Types only the server writes — whether or not a copy exists yet (spec §8.8, §9.2; plan 2 contract). */
export const SERVER_OWNED_DOCUMENT_TYPES: ReadonlySet<string> = new Set<string>([DOCUMENT_TYPES.entitlement])

/** What a learner can report about a card (spec §8.10). */
export const REPORT_FIELDS = ['translation', 'example', 'audio', 'level', 'other'] as const
export type ReportField = (typeof REPORT_FIELDS)[number]

/** The fields a learner can say the right text for (spec §8.10): a translation or a sentence, not a clip or a level. */
export const REPORT_SUGGESTION_FIELDS: readonly ReportField[] = ['translation', 'example', 'other']

export const MAX_REPORT_NOTE_LENGTH = 1000
export const MAX_REPORT_SUGGESTION_LENGTH = 200
export const MAX_UNLOCKED_UNITS = 2000
/** Characters of JSON in one patch's fields. */
export const MAX_DOCUMENT_BYTES = 16_384
export const MAX_KEY_LENGTH = 128
/** The largest pack version a report may name: the server stores it in a 32-bit integer column. */
export const MAX_PACK_VERSION = 2_147_483_647

export type DocumentWriteCheck =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: 'server_owned' | 'invalid'; readonly errors: readonly string[] }

const isCount = (v: unknown): boolean => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0

const unknownFields = (fields: Readonly<Record<string, unknown>>, allowed: readonly string[]): string[] =>
  Object.keys(fields)
    .filter((key) => !allowed.includes(key))
    .map((key) => `unknown field ${key}`)

function checkFields(type: string, key: string, fields: Readonly<Record<string, unknown>>, deleted: boolean | undefined): string[] {
  switch (type) {
    case DOCUMENT_TYPES.settings: {
      const result = validateSettingsPatch({ ...fields })
      return [
        ...(key === '' ? [] : ['the settings key must be empty']),
        ...(result.ok ? [] : result.errors.map((field) => `invalid setting ${field}`)),
      ]
    }
    case DOCUMENT_TYPES.wordFlag: {
      const flag = fields['flag']
      return [
        ...(isWordId(key) ? [] : ['a flag key must be a word ID']),
        ...(flag === undefined || flag === 'known' || flag === 'suspended' ? [] : ['flag must be known or suspended']),
        ...unknownFields(fields, ['flag']),
      ]
    }
    case DOCUMENT_TYPES.wordLearn: {
      // `at` is the client's time of choosing: it orders the learner's own choices, nothing else. Every write
      // carries it but the one that takes the mark back: the type is new, so there is no older shape to accept.
      const at = fields['at']
      return [
        ...(isWordId(key) ? [] : ['a word to learn must be keyed by a word ID']),
        ...(isCount(at) || (at === undefined && deleted === true) ? [] : ['at must be a time']),
        ...unknownFields(fields, ['at']),
      ]
    }
    case DOCUMENT_TYPES.unitUnlock: {
      const units = fields['units']
      const valid =
        units === undefined ||
        (Array.isArray(units) && units.length <= MAX_UNLOCKED_UNITS && units.every((u) => typeof u === 'string' && ID.test(u)))
      return [
        ...(key === '' ? [] : ['the unlock key must be empty']),
        ...(valid ? [] : ['units must be a list of unit IDs']),
        ...unknownFields(fields, ['units']),
      ]
    }
    case DOCUMENT_TYPES.wordAlias: {
      // `u:` → `c:` only: no corpus ID is ever a key, so no chain and no cycle (roadmap contract).
      const target = fields['target']
      return [
        ...(isWordId(key) && key.startsWith('u:') ? [] : ['an alias key must be a user word ID']),
        ...(target === undefined || (typeof target === 'string' && isWordId(target) && target.startsWith('c:'))
          ? []
          : ['an alias target must be a corpus word ID']),
        ...unknownFields(fields, ['target']),
      ]
    }
    case DOCUMENT_TYPES.contentReport: {
      const { wordId, field, note, suggestion, packVersion, createdAt, l1 } = fields
      return [
        ...(ID.test(key) ? [] : ['a report key must be an ID']),
        ...(typeof wordId === 'string' && isWordId(wordId) ? [] : ['wordId must be a word ID']),
        ...((REPORT_FIELDS as readonly unknown[]).includes(field) ? [] : ['field must be a report field']),
        ...(typeof note === 'string' && note.length <= MAX_REPORT_NOTE_LENGTH ? [] : [`note must be text of at most ${MAX_REPORT_NOTE_LENGTH} characters`]),
        // A report from a client older than the suggestion carries none.
        ...(suggestion === undefined || (typeof suggestion === 'string' && suggestion.length <= MAX_REPORT_SUGGESTION_LENGTH)
          ? []
          : [`suggestion must be text of at most ${MAX_REPORT_SUGGESTION_LENGTH} characters`]),
        ...(isCount(packVersion) && (packVersion as number) <= MAX_PACK_VERSION ? [] : [`packVersion must be an integer from 0 to ${MAX_PACK_VERSION}`]),
        ...(isCount(createdAt) ? [] : ['createdAt must be a time']),
        ...(l1 === undefined || isSupportedL1(l1) ? [] : ['l1 must be a supported L1']),
        ...unknownFields(fields, ['wordId', 'field', 'note', 'suggestion', 'packVersion', 'createdAt', 'l1']),
      ]
    }
    case DOCUMENT_TYPES.course: {
      const { l1, declaredLevel, activeTheme } = fields
      return [
        ...(isTarget(key) ? [] : ['a course key must be a target language']),
        ...(l1 === undefined || l1 === null || !isTarget(key) || isCourseL1(key, l1) ? [] : ['l1 must be a language the course is taught from']),
        ...(declaredLevel === undefined || (CEFR_LEVELS as readonly unknown[]).includes(declaredLevel) ? [] : ['declaredLevel must be a level']),
        ...(activeTheme === undefined || activeTheme === null || (typeof activeTheme === 'string' && activeTheme !== '') ? [] : ['activeTheme must be a theme ID or null']),
        ...unknownFields(fields, ['l1', 'declaredLevel', 'activeTheme']),
      ]
    }
    case DOCUMENT_TYPES.card:
      return [...(isWordId(key) && key.startsWith('u:') ? [] : ['a card key must be a user word ID']), ...validateCardFields(fields, deleted)]
    default:
      return [`unknown document type ${type}`]
  }
}

/**
 * The checks a document write must pass before the server merges it (spec
 * §9.2): a server-owned type is refused as such; anything else is refused as
 * invalid if its key or fields break the type's rules. A refusal is
 * deterministic, so a client that drops the write loses nothing a retry
 * would have saved (plan 4 contract).
 */
export function checkDocumentWrite(write: DocumentWrite, stored?: Readonly<Record<string, unknown>>): DocumentWriteCheck {
  if (SERVER_OWNED_DOCUMENT_TYPES.has(write.type)) {
    return { ok: false, reason: 'server_owned', errors: [`${write.type} is written by the server only`] }
  }
  const fields = write.patch.fields as Readonly<Record<string, unknown>>
  const checked = write.type === DOCUMENT_TYPES.card && stored !== undefined && write.patch.deleted !== true ? { ...stored, ...fields } : fields
  const errors = checkFields(write.type, write.key, checked, write.patch.deleted)
  if (write.key.length > MAX_KEY_LENGTH) errors.push(`the key is longer than ${MAX_KEY_LENGTH} characters`)
  if (JSON.stringify(fields).length > MAX_DOCUMENT_BYTES) errors.push(`the fields are larger than ${MAX_DOCUMENT_BYTES} characters`)
  return errors.length === 0 ? { ok: true } : { ok: false, reason: 'invalid', errors }
}
