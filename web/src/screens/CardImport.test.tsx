import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { MAX_PERSONAL_CARDS, type WordId } from '@wordado/core'
import type { ImportOutcome } from '@wordado/client-data'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderWith, setup } from '../test/fixtures'
import { CardImport } from './CardImport'

afterEach(cleanup)

const id = (n: number): string => `aaaaaaaa-0000-4000-8000-${String(n).padStart(12, '0')}`
const deckPhrase = (n: number, text: string, extra: Record<string, unknown> = {}) => phrase(n, text, { source: 'deck:x', ...extra })
const phrase = (n: number, text: string, extra: Record<string, unknown> = {}) => ({ id: id(n), type: 'phrase', text, meaning: `meaning of ${text}`, revision: 1, ...extra })
const fileOf = (cards: unknown[], over: Record<string, unknown> = {}): string => JSON.stringify({ format: 'wordado-cards-1', target: 'en', l1: 'bg', cards, ...over })

/** A learner on the sample's Bulgarian course; importing needs no grant. */
async function learner() {
  return setup()
}

const pick = async (content: string, name = 'cards.json') => {
  const file = new File([content], name, { type: 'application/json' })
  const input = document.querySelector<HTMLInputElement>('input[type="file"]')!
  await act(async () => {
    fireEvent.change(input, { target: { files: [file] } })
  })
}

const drop = async (files: File[], types = ['Files']) => {
  const area = document.querySelector<HTMLElement>('.card-drop')!
  await act(async () => {
    fireEvent.dragEnter(area, { dataTransfer: { files, types } })
    fireEvent.dragOver(area, { dataTransfer: { files, types } })
    fireEvent.drop(area, { dataTransfer: { files, types } })
  })
}

/** The group section whose toggle names `name` (a deck id, a topic, or 'Own cards'). */
const group = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name}`) }).closest('section.import-group')! as HTMLElement
/** The summary item for a status, spaces normalised. */
const summary = (status: string) => document.querySelector(`.import-summary li[data-status="${status}"]`)!.textContent!.replace(/\s+/g, ' ').trim()
const jsonFile = (content: string, name = 'cards.json') => new File([content], name, { type: 'application/json' })

describe('CardImport', () => {
  it('offers the file input to a learner without the capability', async () => {
    const ctx = await learner()
    renderWith(<CardImport onDone={() => {}} onCancel={() => {}} />, ctx)
    expect(ctx.client.canUse('capture.import')).toBe(false)
    expect(screen.getByRole('button', { name: 'Choose a file' })).toBeTruthy()
    expect(screen.getByText('Drop a deck file here')).toBeTruthy()
    expect(screen.queryByText(/Plus/)).toBeNull()
  })

  it('offers a file input, and Cancel calls onCancel', async () => {
    const onCancel = vi.fn()
    renderWith(<CardImport onDone={() => {}} onCancel={onCancel} />, await learner())
    expect(screen.getByRole('button', { name: 'Choose a file' })).toBeTruthy()
    expect(screen.getByText('Drop a deck file here')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onCancel).toHaveBeenCalledOnce()
  })

  it.each([
    ['an unknown format', fileOf([phrase(1, 'x')], { format: 'other' }), 'This is not a Wordado cards file.'],
    ['a wrong target', fileOf([phrase(1, 'x')], { target: 'de' }), 'This file is for a different language than your course.'],
    ['no cards', fileOf([]), 'This file has no cards.'],
    ['text that is not JSON', 'not json at all', 'This file is not a JSON file.'],
  ])('refuses %s', async (_name, content, message) => {
    renderWith(<CardImport onDone={() => {}} onCancel={() => {}} />, await learner())
    await pick(content)
    expect(screen.getByRole('alert').textContent).toBe(message)
    expect(screen.getByText(/Expected a Wordado cards file.*500 cards, 1 MB/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: /^(Add|Update) / })).toBeNull()
  })

  it('refuses a file over the size limit', async () => {
    renderWith(<CardImport onDone={() => {}} onCancel={() => {}} />, await learner())
    const file = new File([fileOf([phrase(1, 'x')])], 'big.json')
    Object.defineProperty(file, 'size', { value: 2_000_000 })
    await act(async () => {
      fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [file] } })
    })
    expect(screen.getByRole('alert').textContent).toBe('This file is too large.')
    expect(screen.getByText(/500 cards, 1 MB/)).toBeTruthy()
  })

  it('names an invalid card with its reason and still previews the rest', async () => {
    renderWith(<CardImport onDone={() => {}} onCancel={() => {}} />, await learner())
    await pick(fileOf([phrase(1, 'break the ice'), { id: id(2), type: 'phrase', text: '', meaning: 'm', revision: 1 }]))
    expect(screen.queryByRole('heading', { name: 'Skipped' })).toBeNull()
    expect(document.querySelector('.import-detail')!.textContent).toContain('Card 2: ')
    expect(summary('skipped')).toBe('1 skipped')
    expect(within(group('1 card')).getByText('break the ice')).toBeTruthy()
  })

  it('renders new, course-match and likely-duplicate groups, and the unchanged and updated ones on re-import', async () => {
    const ctx = await learner()
    const first = await ctx.client.addCard({ type: 'phrase', text: 'on the other hand', meaning: 'm' }, 'manual', ctx.client.l1)
    const second = await ctx.client.addCard({ type: 'phrase', text: 'as a matter of fact', meaning: 'm' }, 'manual', ctx.client.l1)
    renderWith(<CardImport onDone={() => {}} onCancel={() => {}} />, ctx)
    await pick(
      fileOf([
        deckPhrase(1, 'break the ice'),
        deckPhrase(2, 'teacher'),
        deckPhrase(3, 'On the other hand'),
        { ...deckPhrase(4, 'as a matter of fact'), id: second.slice(2), revision: 1 },
        { ...deckPhrase(5, 'to be fair'), id: first.slice(2), revision: 2 },
      ]),
    )
    const rows = within(group('5 cards'))
    const pill = (text: string) => rows.getByText(text).closest('li')!
    expect(pill('break the ice').querySelector('.import-status[data-status="new"]')!.textContent).toBe('New')
    expect(within(pill('teacher')).getByText('Already in your course')).toBeTruthy()
    expect(within(pill('On the other hand')).getByText('Already in your cards')).toBeTruthy()
    expect(within(pill('as a matter of fact')).getByText('Unchanged')).toBeTruthy()
    expect(pill('to be fair').querySelector('.import-status[data-status="updated"]')!.textContent).toBe('Updated')
    expect(summary('added')).toBe('2 added')
    expect(summary('updated')).toBe('1 updated')
    expect(summary('skipped')).toBe('1 skipped')
    expect(document.querySelector('.import-detail')!.textContent).toContain('1 unchanged')
  })

  it('the summary shows all three counts, zeros too', async () => {
    renderWith(<CardImport onDone={() => {}} onCancel={() => {}} />, await learner())
    await pick(fileOf([phrase(1, 'break the ice')]))
    expect(summary('added')).toBe('1 added')
    expect(summary('updated')).toBe('0 updated')
    expect(summary('skipped')).toBe('0 skipped')
    expect(document.querySelector('.import-detail')).toBeNull()
  })

  it('each fold has an icon and a name', async () => {
    renderWith(<CardImport onDone={() => {}} onCancel={() => {}} />, await learner())
    await pick(fileOf([phrase(1, 'alpha one', { topic: 'Alpha' })]))
    const toggle = document.querySelector('.level-toggle')!
    expect(toggle.querySelector('.theme-icon')).toBeTruthy()
    expect(toggle.querySelector('.fold-name')!.textContent).toBe('Alpha')
  })

  it('a mistake row strikes what was said', async () => {
    renderWith(<CardImport onDone={() => {}} onCancel={() => {}} />, await learner())
    await pick(fileOf([{ id: id(1), type: 'error', answer: 'I went home', mistake: 'I goed home', prompt: 'I went home', revision: 1 }]))
    const li = document.querySelector('.import-words li')!
    expect(li.querySelector('.word-head')!.textContent).toBe('I went home')
    expect(li.querySelector('.translation s.card-mistake.is-wrong')!.textContent).toBe('I goed home')
  })

  it('shows a card deleted before in its own group with a restore choice that passes through', async () => {
    const ctx = await learner()
    const gone = `u:${id(7)}` as WordId
    const spy = vi.spyOn(ctx.client, 'importCards').mockResolvedValue({ added: 0, updated: 0, studyAgain: 0 })
    renderWith(<CardImport onDone={() => {}} onCancel={() => {}} deleted={new Map([[gone, 1]])} />, ctx)
    await pick(fileOf([phrase(7, 'once deleted')]))
    const section = group('1 card')
    fireEvent.click(within(section).getByRole('checkbox', { name: 'Restore it' }))
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Add 1 card' }))
    })
    expect(spy).toHaveBeenCalledOnce()
    expect(spy.mock.calls[0]![1].restore).toEqual(new Set([gone]))
  })

  it('finds the cards the learner deleted by itself, so a re-import offers to restore them instead of writing them back', async () => {
    const ctx = await learner()
    const gone = await ctx.client.addCard({ type: 'phrase', text: 'once deleted', meaning: 'm' }, 'manual', 'bg')
    await ctx.client.deleteCard(gone)
    const spy = vi.spyOn(ctx.client, 'importCards').mockResolvedValue({ added: 0, updated: 0, studyAgain: 0 })
    renderWith(<CardImport onDone={() => {}} onCancel={() => {}} />, ctx)
    await pick(fileOf([{ ...phrase(7, 'once deleted'), id: gone.slice(2) }]))
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Restore it' }))
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Add 1 card' }))
    })
    expect(spy.mock.calls[0]![0].rows.map((row) => row.status)).toEqual(['deleted'])
  })

  it('warns when the file is for another L1', async () => {
    renderWith(<CardImport onDone={() => {}} onCancel={() => {}} />, await learner())
    await pick(fileOf([phrase(1, 'break the ice')], { l1: 'de' }))
    expect(screen.getByText('This file is for German speakers, but your course is for Bulgarian speakers.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Add 1 card' })).toBeTruthy()
  })

  it('refuses an import over the limit with the numbers and disables apply', async () => {
    const ctx = await learner()
    const real = ctx.client.store.get()
    vi.spyOn(ctx.client.store, 'get').mockReturnValue({
      ...real,
      cards: new Map(Array.from({ length: MAX_PERSONAL_CARDS }, (_, i) => [`u:${id(1000 + i)}` as WordId, { content: { type: 'phrase', text: `held ${i}`, meaning: 'm' }, source: 'manual', l1: 'bg', revision: 1, editedFields: [] }])),
    } as never)
    renderWith(<CardImport onDone={() => {}} onCancel={() => {}} />, ctx)
    await pick(fileOf([phrase(1, 'break the ice')]))
    expect(screen.getByText(`This file has ${MAX_PERSONAL_CARDS + 1} cards, and the limit is ${MAX_PERSONAL_CARDS}.`)).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Add 1 card' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('applies once with the keep-both choice and calls onDone with the result', async () => {
    const ctx = await learner()
    await ctx.client.addCard({ type: 'phrase', text: 'on the other hand', meaning: 'm' }, 'manual', ctx.client.l1)
    const onDone = vi.fn()
    const spy = vi.spyOn(ctx.client, 'importCards')
    renderWith(<CardImport onDone={onDone} onCancel={() => {}} />, ctx)
    await pick(fileOf([deckPhrase(1, 'break the ice'), deckPhrase(3, 'On the other hand')]))
    expect(screen.getByRole('button', { name: 'Add 1 card' })).toBeTruthy()
    fireEvent.click(within(group('2 cards')).getByRole('checkbox', { name: 'Keep both' }))
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Add 2 cards' }))
    })
    await waitFor(() => expect(onDone).toHaveBeenCalledOnce())
    expect(onDone).toHaveBeenCalledWith({ added: 2, updated: 0, studyAgain: 0 })
    expect(screen.queryByText('Your cards are imported.')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Done' })).toBeNull()
    expect(spy).toHaveBeenCalledOnce()
    expect(spy.mock.calls[0]![1].keepBoth).toEqual(new Set([`u:${id(3)}`]))
    expect(spy.mock.calls[0]![1].cards.map((c) => c.id)).toEqual([id(1), id(3)])
    expect(ctx.client.snapshot.cards.size).toBe(3)
  })

  it('does not call onDone when the screen was left before the apply finished', async () => {
    const ctx = await learner()
    const onDone = vi.fn()
    let finish = () => {}
    vi.spyOn(ctx.client, 'importCards').mockReturnValue(new Promise<ImportOutcome>((resolve) => { finish = () => resolve({ added: 0, updated: 0, studyAgain: 0 }) }))
    const view = renderWith(<CardImport onDone={onDone} onCancel={() => {}} />, ctx)
    await pick(fileOf([phrase(1, 'break the ice')]))
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Add 1 card' }))
    })
    view.unmount()
    await act(async () => {
      finish()
    })
    expect(onDone).not.toHaveBeenCalled()
  })

  it('a failed apply keeps the preview with an alert and does not call onDone', async () => {
    const ctx = await learner()
    const onDone = vi.fn()
    vi.spyOn(ctx.client, 'importCards').mockRejectedValue(new Error('boom'))
    renderWith(<CardImport onDone={onDone} onCancel={() => {}} />, ctx)
    await pick(fileOf([phrase(1, 'break the ice')]))
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Add 1 card' }))
    })
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Your cards could not be added. Try again.'))
    expect(onDone).not.toHaveBeenCalled()
  })

  it('a dropped json file is read the same way as a chosen one', async () => {
    renderWith(<CardImport onDone={() => {}} onCancel={() => {}} />, await learner())
    await drop([jsonFile(fileOf([phrase(1, 'break the ice'), phrase(2, 'teacher')]))])
    expect(within(group('2 cards')).getByText('break the ice')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Add 2 cards' })).toBeTruthy()
  })

  it('dragging a file over the area shows it, and leaving clears it', async () => {
    renderWith(<CardImport onDone={() => {}} onCancel={() => {}} />, await learner())
    const area = document.querySelector<HTMLElement>('.card-drop')!
    expect(area.dataset.state).toBe('idle')
    fireEvent.dragEnter(area, { dataTransfer: { types: ['text/plain'] } })
    expect(area.dataset.state).toBe('idle')
    fireEvent.dragEnter(area, { dataTransfer: { types: ['Files'] } })
    expect(area.dataset.state).toBe('over')
    fireEvent.dragLeave(area, { relatedTarget: document.body })
    expect(area.dataset.state).toBe('idle')
  })

  it('refuses two dropped files, or one that is not json, and says what it expects', async () => {
    renderWith(<CardImport onDone={() => {}} onCancel={() => {}} />, await learner())
    await drop([jsonFile('{}', 'a.json'), jsonFile('{}', 'b.json')])
    expect(screen.getByRole('alert').textContent).toBe('Drop one .json file.')
    expect(screen.getByText(/500 cards, 1 MB/)).toBeTruthy()
    await drop([new File(['x'], 'cards.txt', { type: 'text/plain' })])
    expect(screen.getByRole('alert').textContent).toBe('Drop one .json file.')
    expect(document.querySelector<HTMLElement>('.card-drop')!.dataset.state).toBe('refused')
    await drop([new File([fileOf([phrase(1, 'x')])], 'CARDS.JSON')])
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('the Choose a file button opens the hidden input', async () => {
    renderWith(<CardImport onDone={() => {}} onCancel={() => {}} />, await learner())
    const click = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {})
    fireEvent.click(screen.getByRole('button', { name: 'Choose a file' }))
    expect(click).toHaveBeenCalledOnce()
    click.mockRestore()
  })

  it('groups toggle with aria-expanded and aria-controls, and a large file opens only its first group', async () => {
    renderWith(<CardImport onDone={() => {}} onCancel={() => {}} />, await learner())
    const small = [phrase(1, 'alpha one', { topic: 'Alpha' }), phrase(2, 'beta one', { topic: 'Beta' })]
    await pick(fileOf(small))
    const toggle = screen.getByRole('button', { name: /^Alpha/ })
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    expect(document.getElementById(toggle.getAttribute('aria-controls')!)).toBeTruthy()
    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(document.getElementById('import-rows-0')).toBeNull()
    cleanup()

    renderWith(<CardImport onDone={() => {}} onCancel={() => {}} />, await learner())
    const large = Array.from({ length: 51 }, (_, i) => phrase(100 + i, `word${i}`, { topic: i < 26 ? 'Alpha' : 'Beta' }))
    await pick(fileOf(large))
    expect(screen.getByRole('button', { name: /^Alpha/ }).getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByRole('button', { name: /^Beta/ }).getAttribute('aria-expanded')).toBe('false')
  })

  it('a re-import with only updates offers Update N cards, and one with nothing new says so', async () => {
    const ctx = await learner()
    const first = await ctx.client.addCard({ type: 'phrase', text: 'on the other hand', meaning: 'm' }, 'manual', ctx.client.l1)
    renderWith(<CardImport onDone={() => {}} onCancel={() => {}} />, ctx)
    await pick(fileOf([{ ...phrase(5, 'to be fair'), id: first.slice(2), revision: 2 }]))
    expect(screen.getByRole('button', { name: 'Update 1 card' })).toBeTruthy()
    cleanup()

    const again = await learner()
    const same = await again.client.addCard({ type: 'phrase', text: 'as a matter of fact', meaning: 'm' }, 'manual', again.client.l1)
    renderWith(<CardImport onDone={() => {}} onCancel={() => {}} />, again)
    await pick(fileOf([{ ...phrase(4, 'as a matter of fact'), id: same.slice(2), revision: 1 }]))
    expect(screen.getByText('Nothing in this file changes your cards.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /^(Add|Update) / })).toBeNull()
  })
})
