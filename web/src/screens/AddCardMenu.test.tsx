import { cleanup, fireEvent, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderWith, setup } from '../test/fixtures'
import { AddCardMenu } from './AddCardMenu'

afterEach(cleanup)

const mount = async () => {
  const ctx = await setup()
  const onAdd = vi.fn()
  const onImport = vi.fn()
  renderWith(<AddCardMenu onAdd={onAdd} onImport={onImport} />, ctx)
  return { onAdd, onImport }
}
const addButton = () => screen.getByRole('button', { name: 'Add' })

describe('AddCardMenu', () => {
  it('opens a menu of three items and closes on Escape, focus back on Add', async () => {
    await mount()
    expect(screen.queryByRole('button', { name: 'Write a phrase' })).toBeNull()
    fireEvent.click(addButton())
    expect(screen.getByRole('button', { name: 'Write a phrase' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Write a mistake' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Import a deck file' })).toBeTruthy()
    fireEvent.keyDown(screen.getByRole('button', { name: 'Write a phrase' }), { key: 'Escape' })
    expect(screen.queryByRole('button', { name: 'Write a phrase' })).toBeNull()
    expect(document.activeElement).toBe(addButton())
  })

  it('each item calls its action and closes the menu', async () => {
    const { onAdd, onImport } = await mount()
    fireEvent.click(addButton())
    fireEvent.click(screen.getByRole('button', { name: 'Write a phrase' }))
    expect(onAdd).toHaveBeenLastCalledWith('phrase')
    expect(screen.queryByRole('button', { name: 'Write a mistake' })).toBeNull()
    fireEvent.click(addButton())
    fireEvent.click(screen.getByRole('button', { name: 'Write a mistake' }))
    expect(onAdd).toHaveBeenLastCalledWith('error')
    fireEvent.click(addButton())
    fireEvent.click(screen.getByRole('button', { name: 'Import a deck file' }))
    expect(onImport).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('button', { name: 'Import a deck file' })).toBeNull()
  })

  it('the button is named Add with the text hidden', async () => {
    await mount()
    const button = addButton()
    expect(button.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(button)
    const panel = document.querySelector('.popover-panel')!
    expect(button.getAttribute('aria-expanded')).toBe('true')
    expect(button.getAttribute('aria-controls')).toBe(panel.id)
  })
})
