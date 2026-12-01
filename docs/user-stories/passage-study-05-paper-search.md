# Paper search is on

**Status:** Ready for implementation

**Approved:** by the product owner on 2026-11-30, this version.

## Persona and purpose

- **Persona:** [Studying pastor](../personas/studying-pastor.md)
- **Suitability:** Confirmed by the product owner on 2026-11-30 for the passage-study stories.
- **Context and need:** Academic papers on a passage support sermon preparation, but every study shows "Paper search is not enabled" because the production environment has no `OPENALEX_API_KEY`.
- **Desired outcome:** The Academia tab includes papers for passages that have them.

## User story

As a studying pastor, I want scholarly papers on my sermon passage in Academia, so that I can check my reading of the text against academic work.

## Acceptance criteria

- **AC-1:** `OPENALEX_API_KEY` is set for Production in the Vercel project `marks-private-bible`, and production has been redeployed.
- **AC-2:** Studying John 3:16 in production returns paper search status `complete` and at least one paper in Academia.
- **AC-3:** No study in production shows "Papers off" while the key is set.
- **AC-4:** If OpenAlex fails or times out (7 s), the study still loads and the papers status is `failed`, shown per [story 4](passage-study-04-status-badges.md).
- **AC-5:** The key never appears in responses, logs, the client bundle or test output.
- **AC-6:** `OPENALEX_API_KEY` is listed with the other provider keys in `site/README.md`.

## Designs and interface specification

### Interface contract

- **Owner action:** run `vercel env add OPENALEX_API_KEY production --scope dusseaudevs-projects` from `site/` and paste the key at the prompt.
- **Engineering:** redeploy with the README's prebuilt production steps.
- **Output:** papers in `StudyResult.papers` shown in Academia by the existing components. No visual change.
- **Failures:** existing `passagePapers` behavior: `disabled` without a key or Redis, `failed` on provider error.

## Gherkin scenarios

```gherkin
Scenario: Papers appear in Academia [AC-2]
  Given the OpenAlex key is set in production
  When the pastor opens Academia for John 3:16
  Then at least one paper card appears
  And no "Papers off" badge appears

Scenario: OpenAlex is down [AC-4]
  Given OpenAlex does not respond
  When the pastor opens Academia
  Then the other research still appears
  And a "Papers unavailable" badge appears
```

## Test plan

**Environment:** Production after redeploy. Existing Vitest tests for `academic.ts`.

| Test | Criteria | Setup and steps | Expected result | Method |
| --- | --- | --- | --- | --- |
| T-1 | AC-1 | `vercel env ls production`. | Variable listed for Production. | Manual |
| T-2 | AC-2, AC-3 | Open Academia for John 3:16 on production. | Papers shown. No "Papers off". | Manual |
| T-3 | AC-4 | Mock an OpenAlex timeout. | Status `failed`. Rest of the study returned. | Unit |
| T-4 | AC-5 | Search the build output and logs for the key's value. | No match. | Manual |
| T-5 | AC-6 | Read the README. | Variable documented. | Manual |

## Product analytics

- **Success:** Academia carries papers for most studied passages.
- **Assessment:** The existing papers status in server logs.
- **Evidence and targets:** No baseline or target is established.

## Progress

- 2026-11-30: `OPENALEX_API_KEY` set for Production and checked against OpenAlex (200 with the key, 401 with a fake one). Production redeployed as `marks-private-bible-nzpq2i3hg`. AC-1 is met. AC-2 still needs a signed-in check in production.
