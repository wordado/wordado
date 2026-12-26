import { userWordId, type Card, type ReviewState, type WordId } from '@wordado/core'
import { describe, expect, it } from 'vitest'
import { cardOptions, filterCards, groupCards, initiallyOpen, NO_GROUP_KEY, pageGroups, pageRows, sortCards, type CardListFilters } from './cardList'

const card = (id: string, over: { text?: string; topic?: string; deck?: string; createdAt?: number; type?: 'phrase' | 'error' } = {}): Card => ({
  wordId: userWordId(id),
  content:
    over.type === 'error'
      ? { type: 'error', prompt: 'p', answer: over.text ?? id, mistake: 'm', rule: 'r', ...(over.topic ? { topic: over.topic } : {}) }
      : { type: 'phrase', text: over.text ?? id, meaning: 'meaning', ...(over.topic ? { topic: over.topic } : {}) },
  source: 'manual',
  ...(over.deck ? { deck: over.deck } : {}),
  ...(over.createdAt !== undefined ? { createdAt: over.createdAt } : {}),
  l1: 'de',
  revision: 1,
  editedFields: [],
}) as Card

const state = (lastReviewDay: number, stability: number): ReviewState => ({ lastReviewDay, stability, difficulty: 5 }) as unknown as ReviewState
const mapOf = (cards: Card[]) => new Map<WordId, Card>(cards.map((c) => [c.wordId, c]))
const names = (cards: readonly Card[]) => cards.map((c) => (c.content.type === 'phrase' ? c.content.text : c.content.answer))
const none: CardListFilters = { query: '', type: 'all', stage: 'all', topic: 'all', deck: 'all' }
const ctx = (states: Map<WordId, ReviewState>, served: WordId[] = []) => ({ states, served: new Set(served), retention: 0.9 })

describe('sortCards', () => {
  it("due first: today's cards, then by due day, then new; ties A–Z", () => {
    const [today, soon, later, newB, newA] = [card('t', { text: 'today' }), card('s', { text: 'soon' }), card('l', { text: 'later' }), card('nb', { text: 'b new' }), card('na', { text: 'a new' })]
    const states = new Map<WordId, ReviewState>([
      [today.wordId, state(10, 30)],
      [soon.wordId, state(10, 1)],
      [later.wordId, state(10, 30)],
    ])
    expect(names(sortCards([newB, later, newA, soon, today], 'due', ctx(states, [today.wordId])))).toEqual(['today', 'soon', 'later', 'a new', 'b new'])
  })

  it('newest first, cards without createdAt last', () => {
    const list = [card('a', { text: 'old', createdAt: 1 }), card('b', { text: 'none' }), card('c', { text: 'new', createdAt: 5 })]
    expect(names(sortCards(list, 'newest', ctx(new Map())))).toEqual(['new', 'old', 'none'])
  })

  it('A–Z by phrase or answer, ignoring case', () => {
    const list = [card('a', { text: 'banana' }), card('b', { text: 'Cherry', type: 'error' }), card('c', { text: 'apple' })]
    expect(names(sortCards(list, 'az', ctx(new Map())))).toEqual(['apple', 'banana', 'Cherry'])
  })

  it('by stage from new to mature', () => {
    const [n, l, y, m] = [card('n', { text: 'n' }), card('l', { text: 'l' }), card('y', { text: 'y' }), card('m', { text: 'm' })]
    const states = new Map<WordId, ReviewState>([
      [l.wordId, state(1, 1)],
      [y.wordId, state(1, 5)],
      [m.wordId, state(1, 30)],
    ])
    expect(names(sortCards([m, y, l, n], 'stage', ctx(states)))).toEqual(['n', 'l', 'y', 'm'])
  })
})

describe('groupCards', () => {
  it('groups by topic across spelling variants, labelled by the most common spelling, no-topic last', () => {
    const cards = [card('a', { topic: 'travel' }), card('b', { topic: 'Travel' }), card('c', { topic: 'Travel ' }), card('d'), card('e', { topic: 'Banking' })]
    const options = cardOptions(mapOf(cards))
    expect(options.topics).toEqual([
      { key: 'banking', label: 'Banking', count: 1 },
      { key: 'travel', label: 'Travel', count: 3 },
    ])
    expect(options.untopiced).toBe(1)
    const groups = groupCards(cards, 'topic', options)
    expect(groups.map((g) => [g.label, g.cards.length])).toEqual([['Banking', 1], ['Travel', 3], [null, 1]])
    expect(groups[2]!.key).toBe(NO_GROUP_KEY)
  })

  it('groups by deck, own cards last', () => {
    const cards = [card('a'), card('b', { deck: 'zeta' }), card('c', { deck: 'alpha' })]
    const options = cardOptions(mapOf(cards))
    expect(options.decks).toEqual([{ deck: 'alpha', count: 1 }, { deck: 'zeta', count: 1 }])
    expect(options.ownCards).toBe(1)
    expect(groupCards(cards, 'deck', options).map((g) => g.label)).toEqual(['alpha', 'zeta', null])
  })
})

describe('pageRows', () => {
  const group = (key: string, n: number) => ({ key, label: key, cards: Array.from({ length: n }, (_, i) => card(`${key}${i}`)) })
  it('spends the budget on open groups only and says when more is left', () => {
    const groups = [group('a', 3), group('b', 3), group('c', 3)]
    const first = pageRows(groups, new Set(['a', 'c']), 4)
    expect(first.groups.map((g) => [g.key, g.open, g.cards.length])).toEqual([['a', true, 3], ['b', false, 0], ['c', true, 1]])
    expect(first.more).toBe(true)
    const all = pageRows(groups, new Set(['a', 'c']), 50)
    expect(all.more).toBe(false)
    expect(all.groups).toHaveLength(3)
    expect(pageRows(groups, new Set(), 1).more).toBe(false)
    expect(pageRows(groups, new Set(['a']), 3).groups.map((g) => g.key)).toEqual(['a'])
    expect(pageRows(groups, new Set(['a']), 3).more).toBe(true)
  })

  it('shows an ungrouped list open', () => {
    const paged = pageRows([group('', 5)], new Set(), 2)
    expect(paged.groups[0]!.cards).toHaveLength(2)
    expect(paged.more).toBe(true)
  })
})

describe('pageGroups', () => {
  const group = (key: string, n: number) => ({ key, label: key, cards: Array.from({ length: n }, (_, i) => card(`${key}${i}`)) })
  it('shows every heading and pages each open group on its own', () => {
    const groups = [group('a', 5), group('b', 2), group('c', 9)]
    const paged = pageGroups(groups, new Set(['a', 'b', 'c']), new Map([['c', 8]]), 3)
    expect(paged.map((g) => [g.key, g.count, g.cards.length, g.more])).toEqual([['a', 5, 3, true], ['b', 2, 2, false], ['c', 9, 8, true]])
  })

  it('gives a folded group no cards and no more', () => {
    const paged = pageGroups([group('a', 5)], new Set(), new Map([['a', 4]]), 3)
    expect(paged).toHaveLength(1)
    expect(paged[0]).toMatchObject({ open: false, more: false, count: 5 })
    expect(paged[0]!.cards).toHaveLength(0)
  })
})

describe('initiallyOpen', () => {
  const group = (key: string, n: number) => ({ key, label: key, cards: Array.from({ length: n }, (_, i) => card(`${key}${i}`)) })
  it('opens groups in order until the budget is drawn', () => {
    const groups = [group('a', 4), group('b', 3), group('c', 5), group('d', 5)]
    expect([...initiallyOpen(groups, 10)]).toEqual(['a', 'b', 'c'])
    expect([...initiallyOpen(groups, 4)]).toEqual(['a'])
  })

  it('always opens the first group, even a long one', () => {
    expect([...initiallyOpen([group('a', 100), group('b', 1)], 10)]).toEqual(['a'])
    expect([...initiallyOpen([], 10)]).toEqual([])
  })
})

describe('filterCards', () => {
  it('runs over all 2000 cards', () => {
    const cards = Array.from({ length: 2000 }, (_, i) => card(`c${i}`, { text: `phrase ${i === 1999 ? 'zebra' : 'plain'} ${i}` }))
    const found = filterCards(mapOf(cards), new Map(), { ...none, query: 'zebra' })
    expect(found).toHaveLength(1)
    expect(found[0]!.wordId).toBe(cards[1999]!.wordId)
  })

  it('filters by type, stage, topic and deck', () => {
    const a = card('a', { topic: 'Travel', deck: 'd1' })
    const b = card('b', { type: 'error' })
    const states = new Map<WordId, ReviewState>([[a.wordId, state(1, 30)]])
    const all = mapOf([a, b])
    expect(names(filterCards(all, states, { ...none, type: 'error' }))).toEqual(['b'])
    expect(names(filterCards(all, states, { ...none, stage: 'mature' }))).toEqual(['a'])
    expect(names(filterCards(all, states, { ...none, topic: { key: 'travel' } }))).toEqual(['a'])
    expect(names(filterCards(all, states, { ...none, topic: 'none' }))).toEqual(['b'])
    expect(names(filterCards(all, states, { ...none, deck: 'none' }))).toEqual(['b'])
    expect(names(filterCards(all, states, { ...none, deck: { deck: 'd1' } }))).toEqual(['a'])
  })
})
