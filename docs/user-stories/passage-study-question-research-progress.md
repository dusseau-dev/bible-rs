# Read checked question research as it becomes ready

**Status:** Draft

## Persona and purpose

The [studying pastor](../personas/studying-pastor.md) prepares sermons on a phone. The product owner confirmed this persona for question-driven research on 2026-12-04. The pastor already finds waiting for every search to finish disruptive and wants to read and inspect what is ready.

## User story

As a studying pastor, I want checked results to appear while other searches are still running, so I can use the time to read and inspect sources.

## Acceptance criteria

- **AC-1.** The answer card shows **Research for your question**, the question, and History, Academia, Testimonies, and Shorts in that order. Each starts at **Searching…** and updates independently. A completed search with no matches says **No relevant results**. Failed or limited searches indicate they could not finish. Partial searches retain checked links and show that coverage is incomplete.
- **AC-2.** The answer appears after evidence review. A checked History or Academia excerpt can start synthesis while other groups are pending. If neither provides usable evidence, attempt a limited answer once both settle or reach the evidence collection deadline. Later groups do not rewrite the answer.
- **AC-3.** Results preserve the reader’s scroll position and keyboard focus. The card announces progress and completion through its status region. Its loading indicator respects reduced motion.
- **AC-4.** **Stop** cancels pending work and preserves what is visible. Closing the card cancels pending work. **Try again** replaces the research for that turn with a fresh run. Updates from a stopped run cannot appear in the retry. A total failure preserves the quick answer and offers **Try again**.

## Design and interface

Reuse the answer card's disclosure rows and controls. Each row shows up to five checked links. The existing study stream sends `progress` snapshots with pending groups, followed by `done` or `error`. Non-streaming clients receive the same final result as JSON. Keep the 165-second research deadline and reserve the existing answer timeout for synthesis and review.

## Gherkin

```gherkin
Scenario: The shortest search does not set the pace
  Given checked History sources are ready and Shorts is still searching
  When the cited answer passes review
  Then the pastor can read the answer and open its sources
  And the Shorts row still says it is searching
  When the Shorts search fails
  Then the answer and checked History remain visible
  And the Shorts row reports that its search could not finish
```

## Test plan

| Test | Criteria | Expected result |
| --- | --- | --- |
| Mock out-of-order provider responses and one failure | AC-1, AC-2 | Groups and the checked answer arrive independently, with accurate pending and terminal states. |
| Compare streamed and non-streamed responses, then exhaust a budget or deadline | AC-1, AC-2, AC-4 | Both formats retain valid work. The stream has one terminal event. |
| Use isolated headless mobile Playwright with delayed responses | AC-2, AC-3 | Current text stays in place and the focused disclosure stays focused. Inspect status announcements and reduced motion. |
| Stop, retry, and close with research in flight | AC-4 | Checked results stay visible on stop. The retry makes a fresh request and ignores older updates. Closing cancels the request. |

## Product analytics

Review time to the first checked result and terminal outcomes using aggregate logs. Success means the pastor can begin reading useful, checked material before the last search finishes. No latency target is established.

## Dependency

[Research the question I asked](passage-study-question-research.md).
