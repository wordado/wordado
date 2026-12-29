import { act, render, type RenderResult } from '@testing-library/react'
import { ClientProvider, createStore, type Client } from '@wordado/client-data'
import { openSampleClient, openTrialClient } from '@wordado/client-data/src/testing/sample'
import { testEnv, type TestEnv } from '@wordado/client-data/src/testing/testEnv'
import { corpusWordId, Grade, parseCardFile, previewImport, type AudioClip, type CefrLevel } from '@wordado/core'
import type { ReactElement } from 'react'
import type { Api } from '../account/api'
import type { AccountActions, AccountState } from '../account/controller'
import type { AccountRecord } from '../account/storage'
import { AppProvider } from '../app/context'
import type { CreditsPort, CreditsView } from '../app/credits'
import type { FixNotice, FixNoticesPort } from '../app/fixNotices'
import type { LegalNoticePort, LegalState } from '../app/legalNotice'
import { type LifecycleState, type LifecyclePort } from '../app/lifecycle'
import { PackSwitcher } from '../app/packSwitch'
import type { AudioPort } from '../content/audio'
import { I18nProvider, type Locale } from '../i18n/i18n'
import type { ReminderActions, ReminderPrefs } from '../reminders/reminders'
import type { Backend } from '../storage/protocol'
import { fakeApi } from './fakeApi'

/** Audio that is never available unless a test says so, and records what it was asked to play or fetch. */
export function fakeAudio(over: Partial<AudioPort> = {}): AudioPort & { played: AudioClip[]; fetched: AudioClip[] } {
  const played: AudioClip[] = []
  const fetched: AudioClip[] = []
  return {
    played,
    fetched,
    cachedClips: () => new Set(),
    streamable: () => false,
    play: async (clip) => {
      played.push(clip)
    },
    prefetch: async (clips) => {
      fetched.push(...clips)
      return clips.length
    },
    ...over,
  }
}

/** A demo client over the sample, with a deterministic clock (plan 4's test env). */
export async function setup(options: { readonly env?: TestEnv; readonly audio?: AudioPort } = {}) {
  const env = options.env ?? testEnv()
  const client = await openSampleClient(env)
  return { env, client, audio: options.audio ?? fakeAudio() }
}

/** A visitor's client over the sample as a trial: one unit per level, studying the declared level's. */
export async function setupTrial(options: { readonly levels?: readonly CefrLevel[]; readonly declared?: CefrLevel; readonly audio?: AudioPort; /** A theme the trial opens whole (#290). */ readonly openTheme?: string } = {}) {
  const env = testEnv()
  const client = await openTrialClient(options.levels ?? ['A1', 'A2', 'B1'], env, options.declared ?? 'B1', options.openTheme === undefined ? {} : { openTheme: options.openTheme })
  return { env, client, audio: options.audio ?? fakeAudio() }
}

/** Starts every word of the trial's unit, so the trial is finished. */
export async function finishTrial(client: Client, env: TestEnv): Promise<void> {
  const corpus = client.snapshot.corpus!
  const unit = corpus.units.find((u) => u.level === client.snapshot.settings.declaredLevel)!
  for (const wordId of unit.wordIds) {
    await client.answer({ wordId, mode: 'flashcard', direction: 'en_to_l1', grade: Grade.Good, latencyMs: 2_000, practice: false })
    env.advance(3_000)
  }
}

export interface RenderContext {
  readonly client: Client
  readonly env: TestEnv
  readonly audio: AudioPort
  readonly backend?: Backend
  readonly locale?: Locale
  readonly afterRun?: () => void
  readonly api?: Api
  readonly accounts?: AccountActions
  readonly account?: AccountRecord | null
  readonly reminders?: ReminderActions
  readonly lifecycle?: LifecyclePort
  readonly credits?: CreditsPort
  readonly fixNotices?: FixNoticesPort
  readonly legalNotice?: LegalNoticePort
  readonly packs?: PackSwitcher
  readonly startSetup?: () => void
}

/** A real `PackSwitcher` with stub deps: no screen under test installs a pack unless it says so. */
export function fakePacks(): PackSwitcher {
  return new PackSwitcher({
    fetchManifest: () => Promise.reject(new Error('fakePacks: no manifest configured')),
    fetcher: () => async () => new Uint8Array(),
  })
}

/** Installation and updates as the banners and settings see them; every call is logged. */
export function fakeLifecycle(
  state: Partial<LifecycleState> = {},
): LifecyclePort & { calls: string[]; safe: (() => boolean) | null; holds: number; keeps: boolean } {
  const calls: string[] = []
  const store = createStore<LifecycleState>({
    updateReady: false,
    appTooOld: false,
    autoUpdate: true,
    applying: false,
    download: null,
    updated: false,
    installable: null,
    installOffer: null,
    ...state,
  })
  const port: LifecyclePort & { calls: string[]; safe: (() => boolean) | null; holds: number; keeps: boolean } = {
    calls,
    /** The shell's guard, while it is watching. */
    safe: null,
    /** Holds taken and not yet released. */
    holds: 0,
    /** Whether the browser keeps the setting; a test may say it does not. */
    keeps: true,
    store,
    applyUpdate: () => void calls.push('applyUpdate'),
    install: async () => void calls.push('install'),
    dismissInstall: () => void calls.push('dismissInstall'),
    setAutoUpdate: (on) => {
      calls.push(`setAutoUpdate ${on}`)
      store.set({ ...store.get(), autoUpdate: on })
      return port.keeps
    },
    dismissUpdated: () => {
      calls.push('dismissUpdated')
      store.set({ ...store.get(), updated: false })
    },
    markAppTooOld: () => void calls.push('markAppTooOld'),
    watchSafety: (guard) => {
      port.safe = guard
      return () => {
        port.safe = null
      }
    },
    hold: () => {
      port.holds += 1
      return () => {
        port.holds -= 1
      }
    },
  }
  return port
}

/** The account controller as the screens see it: every call is logged, and each can be overridden. */
export function fakeAccounts(over: Partial<AccountActions> = {}): AccountActions & { calls: string[] } {
  const calls: string[] = []
  return {
    calls,
    store: createStore<AccountState>({ expired: false, notice: null }),
    completeSignIn: async () => {
      calls.push('completeSignIn')
      return 'signed-in'
    },
    signOut: async (options) => {
      calls.push(`signOut${options?.force ? ' force' : ''}`)
      return 'signed-out'
    },
    deleteAccount: async () => {
      calls.push('deleteAccount')
    },
    leaveDemo: async () => {
      calls.push('leaveDemo')
    },
    dismissNotice: () => {
      calls.push('dismissNotice')
    },
    ...over,
  }
}

/** Reminders as settings sees them; `support` and the answer to `enable` are the test's to choose. */
export function fakeReminders(over: Partial<ReminderActions> = {}): ReminderActions & { calls: string[] } {
  const calls: string[] = []
  let prefs: ReminderPrefs | null = null
  return {
    calls,
    prefs: () => prefs,
    support: () => 'supported',
    enable: async (p) => {
      calls.push(`enable ${p.minute} ${p.streakNudge}`)
      prefs = p
      return 'on'
    },
    disable: async () => {
      calls.push('disable')
      prefs = null
    },
    ...over,
  }
}

/** Credits as Settings › About sees them: none yet, unless a test says so. */
export function fakeCredits(view: Partial<CreditsView> = {}): CreditsPort {
  return { store: createStore<CreditsView>({ manifestUrl: null, credits: null, ...view }) }
}

/** Fix notices as the banner sees them; counts dismissals. */
export function fakeFixNotices(notices: readonly FixNotice[] = []): FixNoticesPort & { dismissed: number } {
  const store = createStore<readonly FixNotice[]>(notices)
  const port = {
    store,
    dismissed: 0,
    dismiss() {
      port.dismissed += 1
      store.set([])
    },
  }
  return port
}

/** The legal pages' dates as the banner sees them: nothing known yet, unless a test says so; logs dismissals. */
export function fakeLegalNotice(state: LegalState = { published: null, seen: { terms: null, privacy: null } }): LegalNoticePort & { dismissed: string[] } {
  const store = createStore<LegalState>(state)
  const port: LegalNoticePort & { dismissed: string[] } = {
    store,
    dismissed: [],
    dismiss(doc, date) {
      port.dismissed.push(`${doc} ${date}`)
      store.set({ ...store.get(), seen: { ...store.get().seen, [doc]: date } })
    },
  }
  return port
}

/** Renders inside every provider the app has, in English unless told otherwise. */
export function renderWith(ui: ReactElement, ctx: RenderContext): RenderResult {
  return render(withProviders(ui, ctx))
}

/** `ui` inside every provider the app has: what `renderWith` renders, for a test that renders it another way. */
export function withProviders(ui: ReactElement, ctx: RenderContext): ReactElement {
  const storage = { getItem: () => ctx.locale ?? 'en', setItem: () => undefined }
  return (
    <I18nProvider storage={storage}>
      <ClientProvider client={ctx.client}>
        <AppProvider
          value={{
            env: ctx.env,
            audio: ctx.audio,
            backend: ctx.backend ?? 'opfs',
            afterRun: ctx.afterRun ?? (() => undefined),
            api: ctx.api ?? fakeApi(),
            accounts: ctx.accounts ?? fakeAccounts(),
            account: ctx.account ?? null,
            reminders: ctx.reminders ?? fakeReminders(),
            lifecycle: ctx.lifecycle ?? fakeLifecycle(),
            credits: ctx.credits ?? fakeCredits(),
            fixNotices: ctx.fixNotices ?? fakeFixNotices(),
            legalNotice: ctx.legalNotice ?? fakeLegalNotice(),
            packs: ctx.packs ?? fakePacks(),
            startSetup: ctx.startSetup ?? (() => undefined),
          }}
        >
          {ui}
        </AppProvider>
      </ClientProvider>
    </I18nProvider>
  )
}

/**
 * Gives the client's corpus two more themes, as its screens see it: the sample has one (Daily life), and a
 * screen that sorts themes needs several. "First words" tags the first thirty words of the path, "Later words"
 * the last thirty. The client's own corpus is untouched, so the session plan does not follow these themes.
 */
export function withMoreThemes(client: Client): void {
  const get = client.store.get
  const seen = new WeakMap<object, ReturnType<typeof get>>()
  client.store.get = () => {
    const snapshot = get()
    const { corpus } = snapshot
    if (!corpus) return snapshot
    let widened = seen.get(snapshot)
    if (!widened) {
      const order = corpus.units.flatMap((unit) => unit.wordIds)
      const first = new Set(order.slice(0, 30))
      const entries = new Map([...corpus.entries].map(([entryId, entry]) => [entryId, { ...entry, themes: [...entry.themes, first.has(corpusWordId(entryId)) ? 'first-words' : 'later-words'] }]))
      const themes = [
        ...corpus.themes,
        { themeId: 'first-words', name: { en: 'First words', l1: 'Първи думи' }, description: { en: 'Where the path begins.', l1: 'Където започва пътят.' } },
        { themeId: 'later-words', name: { en: 'Later words', l1: 'По-късни думи' }, description: { en: 'Further along the path.', l1: 'По-нататък по пътя.' } },
      ]
      widened = { ...snapshot, corpus: { ...corpus, entries, themes } }
      seen.set(snapshot, widened)
    }
    return widened
  }
}

/** Introduces the next `count` new words of the plan, a few seconds apart. */
export async function answerNew(client: Client, env: TestEnv, count: number, grade: Grade = Grade.Good): Promise<void> {
  for (const wordId of client.snapshot.plan!.newWords.slice(0, count)) {
    await client.answer({ wordId, mode: 'flashcard', direction: 'en_to_l1', grade, latencyMs: 2_000, practice: false })
    env.advance(3_000)
  }
}

/** Imports a deck of phrase cards through the client, as the import screen does. */
export async function importDeck(ctx: Awaited<ReturnType<typeof setup>>, deck: string, texts: readonly string[], idBase = 0): Promise<void> {
  const { client } = ctx
  const file = { format: 'wordado-cards-1', target: 'en', l1: client.l1, cards: texts.map((text, i) => ({ id: `00000000-0000-4000-9000-${String(idBase + i).padStart(12, '0')}`, revision: 1, source: deck, type: 'phrase', text, meaning: 'm' })) }
  const parse = parseCardFile(file, { byteLength: 100, learnerL1: client.l1 })
  if (!parse.ok) throw new Error(parse.reason)
  const preview = previewImport(parse, { existing: new Map(), courseText: () => null, foldText: (x: string) => x.toLowerCase(), keepBoth: new Set(), restore: new Set() })
  await act(() => client.importCards(preview, { cards: parse.valid, keepBoth: new Set(), restore: new Set() }))
}
