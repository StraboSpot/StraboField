# App Audit — what, when, how

`/app-audit` is a Claude Code command that reviews the app for **holes in the ship**: things that lose or corrupt
field data, crash the app, leak memory or listeners, waste work (slow lists, extra re-renders, repeated requests),
behave differently on web vs. native, expose secrets, or are dead code. It writes a ranked, verified report and fixes
only the findings you choose.

It is a complement to, not a replacement for, testing on a device and reviewing PRs.

| File | What it is |
|---|---|
| [`.claude/skills/app-audit/SKILL.md`](../.claude/skills/app-audit/SKILL.md) | The `/app-audit` command: splits the app up, runs the reviewers, verifies, writes the report |
| [`.claude/agents/app-auditor.md`](../.claude/agents/app-auditor.md) | The reviewer: what to look for, what to ignore, how to report |
| `docs/audits/` | Reports, one per run |

---

## When to run it

| When | What to run | Why |
|---|---|---|
| **Cutting a new rc branch** (RELEASE.md step 1–2) | `/app-audit all` | Gives the whole stabilize phase to fix what it finds. Don't wait until just before `npm run cut-rc`. |
| **After a big upgrade** (React Native, Mapbox, Redux Toolkit, React Navigation) | `/app-audit all --lens platform --lens crash` | Removed APIs and silent breakage (e.g. `absoluteFillObject`) show up here first. |
| **After a large refactor or feature** in one area | `/app-audit <module>` (e.g. `/app-audit form measurements`) | Cheap, focused check on what changed. |
| **A field report of lost or wrong data** | `/app-audit src/store src/services/network src/services/files spots --lens data-integrity` | The sync, storage and upload path is where data loss lives. |
| **Before a hotfix ships** | `/app-audit <module you touched>` | Make sure the fix didn't open another hole. |
| **Quiet stretch, no rc in flight** | `/app-audit all` | Catch-up sweep; at most once a quarter if nothing above triggered one. |

Don't run it on every PR — use `/code-review` for that. A full audit is slow and uses a lot of the Claude usage
allowance.

## How long it takes

| Run | Time | Cost |
|---|---|---|
| One module | 5–15 min | Low |
| Data/sync chunk | 10–20 min | Medium |
| Whole app (10–12 reviewers in parallel) | 25–45 min | High |

These are estimates; replace them with real numbers after the first few runs. Fixing comes after, about 5–30 min per
finding.

---

## How to run it

1. **Check out the branch you want reviewed** and make sure the audit files are on it (they need to be committed to
   `dev` to reach every branch). Uncommitted work is fine; the report records the branch, commit and whether the tree
   was dirty.
2. **Start a new Claude Code session** in the repo. Skills are loaded when a session starts.
3. **Type the command** — Claude won't start it on its own:

   ```
   /app-audit all
   /app-audit maps
   /app-audit tags memos templates
   /app-audit all --lens data-integrity
   ```

   Lenses: `data-integrity`, `crash`, `leak`, `performance`, `platform`, `security`, `dead-code`.
4. **Confirm the plan.** Claude shows the chunks and number of reviewers before launching. For a full run, this is the
   time to back out and do one chunk instead.
5. **Wait.** It runs lint, the tests and a secrets check, then the reviewers in parallel, then verifies every Critical
   and High finding itself by re-reading the code.
6. **Read the report** at `docs/audits/<date>-app-audit.md`. Chat shows the summary and the top of the table.

## What to do with the findings

| Severity | Meaning | Action |
|---|---|---|
| **Critical** | Data loss/corruption, or a crash on a common path | Fix before the release ships. Blocks `cut-rc`. |
| **High** | Crash or data problem on a rarer path, unbounded leak, exposed secret | Fix during the rc if Effort is S/M; otherwise open a GitHub issue and decide. |
| **Medium** | Jank, wasted work, web/native drift, silently swallowed errors | Issue in the tracker; pick up when working in that area. |
| **Low** | Dead code, minor inefficiencies | Batch into an occasional cleanup, or ignore. |

Also check the **Baseline** section: failing tests and lint errors are findings too, since the tests aren't run in CI.

**Unverified leads** are hunches the reviewer couldn't confirm. Skim them; promote any that look real.

### Fixing

Tell Claude which findings to fix by number ("fix 1, 3 and 4"). It fixes one at a time with the smallest change, adds
a failing test first where the code is testable (helpers, slices, hooks), runs lint and the related tests after each,
and marks the finding ✅ in the report. Nothing is committed until you say so.

Test every data-integrity and crash fix on a real device before it goes out — the audit reads code, it doesn't run
the app.

### Committing

Commit the report together with its fixes (e.g. `fix(sync): …` commits plus the report), so `docs/audits/` shows what
was found and fixed in each release over time. Remember commit subjects become the changelog.

---

## Keeping it sharp

- **A false positive came up twice?** Add it to the "Known and accepted" list in
  [`app-auditor.md`](../.claude/agents/app-auditor.md) with a one-line reason, so it stops being reported.
- **A new project rule?** Put it in `CLAUDE.md`. The reviewer treats CLAUDE.md as the rulebook, so a new rule there is
  checked on the next run with no change to the audit files.
- **A real bug the audit missed?** Add the pattern to the matching lens in `app-auditor.md` (e.g. "edits that don't
  bump `modified_timestamp`"). That's how it learns this codebase.
- **The app grew a lot?** The chunk sizes are set in `SKILL.md` step 2; adjust if reviewers start running out of room
  or taking much longer than the others.

For reported bugs, see [ISSUE-TRIAGE.md](ISSUE-TRIAGE.md).
