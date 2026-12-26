import { cardTopic, cardTopicKey, dueDay, masteryTier, searchCards, type Card, type CardType, type MasteryTier, type ReviewState, type WordId } from '@wordado/core'

export type CardSort = 'due' | 'newest' | 'az' | 'stage'
export const DEFAULT_CARD_SORT: CardSort = 'due'

export type CardGrouping = 'deck' | 'topic'
export const DEFAULT_CARD_GROUPING: CardGrouping = 'deck'

export type TopicFilter = 'all' | 'none' | { readonly key: string }
export type DeckFilter = 'all' | 'none' | { readonly deck: string }

export interface CardListFilters {
  readonly query: string
  readonly type: 'all' | CardType
  readonly stage: 'all' | MasteryTier
  readonly topic: TopicFilter
  readonly deck: DeckFilter
}

export interface CardOptions {
  readonly topics: readonly { readonly key: string; readonly label: string; readonly count: number }[]
  readonly decks: readonly { readonly deck: string; readonly count: number }[]
  /** Cards without a topic. */
  readonly untopiced: number
  /** Cards without a deck (the learner's own). */
  readonly ownCards: number
}

export interface SortContext {
  readonly states: ReadonlyMap<WordId, ReviewState>
  /** Cards today's plan serves: its reviews and new words. */
  readonly served: ReadonlySet<WordId>
  readonly retention: number
}

export interface CardGroup {
  readonly key: string
  /** Null for the "no topic" / "no deck" group. */
  readonly label: string | null
  readonly cards: readonly Card[]
}

export interface PagedGroup {
  readonly key: string
  readonly label: string | null
  readonly count: number
  readonly open: boolean
  readonly cards: readonly Card[]
  /** True when the group is open and has cards left out. */
  readonly more: boolean
}

/** The key of the group of cards without a topic, or without a deck. (`''` is the one group of an ungrouped list.) */
export const NO_GROUP_KEY = '\u0000none'

export const cardCollator = new Intl.Collator('en', { sensitivity: 'base', numeric: true })

const headOf = ({ content }: Card): string => (content.type === 'phrase' ? content.text : content.answer)
const byHead = (a: Card, b: Card): number => cardCollator.compare(headOf(a), headOf(b)) || (a.wordId < b.wordId ? -1 : a.wordId > b.wordId ? 1 : 0)

/** The topics and decks the learner's cards use, for the filter selects. One pass. */
export function cardOptions(cards: ReadonlyMap<WordId, Card>): CardOptions {
  const topics = new Map<string, Map<string, number>>()
  const decks = new Map<string, number>()
  let untopiced = 0
  let ownCards = 0
  for (const card of cards.values()) {
    const topic = cardTopic(card)
    if (topic === undefined) untopiced += 1
    else {
      const key = cardTopicKey(topic)
      const spellings = topics.get(key) ?? new Map<string, number>()
      spellings.set(topic, (spellings.get(topic) ?? 0) + 1)
      topics.set(key, spellings)
    }
    if (card.deck === undefined) ownCards += 1
    else decks.set(card.deck, (decks.get(card.deck) ?? 0) + 1)
  }
  return {
    topics: [...topics]
      .map(([key, spellings]) => {
        const ranked = [...spellings].sort((a, b) => b[1] - a[1] || cardCollator.compare(a[0], b[0]))
        return { key, label: ranked[0]![0], count: [...spellings.values()].reduce((sum, n) => sum + n, 0) }
      })
      .sort((a, b) => cardCollator.compare(a.label, b.label)),
    decks: [...decks].map(([deck, count]) => ({ deck, count })).sort((a, b) => cardCollator.compare(a.deck, b.deck)),
    untopiced,
    ownCards,
  }
}

/** Whether the search's best-match order is what the list shows: a query is on and the sort is the default "due". */
export const keepsSearchRank = (filters: Pick<CardListFilters, 'query'>, sort: CardSort): boolean =>
  sort === 'due' && filters.query.trim() !== ''

/**
 * The cards that pass every filter, over all of them. With a query, in search rank order; without, in the map's
 * order. Callers pass the result to `sortCards`, except when `keepsSearchRank` says the rank is to stay.
 */
export function filterCards(cards: ReadonlyMap<WordId, Card>, states: ReadonlyMap<WordId, ReviewState>, filters: CardListFilters): Card[] {
  const { query, type, stage, topic, deck } = filters
  const candidates: Card[] = []
  if (query.trim() === '') candidates.push(...cards.values())
  else
    for (const wordId of searchCards(cards, query)) {
      const card = cards.get(wordId)
      if (card) candidates.push(card)
    }
  return candidates.filter((card) => {
    if (type !== 'all' && card.content.type !== type) return false
    if (stage !== 'all' && masteryTier(states.get(card.wordId)) !== stage) return false
    if (topic !== 'all') {
      const own = cardTopic(card)
      if (topic === 'none' ? own !== undefined : own === undefined || cardTopicKey(own) !== topic.key) return false
    }
    if (deck !== 'all' && (deck === 'none' ? card.deck !== undefined : card.deck !== deck.deck)) return false
    return true
  })
}

const STAGE_RANK: Readonly<Record<MasteryTier, number>> = { new: 0, learning: 1, young: 2, mature: 3 }

export function sortCards(list: readonly Card[], sort: CardSort, ctx: SortContext): Card[] {
  const { states, served, retention } = ctx
  const due = (a: Card, b: Card): number => {
    const bucket = (card: Card): number => (served.has(card.wordId) ? 0 : states.has(card.wordId) ? 1 : 2)
    const day = (card: Card): number => {
      const state = states.get(card.wordId)
      return state ? dueDay(state, retention) : Infinity
    }
    const ba = bucket(a)
    const bb = bucket(b)
    if (ba !== bb) return ba - bb
    const da = day(a)
    const db = day(b)
    return (da === db ? 0 : da < db ? -1 : 1) || byHead(a, b)
  }
  const sorted = [...list]
  switch (sort) {
    case 'newest':
      return sorted.sort((a, b) => {
        const ca = a.createdAt
        const cb = b.createdAt
        if (ca === undefined || cb === undefined) return ca === cb ? byHead(a, b) : ca === undefined ? 1 : -1
        return cb - ca || byHead(a, b)
      })
    case 'az':
      return sorted.sort(byHead)
    case 'stage':
      return sorted.sort((a, b) => STAGE_RANK[masteryTier(states.get(a.wordId))] - STAGE_RANK[masteryTier(states.get(b.wordId))] || due(a, b))
    default:
      return sorted.sort(due)
  }
}

/** Splits a (sorted) list into groups; each group keeps the list's order. Groups run A–Z; the group without a topic or deck is last. */
export function groupCards(list: readonly Card[], by: CardGrouping, options: CardOptions): CardGroup[] {
  const labels = new Map(options.topics.map((t) => [t.key, t.label]))
  const groups = new Map<string, Card[]>()
  for (const card of list) {
    const topic = by === 'topic' ? cardTopic(card) : undefined
    const key = by === 'topic' ? (topic === undefined ? NO_GROUP_KEY : cardTopicKey(topic)) : (card.deck ?? NO_GROUP_KEY)
    const members = groups.get(key)
    if (members) members.push(card)
    else groups.set(key, [card])
  }
  const labelOf = (key: string): string => (by === 'topic' ? (labels.get(key) ?? key) : key)
  return [...groups]
    .map(([key, cards]): CardGroup => ({ key, label: key === NO_GROUP_KEY ? null : labelOf(key), cards }))
    .sort((a, b) => (a.label === null ? 1 : b.label === null ? -1 : cardCollator.compare(a.label, b.label)))
}

/**
 * The rows to show now. Each group in turn: stop when the budget is spent, show its header, and when it is open
 * spend the budget on its cards. A collapsed group costs nothing. The ungrouped list (key `''`, one group) is
 * always open. `more` is true when a header or a card of an open group was left out.
 */
export function pageRows(groups: readonly CardGroup[], open: ReadonlySet<string>, budget: number): { groups: PagedGroup[]; more: boolean } {
  const shown: PagedGroup[] = []
  let left = budget
  let more = false
  const ungrouped = groups.length === 1 && groups[0]!.key === ''
  for (const group of groups) {
    if (left <= 0) {
      more = true
      break
    }
    const isOpen = ungrouped || open.has(group.key)
    const take = isOpen ? Math.min(left, group.cards.length) : 0
    if (isOpen) {
      left -= take
      if (take < group.cards.length) more = true
    }
    shown.push({ key: group.key, label: group.label, count: group.cards.length, open: isOpen, cards: group.cards.slice(0, take), more: isOpen && take < group.cards.length })
  }
  return { groups: shown, more }
}

/** Every group, each with its own page: an open group shows `shown` cards (`step` when unset), a folded one none. */
export function pageGroups(groups: readonly CardGroup[], open: ReadonlySet<string>, shown: ReadonlyMap<string, number>, step: number): PagedGroup[] {
  return groups.map((group): PagedGroup => {
    const isOpen = open.has(group.key)
    const take = isOpen ? Math.min(shown.get(group.key) ?? step, group.cards.length) : 0
    return { key: group.key, label: group.label, count: group.cards.length, open: isOpen, cards: group.cards.slice(0, take), more: isOpen && take < group.cards.length }
  })
}

/** The groups open at first: the first one, then each next while the cards the open ones draw are under the budget. */
export function initiallyOpen(groups: readonly CardGroup[], budget: number): Set<string> {
  const open = new Set<string>()
  let drawn = 0
  for (const group of groups) {
    if (open.size > 0 && drawn >= budget) break
    open.add(group.key)
    drawn += Math.min(group.cards.length, budget)
  }
  return open
}
