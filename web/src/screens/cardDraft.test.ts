import type { Card, WordId } from '@wordado/core'
import { describe, expect, it } from 'vitest'
import { cardValuesOf, draftContent, EMPTY_VALUES, listItems } from './cardDraft'

const stored = (content: Card['content']): Card => ({
  wordId: 'card:1' as WordId,
  content,
  source: 'manual',
  l1: 'bg',
  revision: 1,
  editedFields: [],
})

describe('draftContent', () => {
  it('a phrase keeps only what was typed', () => {
    const values = { ...EMPTY_VALUES, text: ' break the ice ', meaning: ' start ', collocations: ' a , ,b ' }
    expect(draftContent('phrase', values, null, null, [])).toEqual({
      type: 'phrase',
      text: 'break the ice',
      meaning: 'start',
      collocations: ['a', 'b'],
    })
    expect(draftContent('phrase', values, 'formal', null, [])).toMatchObject({ register: 'formal' })
    expect(listItems('x, ,y')).toEqual(['x', 'y'])
  })

  it('a mistake without a prompt takes what was said as its prompt', () => {
    const values = { ...EMPTY_VALUES, mistake: 'He go', answer: 'He goes' }
    expect(draftContent('error', values, null, null, [])).toMatchObject({ prompt: 'He go', mistake: 'He go', answer: 'He goes' })
  })

  it('a cleared optional field on edit is saved empty', () => {
    const card = stored({ type: 'phrase', text: 'a', meaning: 'b', note: 'old' })
    const values = { ...cardValuesOf(card), note: '' }
    expect(draftContent('phrase', values, null, card, [])).toMatchObject({ note: '' })
  })

  it('a topic converges to an existing spelling, an untouched one stays as stored', () => {
    const topics = [{ key: 'travel', label: 'Travel', count: 1 }] as unknown as Parameters<typeof draftContent>[4]
    const typed = { ...EMPTY_VALUES, text: 'a', meaning: 'b', topic: ' travel ' }
    expect(draftContent('phrase', typed, null, null, topics)).toMatchObject({ topic: 'Travel' })
    const card = stored({ type: 'phrase', text: 'a', meaning: 'b', topic: 'TRAVEL' })
    expect(draftContent('phrase', cardValuesOf(card), null, card, topics)).toMatchObject({ topic: 'TRAVEL' })
  })

  it('a prompt that follows the mistake reads empty', () => {
    const card = stored({ type: 'error', prompt: 'He go', answer: 'He goes', mistake: 'He go' })
    expect(cardValuesOf(card).prompt).toBe('')
  })
})
