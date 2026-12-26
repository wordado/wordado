import { useClient, useClientSnapshot } from '@wordado/client-data'
import { cardTopic, inCardSubset, masteryTier, RETENTION_TARGETS, type Card, type MasteryTier, type PracticeScope, type WordId } from '@wordado/core'
import { ChevronDown, ChevronLeft, Ellipsis, FileUp, Pencil, Plus, Quote, Trash2, TriangleAlert } from 'lucide-react'
import { useDeferredValue, useMemo, useRef, useState } from 'react'
import { ConfirmDialog } from '../app/Confirm'
import { useShowMore } from '../app/useShowMore'
import { usePopover } from '../app/usePopover'
import { useT, type MessageKey } from '../i18n/i18n'
import { Link, OWN_CARDS_GROUP, type CardsGroup } from '../router'
import { cardsScope } from './practiceScope'
import { useCardStats } from './cardStats'
import { cardOptions, filterCards, groupCards, keepsSearchRank, pageRows, sortCards, type CardGroup, type CardSort, type DeckFilter, type TopicFilter } from './cardList'

const STAGES: readonly MasteryTier[] = ['new', 'learning', 'young', 'mature']
const TYPES = ['all', 'phrase', 'error'] as const

type TypeFilter = (typeof TYPES)[number]
type StageFilter = 'all' | MasteryTier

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

/** A stage as a ring filled one quarter (new) to four quarters (mature), in the stage's own colour. */
function StageRing({ tier }: { readonly tier: MasteryTier }) {
  const index = STAGES.indexOf(tier) + 1
  // 2πr of r = 7 is about 44.
  return (
    <svg aria-hidden="true" className="stage-ring" width="20" height="20" viewBox="0 0 20 20" fill="none" strokeWidth="3" style={{ color: `var(--tier-${index})` }}>
      <circle className="mark-track" cx="10" cy="10" r="7" />
      <circle cx="10" cy="10" r="7" stroke="currentColor" strokeLinecap="round" strokeDasharray={`${(index / 4) * 43.98} 43.98`} transform="rotate(-90 10 10)" />
    </svg>
  )
}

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
 * The learner's own cards (personal cards, M1): a summary, the stage tiles and type chips that filter the list, a search,
 * and a tile per card with what the learner can do with it: open to edit, delete (after a confirmation). Practise, add
 * and import sit in the header. It starts nothing itself: its parent owns the routes. A card's text is shown as text,
 * never as markup.
 */
export function Cards(props: CardsProps) {
  const { t } = useT()
  const client = useClient()
  const { cards, states, course, plan, settings } = useClientSnapshot()
  const stats = useCardStats()
  const [query, setQuery] = useState('')
  const [type, setType] = useState<TypeFilter>('all')
  const [stage, setStage] = useState<StageFilter>('all')
  const [topic, setTopic] = useState<TopicFilter>('all')
  const [deck, setDeck] = useState<DeckFilter>(props.group === undefined ? 'all' : props.group === OWN_CARDS_GROUP ? 'none' : { deck: props.group.deck })
  const [sort, setSort] = useState<CardSort>('due')
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set())
  const [deleting, setDeleting] = useState<Card | null>(null)
  const { shown: budget, reset, more } = useShowMore(CARDS_STEP)
  const deferred = useDeferredValue(query)
  const typed = deferred.trim()
  const search = useRef<HTMLInputElement>(null)
  const root = useRef<HTMLElement>(null)
  /** A confirmed delete: where focus goes once the dialog has closed (the next tile, else the previous, else the search). */
  const removed = useRef<{ readonly wordId: WordId; readonly next: WordId | null; readonly previous: WordId | null } | null>(null)

  const options = useMemo(() => cardOptions(cards), [cards])
  // A sort by topic or deck needs one to exist: the last one deleted leaves the default.
  const activeSort: CardSort = (sort === 'topic' && options.topics.length === 0) || (sort === 'deck' && options.decks.length === 0) ? 'due' : sort
  const retention = RETENTION_TARGETS[settings.retention]
  // Every card passes the filters and the sort; only the rows drawn are paged.
  const { matching, groups } = useMemo(() => {
    const found = filterCards(cards, states, { query: typed, type, stage, topic, deck })
    const served = new Set<WordId>(plan ? [...plan.reviews, ...plan.newWords] : [])
    const ordered = keepsSearchRank({ query: typed }, activeSort) ? found : sortCards(found, activeSort, { states, served, retention })
    const grouped: CardGroup[] =
      activeSort === 'topic' || activeSort === 'deck' ? groupCards(ordered, activeSort, options) : [{ key: '', label: null, cards: ordered }]
    return { matching: ordered, groups: grouped }
  }, [cards, states, plan, retention, typed, type, stage, topic, deck, activeSort, options])
  const grouped = activeSort === 'topic' || activeSort === 'deck'
  const paged = useMemo(() => {
    const open = new Set(groups.filter((group) => !collapsed.has(group.key)).map((group) => group.key))
    return pageRows(groups, open, budget)
  }, [groups, collapsed, budget])
  /** The cards drawn, in the order they are drawn. */
  const flat = useMemo(() => paged.groups.flatMap((group) => group.cards), [paged])

  const practise = () => props.onPractise(cardsScope(), [...cards.keys()])
  // The subset the topic and deck filters name, counted by them alone (not type, stage or search).
  const subset = useMemo(() => {
    const keep = { ...(typeof topic === 'object' ? { topic: topic.key } : {}), ...(typeof deck === 'object' ? { deck: deck.deck } : {}) }
    if (Object.keys(keep).length === 0) return null
    const ids = [...cards].filter(([, card]) => inCardSubset(card, keep)).map(([wordId]) => wordId)
    return { keep, ids }
  }, [cards, topic, deck])
  const practiseSubset = () => subset && props.onPractise(cardsScope(subset.keep), subset.ids)
  const filtering = type !== 'all' || stage !== 'all' || topic !== 'all' || deck !== 'all' || typed !== ''
  const clear = () => {
    setQuery('')
    setType('all')
    setStage('all')
    setTopic('all')
    setDeck('all')
    reset()
    search.current?.focus()
  }
  const stageWord = (value: MasteryTier) => t(`tier.${value}` as MessageKey)
  const topicLabel = topic === 'all' ? '' : topic === 'none' ? t('cards.filter.noTopic') : (options.topics.find((o) => o.key === topic.key)?.label ?? '')
  const deckLabel = deck === 'all' ? '' : deck === 'none' ? t('cards.filter.ownCards') : deck.deck
  // "Show more" puts focus on the first row it added: the nth tile drawn, whatever groups it sits in.
  const firstNew = (from: number) => root.current?.querySelectorAll<HTMLElement>('[data-card]')[from]

  if (cards.size === 0) return <EmptyCards {...props} target={course.target} />

  const status = filtering
    ? [
        t('cards.shown', { count: matching.length, total: cards.size }),
        ...(type !== 'all' ? [t(`cards.types.${type}` as MessageKey)] : []),
        ...(stage !== 'all' ? [stageWord(stage)] : []),
        ...(topic !== 'all' ? [topicLabel] : []),
        ...(deck !== 'all' ? [deckLabel] : []),
        ...(typed !== '' ? [`“${typed}”`] : []),
      ].join(' · ')
    : ''

  return (
    <section className="cards-page" aria-labelledby="cards-title" ref={root}>
      <header className="cards-head">
        <Link className="back-link" to={{ name: 'themes' }}>
          <ChevronLeft aria-hidden="true" size={18} />
          {t('cards.backToThemes')}
        </Link>
        <h1 id="cards-title">{t('cards.title')}</h1>
        <p className="cards-summary">{[t('cards.count', { count: stats.total }), ...(stats.due > 0 ? [t('cards.dueToday', { count: stats.due })] : [])].join(' · ')}</p>
        <div className="actions">
          <button type="button" className="button primary" onClick={practise}>
            {t('cards.practise')}
          </button>
          <button type="button" className="button" onClick={() => props.onAdd('phrase')}>
            <Plus aria-hidden="true" size={18} />
            {t('cards.add')}
          </button>
          <button type="button" className="link-button" onClick={props.onImport}>
            <FileUp aria-hidden="true" size={18} />
            {t('cards.import')}
          </button>
        </div>
      </header>
      <div role="group" aria-label={t('cards.stages.label')} className="cards-stages">
        {STAGES.map((value) => (
          <button key={value} type="button" aria-pressed={stage === value} onClick={() => {
              setStage(stage === value ? 'all' : value)
              reset()
            }}>
            <span className="cards-stage-count">{stats.stages[value]}</span>
            <StageRing tier={value} />
            <span>{stageWord(value)}</span>
          </button>
        ))}
      </div>
      <div className="cards-tools">
        <form role="search" className="search-field" onSubmit={(e) => e.preventDefault()}>
          <label className="visually-hidden" htmlFor="cards-search">
            {t('cards.search.label')}
          </label>
          <input ref={search} id="cards-search" type="search" value={query} placeholder={t('cards.search.placeholder')} autoComplete="off" onChange={(e) => {
              setQuery(e.target.value)
              reset()
            }} />
        </form>
        <div role="group" aria-label={t('cards.types.label')} className="cards-chips">
          {TYPES.map((value) => (
            <button key={value} type="button" aria-pressed={type === value} onClick={() => {
                setType(value)
                reset()
              }}>
              {value === 'phrase' && <Quote aria-hidden="true" size={16} />}
              {value === 'error' && <TriangleAlert aria-hidden="true" size={16} />}
              {t(`cards.types.${value}` as MessageKey)} {value === 'all' ? stats.total : value === 'phrase' ? stats.phrases : stats.mistakes}
            </button>
          ))}
        </div>
        <div className="cards-controls field">
          {options.topics.length > 0 && (
            <div>
              <label htmlFor="cards-topic">{t('cards.filter.topic')}</label>
              <select
                id="cards-topic"
                value={topic === 'all' ? 'all' : topic === 'none' ? 'none' : `t:${topic.key}`}
                onChange={(e) => {
                  const value = e.target.value
                  setTopic(value === 'all' ? 'all' : value === 'none' ? 'none' : { key: value.slice(2) })
                  reset()
                }}
              >
                <option value="all">{t('cards.filter.allTopics')}</option>
                {options.topics.map((option) => (
                  <option key={option.key} value={`t:${option.key}`}>
                    {t('cards.filter.option', { label: option.label, count: option.count })}
                  </option>
                ))}
                {options.untopiced > 0 && <option value="none">{t('cards.filter.noTopic')}</option>}
              </select>
            </div>
          )}
          {options.decks.length > 0 && (
            <div>
              <label htmlFor="cards-deck">{t('cards.filter.deck')}</label>
              <select
                id="cards-deck"
                value={deck === 'all' ? 'all' : deck === 'none' ? 'none' : `d:${deck.deck}`}
                onChange={(e) => {
                  const value = e.target.value
                  setDeck(value === 'all' ? 'all' : value === 'none' ? 'none' : { deck: value.slice(2) })
                  reset()
                }}
              >
                <option value="all">{t('cards.filter.allDecks')}</option>
                {options.decks.map((option) => (
                  <option key={option.deck} value={`d:${option.deck}`}>
                    {t('cards.filter.option', { label: option.deck, count: option.count })}
                  </option>
                ))}
                {options.ownCards > 0 && <option value="none">{t('cards.filter.ownCards')}</option>}
              </select>
            </div>
          )}
          <div>
            <label htmlFor="cards-sort">{t('cards.sort.label')}</label>
            <select
              id="cards-sort"
              value={activeSort}
              onChange={(e) => {
                setSort(e.target.value as CardSort)
                setCollapsed(new Set())
                reset()
              }}
            >
              {(['due', 'newest', 'az', 'stage'] as const).map((value) => (
                <option key={value} value={value}>
                  {t(`cards.sort.${value}` as MessageKey)}
                </option>
              ))}
              {options.topics.length > 0 && <option value="topic">{t('cards.sort.topic')}</option>}
              {options.decks.length > 0 && <option value="deck">{t('cards.sort.deck')}</option>}
            </select>
          </div>
        </div>
      </div>
      <p className="search-status" role="status">
        {status}
        {subset && (
          <>
            {status !== '' && ' '}
            <button type="button" className="button" onClick={practiseSubset}>
              {t(topic !== 'all' && topic !== 'none' && deck !== 'all' && deck !== 'none' ? 'cards.practiseSubset' : topic !== 'all' && topic !== 'none' ? 'cards.practiseTopic' : 'cards.practiseDeck', { count: subset.ids.length })}
            </button>
          </>
        )}
        {status !== '' && matching.length === 0 && ` ${t('cards.noMatch')}`}
        {filtering && (
          <>
            {' '}
            <button type="button" className="link-button" onClick={clear}>
              {t('cards.clearFilters')}
            </button>
          </>
        )}
      </p>
      {matching.length > 0 &&
        (grouped ? (
          paged.groups.map((group, index) => {
            const id = `cards-group-${index}`
            const label = group.label ?? (activeSort === 'topic' ? t('cards.filter.noTopic') : t('cards.filter.ownCards'))
            return (
              <section key={group.key} className="cards-group">
                <h2>
                  <button
                    type="button"
                    className="cards-group-toggle"
                    aria-expanded={group.open}
                    aria-controls={id}
                    onClick={() => {
                      const next = new Set(collapsed)
                      if (group.open) next.add(group.key)
                      else next.delete(group.key)
                      setCollapsed(next)
                    }}
                  >
                    <span>{label}</span>
                    <span className="note">{t('cards.group.count', { count: group.count })}</span>
                    <ChevronDown aria-hidden="true" size={18} className="level-chevron" />
                  </button>
                </h2>
                {group.open && (
                  <ul className="cards-list" id={id}>
                    {group.cards.map((card) => (
                      <CardTile key={card.wordId} card={card} tier={masteryTier(states.get(card.wordId))} stageWord={stageWord} onEdit={props.onEdit} onDelete={setDeleting} />
                    ))}
                  </ul>
                )}
              </section>
            )
          })
        ) : (
          <ul className="cards-list">
            {flat.map((card) => (
              <CardTile key={card.wordId} card={card} tier={masteryTier(states.get(card.wordId))} stageWord={stageWord} onEdit={props.onEdit} onDelete={setDeleting} />
            ))}
          </ul>
        ))}
      {paged.more && (
        <button type="button" className="button search-more" onClick={() => more(firstNew)}>
          {t('search.more')}
        </button>
      )}
      <button type="button" className="button primary cards-practise-sticky" onClick={practise}>
        {t('cards.practiseCount', { count: cards.size })}
      </button>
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
            const open = (id: WordId | null) => (id === null ? null : root.current?.querySelector<HTMLElement>(`[data-card="${id}"]`))
            ;(open(gone.next) ?? open(gone.previous) ?? search.current ?? document.getElementById('cards-title'))?.focus()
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
            <span className="card-tile-sub">{content.rule ?? content.prompt}</span>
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
