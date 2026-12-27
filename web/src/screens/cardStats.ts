import { useClientSnapshot, type ClientSnapshot } from '@wordado/client-data'
import { cardInDailyStudy, localDay, masteryTier, type MasteryTier, type WordId } from '@wordado/core'
import { useMemo } from 'react'
import { useApp } from '../app/context'
import { cardCollator } from './cardList'

/** Counts for one group of cards: the learner's own cards, or one deck. */
export interface CardGroupProgress {
  readonly total: number
  /** Cards with a review state. */
  readonly started: number
  /** Cards that today's session serves now. */
  readonly due: number
}

export interface DeckProgress extends CardGroupProgress {
  readonly deck: string
  /** True while the learner studies the deck: only then does it bring new cards. */
  readonly inDailyStudy: boolean
}

/** Every number the screens show about the learner's own cards. */
export interface CardStats {
  readonly total: number
  readonly phrases: number
  readonly mistakes: number
  /** All cards with a review state. */
  readonly started: number
  readonly mistakesStarted: number
  /** Cards with no deck. */
  readonly own: CardGroupProgress
  /** One entry per deck, sorted by deck name. */
  readonly decks: readonly DeckProgress[]
  /** Cards that today's session serves now. */
  readonly due: number
  /** The same, for mistake cards only. */
  readonly mistakesDue: number
  readonly stages: Readonly<Record<MasteryTier, number>>
  /** Why none of the cards came up today: New cards a day is 0, or new words are paused. Cards of a deck not in daily study are not waited for. */
  readonly notServed: 'limit' | 'paused' | null
}

export function cardStats(snapshot: Pick<ClientSnapshot, 'cards' | 'states' | 'flags' | 'plan' | 'settings'>, today: number): CardStats {
  const { cards, states, flags, plan, settings } = snapshot
  const stages: Record<MasteryTier, number> = { new: 0, learning: 0, young: 0, mature: 0 }
  const served = new Set<WordId>(plan ? [...plan.reviews, ...plan.newWords] : [])
  let phrases = 0
  let mistakes = 0
  let due = 0
  let mistakesDue = 0
  let started = 0
  let mistakesStarted = 0
  const own = { total: 0, started: 0, due: 0 }
  const byDeck = new Map<string, { total: number; started: number; due: number }>()
  let waiting = false
  let introducedToday = false
  for (const [wordId, card] of cards) {
    const isMistake = card.content.type === 'error'
    if (isMistake) mistakes += 1
    else phrases += 1
    const state = states.get(wordId)
    const isStarted = states.has(wordId)
    const isDue = served.has(wordId)
    stages[masteryTier(state)] += 1
    if (isStarted) {
      started += 1
      if (isMistake) mistakesStarted += 1
    }
    if (isDue) {
      due += 1
      if (isMistake) mistakesDue += 1
    }
    let group = own
    if (card.deck !== undefined) {
      let entry = byDeck.get(card.deck)
      if (!entry) byDeck.set(card.deck, (entry = { total: 0, started: 0, due: 0 }))
      group = entry
    }
    group.total += 1
    if (isStarted) group.started += 1
    if (isDue) group.due += 1
    if (!state && !flags.has(wordId) && cardInDailyStudy(card, settings.studyDecks)) waiting = true
    if (state?.introducedDay === today) introducedToday = true
  }
  const total = cards.size
  const silent = plan === null || total === 0 || !waiting || due > 0 || introducedToday
  const decks = [...byDeck].map(([deck, g]) => ({ deck, ...g, inDailyStudy: settings.studyDecks.includes(deck) })).sort((a, b) => cardCollator.compare(a.deck, b.deck))
  return {
    total,
    phrases,
    mistakes,
    due,
    mistakesDue,
    started,
    mistakesStarted,
    own,
    decks,
    stages,
    notServed: silent ? null : plan.newWordsPaused ? 'paused' : settings.newCardLimit === 0 ? 'limit' : null,
  }
}

export function useCardStats(): CardStats {
  const { cards, states, flags, plan, settings } = useClientSnapshot()
  const { env } = useApp()
  const today = localDay(env.now(), env.tzOffsetMin())
  return useMemo(() => cardStats({ cards, states, flags, plan, settings }, today), [cards, states, flags, plan, settings, today])
}
