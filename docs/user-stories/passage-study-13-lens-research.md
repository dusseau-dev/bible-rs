# Each lens researches its own questions

**Status:** Ready for implementation

**Approved:** by the product owner on 2026-12-01, this version, including the recommendations under Decisions.

## Persona and purpose

- **Persona:** [Studying pastor](../personas/studying-pastor.md)
- **Suitability:** Confirmed by the product owner on 2026-12-01 for stories 9 to 13.
- **Context and need:** Today one AI step reads the gathered sources and picks up to five discoveries (`selectDiscoveries` in `discoveries.ts`). It is not asked to look at the passage through each lens, so a passage can get three Culture notes and no Economics, Geography or Society insight even when one exists. The owner wants each lens to pursue its own goal ([category goals](study-category-goals.md)) and suggested Stanford's STORM approach: a writer with one perspective asks questions, and an expert answers from search with citations.
- **Desired outcome:** For each lens where the passage has something to say, the pastor gets well-sourced insight that goes beyond the text.

## User story

As a studying pastor, I want each history lens and Academia to ask its own questions about my passage and answer them from sources, so that I can see the setting, economics, power, society, culture and technology behind the text, not only what one general pass happened to notice.

## Acceptance criteria

- **AC-1:** For a passage not already stored, each of the six history lenses and Academia writes up to 3 questions about the passage, guided by its goal in [the category goals](study-category-goals.md) and the passage with its chapter context ([story 7](passage-study-07-verse-context.md)).
- **AC-2:** Jev screens each question: "Would answering this tell the reader something about this passage, in this lens, that the text itself does not say?" Questions that fail are not researched.
- **AC-3:** Each kept question is searched in the existing sources (foundation sites, OpenAlex, local study notes and commentary), and an answer is written that cites the excerpts it uses.
- **AC-4:** After the first answers, each lens may ask 1 follow-up question, which goes through AC-2 and AC-3.
- **AC-5:** Each answer is checked twice before it is shown: by today's evidence review (`reviewUnits`), which confirms its quotes occur in the cited excerpts, and by Jev, which checks that the answer serves its lens and goes beyond the text ([story 9](passage-study-09-history-lenses.md)). Whether the excerpts support the answer is the evidence review's judgment alone (owner, 2026-12-02).
- **AC-6:** Answers that pass become cards in their category, labelled with their lens, ranked per story 9. Each lens shows at most 3 cards.
- **AC-7:** A lens with nothing that passes shows no cards. This is expected, for example Technology and infrastructure "if any". No badge appears for an empty lens.
- **AC-8:** Lenses run in parallel. Each lens's cards appear as soon as that lens finishes ([story 3](passage-study-03-progressive-results.md)), within the study's existing overall time limit.
- **AC-9:** The research runs once per passage and is stored with the shared study ([story 2](passage-study-02-shared-results.md)). Reopening shows the stored cards without running it again.
- **AC-10:** If Jev is unavailable, no unchecked answers are shown (owner decision), per story 9's badge and retry rules.
- **AC-11:** If a lens fails (AI or search error), the other lenses still appear, and the failure is logged as `{event:'search-failed', search:'lens-<lens>', reason}`.
- **AC-12:** The research for a new passage makes at most 35 AI calls and finishes within 150 seconds, enforced by the existing AI budget (`model-budget`). Lenses still running at 150 seconds are dropped for that study and logged per AC-11.

## Designs and interface specification

### Interface contract

- **Consuming actor:** `/api/study` in open mode, in place of the single `selectDiscoveries` call for history and academic discoveries.
- **Flow per lens:** goal and passage, then questions, then Jev screen, then search, then cited answer, then evidence review and Jev check, then cards. One follow-up round.
- **Output:** discoveries in the existing `Discovery` shape (`site/src/lib/read/discoveries.ts`) with `category` `history` or `academic` and the story 9 `lens`. Lessons on a discovery keep working as today.
- **Failure:** AC-10, AC-11.

### Visual changes

None beyond story 9's lens labels. Cards and placeholders are unchanged.

## Gherkin scenarios

```gherkin
Scenario: An economics insight a general pass missed [AC-1, AC-3, AC-6]
  Given the passage is Ruth 2:2
  When the pastor opens History
  Then a card labelled "Economics" explains gleaning rights and who received the surplus
  And it cites its source

Scenario: A lens with nothing to add [AC-7]
  Given Technology and infrastructure finds no supported insight for Psalm 23:1
  When the pastor opens History
  Then no Technology card appears
  And no badge appears for it

Scenario: One lens fails [AC-11]
  Given the Politics and power search fails
  When the study loads
  Then the other lenses' cards still appear
```

## Test plan

**Environment:** Vitest with AI, search and Jev mocked. Production for T-7.

| Test | Criteria | Setup and steps | Expected result | Method |
| --- | --- | --- | --- | --- |
| T-1 | AC-1, AC-2 | Mock 3 questions per lens; Jev rejects one. | 2 questions researched for that lens. | Unit |
| T-2 | AC-3, AC-5 | Mock an answer the evidence review rejects; another that misses its lens per Jev. Check that Jev is not asked about support. | Both dropped. | Unit |
| T-3 | AC-4 | Mock a follow-up. | One extra round only. | Unit |
| T-4 | AC-6, AC-7 | Mock 5 passing answers for one lens, none for another. | 3 cards, then none, no badge. | Unit |
| T-5 | AC-8, AC-9 | Stream a study; reopen it. | Lens cards arrive separately. Reopen makes no AI calls. | Unit |
| T-6 | AC-10, AC-11, AC-12 | Jev down; one lens rejects; count AI calls. | No unchecked cards; other lenses shown; calls within budget. | Unit |
| T-7 | AC-1 to AC-7 | Study Ruth 2:2, Luke 2:1, Nehemiah 3:1, Genesis 3:7 and the 10 passages in story 6 in production. | Owner reviews depth and lens fit against the current single-pass output; findings recorded here. | Manual |

## Product analytics

- **Success:** Studies cover more lenses with sourced insight beyond the text.
- **Assessment:** Logs of cards kept per lens per study, and time to finish per lens. Owner comparison on the passages in T-7.
- **Evidence and targets:** No baseline or target is established.

## Dependencies

- [Story 9](passage-study-09-history-lenses.md): lens goals in one place and the Jev client.
- [Stories 2](passage-study-02-shared-results.md) and [3](passage-study-03-progressive-results.md): shared storage and streaming, so the extra research runs once and shows progressively.

## Progress

- 2026-12-01: built in `lens-research.ts`. One AI call plans up to 3 questions for each of the 7 perspectives; Jev screens them; each lens searches foundation sites through Exa (Academia also OpenAlex abstracts), answers with citations, takes one follow-up turn while more than 25 seconds remain, then goes through `reviewUnits` and a Jev check (support, lens fit, beyond the text). Lenses run in parallel and stream as each finishes. The general discovery pass now writes only Related and Reflection. Shared studies use a new key version, so earlier studies are researched again.
- AI calls: at most 1 + 3 per lens = 22 for lens research (cap 35), plus the existing general pass and testimonial review. The shared AI budget was raised from 60 to 450 calls a day and from 6 to 40 a minute, to keep about the same number of new passages per day.
- Tests: T-1 to T-6 are automated (Vitest) and pass. T-7, the owner's production review, is open.
- 2026-12-02: T-7 is a local run (`npm run review:lenses`) with Jev through production. The first run stopped at once: the local CheaperInference and Exa keys in `.env.development.local` return 401. It needs current keys there. Later on 2026-12-02 the CheaperInference key was replaced and works (a completion call returns 200). Exa still answers `INVALID_API_KEY`, and T-7 cannot run without it, because every answer must cite search results.
- 2026-12-02, later: with a working Exa key the first run produced no lens cards. Two causes, found by logging each step:
  - **Card length.** `parseDiscoveries` dropped every card outside 80–120 words, and the AI writes 114–281. The owner chose to accept 60–200 words (`CARD_WORDS` in `discovery-schema.ts`); prompts still ask for 80–120. This also affects the single-pass study cards in production, which were losing most cards the same way, so it needs a production deploy.
  - **Exa 429s.** A lens study fires about 21 searches at once. Exa searches now share 3 slots (`EXA_CONCURRENCY` in `research-packet.ts`).
  - A smaller cause, not fixed: the model sometimes cites a site name or an earlier round's ID instead of a packet document ID, and those cards are dropped.
- 2026-12-02, after those fixes: still no lens cards. Tracing Ruth 2:2 showed `reviewUnits` rejecting almost every card (the single-pass batch 12 of 12; lens batches 1–9 of 9), and lens cards that reached Jev scoring 0.26–0.46 on `supported` against 0.5. Changes:
  - **Quote matching** (no change to the bar): a reviewer quote now matches regardless of case, quote-mark style, wrapping quotation marks, or an ellipsis, as long as every piece appears in the excerpt in order. A real quote from a foundation document the unit does not cite is ignored rather than failing the unit.
  - **Unquoted citations** (owner, 2026-12-02): a citation the reviewer could not quote is dropped from the unit, and the unit passes if at least one cited source is quoted. Every citation shown still has a real quote behind it.
  - **Inference** (owner, 2026-12-02): the reviewer judges a `basis: inference` unit, such as the "how this changes the reading" payoff, by whether its factual premises are in the cited documents and the conclusion follows, not by whether a document states it. Both card prompts now ask for the payoff to be marked as inference (`PAYOFF_BASIS` in `discovery-schema.ts`). Factual claims still need a quote.
  - Jev's `supported` question and its 0.5 bar are unchanged.
- 2026-12-02, re-run after those changes: the single pass produced 17 cards across the 7 passages (none before), but lens research produced 1 (Genesis 1:1, Technology and infrastructure). Nearly every lens ended with "The operation was aborted due to timeout". Timed trace of Ruth 2:2:
  - Every CheaperInference call carries about 11–26 seconds of overhead, even for an 11-token reply. It is the same across gpt-5.4-mini, gpt-5-mini, gpt-5.4-nano, gpt-4.1-mini, claude-haiku-5.5 and deepseek, and with streaming, without JSON mode, with `reasoning_effort` low or none, and on the priority tier. The `-fast` tier (2.6× the price) did no better in a full run.
  - A lens makes three AI calls in sequence: planning (19–26 s), answering (17–33 s) and the evidence review (over 21 s). Reviews start at 38–54 s and are cut off by the 60-second `LENS_LIMITS.totalMs`. Exa (about 0.3 s per search) and Jev (about 0.2 s) are not the bottleneck, and `collectResearch` takes only a few seconds, so planning earlier would save little.
  - Decision (owner, 2026-12-02): more time. The lens budget is 150 seconds (was 60), a follow-up turn starts only when 60 seconds remain (was 25), so its answer and the review still fit, and a whole study run gets 165 seconds (`STUDY_RUN_MS`) inside a 180-second function limit (was 90). Tests pin these against a provider call time of 30 seconds.
  - Result on Ruth 2:2: no timeouts; all 7 lenses finish. Still 0 cards, now because the evidence review rejects them. Of 55 units: 40 the reviewer judged unsupported, 15 failed because a quote the reviewer gave is not in the document. 6 of those quotes were in the document word for word, but Exa's markdown put `> ` at line starts; excerpts are now plain text (`research-packet.ts`). Most of the rest are lines of Ruth 2 that the reviewer attributed to a commentary: the reviewer is not given the passage text, so it quotes the Bible from memory.
  - Cause found: the passage's scripture documents were last in each lens packet, so the 48,000-character bound dropped them once the searches filled it; neither the writer nor the reviewer saw the verses. They are now kept first in every lens packet (`lens-research.ts`, test "keeps the passage's scripture text"). Re-run on Ruth 2:2: 34 of 68 units pass the review (was 0 of 55), and 5 cards pass it whole. Jev then drops all 5 on `supported` (0.21–0.43 against 0.5), although the reviewer matched every quote. Sending Jev 6,000 characters per excerpt instead of 3,000 did not raise the scores (0.30, 0.08), so the gap is the question, not the evidence. Jev's `supported` question and threshold are rule 3, which awaits the owner.
- 2026-12-02, rule 3 (owner): Jev's `supported` question and its 0.5 bar are removed. Jev now checks only lens fit and beyond-the-text; support is judged by the evidence review, which quotes each cited excerpt claim by claim. Jev no longer receives the excerpts.
- 2026-12-02, local run after rules 1–3 (`npm run review:lenses`, 486 s, report in `reviews/2026-12-02-lens-research-review.md`): 27 lens cards across 14 passages, up from 0 in the previous run, with 0 failures. 11 of 14 passages got cards; Romans 8:28, Hebrews 11:1 and Leviticus 20:10 got none. The single pass produced 9 history and academia cards on the same packets. Geography and environment was the most common lens (8 cards) and Academia the least common (1). The owner's production review (T-7) is still open.

## Decisions

- 2026-12-01: research follows STORM; a live Co-STORM roundtable is not planned.
- 2026-12-01: at most 35 AI calls and 60 seconds per new passage.
- 2026-12-02: 150 seconds per new passage instead of 60, because each CheaperInference call takes 11–33 seconds whatever the model or tier. No change to the AI call cap.
- 2026-12-01: Academia is the seventh perspective, alongside papers from stories 11 and 12.
- 2026-12-02: rule 3, Jev's `supported` check is dropped; the evidence review alone judges whether an answer is supported, because Jev scored reviewer-verified cards 0.21–0.43 whatever the excerpt length.
