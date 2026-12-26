import { cleanup, render, screen } from '@testing-library/react'
import { userWordId, type Card } from '@wordado/core'
import { afterEach, describe, expect, it } from 'vitest'
import { I18nProvider } from '../i18n/i18n'
import { PersonalCardRow } from './PersonalCardRow'

afterEach(cleanup)

const phrase: Card = {
  wordId: userWordId('11111111-1111-4111-8111-111111111111'),
  content: { type: 'phrase', text: 'break the ice', meaning: 'to start a conversation' },
  source: 'manual',
  l1: 'en',
  revision: 1,
  editedFields: [],
}
const error: Card = {
  wordId: userWordId('22222222-2222-4222-8222-222222222222'),
  content: { type: 'error', prompt: 'I am agree', answer: 'I agree' },
  source: 'manual',
  l1: 'en',
  revision: 1,
  editedFields: [],
}

const renderRow = (card: Card) =>
  render(
    <I18nProvider>
      <ul>
        <PersonalCardRow card={card} where={<span>My card</span>} />
      </ul>
    </I18nProvider>,
  )

describe('PersonalCardRow', () => {
  it('shows a phrase and its meaning, with the where line, and no report action', () => {
    const { container } = renderRow(phrase)
    expect(container.querySelector('.word-head')!.textContent).toBe('break the ice')
    expect(container.querySelector('.translation')!.textContent).toBe('to start a conversation')
    expect(container.querySelector('.word-where')!.textContent).toBe('My card')
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('shows an error card by its prompt and its answer', () => {
    const { container } = renderRow(error)
    expect(container.querySelector('.word-head')!.textContent).toBe('I am agree')
    expect(container.querySelector('.translation')!.textContent).toBe('I agree')
  })

  it('heads a quick mistake card by its answer and strikes the wrong sentence', () => {
    const quick: Card = { ...error, content: { type: 'error', prompt: 'He go to school.', mistake: 'He go to school.', answer: 'He goes to school.' } }
    const { container } = renderRow(quick)
    expect(container.querySelector('.word-head')!.textContent).toBe('He goes to school.')
    expect(container.querySelector('.translation s.card-mistake.is-wrong')!.textContent).toBe('He go to school.')
    expect(container.querySelector('.translation .visually-hidden')!.textContent).toContain('incorrect')
  })

  it('shows markup in a card as text', () => {
    const { container } = renderRow({ ...phrase, content: { type: 'phrase', text: '<b>bold</b>', meaning: '<i>x</i>' } })
    expect(container.querySelector('.word-head')!.textContent).toBe('<b>bold</b>')
    expect(container.querySelector('b, i')).toBeNull()
  })
})
