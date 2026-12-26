import type { CardType, MasteryTier } from '@wordado/core'
import { Quote, Search, SlidersHorizontal, TriangleAlert, X } from 'lucide-react'
import { useEffect, useRef, type ReactElement, type ReactNode, type RefObject } from 'react'
import { usePopover } from '../app/usePopover'
import { useT, type MessageKey } from '../i18n/i18n'
import type { CardGrouping, CardOptions, CardSort, DeckFilter, TopicFilter } from './cardList'

export const STAGES: readonly MasteryTier[] = ['new', 'learning', 'young', 'mature']
const TYPES = ['all', 'phrase', 'error'] as const
const SORTS = ['due', 'newest', 'az', 'stage'] as const

export interface LibraryFilters {
  readonly type: 'all' | CardType
  readonly stage: 'all' | MasteryTier
  readonly topic: TopicFilter
  readonly deck: DeckFilter
}

export const NO_FILTERS: LibraryFilters = { type: 'all', stage: 'all', topic: 'all', deck: 'all' }

const FILTER_KEYS = ['type', 'stage', 'deck', 'topic'] as const

/** How many of the four filters are set. */
export const activeFilterCount = (f: LibraryFilters): number => FILTER_KEYS.filter((key) => f[key] !== 'all').length

/** A stage as a ring filled one quarter (new) to four quarters (mature), in the stage's own colour. */
export function StageRing({ tier }: { readonly tier: MasteryTier }) {
  const index = STAGES.indexOf(tier) + 1
  // 2πr of r = 7 is about 44.
  return (
    <svg aria-hidden="true" className="stage-ring" width="20" height="20" viewBox="0 0 20 20" fill="none" strokeWidth="3" style={{ color: `var(--tier-${index})` }}>
      <circle className="mark-track" cx="10" cy="10" r="7" />
      <circle cx="10" cy="10" r="7" stroke="currentColor" strokeLinecap="round" strokeDasharray={`${(index / 4) * 43.98} 43.98`} transform="rotate(-90 10 10)" />
    </svg>
  )
}

export interface CardSearchRowProps {
  readonly query: string
  onQuery(value: string): void
  readonly filters: LibraryFilters
  onFilters(next: LibraryFilters): void
  readonly sort: CardSort
  onSort(value: CardSort): void
  readonly grouping: CardGrouping
  onGrouping(value: CardGrouping): void
  readonly options: CardOptions
  readonly counts: {
    readonly total: number
    readonly phrases: number
    readonly mistakes: number
    readonly stages: Readonly<Record<MasteryTier, number>>
  }
  readonly searchRef: RefObject<HTMLInputElement | null>
  /** The Add menu, placed beside the field. */
  readonly children?: ReactNode
}

const topicValue = (f: TopicFilter): string => (typeof f === 'string' ? f : `t:${f.key}`)
const deckValue = (f: DeckFilter): string => (typeof f === 'string' ? f : `d:${f.deck}`)

/** The search field with its Filters button, and the one popover of choices that button opens. */
export function CardSearchRow(props: CardSearchRowProps): ReactElement {
  const { t } = useT()
  const { open, root, trigger, onKeyDown, triggerProps, panelId } = usePopover()
  const { filters, options, counts, searchRef, children } = props
  const on = activeFilterCount(filters)
  const set = (patch: Partial<LibraryFilters>) => props.onFilters({ ...filters, ...patch })
  const showType = counts.phrases > 0 && counts.mistakes > 0
  return (
    <div className="cards-tools">
      <div className="cards-search" ref={root} onKeyDown={onKeyDown}>
        <form role="search" className="search-field" onSubmit={(e) => e.preventDefault()}>
          <Search aria-hidden="true" size={20} />
          <label className="visually-hidden" htmlFor="cards-search">
            {t('cards.search.label')}
          </label>
          <input ref={searchRef} id="cards-search" type="search" value={props.query} placeholder={t('cards.search.placeholder')} autoComplete="off" onChange={(e) => props.onQuery(e.target.value)} />
          <button ref={trigger} type="button" className="cards-filter-button" aria-label={on > 0 ? t('cards.filtersOn', { count: on }) : t('cards.filters')} {...triggerProps}>
            <SlidersHorizontal aria-hidden="true" size={20} />
            {on > 0 && <span className="cards-filter-dot" aria-hidden="true" />}
          </button>
        </form>
        {open && (
          <div className="popover-panel menu-panel cards-filter-panel" id={panelId} role="group" aria-label={t('cards.filters')}>
            {showType && (
              <fieldset className="choices segmented-field">
                <legend>{t('cards.filter.type')}</legend>
                <div className="segmented">
                  {TYPES.map((value) => (
                    <label key={value}>
                      <input type="radio" name="cards-type" value={value} checked={filters.type === value} onChange={() => set({ type: value })} />
                      {value === 'phrase' && <Quote aria-hidden="true" size={16} />}
                      {value === 'error' && <TriangleAlert className="menu-icon-mistake" aria-hidden="true" size={16} />}
                      <span>
                        {t(`cards.types.${value}` as MessageKey)} {value === 'all' ? counts.total : value === 'phrase' ? counts.phrases : counts.mistakes}
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
            <fieldset className="choices cards-filter-list cards-filter-stage">
              <legend>{t('cards.filter.stage')}</legend>
              <label>
                <input type="radio" name="cards-stage" value="all" checked={filters.stage === 'all'} onChange={() => set({ stage: 'all' })} />
                <span>{t('cards.filter.allStages')}</span>
              </label>
              {STAGES.map((tier) => (
                <label key={tier}>
                  <input type="radio" name="cards-stage" value={tier} checked={filters.stage === tier} onChange={() => set({ stage: tier })} />
                  <StageRing tier={tier} />
                  <span>{t(`tier.${tier}` as MessageKey)}</span>
                  <span className="cards-filter-count">{counts.stages[tier]}</span>
                </label>
              ))}
            </fieldset>
            {options.decks.length > 0 && (
              <fieldset className="choices cards-filter-list">
                <legend>{t('cards.filter.deck')}</legend>
                <label>
                  <input type="radio" name="cards-deck" value="all" checked={filters.deck === 'all'} onChange={() => set({ deck: 'all' })} />
                  <span>{t('cards.filter.allDecks')}</span>
                </label>
                {options.decks.map((option) => (
                  <label key={option.deck}>
                    <input type="radio" name="cards-deck" value={`d:${option.deck}`} checked={deckValue(filters.deck) === `d:${option.deck}`} onChange={() => set({ deck: { deck: option.deck } })} />
                    <span>{t('cards.filter.option', { label: option.deck, count: option.count })}</span>
                  </label>
                ))}
                {options.ownCards > 0 && (
                  <label>
                    <input type="radio" name="cards-deck" value="none" checked={filters.deck === 'none'} onChange={() => set({ deck: 'none' })} />
                    <span>{t('cards.ownCards')}</span>
                    <span className="cards-filter-count">{options.ownCards}</span>
                  </label>
                )}
              </fieldset>
            )}
            {options.topics.length > 0 && (
              <fieldset className="choices cards-filter-list">
                <legend>{t('cards.filter.topic')}</legend>
                <label>
                  <input type="radio" name="cards-topic" value="all" checked={filters.topic === 'all'} onChange={() => set({ topic: 'all' })} />
                  <span>{t('cards.filter.allTopics')}</span>
                </label>
                {options.topics.map((option) => (
                  <label key={option.key}>
                    <input type="radio" name="cards-topic" value={`t:${option.key}`} checked={topicValue(filters.topic) === `t:${option.key}`} onChange={() => set({ topic: { key: option.key } })} />
                    <span>{t('cards.filter.option', { label: option.label, count: option.count })}</span>
                  </label>
                ))}
                {options.untopiced > 0 && (
                  <label>
                    <input type="radio" name="cards-topic" value="none" checked={filters.topic === 'none'} onChange={() => set({ topic: 'none' })} />
                    <span>{t('cards.filter.noTopic')}</span>
                    <span className="cards-filter-count">{options.untopiced}</span>
                  </label>
                )}
              </fieldset>
            )}
            <fieldset className="choices cards-filter-list cards-filter-sort">
              <legend>{t('cards.sort.label')}</legend>
              {SORTS.map((value) => (
                <label key={value}>
                  <input type="radio" name="cards-sort" value={value} checked={props.sort === value} onChange={() => props.onSort(value)} />
                  <span>{t(`cards.sort.${value}` as MessageKey)}</span>
                </label>
              ))}
            </fieldset>
            {options.topics.length > 0 && (
              <fieldset className="choices segmented-field">
                <legend>{t('cards.group.label')}</legend>
                <div className="segmented">
                  {(['deck', 'topic'] as const).map((value) => (
                    <label key={value}>
                      <input type="radio" name="cards-group" value={value} checked={props.grouping === value} onChange={() => props.onGrouping(value)} />
                      <span>{t(`cards.sort.${value}` as MessageKey)}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
          </div>
        )}
      </div>
      {children}
    </div>
  )
}

export interface ActiveFiltersProps {
  readonly filters: LibraryFilters
  labels(key: keyof LibraryFilters): string
  onRemove(key: keyof LibraryFilters): void
  onClear(): void
}

/** One removable chip per set filter, and a Clear link. */
export function ActiveFilters(props: ActiveFiltersProps): ReactElement | null {
  const { t } = useT()
  const root = useRef<HTMLDivElement>(null)
  // Where focus goes once the removed chip is gone: the chip that took its place, else the one before.
  const pending = useRef<number | null>(null)
  const count = activeFilterCount(props.filters)
  useEffect(() => {
    const index = pending.current
    if (index === null) return
    pending.current = null
    const chips = root.current?.querySelectorAll<HTMLElement>('[data-chip]')
    const target = chips && chips.length > 0 ? chips[Math.min(index, chips.length - 1)] : document.getElementById('cards-search')
    target?.focus()
  }, [props.filters])
  if (count === 0) return null
  const keys = FILTER_KEYS.filter((key) => props.filters[key] !== 'all')
  return (
    <div className="cards-active" role="group" aria-label={t('cards.activeFilters')} ref={root}>
      {keys.map((key, index) => {
        const label = props.labels(key)
        return (
          <button
            key={key}
            type="button"
            className="cards-chip"
            data-chip={key}
            aria-label={t('cards.removeFilter', { label })}
            onClick={() => {
              pending.current = index
              props.onRemove(key)
            }}
          >
            {label}
            <X aria-hidden="true" size={16} />
          </button>
        )
      })}
      <button
        type="button"
        className="link-button cards-clear"
        aria-label={t('cards.clearFilters')}
        onClick={() => {
          props.onClear()
          document.getElementById('cards-search')?.focus()
        }}
      >
        {t('cards.clear')}
      </button>
    </div>
  )
}
