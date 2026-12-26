import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { I18nProvider } from '../i18n/i18n'
import { TierBar } from './TierBar'

afterEach(cleanup)

const tiers = { new: 3, learning: 0, young: 2, mature: 1 }

function bar(props: Partial<Parameters<typeof TierBar>[0]> = {}) {
  const { container } = render(
    <I18nProvider storage={null}>
      <TierBar tiers={tiers} {...props} />
    </I18nProvider>,
  )
  return container.querySelector('.tier-bar') as HTMLElement
}

describe('TierBar', () => {
  it('renders a segment per non-empty tier with its tip', () => {
    const el = bar()
    const spans = Array.from(el.querySelectorAll('span'))
    expect(spans.map((s) => s.className)).toEqual(['tier-new', 'tier-young', 'tier-mature'])
    expect(spans.map((s) => s.style.flexGrow)).toEqual(['3', '2', '1'])
    expect(spans.map((s) => s.getAttribute('data-tip'))).toEqual(['New: 3', 'Young: 2', 'Mature: 1'])
  })

  it('is empty when every tier is 0', () => {
    const el = bar({ tiers: { new: 0, learning: 0, young: 0, mature: 0 } })
    expect(el.children.length).toBe(0)
  })

  it('is named by its label unless hidden', () => {
    const named = bar({ label: 'My cards: 6' })
    expect(named.getAttribute('role')).toBe('img')
    expect(named.getAttribute('aria-label')).toBe('My cards: 6')
    cleanup()
    const hidden = bar({ hidden: true })
    expect(hidden.getAttribute('aria-hidden')).toBe('true')
    expect(hidden.hasAttribute('role')).toBe(false)
  })
})
