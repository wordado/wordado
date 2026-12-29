import { cardTopic, type Card, type MasteryTier, type WordId } from '@wordado/core'
import { Ellipsis, Pencil, Quote, Trash2, TriangleAlert } from 'lucide-react'
import type { ReactElement } from 'react'
import { usePopover } from '../app/usePopover'
import { useT, type MessageKey } from '../i18n/i18n'
import { promptFollowsMistake } from '../study/mistakePrompt'
import { STAGES } from './CardFilters'

/** The text a card is known by: a phrase's text, or a mistake's right answer. */
export const cardHead = ({ content }: Pick<Card, 'content'>): string => (content.type === 'phrase' ? content.text : content.answer)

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

export interface CardTileProps {
  readonly card: Card
  readonly tier: MasteryTier
  /** Absent: a preview. The body is not a button, there is no ⋯ menu and the tile is hidden from assistive tech. */
  onEdit?(wordId: WordId): void
  onDelete?(card: Card): void
}

/** A card's tile: opens the card to edit, with the ⋯ menu beside it. Text only, never markup. */
export function CardTile(props: CardTileProps): ReactElement {
  const { t } = useT()
  const { card, tier, onEdit, onDelete } = props
  const { content } = card
  const head = cardHead(card)
  const topic = cardTopic(card)
  const stage = STAGES.indexOf(tier) + 1
  const isMistake = content.type === 'error'
  const body = (
    <>
      <span className="visually-hidden">{t(isMistake ? 'cards.row.right' : 'cards.row.phrase')} </span>
      <span className="card-tile-head">{head}</span>
      <span className="card-tile-sub">
        {content.type === 'phrase' ? (
          content.meaning
        ) : (
          <>
            {content.mistake && (
              <>
                <span className="visually-hidden">{t('cards.face.incorrect')}</span>
                <s className="card-mistake is-wrong">{content.mistake}</s>
              </>
            )}
            {(() => {
              const more = content.rule ?? (promptFollowsMistake(content) ? undefined : content.prompt)
              if (more === undefined) return null
              return content.mistake ? ` · ${more}` : more
            })()}
          </>
        )}
      </span>
      <span className="card-tile-meta">
        <span className="stage-bar" data-stage={stage} aria-hidden="true">
          <i />
          <i />
          <i />
          <i />
        </span>
        <span>{t(`tier.${tier}` as MessageKey)}</span>
        {content.type === 'phrase' && content.register && content.register !== 'neutral' && <span>{t(`cards.register.${content.register}` as MessageKey)}</span>}
        {isMistake && <span>{t('cards.face.myMistake')}</span>}
        {topic !== undefined && (
          <span>
            <span className="visually-hidden">{t('cards.row.topic')} </span>
            {topic}
          </span>
        )}
      </span>
    </>
  )
  const preview = onEdit === undefined
  return (
    <li className="card-tile panel" aria-hidden={preview ? 'true' : undefined}>
      <span className={`theme-icon${isMistake ? ' is-amber' : ''}`}>{isMistake ? <TriangleAlert aria-hidden="true" size={20} /> : <Quote aria-hidden="true" size={20} />}</span>
      {preview ? (
        <div className="card-tile-open">{body}</div>
      ) : (
        <button type="button" className="card-tile-open" data-card={card.wordId} onClick={() => onEdit(card.wordId)}>
          {body}
        </button>
      )}
      {!preview && <RowMenu label={head} onEdit={() => onEdit(card.wordId)} onDelete={() => onDelete?.(card)} />}
    </li>
  )
}
