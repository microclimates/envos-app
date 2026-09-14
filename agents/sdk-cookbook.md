# envos-app cookbook

Task-sized recipes. Each assumes `import { ... } from "@microclimates/envos-app"`. Inside an app, use
`ctx.site(name)`; in a script, `const client = await EnvosClient.fromConfig(); const site = client.site(name);`
and `await client.close()` at the end.

Field names in these recipes (`humid`, `temp`, `value`) come from the sample site. **Replace them
with the real keys of your cards**: `scripts/inspect-card.ts <id>` prints them.

## Find cards

```ts
// Summaries of every monitor: id, class, title, zone, tags, running, health
const monitors = await site.cards.list({ filter: 'component.category="monitor"' });

// Anything unhealthy
const unhealthy = await site.cards.list({ filter: 'state.out.health!="ok"' });

// By title substring, or tag
const cams = await site.cards.list({ filter: 'config.title:"Cam"' });

// Live, with any condition (after connect)
const bay1 = site.live.list({ zone: "Greenhouse 1", category: ["monitor", "control"] });
const hot = site.live.list({ category: "monitor", where: (c) => Number(c.state.out.temp) > 90 });
```

Filters only see the summary fields listed above. For anything deeper, list first, then
`site.cards.getMany(ids)` or use `site.live.list({ where })`.

## Read a value with its unit

```ts
const card = await site.cards.get(id);
const def = card.component.outputs?.find((o) => o.key === "humid");
console.log(`${def?.label}: ${card.state.out.humid} ${def?.unit ?? ""}`);
```

## React to changes

```ts
defineApp({
  name: "watch",
  triggers: [
    onCardChange({ category: "monitor", fields: ["state.out.temp"] }, (card, prior, ctx) => {
      ctx.log.info(`${card.config.title}: ${prior?.state.out.temp} -> ${card.state.out.temp}`);
    }),
  ],
});
```

Outside `defineApp`, the same thing is `site.onCardChange(handler, options)` after
`await site.connect()`. It returns an unsubscribe function.

## Alert when a value crosses a limit

```ts
onThreshold(
  { name: "freeze-risk", category: "monitor", field: "state.out.temp", below: 38, hysteresis: 2 },
  async ({ card, state, value }, ctx) => {
    if (state === "entered") await notify(`${card.config.title} is ${value}°F`);
    else await notify(`${card.config.title} recovered (${value}°F)`);
  },
);
```

`notify` is yours: email, SMS, Slack webhook. Keep its credentials in `.env`.

## Summarize a period

```ts
const { narrative, summaries } = await site.history.summary(id, { period: "last_24h", metrics: ["temp", "humid"] });
console.log(narrative); // "Temperature: ranged from 58.2 °F to 62.4 °F, ..."
console.log(summaries.temp?.max, summaries.temp?.trend);
```

## Chart a series

```ts
const metrics = await site.history.metrics(id);             // what this card keeps
const series = await site.history.series(id, { period: "last_7d", metrics: ["temp"], interval: "1h" });
for (const row of series.data) console.log(row.t, row.temp);
const csv = await site.history.seriesCsv(id, { period: "last_30d" });
```

## Send an input and confirm the result

Requires `control`.

```ts
const result = await site.cards.setInput(foggerId, { value: 40 });
if (result.dryRun) ctx.log.info("dry run: fogger not changed");

// Confirm what the card actually did (live):
const off = site.onCardChange((card) => {
  ctx.log.info(`fogger now reports ${card.state.out.value}%`);
  off();
}, { cardId: foggerId, fields: ["state.out.value"] });
```

## Act on a monitor, safely

Read a monitor, drive a control, settle with hysteresis, and rate-limit.

```ts
const lastWrite = new Map<string, number>();

onThreshold(
  { name: "boost-humidity", site: "gh1", cardId: climateId, field: "state.out.humid", below: 55, hysteresis: 5 },
  async ({ state }, ctx) => {
    const now = Date.now();
    if (now - (lastWrite.get(foggerId) ?? 0) < 60_000) return; // at most once a minute
    lastWrite.set(foggerId, now);
    const value = state === "entered" ? 60 : 0;
    await ctx.site.cards.setInput(foggerId, { value });
    ctx.log.info("fogger set", { value, reason: `humidity ${state}` });
  },
);
```

## Run a task

Requires `control`.

```ts
const card = await site.cards.get(irrigationId);
const task = card.component.tasks?.find((t) => t.name === "Irrigate Plants");
await site.cards.runTask(irrigationId, { key: task!.key, name: task!.name, inputs: { mins: 20 } });
// or with the task's own defaults:
await site.cards.queueTask(irrigationId, "Irrigate Plants");
// cancel:
await site.cards.stopTask(irrigationId, "Irrigate Plants");
```

## Follow the signal path

```ts
// What feeds this control, and what does it drive?
const wires = await site.wires.list({ card: foggerId });
for (const w of wires) console.log(`${w.from.title} (${w.from.category}).${w.out} -> ${w.to.title} (${w.to.category}).${w.in}`);
```

## Recent problems on a card

```ts
const { entries } = await site.events.list(id, { period: "last_24h", level: "error" });
for (const e of entries) console.log(e.timestamp, e.source, e.message);
```

## Several sites

```ts
// envos.json has "north" and "south"
for (const site of client.sites()) {
  const unhealthy = await site.cards.list({ filter: 'state.out.health!="ok"' });
  console.log(site.name, unhealthy.length);
}

// In an app, every trigger names its site:
onHealthChange({ site: "north", category: "monitor" }, handler);
```

## Handle errors

```ts
try {
  await site.cards.setInput(id, { value: 40 });
} catch (err) {
  if (err instanceof EnvosError) {
    switch (err.code) {
      case "ENVOS_WRITE_DENIED": ctx.log.error("token cannot do this", { error: err.message }); break;
      case "ENVOS_NETWORK":
      case "ENVOS_TIMEOUT": ctx.log.warn("site unreachable; will retry"); break;
      default: throw err;
    }
  } else throw err;
}
```

## Audit writes to a file

```ts
const logger = createConsoleLogger();
const client = await EnvosClient.fromConfig({
  logger,
  audit: [loggerAuditSink(logger), jsonlAuditSink("audit/writes.jsonl")],
});
await runApp(app, { client, logger });
```

## Test an app

```ts
import { EnvosClient, runApp } from "@microclimates/envos-app";
import { cardFixture, startMockEnvos } from "@microclimates/envos-app/testing";

const mock = await startMockEnvos({
  cards: [
    cardFixture({ id: "bay1", category: "monitor", title: "Bay 1", out: { humid: 60 } }),
    cardFixture({ id: "fog1", category: "control", title: "Bay 1 Fogger", in: { value: 0 }, out: { value: 0 } }),
  ],
  auth: "control",
  onInput: (card, input) => ({ value: input.value }), // pretend the control obeys
});
const client = new EnvosClient({ sites: { gh1: { url: mock.url, token: mock.token, auth: "control" } } });
const running = await runApp(app, { client, handleSignals: false });

mock.updateCard("bay1", { out: { humid: 50 } });
await expect.poll(() => mock.writes).toContainEqual(expect.objectContaining({ cardId: "fog1", body: { value: 60 } }));

await running.stop();
await client.close();
await mock.close();
```

Also test that nothing is written when it should not be: `expect(mock.writes).toHaveLength(0)`.
