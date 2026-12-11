# Security Scan Results (Lab 10)

Scans run on 2026-11-30 against `campushub-backend` (API) and `client/`. "Before" is the state at the
start of Lab 10 (commit `5bef779`); "after" is the state after remediation. Raw outputs are below.

## Summary

| Scan | Before | After |
| --- | --- | --- |
| `npm audit` (API, all dependencies) | **1 critical, 2 high**, 20 moderate | **0 critical, 0 high**, 18 moderate (dev-only, see below) |
| `npm audit --omit=dev` (API, what ships) | 2 high (body-parser, mongoose) | **0 vulnerabilities** |
| `npm audit` (client) | 0 vulnerabilities | 0 vulnerabilities |
| `npm audit --audit-level=high` (the CI gate) | fails | **passes** (exit 0) |
| ESLint + `eslint-plugin-security` (`npm run lint`) | 7 warnings, 0 errors | **0 warnings, 0 errors** |

**Zero high or critical findings remain.** CI enforces this on every push and PR (`Security scan`
job in `.github/workflows/ci.yml`).

## Addendum, 2026-12-10 (Lab 12): new critical advisories

During the Lab 12 pre-release audit, `npm audit --audit-level=high` **failed again**. Three
critical advisories for the MongoDB Node.js driver below 7.9.0 had been published after Lab 10:
- SRV validation can redirect database traffic ([GHSA-qmhq-mh7j-xr7c](https://github.com/advisories/GHSA-qmhq-mh7j-xr7c));
- a timeout can expose other users' replies ([GHSA-77w5-j825-v4qm](https://github.com/advisories/GHSA-77w5-j825-v4qm));
- an OIDC `ENVIRONMENT` confusion ([GHSA-c5cf-gf4q-92vj](https://github.com/advisories/GHSA-c5cf-gf4q-92vj)).

| | |
| --- | --- |
| Production (Mongoose) | Already on the patched driver 7.9.1. `npm audit --omit=dev`: 0 vulnerabilities. |
| Dev tooling | `mongodb-memory-server` 11.3.0 bundled driver 7.5.0. No patched 11.x release exists. |
| Fix | `mongodb-memory-server` → **12.0.0** (major). Its breaking changes (removed MongoDB 4.2 and pre-4.4 support) don't affect this project. Both driver copies now resolve to 7.9.1. |
| Verified | Gate passes (0 critical, 0 high; 18 moderate in Jest's toolchain, unchanged). 180/180 Jest and 18/18 E2E tests pass on the new default MongoDB 8.3.16 test binary. |

This is the reason the scan runs in CI on every push: a dependency set that was clean on
2026-11-30 had a critical finding 10 days later.

## Dependency findings and what was done

| Package | Severity | Advisory | Runtime? | Fix |
| --- | --- | --- | --- | --- |
| `body-parser` 2.3.0 (via Express) | High | DoS via trailing bytes after a compressed body ([GHSA-27r3-jxmh-p828](https://github.com/advisories/GHSA-27r3-jxmh-p828)) | Yes: parses every request | `npm audit fix` → 2.4.0 |
| `mongoose` 9.10.1 | High | Prototype pollution and inherited-property walking, discriminator-key cast bypass, `sanitizeFilter` not applied at connection level ([GHSA-6972-9mcm-vhwj](https://github.com/advisories/GHSA-6972-9mcm-vhwj), [GHSA-8332-j7wj-wjw4](https://github.com/advisories/GHSA-8332-j7wj-wjw4), [GHSA-wr5m-5jph-8m96](https://github.com/advisories/GHSA-wr5m-5jph-8m96), [GHSA-gg4r-jv3p-qx3c](https://github.com/advisories/GHSA-gg4r-jv3p-qx3c)) | Yes: every query | `npm audit fix` → 9.13.1 (minor; all 170 Jest + 18 E2E tests pass) |
| `cross-spawn` 7.0.6 | Critical | Command injection on Windows when spawning batch files ([GHSA-ghv9-86vm-4v8m](https://github.com/advisories/GHSA-ghv9-86vm-4v8m)) | No: dev tooling (ESLint, Jest) | `npm audit fix` → 7.1.2 |
| `glob`, `minimatch` (inside Jest) | Moderate | Glob AbortSignal bypass and `ignore` brace expansion; minimatch globparts DoS | No: test runner only | **Accepted.** npm's only fix is downgrading Jest to 30.4.2 (`--force`, flagged as breaking). These run only on developer machines and CI over our own test globs, never on user input. Re-check when Jest ships a patched release. |

## Static analysis findings (eslint-plugin-security)

All 7 were triaged. None was an exploitable vulnerability; each was fixed in code or scoped by
config with a reason (inline `eslint-disable` is banned by `CLAUDE.md`).

| Location | Rule | Verdict | Resolution |
| --- | --- | --- | --- |
| `src/utils/validation.ts:5` | `detect-unsafe-regex` | False positive: timed 10M hostile characters at < 8 ms (linear), and bodies are capped at 10 KB | Split into two linear patterns; fractional seconds now bounded to 9 digits |
| `src/utils/validation.ts:27` | `detect-object-injection` | False positive: keys were literals | `requireField(field, value)`; callers use `body.userId` etc. |
| `src/services/reservation.service.ts:96` | `detect-object-injection` | False positive: key is a typed status union | Replaced the lookup table with a function |
| `src/config/index.ts:13` | `detect-non-literal-fs-filename` | False positive: fixed `.env` path | Load `.env` with `process.loadEnvFile('.env')`, tolerating only `ENOENT` |
| `src/config/index.ts:18` | `detect-object-injection` | False positive: `process.env[name]` with literal names | `requireEnv(name, value)` |
| `e2e/reservation.spec.ts:39`, `src/routes/__tests__/reservation.routes.test.ts:91` | `detect-object-injection` | False positive in test code (typed label map, fixture field delete) | Rule turned off for test directories only, in `eslint.config.mjs` |

## Raw output

<details><summary><code>npm audit</code>: before (API)</summary>

```text
# npm audit report

body-parser  2.0.0 - 2.3.0
Severity: high
body-parser vulnerable to Denial of Service via trailing bytes after a compressed request body - https://github.com/advisories/GHSA-27r3-jxmh-p828
fix available via `npm audit fix`
node_modules/body-parser

cross-spawn  7.0.0 - 7.0.6
Severity: critical
cross-spawn: Command injection on Windows when spawning batch files - https://github.com/advisories/GHSA-ghv9-86vm-4v8m
fix available via `npm audit fix`
node_modules/cross-spawn

glob  9.0.0 - 14.0.5
Severity: moderate
Glob: AbortSignal cancellation bypass allows post-timeout filesystem traversal - https://github.com/advisories/GHSA-3g3m-2fjr-6pw4
Glob : `ignore` patterns lack the braceExpandMax limit applied to `pattern` - https://github.com/advisories/GHSA-qxr8-q827-836c
Depends on vulnerable versions of minimatch
fix available via `npm audit fix --force`
Will install jest@30.4.2, which is a breaking change
node_modules/glob
node_modules/test-exclude/node_modules/glob
  @jest/reporters  >=30.5.0
  Depends on vulnerable versions of @jest/transform
  Depends on vulnerable versions of glob
  node_modules/@jest/reporters
  jest-config  >=30.5.0
  Depends on vulnerable versions of babel-jest
  Depends on vulnerable versions of glob
  Depends on vulnerable versions of jest-circus
  Depends on vulnerable versions of jest-runner
  node_modules/jest-config
    @jest/core  >=30.5.0
    Depends on vulnerable versions of @jest/reporters
    Depends on vulnerable versions of @jest/transform
    Depends on vulnerable versions of jest-config
    Depends on vulnerable versions of jest-resolve-dependencies
    Depends on vulnerable versions of jest-runner
    Depends on vulnerable versions of jest-runtime
    Depends on vulnerable versions of jest-snapshot
    node_modules/@jest/core
    jest-cli  >=30.5.0
    Depends on vulnerable versions of @jest/core
    Depends on vulnerable versions of jest-config
    node_modules/jest-cli
      jest  >=30.5.0
      Depends on vulnerable versions of @jest/core
      Depends on vulnerable versions of jest-cli
      node_modules/jest
  jest-runtime  >=30.5.0
  Depends on vulnerable versions of @jest/globals
  Depends on vulnerable versions of @jest/transform
  Depends on vulnerable versions of glob
  Depends on vulnerable versions of jest-snapshot
  node_modules/jest-runtime
    jest-circus  >=30.5.0
    Depends on vulnerable versions of @jest/expect
    Depends on vulnerable versions of jest-runtime
    Depends on vulnerable versions of jest-snapshot
    node_modules/jest-circus
    jest-runner  >=30.5.0
    Depends on vulnerable versions of @jest/transform
    Depends on vulnerable versions of jest-runtime
    node_modules/jest-runner
  test-exclude  >=7.0.0
  Depends on vulnerable versions of glob
  Depends on vulnerable versions of minimatch
  node_modules/test-exclude
    babel-plugin-istanbul  >=8.0.0
    Depends on vulnerable versions of test-exclude
    node_modules/babel-plugin-istanbul
      @jest/transform  >=30.5.0
      Depends on vulnerable versions of babel-plugin-istanbul
      node_modules/@jest/transform
        jest-snapshot  >=30.5.0
        Depends on vulnerable versions of @jest/transform
        node_modules/jest-snapshot
          @jest/expect  >=30.5.0
          Depends on vulnerable versions of jest-snapshot
          node_modules/@jest/expect
            @jest/globals  >=30.5.0
            Depends on vulnerable versions of @jest/expect
            node_modules/@jest/globals
          jest-resolve-dependencies  >=30.5.0
          Depends on vulnerable versions of jest-snapshot
          node_modules/jest-resolve-dependencies
      babel-jest  >=30.5.0
      Depends on vulnerable versions of @jest/transform
      Depends on vulnerable versions of babel-plugin-istanbul
      node_modules/babel-jest

minimatch  7.0.0 - 11.0.0
Severity: moderate
minimatch has potential denial of service via globparts amplification - https://github.com/advisories/GHSA-g3hv-75wg-m249
fix available via `npm audit fix --force`
Will install jest@30.4.2, which is a breaking change
node_modules/minimatch
node_modules/test-exclude/node_modules/glob/node_modules/minimatch
  @eslint/config-array  0.23.0 - 0.23.5
  Depends on vulnerable versions of minimatch
  node_modules/@eslint/config-array
  eslint  10.0.0-alpha.0 - 10.14.0
  Depends on vulnerable versions of minimatch
  node_modules/eslint

mongoose  9.0.0 - 9.11.3
Severity: high
Mongoose: Connection-level sanitizeFilter not applied - https://github.com/advisories/GHSA-gg4r-jv3p-qx3c
Mongoose: Discriminator key values matching inherited properties (e.g. __t: 'constructor') bypass schema casting and can poison collections - https://github.com/advisories/GHSA-wr5m-5jph-8m96
Mongoose walks into inherited properties when hydrating, setting, and merging, allowing overwrites of built-in functions (denial of service) and shared schema state - https://github.com/advisories/GHSA-8332-j7wj-wjw4
Mongoose: Prototype pollution via Schema.prototype.virtual() - https://github.com/advisories/GHSA-6972-9mcm-vhwj
fix available via `npm audit fix`
node_modules/mongoose

23 vulnerabilities (20 moderate, 2 high, 1 critical)

To address issues that do not require attention, run:
  npm audit fix

To address all issues (including breaking changes), run:
  npm audit fix --force
```
</details>

<details><summary><code>npm audit</code>: after (API)</summary>

```text
# npm audit report

glob  9.0.0 - 14.0.5
Severity: moderate
Glob: AbortSignal cancellation bypass allows post-timeout filesystem traversal - https://github.com/advisories/GHSA-3g3m-2fjr-6pw4
Glob : `ignore` patterns lack the braceExpandMax limit applied to `pattern` - https://github.com/advisories/GHSA-qxr8-q827-836c
Depends on vulnerable versions of minimatch
fix available via `npm audit fix --force`
Will install jest@30.4.2, which is a breaking change
node_modules/glob
node_modules/test-exclude/node_modules/glob
  @jest/reporters  >=30.5.0
  Depends on vulnerable versions of @jest/transform
  Depends on vulnerable versions of glob
  node_modules/@jest/reporters
    @jest/core  >=30.5.0
    Depends on vulnerable versions of @jest/reporters
    Depends on vulnerable versions of @jest/transform
    Depends on vulnerable versions of jest-config
    Depends on vulnerable versions of jest-resolve-dependencies
    Depends on vulnerable versions of jest-runner
    Depends on vulnerable versions of jest-runtime
    Depends on vulnerable versions of jest-snapshot
    node_modules/@jest/core
      jest  >=30.5.0
      Depends on vulnerable versions of @jest/core
      Depends on vulnerable versions of jest-cli
      node_modules/jest
  jest-config  >=30.5.0
  Depends on vulnerable versions of babel-jest
  Depends on vulnerable versions of glob
  Depends on vulnerable versions of jest-circus
  Depends on vulnerable versions of jest-runner
  node_modules/jest-config
    jest-cli  >=30.5.0
    Depends on vulnerable versions of @jest/core
    Depends on vulnerable versions of jest-config
    node_modules/jest-cli
  jest-runtime  >=30.5.0
  Depends on vulnerable versions of @jest/globals
  Depends on vulnerable versions of @jest/transform
  Depends on vulnerable versions of glob
  Depends on vulnerable versions of jest-snapshot
  node_modules/jest-runtime
    jest-circus  >=30.5.0
    Depends on vulnerable versions of @jest/expect
    Depends on vulnerable versions of jest-runtime
    Depends on vulnerable versions of jest-snapshot
    node_modules/jest-circus
    jest-runner  >=30.5.0
    Depends on vulnerable versions of @jest/transform
    Depends on vulnerable versions of jest-runtime
    node_modules/jest-runner
  test-exclude  >=7.0.0
  Depends on vulnerable versions of glob
  Depends on vulnerable versions of minimatch
  node_modules/test-exclude
    babel-plugin-istanbul  >=8.0.0
    Depends on vulnerable versions of test-exclude
    node_modules/babel-plugin-istanbul
      @jest/transform  >=30.5.0
      Depends on vulnerable versions of babel-plugin-istanbul
      node_modules/@jest/transform
        jest-snapshot  >=30.5.0
        Depends on vulnerable versions of @jest/transform
        node_modules/jest-snapshot
          @jest/expect  >=30.5.0
          Depends on vulnerable versions of jest-snapshot
          node_modules/@jest/expect
            @jest/globals  >=30.5.0
            Depends on vulnerable versions of @jest/expect
            node_modules/@jest/globals
          jest-resolve-dependencies  >=30.5.0
          Depends on vulnerable versions of jest-snapshot
          node_modules/jest-resolve-dependencies
      babel-jest  >=30.5.0
      Depends on vulnerable versions of @jest/transform
      Depends on vulnerable versions of babel-plugin-istanbul
      node_modules/babel-jest

minimatch  7.0.0 - 11.0.0
Severity: moderate
minimatch has potential denial of service via globparts amplification - https://github.com/advisories/GHSA-g3hv-75wg-m249
fix available via `npm audit fix --force`
Will install jest@30.4.2, which is a breaking change
node_modules/minimatch
node_modules/test-exclude/node_modules/glob/node_modules/minimatch

18 moderate severity vulnerabilities

To address issues that do not require attention, run:
  npm audit fix

To address all issues (including breaking changes), run:
  npm audit fix --force
```
</details>

<details><summary><code>npm audit --omit=dev</code>, <code>--audit-level=high</code>, and client: after</summary>

```text
$ npm audit --omit=dev
found 0 vulnerabilities

$ npm audit --audit-level=high; echo "exit $?"
(18 moderate listed above)
exit 0

$ npm audit --prefix client
found 0 vulnerabilities
```
</details>

<details><summary>ESLint (<code>npm run lint</code>) with eslint-plugin-security: before</summary>

```text
e2e/reservation.spec.ts
  39:34  warning  Generic Object Injection Sink  security/detect-object-injection

src/config/index.ts
  13:5   warning  Found existsSync from package "node:fs" with non literal argument at index 0  security/detect-non-literal-fs-filename
  18:17  warning  Variable Assigned to Object Injection Sink                                    security/detect-object-injection

src/routes/__tests__/reservation.routes.test.ts
  91:14  warning  Generic Object Injection Sink  security/detect-object-injection

src/services/reservation.service.ts
  96:19  warning  Variable Assigned to Object Injection Sink  security/detect-object-injection

src/utils/validation.ts
   5:31  warning  Unsafe Regular Expression                   security/detect-unsafe-regex
  27:17  warning  Variable Assigned to Object Injection Sink  security/detect-object-injection

✖ 7 problems (0 errors, 7 warnings)
```
</details>

<details><summary>ESLint: after</summary>

```text
$ npm run lint

> campushub-backend@1.0.0 lint
> eslint .

(no output: 0 errors, 0 warnings)
```
</details>
