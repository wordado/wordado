import { useClient, useClientSnapshot } from '@wordado/client-data'
import { cardTopic, inCardSubset, masteryTier, RETENTION_TARGETS, type Card, type CardSubset, type MasteryTier, type PracticeScope, type WordId } from '@wordado/core'
import { ChevronDown, ChevronLeft, Ellipsis, FileUp, Pencil, Quote, Trash2, TriangleAlert } from 'lucide-react'
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { ConfirmDialog } from '../app/Confirm'
import { useShowMore, useShowMoreBy } from '../app/useShowMore'
import { usePopover } from '../app/usePopover'
import { useT, type MessageKey } from '../i18n/i18n'
import { Link, OWN_CARDS_GROUP, type CardsGroup } from '../router'
import { cardsScope } from './practiceScope'
import { useCardStats } from './cardStats'
import { activeFilterCount, ActiveFilters, CardSearchRow, NO_FILTERS, StageRing, type LibraryFilters } from './CardFilters'
import { AddCardMenu } from './AddCardMenu'
import { takeImportNotice, type ImportResult } from './importNotice'
import { promptFollowsMistake } from '../study/mistakePrompt'
import { cardOptions, DEFAULT_CARD_GROUPING, filterCards, groupCards, keepsSearchRank, NO_GROUP_KEY, pageGroups, pageRows, sortCards, type CardGroup, type CardGrouping, type CardSort } from './cardList'

/** Cards shown at first, and added by each "Show more". */
export const CARDS_STEP = 50

/** The one-line example of a phrase card in the empty state, by the course's target language; none for a target without one. */
const EXAMPLE_PHRASE: Readonly<Partial<Record<string, string>>> = { en: 'keep me posted' }

export interface CardsProps {
  /** The group the library opens at; it starts the deck filter there. */
  group?: CardsGroup | undefined
  onAdd(type: 'phrase' | 'error'): void
  onImport(): void
  onEdit(wordId: WordId): void
  /** Starts a practice run over the learner's own cards: the `cards` scope and every card's ID. */
  onPractise(scope: PracticeScope, cardIds: readonly WordId[]): void
}

const headOf = ({ content }: Card): string => (content.type === 'phrase' ? content.text : content.answer)

/** A tile's ⋯ menu: edit, or delete (which asks first). Built like the word list's menu. */
function RowMenu(props: { readonly label: string; onEdit(): void; onDelete(): void }) {
  const { t } = useT()
  const { open, close, root, trigger, onKeyDown, triggerProps, panelId } = usePopover()
  return (
    <div className="word-menu" ref={root} onKeyDown={onKeyDown}>
      <button ref={trigger} type="button" className="word-menu-button" aria-label={t('cards.more', { card: props.label })} {...triggerProps}>
        <Ellipsis aria-hidden="true" size={20} />
      </button>
      {open && (
        <div className="popover-panel menu-panel" id={panelId}>
          <button
            type="button"
            onClick={() => {
              close()
              props.onEdit()
            }}
          >
            <Pencil aria-hidden="true" size={18} />
            {t('cards.edit')}
          </button>
          <button
            type="button"
            onClick={() => {
              close()
              props.onDelete()
            }}
          >
            <Trash2 aria-hidden="true" size={18} />
            {t('cards.deleteMenu')}
          </button>
        </div>
      )}
    </div>
  )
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
  const { cards, states, course, plan, settings } = useClientSnapshot()
  const stats = useCardStats()
  const [query, setQuery] = useState('')
  const [filters, setFilters] = useState<LibraryFilters>({ ...NO_FILTERS, deck: props.group === undefined ? 'all' : props.group === OWN_CARDS_GROUP ? 'none' : { deck: props.group.deck } })
  const [sort, setSort] = useState<CardSort>('due')
  const [grouping, setGrouping] = useState<CardGrouping>(DEFAULT_CARD_GROUPING)
  // The learner's open/close toggles, by `${grouping}:${group key}`: browseChoice while no search or filter is on (kept while
  // the page is mounted), filterChoice while one is on (cleared when the query or the filters change).
  const [browseChoice, setBrowseChoice] = useState<ReadonlyMap<string, boolean>>(new Map())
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
  // A deck or topic filter, or a grouping by topic, needs its options to exist: the last one deleted falls back.
  const activeFilters = useMemo<LibraryFilters>(() => ({
    ...filters,
    type: stats.phrases === 0 || stats.mistakes === 0 ? 'all' : filters.type,
    deck: typeof filters.deck === 'object' && !options.decks.some((o) => o.deck === (filters.deck as { deck: string }).deck) ? 'all' : filters.deck === 'none' && options.ownCards === 0 ? 'all' : filters.deck,
    topic:
      typeof filters.topic === 'object' && !options.topics.some((o) => o.key === (filters.topic as { key: string }).key) ? 'all' : filters.topic === 'none' && options.untopiced === 0 ? 'all' : filters.topic,
  }), [filters, options, stats.phrases, stats.mistakes])
  const activeGrouping: CardGrouping = grouping === 'topic' && options.topics.length === 0 ? 'deck' : grouping
  const retention = RETENTION_TARGETS[settings.retention]
  const flatList = keepsSearchRank({ query: typed }, sort)

  // Every card passes the filters and the sort; only the rows drawn are paged.
  const { found, groups } = useMemo(() => {
    const matched = filterCards(cards, states, { query: typed, ...activeFilters })
    if (flatList) return { found: matched, groups: [{ key: '', label: null, cards: matched }] as CardGroup[] }
    const served = new Set<WordId>(plan ? [...plan.reviews, ...plan.newWords] : [])
    const ordered = sortCards(matched, sort, { states, served, retention })
    return { found: ordered, groups: groupCards(ordered, activeGrouping, options) }
  }, [cards, states, plan, retention, typed, activeFilters, sort, activeGrouping, flatList, options])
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
    [...(result.added > 0 ? [t('cards.import.announceAdded', { count: result.added })] : []), ...(result.updated > 0 ? [t('cards.import.announceUpdated', { count: result.updated })] : [])].join(', ')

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
  const topicLabel = (filter: LibraryFilters['topic']): string =>
    filter === 'all' ? '' : filter === 'none' ? t('cards.filter.noTopic') : (options.topics.find((o) => o.key === filter.key)?.label ?? '')
  const deckLabel = (filter: LibraryFilters['deck']): string => (filter === 'all' ? '' : filter === 'none' ? t('cards.ownCards') : filter.deck)
  const chipLabel = (key: keyof LibraryFilters): string => {
    const f = activeFilters
    switch (key) {
      case 'type':
        return f.type === 'all' ? '' : t(`cards.types.${f.type}` as MessageKey)
      case 'stage':
        return f.stage === 'all' ? '' : stageWord(f.stage)
      case 'deck':
        return typeof f.deck === 'object' ? t('cards.chip.deck', { name: f.deck.deck }) : deckLabel(f.deck)
      default:
        return typeof f.topic === 'object' ? t('cards.chip.topic', { name: topicLabel(f.topic) }) : topicLabel(f.topic)
    }
  }
  const total = cards.size

  if (cards.size === 0) return <EmptyCards {...props} target={course.target} />

  const status = filtering
    ? [
        t('cards.shown', { count: found.length, total }),
        ...(activeFilters.type !== 'all' ? [t(`cards.types.${activeFilters.type}` as MessageKey)] : []),
        ...(activeFilters.stage !== 'all' ? [stageWord(activeFilters.stage)] : []),
        ...(activeFilters.topic !== 'all' ? [topicLabel(activeFilters.topic)] : []),
        ...(activeFilters.deck !== 'all' ? [deckLabel(activeFilters.deck)] : []),
        ...(typed !== '' ? [`“${typed}”`] : []),
      ].join(' · ')
    : ''

  /** What "Practise" over a group covers: the group's key, narrowed by the deck or topic filter that is on. */
  const subsetOf = (key: string): CardSubset => ({
    ...(typeof activeFilters.topic === 'object' ? { topic: activeFilters.topic.key } : {}),
    ...(typeof activeFilters.deck === 'object' ? { deck: activeFilters.deck.deck } : {}),
    ...(activeGrouping === 'deck' ? { deck: key } : { topic: key }),
  })
  const both = activeGrouping === 'deck' ? typeof activeFilters.topic === 'object' : typeof activeFilters.deck === 'object'
  const practiseKey: MessageKey = both ? 'cards.practiseSubset' : activeGrouping === 'deck' ? 'cards.practiseDeck' : 'cards.practiseTopic'

  const tile = (card: Card) => <CardTile key={card.wordId} card={card} tier={masteryTier(states.get(card.wordId))} stageWord={stageWord} onEdit={props.onEdit} onDelete={setDeleting} />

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
        counts={{ total: stats.total, phrases: stats.phrases, mistakes: stats.mistakes, stages: stats.stages }}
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
            const keep = group.key === NO_GROUP_KEY ? null : subsetOf(group.key)
            const ids = keep ? [...cards].filter(([, card]) => inCardSubset(card, keep)).map(([wordId]) => wordId) : []
            return (
              <section key={group.key} className={`panel level-card cards-group${group.open ? ' is-open' : ''}`} aria-labelledby={headingId}>
                <h2 id={headingId} className="level-heading">
                  <button
                    type="button"
                    className="level-toggle"
                    aria-expanded={group.open}
                    aria-controls={id}
                    onClick={() => (filtering ? setFilterChoice : setBrowseChoice)((prev) => new Map(prev).set(choiceKey(group.key), !group.open))}
                  >
                    <span className="cards-group-name">{label}</span>
                    <span className="level-summary">
                      <span className="note">{t('cards.group.count', { count: group.count })}</span>
                    </span>
                    <ChevronDown aria-hidden="true" size={20} className="level-chevron" />
                  </button>
                </h2>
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
                        className="button search-more"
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
        <button type="button" className="button search-more" onClick={() => moreFlat((from) => root.current?.querySelectorAll<HTMLElement>('[data-card]')[from])}>
          {t('search.more')}
        </button>
      )}
      {deleting && (
        <ConfirmDialog
          title={headOf(deleting)}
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
/** A card's tile: opens the card to edit, with the ⋯ menu beside it. Text only, never markup. */
function CardTile(props: { readonly card: Card; readonly tier: MasteryTier; stageWord(tier: MasteryTier): string; onEdit(wordId: WordId): void; onDelete(card: Card): void }) {
  const { t } = useT()
  const { card, tier } = props
  const { content } = card
  const head = headOf(card)
  const topic = cardTopic(card)
  const topicTag = topic !== undefined && (
    <span>
      <span className="visually-hidden">{t('cards.row.topic')} </span>
      {topic}
    </span>
  )
  return (
    <li className="card-tile panel">
      <button type="button" className="card-tile-open" data-card={card.wordId} onClick={() => props.onEdit(card.wordId)}>
        {content.type === 'phrase' ? (
          <>
            <Quote aria-hidden="true" size={18} />
            <span className="visually-hidden">{t('cards.row.phrase')} </span>
            <span className="card-tile-head">{head}</span>
            <span className="card-tile-sub">{content.meaning}</span>
            <span className="card-tile-meta">
              <StageRing tier={tier} />
              <span>{props.stageWord(tier)}</span>
              {content.register && content.register !== 'neutral' && <span>{t(`cards.register.${content.register}` as MessageKey)}</span>}
              {topicTag}
            </span>
          </>
        ) : (
          <>
            <TriangleAlert aria-hidden="true" size={18} style={{ color: 'var(--amber)' }} />
            {content.mistake && (
              <>
                <span className="visually-hidden">{t('cards.face.myMistake')}: </span>
                <s className="card-mistake is-wrong">{content.mistake}</s>
              </>
            )}
            <span className="visually-hidden">{t('cards.row.right')} </span>
            <span className="card-tile-head">{head}</span>
            <span className="card-tile-sub">{content.rule ?? (promptFollowsMistake(content) ? undefined : content.prompt)}</span>
            <span className="card-tile-meta">
              <StageRing tier={tier} />
              <span>{props.stageWord(tier)}</span>
              <span>{t('cards.face.myMistake')}</span>
              {topicTag}
            </span>
          </>
        )}
      </button>
      <RowMenu label={head} onEdit={() => props.onEdit(card.wordId)} onDelete={() => props.onDelete(card)} />
    </li>
  )
}

/** No cards yet: three ways to make the first one, and an example of what a card looks like. */
function EmptyCards(props: CardsProps & { readonly target: string }) {
  const { t } = useT()
  const example = EXAMPLE_PHRASE[props.target]
  const options = [
    { icon: <Quote aria-hidden="true" size={24} />, title: t('cards.empty.phrase'), hint: t('cards.empty.phraseHint'), onClick: () => props.onAdd('phrase') },
    { icon: <TriangleAlert aria-hidden="true" size={24} />, title: t('cards.empty.mistake'), hint: t('cards.empty.mistakeHint'), onClick: () => props.onAdd('error') },
    { icon: <FileUp aria-hidden="true" size={24} />, title: t('cards.import'), hint: t('cards.empty.importHint'), onClick: props.onImport },
  ]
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
      <div className="cards-empty">
        <h2>{t('cards.empty.title')}</h2>
        <ul className="cards-empty-options">
          {options.map((option) => (
            <li key={option.title}>
              <button type="button" className="button" onClick={option.onClick}>
                {option.icon}
                <span>{option.title}</span>
                <span className="note">{option.hint}</span>
              </button>
            </li>
          ))}
        </ul>
        {example && (
          <div className="cards-example">
            <p className="note">{t('cards.empty.example')}</p>
            <div className="card-tile panel" aria-hidden="true">
              <div className="card-tile-open">
                <Quote aria-hidden="true" size={18} />
                <span className="card-tile-head">{example}</span>
                <span className="card-tile-sub">{t('cards.empty.exampleMeaning')}</span>
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  )
}
