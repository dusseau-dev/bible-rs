# Private passage study and reliable evidence presentation

Status: implemented and locally verified with the approved email/password + Redis design. Owner password setup and deployment verification remain operational steps.

## Intent and scope

Mark wants the three audit fixes (History/source scope, search availability, endpoint and CI coverage) and says only `mark@dusseauand.com` should be able to use the app. This proposal treats that restriction as applying to this fork's web application and APIs. Native apps are out of scope.

The current web application has no authentication. `hooks.server.ts` only changes page appearance. The root layout prerenders the site, and the service worker caches reader pages for offline use. A client-side email check or login screen would not secure either the API or prerendered pages.

## 1. History and source provenance

- Keep the existing filter chips and one list; no accordions or new category buckets.
- A study note's `related` scope does not establish that it is historical. Treat unclassified study notes as Academic. Keep explicit historical records and evidence-supported generated history claims in History. Use history-topic labels only after classification, not as proof of historicity.
- Retain the most qualified scope of the cited evidence on generated claims and guide steps. With mixed direct/context/related citations, show the conservative qualification instead of implying exact-verse support.
- Render “Chapter context” for contextual evidence and “Related background” for related evidence. Do not describe every thematically related forum post or web link as “Earlier in the book.”
- A contextualize guide step can contain literary interpretation, so its step name alone must not place it in History.
- Preserve source links and category counts. Test John 3:8's wind/spirit note in the John 3:16 result and a generated historical claim citing only a related source.

## 2. Search availability contract

Extend the shared study response with a status for each discovery capability: additional sources, testimonials, papers, and videos. Status distinguishes completed, disabled, rate-limited, failed, and partial searches. Completed with zero results is the only state described as “No matches found.” Cached successful results count as completed; reviewed links remain visible independently.

Provider functions return results and status instead of swallowing every failure into an empty array. Preserve partial successes (for example, one of the two video searches fails). Do not expose raw provider responses, API keys, or internal URLs in UI messages.

Validate Redis configuration through one server-side boundary so placeholder configuration cannot crash module imports. Optional discovery remains disabled/unavailable if its limiter cannot be established. Preserve local evidence access without enabling unmetered provider requests. Existing AI policy must not be weakened by introducing this fallback; an unusable configured limiter must not permit site-funded AI calls.

The panel shows concise capability-specific notices, even when reviewed items are present: search unavailable, search limit reached, or search temporarily failed. Academic items can still exist when paper discovery is unavailable.

## 3. Single-owner sign-in — approved choice

Use email and password for exactly `mark@dusseauand.com`, with sessions in the existing Upstash Redis. No signup or email-delivery service. A hidden local terminal prompt creates a randomly salted scrypt hash (N=131072, r=8, p=1) in server configuration; no plaintext password is stored or requested in chat.

- The owner sets the password locally; there are no account-creation or password-reset endpoints. Reset uses the same terminal command and deployment configuration update.
- Require both the correct password and the exact normalized owner email. Apply Redis-backed per-address and global login limits before scrypt. Bound request bodies and concurrent password derivations.
- Create random 256-bit session tokens. Store only their SHA-256 lookup keys in Redis with owner identity, absolute expiry, and a password-hash fingerprint; expire after 12 hours. Password rotation invalidates prior sessions. Cookies are HttpOnly, SameSite=Strict, Secure in production.
- Verify the Redis session on every protected server request. Unknown, expired, revoked, or non-owner sessions are denied before data loaders or paid providers execute.
- Missing auth configuration fails closed. There is no production development bypass.
- Unauthenticated page requests redirect to sign-in; API/data requests return 401. Missing configuration or Redis failure returns 503. Login has a fixed `/read` destination, with no user-controlled redirect.
- Login and sign-out forms require a matching Origin. Logout revokes the Redis session before clearing the cookie. Protected responses override browser and CDN caching with private/no-store.
- Keep only sign-in/login, essential static assets, and privacy/support information publicly accessible. Protect reader, study and NLT APIs, and translation/reader endpoints. Inspect generated Vercel routes to ensure protected content is not exported as unauthenticated static HTML.
- Remove prerendering for protected routes. Disable reader-page offline caching in the private application, unregister the old worker, and clear its Cache Storage entries. Existing device-local notes and imports are preserved. Authentication is not encryption or remote deletion of data already saved on a trusted device.
- Update privacy and setup documentation to explain authentication and existing AI/search requests. No changes to upstream deployment or domains.

**User-visible tradeoff:** opening the private web reader requires online authentication; offline page access after sign-out is intentionally removed.

Alternatives considered: managed passwordless email needs another auth and delivery service; Google sign-in needs a compatible identity. The user explicitly selected password + Redis using existing infrastructure.

## 4. Verification and delivery

- Unit/endpoint tests cover classification, scope, malformed input, cross-origin requests, missing/malformed/unreachable Redis, provider failure, genuine empty results, and partial/cache/reviewed fallback behavior.
- Auth tests cover owner access, non-owner denial, forged/expired sessions, unauthenticated API requests, missing config, safe redirects, logout, and attempts to bypass protection through direct deep links or cached pages.
- CI runs Node 22 dependency installation, type checking, unit tests, production build, and headless Playwright desktop/mobile tests with isolated contexts and failure-only artifacts.
- Browser integration tests use the real auth code and disposable local Redis behind an HTTPS REST bridge with fixture credentials. Only Upstash's proprietary Lua lock hint is removed by the bridge. The harness never enters the deployment build. Live Upstash/deployment configuration still needs verification before shipping.
- Reuse this Conductor worktree, work sequentially in the main thread, preserve existing dirty changes, and show a reviewed diff and PR draft before publishing. No deployment, real sign-in email, external account provisioning, or upstream PR is part of this design-approval step.

## Acceptance

1. Language notes do not enter History merely because they are related; contextual citations remain visibly qualified.
2. Disabled, failed, limited, partial, and completed-empty discovery are distinguishable without losing local/reviewed material.
3. Endpoint failures and the browser flows run in CI alongside the production build.
4. Only a verified owner session can use the private web app or paid APIs; static routes and offline caches cannot bypass the gate.

## References

- OWASP password storage: https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html
- Existing audit: `.context/audit-bishkek-7f42/report.md`
