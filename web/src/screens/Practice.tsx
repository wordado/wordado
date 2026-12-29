import { useClient, useClientSnapshot, visitProgress } from '@wordado/client-data'
import { ChevronLeft, ChevronRight, Layers, ListChecks, Repeat, Shuffle, type LucideIcon } from 'lucide-react'
import { useId } from 'react'
import { localized, useT, type MessageKey } from '../i18n/i18n'
import { MODE_LABEL } from '../labels'
import { Link, type Route } from '../router'
import { useCardEntries } from './CardEntries'
import { practisableCount, usePracticeScope, type ScopeParams } from './practiceScope'

/** The ways to practise one kind at a time, each with a line on what it is. */
const ONE_WAY: readonly { route(scope: ScopeParams): Route; readonly label: MessageKey; readonly hint: MessageKey; readonly icon: LucideIcon }[] = [
  { route: (scope) => ({ name: 'practice-words', mode: 'flashcard', ...scope }), label: MODE_LABEL.flashcard, hint: 'practice.flashcardHint', icon: Layers },
  { route: (scope) => ({ name: 'practice-words', mode: 'multiple_choice', ...scope }), label: MODE_LABEL.multiple_choice, hint: 'practice.choiceHint', icon: ListChecks },
  { route: (scope) => ({ name: 'matching', ...scope }), label: MODE_LABEL.matching, hint: 'practice.matching', icon: Shuffle },
]

/**
 * Extra practice (spec §7.4): outside the schedule, at reduced XP, never touching review state. Over every started
 * word, or over one unit's or one theme's when the path or the themes sent the learner here (`unit`, `theme`); a
 * unit or theme that cannot be practised is ignored. A theme or a unit is practised whole, and
 * says so where that brings words the learner never started. A unit's or a theme's practice also says how far this
 * visit has gone through its words.
 */
export function Practice(props: ScopeParams) {
  const { t, locale } = useT()
  const client = useClient()
  const { states, flags, corpus } = useClientSnapshot()
  const scope = usePracticeScope(props)
  const cardEntries = useCardEntries()
  const cardRows = scope === null ? cardEntries : []
  const cardRowItems = cardRows.map((e) => <PracticeRow key={e.key} route={e.route} label={e.title} hint={e.hint} icon={e.icon} tone={e.tone} />)
  // Read as the screen is shown: the visit's memory changes only in a run, which is another screen.
  const visit = scope && visitProgress(client, scope.scope)
  const params = scope?.params ?? {}
  // Words practice may use, in the scope or over everything: with none, no way to practise is offered.
  const none = (scope ? scope.words : practisableCount(states.keys(), { states, flags, retired: corpus?.retired ?? new Set(), notTaught: corpus?.notTaught ?? new Set() })) === 0
  return (
    <section className="practice" aria-labelledby="practice-title">
      {scope && (
        <Link className="back-link" to={scope.back}>
          <ChevronLeft aria-hidden="true" size={18} />
          {t(scope.backLabel)}
        </Link>
      )}
      <div className="practice-head">
        <h1 id="practice-title">{t('practice.title')}</h1>
        {scope && <p className="practice-scope">{t(scope.label, { title: localized(scope.title, locale, corpus?.l1 ?? '') })}</p>}
        {scope?.skipped && <p className="note practice-skipped">{t('practice.skippedLevel')}</p>}
        {scope && !scope.skipped && scope.unstarted > 0 && <p className="note practice-skipped">{t(scope.scope.kind === 'theme' ? 'practice.wholeTheme' : 'practice.wholeUnit')}</p>}
        <p className="lede">{t('practice.intro')}</p>
      </div>
      {none ? (
        <>
          <p className="panel">{t('practice.noneYet')}</p>
          {cardRows.length > 0 && <ul className="practice-list">{cardRowItems}</ul>}
        </>
      ) : (
        <>
          <div className="panel practice-mixed">
            <div className="practice-mixed-head">
              <span className="practice-icon is-rose" aria-hidden="true">
                <Repeat size={24} strokeWidth={1.75} />
              </span>
              <p>
                <span className="practice-row-title">{t('practice.mixed')}</span>
                <span className="note">{t('practice.mixedHint')}</span>
              </p>
            </div>
            <Link className="button primary study-main" to={{ name: 'practice-words', mode: null, ...params }}>
              {t(scope?.start ?? 'home.practice')}
            </Link>
          </div>
          {visit && (
            <p className="note practice-visit">
              {t('practice.visitSeen', { seen: visit.seen, count: visit.total })}
              {/* Words of the scope that today's session serves: practice leaves them to it, and says where they are. */}
              {visit.inSession > 0 && ` · ${t('practice.visitInSession', { count: visit.inSession })}`}
            </p>
          )}
          <h2 className="practice-one-way">{t('practice.oneWay')}</h2>
          <ul className="practice-list">
            {ONE_WAY.map((way) => (
              <PracticeRow key={way.label} route={way.route(params)} label={t(way.label)} hint={t(way.hint)} icon={way.icon} />
            ))}
            {cardRowItems}
          </ul>
        </>
      )}
    </section>
  )
}

/** One way to practise: the whole row is the link, named by its title and described by its line. */
export function PracticeRow(props: { readonly route: Route; readonly label: string; readonly hint: string; readonly icon: LucideIcon; readonly tone?: string }) {
  const hintId = useId()
  const Icon = props.icon
  return (
    <li className="practice-row">
      <span className={props.tone ? `practice-icon ${props.tone}` : 'practice-icon'} aria-hidden="true">
        <Icon size={22} strokeWidth={1.75} />
      </span>
      <span className="practice-row-text">
        <Link className="practice-row-link" to={props.route} aria-describedby={hintId}>
          {props.label}
        </Link>
        <span className="note" id={hintId}>
          {props.hint}
        </span>
      </span>
      <ChevronRight aria-hidden="true" size={18} className="practice-chevron" />
    </li>
  )
}
