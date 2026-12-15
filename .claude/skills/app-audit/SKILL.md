---
name: app-audit
description: App-wide (or scoped) code review of StraboSpot2 for real defects — data loss, crashes, leaks, wasted work, platform gaps, exposed secrets, dead code. Fans the app out to parallel app-auditor agents, verifies their findings, and writes a ranked report. Run with /app-audit [all | <module or path> ... | --lens <lens>].
argument-hint: "[all | maps tags src/services/files ... ] [--lens data-integrity|crash|leak|performance|platform|security|dead-code]"
disable-model-invocation: true
---

# App audit

Goal: find the "holes in the ship" — things that lose or corrupt field data, crash the app, leak, or waste work — and
hand the user a short, ranked, verified list they can act on. Quality over quantity: every reported finding must
survive a verification read.

Arguments: `$ARGUMENTS`

- Empty or `all` → whole app.
- Module names (`maps`, `tags`) or paths (`src/services/files`) → only those.
- `--lens <name>` (repeatable) → tell every auditor to focus on those lenses only.

## 1. Baseline (cheap, deterministic — do first)

Run these from the repo root, in parallel, and keep the output for the report. Don't fix anything yet.

- `npm run lint 2>&1 | tail -40` — lint errors are free findings.
- `npx jest --silent 2>&1 | tail -40` (run in the background; it's slow on first run). Tests aren't in CI, so a
  failing test is itself a finding.
- `git status --short` and `git rev-parse --abbrev-ref HEAD` — record the branch and whether the tree is dirty, so
  the report says exactly what was reviewed.
- Secrets sweep: `grep -rnE "secrets\.json|dev-test-logins|sentry_organization_auth_token|ota_publish_token|rockd_access_token|kobo_accounts" src/`
  — any hit under `src/` is Critical (those must never be bundled).

## 2. Partition into slices

Measure: `for d in src/modules/* src/services/* src/shared src/store src/routes src/utils; do printf "%6s %s\n" "$(find $d -name '*.js' ! -name '*.test.js' -print0 | xargs -0 cat 2>/dev/null | wc -l)" "$d"; done | sort -rn`

Pack folders into slices of roughly **6–10k lines** each. Keep related modules together (they share state), and
give the core alone:

- `maps` is ~17k lines → split in two (e.g. its slice/hooks/offline-maps code vs. its components/layers). Check
  `ls src/modules/maps` and split on a natural seam.
- `project`, `spots` + `nesting`, `src/store` + `src/services/network` + `src/services/files` (sync / persistence /
  upload — highest data-loss risk), `form` + `measurements` + `page`, `samples` + `images` + `sketch`.
- Pack the remaining small modules into 3–4 slices by theme (petrology/sed/micro/fabrics/…; tags/memos/templates/
  notebook-panel; home/main-menu/preferences/user/sign-in/sign-up/…; shared/routes/utils/device).

For a scoped run, one slice per requested area (split it if over ~10k lines).

Show the user the slice table (slice → folders → lines) and the agent count before launching. A full run is about
10–12 agents and is expensive; if the user hasn't said "all", ask once whether to run everything or start with the
data/sync slice.

## 3. Fan out

Launch one `app-auditor` agent per slice, **all in a single message** so they run in parallel. Each prompt contains:

- The exact paths in the slice.
- Lenses (all, or the `--lens` list).
- One line of context on what the slice does for users, if you know it.
- "Return findings in your Output format only."

## 4. Verify (don't skip — this is what makes the report trustworthy)

When all agents return:

1. **Merge and de-duplicate** — the same root cause reported from two slices becomes one finding listing all
   locations.
2. **Verify every Critical and High yourself**: open the cited lines, read enough of the callers to confirm the
   failure scenario is reachable. Downgrade or drop anything that isn't. For Medium, verify any that look surprising.
   Don't verify Low individually.
3. Drop anything listed under "Known and accepted" in `.claude/agents/app-auditor.md` or contradicted by CLAUDE.md.
4. Collect the auditors' `Unverified leads`; keep at most ~10 worth a human look.

## 5. Report

Write `docs/audits/<YYYY-MM-DD>-app-audit.md` (today's date; add `-<scope>` for scoped runs). Structure:

```
# StraboSpot2 app audit — <date>
Branch <branch> @ <short sha> (<clean|dirty>). Scope: <all | …>. Lenses: <…>.

## Summary
<3–5 lines: counts by severity, the 3 things to fix first and why.>

## Baseline
Lint: <n errors / clean>. Tests: <pass/fail counts, failing files>. Secrets sweep: <clean / hits>.

## Findings
| # | Sev | Lens | Where | Title | Effort |
<one row per verified finding, Critical first; Effort = S (<30 min) / M (<half day) / L>

### 1. [Critical] <title>
<the auditor's What / How it bites / Suggested fix, edited for accuracy after your verification>
...

## Unverified leads
## Coverage
<slice → lenses checked clean, so the user knows what was looked at>
```

Then, in chat: the summary, the top findings table, and the report path. Don't paste the whole report.

## 6. Fixing (only when the user picks findings)

- Ask which findings to fix (by number). Never start fixing on your own.
- Fix one finding at a time with the smallest change that closes it. Where CLAUDE.md's "Verify, don't hope" applies
  (logic in helpers, slices, hooks), write a failing test first, then make it pass.
- After each fix: `npx eslint <changed files>` and `npx jest <related tests>`.
- Leave changes uncommitted unless the user says to commit. Mark fixed items in the report (`✅ fixed — <file>`).
