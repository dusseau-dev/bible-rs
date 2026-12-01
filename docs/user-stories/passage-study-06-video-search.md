# Video search completes

**Status:** Ready for implementation

**Approved:** by the product owner on 2026-11-30, this version.

## Persona and purpose

- **Persona:** [Studying pastor](../personas/studying-pastor.md)
- **Suitability:** Confirmed by the product owner on 2026-11-30 for the passage-study stories.
- **Context and need:** Short videos on a passage help a pastor see how it is being preached and discussed. Studies currently report "Video search is incomplete. Some results may be missing."
- **Desired outcome:** Shorts reliably lists the videos the searches can find.

## User story

As a studying pastor, I want the Shorts tab to include every video the searches find for my passage, so that I can see how others preach and explain it.

## Acceptance criteria

- **AC-1:** For each partial video result, the server logs which video search failed (YouTube query 1, YouTube query 2, Exa social, or TikTok preview) and why (timeout, quota, HTTP status), without keys or response bodies.
- **AC-2:** The cause of the current partial results is identified from production logs and fixed.
- **AC-3:** When every video search succeeds, the status is `complete` and no videos badge appears.
- **AC-4:** A TikTok preview failing for one item does not make the whole search partial. That item is left out.
- **AC-5:** Across 10 production studies of different passages (listed in the test plan), video status is `complete` in all 10, unless a provider was actually down, which the log from AC-1 shows.
- **AC-6:** When a provider really does fail, the status is `partial` or `failed` and shown per [story 4](passage-study-04-status-badges.md).

## Designs and interface specification

### Interface contract

- **Consuming actor:** `/api/study` through `discoverShorts` (`shorts.ts`) and `youtube.ts`.
- **Output:** `StudyResult.videos` and its `status`. No visual change.
- **Failures:** status rules in AC-3, AC-4 and AC-6.

## Gherkin scenarios

```gherkin
Scenario: All video searches succeed [AC-3]
  Given YouTube and the social search both respond
  When the pastor opens Shorts for Psalm 23:1
  Then videos appear
  And no "Videos: some missing" badge appears

Scenario: One TikTok preview fails [AC-4]
  Given one TikTok link has no preview
  When the study loads
  Then the other videos appear
  And video search is reported complete
```

## Test plan

**Environment:** Vitest with providers mocked. Production logs.

| Test | Criteria | Setup and steps | Expected result | Method |
| --- | --- | --- | --- | --- |
| T-1 | AC-1 | Reject one YouTube query. | Log names the query and reason. No key in the log. | Unit |
| T-2 | AC-2 | Read production logs for partial results after AC-1 ships. | Cause documented in the PR and fixed. | Manual |
| T-3 | AC-3 | All searches resolve. | `complete`. | Unit |
| T-4 | AC-4 | One oEmbed rejects. | Item dropped. `complete`. | Unit |
| T-5 | AC-5 | Study Genesis 1:1, Psalm 23:1, Isaiah 53:5, Jeremiah 29:11, Matthew 5:3, John 3:16, Romans 8:28, Philippians 4:13, Hebrews 11:1, Leviticus 20:10 in production. | 10 of 10 `complete`, or a logged provider outage. | Manual |
| T-6 | AC-6 | Reject both YouTube queries. | `failed`. | Unit |

## Product analytics

- **Success:** "Videos: some missing" becomes rare.
- **Assessment:** The logs from AC-1.
- **Evidence and targets:** No baseline is established. AC-5 is a release check, not an ongoing target.

## Progress

- 2026-11-30: AC-1, AC-3, AC-4 and AC-6 are implemented and unit-tested. Failed searches log `{event:'search-failed', search, reason}` without keys.
- AC-2 diagnosis: with the local keys, both YouTube searches succeed, but the TikTok/Instagram search through Exa is refused with `401 Invalid API key`. When that search fails, the combined status is `partial`. The fix is to make sure production `EXA_API_KEY` holds the rotated key. Production logs will confirm it. AC-5 is still open.

## Dependencies

- AC-2 depends on the diagnosis from AC-1, so this story ships in two steps: logging first, then the fix.
