import { cardFileRevision, cardFromFields, cardToFields, isWordId, userWordId, validateCardFields, type Card, type CardContent, type CardSource, type WordId } from '@wordado/core'
import { getDocument, listDocuments, writeLocalPatch, type Fields } from './documents'
import { DOC } from './documentTypes'
import type { SqlDriver } from './driver'
import type { ClientEnv } from './env'

const sameValue = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b)

/** Adds a personal card as a local document keyed by a fresh user word ID; it syncs like any document and works offline. */
export async function addCard(tx: SqlDriver, env: ClientEnv, content: CardContent, source: CardSource, l1: string): Promise<WordId> {
  const wordId = userWordId(env.uuid())
  const fields = cardToFields({ content, source, l1, revision: 1, editedFields: [], createdAt: env.now() })
  const problems = validateCardFields(fields, false)
  if (problems.length > 0) throw new Error(`Invalid card: ${problems.join(', ')}`)
  await writeLocalPatch(tx, DOC.card, wordId, fields as Fields, false)
  return wordId
}

/**
 * Changes fields of a card. The changed field names are added to `editedFields` (a later import keeps them) and the
 * revision goes up. A value equal to the stored one is no change, and an undefined one is left alone. The card's type
 * never changes. A card that is missing, deleted or unreadable cannot be updated.
 */
export async function updateCard(tx: SqlDriver, wordId: WordId, patch: Partial<CardContent>): Promise<void> {
  const doc = await getDocument(tx, DOC.card, wordId)
  const card = doc && !doc.deleted ? cardFromFields(wordId, doc.fields) : null
  if (!card) throw new Error(`No card ${wordId} to update`)
  if (patch.type !== undefined && patch.type !== card.content.type) throw new Error('A card cannot change its type')
  const stored = card.content as unknown as Record<string, unknown>
  const changed = Object.entries(patch).filter(([name, value]) => name !== 'type' && value !== undefined && !sameValue(value, stored[name]))
  if (changed.length === 0) return
  const content = { ...card.content, ...Object.fromEntries(changed) } as CardContent
  const editedFields = [...new Set([...card.editedFields, ...changed.map(([name]) => name)])]
  const fields = cardToFields({ content, source: card.source, l1: card.l1, revision: card.revision + 1, fileRevision: cardFileRevision(card), editedFields, ...(card.studyAgainReps !== undefined ? { studyAgainReps: card.studyAgainReps } : {}), ...(card.deck !== undefined ? { deck: card.deck } : {}), ...(card.createdAt !== undefined ? { createdAt: card.createdAt } : {}) })
  const problems = validateCardFields(fields, false)
  if (problems.length > 0) throw new Error(`Invalid card: ${problems.join(', ')}`)
  await writeLocalPatch(tx, DOC.card, wordId, fields as Fields)
}

/** A card is deleted by tombstone, as a flag is cleared, so the deletion syncs. */
export async function deleteCard(tx: SqlDriver, wordId: WordId): Promise<void> {
  await writeLocalPatch(tx, DOC.card, wordId, {}, true)
}

/** The learner's cards. Tombstones and rows this build cannot read are left out. */
export async function readCards(driver: SqlDriver): Promise<Card[]> {
  const out: Card[] = []
  for (const doc of await listDocuments(driver, DOC.card)) {
    if (doc.deleted || !isWordId(doc.key)) continue
    const card = cardFromFields(doc.key, doc.fields)
    if (card) out.push(card)
  }
  return out
}

/**
 * The cards the learner deleted, by word ID, with the revision they were deleted at: what an import compares a file's
 * cards with, so a card deleted on purpose is offered for restoring, never written back unasked. A tombstone whose
 * revision cannot be read counts as revision 1.
 */
export async function readDeletedCards(driver: SqlDriver): Promise<Map<WordId, number>> {
  const out = new Map<WordId, number>()
  for (const doc of await listDocuments(driver, DOC.card)) {
    if (!doc.deleted || !isWordId(doc.key)) continue
    const revision = doc.fields['revision']
    out.set(doc.key, typeof revision === 'number' && Number.isInteger(revision) && revision >= 1 ? revision : 1)
  }
  return out
}
