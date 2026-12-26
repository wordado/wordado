import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import { useRef, useState } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { renderWith, setup } from '../test/fixtures'
import type { CardGrouping, CardOptions, CardSort } from './cardList'
import { ActiveFilters, activeFilterCount, CardSearchRow, NO_FILTERS, type LibraryFilters } from './CardFilters'

afterEach(cleanup)

const FULL: CardOptions = {
  topics: [{ key: 'travel', label: 'Travel', count: 3 }],
  decks: [{ deck: 'Starter', count: 4 }],
  untopiced: 2,
  ownCards: 5,
}
const EMPTY: CardOptions = { topics: [], decks: [], untopiced: 0, ownCards: 0 }
const COUNTS = { total: 12, phrases: 8, mistakes: 4, stages: { new: 5, learning: 3, young: 2, mature: 2 } }

function Harness(props: { options?: CardOptions; counts?: typeof COUNTS; initial?: LibraryFilters }) {
  const [query, setQuery] = useState('abc')
  const [filters, setFilters] = useState<LibraryFilters>(props.initial ?? NO_FILTERS)
  const [sort, setSort] = useState<CardSort>('due')
  const [grouping, setGrouping] = useState<CardGrouping>('deck')
  const ref = useRef<HTMLInputElement>(null)
  return (
    <>
      <CardSearchRow query={query} onQuery={setQuery} filters={filters} onFilters={setFilters} sort={sort} onSort={setSort} grouping={grouping} onGrouping={setGrouping} options={props.options ?? FULL} counts={props.counts ?? COUNTS} searchRef={ref} />
      <ActiveFilters
        filters={filters}
        labels={(key) => key}
        onRemove={(key) => setFilters({ ...filters, [key]: 'all' })}
        onClear={() => {
          setFilters(NO_FILTERS)
          setQuery('')
        }}
      />
      <output data-testid="state">{JSON.stringify({ filters, sort, grouping, query })}</output>
    </>
  )
}
const state = () => JSON.parse(screen.getByTestId('state').textContent!)
const mount = async (props: Parameters<typeof Harness>[0] = {}) => {
  const ctx = await setup()
  renderWith(<Harness {...props} />, ctx)
}
const button = () => screen.getByRole('button', { name: /^Filters/ })

describe('CardSearchRow', () => {
  it('the filter icon opens one popover and Escape returns focus to it', async () => {
    await mount()
    expect(screen.queryByRole('group', { name: 'Filters' })).toBeNull()
    fireEvent.click(button())
    expect(screen.getAllByRole('group', { name: 'Filters' })).toHaveLength(1)
    fireEvent.keyDown(screen.getByRole('radio', { name: /Newest/ }), { key: 'Escape' })
    expect(screen.queryByRole('group', { name: 'Filters' })).toBeNull()
    expect(document.activeElement).toBe(button())
  })

  it('the type choice shows only when phrases and mistakes both exist', async () => {
    await mount()
    fireEvent.click(button())
    expect(screen.getByRole('radio', { name: /Mistakes 4/ })).toBeTruthy()
    cleanup()
    await mount({ counts: { ...COUNTS, mistakes: 0 } })
    fireEvent.click(button())
    expect(screen.queryByRole('radio', { name: /Mistakes/ })).toBeNull()
  })

  it('deck and topic sections show only when present, with counts and Own cards / No topic', async () => {
    await mount()
    fireEvent.click(button())
    expect(screen.getByRole('radio', { name: 'Starter (4)' })).toBeTruthy()
    expect(screen.getByRole('radio', { name: /Own cards/ })).toBeTruthy()
    expect(screen.getByRole('radio', { name: 'Travel (3)' })).toBeTruthy()
    expect(screen.getByRole('radio', { name: /No topic/ })).toBeTruthy()
    expect(screen.getByRole('radio', { name: /By topic/ })).toBeTruthy()
    cleanup()
    await mount({ options: EMPTY })
    fireEvent.click(button())
    expect(screen.queryByRole('group', { name: 'Deck' })).toBeNull()
    expect(screen.queryByRole('group', { name: 'Topic' })).toBeNull()
    expect(screen.queryByRole('group', { name: 'Group' })).toBeNull()
    expect(screen.getByRole('group', { name: 'Stage' })).toBeTruthy()
  })

  it('a choice applies at once and the popover stays open', async () => {
    await mount()
    fireEvent.click(button())
    fireEvent.click(screen.getByRole('radio', { name: /Mistakes/ }))
    fireEvent.click(screen.getByRole('radio', { name: /Young/ }))
    fireEvent.click(screen.getByRole('radio', { name: 'Starter (4)' }))
    fireEvent.click(screen.getByRole('radio', { name: 'Travel (3)' }))
    fireEvent.click(screen.getByRole('radio', { name: /A–Z/ }))
    fireEvent.click(screen.getByRole('radio', { name: /By topic/ }))
    expect(state()).toMatchObject({ filters: { type: 'error', stage: 'young', deck: { deck: 'Starter' }, topic: { key: 'travel' } }, sort: 'az', grouping: 'topic' })
    expect(screen.getByRole('group', { name: 'Filters' })).toBeTruthy()
  })

  it('the icon says how many filters are on', async () => {
    await mount({ initial: { ...NO_FILTERS, type: 'error', stage: 'new' } })
    expect(screen.getByRole('button', { name: 'Filters, 2 on' })).toBeTruthy()
    expect(activeFilterCount(NO_FILTERS)).toBe(0)
  })
})

describe('ActiveFilters', () => {
  const two: LibraryFilters = { ...NO_FILTERS, type: 'error', stage: 'new', deck: 'none' }

  it('a chip removes its filter and focus moves to the next chip, else the search', async () => {
    await mount({ initial: two })
    const chips = within(screen.getByRole('group', { name: 'Active filters' }))
    fireEvent.click(chips.getByRole('button', { name: 'Remove filter: stage' }))
    expect(state().filters.stage).toBe('all')
    expect((document.activeElement as HTMLElement).dataset.chip).toBe('deck')
    fireEvent.click(chips.getByRole('button', { name: 'Remove filter: deck' }))
    expect((document.activeElement as HTMLElement).dataset.chip).toBe('type')
    fireEvent.click(chips.getByRole('button', { name: 'Remove filter: type' }))
    expect(screen.queryByRole('group', { name: 'Active filters' })).toBeNull()
    expect(document.activeElement).toBe(document.getElementById('cards-search'))
  })

  it('Clear resets the filters and the search and focuses the search', async () => {
    await mount({ initial: two })
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
    expect(state()).toMatchObject({ filters: NO_FILTERS, query: '' })
    expect(document.activeElement).toBe(document.getElementById('cards-search'))
  })

  it('a press outside closes the popover without moving focus', async () => {
    await mount()
    fireEvent.click(button())
    const input = document.getElementById('cards-search')!
    input.focus()
    fireEvent.pointerDown(document.body)
    expect(screen.queryByRole('group', { name: 'Filters' })).toBeNull()
    expect(document.activeElement).toBe(input)
  })
})
