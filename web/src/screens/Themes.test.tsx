import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { corpusWordId, Grade, parseCardFile, previewImport, themeEntries } from '@wordado/core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { answerNew, renderWith, setup, setupTrial, withMoreThemes } from '../test/fixtures'
import { Themes } from './Themes'

afterEach(cleanup)

/** A group of themes: a region named by its heading. */
const group = (name: string) => screen.getByRole('region', { name })
const groups = () => screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)
const themesIn = (name: string) =>
  within(group(name))
    .queryAllByRole('heading', { level: 3 })
    .map((h) => h.textContent)
const card = (title: string) => screen.getByRole('heading', { level: 3, name: title }).closest('li')!
const status = () => screen.getByRole('status').textContent
/** A card's links and buttons, without its title (a link to the theme's page). */
const cardActions = (title: string) => [...card(title).querySelectorAll('a, button')].filter((el) => !el.closest('h3'))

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
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['My cards', 'Studying now', 'Not started', 'With an account'])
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
const importDeck = async (ctx: Ctx, deck: string, texts: readonly string[], idBase = 0) => {
  const { client } = ctx
  const file = { format: 'wordado-cards-1', target: 'en', l1: client.l1, cards: texts.map((text, i) => ({ id: `00000000-0000-4000-9000-${String(idBase + i).padStart(12, '0')}`, revision: 1, source: deck, type: 'phrase', text, meaning: 'm' })) }
  const parse = parseCardFile(file, { byteLength: 100, learnerL1: client.l1 })
  if (!parse.ok) throw new Error(parse.reason)
  const preview = previewImport(parse, { existing: new Map(), courseText: () => null, foldText: (x: string) => x.toLowerCase(), keepBoth: new Set(), restore: new Set() })
  await act(() => client.importCards(preview, { cards: parse.valid, keepBoth: new Set(), restore: new Set() }))
}
const withCards = async () => {
  const ctx = await setup()
  await addCard(ctx, { type: 'phrase', text: 'break the ice', meaning: 'start a conversation' })
  await addCard(ctx, { type: 'error', prompt: 'He go to school.', answer: 'He goes to school.', mistake: 'He go' })
  await importDeck(ctx, 'basics', ['from a deck'])
  return ctx
}

describe('Themes: the My cards group', () => {
  it('shows the My cards group above Studying now for a learner with cards', async () => {
    renderWith(<Themes />, await withCards())
    const titles = groups()
    expect(titles.indexOf('My cards')).toBeGreaterThanOrEqual(0)
    expect(titles.indexOf('My cards')).toBeLessThan(titles.indexOf('Studying now'))
  })

  it('the My cards card says the count and the due cards and opens the library', async () => {
    renderWith(<Themes />, await withCards())
    const mine = within(card('My cards'))
    expect(mine.getByText('3 cards · 3 due today')).toBeTruthy()
    expect(mine.getByRole('link', { name: 'My cards' }).getAttribute('href')).toBe('/cards')
    expect(mine.getByRole('link', { name: 'Open my cards' }).getAttribute('href')).toBe('/cards')
    expect(mine.getByText('3 New · 0 Learning · 0 Young · 0 Mature')).toBeTruthy()
  })

  it('Mistake hunt shows only with a mistake card and practises mistakes', async () => {
    const ctx = await setup()
    await addCard(ctx, { type: 'phrase', text: 'break the ice', meaning: 'start a conversation' })
    renderWith(<Themes />, ctx)
    expect(screen.queryByRole('heading', { level: 3, name: 'Mistake hunt' })).toBeNull()
    cleanup()
    renderWith(<Themes />, await withCards())
    const link = within(card('Mistake hunt')).getByRole('link', { name: 'Practise: Mistake hunt' })
    expect(link.getAttribute('href')).toBe('/practice/words?scope=mistakes')
    expect(link.textContent).toBe('Practise')
    expect(within(card('Mistake hunt')).getByText('0 of 1 mistake started')).toBeTruthy()
  })

  it('Own cards opens the library at the own group', async () => {
    renderWith(<Themes />, await withCards())
    const own = within(card('Own cards'))
    expect(own.getByRole('link', { name: 'Own cards' }).getAttribute('href')).toBe('/cards?group=own')
    expect(own.getByRole('link', { name: 'Open: Own cards' }).getAttribute('href')).toBe('/cards?group=own')
    expect(own.getByText('Added by you', { exact: false })).toBeTruthy()
  })

  it('each imported deck is a card with Practise this deck', async () => {
    renderWith(<Themes />, await withCards())
    const deck = within(card('basics'))
    expect(deck.getByRole('link', { name: 'basics' }).getAttribute('href')).toBe('/cards?deck=basics')
    expect(deck.getByRole('link', { name: 'Practise this deck: basics' }).getAttribute('href')).toBe('/practice/words?scope=cards&deck=basics')
    expect(deck.getByText('0 of 1 card started')).toBeTruthy()
  })

  it('a learner with no cards sees the one quiet row and no My cards group', async () => {
    const ctx = await setup()
    renderWith(<Themes />, ctx)
    expect(groups()).not.toContain('My cards')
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
    expect(screen.queryByRole('region', { name: 'My cards' })).toBeNull()
    for (const href of ['/cards', '/cards/new', '/cards/import']) expect(document.querySelector(`a[href="${href}"]`)).toBeNull()
  })

  it('a trial with no open theme still shows the teaser first', async () => {
    const ctx = await setupTrial()
    renderWith(<Themes />, ctx)
    expect(document.querySelector('.themes-page > .themes-trial-cards')).toBeTruthy()
    expect(document.querySelector('.themes-trial-cards ~ .theme-grid')).toBeTruthy()
    expect(document.querySelector('.is-ruled')).toBeNull()
  })

  it('a learner with cards has a rule between My cards and Studying now', async () => {
    renderWith(<Themes />, await withCards())
    expect(document.querySelector('.theme-group-mine')).toBeTruthy()
    expect(document.querySelector('.theme-group-now')!.classList.contains('is-ruled')).toBe(true)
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

  it('a search hides the My cards group', async () => {
    renderWith(<Themes />, await withCards())
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'daily' } })
    expect(screen.queryByRole('region', { name: 'My cards' })).toBeNull()
  })

  it('every card of the group is a plain theme-card', async () => {
    renderWith(<Themes />, await withCards())
    const items = [...group('My cards').querySelectorAll('li')]
    expect(items).toHaveLength(4)
    for (const li of items) expect(li.className).toBe('panel theme-card is-studied')
  })

  describe('the daily-study switch of an imported deck', () => {
    const pause = () => screen.getByRole('button', { name: 'Pause basics' })

    it('an imported deck says it is in daily study and offers Pause', async () => {
      renderWith(<Themes />, await withCards())
      const deck = within(card('basics'))
      expect(deck.getByText('In daily study').textContent).toBe('✓ In daily study')
      expect(deck.getByRole('button', { name: 'Pause basics' }).textContent).toBe('Pause')
      expect(deck.getByRole('link', { name: 'Practise this deck: basics' })).toBeTruthy()
      expect(deck.queryByText('Paused')).toBeNull()
    })

    it('a paused deck says Paused and offers Add to daily study', async () => {
      const ctx = await withCards()
      await act(() => ctx.client.updateSettings({ pausedDecks: ['basics'] }))
      renderWith(<Themes />, ctx)
      const deck = within(card('basics'))
      expect(deck.getByText('Paused')).toBeTruthy()
      expect(deck.queryByText('In daily study')).toBeNull()
      expect(deck.getByRole('button', { name: 'Add basics to daily study' }).textContent).toBe('Add to daily study')
      expect(deck.getByRole('link', { name: 'Practise this deck: basics' })).toBeTruthy()
    })

    it('own cards, My cards and Mistake hunt have no daily-study switch', async () => {
      renderWith(<Themes />, await withCards())
      for (const title of ['My cards', 'Own cards', 'Mistake hunt']) {
        expect(within(card(title)).queryByRole('button')).toBeNull()
        expect(within(card(title)).queryByText('In daily study')).toBeNull()
      }
    })

    it('Pause and Add to daily study save the paused decks, dropping names with no cards', async () => {
      const ctx = await withCards()
      await importDeck(ctx, 'travel', ['at the airport'], 100)
      await act(() => ctx.client.updateSettings({ pausedDecks: ['gone', 'travel'] }))
      renderWith(<Themes />, ctx)
      await act(async () => fireEvent.click(pause()))
      expect(ctx.client.snapshot.settings.pausedDecks).toEqual(['travel', 'basics'])
      await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Add travel to daily study' })))
      expect(ctx.client.snapshot.settings.pausedDecks).toEqual(['basics'])
      await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Add basics to daily study' })))
      expect(ctx.client.snapshot.settings.pausedDecks).toEqual([])
    })

    it('two quick Pause clicks both stay paused', async () => {
      const ctx = await withCards()
      await importDeck(ctx, 'travel', ['at the airport'], 100)
      renderWith(<Themes />, ctx)
      const first = screen.getByRole('button', { name: 'Pause basics' })
      const second = screen.getByRole('button', { name: 'Pause travel' })
      await act(async () => {
        fireEvent.click(first)
        fireEvent.click(second)
      })
      await waitFor(() => expect(ctx.client.snapshot.settings.pausedDecks.slice().sort()).toEqual(['basics', 'travel']))
    })

    it("says the deck's new state in the status line", async () => {
      renderWith(<Themes />, await withCards())
      await act(async () => fireEvent.click(pause()))
      expect(status()).toBe('basics is paused: it brings no new cards.')
      await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Add basics to daily study' })))
      expect(status()).toBe('basics is in daily study.')
    })

    it('says why a deck could not be paused', async () => {
      const ctx = await withCards()
      vi.spyOn(ctx.client, 'updateSettings').mockRejectedValueOnce(new Error('offline'))
      renderWith(<Themes />, ctx)
      await act(async () => fireEvent.click(pause()))
      expect(status()).toContain('Your change wasn’t saved')
      expect(ctx.client.snapshot.settings.pausedDecks).toEqual([])
      expect(screen.getByRole('button', { name: 'Pause basics' })).toBeTruthy()
    })
  })
})
