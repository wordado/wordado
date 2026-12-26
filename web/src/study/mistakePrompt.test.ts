import { describe, expect, it } from 'vitest'
import { promptFollowsMistake } from './mistakePrompt'

describe('promptFollowsMistake', () => {
  it('follows the mistake only when both are the same non-empty text', () => {
    expect(promptFollowsMistake({ prompt: 'I am agree', mistake: 'I am agree' })).toBe(true)
    expect(promptFollowsMistake({ prompt: 'Say: I am agree', mistake: 'I am agree' })).toBe(false)
    expect(promptFollowsMistake({ prompt: ' ', mistake: ' ' })).toBe(false)
  })

  it('a card with no mistake never follows', () => {
    expect(promptFollowsMistake({ prompt: 'I am agree' })).toBe(false)
    expect(promptFollowsMistake({ prompt: '', mistake: undefined })).toBe(false)
  })
})
