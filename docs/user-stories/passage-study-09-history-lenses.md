# History notes are filed under the lens they actually serve

**Status:** Ready for implementation

**Approved:** by the product owner on 2026-12-01, this version, including the recommendations under Decisions.

## Persona and purpose

- **Persona:** [Studying pastor](../personas/studying-pastor.md)
- **Suitability:** Confirmed by the product owner on 2026-12-01 for stories 9 to 13.
- **Context and need:** History cards carry a lens label (Geography and environment, Economics, Politics and power, Society, Culture and ideas, Technology and infrastructure). Today the label comes from counting keywords (`historyTopicLabel` in `site/src/lib/read/history-topics.ts`), so a note that mentions "king" and "law" is called Politics and power whether or not it says anything about power. Nothing checks that a note tells the pastor more than the passage already says.
- **Desired outcome:** Each history card serves the goal of its lens as defined in [the category goals](study-category-goals.md), and the label tells the truth about it.

## User story

As a studying pastor, I want each history note to be filed under the lens it really speaks to, and only shown if it adds to what the text says, so that I can trust the label and find the setting, economics or politics I need for the sermon.

## Acceptance criteria

- **AC-1:** Every history result (a history discovery, history claim or historical record) is checked by Jev against each of the six lens goals in [the category goals](study-category-goals.md), and against "adds understanding beyond what the passage itself says".
- **AC-2:** A result is labelled with the lens Jev rates most likely to fit, if that lens passes its threshold. The label is stored with the result on the server, and the study sheet shows it in place of today's keyword label.
- **AC-3:** A result whose best lens is clearly unrelated (below the lowest threshold), or that Jev judges adds nothing beyond the text, is not shown. A result above that but below the confident threshold is shown, ranked below confident results (owner decision: weak matches are kept, ranked lower).
- **AC-4:** Within History, results are ordered by evidence scope first (direct, chapter context, related) as today, then by Jev's fit within each scope.
- **AC-5:** The lens goal text exists in one place (`HISTORY_TOPICS`) and is used both by Jev's questions and by the history research prompts.
- **AC-6:** If Jev is unavailable, takes longer than 5 seconds or rejects the key, no unchecked history results are shown (owner decision). The History tab shows the "History unavailable" badge per [story 4](passage-study-04-status-badges.md), and the rest of the study still loads.
- **AC-7:** A study whose Jev check failed is not stored as complete. The next open of that passage runs the check again ([story 2](passage-study-02-shared-results.md)).
- **AC-8:** Jev runs before the result is stored, so it runs once per passage and every reader of the shared study sees the same labels.
- **AC-9:** Each Jev failure is logged as `{event:'search-failed', search:'jev-history', reason}` with no key, passage text or response body.
- **AC-10:** `TYPESAFE_API_KEY` is set for Production in Vercel and listed with the other provider keys in `site/README.md`. It never reaches the client bundle, responses, logs or test output.

## Designs and interface specification

### Interface contract

- **Consuming actor:** `/api/study` (open mode, streamed per [story 3](passage-study-03-progressive-results.md)), after discoveries are selected and reviewed (`selectDiscoveries` in `discoveries.ts`) and after history claims are reviewed (`reviewNotes` in `answer.ts`).
- **Input to Jev, per result:** the passage reference, the passage and chapter-context text, the result's title and text, and the six lens goals.
- **Questions, per result, in one request:** one yes/no question per lens ("Does this note explain <lens goal> for this passage?") and one yes/no question for "Does this note tell the reader something about this passage that the passage itself does not say?".
- **Output:** history results carry `lens` (one of the six labels) and a fit value used for ranking. `studyPresentation` (`study-presentation.ts`) shows the stored lens and its icon. `historyTopicLabel` stays only for results stored before this story.
- **Thresholds:** set from the labelled set in T-8 and recorded in this story before release.
- **Failure:** see AC-6, AC-7, AC-9.

### Visual changes

- **References:** `StudyCard.svelte` (label and icon row), `DiscoveryList.svelte` and `ScholarlyFolio.svelte` (where `studyPresentation` is called), `discovery-status.ts` (badges).
- **Card:** unchanged apart from where the label comes from.
- **New badge:** label "History unavailable", icon `warning`, tone `error`, sentence "History notes could not be checked. Try again later." It shows on History and All.
- **Empty state:** if every history result is dropped and Jev succeeded, the History tab shows today's empty text, "No history notes are available for this passage."

## Gherkin scenarios

```gherkin
Scenario: A note is filed under the lens it serves [AC-2]
  Given a history note explains how the Roman census reached Galilean villages
  When the pastor opens History for Luke 2:1
  Then the card is labelled "Politics and power"

Scenario: A note that only restates the passage is left out [AC-3]
  Given a history note only retells what the verse says
  When the pastor opens History
  Then that note does not appear

Scenario: Jev is down [AC-6]
  Given Jev does not respond
  When the pastor opens History for a passage not studied before
  Then no history cards appear
  And a "History unavailable" badge appears
  And Shorts and Academia still load
```

## Test plan

**Environment:** Vitest with Jev mocked. Production with `TYPESAFE_API_KEY` set.

| Test | Criteria | Setup and steps | Expected result | Method |
| --- | --- | --- | --- | --- |
| T-1 | AC-1, AC-2 | Mock Jev: Economics yes 0.9, others low, beyond-text yes. | Result stored with `lens: 'Economics'`. Card shows Economics. | Unit |
| T-2 | AC-3 | Mock best lens below the lowest threshold; then beyond-text no. | Result dropped in both cases. | Unit |
| T-3 | AC-3, AC-4 | Mock one confident and one weak result in the same scope. | Both shown, confident first. Direct before context regardless of fit. | Unit |
| T-4 | AC-5 | Read the history prompt and Jev question builder. | Both read lens goals from `HISTORY_TOPICS`. | Unit |
| T-5 | AC-6, AC-7 | Jev rejects with a timeout. | No history items, badge shown, result not stored as complete. | Unit |
| T-6 | AC-8 | Two reads of the same stored study. | Jev called once. | Unit |
| T-7 | AC-9, AC-10 | Jev returns 401. Search logs and build output for the key. | One log line with reason. Key absent. | Unit and manual |
| T-8 | AC-2, AC-3 | Label 20 real history results from production studies by lens and "adds beyond the text". Run Jev on them. | Thresholds chosen and recorded here. Agreement reported. | Manual |
| T-9 | AC-6 | 390px viewport, mocked Jev failure. | Badge reads "History unavailable". | Automated (Playwright) |

## Product analytics

- **Success:** The pastor trusts history labels and sees fewer notes that only restate the verse.
- **Assessment:** Server logs of how many history results Jev keeps, drops and ranks low per study. Owner review of 10 passages before and after.
- **Evidence and targets:** No baseline or target is established.

## Dependencies

- Owner adds `TYPESAFE_API_KEY` in Vercel.
- Stories [10](passage-study-10-relevant-shorts.md), [11](passage-study-11-academia-depth.md) and [13](passage-study-13-lens-research.md) reuse the Jev client introduced here.

## Progress

- 2026-12-01: built. `jev.ts` calls Jev (`jev-1.14.0`, pinned) over HTTP with a 5-second limit; `history-check.ts` asks one yes/no question per lens goal plus "beyond the text" and stores `lens` and `fit` on history claims, records and lens discoveries. Lens goals live once in `HISTORY_TOPICS.goal`. The study sheet shows the stored lens and keeps the keyword label only for results stored before this change. A failed check hides history results, shows the approved badge, and makes the stored study due for a recheck on the next open (retried 30 minutes later, so a Jev outage costs each passage at most one rerun per half hour).
- Tests: T-1 to T-7 and T-9 are automated (Vitest; Playwright on desktop, phone and iPhone WebKit) and pass. T-7's production key search and T-8 are still open.
- Thresholds in use are provisional: lens floor 0.2, confident 0.5, beyond-the-text 0.4 (`LENS_THRESHOLDS`). T-8 replaces them after 20 production results are labelled.
- 2026-12-02: deployed to production with the owner-only Jev check route (`/api/study/jev`, `JEV_CHECK_TOKEN`). In production it refuses missing and wrong tokens (401) and answers with the production key (a test note: 0.93 on an economics question, 0.01 on an unrelated one, 196 ms). T-7 key search, build output: `scripts/scan-for-key.mjs .vercel/output` scanned 700 files (58.9 MB) and found no key. The runtime-log half is still open: `vercel logs` returned no records for the deployment, because the check route prints nothing on success and the Hobby plan keeps runtime logs for one hour. Run it within an hour of opening a few passages in production: `vercel logs --environment production --limit 1000 --json | node scripts/scan-for-key.mjs -`. The scan now exits 2 on empty input. T-8: `npm run review:calibrate` turns the labelled candidates file into the threshold report; labelling waits on the review run (story 13 T-7).
- 2026-12-02: one production log scan found no records again (10 tries). It needs passages opened in production within the hour before the scan.
- Academia answers in lens research now use their own `ACADEMIA_THRESHOLDS` (0.2 and 0.4), so T-8 tunes only the history lenses.

## Decisions

- 2026-12-01: unchecked results are hidden when Jev is unavailable; weak matches are kept, ranked lower.
- 2026-12-01: badge copy "History unavailable" / "History notes could not be checked. Try again later." approved.
- 2026-12-01: Jev gets 5 seconds per group; a timeout counts as unavailable.
- 2026-12-01: results that are clearly unrelated or add nothing beyond the text are still dropped.
