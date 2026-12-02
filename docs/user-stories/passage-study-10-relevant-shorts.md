# Shorts speak to the selected text

**Status:** Ready for implementation

**Approved:** by the product owner on 2026-12-01, this version.

## Persona and purpose

- **Persona:** [Studying pastor](../personas/studying-pastor.md)
- **Suitability:** Confirmed by the product owner on 2026-12-01 for stories 9 to 13.
- **Context and need:** A short appears in Shorts if its title or caption names the book and chapter (`passageScope` in `youtube.ts`, `shortsFromHits` in `shorts.ts`). An advert, a rant or a clip about a different verse passes as long as it says "John 3". The owner's goal for Shorts is videos that speak to the selected text ([category goals](study-category-goals.md)).
- **Desired outcome:** The videos in Shorts are about the passage the pastor is preparing, best first.

## User story

As a studying pastor, I want Shorts to show videos that actually speak to my passage, best first, so that I can see how others preach and explain it without wading through clips that only mention it.

## Acceptance criteria

- **AC-1:** Every short found by YouTube or the TikTok/Instagram search is rated by Jev against the selected passage on four levels: unrelated; mentions the passage only; about the chapter or its story; explains or applies the selected verses.
- **AC-2:** Shorts rated unrelated are not shown. Shorts rated "mentions only" are shown after all higher-rated shorts (owner decision: weak matches are kept, ranked lower).
- **AC-3:** Shorts are ordered by Jev's rating, then by today's order (direct before chapter context, reviewed before discovered).
- **AC-4:** Hand-reviewed shorts (`reviewed: true`) are not dropped by Jev but are ranked by it.
- **AC-5:** If Jev is unavailable or takes longer than 5 seconds, no unchecked discovered shorts are shown (owner decision). Hand-reviewed shorts still appear. Video status is `failed` and the "Videos unavailable" badge shows per [story 4](passage-study-04-status-badges.md).
- **AC-6:** A Jev failure is not cached as a complete video result. The next open checks again.
- **AC-7:** Jev runs before shorts are cached, so it runs once per passage per cache period.
- **AC-8:** Each Jev failure is logged as `{event:'search-failed', search:'jev-videos', reason}` with no key or response body.
- **AC-9:** A TikTok short removed by oEmbed ([story 6](passage-study-06-video-search.md)) is not sent to Jev.

## Designs and interface specification

### Interface contract

- **Consuming actor:** `discoverShorts` (`shorts.ts`) and the YouTube discovery in `youtube.ts`, before `mergeVideos` and caching.
- **Input to Jev, per short:** passage reference and text, the short's title, caption or description, channel and platform.
- **Question:** one four-level rating (AC-1). All shorts for a passage go in one request.
- **Output:** `StudyResult.videos` filtered and ordered per AC-2 to AC-4. No new fields on the client.
- **Failure:** AC-5, AC-6, AC-8.

### Visual changes

None. The Shorts feed (`ShortsFeed.svelte`, `ShortsShelf.svelte`) shows the filtered list. The empty state stays "No videos matched this passage."

## Gherkin scenarios

```gherkin
Scenario: A clip that only mentions the chapter ranks below one that explains the verse [AC-2, AC-3]
  Given one short explains Psalm 23:1 and another is a music video titled "Psalm 23"
  When the pastor opens Shorts for Psalm 23:1
  Then the explanation appears first
  And the music video appears after it

Scenario: An unrelated clip is left out [AC-2]
  Given a short's caption says "John 3" but it is an advert
  When the pastor opens Shorts for John 3:16
  Then the advert does not appear

Scenario: Jev is down [AC-5]
  Given Jev does not respond
  When the pastor opens Shorts
  Then only hand-reviewed shorts appear
  And a "Videos unavailable" badge appears
```

## Test plan

**Environment:** Vitest with Jev and providers mocked. Production for T-6.

| Test | Criteria | Setup and steps | Expected result | Method |
| --- | --- | --- | --- | --- |
| T-1 | AC-1, AC-2, AC-3 | Mock four shorts, one at each level. | Unrelated dropped. Order: explains, chapter, mentions. | Unit |
| T-2 | AC-4 | Mock a reviewed short rated unrelated. | Shown, ranked last. | Unit |
| T-3 | AC-5, AC-6 | Jev times out. | Only reviewed shorts. Status `failed`. Not cached. | Unit |
| T-4 | AC-7 | Two studies of the same passage. | One Jev request. | Unit |
| T-5 | AC-8, AC-9 | One oEmbed failure, then a Jev 401. | Removed TikTok not sent. One log line with reason, no key. | Unit |
| T-6 | AC-1, AC-2 | Label 20 real shorts from the 10 passages in story 6. Run Jev. | Thresholds and agreement recorded here before release. | Manual |

## Product analytics

- **Success:** The first shorts the pastor sees are about the passage.
- **Assessment:** Logs of how many shorts Jev drops and ranks low per study. Owner review of the 10 passages in story 6.
- **Evidence and targets:** No baseline or target is established.

## Dependencies

- The Jev client and key from [story 9](passage-study-09-history-lenses.md).
