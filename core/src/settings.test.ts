import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, isSupportedL1, isValidTzOffset, MAX_STUDY_DECKS, MAX_REVIEW_CAP, settingsFromFields, validateSettingsPatch } from './settings'
import { DEFAULT_NEW_CARD_LIMIT, MAX_NEW_CARD_LIMIT, MAX_NEW_WORD_LIMIT } from './session'

function errorsOf(patch: Record<string, unknown>): string[] {
  const result = validateSettingsPatch(patch)
  return result.ok ? [] : [...result.errors]
}

describe('validateSettingsPatch', () => {
  it('accepts a valid partial patch and returns only the named fields', () => {
    const result = validateSettingsPatch({ newWordLimit: 15, dailyGoal: null, activeTheme: 'food' })
    expect(result).toEqual({ ok: true, fields: { newWordLimit: 15, dailyGoal: null, activeTheme: 'food' } })
  })

  it('keeps every value inside the bounds core assumes', () => {
    expect(errorsOf({ newWordLimit: -1 })).toEqual(['newWordLimit'])
    expect(errorsOf({ newWordLimit: MAX_NEW_WORD_LIMIT + 1 })).toEqual(['newWordLimit'])
    expect(errorsOf({ newWordLimit: 2.5 })).toEqual(['newWordLimit'])
    expect(errorsOf({ newWordLimit: Number.NaN })).toEqual(['newWordLimit'])
    expect(errorsOf({ reviewCap: MAX_REVIEW_CAP + 1 })).toEqual(['reviewCap'])
    expect(errorsOf({ reviewCap: 0 })).toEqual([])
    expect(errorsOf({ retention: 'extreme' })).toEqual(['retention'])
    expect(errorsOf({ retention: 'relaxed' })).toEqual([])
    expect(errorsOf({ dailyGoal: 0 })).toEqual(['dailyGoal'])
    expect(errorsOf({ dailyGoal: 1 })).toEqual([])
    expect(errorsOf({ declaredLevel: 'Z9' })).toEqual(['declaredLevel'])
    expect(errorsOf({ activeTheme: 3 })).toEqual(['activeTheme'])
    expect(errorsOf({ audio: 'yes' })).toEqual(['audio'])
  })

  it('accepts latency grading on or off, and nothing else (spec §11.1)', () => {
    expect(validateSettingsPatch({ latencyGrading: false })).toEqual({ ok: true, fields: { latencyGrading: false } })
    expect(errorsOf({ latencyGrading: 'no' })).toEqual(['latencyGrading'])
    expect(errorsOf({ latencyGrading: 0 })).toEqual(['latencyGrading'])
  })

  it('rejects unknown fields and collects every error', () => {
    expect(errorsOf({ newWordLimit: 99, colour: 'blue' })).toEqual(['newWordLimit', 'colour'])
  })

  it('has defaults that validate', () => {
    expect(validateSettingsPatch({ ...DEFAULT_SETTINGS }).ok).toBe(true)
  })
})

describe('isValidTzOffset', () => {
  it('accepts integers within −720…+840 and nothing else', () => {
    expect(isValidTzOffset(120)).toBe(true)
    expect(isValidTzOffset(-720)).toBe(true)
    expect(isValidTzOffset(840)).toBe(true)
    expect(isValidTzOffset(841)).toBe(false)
    expect(isValidTzOffset(-721)).toBe(false)
    expect(isValidTzOffset(90.5)).toBe(false)
    expect(isValidTzOffset(Number.NaN)).toBe(false)
  })
})

describe('settingsFromFields', () => {
  it('fills defaults, keeps every stored field that validates, and ignores the rest', () => {
    expect(settingsFromFields({})).toEqual(DEFAULT_SETTINGS)
    expect(settingsFromFields({ newWordLimit: 5, retention: 'relaxed', reviewCap: -3, colour: 'blue' })).toEqual({
      ...DEFAULT_SETTINGS,
      newWordLimit: 5,
      retention: 'relaxed',
    })
  })
})

describe('latency grading', () => {
  it('is on by default, and a stored value that is not a boolean is ignored', () => {
    expect(DEFAULT_SETTINGS.latencyGrading).toBe(true)
    expect(settingsFromFields({ latencyGrading: false }).latencyGrading).toBe(false)
    expect(settingsFromFields({ latencyGrading: 'off' }).latencyGrading).toBe(true)
  })
})

describe('l1', () => {
  it('holds the learner’s L1: a supported language, or null until chosen', () => {
    expect(DEFAULT_SETTINGS.l1).toBeNull()
    expect(validateSettingsPatch({ l1: 'de' })).toEqual({ ok: true, fields: { l1: 'de' } })
    expect(validateSettingsPatch({ l1: 'es' })).toEqual({ ok: true, fields: { l1: 'es' } })
    expect(validateSettingsPatch({ l1: null })).toEqual({ ok: true, fields: { l1: null } })
    expect(validateSettingsPatch({ l1: 'fr' })).toEqual({ ok: false, errors: ['l1'] })
    expect(settingsFromFields({ l1: 'xx' }).l1).toBeNull()
    expect(isSupportedL1('bg')).toBe(true)
    expect(isSupportedL1('es')).toBe(true)
    expect(isSupportedL1('en')).toBe(true)
    expect(isSupportedL1('fr')).toBe(false)
  })
})

describe('termsSeen and privacySeen', () => {
  it('hold the date of the terms and of the privacy policy the learner last dismissed a notice of: null until then', () => {
    expect(DEFAULT_SETTINGS.termsSeen).toBeNull()
    expect(DEFAULT_SETTINGS.privacySeen).toBeNull()
    expect(validateSettingsPatch({ termsSeen: '2026-10-11' })).toEqual({ ok: true, fields: { termsSeen: '2026-10-11' } })
    expect(validateSettingsPatch({ privacySeen: '2026-10-11', termsSeen: null })).toEqual({ ok: true, fields: { privacySeen: '2026-10-11', termsSeen: null } })
  })

  it('are calendar dates and nothing else', () => {
    for (const value of ['2026-10-1', '11.10.2026', '2026-10-11T00:00:00Z', '', 20261011, true]) {
      expect(errorsOf({ termsSeen: value }), String(value)).toEqual(['termsSeen'])
      expect(errorsOf({ privacySeen: value }), String(value)).toEqual(['privacySeen'])
    }
    expect(settingsFromFields({ termsSeen: 'yesterday', privacySeen: '2026-10-10' })).toMatchObject({ termsSeen: null, privacySeen: '2026-10-10' })
  })
})

describe('the course setting', () => {
  it('validates the course and accepts English as an L1', () => {
    expect(validateSettingsPatch({ course: 'de' })).toEqual({ ok: true, fields: { course: 'de' } })
    expect(validateSettingsPatch({ course: 'fr' })).toEqual({ ok: false, errors: ['course'] })
    expect(validateSettingsPatch({ l1: 'en' })).toEqual({ ok: true, fields: { l1: 'en' } })
    expect(DEFAULT_SETTINGS.course).toBe('en')
  })
})

describe('newCardLimit', () => {
  it('newCardLimit: default 5, accepts 0–20, rejects the rest', () => {
    expect(DEFAULT_NEW_CARD_LIMIT).toBe(5)
    expect(MAX_NEW_CARD_LIMIT).toBe(20)
    expect(DEFAULT_SETTINGS.newCardLimit).toBe(5)
    for (const value of [0, 5, 20]) expect(validateSettingsPatch({ newCardLimit: value }), String(value)).toEqual({ ok: true, fields: { newCardLimit: value } })
    for (const value of [-1, 21, 2.5, '5', null, NaN]) expect(errorsOf({ newCardLimit: value }), String(value)).toEqual(['newCardLimit'])
  })
})

describe('studyDecks', () => {
  it('studyDecks: a list of distinct deck names', () => {
    expect(DEFAULT_SETTINGS.studyDecks).toEqual([])
    for (const value of [[], ['basics'], ['basics', 'a:b_c-1'], Array.from({ length: MAX_STUDY_DECKS }, (_, i) => `d${i}`)]) {
      expect(validateSettingsPatch({ studyDecks: value }).ok).toBe(true)
    }
    const tooMany = Array.from({ length: MAX_STUDY_DECKS + 1 }, (_, i) => `d${i}`)
    for (const value of [null, 'basics', ['Basics'], [''], ['a'.repeat(65)], ['a', 'a'], [1], tooMany]) {
      expect(errorsOf({ studyDecks: value }), JSON.stringify(value)?.slice(0, 40)).toEqual(['studyDecks'])
    }
  })
})

describe('a pausedDecks key', () => {
  it('a pausedDecks key is not a setting', () => {
    expect(errorsOf({ pausedDecks: [] })).toEqual(['pausedDecks'])
    expect(settingsFromFields({ pausedDecks: ['a'] })).not.toHaveProperty('pausedDecks')
  })
})

describe('the card settings in stored documents', () => {
  it('an old settings document reads the new defaults', () => {
    expect(settingsFromFields({ newWordLimit: 7 })).toMatchObject({ newWordLimit: 7, newCardLimit: 5, studyDecks: [] })
  })

  it('a bad stored value falls back to its default alone', () => {
    expect(settingsFromFields({ newCardLimit: 99, studyDecks: 'x', dailyGoal: 3 })).toMatchObject({ newCardLimit: 5, studyDecks: [], dailyGoal: 3 })
  })
})
