# Research the question I asked

**Status:** Draft

## Persona and purpose

The [studying pastor](../personas/studying-pastor.md) prepares sermons on a phone. The product owner confirmed this persona for question-driven research on 2026-12-04. A passage can raise several distinct questions. The pastor needs evidence for the question they are pursuing and a way to check it at the source.

## User story

As a studying pastor, I want **Research this question** to find fresh sources for my question about a passage, so I can follow a specific line of inquiry while preparing a sermon.

## Acceptance criteria

- **AC-1.** The action uses the exact question on the current answer turn, including a typed follow-up. The selected passage, words, and recent exchange help resolve references such as “that custom.” The quick answer stays visible.
- **AC-2.** Each deliberate research request searches History, Academia, Testimonies, and Shorts with the passage and question in scope. Distinct questions about the same passage steer searches and relevance checks differently. Repeating or retrying makes fresh provider calls. Prepared **Go deeper** uses its existing cache.
- **AC-3.** History uses the relevant lenses. Academia includes scholarly sources and attributed theological commentary. Testimonies are first-person accounts, and Shorts meet the existing short-video rules. A mention of the verse alone is insufficient. A category can return zero matches.
- **AC-4.** Substantive claims cite supporting excerpts. The answer attributes interpretations and states what remains uncertain. Testimonies and Shorts are supplementary links. The card identifies a local-evidence-only answer as limited. If evidence supports no answer, the card says so and retains any checked source groups.

## Design and interface

Use **Research this question** on the current answer card in the swipe reader, following [the reader design](../../DESIGN.md). Use the existing answer format and source disclosures. The [progressive results story](passage-study-question-research-progress.md) specifies the category rows, loading, failure, and recovery states.

`POST /api/study` takes the existing `mode: 'ask'`, `research: true`, passage, style, and bounded question context. A question remains limited to 500 characters. The result uses the existing study response and distinguishes empty searches from limited or failed ones. Search providers receive passage and topic terms. Keep the raw question and conversation context out of shared storage and logs.

## Gherkin

```gherkin
Scenario: Two questions about one verse lead to different research
  Given the pastor is reading Ruth 2:2
  When they research who could glean and then why Ruth asks permission
  Then each answer addresses its own question
  And the source groups show material relevant to that question
```

## Test plan

| Test | Criteria | Expected result |
| --- | --- | --- |
| Mock two questions on one passage and an ambiguous follow-up | AC-1, AC-2 | The passage stays fixed, queries follow the current turn, and prior context resolves the follow-up. |
| Repeat a question and open Go deeper | AC-2 | The repeat makes fresh calls. Go deeper uses the normal prepared study path. |
| Return generic verse mentions, unrelated papers, videos, and accounts, and an unavailable reviewer | AC-3 | Irrelevant and unchecked items stay hidden. Failed checks produce an incomplete state. |
| Return unsupported assertions, fabricated quotes, and local evidence only | AC-4 | Only evidence-backed claims appear with valid citations. Limited and no-answer states remain readable. |

## Product analytics

Review paired questions on the same passage with the product owner on a phone. Success means both the answer and its sources follow the question in a way that helps sermon preparation. Aggregate search outcomes show where coverage is thin. No baseline is established.
