# Issue Triage — what, when, how

`/triage-issues` is a Claude Code command that works through open issues in
[StraboSpot/StraboField](https://github.com/StraboSpot/StraboField/issues). For each one it reads the issue and
comments, checks whether it's **already fixed** on dev/rc/master or a **duplicate**, **replicates** it (traces the
code and, where the bug is in a helper, slice or hook, writes a Jest test that fails the way the issue describes), and
writes a **fix plan**. It never posts, labels or closes anything on GitHub without a yes for that specific action.

For problems nobody has reported yet, see [APP-AUDIT.md](APP-AUDIT.md).

**Before the first run:** the GitHub CLI must be installed and signed in with access to the repo (`gh auth status`).

| File | What it is |
|---|---|
| [`.claude/skills/triage-issues/SKILL.md`](../.claude/skills/triage-issues/SKILL.md) | The `/triage-issues` command: picks issues, runs investigators, double-checks, writes the summary |
| [`.claude/agents/issue-investigator.md`](../.claude/agents/issue-investigator.md) | Investigates one issue and writes its plan |
| `docs/issue-plans/<N>-<title>.md` | One plan per issue |
| `docs/issue-plans/_triage-<date>.md` | Summary table for each run |

## When to run it

| When | What to run |
|---|---|
| **Weekly**, or whenever new bugs have piled up | `/triage-issues` (open `bug` issues, 8 at a time, oldest first) |
| **Planning an rc** | `/triage-issues bugs --limit 20`, then pick what goes in the rc from the summary |
| **A specific report just came in** | `/triage-issues 1061` |
| **Reporter answered a question** | `/triage-issues 1045 --redo` |
| **Feature planning** | `/triage-issues enhancements` — no replication, just where it fits, open questions and size |

Already-planned issues are skipped unless they have new comments or you pass `--redo`, so running it weekly only
looks at what's new.

## How to run it

1. Check out the branch the fixes would go on (`dev`, or the current `rc-*`). Plans are written against that code.
2. New Claude Code session in the repo, then type `/triage-issues` with any arguments above. It shows which issues it
   picked and which it skipped, then runs up to 5 investigators at a time. Allow roughly 5–15 min per batch of 5
   (an estimate — update after a few runs).
3. Read the summary table. Each issue gets a status:

| Status | Meaning | Usual next step |
|---|---|---|
| `ready-to-fix` | Root cause found, plan written | Fix it ("fix 1045") |
| `already-fixed` | A commit on dev/rc/master fixes it | Post the reply with the build it shipped in; close after the reporter confirms |
| `needs-info` | Can't go further without the reporter | Post the "Questions for the reporter"; add `need more info` |
| `duplicate` | Same as another issue | Label `duplicate`, link the other one |
| `cannot-reproduce` | Code looks right for the steps given | Ask for steps/version/device; add `cannot-reproduce` |
| `not-a-bug` / `needs-design` | Working as built, or needs a product decision | Discuss in the issue |

## After the run

- **Fixing:** "fix 1045" — Claude follows the plan, turns the repro test green, runs lint and tests, and leaves the
  change uncommitted. You verify on a device (it doesn't drive the simulator).
- **Replying on GitHub:** "post the reply for 1049" — Claude shows the exact text, and posts only after you say yes.
  Same for labels. It never closes an issue unless you name that issue.
- **Repro tests** are new files named `<file>.issue<N>.test.js` next to the code. While a bug is unfixed its test
  **fails**, so `npm test` (and the `/app-audit` baseline) will be red until it's fixed or the test is removed.
  Keep a test once its fix lands; delete tests for issues that turned out to be duplicates or not bugs.
- **Committing:** commit the plan file with its fix (mention `#<N>` in the subject, e.g.
  `fix(samples): keep moved samples with their parent (#1045)`) so the next triage run sees it as fixed.
  Plans for issues not yet fixed can be committed too, so the team shares them — your call.

## Keeping it sharp

- A wrong root cause or bad plan? Note what it missed in `issue-investigator.md` (e.g. "image ids come back from the
  server as strings — check `isSameId`").
- Investigator plans follow CLAUDE.md, so a new rule there improves both `/triage-issues` and `/app-audit`.
