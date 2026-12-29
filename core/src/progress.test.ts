import { describe, expect, it } from 'vitest'
import type { DaySummary } from './activity'
import { TIER_MIN_STABILITY_DAYS } from './mastery'
import { isSkippedLevel, levelCompletion, personalCardCount, retentionRate, unitPractisable, unitProgress } from './progress'
import { applyGrade, localDay, type ReviewState } from './scheduler'
import { practisable } from './studyItems'
import { Grade, type CefrLevel, type Unit, type WordFlag } from './types'
import { corpusWordId, userWordId, type WordId } from './wordId'

const w = (n: number) => corpusWordId(`en-${String(n).padStart(6, '0')}`)
const TZ = 120
const at = (day: number, hour: number) => Date.UTC(2026, 0, 5 + day, hour) - TZ * 60_000
const TODAY = localDay(at(40, 12), TZ)
const unit = (unitId: string, level: CefrLevel, order: number, ids: number[]): Unit => ({ unitId, level, order, title: { en: unitId, l1: unitId }, wordIds: ids.map(w) })

/** Introduced on day 0 and, if `passed`, rated Good on day 3; `stability` overrides the result. */
function state(n: number, passed: boolean, stability?: number): [WordId, ReviewState] {
  let s = applyGrade(null, w(n), Grade.Good, at(0, 10), TZ)
  if (passed) s = applyGrade(s, w(n), Grade.Good, at(3, 10), TZ)
  return [w(n), stability === undefined ? s : { ...s, stability }]
}

const visible = { retired: new Set<WordId>(), notTaught: new Set<WordId>(), flags: new Map<WordId, WordFlag>() }

describe('retentionRate', () => {
  const summary = (day: number, reviews: number, successes: number): DaySummary => ({
    day,
    reviews,
    successes,
    newWords: 0,
    answered: reviews,
    practice: 0,
  })

  it('is null until a review has been counted', () => {
    expect(retentionRate([], TODAY)).toBeNull()
    expect(retentionRate([summary(TODAY, 0, 0)], TODAY)).toBeNull()
  })

  it('is first-attempt successes over reviews in the trailing 30 days, today included', () => {
    const days = [summary(TODAY, 4, 3), summary(TODAY - 29, 6, 3), summary(TODAY - 30, 10, 0), summary(TODAY + 1, 10, 0)]
    expect(retentionRate(days, TODAY)).toBeCloseTo(6 / 10, 10)
    expect(retentionRate(days, TODAY, 1)).toBeCloseTo(3 / 4, 10)
  })
})

describe('unitProgress', () => {
  const u = unit('a1-u1', 'A1', 1, [1, 2, 3, 4, 5])

  it('counts live, introduced, passed and mature words', () => {
    const states = new Map([state(1, true), state(2, true, TIER_MIN_STABILITY_DAYS.mature), state(3, false)])
    expect(unitProgress(u, states, visible)).toEqual({ live: 5, introduced: 3, passed: 2, mature: 1, complete: false, mastered: false })
  })

  it('is complete at 80% passed on a later day and mastered at 90% mature', () => {
    const four = new Map([state(1, true), state(2, true), state(3, true), state(4, true), state(5, false)])
    expect(unitProgress(u, four, visible).complete).toBe(true)
    const mature = new Map([1, 2, 3, 4, 5].map((n) => state(n, true, TIER_MIN_STABILITY_DAYS.mature)))
    expect(unitProgress(u, mature, visible)).toMatchObject({ complete: true, mastered: true })
    const fourMature = new Map([...mature].map(([id, s], i) => [id, i === 4 ? { ...s, stability: 1 } : s] as const))
    expect(unitProgress(u, fourMature, visible).mastered).toBe(false)
  })

  it('leaves retired, known and suspended words out, so a known word is never mature', () => {
    const states = new Map([state(1, true, 100), state(2, true, 100), state(3, true, 100), state(4, true, 100)])
    const ctx = { retired: new Set([w(5)]), notTaught: new Set<WordId>(), flags: new Map<WordId, WordFlag>([[w(4), 'known'], [w(3), 'suspended']]) }
    expect(unitProgress(u, states, ctx)).toEqual({ live: 2, introduced: 2, passed: 2, mature: 2, complete: true, mastered: true })
  })

  it('leaves out a word that is never taught, as a known one, even when the learner had started it', () => {
    const states = new Map([state(1, true, 100), state(2, true, 100), state(3, true, 100)])
    const ctx = { retired: new Set<WordId>(), notTaught: new Set([w(3), w(4)]), flags: new Map<WordId, WordFlag>() }
    expect(unitProgress(u, states, ctx)).toEqual({ live: 3, introduced: 2, passed: 2, mature: 2, complete: false, mastered: false })
    expect(unitProgress(u, states, { ...ctx, notTaught: new Set(u.wordIds) })).toMatchObject({ live: 0, introduced: 0 })
  })

  it('is neither complete nor mastered with no live word', () => {
    const ctx = { retired: new Set(u.wordIds), notTaught: new Set<WordId>(), flags: new Map() }
    expect(unitProgress(u, new Map(), ctx)).toMatchObject({ live: 0, complete: false, mastered: false })
  })
})

describe('levelCompletion', () => {
  const units = [unit('a1-u1', 'A1', 1, [1, 2]), unit('a1-u2', 'A1', 2, [3, 4]), unit('a2-u1', 'A2', 3, [5, 6])]

  it('is the share of the band’s live entries that are mature', () => {
    const states = new Map([state(1, true, 30), state(2, true, 30), state(3, true, 30), state(5, true, 30)])
    expect(levelCompletion('A1', units, states, { ...visible, declaredLevel: 'A1' })).toEqual({ kind: 'progress', live: 4, mature: 3, share: 0.75 })
    expect(levelCompletion('A2', units, states, { ...visible, declaredLevel: 'A1' })).toEqual({ kind: 'progress', live: 2, mature: 1, share: 0.5 })
  })

  it('shows a band below the declared level as skipped, never as 100%', () => {
    const states = new Map([1, 2, 3, 4].map((n) => state(n, true, 30)))
    expect(levelCompletion('A1', units, states, { ...visible, declaredLevel: 'A2' })).toEqual({ kind: 'skipped' })
    expect(levelCompletion('A2', units, states, { ...visible, declaredLevel: 'A2' })).toEqual({ kind: 'progress', live: 2, mature: 0, share: 0 })
  })

  it('is zero, not NaN, for a band with no live entry', () => {
    expect(levelCompletion('B1', units, new Map(), { ...visible, declaredLevel: 'A1' })).toEqual({ kind: 'progress', live: 0, mature: 0, share: 0 })
  })
})

describe('what of a unit can be practised (spec §7.2, §7.4)', () => {
  const u = unit('a1-u1', 'A1', 1, [1, 2, 3, 4, 5])

  it('calls a level skipped when it is below the declared one', () => {
    expect(isSkippedLevel('A1', 'A2')).toBe(true)
    expect(isSkippedLevel('A2', 'A2')).toBe(false)
    expect(isSkippedLevel('B1', 'A2')).toBe(false)
  })

  it('counts every live word of a unit, started or not: the words `practisable` admits when the unit is practised whole', () => {
    const states = new Map([state(1, true), state(2, false), state(3, true)])
    const ctx = { retired: new Set([w(5)]), notTaught: new Set<WordId>(), flags: new Map<WordId, WordFlag>([[w(3), 'known']]) }
    const progress = unitProgress(u, states, ctx)
    const admitted = u.wordIds.filter((id) => practisable(id, { ...ctx, states, unstarted: true }))
    expect(unitPractisable(progress)).toBe(admitted.length)
    expect(unitPractisable(progress)).toBe(3)
    // Nothing started, as in a unit still locked: it can be practised all the same.
    expect(unitPractisable(unitProgress(u, new Map(), ctx))).toBe(3)
  })
})

describe('personal cards stay out of the course figures (INV12)', () => {
  const units = [unit('a1-u1', 'A1', 1, [1, 2, 3]), unit('a2-u1', 'A2', 2, [4, 5])]
  const mine = [userWordId('11111111-2222-4333-8444-555555555555'), userWordId('22222222-3333-4444-8555-666666666666')]
  const courseStates = new Map([state(1, true, 30), state(2, true), state(4, true, 30)])
  const withCards = new Map<WordId, ReviewState>(courseStates)
  for (const id of mine) withCards.set(id, { ...state(1, true, 100)[1], wordId: id })

  it('leaves unit progress and level completion equal with and without u: review states', () => {
    for (const u of units) expect(unitProgress(u, withCards, visible)).toEqual(unitProgress(u, courseStates, visible))
    for (const level of ['A1', 'A2'] as const) {
      const ctx = { ...visible, declaredLevel: 'A1' as const }
      expect(levelCompletion(level, units, withCards, ctx)).toEqual(levelCompletion(level, units, courseStates, ctx))
    }
  })

  it('counts words learned (introduced course words) from c: entries only', () => {
    const introduced = (states: ReadonlyMap<WordId, ReviewState>) => units.reduce((n, u) => n + unitProgress(u, states, visible).introduced, 0)
    expect(introduced(courseStates)).toBe(3)
    expect(introduced(withCards)).toBe(3)
  })
})

describe('personalCardCount', () => {
  it('counts u: ids only, never course words', () => {
    const mine = userWordId('11111111-2222-4333-8444-555555555555')
    expect(personalCardCount([w(1), mine, w(2), userWordId('22222222-3333-4444-8555-666666666666')])).toBe(2)
    expect(personalCardCount([w(1), w(2)])).toBe(0)
    expect(personalCardCount([])).toBe(0)
  })

  it('counts a card once however many sources list it', () => {
    const mine = userWordId('11111111-2222-4333-8444-555555555555')
    expect(personalCardCount([mine, mine])).toBe(1)
  })
})
