import { useClient, useClientSnapshot } from '@wordado/client-data'
import { inCardSubset, masteryTier, RETENTION_TARGETS, studyAgainWords, type Card, type CardSubset, type MasteryTier, type PracticeScope, type WordId } from '@wordado/core'
import { ChevronDown, ChevronLeft, FileUp, Layers, NotebookPen, Pencil, Quote, Tag, TriangleAlert } from 'lucide-react'
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { ConfirmDialog } from '../app/Confirm'
import { useShowMore, useShowMoreBy } from '../app/useShowMore'
import { TierBar } from '../app/TierBar'
import { useT, type MessageKey } from '../i18n/i18n'
import { Link, OWN_CARDS_GROUP, type CardsGroup } from '../router'
import { cardsScope } from './practiceScope'
import { useCardStats } from './cardStats'
import { activeFilterCount, ActiveFilters, CardSearchRow, NO_FILTERS, StageRing, STAGES, type LibraryFilters } from './CardFilters'
import { AddCardMenu } from './AddCardMenu'
import { takeImportNotice, type ImportResult } from './importNotice'
import { CardTile, cardHead } from './CardTile'
import { cardOptions, DEFAULT_CARD_GROUPING, filterCards, groupCards, groupProgress, keepsSearchRank, NO_GROUP_KEY, pageGroups, pageRows, sortCards, type CardGroup, type CardGrouping, type CardSort } from './cardList'

/** Cards shown at first, and added by each "Show more". */
export const CARDS_STEP = 50

export interface CardsProps {
  /** The group the library opens at: it is expanded and scrolled into view. */
  group?: CardsGroup | undefined
  onAdd(type: 'phrase' | 'error'): void
  onImport(): void
  onEdit(wordId: WordId): void
  /** Starts a practice run over the learner's own cards: the `cards` scope and every card's ID. */
  onPractise(scope: PracticeScope, cardIds: readonly WordId[]): void
}

/**
 * The learner's own cards (personal cards, M1): a summary, one search row (search, the filters popover, the Add
 * menu), the set filters as chips, and the cards grouped by deck or topic in collapsible groups like the Path page's
 * levels, 50 cards a group. A typed search with the default sort shows one flat best-match list. Practising a deck or
 * topic sits inside its open group. It starts nothing itself: its parent owns the routes. A card's text is shown as
 * text, never as markup.
 */
export function Cards(props: CardsProps) {
  const { t } = useT()
  const client = useClient()
  const { cards, states, plan, settings } = useClientSnapshot()
  const stats = useCardStats()
  const [query, setQuery] = useState('')
  const target = props.group === undefined ? null : props.group === OWN_CARDS_GROUP ? NO_GROUP_KEY : props.group.deck
  const [filters, setFilters] = useState<LibraryFilters>(NO_FILTERS)
  const [sort, setSort] = useState<CardSort>('due')
  const [grouping, setGrouping] = useState<CardGrouping>(DEFAULT_CARD_GROUPING)
  // The learner's open/close toggles, by `${grouping}:${group key}`: browseChoice while no search or filter is on (kept while
  // the page is mounted), filterChoice while one is on (cleared when the query or the filters change).
  const [browseChoice, setBrowseChoice] = useState<ReadonlyMap<string, boolean>>(() => new Map(target === null ? [] : [[`${DEFAULT_CARD_GROUPING}:${target}`, true]]))
  const [filterChoice, setFilterChoice] = useState<ReadonlyMap<string, boolean>>(new Map())
  const [announced, setAnnounced] = useState('')
  const [deleting, setDeleting] = useState<Card | null>(null)
  const { shown: flatBudget, reset: resetFlat, more: moreFlat } = useShowMore(CARDS_STEP)
  const { shown: shownBy, reset: resetBy, more: moreBy } = useShowMoreBy(CARDS_STEP)
  const deferred = useDeferredValue(query)
  const typed = deferred.trim()
  const search = useRef<HTMLInputElement>(null)
  const root = useRef<HTMLElement>(null)
  /** A confirmed delete: where focus goes once the dialog has closed (the next tile, else the previous, else the search). */
  const removed = useRef<{ readonly wordId: WordId; readonly next: WordId | null; readonly previous: WordId | null } | null>(null)

  const options = useMemo(() => cardOptions(cards), [cards])
  // A type filter needs both card types to exist: the last one deleted falls back.
  const activeFilters = useMemo<LibraryFilters>(() => ({ ...filters, type: stats.phrases === 0 || stats.mistakes === 0 ? 'all' : filters.type }), [filters, stats.phrases, stats.mistakes])
  const activeGrouping: CardGrouping = grouping === 'topic' && options.topics.length === 0 ? 'deck' : grouping
  const retention = RETENTION_TARGETS[settings.retention]
  const flatList = keepsSearchRank({ query: typed }, sort)

  // Every card passes the filters and the sort; only the rows drawn are paged.
  const { found, groups } = useMemo(() => {
    const matched = filterCards(cards, states, { query: typed, ...activeFilters })
    if (flatList) return { found: matched, groups: [{ key: '', label: null, cards: matched }] as CardGroup[] }
    const served = new Set<WordId>(plan ? [...plan.reviews, ...plan.newWords] : [])
    const ordered = sortCards(matched, sort, { states, served, retention, studyAgain: studyAgainWords(cards.values(), states) })
    return { found: ordered, groups: groupCards(ordered, activeGrouping, options) }
  }, [cards, states, plan, retention, typed, activeFilters, sort, activeGrouping, flatList, options])
  const progress = useMemo(() => new Map(groups.map((group) => [group.key, groupProgress(group.cards, states)] as const)), [groups, states])
  const filtering = activeFilterCount(activeFilters) > 0 || typed !== ''
  const choiceKey = (key: string): string => `${activeGrouping}:${key}`
  const paged = useMemo(() => {
    if (flatList) return pageRows(groups, new Set(['']), flatBudget)
    // Closed on a plain visit; every group shown while a search or filter is on (they hold matches only).
    const isOpen = (key: string): boolean => (filtering ? (filterChoice.get(choiceKey(key)) ?? true) : (browseChoice.get(choiceKey(key)) ?? false))
    const openKeys = new Set(groups.filter((group) => isOpen(group.key)).map((group) => group.key))
    const pagedGroups = pageGroups(groups, openKeys, shownBy, CARDS_STEP)
    return { groups: pagedGroups, more: false }
  }, [groups, flatList, flatBudget, filtering, browseChoice, filterChoice, activeGrouping, shownBy])
  /** The cards drawn, in the order they are drawn. */
  const flat = useMemo(() => paged.groups.flatMap((group) => group.cards), [paged])

  const importText = (result: ImportResult): string =>
    [...(result.added > 0 ? [t('cards.import.announceAdded', { count: result.added })] : []), ...(result.updated > 0 ? [t('cards.import.announceUpdated', { count: result.updated })] : []), ...(result.studyAgain > 0 ? [t('cards.import.announceStudyAgain', { count: result.studyAgain })] : [])].join(', ')

  // Opened at a group: bring it into view (a direct load; an in-app arrival focuses its toggle). The key holds a NUL, so no selector.
  useEffect(() => {
    if (target === null) return
    const sections = root.current?.querySelectorAll<HTMLElement>('[data-group-key]') ?? []
    for (const section of sections) if (section.dataset.groupKey === target) section.scrollIntoView?.({ block: 'start', behavior: 'instant' })
  }, [])
  useEffect(() => {
    const result = takeImportNotice()
    if (result) setAnnounced(importText(result))
  }, [])
  const resetPages = () => {
    resetFlat()
    resetBy()
  }
  const changeFilters = (next: LibraryFilters) => {
    setFilters(next)
    setFilterChoice(new Map())
    resetPages()
  }
  const stageWord = (value: MasteryTier) => t(`tier.${value}` as MessageKey)
  const chipLabel = (key: keyof LibraryFilters): string => {
    const f = activeFilters
    if (key === 'type') return f.type === 'all' ? '' : t(`cards.types.${f.type}` as MessageKey)
    return f.stage === 'all' ? '' : stageWord(f.stage)
  }
  const total = cards.size

  if (cards.size === 0) return <EmptyCards {...props} />

  const status = filtering
    ? [
        t('cards.shown', { count: found.length, total }),
        ...(typed !== '' ? [`“${typed}”`] : []),
      ].join(' · ')
    : ''

  /** What "Practise" over a group covers: the group's own deck or topic. */
  const subsetOf = (key: string): CardSubset => (activeGrouping === 'deck' ? { deck: key } : { topic: key })
  const practiseKey: MessageKey = activeGrouping === 'deck' ? 'cards.practiseDeck' : 'cards.practiseTopic'

  const tile = (card: Card) => <CardTile key={card.wordId} card={card} tier={masteryTier(states.get(card.wordId))} onEdit={props.onEdit} onDelete={setDeleting} />

  return (
    <section className="cards-page" aria-labelledby="cards-title" ref={root}>
      <header className="cards-head">
        <Link className="back-link" to={{ name: 'themes' }}>
          <ChevronLeft aria-hidden="true" size={18} />
          {t('cards.backToThemes')}
        </Link>
        <h1 id="cards-title" tabIndex={-1}>{t('cards.title')}</h1>
        <p className="cards-summary">{[t('cards.count', { count: stats.total }), ...(stats.due > 0 ? [t('cards.dueToday', { count: stats.due })] : [])].join(' · ')}</p>
      </header>
      <p className="visually-hidden" role="status">
        {announced}
      </p>
      <ul className="cards-stages" aria-label={t('cards.stages')}>
        {STAGES.map((tier) => (
          <li key={tier}>
            <StageRing tier={tier} />
            <strong>{stats.stages[tier]}</strong>
            <p className="note">{stageWord(tier)}</p>
          </li>
        ))}
      </ul>
      <CardSearchRow
        query={query}
        onQuery={(value) => {
          setQuery(value)
          setFilterChoice(new Map())
          resetFlat()
        }}
        filters={activeFilters}
        onFilters={changeFilters}
        sort={sort}
        onSort={(value) => {
          setSort(value)
          resetPages()
        }}
        grouping={activeGrouping}
        onGrouping={(value) => {
          setGrouping(value)
          resetPages()
        }}
        options={options}
        counts={{ total: stats.total, phrases: stats.phrases, mistakes: stats.mistakes }}
        searchRef={search}
      >
        <AddCardMenu onAdd={props.onAdd} onImport={props.onImport} />
      </CardSearchRow>
      <ActiveFilters
        filters={activeFilters}
        labels={chipLabel}
        onRemove={(key) => changeFilters({ ...activeFilters, [key]: 'all' })}
        onClear={() => {
          setQuery('')
          setFilters(NO_FILTERS)
          setFilterChoice(new Map())
          resetPages()
        }}
      />
      <p className="search-status" role="status">
        {status}
        {status !== '' && found.length === 0 && ` ${t('cards.noMatch')}`}
      </p>
      {found.length > 0 &&
        (flatList ? (
          <ul className="cards-list">{flat.map(tile)}</ul>
        ) : (
          paged.groups.map((group, index) => {
            const id = `cards-group-${index}`
            const headingId = `cards-group-h-${index}`
            const label = group.label ?? (activeGrouping === 'topic' ? t('cards.filter.noTopic') : t('cards.ownCards'))
            const { started, tiers } = progress.get(group.key)!
            const stageLabel = STAGES.filter((tier) => tiers[tier] > 0)
              .map((tier) => t('cards.stageCount', { count: tiers[tier], stage: stageWord(tier) }))
              .join(', ')
            const Icon = group.key === NO_GROUP_KEY && activeGrouping === 'deck' ? Pencil : activeGrouping === 'deck' ? Layers : Tag
            const keep = group.key === NO_GROUP_KEY ? null : subsetOf(group.key)
            const ids = keep ? [...cards].filter(([, card]) => inCardSubset(card, keep)).map(([wordId]) => wordId) : []
            return (
              <section key={group.key} data-group-key={group.key} className={`panel level-card level-fold cards-group${group.open ? ' is-open' : ''}`} aria-labelledby={headingId}>
                <h2 id={headingId} className="level-heading">
                  <button
                    type="button"
                    className="level-toggle"
                    {...(group.key === target && activeGrouping === 'deck' ? { 'data-route-focus': '' } : {})}
                    aria-expanded={group.open}
                    aria-controls={id}
                    onClick={() => (filtering ? setFilterChoice : setBrowseChoice)((prev) => new Map(prev).set(choiceKey(group.key), !group.open))}
                  >
                    <span className="theme-icon" aria-hidden="true">
                      <Icon size={20} />
                    </span>
                    <span className="fold-name">{label}</span>
                    <span className="level-summary">
                      <span className="note">{t('cards.group.summary', { count: group.count, started })}</span>
                    </span>
                    <ChevronDown aria-hidden="true" size={20} className="level-chevron" />
                  </button>
                </h2>
                <TierBar tiers={tiers} label={stageLabel} className="is-thin" />
                {group.open && (
                  <div className="level-units" id={id}>
                    {keep && (
                      <div className="cards-group-actions">
                        <button type="button" className="button" onClick={() => props.onPractise(cardsScope(keep), ids)}>
                          {t(practiseKey, { count: ids.length })}
                        </button>
                      </div>
                    )}
                    <ul className="cards-list">{group.cards.map(tile)}</ul>
                    {group.more && (
                      <button
                        type="button"
                        className="button level-show-all"
                        onClick={(event) => {
                          const list = event.currentTarget.parentElement!.querySelector('ul.cards-list')!
                          moreBy(group.key, (from) => list.querySelectorAll<HTMLElement>('[data-card]')[from])
                        }}
                      >
                        {t('search.more')}
                      </button>
                    )}
                  </div>
                )}
              </section>
            )
          })
        ))}
      {flatList && paged.more && (
        <button type="button" className="button level-show-all" onClick={() => moreFlat((from) => root.current?.querySelectorAll<HTMLElement>('[data-card]')[from])}>
          {t('search.more')}
        </button>
      )}
      {deleting && (
        <ConfirmDialog
          title={cardHead(deleting)}
          body={t('cards.deleteConfirm')}
          confirmLabel={t('cards.delete')}
          onConfirm={async () => {
            const index = flat.findIndex((card) => card.wordId === deleting.wordId)
            const next = { wordId: deleting.wordId, next: flat[index + 1]?.wordId ?? null, previous: flat[index - 1]?.wordId ?? null }
            await client.deleteCard(deleting.wordId)
            removed.current = next
          }}
          onClose={() => {
            setDeleting(null)
            const gone = removed.current
            removed.current = null
            if (!gone) return
            // The dialog has closed, so the page is no longer inert and focus can move.
            const find = (id: WordId | null) => (id === null ? null : root.current?.querySelector<HTMLElement>(`[data-card="${id}"]`))
            ;(find(gone.next) ?? find(gone.previous) ?? search.current ?? document.getElementById('cards-title'))?.focus()
          }}
        />
      )}
    </section>
  )
}
/** No cards yet: one callout with three ways to make the first card. */
function EmptyCards(props: CardsProps) {
  const { t } = useT()
  return (
    <section className="cards-page" aria-labelledby="cards-title">
      <header className="cards-head">
        <Link className="back-link" to={{ name: 'themes' }}>
          <ChevronLeft aria-hidden="true" size={18} />
          {t('cards.backToThemes')}
        </Link>
        <h1 id="cards-title" tabIndex={-1}>{t('cards.title')}</h1>
        <p className="cards-summary">{t('cards.empty.summary')}</p>
      </header>
      <div className="panel callout">
        <span className="theme-icon">
          <NotebookPen aria-hidden="true" size={22} />
        </span>
        <div className="callout-body">
          <h2>{t('cards.empty.title')}</h2>
          <div className="actions">
            <button type="button" className="button" onClick={() => props.onAdd('phrase')}>
              <Quote aria-hidden="true" size={18} />
              {t('cards.empty.phrase')}
            </button>
            <button type="button" className="button" onClick={() => props.onAdd('error')}>
              <TriangleAlert aria-hidden="true" size={18} style={{ color: 'var(--amber)' }} />
              {t('cards.empty.mistake')}
            </button>
            <button type="button" className="button" onClick={props.onImport}>
              <FileUp aria-hidden="true" size={18} />
              {t('cards.import')}
            </button>
          </div>
        </div>
      </div>
    </section>
  )
}
