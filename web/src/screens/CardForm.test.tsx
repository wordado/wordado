import { act, cleanup, fireEvent, screen, within } from '@testing-library/react'
import { CARD_LIMITS, type WordId } from '@wordado/core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderWith, setup } from '../test/fixtures'
import { CardForm } from './CardForm'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

async function render(props: { readonly type?: 'phrase' | 'error'; readonly cardWordId?: WordId } = {}) {
  const ctx = await setup()
  const onDone = vi.fn()
  const onCancel = vi.fn()
  renderWith(<CardForm onDone={onDone} onCancel={onCancel} {...props} />, ctx)
  return { ...ctx, onDone, onCancel }
}

const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const save = () => act(async () => fireEvent.click(screen.getByRole('button', { name: 'Save card' })))
const cards = (client: { snapshot: { cards: ReadonlyMap<string, unknown> } }) => [...client.snapshot.cards.values()]

describe('CardForm: phrase', () => {
  it('asks for the phrase and its meaning, with errors that are announced and tied to the field', async () => {
    const { client, onDone } = await render()
    await save()
    const phrase = screen.getByLabelText('Phrase')
    expect(phrase.getAttribute('aria-invalid')).toBe('true')
    const alerts = screen.getAllByRole('alert').map((a) => a.textContent)
    expect(alerts).toEqual(['This is required.', 'This is required.'])
    expect(phrase.getAttribute('aria-describedby')).toBe(screen.getAllByRole('alert')[0]!.id)
    expect(screen.getByLabelText('Meaning').getAttribute('aria-invalid')).toBe('true')
    expect(screen.getByLabelText('Note').getAttribute('aria-invalid')).toBe('false')
    expect(cards(client)).toEqual([])
    expect(onDone).not.toHaveBeenCalled()
  })

  it('treats blanks as empty and enforces the limits of a card', async () => {
    const { client } = await render()
    type('Phrase', '   ')
    type('Meaning', 'm'.repeat(CARD_LIMITS.meaning + 1))
    type('Example sentence', 'e'.repeat(CARD_LIMITS.example + 1))
    type('Note', 'n'.repeat(CARD_LIMITS.note + 1))
    await save()
    expect(screen.getByLabelText('Phrase').getAttribute('aria-invalid')).toBe('true')
    expect(screen.getByLabelText('Meaning').getAttribute('aria-invalid')).toBe('true')
    expect(screen.getByLabelText('Example sentence').getAttribute('aria-invalid')).toBe('true')
    expect(screen.getByLabelText('Note').getAttribute('aria-invalid')).toBe('true')
    // The example and the note share a limit.
    expect(screen.getAllByText(`Too long: ${CARD_LIMITS.note} characters at most.`)).toHaveLength(2)
    expect(screen.getByText(`Too long: ${CARD_LIMITS.meaning} characters at most.`)).toBeTruthy()
    expect(cards(client)).toEqual([])
  })

  it('caps the words it goes with at five, each at its limit', async () => {
    const { client } = await render()
    type('Phrase', 'take for granted')
    type('Meaning', 'to not value')
    type('Words it goes with', 'a, b, c, d, e, f')
    await save()
    expect(screen.getByLabelText('Words it goes with').getAttribute('aria-invalid')).toBe('true')
    expect(cards(client)).toEqual([])
    type('Words it goes with', `a, ${'x'.repeat(CARD_LIMITS.collocation + 1)}`)
    await save()
    expect(screen.getByLabelText('Words it goes with').getAttribute('aria-invalid')).toBe('true')
    expect(cards(client)).toEqual([])
    type('Words it goes with', 'a, b, c, d, e')
    await save()
    expect(cards(client)).toHaveLength(1)
  })

  it('adds a manual card with what was typed, leaves the optional fields it was given nothing for out, and is done', async () => {
    const { client, onDone } = await render()
    const add = vi.spyOn(client, 'addCard')
    type('Phrase', '  take for granted ')
    type('Meaning', ' not to value ')
    type('Words it goes with', 'completely,  simply , ,')
    fireEvent.click(screen.getByRole('radio', { name: 'informal' }))
    expect(screen.getByRole('group', { name: 'Tone' })).toBeTruthy()
    await save()
    expect(add).toHaveBeenCalledTimes(1)
    expect(add).toHaveBeenCalledWith(
      { type: 'phrase', text: 'take for granted', meaning: 'not to value', collocations: ['completely', 'simply'], register: 'informal' },
      'manual',
      client.snapshot.l1,
    )
    expect(onDone).toHaveBeenCalledTimes(1)
    const [card] = [...client.snapshot.cards.values()]
    expect(card!.wordId.startsWith('u:')).toBe(true)
    expect(client.snapshot.states.size).toBe(0)
  })

  it('writes once when the button is pressed twice', async () => {
    const { client } = await render()
    const add = vi.spyOn(client, 'addCard')
    type('Phrase', 'take for granted')
    type('Meaning', 'not to value')
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save card' }))
      fireEvent.click(screen.getByRole('button', { name: 'Save card' }))
    })
    expect(add).toHaveBeenCalledTimes(1)
    expect(cards(client)).toHaveLength(1)
  })

  it('goes back without writing when cancelled', async () => {
    const { client, onCancel } = await render()
    type('Phrase', 'take for granted')
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onCancel).toHaveBeenCalledTimes(1)
    expect(cards(client)).toEqual([])
  })
})

describe('CardForm: error card', () => {
  it('asks for the prompt and the answer', async () => {
    const { client } = await render({ type: 'error' })
    await save()
    expect(screen.getByLabelText('What do you want to be asked?').getAttribute('aria-invalid')).toBe('true')
    expect(screen.getByLabelText('Correct answer').getAttribute('aria-invalid')).toBe('true')
    expect(screen.getAllByRole('alert')).toHaveLength(2)
    expect(screen.queryByLabelText('Phrase')).toBeNull()
    expect(cards(client)).toEqual([])
  })

  it('caps the other right answers at five, and adds the card', async () => {
    const { client, onDone } = await render({ type: 'error' })
    const add = vi.spyOn(client, 'addCard')
    type('What do you want to be asked?', 'I ___ a car.')
    type('Correct answer', 'have')
    type('Other answers that are right', '1, 2, 3, 4, 5, 6')
    await save()
    expect(screen.getByLabelText('Other answers that are right').getAttribute('aria-invalid')).toBe('true')
    expect(add).not.toHaveBeenCalled()
    type('Other answers that are right', "own, 've got")
    type('The mistake you make', 'I has a car.')
    type('The rule that fixes it', 'I takes have.')
    await save()
    expect(add).toHaveBeenCalledWith(
      { type: 'error', prompt: 'I ___ a car.', answer: 'have', alsoAccepted: ['own', "'ve got"], mistake: 'I has a car.', rule: 'I takes have.' },
      'manual',
      client.snapshot.l1,
    )
    expect(onDone).toHaveBeenCalledTimes(1)
  })
})

describe('CardForm: edit', () => {
  it('shows the card, and changes only what was changed', async () => {
    const ctx = await setup()
    const wordId = await ctx.client.addCard({ type: 'phrase', text: 'take for granted', meaning: 'not to value' }, 'manual', ctx.client.snapshot.l1)
    const onDone = vi.fn()
    renderWith(<CardForm cardWordId={wordId} onDone={onDone} onCancel={() => undefined} />, ctx)
    expect((screen.getByLabelText('Phrase') as HTMLInputElement).value).toBe('take for granted')
    const add = vi.spyOn(ctx.client, 'addCard')
    const edit = vi.spyOn(ctx.client, 'editCard')
    type('Meaning', 'to not value enough')
    await save()
    expect(add).not.toHaveBeenCalled()
    expect(edit).toHaveBeenCalledTimes(1)
    expect(edit).toHaveBeenCalledWith(wordId, { type: 'phrase', text: 'take for granted', meaning: 'to not value enough' })
    expect(ctx.client.snapshot.cards.get(wordId)!.editedFields).toEqual(['meaning'])
    expect(onDone).toHaveBeenCalledTimes(1)
  })

  it('does not offer a course word while editing', async () => {
    const ctx = await setup()
    const wordId = await ctx.client.addCard({ type: 'phrase', text: 'bread', meaning: 'x' }, 'manual', ctx.client.snapshot.l1)
    renderWith(<CardForm cardWordId={wordId} onDone={() => undefined} onCancel={() => undefined} />, ctx)
    expect(screen.queryByRole('button', { name: /Learn this word/ })).toBeNull()
  })
})

describe('CardForm: the course word is offered first (A2)', () => {
  it('offers the course word when the phrase is one, and learning it adds no card', async () => {
    const { client, onDone } = await render()
    const add = vi.spyOn(client, 'addCard')
    const learn = vi.spyOn(client, 'setToLearn')
    expect(screen.queryByRole('button', { name: /Learn this word/ })).toBeNull()
    type('Phrase', 'Bread')
    const offer = screen.getByRole('button', { name: 'This is already in your course. Learn this word' })
    expect(screen.getByRole('button', { name: 'or make your own card' })).toBeTruthy()
    await act(async () => fireEvent.click(offer))
    expect(learn).toHaveBeenCalledWith('c:bread-1', true)
    expect(add).not.toHaveBeenCalled()
    expect(cards(client)).toEqual([])
    expect(client.snapshot.toLearn).toEqual(['c:bread-1'])
    expect(onDone).toHaveBeenCalledTimes(1)
  })

  it('makes the learner’s own card anyway, a u: card with no review state of the course word', async () => {
    const { client, onDone } = await render()
    const add = vi.spyOn(client, 'addCard')
    const learn = vi.spyOn(client, 'setToLearn')
    type('Phrase', 'bread')
    type('Meaning', 'what I eat with butter')
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'or make your own card' })))
    expect(learn).not.toHaveBeenCalled()
    expect(add).toHaveBeenCalledTimes(1)
    expect(add).toHaveBeenCalledWith({ type: 'phrase', text: 'bread', meaning: 'what I eat with butter' }, 'manual', client.snapshot.l1)
    expect([...client.snapshot.cards.keys()][0]!.startsWith('u:')).toBe(true)
    expect(client.snapshot.states.has('c:bread-1')).toBe(false)
    expect(client.snapshot.toLearn).toEqual([])
    expect(onDone).toHaveBeenCalledTimes(1)
  })

  it('still checks the card when making one’s own', async () => {
    const { client } = await render()
    type('Phrase', 'bread')
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'or make your own card' })))
    expect(screen.getByLabelText('Meaning').getAttribute('aria-invalid')).toBe('true')
    expect(cards(client)).toEqual([])
  })

  it('offers nothing for a phrase that is not a course word, and none for an error card', async () => {
    await render()
    type('Phrase', 'take for granted')
    expect(screen.queryByRole('button', { name: /Learn this word/ })).toBeNull()
    expect(within(document.body).getByRole('button', { name: 'Save card' })).toBeTruthy()
    cleanup()
    await render({ type: 'error' })
    type('What do you want to be asked?', 'bread')
    expect(screen.queryByRole('button', { name: /Learn this word/ })).toBeNull()
  })
})

describe('CardForm: topic', () => {
  it('saves a topic on a phrase and on a mistake card', async () => {
    const { client, onDone } = await render()
    const add = vi.spyOn(client, 'addCard')
    type('Phrase', 'take for granted')
    type('Meaning', 'not to value')
    const topic = screen.getByLabelText('Topic')
    expect(topic.getAttribute('aria-describedby')).toBe(screen.getByText(/^Optional, for example/).id)
    type('Topic', '  work   emails ')
    await save()
    expect(add).toHaveBeenCalledWith({ type: 'phrase', text: 'take for granted', meaning: 'not to value', topic: 'work emails' }, 'manual', client.snapshot.l1)
    expect(onDone).toHaveBeenCalledTimes(1)
    cleanup()

    const second = await render({ type: 'error' })
    const addError = vi.spyOn(second.client, 'addCard')
    type('What do you want to be asked?', 'He ___ home')
    type('Correct answer', 'went')
    type('Topic', 'grammar')
    await save()
    expect(addError).toHaveBeenCalledWith({ type: 'error', prompt: 'He ___ home', answer: 'went', topic: 'grammar' }, 'manual', second.client.snapshot.l1)
  })

  it('suggests existing topics and stores a case variant as the existing spelling', async () => {
    const ctx = await setup()
    await ctx.client.addCard({ type: 'phrase', text: 'a', meaning: 'b', topic: 'travel' }, 'manual', ctx.client.snapshot.l1)
    const onDone = vi.fn()
    const { container } = renderWith(<CardForm onDone={onDone} onCancel={() => undefined} />, ctx)
    const options = [...container.querySelectorAll('datalist#card-topics option')].map((o) => o.getAttribute('value'))
    expect(options).toEqual(['travel'])
    expect(screen.getByLabelText('Topic').getAttribute('list')).toBe('card-topics')
    const add = vi.spyOn(ctx.client, 'addCard')
    type('Phrase', 'check in')
    type('Meaning', 'register')
    type('Topic', 'Travel')
    await save()
    expect(add).toHaveBeenCalledWith({ type: 'phrase', text: 'check in', meaning: 'register', topic: 'travel' }, 'manual', ctx.client.snapshot.l1)
  })

  it('clears a topic on edit, and refuses one over 40 characters', async () => {
    const ctx = await setup()
    const wordId = await ctx.client.addCard({ type: 'phrase', text: 'a', meaning: 'b', topic: 'travel' }, 'manual', ctx.client.snapshot.l1)
    renderWith(<CardForm cardWordId={wordId} onDone={() => undefined} onCancel={() => undefined} />, ctx)
    expect((screen.getByLabelText('Topic') as HTMLInputElement).value).toBe('travel')
    const edit = vi.spyOn(ctx.client, 'editCard')
    type('Topic', 't'.repeat(CARD_LIMITS.topic + 1))
    await save()
    expect(screen.getByLabelText('Topic').getAttribute('aria-invalid')).toBe('true')
    expect(screen.getByText(`Too long: ${CARD_LIMITS.topic} characters at most.`)).toBeTruthy()
    expect(edit).not.toHaveBeenCalled()
    type('Topic', '  ')
    await save()
    expect(edit).toHaveBeenCalledWith(wordId, { type: 'phrase', text: 'a', meaning: 'b', topic: '' })
  })

  it('keeps a stored topic as it is when only another field is edited', async () => {
    const ctx = await setup()
    const l1 = ctx.client.snapshot.l1
    await ctx.client.addCard({ type: 'phrase', text: 'b', meaning: 'b', topic: 'travel' }, 'manual', l1)
    await ctx.client.addCard({ type: 'phrase', text: 'c', meaning: 'b', topic: 'travel' }, 'manual', l1)
    const wordId = await ctx.client.addCard({ type: 'phrase', text: 'a', meaning: 'b', topic: 'Travel' }, 'manual', l1)
    renderWith(<CardForm cardWordId={wordId} onDone={() => undefined} onCancel={() => undefined} />, ctx)
    const edit = vi.spyOn(ctx.client, 'editCard')
    type('Note', 'a note')
    await save()
    expect(edit).toHaveBeenCalledWith(wordId, { type: 'phrase', text: 'a', meaning: 'b', note: 'a note', topic: 'Travel' })
  })
})
