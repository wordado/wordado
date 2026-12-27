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
