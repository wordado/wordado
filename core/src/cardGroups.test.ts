import { describe, expect, it } from 'vitest'
import type { Card } from './card'
import { cardCollator, cardInDailyStudy, cardSubsetScopeId, cardTopic, cardTopicKey, compareDecks, deckLabel, inCardSubset, parseCardSubsetScopeId } from './cardGroups'
import { userWordId } from './wordId'

const card = (topic?: string, deck?: string): Card => ({
  wordId: userWordId('x'),
  content: { type: 'phrase', text: 'a', meaning: 'b', ...(topic !== undefined ? { topic } : {}) },
  source: 'manual',
  ...(deck !== undefined ? { deck } : {}),
  l1: 'de',
  revision: 1,
  editedFields: [],
})

describe('cardGroups', () => {
  it('folds case and spaces into one key', () => {
    expect(cardTopicKey('  Business   TRAVEL ')).toBe('business travel')
    expect(cardTopicKey('Travel')).toBe(cardTopicKey('travel '))
  })

  it('has no topic for empty or blank', () => {
    expect(cardTopic(card())).toBeUndefined()
    expect(cardTopic(card(''))).toBeUndefined()
    expect(cardTopic(card('   '))).toBeUndefined()
    expect(cardTopic(card(' Travel '))).toBe('Travel')
  })

  it('matches a subset by topic key, deck, or both', () => {
    const c = card('Business Travel', 'coach')
    expect(inCardSubset(c, { topic: 'business travel' })).toBe(true)
    expect(inCardSubset(c, { topic: 'other' })).toBe(false)
    expect(inCardSubset(c, { deck: 'coach' })).toBe(true)
    expect(inCardSubset(c, { deck: 'x' })).toBe(false)
    expect(inCardSubset(c, { topic: 'business travel', deck: 'coach' })).toBe(true)
    expect(inCardSubset(c, { topic: 'business travel', deck: 'x' })).toBe(false)
    expect(inCardSubset(card(), { topic: 'a' })).toBe(false)
    expect(inCardSubset(c, {})).toBe(true)
  })

  it('own keeps only cards with no deck', () => {
    expect(inCardSubset(card(), { own: true })).toBe(true)
    expect(inCardSubset(card('Travel'), { own: true })).toBe(true)
    expect(inCardSubset(card(undefined, 'coach'), { own: true })).toBe(false)
  })

  it('round-trips a subset through its scope id', () => {
    for (const s of [{ deck: 'deck:a-b' }, { topic: 'business travel' }, { deck: 'coach', topic: 'a b' }]) {
      expect(parseCardSubsetScopeId(cardSubsetScopeId(s))).toEqual(s)
    }
    expect(cardSubsetScopeId({ deck: 'coach' })).toBe('deck:coach')
    expect(cardSubsetScopeId({ topic: 't' })).toBe('topic:t')
    expect(cardSubsetScopeId({ deck: 'd', topic: 't' })).toBe('deck:d|topic:t')
    expect(cardSubsetScopeId({})).toBe('cards')
    expect(cardSubsetScopeId({ own: true })).toBe('own')
    expect(parseCardSubsetScopeId('own')).toEqual({ own: true })
    expect(parseCardSubsetScopeId('own|topic:t')).toBeNull()
    for (const bad of ['cards', 'mistakes', 'junk', '', 'deck:', 'topic:']) expect(parseCardSubsetScopeId(bad)).toBeNull()
  })
})

describe('cardInDailyStudy', () => {
  it('cardInDailyStudy: own cards always, a deck only when listed', () => {
    expect(cardInDailyStudy(card(), [])).toBe(true)
    expect(cardInDailyStudy(card(undefined, 'a'), [])).toBe(false)
    expect(cardInDailyStudy(card(undefined, 'a'), ['a'])).toBe(true)
    expect(cardInDailyStudy(card(undefined, 'a'), ['b'])).toBe(false)
  })
})

describe('cardCollator', () => {
  it('orders deck names case-blind and numerically', () => {
    expect(['deck 10', 'Deck 2', 'b'].sort(cardCollator.compare)).toEqual(['b', 'Deck 2', 'deck 10'])
    expect(cardCollator.compare('a', 'A')).toBe(0)
  })
})

describe('deckLabel', () => {
  it.each([
    ['deck:collocations-a2', 'Collocations A2'],
    ['deck:phrasal-verbs-b1', 'Phrasal verbs B1'],
    ['basics', 'Basics'],
    ['b-deck', 'B deck'],
    ['my_words-c2', 'My words C2'],
    ['a1-starter', 'A1 starter'],
    ['a3-x', 'A3 x'],
    ['c22', 'C22'],
    ['deck:10-words', '10 words'],
    ['deck:Travel phrases A2', 'Travel phrases A2'],
    ['wiki:a1', 'wiki:a1'],
    ['deck:wiki:a1', 'wiki:a1'],
    ['deck 10', 'deck 10'],
    ['deck:deck:x', 'deck:x'],
    ['deck:', 'deck:'],
    ['deck:---', '---'],
    ['a--b', 'A b'],
  ])('%s -> %s', (key, label) => {
    expect(deckLabel(key)).toBe(label)
  })
})

describe('compareDecks', () => {
  it('orders by the label, not the raw key', () => {
    expect(['deck:zeta', 'coach', 'deck:basics'].sort(compareDecks)).toEqual(['deck:basics', 'coach', 'deck:zeta'])
  })

  it('orders numbers by value', () => {
    expect(['deck:words-10', 'deck:words-2'].sort(compareDecks)).toEqual(['deck:words-2', 'deck:words-10'])
  })

  it('breaks a label tie on the raw key', () => {
    expect(compareDecks('basics', 'deck:basics')).toBeLessThan(0)
    expect(['deck:basics', 'basics'].sort(compareDecks)).toEqual(['basics', 'deck:basics'])
    expect(['basics', 'deck:basics'].sort(compareDecks)).toEqual(['basics', 'deck:basics'])
  })
})
