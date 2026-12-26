import { cleanup, fireEvent, screen } from '@testing-library/react'
import type { RunSnapshot, StudyRun } from '@wordado/client-data'
import { Grade, userWordId, type CardContent, type CardItem } from '@wordado/core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderWith, setup } from '../test/fixtures'
import { PersonalCardFace } from './PersonalCardFace'

afterEach(cleanup)

const phrase: CardContent = {
  type: 'phrase',
  text: 'break the ice',
  meaning: 'започвам разговор',
  example: 'He told a joke to break the ice.',
  collocations: ['help', 'try'],
  register: 'informal',
  note: 'Often about a first meeting.',
}
const error: CardContent = {
  type: 'error',
  prompt: 'Say: I am agree',
  answer: 'I agree',
  alsoAccepted: ['I do agree'],
  mistake: 'I am agree',
  rule: 'Agree is a verb, not an adjective.',
  example: 'I agree with you.',
  note: 'Common with Bulgarian speakers.',
}

const item = (content: CardContent): CardItem => ({
  mode: 'flashcard',
  wordId: userWordId('card-1'),
  direction: 'l1_to_en',
  card: { wordId: userWordId('card-1'), content, source: 'manual', l1: 'bg', revision: 1, editedFields: [] },
})

async function show(content: CardContent, phase: RunSnapshot['phase']) {
  const ctx = await setup()
  const run = { reveal: vi.fn(), rate: vi.fn() }
  const snapshot = { phase } as RunSnapshot
  renderWith(<PersonalCardFace run={run as unknown as StudyRun} snapshot={snapshot} item={item(content)} frame={(children) => <div className="card">{children}</div>} />, ctx)
  return run
}

describe('PersonalCardFace: a phrase', () => {
  it('shows its meaning on the front, with nothing of the English', async () => {
    await show(phrase, 'prompt')
    expect(screen.getByText('започвам разговор')).toBeTruthy()
    expect(screen.queryByText('break the ice')).toBeNull()
    expect(screen.getByRole('button', { name: 'Show answer' })).toBeTruthy()
  })

  it('shows the English first on the back, then example, collocations, tone and note', async () => {
    await show(phrase, 'revealed')
    const region = screen.getByRole('region', { name: 'break the ice' })
    expect(region.textContent).toContain('He told a joke to break the ice.')
    expect(region.textContent).toContain('Goes with: help, try')
    expect(region.textContent).toContain('Tone: informal')
    expect(region.textContent).toContain('Note: Often about a first meeting.')
    expect(screen.getByRole('group', { name: 'How well did you know it?' })).toBeTruthy()
  })

  it('leaves out the details a card does not have', async () => {
    await show({ type: 'phrase', text: 'on the fence', meaning: 'колебая се' }, 'revealed')
    const region = screen.getByRole('region', { name: 'on the fence' })
    expect(region.textContent).toBe('on the fence')
  })
})

describe('PersonalCardFace: a mistake card', () => {
  it('shows the prompt on the front, without the answer or the mistake', async () => {
    await show(error, 'prompt')
    expect(screen.getByText('Say: I am agree')).toBeTruthy()
    expect(screen.queryByText('I agree')).toBeNull()
    expect(screen.queryByText(/Agree is a verb/)).toBeNull()
  })

  it('puts the answer first on the back and marks the old mistake wrong, for a screen reader too', async () => {
    await show(error, 'revealed')
    const region = screen.getByRole('region', { name: 'I agree' })
    expect(region.firstElementChild?.textContent).toBe('I agree')
    expect(region.textContent).toContain('Also accepted: I do agree')
    const mistake = region.querySelector('.is-wrong')
    expect(mistake?.textContent).toBe('incorrect: I am agree')
    expect(mistake?.querySelector('.visually-hidden')?.textContent).toBe('incorrect: ')
    expect(region.textContent).toContain('Rule: Agree is a verb, not an adjective.')
    expect(region.textContent).toContain('I agree with you.')
    expect(region.textContent).toContain('Note: Common with Bulgarian speakers.')
  })

  it('a mistake whose prompt is its mistake asks to say it the right way and marks it wrong', async () => {
    const own: CardContent = { type: 'error', prompt: 'I am agree', answer: 'I agree', mistake: 'I am agree' }
    const { unmount } = await show(own, 'prompt').then(() => ({ unmount: cleanup }))
    const front = document.querySelector('p.prompt-text')!
    expect(document.querySelector('p.instruction')?.textContent).toBe('Say it the right way:')
    expect(front.classList.contains('is-wrong')).toBe(true)
    expect(front.classList.contains('card-mistake')).toBe(true)
    expect(front.getAttribute('lang')).toBe('en')
    expect(front.textContent).toBe('incorrect: I am agree')
    expect(front.querySelector('.visually-hidden')?.textContent).toBe('incorrect: ')
    unmount()
    await show(own, 'revealed')
    expect(document.body.textContent!.split('I am agree').length - 1).toBe(1)
    expect(screen.getByRole('region', { name: 'I agree' }).querySelector('.is-wrong')).toBeNull()
  })

  it('a mistake with its own prompt shows as before', async () => {
    await show(error, 'prompt')
    expect(document.querySelector('.is-wrong')).toBeNull()
    expect(document.querySelector('p.instruction')).toBeNull()
  })

  it('shows no mistake line for a card without one', async () => {
    const { mistake: _mistake, ...without } = error
    await show(without as CardContent, 'revealed')
    expect(document.querySelector('.is-wrong')).toBeNull()
  })
})

describe('PersonalCardFace: plain text (INV13)', () => {
  it('shows markup in every field literally, and creates no element from it', async () => {
    await show({ type: 'phrase', text: '<b>bold</b>', meaning: '<i>meaning</i>', example: '<img src=x onerror=alert(1)>', collocations: ['<u>c</u>'], note: '**note**' }, 'revealed')
    expect(screen.getByText('<i>meaning</i>')).toBeTruthy()
    expect(screen.getByText('<b>bold</b>')).toBeTruthy()
    expect(screen.getByText('<img src=x onerror=alert(1)>')).toBeTruthy()
    expect(screen.getByText('<u>c</u>')).toBeTruthy()
    expect(screen.getByText(/\*\*note\*\*/)).toBeTruthy()
    expect(document.querySelector('b, i, u, img, strong')).toBeNull()
  })

  it('does the same on a mistake card', async () => {
    await show({ type: 'error', prompt: '<b>p</b>', answer: '<b>a</b>', mistake: '<b>m</b>', rule: '<b>r</b>' }, 'revealed')
    expect(screen.getByText('<b>p</b>')).toBeTruthy()
    expect(screen.getByText('<b>a</b>')).toBeTruthy()
    expect(document.querySelector('b')).toBeNull()
  })
})

describe('PersonalCardFace: acting on the card', () => {
  it('reveals with its button', async () => {
    const run = await show(phrase, 'prompt')
    fireEvent.click(screen.getByRole('button', { name: 'Show answer' }))
    expect(run.reveal).toHaveBeenCalledOnce()
  })

  it('rates with the four buttons', async () => {
    const run = await show(phrase, 'revealed')
    fireEvent.click(screen.getByRole('button', { name: /Good/ }))
    expect(run.rate).toHaveBeenCalledWith(Grade.Good)
  })
})
