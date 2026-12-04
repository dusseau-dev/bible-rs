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

## Question-driven research

| Story | Status | Depends on |
| --- | --- | --- |
| [Research the question I asked](passage-study-question-research.md) | Draft | Swipe reader answer card |
| [Read checked question research as it becomes ready](passage-study-question-research-progress.md) | Draft | Research the question I asked |
