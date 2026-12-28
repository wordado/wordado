import type { Card, ReviewState, SessionPlan, Settings, WordFlag, WordId } from '@wordado/core'
import { DEFAULT_SETTINGS, userWordId } from '@wordado/core'
import { describe, expect, it } from 'vitest'
import { cardStats } from './cardStats'

const TODAY = 20000

function phrase(n: number): [WordId, Card] {
  const wordId = userWordId(`p${n}`)
  return [wordId, { wordId, content: { type: 'phrase', text: `t${n}`, meaning: 'm' } } as unknown as Card]
}
function mistake(n: number): [WordId, Card] {
  const wordId = userWordId(`e${n}`)
  return [wordId, { wordId, content: { type: 'error', prompt: 'p', answer: 'a' } } as unknown as Card]
}
function state(wordId: WordId, over: Partial<ReviewState> = {}): ReviewState {
  return { wordId, stability: 1, difficulty: 5, introducedTs: 0, introducedDay: TODAY - 5, lastReviewTs: 0, lastReviewDay: TODAY - 1, lastGrade: 3, reps: 2, lapses: 0, passedOnLaterDay: false, ...over } as ReviewState
}
function plan(over: Partial<SessionPlan> = {}): SessionPlan {
  return { reviews: [], newWords: [], backlogTotal: 0, newWordsPaused: false, ...over }
}
function snap(cards: [WordId, Card][], p: SessionPlan | null, states: [WordId, ReviewState][] = [], flags: [WordId, WordFlag][] = [], settings: Partial<Settings> = {}) {
  return { cards: new Map(cards), states: new Map(states), flags: new Map(flags), plan: p, settings: { ...DEFAULT_SETTINGS, ...settings } }
}
function inDeck([wordId, card]: [WordId, Card], deck: string): [WordId, Card] {
  return [wordId, { ...card, deck }]
}

describe('cardStats', () => {
  it('counts cards by type and stage', () => {
    const [a, ca] = phrase(1)
    const [b, cb] = phrase(2)
    const [c, cc] = mistake(1)
    const stats = cardStats(snap([[a, ca], [b, cb], [c, cc]], plan(), [[a, state(a)]]), TODAY)
    expect(stats.total).toBe(3)
    expect(stats.phrases).toBe(2)
    expect(stats.mistakes).toBe(1)
    expect(stats.stages.learning).toBe(1)
    expect(stats.stages.new).toBe(2)
  })

  it('counts as due the cards today\'s plan serves', () => {
    const [a, ca] = phrase(1)
    const [c, cc] = mistake(1)
    const cards: [WordId, Card][] = [[a, ca], [c, cc]]
    const stats = cardStats(snap(cards, plan({ reviews: [a], newWords: [c] })), TODAY)
    expect(stats.due).toBe(2)
    expect(stats.mistakesDue).toBe(1)
    expect(cardStats(snap(cards, plan({ reviews: [a], newWords: [a] })), TODAY).due).toBe(1)
    expect(cardStats(snap(cards, null), TODAY).due).toBe(0)
  })

  it('counts started, total and due per deck, sorted by deck name', () => {
    const [a, ca] = phrase(1)
    const [b, cb] = phrase(2)
    const [c, cc] = phrase(3)
    const [d, cd] = phrase(4)
    const inDeck = (card: Card, deck: string): Card => ({ ...card, deck }) as unknown as Card
    const cards: [WordId, Card][] = [[a, inDeck(ca, 'b-deck')], [b, inDeck(cb, 'b-deck')], [c, inDeck(cc, 'A-deck')], [d, cd]]
    const stats = cardStats(snap(cards, plan({ reviews: [a], newWords: [c] }), [[a, state(a)], [b, state(b)]], [], { studyDecks: ['b-deck'] }), TODAY)
    expect(stats.decks).toEqual([
      { deck: 'A-deck', total: 1, started: 0, due: 1, inDailyStudy: false },
      { deck: 'b-deck', total: 2, started: 2, due: 1, inDailyStudy: true },
    ])
  })

  it('orders decks by their label', () => {
    const inDeck = (n: number, deck: string): [WordId, Card] => {
      const [id, c] = phrase(n)
      return [id, { ...c, deck } as unknown as Card]
    }
    const cards = [inDeck(1, 'deck:zeta'), inDeck(2, 'coach'), inDeck(3, 'deck:basics')]
    expect(cardStats(snap(cards, plan()), TODAY).decks.map((d) => d.deck)).toEqual(['deck:basics', 'coach', 'deck:zeta'])
  })

  it('counts own cards (no deck) apart from decks', () => {
    const [a, ca] = phrase(1)
    const [b, cb] = phrase(2)
    const [c, cc] = phrase(3)
    const cards: [WordId, Card][] = [[a, ca], [b, cb], [c, { ...cc, deck: 'x' } as unknown as Card]]
    const stats = cardStats(snap(cards, plan({ reviews: [b] }), [[a, state(a)], [c, state(c)]]), TODAY)
    expect(stats.own).toEqual({ total: 2, started: 1, due: 1 })
    expect(stats.started).toBe(2)
  })

  it('counts started mistakes', () => {
    const [a, ca] = phrase(1)
    const [e1, c1] = mistake(1)
    const [e2, c2] = mistake(2)
    const stats = cardStats(snap([[a, ca], [e1, c1], [e2, c2]], plan(), [[a, state(a)], [e1, state(e1)]]), TODAY)
    expect(stats.mistakesStarted).toBe(1)
    expect(stats.started).toBe(2)
  })

  it('a learner with no cards has no decks and zero own cards', () => {
    const stats = cardStats(snap([], plan()), TODAY)
    expect(stats.decks).toEqual([])
    expect(stats.own).toEqual({ total: 0, started: 0, due: 0 })
    expect(stats.started).toBe(0)
  })

  it('says none came up when new cards wait and the plan serves none', () => {
    const [a, ca] = phrase(1)
    expect(cardStats(snap([[a, ca]], plan(), [], [], { newCardLimit: 0 }), TODAY).notServed).toBe('limit')
    expect(cardStats(snap([[a, ca]], plan({ newWordsPaused: true })), TODAY).notServed).toBe('paused')
    expect(cardStats(snap([[a, ca]], plan()), TODAY).notServed).toBeNull()
  })

  it('stays silent when every waiting card sits in a deck not in study', () => {
    const basics = inDeck(phrase(1), 'basics')
    const travel = inDeck(phrase(2), 'travel')
    expect(cardStats(snap([basics, travel], plan(), [], [], { newCardLimit: 0 }), TODAY).notServed).toBeNull()
  })

  it('says limit when a listed deck waits, and marks which decks are in daily study', () => {
    const basics = inDeck(phrase(1), 'basics')
    const travel = inDeck(phrase(2), 'travel')
    const some = cardStats(snap([basics, travel], plan(), [], [], { newCardLimit: 0, studyDecks: ['travel'] }), TODAY)
    expect(some.notServed).toBe('limit')
    expect(some.decks.map((d) => [d.deck, d.inDailyStudy])).toEqual([['basics', false], ['travel', true]])
    expect(cardStats(snap([basics], plan()), TODAY).decks[0]!.inDailyStudy).toBe(false)
  })

  it('says nothing once a card was introduced today, or when the plan serves one, or with no cards, or when every card is started', () => {
    const [a, ca] = phrase(1)
    const [b, cb] = phrase(2)
    expect(cardStats(snap([[a, ca], [b, cb]], plan(), [[a, state(a, { introducedDay: TODAY })]]), TODAY).notServed).toBeNull()
    expect(cardStats(snap([[a, ca]], plan({ newWords: [a] })), TODAY).notServed).toBeNull()
    expect(cardStats(snap([], plan()), TODAY).notServed).toBeNull()
    expect(cardStats(snap([[a, ca]], plan(), [[a, state(a)]]), TODAY).notServed).toBeNull()
    expect(cardStats(snap([[a, ca]], null), TODAY).notServed).toBeNull()
  })
})
