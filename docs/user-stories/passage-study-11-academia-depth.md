# Academia papers are in-depth studies of the passage

**Status:** Ready for implementation

**Approved:** by the product owner on 2026-12-01, this version.

## Persona and purpose

- **Persona:** [Studying pastor](../personas/studying-pastor.md)
- **Suitability:** Confirmed by the product owner on 2026-12-01 for stories 9 to 13. The persona's gap, comfort with academic sources, remains noted.
- **Context and need:** A paper appears in Academia if its OpenAlex title names the book and chapter and it is an open-access article, preprint, dissertation, report or book chapter (`papersFromWorks` in `academic.ts`). Nothing checks whether it studies the passage or how deep it goes. The owner wants Academia to hold in-depth studies on and around the passage ([category goals](study-category-goals.md)).
- **Desired outcome:** Papers in Academia are serious studies of the passage or its setting, deepest and closest first.

## User story

As a studying pastor, I want Academia to show scholarly studies that really examine my passage, deepest first, so that I can test my reading against serious work instead of papers that only cite the chapter.

## Acceptance criteria

- **AC-1:** Paper search asks OpenAlex for each work's abstract as well as its title, and Jev sees both.
- **AC-2:** Jev answers two questions per paper: whether it studies this passage or its immediate setting (yes/no), and its depth on three levels: passing mention; focused article or chapter; sustained study (for example a peer-reviewed article or dissertation on the passage).
- **AC-3:** Papers Jev judges not about the passage or its setting are not shown. Papers about it but rated "passing mention" are shown after deeper ones (owner decision: weak matches are kept, ranked lower).
- **AC-4:** Papers are ordered by whether they study the passage, then depth, then today's order (direct before chapter context).
- **AC-5:** The paper card's meta line shows the type and venue it shows today. No depth rating is shown to the reader.
- **AC-6:** The hand-reviewed paper (`reviewedPapers`) is not dropped by Jev but is ranked by it.
- **AC-7:** If Jev is unavailable or takes longer than 5 seconds, no unchecked discovered papers are shown (owner decision). The hand-reviewed paper still appears. Paper status is `failed` and the "Papers unavailable" badge shows per [story 4](passage-study-04-status-badges.md).
- **AC-8:** A Jev failure is not cached as complete. Jev runs before papers are cached, so once per passage per cache period.
- **AC-9:** Each Jev failure is logged as `{event:'search-failed', search:'jev-papers', reason}` with no key or response body.
- **AC-10:** A paper with no abstract is still checked on its title, venue and type.

## Designs and interface specification

### Interface contract

- **Consuming actor:** `passagePapers` in `academic.ts`, after `papersFromWorks` and before `mergePapers` and caching.
- **Input to Jev, per paper:** passage reference and text, title, abstract (rebuilt from OpenAlex's `abstract_inverted_index`), venue, type, year.
- **Output:** `StudyResult.papers` filtered and ordered per AC-3, AC-4 and AC-6. No new client fields.
- **Failure:** AC-7 to AC-9.

### Visual changes

None. Paper cards in Academia are unchanged.

## Gherkin scenarios

```gherkin
Scenario: A sustained study ranks first [AC-2, AC-4]
  Given a dissertation on Genesis 3:7 and an article that cites Genesis 3 once
  When the pastor opens Academia for Genesis 3:7
  Then the dissertation appears first

Scenario: A paper not about the passage is left out [AC-3]
  Given an article titled "Genesis 3 and modern marketing" that is about advertising
  When the pastor opens Academia
  Then that article does not appear

Scenario: Jev is down [AC-7]
  Given Jev does not respond
  When the pastor opens Academia for Genesis 3:7
  Then only the reviewed paper appears
  And a "Papers unavailable" badge appears
```

## Test plan

**Environment:** Vitest with OpenAlex and Jev mocked. Production for T-6.

| Test | Criteria | Setup and steps | Expected result | Method |
| --- | --- | --- | --- | --- |
| T-1 | AC-1, AC-10 | Mock OpenAlex works with and without `abstract_inverted_index`. | Abstract rebuilt in reading order; missing abstract sent as empty. | Unit |
| T-2 | AC-2, AC-3, AC-4 | Mock three papers: off-topic, passing, sustained. | Off-topic dropped. Sustained before passing. | Unit |
| T-3 | AC-5 | Render a kept paper. | Meta line unchanged. | Unit |
| T-4 | AC-6, AC-7, AC-8 | Jev times out. | Reviewed paper only. Status `failed`. Not cached. | Unit |
| T-5 | AC-9 | Jev 401. | One log line with reason, no key. | Unit |
| T-6 | AC-2, AC-3 | Label 20 real papers from production studies. Run Jev. | Thresholds and agreement recorded here before release. | Manual |

## Product analytics

- **Success:** The papers the pastor opens are studies of the passage.
- **Assessment:** Logs of how many papers Jev keeps and drops per study. Owner review of 10 passages.
- **Evidence and targets:** No baseline or target is established.

## Dependencies

- The Jev client and key from [story 9](passage-study-09-history-lenses.md).
- [Story 12](passage-study-12-academia-search.md) sends its wider search results through these checks.
