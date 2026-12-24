import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { CARD_FILE_FORMAT, CARD_FILE_MAX_BYTES, parseCardFile, previewImport } from '../core/src/cardFormat'
import { CARD_LIMITS, isCardDeck } from '../core/src/card'
import { foldText } from '../core/src/search'

const DECKS = ['collocations-a2', 'collocations-b1', 'collocations-b2', 'phrasal-verbs-a2', 'phrasal-verbs-b1', 'phrasal-verbs-b2']
const TOPICS = [
  'daily life', 'home', 'food', 'travel', 'work', 'study', 'money', 'shopping', 'health', 'feelings',
  'people', 'communication', 'time', 'free time', 'opinions', 'problems',
]
const EXPECTED_CARDS = 60
const MAX_COLLOCATIONS = 3
const KEY_ORDER = ['id', 'revision', 'type', 'source', 'text', 'meaning', 'example', 'collocations', 'register', 'topic', 'note']
const REQUIRED = ['id', 'revision', 'type', 'source', 'text', 'meaning', 'example', 'collocations', 'topic', 'note']
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const CYRILLIC = /[\u0400-\u04ff]/
const MARKUP = /<\/?[a-z]|&[a-z]+;|\*\*|`|\]\(|^#|^- /i
const NAME_ALLOW = new Set([
  'I', 'English', 'Bulgarian', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday',
  'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December',
])
const FIXTURE_TEXT = 'raise a concern'

type Raw = Record<string, unknown> & { id: string; text: string; meaning: string; example: string; collocations: string[]; note: string; topic: string }
interface Loaded { raw: string; json: { format: string; target: string; l1: string; exportedAt: string; cards: Raw[] } }

const load = (stem: string): Loaded => {
  const raw = readFileSync(new URL(`./wordado-cards-1/${stem}.json`, import.meta.url), 'utf8')
  return { raw, json: JSON.parse(raw) }
}
const strings = (card: Raw): string[] => [card.text, card.meaning, card.example, card.note, card.topic, ...card.collocations, ...(typeof card['register'] === 'string' ? [card['register']] : [])]

describe.each(DECKS)('%s', (stem) => {
  const { raw, json } = load(stem)
  const cards = json.cards

  it('header', () => {
    expect(Buffer.byteLength(raw, 'utf8')).toBeLessThan(CARD_FILE_MAX_BYTES)
    expect(raw.charCodeAt(0)).not.toBe(0xfeff)
    expect(json.format).toBe(CARD_FILE_FORMAT)
    expect(json.target).toBe('en')
    expect(json.l1).toBe('bg')
    expect(json.exportedAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/)
    expect(Number.isNaN(Date.parse(json.exportedAt))).toBe(false)
  })

  it('parses with 60 valid cards and nothing skipped', () => {
    const parse = parseCardFile(json, { byteLength: Buffer.byteLength(raw, 'utf8'), learnerL1: 'bg' })
    expect(parse.ok).toBe(true)
    if (!parse.ok) return
    expect(parse.l1Mismatch).toBe(false)
    expect(parse.invalid).toEqual([])
    expect(cards.length).toBe(EXPECTED_CARDS)
    expect(parse.valid.length).toBe(cards.length)
    const topics: Record<string, number> = {}
    for (const card of cards) topics[card.topic] = (topics[card.topic] ?? 0) + 1
    console.log(`${stem}: cards ${cards.length}, invalid ${parse.invalid.length}, bytes ${Buffer.byteLength(raw, 'utf8')}, topics ${JSON.stringify(topics)}`)
  })

  it('previews as 60 new cards', () => {
    const parse = parseCardFile(json, { byteLength: Buffer.byteLength(raw, 'utf8'), learnerL1: 'bg' })
    if (!parse.ok) throw new Error('parse failed')
    const preview = previewImport(parse, { existing: new Map(), courseText: () => null, foldText, keepBoth: new Set(), restore: new Set() })
    expect(preview.counts.new).toBe(EXPECTED_CARDS)
    expect(Object.entries(preview.counts).filter(([status, n]) => status !== 'new' && n !== 0)).toEqual([])
    expect(preview.overLimit).toBe(false)
  })

  it('card fields', () => {
    for (const card of cards) {
      const keys = Object.keys(card)
      expect(keys.filter((key) => !KEY_ORDER.includes(key)), card.text).toEqual([])
      expect(REQUIRED.filter((key) => !keys.includes(key)), card.text).toEqual([])
      expect(card['type']).toBe('phrase')
      expect(card['revision']).toBe(1)
      expect(card.id).toMatch(UUID_V4)
      expect(card['source']).toBe(`deck:${stem}`)
      expect(isCardDeck(card['source'])).toBe(true)
      expect(card.text.length).toBeLessThanOrEqual(CARD_LIMITS.text)
      expect(card.meaning.length).toBeLessThanOrEqual(CARD_LIMITS.meaning)
      expect(card.example.length).toBeLessThanOrEqual(CARD_LIMITS.example)
      expect(card.note.length).toBeLessThanOrEqual(CARD_LIMITS.note)
      expect(card.topic.length).toBeLessThanOrEqual(CARD_LIMITS.topic)
      expect(card.collocations.length, card.text).toBeGreaterThanOrEqual(1)
      expect(card.collocations.length, card.text).toBeLessThanOrEqual(MAX_COLLOCATIONS)
      for (const c of card.collocations) expect(c.length).toBeLessThanOrEqual(CARD_LIMITS.collocation)
      expect(card.collocations, card.text).not.toContain(card.text)
      expect(new Set(card.collocations).size, card.text).toBe(card.collocations.length)
      if ('register' in card) expect(['formal', 'informal']).toContain(card['register'])
      expect(TOPICS, card.text).toContain(card.topic)
      for (const s of strings(card)) {
        expect(s, card.text).toBe(s.trim())
        expect(s, card.text).not.toMatch(/ {2}|\n/)
        expect(s.length, card.text).toBeGreaterThan(0)
      }
    }
  })

  it('script and plain text', () => {
    for (const card of cards) {
      expect(card.meaning, card.text).toMatch(CYRILLIC)
      expect(card.meaning, card.text).not.toMatch(/[A-Za-z]/)
      for (const s of [card.text, card.example, card.note, ...card.collocations]) expect(s, card.text).not.toMatch(CYRILLIC)
      for (const s of strings(card)) expect(s, card.text).not.toMatch(MARKUP)
      expect(card.example, card.text).toMatch(/[.?!]$/)
    }
  })

  it('no names in examples', () => {
    for (const card of cards) {
      const words = card.example.split(/\s+/)
      words.forEach((word, i) => {
        const bare = word.replace(/^[^A-Za-z]+|[^A-Za-z]+$/g, '')
        if (!/^[A-Z]/.test(bare) || NAME_ALLOW.has(bare.replace(/'.*$/, '').replace(/(day|days)s$/, '$1'))) return
        const prev = words[i - 1] ?? ''
        if (i === 0 || /[.?!]$/.test(prev)) return
        throw new Error(`${stem}: "${card.text}" has a capitalised word "${bare}" in the example`)
      })
    }
  })

  it('unique ids and texts within the file', () => {
    expect(new Set(cards.map((c) => c.id)).size).toBe(cards.length)
    expect(new Set(cards.map((c) => foldText(c.text))).size).toBe(cards.length)
  })
})

describe('across all six files', () => {
  it('unique ids and texts across all six files', () => {
    const all = DECKS.flatMap((stem) => load(stem).json.cards)
    expect(all.length).toBe(DECKS.length * EXPECTED_CARDS)
    expect(new Set(all.map((c) => c.id)).size).toBe(all.length)
    const folded = all.map((c) => foldText(c.text))
    expect(new Set(folded).size).toBe(all.length)
    expect(folded).not.toContain(FIXTURE_TEXT)
    const coll = new Set(DECKS.filter((s) => s.startsWith('collocations')).flatMap((s) => load(s).json.cards.map((c) => foldText(c.text))))
    const pv = DECKS.filter((s) => s.startsWith('phrasal')).flatMap((s) => load(s).json.cards.map((c) => foldText(c.text)))
    expect(pv.filter((t) => coll.has(t))).toEqual([])
  })
})

describe('README', () => {
  it('sample matches the decks', () => {
    const readme = readFileSync(new URL('./README.md', import.meta.url), 'utf8')
    const section = readme.split('## Sample for a teacher check')[1]
    expect(section).toBeDefined()
    const blocks = section!.split(/^### /m).slice(1)
    expect(blocks.map((b) => b.split('\n')[0]!.trim()).sort()).toEqual(DECKS.map((s) => `${s}.json`).sort())
    for (const block of blocks) {
      const [heading, ...lines] = block.split('\n')
      const stem = heading!.trim().replace(/\.json$/, '')
      const bullets = lines.filter((l) => l.startsWith('- '))
      expect(bullets.length, stem).toBe(5)
      const cards = load(stem).json.cards
      for (const bullet of bullets) {
        const [text, meaning] = bullet.slice(2).split(' — ')
        expect(cards.some((c) => c.text === text && c.meaning === meaning), `${stem}: ${bullet}`).toBe(true)
      }
    }
  })
})
