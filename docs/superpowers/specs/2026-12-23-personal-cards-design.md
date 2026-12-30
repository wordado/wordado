# Personal cards: phrases, collocations and mistakes

**Status:** approved by the owner, 2026-12-23. Import and the Coach study-again rule are built. **Issue:** #331.
**Companions:** [card file format](2026-12-23-card-file-format.md) · [design specification](2026-09-20-vocabulary-learning-app-design.md)
**Marks:** **[O]** decided by the owner. **[P]** proposed here.

## 1. Intent

Wordado teaches the words of its course. The owner also wants to keep their own vocabulary there: words, phrases,
collocations and corrected mistakes, studied offline with the same schedule. [O] The cards can be typed by
hand or imported from a file that an outside tool writes.

This is the first part of the personal dictionary already planned for Phase 2 (design specification §6.1 and §8.2). It leaves
out everything that needs AI.

## 2. Goals, non-goals and anti-goals

**Goals**
1. Add, edit, delete and study personal cards, online or offline.
2. Support phrases with collocations, and mistake cards.
3. Import cards from the shared file format.
4. Be useful with cards typed by hand alone.

**Not included**
- AI drafting, dictionary lookup, generated audio, CSV or Anki import, pasted texts, sharing.
- Changes to course entries (the "patches" in §6.1).
- New game modes. Typing comes later with Wordado's own plan.
- A direct connection to any outside tool, or sending progress out.
- German-course personal cards. The data records the language, so they can come later.

**It has failed if**
- An existing learner without personal cards notices any difference beyond a new menu entry.
- Studying needs the internet.
- Personal cards make course progress look better or worse than it is.
- An import damages or duplicates existing cards.

## 3. Approaches considered

| Approach | Trade-off | Result |
|---|---|---|
| **A. First part of the planned personal dictionary, inside Wordado** | Uses the existing schedule, sync and offline storage; touches the shared logic with care | **Proposed** |
| B. A separate plug-in | Clear separation, but Wordado has no plug-in system, and it would need its own schedule and sync | Not proposed |
| C. Import the cards as a private course pack | Little new interface, but packs are read-only, so cards could not be edited or synced one by one | Not proposed |

The owner described this as a "plugin". To the learner it is optional: it appears only when they open **My cards**. Technically it is part of the app.

## 4. What exists today

- `u:<uuid>` identifiers exist for personal words (`core/src/wordId.ts`), but no screen creates them.
- The new-word queue has a personal source that is served first (`core/src/session.ts`), ready for this.
- Study items are built only for course words: `buildItem` returns nothing for a `u:` word (`core/src/studyItems.ts`).
- Synced documents have a fixed list of types and a 16,384-character limit for each change (`core/src/documentRules.ts`).
- The account export already includes every synced document (`server/src/account/export.ts`).
- "Phrase" exists only as a part of speech. There is no field for collocations or tone.
- Import already has a named capability, `capture.import`, that only the unapproved `plus` tier holds (`core/src/entitlement.ts`). (Not used by card file import, see I5.)

## 5. Requirements

### 5.1 Cards
- **C1.** Two card types with the fields in the shared format: **phrase** (also used for single words) and **error**, shown to learners as "My mistake".
- **C2.** Each card is one synced, versioned document keyed by its `u:` identifier. It records its source (`manual` or `import`), language, revision and which fields the learner edited. This differs from the `user_word` table in the specification (§6.1); the issue records the change.
- **C3.** Up to 2,000 personal cards per learner. An import that would pass the limit is refused as a whole, with the numbers shown. [P]
- **C4.** Deleting a card removes it from study on all devices. Past answers stay in the history, as they do today.

### 5.2 Adding by hand
- **A1.** A short form: English and meaning are required; example, collocations, tone and note are optional.
- **A1b.** A "My mistake" card has its own short form: prompt and right answer are required; other accepted answers, the mistake, the rule, an example and a note are optional.
- **A2.** If the English text matches a course word, Wordado offers that word first. The learner can use it or still make their own card.
- **A3.** Works offline and syncs later, like other changes.

### 5.3 Import
- **I1.** The learner chooses a file. The app shows a preview before anything is saved: new, updated, unchanged, previously deleted, and invalid with a reason.
- **I1b.** A file can also be dropped on the import screen; it is read the same way as a chosen file, and a drop of more than one file is refused.
- **I2.** Import follows every rule in the shared format and works offline.
- **I3.** It is all or nothing for the valid cards: a failure half-way leaves nothing changed.
- **I4.** Importing the same file twice changes no content. A Coach file (no `source`, or `coach`) makes its existing cards due once more, and only after they were answered since.
- **I4b.** A new card whose text is the same as a card the learner already has, under another `id`, is shown in the preview as a likely duplicate and skipped unless the learner chooses to keep both. A card that matches a course word is shown as such and imported, as in A2.
- **I4b (Coach).** From Coach, a card with the same text under another `id` is not added: the existing card is due today.
- **I5.** Import needs no capability: every learner can import a `wordado-cards-1` file. *Reversed by the owner on 2026-12-23, the same day it was first decided: import must work for everyone, especially for files from wordado-coach. Paid value later is curated decks, not the tool.* The `capture.import` capability keeps its name for a later CSV/Anki bulk import. The operator script `grant-plus` stays and is harmless. Adding cards by hand needs no capability either. [O]
- **I6.** A file whose `l1` differs from the learner's shows a warning, then allows the import. A `target` other than `en` is refused.

### 5.4 Studying
- **S1.** Personal cards use the same schedule, retention setting and review cap as course words, and their own daily limit for new cards (S2).
- **S2.** New personal cards have their own daily limit, `newCardLimit` (default 5, 0–20), apart from the new-word limit `newWordLimit`. Course words, and words the learner marked "Learn this word", get the whole `newWordLimit`; a card introduced today is charged to `newCardLimit` only, and a course word to `newWordLimit` only. New cards come before course words. Both stop while new words are paused for the review backlog. With `newCardLimit` 0 no new card comes. A learner in a trial has no cards and no card limit. Replaces the earlier rule that cards took at most half of the new-word limit. [O] 2026-12-27
- **S2b.** The learner chooses which imported decks bring new cards: the synced setting `studyDecks` lists the imported decks in daily study. A deck is out unless listed, and a newly imported deck is out until the learner presses Study now on Themes. Own cards have no deck and are always in. A deck that is out brings no new cards, but its started cards keep their reviews, and practising the deck still works. A name in the list with no cards left is ignored, and dropped the next time the learner toggles a deck. [O] 2026-12-27
- **S3.** They are studied as flashcards only. The learner recalls the English and rates it with the usual four buttons.
- **S4.** **Phrase card:** the front shows the meaning; the back shows the English, example, collocations, tone and note.
- **S5.** **Mistake card:** the front shows the prompt; the back shows the right answer first, then other accepted answers, the rule, the example and note, and the old mistake clearly marked as wrong. A mistake card made in Wordado without a prompt stores 'what I said' as its prompt; its front then asks to say it the right way, with the mistake marked wrong.
- **S6.** They never appear as wrong options in multiple choice, or in matching and listening.
- **S7.** A learner can mark a personal card as known or set it aside, with the existing flags.
- **S7b.** An import from Coach brings a card back for today by a synced marker on the card (`studyAgainReps`, the review count when it was marked). The card is due while its review count has not passed the marker, so one scheduled answer ends it. It comes first among the scheduled reviews, inside the review cap, counts in the day's backlog and in the reminder; a card already reviewed today comes back as a relearning card. Known and suspended cards are excluded, and a card with no review history is not marked. No review is recorded and the schedule is not touched.
- **S8.** A learner can practise only personal cards. This is practice, like practising a unit or theme today: it never changes the schedule. Scheduled reviews stay in the normal session. [P]

```
 ┌───────────────────────────┐     ┌───────────────────────────┐
 │ My mistake                │     │ My mistake                │
 │                           │     │ I have worked here        │
 │ Say it in English:        │     │ since 2019.               │
 │ Работя тук от 2019 г.     │ ──► │                           │
 │                           │     │ Started in the past and   │
 │                           │     │ continues now.            │
 │      [ Show answer ]      │     │ ✗ I work here since 2019. │
 │                           │     │ Again  Hard  Good  Easy   │
 └───────────────────────────┘     └───────────────────────────┘
```

### 5.5 My cards screen
- **M1.** A list with search and filters for type and learning stage, plus add, import, edit and delete. At scale it also has topic and deck filters, a sort, collapsible groups, paging (50 rows, then "Show more") and practise by topic or deck.
- **M2.** Personal cards also appear in the app's search, marked as the learner's own.
- **M3.** They carry a "My card" label, so they are never mistaken for Wordado's reviewed content. "Report this word" is not offered.

### 5.6 Progress
- **P1.** Answers to personal cards count for the streak, daily goal and XP like other answers.
- **P2.** Course level, unit progress and words-learned figures count course words only. Personal cards have their own count.
- **P3.** Before leagues ship, decide whether answers to self-made cards earn league XP, because they could be used to cheat.

### 5.7 Safety for existing learners
- **X1.** A learner with no personal cards has the same sessions, due dates and figures as before. Tests prove it.
- **X2.** Older installed app versions must sync safely with an account that has personal cards. They must not fail, delete the cards or change their schedule, and sync must not stop for them. Ignoring the new document type is not enough: the server sends every review state, and an older version would count personal cards as due but never show them, so the day might never complete. The server therefore leaves personal cards' documents and states out of its answers to versions that do not say they support them. The existing protocol version can carry this, without raising the minimum version. Daily totals, completed days and XP may still include answers to personal cards on an older version; that is accepted. [P]
- **X3.** Client and server work out the same schedule for `u:` cards, including after an offline period.
- **X4.** Card text is always shown as plain text.
- **X5.** Personal cards are in the account export and are removed with the account. The privacy text is checked before release.
- **X6.** New interface text exists in every interface language Wordado has.
- **X7.** Cards work with keyboard and screen reader, like course cards.

## 6. Done when

1. The example files of the shared format import as described.
2. A card imported on a laptop is studied offline on a phone, and both agree after sync.
3. X1 and X2 are shown by tests, and the full existing test suite passes.
4. The owner studies 20 real cards for two weeks without losing or duplicating any.

## 7. Working in parallel

- Every part of this extension has a GitHub issue with its requirement numbers before it is built, as Wordado's rules already ask. [O]
- The format is agreed first. After that the importer and any tool that writes card files are built without waiting for each other.
- Wordado is tested with the example files; a tool that writes files is tested by checking its output against the same rules.
- When both are ready, one joint test: export, import, study, change the card, export and import again.

## 8. Left to the builder

- Where **My cards** is opened from: from Themes, with entries in Study and Practice and the mistakes run named "Mistake hunt". The look of the screens, in Wordado's existing style.
- How the document type is named and stored, following the specification's `user_word`.
- How a version tells the server that it supports personal cards (X2).
- How personal cards share the study code now written for course entries.
