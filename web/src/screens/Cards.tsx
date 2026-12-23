import { useClient, useClientSnapshot } from '@wordado/client-data'
import { masteryTier, searchCards, type Card, type MasteryTier, type PracticeScope, type WordId } from '@wordado/core'
import { useDeferredValue, useMemo, useState } from 'react'
import { ConfirmDialog } from '../app/Confirm'
import { useT, type MessageKey } from '../i18n/i18n'
import { cardsScope } from './practiceScope'

const STAGES: readonly MasteryTier[] = ['new', 'learning', 'young', 'mature']

type TypeFilter = 'all' | Card['content']['type']
type StageFilter = 'all' | MasteryTier

export interface CardsProps {
  onAdd(): void
  onImport(): void
  onEdit(wordId: WordId): void
  /** Starts a practice run over the learner's own cards: the `cards` scope and every card's ID. */
  onPractise(scope: PracticeScope, cardIds: readonly WordId[]): void
}

const headOf = ({ content }: Card): string => (content.type === 'phrase' ? content.text : content.prompt)
const otherOf = ({ content }: Card): string => (content.type === 'phrase' ? content.meaning : content.answer)

/**
 * The learner's own cards (personal cards, M1): a list with its search and its filters by type and by learning
 * stage, and what the learner can do with them: add, import, edit, delete (after a confirmation) and practise only
 * these. It starts nothing itself: its parent owns the routes. A card's text is shown as text, never as markup.
 */
export function Cards(props: CardsProps) {
  const { t } = useT()
  const client = useClient()
  const { cards, states } = useClientSnapshot()
  const [query, setQuery] = useState('')
  const [type, setType] = useState<TypeFilter>('all')
  const [stage, setStage] = useState<StageFilter>('all')
  const [deleting, setDeleting] = useState<Card | null>(null)
  const deferred = useDeferredValue(query)
  const typed = deferred.trim()

  const shown = useMemo(() => {
    const matching = typed === '' ? [...cards.values()] : searchCards(cards, typed).flatMap((id) => cards.get(id) ?? [])
    return matching.filter((card) => (type === 'all' || card.content.type === type) && (stage === 'all' || masteryTier(states.get(card.wordId)) === stage))
  }, [cards, states, typed, type, stage])

  return (
    <section className="cards-page" aria-labelledby="cards-title">
      <h1 id="cards-title">{t('cards.title')}</h1>
      <div className="actions">
        <button type="button" className="button" onClick={props.onAdd}>
          {t('cards.add')}
        </button>
        <button type="button" className="button" onClick={props.onImport}>
          {t('cards.import')}
        </button>
        <button type="button" className="button" disabled={cards.size === 0} onClick={() => props.onPractise(cardsScope(), [...cards.keys()])}>
          {t('cards.practiseMine')}
        </button>
      </div>
      {cards.size === 0 ? (
        <p className="note">{t('cards.empty')}</p>
      ) : (
        <>
          <form role="search" className="search-field" onSubmit={(e) => e.preventDefault()}>
            <label className="visually-hidden" htmlFor="cards-search">
              {t('cards.search.label')}
            </label>
            <input id="cards-search" type="search" value={query} placeholder={t('cards.search.placeholder')} autoComplete="off" onChange={(e) => setQuery(e.target.value)} />
          </form>
          <fieldset className="choices segmented-field">
            <legend>{t('cards.filter.type')}</legend>
            <div className="segmented">
              {(['all', 'phrase', 'error'] as const).map((value) => (
                <label key={value}>
                  <input type="radio" name="cards-type" value={value} checked={type === value} onChange={() => setType(value)} />
                  <span>{t(value === 'all' ? 'cards.filter.all' : (`cards.type.${value}` as MessageKey))}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset className="choices segmented-field">
            <legend>{t('cards.filter.stage')}</legend>
            <div className="segmented">
              {(['all', ...STAGES] as const).map((value) => (
                <label key={value}>
                  <input type="radio" name="cards-stage" value={value} checked={stage === value} onChange={() => setStage(value)} />
                  <span>{t(value === 'all' ? 'cards.filter.all' : (`tier.${value}` as MessageKey))}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <p className="search-status" role="status">
            {t('cards.count', { count: shown.length })}
          </p>
          {shown.length > 0 && (
            <ul className="panel unit-words search-words">
              {shown.map((card) => {
                const head = headOf(card)
                return (
                  <li key={card.wordId}>
                    <span className="word-text">
                      <span className="word-head">{head}</span>
                      <span className="translation">{otherOf(card)}</span>
                    </span>
                    <span className="card-stage">{t(`tier.${masteryTier(states.get(card.wordId))}` as MessageKey)}</span>
                    <button type="button" className="button" aria-label={`${t('cards.edit')}: ${head}`} onClick={() => props.onEdit(card.wordId)}>
                      {t('cards.edit')}
                    </button>
                    <button type="button" className="button danger" aria-label={`${t('cards.delete')}: ${head}`} onClick={() => setDeleting(card)}>
                      {t('cards.delete')}
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </>
      )}
      {deleting && (
        <ConfirmDialog
          title={headOf(deleting)}
          body={t('cards.deleteConfirm')}
          confirmLabel={t('cards.delete')}
          onConfirm={() => client.deleteCard(deleting.wordId)}
          onClose={() => setDeleting(null)}
        />
      )}
    </section>
  )
}
