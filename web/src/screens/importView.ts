import { cardTopicKey, compareDecks, deckLabel, type CardFileParse, type CardImportStatus, type ImportPreview, type ParsedCard, type PreviewRow, type WordId } from '@wordado/core'
import { cardCollator } from './cardList'

type Parsed = Extract<CardFileParse, { ok: true }>

export interface ImportRow {
  readonly row: PreviewRow
  readonly card: ParsedCard
}
export interface ImportGroup {
  /** Deck id, topic key (`cardTopicKey`), or '' for none. */
  readonly key: string
  /** null: 'Own cards' (by deck), 'No topic' (by topic), or the one unnamed group. */
  readonly label: string | null
  readonly rows: readonly ImportRow[]
  readonly counts: Partial<Record<CardImportStatus, number>>
}
export interface ImportView {
  readonly by: 'deck' | 'topic' | 'none'
  readonly groups: readonly ImportGroup[]
  readonly skipped: readonly PreviewRow[]
  readonly summary: { readonly added: number; readonly updated: number; readonly unchanged: number; readonly skipped: number }
  readonly action: { readonly kind: 'add' | 'update'; readonly count: number } | null
}

const topicOf = (card: ParsedCard): string | undefined => {
  const topic = card.content.topic?.trim()
  return topic ? topic : undefined
}

/** What the import screen shows for a parse and its preview: rows grouped, the skipped ones apart, and the totals. */
export function importView(
  parse: Parsed,
  preview: ImportPreview,
  choices: { keepBoth: ReadonlySet<WordId>; restore: ReadonlySet<WordId> },
): ImportView {
  const cards = new Map(parse.valid.map((card) => [card.wordId, card]))
  const skipped: PreviewRow[] = []
  const rows: ImportRow[] = []
  const summary = { added: 0, updated: 0, unchanged: 0, skipped: 0 }
  for (const row of preview.rows) {
    const card = cards.get(row.wordId)
    if (card) rows.push({ row, card })
    switch (row.status) {
      case 'new':
      case 'course_match':
        summary.added += 1
        break
      case 'duplicate':
        summary[choices.keepBoth.has(row.wordId) ? 'added' : 'skipped'] += 1
        break
      case 'deleted':
        summary[choices.restore.has(row.wordId) ? 'added' : 'skipped'] += 1
        break
      case 'updated':
        summary.updated += 1
        break
      case 'unchanged':
        summary.unchanged += 1
        break
      case 'invalid':
        summary.skipped += 1
        skipped.push(row)
        break
    }
  }
  const decks = new Set(parse.valid.map((card) => card.deck ?? ''))
  const by: ImportView['by'] = decks.size >= 2 ? 'deck' : parse.valid.some((card) => topicOf(card) !== undefined) ? 'topic' : 'none'

  const groups = new Map<string, { label: string | null; rows: ImportRow[] }>()
  for (const item of rows) {
    let key = ''
    let label: string | null = null
    if (by === 'deck') {
      key = item.card.deck ?? ''
      label = item.card.deck !== undefined ? deckLabel(item.card.deck) : null
    } else if (by === 'topic') {
      const topic = topicOf(item.card)
      if (topic !== undefined) {
        key = cardTopicKey(topic)
        label = topic
      }
    }
    const group = groups.get(key) ?? { label, rows: [] }
    group.rows.push(item)
    groups.set(key, group)
  }
  const list: ImportGroup[] = [...groups].map(([key, group]) => {
    const counts: Partial<Record<CardImportStatus, number>> = {}
    for (const { row } of group.rows) counts[row.status] = (counts[row.status] ?? 0) + 1
    return { key, label: group.label, rows: group.rows, counts }
  })
  list.sort((a, b) => (a.label === null ? 1 : 0) - (b.label === null ? 1 : 0) || (by === 'deck' ? compareDecks(a.key, b.key) : cardCollator.compare(a.label ?? '', b.label ?? '')))

  const action = summary.added > 0 ? { kind: 'add' as const, count: summary.added } : summary.updated > 0 ? { kind: 'update' as const, count: summary.updated } : null
  return { by, groups: list, skipped, summary, action }
}
