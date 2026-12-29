import { NotebookPen, TriangleAlert, type LucideIcon } from 'lucide-react'
import { useClientSnapshot } from '@wordado/client-data'
import { useId, type ReactElement } from 'react'
import { useT } from '../i18n/i18n'
import { Link, type Route } from '../router'
import { useCardStats } from './cardStats'

export interface CardEntry {
  readonly key: 'cards' | 'mistakes'
  readonly route: Route
  readonly title: string
  readonly hint: string
  readonly icon: LucideIcon
  readonly tone: 'is-rose' | 'is-amber'
}

/** The card entries of Study and Practice: My cards, and the mistakes-only run when a mistake card exists. None without cards. */
export function useCardEntries(): readonly CardEntry[] {
  const { t } = useT()
  const stats = useCardStats()
  const { corpus } = useClientSnapshot()
  // A trial keeps no cards: its card routes are closed, so a stale store shows no entries either.
  if (corpus?.trial != null || stats.total === 0) return []
  const counted = (due: number, label: string): string => (due > 0 ? `${t('cards.dueShort', { count: due })} · ${label}` : label)
  const entries: CardEntry[] = [
    {
      key: 'cards',
      route: { name: 'practice-words', mode: null, cards: true },
      title: t('cards.title'),
      hint: counted(stats.due, t('cards.count', { count: stats.total })),
      icon: NotebookPen,
      tone: 'is-rose',
    },
  ]
  if (stats.mistakes > 0) {
    entries.push({
      key: 'mistakes',
      route: { name: 'practice-words', mode: null, mistakes: true },
      title: t('cards.mistakeHunt'),
      hint: counted(stats.mistakesDue, t('cards.mistakesCount', { count: stats.mistakes })),
      icon: TriangleAlert,
      tone: 'is-amber',
    })
  }
  return entries
}

/** A card entry as a Study tile: named by its title, described by its hint. */
export function CardTile(props: { readonly entry: CardEntry }): ReactElement {
  const hintId = useId()
  const { entry } = props
  const Icon = entry.icon
  return (
    <Link className={`tile tile-${entry.tone}`} to={entry.route} aria-label={entry.title} aria-describedby={hintId}>
      <Icon aria-hidden="true" size={22} strokeWidth={1.75} />
      <span aria-hidden="true">{entry.title}</span>
      <span className="tile-hint" id={hintId}>
        {entry.hint}
      </span>
    </Link>
  )
}
