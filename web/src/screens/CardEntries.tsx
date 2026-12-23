import { NotebookPen, TriangleAlert, type LucideIcon } from 'lucide-react'
import { useId, type ReactElement } from 'react'
import { useT } from '../i18n/i18n'
import { Link, type Route } from '../router'
import { useCardStats } from './cardStats'
import { PracticeRow } from './Practice'

interface Entry {
  readonly key: string
  readonly route: Route
  readonly title: string
  readonly hint: string
  readonly icon: LucideIcon
  readonly tone: 'is-rose' | 'is-amber'
}

/** "Your cards": the way into My cards, and into the mistakes-only run when a mistake card exists. */
export function CardEntries(props: { readonly variant: 'tiles' | 'rows' }): ReactElement {
  const { t } = useT()
  const titleId = useId()
  const stats = useCardStats()
  const entries: Entry[] = []
  const counted = (due: number, label: string): string => (due > 0 ? `${t('cards.dueToday', { count: due })} · ${label}` : label)
  if (stats.total > 0) {
    entries.push({
      key: 'cards',
      route: { name: 'practice-words', mode: null, cards: true },
      title: t('cards.title'),
      hint: counted(stats.due, t('cards.count', { count: stats.total })),
      icon: NotebookPen,
      tone: 'is-rose',
    })
  } else {
    entries.push({ key: 'cards', route: { name: 'card-new' }, title: t('cards.title'), hint: t('cards.entries.first'), icon: NotebookPen, tone: 'is-rose' })
  }
  if (stats.mistakes > 0) {
    entries.push({
      key: 'mistakes',
      route: { name: 'practice-words', mode: null, mistakes: true },
      title: t('cards.entries.mistakes'),
      hint: counted(stats.mistakesDue, t('cards.mistakesCount', { count: stats.mistakes })),
      icon: TriangleAlert,
      tone: 'is-amber',
    })
  }
  return (
    <section className="card-entries" aria-labelledby={titleId}>
      <h2 id={titleId}>{t('cards.entries.title')}</h2>
      <ul className={props.variant === 'rows' ? 'practice-list' : 'card-entries-tiles'}>
        {entries.map((entry) =>
          props.variant === 'rows' ? (
            <PracticeRow key={entry.key} route={entry.route} label={entry.title} hint={entry.hint} icon={entry.icon} tone={entry.tone} />
          ) : (
            <li key={entry.key}>
              <TileEntry entry={entry} />
            </li>
          ),
        )}
      </ul>
    </section>
  )
}

function TileEntry(props: { readonly entry: Entry }): ReactElement {
  const hintId = useId()
  const { entry } = props
  const Icon = entry.icon
  return (
    <>
      <Link className="tile" to={entry.route} aria-describedby={hintId}>
        <Icon aria-hidden="true" size={22} strokeWidth={1.75} />
        <span>{entry.title}</span>
      </Link>
      <span className="note" id={hintId}>
        {entry.hint}
      </span>
    </>
  )
}
