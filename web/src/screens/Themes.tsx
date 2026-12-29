import { useClient, useClientSnapshot } from '@wordado/client-data'
import { corpusWordId, deckLabel, levelIndex, offeredThemes, searchIndex, searchThemes, themeEntries, trialThemes, type Corpus, type CorpusEntry, type Theme, type ThemeSearch } from '@wordado/core'
import { Layers, Lock, NotebookPen, Pencil, Search, TriangleAlert } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { errorMessageKey } from '../errors'
import { localized, useT, type MessageKey } from '../i18n/i18n'
import { Link, OWN_CARDS_GROUP } from '../router'
import { Translation } from '../study/Headword'
import { ThemeIcon } from '../themes/icons'
import { useCardStats, type CardStats, type DeckProgress } from './cardStats'
import { scopeWords } from './practiceScope'

/** Where a theme stands for the learner: the one chosen, one with a started word, or one not started. */
type ThemeGroup = 'now' | 'studied' | 'new'

const GROUP_TITLE: Readonly<Record<ThemeGroup, MessageKey>> = { now: 'themes.active', studied: 'themes.groupStudied', new: 'themes.groupNew' }

/** How many of a theme's matching words a card names, and how many words of no theme the line under the results does. */
const MATCHES_SHOWN = 3
const UNTHEMED_SHOWN = 5

/**
 * Theme collections (spec §8.9): choosing one puts its words first; nothing else changes. The themes stand in three
 * groups — the one being studied, those with a started word, the rest — so the learner sees which is chosen, which
 * are under way, and that choosing another replaces the choice. The groups are about the plan; any theme can be
 * practised whole, whichever group it stands in.
 *
 * A search keeps only the themes it finds — by name, or by a word, translation or sense note of theirs — in one
 * list, best match first, each card naming the words that matched.
 */
export function Themes() {
  const { t, locale } = useT()
  const client = useClient()
  const { corpus, settings, states } = useClientSnapshot()
  // What the last choice did, for a screen reader: the card it concerns has just moved to another group.
  const [announcement, setAnnouncement] = useState('')
  // The theme whose card moved and takes the focus its button had.
  const [moved, setMoved] = useState<string | null>(null)
  const stats = useCardStats()
  // Deck toggles run one after another, each reading the list as the last save left it, so two quick clicks both stay.
  const queue = useRef<Promise<void>>(Promise.resolve())
  const [query, setQuery] = useState('')
  const index = useMemo(() => (corpus ? searchIndex(corpus) : null), [corpus])
  if (!corpus || !index) return null
  const trial = corpus.trial !== null
  const offered = offeredThemes(corpus)
  const active = settings.activeTheme
  const choose = (theme: Theme | null, movedId: string | null) =>
    void client.updateSettings({ activeTheme: theme?.themeId ?? null }).then(() => {
      setAnnouncement(theme ? t('themes.nowStudying', { name: localized(theme.name, locale, corpus.l1) }) : t('themes.noneChosen'))
      setMoved(movedId)
    })
  // The same count as each card's bar: every started word that is taught, set aside or not.
  const started = (theme: Theme) => themeEntries(corpus, theme.themeId).some((e) => e.taught && states.has(corpusWordId(e.entryId)))
  const groupOf = (theme: Theme): ThemeGroup => (theme.themeId === active ? 'now' : started(theme) ? 'studied' : 'new')
  const result = searchThemes(index, query)
  const foundText = (found: ThemeSearch, typed: string) =>
    found.themes.length === 0 ? t('themes.searchNone', { query: typed.trim() }) : t('themes.searchFound', { count: found.themes.length })
  const search = (next: string) => {
    setQuery(next)
    const found = searchThemes(index, next)
    setAnnouncement(found ? foundText(found, next) : '')
  }
  // Within a group the themes keep the pack's order.
  const inGroup = (group: ThemeGroup) => offered.filter((theme) => groupOf(theme) === group)

  // The decks that still have cards, so a name left by deleted cards is dropped on the way (the list stays short).
  const toggleDeck = (deck: string, study: boolean) => {
    const run = async () => {
      const current = client.snapshot.settings.studyDecks
      const others = stats.decks.filter((d) => d.deck !== deck && current.includes(d.deck)).map((d) => d.deck)
      try {
        await client.updateSettings({ studyDecks: study ? [...others, deck] : others })
        setAnnouncement(t(study ? 'cards.deckStudySaid' : 'cards.deckStoppedSaid', { deck: deckLabel(deck) }))
        setMoved(`deck:${deck}`)
      } catch (err) {
        setAnnouncement(t('settings.saveFailed', { message: t(errorMessageKey(err)) }))
      }
    }
    queue.current = queue.current.then(run)
    return queue.current
  }
  const deckCard = (deck: DeckProgress, inStudy: boolean) => (
    <DeckCard key={deck.deck} deck={deck} inStudy={inStudy} {...(inStudy ? {} : { heading: 'h4' as const })} focus={moved === `deck:${deck.deck}`} onFocused={() => setMoved(null)} onToggle={() => void toggleDeck(deck.deck, !inStudy)} />
  )

  const themeCards = (themes: readonly Theme[], group: ThemeGroup, heading?: 'h4') =>
    themes.map((theme) => (
      <ThemeCard
        key={theme.themeId}
        theme={theme}
        group={group}
        {...(heading ? { heading } : {})}
        focus={moved === theme.themeId}
        onFocused={() => setMoved(null)}
        onChoose={() => choose(theme, theme.themeId)}
        onClear={() => choose(null, theme.themeId)}
      />
    ))

  const section = (group: ThemeGroup, opts: { ruled?: boolean; decks?: boolean } = {}) => {
    const themes = inGroup(group)
    // The first group is always there, to say when no theme is chosen; the others only with themes in them.
    const decks = group === 'now' && opts.decks ? stats.decks.filter((d) => d.inDailyStudy) : []
    if (themes.length === 0 && group !== 'now') return null
    return (
      <section className={`theme-group theme-group-${group}${opts.ruled ? ' is-ruled' : ''}`} aria-labelledby={`themes-${group}`}>
        <h2 id={`themes-${group}`}>{t(GROUP_TITLE[group])}</h2>
        {themes.length === 0 && <p className="note theme-none-chosen">{t('themes.noneChosen')}</p>}
        {(themes.length > 0 || decks.length > 0) && (
          <ul className="theme-grid">
            {themeCards(themes, group)}
            {decks.map((deck) => deckCard(deck, true))}
          </ul>
        )}
      </section>
    )
  }

  const words = (studied: readonly Theme[], fresh: readonly Theme[]) => {
    if (studied.length === 0 && fresh.length === 0) return null
    return (
      <section className="theme-group theme-group-words is-ruled" aria-labelledby="themes-words">
        <h2 id="themes-words">{t('themes.words')}</h2>
        {studied.length > 0 && (
          <>
            <h3 className="theme-subgroup" id="themes-studied">
              {t('themes.groupStudied')}
            </h3>
            <ul className="theme-grid">{themeCards(studied, 'studied', 'h4')}</ul>
          </>
        )}
        {fresh.length > 0 && (
          <>
            <h3 className="theme-subgroup" id="themes-new">
              {t('themes.groupNew')}
            </h3>
            <ul className="theme-grid">{themeCards(fresh, 'new', 'h4')}</ul>
          </>
        )}
      </section>
    )
  }

  return (
    <section className="themes-page" aria-labelledby="themes-title">
      <div className="themes-head">
        <h1 id="themes-title">{t('themes.title')}</h1>
        {/* A trial says what the account adds; it has no search, its one theme and the closed cards being few (#244, #290). */}
        <p className="lede">
          {trial ? (
            <>
              {t('trial.themes')} <Link to={{ name: 'signin' }}>{t('banner.demoCreate')}</Link>
            </>
          ) : (
            t('themes.intro')
          )}
        </p>
        {!trial && offered.length > 0 && (
          <form role="search" className="themes-search" onSubmit={(e) => e.preventDefault()}>
            <label className="visually-hidden" htmlFor="themes-search">
              {t('themes.search')}
            </label>
            <Search aria-hidden="true" size={18} />
            <input
              id="themes-search"
              type="search"
              value={query}
              placeholder={t('themes.searchPlaceholder')}
              autoComplete="off"
              onChange={(e) => search(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== 'Escape' || query === '') return
                e.preventDefault()
                search('')
              }}
            />
          </form>
        )}
        {!trial && <CardsInvite />}
      </div>
      <p className="visually-hidden" role="status">
        {announcement}
      </p>
      {/* A trial has no path to go back to a theme from: a stale choice is not offered a way out (#290). */}
      {!trial && active !== null && !offered.some((theme) => theme.themeId === active) && (
        <button type="button" className="button" onClick={() => choose(null, null)}>
          {t('themes.clear')}
        </button>
      )}
      {trial && offered.length === 0 && <TrialCardsTeaser />}
      {offered.length === 0 ? (
        trial ? (
          <TrialClosedThemes corpus={corpus} />
        ) : (
          <p className="panel">{t('themes.none')}</p>
        )
      ) : trial ? (
        <>
          {section('now')}
          <TrialCardsTeaser />
          {section('studied')}
          {section('new')}
          <TrialClosedThemes corpus={corpus} titled />
        </>
      ) : result ? (
        <section className="theme-group theme-results" aria-labelledby="themes-found">
          <h2 id="themes-found">{foundText(result, query)}</h2>
          {result.themes.length === 0 ? (
            <button type="button" className="button" onClick={() => search('')}>
              {t('themes.searchClear')}
            </button>
          ) : (
            <ul className="theme-grid">
              {result.themes.map(({ theme, entries }) => (
                <ThemeCard
                  key={theme.themeId}
                  theme={theme}
                  group={groupOf(theme)}
                  matches={entries}
                  query={query.trim()}
                  focus={moved === theme.themeId}
                  onFocused={() => setMoved(null)}
                  onChoose={() => choose(theme, theme.themeId)}
                  onClear={() => choose(null, theme.themeId)}
                />
              ))}
            </ul>
          )}
          {result.unthemed.length > 0 && (
            <p className="note theme-unthemed">
              {/* The words of no theme are found by the search for the whole course, with the same query. */}
              <Link to={{ name: 'search', q: query.trim() }}>
                {t('themes.searchNoTheme')}{' '}
                {result.unthemed.slice(0, UNTHEMED_SHOWN).map((entry, i) => (
                  <span key={entry.entryId}>
                    {i > 0 && ', '}
                    <MatchedWord entry={entry} lang={corpus.l1} />
                  </span>
                ))}
                {result.unthemed.length > UNTHEMED_SHOWN && `, ${t('themes.searchMore', { count: result.unthemed.length - UNTHEMED_SHOWN })}`}
              </Link>
            </p>
          )}
        </section>
      ) : (
        stats.total === 0 ? (
          <>
            {section('now', { ruled: true })}
            {section('studied')}
            {section('new')}
          </>
        ) : (
          <>
            {section('now', { decks: true })}
            <MyDecksGroup stats={stats} restingDecks={stats.decks.filter((d) => !d.inDailyStudy).map((d) => deckCard(d, false))} />
            {words(inGroup('studied'), inGroup('new'))}
          </>
        )
      )}
    </section>
  )
}

/** A learner with no cards gets one quiet row to start with, not a group of empty cards. */
function CardsInvite() {
  const { t } = useT()
  const stats = useCardStats()
  if (stats.total > 0) return null
  return (
    <p className="note themes-cards-empty">
      <NotebookPen aria-hidden="true" size={18} />
      <span>
        <Link to={{ name: 'card-new' }}>{t('cards.addOwn')}</Link>
        {' · '}
        <Link to={{ name: 'card-import' }}>{t('cards.importDeck')}</Link>
      </span>
    </p>
  )
}

function StartedBar(props: { readonly name: string; readonly caption: string; readonly started: number; readonly total: number }) {
  const { name, caption, started, total } = props
  return (
    <div className="theme-progress">
      <div className="bar" role="progressbar" aria-label={`${name}: ${caption}`} aria-valuemin={0} aria-valuemax={total} aria-valuenow={started}>
        <span style={{ width: `${total > 0 ? (100 * started) / total : 0}%` }} />
      </div>
      <p className="note">{caption}</p>
    </div>
  )
}

/** Under My decks, "Your cards" (My cards, the mistakes, the learner's own) and "Imported decks" (the decks not in daily study): plain cards, all of them. */
function MyDecksGroup(props: { readonly stats: CardStats; readonly restingDecks: readonly React.ReactElement[] }) {
  const { t } = useT()
  const { stats } = props
  const own = stats.own
  const title = t('cards.title')
  const meta = (count: number, due: number) => [t('cards.count', { count }), ...(due > 0 ? [t('cards.dueToday', { count: due })] : [])].join(' · ')
  return (
    <section className="theme-group theme-group-mine is-ruled" aria-labelledby="themes-mine">
      <h2 id="themes-mine">{t('themes.myDecks')}</h2>
      <h3 className="theme-subgroup" id="themes-yours">
        {t('themes.yourCards')}
      </h3>
      <ul className="theme-grid">
        <li className="panel theme-card is-studied">
          <span className="theme-icon" aria-hidden="true">
            <NotebookPen size={24} />
          </span>
          <div className="theme-text">
            <h4>
              <Link to={{ name: 'cards' }}>{title}</Link>
            </h4>
            <p className="note">{meta(stats.total, stats.due)}</p>
          </div>
          <StartedBar name={title} caption={t('cards.started', { started: stats.started, count: stats.total })} started={stats.started} total={stats.total} />
          <div className="theme-actions">
            <Link className="button theme-practise" to={{ name: 'practice-words', mode: null, cards: true }} aria-label={t('cards.practiseNamed', { name: title })}>
              {t('cards.practiseMistakes')}
            </Link>
            <Link className="button theme-next is-quiet" to={{ name: 'cards' }}>
              {t('cards.open')}
            </Link>
          </div>
        </li>
        {stats.mistakes > 0 && (
          <li className="panel theme-card is-studied">
            <span className="theme-icon is-amber" aria-hidden="true">
              <TriangleAlert size={24} />
            </span>
            <div className="theme-text">
              <h4>{t('cards.mistakeHunt')}</h4>
              <p className="note">{[t('cards.mistakesCount', { count: stats.mistakes }), ...(stats.mistakesDue > 0 ? [t('cards.dueToday', { count: stats.mistakesDue })] : [])].join(' · ')}</p>
            </div>
            <StartedBar name={t('cards.mistakeHunt')} caption={t('cards.mistakesStarted', { started: stats.mistakesStarted, count: stats.mistakes })} started={stats.mistakesStarted} total={stats.mistakes} />
            <div className="theme-actions">
              <Link className="button theme-practise" to={{ name: 'practice-words', mode: null, mistakes: true }} aria-label={t('cards.practiseNamed', { name: t('cards.mistakeHunt') })}>
                {t('cards.practiseMistakes')}
              </Link>
            </div>
          </li>
        )}
        {own.total > 0 && (
          <li className="panel theme-card is-studied">
            <span className="theme-icon" aria-hidden="true">
              <Pencil size={24} />
            </span>
            <div className="theme-text">
              <h4>
                <Link to={{ name: 'cards', group: OWN_CARDS_GROUP }}>{t('cards.ownCards')}</Link>
              </h4>
              <p className="note">{`${t('cards.count', { count: own.total })} · ${t('cards.addedByYou')}`}</p>
              <p className="note">{t('cards.alwaysInStudy')}</p>
            </div>
            <StartedBar name={t('cards.ownCards')} caption={t('cards.started', { started: own.started, count: own.total })} started={own.started} total={own.total} />
            <div className="theme-actions">
              <Link className="button theme-practise" to={{ name: 'practice-words', mode: null, cards: true, own: true }} aria-label={t('cards.practiseNamed', { name: t('cards.ownCards') })}>
                {t('cards.practiseMistakes')}
              </Link>
              <Link className="button theme-next is-quiet" to={{ name: 'cards', group: OWN_CARDS_GROUP }} aria-label={t('cards.openNamed', { name: t('cards.ownCards') })}>
                {t('cards.openGroup')}
              </Link>
            </div>
          </li>
        )}
      </ul>
      {props.restingDecks.length > 0 && (
        <>
          <h3 className="theme-subgroup" id="themes-imported">
            {t('themes.importedDecks')}
          </h3>
          <ul className="theme-grid">{props.restingDecks}</ul>
        </>
      )}
    </section>
  )
}

/** An imported deck: in daily study it brings new cards and stands under Studying now; otherwise it waits in My decks. */
function DeckCard(props: { readonly deck: DeckProgress; readonly inStudy: boolean; readonly heading?: 'h3' | 'h4'; readonly focus: boolean; onFocused(): void; onToggle(): void }) {
  const { t } = useT()
  const { deck, inStudy, focus, onFocused } = props
  const name = deckLabel(deck.deck)
  const Heading = props.heading ?? 'h3'
  const title = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (!focus) return
    title.current?.focus()
    onFocused()
  }, [focus, onFocused])
  const practise = (quiet: boolean) => (
    <Link className={`button ${quiet ? 'theme-next is-quiet' : 'theme-practise'}`} to={{ name: 'practice-words', mode: null, cards: true, deck: deck.deck }} aria-label={t('cards.practiseDeckNamed', { name })}>
      {t('cards.practiseDeckShort')}
    </Link>
  )
  return (
    <li className={`panel theme-card is-${inStudy ? 'active' : 'studied'}`}>
      <span className="theme-icon is-neutral" aria-hidden="true">
        <Layers size={24} />
      </span>
      <div className="theme-text">
        {inStudy && (
          <p className="theme-active">
            <span aria-hidden="true">✓ </span>
            {t('themes.active')}
          </p>
        )}
        <Heading ref={title} tabIndex={-1}>
          <Link to={{ name: 'cards', group: { deck: deck.deck } }}>{name}</Link>
        </Heading>
        <p className="note">{`${t('cards.count', { count: deck.total })} · ${t('cards.imported')}`}</p>
      </div>
      <StartedBar name={name} caption={t('cards.started', { started: deck.started, count: deck.total })} started={deck.started} total={deck.total} />
      <div className="theme-actions">
        {inStudy ? practise(false) : null}
        {inStudy ? (
          <button type="button" className="button theme-next is-quiet" aria-label={t('cards.deckStopNamed', { deck: name })} onClick={props.onToggle}>
            {t('cards.deckStop')}
          </button>
        ) : (
          <>
            <button type="button" className="button theme-practise" aria-label={t('cards.deckStudyNamed', { deck: name })} onClick={props.onToggle}>
              {t('cards.deckStudy')}
            </button>
            {practise(true)}
          </>
        )}
      </div>
    </li>
  )
}

/** A trial cannot keep cards: one locked card says what an account adds. */
function TrialCardsTeaser() {
  const { t } = useT()
  return (
    <ul className="theme-grid themes-trial-cards">
      <li className="panel theme-card is-new is-mine">
        <span className="theme-icon" aria-hidden="true">
          <NotebookPen size={24} />
        </span>
        <div className="theme-text">
          <h2>{t('cards.title')}</h2>
          <p className="note">{t('cards.trialNote')}</p>
          <p className="theme-tag">
            <Lock aria-hidden="true" size={14} />
            {t('trial.themeTag')}
          </p>
          <p className="note">
            <Link to={{ name: 'signin' }}>{t('banner.demoCreate')}</Link>
          </p>
        </div>
      </li>
    </ul>
  )
}

/**
 * The themes a trial only shows (#244): the rest of the course's, each with its size there, to look at. They have no
 * page and no button; the way on is an account. A trial pack built before the sizes names none: nothing is listed.
 * The theme a trial opens is not here: it stands as a course card above (#290).
 */
function TrialClosedThemes(props: { readonly corpus: Corpus; /** Under the open theme's group: the list says what it is, not to read as part of that group. */ readonly titled?: boolean }) {
  const { t, locale } = useT()
  const { corpus } = props
  const themes = trialThemes(corpus)
  if (themes.length === 0) return null
  // Under a title of its own the names are one level lower.
  const Name = props.titled ? 'h3' : 'h2'
  const list = (
    <ul className="theme-grid">
      {themes.map(({ theme, words }) => (
        <li key={theme.themeId} className="panel theme-card is-new">
          <span className="theme-icon" aria-hidden="true">
            <ThemeIcon themeId={theme.themeId} size={24} />
          </span>
          <div className="theme-text">
            <Name>{localized(theme.name, locale, corpus.l1)}</Name>
            <p className="note">{localized(theme.description, locale, corpus.l1)}</p>
            <p className="note">{t('path.words', { count: words })}</p>
            {/* Under the "With an account" heading the tag would be read out once per card; it stays to be seen. */}
            <p className="theme-tag" aria-hidden={props.titled ? 'true' : undefined}>
              <Lock aria-hidden="true" size={14} />
              {t('trial.themeTag')}
            </p>
          </div>
        </li>
      ))}
    </ul>
  )
  if (!props.titled) return list
  return (
    <section className="theme-group" aria-labelledby="themes-closed">
      <h2 id="themes-closed">{t('gives.title')}</h2>
      {list}
    </section>
  )
}

/** A word a search found: the course-language word, then its translation and sense note. */
function MatchedWord(props: { readonly entry: CorpusEntry; readonly lang: string }) {
  const { corpus } = useClientSnapshot()
  return (
    <>
      <span lang={corpus?.target ?? 'en'} className="word-head">
        {props.entry.headword}
      </span>{' '}
      <Translation entry={props.entry} lang={props.lang} />
    </>
  )
}

function ThemeCard(props: {
  readonly theme: Theme
  readonly group: ThemeGroup
  /** The level of the theme's name: h3 under a group, h4 under a subgroup of Words. */
  readonly heading?: 'h3' | 'h4'
  /** In a search: the theme's words that matched (none when its name did). The card then says which group it is of. */
  readonly matches?: readonly CorpusEntry[]
  /** The search that found them, carried to the theme's page by "+N more". */
  readonly query?: string
  /** The card has just moved here by the learner's choice: its title takes focus, once. */
  readonly focus: boolean
  onFocused(): void
  onChoose(): void
  onClear(): void
}) {
  const { t, locale } = useT()
  const { corpus, settings, states, flags } = useClientSnapshot()
  const { theme, group, matches, focus, onFocused } = props
  const title = useRef<HTMLHeadingElement>(null)
  const Heading = props.heading ?? 'h3'
  useEffect(() => {
    if (!focus) return
    title.current?.focus()
    onFocused()
  }, [focus, onFocused])
  // A theme's size counts the words it teaches; one known from the start is listed on its page, not counted (#288).
  const entries = themeEntries(corpus!, theme.themeId).filter((e) => e.taught)
  const started = entries.filter((e) => states.has(corpusWordId(e.entryId))).length
  const aboveLevel = entries.some((e) => levelIndex(e.level) > levelIndex(settings.declaredLevel))
  const name = localized(theme.name, locale, corpus!.l1)
  // Practice draws on every word of the theme that is not set aside, started or not (spec §7.4); the bar counts the started ones.
  const canPractise = scopeWords({ corpus, states, flags }, { kind: 'theme', id: theme.themeId }).words > 0
  const startedText = t('themes.started', { started, count: entries.length })
  const practise = canPractise && (
    <Link className={`button theme-practise${group === 'new' ? ' is-quiet' : ''}`} to={{ name: 'practice', theme: theme.themeId }} aria-label={t('themes.practiseNamed', { name })}>
      {t('themes.practise')}
    </Link>
  )
  return (
    <li className={`panel theme-card is-${group === 'now' ? 'active' : group}${group === 'new' && canPractise ? ' has-practise' : ''}`}>
      <span className="theme-icon" aria-hidden="true">
        <ThemeIcon themeId={theme.themeId} size={24} />
      </span>
      <div className="theme-text">
        {group === 'now' && (
          <p className="theme-active">
            <span aria-hidden="true">✓ </span>
            {t('themes.active')}
          </p>
        )}
        {/* Without the group headings of the full list, the card says where the theme stands. */}
        {matches && group !== 'now' && <p className="theme-state">{t(GROUP_TITLE[group])}</p>}
        <Heading ref={title} tabIndex={-1}>
          {/* The theme's own page lists its words. */}
          <Link to={{ name: 'theme', themeId: theme.themeId }}>{name}</Link>
        </Heading>
        <p className="note">{localized(theme.description, locale, corpus!.l1)}</p>
        {aboveLevel && <p className="note">{t('themes.aboveLevel')}</p>}
        {matches && matches.length > 0 && (
          <ul className="theme-matches">
            {matches.slice(0, MATCHES_SHOWN).map((entry) => (
              <li key={entry.entryId}>
                <MatchedWord entry={entry} lang={corpus!.l1} />
              </li>
            ))}
            {matches.length > MATCHES_SHOWN && (
              <li className="note">
                {/* The rest stand on the theme's page, found by the same query. */}
                <Link to={{ name: 'theme', themeId: theme.themeId, q: props.query }} aria-label={`${t('themes.searchMore', { count: matches.length - MATCHES_SHOWN })}: ${name}`}>
                  {t('themes.searchMore', { count: matches.length - MATCHES_SHOWN })}
                </Link>
              </li>
            )}
          </ul>
        )}
      </div>
      <div className="theme-progress">
        <div
          className="bar"
          role="progressbar"
          aria-label={`${name}: ${startedText}`}
          aria-valuemin={0}
          aria-valuemax={entries.length}
          aria-valuenow={started}
        >
          <span style={{ width: `${entries.length > 0 ? (100 * started) / entries.length : 0}%` }} />
        </div>
        <p className="note">{startedText}</p>
      </div>
      {group === 'now' && (
        <div className="theme-actions">
          {practise}
          <button type="button" className="button theme-clear" onClick={props.onClear}>
            {t('themes.clear')}
          </button>
        </div>
      )}
      {group === 'studied' && (
        <div className="theme-actions">
          {practise}
          {/* The quieter of the two: practising is what a studied theme is mostly for. */}
          <button type="button" className="button theme-next is-quiet" aria-label={t('themes.nextNamed', { name })} onClick={props.onChoose}>
            {t('themes.next')}
          </button>
        </div>
      )}
      {group === 'new' && (
        <>
          {/* On a phone the button sits beside the title, under its short label. */}
          <button type="button" className="button theme-action theme-next" aria-label={t('themes.nextNamed', { name })} onClick={props.onChoose}>
            <span className="label-long">{t('themes.next')}</span>
            <span className="label-short">{t('themes.chooseShort')}</span>
          </button>
          {/* The quieter of the two here: a theme not started is mostly there to be chosen, and can be practised whole all the same. */}
          {practise}
        </>
      )}
    </li>
  )
}
