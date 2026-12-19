# Work protocol

Version: 2.1

How work goes from an idea to main: capture, groom, build, ship. GitHub issues hold the work; T3 threads do it. Edit this file only in devtools, bump the version in the same commit (minor for an added or clarified rule, major when a reader of the old version would now do the wrong thing), then run `skills-sync`. It replaces the Area workflow rules (1.x, now `docs/workflow-v1.md` in devtools).

## 1. The issue is the record

1. Work lives in a GitHub issue in the code repo it changes. Work that spans repos gets a parent issue in the repo it mostly changes, with one sub-issue per repo, linked as GitHub sub-issues.
2. The issue body is the current truth: the goal, the decisions, what must keep working, and an acceptance checklist. Edit the body as decisions change; don't leave them scattered through comments.
3. Comments are the history and the handoff: one status comment at each stopping point (section 6). There is no HANDOFF.md, board, Area or status field.
4. Never put secrets or personal data (names, email addresses, phone numbers) in an issue. Point to where they are kept instead.

## 2. State

| State | Shown by |
|---|---|
| Backlog | Open, no state label |
| Groomed: an agent can build it | `ready` label |
| Being built | `building` label |
| Shipped | Closed |

A blocked issue keeps its label and says what it waits on in its latest status comment.

## 3. Capture

"Capture: …" or "new issue: …" makes an open issue with a title and a few lines. No grilling, no labels. Capture is cheap; grooming is where the thinking goes.

## 4. Groom

Ask to groom an issue ("groom this", "groom #14").

1. Read the issue, its sub-issues and the code it touches, then grill the person one question at a time until no decision is open.
2. Write the result into the body: goal, decisions, a "Must keep working" section, and an "Acceptance" section of `- [ ]` items that tests can prove.
3. Split work that is more than one build session into sub-issues, each groomed the same way.
4. Choose the build model and write it on its own line of the body: `Model: sonnet` for clear, mechanical work, where the build thread writes the code itself; `Model: opus` for hard or design-heavy work, where the build thread writes the code itself or hands well-defined pieces to a Sonnet subagent.
5. When nothing is open, add `ready`.

## 5. Build: `/mc:implement`

The implement skill carries out this section. A thread already about one issue (branch `<n>-<slug>`, or one issue linked to the T3 thread) needs no argument; from anywhere else, name the issue (`/mc:implement 14`) and the skill starts its build thread.

1. Start one T3 thread per issue on its own worktree, on the issue's `Model:` (Sonnet when it has none): base `origin/main`, branch `<n>-<slug>` (e.g. `14-pace-odoo-writes`). The project's `worktree-setup` script clones `node_modules` into it. Several issues build in parallel as separate threads; the thread that started them stays free for the person.
2. Swap `ready` for `building`.
3. Build test-first against the acceptance items. Anything over about 10 seconds, test runs included, goes in the background; act on each result as it arrives. Use Haiku for wide searches; skip subagents for short jobs (each costs about 35k tokens to start). Commit on the branch as the work goes; bump the package version in the same commit as a change that will be published.
4. When every acceptance item is proven and the repo's full test suite passes: rebase on `origin/main`, rerun the tests, fast-forward main to the branch, push main, tick the acceptance items, post a done comment (what changed, the commits, the test results), remove `building` and close the issue. This is a standing request to merge: no further go-ahead is needed.
5. Deploys, releases and anything touching production or live data still need the person's go-ahead, every time.
6. If the build can't finish (a test it can't make pass, a decision it can't make, a conflict on rebase), it stops, pushes its branch, posts a status comment saying what it needs, and leaves `building` on.

## 6. Status comments

At each stopping point (`/cls`, a blocker, the end of a session's work on an issue) post one comment:

```
**Status**: <one line: where this stands>
Done: <what was finished, with commits>
Next: <the next concrete action>
Blocked on: <what and who, or "nothing">
Branch: <branch, or "merged">
```

A new session on an issue reads the body, then the latest status comment, then `git log` on its branch, and starts from there.
