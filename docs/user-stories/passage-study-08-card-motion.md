# Research cards scroll with snap and motion

**Status:** Ready for implementation

**Approved:** by the product owner on 2026-11-30, this version.

## Persona and purpose

- **Persona:** [Studying pastor](../personas/studying-pastor.md)
- **Suitability:** Confirmed by the product owner on 2026-11-30 for the passage-study stories.
- **Context and need:** On a phone, the pastor scans many cards to find material for a sermon. The owner described the History card scroll as flat, and asked for motion and a snappier feel.
- **Desired outcome:** Scanning and switching between categories feels quick and gives clear feedback, so finding the right card is easier.

## User story

As a studying pastor on my phone, I want the research cards to move responsively as I scroll and switch categories, so that I can scan quickly and land on what I need.

## Acceptance criteria

- **AC-1:** In the immersive study sheet, a card's top edge settles 12px below the top of the scroll area when scrolling stops near it (proximity snap). Cards taller than the scroll area scroll freely.
- **AC-2:** Cards entering the visible area for the first time fade from opacity 0 and 12px lower to their place over 220ms with `cubic-bezier(0.2, 0, 0, 1)`. Each card animates once per opening.
- **AC-3:** Pressing a card scales it to 0.98 within 100ms and back on release. Buttons inside cards keep their own 0.97 press scale. Under Reduce Motion neither shrinks.
- **AC-4:** Swiping left or right on the card list moves to the next or previous category tab. The new list slides in from the swipe's direction over 240ms with the same curve, and the active tab updates.
- **AC-5:** A horizontal swipe is recognized only when the horizontal distance is more than twice the vertical distance and at least 48px. Vertical scrolling is never interrupted.
- **AC-6:** Each category keeps its own scroll position when switching, as now.
- **AC-7:** With reduced motion turned on, there is no entrance, slide or press scale motion, and snapping stays.
- **AC-8:** Scrolling stays smooth on an iPhone: no visible stutter while flinging through 20 cards.
- **AC-9:** The Shorts feed keeps its existing full-height snap and is not changed by this story.

## Designs and interface specification

- **References:** `StudyCard.svelte`, `ScholarlyFolio.svelte` (`ol.items.cards`, `show()` and `scrollPositions`), the category chips, `ShortsFeed.svelte` (unchanged).
- **Layout:** unchanged card design (`StudyCard`: 14px radius, 16px padding, 12px gap).
- **Motion (approved 2026-11-30):** values in AC-1 to AC-4. Only `opacity`, `translate` and `scale` are animated.
- **States:** first open (entrance), category switch (slide), press, reduced motion.
- **Reuse and changes:** `StudyCard` gains press and entrance styles. The list gains proximity snap and the swipe between categories.

## Gherkin scenarios

```gherkin
Scenario: Scanning History [AC-1, AC-2]
  Given History has 12 cards
  When the pastor flicks down and lets go near a card
  Then the card settles just below the top of the sheet
  And cards appear with a short rise the first time they come into view

Scenario: Moving between categories by swiping [AC-4, AC-5]
  Given the pastor is on History
  When the pastor swipes left across the cards
  Then Testimonies slides in from the right
  And the Testimonies tab becomes active

Scenario: Reduced motion [AC-7]
  Given reduced motion is on
  When the pastor switches categories
  Then the new list appears without sliding
```

## Test plan

**Environment:** Playwright on phone and iPhone WebKit with a mocked 12-card study. A real iPhone for feel and smoothness.

| Test | Criteria | Setup and steps | Expected result | Method |
| --- | --- | --- | --- | --- |
| T-1 | AC-1 | Scroll to 30px past a card's top and stop. | Card top 12px below the scroll area's top. | Automated |
| T-2 | AC-2 | Open the study, read card styles at start and after 300ms. | Opacity 0 then 1. Translate 12px then 0. | Automated |
| T-3 | AC-3 | Press and hold a card. | Scale 0.98. | Automated |
| T-4 | AC-4, AC-5 | Swipe left 100px with 10px vertical drift, then a diagonal 60px by 60px drag. | First switches tab. Second scrolls only. | Automated |
| T-5 | AC-6 | Scroll History, switch away and back. | Same offset. | Automated (existing) |
| T-6 | AC-7 | Emulate reduced motion. | No animation. Snap present. | Automated |
| T-7 | AC-8 | Fling through 20 cards on an iPhone. | Owner sees no stutter. | Manual |
| T-8 | AC-9 | Open Shorts. | Existing feed behavior. | Automated (existing) |

## Product analytics

- **Success:** The pastor finds sermon material faster and the list no longer feels flat.
- **Assessment:** Owner review on a phone.
- **Evidence and targets:** None established.

## Decisions

- 2026-11-30: keep swiping between categories (AC-4), approved by the owner.

- 2026-11-30: motion values in AC-1 to AC-3 approved by the owner.
