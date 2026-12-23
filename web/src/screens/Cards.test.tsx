import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { Grade, type WordId } from '@wordado/core'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { renderWith, setup } from '../test/fixtures'
import { Cards } from './Cards'
import { cardsScope } from './practiceScope'

afterEach(cleanup)

// jsdom has no <dialog> methods; the confirm modal needs them.
beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.setAttribute('open', '')
  }
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.removeAttribute('open')
    this.dispatchEvent(new Event('close'))
  }
})

type Ctx = Awaited<ReturnType<typeof setup>>

const add = (ctx: Ctx, content: Parameters<Ctx['client']['addCard']>[0]) => act(() => ctx.client.addCard(content, 'manual', ctx.client.snapshot.corpus!.l1))
const withCards = async () => {
  const ctx = await setup()
  const phrase = await add(ctx, { type: 'phrase', text: 'break the ice', meaning: 'start a conversation' })
  const error = await add(ctx, { type: 'error', prompt: 'He go to school.', answer: 'He goes to school.', mistake: 'He go' })
  return { ctx, phrase, error }
}
const noop = {
  onAdd: () => undefined,
  onImport: () => undefined,
  onEdit: () => undefined,
  onPractise: () => undefined,
}
const list = () => document.querySelector('ul.cards-list') as HTMLElement | null
const rows = () => Array.from(list()?.querySelectorAll('li.card-tile') ?? []) as HTMLElement[]
const heads = () => rows().map((row) => row.querySelector('.card-tile-head')!.textContent)
const searchbox = () => screen.getByRole('searchbox', { name: 'Search my cards' })
const learn = (ctx: Ctx, wordId: WordId) => act(() => ctx.client.answer({ wordId, mode: 'flashcard', direction: 'en_to_l1', grade: Grade.Good, latencyMs: 2_000, practice: false }))

describe('Cards', () => {
  it('lists a phrase and a mistake as tiles, with the summary and each one’s stage', async () => {
    const { ctx } = await withCards()
    renderWith(<Cards {...noop} />, ctx)
    expect(screen.getByRole('heading', { level: 1, name: 'My cards' })).toBeTruthy()
    expect(document.querySelector('.cards-summary')!.textContent).toContain('2 cards')
    expect(heads()).toEqual(['break the ice', 'He goes to school.'])
    expect(screen.getByText('start a conversation')).toBeTruthy()
    expect(rows()[1]!.querySelector('s')!.textContent).toBe('He go')
    expect(within(rows()[1]!).getByText('My mistake', { selector: '.card-tile-meta *' })).toBeTruthy()
    expect(within(rows()[0]!).getByText('New')).toBeTruthy()
  })

  it('shows a card’s stage from its memory state', async () => {
    const { ctx, phrase } = await withCards()
    await learn(ctx, phrase)
    renderWith(<Cards {...noop} />, ctx)
    expect(within(rows()[0]!).getByText('Learning')).toBeTruthy()
  })

  it('shows the tone when it is not neutral', async () => {
    const ctx = await setup()
    await add(ctx, { type: 'phrase', text: 'kindly advise', meaning: 'tell', register: 'formal' })
    await add(ctx, { type: 'phrase', text: 'keep it up', meaning: 'continue', register: 'neutral' })
    renderWith(<Cards {...noop} />, ctx)
    expect(within(rows()[0]!).getByText('formal')).toBeTruthy()
    expect(within(rows()[1]!).queryByText('neutral')).toBeNull()
  })

  it('offers three ways in when there are no cards, and no practice', async () => {
    const onAdd = vi.fn()
    const onImport = vi.fn()
    renderWith(<Cards {...noop} onAdd={onAdd} onImport={onImport} />, await setup())
    fireEvent.click(screen.getByRole('button', { name: /Add a phrase/ }))
    fireEvent.click(screen.getByRole('button', { name: /Note a mistake/ }))
    fireEvent.click(screen.getByRole('button', { name: /Import cards/ }))
    expect(onAdd.mock.calls).toEqual([['phrase'], ['error']])
    expect(onImport).toHaveBeenCalledTimes(1)
    expect(list()).toBeNull()
    expect(screen.queryByRole('button', { name: /Practise/ })).toBeNull()
    expect(document.body.textContent).not.toMatch(/Plus/)
  })

  it('searches the cards', async () => {
    const { ctx } = await withCards()
    renderWith(<Cards {...noop} />, ctx)
    fireEvent.change(searchbox(), { target: { value: 'ice' } })
    expect(heads()).toEqual(['break the ice'])
    expect(screen.getByRole('status').textContent).toContain('1 of 2 card')
    expect(screen.getByRole('status').textContent).toContain('“ice”')
  })

  it('filters by type with counted chips', async () => {
    const { ctx } = await withCards()
    renderWith(<Cards {...noop} />, ctx)
    const chips = within(screen.getByRole('group', { name: 'Filter by type' }))
    const mistakes = chips.getByRole('button', { name: 'Mistakes 1' })
    fireEvent.click(mistakes)
    expect(mistakes.getAttribute('aria-pressed')).toBe('true')
    expect(heads()).toEqual(['He goes to school.'])
    fireEvent.click(chips.getByRole('button', { name: 'All 2' }))
    expect(heads()).toHaveLength(2)
  })

  it('filters by stage with counted tiles, and a second press turns the tile off', async () => {
    const { ctx, phrase } = await withCards()
    await learn(ctx, phrase)
    renderWith(<Cards {...noop} />, ctx)
    const stages = within(screen.getByRole('group', { name: 'Filter by stage' }))
    const learning = stages.getByRole('button', { name: /Learning/ })
    expect(learning.textContent).toContain('1')
    fireEvent.click(learning)
    expect(learning.getAttribute('aria-pressed')).toBe('true')
    expect(heads()).toEqual(['break the ice'])
    fireEvent.click(learning)
    expect(learning.getAttribute('aria-pressed')).toBe('false')
    expect(heads()).toHaveLength(2)
  })

  it('says how many of how many with the filters on, and clears them', async () => {
    const { ctx, phrase } = await withCards()
    await add(ctx, { type: 'error', prompt: 'She do.', answer: 'She does.' })
    await learn(ctx, phrase)
    renderWith(<Cards {...noop} />, ctx)
    fireEvent.click(within(screen.getByRole('group', { name: 'Filter by type' })).getByRole('button', { name: /Mistakes/ }))
    fireEvent.click(within(screen.getByRole('group', { name: 'Filter by stage' })).getByRole('button', { name: /New/ }))
    expect(screen.getByRole('status').textContent).toContain('2 of 3 cards · Mistakes · New')
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
    expect(heads()).toHaveLength(3)
    expect(document.activeElement).toBe(searchbox())
    expect(screen.getByRole('status').textContent).toBe('')
  })

  it('says when nothing matches', async () => {
    const { ctx } = await withCards()
    renderWith(<Cards {...noop} />, ctx)
    fireEvent.change(searchbox(), { target: { value: 'zzzz' } })
    expect(list()).toBeNull()
    expect(screen.getByRole('status').textContent).toContain('No card matches. Try fewer filters.')
  })

  it('opens the card for editing when its tile is pressed', async () => {
    const { ctx, phrase } = await withCards()
    const onEdit = vi.fn()
    renderWith(<Cards {...noop} onEdit={onEdit} />, ctx)
    fireEvent.click(rows()[0]!.querySelector('.card-tile-open')!)
    expect(onEdit).toHaveBeenCalledWith(phrase)
  })

  it('edits and deletes from the ⋯ menu, asking first', async () => {
    const { ctx, phrase } = await withCards()
    const onEdit = vi.fn()
    const deleteCard = vi.spyOn(ctx.client, 'deleteCard')
    renderWith(<Cards {...noop} onEdit={onEdit} />, ctx)
    const more = () => screen.getByRole('button', { name: 'More for “break the ice”' })
    fireEvent.click(more())
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
    expect(onEdit).toHaveBeenCalledWith(phrase)
    fireEvent.click(more())
    fireEvent.click(screen.getByRole('button', { name: 'Delete…' }))
    expect(screen.getByText('Delete this card? Your progress on it goes too.')).toBeTruthy()
    expect(deleteCard).not.toHaveBeenCalled()
    await act(async () => {
      fireEvent.click(within(screen.getByRole('dialog', { hidden: true })).getByRole('button', { name: 'Delete', hidden: true }))
    })
    expect(deleteCard).toHaveBeenCalledWith(phrase)
    expect(heads()).toEqual(['He goes to school.'])
    await waitFor(() => expect(document.activeElement).toBe(rows()[0]!.querySelector('.card-tile-open')))
  })

  it('keeps the card when the learner backs out of a delete', async () => {
    const { ctx } = await withCards()
    const deleteCard = vi.spyOn(ctx.client, 'deleteCard')
    renderWith(<Cards {...noop} />, ctx)
    fireEvent.click(screen.getByRole('button', { name: 'More for “break the ice”' }))
    fireEvent.click(screen.getByRole('button', { name: 'Delete…' }))
    fireEvent.click(screen.getByRole('button', { name: 'Cancel', hidden: true }))
    expect(screen.queryByText('Delete this card? Your progress on it goes too.')).toBeNull()
    expect(deleteCard).not.toHaveBeenCalled()
    expect(heads()).toHaveLength(2)
  })

  it('starts practice over every card, whatever the filters', async () => {
    const { ctx, phrase, error } = await withCards()
    const onPractise = vi.fn()
    renderWith(<Cards {...noop} onPractise={onPractise} />, ctx)
    fireEvent.change(searchbox(), { target: { value: 'ice' } })
    fireEvent.click(screen.getByRole('button', { name: 'Practise', hidden: true }))
    fireEvent.click(screen.getByRole('button', { name: 'Practise 2 cards', hidden: true }))
    expect(onPractise).toHaveBeenCalledTimes(2)
    for (const call of onPractise.mock.calls as [unknown, readonly WordId[]][]) {
      expect(call[0]).toEqual(cardsScope())
      expect(new Set(call[1])).toEqual(new Set([phrase, error]))
    }
  })

  it('shows card text as text, never markup (X4)', async () => {
    const ctx = await setup()
    await add(ctx, { type: 'phrase', text: '<b>x</b>', meaning: 'bold' })
    renderWith(<Cards {...noop} />, ctx)
    expect(heads()).toEqual(['<b>x</b>'])
    expect(document.querySelector('.cards-list b')).toBeNull()
  })
})

describe('cardsScope', () => {
  it('is the practice scope of the learner’s own cards', () => {
    expect(cardsScope().kind).toBe('cards')
  })
})
