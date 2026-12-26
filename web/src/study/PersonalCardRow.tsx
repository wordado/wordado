import type { Card } from '@wordado/core'
import type { ReactNode } from 'react'
import { useT } from '../i18n/i18n'
import { promptFollowsMistake } from './mistakePrompt'

/**
 * One of the learner's own cards in a list of found words (the search): the same row as `WordRow`, without its
 * listen button, its standing or its ⋯ menu, so there is no "Report this word": a card is the learner's, not the
 * course's. `where` is the line under it. The row takes focus when "Show more" adds it, as the course's rows do by
 * their buttons. The card's text is shown as text, never as markup.
 */
export function PersonalCardRow(props: { readonly card: Card; readonly where?: ReactNode }) {
  const { t } = useT()
  const { content } = props.card
  // A mistake saved without a prompt stores the wrong sentence as its prompt: the right one heads the row and the wrong one is struck.
  const followsMistake = content.type === 'error' && promptFollowsMistake(content)
  const head = content.type === 'phrase' ? content.text : followsMistake ? content.answer : content.prompt
  const other: ReactNode =
    content.type === 'phrase' ? (
      content.meaning
    ) : followsMistake ? (
      <>
        <span className="visually-hidden">{t('cards.face.incorrect')} </span>
        <s className="card-mistake is-wrong">{content.mistake}</s>
      </>
    ) : (
      content.answer
    )
  return (
    <li tabIndex={-1}>
      <span className="word-text">
        <span className="word-head">{head}</span>
        <span className="translation">{other}</span>
      </span>
      {props.where !== undefined && <span className="word-where">{props.where}</span>}
    </li>
  )
}
