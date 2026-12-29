import type { CardContent } from '@wordado/core'
import { describe, expect, it } from 'vitest'
import { addCard, deleteCard, readCards, readDeletedCards, updateCard } from './cards'
import { Database } from './database'
import { nodeSqliteDriver } from './drivers/nodeSqlite'
import { getDocument, pendingDocumentWrites, writeLocalPatch } from './documents'
import { migrate } from './schema'
import { testEnv } from './testing/testEnv'

const PHRASE: CardContent = { type: 'phrase', text: 'break the ice', meaning: 'start a conversation', collocations: ['break the ice with'] }
const ERROR: CardContent = { type: 'error', prompt: 'He go to school.', answer: 'He goes to school.' }

async function open() {
  const db = new Database(nodeSqliteDriver())
  await migrate(db)
  return { db, env: testEnv() }
}

describe('card repository', () => {
  it('adds a phrase and an error card as local `card` documents with u: keys', async () => {
    const { db, env } = await open()
    const a = await addCard(db, env, PHRASE, 'manual', 'de')
    const b = await addCard(db, env, ERROR, 'import', 'de')
    expect(a.startsWith('u:')).toBe(true)
    expect(b.startsWith('u:')).toBe(true)
    expect(a).not.toBe(b)
    expect((await getDocument(db, 'card', a))?.type).toBe('card')
    const cards = await readCards(db)
    expect(cards.map((c) => c.wordId)).toEqual([a, b])
    expect(cards.find((c) => c.wordId === a)?.content).toEqual(PHRASE)
    expect(cards.find((c) => c.wordId === b)?.content).toEqual(ERROR)
    expect(cards.find((c) => c.wordId === b)).toMatchObject({ source: 'import', l1: 'de', revision: 1, editedFields: [] })
  })

  it('writes offline: the add is a pending patch for the next push', async () => {
    const { db, env } = await open()
    const id = await addCard(db, env, PHRASE, 'manual', 'de')
    const pending = await pendingDocumentWrites(db)
    expect(pending).toHaveLength(1)
    expect(pending[0]).toMatchObject({ type: 'card', key: id, patch: { baseVersion: 0 } })
  })

  it('records the changed fields in editedFields and bumps the revision', async () => {
    const { db, env } = await open()
    const id = await addCard(db, env, PHRASE, 'import', 'de')
    await updateCard(db, id, { meaning: 'begin talking', note: 'idiom' })
    await updateCard(db, id, { meaning: 'begin talking', example: 'He broke the ice.' })
    const [card] = await readCards(db)
    expect(card?.content).toMatchObject({ meaning: 'begin talking', note: 'idiom', example: 'He broke the ice.', text: 'break the ice' })
    expect(card?.editedFields).toEqual(['meaning', 'note', 'example'])
    expect(card?.revision).toBe(3)
  })

  it('stamps createdAt when a card is added', async () => {
    const { db, env } = await open()
    await addCard(db, env, PHRASE, 'manual', 'de')
    expect((await readCards(db))[0]?.createdAt).toBe(env.now())
  })

  it('an edited topic joins editedFields and the edit keeps createdAt and deck', async () => {
    const { db, env } = await open()
    const id = await addCard(db, env, PHRASE, 'import', 'de')
    const created = env.now()
    await writeLocalPatch(db, 'card', id, { deck: 'wiki:a1' })
    env.advance(60_000)
    await updateCard(db, id, { topic: 'Travel' })
    expect((await readCards(db))[0]).toMatchObject({ content: { topic: 'Travel' }, editedFields: ['topic'], createdAt: created, deck: 'wiki:a1', revision: 2 })
  })

  it('treats an unchanged patch as no edit', async () => {
    const { db, env } = await open()
    const id = await addCard(db, env, PHRASE, 'manual', 'de')
    await updateCard(db, id, { meaning: PHRASE.type === 'phrase' ? PHRASE.meaning : '' })
    expect((await readCards(db))[0]).toMatchObject({ revision: 1, editedFields: [] })
  })

  it('rejects a type change and an invalid result', async () => {
    const { db, env } = await open()
    const id = await addCard(db, env, PHRASE, 'manual', 'de')
    await expect(updateCard(db, id, { type: 'error' })).rejects.toThrow(/type/)
    await expect(updateCard(db, id, { meaning: '' })).rejects.toThrow(/meaning/)
    expect((await readCards(db))[0]).toMatchObject({ revision: 1, editedFields: [] })
  })

  it('rejects an update of a card that is missing or deleted', async () => {
    const { db, env } = await open()
    await expect(updateCard(db, 'u:nope' as never, { note: 'x' })).rejects.toThrow()
    const id = await addCard(db, env, ERROR, 'manual', 'de')
    await deleteCard(db, id)
    await expect(updateCard(db, id, { note: 'x' })).rejects.toThrow()
  })

  it('rejects an add the sync server would reject', async () => {
    const { db, env } = await open()
    await expect(addCard(db, env, { type: 'phrase', text: '', meaning: 'x' }, 'manual', 'de')).rejects.toThrow(/text/)
    await expect(addCard(db, env, PHRASE, 'manual', 'xx')).rejects.toThrow(/l1/)
    expect(await readCards(db)).toEqual([])
  })

  it('deletes by tombstone and readCards drops it', async () => {
    const { db, env } = await open()
    const id = await addCard(db, env, PHRASE, 'manual', 'de')
    const keep = await addCard(db, env, ERROR, 'manual', 'de')
    await deleteCard(db, id)
    const doc = await getDocument(db, 'card', id)
    expect(doc?.deleted).toBe(true)
    expect(doc?.patch?.deleted).toBe(true)
    expect((await readCards(db)).map((c) => c.wordId)).toEqual([keep])
  })

  it('reads the deleted cards with the revision they were deleted at, so an import can offer to restore them', async () => {
    const { db, env } = await open()
    const id = await addCard(db, env, PHRASE, 'manual', 'de')
    await updateCard(db, id, { meaning: 'begin talking' })
    const keep = await addCard(db, env, ERROR, 'manual', 'de')
    expect(await readDeletedCards(db)).toEqual(new Map())
    await deleteCard(db, id)
    expect(await readDeletedCards(db)).toEqual(new Map([[id, 2]]))
    expect((await readCards(db)).map((c) => c.wordId)).toEqual([keep])
  })

  it('drops a malformed stored row without throwing', async () => {
    const { db, env } = await open()
    const id = await addCard(db, env, PHRASE, 'manual', 'de')
    await writeLocalPatch(db, 'card', 'u:00000000-0000-4000-8000-0000000000ff', { type: 'phrase', text: 'only text' })
    await writeLocalPatch(db, 'card', 'not-a-word-id', { type: 'error' })
    expect((await readCards(db)).map((c) => c.wordId)).toEqual([id])
  })
})
