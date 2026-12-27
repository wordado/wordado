import { act, cleanup, screen, within } from '@testing-library/react'
import { DAY_MS, Grade } from '@wordado/core'
import { afterEach, describe, expect, it } from 'vitest'
import { answerNew, importDeck, renderWith, setup, setupTrial } from '../test/fixtures'
import { Progress } from './Progress'

afterEach(cleanup)

const stat = (label: string) => screen.getByText(label).nextElementSibling?.textContent

describe('Progress', () => {
  it('counts every live word by tier', async () => {
    const ctx = await setup()
    renderWith(<Progress />, ctx)
    expect(stat('New')).toBe('60')
    expect(stat('Mature')).toBe('0')
    await act(() => answerNew(ctx.client, ctx.env, 3))
    expect(stat('New')).toBe('57')
    expect(stat('Learning')).toBe('3')
  })

  it('shows the tiers as one bar, each segment named on hover, with the total', async () => {
    const ctx = await setup()
    await answerNew(ctx.client, ctx.env, 3)
    renderWith(<Progress />, ctx)
    expect(screen.getByText('60 in all')).toBeTruthy()
    // Only tiers that hold words get a segment; each says what it is when pointed at.
    const segments = [...document.querySelectorAll('.tier-bar span')].map((s) => s.getAttribute('data-tip'))
    expect(segments).toEqual(['New: 57', 'Learning: 3'])
  })

  it('gives streak and XP a tile each', async () => {
    const ctx = await setup()
    await answerNew(ctx.client, ctx.env, 10)
    renderWith(<Progress />, ctx)
    expect(stat('Streak')).toBe('1 day')
    expect(stat('XP today')).toBe('100')
    expect(stat('XP in all')).toBe('100')
    expect(stat('Freezes left')).toBe('2')
  })

  it('shows retention as one big figure once words are reviewed on a later day', async () => {
    const ctx = await setup()
    await answerNew(ctx.client, ctx.env, 3)
    ctx.env.advance(2 * DAY_MS)
    // A settings write rebuilds the day's plan, as the Home backlog test does; the reviews are then due.
    await ctx.client.updateSettings({ reviewCap: 50 })
    expect(ctx.client.snapshot.plan!.reviews.length).toBeGreaterThan(0)
    for (const wordId of ctx.client.snapshot.plan!.reviews) {
      await ctx.client.answer({ wordId, mode: 'flashcard', direction: 'en_to_l1', grade: Grade.Good, latencyMs: 2_000, practice: false })
      ctx.env.advance(3_000)
    }
    renderWith(<Progress />, ctx)
    expect(document.querySelector('.hero-figure')?.textContent).toBe('100%')
    expect(screen.getByText('over the last 30 days')).toBeTruthy()
  })

  it('says retention needs reviews before it shows a number (spec §8.3)', async () => {
    const ctx = await setup()
    renderWith(<Progress />, ctx)
    expect(screen.getByText('Not enough reviews yet.')).toBeTruthy()
  })

  it('shows level completion by CEFR band', async () => {
    const ctx = await setup()
    renderWith(<Progress />, ctx)
    expect(screen.getByText('0 of 60 words learned well')).toBeTruthy()
  })
})

describe('Progress with personal cards', () => {
  const headings = () => [...document.querySelectorAll('h2')].map((h) => h.textContent)

  it('shows no cards panels without cards', async () => {
    const ctx = await setup()
    renderWith(<Progress />, ctx)
    expect(document.querySelector('.progress-cards, .progress-decks')).toBeNull()
    expect(headings()).toHaveLength(4)
    expect(screen.queryByRole('heading', { name: 'My cards' })).toBeNull()
    expect(screen.queryByRole('heading', { name: 'Decks' })).toBeNull()
  })

  it('shows no cards panels in a trial', async () => {
    const ctx = await setupTrial()
    renderWith(<Progress />, ctx)
    expect(document.querySelector('.progress-cards, .progress-decks')).toBeNull()
  })

  it('shows My cards and Decks once the learner has a card', async () => {
    const ctx = await setup()
    const l1 = ctx.client.snapshot.corpus!.l1
    await act(() => ctx.client.addCard({ type: 'phrase', text: 'break the ice', meaning: 'start a conversation' }, 'manual', l1))
    await act(() => ctx.client.addCard({ type: 'error', mistake: 'I am agree', answer: 'I agree', prompt: 'I agree' }, 'manual', l1))
    await importDeck(ctx, 'basics', ['from a deck'])
    await importDeck(ctx, 'travel', ['at the airport'], 100)
    await act(() => ctx.client.updateSettings({ studyDecks: ['travel'] }))
    renderWith(<Progress />, ctx)

    const cards = document.querySelector<HTMLElement>('.progress-cards')!
    expect(within(cards).getByText('4 in all')).toBeTruthy()
    expect(within(cards).getByText('New').nextElementSibling?.textContent).toBe('4')

    const rows = [...document.querySelectorAll<HTMLElement>('.progress-decks li.level-row')]
    expect(rows.map((r) => r.querySelector('h3')?.textContent)).toEqual(['Own cards', 'Mistake hunt', 'basics', 'travel'])
    expect(rows[1]!.querySelector('.theme-icon.is-amber')).not.toBeNull()
    const bars = rows.map((r) => r.querySelector('[role="progressbar"]')!)
    expect(bars.map((b) => [b.getAttribute('aria-valuenow'), b.getAttribute('aria-valuemax')])).toEqual([['0', '2'], ['0', '1'], ['0', '1'], ['0', '1']])
    expect(within(rows[0]!).getByText('0 of 2 mature')).toBeTruthy()
    expect(rows.map((r) => r.textContent?.includes('Studying now'))).toEqual([false, false, false, true])
    expect(within(document.querySelector<HTMLElement>('.progress-words')!).getByText('60 in all')).toBeTruthy()
  })
})
