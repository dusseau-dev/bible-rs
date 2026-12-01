# Implementation plan: private study and audit fixes

Status: T1–T6 implemented and locally verified. Integration awaits the final user choice; deployment requires the owner password hash.

Design: `docs/superpowers/specs/2026-11-23-private-study-design.md`.

Workspace: existing `bishkek` Conductor worktree, branch `dusseau-dev/ad-local-dev-install`. Preserve existing uncommitted edits. All tasks run sequentially in the main thread; no delegation or additional worktrees.

## Task contracts

### T1 — Define the shared discovery result contract

- Inputs: current `StudyResult`, provider return values, and accepted UI states from the design.
- Output: typed capability statuses and provider results, with explicit completed/disabled/rate-limited/failed/partial semantics. Optional additive response field for older fixtures/clients; all current producers populate it.
- Depends on: none.
- Writes/resources: `site/src/lib/read/study.ts`, provider-related test fixtures; no live APIs.
- Proof: compile-time agreement across consumers; example tests for status semantics and empty versus unavailable.

### T2 — Correct categories and evidence scope

- Inputs: current study response and source IDs.
- Output: testable display mapping with conservative citation scope, accurate related/context labels, and no scope-based History classification.
- Depends on: none (run after T1 to avoid shared contract conflicts).
- Writes/resources: `ScholarlyFolio.svelte`, a small shared/pure note-list helper if needed, and focused tests. Preserve existing filter-chip design.
- Proof: wind/spirit note remains Academic; a generated claim citing background retains its qualification; mixed citations and guide steps are covered; category counts and citation links remain correct.

### T3 — Propagate discovery status and protect configuration failures

- Inputs: T1 contract, existing Redis limits/cache and search providers.
- Output: structured provider status and graceful local/reviewed fallback, including partial search results. One validated Redis configuration boundary; no module-import crashes from placeholders.
- Depends on: T1.
- Writes/resources: `site/src/lib/server/study/{limits,research,community,academic,youtube}.ts`, any focused configuration helper, `site/src/routes/api/study/+server.ts`, both study UI consumers, and their tests.
- Proof: provider and endpoint tests for missing credentials, malformed Redis URL, Redis outage, upstream 429/500/timeout, completed empty, partial success, cached results, and retained reviewed material. No site-funded provider is newly enabled when required budget controls fail.

### T4 — Add verified owner authentication

- Inputs: approved auth provider choice, owner email, current hook and route configuration.
- Output: password sign-in/logout, salted scrypt hash in server config, opaque Redis sessions, verified owner authorization before loaders/APIs, no public signup, fixed redirects, no-store responses, and fail-closed configuration.
- Depends on: provider/design approval; T3 for final API integration.
- Writes/resources: package/lock files, `site/src/env.ts`, server auth helpers, `hooks.server.ts`, auth routes, types, private route settings, service worker/registration, and auth tests. Do not edit secrets or mutate an external auth project without the needed configuration/authorization.
- Proof: unit tests reject absent, forged, expired, revoked and wrong-email sessions; allow only the password-authenticated owner; direct API access cannot invoke paid providers when denied. Browser integration uses genuine Redis with fixture credentials. Build-output inspection proves protected HTML is not publicly prerendered. Cache retirement and logout tests cover the old shell.

### T5 — Add endpoint and headless browser regression coverage to CI

- Inputs: T2/T3 behavior and T4 auth paths.
- Output: dedicated Playwright test configuration and deterministic tests, npm scripts, and CI site gates for check/test/build/browser checks.
- Depends on: T2, T3, T4 (or an explicit approved scope excluding auth).
- Writes/resources: `site/package*.json`, `site/playwright.config.*`, `site/tests/`, `.github/workflows/ci.yml`, gitignore entries for auth state and artifacts. Use an isolated test server port; serialize build/dev commands sharing generated files. Install pinned browser tooling through the lockfile.
- Proof: CI-equivalent commands locally; desktop/mobile sign-in gate, note categories/scopes, discovery unavailable/empty/partial messages, close/reopen, and API denial. Failure-only screenshots/videos/traces under `.context/`; no personal browser or mail service use.

### T6 — Review, document, and prepare delivery

- Inputs: complete diff and verification receipts from T1–T5.
- Output: corrected setup/privacy docs, environment checklist without values, auth/provider rollback guidance, in-thread review findings/resolutions, and a proposed PR description targeting the owner's fork.
- Depends on: T1–T5.
- Writes/resources: `site/README.md`, website privacy copy, supporting setup docs if necessary. No remote writes until the final integration gate.
- Proof: main-thread correctness/security review; targeted reruns after repairs; final check/test/build/browser results; disclose live auth/provider and native-app gaps. Do not mix pre-existing changes into a commit without identifying their scope.

## Execution workflow and checkpoints

Use `feature-qa-loop` for implementation and QA, including its contract-first, diagnosis/variant analysis, and final verification requirements. Scope CI changes under this explicit user request. Use example regression tests for UI/status cases; evaluate properties only where an independent semantic invariant exists.

Do not report authentication operational until the owner's password hash, Upstash configuration, and sign-in behavior have been verified in the intended deployment. Local fixture tests establish the application boundary; no email delivery is involved.

After implementation and review, present the concrete diff, tests, remaining configuration, and PR draft at the final integration gate. Preserve the active branch and Conductor worktree.

## Verification receipt

- `npm run check`: zero errors and warnings.
- `npm test`: 134 tests in 25 files passed, including auth/session/body limits, endpoint failure, discovery status, and citation/category regressions.
- `node src/lib/objects/check.mjs`: 64 verse references and 66 KJV/BSB quotes passed.
- `npm run build` and `npm run check:private-build`: passed; protected pages/data are dynamic server routes.
- `npm run test:e2e`: six desktop/mobile headless scenarios passed against the production build with disposable Redis and fixture credentials.
- Existing configured Upstash: read-only PING passed. The owner's `AUTH_PASSWORD_HASH` is still absent; no real password was set by the agent.
- Main-thread correctness/security review completed without delegation. Repaired the Upstash limiter's fail-open timeout case, raw AI transport-error disclosure, and the John 3:1/3:16 substring match; each has a failing-then-passing regression test. No independent model review was performed.
- Deterministic examples cover the changed contracts. No property-testing dependency was added; semantic classification uses fixed regression cases rather than an invented oracle.
- Native code was unchanged and native platform checks were not run. No remote CI/deployed sign-in or live paid AI/search calls were exercised. Local Rust 1.88 does not meet this repository's 1.95 requirement.
- Pre-existing study-content/prompt/history-topic edits were preserved. No commits, pushes, deployment, or upstream writes were performed.
