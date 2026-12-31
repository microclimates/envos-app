# AGENTS.md: envos-app repository

Instructions for coding agents working **on this package**. (Agents working in a customer app use
`templates/basic/AGENTS.md`, which is copied into every new project.)

## What this is

`envos-app` is the public npm package customers use to build Node.js apps for EnvOS, the
Microclimates environmental control platform. It contains:

- a typed client for each site's REST API (`/api/v2`) and live stream (path in `LIVE_STREAM_PATH`, `src/client/url.ts`);
- a small app runtime (`defineApp`, `runApp`, triggers);
- safety controls on writes;
- test helpers (a mock EnvOS site);
- developer-portal bindings;
- a CLI and project template built for AI-assisted coding.

It is MIT-licensed and public: write code, comments and docs for outside developers.

## Commands

| Task | Command |
|---|---|
| Everything CI runs | `npm run check` (lint, build, typecheck incl. examples, tests) |
| Tests | `npm test` / `npm run test:watch` |
| End-to-end template check (needs npm registry) | `npm run build && npm run smoke` |
| Refresh the EnvOS API contract | `npm run sync:openapi -- --from ../../mc-controller-io` |
| Live read-only tests | `ENVOS_LIVE_URL=... ENVOS_LIVE_TOKEN=... npm run test:live` |
| API reference | `npm run docs:api` |

## Layout

```
src/
  index.ts              public API (everything exported here is semver-covered)
  version.ts            keep equal to package.json (a test checks)
  model/                data types (types.ts), auth levels, naming rules
  client/
    EnvosClient.ts      many sites, built from envos.json
    EnvosSite.ts        one site: REST namespaces, live store, onCardChange
    resources/          cards, schemas, history, events, wires (one class per API area)
    transport/http.ts   REST: envelope, typed errors, GET retries, auth-redirect detection
    transport/comms-socket.ts  live stream protocol: subscribe, reconnect, keepalive
    transport/comms.ts  EnvOS topics (hmi/*), the only client file that knows them
    store/              ComponentCache + CardStore (copy-on-read)
    errors.ts, url.ts, selector.ts
  safety/               WriteGuard, audit sinks
  config/               envos.json validation and loading
  app/                  defineApp, runApp, triggers
  testing/              mock EnvOS server, fixtures (export: @microclimates/envos-app/testing)
  portal/               developer-portal operations + snippets (export: @microclimates/envos-app/portal)
  cli/                  envos-app create | add-site | doctor | cards
templates/basic/        the project `envos-app create` copies (_gitignore → .gitignore)
agents/                 guides shipped in the package for agents in customer projects
schema/                 envos.schema.json
openapi/envos-v2.json   EnvOS REST contract snapshot (generated; do not edit)
examples/               runnable, typechecked in CI
docs/                   human documentation
test/unit, test/integration, test/live
```

## Invariants: keep these true

1. **Source of truth for the API** is `mc-controller-io/cards/devices/mc-controller-device/lib/openapi.js`.
   Sync with `npm run sync:openapi`. `test/unit/portal.test.ts` must pass: every contract
   operation has an entry in `src/portal/index.ts` whose `sdk` method exists.
2. **Only `client/transport/comms.ts` knows `hmi/*` topic names** (the mock server is the other
   side of the wire and is exempt). A future stable stream endpoint replaces that one file.
3. **Components are copy-on-read.** Cards are stored without `component`; every read and every
   handler invocation gets its own deep copy. Never hand out a reference into the store or cache.
4. **Every write goes through `WriteGuard.perform`**: declared-auth check, device policy, dry run,
   audit, in that order. No resource method may call `http.request` with PUT/POST directly.
5. **Writes are never retried.** Only GETs retry, and only on network errors and 502/503/504.
6. **No secrets in config files or logs.** `validateConfig` rejects `token` in envos.json; errors
   and logs never include tokens or authorization headers.
7. **`src/portal` is browser-safe**: no `node:` imports, directly or transitively.
8. **Runtime dependencies: `ws` only.** Discuss before adding one.
9. **ESM with `.js` import specifiers** in `src/`; `verbatimModuleSyntax` is on, so use `import type`.
10. **Public API is `src/index.ts`, `src/testing/index.ts`, `src/portal/index.ts`.** Anything not
    exported there is internal. Changing an export is a semver decision; note it in CHANGELOG.md.
11. **Errors carry stable `code`s** (`EnvosErrorCode`). Messages say what to do next.
12. **Templates and agent guides change together with the API.** If a method, trigger or option
    changes, update `agents/*.md`, `templates/basic/AGENTS.md` and its skills in the same change,
    and run `npm run smoke`.

## EnvOS model (short)

Cards (`component` class, `config`, `state.in` requests, `state.out` readback) connected by wires;
categories `device → monitor → automation → control → device`. Full description, which customers'
agents also read: `agents/envos-concepts.md`.

## Tests

- Unit tests for pure logic; integration tests start `startMockEnvos()` on localhost. No network
  access beyond localhost in `npm test`.
- If you change the mock server, keep it faithful to EnvOS: same envelope, error body, status
  codes, 302 on bad tokens, retained `hmi/cards` and `hmi/components`.
- Use `waitFor` from `test/helpers.ts` instead of fixed sleeps for asynchronous assertions.

## Developer portal

The EnvOS developer portal (https://go.microclimates.com/developer, source in
`mc-agentic-api/src/frontend`) and this package describe the same API. See
`docs/developer-portal.md` for how they stay in sync.

<!-- BEGIN devtools devtools=a48dcac8159b84c505d7c35f9ffb75ef386ac0c1 ai-fleet=a4d9c212ce0b1362979ce6497ea160f09ced8a04 -->
Managed by devtools and ai-fleet. Edit `config/skills-sync/block.md` and `docs/agents/` in microclimates/devtools or `agents/fleet-block.md` in lorenwest/ai-fleet, then run `skills-sync`.

## Microclimates agent rules (all agents, all repos)

### Engineering workflow

**Fast Dev**

For small, reversible local changes, use Fast Dev by default. Aim for a usable result within 60 seconds. Follow the repo's local delivery instructions or the portable procedure in `docs/agents/workflow.md` section 5a. Keep the originating conversation. Once the requested behavior works and focused checks pass, commit the intended paths and push them to `main` (`docs/agents/workflow.md` section 5c). Run broader validation in the background against that commit, deliver the usable result and focused checks immediately, and end the turn: don't hold the thread waiting on a background run. The 60-second target applies to delivery. Keep full-suite runs, retries, unrelated failure investigation and fixture repairs out of the delivery path. Follow section 5a for recovery and notification. Never infer permission to publish or deploy from Fast Dev.

After the delivery confirmation, background results are silent. A "Delegated task finished" wake is an internal event, not a request from the person for a report. Read the result, handle it, and end the turn with no text at all: no commentary before or between tool calls, no progress update, no final reply, no notification. This covers success, transient failures that resolve, verified repairs, superseded work and routine bookkeeping. An empty final message is the correct and complete ending here. If the agent harness then asks for a visible response ("Your previous response had no visible output"), that is automatic, not the person: end with an empty message again. Speak only for a rollback or an unresolved failure (one native T3 input request from the original conversation, per section 5a, with no added summary), or when the person asks for status.

**Work**
- Every bug fix ships with a regression test that fails before the fix and passes after.
- Every test proves real behavior. Write tests for observable behavior, edge cases, and failure modes that fail when the underlying code breaks. Skip trivial wrappers, constants, framework or standard-library behavior, and mocked-out tests that pass even if the real feature is broken. Give each test (or table case) a distinct case to prove at its layer, and keep pure logic in fast unit tests instead of repeating it in internal/app or Playwright tests.
- Say what must keep working, not only what must change; test both directions.
- Commit only what you meant to change: stage explicit paths.
- Publishing a module is what changes its version, never a commit or a push to main. Leave `version` in `package.json` alone: the release script raises it when it publishes. Where a repo has no such script, raise it as part of publishing.
- Put agent instructions in `AGENTS.md`. Never create `CLAUDE.md` files: one in a folder or its parents stops Claude Code loading `AGENTS.md`.
- Search code with `rg` where it's installed, `grep` where it isn't. `rg` skips hidden and Git-ignored files unless given `--hidden --no-ignore`.
- Default branch is `main`. Merge into it when the person asked or the work protocol allows it (`docs/agents/workflow.md` sections 5 and 5c): small, reversible changes go in once their focused tests pass, without waiting for the full suite. Don't deploy or touch production unless the person asked or this repo's `AGENTS.md` records their standing approval (section 5b).
- Never print, commit or send secrets (`.env`, keys, tokens). Source code may go to any of our AI vendors; credentials go to none.
- Anything others see (PR comments, issues, messages) needs the person's go-ahead, apart from the issue labels and comments the work protocol posts.

At a natural stopping point, use `/cls` to post a status comment on the issue (or save a handoff when no issue is in play) and suggest a `/clear`.

## Agent skills

### Issue tracker

Issues are tracked in GitHub Issues on microclimates/envos-app, through the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default labels: needs-triage, needs-info, ready-for-agent, ready-for-human, wontfix. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.

### Workflow

Capture, groom, build, ship: the issue is the record, `ready` and `building` labels show its state, one T3 worktree thread builds each issue and merges to main when its focused tests pass. See `docs/agents/workflow.md`.

## AI resources

From ai-fleet: edit `agents/fleet-block.md` in github.com/lorenwest/ai-fleet, never here. Details and evidence for every rule live in that repo (`playbook/`, `resources/`).

**Resources** (we use only what is already paid for; never suggest buying AI capacity)
- Claude's 5-hour and weekly limits are the scarce resource. Pick a resource in this order, after privacy and fitness for the task:
  1. capacity that expires soonest (Copilot credits before the 1st, Codex's 5-hour window);
  2. local or flat-rate capacity for bulk work (Orin, local Ollama, Ollama Cloud);
  3. Claude Sonnet; 4. Claude Opus, last.
- Ollama Cloud is shared with our customer-facing assistant: one request at a time, and stop when `GET https://ollama.com/api/balance` shows weekly < 50% or session < 30% remaining.
- How to call each resource and read its limits: `resources/models/*.md` in ai-fleet.
- Until ai-fleet's `dispatch` is ready (its Phase 2), don't send work to other AI resources on your own; suggest it to the person instead.

**Subagents**
- Haiku for search and exploration, Sonnet (the default) for most work, Opus only for hard design or debugging, chosen explicitly.

**Learning**
- When you learn something about a resource, a host, or how to brief or check work, tell the person so it goes into ai-fleet. Don't edit ai-fleet from another repo's session.
<!-- END devtools -->
