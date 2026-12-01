# A verse study takes in the chapter up to that verse

**Status:** Ready for implementation

**Approved:** by the product owner on 2026-11-30, this version.

## Persona and purpose

- **Persona:** [Studying pastor](../personas/studying-pastor.md)
- **Suitability:** Confirmed by the product owner on 2026-11-30 for the passage-study stories.
- **Context and need:** In verse mode, the pastor studies one verse at a time. A sermon text is read in the flow of its chapter, but today's study sees only the paragraph around the verse.
- **Desired outcome:** Research on a verse reflects what the chapter has said up to that point.

## User story

As a studying pastor, I want a verse's research to take in the chapter leading up to it, so that what I preach on the verse fits its place in the passage.

## Acceptance criteria

- **AC-1:** For a study of verses *F* to *L* in a chapter, the study's context is verses max(1, *F* − 30) to *L* of that chapter.
- **AC-2:** For verse 1, the context is verse 1 alone. For verse 40, it is verses 10 to 40.
- **AC-3:** The context does not include verses after *L*.
- **AC-4:** Context text is taken from the World English Bible (public domain), as now.
- **AC-5:** The cache key in [stories 1](passage-study-01-reopen-instantly.md) and [2](passage-study-02-shared-results.md) includes a context version, so results computed with the old paragraph context are not reused.
- **AC-6:** The Related Scripture card that shows the context displays the same verses with their numbers.
- **AC-7:** The request body from the client does not change. The server derives the context from the passage.

## Designs and interface specification

### Interface contract

- **Consuming actor:** `/api/study` through `localEvidence` (`evidence.ts`).
- **Input:** the existing `passage`.
- **Output:** `contextText` and the `bible:web` source excerpt cover AC-1's range.
- **Boundaries:** chapters shorter than 31 verses use the whole chapter up to *L*.

Visual change: only the verses shown in the context card (AC-6).

## Gherkin scenarios

```gherkin
Scenario: Studying a verse late in a chapter [AC-1, AC-2]
  When the pastor studies Psalm 119:176
  Then the study's context is Psalm 119:146 to 176

Scenario: Studying an opening verse [AC-2]
  When the pastor studies Genesis 1:1
  Then the study's context is Genesis 1:1
```

## Test plan

**Environment:** Vitest against the bundled WEB text.

| Test | Criteria | Setup and steps | Expected result | Method |
| --- | --- | --- | --- | --- |
| T-1 | AC-1, AC-3 | Leviticus 20:10. | Context is 20:1 to 20:10. | Unit |
| T-2 | AC-2 | Genesis 1:1 and Psalm 119:176. | 1:1 only. 119:146 to 176. | Unit |
| T-3 | AC-1 | John 3:16 to 17. | 3:1 to 3:17. | Unit |
| T-4 | AC-5 | Compare cache keys before and after. | Keys differ by context version. | Unit |
| T-5 | AC-6 | Open the study, read the context card. | Same verses, numbered. | Automated |
| T-6 | AC-7 | Inspect the request body. | Unchanged. | Automated |

## Product analytics

- **Success:** History and discoveries reflect a verse's place in its chapter.
- **Assessment:** Owner review of studies late in long chapters.
- **Evidence and targets:** None established.

## Progress

- 2026-11-30: AC-1 to AC-5 and AC-7 implemented and unit-tested. The shared-study context version is now `chapter-so-far-1`.
- AC-6 does not apply as written: the study sheet has no card that displays the context. The context feeds the research, and the `bible:web` source excerpt matches it (unit-tested). Adding a visible context card would be a new decision for the owner.

## Boundaries

- The swipe reader's Chapter mode has no research actions today. Adding them is out of scope.
