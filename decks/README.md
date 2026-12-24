# Starter decks for My cards

Six free starter decks for Wordado's **My cards**: English **collocations** and **phrasal verbs** at three levels
(**A2**, **B1**, **B2**), **60 cards each**, 360 in total. The Bulgarian meaning is on every card, with a short English
gloss in the note. All text was written new for this repository.

| File | Kind | Level | Deck (`source`) |
|---|---|---|---|
| `wordado-cards-1/collocations-a2.json` | collocations | A2 | `deck:collocations-a2` |
| `wordado-cards-1/collocations-b1.json` | collocations | B1 | `deck:collocations-b1` |
| `wordado-cards-1/collocations-b2.json` | collocations | B2 | `deck:collocations-b2` |
| `wordado-cards-1/phrasal-verbs-a2.json` | phrasal verbs | A2 | `deck:phrasal-verbs-a2` |
| `wordado-cards-1/phrasal-verbs-b1.json` | phrasal verbs | B1 | `deck:phrasal-verbs-b1` |
| `wordado-cards-1/phrasal-verbs-b2.json` | phrasal verbs | B2 | `deck:phrasal-verbs-b2` |

The files use the `wordado-cards-1` format (see `docs/superpowers/specs/2026-12-23-card-file-format.md`).

## How to import them

In Wordado open **My cards**, choose **Import**, pick a file, look at the preview and apply it. Each file shows
as its own deck in the deck filter (the card's `source`). Importing the same file again changes nothing.

## Ids and revisions

- A card's `id` is fixed forever. A removed card's id is never reused, and a new card gets a new id.
- A content change to a card raises its `revision` by 1 and keeps its `id`. A higher revision updates the text
  and keeps the learner's learning history and their own edits.
- Change `exportedAt` in a file whenever the file changes.

## Topics

Every card has one topic from this list, so the topic filter groups cards across decks: daily life, home, food,
travel, work, study, money, shopping, health, feelings, people, communication, time, free time, opinions, problems.

## Quality caveat

- The CEFR level of each item is a judgement call. There is no official list.
- The Bulgarian was written for these decks. A native speaker and a teacher should check it.
- No output of wordado-coach was available when these were made. wordado-coach may later produce files in the same format.

## How to check

From the repository root: `pnpm exec vitest run --root decks`. The check runs each file through the real importer
code and also tests limits, unique ids and texts, scripts, and the sample below. It is in no package, so
`pnpm -r test` does not run it.

## Sample for a teacher check

Five cards from each file, chosen to span topics. A teacher or a native speaker can check these first.

### collocations-a2.json

- make a mistake — правя грешка — I made a mistake in the test.
- catch a bus — хващам автобус — We caught the last bus home.
- save money — спестявам пари — I want to save money for a holiday.
- have a cold — настинал съм — I have a cold and a sore throat.
- listen to music — слушам музика — I listen to music on the bus.

### collocations-b1.json

- meet a deadline — спазвам краен срок — She worked hard to meet the deadline.
- book a room — резервирам стая — I booked a room for three nights.
- lose weight — отслабвам — He wants to lose weight before summer.
- make a complaint — подавам оплакване — I want to make a complaint about the food.
- fall in love — влюбвам се — They fell in love in the summer.

### collocations-b2.json

- raise awareness — повишавам осведомеността — The campaign aims to raise awareness of the problem.
- draw a conclusion — правя извод — It is too early to draw a conclusion.
- strike a balance — намирам баланс — It is hard to strike a balance between work and rest.
- bridge the gap — преодолявам разликата — New courses help bridge the gap between school and work.
- in the long run — в дългосрочен план — Saving money pays off in the long run.

### phrasal-verbs-a2.json

- get up — ставам — I get up at seven every day.
- turn off — изключвам — Please turn off the light.
- look for — търся — I am looking for my keys.
- eat out — ям навън — We eat out on Fridays.
- check in — регистрирам се — We checked in at the hotel.

### phrasal-verbs-b1.json

- find out — разбирам — I found out the answer yesterday.
- run out of — свършва ми — We have run out of milk.
- look forward to — очаквам с нетърпение — I look forward to the holiday.
- calm down — успокоявам се — Calm down and tell me what happened.
- move in — нанасям се — We moved in last Saturday.

### phrasal-verbs-b2.json

- come up with — измислям — She came up with a clever plan.
- rule out — изключвам — Doctors ruled out a serious illness.
- drop out — отпадам — He dropped out of university.
- pay off — оказвам се успешен — All her hard work paid off.
- live up to — оправдавам — The film did not live up to my hopes.
