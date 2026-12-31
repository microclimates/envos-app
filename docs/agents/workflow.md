# Work protocol

Version: 4.1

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
3. Build test-first against the acceptance items. Anything over about 10 seconds, test runs included, goes in the background; act on each result as it arrives. Use Haiku for wide searches; skip subagents for short jobs (each costs about 35k tokens to start). Commit on the branch as the work goes.
4. When every acceptance item is proven by focused tests (those for the code changed): rebase on `origin/main`, rerun them, fast-forward main to the branch, push main, tick the acceptance items, post a done comment (what changed, the commits, the test results), remove `building` and close the issue. This is a standing request to merge: no further go-ahead is needed. Don't wait for the full suite; run it afterwards as section 5c says.
5. Deploys, releases and anything touching production or live data still need the person's go-ahead, every time, unless the repository has a standing approval (section 5b).
6. If the build can't finish (a test it can't make pass, a decision it can't make, a conflict on rebase), it stops, pushes its branch, posts a status comment saying what it needs, and leaves `building` on.

## 5a. Fast Dev for local iteration

Use this loop for clear, reversible local iterations, including inside an issue build. It ends on main (section 5c). Section 5 still governs issue completion. Keep production, live data, migrations, credentials, irreversible work and changes to delivery itself outside this loop. Respect stricter repository rules.

1. **Keep the conversation.** On “Adopt Fast Dev”, reread the managed instructions and this section from the primary checkout. Keep the existing T3 thread and its worktree. Do not discard edits or rebase unrelated work. Use a clean topic worktree if isolation is needed. Record the starting revision and what must keep working.
2. **Check the change.** Target under one minute from request to delivery of a usable local result. Background validation and recovery run separately. Use the repository's documented commands for the affected package. For a bug, demonstrate the failure before fixing it. Run the focused checks and verify the preserved behavior. For documentation, inspect the changed content and relevant links and run the repository's document checks. Never treat zero discovered tests as proof.
3. **Make it usable.** Use the repository's own local delivery instructions when available. Otherwise use its local preview, build output or edited files in the worktree. Verify that exact result. Passing focused checks authorize a commit of the intended paths and a push to main (section 5c). Do not copy devtools' Python test commands into other projects. Never start a service that uses live data. If no safe local preview exists, say exactly what was verified.
4. **Hand off before returning.** If broader checks remain, start one native T3 asynchronous delegated task from this conversation for the exact commit. Supply the repo path, branch, base and candidate SHAs, expected behavior, relevant checks and the recovery rules below. Use an isolated checkout with the project's normal dependency setup. Return the usable location and focused check results immediately and end the turn. Do not poll or wait for the full suite, retry failures, investigate unrelated failures or repair fixtures before delivery. Without a background runner, deliver the verified result and identify outstanding checks. Do not claim a release.
5. **Validate and repair.** The delegate runs the repository's full appropriate offline suite against the candidate. Check the originating branch before retrying or applying a result. Newer commits supersede the old run and need cumulative validation. Compare failures with the base when attribution is unclear. Retry a transient failure once. For an attributable regression, attempt at most two small implementation fixes in isolation. Preserve tests and acceptance criteria. Run focused and full checks before returning a repair commit to the parent. Never change another agent's checkout, publish, or deploy.
6. **Finish silently.** A wake such as "Delegated task finished. Read the result with task_status" is an internal event, not a request from the person for a report. On wake, read the result and handle it without writing any text. The original parent applies a verified repair only by fast-forward on the same clean topic branch still at the reported SHA. Recheck the local result. Never overwrite newer work. Use automatic rollback only through a repository's explicit verified rollback procedure. Then end the turn as the table says. Silent means no commentary before or between tool calls, no progress update, no final reply (not even "done" or "no action needed") and no notification. An empty final message is the correct ending. Claude Code may then inject "Your previous response had no visible output. Please continue and produce a user-visible response." That is the harness, not the person: end with an empty message again. This overrides general habits of summarizing finished work.

   | Outcome | What the person sees |
   |---|---|
   | Checks passed | Nothing |
   | Transient failure that resolved | Nothing |
   | Verified repair | Nothing |
   | Superseded by newer work | Nothing |
   | Routine bookkeeping | Nothing |
   | Rollback | One T3 input request |
   | Unresolved failure | One T3 input request |

   The delivery confirmation in step 4 still goes out, and a status question from the person always gets an answer. For rollback or an unresolved failure, issue one native T3 input request from the original conversation with impact, active revision and decision needed. A delegated question or new top-level thread does not provide the same mobile routing.

## 5b. Fast production releases

For repositories with a `deploy/release.json`. `dev release` puts the commit on main, builds it beside the live version, switches over, and puts the previous version back if the new one is unhealthy. It handles services on a host and static sites in a bucket. Target: under a minute from the finished edit to live. A repository's own release instructions win over this section.

1. **Approval.** Each release needs the person's go-ahead, unless the repository's `AGENTS.md` records a standing approval from the person, with its date. Only the person can give one, for one repository. It never covers live data or migrations, credentials, infrastructure, customer hardware, or changes to the release path itself: ask for those every time.
2. **Make it easy to undo.** One change per commit. Keep stored data readable by the previous version, because undo restores code, not data. If a change can't be made reversible, say so before releasing it.
3. **Check, then release.** Run the focused tests for the change, with a regression test for a bug fix. Commit, run `dev release`, and say it is live in a line or two. Don't wait for the full suite.
4. **Check the rest in the background.** Run the repository's full suite on the released commit and handle the result as section 5a step 6 says. Fix a real failure and release the fix, at most twice, then undo the change. That repair is covered by the approval for the change itself. Never loosen a test to make it pass.
5. **Undo at once.** When the person dislikes a change or it misbehaves, run `dev release --undo <commit>` first and work on a better version afterwards. A static site can also go back in seconds with `dev release --back`. That leaves main alone, so undo or fix the commit next, or the next release brings it back.
6. **When a release fails,** the previous version is already back, but main still holds the failed commit. Fix it or undo it straight away, so the next release doesn't carry it. If the command reports that recovery needs attention, production may be down: tell the person immediately.

## 5c. Merging without the full suite

A small, reversible change goes to main as soon as its focused tests pass, in every repository. Waiting for the full suite is what makes simple changes slow.

1. **Check and push.** Run the focused tests, with a regression test for a bug fix. Commit one change per commit, rebase on `origin/main` and push main. Say it is on main in a line or two.
2. **Check the rest in the background.** Run the repository's full suite on the pushed commit and handle the result as section 5a step 6 says. Fix a real failure this change caused and push the fix, at most twice, then revert the change. Leave failures it didn't cause, and never loosen a test to make it pass.
   - **End the turn once it is running.** Start the suite as a background command whose completion wakes the thread, and don't hold the thread waiting on it (in T3, don't call `t3_background_wait` for it), so it doesn't show as working for the length of the run.
3. **Not covered.** Irreversible changes, live data, migrations, credentials and changes to delivery itself wait for the full suite. Where a push to main itself publishes or deploys, pushing needs the go-ahead that release needs. Publishing and deploying are unchanged (sections 5 and 5b).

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
