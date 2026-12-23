import { useClient, useClientSnapshot } from '@wordado/client-data'
import { masteryTier, searchCards, type Card, type MasteryTier, type PracticeScope, type WordId } from '@wordado/core'
import { Ellipsis, FileUp, Pencil, Plus, Quote, Trash2, TriangleAlert } from 'lucide-react'
import { useDeferredValue, useMemo, useRef, useState } from 'react'
import { ConfirmDialog } from '../app/Confirm'
import { usePopover } from '../app/usePopover'
import { useT, type MessageKey } from '../i18n/i18n'
import { cardsScope } from './practiceScope'
import { useCardStats } from './cardStats'

const STAGES: readonly MasteryTier[] = ['new', 'learning', 'young', 'mature']
const TYPES = ['all', 'phrase', 'error'] as const

type TypeFilter = (typeof TYPES)[number]
type StageFilter = 'all' | MasteryTier

/** The one-line example of a phrase card in the empty state, by the course's target language; none for a target without one. */
const EXAMPLE_PHRASE: Readonly<Partial<Record<string, string>>> = { en: 'keep me posted' }

export interface CardsProps {
  onAdd(type: 'phrase' | 'error'): void
  onImport(): void
  onEdit(wordId: WordId): void
  /** Starts a practice run over the learner's own cards: the `cards` scope and every card's ID. */
  onPractise(scope: PracticeScope, cardIds: readonly WordId[]): void
}

const headOf = ({ content }: Card): string => (content.type === 'phrase' ? content.text : content.answer)

/** A stage as a ring filled one quarter (new) to four quarters (mature), in the stage's own colour. */
function StageRing({ tier }: { readonly tier: MasteryTier }) {
  const index = STAGES.indexOf(tier) + 1
  // 2πr of r = 7 is about 44.
  return (
    <svg aria-hidden="true" className="stage-ring" width="20" height="20" viewBox="0 0 20 20" fill="none" strokeWidth="3" style={{ color: `var(--tier-${index})` }}>
      <circle className="mark-track" cx="10" cy="10" r="7" />
      <circle cx="10" cy="10" r="7" stroke="currentColor" strokeLinecap="round" strokeDasharray={`${(index / 4) * 43.98} 43.98`} transform="rotate(-90 10 10)" />
    </svg>
  )
}

/** A tile's ⋯ menu: edit, or delete (which asks first). Built like the word list's menu. */
function RowMenu(props: { readonly label: string; onEdit(): void; onDelete(): void }) {
  const { t } = useT()
  const { open, close, root, trigger, onKeyDown, triggerProps, panelId } = usePopover()
  return (
    <div className="word-menu" ref={root} onKeyDown={onKeyDown}>
      <button ref={trigger} type="button" className="word-menu-button" aria-label={t('cards.more', { card: props.label })} {...triggerProps}>
        <Ellipsis aria-hidden="true" size={20} />
      </button>
      {open && (
        <div className="popover-panel menu-panel" id={panelId}>
          <button
            type="button"
            onClick={() => {
              close()
              props.onEdit()
            }}
          >
            <Pencil aria-hidden="true" size={18} />
            {t('cards.edit')}
          </button>
          <button
            type="button"
            onClick={() => {
              close()
              props.onDelete()
            }}
          >
            <Trash2 aria-hidden="true" size={18} />
            {t('cards.deleteMenu')}
          </button>
        </div>
      )}
    </div>
  )
}

/**
 * The learner's own cards (personal cards, M1): a summary, the stage tiles and type chips that filter the list, a search,
 * and a tile per card with what the learner can do with it: open to edit, delete (after a confirmation). Practise, add
 * and import sit in the header. It starts nothing itself: its parent owns the routes. A card's text is shown as text,
 * never as markup.
 */
export function Cards(props: CardsProps) {
  const { t } = useT()
  const client = useClient()
  const { cards, states, course } = useClientSnapshot()
  const stats = useCardStats()
  const [query, setQuery] = useState('')
  const [type, setType] = useState<TypeFilter>('all')
  const [stage, setStage] = useState<StageFilter>('all')
  const [deleting, setDeleting] = useState<Card | null>(null)
  const deferred = useDeferredValue(query)
  const typed = deferred.trim()
  const search = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLUListElement>(null)
  /** A confirmed delete: where focus goes once the dialog has closed (the next tile, else the previous, else the search). */
  const removed = useRef<{ readonly wordId: WordId; readonly next: WordId | null; readonly previous: WordId | null } | null>(null)

  const shown = useMemo(() => {
    const matching = typed === '' ? [...cards.values()] : searchCards(cards, typed).flatMap((id) => cards.get(id) ?? [])
    return matching.filter((card) => (type === 'all' || card.content.type === type) && (stage === 'all' || masteryTier(states.get(card.wordId)) === stage))
  }, [cards, states, typed, type, stage])

  const practise = () => props.onPractise(cardsScope(), [...cards.keys()])
  const filtering = type !== 'all' || stage !== 'all' || typed !== ''
  const clear = () => {
    setQuery('')
    setType('all')
    setStage('all')
    search.current?.focus()
  }
  const stageWord = (value: MasteryTier) => t(`tier.${value}` as MessageKey)

  if (cards.size === 0) return <EmptyCards {...props} target={course.target} />

  const status = filtering
    ? [
        t('cards.shown', { count: shown.length, total: cards.size }),
        ...(type !== 'all' ? [t(`cards.types.${type}` as MessageKey)] : []),
        ...(stage !== 'all' ? [stageWord(stage)] : []),
        ...(typed !== '' ? [`“${typed}”`] : []),
      ].join(' · ')
    : ''

  return (
    <section className="cards-page" aria-labelledby="cards-title">
      <header className="cards-head">
        <h1 id="cards-title">{t('cards.title')}</h1>
        <p className="cards-summary">{[t('cards.count', { count: stats.total }), ...(stats.due > 0 ? [t('cards.dueToday', { count: stats.due })] : [])].join(' · ')}</p>
        <div className="actions">
          <button type="button" className="button primary" onClick={practise}>
            {t('cards.practise')}
          </button>
          <button type="button" className="button" onClick={() => props.onAdd('phrase')}>
            <Plus aria-hidden="true" size={18} />
            {t('cards.add')}
          </button>
          <button type="button" className="link-button" onClick={props.onImport}>
            <FileUp aria-hidden="true" size={18} />
            {t('cards.import')}
          </button>
        </div>
      </header>
      <div role="group" aria-label={t('cards.stages.label')} className="cards-stages">
        {STAGES.map((value) => (
          <button key={value} type="button" aria-pressed={stage === value} onClick={() => setStage(stage === value ? 'all' : value)}>
            <span className="cards-stage-count">{stats.stages[value]}</span>
            <StageRing tier={value} />
            <span>{stageWord(value)}</span>
          </button>
        ))}
      </div>
      <div className="cards-tools">
        <form role="search" className="search-field" onSubmit={(e) => e.preventDefault()}>
          <label className="visually-hidden" htmlFor="cards-search">
            {t('cards.search.label')}
          </label>
          <input ref={search} id="cards-search" type="search" value={query} placeholder={t('cards.search.placeholder')} autoComplete="off" onChange={(e) => setQuery(e.target.value)} />
        </form>
        <div role="group" aria-label={t('cards.types.label')} className="cards-chips">
          {TYPES.map((value) => (
            <button key={value} type="button" aria-pressed={type === value} onClick={() => setType(value)}>
              {value === 'phrase' && <Quote aria-hidden="true" size={16} />}
              {value === 'error' && <TriangleAlert aria-hidden="true" size={16} />}
              {t(`cards.types.${value}` as MessageKey)} {value === 'all' ? stats.total : value === 'phrase' ? stats.phrases : stats.mistakes}
            </button>
          ))}
        </div>
      </div>
      <p className="search-status" role="status">
        {status}
        {status !== '' && shown.length === 0 && ` ${t('cards.noMatch')}`}
        {filtering && (
          <>
            {' '}
            <button type="button" className="link-button" onClick={clear}>
              {t('cards.clearFilters')}
            </button>
          </>
        )}
      </p>
      {shown.length > 0 && (
        <ul className="cards-list" ref={list}>
          {shown.map((card) => {
            const { content } = card
            const head = headOf(card)
            const tier = masteryTier(states.get(card.wordId))
            return (
              <li key={card.wordId} className="card-tile panel">
                <button
                  type="button"
                  className="card-tile-open"
                  data-card={card.wordId}
                  onClick={() => props.onEdit(card.wordId)}
                >
                  {content.type === 'phrase' ? (
                    <>
                      <Quote aria-hidden="true" size={18} />
                      <span className="visually-hidden">{t('cards.row.phrase')} </span>
                      <span className="card-tile-head">{head}</span>
                      <span className="card-tile-sub">{content.meaning}</span>
                      <span className="card-tile-meta">
                        <StageRing tier={tier} />
                        <span>{stageWord(tier)}</span>
                        {content.register && content.register !== 'neutral' && <span>{t(`cards.register.${content.register}` as MessageKey)}</span>}
                      </span>
                    </>
                  ) : (
                    <>
                      <TriangleAlert aria-hidden="true" size={18} style={{ color: 'var(--amber)' }} />
                      {content.mistake && (
                        <>
                          <span className="visually-hidden">{t('cards.face.myMistake')}: </span>
                          <s className="card-mistake is-wrong">{content.mistake}</s>
                        </>
                      )}
                      <span className="visually-hidden">{t('cards.row.right')} </span>
                      <span className="card-tile-head">{head}</span>
                      <span className="card-tile-sub">{content.rule ?? content.prompt}</span>
                      <span className="card-tile-meta">
                        <StageRing tier={tier} />
                        <span>{stageWord(tier)}</span>
                        <span>{t('cards.face.myMistake')}</span>
                      </span>
                    </>
                  )}
                </button>
                <RowMenu label={head} onEdit={() => props.onEdit(card.wordId)} onDelete={() => setDeleting(card)} />
              </li>
            )
          })}
        </ul>
      )}
      <button type="button" className="button primary cards-practise-sticky" onClick={practise}>
        {t('cards.practiseCount', { count: cards.size })}
      </button>
      {deleting && (
        <ConfirmDialog
          title={headOf(deleting)}
          body={t('cards.deleteConfirm')}
          confirmLabel={t('cards.delete')}
          onConfirm={async () => {
            const index = shown.findIndex((card) => card.wordId === deleting.wordId)
            const next = { wordId: deleting.wordId, next: shown[index + 1]?.wordId ?? null, previous: shown[index - 1]?.wordId ?? null }
            await client.deleteCard(deleting.wordId)
            removed.current = next
          }}
          onClose={() => {
            setDeleting(null)
            const gone = removed.current
            removed.current = null
            if (!gone) return
            // The dialog has closed, so the page is no longer inert and focus can move.
            const open = (id: WordId | null) => (id === null ? null : list.current?.querySelector<HTMLElement>(`[data-card="${id}"]`))
            ;(open(gone.next) ?? open(gone.previous) ?? search.current ?? document.getElementById('cards-title'))?.focus()
          }}
        />
      )}
    </section>
  )
}

/** No cards yet: three ways to make the first one, and an example of what a card looks like. */
function EmptyCards(props: CardsProps & { readonly target: string }) {
  const { t } = useT()
  const example = EXAMPLE_PHRASE[props.target]
  const options = [
    { icon: <Quote aria-hidden="true" size={24} />, title: t('cards.empty.phrase'), hint: t('cards.empty.phraseHint'), onClick: () => props.onAdd('phrase') },
    { icon: <TriangleAlert aria-hidden="true" size={24} />, title: t('cards.empty.mistake'), hint: t('cards.empty.mistakeHint'), onClick: () => props.onAdd('error') },
    { icon: <FileUp aria-hidden="true" size={24} />, title: t('cards.import'), hint: t('cards.empty.importHint'), onClick: props.onImport },
  ]
  return (
    <section className="cards-page" aria-labelledby="cards-title">
      <header className="cards-head">
        <h1 id="cards-title" tabIndex={-1}>{t('cards.title')}</h1>
        <p className="cards-summary">{t('cards.empty.summary')}</p>
      </header>
      <div className="cards-empty">
        <h2>{t('cards.empty.title')}</h2>
        <ul className="cards-empty-options">
          {options.map((option) => (
            <li key={option.title}>
              <button type="button" className="button" onClick={option.onClick}>
                {option.icon}
                <span>{option.title}</span>
                <span className="note">{option.hint}</span>
              </button>
            </li>
          ))}
        </ul>
        {example && (
          <div className="cards-example">
            <p className="note">{t('cards.empty.example')}</p>
            <div className="card-tile panel" aria-hidden="true">
              <div className="card-tile-open">
                <Quote aria-hidden="true" size={18} />
                <span className="card-tile-head">{example}</span>
                <span className="card-tile-sub">{t('cards.empty.exampleMeaning')}</span>
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  )
}
