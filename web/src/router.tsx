import { cardTopicKey, isCardDeck, isWordId, type Mode, type WordId } from '@wordado/core'
import { useMemo, useSyncExternalStore, type MouseEvent, type ReactNode } from 'react'

/** The sections of settings, each on its own page (`/settings/<section>`); `/settings` alone is their menu. */
export const SETTINGS_SECTIONS = ['study', 'words', 'audio', 'reminders', 'languages', 'account', 'app', 'about'] as const
export type SettingsSection = (typeof SETTINGS_SECTIONS)[number]

/** The group the library opens at: the cards with no deck (`?group=own`), or one deck (`?deck=<deck>`). */
export const OWN_CARDS_GROUP = 'own'
export type CardsGroup = typeof OWN_CARDS_GROUP | { readonly deck: string }

export type Route =
  | { readonly name: 'home' }
  | { readonly name: 'study'; readonly mode: Mode | null }
  | { readonly name: 'practice'; readonly unit?: string | undefined; readonly theme?: string | undefined }
  /** `cards` keeps the run to the learner's own cards (`?scope=cards`); a unit or a theme, when named, wins over it. */
  | { readonly name: 'practice-words'; readonly mode: Mode | null; readonly unit?: string | undefined; readonly theme?: string | undefined; readonly cards?: true | undefined; readonly mistakes?: true | undefined; readonly topic?: string | undefined; readonly deck?: string | undefined; readonly own?: true | undefined }
  | { readonly name: 'matching'; readonly unit?: string | undefined; readonly theme?: string | undefined }
  /** The level path; `unit` is the unit it opens at (`?unit=<unitId>`), as a search result links to it. */
  | { readonly name: 'path'; readonly unit?: string | undefined }
  | { readonly name: 'themes' }
  /** The search for the whole course (`/search`); `q` is the query (`?q=`), empty when there is none. */
  | { readonly name: 'search'; readonly q: string }
  /** One theme's words (`/themes/<themeId>`); `q` is what its word search starts with (`?q=`). */
  | { readonly name: 'theme'; readonly themeId: string; readonly q?: string | undefined }
  | { readonly name: 'progress' }
  /** `back` is where a finished sign-in returns to (`?back=account`): Settings › Account, when it asked for one (#302). */
  | { readonly name: 'signin'; readonly back?: 'account' | undefined }
  | { readonly name: 'settings'; readonly section?: SettingsSection }
  | { readonly name: 'placement' }
  | { readonly name: 'native-language' }
  /** Switching course (spec §8.6), a sub-page of Settings' Languages section. */
  | { readonly name: 'course' }
  /** Feedback about the app (spec §8.12). `from` is the path of the screen it was opened from, without its query. */
  | { readonly name: 'feedback'; readonly from?: string | undefined }
  /** My cards: the learner's own cards (`/cards`), adding one (`/cards/new`, a mistake with `?type=error`), importing a file, and editing one. */
  | { readonly name: 'cards'; readonly group?: CardsGroup | undefined }
  | { readonly name: 'card-new'; readonly type?: 'error' | undefined }
  | { readonly name: 'card-import' }
  | { readonly name: 'card-edit'; readonly wordId: WordId }

/** Modes a learner can choose for a run; matching has its own route. */
const RUN_MODES: readonly Mode[] = ['flashcard', 'multiple_choice', 'listening_select']

function modeParam(search: string): Mode | null {
  const mode = new URLSearchParams(search).get('mode')
  return RUN_MODES.find((m) => m === mode) ?? null
}

/**
 * What a practice route keeps to: one unit (`?unit=<unitId>`) or one theme (`?theme=<themeId>`), the unit when both
 * are given. The screens check it against the path and the themes on offer.
 */
function scopeParam(search: string): { readonly unit?: string; readonly theme?: string } {
  const params = new URLSearchParams(search)
  const unit = params.get('unit')
  if (unit) return { unit }
  const theme = params.get('theme')
  return theme ? { theme } : {}
}

/** The path of a route, without its query: what the feedback form says it was opened from. */
export const routePath = (route: Route): string => routeHref(route).split('?')[0]!

/**
 * Where the feedback form was opened from (`?from=<path>`): kept only as the path of a screen the app has, so
 * an address written by hand cannot put other text into what is sent.
 */
function fromParam(search: string): { readonly from?: string } {
  const from = new URLSearchParams(search).get('from')
  if (!from || !from.startsWith('/')) return {}
  const route = parseRoute(from.split(/[?#]/)[0]!, '')
  return route.name === 'feedback' ? {} : { from: routePath(route) }
}

/** A path segment decoded, or null where it is not valid percent-encoding. */
function safeDecode(segment: string): string | null {
  try {
    return decodeURIComponent(segment)
  } catch {
    return null
  }
}

export function parseRoute(pathname: string, search: string): Route {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname
  switch (path) {
    case '/study':
      return { name: 'study', mode: modeParam(search) }
    case '/practice':
      return { name: 'practice', ...scopeParam(search) }
    case '/practice/words': {
      const scope = scopeParam(search)
      const cards = new URLSearchParams(search).get('scope') === 'cards' && scope.unit === undefined && scope.theme === undefined
      const mistakes = new URLSearchParams(search).get('scope') === 'mistakes' && scope.unit === undefined && scope.theme === undefined
      const sp = new URLSearchParams(search)
      const deck = sp.get('deck')
      const topic = sp.get('topic')
      const topicLength = topic === null ? 0 : cardTopicKey(topic).length
      return { name: 'practice-words', mode: modeParam(search), ...scope, ...(cards ? { cards: true as const } : {}), ...(cards && isCardDeck(deck) ? { deck } : {}), ...(cards && !isCardDeck(deck) && sp.get('group') === OWN_CARDS_GROUP ? { own: true as const } : {}), ...(cards && topic !== null && topicLength > 0 && topicLength <= 40 ? { topic: cardTopicKey(topic) } : {}), ...(mistakes ? { mistakes: true as const } : {}) }
    }
    case '/practice/matching':
      return { name: 'matching', ...scopeParam(search) }
    case '/path': {
      const unit = new URLSearchParams(search).get('unit')
      return unit ? { name: 'path', unit } : { name: 'path' }
    }
    case '/search':
      return { name: 'search', q: new URLSearchParams(search).get('q') ?? '' }
    case '/themes':
      return { name: 'themes' }
    case '/progress':
      return { name: 'progress' }
    case '/signin':
      return new URLSearchParams(search).get('back') === 'account' ? { name: 'signin', back: 'account' } : { name: 'signin' }
    case '/settings':
      return { name: 'settings' }
    case '/settings/placement':
    // The address the website links to (#213). In the app the test stays under Settings.
    case '/level-test':
      return { name: 'placement' }
    case '/settings/native-language':
      return { name: 'native-language' }
    case '/settings/course':
      return { name: 'course' }
    case '/feedback':
      return { name: 'feedback', ...fromParam(search) }
    case '/cards': {
      const sp = new URLSearchParams(search)
      const deck = sp.get('deck')
      if (sp.get('group') === OWN_CARDS_GROUP) return { name: 'cards', group: OWN_CARDS_GROUP }
      return isCardDeck(deck) ? { name: 'cards', group: { deck } } : { name: 'cards' }
    }
    case '/cards/new': {
      return new URLSearchParams(search).get('type') === 'error' ? { name: 'card-new', type: 'error' } : { name: 'card-new' }
    }
    case '/cards/import':
      return { name: 'card-import' }
    default: {
      const edit = /^\/cards\/([^/]+)\/edit$/.exec(path)
      if (edit) {
        const wordId = safeDecode(edit[1]!)
        return wordId !== null && isWordId(wordId) ? { name: 'card-edit', wordId } : { name: 'home' }
      }
      const theme = /^\/themes\/([^/]+)$/.exec(path)
      if (theme) {
        const q = new URLSearchParams(search).get('q')
        return { name: 'theme', themeId: decodeURIComponent(theme[1]!), ...(q ? { q } : {}) }
      }
      const section = SETTINGS_SECTIONS.find((s) => path === `/settings/${s}`)
      return section ? { name: 'settings', section } : { name: 'home' }
    }
  }
}

/** A path with its query: the unit or the theme first, then the mode, each only when there is one. */
function withQuery(path: string, query: { readonly unit?: string | undefined; readonly theme?: string | undefined; readonly cards?: true | undefined; readonly mistakes?: true | undefined; readonly topic?: string | undefined; readonly deck?: string | undefined; readonly own?: true | undefined; readonly mode?: Mode | null }): string {
  const params = new URLSearchParams()
  if (query.unit) params.set('unit', query.unit)
  else if (query.theme) params.set('theme', query.theme)
  else if (query.cards) {
    params.set('scope', 'cards')
    if (query.deck) params.set('deck', query.deck)
    else if (query.own) params.set('group', OWN_CARDS_GROUP)
    if (query.topic) params.set('topic', query.topic)
  }
  else if (query.mistakes) params.set('scope', 'mistakes')
  if (query.mode) params.set('mode', query.mode)
  const search = params.toString()
  return search === '' ? path : `${path}?${search}`
}

export function routeHref(route: Route): string {
  switch (route.name) {
    case 'home':
      return '/'
    case 'study':
      return withQuery('/study', route)
    case 'practice':
      return withQuery('/practice', route)
    case 'practice-words':
      return withQuery('/practice/words', route)
    case 'matching':
      return withQuery('/practice/matching', route)
    case 'path':
      return withQuery('/path', { unit: route.unit })
    case 'search':
      return route.q === '' ? '/search' : `/search?${new URLSearchParams({ q: route.q }).toString()}`
    case 'placement':
      return '/settings/placement'
    case 'native-language':
      return '/settings/native-language'
    case 'course':
      return '/settings/course'
    case 'signin':
      return route.back ? `/signin?back=${route.back}` : '/signin'
    case 'settings':
      return route.section ? `/settings/${route.section}` : '/settings'
    case 'feedback':
      return route.from ? `/feedback?${new URLSearchParams({ from: route.from }).toString()}` : '/feedback'
    case 'cards':
      if (route.group === undefined) return '/cards'
      return route.group === OWN_CARDS_GROUP ? `/cards?group=${OWN_CARDS_GROUP}` : `/cards?${new URLSearchParams({ deck: route.group.deck }).toString()}`
    case 'card-new':
      return route.type ? `/cards/new?type=${route.type}` : '/cards/new'
    case 'card-import':
      return '/cards/import'
    case 'card-edit':
      return `/cards/${encodeURIComponent(route.wordId)}/edit`
    case 'theme':
      return `/themes/${encodeURIComponent(route.themeId)}${route.q ? `?${new URLSearchParams({ q: route.q }).toString()}` : ''}`
    default:
      return `/${route.name}`
  }
}

const NAVIGATE = 'wordado:navigate'

export function navigate(route: Route, options: { readonly replace?: boolean } = {}): void {
  const href = routeHref(route)
  if (options.replace) {
    try {
      window.history.replaceState(null, '', href)
    } catch {
      // WebKit refuses a burst of replacements (as typing in the search makes): the address may lag, the app goes on.
    }
  } else window.history.pushState(null, '', href)
  window.dispatchEvent(new Event(NAVIGATE))
}

/**
 * Calls `listener` after every navigation, one to the address already shown included (which changes no route).
 * Returns the function that stops it.
 */
export function onNavigation(listener: () => void): () => void {
  return subscribe(listener)
}

function subscribe(listener: () => void): () => void {
  window.addEventListener('popstate', listener)
  window.addEventListener(NAVIGATE, listener)
  return () => {
    window.removeEventListener('popstate', listener)
    window.removeEventListener(NAVIGATE, listener)
  }
}

const location = () => `${window.location.pathname}${window.location.search}`

export function useRoute(): Route {
  const current = useSyncExternalStore(subscribe, location, location)
  return useMemo(() => {
    const url = new URL(current, 'http://local')
    return parseRoute(url.pathname, url.search)
  }, [current])
}

/**
 * The feedback form as a link on the current screen opens it (spec §8.12): it says which screen it was opened
 * from. Opened from itself, it keeps the screen before.
 */
export function useFeedbackRoute(): Route {
  const route = useRoute()
  return useMemo(() => ({ name: 'feedback', from: route.name === 'feedback' ? route.from : routePath(route) }), [route])
}

export interface LinkProps {
  readonly to: Route
  readonly className?: string
  readonly children?: ReactNode
  readonly 'aria-current'?: 'page' | undefined
  readonly 'aria-label'?: string
  readonly 'aria-describedby'?: string
  /** Out of the keyboard's order: for a link that repeats one beside it. */
  readonly tabIndex?: -1
}

/** An ordinary link that navigates in place; a modified click opens a tab as usual. */
export function Link(props: LinkProps) {
  const onClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    navigate(props.to)
  }
  return (
    <a
      href={routeHref(props.to)}
      className={props.className}
      aria-current={props['aria-current']}
      aria-label={props['aria-label']}
      aria-describedby={props['aria-describedby']}
      tabIndex={props.tabIndex}
      onClick={onClick}
    >
      {props.children}
    </a>
  )
}
