import { useClientSnapshot, type ClientSnapshot } from '@wordado/client-data'
import { localDay, masteryTier, type MasteryTier, type WordId } from '@wordado/core'
import { useMemo } from 'react'
import { useApp } from '../app/context'

/** Every number the screens show about the learner's own cards. */
export interface CardStats {
  readonly total: number
  readonly phrases: number
  readonly mistakes: number
  /** Cards that today's session serves now. */
  readonly due: number
  /** The same, for mistake cards only. */
  readonly mistakesDue: number
  readonly stages: Readonly<Record<MasteryTier, number>>
  /** Why none of the cards came up today: they share the daily new-word quota, or new words are paused. */
  readonly notServed: 'shared' | 'paused' | null
}

export function cardStats(snapshot: Pick<ClientSnapshot, 'cards' | 'states' | 'flags' | 'plan'>, today: number): CardStats {
  const { cards, states, flags, plan } = snapshot
  const stages: Record<MasteryTier, number> = { new: 0, learning: 0, young: 0, mature: 0 }
  const served = new Set<WordId>(plan ? [...plan.reviews, ...plan.newWords] : [])
  let phrases = 0
  let mistakes = 0
  let due = 0
  let mistakesDue = 0
  let waiting = false
  let introducedToday = false
  for (const [wordId, card] of cards) {
    const isMistake = card.content.type === 'error'
    if (isMistake) mistakes += 1
    else phrases += 1
    const state = states.get(wordId)
    stages[masteryTier(state)] += 1
    if (served.has(wordId)) {
      due += 1
      if (isMistake) mistakesDue += 1
    }
    if (!state && !flags.has(wordId)) waiting = true
    if (state?.introducedDay === today) introducedToday = true
  }
  const total = cards.size
  const silent = plan === null || total === 0 || !waiting || due > 0 || introducedToday
  return { total, phrases, mistakes, due, mistakesDue, stages, notServed: silent ? null : plan.newWordsPaused ? 'paused' : 'shared' }
}

export function useCardStats(): CardStats {
  const { cards, states, flags, plan } = useClientSnapshot()
  const { env } = useApp()
  const today = localDay(env.now(), env.tzOffsetMin())
  return useMemo(() => cardStats({ cards, states, flags, plan }, today), [cards, states, flags, plan, today])
}
