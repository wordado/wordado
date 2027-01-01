# Vocabulary Learning App — Design Specification

**Status:** Revised after design review — pending re-approval (see §16)
**Date:** 2026-09-20
**Name:** Wordado

---

## 1. Summary

A cross-platform application for learning vocabulary. Learners study a
curated, CEFR-levelled corpus of words of a target language with translations
into their native language, maintain a personal dictionary of their own words, and
practise through game modes driven by a spaced-repetition scheduler. Progress
is tracked honestly, and weekly leagues provide social motivation.

A learner's **course** is a target language and a native language (L1).
English is the first target language; German is the second (decided
2026-10-21, issue #313, §5.5). The target language is a field in every record
that names a word, so a further target language is added as content and a
language profile, not as a migration.

**Platforms:** browser (desktop and mobile web) first; iOS and Android follow
the MVP (§14).

---

## 2. Goals and non-goals

### Goals

1. A learner can go from zero to studying in under two minutes. The onboarding
   budget that makes this true is in §8.6.
2. Study works with no network connection; progress reconciles on reconnect.
3. The built-in corpus is identical on every device and every platform running
   the same corpus version.
4. Words a learner adds themselves are first-class — usable in every game mode,
   scheduled by the same algorithm as built-in words.
5. Progress reporting distinguishes motivation metrics (XP, streaks) from
   learning metrics (retention, mastery).
6. Competition is always plausibly winnable, for a beginner and a veteran alike.
7. No learning data is ever discarded by the system. Anti-cheat, clock
   problems, and version skew may cost a learner XP; they never cost a review.

### Non-goals

Explicitly out of scope for this specification. Each is a plausible future
product; none belongs here.

- Grammar instruction or explanation
- Conversation or speaking practice
- Teacher, classroom, or organisation accounts
- User-to-user content sharing or community-authored word lists
- Pricing, subscriptions, or payment handling. (The free-tier principle and the
  entitlement architecture are in §8.8, so that charging later needs no
  migration; the business model, prices, providers, and checkout are not
  specified here.)
- Target languages beyond those named in §3. The design admits more (§5.5);
  nothing is built for a third.
- Native desktop applications (macOS/Windows binaries)

---

## 3. Product decisions

These were settled during design and are not open questions, with one
exception: rows marked † were changed after the original approval and are
awaiting confirmation. §16 lists every such change and its status.

| Decision | Choice | Rationale |
|---|---|---|
| Language direction | One target language per course; English first, German second (decided 2026-10-21) | One corpus per target language, N translation columns each. The target is a field wherever a word is named, so a target is added as content and a language profile (§5.5), not as a migration. |
| Core loop | FSRS spaced repetition, with a CEFR level path layered on top | Scheduler decides *what* to study; the level path decides what is *available* to study by default. Collections and linked personal words can pull a word forward (§8.9, §6.1). |
| Memory model | One FSRS state per word, not per (word, skill) | Per-skill state multiplies review load by the number of skills. Mode escalation compensates; see §7.5. |
| Offline | Offline-first with sync | Retrofitting offline support is far more expensive than building it in. |
| Desktop | Browser web app | No install, instant updates, doubles as the marketing surface. |
| Accounts † | Account required to persist; demo session carries over on sign-up | Every persisted record has a `user_id` from creation; no anonymous-profile claim/merge logic. See §8.6. |
| Personal words | Server-side auto-enrichment, user-editable | Makes user-added words usable by listening and context games. |
| Leaderboards | Weekly leagues (default) + friends + opt-in global | Leagues keep competition winnable and bound cheating payoff. |
| Architecture | Shared TypeScript core and client data layer; React web; Expo mobile (after the MVP); Hono on Cloudflare Workers with Postgres | The expensive-to-get-wrong logic exists exactly once. |
| MVP client | Web only (decided 2026-09-21) | One client proves the core loop. `core` and `client-data` make mobile mostly view work afterwards. Replaces the earlier decision to launch on all three platforms. |
| Hosting | Cloudflare: Workers, R2, Queues, Hyperdrive | One platform, free egress for audio and packs, generous free tiers. Constraints in §4.4. |
| Spend | The MVP runs on free service tiers | A beta should cost almost nothing to keep alive. Every vendor sits behind an interface and is listed, with its limits, in §17. |
| Build | GitHub, with GitHub Actions for CI, deploy, and the corpus pipeline | One place for code, checks, and releases (§4.4). |

### Launch configuration

The full product is described first; the MVP subset follows.

- **MVP (Phase 1a):** web client only; Bulgarian; A1–B1; flashcard, multiple
  choice, listening by selection, matching. As built: Bulgarian, German and
  Spanish, A1–C1. See §14.
- **Target languages:** English; German (decided 2026-10-21, #313), which joins
  the beta when its corpus passes the AI review gate (§14). Each target has
  its own L1s: German ships for Bulgarian, Spanish and English speakers.
  English as an L1 is new with it.
- **CEFR levels:** A1, A2, B1, B2, C1. (C2 is out of scope.)
- **Native languages (L1):** Bulgarian, Spanish, German, French, Russian.
  Bulgarian is the lead language and ships first (§14).
- **Game modes:** flashcard, multiple choice, listening, typing/fill-in-the-blank,
  matching (practice only).

---

## 4. Architecture

### 4.1 Package layout

A monorepo with six packages.

```
core/         Pure TypeScript. No I/O, no framework, no platform APIs.
              SRS scheduler, level gating, game session state machine,
              distractor generation, sync reconciliation, XP and streak
              derivation, validation.

client-data/  Shared by web and mobile. Local schema and migrations,
              repositories, outbox, sync engine (push/pull, retry,
              backoff), corpus pack loader. Talks to SQLite through a
              small SqlDriver interface; knows nothing about which
              SQLite it is. Also holds presentation-agnostic React hooks
              (session, progress, sync status).

web/          React + Vite. Implements SqlDriver with wa-sqlite over OPFS.
              Service worker for offline shell and asset caching.

mobile/       Expo (React Native). Implements SqlDriver with expo-sqlite.
              OTA updates via Expo Updates. Not part of the MVP (§14).

server/       Hono on Cloudflare Workers. Postgres through Hyperdrive
              (sole store of record). R2 + CDN (audio, packs).
              Queues for batch jobs. See §4.4.

pipeline/     Build-time corpus pipeline (§5.4). Runs in GitHub Actions,
              never at runtime. Produces packs and uploads them to R2.
```

`core` is the only place learning rules exist. Clients are renderers over it.
This is the central architectural constraint: if a scheduling or grading rule
appears in `web/` or `mobile/`, it is a defect.

`client-data` exists for the same reason. The outbox and sync engine do I/O,
so they cannot live in `core` — but they are exactly the code where two
implementations would diverge silently. If outbox or sync logic appears in
`web/` or `mobile/`, it is a defect. The two clients differ only in their
`SqlDriver` implementation and their views.

Because `core` has no I/O, the majority of the test suite runs in-process with
no device, emulator, or database. `client-data` is tested in-process against an
in-memory SQLite driver.

### 4.2 Why the UI is written twice

The choice was between sharing the UI (Flutter, a Capacitor-wrapped PWA, or
Expo for web via react-native-web) and sharing the logic. Logic sharing won:
the scheduler, the sync protocol, and the grading rules are where divergence is
expensive and bugs are silent, and they are shared completely. The UI is
comparatively cheap, and writing it natively per platform gives a real browser
experience on desktop (where a canvas-rendered or webview-wrapped app is
noticeably worse) and a real native feel on mobile.

Expo for web deserves a specific answer because the stack is already React on
both sides. It was rejected for the views — react-native-web output is a poor
fit for the desktop browser, which doubles as the marketing surface — but most
of its benefit is captured anyway: both clients are React, so everything below
the view layer (hooks, view-models, session and sync state) is shared through
`client-data`. Only the leaf components are written twice.

The MVP ships the web client alone (§3). Nothing above changes: the argument
is about where sharing pays, and `client-data` is built against the `SqlDriver`
interface from the start so that the mobile client, when it comes, is views and
one driver.

### 4.3 Version skew

`core` exists once in source but in many deployed versions: the server runs
one, and every installed client runs whichever it shipped with. Three rules
keep that safe.

1. **Every `review_event` records the `scheduler_version`** of the `core` that
   produced it. The grade stored in the event is a fact about what happened;
   it is never recomputed.
2. **The server's derivation is authoritative.** Clients derive review state
   locally for offline use and replace it with the server's on pull (§9.2).
   When the server's scheduler version changes — a new FSRS release or new
   parameters — it re-derives all review state from the event log, and clients
   receive the result on their next pull. Any change to scheduling rules or
   parameters is a version bump. Mastery-tier thresholds are presentational:
   changing them re-labels existing state and needs no re-derivation.
3. **A minimum client version gates sync.** The sync API refuses clients below
   `min_sync_version` with an upgrade-required response. The client keeps its
   outbox intact and uploads after upgrading. Study continues offline in the
   meantime.

**The rebase rule.** Every derived state the server returns carries, per
device, the highest `device_seq` it included. A client replacing its local
state with the server's then re-applies its own events above that mark — the
ones still in its outbox or pushed after the server's snapshot — so a pull
never rolls back answers the learner has just given.

**A client older than the server's scheduler** keeps working. Its local
derivations are provisional, and the server's replace them at the next pull;
due dates may differ by a day or so in between, which is tolerable. When a
scheduler change is large enough for that to matter, `min_sync_version` is
raised with it.

**What the learner sees after a re-derivation** is, at most, a changed
due-today figure. Re-derivations are rare and deliberate, are run when few
learners are active, and are noted in the release notes; they never discard an
answer.

Floating-point results may differ in the last bits across JavaScript engines
(Hermes, V8, JavaScriptCore). This is harmless because of rule 2; conformance
tests compare client and server derivations within a tolerance (same due day,
stability within a small relative epsilon) rather than bit-for-bit.

### 4.4 Platform and build

**Cloudflare Workers shape the server.** A Worker is a request handler, not a
long-running process, and that has four consequences.

1. *No Node-only APIs in `server/`.* `core` is already pure TypeScript, which
   is what lets the same replay code run in the browser and in a Worker. Hono
   also runs on Node, so the exit path from Workers is a change of adapter,
   not a rewrite.
2. *Postgres is reached through Hyperdrive*, which pools connections to a
   managed Postgres in an EU region. The data model in §6 is unchanged:
   transactions, ICU collations, and a large `review_event` table all remain
   available. D1 was considered and rejected for the store of record — it is
   SQLite with a single writer and a small size cap — though it would do for
   a beta if Postgres hosting ever became the obstacle.
3. *CPU time per request is capped*, tightly on the free plan. Request
   handlers must stay light: sync ingests a page of events and re-derives only
   the words those events touch. Anything heavier is a batch job.
4. *Batch jobs run through Queues.* The full re-derivation of §4.3 is fanned
   out as one message per user, each small enough to finish inside a consumer's
   limits and safe to retry. League rollover (Phase 2) uses the same pattern,
   started by a Cron Trigger.

Audio and corpus packs live in R2 behind Cloudflare's CDN; R2 charges nothing
for egress, which is what makes lazy audio fetching (§9.3) cheap.

**GitHub and GitHub Actions carry the build.**

- *CI on every pull request:* typecheck, lint, the `core` and `client-data`
  suites, and server integration tests against a Postgres service container.
  Nothing merges red.
- *Deploy on merge to `main`:* database migrations (forward-only), then the
  Worker and the web app's static assets, through Cloudflare's Wrangler action.
  Pull requests get a preview deployment. Its database is emptied before each
  one, so a pull request's own migrations always run from the start (#205).
- *The corpus pipeline is a manually started workflow.* It builds the packs,
  runs the corpus pipeline tests (§13), uploads packs and audio to R2, and
  only then publishes the new version manifest — so a client can never see a
  version whose files are not all in place.
- *Secrets* (Cloudflare API token, database URL, vendor keys) live in GitHub
  environment secrets, never in the repository. Production deploys use a
  protected environment.
- Mobile builds are out of scope until the mobile client exists.

**Local development.** The whole MVP runs on a developer's machine, with no
cloud account and no network connection. Cloudflare hosts the deployed product;
it is not needed to build or run it.

- *One command starts everything:* the web app on the Vite dev server, the
  Worker beside it, and a Postgres container.
- *The Worker runs locally in the production runtime.* Wrangler (or the
  Cloudflare Vite plugin) runs it through Miniflare on `workerd`, the same
  runtime Cloudflare uses, with R2 and Queues simulated on disk.
- *The database is Postgres in Docker* — the same image CI uses. Hyperdrive is
  bypassed locally: the binding is pointed straight at the container through
  its local connection string, supplied as an environment variable so that no
  credentials reach the repository.
- *External services are stubbed.* Sign-in codes are printed to the console
  instead of being emailed; the LLM gateway and TTS are replaced by fixtures.
  A seeded sample pack and its audio load from the local R2 simulation.
- *Browser features work on `localhost`,* which browsers treat as a secure
  context: OPFS, the service worker, installation, and Web Push.
- `core` and `client-data` need only Node: their suites run without the Worker,
  the database, or a browser.

**What local runs do not prove.** Platform limits — above all the CPU cap
(§17) — and Hyperdrive's pooling are only real on Cloudflare. Every pull
request therefore gets a preview deployment, and anything CPU-sensitive (event
replay on sync, queued re-derivation) is exercised there before merge, not only
locally.

---

## 5. Content

### 5.1 Corpus packs

Built-in content is a **versioned build artifact, not editable rows**.

A build-time pipeline produces numbered corpus packs, one per (target
language, version, L1), each containing every level:

```
corpus-v7-bg.pack          English for Bulgarian speakers
corpus-v7-es.pack
de/corpus-v1-bg.pack       German for Bulgarian speakers
de/corpus-v1-en.pack
...
```

Each target language is its own corpus, with its own version counter, its own
manifest and its own release rhythm; the English corpus keeps `manifest.json`
and the names its clients already know, and every later target lives under its
code (`de/manifest.json`). A pack says which target it teaches in its
`target` field, and the manifest repeats it on each descriptor; a client reads
the fields, never the file name.

At ~7,100 text entries a full pack is on the order of a megabyte or two, so
packs are not split by level and updates are whole-pack refetches, not deltas.
Shipping every level in one pack also gives the client a complete headword
index, which personal-word linking depends on (§8.2).

A client's content is described by a **pack manifest, which is a list**. At
launch the list has one item — the corpus pack for the learner's course, chosen
by `target` and `l1` — but the loader accepts several, each with its own version and checksum, and entry IDs
are unique across packs. This costs nothing now and keeps separately
distributed content possible later (§8.8) without changing the loader or the
ID scheme.

A release also carries a **trial pack** per L1 of its target,
`trial-v<n>-<l1>.trial` (under the target's directory for every target but
English),
listed by `trial-manifest.json` beside `manifest.json`; the extension keeps
anything that handles the course's packs by name from taking one for a course
pack. A trial pack is a pack with the course's pack ID and fewer units: the
first unit of every level, whole, with its entries exactly as the course ships
them. It carries one more field, `trial`, with `probes` (the placement test's
words, 40 per level by default, drawn uniformly from the level's live entries
and seeded by the corpus version and the level, so a release is byte-identical
everywhere) and `course` (the units and live words per level of the whole
course, counting only the words taught and the units that have one). Probes are test words only: they are in no unit, theme, search or
count, and are never studied. The demo (§8.6) installs it.

Each pack contains entry records, unit definitions, theme definitions (§8.9),
and an audio manifest (URLs
and checksums; audio files themselves live on the CDN and are fetched
separately). Clients download the pack for their course, verify a checksum, and
load it into local SQLite as read-only data.

Publishing new content means publishing version *n+1*. A given corpus version
is immutable and byte-identical everywhere — which matters, because
spaced-repetition state points at corpus entries by stable ID for years.

**Stability rules across versions:**

- Entry IDs and unit IDs are stable. An ID is never reused.
- A **revised** entry (corrected translation, new example) keeps its ID and its
  learners' review state.
- A **retired** entry stays in the pack flagged `retired`. It is never
  introduced as a new word and never used as a distractor, but learners who
  already have review state for it keep reviewing it.
- An entry **known from the start** ships with `taught: false` (issues #285,
  #288): a grammar word every learner already knows, such as the articles and
  helper verbs. The pipeline marks it from a list of entry IDs; the field is
  absent on every other entry, so their bytes do not change. The search
  (§8.13) finds it, and wherever words are listed it shows as *Known*, with
  only "Report this word" in its menu. It is never introduced, reviewed,
  practised, asked in the placement test, or used as a distractor or a
  matching tile. A learner who started it before it was marked keeps its
  review state; it no longer comes up. It keeps its ID and its unit, like any
  live entry, and is not listed among the learner's words set aside (§7.4).
- An entry that **moves** to another unit or level carries its review state
  with it. Unit unlocks are never revoked by a corpus update; completion
  percentages are simply recomputed.
- **Retired entries, and entries known from the start, are invisible to
  every progress rule** — unit unlocking, unit and level completion, theme
  size. A rule that waited for such a word to be introduced would wait forever
  (§7.2). A unit whose entries are all retired or known from the start counts
  as done, and the path does not show it (§7.2).

**Versions and compatibility.** The corpus version number is global within a
target language; the manifest lists which L1 packs exist at each version, since
L1s are released at different times (§14). Every pack carries a `schema_version`. A client that
meets a pack schema newer than it understands keeps its current pack and asks
the learner to update the app. A downloaded pack is swapped in at the start of
the next session, never in the middle of one.

### 5.2 Entry contents

**An entry is one sense of a headword**, not a headword. *bank* (noun, money)
and *bank* (noun, river) are two entries with two IDs, two translation sets,
and independent review state. Identity is (headword, part of speech, sense).
Most headwords at A1–B1 need only one entry; the pipeline splits only where
the L1 translations genuinely diverge.

Each corpus entry carries:

- Headword, in the target language, plus accepted spelling variants
  (*colour* / *color*)
- Part of speech
- Sense gloss — a few words, per L1, shown wherever the headword alone is
  ambiguous ("bank — *money*"). In a multiple-choice question and its answers
  it stands on a line of its own under the translation, smaller and without
  brackets; elsewhere it follows the translation in brackets.
- IPA transcription
- CEFR level (A1–C1)
- Audio reference (TTS-generated at build time, in the voices the target
  language's profile names, §5.5: UK and US for English, one standard voice
  for German)
- Grammar block, optional, with the fields the target language's profile
  declares (§5.5). English declares none. German declares, for a noun, the
  gender and the plural; for a verb, whether it is separable, irregular, and
  its auxiliary. A noun used only in the plural (*Leute*, *Eltern*) has the
  gender `pl`, its plural form as the headword and no separate plural, and is
  shown with the plural article (decided 2026-10-21, #316). The block is shown with the headword wherever the headword
  is shown, in a per-language layout; a client that meets a field it does not
  know shows nothing for it.
- Example sentences in the target language: at least one when a level first ships, three
  to five by the time cloze ships for that level (§14). With only one or two,
  learners memorise the cloze sentence instead of the word.
- Optional image, for concrete A1–A2 nouns only (Phase 2). Images must be
  generated in-house or carry a licence permitting commercial use (§5.4).
- Per supported L1: one primary translation plus accepted alternates
- Theme tags, drawn from a curated theme list. An entry may carry several.
  Themes group words into units and are offered to the learner as theme
  collections (§8.9).
- Exam tags (Phase 3; see §8.9)
- `retired` flag
- `taught` flag, present only as `false`: an entry known from the start (§5.1)

### 5.3 Corpus scale

Approximate targets per level, counted in entries (senses):

| Level | Entries |
|---|---|
| A1 | ~600 |
| A2 | ~1,000 |
| B1 | ~1,500 |
| B2 | ~2,000 |
| C1 | ~2,000 |
| **Total** | **~7,100** |

### 5.4 Sourcing and licensing

The corpus is built in-house:

1. Candidate headwords drawn from open frequency data (e.g. subtitle- and
   web-derived open frequency lists).
2. CEFR banding assigned by frequency band plus LLM classification.
3. Review of banding, every translation set and every example sentence, in
   two tiers (below): AI review with native-speaker checks of what it flags
   before a release, and full native-speaker review afterwards.
4. Example sentences generated, then reviewed as in step 3.
5. Audio generated by batch TTS at pipeline time, to a **quality bar**: a
   neural voice, a native-speaker spot-listen of a sample from every batch, and
   automatic re-generation of any clip reported through the in-app
   report-an-error path.

**Review tiers.** An LLM wrote every sense, translation, example, level and
unit title, so a different model checks it before learners do:

- *AI review (gates a release).* Reviewer models from families other than the
  one that wrote the content check every row against the same rules a native
  reviewer follows. A row goes to a native speaker when the voting rule says
  so; it is fixed before the release, and the rest ship as AI-reviewed. The
  voting rule (how many reviewers must flag a row) is the cheapest one that
  catches nearly all the errors a native speaker finds in a labelled sample;
  until a pilot has measured it, any one reviewer's flag sends a row to a
  native speaker. Learners are marked right or wrong against translations and
  alternates, which is why a release waits for this tier.
- *Native-speaker review (does not gate the beta).* The whole corpus is still
  reviewed by native speakers, queue by queue, in the order learners meet the
  words. A queue gates releases again once it has been reviewed in full. For
  the general launch (Phase 1b), the translations of every shipped L1 are
  reviewed in full (§14).
- *Learner reports (ongoing).* Learners are native speakers of their L1, so
  their reports on translations are a strong signal; §8.10 routes them back
  into review.

AI review cannot catch what all its reviewers miss together, and a wrong
alternate is silent (the learner is marked right and never reports it). Those
are the gaps native-speaker review closes.

**Constraint:** the Oxford 3000/5000 and the English Vocabulary Profile are
licensed works. Their word lists and level assignments must not be copied. See
§12, Risk R1.

**Constraint:** "open" does not mean "commercially usable". Several widely used
frequency lists are share-alike (CC-BY-SA) or research/non-commercial only.
Every input to the pipeline needs a licence that permits commercial use
without imposing share-alike on the resulting corpus. The same check applies
to the dictionary API used for enrichment (§8.2), many of which forbid
permanent caching of results. Both are legal-review items in §15.

### 5.5 Target languages and language profiles

Decided 2026-10-21 (#313): German is the second target language, built with
the same pipeline, the same stages and the same review gate as English, at
A1–C1, for Bulgarian, Spanish and English speakers. The English beta does not
wait for it; German joins the beta when its corpus passes the gate.

**One pipeline, one profile per language.** The pipeline's stages (frequency
ranking, lemmas, senses, titles, themes, translation, AI review, audio,
assembly) do not depend on the language they process. What does is collected
in a **language profile**, one per target language, that the configuration
names:

- the sources: which frequency lists, and which public level references
  (for German the Goethe-Institut word lists for A1–B1; B2–C1 come from the
  frequency bands, as they do for English);
- the prompt sections of each stage that describe the language: what counts
  as a lemma (for German: compounds, the four cases, capitalised nouns,
  separable verbs), how a sense is split, what the grammar block must carry;
- the lemma rules and the language's own lemma cache;
- the voices: English has two accents, German one standard voice;
- the **grammar schema**: the fields an entry's grammar block may carry, with
  their allowed values, which the pack validation checks. A target language
  with different grammar declares a different schema (gender, aspect and stress
  for Russian, say); the entry format, the stages and the clients do not
  change for it. The app renders whatever fields a block carries, with a label
  set per language.

A second copy of the pipeline per language is ruled out: it would drift, and
the content repository's workflows and the review app would have to follow
both.

**Content layout.** Each target language has its own content directory
(`content/<target>/`) with its own caches, decisions, audio, registry and
published packs. The caches are keyed by word forms and headwords, and a German
*Bank* is not an English *bank*; the translation caches are keyed by (target,
L1). The English content moves under `content/en/` in the same step.

**Enrichment (§8.2)** uses the same profile when it drafts a learner's own
word, so a target language has every feature of §8.2 as soon as it has a
profile.

**Scripts.** English and German are Latin-script, so typing modes need no
input method beyond the keyboard. A target language in another script would
need its typing modes and its placement test considered, and the fonts of
§11.2; nothing of the kind is planned.

---

## 6. Data model

### 6.1 Two word tables, one review table

```
corpus_entry        Read-only shipped content. Keyed by stable entry_id.
                    Carries target_language ('en' or 'de'; §5.5). Entry IDs
                    are unique across targets.

user_word           Anything the user added or customised.
                    Either a standalone word, or a sparse patch over a
                    corpus_entry (their own translation, mnemonic, or note).
                    A patch stores only changed fields — never a copy.

review_state        One row per (user, word_id). Holds FSRS memory
                    parameters: stability, difficulty, due date, review
                    count, lapses. Agnostic as to whether the word came
                    from corpus_entry or user_word.
```

`review_state` being source-agnostic is what makes personal words genuinely
first-class: every game mode, every progress metric, and the scheduler itself
operate on review state without caring where the word originated.

**`word_id` is a single namespaced identifier**, so that "agnostic" has a
concrete representation:

- `c:<entry_id>` — a corpus entry.
- `u:<uuid>` — a standalone user word.

A sparse patch over a corpus entry does **not** mint a new ID: review state and
events stay on `c:<entry_id>`, and the patch only changes what is displayed.
Review state, review events, and game sessions reference `word_id` and nothing
else.

**One word, one review state.** Two paths could otherwise create duplicates:

- *Learner adds a word the corpus already has* (at any level, locked or not).
  The client checks the full-corpus headword index, and the learner links the
  matching entry instead of creating a `u:` word. The entry becomes available
  to that learner immediately, ahead of its unit, under its `c:` ID. When the
  unit later unlocks, the word is simply already in review.
- *A later corpus version adds a word the learner already has as `u:`.* The
  client offers a merge (the learner confirms, because the senses may differ).
  A merge writes a `word_alias` record (`u:… → c:…`). Events are immutable and
  are not rewritten; replay resolves aliases before grouping events by word.

### 6.2 Other principal entities

- `user` — identity, display name, L1, UI language, declared level (which also
  defines which units are *assumed known*; §7.2), settings, privacy flags.
- `review_event` — immutable append-only log of individual answers. Fields:
  `review_id` (client UUID), `user_id`, `word_id`, `mode`, `direction`,
  `grade`, `latency_ms`, `practice` flag (§7.4), `client_ts`,
  `client_tz_offset`, `device_id`, `device_seq` (per-device monotonic counter),
  `scheduler_version`; plus server-assigned `received_at`, `effective_ts`
  (immutable once assigned), and `xp_eligible` (§9.2, §10).
- `day_complete` — immutable event: (user, `local_date`, rule version). The
  only input to streaks; see §8.4.
- `device` — (user, `device_id`): the last accepted `device_seq` and
  `effective_ts`, used by the sync window (§9.2). A browser whose storage was
  cleared simply becomes a new device.
- `word_flag` — versioned document per (user, `word_id`): *known* or
  *suspended*; see §7.4.
- `word_learn` — versioned document per (user, `word_id`): a word the
  learner chose to learn, with the time of choosing; see §7.4.
- `unit_unlock` — grow-only set of (user, unit). Mastery and completion are
  derived from `review_state`, never stored.
- `word_alias` — user-word-to-corpus-entry merges; see §6.1.
- `enrichment_cache` — globally shared, in two parts (language-independent,
  and per L1); see §8.2.
- `league_membership` — user, week, cohort, tier.
- `league_xp` — (user, week) XP total, recomputed from events whenever that
  week's events change; a cache, not a counter. See §8.5.
- `xp_total` — per-user lifetime XP; likewise derived.
- `friendship` and `invite` — Phase 2; see §8.5.
- `content_report` — a learner's report of a wrong translation, sentence, or
  audio clip; see §8.10.
- `push_subscription` — a browser's Web Push endpoint, for reminders; see §8.11.
- `entitlement` — per user: tier, quotas, `source`, `expires_at`. Server-owned;
  read-only on clients. One tier exists at launch; see §8.8.

---

## 7. Learning engine

### 7.1 Scheduler: FSRS

FSRS with default parameters. Chosen over SM-2 because it is an open algorithm
with mature TypeScript implementations, delivers better retention per review,
and requires no per-user training data to work well from day one.

Each answer produces a grade (Again / Hard / Good / Easy). FSRS returns an
updated stability and difficulty and the next due date. Per-user parameter
optimisation — refitting the model to an individual's review history — is
deferred to Phase 3.

The FSRS library version and parameter set are part of `scheduler_version`
(§4.3).

**Desired retention.** FSRS schedules each review for the moment predicted
recall falls to a target. The learner chooses that target as a plain-language
setting — *relaxed*, *standard* (default), or *intensive* — trading daily
workload against how much is remembered. The setting affects only the interval
computed from a word's stability, never the stability itself, so changing it
reschedules due dates immediately and needs no replay. It syncs with other
settings (§9.2). Target values are tuning items (§15).

### 7.2 Level path

The learner declares a CEFR level, or takes a **placement test**: roughly 30
words, binary-searching across frequency bands to estimate a level in about two
minutes. The placement test is optional: the setup's level step offers it beside
the choice of a level (it runs inside the setup, and its result comes back to the
step as the chosen level, which can still be changed), and it can be taken later
from settings; it is never a blocking onboarding step (§8.6). It is offered only
where it can run: enough words of the first two levels at least.

**How the test asks** (owner's decision, 2026-10-14, issue 277). A question shows the word in the learner's
language and offers four English words; "I don't know" counts as wrong. A level counts as known at 7 right
answers of 8, and its probe ends at the second wrong answer. The test leaves out international words: a word
whose beginning looks like its translation's, once both are written in the same plain letters ("information" and
"información", "telephone" and "телефон"), because recognising one shows nothing about the learner's English. All
three make the test harder than reading an English word and picking its meaning from four, which placed learners
above the level a full test gives them: a learner placed too high skips the words they needed, while one placed
too low only meets words they already know.

Where the installed pack has `trial.probes` (§5.1), the test draws its words
from them alone; its wrong options come from the probes and the units' entries
together. The demo asks for a level or offers the test, as the setup does for an
account. When the demo is carried into an account (§8.6), the declared level
goes with it, and the account's device remembers that the question is owed: the
first time the home screen opens on a course with more than one level, the level
step stands in its place, alone, with that level selected and the test on offer.
Continue ends it for good, whatever was chosen; the other screens stay within
reach meanwhile.

**Placement consequences.** A learner placed at level *L* has every unit below
*L* unlocked and marked *assumed known*. Those words are **not** fed into the
new-word queue — a B1 learner is not made to grind 1,600 A-level words. They
remain available and are eligible as distractors. Level completion for an
assumed-known band is shown as "skipped — placed above", never as 100%.

*Assumed known* is not stored per word: it is every never-introduced word in a
unit below the learner's declared level (§6.2), so it follows the level if the
learner changes it. Raising the level skips more; lowering it returns
never-introduced words to the queue. No review state is ever deleted either
way. "Review this level" uses the collection mechanism (§8.9): a level can be
chosen as a collection, which puts its words at the front of the new-word
queue.

Words are grouped into **units** of approximately 20 thematically related words.

**Unit unlock rule.** The next unit unlocks as soon as every live word of the
current unit has been introduced. *Live* excludes retired entries, entries
known from the start (§5.1) and words the learner has flagged known or
suspended (§7.4). The *current unit* is
the earliest unlocked unit in path order that still has a live, never-introduced
word; words pulled forward by a collection or a personal-word link count as
introduced in whichever unit holds them.

**A unit with nothing to teach.** A unit whose entries are all retired or
known from the start has no live word: it never holds up the path, and the
path screen leaves it out, as "0 of 0 started" would tell the learner nothing
(issue #288). The units shown, and the count in "Show all", are the units
left; a link from the search to such a unit names it without a link. Words
the learner set aside do not count here: a unit whose words are all set aside
stays on the path, where they can be brought back.

The gate is about *introduction* only, so that the new-word queue never runs
dry. An earlier draft also required a successful later-day review of 80% of the
unit; FSRS schedules the first review two to four days out, and longer after an
*Easy*, so that rule would have left the learner with no new words for days
after every unit. Two cosmetic markers carry the sense of progress instead:
*unit complete* when 80% of a unit's live words have a successful non-practice
review on a later day, and *unit mastered* when 90% are mature.

The critical separation: **units control what is available; FSRS controls what
is due.** A study session draws from everything the learner has ever unlocked,
scheduled by FSRS — not from the current unit. The unit path exists to give the
learner a visible map and a sense of place, not to constrain daily review.

**What the path offers.** The current unit carries the way into the daily
session, shown only while that session has something in it — a review due or a
new word left of the day's quota, the same rule as the home screen. When it has
nothing, the unit says so in its place. Every unit with at least one live word
that is not set aside also offers **practice of that unit** (§7.4): the one
being studied, the ones behind it, and the ones still locked, so a learner can
go back over a unit or look ahead at one at any time. Such practice uses all
the unit's words, started or not, and starts none of them; a locked unit stays
locked.

A unit of a skipped level — one below the declared level — offers practice of
that unit in the same way, although none of its words was ever started: the
learner placed above it and may still want to go over it. The level stays
"skipped — placed above". It never offers the daily session, which does not
serve its words.

### 7.3 Grading inputs

Every game mode reports a grade plus response latency. A correct-but-slow
answer grades *Hard* rather than *Good*. Latency is a meaningful retention
signal and capturing it is free.

The mapping, which lives in `core`:

| Outcome | Grade |
|---|---|
| Flashcard self-rating | Passed through (Again / Hard / Good / Easy) |
| Incorrect | Again |
| Correct, slower than the mode's slow threshold | Hard |
| Correct, accepted with a distance-1 typo (§8.1) | Hard |
| Correct | Good |

Binary modes never assign *Easy*; only a learner's own self-rating can.

Latency is measured from the prompt being fully presented (for listening, from
the end of the audio) to the answer being committed. The slow threshold is
per-mode, and for typing modes includes a per-character allowance so long
words are not penalised. Threshold values are tuning items (§15).

### 7.4 Session composition

FSRS says when a word is due; it says nothing about words that have never been
seen. `core` composes each session as follows.

1. **Due reviews first**, lowest predicted retrievability first.
2. **Then new words**, up to the learner's **daily new-word limit** (default
   10, configurable 0–30). New words come from personal words first — the
   words the learner **chose to learn** (below), in the order chosen, and from
   Phase 2 the personal dictionary's — then the learner's chosen collection if
   they have one (§8.9), then the current unit (§7.2). While a collection is
   active it takes what the personal words leave of the quota and the path
   waits — that is the learner's choice, and the path resumes when the
   collection is exhausted or cleared. With a limit of 0 the learner only
   reviews.
   Personal cards (the personal-cards design, 2026-12-23 §5.4) have their own
   daily limit, `newCardLimit` (default 5, 0–20), and do not draw on this one;
   the settings document also holds `studyDecks`, the imported decks in
   daily study (none until the learner chooses).
3. **Backlog protection.** Reviews shown per day are capped (default 100). When
   the backlog exceeds the cap — typically after an absence — new words pause
   until it clears, and the home screen shows the day's capped figure with the
   total backlog as a secondary number. Returning to 400 due cards is how
   spaced-repetition apps lose people.
4. **Extra practice.** Practice is any answer outside the schedule: a word
   that is not due, or any answer in the matching game. It is available at any
   time from the practice menu, and the default session offers it once due
   reviews and new words are done. Practice events are logged with
   `practice = true`, earn reduced XP (§8.7), are **excluded from FSRS
   replay**, and never count as a successful review for any progress rule — so
   grinding cannot distort the schedule. A learner-chosen single-mode session
   is not practice: it serves due words, in that mode, and counts normally.
   Practice can also be **kept to one unit or one theme**, opened from that
   unit on the path (§7.2) or that theme on the themes screen (§8.9): the same
   ways to practise, under the same rules as any practice. A unit's practice
   and a theme's both draw on the whole unit or theme (below). It
   is practice in every respect above, and changes neither the schedule, the
   daily session, which words are introduced, nor the learner's chosen
   collection.

   *A theme and a unit* (§7.2) are **practised whole**: the exception to
   "started words". Their practice draws on **all** the words of the theme or
   unit that are neither set aside nor retired, started or not. A learner with
   a trip next week wants to go through everything in *Travel* now, not only
   what the plan has reached; a learner may want to look ahead at a unit not
   reached yet; and a skipped level's words are never introduced, so there
   would be nothing to practise. Nothing
   is started by it: an answer to a never-started word is an ordinary practice
   event, so it creates no review state, does not introduce the word, and
   leaves the daily session, the unlocks, a level's skipped status, the
   chosen collection and every progress figure as they were. The practice
   screen says so in one quiet line — that the words are from a level the
   learner skipped, or that the practice covers the whole theme or unit,
   including words not started (the latter only while it has such words). In a
   run, the card of a word the learner has not started carries a small
   **New to you** label, beside *Above your level* when both apply.
   Practice over everything uses only started words.

   *Which words practice picks.* Started words — or, where the scope is
   practised whole, all its words — that are neither set aside, retired,
   nor known from the start (§5.1). A practice run leaves out the words today's session serves —
   practising them would only repeat the session. Those words come back only
   when the scope would otherwise have nothing at all: practice never touches
   the schedule, and a repeat is better than a run with nothing in it. They
   are not used to fill a run up, so a run can be shorter than ten when only a
   few of a scope's words are outside today's session; that is intended.
   Matching needs five such words. Every pick — a
   run's words and a matching board — is a weighted random draw without
   replacement that **leans towards weaker words**: a mature word that was
   never forgotten and was last rated good or easy has weight 1, and a word
   gains weight for having been forgotten before (lapses), for short-lived
   memory (learning or young, by stability), and for a last scheduled rating
   of again or hard, up to a cap of 5. A word with no review state (a theme,
   or a skipped level's unit) has weight 1. It is a lean, not a sort: every
   word can still come up. The weights are tuning (§15) and read only what the
   review state already holds.

   *Covering a unit or theme before repeating.* A run is ten words, so a
   weighted draw made afresh each time would repeat some words of a larger
   scope and miss others. Practice kept to a unit or theme therefore remembers
   which of its words it has shown **since the app was opened**, and each
   pick — a run's words and a matching board alike, in one memory per unit or
   theme — takes the words **not yet shown first**, weighted among themselves
   as above. A pick the unseen words cannot fill is filled up with words
   already shown; once every word a pick could use has been shown, the scope
   starts over. A word counts as shown when it has come on screen, not when
   it was drawn. On a matching board the rule against clashing pairs (§8.1)
   still comes first, so a board may take a word already shown where the
   unseen ones clash. The scoped practice screen shows the visit's progress in
   one quiet line ("12 of 38 words seen"), counted over the words a run can
   draw now; when words of the scope are left to today's session, the line
   says how many ("9 of 24 words seen · 1 in today's session"), so a total
   that drops when a word is chosen to learn is accounted for. "All shown" is
   one notion for runs and boards alike — every word a run can draw now — so a
   board may deal a session word without holding the start back. The memory
   is held in memory only: it is not stored, not synced,
   and gone when the app is closed. Practice over everything keeps none and
   draws as before.

   *Repeat.* The done screen of a run offers Repeat. The **series** is the
   words the first run showed, in the order first shown, minus those set aside
   or no longer there. A word is **known** by the exercise of its last
   answer in the series' current cycle. A flashcard, for a course word or an
   own card, is known only when rated Easy; Again, Hard and Good leave it not
   known. Multiple choice and listening are known when graded Good, that is
   correct and not slow; Again and Hard leave it not known. In mixed practice
   and sessions, the exercise of the word's last answer decides. Each Repeat practises the series' words that are
   not known yet, in series order, and says how many ("Repeat 4 words"). When
   every word is known the button reads "Repeat all 10 words": that round
   practises the whole series with the results cleared, and the cycle starts
   over. Words set aside in any round leave the series; words a stopped round
   did not reach or answer stay not known; an empty series offers no Repeat.
   The series is held in memory only and is forgotten on leaving the screen,
   on a change of scope, mode or course, and on "Practise more". A repeat is
   always practice: it never touches the schedule or the visit's memory, but
   each answer earns the practice XP within the daily cap (§8.7) and counts
   towards the daily goal and the streak (§8.4) like any practice answer.

**Known and suspended words.** A learner can flag any word *known* ("I don't
need this") or *suspended* ("not now"). Either removes it from the new-word
queue and from review; neither deletes its review state, and both can be
undone. A known word is shown as known-by-declaration and never counted as
mature. Flags are versioned documents (§9.2). Settings lists the words set
aside, each with *Bring back*; a word known from the start (§5.1) is left out
of that list and its count, even one the learner flagged before it was marked,
since it is never taught either way.

**Words chosen to learn.** While practising a word that was never started (a
theme, or a unit of a skipped level, above), the learner can choose **Learn
this word**:
once the answer is on screen the card offers it, named with the word. The
word then enters normal learning: the daily session serves it as a new word,
ahead of the collection and the path and within the daily new-word limit, so
the home screen counts it among the day's new words exactly as it will be
served. From its first scheduled review it is a word like any other. It does
not un-skip its level: the level stays "skipped — placed above", and only
that word is started. A chosen word that the collection or the path would
serve as well — marked in a theme's practice, and the theme then chosen for
study — is served once, from the learner's own choices.

The same control then reads "Will be learned" and takes the choice back, until
the word is started. Once the word has review state the mark is spent and is
ignored; it is not deleted. A chosen word is not flagged: it stays servable
and practisable. Setting a chosen word aside (known or suspended) takes its
mark away with it, so bringing the word back later does not put it at the
front of the new words; a mark that still meets a flag (made on another
device) is simply not served while the flag stands. The run's end says how
many of the words it showed are marked to learn, whenever they were marked.
The path's word list labels a chosen word "To learn" and can take the mark
back; in a unit of a skipped level it can also mark a word that was never
started, so the learner can pick words without playing a round. That limit
is the path's own: a theme's page and the search (§8.13) offer the mark for
any word that is not started, whatever its level. Each row
of the list shows the word, its translation and a listen button, where the
word's clip can play (§11.1). A row carries a mark only for the word's own
standing, which the unit cannot say: a ring that fills with its mastery tier
once started (a third, two thirds, whole), a check when "Known", a clock when
"Not now", a book with a plus when marked "To learn". Each is a shape in the
standing's colour, never colour alone; the standing in words is the mark's
accessible name and the first line of the word's menu. A word that was never
started has no mark, in a skipped level or any other: the unit's count and
the level's line already say it.

Each mark is a `word_learn` versioned document keyed by the word (§6.2, §9.2),
apart from the word's flag, holding the time it was chosen, which orders the
learner's own choices and nothing else; taking it back is a tombstone, the
one write that may go without the time. It is
written on the device at once, so it works offline, and syncs like a flag, so
it survives a reinstall and reaches the learner's other devices. A build that
does not know the type keeps the documents it is sent and ignores them. A
server that does not know it refuses the write, and the mark is then removed
from the device (§9.2) rather than left showing on that device alone.

### 7.5 One memory state, several skills

Recognition (multiple choice), production (typing), and listening differ
sharply in difficulty, and multiple choice has a 25% guess floor. With one
FSRS state per word (§3), a word could otherwise mature on lucky recognition
alone and then collapse at its first typing review. Three mitigations:

1. **`core` picks the mode.** In the default mixed session the mode is chosen
   per item by stability: *recognition* modes (multiple choice, listening by
   selection) while a word is new or learning, *recall* modes once it is young
   or better. Recall modes are those with no options to choose from: the
   flashcard (free recall, self-rated) in Phase 1, joined by typing, cloze, and
   typed listening in Phase 2. `core` is told which modes are possible right
   now — listening only when the clip is cached or the device is online (§9.3)
   — and chooses among those. Learners can still start a single-mode session
   by choice.
2. **Recognition never grades above Good.** (This follows from §7.3, where only
   a self-rating can produce *Easy*; it is restated here because it is what
   keeps a lucky guess from inflating stability.)
3. **From Phase 2, the *mature* tier requires at least one successful
   production-mode review** (typing, cloze, or typed listening). Words already
   mature when Phase 2 ships are not demoted. They meet production modes at
   their next due date, but gradually: for the first weeks after Phase 2 ships,
   production modes take no more than a fifth of any session, so that a
   learner's whole mature vocabulary does not hit typing at once.

---

## 8. Features

### 8.1 Game modes

A game mode is a **renderer plus a grade mapping**. `core` exposes one
interface: a session asks for the next due item, and the mode returns a grade.
All scheduling, selection, and state transitions live in `core`.

| Mode | Prompt → response | Grading | Phase |
|---|---|---|---|
| Flashcard | Word → reveal → self-rate | Self-rating passed through directly | 1 |
| Multiple choice | EN→L1 and L1→EN, 4 options | Binary, plus latency | 1 |
| Listening (select) | Audio → select the word, 4 options | Binary, plus latency | 1 |
| Matching | Pair five English words with their translations | None — practice only | 1 |
| Listening (type) | Audio → type the word | Binary with typo tolerance, plus latency | 2 |
| Typing / cloze | Translation → type English word; or fill the gap in an example sentence | Binary with typo tolerance, plus latency | 2 |

Grades follow the table in §7.3.

**The multiple-choice question.** When the English word is shown (EN→L1), a
listen button beside it plays the word, as on a flashcard, under the same
conditions: sound is on and the clip is cached or the device is online. When
the translation is shown (L1→EN) there is no audio at all, before or after
the answer. The answers themselves never play anything: a tap there is the
answer.

**A right answer moves on by itself.** In multiple choice and listening
(select), a right answer shows its confirmation for a short fixed time (one
second; tuning, §15) and the next item comes without a tap; Enter, Space or
a tap on the confirmation moves on at once. This is so on every word, also one
that offers "Learn this word" (§7.4). A wrong answer always waits for
**Continue**, so the learner can read the right one. So does a right answer
once the learner acts on its card: presses "Learn this word" or opens the
card's menu. **Continue automatically after a right
answer** in settings switches this off; it is on by default and kept per
device, in the browser's storage, so no synced document changes. Moving on by
the timer is the same step as Continue: the answer, its grade and its latency
(§7.3) are recorded when the answer is given, and nothing is graded, counted
or recorded differently.

Two modes that need little new work join Phase 1. **Listening (select)** needs
no new content: every entry already
has audio, listed in the pack's manifest and fetched from the CDN (§9.3). The
options are written English words, from the same distractor generator, biased
toward similar-sounding ones. It counts as a recognition mode (§7.5), and is
offered only when the clip is cached or the device is online. **Matching** is
a game, not a measurement: once a few pairs are gone the rest fall to
elimination, so its answers say little about memory. Matching events are
therefore always logged with `practice = true` (§7.4) — they earn practice XP
and never touch the schedule.

**Distractor generation** (shared in `core`). Wrong options are drawn from the
same CEFR band and the same part of speech, preferring words the learner has
already encountered, with a same-first-letter or similar-length bias. Poor
distractors are the single most common way a vocabulary app feels fake, and the
rule belongs in one place.

"Same band, same part of speech" is also exactly where synonyms live, so a
candidate is **excluded** if it shares any translation — primary or alternate —
with the target in the learner's L1, or is another sense of the same headword.
A distractor must be unambiguously wrong. Retired entries are never used. In
listening modes a candidate is also excluded if it sounds the same as the
target — identical IPA, as with *their* and *there* — because no one can tell
them apart by ear. On a matching board, no two pairs may share a translation.

**Synonyms in typing modes.** In translation → English, the L1 prompt is shown
with its sense gloss. If the learner types an English word that is a
*different* corpus entry sharing that L1 translation (*large* when the target
is *big*), the answer is not marked wrong: the app says it is a correct word
but not the one being asked for, reveals the first letter, and allows a retry
without penalty. Cloze prompts need this less, since the sentence constrains
the answer.

**Typo tolerance.** Typing modes use Damerau-Levenshtein distance, compared
case-insensitively after trimming, with listed spelling variants counting as
exact matches.

- Words of four letters or fewer require an exact match.
- For longer words, distance 1 accepts the answer but surfaces the correction,
  rather than silently passing it, and grades *Hard*.
- A typed string that is itself an English headword is never accepted as a
  typo (*from* for *form*, *than* for *then*) — that is a wrong word, not a
  slip.
- Distance ≥ 2 is incorrect.

### 8.2 Personal dictionary

The whole personal dictionary is Phase 2: standalone user words, sparse patches
over corpus entries, corpus linking, and enrichment alike. Phase 1 has no
`user_word` rows, and the personal-word step of the new-word queue (§7.4) is
empty until then.

A learner adds a word. The client first checks the full-corpus headword index.
If the word exists in the corpus — at any level — the learner picks the
matching sense, the entry is linked directly (§6.1), and any customisation is
stored as a sparse patch. If it does not, the server enriches it:

1. **Input validation.** At most 64 characters and four tokens (phrasal verbs
   and short expressions are allowed), Latin letters, apostrophes, hyphens,
   and spaces only. Input that fails validation is never sent onward.
2. Dictionary API lookup for part of speech, IPA, and definition, returning up
   to a handful of candidate senses.
3. LLM fallback for fields the dictionary lacks, plus translation into the
   learner's L1, an example sentence, and an estimated CEFR level per sense.
   The headword is passed to the model as delimited data, never as
   instructions, and the response is schema-validated. A headword that neither
   the dictionary nor the model recognises as English gets a **negative cache
   entry** — so that the same junk costs a lookup once, not every time it is
   typed — and the learner is offered manual entry instead.
4. TTS audio generation.
5. The result is written to `enrichment_cache` and shared globally — the same
   word is enriched once for all users. The cache has two parts, so that work
   which does not depend on the learner's language is not repeated five times:
   a language-independent part (senses, part of speech, IPA, definition,
   audio) keyed by (normalised headword, enrichment version), and a per-L1
   part (translations and glosses) keyed by (normalised headword, L1,
   enrichment version).

The learner picks the sense they meant, reviews the result, and may edit any
field. The chosen sense is **copied** into their `user_word` row: the cache is
a cache, not a source of record, so later invalidation never changes a
learner's word underneath them, and a learner's edits never flow back into the
shared cache. Generated audio files are immutable and are never deleted when a
cache entry is invalidated, so the audio reference copied into a `user_word`
cannot dangle. Enriched words carry a provenance marker so an estimated CEFR
level is never presented as authoritative.

**Adding a word offline** saves it at once as a manual entry marked *pending
enrichment*; it is studyable immediately with whatever the learner typed, and
is enriched at the next sync, when the learner is shown the result to accept.

**Abuse.** The quota is per account, and accounts are cheap to create only in
appearance: every account has a verified email address (§8.6), enrichment
requires one, and the server also rate-limits enrichment
per IP address.

**The cache is not forever.** A bad model output must not be permanent. Every
cached entry carries the enrichment version that produced it; bumping the
version invalidates lazily. The in-app report-an-error path applies to
enriched words too, and a reported entry is queued for re-enrichment or human
correction.

No user identifier accompanies a word sent to the dictionary or LLM provider.

**Capturing words where learners meet them.** Typing words in one at a time is
the slowest way to build a dictionary. Every capture path ends in the same
place — the link-or-enrich flow above — so none adds a second pipeline.

- *Paste text* (Phase 2). The learner pastes a passage; the client tokenises
  it, drops words they already have, links those the corpus knows, and lists
  the rest as candidates to add. Nothing is enriched until the learner picks
  it, which keeps quota use deliberate (§8.8).
- *Share sheet* (Phase 2, mobile). "Share to Wordado" from any app delivers a
  word or a passage into the same flow.
- *Bulk import* (Phase 2; moved up from Phase 3). CSV, and Anki text export.
  Imported rows that already carry a translation skip enrichment for that
  field.
- *Browser extension* (Phase 3). Select a word on any page to add it, with the
  surrounding sentence kept as the learner's own example.

Enrichment is the only feature with an unbounded external dependency (API cost,
latency, and availability), which is why it lands in Phase 2 rather than Phase 1.
The app is coherent without it.

### 8.3 Progress

Four metrics, deliberately chosen:

1. **Due today** — the actionable number. The home screen's primary figure.
   Subject to the daily cap in §7.4.
2. **Mastery tiers** — new / learning / young / mature, derived from FSRS
   stability thresholds (and, from Phase 2, the production requirement in §7.5).
3. **Level completion** — the share of a CEFR band's live entries that are
   mature.
4. **Retention rate** — share of reviews answered correctly on first attempt
   over the trailing 30 days, counting only reviews of words last seen on an
   earlier day. First exposures, same-day relearning, and practice events are
   excluded; including them would flatter the number.

A new device cannot compute the last two from nothing, so a pull includes a
compact **daily summary** for the trailing 90 days (per local date: reviews,
first-attempt successes, new words) alongside derived review state. The full
event log stays on the server and is available through data export (§11).

Retention is the honest metric. XP and streaks are motivation; they are
presented as such and never conflated with learning. A forecast chart of
upcoming review load is deferred to Phase 3.

### 8.4 Streaks

A day counts when the learner finishes that day's due reviews (the capped
figure of §7.4) **or** meets a configurable daily goal, and in either case has
answered at least one item. If nothing is due, new words or practice satisfy
the day. Two streak freezes accrue automatically per month and are consumed
silently on a missed day.

**A completed day is recorded, not re-derived.** Whether "today's due reviews
are finished" depends on what was due, which depends on the scheduler version,
the desired-retention setting, the backlog cap, and the goal in force at that
moment. Re-deriving it later — after a settings change or a server
re-derivation (§4.3) — would rewrite past streaks. So the client evaluates the
condition once, when it is first met, and emits an immutable `day_complete`
event carrying the `local_date`. The server accepts it if the log holds at
least one answer for that date. Streak length and freeze consumption are then
a pure function of the set of `day_complete` dates, which never changes
retroactively except by a late-syncing device *adding* a date — which repairs
a streak, never breaks one.

A "day" is the learner's **local calendar date** at the moment of the answer.
Travel across time zones can make a date short or long; it cannot make one
count twice, because the streak is over distinct dates. Streaks carry no
competitive payoff, so nothing stronger than the server's one check is needed.

Streak loss is a leading cause of churn in this category, and the freeze
mechanic costs almost nothing to provide.

### 8.5 Leaderboards

Three surfaces.

**Weekly leagues** — the default view. Every Monday at 00:00 UTC, active users
are bucketed into cohorts of roughly 30, grouped by recent activity level.
Ranking is by XP earned during that week. Approximately the top 7 are promoted
and the bottom 5 relegated across named tiers. Everyone is always plausibly
near the top of their own bracket.

A single global rollover means the week ends on Sunday evening in the Americas.
This is an accepted trade against per-region cohorts; the UI shows the
countdown in local time so the deadline is never a surprise.

**Friends** — a second tab, ranked identically, populated by invite code or
username search. Username search only finds users who have turned on
*discoverable by username* (off by default); invite codes always work.

**Global weekly top-100** — opt-in, off by default. Participation requires
explicitly choosing a public display name.

**Inactive members.** A learner who earns no XP in a week is neither promoted
nor relegated, and is left out of next week's cohorting until they return.
Coming back from a holiday to find yourself demoted is a reason to stay away.

**Display names.** League cohorts are strangers, so the default display name is
a generated pseudonym. It is never pre-filled from an Apple or Google profile,
which would put real names in front of strangers without consent. The learner
may change it at any time.

**Late events.** XP counts toward a league week only if the event is received
before that week closes. Events that arrive later — a phone that was offline
over the rollover — still count fully for learning, streaks, and lifetime XP,
but earn no league XP. This is a real cost to offline learners and is accepted:
crediting late events to the current week would let a week of offline study be
banked into the next league, and reopening closed weeks would un-promote people.

**Joining mid-week.** A learner who becomes active after Monday's cohorting
joins a league at the next rollover. Until then they see their XP and a
countdown, not an empty board.

**Below the cohort threshold** (R6) there is a single weekly board for all
league participants. It is not the opt-in global board: it shows pseudonymous
display names, is visible only to learners who are on it, and disappears once
cohorts are viable.

Implementation is a Postgres `league_xp` row per (user, week). It is a cached
total, **recomputed** from that user's events for the open week in the same
transaction that ingests them — not incremented — because a second device's
late events can push an earlier day over the daily cap or the density check
(§10) and change what earlier events were worth. A closed week is never
recomputed. A cohort's standings are one indexed query over ~30 rows. The server computes XP from events that are
already in Postgres, so Postgres is the source of truth and no second store is
needed. If the Phase 3 global board needs it, a cache may be added in front —
as a cache, never as a store.

### 8.6 Accounts

Sign-in is **passwordless**: a one-time code sent by email. There are no
passwords to hash, store, leak, or reset, and a code sent to an address
verifies that address as a side effect. Sign-in with Google was offered until
2026-10-10 and then removed (§16): a second path that added a processor, tokens
and a publishing step, while the emailed code does the same job. Accounts made
with it keep their email address and sign in by code. Sign in with Apple is a
question for the iOS app, and the App Store requires it only beside another
third-party sign-in; on the web it would cost a paid Apple developer membership
for no gain, so the MVP omits it.

**Email first, the age step only for a new account** (#293, decided
2026-10-17). Sign-in and sign-up are one flow: the learner enters an email
address, then the six-digit code sent to it (it lives five minutes and allows
three tries). A right code for an address that has an account signs in at
once. For an address without one the server creates nothing yet: it answers
with a ticket, and the age step (§11) follows, naming the address so a
mistyped one can be changed. Only once the age is confirmed does the
create-account request make the account and sign in, with that ticket and no
second code. The ticket is the server's proof that the code was right: 32
random bytes held by the client, of which the server keeps only the hash,
beside the address, for no longer than a code lives; its first use spends it,
whatever the answer. Nothing tells whether an address has an account before
its code is right: a code is sent either way, and up to the code check the
requests and answers are the same. An account is created by the
create-account request and nowhere else.

Sessions are long-lived and refreshed on use, so a returning learner is not
asked for a new code; this also keeps sign-in email volume inside the email
provider's daily free allowance (§17).

**Passkeys, a second way to sign in** (#287, decided 2026-10-17; design
`2026-10-18-passkeys-design.md`). A passkey signs in with the device's own
unlock (fingerprint, face, PIN), with no mail. The emailed code stays: it
creates every account, signs in on a device with no passkey, and recovers
access; a passkey never creates an account. The sign-in screen's first step
has a *Sign in with a passkey* button, with a note under it on where a passkey
comes from (#308), and where the browser lists passkeys in
the email field's suggestions it waits there from the start. A passkey signs
in to an existing account with the same rules as a code for the demo and for
another account's progress on the device. After a code sign-in, a device with
its own unlock that has not answered before is offered a passkey once (*Sign
in faster next time*, *Use a passkey* or *Not now*): the offer comes after the
demo's carry-over or discard, whose notice shows on the screen the learner
lands on. Either answer is kept on the device, not synced, and the offer does
not come back there. *Settings › Account* lists the passkeys by the day each
was added, removes any of them, and adds one on the device; adding needs a
session less than a day old, else a new code first. Where the browser cannot
do passkeys nothing about them is shown.

The server keeps, for each passkey, its id and owner, the credential id, the
public key and its counter (to verify a sign-in and catch a cloned key), its
creation date (the list and the export), the transports hint the browser gets
back (`internal`, `hybrid`; it names no device), and the two flags the library
requires (synced or single-device, backed up). It keeps no name and not the
authenticator's model (`aaguid`): a database trigger blanks both. Nothing
about the face or finger ever leaves the device. Every passkey asks for the
device unlock, and the server refuses a sign-in or registration without it.
The relying party is `wordado.com` in production (`docs/deploy.md`).

A **demo mode** offers a
session at the visitor's level so a prospective user can study before
committing. It studies the trial pack (§5.1), and takes new words only from the
unit of the declared level. The path shows that unit and a note with the
course's numbers and the way to sign up; themes are not offered; reviews of
words already started do not depend on the level. The search finds a word of
another level's unit without being a way into it, and offers **Learn this
word** only for words of the demo's unit. When every word of the unit
is started, the home screen and a session's done screen invite the visitor to
create an account. Demo events
are kept on the device in a database of their own, apart from any learner's,
and are never uploaded unless an account is created; the demo survives a
reload. If the learner then **creates an account**
from the demo, those events are attached to the new account — there is nothing
to merge, because a new account has no prior data. If they instead sign in to
an existing account, or choose to leave the demo, the demo database is deleted,
and this is stated plainly. The declared level travels with the demo's other
records.

Every persisted record therefore carries a `user_id` from creation, and no
anonymous-profile claim or merge path is needed.

**The course.** A learner's course is a target language and an L1 (§1). The
setup asks what the learner wants to learn first and their native language
second; while only one target language is published, the first question is
skipped. The declared level, the placement test, the path, the unit unlocks,
the themes and the progress screens belong to the course; the streak, the XP
and the leagues belong to the learner. A learner may **switch course** at any
time and switch back; each course keeps its own state, and the first session
in a new course starts with its setup steps (level or placement test).

**Changing language or level.** A learner may change their L1 at any time: the
client fetches the other pack of the same target, and because review state is
keyed by entry, not by translation, all progress carries over. Their own words
and patches keep the translations they were written with, marked as being in
the earlier language. Changing the declared level moves the *assumed known* line
(§7.2) and deletes nothing.

**Onboarding budget (Goal 1).** Demo mode is the first screen's primary action
and needs no account and no placement test; it downloads one small file, the
trial pack for the learner's course. A build that names no trial manifest (§9.3)
uses a small A1 sample for each L1 that ships inside the app bundle. The full
pack downloads in the background during the demo or sign-up. The placement test
is offered, not required.
Sign-up itself asks only for the course, credentials, and the age check (§11).
One optional, skippable question — "What do you want English for?", naming
the course's target language — sets the learner's first theme (§8.9); it costs a tap and makes the first session feel
chosen rather than assigned.

### 8.7 XP

XP is the motivation currency: it drives leagues and nothing else. It is
computed by the server from review events (§10) and mirrored locally by `core`
for offline display.

- A fixed amount per **due review** and per **new word introduced**.
- **XP does not depend on the grade**, nor on whether the answer was correct.
  Flashcards are self-rated; if rating yourself *Good* paid more than *Again*,
  XP would bribe learners to corrupt their own scheduling data.
- **Only a word's first scheduled review of the day earns XP.** Without this,
  the rule above backfires: rating *Again* brings the word back the same day,
  so dishonest *Again*s would pay the most. Same-day repeats are learning, and
  are recorded as such, but earn nothing.
- **Practice events** (§7.4) earn a reduced amount.
- A **daily XP cap**, per UTC day, bounds grinding and cheating alike. The
  boundary is the server's, not the client's reported time zone, so it cannot
  be moved. The cap also bounds what the *intensive* retention setting or a
  high new-word limit can earn.
- Events marked `xp_eligible = false` (§10) earn nothing.

Amounts and the cap are tuning items (§15). XP is earned from Phase 1, before
leagues ship, so that lifetime totals exist when they do.

### 8.8 Free tier and entitlements

Pricing and payments are out of scope (§2), but a principle and three
architectural decisions cannot be retrofitted cheaply and are settled now.

**The free-tier principle.** Studying is never paywalled: the full corpus,
theme collections,
every game mode, the scheduler, offline use, sync, reminders, and the four
progress metrics of §8.3 are free for every learner, permanently.

**What may be charged for** falls into two groups, neither of which is
studying:

- *Metered features* — anything with a real per-use cost. Enrichment lookups
  (dictionary, LLM, TTS) are the first; the per-user daily enrichment quota
  (R4) is the mechanism.
- *Extras* — conveniences and depth features around the core loop: word-capture
  tools, exam collections, forecasts. A learner without them still has the
  whole product.

**Three decisions taken now.** Everything else about monetisation can wait
until there is something to sell. These cannot, because each is cheap today
and a migration later.

1. *The entitlement is a server-owned synced document.* Each user has one
   `entitlement`: tier, quotas, `source`, `expires_at`. The client needs it
   offline but must never be able to write it, so it syncs through the
   server-owned document class in §9.2 and is cached locally. Two dates are
   involved and must not be confused: `expires_at` is when the entitlement
   itself ends (a subscription's paid-through date); the cached copy's
   `stale_after` (§9.2) is only when the client should try to refresh it.
   At launch there is exactly one tier, every user holds it, and it never
   expires. Introducing a paid tier later is a data change.
2. *One capability check.* Code never asks "is this user paying?". It asks one
   function in `core` whether the current entitlement allows a named
   capability (`capture.paste`, `collections.exam`, …), and `client-data` supplies
   the cached entitlement. A paid-or-free condition written directly in `web/`
   or `mobile/` is a defect, for the same reason a scheduling rule there is.
3. *The entitlement is provider-agnostic.* `source` records where it came from
   (`default`, `app_store`, `play`, `web`, `grant`). Payment providers, when
   they exist, report to the server, and the server writes the entitlement;
   nothing else in the system knows a provider exists.

**Enforcement.** Quotas and metered features are enforced by the server, which
is where their cost is incurred. Extras that run on the client are gated by the
cached entitlement, and the rule is simple: the client honours the cached copy
until its `expires_at`, online or off. A stale copy (past `stale_after`, no
connection) is still honoured until then; a learner who renewed while offline
gets the extras back at the next sync. After `expires_at` the client falls back
to the default tier. None of this needs to be tamper-proof, because nothing
essential is ever gated: the free-tier principle removes the hard problem of
enforcing a paywall on an offline client.

**The business model** — tiers, prices, what the first paid tier holds, and the
payment provider — is kept in the private monetisation notes (wordado-research,
`2026-09-30-monetisation-and-market.md`), outside this public repository. It is
checked against the principle and the three decisions above.

### 8.9 Collections: themes and exams

Learners rarely want "A2". They want English for a trip next month, a
restaurant job, a doctor's appointment abroad, an exam. A **collection** is a
named tag over existing corpus entries — not new content, and not a second
level path.

**The mechanism** is the same for every collection. Choosing one changes one
thing: its words go to the front of the new-word queue (§7.4), pulled forward
ahead of their units exactly as a linked personal word is (§6.1). Scheduling,
review state, and unit progress are untouched; a pulled-forward word simply
counts toward its unit early. A learner has at most one active collection, can
change or clear it at any time, and falls back to path order when it is
exhausted.

**Theme collections — Phase 1a, free.** *Restaurant, travel, doctor, shopping,
work, home, family …* These cost almost nothing, because the content already
exists: every entry carries theme tags, and units are built from them. What is
new is that the tags become learner-facing, which has three consequences.

- *A curated theme list.* Roughly 20–30 themes, chosen deliberately rather
  than emerging from whatever tags the pipeline produced, each with a name and
  a one-line description translated into every L1. Theme definitions ship in
  the corpus pack (§5.1), so a new L1 needs no code.
- *A level rule.* A theme spans levels — *menu* is A1, *reservation* is B1. A
  theme's words are served in level order, and words above the learner's
  level are marked as such rather than hidden: someone flying next week may
  reasonably want them.
- *A minimum size.* A theme is offered only if it has at least about 25
  entries in the levels shipped so far; the pipeline enforces this, so a theme
  can appear as the corpus grows. A theme's size counts its words that are
  taught: an entry known from the start (§5.1) stays in the theme's word list
  and its search, marked *Known*, and counts neither toward the size nor in
  "N of M words started".

Themes are part of studying and fall under the free-tier principle (§8.8).

*The themes screen* shows the themes in three groups, each under its own
heading, so that a learner sees at a glance which theme is chosen, which can
be practised, and that choosing another replaces the choice. **Studying now**
holds the chosen theme, with the way back to path order, or one line saying
that no theme is chosen and new words follow the path. **Studied** holds every
other theme with a started word: practice first, and a quieter *Study this
next*. **Not started** holds the rest, shown more quietly: *Study this next*
first, and a quieter *Practise this theme*. The groups are about the plan —
what is being studied, what has been, what has not; practice is offered in
all three. A group with no themes is left out; within a group the themes
keep the pack's order. Choosing a theme moves its card to the first group and
the one before it to the group its own state gives it; focus follows the card
and the change is announced.

*Practising a theme.* Every theme with at least one word that is neither set
aside nor retired offers practice kept to that theme (§7.4), in whichever
group it stands. It covers the **whole theme**, started or not, words above
the learner's level included, and it is separate from choosing the theme: it
starts no word, does not change the active collection, and moves the theme to
no other group.

When a theme's practice ends, the done screen offers, besides the way back to
the themes and *Practise more*, **Study this theme** — if the theme is not the
one being studied and still has words to start. It makes the theme the active
collection exactly as *Study this next* does; the learner stays on the done
screen, where a line says the theme is now being studied. The line counting
the words marked with *Learn this word* (§7.4) stays as it is.

**Exam collections — Phase 3.** *IELTS, TOEFL, academic.* These wait because
they need B2–C1 entries, which arrive in Phase 2, and separate curation.
Collections are assembled in-house by tagging our own entries. Published exam
and academic word lists are licensed works like any other (§5.4) and must not
be copied. Exam collections are a candidate extra (§8.8).

### 8.10 Reporting an error

Phase 1a. Five other parts of this design rely on it — translation quality
(R2), the audio quality bar (§5.4), enrichment correction (§8.2, R4) — so it
is a feature, not an afterthought.

From any card, and from the ⋯ menu of any word in a list of the course's words
(a unit's words on the path, a theme's words, the search results), the learner
can report a problem: wrong or odd translation, bad
example sentence, bad audio, wrong level, or other, with an optional note. For
a translation, an example sentence or "other" the dialog also asks "What
should it be?": one optional line of at most 200 characters, the learner's
suggestion. It is not asked for audio or a level, where there is no text to
put right. A `content_report` records the `word_id`, the field, the note, the
suggestion, the pack or enrichment version, and the reporter. Reports work
offline and sync like any other document.

Triage happens in the content pipeline, not in the app. Reports are grouped by
entry and field; an entry crossing a small threshold of independent reports
enters the native-speaker review queue, with the learners' suggestions and
notes beside it for the reviewer, and a bad-audio report re-generates the
clip automatically. During the beta, while most content is AI-reviewed only
(§5.4), the threshold is one report: a single report reopens the field. Corrections ship in the next corpus version (§5.1), or, for
enriched words, as a re-enrichment (§8.2). The reporter is told, in the app,
when something they reported has been fixed — it is the cheapest way to make
learners feel the corpus is alive.

The app says plainly that its translations were checked by AI, in the report
dialog and on the About page, and asks learners to report anything that looks
wrong; the About page also says where the report action is. It makes no
promise about who reads a report, and does not call itself a beta. Saying so
sets the right expectation and makes reports more likely.

### 8.11 Reminders

Phase 1a, opt-in. A product built on daily review and streaks needs a way to
say "you have twelve words due". The MVP uses **Web Push**: one reminder a day
at a time the learner chooses, skipped if they have already studied, plus an
optional evening nudge when a streak is about to need a freeze. On iOS, Web
Push works only for an installed PWA, which is one more reason the app prompts
for installation (§9.1).

Reminders are sent by a Cron Trigger that finds the learners due a reminder in
the current window. There are no email reminders in the MVP: the email
allowance is reserved for sign-in codes (§17). Reminders are free (§8.8), and
a learner who ignores several in a row stops receiving them until they return,
rather than being trained to dismiss them.

---

### 8.12 Feedback about the app

Phase 1a. A report (§8.10) is about a word. Feedback is about the app itself:
something that does not work, an idea, or anything else.

**Feedback** is one tap from any screen outside a study session: in the
account menu for a signed-in learner, in the demo's banner for everyone else,
and linked from the About page. It opens a screen with a kind ("Something
isn't working", "I have an idea", "Something else"), a message of at most
2,000 characters, and an optional email address for an answer, which is never
filled in for the learner. One line under the message asks the learner to
write no personal details about themselves or other people: a message is
free text, and people read it. Under the fields the form lists what is sent
beside the message, so nothing leaves unseen: whether the learner is signed
in, the app's version, the corpus version, the interface language, the screen the
form was opened from (its path, never its query) and the browser's name.

Sending needs a connection. Feedback is a plain request to the server, not a
synced document, so it works signed out and the website can use the same
endpoint. Offline, or when the send fails, the form says so and keeps what
was typed; nothing is queued.

The server keeps feedback apart from content reports and apart from any
account: it records only whether the sender was signed in, never which account
(decided 2026-10-10, §16). It limits how much one client and all clients
together can send (§15), counting clients by a keyed hash of their address
and never storing the address, and it drops what a program sends through a
hidden field.

The coordinator reads feedback in the review app's Feedback tab (the hosted
review app's design, §16), which asks this server for it each time and keeps
no copy: `GET /v1/admin/feedback` answers only to a token the two
deployments share, and to anyone else is a route that does not exist. It
gives pages, newest first, or with `ids` (1 to 100 ids) those messages
alone, which is how the review app reads the messages of a topic. This
server mails no feedback. The notice that feedback came is the review app's
weekly mail to its admins (the hosted review app's design, §8): how many
messages came in the week, by kind, and a link to the tab, with nothing a
learner wrote.

The website's own form is separate work.

### 8.13 Search

Phase 1a. Two searches help a learner find a word, and an address, the path
at a unit, lets a result take the learner to it. The Themes search and the
theme page are issue #142; the search for the whole course is issue #144.
Both fold case and accents, and a word matches when every word of the query
begins a word of the text (a headword, a variant, a translation or the sense
note). The shortest query is two letters.

*The Themes search* is a field above the themes. It keeps the themes it
finds, by their name or description or by their words, and shows them in one
list: the themes whose name matches first, then those with most matching
words, otherwise in the pack's order. Each card names up to three matching
words and a "+N more" link to the theme's page with the same query. Under
the cards one line names the matching words that are in no offered theme (up
to five) and links to the search for the whole course with the same query.

*The theme page* (`/themes/<id>`) shows one theme: its description, how many
of its words are started, the way to choose it or clear it, practice, and its
words by level, in path order. The levels up to the learner's own are open,
the higher ones folded. A word filter keeps the theme's matching words in one
list. Every word not yet started offers "Learn this word" (§7.4).

*The search for the whole course* is a button in the top row, on every
screen that has one, and the screen `/search?q=`. The query stays in the
address while the learner types, without a history entry for each letter. It
finds the words of the whole course, not only those of the offered themes,
and never a retired word; a word known from the start (§5.1) is found and
marked *Known*. Best match first, in three groups: the word itself,
then the words whose headword holds every word of the query, then the words
found by a variant, a translation or the sense note. Inside a group the order
is the level (A1 first), then the headword, then the word's ID, so it is the
same on every run. The list shows thirty results at a time and "Show more"
adds thirty.

A result is the same row as on the theme page: the word, its translation and
sense note, its standing, the listen button where the clip can play, and the
menu with "Learn this word", "I know it" and "Set aside". A line under it
gives the word's level, its unit as a link to the path at that unit (with a
lock when the unit is locked) and its themes, a link for each offered theme
and plain text for any other. Search unlocks nothing. It works offline: the
index of the words is built in memory from the pack when the pack loads and
is stored nowhere. Signed out, it covers the bundled sample and says so when
nothing is found.

*The path at a unit* (`/path?unit=<id>`) opens the unit's level and its word
list, shows the unit if the short view hides it, scrolls to it and puts focus
on its heading. The learner folds and unfolds freely afterwards. An address
that names no unit behaves as `/path`.

The detail is in `2026-10-11-global-search-design.md`.

## 9. Offline and synchronisation

### 9.1 Local storage

Each client holds a local SQLite database containing the corpus pack for its
L1, the learner's words, review state, and a pending outbox. All study
functionality works with no network. Leaderboards require connectivity and
degrade to a last-known-standings view with a staleness indicator.

Local schema migrations live in `client-data` and run identically on both
clients.

**Web-specific constraints.** Browser storage is weaker than native storage,
and the design accounts for it rather than assuming it away. Because the MVP
is web-only, this list is the whole offline story at launch, not an edge case.
The web app is an installable PWA, and it prompts for installation once a
learner has come back a second day — on iOS that is also what exempts it from
eviction.

- *Eviction.* Safari deletes script-writable storage for sites not visited in
  seven days, unless the site is installed to the home screen. The web client
  requests `navigator.storage.persist()`, flushes the outbox eagerly (after
  every session and on `visibilitychange`), and encourages installation on
  iOS. Because the server holds everything that has been synced, eviction
  costs a re-download, not progress — provided the outbox was flushed.
- *Multiple tabs.* OPFS access handles are exclusive. One tab holds a Web Lock
  and owns the database; any other tab shows "Wordado is open in another tab"
  with a take-over button.
- *No OPFS* (private browsing, older browsers). The web client falls back to
  SQLite over IndexedDB — slower, but with the same guarantees. Only if that
  also fails does it run an in-memory database in online-only mode, syncing
  after every answer, with a banner explaining that offline study is
  unavailable.
- *Taking over from another tab.* Every answer is written to the database as it
  is given, so nothing is in flight. The tab losing ownership flushes its
  outbox, releases the lock, and shows the notice; the session resumes in the
  new tab from the next item.

**Updates of the app.** A new version is downloaded by the service worker
behind the open app and waits; it never takes over under a study session. The
rule (plan 6a) was that nothing swaps under a session unless the learner asks;
it is now that nothing swaps under a session unless the learner asks, *or
nothing is in progress and automatic updates are on*.

- *The setting.* **Update automatically**, under Settings → The app, on by
  default. It is kept on the device, not in the synced settings: it is about
  this installation, and it has to work in the demo and before any sync.
  Switched off, the app only offers "A new version of Wordado is ready. Update
  now", as before.
- *A safe moment.* With the setting on, a version that is ready — or needed,
  because a pack or the server refuses this build (§4.3, §9.3) — is moved to
  as soon as a reload would cost the learner nothing: the app is open in this
  tab on storage that survives a reload; no study or practice run, matching
  board or placement test is on screen (the run's end screen included); the
  first-run setup, the sign-in and the change of native language are not on
  screen; no dialog or menu is open and nothing is being typed; no pack
  install, sync, export, audio download, reminder change or sign-out is in
  flight, wherever the learner has gone since starting it (an export holds
  the update a few seconds past the file's save); and no account notice is
  waiting to be read. Otherwise it waits, with the banner and its button, and
  looks again after 2, 5 and 15 seconds, then every 30, from the start
  whenever the screen changes, and not at all while the page is hidden. Where
  no moment can be safe — the in-memory fallback, a tab that another tab
  owns, an app that failed to open — it neither updates nor looks: that
  learner updates from the banner.
- *Once.* One automatic attempt per page. If the waiting version has not taken
  control within about twenty seconds the app gives up and the banner offers
  the update again; a version that takes control after a run has begun
  reloads only when the run is left, and until then the banner and its button
  are shown, not a progress bar. Switching the setting off cancels a request
  of the app's own that is still under way. A tab does not update itself twice
  within ten minutes, by its own record or, failing that, the device's; a page
  that was reloaded and finds no record of its tab at all (storage refused)
  does not update itself. A clock set back is read as time gone by. After an
  automatic update the app says "Wordado was updated." once.
- *Looking for a new version.* Besides the browser's own check at each load,
  the app asks when it returns to the foreground (the page becomes visible, or
  the device comes online) and about hourly while open, never more often than
  every five minutes; a failed check is ignored and does not count towards
  the five minutes.
- *Progress.* While a new version downloads, the banner area shows a bar: the
  files its worker has cached of those it lists (the list gives no sizes, so
  files, not bytes). While the app moves to it, and wherever else nothing can
  be measured (the page before the app's code has loaded, the app opening, a
  run being started, a sign-in code being checked, signing out, the data
  export being prepared), the bar only says that something is happening,
  without motion for a learner who asked for less. Background sync blocks
  nothing and keeps its quiet status line. A corpus pack the app is waiting for — at the first run, on a
  change of native language, and when a launch has a pack to fetch — shows the
  bytes read of the size its manifest states; a pack staged behind the open
  app (§9.3) shows nothing.

**A notice when the terms or the privacy policy change** (#184, added
2026-10-11). The legal pages are on the website, which publishes the date each
was last changed, per language, in one small file (`/legal.json`, written by
the website's build from the pages themselves). The app reads it as it starts
and whenever it returns to the foreground, when online and at most once a day;
nothing waits for it, and a look that fails says nothing and is tried again
later. The service worker never answers for the website, and the request asks
the website each time, so a kept copy cannot hide a new date.

- *The first look tells nothing.* The dates found then are the ones the
  learner started with: each document's newest date in any language is kept
  as seen, on the device.
- *Afterwards* a document whose page in the interface language is newer than
  the date seen gets one line in the banner area, "The terms of use have
  changed." or "The privacy policy has changed.", with a link to the page in
  that language and Dismiss. The line is announced politely, waits across
  visits and is shown offline from what the device kept.
- *Dismissing* keeps that date on the device. For a signed-in learner it also
  goes into the settings document (`termsSeen`, `privacySeen`, §9.2), so one
  dismissal covers every device: a line shows only when the page is newer than
  both the device's date and the account's. The demo keeps it on the device
  alone.
- There is nothing to accept: the terms bind on continued use, and the line is
  the notice. Until the website serves the file, the app shows nothing.

### 9.2 Sync protocol

Two mechanisms, chosen to avoid a CRDT layer entirely. Neither trusts a client
clock for ordering across devices.

**Append-only events for reviews.** Each answer produces a `review_event` with
a client-generated UUID. Events are immutable, so merging is the union of both
sides — inherently conflict-free. The server accepts the union, deduplicates
idempotently on `review_id`, and replays events to derive authoritative
`review_state`. Clients keep their locally derived state and accept the
server's on next pull, re-applying their own newer events on top (the rebase
rule, §4.3).

**What a pull contains.** Derived review state, the daily summary (§8.3), the
set of `day_complete` dates (§8.4), and changed documents — not the event log.
A new device is therefore ready after one pull whose size does not grow with
the learner's history.

**The server never refuses a review event** on plausibility grounds (Goal 7).
Implausible events are kept and marked XP-ineligible (§10); an event with a bad
timestamp has the timestamp corrected, as follows.

*Effective time.* FSRS is sensitive to the order of, and gaps between, reviews,
and device clocks are wrong more often than one would like. The server assigns
every event an `effective_ts` when it first accepts it, as follows.

1. **A push is one unit.** The client sends `client_now` — its clock at the
   moment of sending — and a `push_id` shared by every page of a paginated
   push. The window below is fixed when the first page arrives and applies to
   all of them, so the pages of one backlog are never judged against each
   other.
2. **Correct the clock, not the events.** The server compares `client_now` with
   its own clock. If they differ by more than a small tolerance, the difference
   is this device's clock offset, and it is added to every `client_ts` in the
   push. A phone whose clock is an hour fast is thereby corrected as a whole,
   with its spacing intact, and **offset-corrected events stay XP-eligible** —
   a wrong clock is not cheating.
3. **The window.** After correction, an event must fall between the device's
   last accepted event (from `device`, §6.2) and the server's time now. A
   device the server has never seen — a first sign-in, a reinstall, a browser
   whose storage was cleared, or a demo session being carried over (§8.6) — has
   no last event; its lower bound is the account's creation time less one day,
   which comfortably covers a demo.
4. **Clamp only what is left.** An event still outside the window is moved to
   the nearest bound, individually; `device_seq` order is then restored by
   making timestamps non-decreasing. Only these individually clamped events
   are marked XP-ineligible (§10).
5. **`effective_ts` is immutable.** It is never recomputed, even in a
   re-derivation (§4.3).

Replay is per (user, `word_id`) after alias resolution, ordered by
(`effective_ts`, `device_id`, `device_seq`) — a total, deterministic order over
stamped events. (Stamping itself depends on when a push arrives, which is why
the stamp is kept rather than recomputed.) Practice events are skipped. A
late-arriving event triggers a re-derivation of that one word's state.

**Versioned documents for mutable data.** User words, settings, unit unlocks,
and word aliases carry a server-assigned monotonic `version`. A client write
includes the `base_version` it was editing.

- A client write is a **patch**: the changed fields only, plus `base_version`.
  The server keeps, for each field, the version at which it last changed —
  that is all the history a merge needs.
- `base_version` current → accepted.
- `base_version` stale → **field-level merge**: a patched field that has not
  changed on the server since `base_version` is applied; for a field changed
  on both sides, the write that reaches the server later wins. Ordering by
  server arrival rather than by `updated_at` means a device with a fast clock
  cannot win every conflict.
- **A refused write is undone on the device.** The client drops the pending
  patch. For a document the server holds, the next pull — of every document —
  restores the server's fields. For one the server has never held (the device
  has no server version of it), there is nothing a pull would overwrite, so
  the device removes its copy outright; `unit_unlock` is the exception and
  stays, being grow-only and rebuilt by the path's rules.
- **Deletes are tombstones**, retained indefinitely (they are tiny). A
  tombstoned user word's review events stay in the log but derive no state;
  undeleting restores it.
- **Merging a user word into a corpus entry** (§6.1) writes the alias, turns
  the user word's custom fields into a sparse patch over the entry, and
  tombstones the user word. Deleting the alias undoes all three: events were
  never rewritten, so they regroup under the user word again.
- `unit_unlock` is a grow-only set: merge is union, and nothing can re-lock a
  unit.
- `word_learn` (§7.4) is one document per word, merged like any other: marks
  made on two devices are both kept, and for one word the later arrival wins.
  The type was added without a protocol or schema change — the server checks
  it with the same shared rules as every type, and stores it in the same
  table.

**Server-owned documents.** A second document class for state the client must
be able to read offline but must never write: the `entitlement` (§8.8) is the
first, and league membership is another. These sync in one direction only. The
server assigns versions exactly as for versioned documents; the client stores
the latest copy, never includes the class in a push, and the server rejects any
write to it. Each copy carries a `stale_after` time, after which the client
tries to refresh it. A stale copy is still used while the device is offline;
what it *means* for a document to have ended is that document's own business
(for the entitlement, `expires_at`; §8.8).

The one genuinely lossy case — the same *field* of the same user word edited on
two devices while both are offline — is rare and low-stakes: a user loses one
edit to their own note. This is an accepted trade against the complexity of a
CRDT.

### 9.3 Content sync

Clients check for a newer corpus version on launch and on a periodic interval,
fetch the new pack, and swap it in atomically at the start of the next session
(§5.1).

**Audio is not in the pack.** The pack lists each clip's URL and checksum; the
files are fetched from the CDN and cached. Three rules keep that from
undermining offline study. Audio for the words a learner is about to meet —
the next new words and the coming days' due reviews — is prefetched whenever
the device is online. The learner can pre-download a whole level over Wi-Fi.
And `client-data` tells `core` which clips are present, so a listening item is
only ever chosen when it can actually be played (§7.5). The bundled demo sample
(§8.6) includes its audio.

**The trial manifest.** Without an account the client installs from the trial
manifest that the build names in `VITE_TRIAL_MANIFEST_URL`, which the deploy
sets from the environment's `TRIAL_MANIFEST_URL` variable; a build that names
none uses the bundled A1 sample, and there is no fall-back between the two at
run time. A trial pack has the course's pack ID, so it takes the sample's place
like any newer pack, and it follows new releases as any installed pack does.
Its clips are fetched as a learner's are. The publish check (`corpus
publishable`) requires a release directory to carry the trial manifest and its
packs, each with its size and checksum, at the course's corpus version.

---

## 10. Anti-cheat

Sized to the actual threat. Leagues already bound the payoff — cheating buys
first place in a bracket of thirty strangers.

**Anti-cheat governs XP, never learning data.** A suspicious event is kept,
replayed into review state like any other, and marked `xp_eligible = false`.
Rejecting it instead would mean that a false positive — a genuinely fast
answer, a phone with a wrong clock — silently rolls back a learner's progress
on their next pull. That failure is far worse than the cheating it prevents.

- **Clients never report XP.** They report review events; the server computes XP.
- Events are XP-ineligible when: answer latency is below the mode's
  plausibility floor (~400ms for multiple choice; per-mode values in §15); the
  event had to be individually clamped (§9.2, step 4 — a whole-push clock
  correction does not count); or the density of events in effective time
  exceeds what a person can do.
- Density is measured over **event timestamps, not submission rate**. A phone
  returning from a week offline legitimately uploads hundreds of events in one
  request, and must not be throttled for it. Transport-level rate limiting
  exists only to protect the service and is sized to allow a full backlog flush.
- A daily XP cap, and XP only for a word's first scheduled review of the day
  (§8.7) — which closes the *Again* loophole.
- XP totals are recomputed, not incremented, so late events from a second
  device cannot slip past the cap (§8.5).
- League XP only for events received before the week closes (§8.5), which
  removes any payoff from backdating.
- No device attestation. The cost-benefit does not justify it here.

---

## 11. Privacy and compliance

- Global leaderboard participation is opt-in and requires an explicit public
  display name. League and friends standings are visible only within the
  relevant cohort or friend graph, and league display names default to
  pseudonyms (§8.5).
- Username discoverability is off by default (§8.5).
- **Account deletion** is self-service, in the app, from Phase 1a. It removes
  all user rows — including the event log, which is append-only in normal
  operation but not exempt from erasure — and purges the user from leaderboard
  history. What remains holds no personal data: anonymous, aggregated
  corpus-difficulty statistics, and the shared enrichment cache, whose entries
  are dictionary words with no record of who asked for them. Content reports
  are kept with the reporter removed. Feedback about the app (§8.12) never
  named the account; deletion blanks the address given for an answer on the
  messages that carry the deleted account's address.
- **Data export** is available from Phase 1a, because the right to a portable
  copy applies from the first day of processing, not from Phase 3: a JSON
  download of the learner's settings, review events, and (from Phase 2)
  words. Feedback is not in it: it is not linked to the account (§8.12).
  Friendlier formats and *import* come later (§14).
- **Analytics without a consent banner.** Product metrics come from the
  first-party event log, in aggregate, and from cookieless page analytics.
  There are no advertising or third-party tracking scripts and no non-essential
  cookies, so no consent prompt is needed. Adding any such script later is a
  privacy decision, not a marketing one.
- **Age gate.** The launch L1s put the primary markets inside the GDPR, where
  the age of digital consent is set per member state — 16 in Germany, 15 in
  France, 14 in Spain and Bulgaria — not the COPPA figure of 13. Sign-up asks
  the learner to confirm they are at least the per-country threshold ("I'm 16
  or older"): the member-state age in the EEA (16 where the country is
  unknown), 13 elsewhere. No birth date is asked; like the country, the age is
  self-declared (decided 2026-10-01, replacing the birth-year question). Country is
  self-declared at sign-up, pre-filled from the request's country as reported
  by the hosting platform; it decides the threshold on the device and is not
  sent to the server (decided 2026-10-10; until then the country was kept).
  The age step comes after the emailed code, and only for an address with no
  account (§8.6, #293, decided 2026-10-17): a returning learner is not asked
  again. The server creates the account only with the age confirmed.
  There is no
  parental-consent flow at launch; learners below the threshold are turned
  away: no account is made, and the server drops the proof that their code
  was right.
- **News by email needs consent** (#186, decided 2026-10-11). Mail about new
  features is direct marketing, so it goes only to learners who asked for it.
  The age gate carries a checkbox under the age confirmation, unticked, and
  the account is created with or without it. The wording that was ticked
  travels with the request that creates the account; a returning learner
  signs in without the age step and sends none (#293). A ticked box
  is consent given at that moment: the server records it where the account
  has no decision (a new account, or one from before the question existed)
  and where an earlier consent was withdrawn; the sign-in by code still takes
  it for the apps that sent it there before. A consent already given keeps
  its first time and wording. A box left unticked changes nothing, whatever
  is recorded: a sign-in never withdraws. The switch in *Settings › Account*
  gives and withdraws it, with the same wording as the checkbox, and the gate
  says that the country stays on the device while a ticked box is saved with
  the account. The account keeps the
  choice (none, given, withdrawn), when it was made, and which wording in
  which language (`news-1.bg`); the data export shows all three. Notices
  about the service itself do not depend on it.
- **The account keeps its interface language** (#199, decided 2026-10-11),
  so that what the server writes to the account (a notice about the service,
  news) is in the language the learner reads the app in. Nothing is asked:
  the choice stays on the device (§11.2), and the app tells the server which
  language it is (`PUT /v1/account/interface-language`) after a sign-in,
  whenever the learner changes it, and once from a device that was signed in
  before the app said it at all. The device remembers what it last said for
  which account, so it says it again only when that is no longer so; a change
  made offline is said when the device is back online or the app is opened
  again. The account keeps one value, one of the interface languages or
  none, and nothing beside it (not when, not from which device): with several
  devices it is that of the last to say it. It goes with the account, and the
  data export shows it (`account.interfaceLanguage`).
- **Passkeys** (#287, §8.6) go with the account. The data export (format
  `wordado-export-5`) lists them as `account.passkeys`, each with its creation
  date only, oldest first, and no key material. Deleting the account deletes
  them with it; a passkey removed in settings no longer signs in, though it
  stays in the device's password manager until the learner removes it there.
- Words a learner submits for enrichment are sent to third-party processors
  (dictionary, LLM, TTS) without any user identifier; the privacy policy says
  so.
- **Where data lives.** The store of record is Postgres in an EU region.
  Two processors in §17 do not keep data in the EU by default: the email
  provider stores message content and logs in the US whatever its sending
  region, and the LLM gateway may route requests outside the EU unless a paid
  in-region plan is used. Both are disclosed in the privacy policy, and both
  are kept thin: sign-in emails carry a code and nothing else, and enrichment
  requests carry a word and no identifier. This server mails no feedback
  (§8.12): the notice is the review app's weekly mail, which carries a count
  and a link, and nothing a learner wrote.
- **Feedback (§8.12).** The optional address is used only to answer, and the
  technical details only to understand the message. The client's network
  address is not stored: the limit counts a keyed hash of it, dropped after a
  day. The privacy policy says so.
- **Sessions and counters.** A session records when it started and when it
  expires, and neither the IP address nor the browser. No counter holds a
  plain network address: the sign-in code limiter counts per email address and
  in all, and every other limit, the authentication library's included, counts
  a keyed hash (decided 2026-10-10).
- **Not indexed.** The app at `app.wordado.com` tells search engines to stay
  out (`noindex` in the page, `X-Robots-Tag` on every response, a `robots.txt`
  that disallows all): its shell shows nothing without a browser session, and
  the website is the public face (decided 2026-10-10).
- Data-residency obligations in the launch markets are a legal-review item
  (§15).

### 11.1 Accessibility

The web client targets WCAG 2.2 level AA. In particular: every game mode is
fully operable by keyboard and by screen reader; no information is carried by
colour alone (correct and incorrect are also marked by icon and text); motion
respects the reduced-motion preference; and a learner who turns audio off, or
cannot use it, is never served listening items — `core` treats audio as
unavailable for them (§7.5). Latency-based grading (§7.3) can be switched off
in settings, so that a learner who needs more time is graded on correctness
alone; so can moving on by itself after a right answer (§8.1), for a learner
who wants to leave each question in their own time. While a right answer
waits to move on, its confirmation is announced as before, and takes the
keyboard focus in place of the Continue button that is not there.

### 11.2 Internationalisation

The **app's own interface** is localised into each supported L1 and English.
Interface strings ship with the app, not the corpus pack; the learner's UI
language defaults to their L1 and can be changed independently of it. Phase 1a
ships Bulgarian and English; as built, also German and Spanish (§14).

The interface offers the learner's **own L1 and English**, nothing else (decided
2026-10-02): once a pack is installed, the language menu and Settings list just
those two, and an interface in a third language moves to the L1. Before an L1 is
chosen (a first visit, the setup's first question) every interface language is
on offer, so the question that asks for the L1 can be read.

Bulgarian and Russian are Cyrillic-script languages. Consequences:

- Cyrillic-capable fonts must be bundled on every client; web must not
  depend on a system font being present.
- Sorting and searching the personal dictionary uses locale-aware collation:
  ICU collations in Postgres, `Intl.Collator` on clients.
- Typing game modes are unaffected — the learner always types the **target
  language**, Latin-script for English and German (§5.5), so no non-Latin
  input method is ever required. Cyrillic appears only on the prompt side.
- No interface string names the target language literally. A string such as
  "Your English level" takes the course's target language as a parameter,
  in every interface language.

---

## 12. Risks

| # | Risk | Mitigation |
|---|---|---|
| R1 | Corpus licensing. Oxford 3000/5000 and the English Vocabulary Profile are licensed; copying their lists or level assignments creates legal exposure. "Open" frequency lists may be share-alike or non-commercial. | Build from frequency data whose licence permits commercial use without share-alike, with independently derived CEFR banding. Document provenance and licence for every input and every entry. Native-speaker review. Legal review before the pipeline is built (§15). |
| R2 | Translation quality. Five L1s × ~7,100 entries is ~35,500 translations. Machine translation alone will produce embarrassing errors, especially for polysemous words. | Entries are senses, not headwords (§5.2). Machine-translate with sense disambiguation from the example sentence. AI review by other model families before each release, with native-speaker checks of flagged rows; full native-speaker review afterwards, a gate for the general launch (§5.4). Budget review time per level. In-app report-an-error path feeding the content pipeline, at a threshold of one report during the beta (§8.10). |
| R3 | Offline sync complexity. The most likely source of hard-to-reproduce, data-losing bugs. | Append-only events remove the hard case. No client clock is trusted for ordering (§9.2). The sync engine exists once, in `client-data`. Property-based tests over `core`'s reconciliation with generated out-of-order, duplicate, and clock-skewed event streams. |
| R4 | Enrichment cost, latency, and quality. Unbounded external API dependency; a bad result is shared with everyone. | Global `enrichment_cache`, versioned and invalidatable. Input validation. Per-user daily enrichment quota. Report-an-error path. Graceful degradation to manual entry when the service is unavailable. Dictionary API terms must permit caching (§5.4). |
| R5 | UI divergence between web and mobile. Two UI codebases drift. | All rules live in `core`; all data and sync logic in `client-data`; UI holds neither. Shared design tokens. Cross-platform conformance tests over `core`. |
| R6 | Cold-start on leagues. Cohorts of 30 require enough active users. | Leagues ship in Phase 2, after Phase 1 has built an active base. Below threshold, fall back to a single pseudonymous board for league participants (§8.5) — not the opt-in global board; switch to cohorts once volume supports it. |
| R7 | Browser storage is evictable. Safari's seven-day rule, private browsing, and multi-tab OPFS locking can each lose or block local data. | Persistent-storage request, eager outbox flush, single-tab ownership, online-only fallback (§9.1). The server is the store of record, so the exposure is limited to unsynced events. |
| R8 | Version skew. Old clients, a newer server, and a changed scheduler derive different state from the same events. | `scheduler_version` on every event, server-authoritative re-derivation, minimum sync version (§4.3). |
| R10 | Platform limits and lock-in. Free-tier caps (CPU time, requests, database size) can be hit without warning, and Workers is not Node. | Light request handlers and queued batch jobs (§4.4). Hono, Postgres, and R2's S3-compatible API are all portable. Limits and the price of the next tier up are recorded in §17; the first paid step is small. |
| R11 | Reachability in Russia. Cloudflare-fronted traffic has been throttled by Russian ISPs since June 2025, and Apple stopped processing payments there in April 2026. | The Russian L1 is aimed at Russian speakers outside Russia and ships last of the five. |
| R9 | Content cost growth. Three to five reviewed sentences per entry, images, and an audio quality bar each multiply pipeline effort across ~7,100 entries. | Staged by phase and by L1 (§14): Bulgarian first, extra sentences only when cloze ships for a level, images only for concrete A1–A2 nouns. |

---

## 13. Testing strategy

- **`core` unit tests** — the bulk of the suite. Scheduler behaviour, level
  gating, session composition and backlog capping, distractor quality
  invariants (including: no distractor shares a translation with its target),
  typo tolerance boundaries (short words, real-word collisions, spelling
  variants), grade mapping, streak and XP derivation. Unit unlocking: a unit
  containing a retired, known, or suspended word still unlocks its successor,
  and the new-word queue is never empty while live words remain. Streaks are
  unchanged by a settings change or a re-derivation. XP: a word answered
  *Again* five times in a day earns once. Mode selection never picks listening
  when audio is unavailable. No I/O, no device.
- **Property-based tests** on sync reconciliation: generated event streams with
  duplicates, reordering, and aliases must converge to identical state
  regardless of the order in which already-stamped events are replayed.
  Separately, for stamping (§9.2): a skewed device clock is corrected as a
  whole and loses no XP; the pages of one push share one window; a never-seen
  device and a carried-over demo are accepted; individual clamping preserves
  per-device order; `effective_ts` never changes once assigned. And for the
  rebase rule (§4.3): a pull never loses events above the server's per-device
  mark.
- **Version-skew tests** — events produced under scheduler version *n* replayed
  under *n+1*; client and server derivations agree within tolerance (§4.3);
  a below-minimum client keeps its outbox intact.
- **`client-data` tests** — outbox and sync engine against an in-memory driver;
  **local schema migration tests** from every previously shipped schema version.
- **Corpus pipeline tests** — schema validation, referential integrity of audio
  manifests, entry and unit ID stability across versions, no duplicate
  (headword, part of speech, sense) anywhere in the corpus, retired entries
  never removed, every theme named in every L1, no theme offered below the
  minimum size.
- **Server integration tests** — sync endpoints, XP computation, XP-ineligible
  marking (and that marked events still update review state), league rollover
  and late-event handling, document merge and tombstones, league XP
  recomputed correctly when a second device's late events arrive, account
  deletion leaving no personal data behind, data export round-trip.
- **Accessibility tests** — automated WCAG checks in CI, plus a keyboard-only
  and a screen-reader pass through every game mode before each release.
- **Rules added after competitor research** — matching events never alter
  review state; changing desired retention moves due dates but not stability;
  inactive league members are not moved; an active collection reorders the
  new-word queue and changes nothing else; quota checks read `entitlement`;
  a client write to a server-owned document is rejected; a cached entitlement
  is honoured offline until `expires_at` and not after, however stale the
  copy; every paid-or-free decision
  goes through the single capability check;
  every capture path (paste, share, import) lands in the same link-or-enrich
  flow and never creates a duplicate of a corpus word.
- **Client end-to-end tests** — for the MVP, "platform" means browser: desktop
  Chrome, Firefox and Safari, plus mobile Safari and Chrome. One happy path per
  platform per game mode, plus
  an airplane-mode study-then-reconnect scenario. On web, additionally: second
  tab, storage cleared between sessions, and no-OPFS fallback.

---

## 14. Phasing

The release plan with rationale per item is in
`docs/research/2026-09-20-release-plan.html`.

### Phase 1a — Beta (planned for Bulgarian; built for Bulgarian, German and Spanish)

This is the MVP: the whole Phase 1 product. It was planned for one L1:
Bulgarian ships first and gets the highest content quality bar; the other four
L1s are not a dependency for learning whether the core loop works. As built,
German and Spanish joined it: each was a new pack with no code change, so the
three L1s were published together, in the same corpus versions (2026-10-08;
§16).

- Accounts with passwordless sign-in (an emailed code), the age gate, and
  a demo mode that carries over on sign-up (†). Self-service account deletion
  and a JSON data export (§11).
- Corpus A1–B1, Bulgarian translations, audio to the quality bar (§5.4).
  As published, the corpus runs from A1 to C1 for Bulgarian, German and
  Spanish (about 8,900 entries in corpus version 6).
  The beta opens on AI-reviewed content, with native-speaker checks of the
  rows the AI review flags; full native-speaker review continues during the
  beta and learner reports feed it (§5.4, §8.10).
  Interface in Bulgarian and English (§11.2); as built, also in German and
  Spanish.
- Game modes: flashcard, multiple choice, listening by selection, matching
  (practice only). Mode escalation from recognition to flashcard recall (§7.5).
- FSRS with the desired-retention setting (§7.1); the optional placement test
  and the unit path (§7.2); session composition, new-word limit, backlog cap,
  known and suspended words (§7.4).
- Offline-first with sync. Progress dashboard. Streaks. XP (earned and
  displayed; no leagues yet).
- Reporting an error (§8.10). Opt-in Web Push reminders (§8.11).
- Accessibility to WCAG 2.2 AA (§11.1).
- The free-tier principle; the `entitlement` as a server-owned synced
  document; the single capability check (§8.8, §9.2). One tier, nothing sold.
- Pack manifest as a list (§5.1).
- Theme collections, with the optional onboarding question (§8.9, §8.6).
- **Web only**, as an installable PWA (§9.1).
- Hosted on Cloudflare, within free service tiers (§4.4, §17).
- CI, deploy, and the corpus pipeline in GitHub Actions (§4.4).

**This is a heavy MVP,** and the design review said so. What makes it heavy is
mostly not optional — offline-first sync, the scheduler, and the content are
the product — but these can be cut without touching the core loop if time runs
short, cheapest first: the matching game, the placement test (learners can
declare a level), the desired-retention setting, reminders' streak-at-risk
nudge, theme collections' onboarding question. The `entitlement` plumbing
stays: it is small, and retrofitting it means a sync-protocol change.

**A second target language in the beta (decided 2026-10-21, #313).** German,
A1–C1, for Bulgarian, Spanish and English speakers, built and reviewed like
the English corpus (§5.5). The design change (the course as target × L1, the
manifest's `target`, the grammar block, the language profiles, the per-target
content layout) comes first, before the beta opens, because the course per
learner is a migration that is cheapest with test accounts only. German joins
the beta when its corpus passes the AI review gate; the English beta does not
wait. The marketing site keeps saying English until then.

### Phase 1b — General launch

- Spanish, German, French, and Russian translations for A1–B1, each released
  when its native-speaker review is complete. The general launch also waits for
  full native-speaker review of the translations of every L1 it ships, the
  beta's included (§5.4). German and Spanish are already published, on
  AI-reviewed content like Bulgarian (see Phase 1a); what remains for them is
  the native-speaker review. French and Russian have not started.
- Corpus B2–C1 in every L1 shipped so far (moved up from Phase 2 on
  2026-10-02; §16). Published for Bulgarian, German and Spanish since corpus
  version 4 (2026-10-03). Later L1s get B2–C1 with their A1–B1. No code change: a new pack per
  L1. Russian ships last (R11).
- iOS and Android apps (Expo), built alongside the language releases and
  shipped when ready, with Sign in with Apple. They are views and a
  `SqlDriver` over the shared `core` and `client-data`. Postponed on
  2026-10-01: the web beta comes first, and the apps have not started (§16).

### Phase 2

- Example sentences brought up to three to five per entry, all levels.
- Images for concrete A1–A2 nouns.
- Personal dictionary with auto-enrichment, metered through `entitlement`.
- Paid extras (§8.8), if a business model is approved. The model and payment
  integration are specified separately.
- Word capture: paste text, mobile share sheet, bulk import (CSV, Anki).
- Listening by typing; typing and cloze modes.
- Weekly leagues (†), including the inactive-member rule. Friends leaderboard.
- Email reminders, if Web Push proves insufficient and the email allowance
  permits.

Leagues moved here from Phase 1. They need an active user base to fill cohorts
(R6), which Phase 1 exists to build; shipping them at launch means building
cohorting, promotion, and rollover for a feature that would run in its
fallback mode.

### Phase 3

- Opt-in global leaderboard.
- Review-load forecast.
- Per-user FSRS parameter optimisation.
- Friendlier data export formats, and data import beyond CSV and Anki.
- Exam collections (§8.9).
- Browser extension for word capture (a seventh package, `extension/`).
- Evaluate further under-served L1s (Romanian and Greek are the first
  candidates).

---

## 15. Open items for implementation planning

These are implementation and tuning decisions, not design gaps. They are
resolved when the implementation plan is written.

- Concrete Postgres schema with indexes and partitioning strategy for
  `review_event`.
- Sync endpoint contracts and pagination for large event backlogs.
- Corpus pack binary format.
- TTS vendor selection and per-entry audio cost (the LLM gateway in §17 also
  offers TTS models, which may make this one vendor rather than two).
- Managed Postgres provider and region, confirmed against free-tier limits.
- Size of a sync page and of a re-derivation queue message, set against the
  Workers CPU limit.
- Placement test item selection and scoring thresholds.
- FSRS stability thresholds defining the four mastery tiers.
- League tier names, count, and promotion/relegation counts per tier.
- XP amounts (due review, new word, practice) and the daily XP cap.
- Per-mode latency values: slow threshold, per-character typing allowance,
  anti-cheat plausibility floor, and event-density ceiling.
- Defaults for the daily new-word limit and daily review cap.
- Clock-offset and window tolerances for event stamping. (The procedure itself
  is design and is fixed in §9.2.)
- Desired-retention targets for the relaxed, standard, and intensive settings.
- The curated theme list, and the minimum theme size.
- Enrichment quota per entitlement tier.
- The list of named capabilities for the capability check.
- `stale_after` interval for server-owned documents.
- Report threshold for sending an entry to review after the beta (§8.10);
  one report during it.
- The AI review's voting rule (§5.4), from a pilot that compares reviewer
  models with a native speaker's labels on a sample.
- Reminder windows, and how many ignored reminders pause them (§8.11).
- Audio prefetch horizon: how many days of due reviews to fetch ahead (§9.3).
- How long the gradual introduction of production modes lasts (§7.5).
- Lifetime of a negative enrichment-cache entry (§8.2).
- Monetisation, in its own specification, outside this repository.
- Image sourcing (generated or licensed) and the list of entries that get one.
- Tokenisation and lemmatisation approach for paste-text capture.
- App updates (§9.1): a second tab left open keeps its old scripts under the
  new service worker until it is reloaded, and the screen shown when the app
  fails to open offers no update. Whether either needs more than a reload.

**Legal review, required before the corpus pipeline and enrichment are built:**

- Licences of candidate frequency lists (commercial use, share-alike).
- Dictionary API terms regarding permanent caching and redistribution.
- Per-country age-of-consent table for the age gate.
- Data-residency obligations in the launch markets.

---

## 16. Revision log

**2026-09-20 — design review.** Changes from the originally approved draft.
Items marked † alter a previously settled product decision or the phasing and
need explicit re-approval.

- **Sync (§9.2):** no client clock is trusted for cross-device ordering.
  Server-computed `effective_ts` with clamping; mutable documents merge by
  server version and field, not by `updated_at`; tombstones; grow-only unit
  unlocks.
- **Anti-cheat (§10), Goal 7:** suspicious events lose XP, never learning
  data. Density measured in event time, not submission rate.
- **Version skew (§4.3), R8:** `scheduler_version` on events,
  server-authoritative re-derivation, minimum sync version.
- **Word identity (§5.2, §6.1):** entries are senses; namespaced `word_id`;
  link-don't-duplicate for personal words; `word_alias` for later merges.
- **Enrichment (§8.2):** input validation, sense selection, versioned and
  invalidatable cache, copy-on-add, no user identifiers sent to providers.
- **Core loop, previously undefined:** session composition, new-word limit,
  and backlog cap (§7.4); unit unlock rule and placement consequences (§7.2);
  grade mapping (§7.3); XP (§8.7); streak day boundary and derivation (§8.4);
  retention definition (§8.3).
- **Skills (§7.5):** one memory state kept, with mode escalation and a
  production requirement for the mature tier.
- **Game modes (§8.1):** synonym-safe distractors, synonym handling in typing,
  length-scaled typo tolerance with real-word rejection.
- **Architecture (§4.1, §4.2):** new `client-data` package so the sync engine
  exists once; Expo-for-web considered and answered.
- **Leaderboards (§8.5):** Postgres only, Redis removed; pseudonymous default
  display names; opt-in username discovery; late-event policy.
- **Web storage (§9.1), R7:** eviction, multi-tab, and no-OPFS handling.
- **Compliance (§11, §5.4):** per-country age gate; licence constraints on
  frequency lists and dictionary APIs; legal-review items in §15.
- **Corpus packs (§5.1, §9.3):** one pack per (version, L1), whole-pack
  updates, no delta encoding; rules for revised, retired, and moved entries.
- † **Demo mode (§3, §8.6):** demo progress carries over when the learner
  creates an account from the demo, instead of always being discarded.
- † **Phasing (§14):** weekly leagues moved from Phase 1 to Phase 2.

**2026-09-20 — competitor research.** Changes drawn from
`docs/research/2026-09-20-competitor-research.html`. Items marked † alter a
previously settled product decision or the phasing and need explicit
re-approval.

- **Game modes (§8.1):** listening by selection and a practice-only matching
  game join Phase 1; listening by typing stays in Phase 2.
- **Desired retention (§7.1):** a relaxed / standard / intensive setting, Phase 1.
- **Audio quality bar (§5.4):** neural voice, spot-listening, re-generation of
  reported clips, Phase 1.
- **Entry contents (§5.2):** three to five example sentences and optional
  images (Phase 2); collection tags (Phase 3). New risk R9 for content cost.
- **Word capture (§8.2):** paste text, share sheet, and bulk import in Phase 2
  (import moved up from Phase 3); browser extension in Phase 3.
- **Leagues (§8.5):** inactive members are neither promoted nor relegated.
- **Goal collections (§8.9):** new, Phase 3.
- † **Free tier and entitlements (§8.8, §2, §6.2):** studying is never
  paywalled; only per-use-cost features may be metered; an `entitlement` hook
  ships in Phase 1. The monetisation non-goal is narrowed to pricing and
  payment handling.
- † **L1 rollout (§3, §14):** Phase 1 splits into 1a (Bulgarian beta) and 1b
  (the other four L1s). Further under-served L1s are evaluated in Phase 3.

**2026-09-20 — monetisation architecture.** Items marked † need explicit
approval.

- **Entitlement architecture (§8.8, §6.2):** the entitlement becomes a
  server-owned synced document with `source` and `expires_at`; one capability
  check in `core`; provider-agnostic shape. All Phase 1a.
- **Server-owned documents (§9.2):** new one-way document class in the sync
  protocol, read-only on clients, with expiry.
- **Pack manifest (§5.1):** a list rather than a single pack, so separately
  distributed content stays possible.
- **What may be charged for (§8.8):** widened from per-use-cost features only
  to metered features plus extras around the core loop. The free-tier
  principle is unchanged.
- **Proposed model:** recorded as a proposal, and moved on 2026-09-30 to the
  private monetisation notes (wordado-research,
  `2026-09-30-monetisation-and-market.md`); pricing and payments still need
  their own specification.

**2026-09-20 — theme collections.**

- **Collections (§8.9):** split into theme collections (restaurant, travel,
  doctor …), which are free and move to Phase 1a, and exam collections, which
  stay in Phase 3 and remain a candidate extra. One mechanism serves both.
- **Supporting changes:** theme tags and a curated theme list (§5.2), theme
  definitions in the pack (§5.1), collection priority in the new-word queue
  (§7.4), an optional onboarding question (§8.6), themes named under the
  free-tier principle (§8.8), pipeline tests for theme naming and size (§13).

**2026-09-21 — stack, web-only MVP, and build process.** Decisions made by the
product owner; none needs further approval.

- **Web-only MVP (§1, §3, §4.1, §14):** Phase 1a ships the web client alone,
  as an installable PWA. iOS and Android move to Phase 1b, built alongside the
  language releases. Replaces the decision to launch on three platforms.
- **Platform (§3, §4.1, §4.4):** Hono on Cloudflare Workers replaces Node and
  Fastify; Postgres is kept and reached through Hyperdrive; R2 for files;
  Queues for batch jobs. New §4.4 records what Workers imposes on the server.
- **Build (§4.1, §4.4):** GitHub and GitHub Actions for CI, deploy, and the
  corpus pipeline; new `pipeline/` package, making six.
- **Minimal spend (§3, §17):** the MVP runs on free tiers. New §17 names each
  vendor, its verified free allowance, what binds first, and the next step.
- **Passwordless sign-in (§8.6):** Google or an emailed one-time code; no
  passwords; Apple sign-in deferred to the iOS app.
- **Privacy (§11):** where data lives; two processors that do not keep data in
  the EU by default.
- **Risks (§12):** R10 platform limits and lock-in; R11 reachability in
  Russia, which ships last and targets Russian speakers abroad.
- **Launch configuration (§3):** now states the MVP subset explicitly.
- **Local development (§4.4), added 2026-09-21:** the whole MVP runs on a
  developer's machine with services stubbed; preview deployments are where
  platform limits are tested.

**2026-09-21 — second design review applied.** An independent read of the whole
document found three high-severity problems and about twenty others. All are
addressed here.

- **Event stamping (§9.2, §10):** the window is now well-defined. A push is one
  unit with one window; a wrong device clock is corrected as a whole and costs
  no XP; never-seen devices and carried-over demos have a lower bound; only
  individually clamped events lose XP; `effective_ts` is immutable. The
  procedure moved out of the open items, where it had been filed as tuning.
- **Unit unlocking (§7.2, §5.1):** a unit unlocks its successor once its live
  words are introduced. Retired, known, and suspended words are excluded, which
  removes a permanent dead-end; the later-day-success condition is gone, which
  removes a multi-day drought of new words after every unit.
- **XP (§8.7, §8.5, §10):** only a word's first scheduled review of the day
  earns XP, closing a loophole in which rating *Again* paid the most. The daily
  cap uses the server's day. League XP is recomputed, not incremented.
- **Streaks (§8.4):** a completed day is an immutable recorded event, so
  settings changes and re-derivations cannot rewrite past streaks.
- **Pull and rebase (§4.3, §9.2):** a pull carries a per-device mark and the
  client re-applies newer local events; a pull carries summaries rather than
  the event log. Tier thresholds no longer force a re-derivation.
- **Phase 1 no longer depends on Phase 2:** mode escalation uses flashcard
  recall until production modes exist, and those are then introduced
  gradually (§7.5); the personal dictionary is wholly Phase 2 and its queue
  step is empty until then (§7.4, §8.2).
- **Audio (§9.3, §8.1, §7.5):** corrected the claim that audio ships in the
  pack. Audio is prefetched, and `core` is told what can be played.
- **Entitlement expiry (§8.8, §9.2):** `expires_at` and `stale_after` are
  separated and the offline rule is stated once.
- **Documents (§9.2):** writes are patches with per-field versions; alias
  merge and undo are defined.
- **Enrichment (§8.2):** negative cache; two-part cache so language-independent
  work is not repeated per L1; offline add; audio references cannot dangle.
- **Smaller fixes:** homophones and matching boards in distractor rules (§8.1);
  tab take-over and an IndexedDB fallback (§9.1); the below-threshold league
  board is not the global board (§8.5, R6); level completion, practice, and
  the recognition rule reworded (§8.3, §7.4, §7.5); free-tier wording squared
  with the proposed model, and its quota made daily throughout (§8.8); corpus
  versioning and mid-session swaps (§5.1); new entities (§6.2).
- **Gaps filled, all Phase 1a unless noted:** reporting an error (§8.10);
  opt-in Web Push reminders (§8.11); known and suspended words (§7.4);
  changing L1 or level (§8.6, §7.2); self-service account deletion, JSON data
  export, analytics without consent prompts, how country is determined (§11);
  accessibility (§11.1); interface localisation (§11.2).
- **Phasing (§14):** Phase 1a now lists everything it depends on, says plainly
  that it is a heavy MVP, and names what can be cut first.
- **Housekeeping:** the MVP label added on 2026-09-20 had no log entry; this
  is it.

**2026-09-24 — demo storage.** Decided by the product owner while planning the
web client (plan 6a).

- **Demo mode (§8.6):** demo answers are kept in a separate on-device database
  instead of in memory only, so that a reload or a Google sign-in redirect does
  not lose them before they can carry over. They are still never uploaded
  unless an account is created, and the database is deleted when the demo is
  discarded.

**2026-10-02 — B2–C1 moved up.** Decided by the product owner.

- **Phasing (§14):** the B2–C1 corpus moves from Phase 2 to Phase 1b, for
  every L1 shipped so far (Bulgarian, German, Spanish). It ships the way A1–B1
  did: translations are accepted unreviewed for now, and native-speaker review
  follows (pipeline README, *An MVP release*).

**2026-10-04 — the beta on AI-reviewed content.** Decided by the product
owner.

- **Review tiers (§5.4):** before a release, reviewer models from other
  families than the one that wrote the content check every row, and a native
  speaker checks the rows they flag; full native-speaker review continues
  without gating the beta, and gates the general launch (§14).
- **Reporting (§8.10):** during the beta one report reopens a field, and the
  app says its translations were checked by AI.
- **Risk R2** updated to match.

**2026-10-07 — practice of one unit.** Decided by the product owner.

- **Path (§7.2):** the current unit offers the daily session only while it has
  something in it, and says so otherwise; every unlocked unit with a started
  word offers practice of that unit.
- **Practice (§7.4):** practice can be kept to one unit's started words. It
  stays practice: outside the schedule, at reduced XP.
- **Practice (§7.4, §8.9), same day:** practice can also be kept to one theme,
  from the themes screen; every practice pick leans towards weaker words; and
  a practice run uses the words today's session serves when nothing else is
  left, so it never starts empty.
- **Themes (§8.9), same day:** the themes screen sorts the themes into
  studying now, studied and not started, and "Study this next" replaces
  "Study this theme".

**2026-10-08 — practice of a skipped level's unit.** Decided by the product
owner.

- **Path, practice (§7.2, §7.4):** a unit of a level below the declared one
  offers practice of that unit, drawn from all its live words that are not set
  aside, started or not. Nothing is started by it, and the level stays skipped.

- **Learn this word (§6.2, §7.4, §9.2), same day:** a never-started word
  met in such practice can be chosen to learn. The daily session then serves
  it first among the new words, within the daily limit; the level stays
  skipped. The choice is a `word_learn` document per word, synced like a flag.
  Setting a word aside clears its mark; the path's word list marks and
  unmarks; and a refused write of a document the server never held is removed
  from the device (§9.2).

**2026-10-08 — practising a whole theme.** Decided by the product owner.

- **Practice (§7.4, §8.9):** a theme's practice covers the whole theme: all
  its live words that are not set aside, started or not, as a skipped level's
  unit already was. Nothing is started by it. This replaces "a theme's
  practice draws only on started words" of 2026-10-07.
- **Practice (§7.4), same day:** within one visit, practice kept to a unit or
  theme takes the words not yet shown first and starts over when all have
  been shown; the practice screen shows how many have been seen. In memory
  only. A never-started word's card is labelled "New to you".
- **Themes (§8.9), same day:** every theme with a word to practise offers
  practice, in all three groups, and the done screen of a theme's practice
  offers "Study this theme".
- **Streaks (§8.4), same day:** practice keeps counting towards the day, and
  practice alone can complete one, as §8.4 has it. Reconsidered now that a
  whole theme can be practised without studying it, and kept deliberately:
  nothing changes.

**2026-10-08 — automatic app updates.** Decided by the product owner.

- **Updates (§9.1):** the app moves to a new
  version by itself at a safe moment, with **Update automatically** (on by
  default, per device) to switch that off; it looks for a new version on
  returning to the foreground and hourly; and it shows progress for an app
  update and for a pack it is waiting on. Plan 6a's rule changes from "nothing
  swaps under a session unless the learner asks" to "unless the learner asks,
  or nothing is in progress and automatic updates are on": the swap still
  never happens under a session.

**2026-10-08 — a bar on every wait.** Decided by the product owner.

- **Progress (§9.1):** every slow operation shows a progress bar, not a line
  of text alone. The page shows the name and a busy bar until the app's code
  has loaded; the app opening, a sign-in code being checked, signing out and
  the data export being prepared each show the busy bar. None of them can be
  measured, so none shows a share done. Background sync keeps its status line.

**2026-10-08 — the multiple-choice question.** Decided by the product owner.

- **Sense gloss (§5.2):** in a multiple-choice question and its answers the
  gloss stands on its own line under the translation, without brackets. Lists,
  the flashcard and the matching game keep the one-line form.
- **Listening (§8.1):** the English word of an EN→L1 question has the
  flashcard's listen button. An L1→EN question has no audio, before or after
  the answer.
- **Moving on (§8.1, §11.1):** a right answer moves on by itself after about a
  second; a wrong one keeps Continue. **Continue automatically after a right
  answer** (on by default, per device) switches it off. Nothing about grading
  or what an answer records changes.

**2026-10-08 — the path's word list.** Decided by the product owner.

- **Word list (§7.4):** each row has a listen button; a never-started word of
  a skipped level's unit is labelled "Skipped", where it read "Not started".

**2026-10-08 — phasing brought in line with what shipped.** No new decision:
§14 now says what was built, where it differs from the plan.

- **L1 rollout (§14):** the beta was planned for Bulgarian alone. German and
  Spanish were built and published with it, in the same corpus versions, so
  Phase 1a serves three L1s and Phase 1b keeps French and Russian. The general
  launch still waits for the native-speaker review of every L1.
- **Levels (§14):** B2–C1 is published for all three L1s; corpus version 6
  (2026-10-08) has about 8,900 entries from A1 to C1.
- **Interface (§11.2, §14):** English, Bulgarian, German and Spanish.
- **Mobile apps (§14):** postponed by the product owner on 2026-10-01. They
  stay in Phase 1b and have not started.

**2026-10-09 — the path's word list shows translations.** Decided by the
product owner.

- **Word list (§7.4):** each row shows the word's translation. "Not started"
  and "Skipped" (the latter added the day before) are no longer shown on a
  row; a label stays for a started, set-aside or marked word.

**2026-10-09 — marks for a word's standing.** Decided by the product owner,
to leave the row's room to the translation, above all on a phone.

- **Word list (§7.4):** a word's standing in the path's list is a small mark,
  a shape and a colour, where it was a text label; the words are the mark's
  name and the first line of the word's menu.

**2026-10-09 — the notice about AI-checked translations.** Decided by the
product owner.

- **Notice (§8.10):** "Translations are checked by AI. If something looks
  wrong, tell us: it takes one tap." on the About page, with where the report
  action is, and a short form of it in the report dialog. It replaces the
  beta notice that named a native-speaker review.

**2026-10-10 — a suggestion with a report.** Decided by the product owner.

- **Reporting (§8.10):** for a translation, an example sentence or "other",
  the report dialog asks "What should it be?": one optional line of at most
  200 characters. It is stored with the report and reaches the reviewer
  before the learners' notes.

**2026-10-10 — feedback about the app.** Decided by the product owner.

- **Feedback (§8.12, new):** one form for something that does not work, an
  idea or anything else, opened from the account menu (the demo's banner when
  signed out) and from About, with an optional address for an answer. What
  is sent beside the message is shown under the form.
- **Needs a connection:** feedback is a request to the server, not a synced
  document; offline the form says so and keeps the text.
- **Reading it:** one mail a day, at most, to the coordinator. A list in the
  review app and the website's form are separate work.
- **Privacy (§11):** export holds the learner's feedback; deletion keeps it
  without the account or the address. The mail carries learners' text
  through the email provider, which the privacy policy has to say.

**2026-10-10 — feedback is read in the review app.** Decided by the product
owner.

- **Reading it (§8.12):** the coordinator reads feedback in the review app's
  Feedback tab, which asks the server for it each time and keeps only its
  own marks. The server has a read-only route for that, open to a shared
  token alone.
- **The mail (§8.12, §11):** with the token set, the daily mail is a count
  by kind and a link to the tab, and carries no message or address. Without
  it the mail is as before.

**2026-10-10 — the notice of feedback is the review app's weekly mail.**
Decided by the product owner.

- **The mail (§8.12, §11):** this server mails no feedback. The review app
  mails its admins once a week: how many messages came, by kind, and a link
  to the Feedback tab, with no message and no address.
- **The form (§8.12):** one line under the message asks the learner to write
  no personal details about themselves or other people.

**2026-10-10 — store less, and no Google sign-in.** Decided by the product
owner (issues #163, #165, #166).

- **Sign-in (§8.6, §17):** the emailed code is the only sign-in. Google
  sign-in, its tokens and its client are gone; accounts made with it keep
  their email address and sign in by code.
- **Country (§11):** the age gate still asks for it and it still decides the
  threshold, but on the device; the server neither receives nor keeps it.
- **Sessions and counters (§11):** a session keeps neither the IP address nor
  the browser; no limit counter holds a plain network address.
- **Feedback (§8.12, §11):** not linked to the account; the server notes only
  whether the sender was signed in. It leaves the export; deletion blanks the
  answer address on messages that carry the account's address.
- **Search engines (§11):** `app.wordado.com` is `noindex`; the website is the
  public face.

**2026-10-11 — a search for the whole course.** Decided by the product
owner (issue #144).

- **Search (§8.13):** a button in the top row opens a search over every word
  of the course, best match first, with the same actions as the theme page.
  The Themes search and the theme page of #142 are described in the same
  section.
- **The path opens at a unit (§8.13):** a result links to `/path?unit=`,
  which opens the unit's level and word list and focuses the unit.
- **"Learn this word" for any found word (§7.4):** the theme page and the
  search offer it for any word not yet started; the path's own list keeps
  its limit to a skipped level's unit.

**2026-10-21 — a second target language.** Decided by the product owner
(#313).

- **Course (§1, §3, §8.6):** a learner's course is a target language and an
  L1; English first, German second. The setup asks what to learn, then the
  native language; course state is per course, habit state per learner.
- **Packs (§5.1):** one corpus per target language with its own version
  counter and manifest; `target` on each descriptor; English keeps its names
  and `manifest.json`.
- **Entries (§5.2):** headwords, examples and voices are the target's; an
  optional grammar block with a per-language schema.
- **Language profiles (§5.5):** one pipeline, one profile per target: sources,
  prompt sections, lemma rules and cache, voices, grammar schema; content
  under `content/<target>/`.
- **Interface (§11.2):** no string names the target language literally.
- **Phasing (§14):** German joins the beta when its corpus passes the review
  gate; the design change comes before the beta opens; the English beta does
  not wait.

### Approval status

Every change since the original approval that alters a settled product
decision, the phasing, or scope. † in the body marks those still pending.

| Change | Status |
|---|---|
| Web-only MVP; Cloudflare stack; free tiers; GitHub Actions; passwordless sign-in | Decided by the product owner, 2026-09-21 |
| Theme collections in Phase 1a, free | Requested by the product owner, 2026-09-21 |
| Entitlement architecture (server-owned document, capability check) | Added at the product owner's request, 2026-09-21 |
| † Demo progress carries over on sign-up (§8.6) | Pending |
| † Weekly leagues moved from Phase 1 to Phase 2 (§14) | Pending |
| † Bulgarian first: Phase 1 split into 1a and 1b (§14) | Later decisions build on it; formal sign-off pending |
| † Free-tier principle; monetisation non-goal narrowed (§8.8, §2) | Discussed and welcomed; formal sign-off pending |
| † Phases chosen for the research improvements: new Phase 1 modes, desired retention, import moved up, images, extra sentences (§14) | Pending |
| B2–C1 corpus moved from Phase 2 to Phase 1b (§14) | Decided by the product owner, 2026-10-02 |
| Beta on AI-reviewed content; native-speaker review gates the general launch, not the beta (§5.4, §8.10, §14) | Decided by the product owner, 2026-10-04 |
| German and Spanish published with the Bulgarian beta (§14) | Shipped; corpus version 6 on 2026-10-08 carries all three |
| iOS and Android apps postponed; the web beta comes first (§14) | Decided by the product owner, 2026-10-01 |
| † Scope added to Phase 1a by the second review: error reporting, reminders, known/suspended words, account deletion, data export, accessibility target, interface localisation (§14) | Pending |
| Store less: no country, session details or plain addresses on the server, feedback unlinked; Google sign-in removed; the app not indexed (§8.6, §8.12, §11, §17) | Decided by the product owner, 2026-10-10 |
| A search for the whole course; the path opens at a unit; "Learn this word" for any found word (§7.4, §8.13) | Decided by the product owner, 2026-10-11 |

---

**2026-10-11 — practice of any unit.** Decided by the product owner.

- **Path, practice (§7.2, §7.4):** every unit with a live word that is not set
  aside offers practice of that unit, the ones still locked included, and a
  unit is practised whole, as a theme is: all its live words, started or not.
  Nothing is started by it and a locked unit stays locked. This replaces "a
  unit's practice draws only on its started words" of 2026-10-07 and "a locked
  unit offers neither".

**2026-10-12 — the trial at the visitor's level.** Decided by the product
owner.

- **Trial pack (§5.1, §9.3):** a release carries `trial-v<n>-<l1>.trial` files
  and `trial-manifest.json`: the first unit of every level, and the test's
  probes, 40 per level drawn uniformly from the level. The build names the
  manifest in `VITE_TRIAL_MANIFEST_URL`; without it the bundled A1 sample is
  used. The publish check requires the trial files.
- **Placement test (§7.2):** the demo offers the level step and the test, drawn
  from the probes. After sign-up the level step shows once, with the declared
  level selected. This replaces "A learner who came through the demo was never
  asked".
- **Demo (§8.6):** it studies one unit of the declared level, shows a note and
  offers no themes, and invites the visitor to create an account when every
  word of the unit is started. This replaces the small A1 sample as the
  demo's content.

**2026-10-12 — a report from the word lists.** Decided by the product owner
(#237).

- **Reporting an error (§8.10):** the ⋯ menu of a word in a list (a unit's
  words on the path, a theme's words, the search results) ends with *Report a
  problem*, which opens the dialog a card opens. It is there whatever the
  word's standing, and without an account too.

**2026-10-12 — the course's themes in the trial.** Decided by the product
owner (#244).

- **Demo mode (§8.6), themes (§8.9):** the demo's Themes screen shows the
  themes the whole course offers, each with its name, its description and
  its size there, to look at; none can be opened, chosen or practised, and
  the way on is an account. The trial pack carries the sizes (`trial.themes`).

**2026-10-17 — words known from the start.** Decided by the product owner
(#285, #288).

- **Corpus packs (§5.1, §5.2):** an entry may ship with `taught: false`, for
  a grammar word every learner knows. It is found and shown as *Known*, and
  never taught, practised, tested or offered as a wrong answer.
- **Level path (§7.2):** a unit with no word taught (all retired or known
  from the start) counts as done and is left off the path screen.
- **Themes (§8.9):** a theme's size counts only the words taught; the others
  stay listed, marked *Known*. The trial's theme sizes count the same way.
- **Words set aside (§7.4):** the list in Settings leaves out a word known
  from the start.

## 17. Technology choices

The sections above describe roles; this appendix names who fills them today.
Every vendor here sits behind an interface in our code and can be replaced
without touching the design. Allowances were checked against vendor pages on
**2026-09-21** and must be re-checked before launch — free tiers change.

### 17.1 Choices

| Role | Choice | Notes |
|---|---|---|
| Source control, CI, deploy, corpus pipeline | GitHub + GitHub Actions | Linux runners only. Deploys use `cloudflare/wrangler-action` (v4). Bulk upload of audio to R2 goes through R2's S3-compatible API; `wrangler r2 object put` handles one object at a time. |
| API runtime | Cloudflare Workers + Hono | Hono also runs on Node — the exit path. |
| Web app hosting | Workers static assets | Static requests are free and unmetered. |
| Files and CDN | Cloudflare R2 | Audio and corpus packs. No egress charge. |
| Store of record | Managed Postgres in an EU region (Neon, Frankfurt), through Cloudflare Hyperdrive | Region availability on the free plan to be confirmed directly. Supabase is the alternative, but its free databases pause after a week of inactivity. D1 is the fallback (§4.4). |
| Batch jobs | Cloudflare Queues, started by Cron Triggers | Re-derivation (§4.3), league rollover (Phase 2). |
| Authentication | Better Auth (MIT, runs inside our Worker), with its email-OTP plugin | User data stays in our database. Google sign-in was removed on 2026-10-10 (§8.6). |
| Transactional email | Resend | Sign-in codes only. Stores content and logs in the US (§11). Needs a verified sending domain. |
| LLM gateway (Phase 2 enrichment; build-time pipeline) | OpenRouter | One API across models, with structured output. Also offers TTS models. EU in-region routing is a paid business feature (§11). Requests are sent with data collection denied. |
| Payments (Phase 2, if a business model is approved) | Decided with the business model | Kept with the private monetisation notes. |

### 17.2 Free allowances and the first ceiling

Sized against a beta of about 500 daily learners making about 30 API requests
each: roughly 15,000 requests a day.

| Service | Free allowance | What binds first | Next step |
|---|---|---|---|
| Workers | 100,000 requests/day; **10 ms CPU per request**; 5 Cron Triggers | CPU, not requests. Password hashing is documented to exceed it, which is one reason sign-in is passwordless (§8.6). Replay on sync is the next candidate. | Workers Paid, $5/month: 10M requests and 30M CPU-ms included, up to 5 min CPU per request |
| Hyperdrive | 100,000 queries/day | Several queries per request; keep sync to a few statements per page | Unlimited with Workers Paid |
| Postgres (Neon) | 0.5 GB storage; 100 compute-hours/month; suspends after 5 min idle and wakes in a few hundred ms | Compute-hours under steady traffic. Clients sync in batches at session end, not per answer, which keeps the database asleep more of the day. | Neon's paid plan (price to be confirmed) |
| Queues | 10,000 operations/day (about 3,300 messages); 24 h retention | A full re-derivation of a large user base in one day | Paid Queues pricing (to be confirmed) |
| R2 | 10 GB storage; 1M write-class and 10M read-class operations/month; free egress | Not expected for A1–B1 audio and packs | Pay per GB beyond 10 GB |
| Resend | 3,000 emails/month; **100/day**; 3 domains | The daily cap, on a day many new learners sign up by email. Long sessions carry most of the load. | Resend's paid plan (price to be confirmed) |
| GitHub Actions | 2,000 minutes/month on private repositories; unmetered on public ones; 500 MB artifacts | Frequent CI plus pipeline runs | Pay per minute (Linux is cheapest) |
| Better Auth, Hono, React, Vite | Open source | — | — |
| A second target language (German) in the beta; the course as target × L1; language profiles (§5.5) | Decided by the product owner, 2026-10-21 (#313) |

**Expected running cost of the MVP:** nothing, moving to $5 a month when the
Workers CPU cap is first hit. Outside the service tiers: a domain name, the
one-off LLM and TTS cost of building the corpus, and human review. The $99 a
year Apple Developer Program fee is deferred with the mobile apps.
