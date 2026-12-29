import { describe, expect, it } from 'vitest'
import { isCardDeck, MAX_CARD_DECK_LENGTH } from './cardDeck'

describe('isCardDeck', () => {
  it("accepts a-z, 0-9, ':', '_', '-' up to 64 characters and rejects the rest", () => {
    expect(MAX_CARD_DECK_LENGTH).toBe(64)
    for (const ok of ['basics', 'a:b_c-1', '0', 'a'.repeat(64)]) expect(isCardDeck(ok), ok).toBe(true)
    for (const bad of ['', 'Basics', 'a b', 'é', 'a'.repeat(65), 1, null, undefined, ['a']]) expect(isCardDeck(bad), String(bad)).toBe(false)
  })
})
