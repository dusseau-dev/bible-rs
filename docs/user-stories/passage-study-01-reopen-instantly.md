# Reopening a study shows what was already found

**Status:** Ready for implementation

**Approved:** by the product owner on 2026-11-30, this version.

## Persona and purpose

- **Persona:** [Studying pastor](../personas/studying-pastor.md)
- **Suitability:** Confirmed by the product owner on 2026-11-30 for the passage-study stories.
- **Context and need:** While preparing a sermon on a phone, the pastor opens History for a verse, closes it to keep reading, and returns to it. Today every return shows "Reading the sources…" again and repeats the whole search.
- **Desired outcome:** Returning to research already done costs no waiting.

## User story

As a studying pastor, I want a study I've already opened to reappear immediately when I return to it, so that I can move between the text and its research without losing my place or my time.

## Acceptance criteria

- **AC-1:** After a study for a passage has loaded once, closing it and reopening it for the same passage shows the same results with no loading state. If the kept result is under 24 hours old, no request is made to `/api/study`. If it is older, the background refresh in [story 2](passage-study-02-shared-results.md) AC-10 runs while the kept results stay on screen, and new cards are added without moving the card being read.
- **AC-2:** Opening a different category (History, Testimonies, Academia, Shorts) for a passage whose study is already loaded switches to that category without a new request.
- **AC-3:** Results stay on the device after the app is closed and reopened, for up to 30 days from when they were fetched.
- **AC-4:** The device keeps the 50 most recently opened passages. Opening a 51st removes the least recently opened one.
- **AC-5:** A study that failed to load (an error, not a partial result) is not kept. Reopening it fetches again.
- **AC-6:** Returning to a kept study restores the category and scroll position the pastor left it at, during the same visit.
- **AC-7:** If device storage is full or unavailable, studies still load and display normally. They are kept only in memory for the visit, and no error is shown.
- **AC-8:** Kept results contain only the study response. They never include notes, highlights, reflections or saved items.

## Designs and interface specification

- **References:** `ScholarlyFolio.svelte` (the study sheet), `SwipeReader.svelte` research shortcuts and verse actions, and its existing in-memory `scrollPositions` map.
- **Entry, layout and content:** No visual change. The study opens in its existing sheet with its existing content.
- **Actions and navigation:** Unchanged. The difference is that a kept study renders on open instead of showing the loading state.
- **States:**
  - Kept study: renders immediately.
  - Not kept: the loading behavior from [story 3](passage-study-03-progressive-results.md), or the current loading state until that ships.
  - Error: the existing alert with Retry, which fetches again.
- **Reuse and changes:** Reuses the existing folio. Adds device storage for study responses, keyed by passage and reading context (see [story 7](passage-study-07-verse-context.md)).

## Gherkin scenarios

```gherkin
Scenario: Returning to History after reading on [AC-1]
  Given the pastor opened History for Leviticus 20:10 and it finished loading
  And the pastor closed the study
  When the pastor opens History for Leviticus 20:10 again
  Then the same cards appear at once
  And "Reading the sources" is not shown

Scenario: Studies survive closing the app [AC-3]
  Given the pastor loaded the study for John 3:16 yesterday
  When the pastor reopens the app and opens Academia for John 3:16
  Then the study appears without loading

Scenario: A failed study is tried again [AC-5]
  Given the study for Psalm 23:1 failed with an error
  When the pastor opens it again
  Then the app fetches the study again
```

## Test plan

**Environment:** Local Playwright suite (desktop, phone, iPhone WebKit) with `/api/study` mocked by `page.route`, which counts requests.

| Test | Criteria | Setup and steps | Expected result | Method |
| --- | --- | --- | --- | --- |
| T-1 | AC-1, AC-2 | Open History for a verse, close it, reopen it, then switch to Academia. | One request in total. Cards visible immediately on reopen. | Automated |
| T-9 | AC-1 | Keep a result dated 25 hours ago, scroll to its third card, then open the study. | Cards shown at once. One background request with `refresh: true`. Third card stays in place when the response arrives. | Automated |
| T-2 | AC-3 | Load a study, open a new page in the same context, open the same study. | No request. | Automated |
| T-3 | AC-3 | Set the stored fetch time to 31 days ago, then open the study. | One request. | Automated |
| T-4 | AC-4 | Open 51 passages with mocked results. | The first passage is gone from storage. The 51st is present. | Unit |
| T-5 | AC-5 | Mock a 503, close, reopen. | Two requests. | Automated |
| T-6 | AC-6 | Scroll History, close, reopen. | Same category and scroll offset. | Automated |
| T-7 | AC-7 | Make storage writes throw. | Study still displays. No error shown. | Unit |
| T-8 | AC-8 | Inspect stored entries after saving notes and reflections. | No note, highlight or reflection content. | Unit |

## Product analytics

- **Success:** Returning to a study no longer means waiting.
- **Assessment:** Owner review on a phone. Server logs from [story 2](passage-study-02-shared-results.md) show fewer `/api/study` requests per study opened.
- **Events, if useful:** None. The app uses Vercel Web Analytics for page views only and sends no custom events.
- **Evidence and targets:** No baseline or target is established.
