# Card file format: `wordado-cards-1`

**Status:** approved by the owner, 2026-12-23. Import is built, including the Coach study-again rule. `source` added 2026-12-23 (#331 follow-up). **Issue:** #331. The only link between Wordado and a tool that writes card files (the exporter). Change it on both sides or on neither.
**Companion:** [personal cards](2026-12-23-personal-cards-design.md)

A UTF-8 JSON file, made by an exporter and imported by Wordado. One direction only: Wordado sends nothing back in this version.

```json
{
  "format": "wordado-cards-1",
  "exportedAt": "2027-02-01T18:30:00Z",
  "target": "en",
  "l1": "bg",
  "cards": [
    {
      "id": "0b0f7c1e-6a55-4d0e-9d6b-3f1f5f0c2a11",
      "revision": 1,
      "type": "phrase",
      "text": "raise a concern",
      "meaning": "изразявам притеснение",
      "example": "I'd like to raise a concern about the timeline.",
      "collocations": ["raise a serious concern", "raise a concern with someone"],
      "register": "neutral",
      "note": "Softer than 'complain'."
    },
    {
      "id": "5c2a9d34-1f0b-4c52-8a47-7be0c9a4d2f3",
      "revision": 1,
      "type": "error",
      "source": "coach",
      "prompt": "Say it in English: Работя тук от 2019 г.",
      "answer": "I have worked here since 2019.",
      "alsoAccepted": ["I've been working here since 2019."],
      "mistake": "I work here since 2019.",
      "rule": "Use the present perfect for something that started in the past and continues now."
    }
  ]
}
```

## Fields

| Field | Cards | Required | Rule |
|---|---|---|---|
| `id` | both | yes | Lowercase UUID, never reused. Becomes Wordado's `u:<id>` |
| `revision` | both | yes | Whole number from 1; higher when the exporter changes the card |
| `type` | both | yes | `phrase` or `error` |
| `text` | phrase | yes | Up to 120 characters |
| `meaning` | phrase | yes | In the `l1` language, up to 200 |
| `example` | both | no | Up to 300 |
| `collocations` | phrase | no | Up to 5, each up to 120 |
| `register` | phrase | no | `formal`, `neutral` or `informal` |
| `prompt` | error | yes | The question side, up to 300. Never shows the mistake as a model |
| `answer` | error | yes | Up to 300 |
| `alsoAccepted` | error | no | Up to 5, each up to 300 |
| `mistake` | error | no | Shown only with the answer, up to 300 |
| `rule` | error | no | Up to 300 |
| `note` | both | no | Up to 300 |
| `topic` | both | no | One line of plain text, up to 40 characters, in any language. A label the learner groups cards by in My cards |
| `source` | both | no | Up to 64 characters of `a-z`, `0-9`, `:`, `_`, `-`. Names the curated deck or tool the card comes from (e.g. `coach`, `deck:common-mistakes-bg`), so its cards can be handled as a group. Shown as the card's deck in My cards' filter. |

## Rules

- A file has 1–500 cards and is at most 1 MB. All values are plain text, never HTML or Markdown.
- **Unknown format:** refuse the file. **Unknown field:** ignore it. **Invalid card:** skip it, name it, import the rest.
- **Duplicate `id` in one file:** the highest `revision` wins.
- **Revisions compare with the file revision last applied** to the card, not with the card's own `revision`, which also counts the learner's edits. A card stored before the file revision was kept uses its `revision`, or one less when it was edited: after two or more edits one newer file revision may read as unchanged once, and the next applies. Edits are never lost.
- **Same or lower `revision` than the stored card:** no change to its content. When the file's `source` is absent or `coach` (the card comes from the learner's Coach), the card is due again today; any other `source` keeps the card as it is.
- **Same text under another `id`:** the match is on the English text (a phrase's `text`, an error card's `answer`) folded, with spaces collapsed and trailing `. ! ? … , ; :` dropped. From Coach (no `source`, or `coach`) nothing is added and the existing card is due again today. Any other `source` is shown as a likely duplicate, skipped unless the learner keeps both.
- **Two cards with the same text in one file:** the first is kept; from Coach the second is listed and not added, otherwise it is a likely duplicate.
- A card that is known or suspended, deleted, or has no review history is not brought back.
- **Higher `revision`:** update the text but keep the learning history and any field the learner edited in Wordado. A card's `type` never changes.
- **Higher `revision`:** `source` follows the file; a newer revision without it removes it.
- `topic` follows the file like any content field; a newer revision without it removes it; an older importer ignores it (unknown-field rule), so the version stays `wordado-cards-1`.
- `createdAt` in a file is ignored: Wordado sets it when the card is first stored.
- The version stays `wordado-cards-1`: an older importer ignores `source` under the unknown-field rule.
- **Deleted in Wordado:** importing it again does not bring it back, unless the learner chooses to restore it.
- No pasted work text, names, or personal data in any field. This is the exporter's duty: every field is newly written and previewed before export. The importer cannot check it.

Wordado and every exporter test against the same set of example files: valid, updated, partly invalid, unknown version and too large.
