# Passage study: user stories

Persona: [Studying pastor](../personas/studying-pastor.md): sermon preparation on a phone. Confirmed by the product owner on 2026-11-30.

All 8 stories were approved by the owner on 2026-11-30 and are **Ready for implementation**.

| # | Story | Depends on |
| --- | --- | --- |
| 1 | [Reopening a study is instant](passage-study-01-reopen-instantly.md) | None |
| 2 | [Study results are shared for 30 days](passage-study-02-shared-results.md) | None |
| 3 | [Results appear progressively](passage-study-03-progressive-results.md) | Works best after 2 |
| 4 | [Search status as dismissible badges](passage-study-04-status-badges.md) | None |
| 5 | [Paper search is on](passage-study-05-paper-search.md) | Owner adds `OPENALEX_API_KEY` in Vercel |
| 6 | [Video search completes](passage-study-06-video-search.md) | Diagnosis of the current partial results |
| 7 | [Verse study includes the chapter so far](passage-study-07-verse-context.md) | Changes the cache key used by 2 |
| 8 | [Research cards scroll with snap and motion](passage-study-08-card-motion.md) | None |

## Research quality (approved 2026-12-01)

Stories 9 to 13 check each category's results against what the category is for, using Jev (TypeSafe), and research each history lens from its own questions. Goals: [Study category goals](study-category-goals.md). Persona confirmed for this set by the owner on 2026-12-01. All five were approved by the owner on 2026-12-01, including the recommended answers to their open decisions, and are **Ready for implementation**. Prerequisites: `TYPESAFE_API_KEY` (stories 9 to 13) and `SEMANTIC_SCHOLAR_API_KEY` (story 12) in Vercel.

| # | Story | Depends on |
| --- | --- | --- |
| 9 | [History notes are filed under the lens they actually serve](passage-study-09-history-lenses.md) | Owner adds `TYPESAFE_API_KEY` in Vercel |
| 10 | [Shorts speak to the selected text](passage-study-10-relevant-shorts.md) | 9 |
| 11 | [Academia papers are in-depth studies of the passage](passage-study-11-academia-depth.md) | 9 |
| 12 | [Academia finds in-depth studies beyond paper titles](passage-study-12-academia-search.md) | 11 |
| 13 | [Each lens researches its own questions](passage-study-13-lens-research.md) | 9, 2, 3 |

Decisions recorded on 2026-12-01:

- When Jev is unavailable, unchecked results are hidden and the category's badge says so. The study is not stored as complete, so the next open checks again.
- Weakly relevant results are kept, ranked lower.
- Academia gets both a checking story (11) and a wider-search story (12).
- Research follows the STORM approach: each lens is a perspective that asks and answers its own questions (13). A live Co-STORM roundtable is not planned.
- Testimonials are out of scope. They already have an AI judge (`reviewTestimonials`).

Current behavior these stories change, traced from the code on 2026-12-01:

- History lens labels come from keyword counts in `historyTopicLabel` (`site/src/lib/read/history-topics.ts`).
- Shorts pass if the title or caption names the book and chapter (`passageScope`, `youtube.ts`; `shortsFromHits`, `shorts.ts`).
- Papers pass if the OpenAlex title names the book and chapter (`papersFromWorks`, `academic.ts`).
- One AI step selects up to five discoveries for all categories (`selectDiscoveries`, `discoveries.ts`).

## Decisions recorded on 2026-11-30

- Shared study results are kept for 30 days.
- A verse study takes in the chapter from verse 1 up to the studied verse, limited to the 30 verses before it.
- Paper search uses the owner's OpenAlex key, now set in Vercel production.
- A closed status badge stays hidden until that search's status changes.
- No manual "Refresh sources" link. On open, a stored result older than 24 hours is shown at once and refreshed in the background.
- Placeholder cards, badge labels, card motion values and the 1.5-second target are approved.
- Swiping sideways between categories is in.

## Current behavior these stories change

Traced from the code on 2026-11-30:

- `ScholarlyFolio.svelte` fetches `/api/study` with `cache: 'no-store'` every time a passage opens. Nothing is kept on the device, so closing and reopening fetches again.
- `/api/study` returns `cache-control: no-store`. Only testimonies, shorts and papers are cached per passage in Redis. Discoveries are recomputed on every request.
- The route runs its searches in parallel (7 to 12 second timeouts each), then an AI selection step with a 50 second timeout, under a 75 second overall limit. The page shows only "Reading the sources…" until all of it finishes.
- Search problems render as full-width grey notices (`discovery-status.ts`, `.notice` in `ScholarlyFolio.svelte`).
- Paper search reports "is not enabled" because `OPENALEX_API_KEY` is not set in production.
- The study's context is the paragraph around the verse (`localEvidence` in `evidence.ts`), not the chapter up to the verse.
