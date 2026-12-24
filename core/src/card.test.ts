import { describe, expect, it } from 'vitest'
import { CARD_LIMITS, cardFromFields, cardToFields, clearableCardFields, optionalCardFields, validateCardFields } from './card'
import type { Card } from './card'
import { userWordId } from './wordId'

const meta = { source: 'manual', l1: 'de', revision: 1 }
const phrase = { type: 'phrase', text: 'break the ice', meaning: 'start a conversation', ...meta }
const error = { type: 'error', prompt: 'I am agree', answer: 'I agree', ...meta }

describe('validateCardFields', () => {
  it('accepts minimal and full phrase and error cards', () => {
    expect(validateCardFields(phrase, undefined)).toEqual([])
    expect(validateCardFields(error, false)).toEqual([])
    expect(
      validateCardFields(
        { ...phrase, example: 'He broke the ice.', collocations: ['really break the ice'], register: 'informal', note: 'n', editedFields: ['meaning'] },
        undefined,
      ),
    ).toEqual([])
    expect(validateCardFields({ ...error, alsoAccepted: ['I do agree'], mistake: 'm', rule: 'r', example: 'e', note: 'n' }, undefined)).toEqual([])
  })

  it('needs the required content of its type', () => {
    expect(validateCardFields({ ...phrase, text: '' }, undefined)).not.toEqual([])
    expect(validateCardFields({ ...phrase, text: '   ' }, undefined)).not.toEqual([])
    expect(validateCardFields({ ...phrase, meaning: undefined }, undefined)).not.toEqual([])
    expect(validateCardFields({ ...error, prompt: '' }, undefined)).not.toEqual([])
    expect(validateCardFields({ ...error, answer: undefined }, undefined)).not.toEqual([])
    // An error card's fields do not satisfy a phrase.
    expect(validateCardFields({ ...error, type: 'phrase' }, undefined)).not.toEqual([])
    expect(validateCardFields({ ...meta }, undefined)).toEqual(['type must be phrase or error'])
    expect(validateCardFields({ ...phrase, type: 'word' }, undefined)).toEqual(['type must be phrase or error'])
  })

  it('holds every field to its limit, at the limit and one over', () => {
    const L = CARD_LIMITS
    const cases: [Record<string, unknown>, string, number][] = [
      [phrase, 'text', L.text],
      [phrase, 'meaning', L.meaning],
      [phrase, 'example', L.example],
      [phrase, 'note', L.note],
      [error, 'prompt', L.prompt],
      [error, 'answer', L.answer],
      [error, 'mistake', L.mistake],
      [error, 'rule', L.rule],
      [error, 'example', L.example],
      [error, 'note', L.note],
    ]
    for (const [base, name, max] of cases) {
      expect(validateCardFields({ ...base, [name]: 'x'.repeat(max) }, undefined)).toEqual([])
      expect(validateCardFields({ ...base, [name]: 'x'.repeat(max + 1) }, undefined)).not.toEqual([])
      expect(validateCardFields({ ...base, [name]: 5 }, undefined)).not.toEqual([])
    }
  })

  it('bounds the lists by count and item length', () => {
    const L = CARD_LIMITS
    expect(validateCardFields({ ...phrase, collocations: Array(L.collocationsMax).fill('a') }, undefined)).toEqual([])
    expect(validateCardFields({ ...phrase, collocations: Array(L.collocationsMax + 1).fill('a') }, undefined)).not.toEqual([])
    expect(validateCardFields({ ...phrase, collocations: ['x'.repeat(L.collocation + 1)] }, undefined)).not.toEqual([])
    expect(validateCardFields({ ...phrase, collocations: 'a' }, undefined)).not.toEqual([])
    expect(validateCardFields({ ...phrase, collocations: [1] }, undefined)).not.toEqual([])
    expect(validateCardFields({ ...error, alsoAccepted: Array(L.alsoAcceptedMax).fill('a') }, undefined)).toEqual([])
    expect(validateCardFields({ ...error, alsoAccepted: Array(L.alsoAcceptedMax + 1).fill('a') }, undefined)).not.toEqual([])
    expect(validateCardFields({ ...error, alsoAccepted: ['x'.repeat(L.alsoAccepted + 1)] }, undefined)).not.toEqual([])
  })

  it('checks the register, source, L1, revision and edited fields', () => {
    expect(validateCardFields({ ...phrase, register: 'rude' }, undefined)).not.toEqual([])
    expect(validateCardFields({ ...phrase, source: 'web' }, undefined)).not.toEqual([])
    expect(validateCardFields({ ...phrase, l1: 'xx' }, undefined)).not.toEqual([])
    expect(validateCardFields({ ...phrase, revision: 0 }, undefined)).not.toEqual([])
    expect(validateCardFields({ ...phrase, revision: 1.5 }, undefined)).not.toEqual([])
    expect(validateCardFields({ ...phrase, revision: undefined }, undefined)).not.toEqual([])
    expect(validateCardFields({ ...phrase, editedFields: ['bogus'] }, undefined)).not.toEqual([])
    expect(validateCardFields({ ...phrase, editedFields: 'text' }, undefined)).not.toEqual([])
    expect(validateCardFields({ ...phrase, editedFields: ['text', 'meaning'] }, undefined)).toEqual([])
  })

  it('ignores unknown fields', () => {
    expect(validateCardFields({ ...phrase, future: 1 }, undefined)).toEqual([])
  })

  it('lets a tombstone carry nothing, and nothing else', () => {
    expect(validateCardFields({}, true)).toEqual([])
    expect(validateCardFields({}, false)).not.toEqual([])
    expect(validateCardFields({}, undefined)).not.toEqual([])
  })
})

describe('cardFromFields and cardToFields', () => {
  const wordId = userWordId('0b6f')

  it('round-trips a phrase and an error card', () => {
    const cards: Card[] = [
      {
        wordId,
        content: { type: 'phrase', text: 'break the ice', meaning: 'start a talk', example: 'e', collocations: ['a', 'b'], register: 'informal', note: 'n' },
        source: 'import',
        l1: 'bg',
        revision: 3,
        editedFields: ['meaning'],
      },
      { wordId, content: { type: 'error', prompt: 'p', answer: 'a', alsoAccepted: ['b'], mistake: 'm', rule: 'r', example: 'e', note: 'n' }, source: 'manual', l1: 'en', revision: 1, editedFields: [] },
      { wordId, content: { type: 'phrase', text: 't', meaning: 'm' }, source: 'manual', l1: 'de', revision: 1, editedFields: [] },
    ]
    for (const card of cards) {
      const fields = cardToFields(card)
      expect(validateCardFields(fields, false)).toEqual([])
      expect(cardFromFields(wordId, fields)).toEqual(card)
    }
  })

  it('writes no key for an absent optional field and reads an absent editedFields as none', () => {
    const fields = cardToFields({ content: { type: 'phrase', text: 't', meaning: 'm' }, source: 'manual', l1: 'de', revision: 1, editedFields: [] })
    expect(Object.keys(fields).sort()).toEqual(['editedFields', 'l1', 'meaning', 'revision', 'source', 'text', 'type'])
    expect(cardFromFields(wordId, phrase)?.editedFields).toEqual([])
  })

  it('drops fields that are not the type\'s and unknown ones', () => {
    const card = cardFromFields(wordId, { ...phrase, prompt: 'p', future: 1 })
    expect(card?.content).toEqual({ type: 'phrase', text: 'break the ice', meaning: 'start a conversation' })
  })

  it('reads a null optional field as absent and still requires the required ones', () => {
    const card = cardFromFields(wordId, { ...phrase, example: null, collocations: null, register: null })
    expect(card?.content).toEqual({ type: 'phrase', text: 'break the ice', meaning: 'start a conversation' })
    expect(validateCardFields({ ...phrase, note: null }, false)).toEqual([])
    expect(validateCardFields({ ...phrase, text: null }, false)).toEqual(['text is required'])
  })

  it('returns null for malformed fields and for a tombstone', () => {
    expect(cardFromFields(wordId, { ...phrase, text: '' })).toBeNull()
    expect(cardFromFields(wordId, {})).toBeNull()
    expect(cardFromFields(wordId, { ...error, revision: 'x' })).toBeNull()
  })
})

describe('deck', () => {
  const msg = 'deck must be at most 64 characters of a-z, 0-9, ":", "_" or "-"'

  it('accepts a deck on phrase and error cards, and null or absent as none', () => {
    for (const base of [phrase, error]) {
      expect(validateCardFields({ ...base, deck: 'coach' }, undefined)).toEqual([])
      expect(validateCardFields({ ...base, deck: 'deck:common-mistakes-bg' }, undefined)).toEqual([])
      expect(validateCardFields({ ...base, deck: null }, undefined)).toEqual([])
      expect(validateCardFields(base, undefined)).toEqual([])
    }
  })

  it('holds the deck to 64 characters of a-z0-9:_-', () => {
    expect(validateCardFields({ ...phrase, deck: 'a'.repeat(64) }, undefined)).toEqual([])
    for (const bad of ['a'.repeat(65), 'Coach', 'with space', '', 'é', 42]) {
      expect(validateCardFields({ ...phrase, deck: bad }, undefined)).toEqual([msg])
    }
  })

  it('round-trips a deck and reads a null deck as absent', () => {
    const card: Omit<Card, 'wordId'> = { content: { type: 'phrase', text: 'a', meaning: 'b' }, source: 'import', l1: 'de', revision: 1, editedFields: [], deck: 'coach' }
    const fields = cardToFields(card)
    expect(fields['deck']).toBe('coach')
    expect(cardFromFields(userWordId('x'), fields)?.deck).toBe('coach')
    const nulled = cardFromFields(userWordId('x'), { ...fields, deck: null })
    expect(nulled).not.toBeNull()
    expect('deck' in nulled!).toBe(false)
    const { deck: _deck, ...plain } = card
    expect('deck' in cardToFields(plain)).toBe(false)
  })

  it('does not count deck as a content or edited field', () => {
    expect(validateCardFields({ ...phrase, editedFields: ['deck'] }, undefined)).not.toEqual([])
    expect(optionalCardFields('phrase')).not.toContain('deck')
  })

  it("clearableCardFields lists both types' fields and deck, minus the type's required ones", () => {
    const e = clearableCardFields('error')
    for (const k of ['text', 'meaning', 'collocations', 'register', 'deck']) expect(e).toContain(k)
    expect(e).not.toContain('prompt')
    expect(e).not.toContain('answer')
    const p = clearableCardFields('phrase')
    for (const k of ['prompt', 'answer', 'alsoAccepted', 'mistake', 'rule', 'deck']) expect(p).toContain(k)
    expect(p).not.toContain('text')
    expect(p).not.toContain('meaning')
  })
})

describe('topic', () => {
  it('holds the topic to 40 characters on one line, on both card types', () => {
    for (const base of [phrase, error]) {
      expect(validateCardFields({ ...base, topic: 'a'.repeat(40) }, undefined)).toEqual([])
      expect(validateCardFields({ ...base, topic: 'a'.repeat(41) }, undefined)).not.toEqual([])
      expect(validateCardFields({ ...base, topic: 'a\nb' }, undefined)).not.toEqual([])
      expect(validateCardFields({ ...base, topic: 5 }, undefined)).toEqual(['topic must be text'])
      for (const ok of [null, undefined, '']) expect(validateCardFields({ ...base, topic: ok }, undefined)).toEqual([])
    }
  })

  it('lists topic among the edited and clearable fields', () => {
    for (const type of ['phrase', 'error'] as const) {
      expect(optionalCardFields(type)).toContain('topic')
      expect(clearableCardFields(type)).toContain('topic')
    }
    expect(validateCardFields({ ...phrase, editedFields: ['topic'] }, undefined)).toEqual([])
  })
})

describe('createdAt', () => {
  it('reads and writes createdAt as a time, never as content', () => {
    const card: Omit<Card, 'wordId'> = { content: { type: 'phrase', text: 'a', meaning: 'b' }, source: 'manual', l1: 'de', revision: 1, editedFields: [], createdAt: 1_700_000_000_000 }
    const fields = cardToFields(card)
    expect(fields['createdAt']).toBe(1_700_000_000_000)
    expect(cardFromFields(userWordId('x'), fields)?.createdAt).toBe(1_700_000_000_000)
    expect(validateCardFields({ ...phrase, createdAt: -1 }, undefined)).toEqual(['createdAt must be a time'])
    expect(validateCardFields({ ...phrase, createdAt: 'x' }, undefined)).toEqual(['createdAt must be a time'])
    expect(validateCardFields({ ...phrase, createdAt: null }, undefined)).toEqual([])
    expect(clearableCardFields('phrase')).not.toContain('createdAt')
    expect(optionalCardFields('phrase')).not.toContain('createdAt')
    expect(validateCardFields({ ...phrase, editedFields: ['createdAt'] }, undefined)).not.toEqual([])
    const { createdAt: _c, ...plain } = card
    expect('createdAt' in cardToFields(plain)).toBe(false)
    expect(cardFromFields(userWordId('x'), { ...fields, createdAt: null })?.createdAt).toBeUndefined()
    expect(cardFromFields(userWordId('x'), cardToFields(plain))?.createdAt).toBeUndefined()
  })
})
