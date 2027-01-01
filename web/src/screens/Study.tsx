import { StudyRun, useClient, useClientSnapshot, type RepeatSeries, type RunKind } from '@wordado/client-data'
import type { Mode, WordId } from '@wordado/core'
import { useEffect, useState } from 'react'
import { useApp } from '../app/context'
import { ProgressBar } from '../app/ProgressBar'
import { errorMessageKey } from '../errors'
import { useT } from '../i18n/i18n'
import { Link } from '../router'
import { RunView } from '../study/RunView'
import { cardsScope, mistakesScope, usePracticeScope, type ScopeParams } from './practiceScope'

/**
 * A session or a practice run (spec §7.4), in one mode or mixed; practice may keep to one unit of the path or one theme
 * (`unit`, `theme`), or to the learner's own cards (`cards`, which a unit or a theme wins over).
 */
export function Study(props: { readonly kind: RunKind; readonly mode: Mode | null; readonly cards?: true | undefined; readonly mistakes?: true | undefined; readonly topic?: string | undefined; readonly deck?: string | undefined; readonly own?: true | undefined } & ScopeParams) {
  const { t } = useT()
  const client = useClient()
  const { env, audio } = useApp()
  const [run, setRun] = useState<StudyRun | null>(null)
  const [error, setError] = useState<string | null>(null)
  // 'Practise more' on an own-cards run and 'Repeat' on every run: the same address, so the run restarts by this count.
  const [round, setRound] = useState(0)
  // 'Repeat': the next round's words and the series they belong to, tied to the run (`runKey`) they came from.
  const [repeat, setRepeat] = useState<{ readonly runKey: string; readonly words: readonly WordId[]; readonly series: RepeatSeries } | null>(null)
  const { kind, mode } = props
  const scope = usePracticeScope(kind === 'practice' ? { unit: props.unit, theme: props.theme } : {})
  // The scope by its parts: the run restarts when the learner moves to another unit or theme, not on every answer.
  const unscoped = kind === 'practice' && props.unit === undefined && props.theme === undefined
  const own = unscoped && props.cards === true ? cardsScope(props.own === true ? { own: true } : { ...(props.topic !== undefined ? { topic: props.topic } : {}), ...(props.deck !== undefined ? { deck: props.deck } : {}) }) : unscoped && props.mistakes === true ? mistakesScope() : null
  const scopeKind = scope?.scope.kind ?? own?.kind
  const scopeId = scope?.scope.id ?? own?.id
  // The installed course by its parts (a new object on every snapshot): a course pack activated mid-run (another
  // device's switch, installed by the watcher) ends this run and starts a fresh one in the new course (spec §5.1).
  const { course } = useClientSnapshot()
  const courseKey = `${course.target}:${course.l1}`
  const runKey = `${courseKey}:${kind}:${mode ?? 'mixed'}:${scopeKind ?? ''}:${scopeId ?? ''}`
  // A repeat is always practice, so it never touches the schedule, also after a session.
  const active = repeat?.runKey === runKey ? repeat : null
  const words = active?.words
  const series = active?.series ?? null
  const runKind: RunKind = words ? 'practice' : kind

  // Another scope, mode or course forgets the series, so going back does not revive it.
  useEffect(() => {
    setRepeat((current) => (current && current.runKey !== runKey ? null : current))
  }, [runKey])

  useEffect(() => {
    let live = true
    setRun(null)
    setError(null)
    void StudyRun.start(client, env, {
      kind: runKind,
      mode,
      ...(words && { words }),
      ...(scopeKind !== undefined && scopeId !== undefined && { scope: { kind: scopeKind, id: scopeId } }),
      cachedClips: () => audio.cachedClips(),
      online: () => audio.streamable(),
    }).then(
      (started) => {
        if (live) setRun(started)
      },
      (err: unknown) => {
        if (live) setError(t(errorMessageKey(err)))
      },
    )
    return () => {
      live = false
    }
    // `courseKey` is a dependency on purpose: the run starts again in the new course.
  }, [client, env, audio, runKind, words, mode, scopeKind, scopeId, courseKey, round])

  // Focus mode hides the navigation, so a run that cannot start offers the way back itself.
  if (error !== null)
    return (
      <section className="study">
        <p role="alert">{t('study.error', { message: error })}</p>
        <Link className="button" to={{ name: 'home' }}>
          {t('home.back')}
        </Link>
      </section>
    )
  // Starting a run swaps in a pack that was fetched earlier and plans the day: nothing here has a size to measure.
  if (!run)
    return (
      <section className="study study-loading">
        <p role="status">{t('study.loading')}</p>
        <ProgressBar label={t('study.loading')} />
      </section>
    )
  return (
    <RunView
      key={`${runKey}:${round}`}
      run={run}
      kind={runKind}
      scope={scope}
      onAgain={
        own
          ? () => {
              setRepeat(null)
              setRound((n) => n + 1)
            }
          : undefined
      }
      series={series}
      onRepeat={(offer) => {
        setRepeat({ runKey, words: offer.words, series: offer.series })
        setRound((n) => n + 1)
      }}
    />
  )
}
