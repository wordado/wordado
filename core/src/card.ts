import { isCardDeck } from './cardDeck'
import { isSupportedL1 } from './settings'
import type { WordId } from './wordId'

/** What a personal card teaches: a phrase with its meaning, or an error the learner corrects. */
export const CARD_TYPES = ['phrase', 'error'] as const
export type CardType = (typeof CARD_TYPES)[number]
/** How a card came to be: typed in Wordado, or read from a card file. */
export const CARD_SOURCES = ['manual', 'import'] as const
export type CardSource = (typeof CARD_SOURCES)[number]
export const CARD_REGISTERS = ['formal', 'neutral', 'informal'] as const
export type CardRegister = (typeof CARD_REGISTERS)[number]

/** Characters (or items) each field may hold. The card file's validator shares them. */
export const CARD_LIMITS = {
  text: 120,
  meaning: 200,
  example: 300,
  collocation: 120,
  collocationsMax: 5,
  prompt: 300,
  answer: 300,
  alsoAccepted: 300,
  alsoAcceptedMax: 5,
  mistake: 300,
  rule: 300,
  note: 300,
  deck: 64,
  topic: 40,
} as const

export { CARD_DECK_PATTERN, isCardDeck, MAX_CARD_DECK_LENGTH } from './cardDeck'

export interface PhraseContent {
  type: 'phrase'
  text: string
  meaning: string
  example?: string
  collocations?: string[]
  register?: CardRegister
  note?: string
  /** One short line the learner groups cards by. */
  topic?: string
}

export interface ErrorContent {
  type: 'error'
  prompt: string
  answer: string
  alsoAccepted?: string[]
  mistake?: string
  rule?: string
  example?: string
  note?: string
  /** One short line the learner groups cards by. */
  topic?: string
}

export type CardContent = PhraseContent | ErrorContent

/** A stored personal card: content + meta. `editedFields` lists fields the learner changed in Wordado (import merge keeps them). */
export interface Card {
  wordId: WordId
  content: CardContent
  source: CardSource
  /** The curated deck or tool the card came from (the file's `source`). Lets its cards be listed, updated or removed as a group. Absent for the learner's own cards. */
  deck?: string
  /** Epoch ms the card entered Wordado (typed or imported). Absent on cards from before it was kept. */
  createdAt?: number
  l1: string
  revision: number
  editedFields: readonly string[]
  /** The card file revision last applied. Absent on cards from before it was kept. */
  fileRevision?: number
  /** An import brought the card back: it is due while its review state has no more reps than this. */
  studyAgainReps?: number
}

type Fields = Readonly<Record<string, unknown>>

const PHRASE_FIELDS = ['text', 'meaning', 'example', 'collocations', 'register', 'note', 'topic'] as const
const ERROR_FIELDS = ['prompt', 'answer', 'alsoAccepted', 'mistake', 'rule', 'example', 'note', 'topic'] as const
const CONTENT_FIELDS: Record<CardType, readonly string[]> = { phrase: PHRASE_FIELDS, error: ERROR_FIELDS }
const REQUIRED_FIELDS: Record<CardType, readonly string[]> = { phrase: ['text', 'meaning'], error: ['prompt', 'answer'] }
const KNOWN_EDITED_FIELDS: readonly string[] = [...new Set([...PHRASE_FIELDS, ...ERROR_FIELDS])]

const isType = (v: unknown): v is CardType => (CARD_TYPES as readonly unknown[]).includes(v)

const textProblem = (fields: Fields, name: string, max: number, required: boolean): string[] => {
  const value = fields[name]
  if (value === undefined || value === null) return required ? [`${name} is required`] : []
  if (typeof value !== 'string') return [`${name} must be text`]
  if (required && value.trim() === '') return [`${name} is required`]
  return value.length <= max ? [] : [`${name} must be at most ${max} characters`]
}

const listProblem = (fields: Fields, name: string, itemMax: number, countMax: number): string[] => {
  const value = fields[name]
  if (value === undefined || value === null) return []
  if (!Array.isArray(value)) return [`${name} must be a list`]
  if (value.length > countMax) return [`${name} must have at most ${countMax} items`]
  return value.every((item) => typeof item === 'string' && item.trim() !== '' && item.length <= itemMax)
    ? []
    : [`each of ${name} must be text of at most ${itemMax} characters`]
}

const topicProblem = (fields: Fields): string[] => {
  const value = fields['topic']
  if (value === undefined || value === null) return []
  if (typeof value !== 'string') return ['topic must be text']
  // eslint-disable-next-line no-control-regex
  return !/[\u0000-\u001f\u007f]/.test(value) && value.trim().length <= CARD_LIMITS.topic ? [] : [`topic must be one line of at most ${CARD_LIMITS.topic} characters`]
}

const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0

const isTime = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0

/** Validates the flat `fields` of a `card` document write. Returns error strings; [] when valid. */
export function validateCardFields(fields: Readonly<Record<string, unknown>>, deleted: boolean | undefined): string[] {
  // A tombstone takes the card back: it may carry nothing.
  if (deleted === true) return []
  const { type, source, l1, revision, editedFields, register, deck, createdAt, fileRevision, studyAgainReps } = fields
  if (!isType(type)) return ['type must be phrase or error']
  const L = CARD_LIMITS
  const content =
    type === 'phrase'
      ? [
          ...textProblem(fields, 'text', L.text, true),
          ...textProblem(fields, 'meaning', L.meaning, true),
          ...textProblem(fields, 'example', L.example, false),
          ...listProblem(fields, 'collocations', L.collocation, L.collocationsMax),
          ...(register === undefined || register === null || (CARD_REGISTERS as readonly unknown[]).includes(register) ? [] : ['register must be formal, neutral or informal']),
          ...textProblem(fields, 'note', L.note, false),
          ...topicProblem(fields),
        ]
      : [
          ...textProblem(fields, 'prompt', L.prompt, true),
          ...textProblem(fields, 'answer', L.answer, true),
          ...listProblem(fields, 'alsoAccepted', L.alsoAccepted, L.alsoAcceptedMax),
          ...textProblem(fields, 'mistake', L.mistake, false),
          ...textProblem(fields, 'rule', L.rule, false),
          ...textProblem(fields, 'example', L.example, false),
          ...textProblem(fields, 'note', L.note, false),
          ...topicProblem(fields),
        ]
  return [
    ...content,
    ...((CARD_SOURCES as readonly unknown[]).includes(source) ? [] : ['source must be manual or import']),
    ...(deck === undefined || deck === null || isCardDeck(deck) ? [] : ['deck must be at most 64 characters of a-z, 0-9, ":", "_" or "-"']),
    ...(createdAt === undefined || createdAt === null || isTime(createdAt) ? [] : ['createdAt must be a time']),
    ...(fileRevision === undefined || fileRevision === null || (isCount(fileRevision) && fileRevision >= 1) ? [] : ['fileRevision must be an integer of at least 1']),
    ...(studyAgainReps === undefined || studyAgainReps === null || isCount(studyAgainReps) ? [] : ['studyAgainReps must be a count']),
    ...(isSupportedL1(l1) ? [] : ['l1 must be a supported L1']),
    ...(typeof revision === 'number' && Number.isSafeInteger(revision) && revision >= 1 ? [] : ['revision must be an integer of at least 1']),
    ...(editedFields === undefined ||
    (Array.isArray(editedFields) && editedFields.every((name) => typeof name === 'string' && KNOWN_EDITED_FIELDS.includes(name)))
      ? []
      : ['editedFields must be a list of card field names']),
  ]
}

// A stored `null` is an optional field a newer revision took away: a patch only adds or overwrites keys, so removal
// travels as null. It reads as absent.
const pick = (fields: Fields, names: readonly string[]): Record<string, unknown> => {
  const out: Record<string, unknown> = {}
  for (const name of names) if (fields[name] !== undefined && fields[name] !== null) out[name] = fields[name]
  return out
}

/** The optional content fields a card of this type may carry. */
export const optionalCardFields = (type: CardType): readonly string[] => CONTENT_FIELDS[type].filter((name) => !REQUIRED_FIELDS[type].includes(name))

/** Every key a replace-style write must clear with `null` so a dropped field does not survive the merge: the content fields of both types and the deck, minus what this type requires. */
export const clearableCardFields = (type: CardType): readonly string[] => [
  ...new Set([...KNOWN_EDITED_FIELDS, 'deck']),
].filter((name) => !REQUIRED_FIELDS[type].includes(name))

/** Parses a stored document's fields into a Card (null if malformed). */
export function cardFromFields(wordId: WordId, fields: Readonly<Record<string, unknown>>): Card | null {
  if (validateCardFields(fields, false).length > 0) return null
  const type = fields['type'] as CardType
  const content = { type, ...pick(fields, CONTENT_FIELDS[type]) } as CardContent
  return {
    wordId,
    content,
    source: fields['source'] as CardSource,
    ...(typeof fields['deck'] === 'string' ? { deck: fields['deck'] } : {}),
    ...(isTime(fields['createdAt']) ? { createdAt: fields['createdAt'] } : {}),
    l1: fields['l1'] as string,
    revision: fields['revision'] as number,
    editedFields: (fields['editedFields'] as string[] | undefined) ?? [],
    ...(typeof fields['fileRevision'] === 'number' ? { fileRevision: fields['fileRevision'] } : {}),
    ...(typeof fields['studyAgainReps'] === 'number' ? { studyAgainReps: fields['studyAgainReps'] } : {}),
  }
}

/** The file revision a card holds: the one last applied, or for a card stored before it was kept, the highest the edits leave possible. */
export const cardFileRevision = (card: Pick<Card, 'revision' | 'fileRevision' | 'editedFields'>): number =>
  card.fileRevision ?? (card.editedFields.length === 0 ? card.revision : Math.max(1, card.revision - 1))

/** The flat document fields for a Card (inverse of cardFromFields). */
export function cardToFields(card: Omit<Card, 'wordId'>): Record<string, unknown> {
  return {
    ...pick(card.content as unknown as Fields, ['type', ...CONTENT_FIELDS[card.content.type]]),
    source: card.source,
    ...(card.deck !== undefined ? { deck: card.deck } : {}),
    ...(card.createdAt !== undefined ? { createdAt: card.createdAt } : {}),
    l1: card.l1,
    revision: card.revision,
    editedFields: [...card.editedFields],
    ...(card.fileRevision !== undefined ? { fileRevision: card.fileRevision } : {}),
    ...(card.studyAgainReps !== undefined ? { studyAgainReps: card.studyAgainReps } : {}),
  }
}
