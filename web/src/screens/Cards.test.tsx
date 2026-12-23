import { act, cleanup, fireEvent, screen, within } from '@testing-library/react'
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
  const error = await add(ctx, { type: 'error', prompt: 'He go to school.', answer: 'He goes to school.' })
  return { ctx, phrase, error }
}
const noop = {
  onAdd: () => undefined,
  onImport: () => undefined,
  onEdit: () => undefined,
  onPractise: () => undefined,
}
const rows = () => within(screen.getByRole('list')).getAllByRole('listitem')
const heads = () => rows().map((row) => row.querySelector('.word-head')!.textContent)
const searchbox = () => screen.getByRole('searchbox', { name: 'Search my cards' })

describe('Cards', () => {
  it('lists a phrase by its text and an error by its prompt, with the count and each one’s stage', async () => {
    const { ctx } = await withCards()
    renderWith(<Cards {...noop} />, ctx)
    expect(screen.getByRole('heading', { level: 1, name: 'My cards' })).toBeTruthy()
    expect(heads()).toEqual(['break the ice', 'He go to school.'])
    expect(screen.getByText('2 cards')).toBeTruthy()
    expect(rows().map((row) => row.querySelector('.card-stage')!.textContent)).toEqual(['New', 'New'])
  })

  it('shows a card’s stage from its memory state', async () => {
    const { ctx, phrase } = await withCards()
    await act(() => ctx.client.answer({ wordId: phrase, mode: 'flashcard', direction: 'en_to_l1', grade: Grade.Good, latencyMs: 2_000, practice: false }))
    renderWith(<Cards {...noop} />, ctx)
    const row = rows().find((r) => r.querySelector('.word-head')!.textContent === 'break the ice')!
    expect(row.querySelector('.card-stage')!.textContent).toBe('Learning')
  })

  it('says so when there are no cards, and offers no practice', async () => {
    renderWith(<Cards {...noop} />, await setup())
    expect(screen.getByText('You have no cards of your own yet. Add one, or import a file.')).toBeTruthy()
    expect(screen.queryByRole('list')).toBeNull()
    expect((screen.getByRole('button', { name: 'Practise only my cards' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('searches the cards', async () => {
    const { ctx } = await withCards()
    renderWith(<Cards {...noop} />, ctx)
    fireEvent.change(searchbox(), { target: { value: 'ice' } })
    expect(heads()).toEqual(['break the ice'])
    expect(screen.getByText('1 card')).toBeTruthy()
    fireEvent.change(searchbox(), { target: { value: 'zzzz' } })
    expect(screen.queryByRole('list')).toBeNull()
  })

  it('filters by type', async () => {
    const { ctx } = await withCards()
    renderWith(<Cards {...noop} />, ctx)
    const type = within(screen.getByRole('group', { name: 'Type' }))
    fireEvent.click(type.getByRole('radio', { name: 'Mistake' }))
    expect(heads()).toEqual(['He go to school.'])
    fireEvent.click(type.getByRole('radio', { name: 'Phrase' }))
    expect(heads()).toEqual(['break the ice'])
    fireEvent.click(type.getByRole('radio', { name: 'All' }))
    expect(heads()).toHaveLength(2)
  })

  it('filters by learning stage', async () => {
    const { ctx, phrase } = await withCards()
    await act(() => ctx.client.answer({ wordId: phrase, mode: 'flashcard', direction: 'en_to_l1', grade: Grade.Good, latencyMs: 2_000, practice: false }))
    renderWith(<Cards {...noop} />, ctx)
    const stage = within(screen.getByRole('group', { name: 'Stage' }))
    fireEvent.click(stage.getByRole('radio', { name: 'Learning' }))
    expect(heads()).toEqual(['break the ice'])
    fireEvent.click(stage.getByRole('radio', { name: 'New' }))
    expect(heads()).toEqual(['He go to school.'])
    fireEvent.click(stage.getByRole('radio', { name: 'Mature' }))
    expect(screen.queryByRole('list')).toBeNull()
  })

  it('asks before deleting, then deletes the card', async () => {
    const { ctx, phrase } = await withCards()
    const deleteCard = vi.spyOn(ctx.client, 'deleteCard')
    renderWith(<Cards {...noop} />, ctx)
    fireEvent.click(within(rows()[0]!).getByRole('button', { name: /Delete/ }))
    expect(screen.getByText('Delete this card? Your progress on it goes too.')).toBeTruthy()
    expect(deleteCard).not.toHaveBeenCalled()
    await act(async () => {
      fireEvent.click(within(screen.getByRole('dialog', { hidden: true })).getByRole('button', { name: 'Delete', hidden: true }))
    })
    expect(deleteCard).toHaveBeenCalledWith(phrase)
    expect(heads()).toEqual(['He go to school.'])
  })

  it('keeps the card when the learner backs out of a delete', async () => {
    const { ctx } = await withCards()
    const deleteCard = vi.spyOn(ctx.client, 'deleteCard')
    renderWith(<Cards {...noop} />, ctx)
    fireEvent.click(within(rows()[0]!).getByRole('button', { name: /Delete/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Cancel', hidden: true }))
    expect(screen.queryByText('Delete this card? Your progress on it goes too.')).toBeNull()
    expect(deleteCard).not.toHaveBeenCalled()
    expect(heads()).toHaveLength(2)
  })

  it('starts practice over only the learner’s cards, with the cards scope and every card’s ID', async () => {
    const { ctx, phrase, error } = await withCards()
    const onPractise = vi.fn()
    renderWith(<Cards {...noop} onPractise={onPractise} />, ctx)
    fireEvent.change(searchbox(), { target: { value: 'ice' } })
    fireEvent.click(screen.getByRole('button', { name: 'Practise only my cards' }))
    expect(onPractise).toHaveBeenCalledTimes(1)
    const [scope, ids] = onPractise.mock.calls[0] as [unknown, readonly WordId[]]
    expect(scope).toEqual(cardsScope())
    expect(new Set(ids)).toEqual(new Set([phrase, error]))
  })

  it('fires add, import and edit', async () => {
    const { ctx, phrase } = await withCards()
    const onAdd = vi.fn()
    const onImport = vi.fn()
    const onEdit = vi.fn()
    renderWith(<Cards {...noop} onAdd={onAdd} onImport={onImport} onEdit={onEdit} />, ctx)
    fireEvent.click(screen.getByRole('button', { name: 'Add a card' }))
    fireEvent.click(screen.getByRole('button', { name: 'Import cards' }))
    fireEvent.click(within(rows()[0]!).getByRole('button', { name: /Edit/ }))
    expect(onAdd).toHaveBeenCalledTimes(1)
    expect(onImport).toHaveBeenCalledTimes(1)
    expect(onEdit).toHaveBeenCalledWith(phrase)
  })
})

describe('cardsScope', () => {
  it('is the practice scope of the learner’s own cards', () => {
    expect(cardsScope().kind).toBe('cards')
  })
})
