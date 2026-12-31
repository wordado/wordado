import { cardFromFields, isCardDeck, validateCardFields, type CardContent, type CardType } from './card'
import { isWordId, type WordId } from './wordId'

/** The card file format (docs/superpowers/specs/2026-12-23-card-file-format.md): checking a file and previewing its import. */
export const CARD_FILE_FORMAT = 'wordado-cards-1'
export const CARD_FILE_MIN = 1
export const CARD_FILE_MAX = 500
export const CARD_FILE_MAX_BYTES = 1_000_000
/** Live personal cards a learner may keep. An import that would pass it is refused whole. */
export const MAX_PERSONAL_CARDS = 2000

export interface ParsedCard {
  id: string
  wordId: WordId
  revision: number
  content: CardContent
  /** The file's `source`: the curated deck or tool the card comes from. */
  deck?: string
}
export interface InvalidCard {
  index: number
  id?: string
  reason: string
}
export type CardFileParse =
  | { ok: false; reason: 'unknown_format' | 'wrong_target' | 'too_large' | 'empty' | 'not_json' }
  | { ok: true; target: 'en'; l1: string; l1Mismatch: boolean; valid: ParsedCard[]; invalid: InvalidCard[] }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** Validates a wordado-cards-1 file. The caller supplies the byte length: core has no TextEncoder. */
export function parseCardFile(json: unknown, opts: { byteLength: number; learnerL1: string }): CardFileParse {
  if (!isRecord(json)) return { ok: false, reason: 'not_json' }
  if (json['format'] !== CARD_FILE_FORMAT) return { ok: false, reason: 'unknown_format' }
  if (json['target'] !== 'en') return { ok: false, reason: 'wrong_target' }
  if (opts.byteLength > CARD_FILE_MAX_BYTES) return { ok: false, reason: 'too_large' }
  const cards = json['cards']
  if (!Array.isArray(cards)) return { ok: false, reason: 'not_json' }
  if (cards.length > CARD_FILE_MAX) return { ok: false, reason: 'too_large' }
  if (cards.length < CARD_FILE_MIN) return { ok: false, reason: 'empty' }
  const l1 = typeof json['l1'] === 'string' ? json['l1'] : ''

  const byId = new Map<string, ParsedCard>()
  const invalid: InvalidCard[] = []
  cards.forEach((raw: unknown, index) => {
    if (!isRecord(raw)) return void invalid.push({ index, reason: 'card must be an object' })
    const id = raw['id']
    if (typeof id !== 'string' || !UUID.test(id)) {
      return void invalid.push({ index, ...(typeof id === 'string' ? { id } : {}), reason: 'id must be a lowercase UUID' })
    }
    // The file's own l1 may differ from the learner's (a warning, not a refusal): the card is checked as the learner's.
    // The file's `source` names the deck; Wordado's stored `source` stays 'import'. A file-level `deck` or `createdAt` key is unknown and dropped.
    const { source: fileSource, deck: _unknown, createdAt: _createdAt, ...rest } = raw
    if (fileSource !== undefined && fileSource !== null && !isCardDeck(fileSource)) {
      return void invalid.push({ index, id, reason: 'source must be at most 64 characters of a-z, 0-9, ":", "_" or "-"' })
    }
    const fields = { ...rest, ...(isCardDeck(fileSource) ? { deck: fileSource } : {}), source: 'import', l1: opts.learnerL1 }
    const problems = validateCardFields(fields, false)
    const wordId = `u:${id}` as WordId
    const card = problems.length === 0 && isWordId(wordId) ? cardFromFields(wordId, fields) : null
    if (!card) return void invalid.push({ index, id, reason: problems[0] ?? 'card is not valid' })
    const seen = byId.get(id)
    if (!seen || card.revision > seen.revision) {
      byId.set(id, { id, wordId, revision: card.revision, content: card.content, ...(card.deck !== undefined ? { deck: card.deck } : {}) })
    }
  })
  return { ok: true, target: 'en', l1, l1Mismatch: l1 !== opts.learnerL1, valid: [...byId.values()], invalid }
}

export type CardImportStatus = 'new' | 'updated' | 'unchanged' | 'deleted' | 'duplicate' | 'same_text' | 'course_match' | 'invalid'
export interface PreviewRow {
  wordId: WordId
  status: CardImportStatus
  revision: number
  existingRevision?: number
  duplicateOfWordId?: WordId
  courseEntryId?: string
  reason?: string
  /** The row brings its target card back for today. The target is `duplicateOfWordId` for `same_text`, else `wordId`. */
  studyAgain?: true
  /** The row would have brought its target back, but the target is known or suspended. */
  setAside?: true
}
export interface ImportPreview {
  rows: readonly PreviewRow[]
  l1Mismatch: boolean
  counts: Record<CardImportStatus, number>
  /** Live cards once the import is written. */
  liveAfter: number
  overLimit: boolean
  /** Distinct cards brought back for today. */
  studyAgain: number
  /** Distinct cards left alone because they are known or suspended. */
  setAside: number
}

/** The text a card is matched by (duplicate and course checks): a phrase's text, an error card's answer. */
export const cardMatchText = (content: CardContent): string => (content.type === 'phrase' ? content.text : content.answer)

/** The key two cards match by: folded, with whitespace collapsed and trailing end punctuation dropped. */
export const cardMatchKey = (text: string, fold: (s: string) => string): string =>
  fold(text)
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[.!?…,;:]+$/, '')
    .trim()

/** Whether a file card comes from the learner's Coach (no source, or `coach`): such a card brings an existing one back for today. */
export const bringsBack = (card: Pick<ParsedCard, 'deck'>): boolean => card.deck === undefined || card.deck === 'coach'

export interface ExistingCard {
  /** The file revision an import compares with: `cardFileRevision` for a live card, the stored revision for a deleted one. */
  revision: number
  deleted: boolean
  /** `cardMatchText` of the stored card. */
  text: string
  /** When given, an import may not change it (INV5). */
  type?: CardType
  /** `set_aside`: flagged. `no_history`: no review state (the default). `ready`: review state and no flag. */
  study?: 'ready' | 'set_aside' | 'no_history'
}

/** What importing a parsed file would do. Nothing is written; the caller writes the rows it keeps. */
export function previewImport(
  parse: Extract<CardFileParse, { ok: true }>,
  ctx: {
    existing: ReadonlyMap<WordId, ExistingCard>
    /** Headword match: the course entry id, else null. */
    courseText: (text: string) => string | null
    foldText: (s: string) => string
    keepBoth: ReadonlySet<WordId>
    restore: ReadonlySet<WordId>
  },
): ImportPreview {
  const counts: Record<CardImportStatus, number> = { new: 0, updated: 0, unchanged: 0, deleted: 0, duplicate: 0, same_text: 0, course_match: 0, invalid: 0 }
  const rows: PreviewRow[] = []
  const key = (text: string) => cardMatchKey(text, ctx.foldText)
  const live = new Map<string, WordId>()
  let liveBefore = 0
  for (const [wordId, card] of ctx.existing) {
    if (card.deleted) continue
    liveBefore += 1
    if (!live.has(key(card.text))) live.set(key(card.text), wordId)
  }
  const studyAgainTargets = new Set<WordId>()
  const setAsideTargets = new Set<WordId>()
  let added = 0
  const add = (row: PreviewRow, written: boolean): void => {
    rows.push(row)
    counts[row.status] += 1
    if (written) added += 1
  }
  const remember = (text: string, wordId: WordId): void => {
    if (!live.has(key(text))) live.set(key(text), wordId)
  }
  const bringBack = (target: WordId, study: ExistingCard['study']): Pick<PreviewRow, 'studyAgain' | 'setAside'> => {
    if (study === 'ready') {
      if (setAsideTargets.has(target)) return {}
      studyAgainTargets.add(target)
      return { studyAgain: true }
    }
    if (study === 'set_aside') {
      if (studyAgainTargets.has(target)) return {}
      setAsideTargets.add(target)
      return { setAside: true }
    }
    return {}
  }

  for (const bad of parse.invalid) {
    const wordId = bad.id !== undefined && isWordId(`u:${bad.id}`) ? (`u:${bad.id}` as WordId) : (`u:invalid-${bad.index}` as WordId)
    add({ wordId, status: 'invalid', revision: 0, reason: bad.reason }, false)
  }
  for (const card of parse.valid) {
    const { wordId, revision } = card
    const existing = ctx.existing.get(wordId)
    const text = cardMatchText(card.content)
    const back = bringsBack(card)
    if (existing?.deleted) {
      const restored = ctx.restore.has(wordId)
      add({ wordId, status: 'deleted', revision, existingRevision: existing.revision }, restored)
      if (restored) remember(text, wordId)
    } else if (existing) {
      const base = { wordId, revision, existingRevision: existing.revision }
      if (existing.revision >= revision) add({ ...base, status: 'unchanged', ...(back ? bringBack(wordId, existing.study) : {}) }, false)
      else if (existing.type !== undefined && existing.type !== card.content.type) {
        add({ ...base, status: 'invalid', reason: 'type cannot change' }, false)
      } else {
        add({ ...base, status: 'updated', ...(back ? bringBack(wordId, existing.study) : {}) }, false)
        remember(text, wordId)
      }
    } else {
      const duplicateOf = live.get(key(text))
      const courseEntryId = ctx.courseText(text)
      if (duplicateOf !== undefined && back) {
        add({ wordId, status: 'same_text', revision, duplicateOfWordId: duplicateOf, ...bringBack(duplicateOf, ctx.existing.get(duplicateOf)?.study) }, false)
      } else if (duplicateOf !== undefined) {
        const kept = ctx.keepBoth.has(wordId)
        add({ wordId, status: 'duplicate', revision, duplicateOfWordId: duplicateOf }, kept)
        if (kept) remember(text, wordId)
      } else if (courseEntryId !== null) {
        add({ wordId, status: 'course_match', revision, courseEntryId }, true)
        remember(text, wordId)
      } else {
        add({ wordId, status: 'new', revision }, true)
        remember(text, wordId)
      }
    }
  }
  // An update replaces a card that is already live, so only new, kept and restored cards add to the count.
  const liveAfter = liveBefore + added
  return {
    rows,
    l1Mismatch: parse.l1Mismatch,
    counts,
    liveAfter,
    overLimit: liveAfter > MAX_PERSONAL_CARDS,
    studyAgain: studyAgainTargets.size,
    setAside: setAsideTargets.size,
  }
}
