# CampusHub Security Audit & Threat Model (Lab 10)

**Scope:** the Express API (`src/`), its dependencies, and the React client's use of it. Audited
on 2026-11-30, starting from commit `5bef779`.
**Method:**
- Automated scans: `npm audit`, and ESLint with `eslint-plugin-security`. Results are in
  [security-scan-results.md](./security-scan-results.md).
- A manual code review of the routes, controllers, services, and validation against the OWASP Top 10 (2021).
- Live probes against a running API (in-memory database, seeded).

Every finding below was reproduced against the running server before it was fixed, and each fix is
covered by a regression test in `src/routes/__tests__/security.routes.test.ts`.

## 1. Threat model

| | |
| --- | --- |
| **Assets** | Reservations (who booked what, when), resource availability, the integrity of the schedule (no double-booking), and service availability. |
| **Actors** | Students (book and cancel their own slots), staff (confirm bookings, act for students), and anonymous internet users. |
| **Entry points** | `GET /resources`, `POST /reservations`, `GET /reservations/user/:userId`, `PATCH /reservations/:id/cancel` and `/confirm`, `GET /health`. All accept untrusted JSON, query, and path input. |
| **Trust boundary** | The HTTP request. Before Lab 10 nothing after it identified the caller: the "student" was whatever `userId` the client sent. |

| STRIDE threat | Before Lab 10 |
| --- | --- |
| **Spoofing:** act as another student | Possible: no authentication |
| **Tampering:** cancel or confirm someone else's booking | Possible: no authorization |
| **Repudiation:** deny having cancelled | Possible: no identity behind requests |
| **Information disclosure:** read another student's schedule | Possible: `GET /reservations/user/alice` was open |
| **Denial of service:** oversized bodies, ReDoS, vulnerable parsers | Partly: body-parser DoS advisory; oversized bodies caused 500s |
| **Elevation of privilege:** a student performing staff-only confirmation | Possible: there were no roles |

## 2. Findings (prioritized)

| ID | Severity | OWASP | Finding | Status |
| --- | --- | --- | --- | --- |
| F1 | **Critical** | A01 Broken Access Control, A07 Auth Failures | No authentication or authorization. Anyone can create, read, cancel, and confirm any user's reservations (IDOR). | **Fixed** |
| F2 | **High** | A06 Vulnerable Components | `mongoose` 9.10.1 (prototype pollution, cast bypass), `body-parser` 2.3.0 (DoS), and `cross-spawn` 7.0.6 (critical; dev only) | **Fixed** |
| F3 | Medium | A05 Misconfiguration, A04 Insecure Design | Oversized or badly encoded request bodies return **500**. There was no explicit body limit (the 100 KB default is far above any real request). | **Fixed** |
| F4 | Low | A05 Misconfiguration | `X-Powered-By: Express` sent on every response | **Fixed** |
| F5 | Low | A03 Injection | NoSQL operator injection: **not exploitable** today, but nothing rejected operator-shaped input centrally | **Hardened** |
| F6 | Medium | A04 Insecure Design | Double-booking race: the overlap check and the insert are two separate steps (known since Lab 7) | **Open:** documented risk |
| F7 | Info | A07 | The new development sign-in issues tokens without a password | **Accepted for development:** off by default |

### F1: Broken access control / IDOR (Critical)

**Evidence** (live probe, before the fix). The caller "mallory" never authenticated, because nothing could authenticate:

```text
POST  /reservations  {"userId":"alice", ...}        → 201  (booked as alice)
GET   /reservations/user/alice                       → 200  (read alice's schedule)
PATCH /reservations/<alice's id>/cancel              → 200  (cancelled alice's booking)
PATCH /reservations/<any id>/confirm                 → 200  (no staff role exists)
```

**Root cause:** the API trusted the `userId` in the body and the path. `src/routes/reservation.routes.ts`
had no middleware between the router and the controllers.

**Remediation:** [`src/middleware/auth.ts`](../src/middleware/auth.ts) and
[`src/services/auth.service.ts`](../src/services/auth.service.ts).
- `requireAuth` requires `Authorization: Bearer <JWT>`. Verification pins **HS256** (so `alg: none`
  and algorithm-confusion tokens are rejected) and checks issuer `campushub`, audience
  `campushub-api`, expiry (1 hour), a non-empty `sub`, and a valid `role`. The secret comes from
  `JWT_SECRET`, which must be at least 32 characters; the server refuses to start otherwise.
- `authorizeReservationOwner` (cancel) looks up the reservation's owner through the service layer
  and returns **403** unless it equals the token's `sub`. Owners never change, so the check before
  the service's atomic status update is race-free.
- `authorizeUserParam` (list) and `authorizeBodyUser` (create) require the path or body `userId` to
  be the caller.
- `requireRole('staff')` guards **confirm**. Staff may also act on any reservation.
- Errors: **401** (`AUTH_REQUIRED` / `INVALID_TOKEN`, with `WWW-Authenticate: Bearer`) and **403**
  (`FORBIDDEN`). Both are documented in `docs/openapi.yaml`.

**Verified:**
- 27 authentication and authorization tests cover missing, malformed, wrong-secret, expired,
  wrong-issuer, wrong-audience, role-less, HS512, `alg: none`, and tampered tokens, plus cross-user
  create, list, and cancel, student confirm, and the staff paths.
- Mutation check: removing any one of the checks (owner, self, role, algorithm pin,
  issuer/audience) makes the suite fail.
- Re-running the probe gives `401` without a token, and `403` for alice's resources with mallory's token.

### F2: Vulnerable dependencies (High)

`npm audit` found 1 critical, 2 high, and 20 moderate advisories. The two highs are in runtime code
on every request (Mongoose for every query, body-parser for every body). `npm audit fix` (no
`--force`) upgraded them within their minor versions:
- mongoose 9.10.1 → 9.13.1
- body-parser 2.3.0 → 2.4.0
- cross-spawn 7.0.6 → 7.1.2

Afterwards, production dependencies have **0** vulnerabilities and the CI gate
(`npm audit --audit-level=high`) passes. 18 moderate advisories remain in Jest's own toolchain;
they are accepted, with the reasons in [security-scan-results.md](./security-scan-results.md).

**Verified:** all 170 Jest tests and 18 E2E tests pass on the upgraded versions. The new
`Security scan` CI job blocks any future high or critical advisory.

### F3: Unhandled body-parser errors → 500 (Medium)

**Evidence:** a 200 KB JSON body returned `500 INTERNAL_SERVER_ERROR`, because `errorHandler` only
recognized JSON syntax errors and turned every other body-parser error into a server error. A 500 is
the wrong answer, and it pollutes error monitoring with client mistakes.

**Remediation:**
- `express.json({ limit: '10kb' })`. Real bodies are about 200 bytes.
- `errorHandler` maps body-parser's error types to `413 PAYLOAD_TOO_LARGE` and
  `415 UNSUPPORTED_MEDIA_TYPE`, and malformed JSON to `400`.
- Unexpected errors still return a generic 500, with details logged server-side and never sent to
  the client (tested since Lab 7).

### F4: Framework fingerprinting (Low)

`app.disable('x-powered-by')`. This is tested.

### F5: NoSQL injection (Low, already mitigated, now hardened)

**Audit of `src/services/reservation.service.ts`:** every query value comes from validated input.
- `resourceId` and reservation `id` must match a 24-hex ObjectId pattern.
- `userId`, `startTime`, and `endTime` must be non-empty strings (dates must be valid ISO 8601).
- `type` and `isAvailable` must be single strings.
- Operator objects are always written in code (`$in`, `$lt`, `$gt`), never taken from input.

**Live probes, all rejected or harmless before any fix:**

| Probe | Result |
| --- | --- |
| `{"userId": {"$ne": null}}` | 400: userId must be a string |
| `{"resourceId": {"$gt": ""}}` | 400 |
| `?type[$ne]=X` | Ignored: Express 5's query parser builds no objects |
| `/reservations/user/{"$ne":null}` | Treated as a literal string, returns `[]` |
| Parameter pollution `?type=ROOM&type=LAB` | 400 |
| Mass assignment `"status": "CONFIRMED"` on create | 400: unknown field |
| `__proto__` in the body | 400 |

**Hardening, defense in depth:** [`src/middleware/sanitize.ts`](../src/middleware/sanitize.ts) runs
before every route.
- It **rejects** (400), rather than silently strips, any body key that starts with `$`, contains
  `.`, or is `__proto__`, `constructor`, or `prototype`, at any depth (depth-limited to 10).
- It also rejects query keys containing `$`, `.`, `[`, or `]`.
- Rejecting means a future endpoint that forgets validation still can't receive operator input, and
  an attack shows up as a clear 400 instead of half-processed data.

**Why not `express-mongo-sanitize`:** tested in isolation, version 2.2.0 makes *every* request
return 500 on Express 5 ("Cannot set property query … which has only a getter").

### F6: Double-booking race (Medium, open)

`hasOverlappingReservation()` checks, then `create()` inserts, so concurrent identical requests can
both succeed. Probing stored 2 to 5 copies out of 5 simultaneous requests (Lab 7). Authentication
narrows who can attempt it, but doesn't fix it. The test
`stores only one of many simultaneous identical bookings` is marked `test.failing` and turns red
when this is fixed.

**Recommended fix** (a design decision, not made here):
- an atomic per-resource lock or version check on the Resource document; or
- MongoDB transactions, which need a replica set in `docker-compose.yml`.

### F7: Development sign-in (Info, accepted)

There is no identity provider yet, so `POST /api/v1/auth/dev-token` issues a token for any user ID
without a password. This lets the client and the E2E tests sign in.
- It exists **only** when `AUTH_DEV_LOGIN=true`; otherwise it returns `404`, the same as an unknown route.
- The server logs a warning at startup when it's enabled.
- **Before any deployment:** replace it with a real login (university SSO / OIDC) that issues the
  same tokens. The authorization middleware needs no changes.

## 3. Controller audit: `src/controllers/reservation.controller.ts`

Prompt used: *"Analyze `src/controllers/reservation.controller.ts` for OWASP Top 10 security
vulnerabilities, specifically checking for unhandled exceptions, parameter pollution, and broken
access controls. Produce a prioritized vulnerability report."*

| Check | Result |
| --- | --- |
| **Broken access control** | F1. The controllers called services with the caller-supplied `userId` and `id` and no ownership check. Fixed in the route chain, so each controller runs only after `requireAuth` and its authorization check. |
| **Unhandled exceptions** | None unhandled. Controllers are plain `async` functions, and Express 5 forwards rejections to `errorHandler`. A forced database failure returns a generic 500 (tested). Body-parser errors used to become 500s (F3, fixed). |
| **Parameter pollution** | Not exploitable. `parseResourceTypeFilter` and `parseIsAvailableFilter` reject arrays (`?type=a&type=b` → 400), and path params are single strings. |
| **Mass assignment** | Not exploitable. `parseCreateReservationRequest` rejects unknown fields, so `status`, `_id`, and similar can't be set by the client. |
| **Injection** | F5: values are type-checked before reaching Mongoose. |

## 4. Changes made

| File | Change |
| --- | --- |
| `src/middleware/auth.ts` | **New:** `requireAuth`, `requireRole`, ownership and self checks |
| `src/middleware/sanitize.ts` | **New:** rejects operator and prototype-pollution keys in the body and query |
| `src/services/auth.service.ts`, `src/config/auth.ts` | **New:** JWT issue and verify (HS256, issuer, audience, expiry), secret validation |
| `src/controllers/auth.controller.ts`, `src/routes/auth.routes.ts` | **New:** `POST /auth/dev-token` (development only) |
| `src/routes/reservation.routes.ts` | Auth and authorization middleware on every reservation route |
| `src/middleware/errorHandler.ts`, `src/utils/errors.ts` | 401 / 403 / 413 / 415 handling |
| `src/app.ts`, `src/server.ts` | 10 KB body limit, sanitizer, no `X-Powered-By`, fail-fast on a weak `JWT_SECRET` |
| `package.json` | `mongoose`, `body-parser`, `cross-spawn` patched; added `jsonwebtoken`, `@types/jsonwebtoken`, `eslint-plugin-security` |
| `eslint.config.mjs` | `eslint-plugin-security` recommended rules |
| `.github/workflows/ci.yml` | New `Security scan` job: `npm audit --audit-level=high` for the API and the client |
| `client/` | Signs in on student switch and sends the token on every request (`useSession`, `StudentPanel`) |
| `e2e/`, `playwright.config.ts` | E2E helpers authenticate. The E2E API gets a random per-run secret. |
| `docs/openapi.yaml` | `bearerAuth` scheme, 401/403/413/415 responses, `/auth/dev-token` |

## 5. Verification

| Check | Result |
| --- | --- |
| `npm test` (Jest + Supertest) | **170 / 170 pass**: 118 existing, still green after the security changes, plus 52 new security tests |
| Coverage | 99.75% statements, 99.4% branches; `src/middleware/` 100% |
| Mutation check | All 10 planted security regressions fail the suite |
| `npm run e2e` (Playwright, 3 browsers) | **18 / 18 pass**, 54 / 54 with `--repeat-each=3` |
| `npm run lint` (incl. `eslint-plugin-security`) | 0 errors, 0 warnings |
| `npm audit --audit-level=high` | Passes; 0 vulnerabilities in production dependencies |
| `redocly lint docs/openapi.yaml` | Valid |

## 6. Residual risks and next steps

1. **F6, double-booking race:** fix with an atomic lock or transaction (see above).
2. **F7, development sign-in:** replace with a real identity provider before any deployment.
3. **No rate limiting:** `/auth/dev-token` and the booking routes can be called without limit. Add a
   per-IP and per-user limiter, which needs a new dependency such as `express-rate-limit`, when the
   API is exposed.
4. **Token storage in the client:** tokens are held in memory only (not `localStorage`), so an XSS
   bug couldn't read stored tokens, but a page reload signs the student in again. With a real IdP,
   prefer `HttpOnly`, `SameSite` cookies.
5. **Security headers:** add a Content-Security-Policy and HSTS (e.g. with `helmet`) where the
   client is served in production. This is a deployment concern; the dev server is local only.
6. **Moderate dev-only advisories** (`glob` and `minimatch` in Jest): re-check when Jest releases a fix.
