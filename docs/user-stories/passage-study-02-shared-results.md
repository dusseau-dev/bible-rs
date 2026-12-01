# Study results are shared across readers and devices for 30 days

**Status:** Ready for implementation

**Approved:** by the product owner on 2026-11-30, this version.

## Persona and purpose

- **Persona:** [Studying pastor](../personas/studying-pastor.md)
- **Suitability:** Confirmed by the product owner on 2026-11-30 for the passage-study stories.
- **Context and need:** Sermon texts are often studied more than once, on different devices and by different readers. Today the server repeats the AI discovery step for every request, so the slowest part of the study is paid again each time.
- **Desired outcome:** Once anyone has studied a passage, it is ready for the next reader in about a second.

## User story

As a studying pastor, I want research someone has already run on my sermon passage to be ready when I open it, so that I can spend my preparation time reading rather than waiting.

## Acceptance criteria

- **AC-1:** When `/api/study` completes an open-mode study for a passage, the server stores the response for 30 days, keyed by book, chapter, first verse, last verse and reading context ([story 7](passage-study-07-verse-context.md)).
- **AC-2:** A later open-mode request for the same key, from any signed-in reader or device, returns the stored response without running any search or AI step.
- **AC-3:** A stored response is returned within 1.5 seconds of the request reaching the server, measured in production server logs.
- **AC-4:** Only complete results are stored for 30 days. A result with any search status other than `complete` or `disabled`, or with an error, is stored for at most 1 hour so a temporary outage clears itself.
- **AC-5:** Stored responses contain only passage research. They never include a reader's question, notes, keys, IP address or any identifier of the reader.
- **AC-6:** If the shared store is unavailable, the study runs normally and the reader sees no error caused by the store.
- **AC-7:** Two requests for the same uncached passage arriving at the same time run the searches once. The second request waits for, then returns, the first one's result.
- **AC-8:** A shared result does not count against the reader's daily study limit (`allowStudy`), and it does not use the reader's AI, video, paper or discovery allowances.
- **AC-9:** Ask mode (questions typed by the reader) is never shared.
- **AC-10:** When a reader opens a study whose stored result is more than 24 hours old, the stored result is shown at once, and the study is rerun in the background. The new result replaces the stored one and restarts its 30 days.
- **AC-11:** At most one background refresh runs per passage per 24 hours, across all readers. Other readers opening it during that refresh get the stored result without starting another.
- **AC-12:** If a background refresh fails or returns a partial result, the existing complete result is kept and the reader sees no change and no error.
- **AC-13:** There is no manual refresh control.

## Designs and interface specification

### Interface contract

- **Consuming actor:** the study sheet, through `POST /api/study`.
- **Input:** the existing request body (`passage`, `mode: 'open'`, `style`), plus an optional `refresh: true` the client sends for a background refresh (AC-10).
- **Output:** the same `StudyResult` shape, plus `cachedAt` (ISO time). The client uses it for [story 1](passage-study-01-reopen-instantly.md)'s 30-day limit and to decide when a background refresh is due.
- **Refresh:** a `refresh: true` request reruns the study only if the stored result is more than 24 hours old and no refresh for that passage is already running (AC-11). Otherwise it returns the stored result.
- **State:** an entry is created on the first complete study and expires 30 days later (1 hour for partial results). Lessons (`/api/study/lesson`) keep their existing per-owner storage.
- **Permissions:** unchanged. The route still requires a signed-in reader and passes the origin check.
- **Failures:** a store read or write failure falls through to a normal study (AC-6).

No visual change.

## Gherkin scenarios

```gherkin
Scenario: A second reader gets the stored study [AC-2, AC-3]
  Given a reader completed a study of Romans 8:28 today
  When the pastor opens History for Romans 8:28 on a different phone
  Then the cards appear within about a second
  And no search provider is called

Scenario: A partial result is not kept for long [AC-4]
  Given video search was incomplete when Mark 6:14 was first studied
  When a reader opens Mark 6:14 two hours later
  Then the searches run again

Scenario: The store is down [AC-6]
  Given the shared store cannot be reached
  When the pastor opens a study
  Then the study loads by running its searches
```

## Test plan

**Environment:** Vitest route tests with Redis and providers mocked. Production check through Vercel runtime logs after deploy.

| Test | Criteria | Setup and steps | Expected result | Method |
| --- | --- | --- | --- | --- |
| T-1 | AC-1, AC-2 | Call the route twice for one passage. | Providers called once. Second response equals the first. | Unit |
| T-2 | AC-1 | Inspect the stored entry. | 30-day expiry. Key includes passage and context. | Unit |
| T-3 | AC-4 | Return a `partial` video status. | 1-hour expiry. | Unit |
| T-4 | AC-5, AC-9 | Store after an open study, then call ask mode. | Entry contains no reader data. Ask mode never reads or writes it. | Unit |
| T-5 | AC-6 | Make Redis throw. | Study returns normally. | Unit |
| T-6 | AC-7 | Start two requests together. | Providers called once. Both receive the result. | Unit |
| T-7 | AC-8 | Serve a stored response. | No limiter is called. | Unit |
| T-9 | AC-10 | Store a result dated 25 hours ago, then open the study. | Stored cards shown at once. One background request. Stored entry replaced with a new 30-day expiry. | Automated + unit |
| T-10 | AC-11 | Send two `refresh: true` requests together for a 25-hour-old entry. | Providers called once. | Unit |
| T-11 | AC-12 | Make the background refresh return `partial`. | Stored complete result unchanged. No error shown. | Unit + automated |
| T-12 | AC-10 | Open a result stored 2 hours ago. | No background request. | Automated |
| T-8 | AC-3 | Open one passage twice in production. | Second request's logged duration under 1.5 s. | Manual |

## Product analytics

- **Success:** Most study opens are served from the shared store.
- **Assessment:** Add one server log line per open-mode study with `cache: hit|miss|stale` and `durationMs`. No passage text or reader data.
- **Evidence and targets:** No baseline or target is established.

## Decisions

- 2026-11-30: no manual refresh link. Refresh is automatic: on open, a stored result older than 24 hours is shown and refreshed in the background (owner approved).
- 2026-11-30: the 1.5-second target in AC-3 approved by the owner.
