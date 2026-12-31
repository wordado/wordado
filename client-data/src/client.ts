import {
  canUse,
  cardFromFields,
  cardToFields,
  courseSwitchPatch,
  coursePackId,
  isCourseL1,
  isDayComplete,
  clearableCardFields,
  utcDay,
  type AudioClip,
  type Capability,
  type Card,
  type CardContent,
  type CardSource,
  type CefrLevel,
  type Corpus,
  type CorpusEntry,
  type Course,
  type ParkedCourse,
  type Entitlement,
  type ImportPreview,
  type L1,
  type Mode,
  type PackManifest,
  type ParsedCard,
  type ReportRecord,
  type ReviewEvent,
  type ReviewState,
  type SessionPlan,
  type Settings,
  type Target,
  type WordFlag,
  type WordId,
  validateCardFields,
} from '@wordado/core'
import { addCard, deleteCard, readCards, readDeletedCards, updateCard } from './cards'
import { Database } from './database'
import { getDocument, pendingDocumentWrites, writeLocalPatch, type Fields } from './documents'
import { addContentReport, addUnlocks, patchSettings, readAliases, readEntitlement, readFlags, readParkedCourse, readReports, readSettings, readToLearn, readUnlocks, setFlag, setToLearn, writeParkedCourse, type ContentReportInput } from './documentTypes'
import type { SqlDriver } from './driver'
import type { ClientEnv } from './env'
import { appendAnswer, loadLearner, pendingDayComplete, provisionalXp, recordDayComplete, unpushedEvents, type AnswerInput, type Learner } from './learner'
import { ensureDevice, getUserId, setUserId } from './meta'
import { activateStagedPacks, activePackVersion, hasActiveCourse, installedPacks, installPacks, loadActiveCorpus, type InstallReport, type PackFetcher } from './packs'
import { migrate } from './schema'
import { createStore, type Store } from './store'
import { PracticeVisit } from './practiceVisit'
import { availableModes, dayCompleteInput, entryOf, levelClips, newlyOpened, newUnlocks, pathView, progressView, sessionPlan, today, toLearnWords, upcomingClips, type PathView, type ProgressView, type StudyContext } from './study'
import { INITIAL_SYNC_STATUS, readPulledXp, SyncEngine, type PulledXp, type SyncOutcome, type SyncStatus, type SyncTransport } from './sync'

export interface ClientOptions {
  readonly driver: SqlDriver
  readonly env: ClientEnv
  /**
   * The default L1 (spec §8.6): used only while no pack is installed and `settings.l1` is null, so it chooses at most
   * the first install. Once a pack is active its L1 is the Client's.
   */
  readonly l1: string
  /** Absent in demo mode and before sign-in: `sync` is then skipped. */
  readonly transport?: SyncTransport
}

/** The outcome of `Client.changeCourse` (spec §8.6). The name is older than courses. */
export type ChangeL1Outcome = { readonly ok: true } | { readonly ok: false; readonly reason: 'unsupported' | 'unavailable' }

/** Lifetime and today's XP: the server's figures plus what it has not counted yet (spec §8.7). */
export interface ClientXp {
  readonly total: number
  readonly today: number
  readonly provisional: number
}

export interface ClientSnapshot {
  readonly deviceId: string
  readonly userId: string | null
  readonly corpus: Corpus | null
  /** Current review state: the server's snapshot with this device's newer events on top. */
  readonly states: ReadonlyMap<WordId, ReviewState>
  readonly settings: Settings
  readonly flags: ReadonlyMap<WordId, WordFlag>
  /** The learner's own cards (spec: personal cards), by word ID; deleted and unreadable ones are left out. */
  readonly cards: ReadonlyMap<WordId, Card>
  /**
   * Words the learner chose to learn that are not started yet, in the order chosen (spec §7.4): the daily session
   * serves them first. Empty before a pack is active.
   */
  readonly toLearn: readonly WordId[]
  readonly unlocked: ReadonlySet<string>
  readonly plan: SessionPlan | null
  readonly progress: ProgressView | null
  /** Unlocked units and the current unit; null before a pack is active (spec §7.2). */
  readonly path: PathView | null
  /** The active corpus version, cited by content reports (spec §8.10); null before a pack is active. */
  readonly packVersion: number | null
  readonly entitlement: Entitlement | null
  readonly xp: ClientXp
  readonly sync: SyncStatus
  /** The installed course (spec §5.5, §8.6): see `Client.course`. */
  readonly course: Course
  /** The installed L1 (spec §8.6): see `Client.l1`. */
  readonly l1: string
}

export interface AnswerResult {
  readonly event: ReviewEvent
  /** True the one time an answer completes the day (spec §8.4). */
  readonly dayCompleted: boolean
  /** Units this answer recorded as unlocked: also the ones a declared level opens outright, owed since it was set. */
  readonly unlocked: readonly string[]
  /** Those of `unlocked` the learner's study opened: what the end of a session announces (spec §7.2). */
  readonly opened: readonly string[]
}

/** What the learner decided about an import, with the cards of the file that `preview`'s rows name. */
export interface ImportChoices {
  /** The file's valid cards (`parseCardFile`'s `valid`): the preview's rows carry no content. */
  readonly cards: readonly ParsedCard[]
  /** Likely duplicates to import anyway. */
  readonly keepBoth: ReadonlySet<WordId>
  /** Cards deleted in Wordado to bring back. */
  readonly restore: ReadonlySet<WordId>
}

/** What `Client.importCards` wrote: cards added, cards updated, and cards due again today by marker once it finished. */
export interface ImportOutcome {
  readonly added: number
  readonly updated: number
  readonly studyAgain: number
}

/** Thrown by `Client.importCards` when it refuses before writing anything. */
export class CardImportRefused extends Error {
  constructor(readonly reason: 'over_limit') {
    super('The import would pass the limit of personal cards')
    this.name = 'CardImportRefused'
  }
}

/** Thrown by a Client that has been closed, or is closing, when asked for new work. */
export class ClientClosed extends Error {
  constructor() {
    super('The database is closed')
    this.name = 'ClientClosed'
  }
}

/**
 * The one object `web/` talks to (spec §4.1). Every mutation ends in
 * `refresh`, which recomputes an immutable snapshot and publishes it.
 */
export class Client {
  readonly store: Store<ClientSnapshot>
  private corpus: Corpus | null = null
  private packVersion: number | null = null
  private settings!: Settings
  private flags: Map<WordId, WordFlag> = new Map()
  private cards: Map<WordId, Card> = new Map()
  private toLearn: Map<WordId, number> = new Map()
  private unlocked: Set<string> = new Set()
  private entitlement: Entitlement | null = null
  private userId: string | null = null
  private xp: PulledXp | null = null
  private engine: SyncEngine | null
  /** Answers and document writes still running: `close` waits for them (spec §9.1). */
  private readonly inFlight = new Set<Promise<unknown>>()
  private closing = false
  /** What scoped practice has shown since this client was opened (spec §7.4): in memory, never stored. */
  readonly practiceVisit = new PracticeVisit()

  private constructor(
    private readonly db: Database,
    private readonly env: ClientEnv,
    private readonly defaultL1: string,
    private readonly learner: Learner,
    transport: SyncTransport | undefined,
  ) {
    this.engine = transport ? new SyncEngine({ db, env, learner, transport }) : null
    this.store = createStore<ClientSnapshot>(this.buildSnapshot())
    if (this.engine) this.engine.onStatus = () => this.refresh()
  }

  static async open(options: ClientOptions): Promise<Client> {
    const db = new Database(options.driver)
    await migrate(db)
    const deviceId = await ensureDevice(db, options.env)
    const learner = await loadLearner(db, deviceId, { aliases: await readAliases(db.driver) })
    const client = new Client(db, options.env, options.l1, learner, options.transport)
    client.corpus = await loadActiveCorpus(db)
    client.packVersion = await activePackVersion(db)
    client.userId = await getUserId(db)
    client.xp = await readPulledXp(db.driver)
    await client.reloadDocuments()
    client.refresh()
    return client
  }

  get snapshot(): ClientSnapshot {
    return this.store.get()
  }

  /**
   * The installed course (spec §5.5, §8.6): the active pack's target and L1 whenever one is installed, whatever
   * `settings.course` and `settings.l1` say. A setting that differs from it is a change still pending (offline, or the
   * pack not yet fetched): only `changeCourse` moves this, so reports, pack checks and `startSession` keep serving the
   * words the learner actually sees. Before any pack is active it is `settings.course` with `settings.l1 ??
   * options.l1`: the course the first install fetches.
   */
  get course(): Course {
    if (this.corpus) return { target: this.corpus.target as Target, l1: this.corpus.l1 as L1 }
    // `settings` is unset only for the constructor's first snapshot, which `open` replaces at once.
    const settings = this.settings as Settings | undefined
    return { target: settings?.course ?? 'en', l1: (settings?.l1 ?? this.defaultL1) as L1 }
  }

  /** The installed L1 (spec §8.6): `course.l1`. */
  get l1(): string {
    return this.course.l1
  }

  private async reloadDocuments(): Promise<void> {
    this.settings = await readSettings(this.db.driver)
    this.flags = await readFlags(this.db.driver)
    this.cards = await this.readCardMap()
    this.toLearn = await readToLearn(this.db.driver)
    this.unlocked = await readUnlocks(this.db.driver)
    this.entitlement = await readEntitlement(this.db.driver)
    this.learner.aliases = await readAliases(this.db.driver)
  }

  private async readCardMap(): Promise<Map<WordId, Card>> {
    return new Map((await readCards(this.db.driver)).map((card) => [card.wordId, card]))
  }

  /** The study inputs as of now; null before a pack is active. */
  private context(): StudyContext | null {
    if (!this.corpus) return null
    return {
      corpus: this.corpus,
      learner: this.learner,
      settings: this.settings,
      flags: this.flags,
      unlocked: this.unlocked,
      toLearn: this.toLearn,
      cards: this.cards,
      now: this.env.now(),
      tzOffsetMin: this.env.tzOffsetMin(),
    }
  }

  private buildSnapshot(): ClientSnapshot {
    const ctx = this.context()
    const plan = ctx ? sessionPlan(ctx) : null
    const xp = provisionalXp(this.learner)
    const provisionalToday = xp.byUtcDay.get(utcDay(this.env.now())) ?? 0
    const provisional = xp.total
    const pulledToday = this.xp && this.xp.utcDay === utcDay(this.env.now()) ? this.xp.today : 0
    const status = this.engine?.status ?? INITIAL_SYNC_STATUS
    return {
      deviceId: this.learner.deviceId,
      userId: this.userId,
      corpus: this.corpus,
      states: this.learner.states,
      settings: this.settings,
      flags: this.flags,
      cards: this.cards,
      toLearn: ctx ? toLearnWords(ctx) : [],
      unlocked: this.unlocked,
      plan,
      progress: ctx && plan ? progressView(ctx, plan) : null,
      path: ctx ? pathView(ctx) : null,
      packVersion: this.packVersion,
      entitlement: this.entitlement,
      xp: { total: (this.xp?.total ?? 0) + provisional, today: pulledToday + provisionalToday, provisional },
      // The outbox size is known from memory at all times, not only after a push.
      sync: { ...status, pendingEvents: this.learner.localEvents.filter((e) => !e.pushed).length },
      course: this.course,
      l1: this.l1,
    }
  }

  private refresh(): void {
    this.store.set(this.buildSnapshot())
  }

  /** Runs one piece of work that writes to the database, refusing it once the Client is closing. */
  private async guarded<T>(work: () => Promise<T>): Promise<T> {
    if (this.closing) throw new ClientClosed()
    const running = work()
    this.inFlight.add(running)
    try {
      return await running
    } finally {
      this.inFlight.delete(running)
    }
  }

  /** Resolves once no answer or document write is in flight. A sync is not waited for: it is safe to cut short. */
  async idle(): Promise<void> {
    while (this.inFlight.size > 0) await Promise.allSettled(this.inFlight)
  }

  /** Whether anything written here has not reached the server: answers, completed days, document patches. */
  async hasUnsynced(): Promise<boolean> {
    const driver = this.db.driver
    return (await unpushedEvents(driver)).length > 0 || (await pendingDayComplete(driver)).length > 0 || (await pendingDocumentWrites(driver)).length > 0
  }

  /** Fetches, verifies and stages newer packs for the learner's course (spec §5.1). Nothing changes until `startSession`. */
  installPacks(manifest: PackManifest, fetchPack: PackFetcher): Promise<InstallReport> {
    return installPacks(this.db, this.env, manifest, this.course, fetchPack)
  }

  /** Loads what the active packs give the app: the corpus and its version (spec §5.1). */
  private async reloadCorpus(): Promise<void> {
    this.corpus = await loadActiveCorpus(this.db)
    this.packVersion = await activePackVersion(this.db)
  }

  /**
   * Swaps staged packs in and reloads the corpus. Call at the start of a
   * session, never mid-session. Also makes a completed day owed from a
   * previous answer (spec §8.4): unlike an unlock, a failed day-complete
   * write is not retried by the next answer once the day that completed it
   * is over, so this is the other place it is made.
   */
  async startSession(): Promise<string[]> {
    const activated = await activateStagedPacks(this.db, this.course)
    if (activated.length > 0 || !this.corpus) await this.reloadCorpus()
    try {
      const ctx = this.context()
      if (ctx && isDayComplete(dayCompleteInput(ctx, sessionPlan(ctx)))) await recordDayComplete(this.db, this.learner, today(ctx), this.env.now())
    } catch {
      // Made again at the next answer or the next session start.
    }
    this.refresh()
    return activated
  }

  /**
   * Switches the installed course (spec §5.5, §8.6), its L1 or its target: stages the new course's pack beside the
   * current one, then swaps it in and removes the other course's pack in one transaction. Review state is keyed by
   * entry, so all progress carries over (another target's entries have IDs of their own, so its reviews wait for it).
   * Nothing changes when the pack cannot be had (offline): the caller tries again later. Also installs a learner's
   * first pack (the setup's Language step): with no pack yet active, this always fetches and installs, even when
   * `course` already equals `Client.course` (which follows the settings before any pack exists).
   *
   * With `switchCourse`, a switch to a course started before (Settings' course page): the settings follow the pack
   * (`switchCourse`'s patch) once it is active and before anyone is told, so nothing ever sees the new pack under the
   * old course's settings, and nothing changes at all when the pack cannot be had.
   */
  changeCourse(course: Course, manifest: PackManifest, fetchPack: PackFetcher, options: { readonly switchCourse?: boolean } = {}): Promise<ChangeL1Outcome> {
    return this.guarded(async () => {
      if (!isCourseL1(course.target, course.l1)) return { ok: false, reason: 'unsupported' }
      // Compared with the active corpus, not `this.course`: with no pack yet, `this.course` follows the settings, and
      // the first install (the setup's Language step) must still fetch.
      if (this.corpus !== null && this.corpus.target === course.target && this.corpus.l1 === course.l1) {
        if (options.switchCourse) {
          await this.switchSettings(course.target)
          this.refresh()
        }
        return { ok: true }
      }
      const report = await installPacks(this.db, this.env, manifest, course, fetchPack)
      const installed = await installedPacks(this.db)
      const has = report.staged.length > 0 || installed.some((p) => p.pack_id === coursePackId(course.target, course.l1))
      if (!has) return { ok: false, reason: 'unavailable' }
      const promoted = await activateStagedPacks(this.db, course)
      // A `startSession` running at the same moment may have dropped the staged pack (another course's, to it) between
      // staging and activating: nothing of the course is then active, and the caller tries again later.
      if (promoted.length === 0 && !(await hasActiveCourse(this.db, course))) return { ok: false, reason: 'unavailable' }
      // Parked while the old course's pack is still the corpus, so an L1 installed from the default is parked with it.
      if (options.switchCourse) await this.switchSettings(course.target)
      // Reload what `open` loads from the active packs (corpus, pack version, session plan), as `startSession` does.
      // The new corpus's course is now `this.course`.
      await this.reloadCorpus()
      this.refresh()
      return { ok: true }
    })
  }

  /**
   * Switches the course studied (spec §8.6): the current course's L1, level and theme are parked in its `course`
   * document and the other course's are restored (or reset, for a course never started), in one settings patch. The
   * pack follows through `changeCourse` once the caller has an L1: `needsSetup` says the course was never started.
   * Switching to the course already studied changes nothing.
   */
  switchCourse(to: Target): Promise<{ needsSetup: boolean }> {
    return this.guarded(async () => {
      await this.switchSettings(to)
      this.refresh()
      return { needsSetup: this.settings.l1 === null }
    })
  }

  /** `switchCourse`'s settings patch and parking, in one transaction; the caller refreshes. */
  private async switchSettings(to: Target): Promise<void> {
    this.settings = await this.db.transaction(async (tx) => {
      const stored = await readSettings(tx)
      // A course installed from the default L1 (a demo, or before the setup wrote `settings.l1`) is still started:
      // its installed L1 is parked with it, so its level and theme are not lost as those of a course never begun.
      const installed = this.corpus !== null && this.corpus.target === stored.course && isCourseL1(stored.course, this.corpus.l1) ? this.corpus.l1 : null
      // An L1 the course is not taught from (a two-device merge can leave `{ course: 'de', l1: 'de' }`) is not parked:
      // the server would refuse the write. The course is then parked as never started.
      const l1 = isCourseL1(stored.course, stored.l1) ? stored.l1 : installed
      const current = l1 === stored.l1 ? stored : { ...stored, l1 }
      const { park, settings } = courseSwitchPatch(current, await readParkedCourse(tx, to), to)
      if (park) await writeParkedCourse(tx, current.course, park)
      return Object.keys(settings).length === 0 ? stored : patchSettings(tx, settings)
    })
  }

  /** A course the learner is not studying now, as parked in its `course` document (spec §8.6); null when never parked. */
  parkedCourse(target: Target): Promise<ParkedCourse | null> {
    return readParkedCourse(this.db.driver, target)
  }

  entry(wordId: WordId): CorpusEntry | null {
    return this.corpus ? entryOf(this.corpus, wordId) : null
  }

  availableModes(wordId: WordId, cachedClips: ReadonlySet<string>, online: boolean): Set<Mode> {
    const ctx = this.context()
    return ctx ? availableModes(ctx, wordId, cachedClips, online) : new Set<Mode>(['flashcard', 'multiple_choice'])
  }

  /** Clips worth fetching ahead (spec §9.3); empty before a pack is active. */
  upcomingClips(horizonDays?: number): AudioClip[] {
    const ctx = this.context()
    return ctx ? upcomingClips(ctx, sessionPlan(ctx), horizonDays) : []
  }

  /**
   * Records one answer, persists any new unit unlock, and records the completed
   * day when it first becomes complete. Once the event is stored this never
   * throws: a caller that saw an error would answer again and record the word
   * twice. A failed unlock is made at the next answer; a failed completed day
   * is made at the next answer or at the next `startSession` (spec §8.4),
   * whichever comes first.
   */
  answer(input: AnswerInput): Promise<AnswerResult> {
    return this.guarded(async () => {
      const event = await appendAnswer(this.db, this.env, this.learner, input)
      let dayCompleted = false
      let unlocked: string[] = []
      let opened: string[] = []
      try {
        const before = this.context()
        if (before) {
          const owed = newUnlocks(before)
          const earned = newlyOpened(before)
          if (owed.length > 0) {
            await this.db.transaction((tx) => addUnlocks(tx, owed))
            this.unlocked = new Set([...this.unlocked, ...owed])
            unlocked = owed
            opened = earned
          }
          const ctx = this.context()!
          dayCompleted = isDayComplete(dayCompleteInput(ctx, sessionPlan(ctx))) && (await recordDayComplete(this.db, this.learner, today(ctx), this.env.now()))
        }
      } catch {
        // The answer itself is saved; what failed is owed and is made at the next answer.
      }
      this.refresh()
      return { event, dayCompleted, unlocked, opened }
    })
  }

  updateSettings(patch: Record<string, unknown>): Promise<Settings> {
    return this.guarded(async () => {
      this.settings = await this.db.transaction((tx) => patchSettings(tx, patch))
      this.refresh()
      return this.settings
    })
  }

  setFlag(wordId: WordId, flag: WordFlag | null): Promise<void> {
    return this.guarded(async () => {
      await this.db.transaction(async (tx) => {
        await setFlag(tx, wordId, flag)
        // Set aside, the word is no longer one to learn: the mark goes with it, so bringing the word back later
        // does not put it at the front of the new words (spec §7.4).
        if (flag !== null && this.toLearn.has(wordId)) await setToLearn(tx, wordId, null)
      })
      this.flags = await readFlags(this.db.driver)
      this.toLearn = await readToLearn(this.db.driver)
      this.refresh()
    })
  }

  /**
   * "Learn this word" (spec §7.4): marks a word the learner has not started, or takes the mark back. The daily
   * session then serves it as a new word, first in line and within the day's limit. Saved on the device at once
   * and synced like a flag; a mark on a word that is started is spent and ignored.
   */
  setToLearn(wordId: WordId, on: boolean): Promise<void> {
    return this.guarded(async () => {
      await this.db.transaction((tx) => setToLearn(tx, wordId, on ? this.env.now() : null))
      this.toLearn = await readToLearn(this.db.driver)
      this.refresh()
    })
  }

  /** Adds a personal card; it is saved on the device at once, works offline and syncs like any document. */
  addCard(content: CardContent, source: CardSource, l1: string): Promise<WordId> {
    return this.guarded(async () => {
      const wordId = await this.db.transaction((tx) => addCard(tx, this.env, content, source, l1))
      this.cards = await this.readCardMap()
      this.refresh()
      return wordId
    })
  }

  /** Changes fields of a personal card: they are kept by a later import. Throws for a card that is missing or a result that is not valid. */
  editCard(wordId: WordId, patch: Partial<CardContent>): Promise<void> {
    return this.guarded(async () => {
      await this.db.transaction((tx) => updateCard(tx, wordId, patch))
      this.cards = await this.readCardMap()
      this.refresh()
    })
  }

  /** The cards the learner deleted, with the revision each was deleted at: what the import screen needs to offer restoring them. */
  deletedCards(): Promise<ReadonlyMap<WordId, number>> {
    return readDeletedCards(this.db.driver)
  }

  deleteCard(wordId: WordId): Promise<void> {
    return this.guarded(async () => {
      await this.db.transaction((tx) => deleteCard(tx, wordId))
      this.cards = await this.readCardMap()
      this.refresh()
    })
  }

  /**
   * Writes what a previewed import decided, all or nothing (one transaction): new and course-matching cards, the
   * duplicates and deleted cards the learner chose to keep, and newer revisions of cards held (the learner's own edits
   * are kept). Refuses before writing anything when the import would pass the limit.
   * The cards are the learner's current L1's.
   */
  importCards(preview: ImportPreview, choices: ImportChoices): Promise<ImportOutcome> {
    return this.guarded(async () => {
      if (preview.overLimit) throw new CardImportRefused('over_limit')
      const l1 = this.l1
      const parsed = new Map(choices.cards.map((c) => [c.wordId, c]))
      let added = 0
      let updated = 0
      const brought = new Set<WordId>()
      await this.db.transaction(async (tx) => {
        for (const row of preview.rows) {
          const written =
            row.status === 'new' || row.status === 'course_match' || row.status === 'updated' ||
            (row.status === 'duplicate' && choices.keepBoth.has(row.wordId)) ||
            (row.status === 'deleted' && choices.restore.has(row.wordId))
          if (!written) continue
          const imported = parsed.get(row.wordId)
          if (!imported) throw new Error(`The import has no card for ${row.wordId}`)
          // A restored card still holds the fields it was deleted with, so any stored row can carry stale optional fields.
          const doc = await getDocument(tx, 'card', row.wordId)
          const held = row.status === 'updated' && doc && !doc.deleted ? cardFromFields(row.wordId, doc.fields) : null
          if (row.status === 'updated' && !held) throw new Error(`No card ${row.wordId} to update`)
          // A field the learner changed in Wordado is kept; the rest follows the file.
          const kept = Object.fromEntries(Object.entries(held?.content ?? {}).filter(([name]) => held?.editedFields.includes(name)))
          const merged = { ...imported.content, ...kept } as CardContent
          const fields = cardToFields({
            content: merged,
            source: held?.source ?? 'import',
            l1: held?.l1 ?? l1,
            revision: held ? Math.max(row.revision, held.revision) : row.revision,
            fileRevision: row.revision,
            editedFields: held ? [...held.editedFields] : [],
            ...(held?.studyAgainReps !== undefined ? { studyAgainReps: held.studyAgainReps } : {}),
            ...(imported.deck !== undefined ? { deck: imported.deck } : {}),
            // A card keeps the time it first entered Wordado through an update; every other row is new to the learner now.
            ...(held ? (held.createdAt !== undefined ? { createdAt: held.createdAt } : {}) : { createdAt: this.env.now() }),
          })
          // A patch only adds or overwrites, so an optional field the newer revision dropped is cleared with null.
          const cleared = Object.fromEntries(
            [
              ...clearableCardFields(merged.type).filter((name) => doc?.fields[name] != null && fields[name] === undefined),
              ...(row.status === 'deleted' && doc?.fields['studyAgainReps'] != null ? ['studyAgainReps'] : []),
            ].map((name) => [name, null]),
          )
          const problems = validateCardFields({ ...fields, ...cleared }, false)
          if (problems.length > 0) throw new Error(`Invalid card ${row.wordId}: ${problems.join(', ')}`)
          await writeLocalPatch(tx, 'card', row.wordId, { ...fields, ...cleared } as Fields, row.status === 'updated' ? undefined : false)
          if (row.status === 'updated') updated += 1
          else added += 1
        }
        const targets = new Set(preview.rows.filter((row) => row.studyAgain === true).map((row) => (row.status === 'same_text' ? row.duplicateOfWordId : row.wordId)))
        const flags = targets.size > 0 ? await readFlags(tx) : new Map()
        for (const target of targets) {
          if (target === undefined || flags.has(target)) continue
          const doc = await getDocument(tx, 'card', target)
          const card = doc && !doc.deleted ? cardFromFields(target, doc.fields) : null
          const reps = this.learner.states.get(target)?.reps
          if (!card || reps === undefined) continue
          brought.add(target)
          if (card.studyAgainReps === reps) continue
          const problems = validateCardFields({ ...doc?.fields, studyAgainReps: reps }, false)
          if (problems.length > 0) throw new Error(`Invalid card ${target}: ${problems.join(', ')}`)
          await writeLocalPatch(tx, 'card', target, { studyAgainReps: reps })
        }
      })
      this.cards = await this.readCardMap()
      this.refresh()
      return { added, updated, studyAgain: brought.size }
    })
  }

  /** Files a content report; it syncs like any document (spec §8.10). */
  report(input: ContentReportInput): Promise<string> {
    return this.guarded(() => this.db.transaction((tx) => addContentReport(tx, this.env, { ...input, l1: this.l1 })))
  }

  /** The learner's content reports, for telling them what has been fixed (spec §8.10, plan 8b). */
  reports(): Promise<ReportRecord[]> {
    return this.guarded(() => readReports(this.db.driver))
  }

  /** The one capability check (spec §8.8): the cached entitlement, honoured until its expiry. */
  canUse(capability: Capability): boolean {
    return canUse(capability, this.entitlement, this.env.now())
  }

  async sync(options: { force?: boolean } = {}): Promise<SyncOutcome> {
    if (!this.engine) return 'skipped'
    const outcome = await this.engine.sync(options)
    // A push can settle documents (a merge another device won) even when the pull then fails.
    if (outcome !== 'skipped') {
      await this.reloadDocuments()
      this.xp = await readPulledXp(this.db.driver)
    }
    this.refresh()
    return outcome
  }

  /**
   * Binds this database to an account (demo carry-over, spec §8.6). Every row
   * stays. With a transport, the Client syncs through it from now on: the
   * demo's answers then reach the account from the demo's own device.
   */
  attachUser(userId: string, transport?: SyncTransport): Promise<void> {
    return this.guarded(async () => {
      await this.db.transaction((tx) => setUserId(tx, userId))
      this.userId = userId
      if (transport && !this.engine) {
        this.engine = new SyncEngine({ db: this.db, env: this.env, learner: this.learner, transport })
        this.engine.onStatus = () => this.refresh()
      }
      this.refresh()
    })
  }

  /** Clips of one level's live words, for the whole-level download (spec §9.3); empty before a pack is active. */
  levelClips(level: CefrLevel): AudioClip[] {
    const ctx = this.context()
    return ctx ? levelClips(ctx, level) : []
  }

  /**
   * Refuses new work, waits for what is in flight, then closes the database.
   * Resolves only once the driver has let go of the file (spec §9.1: the tab
   * that takes over may open it the moment this resolves).
   */
  async close(): Promise<void> {
    this.closing = true
    await this.idle()
    await this.db.close()
  }
}
