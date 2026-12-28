import type { Card } from './card'

/** The key a topic is grouped and matched by: spaces folded, case folded. */
export const cardTopicKey = (topic: string): string => topic.trim().replace(/\s+/g, ' ').toLowerCase()

/** The card's topic as the learner typed it (trimmed), or undefined when it has none. */
export const cardTopic = (card: Card): string | undefined => {
  const topic = card.content.topic?.trim()
  return topic ? topic : undefined
}

/** A slice of the learner's cards: by topic (a topic key), by deck, or both. */
export interface CardSubset {
  readonly topic?: string
  readonly deck?: string
  /** Only the cards with no deck; never combined with `deck`. */
  readonly own?: true
}

export const inCardSubset = (card: Card, subset: CardSubset): boolean => {
  if (subset.own && card.deck !== undefined) return false
  if (subset.deck !== undefined && card.deck !== subset.deck) return false
  if (subset.topic !== undefined) {
    const topic = cardTopic(card)
    if (topic === undefined || cardTopicKey(topic) !== subset.topic) return false
  }
  return true
}

/** The scope id of a subset: `deck:<deck>`, `topic:<key>`, `deck:<deck>|topic:<key>`; `cards` for all. A deck never holds `|`. */
export const cardSubsetScopeId = (subset: CardSubset): string => {
  if (subset.own) return 'own'
  const parts = [
    ...(subset.deck !== undefined ? [`deck:${subset.deck}`] : []),
    ...(subset.topic !== undefined ? [`topic:${subset.topic}`] : []),
  ]
  return parts.length > 0 ? parts.join('|') : 'cards'
}

/** The inverse of `cardSubsetScopeId`; null for `cards`, `mistakes` and anything malformed. */
export const parseCardSubsetScopeId = (id: string): CardSubset | null => {
  if (id === 'own') return { own: true }
  let deck: string | undefined
  let rest = id
  if (rest.startsWith('deck:')) {
    const bar = rest.indexOf('|')
    deck = rest.slice('deck:'.length, bar === -1 ? undefined : bar)
    rest = bar === -1 ? '' : rest.slice(bar + 1)
    if (deck === '') return null
    if (rest === '') return { deck }
  }
  if (!rest.startsWith('topic:')) return null
  const topic = rest.slice('topic:'.length)
  if (topic === '') return null
  return { ...(deck !== undefined ? { deck } : {}), topic }
}

/** Whether the card may bring new cards: own cards always, an imported deck only while it is in daily study. */
export const cardInDailyStudy = (card: Pick<Card, 'deck'>, studyDecks: readonly string[]): boolean =>
  card.deck === undefined || studyDecks.includes(card.deck)

/** The one deck and group order of the learner's cards: case-blind, numbers by value. */
export const cardCollator = new Intl.Collator('en', { sensitivity: 'base', numeric: true })

const DECK_PREFIX = 'deck:'

/**
 * The name a learner sees for a deck key: `deck:collocations-a2` reads "Collocations A2".
 * For display only: data, routes, keys and settings keep the raw key.
 */
export const deckLabel = (deck: string): string => {
  const rest = deck.startsWith(DECK_PREFIX) ? deck.slice(DECK_PREFIX.length) : deck
  if (rest === '') return deck
  if (!/^[a-z0-9_-]+$/.test(rest)) return rest
  const words = rest.split(/[-_]+/).filter((word) => word !== '')
  if (words.length === 0) return rest
  return words
    .map((word, i) => (/^[a-c][1-2]$/.test(word) ? word.toUpperCase() : i === 0 ? word.charAt(0).toUpperCase() + word.slice(1) : word))
    .join(' ')
}

/** Orders deck keys by the label people see; a label tie is decided by the raw keys. */
export const compareDecks = (a: string, b: string): number => {
  const byLabel = cardCollator.compare(deckLabel(a), deckLabel(b))
  if (byLabel !== 0) return byLabel
  return a < b ? -1 : a > b ? 1 : 0
}
