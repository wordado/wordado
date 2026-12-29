import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { parseCardFile, previewImport } from '@wordado/core'
import { ITEM_SETTLE_MS } from '@wordado/client-data'
import { navigate } from '../router'
import { renderWith, setup, setupTrial, withProviders } from '../test/fixtures'
import { App } from './App'

afterEach(cleanup)
beforeEach(() => window.history.replaceState(null, '', '/'))

const app = (over: { readonly setup?: boolean } = {}) => <App resumed={false} setup={over.setup ?? false} onFinishSetup={() => undefined} />

describe('the search button', () => {
  it('stands in the top row and leads to the search', async () => {
    renderWith(app(), await setup())
    const link = screen.getByRole('link', { name: 'Search' })
    expect(link.getAttribute('href')).toBe('/search')
    expect(link.closest('.masthead-actions')).toBeTruthy()
    expect(link.getAttribute('aria-current')).toBeNull()
    await act(async () => fireEvent.click(link))
    expect(screen.getByRole('heading', { level: 1, name: 'Search' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Search' }).getAttribute('aria-current')).toBe('page')
  })

  it('is not offered during the first-run setup', async () => {
    renderWith(app({ setup: true }), await setup())
    expect(screen.queryByRole('link', { name: 'Search' })).toBeNull()
  })

  it('is not there while studying: the masthead steps aside', async () => {
    window.history.replaceState(null, '', '/study')
    renderWith(app(), await setup())
    expect(screen.queryByRole('link', { name: 'Search' })).toBeNull()
  })
})

describe('the language and Help in the top row (#243)', () => {
  it('shows the language button and no Help during the first-run setup', async () => {
    renderWith(app({ setup: true }), await setup())
    expect(screen.getByRole('button', { name: 'Interface language: English (EN)' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Help' })).toBeNull()
  })

  it('shows Help between the search and the account once the setup is done, and no language button', async () => {
    renderWith(app(), await setup())
    const help = screen.getByRole('button', { name: 'Help' })
    expect(screen.queryByRole('button', { name: /^Interface language/ })).toBeNull()
    expect(Array.from(help.closest('.masthead-actions')!.children).map((child) => child.className)).toEqual(['search-circle', 'help', 'button account-signin'])
  })

  it('leads from Help to the guide’s page about the screen shown', async () => {
    renderWith(app(), await setup())
    await act(async () => navigate({ name: 'path' }))
    fireEvent.click(screen.getByRole('button', { name: 'Help' }))
    expect(screen.getByRole('link', { name: 'About this screen The path and themes' }).getAttribute('href')).toBe('https://wordado.com/en/guide/path-and-themes/')
  })
})

describe('focus on the search screen', () => {
  it('goes to the field on arrival, and stays there while the address follows the typing', async () => {
    renderWith(app(), await setup())
    await act(async () => navigate({ name: 'search', q: '' }))
    const field = screen.getByRole('searchbox', { name: 'Search the course' })
    expect(document.activeElement).toBe(field)
    await act(async () => fireEvent.change(field, { target: { value: 'te' } }))
    await act(async () => fireEvent.change(field, { target: { value: 'tea' } }))
    expect(window.location.search).toBe('?q=tea')
    expect(document.activeElement).toBe(screen.getByRole('searchbox', { name: 'Search the course' }))
  })

  it('stays in the field while typing on a search it arrived at with a query', async () => {
    renderWith(app(), await setup())
    await act(async () => navigate({ name: 'search', q: 'teacher' }))
    const field = screen.getByRole('searchbox', { name: 'Search the course' })
    field.focus()
    await act(async () => fireEvent.change(field, { target: { value: 'teach' } }))
    expect(window.location.search).toBe('?q=teach')
    expect(document.activeElement).toBe(field)
  })

  it('goes to the page when it arrives with a query, as on any screen', async () => {
    renderWith(app(), await setup())
    await act(async () => navigate({ name: 'search', q: 'teacher' }))
    expect(document.activeElement).toBe(document.getElementById('main'))
  })

  it('goes back to the field, emptied, when the search button is pressed on a search', async () => {
    renderWith(app(), await setup())
    await act(async () => navigate({ name: 'search', q: 'key' }))
    const field = () => screen.getByRole('searchbox', { name: 'Search the course' }) as HTMLInputElement
    expect(field().value).toBe('key')
    await act(async () => fireEvent.click(screen.getByRole('link', { name: 'Search' })))
    expect(field().value).toBe('')
    expect(document.activeElement).toBe(field())
  })

  it('goes back to the field when the search button is pressed on an empty search', async () => {
    renderWith(app(), await setup())
    await act(async () => navigate({ name: 'search', q: '' }))
    const field = screen.getByRole('searchbox', { name: 'Search the course' })
    await act(async () => document.getElementById('main')!.focus())
    expect(document.activeElement).not.toBe(field)
    await act(async () => fireEvent.click(screen.getByRole('link', { name: 'Search' })))
    expect(document.activeElement).toBe(field)
  })

  it('follows the address between two searches', async () => {
    renderWith(app(), await setup())
    await act(async () => navigate({ name: 'search', q: 'teacher' }))
    const field = () => screen.getByRole('searchbox', { name: 'Search the course' }) as HTMLInputElement
    expect(field().value).toBe('teacher')
    await act(async () => navigate({ name: 'search', q: 'key' }))
    expect(field().value).toBe('key')
    const heads = () => [...document.querySelectorAll('.search-words .word-head')].map((head) => head.textContent)
    expect(heads()).toContain('key')
    expect(heads()).not.toContain('teacher')
  })

  it('goes to the unit when the path opens at one', async () => {
    const ctx = await setup()
    renderWith(app(), ctx)
    const unit = ctx.client.snapshot.corpus!.units.find((u) => u.title.en === 'Food and drink')!
    await act(async () => navigate({ name: 'path', unit: unit.unitId }))
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Food and drink' }))
  })
})

describe('the main navigation', () => {
  it('keeps My cards out of the main navigation and marks Themes current on its screens', async () => {
    window.history.replaceState(null, '', '/cards')
    renderWith(app(), await setup())
    const links = within(screen.getByRole('navigation', { name: 'Main' })).getAllByRole('link')
    expect(links.map((l) => l.textContent)).toEqual(['Study', 'Path', 'Themes', 'Progress', 'Settings'])
    expect(within(screen.getByRole('navigation', { name: 'Main' })).queryByRole('link', { name: 'My cards' })).toBeNull()
    for (const path of ['/cards', '/cards/new', '/cards/import', '/cards/u%3Aabc-1/edit']) {
      await act(async () => window.history.pushState(null, '', path) as void)
      await act(async () => window.dispatchEvent(new PopStateEvent('popstate')))
      expect(within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', { name: 'Themes' }).getAttribute('aria-current')).toBe('page')
    }
  })
})

describe('My cards', () => {
  const at = (path: string) => window.history.replaceState(null, '', path)
  const here = () => window.location.pathname + window.location.search

  it('shows the list on /cards, not today, and leads to adding and importing', async () => {
    at('/cards')
    const ctx = await setup()
    await act(() => ctx.client.addCard({ type: 'phrase', text: 'break the ice', meaning: 'start a conversation' }, 'manual', ctx.client.snapshot.corpus!.l1))
    renderWith(app(), ctx)
    expect(screen.getByRole('heading', { level: 1, name: 'My cards' })).toBeTruthy()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Add' })))
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Write a phrase' })))
    expect(here()).toBe('/cards/new')
    expect(screen.getByRole('textbox', { name: 'Phrase' })).toBeTruthy()
    await act(async () => navigate({ name: 'cards' }))
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Add' })))
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Import a deck file' })))
    expect(here()).toBe('/cards/import')
    expect(screen.getByRole('heading', { name: 'Import a deck' })).toBeTruthy()
  })

  it('a trial sent to a card route lands on Themes', async () => {
    const ctx = await setupTrial()
    const wordId = await ctx.client.addCard({ type: 'phrase', text: 'break the ice', meaning: 'm' }, 'manual', ctx.client.snapshot.corpus!.l1)
    renderWith(app(), ctx)
    const routes = [{ name: 'cards' }, { name: 'cards', group: 'own' }, { name: 'card-new' }, { name: 'card-import' }, { name: 'card-edit', wordId }] as unknown as Parameters<typeof navigate>[0][]
    for (const route of routes) {
      await act(async () => navigate(route))
      expect(here()).toBe('/themes')
      expect(screen.getByRole('heading', { level: 1, name: 'Themes' })).toBeTruthy()
      expect(screen.queryByRole('textbox', { name: 'Phrase' })).toBeNull()
    }
  })

  it('leads from Note a mistake to the mistake form', async () => {
    at('/cards')
    renderWith(app(), await setup())
    await act(async () => fireEvent.click(screen.getByRole('button', { name: /Note a mistake/ })))
    expect(here()).toBe('/cards/new?type=error')
  })

  it('starts a run over only the mistakes from Mistake hunt', async () => {
    const ctx = await setup()
    await act(() => ctx.client.addCard({ type: 'error', prompt: 'p', answer: 'a' }, 'manual', ctx.client.snapshot.corpus!.l1))
    renderWith(app(), ctx)
    await act(async () => fireEvent.click(screen.getByRole('link', { name: 'Mistake hunt' })))
    expect(here()).toBe('/practice/words?scope=mistakes')
  })

  it('adds a card from the form and goes back to the list; cancelling goes back too', async () => {
    at('/cards/new')
    const ctx = await setup()
    renderWith(app(), ctx)
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Cancel' })))
    expect(here()).toBe('/cards')
    await act(async () => navigate({ name: 'card-new' }))
    await act(async () => fireEvent.click(screen.getByRole('link', { name: 'Back to My cards' })))
    expect(here()).toBe('/cards')
    await act(async () => navigate({ name: 'card-new' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Phrase' }), { target: { value: 'break the ice' } })
    fireEvent.change(screen.getByRole('textbox', { name: 'Meaning' }), { target: { value: 'start a conversation' } })
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Save card' })))
    expect(here()).toBe('/cards')
    fireEvent.click(screen.getByRole('button', { name: /^Own cards/ }))
    expect(screen.getByText('break the ice')).toBeTruthy()
  })

  it('asks for a mistake card when the address does', async () => {
    at('/cards/new?type=error')
    renderWith(app(), await setup())
    expect((screen.getByRole('radio', { name: 'Mistake' }) as HTMLInputElement).checked).toBe(true)
    expect(screen.queryByRole('textbox', { name: 'Phrase' })).toBeNull()
    await act(async () => fireEvent.click(screen.getByRole('radio', { name: 'Phrase' })))
    expect(here()).toBe('/cards/new?type=error')
    expect(screen.getByRole('textbox', { name: 'Phrase' })).toBeTruthy()
  })

  it('edits a card by its ID and returns to the list', async () => {
    const ctx = await setup()
    const wordId = await act(() => ctx.client.addCard({ type: 'phrase', text: 'break the ice', meaning: 'start a conversation' }, 'manual', ctx.client.snapshot.corpus!.l1))
    at(`/cards/${encodeURIComponent(wordId)}/edit`)
    renderWith(app(), ctx)
    expect(screen.getByRole('heading', { name: 'Edit card' })).toBeTruthy()
    expect((screen.getByRole('textbox', { name: 'Phrase' }) as HTMLInputElement).value).toBe('break the ice')
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Cancel' })))
    expect(here()).toBe('/cards')
  })

  it('practise this topic opens the cards run with the topic', async () => {
    const ctx = await setup()
    await act(() => ctx.client.addCard({ type: 'phrase', text: 'break the ice', meaning: 'start a conversation', topic: 'Work emails' }, 'manual', ctx.client.snapshot.corpus!.l1))
    at('/cards')
    renderWith(app(), ctx)
    fireEvent.click(screen.getByRole('button', { name: 'Filters' }))
    fireEvent.click(screen.getByRole('radio', { name: 'Topic' }))
    fireEvent.click(screen.getByRole('button', { name: /^Work emails/ }))
    await act(async () => fireEvent.click(screen.getByRole('button', { name: /Practise this topic/ })))
    expect(here()).toBe('/practice/words?scope=cards&topic=work+emails')
  })

  it('practises only the own cards from group=own, and "Practise more" keeps the scope', async () => {
    const ctx = await setup()
    const l1 = ctx.client.snapshot.corpus!.l1
    await act(() => ctx.client.addCard({ type: 'phrase', text: 'break the ice', meaning: 'start a conversation' }, 'manual', l1))
    const file = { format: 'wordado-cards-1', target: 'en', l1: ctx.client.l1, cards: [{ id: '00000000-0000-4000-9000-000000000001', revision: 1, source: 'basics', type: 'phrase', text: 'from a deck', meaning: 'm' }] }
    const parse = parseCardFile(file, { byteLength: 100, learnerL1: ctx.client.l1 })
    if (!parse.ok) throw new Error(parse.reason)
    const preview = previewImport(parse, { existing: new Map(), courseText: () => null, foldText: (x: string) => x.toLowerCase(), keepBoth: new Set(), restore: new Set() })
    await act(() => ctx.client.importCards(preview, { cards: parse.valid, keepBoth: new Set(), restore: new Set() }))
    at('/practice/words?scope=cards&group=own')
    renderWith(app(), ctx)
    expect(await screen.findByRole('progressbar', { name: 'Session progress' })).toBeTruthy()
    expect(document.body.textContent).toContain('start a conversation')
    expect(screen.queryByText('from a deck')).toBeNull()
    ctx.env.advance(ITEM_SETTLE_MS)
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Show answer' })))
    ctx.env.advance(ITEM_SETTLE_MS)
    await act(async () => fireEvent.click(screen.getByRole('button', { name: /Good/ })))
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Practice complete')
    expect(document.querySelector('a.study-main.primary')!.getAttribute('href')).toBe('/')
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Practise more' })))
    expect(await screen.findByRole('button', { name: 'Show answer' })).toBeTruthy()
    expect(document.body.textContent).toContain('start a conversation')
    expect(screen.queryByText('from a deck')).toBeNull()
  })

  it('a successful import opens the library and announces the result once', async () => {
    at('/cards/import')
    const ctx = await setup()
    const cards = [1, 2].map((n) => ({ id: `aaaaaaaa-0000-4000-8000-${String(n).padStart(12, '0')}`, type: 'phrase', text: `phrase ${n}`, meaning: 'm', revision: 1, source: 'basics' }))
    const content = JSON.stringify({ format: 'wordado-cards-1', target: 'en', l1: ctx.client.l1, cards })
    render(<StrictMode>{withProviders(app(), ctx)}</StrictMode>)
    await act(async () => {
      fireEvent.change(document.querySelector<HTMLInputElement>('input[type="file"]')!, { target: { files: [new File([content], 'cards.json', { type: 'application/json' })] } })
    })
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Add 2 cards' })))
    expect(here()).toBe('/cards')
    expect(screen.getByRole('heading', { level: 1, name: 'My cards' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Done' })).toBeNull()
    expect(document.querySelector('.visually-hidden[role=status]')!.textContent).toBe('2 cards added')
    const toggle = screen.getByRole('button', { name: /^Basics/ })
    expect(toggle.textContent).toBe('Basics2 cards · 0 started')
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    await act(async () => navigate({ name: 'themes' }))
    await act(async () => navigate({ name: 'cards' }))
    expect(document.querySelector('.visually-hidden[role=status]')!.textContent).toBe('')
  })
})
