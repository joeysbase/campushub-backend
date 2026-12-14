# CampusHub

[![CI](https://github.com/joeysbase/campushub-backend/actions/workflows/ci.yml/badge.svg)](https://github.com/joeysbase/campushub-backend/actions/workflows/ci.yml)

CampusHub lets students find campus resources (study rooms, equipment, and labs) and book time slots
without double-booking anyone. It is a full-stack TypeScript application: a React client, an
Express API, and MongoDB. It was built over a semester with an AI coding agent (Claude Code),
steered by [`CLAUDE.md`](./CLAUDE.md) and verified by automated tests at every layer.

| | |
| --- | --- |
| **Live app** | **https://campushub-9b61.onrender.com** _(free tier: the first request after 15 idle minutes takes ~30–60 s to wake the server)_ |
| **API health check** | https://campushub-9b61.onrender.com/api/v1/health |
| **Screencast (5 min)** | https://drive.google.com/file/d/1cfax96LGqG10DFBGbZqMhmv_GHqohtM8/view?usp=sharing |
| **API contract** | [`docs/openapi.yaml`](./docs/openapi.yaml) (OpenAPI 3.0) |
| **Release** | [`v1.0.0`](https://github.com/joeysbase/campushub-backend/releases/tag/v1.0.0) |

> **Demo sign-in:** there is no identity provider yet. The **Student ID** box in the header signs
> you in as that student through a development-only login (`AUTH_DEV_LOGIN=true`), with no
> password. Anyone with the link can act as any student on the demo data. Never enable this for
> real users; see [Security](#security).

---

## Contents

- [What it does](#what-it-does)
- [Architecture](#architecture)
- [Run it locally](#run-it-locally)
- [Environment variables](#environment-variables)
- [Scripts](#scripts)
- [Testing](#testing)
- [CI/CD](#cicd)
- [Deployment (Render + MongoDB Atlas)](#deployment-render--mongodb-atlas)
- [Security](#security)
- [Project layout](#project-layout)
- [How this was built](#how-this-was-built)

## What it does

- **Browse resources**, filtered by type (Rooms, Equipment, Labs). Unavailable resources can't be booked.
- **Book a time slot.** Times are validated in the browser and on the server. An overlapping
  booking is refused with *"This resource is already reserved for the selected time window."*
  (`409 DOUBLE_BOOKING`). Back-to-back bookings are allowed: slots are half-open `[start, end)`.
- **My Bookings** lists a student's active reservations. **Cancel** frees the slot immediately.
- **Staff** can confirm bookings and act for any student. Students can only see and change their own.

## Architecture

```mermaid
flowchart LR
    Browser["Browser<br/>React + Vite client"]

    subgraph Render["Render web service (one Docker container)"]
        Static["Static client<br/>client/dist"]
        subgraph API["Express API /api/v1"]
            MW["middleware<br/>security headers · sanitize · auth (JWT)"]
            Routes["routes"] --> Controllers["controllers<br/>validate input, set status"]
            Controllers --> Services["services<br/>business rules"]
            Services --> Models["models<br/>Mongoose schemas"]
            MW --> Routes
            Err["errorHandler<br/>AppError → 400/401/403/404/409"]
        end
    end

    Atlas[("MongoDB Atlas")]
    Shared["shared/contract.ts<br/>API types used by client and server"]

    Browser -- "GET / (app shell, assets)" --> Static
    Browser -- "JSON + Bearer token" --> MW
    Models --> Atlas
    Controllers -. "next(err)" .-> Err
    Shared -.- Browser
    Shared -.- Controllers
```

- **Strict layers in `src/`:** routes → controllers → services → models. Controllers never touch
  the database, and services know nothing about HTTP; they throw typed `AppError`s, which
  `middleware/errorHandler.ts` maps to status codes. The rules are in [`CLAUDE.md`](./CLAUDE.md#2-backend-architecture-src).
- **One contract:** request and response types are declared once in [`shared/contract.ts`](./shared/contract.ts)
  and imported by both the API and the client (`@shared/contract`). [`docs/openapi.yaml`](./docs/openapi.yaml) is the source of truth.
- **The client** talks to the API only through the typed [`client/src/api/campushubApi.ts`](./client/src/api/campushubApi.ts),
  using hooks (`useApiQuery`, `useApiMutation`). No component calls `fetch` or axios itself.
- **Production** is a single container: Express serves the built client and the API on one origin
  (no CORS), behind a strict Content-Security-Policy.

## Run it locally

Prerequisites: **Node.js 24**, **npm**, and **Docker** (for MongoDB, or the whole stack).

```bash
git clone https://github.com/joeysbase/campushub-backend.git
cd campushub-backend
cp .env-example .env
# Set JWT_SECRET in .env to a random value (at least 32 characters):
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

### Option A: Docker (the production image, one command)

```bash
docker compose up --build
```

Open **http://localhost:8080**. Compose starts MongoDB and the app container (the same image
Render runs). It seeds the four demo resources on first start.

### Option B: Node (development, with hot reload)

```bash
docker compose up -d mongodb      # MongoDB only, on localhost:27017
npm install
npm run seed                      # reset the database: 4 resources, no reservations
npm run dev                       # API on http://localhost:3000

# in a second terminal
cd client
npm install
npm run dev                       # client on http://localhost:5173 (proxies /api to :3000)
```

Open **http://localhost:5173**. Quick API check: `curl http://localhost:3000/api/v1/health`.

## Environment variables

The server reads `.env` in development (Node's built-in loader). Real environment variables
always win, and in production they are the only source. **Never commit `.env`**; it is gitignored
and excluded from the Docker image.

| Variable | Required | Default | Purpose |
| --- | --- | --- | --- |
| `MONGODB_URI` | **yes** | — | MongoDB connection string. Local: `mongodb://127.0.0.1:27017/campushub`; production: the Atlas `mongodb+srv://…` URI. |
| `JWT_SECRET` | **yes** | — | HMAC secret for signing access tokens (HS256). At least 32 characters, or the server refuses to start. Render generates it. |
| `AUTH_DEV_LOGIN` | no | off | `true` enables `POST /api/v1/auth/dev-token` (sign in as any user, no password). The client needs it until a real login exists. **Demo and development only.** |
| `PORT` | no | `3000` | HTTP port. Render sets it automatically. |
| `NODE_ENV` | no | `development` | `production` (set in the image) also turns on HSTS. |
| `CLIENT_DIST_DIR` | no | — | Serve the built client from this directory (set in the image to `/app/client/dist`). |
| `SEED_IF_EMPTY` | no | off | `true` inserts the demo resources at startup if there are none. Never deletes anything. |
| `API_PROXY_TARGET` | no | `http://localhost:3000` | Client dev server only: where Vite proxies `/api`. |
| `E2E_BASE_URL` | no | — | Run the Playwright suite against a running deployment instead of local servers. |

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | API with ts-node (reads `.env`) |
| `npm run build` / `npm start` | Compile to `dist/`, then run the compiled server |
| `npm test` | **All suites:** Jest unit and integration tests, then Playwright E2E in 3 browsers |
| `npm run test:unit` | Jest + Supertest only (in-memory MongoDB, no Docker needed) |
| `npm run test:coverage` | Jest with coverage; fails below 80% statements or branches for services and controllers |
| `npm run e2e` | Playwright only: starts its own API (in-memory DB) and client, then runs chromium, firefox, and webkit |
| `npm run lint` | ESLint (typescript-eslint + eslint-plugin-security) |
| `npm run seed` | Reset the database in `.env` to the demo data |
| `cd client && npm run lint` / `npm run build` | oxlint / production client build |

The first `npm test` downloads a MongoDB binary for the in-memory database, and
`npx playwright install` downloads the browsers.

## Testing

| Suite | Where | What |
| --- | --- | --- |
| Unit | `src/services/__tests__/` | Overlap rule at ±1 ms, status transitions, concurrency, and a seeded fuzz test against a reference overlap model |
| Integration | `src/routes/__tests__/` | Every endpoint and status code via Supertest, plus auth, IDOR, sanitization, and production serving |
| E2E (BDD) | `e2e/scenarios/reservation.feature` → `e2e/reservation.spec.ts` | 6 Gherkin scenarios × chromium, firefox, and webkit, using only accessibility locators |

Current results: **180 Jest tests** (99.8% statement and 98.9% branch coverage) and **18 E2E tests**,
all passing. One known bug is recorded rather than hidden: concurrent identical bookings can both
succeed. Its test is marked `test.failing`, so it turns red when the bug is fixed.

## CI/CD

GitHub Actions ([`.github/workflows/ci.yml`](./.github/workflows/ci.yml)) runs on every push to
`main` and every pull request:

| Job | Checks |
| --- | --- |
| **Lint & test** | `npm ci`, ESLint, Jest |
| **E2E (Playwright)** | The BDD suite in three browsers |
| **Docker image** | Builds the production image, starts it with MongoDB, smoke-tests the API and client |
| **Security scan** | `npm audit --audit-level=high` for the API and the client |
| **Auto-heal** | Only when Jest fails: Claude Code diagnoses the failure and opens a fix PR for **human review** (never auto-merged) |

**Deployment:** Render watches `main` and redeploys the Docker image on every push. It
health-checks `/api/v1/health` before switching traffic.

## Deployment (Render + MongoDB Atlas)

1. **MongoDB Atlas:** create a free **M0** cluster and a database user. Under *Network Access*,
   allow `0.0.0.0/0`, because Render's free tier has no fixed outbound IPs. Copy the connection
   string and add the database name: `mongodb+srv://USER:PASS@CLUSTER/campushub?retryWrites=true&w=majority`.
2. **Render:** *New → Blueprint* → select this repository. [`render.yaml`](./render.yaml) defines
   the service. Paste the Atlas URI as `MONGODB_URI`. Render generates `JWT_SECRET`.
3. The first deploy builds the image, seeds the demo resources, and goes live at
   `https://<service>.onrender.com`. Later pushes to `main` redeploy automatically.

## Security

A full audit is in [`docs/security-audit.md`](./docs/security-audit.md), and the scans in
[`docs/security-scan-results.md`](./docs/security-scan-results.md). In short:

- **Authentication and authorization:** every reservation route requires a Bearer JWT (HS256,
  issuer, audience, 1 h expiry). Students act only on their own reservations (403 otherwise), and
  only staff confirm.
- **Input:** strict validation, plus [`sanitize.ts`](./src/middleware/sanitize.ts), which rejects
  MongoDB operator and prototype-pollution keys. 10 KB body limit.
- **Headers:** CSP `default-src 'self'`, `X-Frame-Options: DENY`, `nosniff`, `no-referrer`, and HSTS
  in production. No `X-Powered-By`.
- **Dependencies:** 0 high or critical advisories, enforced in CI.
- **Secrets** are externalized: environment variables only, never in git or the image. The
  container runs as a non-root user.

**Known limitations, before any real-world use:**
- Replace the development sign-in with a real identity provider (SSO/OIDC).
- Fix the double-booking race with an atomic lock or a transaction.
- Add rate limiting.

## Project layout

```
src/                  API (Express 5, Mongoose)
  routes/ controllers/ services/ models/   the strict layers
  middleware/         auth, sanitize, securityHeaders, errorHandler
  scripts/            seed data, E2E server
shared/contract.ts    API types shared with the client
client/src/           React client: api/, hooks/, components/, utils/
e2e/                  Playwright BDD suite (scenarios/*.feature + specs)
docs/                 openapi.yaml, security audit, scan results, prompt trajectory report
Dockerfile · docker-compose.yml · render.yaml · .github/workflows/ci.yml
CLAUDE.md             rules the AI coding agent follows in this repository
```

## How this was built

CampusHub was built lab by lab with Claude Code, under rules in [`CLAUDE.md`](./CLAUDE.md) that grew
from 788 words (Lab 1) to the current version. How those rules evolved, where the agent went wrong,
and how it was steered back are in
[`docs/prompt-trajectory-report.md`](./docs/prompt-trajectory-report.md).
