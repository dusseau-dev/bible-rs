# Academia finds in-depth studies beyond paper titles

**Status:** Ready for implementation

**Approved:** by the product owner on 2026-12-01, this version, including the recommendations under Decisions.

## Persona and purpose

- **Persona:** [Studying pastor](../personas/studying-pastor.md)
- **Suitability:** Confirmed by the product owner on 2026-12-01 for stories 9 to 13. The persona's gap, comfort with academic sources, remains noted.
- **Context and need:** Paper search finds only OpenAlex works whose title names the book and chapter. Many strong studies of a passage do not put the reference in the title, and theologians' articles in open journals and seminary repositories are not searched at all. The owner described the goal as [Consensus](https://consensus.app/) for the Bible ([category goals](study-category-goals.md)).
- **Desired outcome:** Academia gathers the in-depth studies that exist on and around the passage, from more than paper titles.

## User story

As a studying pastor, I want Academia to find studies of my passage wherever they are published openly, so that I can draw on theologians and scholars I would not find by searching titles.

## Acceptance criteria

- **AC-1:** OpenAlex is searched across titles and abstracts for the passage reference and its key terms, not only by title.
- **AC-2:** Semantic Scholar is searched as a second scholarly index, using `SEMANTIC_SCHOLAR_API_KEY`. Without the key, this source reports `disabled` and the others still run.
- **AC-3:** A web search through Exa covers this allow-list, with the same https and host checks used today (`researchHostAllowed`): `biblicalstudies.org.uk`, `etsjets.org`, `tyndalebulletin.org`, `digitalcommons.andrews.edu`, plus the scholarly domains already in `research.ts`.
- **AC-4:** Results from all sources are merged and de-duplicated by DOI, then by normalized title.
- **AC-5:** Every candidate goes through [story 11](passage-study-11-academia-depth.md)'s Jev checks. Only checked results are shown.
- **AC-6:** Academia shows at most 8 papers and articles (today 6), ordered per story 11.
- **AC-7:** Each source has its own time limit. A source that fails or times out does not hold up the others. Paper status is `partial` if at least one source failed and another succeeded, `failed` if all failed, per [story 4](passage-study-04-status-badges.md).
- **AC-8:** Each card links to the open landing page or PDF. Results without an open https link are not shown.
- **AC-9:** Each source failure is logged as `{event:'search-failed', search:'papers-<source>', reason}` with no key.
- **AC-10:** Results are cached with the study ([story 2](passage-study-02-shared-results.md)), so the wider search runs once per passage per cache period.

## Designs and interface specification

### Interface contract

- **Consuming actor:** `passagePapers` in `academic.ts`, widened to call each source in parallel.
- **Output:** `StudyResult.papers`, using the existing `StudyPaper` shape. Exa results use `type: 'Article'` and the site name as venue.
- **Failure:** AC-7, AC-9.

### Visual changes

None beyond the cap in AC-6. Paper cards are unchanged.

## Gherkin scenarios

```gherkin
Scenario: A study without the reference in its title is found [AC-1, AC-5]
  Given a journal article about Eve's shame in Eden whose abstract cites Genesis 3:7
  When the pastor opens Academia for Genesis 3:7
  Then the article appears

Scenario: One source is down [AC-7]
  Given Semantic Scholar does not respond
  When the pastor opens Academia
  Then papers from the other sources appear
  And a "Papers: some missing" badge appears
```

## Test plan

**Environment:** Vitest with each source mocked. Production for T-5.

| Test | Criteria | Setup and steps | Expected result | Method |
| --- | --- | --- | --- | --- |
| T-1 | AC-1 | Inspect the OpenAlex request. | Searches titles and abstracts. | Unit |
| T-2 | AC-2, AC-3, AC-8 | Mock each source, including a non-allowed host and an http link. | Allowed https results kept; others dropped. | Unit |
| T-3 | AC-4, AC-6 | Same DOI from two sources; 12 candidates. | One copy; at most 8 shown. | Unit |
| T-4 | AC-7, AC-9 | One source rejects; then all reject. | `partial`, then `failed`. One log per failure. | Unit |
| T-5 | AC-1 to AC-6 | Study the 10 passages from story 6 in production. | Owner reviews Academia for each; findings recorded here. | Manual |
| T-6 | AC-10 | Two studies of the same passage. | Sources called once. | Unit |

## Product analytics

- **Success:** Academia carries more in-depth studies per passage than title search found.
- **Assessment:** Logs of candidates found and kept per source per study. Owner review of 10 passages.
- **Evidence and targets:** No baseline or target is established.

## Dependencies

- [Story 11](passage-study-11-academia-depth.md) (Jev checks) must ship first, since wider search without checks would add noise.

- Owner requests a free Semantic Scholar API key and adds it to Vercel as `SEMANTIC_SCHOLAR_API_KEY`. On 2026-12-01 the keyless API returned `429`, so it is not usable without one.

## Decisions

- 2026-12-01: Semantic Scholar is the second index, with a key.
- 2026-12-01: allow-list in AC-3 approved. All four sites were checked on 2026-12-01: `digitalcommons.andrews.edu` answered 200; the other three exist but block scripted requests (403), which does not affect Exa's index.
- 2026-12-01: at most 8 results.
