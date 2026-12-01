# Search status shows as small dismissible badges

**Status:** Ready for implementation

**Approved:** by the product owner on 2026-11-30, this version.

## Persona and purpose

- **Persona:** [Studying pastor](../personas/studying-pastor.md)
- **Suitability:** Confirmed by the product owner on 2026-11-30 for the passage-study stories.
- **Context and need:** On a phone, up to three full-width grey notices ("Paper search is not enabled.", "Video search is incomplete…", "No discoveries could be verified…") push the research below the fold. The owner wants them as alerts that can be closed.
- **Desired outcome:** The pastor still knows when research is missing, but it no longer takes over the screen.

## User story

As a studying pastor, I want search problems shown as small alerts I can close, so that the research itself gets the screen while I still know when something is missing.

## Acceptance criteria

- **AC-1:** The full-width `.notice` paragraphs in the study sheet are replaced by badges in a single row above the cards.
- **AC-2:** Each badge shows an icon and a short label from the table below, and a close (×) button with a 44 by 44 px touch target.
- **AC-3:** Tapping a badge's label expands it in place to show its full sentence (today's notice text). Tapping again collapses it.
- **AC-4:** Tapping × removes the badge. It stays hidden, on that device, until that search's status changes (for example from `partial` to `failed`, or to `complete` and later to `partial` again). Then it reappears.
- **AC-5:** The row shows only badges relevant to the active category, using today's filtering in `discoveryNotices`.
- **AC-6:** If the row is wider than the screen, it scrolls sideways. It never wraps to a second line.
- **AC-7:** When there are no badges, the row takes no space.
- **AC-8:** Each badge is announced once with its full sentence when it first appears. The × is labeled "Dismiss: <full sentence>".

| Status | Label | Icon |
| --- | --- | --- |
| `disabled` | "<Kind> off" (for example "Papers off") | `slash-circle` |
| `partial` | "<Kind>: some missing" | `warning` |
| `failed` | "<Kind> unavailable" | `warning` |
| `rate_limited` | "<Kind>: limit reached" | `clock` |
| No verified discoveries | "No verified discoveries" | `info` |
| AI unavailable | "AI notes unavailable" | `info` |

Kinds: Sources, Testimonies, Papers, Videos.

## Designs and interface specification

- **References:** `discovery-status.ts` (statuses and sentences), `.notice` in `ScholarlyFolio.svelte` (removed), `Badge.svelte` (20px pill, `--fill` background, 11px semibold text; inherited for the look), icons from `ui/icons.ts`.
- **Placement:** the top of the sheet's scroll area, under the passage header and above the first card, with 12px below it.
- **Badge:** extends `Badge.svelte` to 28px tall with 12px text, an icon at the start and a × at the end. Expanded, the badge grows to full width and shows the sentence in 13px text.
- **States:** see AC-3 to AC-7.
- **Reuse and changes:** `Badge.svelte` styling is reused. Expand and close behavior is new.

## Gherkin scenarios

```gherkin
Scenario: Missing videos show as a badge [AC-1, AC-2]
  Given video search returned only some results
  When the pastor opens Shorts
  Then a "Videos: some missing" badge appears above the cards
  And no full-width notice appears

Scenario: Reading the full message [AC-3]
  When the pastor taps the "Videos: some missing" label
  Then it reads "Video search is incomplete. Some results may be missing."

Scenario: Closing a badge [AC-4]
  When the pastor taps the badge's close button
  Then the badge disappears
```

## Test plan

**Environment:** Playwright with mocked study results carrying each status. Vitest for label mapping.

| Test | Criteria | Setup and steps | Expected result | Method |
| --- | --- | --- | --- | --- |
| T-1 | AC-1, AC-2 | Mock `papers: disabled`, `videos: partial`, no discoveries. | Three badges with the table's labels. No `.notice`. | Automated |
| T-2 | AC-3 | Tap a label twice. | Sentence shown, then hidden. | Automated |
| T-3 | AC-4 | Tap × on "Videos: some missing". Open another study with videos still `partial`, then one with videos `failed`. | Hidden on the second study. "Videos unavailable" shown on the third. | Automated |
| T-4 | AC-5 | Switch to History. | Only source badges shown. | Automated |
| T-5 | AC-6, AC-7 | 390px viewport with four badges, then with none. | Row scrolls sideways, then takes no height. | Automated |
| T-6 | AC-8 | Inspect accessible names and the live region. | Full sentence announced once. × labeled. | Automated |
| T-7 | AC-2 | Map every status in Vitest. | Labels match the table. | Unit |

## Product analytics

- **Success:** Badges appear rarely once [story 5](passage-study-05-paper-search.md) and [story 6](passage-study-06-video-search.md) ship, and they no longer crowd the research.
- **Assessment:** Server logs already record each search's status. Owner review.
- **Evidence and targets:** No baseline or target is established.

## Decisions

- 2026-11-30: a closed badge stays hidden until that search's status changes (owner chose option A).

- 2026-11-30: badge labels and icons in the table approved by the owner.
