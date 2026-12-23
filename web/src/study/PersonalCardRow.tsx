import type { Card } from '@wordado/core'
import type { ReactNode } from 'react'

/** What a card is shown by in a list: its phrase or prompt, and what explains it (the meaning or the answer). */
const faces = ({ content }: Card): { readonly head: string; readonly other: string } =>
  content.type === 'phrase' ? { head: content.text, other: content.meaning } : { head: content.prompt, other: content.answer }

/**
 * One of the learner's own cards in a list of found words (the search): the same row as `WordRow`, without its
 * listen button, its standing or its ⋯ menu, so there is no "Report this word": a card is the learner's, not the
 * course's. `where` is the line under it. The row takes focus when "Show more" adds it, as the course's rows do by
 * their buttons. The card's text is shown as text, never as markup.
 */
export function PersonalCardRow(props: { readonly card: Card; readonly where?: ReactNode }) {
  const { head, other } = faces(props.card)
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
