import type { Card, ReviewState, SessionPlan, WordFlag, WordId } from '@wordado/core'
import { userWordId } from '@wordado/core'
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
function snap(cards: [WordId, Card][], p: SessionPlan | null, states: [WordId, ReviewState][] = [], flags: [WordId, WordFlag][] = []) {
  return { cards: new Map(cards), states: new Map(states), flags: new Map(flags), plan: p }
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

  it('says none came up when new cards wait and the plan serves none', () => {
    const [a, ca] = phrase(1)
    expect(cardStats(snap([[a, ca]], plan()), TODAY).notServed).toBe('shared')
    expect(cardStats(snap([[a, ca]], plan({ newWordsPaused: true })), TODAY).notServed).toBe('paused')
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
