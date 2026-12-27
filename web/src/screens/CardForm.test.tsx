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

// The topic input has a suggestion list, which makes it a combobox.
const field = (label: string) => screen.getByRole(label === 'Topic' ? 'combobox' : 'textbox', { name: label })
const type = (label: string, value: string) => fireEvent.change(field(label), { target: { value } })
const more = () => screen.getByRole('button', { name: 'More details' })
const openMore = () => fireEvent.click(more())
const save = () => act(async () => fireEvent.click(screen.getByRole('button', { name: 'Save card' })))
const cards = (client: { snapshot: { cards: ReadonlyMap<string, unknown> } }) => [...client.snapshot.cards.values()]

describe('CardForm: phrase', () => {
  it('asks for the phrase and its meaning, with errors that are announced and tied to the field', async () => {
    const { client, onDone } = await render()
    await save()
    const phrase = field('Phrase')
    expect(phrase.getAttribute('aria-invalid')).toBe('true')
    const alerts = screen.getAllByRole('alert').map((a) => a.textContent)
    expect(alerts).toEqual(['This is required.', 'This is required.'])
    expect(phrase.getAttribute('aria-describedby')).toBe(screen.getAllByRole('alert')[0]!.id)
    expect(field('Meaning').getAttribute('aria-invalid')).toBe('true')
    expect(screen.queryByRole('textbox', { name: 'Note' })).toBeNull()
    expect(cards(client)).toEqual([])
    expect(onDone).not.toHaveBeenCalled()
  })

  it('treats blanks as empty and enforces the limits of a card', async () => {
    const { client } = await render()
    openMore()
    type('Phrase', '   ')
    type('Meaning', 'm'.repeat(CARD_LIMITS.meaning + 1))
    type('Example sentence', 'e'.repeat(CARD_LIMITS.example + 1))
    type('Note', 'n'.repeat(CARD_LIMITS.note + 1))
    await save()
    expect(field('Phrase').getAttribute('aria-invalid')).toBe('true')
    expect(field('Meaning').getAttribute('aria-invalid')).toBe('true')
    expect(field('Example sentence').getAttribute('aria-invalid')).toBe('true')
    expect(field('Note').getAttribute('aria-invalid')).toBe('true')
    // The example and the note share a limit.
    expect(screen.getAllByText(`Too long: ${CARD_LIMITS.note} characters at most.`)).toHaveLength(2)
    expect(screen.getByText(`Too long: ${CARD_LIMITS.meaning} characters at most.`)).toBeTruthy()
    expect(cards(client)).toEqual([])
  })

  it('caps the words it goes with at five, each at its limit', async () => {
    const { client } = await render()
    openMore()
    type('Phrase', 'take for granted')
    type('Meaning', 'to not value')
    type('Words it goes with', 'a, b, c, d, e, f')
    await save()
    expect(field('Words it goes with').getAttribute('aria-invalid')).toBe('true')
    expect(cards(client)).toEqual([])
    type('Words it goes with', `a, ${'x'.repeat(CARD_LIMITS.collocation + 1)}`)
    await save()
    expect(field('Words it goes with').getAttribute('aria-invalid')).toBe('true')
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
    openMore()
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
  it('asks for what I said and the right version', async () => {
    const { client } = await render({ type: 'error' })
    await save()
    expect(field('What I said').getAttribute('aria-invalid')).toBe('true')
    expect(field('The right version').getAttribute('aria-invalid')).toBe('true')
    expect(screen.getAllByRole('alert')).toHaveLength(2)
    expect(screen.queryByRole('textbox', { name: 'What do you want to be asked?' })).toBeNull()
    expect(screen.queryByRole('textbox', { name: 'Phrase' })).toBeNull()
    expect(cards(client)).toEqual([])
  })

  it('caps the other right answers at five, and adds the card', async () => {
    const { client, onDone } = await render({ type: 'error' })
    const add = vi.spyOn(client, 'addCard')
    openMore()
    type('What do you want to be asked?', 'I ___ a car.')
    type('The right version', 'have')
    type('Other answers that are right', '1, 2, 3, 4, 5, 6')
    await save()
    expect(field('Other answers that are right').getAttribute('aria-invalid')).toBe('true')
    expect(add).not.toHaveBeenCalled()
    type('Other answers that are right', "own, 've got")
    type('What I said', 'I has a car.')
    type('The rule that fixes it', 'I takes have.')
    await save()
    expect(add).toHaveBeenCalledWith(
      { type: 'error', prompt: 'I ___ a car.', answer: 'have', alsoAccepted: ['own', "'ve got"], mistake: 'I has a car.', rule: 'I takes have.' },
      'manual',
      client.snapshot.l1,
    )
    expect(onDone).toHaveBeenCalledTimes(1)
  })

  it('a mistake without a prompt is saved with what I said as its prompt', async () => {
    const { client } = await render({ type: 'error' })
    const add = vi.spyOn(client, 'addCard')
    type('What I said', 'I am agree.')
    type('The right version', 'I agree.')
    await save()
    expect(add).toHaveBeenCalledWith({ type: 'error', prompt: 'I am agree.', answer: 'I agree.', mistake: 'I am agree.' }, 'manual', client.snapshot.l1)
  })

  it('a mistake needs what I said or a prompt', async () => {
    const { client } = await render({ type: 'error' })
    const add = vi.spyOn(client, 'addCard')
    type('The right version', 'I agree.')
    await save()
    expect(field('What I said').getAttribute('aria-invalid')).toBe('true')
    expect(screen.getByRole('alert').textContent).toBe('This is required.')
    expect(add).not.toHaveBeenCalled()
    openMore()
    type('What do you want to be asked?', 'Fix: I am agree.')
    await save()
    expect(add).toHaveBeenCalledWith({ type: 'error', prompt: 'Fix: I am agree.', answer: 'I agree.' }, 'manual', client.snapshot.l1)
  })
})

describe('CardForm: the form', () => {
  it('shows two fields per type, and the type choice keeps the shared fields', async () => {
    await render()
    expect(screen.getAllByRole('textbox').map((e) => e.id.split('-').pop())).toEqual(['text', 'meaning'])
    expect(more().getAttribute('aria-expanded')).toBe('false')
    openMore()
    type('Note', 'keep me')
    fireEvent.click(screen.getByRole('radio', { name: 'Mistake' }))
    expect(field('What I said')).toBeTruthy()
    expect(field('The right version')).toBeTruthy()
    expect(screen.queryByRole('textbox', { name: 'Phrase' })).toBeNull()
    fireEvent.click(screen.getByRole('radio', { name: 'Phrase' }))
    expect((field('Note') as HTMLTextAreaElement).value).toBe('keep me')
  })

  it('the type is two boxes named by type, with their hints', async () => {
    await render()
    const phrase = screen.getByRole('radio', { name: 'Phrase' })
    const mistake = screen.getByRole('radio', { name: 'Mistake' })
    const described = (radio: HTMLElement) => document.getElementById(radio.getAttribute('aria-describedby')!)!.textContent
    expect(described(phrase)).toBe('A word or phrase, with its meaning')
    expect(described(mistake)).toBe('What you wrote, and the right way')
    for (const radio of [phrase, mistake]) {
      const box = radio.closest('label.card-type')!
      expect(box).toBeTruthy()
      expect(box.querySelector('.theme-icon')).toBeTruthy()
    }
    expect(mistake.closest('label')!.querySelector('.theme-icon.is-amber')).toBeTruthy()
  })

  it('More details is closed for a new card and opens to show the rest', async () => {
    await render()
    expect(screen.queryByRole('textbox', { name: 'Note' })).toBeNull()
    openMore()
    expect(more().getAttribute('aria-expanded')).toBe('true')
    const box = document.getElementById(more().getAttribute('aria-controls')!)!
    for (const name of ['Example sentence', 'Words it goes with', 'Note', 'Topic']) expect(within(box).getByRole(name === 'Topic' ? 'combobox' : 'textbox', { name })).toBeTruthy()
    const tone = within(box).getByRole('group', { name: 'Tone' })
    expect(within(tone).getAllByRole('radio')).toHaveLength(3)
    expect(tone.querySelector('.segmented')).toBeTruthy()
    expect(more().classList.contains('level-toggle')).toBe(true)
    expect(more().closest('h2.level-heading')).toBeTruthy()
  })

  it('a problem in a hidden field opens More details', async () => {
    await render()
    type('Phrase', 'a')
    type('Meaning', 'b')
    openMore()
    type('Words it goes with', 'a, b, c, d, e, f')
    openMore()
    expect(screen.queryByRole('textbox', { name: 'Words it goes with' })).toBeNull()
    await save()
    expect(more().getAttribute('aria-expanded')).toBe('true')
    expect(field('Words it goes with').getAttribute('aria-invalid')).toBe('true')
  })
})

describe('CardForm: edit', () => {
  it('shows the card, and changes only what was changed', async () => {
    const ctx = await setup()
    const wordId = await ctx.client.addCard({ type: 'phrase', text: 'take for granted', meaning: 'not to value' }, 'manual', ctx.client.snapshot.l1)
    const onDone = vi.fn()
    renderWith(<CardForm cardWordId={wordId} onDone={onDone} onCancel={() => undefined} />, ctx)
    expect((field('Phrase') as HTMLInputElement).value).toBe('take for granted')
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

  it('opens More details when a hidden field has a value, and stays closed when none has', async () => {
    const ctx = await setup()
    const l1 = ctx.client.snapshot.l1
    const plain = await ctx.client.addCard({ type: 'phrase', text: 'a', meaning: 'b' }, 'manual', l1)
    renderWith(<CardForm cardWordId={plain} onDone={() => undefined} onCancel={() => undefined} />, ctx)
    expect(more().getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByRole('radio', { name: 'Mistake' })).toBeNull()
    cleanup()
    const noted = await ctx.client.addCard({ type: 'phrase', text: 'c', meaning: 'd', note: 'n' }, 'manual', l1)
    renderWith(<CardForm cardWordId={noted} onDone={() => undefined} onCancel={() => undefined} />, ctx)
    expect(more().getAttribute('aria-expanded')).toBe('true')
  })

  it('editing a mistake whose prompt follows it shows the prompt empty, and the prompt follows a changed mistake', async () => {
    const ctx = await setup()
    const wordId = await ctx.client.addCard({ type: 'error', prompt: 'I am agree.', answer: 'I agree.', mistake: 'I am agree.' }, 'manual', ctx.client.snapshot.l1)
    renderWith(<CardForm cardWordId={wordId} onDone={() => undefined} onCancel={() => undefined} />, ctx)
    expect(more().getAttribute('aria-expanded')).toBe('false')
    openMore()
    expect((field('What do you want to be asked?') as HTMLInputElement).value).toBe('')
    const edit = vi.spyOn(ctx.client, 'editCard')
    type('What I said', 'I am agreed.')
    await save()
    expect(edit).toHaveBeenCalledWith(wordId, { type: 'error', prompt: 'I am agreed.', answer: 'I agree.', mistake: 'I am agreed.' })
  })

  it('editing a mistake with its own prompt keeps it, with More details open', async () => {
    const ctx = await setup()
    const wordId = await ctx.client.addCard({ type: 'error', prompt: 'Fix it', answer: 'I agree.', mistake: 'I am agree.' }, 'manual', ctx.client.snapshot.l1)
    renderWith(<CardForm cardWordId={wordId} onDone={() => undefined} onCancel={() => undefined} />, ctx)
    expect(more().getAttribute('aria-expanded')).toBe('true')
    expect((field('What do you want to be asked?') as HTMLInputElement).value).toBe('Fix it')
    const edit = vi.spyOn(ctx.client, 'editCard')
    type('What I said', 'I am agreed.')
    await save()
    expect(edit).toHaveBeenCalledWith(wordId, { type: 'error', prompt: 'Fix it', answer: 'I agree.', mistake: 'I am agreed.' })
  })

  it('an edited card shows no type choice', async () => {
    const ctx = await setup()
    const wordId = await ctx.client.addCard({ type: 'phrase', text: 'a', meaning: 'b' }, 'manual', ctx.client.snapshot.l1)
    renderWith(<CardForm cardWordId={wordId} onDone={() => undefined} onCancel={() => undefined} />, ctx)
    expect(screen.queryByRole('group', { name: 'Type' })).toBeNull()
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
    const offer = screen.getByRole('button', { name: 'Learn this word' })
    const callout = offer.closest('.callout')!
    expect(callout.textContent).toContain('“bread” is already in your course')
    expect(callout.querySelector('.note')!.textContent).not.toBe('')
    expect(screen.getByRole('button', { name: 'or make your own card' })).toBeTruthy()
    const phraseField = field('Phrase').closest('.field')!
    const meaningField = field('Meaning').closest('.field')!
    expect(phraseField.compareDocumentPosition(callout) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(callout.compareDocumentPosition(meaningField) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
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
    expect(field('Meaning').getAttribute('aria-invalid')).toBe('true')
    expect(cards(client)).toEqual([])
  })

  it('offers nothing for a phrase that is not a course word, and none for an error card', async () => {
    await render()
    type('Phrase', 'take for granted')
    expect(screen.queryByRole('button', { name: /Learn this word/ })).toBeNull()
    expect(within(document.body).getByRole('button', { name: 'Save card' })).toBeTruthy()
    cleanup()
    await render({ type: 'error' })
    openMore()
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
    openMore()
    const topic = field('Topic')
    expect(topic.getAttribute('aria-describedby')).toBe(screen.getByText(/^Optional, for example/).id)
    type('Topic', '  work   emails ')
    await save()
    expect(add).toHaveBeenCalledWith({ type: 'phrase', text: 'take for granted', meaning: 'not to value', topic: 'work emails' }, 'manual', client.snapshot.l1)
    expect(onDone).toHaveBeenCalledTimes(1)
    cleanup()

    const second = await render({ type: 'error' })
    const addError = vi.spyOn(second.client, 'addCard')
    openMore()
    type('What do you want to be asked?', 'He ___ home')
    type('The right version', 'went')
    type('Topic', 'grammar')
    await save()
    expect(addError).toHaveBeenCalledWith({ type: 'error', prompt: 'He ___ home', answer: 'went', topic: 'grammar' }, 'manual', second.client.snapshot.l1)
  })

  it('suggests existing topics and stores a case variant as the existing spelling', async () => {
    const ctx = await setup()
    await ctx.client.addCard({ type: 'phrase', text: 'a', meaning: 'b', topic: 'travel' }, 'manual', ctx.client.snapshot.l1)
    const onDone = vi.fn()
    renderWith(<CardForm onDone={onDone} onCancel={() => undefined} />, ctx)
    openMore()
    const options = [...document.querySelectorAll('datalist#card-topics option')].map((o) => o.getAttribute('value'))
    expect(options).toEqual(['travel'])
    expect(field('Topic').getAttribute('list')).toBe('card-topics')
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
    expect((field('Topic') as HTMLInputElement).value).toBe('travel')
    const edit = vi.spyOn(ctx.client, 'editCard')
    type('Topic', 't'.repeat(CARD_LIMITS.topic + 1))
    await save()
    expect(field('Topic').getAttribute('aria-invalid')).toBe('true')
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

describe('CardForm: the live preview', () => {
  it('the preview shows the typed card', async () => {
    await render()
    expect(document.querySelector('.card-preview')).toBeNull()
    type('Phrase', 'get used to')
    type('Meaning', 'свиквам')
    const preview = document.querySelector('.card-preview')!
    expect(preview.getAttribute('aria-hidden')).toBe('true')
    expect(within(preview as HTMLElement).getByText('Your card will look like this')).toBeTruthy()
    expect(preview.querySelector('.card-tile-head')!.textContent).toBe('get used to')
    expect(preview.querySelector('.card-tile-sub')!.textContent).toBe('свиквам')
    expect(preview.querySelector('.stage-bar')!.getAttribute('data-stage')).toBe('1')
    expect(preview.querySelector('button')).toBeNull()
  })

  it('the preview of a mistake never heads with the wrong sentence', async () => {
    await render({ type: 'error' })
    type('What I said', 'I am agree')
    type('The right version', 'I agree')
    const preview = document.querySelector('.card-preview')!
    expect(preview.querySelector('.card-tile-head')!.textContent).toBe('I agree')
    expect(preview.querySelector('.card-tile-sub s.card-mistake.is-wrong')!.textContent).toBe('I am agree')
  })

  it('the preview text is never markup', async () => {
    await render()
    type('Phrase', '<b>x</b>')
    const preview = document.querySelector('.card-preview')!
    expect(preview.querySelector('b')).toBeNull()
    expect(preview.querySelector('.card-tile-head')!.textContent).toBe('<b>x</b>')
  })
})
