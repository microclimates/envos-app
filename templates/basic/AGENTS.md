# AGENTS.md

This is an **EnvOS app**: a Node.js program that reads and controls a real EnvOS environmental
control system (a greenhouse, a farm, a research facility) through the
[`envos-app`](https://github.com/microclimates/envos-app) package.

**Readings are live, and writes move real equipment.** Read the rules below before writing code
that changes anything.

## Commands

| Task | Command |
|---|---|
| Run the app, restarting on changes | `npm run dev` |
| Run the app once | `npm start` |
| Test against a mock site (no hardware, no token) | `npm test` |
| Type-check | `npm run typecheck` |
| Check sites, tokens and connection | `npm run doctor` |
| List the cards on a site | `npm run cards -- --site <name>` |
| Show one card: fields, units, wires, history metrics | `node --env-file-if-exists=.env scripts/inspect-card.ts <cardId> [site]` |
| Add or change a site | `npx envos-app add-site <name> --url <url> --auth <level>` |

Run `npm run typecheck && npm test` after every change.

## Project layout

- `src/app.ts`: the app, `defineApp({ name, setup, triggers })`. Logic goes here.
- `src/main.ts`: starts the app. Rarely changes.
- `test/app.test.ts`: runs the app against `startMockEnvos()`.
- `scripts/inspect-card.ts`: prints what a card really contains. Use it before writing code about a card.
- `envos.json`: the sites (URL, auth level, options). **No secrets.**
- `.env`: tokens. Git-ignored. Never read, print, log or commit tokens.

Node runs the `.ts` files directly, so use erasable TypeScript only (no `enum`, `namespace`, or
constructor parameter properties) and import local files with their `.ts` extension.

## Sites this app talks to

{{sites}}

## How EnvOS works

Read `node_modules/@microclimates/envos-app/agents/envos-concepts.md` before your first change. The essentials:

- A **card** is one thing that matters: a sensor, a relay, a climate monitor, an irrigation program.
  - `card.component`: its class. Identical for every card of that class. Read-only.
  - `card.config`: how this card is set up (the back of the card).
  - `card.state.in`: what you are asking the card to do.
  - `card.state.out`: what the card reports. Only the card writes it.
- A **wire** carries one card's `state.out` value into another card's `state.in`.
- `component.category` is the signal path:
  `device` (hardware, the how) → `monitor` (the measured environment) → `automation` (decides) → `control` (0-100% effect) → `device`.
- Answer at the layer the question is asked: "is it too humid?" is a monitor question; "why is the
  fogger off?" means following wires back from the control.
- **Field names differ for every card class. Never guess them.** Look them up with
  `scripts/inspect-card.ts`, `npm run cards`, `site.schemas.get(id)` or `card.component.outputs`.

## Using envos-app

Recipes: `node_modules/@microclimates/envos-app/agents/sdk-cookbook.md`. Types: `node_modules/@microclimates/envos-app/dist/index.d.ts`.

```ts
// Live data: in memory and instant. runApp() connects the sites your triggers use.
site.live.list({ category: "monitor" });            // copies of the current cards
site.live.get(cardId);

// REST: always fresh
await site.cards.list({ filter: 'component.category="monitor" AND state.out.health!="ok"' });
await site.cards.get(cardId);
await site.history.summary(cardId, { period: "last_24h", metrics: ["temp"] });
await site.events.list(cardId, { period: "last_24h", level: "error" });
await site.wires.list({ card: cardId });

// Writes: check the site's auth level first
await site.cards.setInput(controlId, { value: 40 });     // control
await site.cards.queueTask(cardId, "Irrigate Plants");  // control
await site.cards.setConfig(cardId, { notes: "..." });   // config

// Triggers, in defineApp({ triggers: [...] })
onCardChange({ category: "monitor", fields: ["state.out.humid"] }, (card, prior, ctx) => {});
onThreshold({ cardId, field: "state.out.temp", above: 90, hysteresis: 2 }, (event, ctx) => {});
onHealthChange({ category: "monitor" }, ({ card, priorHealth, health }, ctx) => {});
```

## Rules

1. **Stay within each site's auth level** (table above). A `view` site cannot write at all. Never
   change `auth` in envos.json to get past a `WriteDeniedError`: stop and ask the developer for a
   token with more authority.
2. **A write is a request, not a result.** `setInput()` returns `queued: true`; the card decides
   what actually happens. Confirm by reading `state.out` or waiting for a live change.
3. **Drive control cards, not device cards.** An app acts like an automation: it reads monitors
   and writes controls, and EnvOS stages the hardware. Write to a `device` card only when the
   developer explicitly asks for it.
4. **Make trigger writes settle.** Triggers fire on every change. Before writing from a trigger,
   narrow it with `fields`, use `onThreshold` hysteresis, and make sure the write cannot trigger
   itself again. Never write to a card from its own change handler without a condition that stops.
5. **Try risky writes with `"dryRun": true`** on the site in envos.json. Writes are then logged,
   not sent. Tell the developer when it is on, and let them turn it off.
6. **Keep tokens secret.** They live only in `.env` or the environment. Never log `process.env`.
7. **Test every behavior** in `test/` with `startMockEnvos()` and `sampleSite()` or `cardFixture()`.
8. **Handle errors by `err.code`**: `ENVOS_AUTH`, `ENVOS_WRITE_DENIED`, `ENVOS_NOT_FOUND`,
   `ENVOS_NETWORK`, and so on. See `node_modules/@microclimates/envos-app/agents/troubleshooting.md`.

Full rules and reasons: `node_modules/@microclimates/envos-app/agents/safety-rules.md`.

## Before you finish

- `npm run typecheck && npm test` pass.
- README.md describes what the app now does.
- If the app writes, tell the developer: which sites and cards, what triggers the write, why it
  cannot loop, and whether `dryRun` is on.
