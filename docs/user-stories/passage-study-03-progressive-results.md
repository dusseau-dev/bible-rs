# Study results appear progressively

**Status:** Ready for implementation

**Approved:** by the product owner on 2026-11-30, this version.

## Persona and purpose

- **Persona:** [Studying pastor](../personas/studying-pastor.md)
- **Suitability:** Confirmed by the product owner on 2026-11-30 for the passage-study stories.
- **Context and need:** On a phone, the pastor waits on one line of grey text, "Reading the sources…", for up to a minute on a first study. The Scripture, Matthew Henry commentary and word studies are already on the server but wait for the slowest search. The owner called the loading state unattractive.
- **Desired outcome:** Something useful to read appears at once, and the rest fills in visibly.

## User story

As a studying pastor preparing on my phone, I want the research I can read now to appear straight away while the rest loads, so that I can start working on my sermon instead of waiting.

## Acceptance criteria

- **AC-1:** For a study not already stored ([stories 1](passage-study-01-reopen-instantly.md) and [2](passage-study-02-shared-results.md)), passage-local results (Related Scripture, commentary, word studies) appear within 1.5 seconds of opening.
- **AC-2:** Each remaining group (discoveries, testimonies, papers, shorts) appears as soon as its own search finishes, without waiting for the others.
- **AC-3:** While groups are pending, the sheet shows placeholder cards in the shape of the cards that will replace them, under the active category.
- **AC-4:** Each category tab shows a pending marker until its group finishes, then its count.
- **AC-5:** Cards that arrive never move cards the pastor is reading. New cards are added below the visible area. If they arrive above it, the scroll position is adjusted so the visible card stays still.
- **AC-6:** The text "Reading the sources…" no longer appears in the study sheet.
- **AC-7:** If one group fails, the others still appear. The failed group's status follows [story 4](passage-study-04-status-badges.md).
- **AC-8:** If the whole request fails before anything arrives, the existing alert with Retry appears.
- **AC-9:** With reduced motion turned on, placeholders do not animate and cards appear without transition.
- **AC-10:** Screen readers hear one announcement when the first results arrive ("Study ready, more loading") and one when everything has finished ("Study complete"), not one per card.

## Designs and interface specification

- **References:** `ScholarlyFolio.svelte` (immersive sheet), `StudyCard.svelte` (card shape: label row, 18px title, body, footer actions), category chips in `ScholarlyFolio.svelte`.
- **Entry:** any research shortcut or Study action in the swipe reader, or Go deeper in the page reader.
- **Layout and content (approved 2026-11-30):**
  - Placeholder card: the same size, radius, border and padding as `StudyCard`. It contains a label bar (80px), a title bar (70% width, two lines), and three body lines (100%, 92%, 60%), using `--fill`. Show two placeholders per pending group in the active category.
  - Placeholder motion: a soft opacity pulse between 0.5 and 1 every 1.6s. No shimmer sweep.
  - Pending tab marker: a 6px dot in `--ink-3` in place of the count. On arrival the count fades in over 150ms.
  - Arrival: each new card fades from opacity 0 and 8px lower to its place over 200ms with `cubic-bezier(0.2, 0, 0, 1)`. Cards arriving together are staggered by 40ms.
- **States:**
  - Stored study: no placeholders.
  - Loading: local results plus placeholders.
  - Partial failure: placeholders for the failed group are removed and its badge appears.
  - Total failure: the existing alert.
- **Reuse and changes:** reuses `StudyCard` and the chips. New: placeholder card, pending marker, and a streamed response from `/api/study` (newline-delimited JSON events: `local`, then one per group, then `done`). The final assembled result equals today's `StudyResult`, so stories 1 and 2 store it unchanged.

## Gherkin scenarios

```gherkin
Scenario: Reading starts before the searches finish [AC-1, AC-3]
  Given no one has studied Leviticus 20:10
  When the pastor taps History
  Then Related Scripture and commentary cards appear within about a second
  And placeholder cards show under History while it loads

Scenario: A slow group does not hold up the others [AC-2, AC-7]
  Given the paper search is slow and the video search fails
  When the study is open
  Then testimonies appear when their search finishes
  And the Shorts tab shows a status badge instead of placeholders

Scenario: Arriving cards don't move the text being read [AC-5]
  Given the pastor is reading the third card on the All tab
  When new history cards arrive
  Then the third card stays where it is on screen
```

## Test plan

**Environment:** Playwright with a mocked streaming `/api/study` that emits events on a timer. Vitest for the route's event order.

| Test | Criteria | Setup and steps | Expected result | Method |
| --- | --- | --- | --- | --- |
| T-1 | AC-1 | Route test against real local evidence. | `local` event emitted within 1.5 s. | Unit |
| T-2 | AC-2, AC-4 | Emit `testimonials` at 1 s and `papers` at 4 s. | Testimonies visible at 1 s. Academia tab shows the dot until 4 s. | Automated |
| T-3 | AC-3, AC-6 | Open a study with groups pending. | Placeholder cards visible. No "Reading the sources" text. | Automated |
| T-4 | AC-5 | Scroll to a card, then emit a group that sorts above it. | Card's screen position unchanged within 2px. | Automated |
| T-5 | AC-7 | Emit a failed `videos` event. | Other groups shown. Videos badge shown. | Automated |
| T-6 | AC-8 | Fail the request before `local`. | Alert with Retry. | Automated |
| T-7 | AC-9 | Emulate reduced motion. | No animation on placeholders or arrivals. | Automated |
| T-8 | AC-10 | Inspect the live region during a run. | Exactly two announcements. | Automated |
| T-9 | AC-1 to AC-5 | Real iPhone on production. | Owner confirms the feel. | Manual |

## Product analytics

- **Success:** The pastor starts reading research within seconds of opening a study.
- **Assessment:** Server log of time to the `local` event and to `done` per study. Owner review on a phone.
- **Evidence and targets:** No baseline or target beyond AC-1 is established.

## Decisions

- 2026-11-30: placeholder cards, pending tab marker and arrival motion approved by the owner.
