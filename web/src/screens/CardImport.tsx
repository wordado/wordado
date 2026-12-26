import { CardImportRefused, useClient, useClientSnapshot, type ImportChoices } from '@wordado/client-data'
import {
  CARD_FILE_MAX,
  CARD_FILE_MAX_BYTES,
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
import { ChevronDown, ChevronLeft, FileUp } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react'
import { ProgressBar } from '../app/ProgressBar'
import { languageInSentence, useT, type MessageKey } from '../i18n/i18n'
import { Link } from '../router'
import { courseIndex } from '../study/wordIndex'
import { importView, type ImportGroup, type ImportRow } from './importView'

type Parsed = Extract<CardFileParse, { ok: true }>
type Refusal = Exclude<CardFileParse, { ok: true }>['reason'] | 'not_one_json'

const REFUSALS: Readonly<Record<Refusal, MessageKey>> = {
  unknown_format: 'cards.import.err.unknownFormat',
  wrong_target: 'cards.import.err.wrongTarget',
  too_large: 'cards.import.err.tooLarge',
  empty: 'cards.import.err.empty',
  not_json: 'cards.import.err.notJson',
  not_one_json: 'cards.import.err.oneFile',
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
  const [over, setOver] = useState(false)
  const [openChoice, setOpenChoice] = useState<ReadonlyMap<string, boolean>>(new Map())
  const input = useRef<HTMLInputElement>(null)
  const area = useRef<HTMLDivElement>(null)
  const [failed, setFailed] = useState<MessageKey | null>(null)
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
  const view = useMemo(() => (parse && preview ? importView(parse, preview, { keepBoth, restore }) : null), [parse, preview, keepBoth, restore])

  const read = async (file: File) => {
    setFailed(null)
    setKeepBoth(new Set())
    setRestore(new Set())
    setOpenChoice(new Map())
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

  const busy = stage.name === 'reading' || stage.name === 'applying'

  const dropped = (files: FileList) => {
    const file = files[0]
    if (files.length !== 1 || !file || (!/\.json$/i.test(file.name) && file.type !== 'application/json')) {
      setStage({ name: 'refused', reason: 'not_one_json' })
      return
    }
    void read(file)
  }

  // A file dropped beside the area is ignored instead of being opened by the browser.
  useEffect(() => {
    const ignore = (event: Event) => event.preventDefault()
    window.addEventListener('dragover', ignore)
    window.addEventListener('drop', ignore)
    return () => {
      window.removeEventListener('dragover', ignore)
      window.removeEventListener('drop', ignore)
    }
  }, [])

  const hasFiles = (event: DragEvent<HTMLElement>) => Array.from(event.dataTransfer.types).includes('Files')

  const apply = async () => {
    if (!parse || !preview || preview.overLimit) return
    setFailed(null)
    setStage({ name: 'applying', parse })
    const choices: ImportChoices = { cards: parse.valid as readonly ParsedCard[], keepBoth, restore }
    try {
      await client.importCards(preview, choices)
      setStage({ name: 'applied' })
    } catch (error) {
      setFailed(error instanceof CardImportRefused ? 'cards.import.overLimit' : 'cards.import.failed')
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

  const row = (status: CardImportStatus, { row: item, card }: ImportRow, position: number) => {
    const content = card.content
    return (
      <li key={`${item.wordId}-${position}`}>
        <span className="word-text">
          <span className="word-head" lang="en">
            {content.type === 'error' ? content.answer : content.text}
          </span>
        </span>
        <span className="note">
          {content.type === 'error' ? content.mistake ? <s className="card-mistake is-wrong">{content.mistake}</s> : content.prompt : content.meaning}
        </span>
        {status !== 'new' && <span className="import-status">{t(GROUPS.find((g) => g.status === status)!.title)}</span>}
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
      </li>
    )
  }

  const groupName = (g: ImportGroup): string =>
    g.label !== null ? g.label : view?.by === 'deck' ? t('cards.ownCards') : view?.by === 'topic' ? t('cards.filter.noTopic') : t('cards.count', { count: g.rows.length })

  const overLimit = preview?.overLimit ?? false
  const areaState = over ? 'over' : stage.name === 'refused' ? 'refused' : 'idle'

  return (
    <section className="setup card-import" aria-labelledby="card-import-title">
      <Link className="back-link" to={{ name: 'cards' }}>
        <ChevronLeft aria-hidden="true" size={18} />
        {t('cards.backToCards')}
      </Link>
      <div className="setup-head">
        <h1 id="card-import-title">{t('cards.import.title')}</h1>
      </div>
      {stage.name === 'applied' ? (
        <div className="panel form-section">
          <p role="status">{t('cards.import.applied')}</p>
          <div className="actions">
            <button type="button" className="button primary" onClick={props.onDone}>
              {t('done.home')}
            </button>
          </div>
        </div>
      ) : (
        <>
          <div
            className="panel card-drop"
            data-state={areaState}
            ref={area}
            onDragEnter={(e) => {
              if (!hasFiles(e)) return
              e.preventDefault()
              e.dataTransfer.dropEffect = 'copy'
              setOver(true)
            }}
            onDragOver={(e) => {
              if (!hasFiles(e)) return
              e.preventDefault()
              e.dataTransfer.dropEffect = 'copy'
              setOver(true)
            }}
            onDragLeave={(e) => {
              if (!area.current?.contains(e.relatedTarget as Node | null)) setOver(false)
            }}
            onDrop={(e) => {
              e.preventDefault()
              setOver(false)
              if (!busy) dropped(e.dataTransfer.files)
            }}
          >
            <p className="card-drop-line">{t('cards.import.drop')}</p>
            {stage.name === 'refused' && (
              <>
                <p role="alert" className="form-error">
                  {t(REFUSALS[stage.reason])}
                </p>
                <p className="note">{t('cards.import.expected', { max: CARD_FILE_MAX, mb: CARD_FILE_MAX_BYTES / 1_000_000 })}</p>
              </>
            )}
            <button type="button" className="button" disabled={busy} onClick={() => input.current?.click()}>
              <FileUp aria-hidden="true" size={18} />
              {t('cards.import.choose')}
            </button>
            <input
              type="file"
              className="visually-hidden"
              tabIndex={-1}
              aria-hidden="true"
              accept=".json,application/json"
              ref={input}
              disabled={busy}
              onChange={(e) => {
                const file = e.target.files?.[0]
                e.target.value = ''
                if (file) void read(file)
              }}
            />
          </div>
          {stage.name === 'reading' && <ProgressBar label={t('cards.import.parsing')} />}
          {parse && preview && view && (
            <div className="panel form-section card-import-preview">
              {preview.l1Mismatch && <p className="note">{t('cards.import.l1Mismatch', { file: languageInSentence(parse.l1, locale), course: languageInSentence(l1, locale) })}</p>}
              {preview.overLimit && (
                <p role="alert" className="form-error">
                  {t('cards.import.overLimit', { count: preview.liveAfter, max: MAX_PERSONAL_CARDS })}
                </p>
              )}
              {failed && (
                <p role="alert" className="form-error">
                  {t(failed, { count: preview.liveAfter, max: MAX_PERSONAL_CARDS })}
                </p>
              )}
              <h2>{t('cards.import.cardsHeading')}</h2>
              {view.groups.map((g, i) => {
                const isOpen = openChoice.get(g.key) ?? (parse.valid.length <= 50 || i === 0)
                const counts = GROUPS.filter(({ status }) => g.counts[status]).map(({ status, title }) => t('cards.import.statusCount', { status: t(title), count: g.counts[status]! }))
                return (
                  <section key={g.key} className="import-group" aria-labelledby={`import-group-${i}`}>
                    <h3 id={`import-group-${i}`} className="level-heading">
                      <button type="button" className="level-toggle" aria-expanded={isOpen} aria-controls={`import-rows-${i}`} onClick={() => setOpenChoice((prev) => new Map(prev).set(g.key, !isOpen))}>
                        <span className="import-group-name">{groupName(g)}</span>
                        <span className="level-summary">
                          <span className="note">{counts.join(' · ')}</span>
                        </span>
                        <ChevronDown aria-hidden="true" size={20} className="level-chevron" />
                      </button>
                    </h3>
                    {isOpen && (
                      <ul className="unit-words import-words" id={`import-rows-${i}`}>
                        {g.rows.map((item, position) => row(item.row.status, item, position))}
                      </ul>
                    )}
                  </section>
                )
              })}
              <h2>{t('cards.import.summary')}</h2>
              <ul className="import-summary">
                {([
                  ['sumAdded', view.summary.added, true],
                  ['sumUpdated', view.summary.updated, false],
                  ['sumUnchanged', view.summary.unchanged, false],
                  ['sumSkipped', view.summary.skipped, false],
                ] as const).map(([key, count, always]) =>
                  count > 0 || always ? <li key={key}>{t(`cards.import.${key}`, { count })}</li> : null,
                )}
              </ul>
              {view.skipped.length > 0 && (
                <>
                  <h2>{t('cards.import.group.invalid')}</h2>
                  <ul>
                    {view.skipped.map((item, position) => (
                      <li key={`${item.wordId}-${position}`}>{invalidLabel(item, position)}</li>
                    ))}
                  </ul>
                </>
              )}
              {stage.name === 'applying' && <ProgressBar label={t('cards.import.applying')} />}
            </div>
          )}
          <div className="actions">
            {parse && view?.action && (
              <button type="button" className="button primary" disabled={stage.name === 'applying' || overLimit} onClick={() => void apply()}>
                {t(view.action.kind === 'add' ? 'cards.import.add' : 'cards.import.update', { count: view.action.count })}
              </button>
            )}
            {parse && !view?.action && <p className="note">{t('cards.import.nothing')}</p>}
            <button type="button" className="button" onClick={props.onCancel}>
              {t('cards.import.cancel')}
            </button>
          </div>
        </>
      )}
    </section>
  )
}
