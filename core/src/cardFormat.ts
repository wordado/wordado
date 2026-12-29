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

export type CardImportStatus = 'new' | 'updated' | 'unchanged' | 'deleted' | 'duplicate' | 'course_match' | 'invalid'
export interface PreviewRow {
  wordId: WordId
  status: CardImportStatus
  revision: number
  existingRevision?: number
  duplicateOfWordId?: WordId
  courseEntryId?: string
  reason?: string
}
export interface ImportPreview {
  rows: readonly PreviewRow[]
  l1Mismatch: boolean
  counts: Record<CardImportStatus, number>
  /** Live cards once the import is written. */
  liveAfter: number
  overLimit: boolean
}

/** The text a card is matched by (duplicate and course checks): a phrase's text, an error card's prompt. */
export const cardMatchText = (content: CardContent): string => (content.type === 'phrase' ? content.text : content.prompt)

export interface ExistingCard {
  revision: number
  deleted: boolean
  /** `cardMatchText` of the stored card. */
  text: string
  /** When given, an import may not change it (INV5). */
  type?: CardType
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
  const counts: Record<CardImportStatus, number> = { new: 0, updated: 0, unchanged: 0, deleted: 0, duplicate: 0, course_match: 0, invalid: 0 }
  const rows: PreviewRow[] = []
  const live = new Map<string, WordId>()
  let liveBefore = 0
  for (const [wordId, card] of ctx.existing) {
    if (card.deleted) continue
    liveBefore += 1
    if (!live.has(ctx.foldText(card.text))) live.set(ctx.foldText(card.text), wordId)
  }
  let added = 0
  const add = (row: PreviewRow, written: boolean): void => {
    rows.push(row)
    counts[row.status] += 1
    if (written) added += 1
  }

  for (const bad of parse.invalid) {
    const wordId = bad.id !== undefined && isWordId(`u:${bad.id}`) ? (`u:${bad.id}` as WordId) : (`u:invalid-${bad.index}` as WordId)
    add({ wordId, status: 'invalid', revision: 0, reason: bad.reason }, false)
  }
  for (const card of parse.valid) {
    const { wordId, revision } = card
    const existing = ctx.existing.get(wordId)
    if (existing?.deleted) {
      add({ wordId, status: 'deleted', revision, existingRevision: existing.revision }, ctx.restore.has(wordId))
    } else if (existing) {
      const base = { wordId, revision, existingRevision: existing.revision }
      if (existing.revision >= revision) add({ ...base, status: 'unchanged' }, false)
      else if (existing.type !== undefined && existing.type !== card.content.type) {
        add({ ...base, status: 'invalid', reason: 'type cannot change' }, false)
      } else add({ ...base, status: 'updated' }, false)
    } else {
      const text = cardMatchText(card.content)
      const duplicateOf = live.get(ctx.foldText(text))
      const courseEntryId = ctx.courseText(text)
      if (duplicateOf !== undefined) add({ wordId, status: 'duplicate', revision, duplicateOfWordId: duplicateOf }, ctx.keepBoth.has(wordId))
      else if (courseEntryId !== null) add({ wordId, status: 'course_match', revision, courseEntryId }, true)
      else add({ wordId, status: 'new', revision }, true)
    }
  }
  // An update replaces a card that is already live, so only new, kept and restored cards add to the count.
  const liveAfter = liveBefore + added
  return { rows, l1Mismatch: parse.l1Mismatch, counts, liveAfter, overLimit: liveAfter > MAX_PERSONAL_CARDS }
}
