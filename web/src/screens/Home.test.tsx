import { act, cleanup, screen, within } from '@testing-library/react'
import { DAY_MS, Grade } from '@wordado/core'
import { afterEach, describe, expect, it } from 'vitest'
import { answerNew, fakeAudio, finishTrial, renderWith, setup, setupTrial } from '../test/fixtures'
import { Home } from './Home'

afterEach(cleanup)

describe('Home', () => {
  it('leads with today’s new words and starts a session', async () => {
    const ctx = await setup()
    renderWith(<Home />, ctx)
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('10 new words')
    expect(screen.getByRole('link', { name: 'Start studying' }).getAttribute('href')).toBe('/study')
    expect(screen.getByText('Study today to start a streak.')).toBeTruthy()
    expect(screen.getByText('0 XP today, 0 in all')).toBeTruthy()
  })

  it('says a course switch is pending, and still offers the installed course’s words (a switch synced while offline)', async () => {
    const ctx = await setup()
    renderWith(<Home />, ctx)
    expect(screen.queryByText(/when they have downloaded/)).toBeNull()
    // Another device switched to German, started before; this one has not got its words yet.
    await act(async () => {
      await ctx.client.switchCourse('de')
      await ctx.client.updateSettings({ l1: 'bg' })
    })
    expect(screen.getByText('Your words switch to German when they have downloaded.')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Start studying' }).getAttribute('href')).toBe('/study')
  })

  it('counts words chosen with Learn this word among today’s new words, within the daily limit (spec §7.4)', async () => {
    const ctx = await setup()
    await ctx.client.updateSettings({ declaredLevel: 'A2', newWordLimit: 2 })
    renderWith(<Home />, ctx)
    // Everything is below the declared level: nothing new until a word is chosen.
    expect(screen.queryByRole('link', { name: 'Start studying' })).toBeNull()
    await act(() => ctx.client.setToLearn('c:bread-1', true))
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('1 new word')
    expect(screen.getByRole('link', { name: 'Start studying' })).toBeTruthy()
    await act(() => ctx.client.setToLearn('c:milk-1', true))
    await act(() => ctx.client.setToLearn('c:water-1', true))
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('2 new words')
  })

  it('puts practice beside the main action, not among the single modes', async () => {
    const ctx = await setup()
    renderWith(<Home />, ctx)
    const actions = screen.getByRole('link', { name: 'Start studying' }).parentElement!
    expect(within(actions).getByRole('link', { name: 'Practise words you know' }).getAttribute('href')).toBe('/practice')
    const oneWay = screen.getByRole('navigation', { name: 'Study one way' })
    expect(within(oneWay).queryByRole('link', { name: 'Practise words you know' })).toBeNull()
  })

  it('gives streak and XP a card of their own, under a visible heading', async () => {
    const ctx = await setup()
    renderWith(<Home />, ctx)
    const card = screen.getByRole('region', { name: 'Streak and XP' })
    expect(within(card).getByText('Study today to start a streak.')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Streak and XP' }).className).not.toContain('visually-hidden')
  })

  it('offers single-mode sessions, listening only when audio can play', async () => {
    const ctx = await setup()
    const { unmount } = renderWith(<Home />, ctx)
    expect(screen.getByRole('link', { name: 'Flashcards' }).getAttribute('href')).toBe('/study?mode=flashcard')
    expect(screen.getByRole('link', { name: 'Multiple choice' })).toBeTruthy()
    expect(screen.queryByRole('link', { name: 'Listening' })).toBeNull()
    unmount()
    renderWith(<Home />, { ...ctx, audio: fakeAudio({ streamable: () => true }) })
    expect(screen.getByRole('link', { name: 'Listening' }).getAttribute('href')).toBe('/study?mode=listening_select')
  })

  it('says the day is done, and points to practice, once today’s words are answered', async () => {
    const ctx = await setup()
    renderWith(<Home />, ctx)
    await act(() => answerNew(ctx.client, ctx.env, 10))
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Nothing left for today.')
    expect(screen.getByRole('link', { name: 'Practise words you know' }).getAttribute('href')).toBe('/practice')
    expect(screen.getByText(/1-day streak/).textContent).toContain('Today counts.')
    expect(screen.getByText('100 XP today, 100 in all')).toBeTruthy()
    expect(screen.getByText('XP is confirmed when your progress syncs.')).toBeTruthy()
  })

  it('shows the capped figure first and the whole backlog second, and says new words wait', async () => {
    const ctx = await setup()
    await answerNew(ctx.client, ctx.env, 10)
    ctx.env.advance(30 * DAY_MS)
    await ctx.client.updateSettings({ reviewCap: 3 })
    renderWith(<Home />, ctx)
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('3 words to review')
    expect(screen.getByText('10 due in all. The rest wait for another day.')).toBeTruthy()
    expect(screen.getByText('New words wait until your reviews are under today’s limit.')).toBeTruthy()
  })

  it('speaks Bulgarian by default', async () => {
    const ctx = await setup()
    renderWith(<Home />, { ...ctx, locale: 'bg' })
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('10 нови думи')
  })
})

describe('Home: no onboarding question (plan 11)', () => {
  it('asks a fresh learner nothing about themes: the first-run setup does that now', async () => {
    const ctx = await setup()
    renderWith(<Home />, ctx)
    expect(ctx.client.snapshot.states.size).toBe(0)
    expect(ctx.client.snapshot.settings.activeTheme).toBeNull()
    expect(screen.queryByText('What do you want English for?')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Skip' })).toBeNull()
  })
})

describe('Home: listening follows the connection and the audio setting (spec §9.3, §11.1)', () => {
  it('drops listening when the device goes offline with nothing cached, and offers it again online', async () => {
    const ctx = await setup()
    const online = { value: true }
    Object.defineProperty(navigator, 'onLine', { get: () => online.value, configurable: true })
    renderWith(<Home />, { ...ctx, audio: fakeAudio({ streamable: () => navigator.onLine }) })
    expect(screen.getByRole('link', { name: 'Listening' })).toBeTruthy()
    online.value = false
    act(() => {
      window.dispatchEvent(new Event('offline'))
    })
    expect(screen.queryByRole('link', { name: 'Listening' })).toBeNull()
    online.value = true
    act(() => {
      window.dispatchEvent(new Event('online'))
    })
    expect(screen.getByRole('link', { name: 'Listening' })).toBeTruthy()
  })

  it('never offers listening with audio switched off', async () => {
    const ctx = await setup()
    await ctx.client.updateSettings({ audio: false })
    renderWith(<Home />, { ...ctx, audio: fakeAudio({ streamable: () => true }) })
    expect(screen.queryByRole('link', { name: 'Listening' })).toBeNull()
  })

  describe('at the end of a trial', () => {
    it('says every word is started and invites an account, above the practice link', async () => {
      const ctx = await setupTrial()
      await finishTrial(ctx.client, ctx.env)
      renderWith(<Home />, ctx)
      expect(screen.getByText('You have started every word of the demo.')).toBeTruthy()
      expect(screen.getByText(/Create an account to go on with the whole course\./)).toBeTruthy()
      expect(screen.getByRole('link', { name: 'Create an account' }).getAttribute('href')).toBe('/signin')
      // What an account gives (#289), with the size of the declared level's course.
      const gives = screen.getByRole('list', { name: 'With an account' })
      expect(within(gives).getAllByRole('listitem').map((item) => item.textContent)).toEqual([
        'The whole course: 12 units at B1 alone, every level, and its themes.',
        'Your progress kept in your account, on every device you sign in on.',
        'Your email is used to send you a sign-in code and to tell you about important changes to the service. News only if you ask for it, and you can delete your account at any time.',
      ])
      expect(screen.getByRole('link', { name: 'Practise words you know' })).toBeTruthy()
      const invite = screen.getByRole('link', { name: 'Create an account' })
      const practise = screen.getByRole('link', { name: 'Practise words you know' })
      expect(invite.compareDocumentPosition(practise) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    })

    it('does not say every word is started when the unit’s last words were set aside instead (#234)', async () => {
      const ctx = await setupTrial()
      const unit = ctx.client.snapshot.corpus!.units.find((u) => u.level === 'B1')!
      const [known, later, ...started] = unit.wordIds
      for (const wordId of started) {
        await ctx.client.answer({ wordId, mode: 'flashcard', direction: 'en_to_l1', grade: Grade.Good, latencyMs: 2_000, practice: false })
        ctx.env.advance(3_000)
      }
      await ctx.client.setFlag(known!, 'known')
      await ctx.client.setFlag(later!, 'suspended')
      renderWith(<Home />, ctx)
      expect(screen.queryByText('You have started every word of the demo.')).toBeNull()
      expect(screen.getByText('You have started or set aside every word of the demo.')).toBeTruthy()
      expect(screen.getByRole('link', { name: 'Create an account' }).getAttribute('href')).toBe('/signin')
    })

    it('says nothing of it while the trial has words to start, or in a course', async () => {
      renderWith(<Home />, await setupTrial())
      expect(screen.queryByText('You have started every word of the demo.')).toBeNull()
      cleanup()
      renderWith(<Home />, await setup())
      expect(screen.queryByRole('link', { name: 'Create an account' })).toBeNull()
    })

    it('points to the open theme when it was not chosen', async () => {
      const ctx = await setupTrial({ openTheme: 'daily-life' })
      await finishTrial(ctx.client, ctx.env)
      renderWith(<Home />, ctx)
      const line = screen.getByText(/is open in the demo\./)
      expect(line.textContent).toBe('Try a theme too: Daily life is open in the demo.')
      // It stands in place of the first line, not under it.
      expect(screen.queryByText('You have started every word of the demo.')).toBeNull()
      const link = within(line).getByRole('link', { name: 'Daily life' })
      expect(link.getAttribute('href')).toBe('/themes/daily-life')
      expect(line.compareDocumentPosition(screen.getByRole('list', { name: 'With an account' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    })

    it('shows no My cards or Mistake hunt tile even with cards in the store', async () => {
      const ctx = await setupTrial()
      await act(() => ctx.client.addCard({ type: 'phrase', text: 'break the ice', meaning: 'start a conversation' }, 'manual', ctx.client.snapshot.corpus!.l1))
      renderWith(<Home />, ctx)
      expect(screen.queryByRole('link', { name: /My cards/ })).toBeNull()
      expect(screen.queryByRole('link', { name: /Mistake hunt/ })).toBeNull()
    })

    it('does not point to it when the demo has no open theme', async () => {
      const ctx = await setupTrial()
      await finishTrial(ctx.client, ctx.env)
      renderWith(<Home />, ctx)
      expect(screen.queryByText(/is open in the demo/)).toBeNull()
    })

    it('still offers reviews that are due', async () => {
      const ctx = await setupTrial()
      await finishTrial(ctx.client, ctx.env)
      ctx.env.advance(30 * DAY_MS)
      await ctx.client.updateSettings({ reviewCap: 3 })
      renderWith(<Home />, ctx)
      expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('3 words to review')
      expect(screen.getByRole('link', { name: 'Start studying' })).toBeTruthy()
      expect(screen.getByRole('link', { name: 'Create an account' })).toBeTruthy()
    })
  })

  describe('your cards', () => {
    const l1 = (ctx: Awaited<ReturnType<typeof setup>>) => ctx.client.snapshot.corpus!.l1
    const phrase = (ctx: Awaited<ReturnType<typeof setup>>, text: string) => act(() => ctx.client.addCard({ type: 'phrase', text, meaning: 'm' }, 'manual', l1(ctx)))
    const mistake = (ctx: Awaited<ReturnType<typeof setup>>) => act(() => ctx.client.addCard({ type: 'error', prompt: 'p', answer: 'a' }, 'manual', l1(ctx)))

    it('card tiles are the last tiles of Study one way', async () => {
      const ctx = await setup()
      await phrase(ctx, 'one')
      await phrase(ctx, 'two')
      await mistake(ctx)
      renderWith(<Home />, ctx)
      const links = within(screen.getByRole('navigation', { name: 'Study one way' })).getAllByRole('link')
      expect(links.slice(-2).map((l) => l.getAttribute('aria-label'))).toEqual(['My cards', 'Mistake hunt'])
      const mine = screen.getByRole('link', { name: 'My cards' })
      expect(mine.getAttribute('href')).toBe('/practice/words?scope=cards')
      expect(document.getElementById(mine.getAttribute('aria-describedby')!)?.textContent).toBe('3 due · 3 cards')
      expect(screen.queryByRole('region', { name: 'Your cards' })).toBeNull()
      expect(screen.queryByRole('heading', { name: 'Your cards' })).toBeNull()
    })

    it('the card tiles start their own row in the one list', async () => {
      const ctx = await setup()
      await phrase(ctx, 'one')
      await mistake(ctx)
      renderWith(<Home />, ctx)
      const nav = screen.getByRole('navigation', { name: 'Study one way' })
      expect(nav.querySelectorAll('ul')).toHaveLength(1)
      const marked = Array.from(nav.querySelectorAll('li')).filter((li) => li.classList.contains('one-way-cards'))
      expect(marked).toHaveLength(1)
      expect(within(marked[0]!).getByRole('link', { name: 'My cards' })).toBeTruthy()
    })

    it('no card tiles without cards', async () => {
      const ctx = await setup()
      renderWith(<Home />, ctx)
      expect(screen.queryByRole('link', { name: 'My cards' })).toBeNull()
      expect(screen.queryByText('Add your first card')).toBeNull()
    })

    it('Mistake hunt only with a mistake card', async () => {
      const ctx = await setup()
      await phrase(ctx, 'one')
      renderWith(<Home />, ctx)
      expect(screen.queryByText('Mistake hunt')).toBeNull()
      await mistake(ctx)
      const link = screen.getByRole('link', { name: 'Mistake hunt' })
      expect(link.getAttribute('href')).toBe('/practice/words?scope=mistakes')
      expect(document.getElementById(link.getAttribute('aria-describedby')!)?.textContent).toContain('1 mistake')
    })

    it('says once, kindly, that no card came up today, with a way to practise them', async () => {
      const ctx = await setup()
      await ctx.client.updateSettings({ newCardLimit: 0 })
      await phrase(ctx, 'one')
      renderWith(<Home />, ctx)
      expect(document.querySelector('.cards-not-served')?.textContent).toContain('None of your cards came up today: New cards a day is set to 0.')
      expect(screen.getByRole('link', { name: 'Practise them now' }).getAttribute('href')).toBe('/practice/words?scope=cards')
    })

    it('My cards stays on a finished day', async () => {
      const ctx = await setup()
      await phrase(ctx, 'one')
      await ctx.client.updateSettings({ newWordLimit: 0 })
      renderWith(<Home />, ctx)
      expect(screen.getByRole('link', { name: 'My cards' })).toBeTruthy()
    })
  })
})
