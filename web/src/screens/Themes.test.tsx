import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { corpusWordId, Grade, themeEntries } from '@wordado/core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { answerNew, importDeck, renderWith, setup, setupTrial, withMoreThemes } from '../test/fixtures'
import { Themes } from './Themes'

afterEach(cleanup)

/** A group of themes: a region named by its heading. */
const group = (name: string) => screen.getByRole('region', { name })
const groups = () => screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)
const themesIn = (name: string) =>
  within(group(name))
    .queryAllByRole('heading', { level: 3 })
    .map((h) => h.textContent)
const card = (title: string) =>
  screen
    .getAllByRole('heading', { name: title })
    .map((h) => h.closest('li'))
    .find((li) => li !== null)!
const status = () => screen.getByRole('status').textContent
/** A card's links and buttons, without its title (a link to the theme's page). */
const cardActions = (title: string) => [...card(title).querySelectorAll('a, button')].filter((el) => !el.closest('h3, h4'))

describe('Themes', () => {
  it('lists only the themes big enough to offer, with their size', async () => {
    const ctx = await setup()
    renderWith(<Themes />, ctx)
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Daily life'])
    expect(screen.getByText('0 of 25 words started')).toBeTruthy()
  })

  it('shows how much of each theme is started, as a bar', async () => {
    const ctx = await setup()
    await answerNew(ctx.client, ctx.env, 5)
    renderWith(<Themes />, ctx)
    const started = themeEntries(ctx.client.snapshot.corpus!, 'daily-life').filter((e) => ctx.client.snapshot.states.has(corpusWordId(e.entryId))).length
    const bar = screen.getByRole('progressbar', { name: `Daily life: ${started} of 25 words started` })
    expect(bar.getAttribute('aria-valuenow')).toBe(String(started))
    expect(bar.getAttribute('aria-valuemax')).toBe('25')
  })

  it('counts in a theme’s size only the words that are taught, even one started before it was no longer taught (issue #288)', async () => {
    const ctx = await setup()
    await answerNew(ctx.client, ctx.env, 1)
    const snapshot = ctx.client.snapshot
    const corpus = snapshot.corpus!
    const quiet = corpus.units.flatMap((unit) => unit.wordIds).slice(0, 2)
    expect(snapshot.states.has(quiet[0]!)).toBe(true)
    const entries = new Map([...corpus.entries].map(([id, e]) => [id, quiet.includes(corpusWordId(id)) ? { ...e, taught: false } : e]))
    ctx.client.store.set({ ...snapshot, corpus: { ...corpus, entries, notTaught: new Set(quiet) } })
    withMoreThemes(ctx.client)
    renderWith(<Themes />, ctx)
    const bar = within(card('First words')).getByRole('progressbar', { name: 'First words: 0 of 28 words started' })
    expect(bar.getAttribute('aria-valuemax')).toBe('28')
    // Its one started word is no longer taught: the theme reads as not started.
    expect(themesIn('Not started')).toContain('First words')
  })

  it('makes a theme’s words come first, and clears it again', async () => {
    const ctx = await setup()
    renderWith(<Themes />, ctx)
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Study this next: Daily life' })))
    expect(ctx.client.snapshot.settings.activeTheme).toBe('daily-life')
    const theme = new Set(themeEntries(ctx.client.snapshot.corpus!, 'daily-life').map((e) => corpusWordId(e.entryId)))
    expect(ctx.client.snapshot.plan!.newWords.every((w) => theme.has(w))).toBe(true)
    expect(within(card('Daily life')).getByText('Studying now')).toBeTruthy()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Back to the path' })))
    expect(ctx.client.snapshot.settings.activeTheme).toBeNull()
  })

  it('offers to practise a theme with nothing started, without choosing the theme, and not once every word is set aside', async () => {
    const ctx = await setup()
    renderWith(<Themes />, ctx)
    expect(ctx.client.snapshot.states.size).toBe(0)
    const link = screen.getByRole('link', { name: 'Practise this theme: Daily life' })
    expect(link.textContent).toBe('Practise this theme')
    expect(link.getAttribute('href')).toBe('/practice?theme=daily-life')
    // A link, not a choice: the study theme is the learner's to set with the button beside it.
    fireEvent.click(link)
    expect(ctx.client.snapshot.settings.activeTheme).toBeNull()
    expect(screen.getByRole('button', { name: 'Study this next: Daily life' })).toBeTruthy()
    const words = themeEntries(ctx.client.snapshot.corpus!, 'daily-life').map((e) => corpusWordId(e.entryId))
    for (const wordId of words.slice(1)) await act(() => ctx.client.setFlag(wordId, 'suspended'))
    // One word is left to practise.
    expect(screen.getByRole('link', { name: 'Practise this theme: Daily life' })).toBeTruthy()
    await act(() => ctx.client.setFlag(words[0]!, 'known'))
    expect(screen.queryByRole('link', { name: /^Practise this theme/ })).toBeNull()
    expect(card('Daily life').classList.contains('has-practise')).toBe(false)
    // Nothing was started by any of it: the theme is still not started, and can still be chosen.
    expect(themesIn('Not started')).toEqual(['Daily life'])
    expect(screen.getByRole('button', { name: 'Study this next: Daily life' })).toBeTruthy()
  })

  it('does not offer practice on a theme whose only word that is not set aside has been retired', async () => {
    const ctx = await setup()
    const [entry, ...rest] = themeEntries(ctx.client.snapshot.corpus!, 'daily-life')
    const wordId = corpusWordId(entry!.entryId)
    await ctx.client.answer({ wordId, mode: 'flashcard', direction: 'en_to_l1', grade: Grade.Good, latencyMs: 2_000, practice: false })
    for (const other of rest) await ctx.client.setFlag(corpusWordId(other.entryId), 'known')
    renderWith(<Themes />, ctx)
    expect(screen.getByRole('link', { name: 'Practise this theme: Daily life' })).toBeTruthy()
    // A later pack retires the word (spec §5.1); its review state stays.
    const snapshot = ctx.client.snapshot
    const entries = new Map(snapshot.corpus!.entries).set(entry!.entryId, { ...entry!, retired: true })
    act(() => ctx.client.store.set({ ...snapshot, corpus: { ...snapshot.corpus!, entries, retired: new Set([wordId]) } }))
    expect(screen.queryByRole('link', { name: /^Practise this theme/ })).toBeNull()
  })

  it('offers practice on the theme being studied too', async () => {
    const ctx = await setup()
    await ctx.client.updateSettings({ activeTheme: 'daily-life' })
    await answerNew(ctx.client, ctx.env, 3)
    renderWith(<Themes />, ctx)
    expect(within(card('Daily life')).getByText('Studying now')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Practise this theme: Daily life' }).getAttribute('href')).toBe('/practice?theme=daily-life')
    expect(ctx.client.snapshot.settings.activeTheme).toBe('daily-life')
  })

  it('names themes from the pack in Bulgarian', async () => {
    const ctx = await setup()
    renderWith(<Themes />, { ...ctx, locale: 'bg' })
    expect(screen.getByRole('heading', { level: 3 }).textContent).toBe('Всекидневие')
  })
})

describe('Themes: three groups', () => {
  it('says no theme is chosen, and leaves out a group with no themes', async () => {
    const ctx = await setup()
    withMoreThemes(ctx.client)
    renderWith(<Themes />, ctx)
    expect(groups()).toEqual(['Studying now', 'Not started'])
    expect(within(group('Studying now')).getByText('No theme chosen. New words follow your path.')).toBeTruthy()
    expect(themesIn('Studying now')).toEqual([])
    // The pack's order.
    expect(themesIn('Not started')).toEqual(['Daily life', 'First words', 'Later words'])
    expect(screen.queryByRole('region', { name: 'Studied' })).toBeNull()
  })

  it('sorts the themes by state: the chosen one, the ones with a started word, the rest', async () => {
    const ctx = await setup()
    withMoreThemes(ctx.client)
    await answerNew(ctx.client, ctx.env, 5)
    // Chosen with nothing started yet.
    await ctx.client.updateSettings({ activeTheme: 'later-words' })
    renderWith(<Themes />, ctx)
    expect(groups()).toEqual(['Studying now', 'Studied', 'Not started'])
    expect(themesIn('Studying now')).toEqual(['Later words'])
    expect(themesIn('Studied')).toEqual(['First words'])
    expect(themesIn('Not started')).toEqual(['Daily life'])

    const actions = (title: string) => cardActions(title).map((el) => [el.getAttribute('aria-label') ?? el.textContent, el.classList.contains('is-quiet')])

    // The chosen theme: the chip, practice though nothing of it is started, and the way back to the path.
    const now = within(group('Studying now'))
    expect(within(card('Later words')).getByText('Studying now')).toBeTruthy()
    expect(card('Later words').classList.contains('is-active')).toBe(true)
    expect(actions('Later words')).toEqual([
      ['Practise this theme: Later words', false],
      ['Back to the path', false],
    ])
    expect(now.queryByText('No theme chosen. New words follow your path.')).toBeNull()

    // A studied theme: practice first, then the quieter choice.
    const studied = within(card('First words'))
    expect(actions('First words')).toEqual([
      ['Practise this theme: First words', false],
      ['Study this next: First words', true],
    ])
    expect(studied.getByText('5 of 30 words started')).toBeTruthy()

    // A theme not started: choosing it first, then the quieter practice of the whole theme.
    expect(actions('Daily life')).toEqual([
      ['Study this next: Daily life', false],
      ['Practise this theme: Daily life', true],
    ])
    expect(card('Daily life').classList.contains('is-new')).toBe(true)
    expect(card('Daily life').classList.contains('has-practise')).toBe(true)
    expect(screen.getAllByRole('link', { name: /^Practise this theme/ }).map((a) => a.getAttribute('href'))).toEqual([
      '/practice?theme=later-words',
      '/practice?theme=first-words',
      '/practice?theme=daily-life',
    ])
    expect(within(card('Daily life')).getByText('0 of 25 words started')).toBeTruthy()
  })

  it('offers practice in every group, and leaves it out only where no word can be practised', async () => {
    const ctx = await setup()
    withMoreThemes(ctx.client)
    await answerNew(ctx.client, ctx.env, 5)
    await ctx.client.updateSettings({ activeTheme: 'later-words' })
    // Every word of one theme is set aside: the theme stays where the plan puts it, without practice.
    for (const e of themeEntries(ctx.client.snapshot.corpus!, 'daily-life')) await ctx.client.setFlag(corpusWordId(e.entryId), 'known')
    renderWith(<Themes />, ctx)
    expect(themesIn('Not started')).toEqual(['Daily life'])
    expect(screen.getAllByRole('link', { name: /^Practise this theme/ }).map((a) => a.getAttribute('aria-label'))).toEqual(['Practise this theme: Later words', 'Practise this theme: First words'])
    expect(cardActions('Daily life').map((el) => el.getAttribute('aria-label'))).toEqual(['Study this next: Daily life'])
    // Practice starts nothing, so it moves no theme to another group.
    expect(groups()).toEqual(['Studying now', 'Studied', 'Not started'])
  })

  it('leaves out the not-started group once every theme is started or chosen', async () => {
    const ctx = await setup()
    withMoreThemes(ctx.client)
    await answerNew(ctx.client, ctx.env, 5)
    const dailyLife = corpusWordId(themeEntries(ctx.client.snapshot.corpus!, 'daily-life')[0]!.entryId)
    await ctx.client.answer({ wordId: dailyLife, mode: 'flashcard', direction: 'en_to_l1', grade: Grade.Good, latencyMs: 2_000, practice: false })
    await ctx.client.updateSettings({ activeTheme: 'later-words' })
    renderWith(<Themes />, ctx)
    expect(groups()).toEqual(['Studying now', 'Studied'])
    expect(themesIn('Studied')).toEqual(['Daily life', 'First words'])
  })

  it('moves a chosen theme to the top, says so, and drops the one before by its own state', async () => {
    const ctx = await setup()
    withMoreThemes(ctx.client)
    await answerNew(ctx.client, ctx.env, 5)
    await ctx.client.updateSettings({ activeTheme: 'later-words' })
    renderWith(<Themes />, ctx)
    expect(status()).toBe('')
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Study this next: First words' })))
    expect(ctx.client.snapshot.settings.activeTheme).toBe('first-words')
    expect(themesIn('Studying now')).toEqual(['First words'])
    // Later words has no started word: it drops to the last group, in the pack's order.
    expect(themesIn('Not started')).toEqual(['Daily life', 'Later words'])
    expect(screen.queryByRole('region', { name: 'Studied' })).toBeNull()
    expect(status()).toBe('Now studying: First words')
    // The card jumped: focus goes with it.
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 3, name: 'First words' }))
    expect(within(group('Studying now')).getByRole('link', { name: 'Practise this theme: First words' })).toBeTruthy()

    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Study this next: Daily life' })))
    expect(themesIn('Studying now')).toEqual(['Daily life'])
    expect(themesIn('Studied')).toEqual(['First words'])
    expect(status()).toBe('Now studying: Daily life')
  })

  it('clears the choice: the theme goes back to its group, and the line says the path leads again', async () => {
    const ctx = await setup()
    withMoreThemes(ctx.client)
    await answerNew(ctx.client, ctx.env, 5)
    await ctx.client.updateSettings({ activeTheme: 'first-words' })
    renderWith(<Themes />, ctx)
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Back to the path' })))
    expect(ctx.client.snapshot.settings.activeTheme).toBeNull()
    expect(themesIn('Studying now')).toEqual([])
    expect(themesIn('Studied')).toEqual(['First words'])
    expect(status()).toBe('No theme chosen. New words follow your path.')
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 3, name: 'First words' }))
  })

  it('heads the groups at level 2 and the themes at level 3, and names every action with its theme', async () => {
    const ctx = await setup()
    withMoreThemes(ctx.client)
    await answerNew(ctx.client, ctx.env, 5)
    await ctx.client.updateSettings({ activeTheme: 'first-words' })
    renderWith(<Themes />, ctx)
    expect(screen.getAllByRole('heading').map((h) => `${h.tagName} ${h.textContent}`)).toEqual([
      'H1 Themes',
      'H2 Studying now',
      'H3 First words',
      'H2 Not started',
      'H3 Daily life',
      'H3 Later words',
    ])
    const names = screen.getAllByRole('button', { name: /^Study this next/ }).map((b) => b.getAttribute('aria-label'))
    expect(names).toEqual(['Study this next: Daily life', 'Study this next: Later words'])
    expect(new Set(names).size).toBe(names.length)
  })

  it('speaks Bulgarian', async () => {
    const ctx = await setup()
    withMoreThemes(ctx.client)
    await answerNew(ctx.client, ctx.env, 5)
    renderWith(<Themes />, { ...ctx, locale: 'bg' })
    expect(groups()).toEqual(['Учите сега', 'Започнати', 'Незапочнати'])
    expect(screen.getByText('Няма избрана тема. Новите думи следват вашия път.')).toBeTruthy()
  })
})

describe('Themes: search', () => {
  const box = () => screen.getByRole<HTMLInputElement>('searchbox', { name: 'Search themes' })
  const type = (query: string) => fireEvent.change(box(), { target: { value: query } })
  const found = () => screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)
  const matched = (title: string) => [...card(title).querySelectorAll('.theme-matches li')].map((li) => li.textContent)

  /** Every word gains one more accepted translation, so one query finds them all. */
  function tagEveryWord(ctx: Awaited<ReturnType<typeof setup>>, extra: string) {
    const snapshot = ctx.client.snapshot
    const entries = new Map([...snapshot.corpus!.entries].map(([id, e]) => [id, { ...e, translations: [...e.translations, extra] }]))
    act(() => ctx.client.store.set({ ...snapshot, corpus: { ...snapshot.corpus!, entries } }))
  }

  it('keeps only the themes that hold the word, in one list, each naming the words that matched', async () => {
    const ctx = await setup()
    withMoreThemes(ctx.client)
    renderWith(<Themes />, ctx)
    type('tea')
    expect(groups()).toEqual(['1 theme found'])
    expect(found()).toEqual(['First words'])
    expect(matched('First words')).toEqual(['teacher учител', 'tea чай'])
    expect(status()).toBe('1 theme found')
    // A word of two themes stands under both, in the pack's order; each card says where its theme stands.
    type('Key')
    expect(groups()).toEqual(['2 themes found'])
    expect(found()).toEqual(['Daily life', 'Later words'])
    expect(matched('Daily life')).toEqual(['key ключ'])
    expect(within(card('Daily life')).getByText('Not started')).toBeTruthy()
    expect(within(card('Daily life')).getByRole('button', { name: 'Study this next: Daily life' })).toBeTruthy()
  })

  it('finds a theme by a translation, by a sense note and by its own name', async () => {
    const ctx = await setup()
    withMoreThemes(ctx.client)
    renderWith(<Themes />, ctx)
    type('маса')
    expect(matched('Daily life')).toEqual(['table маса'])
    type('часовник')
    expect(matched('Later words')).toEqual(['time време (по часовник)'])
    // By name: the theme stays, with no word to name. A name in the other language finds it too.
    type('later')
    expect(found()).toEqual(['Later words'])
    expect(matched('Later words')).toEqual([])
    type('всекидн')
    expect(found()).toEqual(['Daily life'])
  })

  it('shows every theme, in its groups, until two letters are typed, and again when the search is emptied', async () => {
    const ctx = await setup()
    withMoreThemes(ctx.client)
    renderWith(<Themes />, ctx)
    type('k')
    expect(groups()).toEqual(['Studying now', 'Not started'])
    expect(within(card('Daily life')).queryByText('Not started')).toBeNull()
    type('ke')
    expect(groups()).toEqual(['2 themes found'])
    fireEvent.keyDown(box(), { key: 'Escape' })
    expect(box().value).toBe('')
    expect(groups()).toEqual(['Studying now', 'Not started'])
    expect(status()).toBe('')
  })

  it('says when no theme matches, and offers every theme again', async () => {
    const ctx = await setup()
    renderWith(<Themes />, ctx)
    type(' zzz ')
    expect(groups()).toEqual(['No theme has “zzz”.'])
    expect(status()).toBe('No theme has “zzz”.')
    expect(screen.queryAllByRole('heading', { level: 3 })).toEqual([])
    fireEvent.click(screen.getByRole('button', { name: 'Show all themes' }))
    expect(box().value).toBe('')
    expect(found()).toEqual(['Daily life'])
  })

  it('names three matching words on a card and five of no theme, and counts the rest', async () => {
    const ctx = await setup()
    renderWith(<Themes />, ctx)
    tagEveryWord(ctx, 'zqx')
    type('zqx')
    expect(found()).toEqual(['Daily life'])
    expect(matched('Daily life')).toEqual(['breakfast закуска', 'lunch обяд', 'dinner вечеря', '+22 more'])
    // The other 35 words are in no theme big enough to offer: they are in the course all the same.
    expect(screen.getByText(/^Also in the course, in no theme:/).textContent).toBe(
      'Also in the course, in no theme: hello здравей, goodbye довиждане, please моля, thank you благодаря, yes да, +30 more',
    )
  })

  it('lists a matching word of no theme though no theme matches', async () => {
    const ctx = await setup()
    renderWith(<Themes />, ctx)
    type('teach')
    expect(groups()).toEqual(['No theme has “teach”.'])
    expect(screen.getByText(/^Also in the course/).textContent).toBe('Also in the course, in no theme: teacher учител')
    const line = screen.getByRole('link', { name: /^Also in the course, in no theme:/ })
    expect(line.getAttribute('href')).toBe('/search?q=teach')
    expect(line.textContent).toBe('Also in the course, in no theme: teacher учител')
  })

  it('chooses a theme from the results, which stay as they are', async () => {
    const ctx = await setup()
    withMoreThemes(ctx.client)
    renderWith(<Themes />, ctx)
    type('key')
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Study this next: Daily life' })))
    expect(ctx.client.snapshot.settings.activeTheme).toBe('daily-life')
    expect(found()).toEqual(['Daily life', 'Later words'])
    expect(within(card('Daily life')).getByText('Studying now')).toBeTruthy()
    expect(within(card('Daily life')).queryByText('Not started')).toBeNull()
    expect(status()).toBe('Now studying: Daily life')
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 3, name: 'Daily life' }))
  })

  it('searches in Bulgarian', async () => {
    const ctx = await setup()
    renderWith(<Themes />, { ...ctx, locale: 'bg' })
    fireEvent.change(screen.getByRole('searchbox', { name: 'Търсене в темите' }), { target: { value: 'КЛЮЧ' } })
    expect(groups()).toEqual(['Намерена е 1 тема'])
    expect(found()).toEqual(['Всекидневие'])
  })

  it('links a theme’s name to its page of words, and "+N more" to that page with the search', async () => {
    const ctx = await setup()
    renderWith(<Themes />, ctx)
    expect(screen.getByRole('link', { name: 'Daily life' }).getAttribute('href')).toBe('/themes/daily-life')
    tagEveryWord(ctx, 'zqx')
    type(' zqx ')
    expect(screen.getByRole('link', { name: '+22 more: Daily life' }).getAttribute('href')).toBe('/themes/daily-life?q=zqx')
    expect(screen.getByRole('link', { name: 'Daily life' }).getAttribute('href')).toBe('/themes/daily-life')
  })

  it('has no search when there is no theme to find', async () => {
    const ctx = await setup()
    const snapshot = ctx.client.snapshot
    renderWith(<Themes />, ctx)
    act(() => ctx.client.store.set({ ...snapshot, corpus: { ...snapshot.corpus!, themes: [] } }))
    expect(screen.queryByRole('searchbox')).toBeNull()
  })
})

describe('Themes in a trial (#244)', () => {
  it('shows the themes the whole course offers, each with its size there, and none to open, choose or practise', async () => {
    const ctx = await setupTrial()
    renderWith(<Themes />, ctx)
    expect(screen.getByRole('heading', { level: 1, name: 'Themes' })).toBeTruthy()
    expect(screen.getByText(/^Themes come with the whole course: pick one and its words come first\./)).toBeTruthy()
    expect(screen.getAllByRole('link', { name: 'Create an account' }).map((a) => a.getAttribute('href'))).toEqual(['/signin', '/signin'])
    // The pack's order, the names as headings right under the page's title, the sizes in words.
    const [teaser, ...cards] = screen.getAllByRole('listitem')
    expect(within(teaser!).getByRole('heading', { level: 2, name: 'My cards' })).toBeTruthy()
    expect(cards.map((card) => within(card).getByRole('heading', { level: 2 }).textContent)).toEqual(['Daily life', 'Travel and transport'])
    expect(within(cards[0]!).getByText('240 words')).toBeTruthy()
    expect(within(cards[1]!).getByText('1 word')).toBeTruthy()
    // Each card says why it does not open (#289).
    for (const card of cards) expect(within(card).getByText('With an account').closest('.theme-tag')?.getAttribute('aria-hidden')).toBeNull()
    // Nothing to open, choose, practise or search (the teaser's one link signs in); and not the fault-like line of a course with no theme yet.
    for (const card of cards) expect(within(card).queryByRole('link')).toBeNull()
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.queryByRole('search')).toBeNull()
    expect(screen.queryByText('No themes are big enough yet.')).toBeNull()
  })

  it('says only that themes come with the course when the trial pack names none', async () => {
    const ctx = await setupTrial()
    const sizes = ctx.client.snapshot.corpus!.trial!.themes as Record<string, number>
    for (const id of Object.keys(sizes)) delete sizes[id]
    renderWith(<Themes />, ctx)
    expect(screen.getByText(/^Themes come with the whole course/)).toBeTruthy()
    // Only the teaser stands; no closed theme card.
    expect(document.querySelectorAll('.theme-card')).toHaveLength(1)
    expect(document.querySelector('.themes-trial-cards')).toBeTruthy()
    expect(screen.queryByText('No themes are big enough yet.')).toBeNull()
  })
})

describe('Themes in a trial with an open theme (#290)', () => {
  it('shows the open theme as a course card first, then the closed cards', async () => {
    const ctx = await setupTrial({ openTheme: 'daily-life' })
    renderWith(<Themes />, ctx)
    const cards = screen.getAllByRole('listitem').slice(1)
    expect(within(cards[0]!).getByRole('heading', { name: 'Daily life' })).toBeTruthy()
    expect(within(cards[0]!).getByRole('button', { name: /Study this next/ })).toBeTruthy()
    const closed = cards.slice(1)
    expect(closed.length).toBeGreaterThan(0)
    for (const card of closed) {
      expect(within(card).queryByRole('button')).toBeNull()
      // The heading above says it once; the tag stays to be seen but is not read out per card.
      expect(within(card).getByText('With an account').closest('.theme-tag')?.getAttribute('aria-hidden')).toBe('true')
      expect(within(card).queryByRole('heading', { name: 'Daily life' })).toBeNull()
    }
    expect(screen.getAllByRole('link', { name: 'Create an account' }).map((a) => a.getAttribute('href'))).toEqual(['/signin', '/signin'])
    expect(screen.queryByRole('search')).toBeNull()
    // The closed cards stand under a heading of their own, not as part of "Not started".
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['Studying now', 'My cards', 'Not started', 'With an account'])
    expect(screen.getByRole('heading', { level: 2, name: 'With an account' }).closest('section')?.contains(closed[0]!)).toBe(true)
  })

  it('chooses the open theme', async () => {
    const ctx = await setupTrial({ openTheme: 'daily-life' })
    renderWith(<Themes />, ctx)
    await act(async () => fireEvent.click(screen.getByRole('button', { name: /Study this next/ })))
    expect(ctx.client.snapshot.settings.activeTheme).toBe('daily-life')
  })
})

describe('Themes in a trial with a leftover chosen theme (#290)', () => {
  it('offers no way back to the path, with or without an open theme', async () => {
    const plain = await setupTrial()
    await plain.client.updateSettings({ activeTheme: 'food' })
    renderWith(<Themes />, plain)
    expect(screen.queryByRole('button', { name: 'Back to the path' })).toBeNull()
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['My cards', 'Daily life', 'Travel and transport'])
    cleanup()
    const open = await setupTrial({ openTheme: 'daily-life' })
    await open.client.updateSettings({ activeTheme: 'food' })
    renderWith(<Themes />, open)
    expect(screen.queryByRole('button', { name: 'Back to the path' })).toBeNull()
    const cards = screen.getAllByRole('listitem').slice(1)
    expect(within(cards[0]!).getByRole('heading', { name: 'Daily life' })).toBeTruthy()
    expect(within(cards[0]!).getByRole('button', { name: /Study this next/ })).toBeTruthy()
    expect(screen.getByRole('heading', { level: 2, name: 'Not started' })).toBeTruthy()
    // Nothing offered is chosen: the first group says so.
    expect(document.querySelector('.theme-none-chosen')).toBeTruthy()
    expect(document.querySelector('.theme-group-new')!.contains(cards[0]!)).toBe(true)
  })
})

type Ctx = Awaited<ReturnType<typeof setup>>
const addCard = (ctx: Ctx, content: Parameters<Ctx['client']['addCard']>[0]) => act(() => ctx.client.addCard(content, 'manual', ctx.client.snapshot.corpus!.l1))
const withCards = async () => {
  const ctx = await setup()
  await addCard(ctx, { type: 'phrase', text: 'break the ice', meaning: 'start a conversation' })
  await addCard(ctx, { type: 'error', prompt: 'He go to school.', answer: 'He goes to school.', mistake: 'He go' })
  await importDeck(ctx, 'basics', ['from a deck'])
  return ctx
}

describe('Themes: the My decks group', () => {
  it('shows Studying now above My decks above Words', async () => {
    const ctx = await withCards()
    withMoreThemes(ctx.client)
    renderWith(<Themes />, ctx)
    expect(groups()).toEqual(['Studying now', 'My decks', 'Words'])
    const words = within(group('Words'))
    expect(words.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Not started'])
    expect(words.getAllByRole('heading', { level: 4 }).length).toBeGreaterThan(0)
  })

  it('My cards card: count, due, Practise and Open my cards', async () => {
    renderWith(<Themes />, await withCards())
    const mine = within(card('My cards'))
    expect(mine.getByText('3 cards · 2 due today')).toBeTruthy()
    expect(mine.getByRole('link', { name: 'My cards' }).getAttribute('href')).toBe('/cards')
    expect(mine.getByRole('link', { name: 'Practise: My cards' }).getAttribute('href')).toBe('/practice/words?scope=cards')
    const open = mine.getByRole('link', { name: 'Open my cards' })
    expect(open.getAttribute('href')).toBe('/cards')
    expect(open.classList.contains('is-quiet')).toBe(true)
    expect(mine.getByText('0 of 3 cards started')).toBeTruthy()
  })

  it('Mistake hunt shows only with a mistake card', async () => {
    const ctx = await setup()
    await addCard(ctx, { type: 'phrase', text: 'break the ice', meaning: 'start a conversation' })
    renderWith(<Themes />, ctx)
    expect(screen.queryByRole('heading', { name: 'Mistake hunt' })).toBeNull()
    cleanup()
    renderWith(<Themes />, await withCards())
    const link = within(card('Mistake hunt')).getByRole('link', { name: 'Practise: Mistake hunt' })
    expect(link.getAttribute('href')).toBe('/practice/words?scope=mistakes')
    expect(within(card('Mistake hunt')).getByText('0 of 1 mistake started')).toBeTruthy()
  })

  it('Own cards: Practise, Open and Always in daily study', async () => {
    renderWith(<Themes />, await withCards())
    const el = card('Own cards')
    const own = within(el)
    expect(own.getByRole('link', { name: 'Own cards' }).getAttribute('href')).toBe('/cards?group=own')
    expect(own.getByRole('link', { name: 'Practise: Own cards' }).getAttribute('href')).toBe('/practice/words?scope=cards&group=own')
    const open = own.getByRole('link', { name: 'Open: Own cards' })
    expect(open.getAttribute('href')).toBe('/cards?group=own')
    expect(open.classList.contains('is-quiet')).toBe(true)
    expect(own.getByText('Always in daily study')).toBeTruthy()
    expect(own.getByText('Added by you', { exact: false })).toBeTruthy()
    expect(el.classList.contains('is-active')).toBe(false)
    expect(own.queryByText(/Studying now/)).toBeNull()
  })

  it('a deck not in study stands in My decks with Study now and Practise this deck', async () => {
    renderWith(<Themes />, await withCards())
    const el = card('Basics')
    expect(group('My decks').contains(el)).toBe(true)
    expect(el.className).toBe('panel theme-card is-studied')
    const deck = within(el)
    expect(deck.getByRole('link', { name: 'Basics' }).getAttribute('href')).toBe('/cards?deck=basics')
    expect(deck.getByRole('button', { name: 'Study Basics now' }).textContent).toBe('Study now')
    expect(deck.getByRole('link', { name: 'Practise this deck: Basics' }).getAttribute('href')).toBe('/practice/words?scope=cards&deck=basics')
    expect(deck.getByText('0 of 1 card started')).toBeTruthy()
    expect(deck.queryByText(/Studying now/)).toBeNull()
  })

  it('a learner with no cards sees the one quiet row and no My decks or Words group', async () => {
    const ctx = await setup()
    renderWith(<Themes />, ctx)
    expect(groups()).not.toContain('My decks')
    expect(groups()).not.toContain('Words')
    const row = document.querySelector('.themes-head .themes-cards-empty')!
    expect(row.querySelector('a[href="/cards/new"]')!.textContent).toBe('Add your own phrases and mistakes')
    expect(row.querySelector('a[href="/cards/import"]')!.textContent).toBe('Import a deck')
  })

  it('a trial shows one locked My cards card and no card entries', async () => {
    const ctx = await setupTrial()
    renderWith(<Themes />, ctx)
    const items = document.querySelectorAll<HTMLElement>('.themes-trial-cards li')
    expect(items).toHaveLength(1)
    const card = within(items[0]!)
    expect(card.getByRole('heading', { name: 'My cards' })).toBeTruthy()
    expect(card.getByText('Add your own phrases and mistakes, and import starter decks')).toBeTruthy()
    expect(card.getByText('With an account')).toBeTruthy()
    expect(card.getByRole('link', { name: 'Create an account' }).getAttribute('href')).toBe('/signin')
    expect(document.querySelector('.themes-page .theme-card')).toBe(items[0])
    expect(document.querySelector('.themes-cards-empty')).toBeNull()
    expect(screen.queryByRole('region', { name: 'My decks' })).toBeNull()
    for (const href of ['/cards', '/cards/new', '/cards/import']) expect(document.querySelector(`a[href="${href}"]`)).toBeNull()
  })

  it('a trial with no open theme still shows the teaser first', async () => {
    const ctx = await setupTrial()
    renderWith(<Themes />, ctx)
    expect(document.querySelector('.themes-page > .themes-trial-cards')).toBeTruthy()
    expect(document.querySelector('.themes-trial-cards ~ .theme-grid')).toBeTruthy()
    expect(document.querySelector('.is-ruled')).toBeNull()
  })

  it('a trial shows the teaser after the now group', async () => {
    const ctx = await setupTrial({ openTheme: 'daily-life' })
    renderWith(<Themes />, ctx)
    const now = document.querySelector('.theme-group-now')!
    const teaser = document.querySelector('.themes-trial-cards')!
    expect(now.compareDocumentPosition(teaser) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('a learner with cards has rules above My decks and Words', async () => {
    renderWith(<Themes />, await withCards())
    expect(document.querySelector('.theme-group-now')!.classList.contains('is-ruled')).toBe(false)
    expect(document.querySelector('.theme-group-mine')!.classList.contains('is-ruled')).toBe(true)
    expect(document.querySelector('.theme-group-words')!.classList.contains('is-ruled')).toBe(true)
  })

  it('a learner with no cards has the rule under the invite row', async () => {
    renderWith(<Themes />, await setup())
    expect(document.querySelector('.themes-cards-empty')).toBeTruthy()
    expect(document.querySelector('.theme-group-now.is-ruled')).toBeTruthy()
  })

  it('a search shows no rule', async () => {
    renderWith(<Themes />, await withCards())
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'daily' } })
    expect(document.querySelector('.is-ruled')).toBeNull()
  })

  it('a search hides My decks, the deck cards and Words', async () => {
    renderWith(<Themes />, await withCards())
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'daily' } })
    expect(screen.queryByRole('region', { name: 'My decks' })).toBeNull()
    expect(screen.queryByRole('region', { name: 'Words' })).toBeNull()
    expect(screen.queryByRole('heading', { name: 'Basics' })).toBeNull()
  })

  it('every card of My decks is a plain theme-card', async () => {
    renderWith(<Themes />, await withCards())
    const items = [...group('My decks').querySelectorAll('li')]
    expect(items).toHaveLength(4)
    for (const li of items) expect(li.className).toBe('panel theme-card is-studied')
  })

  it('the heading levels under Words', async () => {
    renderWith(<Themes />, await withCards())
    const words = group('Words')
    expect(words.querySelector('h2')!.textContent).toBe('Words')
    expect([...words.querySelectorAll('h3.theme-subgroup')].map((h) => h.textContent)).toEqual(['Not started'])
    expect([...words.querySelectorAll('h4')].map((h) => h.textContent)).toEqual(['Daily life'])
    expect(words.querySelector('li h3')).toBeNull()
  })

  it('the heading levels under My decks', async () => {
    renderWith(<Themes />, await withCards())
    const mine = group('My decks')
    expect(mine.querySelector('h2')!.textContent).toBe('My decks')
    const subs = [...mine.querySelectorAll('h3.theme-subgroup')]
    expect(subs.map((h) => h.textContent)).toEqual(['Your cards', 'Imported decks'])
    expect([...mine.querySelectorAll('h4')].map((h) => h.textContent)).toEqual(['My cards', 'Mistake hunt', 'Own cards', 'Basics'])
    expect(mine.querySelector('li h3')).toBeNull()
    expect(mine.querySelectorAll('ul.theme-grid')).toHaveLength(2)
    const basics = within(mine).getByRole('heading', { level: 4, name: 'Basics' })
    const own = within(mine).getByRole('heading', { level: 4, name: 'Own cards' })
    expect(subs[1]!.compareDocumentPosition(basics) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(subs[1]!.compareDocumentPosition(own) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy()
  })

  it('leaves out Imported decks when every deck is in daily study', async () => {
    const ctx = await withCards()
    await ctx.client.updateSettings({ studyDecks: ['basics'] })
    renderWith(<Themes />, ctx)
    const mine = group('My decks')
    expect([...mine.querySelectorAll('h3.theme-subgroup')].map((h) => h.textContent)).toEqual(['Your cards'])
    expect(screen.getByRole('heading', { level: 3, name: 'Basics' })).toBeTruthy()
  })

  it('leaves out Imported decks with no imported deck', async () => {
    const ctx = await setup()
    await addCard(ctx, { type: 'phrase', text: 'break the ice', meaning: 'start a conversation' })
    await addCard(ctx, { type: 'error', prompt: 'He go to school.', answer: 'He goes to school.', mistake: 'He go' })
    renderWith(<Themes />, ctx)
    const mine = group('My decks')
    expect([...mine.querySelectorAll('h3.theme-subgroup')].map((h) => h.textContent)).toEqual(['Your cards'])
    expect(mine.querySelectorAll('ul.theme-grid')).toHaveLength(1)
  })

  it('Imported decks shows readable names', async () => {
    const ctx = await setup()
    await importDeck(ctx, 'deck:collocations-a2', ['make a decision'])
    renderWith(<Themes />, ctx)
    const mine = group('My decks')
    const sub = within(mine).getByRole('heading', { level: 3, name: 'Imported decks' })
    const h4 = within(mine).getByRole('heading', { level: 4, name: 'Collocations A2' })
    expect(sub.compareDocumentPosition(h4) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('My decks stays one region, named by its h2', async () => {
    renderWith(<Themes />, await withCards())
    const mine = group('My decks')
    expect(mine.getAttribute('aria-labelledby')).toBe(mine.querySelector('h2')!.id)
    expect(screen.queryByRole('region', { name: 'Your cards' })).toBeNull()
    expect(screen.queryByRole('region', { name: 'Imported decks' })).toBeNull()
    const ids = [...document.querySelectorAll('[id]')].map((el) => el.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('imported decks have a neutral icon, your cards keep theirs', async () => {
    const ctx = await withCards()
    const icon = (title: string) => card(title).querySelector('.theme-icon')!
    renderWith(<Themes />, ctx)
    expect(icon('Basics').classList.contains('is-neutral')).toBe(true)
    for (const title of ['My cards', 'Own cards']) {
      expect(icon(title).classList.contains('is-neutral')).toBe(false)
      expect(icon(title).classList.contains('is-amber')).toBe(false)
    }
    expect(icon('Mistake hunt').classList.contains('is-amber')).toBe(true)
    expect(icon('Mistake hunt').classList.contains('is-neutral')).toBe(false)
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Study Basics now' })))
    expect(document.querySelector('.theme-group-now')!.contains(icon('Basics'))).toBe(true)
    expect(icon('Basics').classList.contains('is-neutral')).toBe(true)
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Study this next: Daily life' })))
    expect(icon('Daily life').classList.contains('is-neutral')).toBe(false)
  })
})

describe('Themes: opt-in decks', () => {
  const study = () => screen.getByRole('button', { name: 'Study Basics now' })

  it('has no deck in daily study by default', async () => {
    const ctx = await withCards()
    renderWith(<Themes />, ctx)
    expect(ctx.client.snapshot.settings.studyDecks).toEqual([])
    expect(group('My decks').contains(card('Basics'))).toBe(true)
    expect(within(card('Basics')).getByText('Study now')).toBeTruthy()
  })

  it('Study now adds the deck and moves it to Studying now', async () => {
    const ctx = await withCards()
    renderWith(<Themes />, ctx)
    await act(async () => fireEvent.click(study()))
    expect(ctx.client.snapshot.settings.studyDecks).toEqual(['basics'])
    const el = card('Basics')
    expect(document.querySelector('.theme-group-now')!.contains(el)).toBe(true)
    expect(el.classList.contains('is-active')).toBe(true)
    const deck = within(el)
    expect(deck.getByText('Studying now').textContent).toBe('✓ Studying now')
    expect(deck.getByRole('link', { name: 'Practise this deck: Basics' })).toBeTruthy()
    expect(deck.getByRole('button', { name: 'Stop studying Basics' }).textContent).toBe('Stop studying')
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('heading', { level: 3, name: 'Basics' })))
  })

  it('Stop studying moves focus to the deck title in My decks', async () => {
    const ctx = await withCards()
    await ctx.client.updateSettings({ studyDecks: ['basics'] })
    renderWith(<Themes />, ctx)
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Stop studying Basics' })))
    await waitFor(() => expect(document.activeElement).toBe(within(group('My decks')).getByRole('heading', { level: 4, name: 'Basics' })))
  })

  it('Stop studying removes it and moves it back to My decks', async () => {
    const ctx = await withCards()
    await ctx.client.updateSettings({ studyDecks: ['basics'] })
    renderWith(<Themes />, ctx)
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Stop studying Basics' })))
    expect(ctx.client.snapshot.settings.studyDecks).toEqual([])
    expect(group('My decks').contains(card('Basics'))).toBe(true)
  })

  it('a stale name is dropped on the next toggle', async () => {
    const ctx = await withCards()
    await ctx.client.updateSettings({ studyDecks: ['gone'] })
    renderWith(<Themes />, ctx)
    await act(async () => fireEvent.click(study()))
    expect(ctx.client.snapshot.settings.studyDecks).toEqual(['basics'])
  })

  it('two quick Study now clicks both stay', async () => {
    const ctx = await withCards()
    await importDeck(ctx, 'travel', ['at the airport'], 100)
    renderWith(<Themes />, ctx)
    const first = screen.getByRole('button', { name: 'Study Basics now' })
    const second = screen.getByRole('button', { name: 'Study Travel now' })
    await act(async () => {
      fireEvent.click(first)
      fireEvent.click(second)
    })
    await waitFor(() => expect(ctx.client.snapshot.settings.studyDecks.slice().sort()).toEqual(['basics', 'travel']))
  })

  it('a starter deck shows its readable name and keeps the raw key in links and settings', async () => {
    const ctx = await setup()
    await importDeck(ctx, 'deck:collocations-a2', ['make a decision'])
    renderWith(<Themes />, ctx)
    const el = card('Collocations A2')
    const deck = within(el)
    const href = deck.getByRole('link', { name: 'Practise this deck: Collocations A2' }).getAttribute('href')!
    expect(new URLSearchParams(href.split('?')[1]).get('deck')).toBe('deck:collocations-a2')
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Study Collocations A2 now' })))
    expect(ctx.client.snapshot.settings.studyDecks).toEqual(['deck:collocations-a2'])
    expect(status()).toBe('Collocations A2 is in daily study.')
  })

  it("says the deck's new state in the status line", async () => {
    renderWith(<Themes />, await withCards())
    await act(async () => fireEvent.click(study()))
    expect(status()).toBe('Basics is in daily study.')
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Stop studying Basics' })))
    expect(status()).toBe('Basics left daily study: it brings no new cards.')
  })

  it('says why a deck could not be studied', async () => {
    const ctx = await withCards()
    vi.spyOn(ctx.client, 'updateSettings').mockRejectedValueOnce(new Error('offline'))
    renderWith(<Themes />, ctx)
    await act(async () => fireEvent.click(study()))
    expect(status()).toContain('Your change wasn’t saved')
    expect(ctx.client.snapshot.settings.studyDecks).toEqual([])
    expect(study()).toBeTruthy()
  })

  it('own cards are always in daily study', async () => {
    const ctx = await withCards()
    await ctx.client.updateSettings({ newCardLimit: 5 })
    renderWith(<Themes />, ctx)
    const own = within(card('Own cards'))
    expect(own.getByText('Always in daily study')).toBeTruthy()
    expect(own.queryByRole('button')).toBeNull()
    const cards = [...ctx.client.snapshot.cards!.entries()]
    const ownIds = cards.filter(([, c]) => c.deck === undefined || c.deck === null).map(([id]) => id)
    const deckIds = cards.filter(([, c]) => c.deck === 'basics').map(([id]) => id)
    const planned = ctx.client.snapshot.plan!.newWords
    expect(ownIds.some((id) => planned.includes(id))).toBe(true)
    expect(deckIds.some((id) => planned.includes(id))).toBe(false)
  })

  it('a trial shows no deck cards', async () => {
    renderWith(<Themes />, await setupTrial({ openTheme: 'daily-life' }))
    expect(document.querySelector('.theme-group-mine')).toBeNull()
    expect(screen.queryByRole('button', { name: /Study .* now/ })).toBeNull()
  })
})
