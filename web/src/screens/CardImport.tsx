import { CardImportRefused, useClient, useClientSnapshot, type ImportChoices } from '@wordado/client-data'
import {
  cardMatchText,
  foldText,
  MAX_PERSONAL_CARDS,
  parseCardFile,
  previewImport,
  type CardFileParse,
  type CardImportStatus,
  type ExistingCard,
  type ParsedCard,
  type PreviewRow,
  type WordId,
} from '@wordado/core'
import { useEffect, useMemo, useState } from 'react'
import { ProgressBar } from '../app/ProgressBar'
import { languageInSentence, useT, type MessageKey } from '../i18n/i18n'
import { courseIndex } from '../study/wordIndex'

type Parsed = Extract<CardFileParse, { ok: true }>
type Refusal = Exclude<CardFileParse, { ok: true }>['reason']

const REFUSALS: Readonly<Record<Refusal, MessageKey>> = {
  unknown_format: 'cards.import.err.unknownFormat',
  wrong_target: 'cards.import.err.wrongTarget',
  too_large: 'cards.import.err.tooLarge',
  empty: 'cards.import.err.empty',
  not_json: 'cards.import.err.notJson',
}

/** The groups of the preview, in the order they are shown. */
const GROUPS: readonly { readonly status: CardImportStatus; readonly title: MessageKey }[] = [
  { status: 'new', title: 'cards.import.group.new' },
  { status: 'updated', title: 'cards.import.group.updated' },
  { status: 'course_match', title: 'cards.import.group.courseMatch' },
  { status: 'duplicate', title: 'cards.import.group.duplicate' },
  { status: 'deleted', title: 'cards.import.group.deleted' },
  { status: 'unchanged', title: 'cards.import.group.unchanged' },
  { status: 'invalid', title: 'cards.import.group.invalid' },
]

type Stage =
  | { readonly name: 'choose' }
  | { readonly name: 'reading' }
  | { readonly name: 'refused'; readonly reason: Refusal }
  | { readonly name: 'preview'; readonly parse: Parsed }
  | { readonly name: 'applying'; readonly parse: Parsed }
  | { readonly name: 'applied' }

/** The words of a headword, folded and joined as the course index holds them: what a card's text is matched against. */
const words = (text: string): string => foldText(text).split(/[^\p{L}\p{N}]+/u).filter((token) => token !== '').join(' ')

/**
 * Importing a cards file (spec: personal cards §5.3): choose a file, see what it would do grouped by what happens to
 * each card, then apply it in one step. Nothing is written before Apply. `deleted` is what the learner deleted before
 * (word ID to revision): the snapshot holds live cards only. The shell decides where Done and Cancel lead.
 */
export function CardImport(props: { readonly onDone: () => void; readonly onCancel: () => void; readonly deleted?: ReadonlyMap<WordId, number> }) {
  const { t, locale } = useT()
  const client = useClient()
  const { cards, corpus, l1 } = useClientSnapshot()
  const [stage, setStage] = useState<Stage>({ name: 'choose' })
  const [keepBoth, setKeepBoth] = useState<ReadonlySet<WordId>>(new Set())
  const [restore, setRestore] = useState<ReadonlySet<WordId>>(new Set())
  const [failed, setFailed] = useState<MessageKey | null>(null)
  const allowed = client.canUse('capture.import')
  const parse = stage.name === 'preview' || stage.name === 'applying' ? stage.parse : null

  const heads = useMemo(() => {
    const byHead = new Map<string, string>()
    if (corpus) for (const word of courseIndex(corpus).words) if (!byHead.has(word.head)) byHead.set(word.head, word.entryId)
    return byHead
  }, [corpus])
  // The cards deleted before, read from the device once: the snapshot holds live cards only.
  const [stored, setStored] = useState<ReadonlyMap<WordId, number>>(new Map())
  useEffect(() => {
    let live = true
    void client.deletedCards().then((found) => {
      if (live) setStored(found)
    })
    return () => {
      live = false
    }
  }, [client])
  const deleted = props.deleted ?? stored
  const existing = useMemo(() => {
    const map = new Map<WordId, ExistingCard>()
    for (const [wordId, revision] of deleted) map.set(wordId, { revision, deleted: true, text: '' })
    for (const [wordId, card] of cards) map.set(wordId, { revision: card.revision, deleted: false, text: cardMatchText(card.content), type: card.content.type })
    return map
  }, [cards, deleted])
  const preview = useMemo(
    () => (parse ? previewImport(parse, { existing, courseText: (text) => heads.get(words(text)) ?? null, foldText, keepBoth, restore }) : null),
    [parse, existing, heads, keepBoth, restore],
  )
  const texts = useMemo(() => new Map((parse?.valid ?? []).map((card) => [card.wordId, cardMatchText(card.content)])), [parse])

  const choose = async (file: File | undefined) => {
    if (!file) return
    setFailed(null)
    setKeepBoth(new Set())
    setRestore(new Set())
    setStage({ name: 'reading' })
    let json: unknown
    try {
      json = JSON.parse(await file.text())
    } catch {
      setStage({ name: 'refused', reason: 'not_json' })
      return
    }
    const result = parseCardFile(json, { byteLength: file.size, learnerL1: l1 })
    setStage(result.ok ? { name: 'preview', parse: result } : { name: 'refused', reason: result.reason })
  }

  const apply = async () => {
    if (!parse || !preview || preview.overLimit) return
    setFailed(null)
    setStage({ name: 'applying', parse })
    const choices: ImportChoices = { cards: parse.valid as readonly ParsedCard[], keepBoth, restore }
    try {
      await client.importCards(preview, choices)
      setStage({ name: 'applied' })
    } catch (error) {
      setFailed(error instanceof CardImportRefused && error.reason === 'not_allowed' ? 'cards.import.needsPlus' : error instanceof CardImportRefused ? 'cards.import.overLimit' : 'cards.import.err.notJson')
      setStage({ name: 'preview', parse })
    }
  }

  const toggle = (set: ReadonlySet<WordId>, wordId: WordId, on: boolean): ReadonlySet<WordId> => {
    const next = new Set(set)
    if (on) next.add(wordId)
    else next.delete(wordId)
    return next
  }

  const invalidLabel = (row: PreviewRow, position: number): string => {
    const issue = parse?.invalid[position]
    const index = issue ? issue.index + 1 : row.wordId.slice(2)
    return t('cards.import.invalidReason', { index, reason: row.reason ?? '' })
  }

  const row = (status: CardImportStatus, item: PreviewRow, position: number) => (
    <li key={`${item.wordId}-${position}`}>
      {status === 'invalid' ? (
        invalidLabel(item, position)
      ) : (
        <>
          <span>{texts.get(item.wordId) ?? ''}</span>
          {status === 'duplicate' && (
            <label className="check">
              <input type="checkbox" checked={keepBoth.has(item.wordId)} onChange={(e) => setKeepBoth(toggle(keepBoth, item.wordId, e.target.checked))} />
              <span>{t('cards.import.keepBoth')}</span>
            </label>
          )}
          {status === 'deleted' && (
            <label className="check">
              <input type="checkbox" checked={restore.has(item.wordId)} onChange={(e) => setRestore(toggle(restore, item.wordId, e.target.checked))} />
              <span>{t('cards.import.restore')}</span>
            </label>
          )}
        </>
      )}
    </li>
  )

  return (
    <section className="setup card-import" aria-labelledby="card-import-title">
      <div className="setup-head">
        <h1 id="card-import-title">{t('cards.import.title')}</h1>
      </div>
      <div className="panel form-section">
        {!allowed ? (
          <p className="note">{t('cards.import.needsPlus')}</p>
        ) : stage.name === 'applied' ? (
          <>
            <p role="status">{t('cards.import.applied')}</p>
            <div className="actions">
              <button type="button" className="button primary" onClick={props.onDone}>
                {t('done.home')}
              </button>
            </div>
          </>
        ) : (
          <>
            <label className="field">
              <span>{t('cards.import.choose')}</span>
              <input type="file" accept=".json,application/json" disabled={stage.name === 'reading' || stage.name === 'applying'} onChange={(e) => void choose(e.target.files?.[0])} />
            </label>
            {stage.name === 'reading' && <ProgressBar label={t('cards.import.parsing')} />}
            {stage.name === 'refused' && (
              <p role="alert" className="note">
                {t(REFUSALS[stage.reason])}
              </p>
            )}
            {parse && preview && (
              <>
                {preview.l1Mismatch && <p className="note">{t('cards.import.l1Mismatch', { file: languageInSentence(parse.l1, locale), course: languageInSentence(l1, locale) })}</p>}
                {preview.overLimit && (
                  <p role="alert" className="note">
                    {t('cards.import.overLimit', { count: preview.liveAfter, max: MAX_PERSONAL_CARDS })}
                  </p>
                )}
                {failed && (
                  <p role="alert" className="note">
                    {t(failed, { count: preview.liveAfter, max: MAX_PERSONAL_CARDS })}
                  </p>
                )}
                {GROUPS.map(({ status, title }) => {
                  const rows = preview.rows.filter((item) => item.status === status)
                  if (rows.length === 0) return null
                  return (
                    <section key={status} aria-labelledby={`card-import-${status}`}>
                      <h2 id={`card-import-${status}`}>
                        {t(title)} ({rows.length})
                      </h2>
                      <ul>{rows.map((item, position) => row(status, item, position))}</ul>
                    </section>
                  )
                })}
                {stage.name === 'applying' && <ProgressBar label={t('cards.import.apply')} />}
              </>
            )}
          </>
        )}
        {stage.name !== 'applied' && (
          <div className="actions">
            {parse && (
              <button type="button" className="button primary" disabled={stage.name === 'applying' || !preview || preview.overLimit} onClick={() => void apply()}>
                {t('cards.import.apply')}
              </button>
            )}
            <button type="button" className="button" onClick={props.onCancel}>
              {t('cards.import.cancel')}
            </button>
          </div>
        )}
      </div>
    </section>
  )
}
