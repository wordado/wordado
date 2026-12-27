/** Characters a card's deck may use. */
export const CARD_DECK_PATTERN = /^[a-z0-9:_-]+$/
/** Characters a deck name may hold at most. */
export const MAX_CARD_DECK_LENGTH = 64
export const isCardDeck = (value: unknown): value is string =>
  typeof value === 'string' && value.length >= 1 && value.length <= MAX_CARD_DECK_LENGTH && CARD_DECK_PATTERN.test(value)
