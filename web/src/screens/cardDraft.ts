import { cardTopicKey, type Card, type CardContent, type CardRegister, type CardType } from '@wordado/core'
import { promptFollowsMistake } from '../study/mistakePrompt'
import type { cardOptions } from './cardList'

export type CardFieldName = 'text' | 'meaning' | 'prompt' | 'answer' | 'example' | 'collocations' | 'alsoAccepted' | 'mistake' | 'rule' | 'note' | 'topic'
export type CardValues = Readonly<Record<CardFieldName, string>>

export const EMPTY_VALUES: CardValues = {
  text: '',
  meaning: '',
  prompt: '',
  answer: '',
  example: '',
  collocations: '',
  alsoAccepted: '',
  mistake: '',
  rule: '',
  note: '',
  topic: '',
}

/** The items of a comma-separated field: trimmed, the empty ones left out. */
export const listItems = (value: string): string[] =>
  value
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item !== '')

/** The form values of a stored card. */
export function cardValuesOf(card: Card): CardValues {
  const stored = card.content as unknown as Record<string, unknown>
  const text = (name: CardFieldName): string => {
    const value = stored[name]
    return Array.isArray(value) ? value.join(', ') : typeof value === 'string' ? value : ''
  }
  const values = Object.fromEntries((Object.keys(EMPTY_VALUES) as CardFieldName[]).map((name) => [name, text(name)])) as unknown as CardValues
  // A prompt that is only the default (what the learner said) reads empty: the field means "use what I said".
  return card.content.type === 'error' && promptFollowsMistake(card.content) ? { ...values, prompt: '' } : values
}

/** The content the values make (it does not validate): what is saved, and what the live preview shows. */
export function draftContent(
  type: CardType,
  values: CardValues,
  register: CardRegister | null,
  card: Card | null,
  topics: ReturnType<typeof cardOptions>['topics'],
): CardContent {
  const typed = (name: CardFieldName): string => values[name].trim()
  const stored = (card?.content ?? {}) as unknown as Record<string, unknown>
  // A topic is one line; one that matches an existing topic apart from case and spacing takes that spelling.
  const typedTopic = ((): string => {
    const own = values.topic.trim().replace(/\s+/g, ' ')
    // A topic the learner did not change is saved as stored: it was not typed, so it is not converged.
    if (card && values.topic === cardValuesOf(card).topic) return (stored.topic as string | undefined) ?? own
    return topics.find((topic) => topic.key === cardTopicKey(own))?.label ?? own
  })()
  // An optional field is left out unless it has a value, or had one that is being cleared.
  const optional = (name: CardFieldName, value: string | string[]): Record<string, string | string[]> =>
    value.length > 0 || stored[name] !== undefined ? { [name]: value } : {}
  if (type === 'phrase') {
    return {
      type,
      text: typed('text'),
      meaning: typed('meaning'),
      ...optional('example', typed('example')),
      ...optional('collocations', listItems(values.collocations)),
      ...(register === null ? {} : { register }),
      ...optional('note', typed('note')),
      ...optional('topic', typedTopic),
    }
  }
  return {
    type,
    prompt: typed('prompt') !== '' ? typed('prompt') : typed('mistake'),
    answer: typed('answer'),
    ...optional('alsoAccepted', listItems(values.alsoAccepted)),
    ...optional('mistake', typed('mistake')),
    ...optional('rule', typed('rule')),
    ...optional('example', typed('example')),
    ...optional('note', typed('note')),
    ...optional('topic', typedTopic),
  }
}
