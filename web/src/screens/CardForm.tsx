import { useClient, useClientSnapshot } from '@wordado/client-data'
import {
  CARD_LIMITS,
  CARD_REGISTERS,
  corpusWordId,
  masteryTier,
  searchWordIndex,
  type Card,
  type CardContent,
  type CardRegister,
  type CardType,
  type WordId,
} from '@wordado/core'
import { BookOpen, ChevronDown, Quote, TriangleAlert } from 'lucide-react'
import { Fragment, useId, useMemo, useRef, useState, type FormEvent } from 'react'
import { errorMessageKey } from '../errors'
import { useT, type MessageKey } from '../i18n/i18n'
import { courseIndex } from '../study/wordIndex'
import { cardValuesOf, draftContent, EMPTY_VALUES, listItems, type CardFieldName, type CardValues } from './cardDraft'
import { cardOptions } from './cardList'
import { CardTile } from './CardTile'

const REGISTER_LABEL: Readonly<Record<CardRegister, MessageKey>> = {
  formal: 'cards.register.formal',
  neutral: 'cards.register.neutral',
  informal: 'cards.register.informal',
}

/** One field's problem: it is empty, it is too long (with the limit), or a list holds too many items. */
type Problem = { readonly key: MessageKey; readonly max?: number }
const PHRASE_FIELDS: readonly CardFieldName[] = ['text', 'meaning', 'example', 'collocations', 'note', 'topic']
const ERROR_FIELDS: readonly CardFieldName[] = ['prompt', 'answer', 'alsoAccepted', 'mistake', 'rule', 'example', 'note', 'topic']
const REQUIRED: Readonly<Record<CardType, readonly CardFieldName[]>> = {
  phrase: ['text', 'meaning'],
  error: ['prompt', 'answer'],
}
/** The fields a new card shows at first, and the rest, which sit under 'More details' (the tone choice is not a field). */
const VISIBLE: Readonly<Record<CardType, readonly CardFieldName[]>> = {
  phrase: ['text', 'meaning'],
  error: ['mistake', 'answer'],
}
const DETAILS: Readonly<Record<CardType, readonly CardFieldName[]>> = {
  phrase: ['example', 'collocations', 'note', 'topic'],
  error: ['prompt', 'alsoAccepted', 'rule', 'example', 'note', 'topic'],
}
const TYPES: readonly CardType[] = ['phrase', 'error']
const MAX: Readonly<Record<CardFieldName, number>> = {
  text: CARD_LIMITS.text,
  meaning: CARD_LIMITS.meaning,
  example: CARD_LIMITS.example,
  collocations: CARD_LIMITS.collocation,
  prompt: CARD_LIMITS.prompt,
  answer: CARD_LIMITS.answer,
  alsoAccepted: CARD_LIMITS.alsoAccepted,
  mistake: CARD_LIMITS.mistake,
  rule: CARD_LIMITS.rule,
  note: CARD_LIMITS.note,
  topic: CARD_LIMITS.topic,
}
const LIST_MAX: Partial<Record<CardFieldName, number>> = {
  collocations: CARD_LIMITS.collocationsMax,
  alsoAccepted: CARD_LIMITS.alsoAcceptedMax,
}
const LABEL: Readonly<Record<CardFieldName, MessageKey>> = {
  text: 'cards.form.text',
  meaning: 'cards.form.meaning',
  prompt: 'cards.form.prompt',
  answer: 'cards.form.answer',
  example: 'cards.form.example',
  collocations: 'cards.form.collocations',
  alsoAccepted: 'cards.form.alsoAccepted',
  mistake: 'cards.form.mistake',
  rule: 'cards.form.rule',
  note: 'cards.form.note',
  topic: 'cards.form.topic',
}
const MULTILINE: ReadonlySet<CardFieldName> = new Set(['meaning', 'example', 'mistake', 'rule', 'note'])

const fold = (text: string): string => text.trim().replace(/\s+/g, ' ').toLowerCase()

function problemOf(type: CardType, name: CardFieldName, value: string, values: CardValues): Problem | null {
  const list = LIST_MAX[name]
  const parts = list === undefined ? [value.trim()] : listItems(value)
  if (parts.join('') === '') {
    // A mistake needs what was said or the prompt, not both.
    if (type === 'error' && (name === 'prompt' || name === 'mistake')) {
      const other = name === 'prompt' ? values.mistake : values.prompt
      if (other.trim() === '') return name === 'mistake' ? { key: 'cards.form.required' } : null
    } else if (REQUIRED[type].includes(name)) return { key: 'cards.form.required' }
  }
  if (list !== undefined && parts.length > list) return { key: 'cards.form.collocationsHint', max: list }
  const max = MAX[name]
  return parts.some((part) => part.length > max) ? { key: 'cards.form.tooLong', max } : null
}

/**
 * The form that adds a card of the learner's own, or edits one (a phrase or a mistake, by `type`; an edited card
 * keeps its own). It knows no router: the screen that shows it says what happens when it is done or cancelled.
 * Typing a phrase that is a headword of the course first offers that course word, which is learned the way
 * "Learn this word" does it and makes no card; "or make your own card" saves the card as typed all the same.
 */
export function CardForm(props: {
  readonly onDone: () => void
  readonly onCancel: () => void
  readonly cardWordId?: WordId | undefined
  readonly type?: CardType | undefined
}) {
  const { cards } = useClientSnapshot()
  const card = props.cardWordId === undefined ? null : (cards.get(props.cardWordId) ?? null)
  if (props.cardWordId !== undefined && card === null) return null
  return (
    <div className="panel form-section card-form-panel">
      <Form key={props.cardWordId ?? 'new'} card={card} type={card?.content.type ?? props.type ?? 'phrase'} onDone={props.onDone} onCancel={props.onCancel} />
    </div>
  )
}

function Form(props: { readonly card: Card | null; readonly type: CardType; readonly onDone: () => void; readonly onCancel: () => void }) {
  const { card } = props
  const [type, setType] = useState<CardType>(props.type)
  const { t } = useT()
  const client = useClient()
  const { corpus, l1, states, cards } = useClientSnapshot()
  const topics = useMemo(() => cardOptions(cards).topics, [cards])
  const idBase = useId()
  const [values, setValues] = useState<CardValues>(() => (card ? cardValuesOf(card) : EMPTY_VALUES))
  const [register, setRegister] = useState<CardRegister | null>(() => (card?.content.type === 'phrase' ? (card.content.register ?? null) : null))
  const [problems, setProblems] = useState<Partial<Record<CardFieldName, Problem>>>({})
  const [formError, setFormError] = useState<MessageKey | null>(null)
  const [saving, setSaving] = useState(false)
  const submitting = useRef(false)
  const fields = type === 'phrase' ? PHRASE_FIELDS : ERROR_FIELDS
  const [open, setOpen] = useState(() => {
    if (card === null) return false
    const stored = cardValuesOf(card)
    return DETAILS[card.content.type].some((name) => stored[name] !== '') || (card.content.type === 'phrase' && card.content.register !== undefined)
  })

  // A phrase that is a headword of the course: that word is offered first (a card being edited is never offered one).
  const index = useMemo(() => (corpus ? courseIndex(corpus) : null), [corpus])
  const courseWord = useMemo(() => {
    if (card !== null || type !== 'phrase' || !corpus || !index) return null
    const found = searchWordIndex(index, values.text) ?? []
    for (const entryId of found) {
      const entry = corpus.entries.get(entryId)
      if (entry && fold(entry.headword) === fold(values.text) && !states.has(corpusWordId(entryId))) return entry
    }
    return null
  }, [card, type, corpus, index, states, values.text])

  const change = (name: CardFieldName, value: string) => setValues((current) => ({ ...current, [name]: value }))

  /** The content typed, or null (the problems shown) when it is not a card. */
  const content = (): CardContent | null => {
    const found: Partial<Record<CardFieldName, Problem>> = {}
    for (const name of fields) {
      const problem = problemOf(type, name, values[name], values)
      if (problem) found[name] = problem
    }
    setProblems(found)
    if (Object.keys(found).length > 0) {
      if (DETAILS[type].some((name) => found[name] !== undefined)) setOpen(true)
      return null
    }
    return draftContent(type, values, register, card, topics)
  }

  const run = async (work: () => Promise<void>) => {
    if (submitting.current) return
    submitting.current = true
    setSaving(true)
    setFormError(null)
    try {
      await work()
      props.onDone()
    } catch (err) {
      setFormError(errorMessageKey(err))
      submitting.current = false
      setSaving(false)
    }
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (submitting.current) return
    const next = content()
    if (next === null) return
    await run(async () => {
      if (card) await client.editCard(card.wordId, next)
      else await client.addCard(next, 'manual', l1)
    })
  }

  const learn = async () => {
    if (courseWord) await run(() => client.setToLearn(corpusWordId(courseWord.entryId), true))
  }

  const renderField = (name: CardFieldName) => {
    const id = `${idBase}-${name}`
    const hint = LIST_MAX[name] === undefined && name !== 'topic' ? undefined : `${id}-hint`
    const problem = problems[name]
    const describedBy = [hint, problem ? `${id}-error` : undefined].filter((v) => v !== undefined).join(' ')
    const shared = {
      id,
      value: values[name],
      'aria-invalid': problem !== undefined,
      'aria-describedby': describedBy === '' ? undefined : describedBy,
    }
    return (
      <div className="field" key={name}>
        <label htmlFor={id}>{t(LABEL[name])}</label>
        {MULTILINE.has(name) ? (
          <textarea {...shared} rows={name === 'meaning' || name === 'example' ? 2 : 3} onChange={(event) => change(name, event.target.value)} />
        ) : (
          <input type="text" {...shared} list={name === 'topic' ? 'card-topics' : undefined} onChange={(event) => change(name, event.target.value)} />
        )}
        {hint !== undefined && (
          <p className="note" id={hint}>
            {name === 'topic' ? t('cards.form.topicHint', { max: MAX.topic }) : t('cards.form.collocationsHint', { max: LIST_MAX[name]! })}
          </p>
        )}
        {name === 'topic' && (
          <datalist id="card-topics">
            {topics.map((topic) => (
              <option key={topic.key} value={topic.label} />
            ))}
          </datalist>
        )}
        {problem !== undefined && (
          <p className="field-error" role="alert" id={`${id}-error`}>
            {t(problem.key, { max: problem.max ?? 0 })}
          </p>
        )}
      </div>
    )
  }
  const courseCallout = courseWord !== null && (
    <div className="panel callout card-course" key="course">
      <span className="theme-icon is-leaf">
        <BookOpen aria-hidden="true" size={20} />
      </span>
      <div className="callout-body">
        <p>
          <strong>{t('cards.form.inCourse', { word: courseWord.headword })}</strong>
        </p>
        {courseWord.translations[0] !== undefined && <p className="note">{courseWord.translations[0]}</p>}
        <button type="button" className="button" disabled={saving} onClick={() => void learn()}>
          {t('study.learn')}
        </button>
      </div>
    </div>
  )
  const toneFieldset = (
    <fieldset className="choices segmented-field">
      <legend>{t('cards.tone')}</legend>
      <div className="segmented">
        {CARD_REGISTERS.map((value) => (
          <label key={value}>
            <input type="radio" name={`${idBase}-register`} value={value} checked={register === value} onChange={() => setRegister(value)} />
            {t(REGISTER_LABEL[value])}
          </label>
        ))}
      </div>
    </fieldset>
  )

  const showPreview = VISIBLE[type].some((name) => values[name].trim() !== '')
  const draft = {
    wordId: card?.wordId ?? ('u:preview' as WordId),
    content: draftContent(type, values, register, card, topics),
    source: 'manual',
    l1,
    revision: 0,
    editedFields: [],
  } as Card
  const tier = card === null ? 'new' : masteryTier(states.get(card.wordId))

  return (
    <>
      <form className="card-form" onSubmit={(event) => void submit(event)} noValidate>
        {card === null && (
          <fieldset className="choices card-types-field">
            <legend>{t('cards.form.type')}</legend>
            <div className="card-types">
              {TYPES.map((value) => {
                const nameId = `${idBase}-type-${value}`
                return (
                  <label key={value} className="card-type">
                    <input
                      type="radio"
                      name={`${idBase}-type`}
                      value={value}
                      checked={type === value}
                      aria-labelledby={nameId}
                      aria-describedby={`${nameId}-hint`}
                      onChange={() => {
                        setType(value)
                        setProblems({})
                      }}
                    />
                    <span className={value === 'error' ? 'theme-icon is-amber' : 'theme-icon'}>
                      {value === 'error' ? <TriangleAlert aria-hidden="true" size={20} /> : <Quote aria-hidden="true" size={20} />}
                    </span>
                    <span className="card-type-text">
                      <strong id={nameId}>{t(`cards.type.${value}`)}</strong>
                      <span className="note" id={`${nameId}-hint`}>
                        {t(value === 'error' ? 'cards.empty.mistakeHint' : 'cards.empty.phraseHint')}
                      </span>
                    </span>
                  </label>
                )
              })}
            </div>
          </fieldset>
        )}
        {VISIBLE[type].flatMap((name) => (name === 'meaning' && courseCallout ? [courseCallout, renderField(name)] : [renderField(name)]))}
        <h2 className="level-heading card-more-heading">
          <button type="button" className="level-toggle" aria-expanded={open} aria-controls={`${idBase}-more`} onClick={() => setOpen(!open)}>
            <span>{t('cards.form.more')}</span>
            <ChevronDown aria-hidden="true" size={20} className="level-chevron" />
          </button>
        </h2>
        {open && (
          <div className="card-more-fields" id={`${idBase}-more`}>
            {DETAILS[type].map((name) => (
              <Fragment key={name}>
                {renderField(name)}
                {type === 'phrase' && name === 'collocations' && toneFieldset}
              </Fragment>
            ))}
          </div>
        )}
        {formError !== null && (
          <p className="form-error" role="alert">
            {t(formError)}
          </p>
        )}
        <div className="actions">
          {courseWord === null ? (
            <button type="submit" className="button primary" disabled={saving}>
              {t('cards.form.save')}
            </button>
          ) : (
            <button type="submit" className="button" disabled={saving}>
              {t('cards.form.ownCard')}
            </button>
          )}
          <button type="button" className="button" onClick={props.onCancel}>
            {t('cards.form.cancel')}
          </button>
        </div>
      </form>
      {showPreview && (
        <div className="card-preview" aria-hidden="true">
          <p className="note card-preview-label">{t('cards.form.preview')}</p>
          <ul className="cards-list">
            <CardTile card={draft} tier={tier} />
          </ul>
        </div>
      )}
    </>
  )
}
