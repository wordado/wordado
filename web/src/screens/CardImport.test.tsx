import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { MAX_PERSONAL_CARDS, type WordId } from '@wordado/core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderWith, setup } from '../test/fixtures'
import { CardImport } from './CardImport'

afterEach(cleanup)

const id = (n: number): string => `aaaaaaaa-0000-4000-8000-${String(n).padStart(12, '0')}`
const phrase = (n: number, text: string, extra: Record<string, unknown> = {}) => ({ id: id(n), type: 'phrase', text, meaning: `meaning of ${text}`, revision: 1, ...extra })
const fileOf = (cards: unknown[], over: Record<string, unknown> = {}): string => JSON.stringify({ format: 'wordado-cards-1', target: 'en', l1: 'bg', cards, ...over })

/** A learner who may import (`plus`), on the sample's Bulgarian course. */
async function plus(options: { allowed?: boolean } = {}) {
  const ctx = await setup()
  vi.spyOn(ctx.client, 'canUse').mockImplementation((capability) => capability !== 'capture.import' || options.allowed !== false)
  return ctx
}

const pick = async (content: string, name = 'cards.json') => {
  const file = new File([content], name, { type: 'application/json' })
  const input = document.querySelector<HTMLInputElement>('input[type="file"]')!
  await act(async () => {
    fireEvent.change(input, { target: { files: [file] } })
  })
}

const group = (name: string) => screen.getByRole('heading', { name: new RegExp(`^${name}`) }).closest('section')!

describe('CardImport', () => {
  it('without the capability shows the plus note and no file input', async () => {
    renderWith(<CardImport onDone={() => {}} onCancel={() => {}} />, await plus({ allowed: false }))
    expect(screen.getByText('Importing cards is part of Wordado Plus.')).toBeTruthy()
    expect(document.querySelector('input[type="file"]')).toBeNull()
  })

  it('offers a file input with the capability, and Cancel calls onCancel', async () => {
    const onCancel = vi.fn()
    renderWith(<CardImport onDone={() => {}} onCancel={onCancel} />, await plus())
    expect(screen.getByLabelText('Choose a file')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel import' }))
    expect(onCancel).toHaveBeenCalledOnce()
  })

  it.each([
    ['an unknown format', fileOf([phrase(1, 'x')], { format: 'other' }), 'This is not a Wordado cards file.'],
    ['a wrong target', fileOf([phrase(1, 'x')], { target: 'de' }), 'This file is for a different language than your course.'],
    ['no cards', fileOf([]), 'This file has no cards.'],
    ['text that is not JSON', 'not json at all', 'This file could not be read.'],
  ])('refuses %s', async (_name, content, message) => {
    renderWith(<CardImport onDone={() => {}} onCancel={() => {}} />, await plus())
    await pick(content)
    expect(screen.getByText(message)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Apply these changes' })).toBeNull()
  })

  it('refuses a file over the size limit', async () => {
    renderWith(<CardImport onDone={() => {}} onCancel={() => {}} />, await plus())
    const file = new File([fileOf([phrase(1, 'x')])], 'big.json')
    Object.defineProperty(file, 'size', { value: 2_000_000 })
    await act(async () => {
      fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [file] } })
    })
    expect(screen.getByText('This file is too large.')).toBeTruthy()
  })

  it('names an invalid card with its reason and still previews the rest', async () => {
    renderWith(<CardImport onDone={() => {}} onCancel={() => {}} />, await plus())
    await pick(fileOf([phrase(1, 'break the ice'), { id: id(2), type: 'phrase', text: '', meaning: 'm', revision: 1 }]))
    const invalid = group('Skipped')
    expect(within(invalid).getByText(/^Card 2: /)).toBeTruthy()
    expect(within(group('New')).getByText('break the ice')).toBeTruthy()
  })

  it('renders new, course-match and likely-duplicate groups, and the unchanged and updated ones on re-import', async () => {
    const ctx = await plus()
    const first = await ctx.client.addCard({ type: 'phrase', text: 'on the other hand', meaning: 'm' }, 'manual', ctx.client.l1)
    const second = await ctx.client.addCard({ type: 'phrase', text: 'as a matter of fact', meaning: 'm' }, 'manual', ctx.client.l1)
    renderWith(<CardImport onDone={() => {}} onCancel={() => {}} />, ctx)
    await pick(
      fileOf([
        phrase(1, 'break the ice'),
        phrase(2, 'teacher'),
        phrase(3, 'On the other hand'),
        { ...phrase(4, 'as a matter of fact'), id: second.slice(2), revision: 1 },
        { ...phrase(5, 'to be fair'), id: first.slice(2), revision: 2 },
      ]),
    )
    expect(within(group('New')).getByText('break the ice')).toBeTruthy()
    expect(within(group('Already in your course')).getByText('teacher')).toBeTruthy()
    expect(within(group('Already in your cards')).getByText('On the other hand')).toBeTruthy()
    expect(within(group('Unchanged')).getByText('as a matter of fact')).toBeTruthy()
    expect(within(group('Updated')).getByText('to be fair')).toBeTruthy()
  })

  it('shows a card deleted before in its own group with a restore choice that passes through', async () => {
    const ctx = await plus()
    const gone = `u:${id(7)}` as WordId
    const spy = vi.spyOn(ctx.client, 'importCards').mockResolvedValue()
    renderWith(<CardImport onDone={() => {}} onCancel={() => {}} deleted={new Map([[gone, 1]])} />, ctx)
    await pick(fileOf([phrase(7, 'once deleted')]))
    const section = group('Deleted before')
    fireEvent.click(within(section).getByRole('checkbox', { name: 'Restore it' }))
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Apply these changes' }))
    })
    expect(spy).toHaveBeenCalledOnce()
    expect(spy.mock.calls[0]![1].restore).toEqual(new Set([gone]))
  })

  it('finds the cards the learner deleted by itself, so a re-import offers to restore them instead of writing them back', async () => {
    const ctx = await plus()
    const gone = await ctx.client.addCard({ type: 'phrase', text: 'once deleted', meaning: 'm' }, 'manual', 'bg')
    await ctx.client.deleteCard(gone)
    const spy = vi.spyOn(ctx.client, 'importCards').mockResolvedValue()
    renderWith(<CardImport onDone={() => {}} onCancel={() => {}} />, ctx)
    await pick(fileOf([{ ...phrase(7, 'once deleted'), id: gone.slice(2) }]))
    await act(async () => {
      fireEvent.click(await screen.findByRole('button', { name: 'Apply these changes' }))
    })
    expect(spy.mock.calls[0]![0].rows.map((row) => row.status)).toEqual(['deleted'])
  })

  it('warns when the file is for another L1', async () => {
    renderWith(<CardImport onDone={() => {}} onCancel={() => {}} />, await plus())
    await pick(fileOf([phrase(1, 'break the ice')], { l1: 'de' }))
    expect(screen.getByText('This file is for German speakers, but your course is for Bulgarian speakers.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Apply these changes' })).toBeTruthy()
  })

  it('refuses an import over the limit with the numbers and disables apply', async () => {
    const ctx = await plus()
    const real = ctx.client.store.get()
    vi.spyOn(ctx.client.store, 'get').mockReturnValue({
      ...real,
      cards: new Map(Array.from({ length: MAX_PERSONAL_CARDS }, (_, i) => [`u:${id(1000 + i)}` as WordId, { content: { type: 'phrase', text: `held ${i}`, meaning: 'm' }, source: 'manual', l1: 'bg', revision: 1, editedFields: [] }])),
    } as never)
    renderWith(<CardImport onDone={() => {}} onCancel={() => {}} />, ctx)
    await pick(fileOf([phrase(1, 'break the ice')]))
    expect(screen.getByText(`This file has ${MAX_PERSONAL_CARDS + 1} cards, and the limit is ${MAX_PERSONAL_CARDS}.`)).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Apply these changes' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('applies once with the keep-both choice, shows that it is done, and Done calls onDone', async () => {
    const ctx = await plus()
    await ctx.client.addCard({ type: 'phrase', text: 'on the other hand', meaning: 'm' }, 'manual', ctx.client.l1)
    const onDone = vi.fn()
    const spy = vi.spyOn(ctx.client, 'importCards')
    renderWith(<CardImport onDone={onDone} onCancel={() => {}} />, ctx)
    await pick(fileOf([phrase(1, 'break the ice'), phrase(3, 'On the other hand')]))
    fireEvent.click(within(group('Already in your cards')).getByRole('checkbox', { name: 'Keep both' }))
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Apply these changes' }))
    })
    await waitFor(() => expect(screen.getByText('Your cards are imported.')).toBeTruthy())
    expect(spy).toHaveBeenCalledOnce()
    expect(spy.mock.calls[0]![1].keepBoth).toEqual(new Set([`u:${id(3)}`]))
    expect(spy.mock.calls[0]![1].cards.map((c) => c.id)).toEqual([id(1), id(3)])
    expect(ctx.client.snapshot.cards.size).toBe(3)
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    expect(onDone).toHaveBeenCalledOnce()
  })
})
