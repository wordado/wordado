import { Grade, type WordId } from '@wordado/core'
import type { RoundResult } from './run'

export interface RepeatSeries {
  readonly words: readonly WordId[]
  readonly known: ReadonlySet<WordId>
}

export interface RepeatOffer {
  readonly words: readonly WordId[]
  readonly all: boolean
  readonly series: RepeatSeries
}

export function repeatOffer(prior: RepeatSeries | null, round: RoundResult): RepeatOffer | null {
  const words = prior === null ? round.shown : prior.words.filter((w) => !round.dropped.has(w))
  const inSeries = new Set(words)
  const known = new Set(prior?.known ?? [])
  for (const [w, g] of round.grades) {
    if (!inSeries.has(w)) continue
    if (g >= Grade.Good) known.add(w)
    else known.delete(w)
  }
  if (words.length === 0) return null
  const pending = words.filter((w) => !known.has(w))
  if (pending.length > 0) return { words: pending, all: false, series: { words, known } }
  return { words, all: true, series: { words, known: new Set() } }
}
