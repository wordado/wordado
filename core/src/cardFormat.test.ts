/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  CARD_FILE_MAX,
  CARD_FILE_MAX_BYTES,
  MAX_PERSONAL_CARDS,
  parseCardFile,
  previewImport,
  type CardFileParse,
} from './cardFormat'
import { foldText } from './search'
import type { WordId } from './wordId'

const fixture = (name: string): { json: unknown; byteLength: number } => {
  const raw = readFileSync(fileURLToPath(new URL(`../examples/wordado-cards-1/${name}`, import.meta.url)), 'utf8')
  return { json: JSON.parse(raw), byteLength: Buffer.byteLength(raw, 'utf8') }
}
const parseFixture = (name: string, learnerL1 = 'bg'): CardFileParse => {
  const { json, byteLength } = fixture(name)
  return parseCardFile(json, { byteLength, learnerL1 })
}
const ok = (parse: CardFileParse): Extract<CardFileParse, { ok: true }> => {
  if (!parse.ok) throw new Error(`expected ok, got ${parse.reason}`)
  return parse
}

const ID_A = '0b0f7c1e-6a55-4d0e-9d6b-3f1f5f0c2a11'
const ID_B = '5c2a9d34-1f0b-4c52-8a47-7be0c9a4d2f3'
const phrase = (id: string, revision: number, text = 'raise a concern') => ({
  id,
  revision,
  type: 'phrase',
  text,
  meaning: 'значение',
})
const file = (cards: unknown[], extra: Record<string, unknown> = {}) => ({
  format: 'wordado-cards-1',
  exportedAt: '2027-02-01T18:30:00Z',
  target: 'en',
  l1: 'bg',
  cards,
  ...extra,
})
const parseJson = (json: unknown, opts: { byteLength?: number; learnerL1?: string } = {}): CardFileParse =>
  parseCardFile(json, { byteLength: opts.byteLength ?? 1000, learnerL1: opts.learnerL1 ?? 'bg' })

describe('parseCardFile', () => {
  it('reads the valid example', () => {
    const parse = ok(parseFixture('valid.json'))
    expect(parse.target).toBe('en')
    expect(parse.l1).toBe('bg')
    expect(parse.l1Mismatch).toBe(false)
    expect(parse.invalid).toEqual([])
    expect(parse.valid.map((c) => [c.wordId, c.revision, c.content.type])).toEqual([
      [`u:${ID_A}`, 1, 'phrase'],
      [`u:${ID_B}`, 1, 'error'],
    ])
    expect(parse.valid[0]?.content).toMatchObject({ text: 'raise a concern', register: 'neutral' })
    expect(parse.valid[0]?.deck).toBeUndefined()
    expect(parse.valid[1]?.deck).toBe('deck:common-mistakes-bg')
  })

  it("maps a card's source to deck and leaves the stored source as import", () => {
    const parse = ok(parseJson(file([{ ...phrase(ID_A, 1), source: 'coach' }])))
    expect(parse.valid[0]?.deck).toBe('coach')
    expect(parse.valid[0]?.content).not.toHaveProperty('source')
  })

  it('skips and names a card with a bad source', () => {
    const parse = ok(parseJson(file([{ ...phrase(ID_A, 1), source: 'Coach!' }, phrase(ID_B, 1)])))
    expect(parse.valid.map((c) => c.id)).toEqual([ID_B])
    expect(parse.invalid).toHaveLength(1)
    expect(parse.invalid[0]?.id).toBe(ID_A)
    expect(parse.invalid[0]?.reason.startsWith('source must be')).toBe(true)
  })

  it('reads a null source as none', () => {
    const parse = ok(parseJson(file([{ ...phrase(ID_A, 1), source: null }])))
    expect(parse.invalid).toEqual([])
    expect(parse.valid[0]?.deck).toBeUndefined()
  })

  it('ignores a file-level deck key', () => {
    const parse = ok(parseJson(file([{ ...phrase(ID_A, 1), deck: 'x' }])))
    expect(parse.valid).toHaveLength(1)
    expect(parse.valid[0]?.deck).toBeUndefined()
  })

  it('reads the updated example with a higher revision', () => {
    const parse = ok(parseFixture('updated.json'))
    expect(parse.valid.map((c) => c.revision)).toEqual([2, 1])
  })

  it('refuses an unknown format', () => {
    expect(parseFixture('unknown-version.json')).toEqual({ ok: false, reason: 'unknown_format' })
  })

  it('refuses a target other than en (I6)', () => {
    expect(parseJson(file([phrase(ID_A, 1)], { target: 'de' }))).toEqual({ ok: false, reason: 'wrong_target' })
  })

  it('refuses a file that is not an object', () => {
    for (const json of [null, 'x', 3, [], undefined]) expect(parseJson(json)).toEqual({ ok: false, reason: 'not_json' })
    expect(parseJson(file([]), {}).ok).toBe(false)
    expect(parseJson({ format: 'wordado-cards-1', target: 'en', l1: 'bg', cards: 'no' })).toEqual({ ok: false, reason: 'not_json' })
  })

  it('refuses more than 500 cards', () => {
    expect(parseFixture('too-large.json')).toEqual({ ok: false, reason: 'too_large' })
    expect(CARD_FILE_MAX).toBe(500)
  })

  it('accepts exactly 500 cards', () => {
    const cards = Array.from({ length: 500 }, (_, i) => phrase(`00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, 1, `p ${i}`))
    expect(ok(parseJson(file(cards))).valid).toHaveLength(500)
  })

  it('refuses an empty file', () => {
    expect(parseJson(file([]))).toEqual({ ok: false, reason: 'empty' })
  })

  it('refuses a file over 1 MB by byte length', () => {
    const cards = [phrase(ID_A, 1)]
    expect(parseJson(file(cards), { byteLength: CARD_FILE_MAX_BYTES }).ok).toBe(true)
    expect(parseJson(file(cards), { byteLength: CARD_FILE_MAX_BYTES + 1 })).toEqual({ ok: false, reason: 'too_large' })
  })

  it('warns but still reads a file written for another L1 (I6)', () => {
    const parse = ok(parseFixture('valid.json', 'de'))
    expect(parse.l1Mismatch).toBe(true)
    expect(parse.l1).toBe('bg')
    expect(parse.valid).toHaveLength(2)
  })

  it('skips and names invalid cards, and imports the rest', () => {
    const parse = ok(parseFixture('partly-invalid.json'))
    expect(parse.valid.map((c) => c.wordId)).toEqual([`u:${ID_A}`, `u:${ID_B}`])
    expect(parse.invalid.map((c) => [c.index, c.id])).toEqual([
      [1, '7d1e3b52-9c40-4a8e-b2f6-1a5c8e0d4f77'],
      [3, '9e4f6a18-2b73-4d05-8c91-6f0a3d7b5e22'],
    ])
    expect(parse.invalid.every((c) => c.reason.length > 0)).toBe(true)
  })

  it('ignores unknown fields', () => {
    const parse = ok(parseFixture('partly-invalid.json'))
    expect(parse.valid[0]?.content).toEqual({ type: 'phrase', text: 'raise a concern', meaning: 'изразявам притеснение' })
  })

  it('names a card that is not an object, or has no usable id', () => {
    const parse = ok(parseJson(file([phrase(ID_A, 1), 'x', { ...phrase('NOT-A-UUID', 1) }, { ...phrase(ID_B, 1), revision: 0 }])))
    expect(parse.valid).toHaveLength(1)
    expect(parse.invalid.map((c) => c.index)).toEqual([1, 2, 3])
    expect(parse.invalid[0]?.id).toBeUndefined()
    expect(parse.invalid[2]?.id).toBe(ID_B)
  })

  it('keeps the highest revision when an id repeats', () => {
    const parse = ok(parseJson(file([phrase(ID_A, 2, 'second'), phrase(ID_B, 1), phrase(ID_A, 3, 'third'), phrase(ID_A, 1, 'first')])))
    expect(parse.valid.map((c) => [c.wordId, c.revision])).toEqual([
      [`u:${ID_A}`, 3],
      [`u:${ID_B}`, 1],
    ])
    expect(parse.valid[0]?.content).toMatchObject({ text: 'third' })
  })
})

describe('previewImport', () => {
  const w = (id: string): WordId => `u:${id}`
  const ID_C = '7d1e3b52-9c40-4a8e-b2f6-1a5c8e0d4f77'
  const parseOf = (cards: unknown[]) => ok(parseJson(file(cards)))
  const ctx = (over: Partial<Parameters<typeof previewImport>[1]> = {}): Parameters<typeof previewImport>[1] => ({
    existing: new Map(),
    courseText: () => null,
    foldText,
    keepBoth: new Set(),
    restore: new Set(),
    ...over,
  })
  const statusOf = (rows: readonly { wordId: WordId; status: string }[], id: string) => rows.find((r) => r.wordId === w(id))?.status

  it('marks a card new', () => {
    const preview = previewImport(parseOf([phrase(ID_A, 1)]), ctx())
    expect(preview.rows).toEqual([{ wordId: w(ID_A), status: 'new', revision: 1 }])
    expect(preview.counts).toMatchObject({ new: 1, updated: 0, invalid: 0 })
    expect(preview.liveAfter).toBe(1)
    expect(preview.overLimit).toBe(false)
  })

  it('marks a lower or equal revision unchanged (I4) and a higher one updated', () => {
    const existing = new Map([
      [w(ID_A), { revision: 2, deleted: false, text: 'raise a concern' }],
      [w(ID_B), { revision: 1, deleted: false, text: 'other' }],
      [w(ID_C), { revision: 3, deleted: false, text: 'third' }],
    ])
    const preview = previewImport(parseOf([phrase(ID_A, 2), phrase(ID_B, 2, 'other'), phrase(ID_C, 1, 'third')]), ctx({ existing }))
    expect(statusOf(preview.rows, ID_A)).toBe('unchanged')
    expect(preview.rows.find((r) => r.wordId === w(ID_B))).toMatchObject({ status: 'updated', revision: 2, existingRevision: 1 })
    expect(statusOf(preview.rows, ID_C)).toBe('unchanged')
    expect(preview.liveAfter).toBe(3)
  })

  it('previews a higher revision that only changes source as updated', () => {
    const existing = new Map([[w(ID_A), { revision: 1, deleted: false, text: 'raise a concern' }]])
    const preview = previewImport(parseOf([{ ...phrase(ID_A, 2), source: 'coach' }]), ctx({ existing }))
    expect(statusOf(preview.rows, ID_A)).toBe('updated')
  })

  it('skips a card deleted in Wordado unless it is restored', () => {
    const existing = new Map([[w(ID_A), { revision: 1, deleted: true, text: 'raise a concern' }]])
    const skipped = previewImport(parseOf([phrase(ID_A, 1)]), ctx({ existing }))
    expect(skipped.rows[0]).toMatchObject({ status: 'deleted', existingRevision: 1 })
    expect(skipped.liveAfter).toBe(0)
    const restored = previewImport(parseOf([phrase(ID_A, 1)]), ctx({ existing, restore: new Set([w(ID_A)]) }))
    expect(restored.rows[0]?.status).toBe('deleted')
    expect(restored.liveAfter).toBe(1)
  })

  it('flags a likely duplicate by folded text, skipped unless keep-both (I4b)', () => {
    const existing = new Map([[w(ID_B), { revision: 1, deleted: false, text: 'Raise a Cóncern' }]])
    const preview = previewImport(parseOf([{ ...phrase(ID_A, 1), source: 'deck:x' }]), ctx({ existing }))
    expect(preview.rows[0]).toMatchObject({ status: 'duplicate', duplicateOfWordId: w(ID_B) })
    expect(preview.liveAfter).toBe(1)
    const both = previewImport(parseOf([{ ...phrase(ID_A, 1), source: 'deck:x' }]), ctx({ existing, keepBoth: new Set([w(ID_A)]) }))
    expect(both.rows[0]?.status).toBe('duplicate')
    expect(both.liveAfter).toBe(2)
  })

  it('does not call a deleted card a duplicate', () => {
    const existing = new Map([[w(ID_B), { revision: 1, deleted: true, text: 'raise a concern' }]])
    expect(previewImport(parseOf([phrase(ID_A, 1)]), ctx({ existing })).rows[0]?.status).toBe('new')
  })

  it('marks a course match but imports it', () => {
    const preview = previewImport(parseOf([phrase(ID_A, 1)]), ctx({ courseText: (t) => (t === 'raise a concern' ? 'e42' : null) }))
    expect(preview.rows[0]).toMatchObject({ status: 'course_match', courseEntryId: 'e42' })
    expect(preview.liveAfter).toBe(1)
  })

  it('counts invalid cards from the parse, with their reasons', () => {
    const { json, byteLength } = fixture('partly-invalid.json')
    const parse = ok(parseCardFile(json, { byteLength, learnerL1: 'bg' }))
    const preview = previewImport(parse, ctx())
    expect(preview.counts).toMatchObject({ new: 2, invalid: 2 })
    expect(preview.rows.filter((r) => r.status === 'invalid').every((r) => (r.reason ?? '') !== '')).toBe(true)
    expect(preview.rows).toHaveLength(4)
    expect(preview.l1Mismatch).toBe(false)
  })

  it('carries the l1 mismatch', () => {
    const parse = ok(parseJson(file([phrase(ID_A, 1)]), { learnerL1: 'de' }))
    expect(previewImport(parse, ctx()).l1Mismatch).toBe(true)
  })

  it('refuses the whole import above 2000 live cards (INV2)', () => {
    const existing = new Map<WordId, { revision: number; deleted: boolean; text: string }>()
    for (let i = 0; i < MAX_PERSONAL_CARDS - 1; i++) existing.set(`u:e${i}`, { revision: 1, deleted: false, text: `t${i}` })
    const fits = previewImport(parseOf([phrase(ID_A, 1)]), ctx({ existing }))
    expect(fits.liveAfter).toBe(MAX_PERSONAL_CARDS)
    expect(fits.overLimit).toBe(false)
    const over = previewImport(parseOf([phrase(ID_A, 1), phrase(ID_B, 1, 'other')]), ctx({ existing }))
    expect(over.liveAfter).toBe(MAX_PERSONAL_CARDS + 1)
    expect(over.overLimit).toBe(true)
  })

  it('a re-import changes nothing (INV4)', () => {
    const parse = ok(parseFixture('valid.json'))
    const first = previewImport(parse, ctx())
    expect(first.counts.new).toBe(2)
    const existing = new Map(parse.valid.map((c) => [c.wordId, { revision: c.revision, deleted: false, text: 'x', type: c.content.type }] as const))
    const second = previewImport(parse, ctx({ existing }))
    expect(second.counts.unchanged).toBe(2)
    expect(second.rows.every((r) => r.status === 'unchanged')).toBe(true)
    expect(second.liveAfter).toBe(2)
  })

  it('rejects a type change on update (INV5)', () => {
    const existing = new Map([[w(ID_A), { revision: 1, deleted: false, text: 'x', type: 'error' as const }]])
    const preview = previewImport(parseOf([phrase(ID_A, 2)]), ctx({ existing }))
    expect(preview.rows[0]).toMatchObject({ status: 'invalid' })
    expect(preview.rows[0]?.reason).toMatch(/type/)
    expect(preview.liveAfter).toBe(1)
  })
})

describe('topic and createdAt in a card file', () => {
  const parseOne = (card: Record<string, unknown>) => ok(parseCardFile(file([card]), { byteLength: 100, learnerL1: 'bg' }))
  it("keeps a card's topic from the file", () => {
    expect(ok(parseFixture('valid.json')).valid.find((c) => c.id === ID_A)?.content).toMatchObject({ topic: 'travel' })
    expect(parseOne({ ...phrase(ID_A, 1), topic: 'work' }).valid[0]?.content).toMatchObject({ topic: 'work' })
  })
  it('ignores a createdAt in the file', () => {
    const parsed = parseOne({ ...phrase(ID_A, 1), createdAt: 'bad' })
    expect(parsed.invalid).toEqual([])
    expect(parsed.valid).toHaveLength(1)
    expect(JSON.stringify(parsed.valid[0])).not.toContain('createdAt')
  })
  it('an old file without topics still reads', () => {
    const parsed = parseOne(phrase(ID_A, 1))
    expect(parsed.valid).toHaveLength(1)
    expect(parsed.valid[0]?.content).not.toHaveProperty('topic')
  })
})
