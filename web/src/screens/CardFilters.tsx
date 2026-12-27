import type { CardType, MasteryTier } from '@wordado/core'
import { Quote, Search, SlidersHorizontal, TriangleAlert, X } from 'lucide-react'
import { useEffect, useId, useRef, type ReactElement, type ReactNode, type RefObject } from 'react'
import { usePopover } from '../app/usePopover'
import { useT, type MessageKey } from '../i18n/i18n'
import type { CardGrouping, CardOptions, CardSort } from './cardList'

export const STAGES: readonly MasteryTier[] = ['new', 'learning', 'young', 'mature']
const TYPES = ['all', 'phrase', 'error'] as const
const SORTS = ['due', 'newest', 'az'] as const

export interface LibraryFilters {
  readonly type: 'all' | CardType
  readonly stage: 'all' | MasteryTier
}

export const NO_FILTERS: LibraryFilters = { type: 'all', stage: 'all' }

const FILTER_KEYS = ['type', 'stage'] as const

/** How many of the two filters are set. */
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

/** One labelled row of pressed-state chip buttons in the filters popover. */
function ChipRow(props: { readonly label: string; readonly children: ReactNode }): ReactElement {
  const id = useId()
  return (
    <div className="cards-filter-row" role="group" aria-labelledby={id}>
      <span id={id} className="cards-filter-label">
        {props.label}
      </span>
      <div className="cards-chips">{props.children}</div>
    </div>
  )
}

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
              <ChipRow label={t('cards.filter.show')}>
                {TYPES.map((value) => (
                  <button key={value} type="button" aria-pressed={filters.type === value} onClick={() => set({ type: value })}>
                    {value === 'phrase' && <Quote aria-hidden="true" size={16} />}
                    {value === 'error' && <TriangleAlert className="menu-icon-mistake" aria-hidden="true" size={16} />}
                    <span>
                      {t(`cards.types.${value}` as MessageKey)} {value === 'all' ? counts.total : value === 'phrase' ? counts.phrases : counts.mistakes}
                    </span>
                  </button>
                ))}
              </ChipRow>
            )}
            <ChipRow label={t('cards.filter.stage')}>
              {STAGES.map((tier) => (
                <button key={tier} type="button" aria-pressed={filters.stage === tier} onClick={() => set({ stage: filters.stage === tier ? 'all' : tier })}>
                  <StageRing tier={tier} />
                  <span>{t(`tier.${tier}` as MessageKey)}</span>
                  <span className="cards-filter-count">{counts.stages[tier]}</span>
                </button>
              ))}
            </ChipRow>
            {options.topics.length > 0 && (
              <ChipRow label={t('cards.group.label')}>
                {(['deck', 'topic'] as const).map((value) => (
                  <button key={value} type="button" aria-pressed={props.grouping === value} onClick={() => props.onGrouping(value)}>
                    {t(`cards.group.${value}` as MessageKey)}
                  </button>
                ))}
              </ChipRow>
            )}
            <ChipRow label={t('cards.sort.label')}>
              {SORTS.map((value) => (
                <button key={value} type="button" aria-pressed={props.sort === value} onClick={() => props.onSort(value)}>
                  {t(`cards.sort.${value}` as MessageKey)}
                </button>
              ))}
            </ChipRow>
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
