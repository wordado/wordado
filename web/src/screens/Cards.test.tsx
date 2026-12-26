import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { Grade, parseCardFile, previewImport, type WordId } from '@wordado/core'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { renderWith, setup } from '../test/fixtures'
import { Cards, CARDS_STEP } from './Cards'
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
const rows = () => Array.from(document.querySelectorAll('ul.cards-list li.card-tile')) as HTMLElement[]
const rowOf = (head: string) => rows().find((row) => row.querySelector('.card-tile-head')!.textContent === head)!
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
    expect(within(rowOf('break the ice')).getByText('Learning')).toBeTruthy()
  })

  it('shows the tone when it is not neutral', async () => {
    const ctx = await setup()
    await add(ctx, { type: 'phrase', text: 'kindly advise', meaning: 'tell', register: 'formal' })
    await add(ctx, { type: 'phrase', text: 'keep it up', meaning: 'continue', register: 'neutral' })
    renderWith(<Cards {...noop} />, ctx)
    expect(within(rowOf('kindly advise')).getByText('formal')).toBeTruthy()
    expect(within(rowOf('keep it up')).queryByText('neutral')).toBeNull()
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

  it('practises this topic over its cards only; header Practise still takes every card', async () => {
    const ctx = await setup()
    const a = await add(ctx, { type: 'phrase', text: 'one', meaning: 'm', topic: 'Work Emails' })
    const b = await add(ctx, { type: 'phrase', text: 'two', meaning: 'm', topic: 'work  emails' })
    const c = await add(ctx, { type: 'phrase', text: 'three', meaning: 'm', topic: 'Travel' })
    const onPractise = vi.fn()
    renderWith(<Cards {...noop} onPractise={onPractise} />, ctx)
    expect(screen.queryByRole('button', { name: /Practise this topic/ })).toBeNull()
    fireEvent.change(select('Topic'), { target: { value: Array.from(select('Topic').options).find((o) => /^work/i.test(o.textContent ?? ''))!.value } })
    fireEvent.click(screen.getByRole('button', { name: 'Practise this topic (2 cards)' }))
    expect(onPractise).toHaveBeenLastCalledWith(cardsScope({ topic: 'work emails' }), expect.anything())
    expect(new Set(onPractise.mock.calls[0]![1] as WordId[])).toEqual(new Set([a, b]))
    fireEvent.click(screen.getByRole('button', { name: 'Practise', hidden: true }))
    expect(onPractise.mock.calls[1]![0]).toEqual(cardsScope())
    expect(new Set(onPractise.mock.calls[1]![1] as WordId[])).toEqual(new Set([a, b, c]))
  })

  it('shows card text as text, never markup (X4)', async () => {
    const ctx = await setup()
    await add(ctx, { type: 'phrase', text: '<b>x</b>', meaning: 'bold' })
    renderWith(<Cards {...noop} />, ctx)
    expect(heads()).toEqual(['<b>x</b>'])
    expect(document.querySelector('.cards-list b')).toBeNull()
  })
})

const select = (name: string) => screen.getByLabelText(name) as HTMLSelectElement
const choose = (name: string, label: string) => fireEvent.change(select(name), { target: { value: Array.from(select(name).options).find((o) => o.textContent === label)!.value } })
const openButtons = () => Array.from(document.querySelectorAll('[data-card]')) as HTMLElement[]
/** Imports cards from the named deck through the client, as the import screen does. */
const importDeck = async (ctx: Ctx, deck: string, texts: readonly string[]) => {
  const { client } = ctx
  const file = { format: 'wordado-cards-1', target: 'en', l1: client.l1, cards: texts.map((text, i) => ({ id: `00000000-0000-4000-9000-${String(i).padStart(12, "0")}`, revision: 1, source: deck, type: 'phrase', text, meaning: 'm' })) }
  const parse = parseCardFile(file, { byteLength: 100, learnerL1: client.l1 })
  if (!parse.ok) throw new Error(parse.reason)
  const preview = previewImport(parse, { existing: new Map(), courseText: () => null, foldText: (x: string) => x.toLowerCase(), keepBoth: new Set(), restore: new Set() })
  await act(() => client.importCards(preview, { cards: parse.valid, keepBoth: new Set(), restore: new Set() }))
}

describe('Cards groups and back link', () => {
  it('the library links back to themes', async () => {
    const { ctx } = await withCards()
    const view = renderWith(<Cards {...noop} />, ctx)
    expect(screen.getByRole('link', { name: 'Back to themes' }).getAttribute('href')).toBe('/themes')
    view.unmount()
    renderWith(<Cards {...noop} />, await setup())
    expect(screen.getByRole('link', { name: 'Back to themes' }).getAttribute('href')).toBe('/themes')
  })

  it('opened at the own group, only cards without a deck are listed', async () => {
    const ctx = await setup()
    await add(ctx, { type: 'phrase', text: 'plain one', meaning: 'm' })
    await importDeck(ctx, 'basics', ['from a deck'])
    renderWith(<Cards {...noop} group="own" />, ctx)
    expect(heads()).toEqual(['plain one'])
  })

  it('opened at a deck, only that deck’s cards are listed', async () => {
    const ctx = await setup()
    await add(ctx, { type: 'phrase', text: 'plain one', meaning: 'm' })
    await importDeck(ctx, 'basics', ['from a deck'])
    renderWith(<Cards {...noop} group={{ deck: 'basics' }} />, ctx)
    expect(heads()).toEqual(['from a deck'])
  })
})

describe('Cards at scale', () => {
  it('shows 50 of 120 cards and 50 more on request, focus on the first new one', async () => {
    const ctx = await setup()
    for (let i = 0; i < 120; i += 1) await add(ctx, { type: 'phrase', text: `card ${String(i).padStart(3, '0')}`, meaning: 'm' })
    renderWith(<Cards {...noop} />, ctx)
    expect(CARDS_STEP).toBe(50)
    expect(rows()).toHaveLength(50)
    fireEvent.click(screen.getByRole('button', { name: 'Show more' }))
    await waitFor(() => expect(rows()).toHaveLength(100))
    expect(document.activeElement).toBe(openButtons()[50])
    fireEvent.click(screen.getByRole('button', { name: 'Show more' }))
    await waitFor(() => expect(rows()).toHaveLength(120))
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull()
  }, 30_000)

  it('filtering and searching count every card, not the shown ones', async () => {
    const ctx = await setup()
    for (let i = 0; i < 70; i += 1) await add(ctx, { type: 'phrase', text: `card ${String(i).padStart(3, '0')}`, meaning: 'm', ...(i % 2 === 0 ? { topic: 'Even' } : {}) })
    renderWith(<Cards {...noop} />, ctx)
    choose('Topic', 'No topic')
    expect(rows()).toHaveLength(35)
    expect(screen.getByRole('status').textContent).toContain('35 of 70 cards')
    choose('Topic', 'All topics')
    fireEvent.change(searchbox(), { target: { value: 'card' } })
    await waitFor(() => expect(screen.getByRole('status').textContent).toContain('70 of 70 cards'))
    expect(rows()).toHaveLength(50)
  }, 30_000)

  it('shows the topic and deck selects only when a card has one', async () => {
    const ctx = await setup()
    await add(ctx, { type: 'phrase', text: 'plain one', meaning: 'm' })
    const view = renderWith(<Cards {...noop} />, ctx)
    expect(screen.queryByLabelText('Topic')).toBeNull()
    expect(screen.queryByLabelText('Deck')).toBeNull()
    expect(Array.from(select('Sort').options).map((o) => o.textContent)).toEqual(['Due first', 'Newest', 'A–Z', 'By stage'])
    view.unmount()
    await add(ctx, { type: 'phrase', text: 'topical', meaning: 'm', topic: 'Travel' })
    await importDeck(ctx, 'basics', ['from a deck'])
    renderWith(<Cards {...noop} />, ctx)
    expect(Array.from(select('Topic').options).map((o) => o.textContent)).toEqual(['All topics', 'Travel (1)', 'No topic'])
    expect(Array.from(select('Deck').options).map((o) => o.textContent)).toEqual(['All decks', 'basics (1)', 'My own cards'])
    expect(Array.from(select('Sort').options).map((o) => o.textContent)).toContain('By topic')
    expect(Array.from(select('Sort').options).map((o) => o.textContent)).toContain('By deck')
  })

  it('filters by topic and by deck, and Clear filters resets them', async () => {
    const ctx = await setup()
    await add(ctx, { type: 'phrase', text: 'topical', meaning: 'm', topic: 'Travel' })
    await add(ctx, { type: 'phrase', text: 'plain one', meaning: 'm' })
    await importDeck(ctx, 'basics', ['from a deck'])
    renderWith(<Cards {...noop} />, ctx)
    choose('Topic', 'Travel (1)')
    expect(heads()).toEqual(['topical'])
    expect(screen.getByRole('status').textContent).toContain('1 of 3 card · Travel')
    choose('Topic', 'All topics')
    choose('Deck', 'basics (1)')
    expect(heads()).toEqual(['from a deck'])
    expect(screen.getByRole('status').textContent).toContain('1 of 3 card · basics')
    choose('Deck', 'My own cards')
    expect(heads().sort()).toEqual(['plain one', 'topical'])
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
    expect(heads()).toHaveLength(3)
    expect(select('Topic').value).toBe(select('Topic').options[0]!.value)
    expect(select('Deck').value).toBe(select('Deck').options[0]!.value)
  })

  it('sorts by newest and A–Z; sorting by topic shows collapsible groups with counts', async () => {
    const ctx = await setup()
    await add(ctx, { type: 'phrase', text: 'banana', meaning: 'm', topic: 'Work' })
    await add(ctx, { type: 'phrase', text: 'apple', meaning: 'm', topic: 'Travel' })
    await add(ctx, { type: 'phrase', text: 'cherry', meaning: 'm', topic: 'travel' })
    await add(ctx, { type: 'phrase', text: 'date', meaning: 'm' })
    renderWith(<Cards {...noop} />, ctx)
    choose('Sort', 'A–Z')
    expect(heads()).toEqual(['apple', 'banana', 'cherry', 'date'])
    choose('Sort', 'By topic')
    const toggles = Array.from(document.querySelectorAll('.cards-group-toggle')) as HTMLElement[]
    expect(toggles.map((b) => b.textContent)).toEqual(['Travel2 cards', 'Work1 card', 'No topic1 card'])
    expect(document.querySelectorAll('section.cards-group')).toHaveLength(3)
    const travel = toggles[0]!
    expect(travel.getAttribute('aria-expanded')).toBe('true')
    expect(document.getElementById(travel.getAttribute('aria-controls')!)).not.toBeNull()
    fireEvent.click(travel)
    expect(travel.getAttribute('aria-expanded')).toBe('false')
    expect(heads()).toEqual(['banana', 'date'])
    fireEvent.click(travel)
    expect(heads()).toHaveLength(4)
    choose('Sort', 'Newest')
    expect(document.querySelectorAll('section.cards-group')).toHaveLength(0)
    expect(heads()).toHaveLength(4)
  })

  it('shows a card’s topic as text, never markup (X4)', async () => {
    const ctx = await setup()
    await add(ctx, { type: 'phrase', text: 'x', meaning: 'm', topic: '<i>Trip</i>' })
    renderWith(<Cards {...noop} />, ctx)
    const meta = rows()[0]!.querySelector('.card-tile-meta')!
    expect(meta.textContent).toContain('<i>Trip</i>')
    expect(meta.querySelector('i')).toBeNull()
  })

  it('after a delete in a grouped list, focus goes to the next tile', async () => {
    const ctx = await setup()
    const first = await add(ctx, { type: 'phrase', text: 'apple', meaning: 'm', topic: 'Travel' })
    await add(ctx, { type: 'phrase', text: 'avocado', meaning: 'm', topic: 'Travel' })
    await add(ctx, { type: 'phrase', text: 'beet', meaning: 'm', topic: 'Work' })
    renderWith(<Cards {...noop} />, ctx)
    choose('Sort', 'By topic')
    fireEvent.click(screen.getByRole('button', { name: 'More for “apple”' }))
    fireEvent.click(screen.getByRole('button', { name: 'Delete…' }))
    await act(async () => {
      fireEvent.click(within(screen.getByRole('dialog', { hidden: true })).getByRole('button', { name: 'Delete', hidden: true }))
    })
    expect(ctx.client.snapshot.cards.has(first)).toBe(false)
    await waitFor(() => expect(document.activeElement).toBe(document.querySelector('[data-card]')))
    expect(document.activeElement!.textContent).toContain('avocado')
  })
})

describe('cardsScope', () => {
  it('is the practice scope of the learner’s own cards', () => {
    expect(cardsScope().kind).toBe('cards')
  })
})
