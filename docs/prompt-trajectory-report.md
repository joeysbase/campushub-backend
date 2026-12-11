# Prompt Trajectory Report: Steering CampusHub with an AI Agent

**Author:** @joeysbase · **Agent:** Claude Code · **Period:** Lab 1 (2026-09-21) to Lab 12 (2026-12-10)
**Evidence:** the git history (13 lab commits), every version of `CLAUDE.md`, and the lab logs in `docs/`
(`lab4-steering-log.md`, `lab5-error-handling-audit.md`, `lab6-refactoring-audit.md`,
`lab7-testing-report.md`, `security-audit.md`).

## 1. At a glance

| Lab | What the agent built | `CLAUDE.md` | Tests after the lab |
| --- | --- | --- | --- |
| 1 | Express scaffold, health check, the context file | 788 words, created | — |
| 2–4 | OpenAPI contract, reservation engine, MongoDB, status changes | (unchanged) | manual curl tests |
| 5 | React client and typed API layer | 1,029 (+ frontend rules) | manual + headless browser |
| 6 | Refactor: shared types, hooks, `.ignore` | **587 (pruned)** | same checks, no regressions |
| 7 | Jest + Supertest + in-memory MongoDB | 747 (+ testing rules) | 118 Jest |
| 8 | CI pipeline and Claude Code auto-heal job | 873 (+ CI rules) | 118 Jest, in CI |
| 9 | Playwright BDD E2E | 977 (+ E2E rules) | + 18 E2E |
| 10 | Security audit: JWT auth, sanitization | 1,182 (+ security rules) | 170 Jest + 18 E2E |
| 12 | Docker, Render deploy, handoff | final | 180 Jest + 18 E2E |

## 2. Context rules evolution

### Where I started (Lab 1)

The Lab 1 `CLAUDE.md` was a good *architecture* document:
- the authorized stack, and "no `.js`, no `any`";
- strict routes → controllers → services → models layers;
- "use an async wrapper or centralized middleware for errors";
- "follow the existing ESLint and Prettier configuration";
- commit-message rules, and a closing verification checklist that repeated the rules above it.

It described *what good code looks like*, but nothing about *how the agent should work*: how to
test, what not to touch, or which mistakes it tends to make. Two of its rules were also untrue the
moment they were written. There was no ESLint or Prettier configuration to follow, and "an async
wrapper" invited a wrapper that Express 5 doesn't need.

### Where I ended (Lab 12)

The final file is organized around **failure modes the agent actually hit**:
- a project map, plus an `.ignore` list of what not to read;
- dependency approval;
- the layer rules, now saying *how* errors cross layers;
- client rules, testing rules, security rules, CI rules, and concrete verification commands.

Its size went 788 → 1,029 → **587** → 1,182 words. Lab 6 was the turning point: I learned that a
longer context file is not a better one, and cut the duplicated checklist and the stale rules
before adding anything new.

### Key rule additions, and the failure each one prevents

| Rule (final `CLAUDE.md`) | Added | Failure it prevents (evidence) |
| --- | --- | --- |
| Services are framework-agnostic: **no HTTP status codes**; throw `AppError`s, and only `errorHandler.ts` maps them | Lab 3 fix, codified Lab 6 | Lab 2: the service built errors with `createHttpError(409, …)`. It looked compliant (no Express import) but broke the layer's purpose. [Lab 4 log, Incident 1] |
| Controllers are plain `async` functions with **no `try`/`catch` and no wrapper** | Lab 6 | The Lab 1 wording produced an `asyncHandler` around every controller. Express 5 already forwards rejected promises, so it was pure bloat. [Lab 6 audit, finding 1] |
| Format with `.prettierrc.json`, **only the files you changed** | Lab 6 | Lab 2: `prettier --write` with no config rewrote untouched files with double quotes. [Lab 4 log, Incident 4] |
| **API types declared once** in `shared/contract.ts` | Lab 6 | Lab 5: `Resource`/`Reservation` were declared on both sides, and the create body already had two names (`CreateReservationDTO` vs `CreateReservationRequest`). |
| Skip `.ignore` paths (lockfiles, build output, lab logs) | Lab 6 | Agent-searchable context was 238 KB, and 140 KB of it was lockfiles. It went down to 89 KB. |
| Test business rules against the **in-memory DB, not mocked models** | Lab 7 | The overlap rule *is* a database query, so mocking the model would test the mock. Testing against the real query found two real bugs (§3A). |
| Record a known bug as **`test.failing`**, never delete or skip it | Lab 7 | The double-booking race couldn't be fixed inside a testing lab. This keeps it visible without turning CI red. |
| Auto-heal PRs are **proposals**: a human reviews them and fills in the Audit Log; never merge one unreviewed | Lab 8 | The auto-fix agent's own report admitted it never read the failure log (§3C). Its patch was right, but for the wrong reason. |
| E2E locators are **user-facing only**; if one can't be found, fix the UI's accessible name instead of falling back to CSS | Lab 9 | First E2E run: every card's button was named just "Book", so `getByRole` couldn't tell them apart (§3B). |
| Every reservation route needs `requireAuth` **plus an explicit authorization check**; never trust a body or path `userId` | Lab 10 | The live probe showed anyone could book as, read, cancel, and confirm for any student (IDOR). |
| A security lint warning is fixed in code; scoping a rule off needs a config comment | Lab 10 | Keeps the "never disable inline" rule meaningful when a scanner is noisy (7 warnings, all triaged). |

## 3. Steering efficiency analysis

### A. Reservation conflict logic (Labs 2–4, hardened in Lab 7)

**How effective the initial prompt was.** Very effective for the *rule*, weak for the *edges*. The
lab gave the formula explicitly (`existing.start < new.end && existing.end > new.start`), and the
agent turned it into a correct half-open overlap query on the first try. In seven labs, no
regression in the core rule ever came from the agent. What the prompt didn't specify (error
mapping, typing, validation edges, concurrency) is exactly where the problems were.

**Hallucinations and failure loops**:
1. **Status codes leaked into the service** (`createHttpError(409)`). The agent read "no `Request`
   or `Response` in services" literally and missed its intent.
2. **Compiler rejected a Mongoose filter** (`string` is not the `ResourceType` enum). The
   tempting "fix" was to cast with `as ResourceType`, which would have hidden the mismatch.
3. **Validator `this` typing:** a pattern from older Mongoose documentation that Mongoose 9 rejects.
4. **Formatter rewrote untouched files** (no Prettier config).
5. **Linter flagged the lab-mandated paths as ambiguous.** The risk was "fixing" the API instead
   of the lint config.
6. **Found only once real tests existed (Lab 7).** Impossible dates were *accepted and silently
   moved*: `2026-02-30` booked **March 2**, because `Date.parse` rolls over. And 5 identical
   concurrent bookings stored **2–5** copies, on every one of 10 runs.

**How I corrected it without writing syntax.** Steering happened through four channels, none of
them hand-written code:
- **Audit questions instead of instructions.** For (1), the Lab 3 audit prompt asked: *"Does any
  file in `src/services/` import express or reference `res.status()`? The service layer should be
  limited to business logic and interactions with the database."* The agent found its own
  violation and redesigned errors around `AppError` kinds.
- **Making tool output the steering signal.** For (2) and (3), the TypeScript compiler, not me,
  rejected the code. The reusable rule became *"don't cast to silence types; narrow with a type
  guard."*
- **Codifying the fix as a rule** (§2), so the same failure couldn't come back in a later session.
- **Choosing between options the agent laid out.** For the race in (6), I deliberately did not
  let the agent slip a lock into a testing lab. I had it recorded as `test.failing` and kept the
  design decision (lock vs. transactions) for later.

**Efficiency verdict:** about 80% of the reservation engine was right from the first prompt. The
other 20% took roughly five correction cycles, and two bugs survived until I insisted on
adversarial tests. The cheapest corrections were the ones where a *tool* (compiler, linter, test)
told the agent it was wrong. The most expensive were the ones that needed my judgment about intent.

### B. Playwright BDD E2E setup (Lab 9)

**How effective the initial prompt was.** Good structure, wrong assumptions. The lab prompt
(*"generate a complete Playwright test file … use user-facing accessibility locators"*) produced
a well-structured suite: one test per Gherkin scenario, one `test.step` per line, an in-memory
API, and unique students per test. Before any test code, I also had to correct the lab's own
example scenarios. They said "Reservation Confirmed", but new bookings are `PENDING` and
`CONFIRMED` is a separate status, so the feature file had to use the app's real wording.

**Failure loop encountered.** The first run failed **4 of 6 scenarios**, all at the same step:
`getByRole('button', { name: 'Book Study Room 302' })` timed out. Every resource card's button had
the accessible name "Book", so neither a screen reader nor the test could tell them apart. The
easy wrong fix, which agents reach for, is a CSS or `nth()` selector. That would have made the
tests pass and left the accessibility bug in place.

**How I corrected it.** I treated the failing test as a finding about the *product*, not the
test. The agent gave the buttons real names (`aria-label="Book Study Room 302"`,
`"Cancel booking for Chemistry Lab B, …"`) and the suite went green: 18/18 in three browsers, and
90/90 with `--repeat-each=5`. Then I made it a rule (*"fix the accessible name in the UI; never
fall back to CSS or XPath"*). To make sure the new tests could actually fail, the agent planted
five deliberate bugs. All five were caught.

**A second loop, one lab later:** Lab 10's new 64-character user-ID limit broke the E2E helper's
80-character student IDs. Truncating them would have made two `Scenario Outline` examples
collide, so the IDs became short slugs plus a hash. Each feature's tests kept steering the next
feature.

### C. Other notable loops (short)

| Lab | What went wrong | How it was caught or steered |
| --- | --- | --- |
| 5 | A dead backend showed "Request failed with status 502"; field errors were inside `<label>`, which corrupted accessible names | Headless-browser audit of the real UI |
| 7 | MongoDB rejected every Jest connection ("Missing … 'driver'") | Agent bisected to the driver's dynamic `import('os')` failing in Jest's sandbox; fixed via `runtimeAdapters` |
| 8 | GitHub Models, the planned key-free AI runner, had been **retired**; the endpoint returned a stub `OK` | Agent verified against the live endpoint instead of trusting docs; I chose the replacement (Claude Code + my subscription) |
| 8 | The auto-fix agent **couldn't read the test log**: my own Lab 6 rule denied `*.log` reads | Caught by *reading the auto-generated PR's report*, not by CI (which was green). Fixed by handing the log over as `.txt`; recorded in the PR's Audit Log |
| 10 | The lab's suggested `express-mongo-sanitize` returns **500 on every request** under Express 5 | Tested in isolation before adopting it; wrote `sanitize.ts` instead |

## 4. Agentic SDLC reflection (300 words)

> **Draft for the author to revise.** It was written from the project's evidence and the author's
> Homework 1 reflection. It should be rewritten in the author's own voice before submission.

At the start of the semester I thought my job was to describe features clearly enough that the
agent could type them. By the end, I wrote almost no syntax, but I was making more decisions than
ever. They were just different decisions.

The first shift was from writing code to writing *rules*. My Lab 1 `CLAUDE.md` described clean
architecture, but it didn't stop the agent from putting HTTP status codes in the service layer or
wrapping every controller in a function Express no longer needed. I learned to turn each failure
into a rule, and in Lab 6 I learned the opposite lesson: cutting stale and duplicated rules made
the agent better, not worse.

The second shift was from trusting output to *verifying* it. Homework 1 showed me that "I
reviewed it" had quietly become "I understand it." The cure was adversarial verification. Tests
against a real database found that February 30 booked March 2, and that five simultaneous
requests could double-book a room. Planted bugs proved the tests could fail. Even the auto-heal
pipeline needed an auditor: its green, correct patch came with a confession that it never read
the failure log.

The third shift was owning the decisions the agent shouldn't make alone: whether to fix a race
condition in a testing lab, whether to keep an imperfect auto-generated PR, and whether a demo
login is acceptable in production. The agent was fastest at implementing; I was responsible for
scope, risk, and intent.

So my role became architect and auditor. I set the boundaries (layers, contracts, security), chose
between designs, and demanded evidence. The skill that mattered most wasn't TypeScript; it was
asking, "How would I know if this were wrong?" Next time I start a project with an agent, that
question goes into the context file first, before a single feature.

## 5. What I'd do differently

1. **Write the testing and verification rules in Lab 1, not Lab 7.** Most loops in §3A would have
   been caught on day one by a rule like "every rule gets a failing test first."
2. **Treat context files like code:** review them every lab, and delete stale rules as soon as
   they stop being true. Two of the Lab 1 rules were wrong from the start.
3. **Ask the agent for its own audit questions** ("what would prove this wrong?") before accepting
   a feature, instead of waiting for a lab to require an audit.
