import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { Grade, parseCardFile, previewImport, type WordId } from '@wordado/core'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { renderWith, setup } from '../test/fixtures'
import { Cards, CARDS_STEP } from './Cards'
import { OWN_CARDS_GROUP } from '../router'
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
const searchStatus = () => document.querySelector('.search-status') as HTMLElement
/** Opens every closed group: the library starts with all of them closed. */
const openAll = () => {
  for (const button of document.querySelectorAll<HTMLElement>('.level-toggle[aria-expanded="false"]')) fireEvent.click(button)
}
const searchbox = () => screen.getByRole('searchbox', { name: 'Search my cards' })
const openFilters = () => {
  const button = screen.getByRole('button', { name: /^Filters/ })
  if (button.getAttribute('aria-expanded') !== 'true') fireEvent.click(button)
}
const choose = (name: string | RegExp) => fireEvent.click(screen.getByRole('radio', { name }))
const learn = (ctx: Ctx, wordId: WordId) => act(() => ctx.client.answer({ wordId, mode: 'flashcard', direction: 'en_to_l1', grade: Grade.Good, latencyMs: 2_000, practice: false }))

describe('Cards', () => {
  it('lists a phrase and a mistake as tiles, with the summary and each one’s stage', async () => {
    const { ctx } = await withCards()
    renderWith(<Cards {...noop} />, ctx)
    openAll()
    expect(screen.getByRole('heading', { level: 1, name: 'My cards' })).toBeTruthy()
    expect(document.querySelector('.cards-summary')!.textContent).toContain('2 cards')
    expect(heads()).toEqual(['break the ice', 'He goes to school.'])
    expect(document.querySelector('.card-tile-sub')!.textContent).toBe('start a conversation')
    expect(rows()[1]!.querySelector('.card-tile-sub s')!.textContent).toBe('He go')
    expect(within(rows()[1]!).getByText('My mistake', { selector: '.card-tile-meta *' })).toBeTruthy()
    expect(within(rows()[0]!).getByText('New')).toBeTruthy()
  })

  it('a mistake whose prompt is its mistake shows only the struck text', async () => {
    const ctx = await setup()
    await add(ctx, { type: 'error', prompt: 'I am agree', answer: 'I agree', mistake: 'I am agree' })
    renderWith(<Cards {...noop} />, ctx)
    openAll()
    expect(rows()[0]!.querySelector('.card-tile-sub')!.textContent).toBe('incorrect:I am agree')
    expect(rows()[0]!.querySelector('.card-tile-sub s')!.textContent).toBe('I am agree')
  })

  it('shows a card’s stage from its memory state', async () => {
    const { ctx, phrase } = await withCards()
    await learn(ctx, phrase)
    renderWith(<Cards {...noop} />, ctx)
    openAll()
    expect(within(rowOf('break the ice')).getByText('Learning')).toBeTruthy()
  })

  it('shows the tone when it is not neutral', async () => {
    const ctx = await setup()
    await add(ctx, { type: 'phrase', text: 'kindly advise', meaning: 'tell', register: 'formal' })
    await add(ctx, { type: 'phrase', text: 'keep it up', meaning: 'continue', register: 'neutral' })
    renderWith(<Cards {...noop} />, ctx)
    openAll()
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
    expect(within(document.querySelector('.callout') as HTMLElement).getAllByRole('button')).toHaveLength(3)
    expect(screen.getByRole('heading', { level: 2, name: 'Keep a phrase you met, or a mistake you made' })).toBeTruthy()
    expect(document.querySelector('.cards-example')).toBeNull()
    expect(screen.queryByRole('list', { name: 'Cards by stage' })).toBeNull()
  })

  it('shows a count per stage', async () => {
    const { ctx, phrase } = await withCards()
    await learn(ctx, phrase)
    renderWith(<Cards {...noop} />, ctx)
    const stages = screen.getByRole('list', { name: 'Cards by stage' })
    expect(within(stages).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['1New', '1Learning', '0Young', '0Mature'])
  })

  it('searches the cards', async () => {
    const { ctx } = await withCards()
    renderWith(<Cards {...noop} />, ctx)
    openAll()
    fireEvent.change(searchbox(), { target: { value: 'ice' } })
    expect(heads()).toEqual(['break the ice'])
    expect(searchStatus().textContent).toContain('1 of 2 card')
    expect(searchStatus().textContent).toContain('“ice”')
  })

  it('filters by type in the popover with counted choices', async () => {
    const { ctx } = await withCards()
    renderWith(<Cards {...noop} />, ctx)
    openAll()
    openFilters()
    choose('Mistakes 1')
    expect(heads()).toEqual(['He goes to school.'])
    expect(screen.getByRole('button', { name: 'Remove filter: Mistakes' })).toBeTruthy()
    choose('All 2')
    expect(heads()).toHaveLength(2)
  })

  it('filters by stage in the popover', async () => {
    const { ctx, phrase } = await withCards()
    await learn(ctx, phrase)
    renderWith(<Cards {...noop} />, ctx)
    openAll()
    openFilters()
    choose('Learning')
    expect(heads()).toEqual(['break the ice'])
    choose('All')
    expect(heads()).toHaveLength(2)
  })

  it('says how many of how many; Clear resets and focuses the search', async () => {
    const { ctx, phrase } = await withCards()
    await add(ctx, { type: 'error', prompt: 'She do.', answer: 'She does.' })
    await learn(ctx, phrase)
    renderWith(<Cards {...noop} />, ctx)
    openAll()
    openFilters()
    choose(/^Mistakes/)
    choose('New')
    expect(searchStatus().textContent).toContain('2 of 3 cards')
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
    expect(heads()).toHaveLength(3)
    expect(document.activeElement).toBe(searchbox())
    expect(searchStatus().textContent).toBe('')
    expect(document.querySelector('.cards-active')).toBeNull()
  })

  it('says when nothing matches', async () => {
    const { ctx } = await withCards()
    renderWith(<Cards {...noop} />, ctx)
    openAll()
    fireEvent.change(searchbox(), { target: { value: 'zzzz' } })
    expect(list()).toBeNull()
    expect(searchStatus().textContent).toContain('No card matches. Try fewer filters.')
  })

  it('opens the card for editing when its tile is pressed', async () => {
    const { ctx, phrase } = await withCards()
    const onEdit = vi.fn()
    renderWith(<Cards {...noop} onEdit={onEdit} />, ctx)
    openAll()
    fireEvent.click(rows()[0]!.querySelector('.card-tile-open')!)
    expect(onEdit).toHaveBeenCalledWith(phrase)
  })

  it('edits and deletes from the ⋯ menu, asking first', async () => {
    const { ctx, phrase } = await withCards()
    const onEdit = vi.fn()
    const deleteCard = vi.spyOn(ctx.client, 'deleteCard')
    renderWith(<Cards {...noop} onEdit={onEdit} />, ctx)
    openAll()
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
    openAll()
    fireEvent.click(screen.getByRole('button', { name: 'More for “break the ice”' }))
    fireEvent.click(screen.getByRole('button', { name: 'Delete…' }))
    fireEvent.click(screen.getByRole('button', { name: 'Cancel', hidden: true }))
    expect(screen.queryByText('Delete this card? Your progress on it goes too.')).toBeNull()
    expect(deleteCard).not.toHaveBeenCalled()
    expect(heads()).toHaveLength(2)
  })

  it('there is no Practise button on the page', async () => {
    const { ctx } = await withCards()
    renderWith(<Cards {...noop} />, ctx)
    openAll()
    expect(screen.queryByRole('button', { name: /^Practise( \d+ cards?)?$/, hidden: true })).toBeNull()
    expect(document.querySelector('.cards-practise-sticky')).toBeNull()
    fireEvent.change(searchbox(), { target: { value: 'ice' } })
    expect(screen.queryByRole('button', { name: /^Practise( \d+ cards?)?$/, hidden: true })).toBeNull()
  })

  it('practises one topic from its group', async () => {
    const ctx = await setup()
    const a = await add(ctx, { type: 'phrase', text: 'one', meaning: 'm', topic: 'Work Emails' })
    const b = await add(ctx, { type: 'phrase', text: 'two', meaning: 'm', topic: 'work  emails' })
    await add(ctx, { type: 'phrase', text: 'three', meaning: 'm', topic: 'Travel' })
    const onPractise = vi.fn()
    renderWith(<Cards {...noop} onPractise={onPractise} />, ctx)
    openAll()
    expect(screen.queryByRole('button', { name: /Practise this topic/ })).toBeNull()
    openFilters()
    choose('Topic')
    openAll()
    fireEvent.click(screen.getByRole('button', { name: 'Practise this topic (2 cards)' }))
    expect(onPractise).toHaveBeenLastCalledWith(cardsScope({ topic: 'work emails' }), expect.anything())
    expect(new Set(onPractise.mock.calls[0]![1] as WordId[])).toEqual(new Set([a, b]))
  })

  it('shows card text as text, never markup (X4)', async () => {
    const ctx = await setup()
    await add(ctx, { type: 'phrase', text: '<b>x</b>', meaning: 'bold' })
    renderWith(<Cards {...noop} />, ctx)
    openAll()
    expect(heads()).toEqual(['<b>x</b>'])
    expect(document.querySelector('.cards-list b')).toBeNull()
  })
})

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
    openAll()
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
  it('show more in a group adds 50 and focuses the first new card', async () => {
    const ctx = await setup()
    for (let i = 0; i < 120; i += 1) await add(ctx, { type: 'phrase', text: `card ${String(i).padStart(3, '0')}`, meaning: 'm' })
    renderWith(<Cards {...noop} />, ctx)
    openAll()
    expect(CARDS_STEP).toBe(50)
    expect(rows()).toHaveLength(50)
    const more = () => within(document.getElementById('cards-group-0')!).getByRole('button', { name: 'Show more' })
    expect(more().classList.contains('level-show-all')).toBe(true)
    fireEvent.click(more())
    await waitFor(() => expect(rows()).toHaveLength(100))
    expect(document.activeElement).toBe(openButtons()[50])
    fireEvent.click(more())
    await waitFor(() => expect(rows()).toHaveLength(120))
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull()
  }, 30_000)

  it('filtering counts every card', async () => {
    const ctx = await setup()
    for (let i = 0; i < 70; i += 1) await add(ctx, { type: 'phrase', text: `card ${String(i).padStart(3, '0')}`, meaning: 'm', ...(i % 2 === 0 ? { topic: 'Even' } : {}) })
    renderWith(<Cards {...noop} />, ctx)
    openAll()
    openFilters()
    choose('New')
    expect(searchStatus().textContent).toContain('70 of 70 cards')
    choose('All')
    expect(searchStatus().textContent).toBe('')
    fireEvent.change(searchbox(), { target: { value: 'card' } })
    await waitFor(() => expect(searchStatus().textContent).toContain('70 of 70 cards'))
    expect(rows()).toHaveLength(50)
  }, 30_000)

  it('Group by only with topics; no deck or topic filter, no radio', async () => {
    const ctx = await setup()
    await add(ctx, { type: 'phrase', text: 'plain one', meaning: 'm' })
    const view = renderWith(<Cards {...noop} />, ctx)
    openAll()
    openFilters()
    expect(screen.queryByRole('group', { name: 'Group by' })).toBeNull()
    expect(screen.queryByRole('group', { name: 'Topic' })).toBeNull()
    expect(screen.queryByRole('group', { name: 'Deck' })).toBeNull()
    expect(screen.queryAllByRole('radio').length).toBeGreaterThan(0)
    view.unmount()
    await add(ctx, { type: 'phrase', text: 'topical', meaning: 'm', topic: 'Travel' })
    await importDeck(ctx, 'basics', ['from a deck'])
    renderWith(<Cards {...noop} />, ctx)
    openAll()
    openFilters()
    expect(screen.getByRole('group', { name: 'Group by' })).toBeTruthy()
    expect(screen.queryByRole('group', { name: 'Topic' })).toBeNull()
    expect(screen.queryByRole('group', { name: 'Deck' })).toBeNull()
    expect(document.querySelector('select')).toBeNull()
  })

  it('groups by deck by default and by topic on choice', async () => {
    const ctx = await setup()
    await add(ctx, { type: 'phrase', text: 'banana', meaning: 'm', topic: 'Work' })
    await add(ctx, { type: 'phrase', text: 'apple', meaning: 'm', topic: 'Travel' })
    await add(ctx, { type: 'phrase', text: 'cherry', meaning: 'm', topic: 'travel' })
    await importDeck(ctx, 'basics', ['from a deck'])
    renderWith(<Cards {...noop} />, ctx)
    openAll()
    const toggles = () => Array.from(document.querySelectorAll('.level-toggle')) as HTMLElement[]
    expect(toggles().map((b) => b.textContent)).toEqual(['Own cards3 cards · 0 started', 'basics1 card · 0 started'])
    const basics = toggles()[1]!
    expect(basics.getAttribute('aria-expanded')).toBe('true')
    expect(document.getElementById(basics.getAttribute('aria-controls')!)).not.toBeNull()
    expect(basics.querySelector('.level-chevron')).not.toBeNull()
    expect(basics.querySelector('.theme-icon')).not.toBeNull()
    fireEvent.click(basics)
    expect(basics.getAttribute('aria-expanded')).toBe('false')
    openFilters()
    choose('Topic')
    expect(toggles().map((b) => b.textContent)).toEqual(['Travel2 cards · 0 started', 'Work1 card · 0 started', 'No topic1 card · 0 started'])
    expect(toggles()[0]!.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(toggles()[0]!)
    expect(toggles()[0]!.getAttribute('aria-expanded')).toBe('true')
  })

  it('shows a card’s topic as text, never markup (X4)', async () => {
    const ctx = await setup()
    await add(ctx, { type: 'phrase', text: 'x', meaning: 'm', topic: '<i>Trip</i>' })
    renderWith(<Cards {...noop} />, ctx)
    openAll()
    const meta = rows()[0]!.querySelector('.card-tile-meta')!
    expect(meta.textContent).toContain('<i>Trip</i>')
    expect(Array.from(meta.querySelectorAll('i')).filter((el) => !el.closest('.stage-bar'))).toHaveLength(0)
  })

  it('focus after delete in a grouped list', async () => {
    const ctx = await setup()
    const first = await add(ctx, { type: 'phrase', text: 'apple', meaning: 'm' })
    await add(ctx, { type: 'phrase', text: 'avocado', meaning: 'm' })
    await importDeck(ctx, 'basics', ['from a deck'])
    renderWith(<Cards {...noop} />, ctx)
    openAll()
    fireEvent.click(screen.getByRole('button', { name: 'More for “apple”' }))
    fireEvent.click(screen.getByRole('button', { name: 'Delete…' }))
    await act(async () => {
      fireEvent.click(within(screen.getByRole('dialog', { hidden: true })).getByRole('button', { name: 'Delete', hidden: true }))
    })
    expect(ctx.client.snapshot.cards.has(first)).toBe(false)
    await waitFor(() => expect(document.activeElement!.textContent).toContain('avocado'))
  })
})

describe('Cards library page', () => {
  it('the page shows back link, title, summary and one search row with Add', async () => {
    const { ctx } = await withCards()
    renderWith(<Cards {...noop} />, ctx)
    openAll()
    const head = document.querySelector('.cards-head')!
    expect(Array.from(head.children).map((el) => el.className || el.tagName)).toEqual(['back-link', 'H1', 'cards-summary'])
    expect(document.querySelectorAll('input[type=search]')).toHaveLength(1)
    expect(screen.getByRole('button', { name: 'Add' })).toBeTruthy()
    expect(document.querySelector('.cards-head .actions')).toBeNull()
  })

  it('the empty state keeps the back link first in its head', async () => {
    renderWith(<Cards {...noop} />, await setup())
    const head = document.querySelector('.cards-head')!
    expect(Array.from(head.children).map((el) => el.className || el.tagName)).toEqual(['back-link', 'H1', 'cards-summary'])
  })

  it('a search shows one flat best-match list', async () => {
    const { ctx } = await withCards()
    renderWith(<Cards {...noop} />, ctx)
    openAll()
    fireEvent.change(searchbox(), { target: { value: 'go' } })
    await waitFor(() => expect(document.querySelector('.level-toggle')).toBeNull())
    expect(heads()).toEqual(['He goes to school.'])
    openFilters()
    choose('A–Z')
    expect(document.querySelectorAll('.level-toggle').length).toBeGreaterThan(0)
  })

  it('groups stay closed until opened; an opened group draws 50 cards', async () => {
    const ctx = await setup()
    await importDeck(ctx, 'adeck', Array.from({ length: 60 }, (_, i) => `card ${String(i).padStart(3, '0')}`))
    await add(ctx, { type: 'phrase', text: 'plain one', meaning: 'm' })
    renderWith(<Cards {...noop} />, ctx)
    const toggles = () => Array.from(document.querySelectorAll('.level-toggle')) as HTMLElement[]
    expect(toggles().map((b) => b.getAttribute('aria-expanded'))).toEqual(['false', 'false'])
    expect(rows()).toHaveLength(0)
    fireEvent.click(toggles()[1]!)
    expect(rows()).toHaveLength(50)
  }, 30_000)

  it('every group starts closed, own cards first', async () => {
    const { ctx } = await withCards()
    await add(ctx, { type: 'phrase', text: 'plain', meaning: 'm' })
    await importDeck(ctx, 'basics', ['from a deck'])
    renderWith(<Cards {...noop} />, ctx)
    const toggles = Array.from(document.querySelectorAll('.level-toggle')) as HTMLElement[]
    expect(toggles.map((b) => b.textContent)).toEqual(['Own cards3 cards · 0 started', 'basics1 card · 0 started'])
    expect(toggles.map((b) => b.getAttribute('aria-expanded'))).toEqual(['false', 'false'])
    expect(rows()).toHaveLength(0)
    const sections = Array.from(document.querySelectorAll('section.cards-group'))
    for (const section of sections) {
      expect(section.querySelectorAll('.tier-bar.is-thin')).toHaveLength(1)
      expect(section.querySelector('.tier-bar')!.getAttribute('aria-label')).toBeTruthy()
    }
  })

  it('group header counts started cards', async () => {
    const { ctx, phrase } = await withCards()
    await learn(ctx, phrase)
    renderWith(<Cards {...noop} />, ctx)
    expect(document.querySelector('.level-toggle')!.textContent).toContain('· 1 started')
    expect(document.querySelector('.tier-bar')!.getAttribute('aria-label')).toBe('1 New, 1 Learning')
  })

  it('a filter opens the groups with matches, clearing restores the learner’s choice', async () => {
    const { ctx } = await withCards()
    await importDeck(ctx, 'basics', ['from a deck'])
    renderWith(<Cards {...noop} />, ctx)
    const toggles = () => Array.from(document.querySelectorAll('.level-toggle')) as HTMLElement[]
    fireEvent.click(toggles()[0]!)
    expect(toggles().map((b) => b.getAttribute('aria-expanded'))).toEqual(['true', 'false'])
    openFilters()
    choose('Phrases 2')
    expect(toggles().map((b) => b.getAttribute('aria-expanded'))).toEqual(['true', 'true'])
    fireEvent.click(toggles()[0]!)
    expect(toggles()[0]!.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
    expect(toggles().map((b) => b.getAttribute('aria-expanded'))).toEqual(['true', 'false'])
  })

  it('a group the learner opened stays open across sort and grouping changes', async () => {
    const ctx = await setup()
    await add(ctx, { type: 'phrase', text: 'plain', meaning: 'm', topic: 'Travel' })
    renderWith(<Cards {...noop} />, ctx)
    const toggle = () => document.querySelector('.level-toggle') as HTMLElement
    fireEvent.click(toggle())
    openFilters()
    choose('A–Z')
    expect(toggle().getAttribute('aria-expanded')).toBe('true')
    choose('Topic')
    expect(toggle().getAttribute('aria-expanded')).toBe('false')
    choose('Deck')
    expect(toggle().getAttribute('aria-expanded')).toBe('true')
  })

  it('own cards and no-topic groups have no Practise button', async () => {
    const ctx = await setup()
    await add(ctx, { type: 'phrase', text: 'plain', meaning: 'm' })
    await add(ctx, { type: 'phrase', text: 'topical', meaning: 'm', topic: 'Travel' })
    renderWith(<Cards {...noop} />, ctx)
    openAll()
    expect(screen.queryByRole('button', { name: /Practise/ })).toBeNull()
    openFilters()
    choose('Topic')
    openAll()
    expect(screen.getAllByRole('button', { name: /Practise this topic/ })).toHaveLength(1)
  })

  it('opened at the own group, that group is open and the others closed', async () => {
    const ctx = await setup()
    await add(ctx, { type: 'phrase', text: 'plain one', meaning: 'm' })
    await importDeck(ctx, 'basics', ['from a deck'])
    const scroll = vi.fn()
    const original = Element.prototype.scrollIntoView
    Element.prototype.scrollIntoView = scroll
    try {
      renderWith(<Cards {...noop} group={OWN_CARDS_GROUP} />, ctx)
      const toggles = Array.from(document.querySelectorAll('.level-toggle')) as HTMLElement[]
      expect(toggles.map((b) => b.getAttribute('aria-expanded'))).toEqual(['true', 'false'])
      expect(screen.queryByRole('group', { name: 'Active filters' })).toBeNull()
      expect(scroll).toHaveBeenCalledTimes(1)
      expect(scroll.mock.contexts[0]).toBe(toggles[0]!.closest('section'))
      expect(toggles[0]!.hasAttribute('data-route-focus')).toBe(true)
    } finally {
      Element.prototype.scrollIntoView = original
    }
  })

  it('opened at a deck, that deck’s group is open and scrolled to', async () => {
    const ctx = await setup()
    await add(ctx, { type: 'phrase', text: 'plain one', meaning: 'm' })
    await importDeck(ctx, 'basics', ['from a deck'])
    const scroll = vi.fn()
    const original = Element.prototype.scrollIntoView
    Element.prototype.scrollIntoView = scroll
    try {
      renderWith(<Cards {...noop} group={{ deck: 'basics' }} />, ctx)
      expect(heads()).toEqual(['from a deck'])
      expect(screen.queryByRole('group', { name: 'Active filters' })).toBeNull()
      expect(scroll.mock.contexts[0]).toBe(screen.getByRole('button', { name: /^basics/ }).closest('section'))
      fireEvent.click(screen.getByRole('button', { name: /^basics/ }))
      expect(rows()).toHaveLength(0)
    } finally {
      Element.prototype.scrollIntoView = original
    }
  })

  it('opened at a missing deck opens the library plain', async () => {
    const ctx = await setup()
    await add(ctx, { type: 'phrase', text: 'plain one', meaning: 'm' })
    renderWith(<Cards {...noop} group={{ deck: 'gone' }} />, ctx)
    expect((Array.from(document.querySelectorAll('.level-toggle')) as HTMLElement[]).map((b) => b.getAttribute('aria-expanded'))).toEqual(['false'])
    expect(document.querySelector('.cards-active')).toBeNull()
  })

  it('a type filter whose cards are gone falls back to all', async () => {
    const { ctx, error: mistake } = await withCards()
    renderWith(<Cards {...noop} />, ctx)
    openFilters()
    choose('Mistakes 1')
    expect(screen.getByRole('button', { name: 'Remove filter: Mistakes' })).toBeTruthy()
    await act(() => ctx.client.deleteCard(mistake))
    expect(document.querySelector('.cards-active')).toBeNull()
  })
})

describe('cardsScope', () => {
  it('is the practice scope of the learner’s own cards', () => {
    expect(cardsScope().kind).toBe('cards')
  })
})
