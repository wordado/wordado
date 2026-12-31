import { userWordId, type CardImportStatus, type CardFileParse, type ImportPreview, type ParsedCard, type PreviewRow, type WordId } from '@wordado/core'
import { describe, expect, it } from 'vitest'
import { importView } from './importView'

type Parsed = Extract<CardFileParse, { ok: true }>
const none = { keepBoth: new Set<WordId>(), restore: new Set<WordId>() }

const pc = (id: string, over: { deck?: string; topic?: string } = {}): ParsedCard => ({
  id,
  wordId: userWordId(id),
  revision: 1,
  content: { type: 'phrase', text: id, meaning: 'm', ...(over.topic ? { topic: over.topic } : {}) },
  ...(over.deck ? { deck: over.deck } : {}),
}) as ParsedCard

const row = (id: string, status: CardImportStatus, reason?: string): PreviewRow => ({
  wordId: userWordId(id),
  status,
  revision: 1,
  ...(reason ? { reason } : {}),
})

const parseOf = (valid: ParsedCard[]): Parsed => ({ ok: true, target: 'en', l1: 'de', l1Mismatch: false, valid, invalid: [] })
const previewOf = (rows: PreviewRow[]): ImportPreview => ({
  rows,
  l1Mismatch: false,
  counts: {} as ImportPreview['counts'],
  liveAfter: 0,
  overLimit: false,
  studyAgain: 0,
  setAside: 0,
})

describe('importView', () => {
  it('groups by deck when the file holds several decks, with own cards last', () => {
    const cards = [pc('a', { deck: 'b-deck' }), pc('b'), pc('c', { deck: 'a-deck' }), pc('d', { deck: 'b-deck' })]
    const v = importView(parseOf(cards), previewOf(cards.map((c) => row(c.id, 'new'))), none)
    expect(v.by).toBe('deck')
    expect(v.groups.map((g) => [g.key, g.label, g.rows.map((r) => r.card.id)])).toEqual([
      ['a-deck', 'A deck', ['c']],
      ['b-deck', 'B deck', ['a', 'd']],
      ['', null, ['b']],
    ])
    expect(v.groups[1]!.counts).toEqual({ new: 2 })
  })

  it('orders deck folds by the label', () => {
    const cards = [pc('a', { deck: 'coach' }), pc('b'), pc('c', { deck: 'deck:basics' })]
    const v = importView(parseOf(cards), previewOf(cards.map((c) => row(c.id, 'new'))), none)
    expect(v.groups.map((g) => g.key)).toEqual(['deck:basics', 'coach', ''])
  })

  it('groups by topic within one deck, merging case variants, no topic last', () => {
    const cards = [pc('a', { topic: 'Travel' }), pc('b'), pc('c', { topic: ' travel ' }), pc('d', { topic: 'Food' })]
    const v = importView(parseOf(cards), previewOf(cards.map((c) => row(c.id, 'new'))), none)
    expect(v.by).toBe('topic')
    expect(v.groups.map((g) => [g.key, g.label, g.rows.length])).toEqual([
      ['food', 'Food', 1],
      ['travel', 'Travel', 2],
      ['', null, 1],
    ])
  })

  it('one group when there is no deck or topic', () => {
    const cards = [pc('a', { deck: 'only' }), pc('b', { deck: 'only' })]
    const v = importView(parseOf(cards), previewOf(cards.map((c) => row(c.id, 'new'))), none)
    expect(v.by).toBe('none')
    expect(v.groups).toHaveLength(1)
    expect(v.groups[0]!.label).toBeNull()
  })

  it('invalid cards are skipped, not grouped, and a type change is skipped too', () => {
    const cards = [pc('a'), pc('t')]
    const bad = row('x', 'invalid', 'bad')
    const change = row('t', 'invalid', 'type cannot change')
    const v = importView(parseOf(cards), previewOf([bad, row('a', 'new'), change]), none)
    expect(v.skipped).toEqual([bad, change])
    expect(v.groups.flatMap((g) => g.rows.map((r) => r.card.id))).toEqual(['a', 't'])
    expect(v.summary.skipped).toBe(2)
  })

  it('the summary counts keep both and restore as added, and the rest as skipped', () => {
    const ids = ['n', 'c', 'd1', 'd2', 'r1', 'r2', 'u', 'same']
    const cards = ids.map((i) => pc(i))
    const rows = [row('n', 'new'), row('c', 'course_match'), row('d1', 'duplicate'), row('d2', 'duplicate'), row('r1', 'deleted'), row('r2', 'deleted'), row('u', 'updated'), row('same', 'unchanged'), row('bad', 'invalid')]
    const v = importView(parseOf(cards), previewOf(rows), { keepBoth: new Set([userWordId('d1')]), restore: new Set([userWordId('r1')]) })
    expect(v.summary).toEqual({ added: 4, updated: 1, unchanged: 1, skipped: 3, studyAgain: 0, alsoUpdated: 0, setAside: 0 })
  })

  it('the action is add, else update, else none', () => {
    const cards = [pc('n'), pc('u'), pc('s')]
    const run = (rows: PreviewRow[]) => importView(parseOf(cards), previewOf(rows), none).action
    expect(run([row('n', 'new'), row('u', 'updated')])).toEqual({ kind: 'add', count: 1 })
    expect(run([row('u', 'updated')])).toEqual({ kind: 'update', count: 1 })
    expect(run([row('s', 'unchanged')])).toBeNull()
  })
})
