import type { Card } from '@wordado/core'
import { cleanup, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { renderWith, setup } from '../test/fixtures'
import { CardTile } from './CardTile'

afterEach(cleanup)

const card = (content: Card['content']): Card => ({ wordId: 'w1' as Card['wordId'], content, source: 'manual', l1: 'bg', revision: 1, editedFields: [] })
const phrase = card({ type: 'phrase', text: 'break the ice', meaning: 'start a conversation' })
const mistake = (extra: Partial<Extract<Card['content'], { type: 'error' }>> = {}) =>
  card({ type: 'error', prompt: 'He go to school.', answer: 'He goes to school.', mistake: 'He go', ...extra })

const show = async (ui: React.ReactElement) => {
  const ctx = await setup()
  const view = renderWith(<ul>{ui}</ul>, ctx)
  return view.container
}
const q = (c: HTMLElement, sel: string) => c.querySelector(sel) as HTMLElement

describe('CardTile', () => {
  it('phrase tile shows icon, meaning and stage bar', async () => {
    const c = await show(<CardTile card={phrase} tier="new" onEdit={() => undefined} onDelete={() => undefined} />)
    expect(q(c, '.theme-icon')).toBeTruthy()
    expect(q(c, '.theme-icon.is-amber')).toBeNull()
    expect(q(c, '.card-tile-sub').textContent).toBe('start a conversation')
    expect(q(c, '.stage-bar[data-stage="1"]')).toBeTruthy()
    expect(q(c, '.card-tile-meta').textContent).toContain('New')
  })

  it('mistake tile strikes the wrong text then the rule', async () => {
    const c = await show(<CardTile card={mistake({ rule: 'Third person -s' })} tier="young" onEdit={() => undefined} onDelete={() => undefined} />)
    expect(q(c, '.theme-icon.is-amber')).toBeTruthy()
    expect(q(c, '.card-tile-head').textContent).toBe('He goes to school.')
    expect(q(c, '.card-tile-sub s.card-mistake.is-wrong').textContent).toBe('He go')
    expect(q(c, '.card-tile-sub').textContent).toBe('incorrect:He go · Third person -s')
    expect(q(c, '.card-tile-meta').textContent).toContain('My mistake')
    expect(q(c, '.stage-bar[data-stage="3"]')).toBeTruthy()
  })

  it('mistake whose prompt is its mistake shows no prompt copy', async () => {
    const c = await show(<CardTile card={card({ type: 'error', prompt: 'I am agree', answer: 'I agree', mistake: 'I am agree' })} tier="new" onEdit={() => undefined} onDelete={() => undefined} />)
    expect(q(c, '.card-tile-sub').textContent).toBe('incorrect:I am agree')
    expect(q(c, '.card-tile-sub').querySelectorAll('s')).toHaveLength(1)
  })

  it('preview tile has no button and no menu', async () => {
    const c = await show(<CardTile card={phrase} tier="new" />)
    expect(c.querySelector('button')).toBeNull()
    expect(c.querySelector('.word-menu')).toBeNull()
    expect(q(c, 'li').getAttribute('aria-hidden')).toBe('true')
  })

  it('text is never markup', async () => {
    const c = await show(<CardTile card={card({ type: 'phrase', text: '<b>x</b>', meaning: 'm', topic: '<i>t</i>' })} tier="new" onEdit={() => undefined} onDelete={() => undefined} />)
    expect(screen.getByText('<b>x</b>')).toBeTruthy()
    expect(c.querySelector('b, .card-tile-meta > span:not(.stage-bar) i')).toBeNull()
    expect(q(c, '.card-tile-meta').textContent).toContain('<i>t</i>')
  })
})
