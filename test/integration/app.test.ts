import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  EnvosClient,
  defineApp,
  onCardChange,
  onHealthChange,
  onThreshold,
  runApp,
  type RunningApp,
} from "../../src/index.js";
import { SAMPLE_IDS, sampleSite, startMockEnvos, type MockEnvos } from "../../src/testing/index.js";
import { captureLogger, sleep, tempDir, waitFor } from "../helpers.js";

const { climate, fogger } = SAMPLE_IDS;

let mock: MockEnvos;
let client: EnvosClient;
let running: RunningApp | undefined;

beforeEach(async () => {
  mock = await startMockEnvos({ cards: sampleSite() });
  client = new EnvosClient({ sites: { main: { url: mock.url, token: mock.token, auth: "control" } } });
});

afterEach(async () => {
  await running?.stop();
  running = undefined;
  await client.close();
  await mock.close();
});

describe("defineApp", () => {
  it("validates its input", () => {
    expect(() => defineApp({ name: "" })).toThrow(/name/);
    expect(() => defineApp({ name: "x", triggers: [{} as never] })).toThrow(/onCardChange/);
    expect(defineApp({ name: "x" }).triggers).toEqual([]);
  });
});

describe("onThreshold", () => {
  it("fires once on entry and once on clearing, with hysteresis and a start check", async () => {
    mock.updateCard(climate, { out: { humid: 90 } });
    const events: string[] = [];
    const app = defineApp({
      name: "humidity",
      triggers: [
        onThreshold({ cardId: climate, field: "state.out.humid", above: 85, hysteresis: 3 }, (event) => {
          events.push(`${event.state}:${event.direction}:${event.value}`);
        }),
      ],
    });
    running = await runApp(app, { client, logger: captureLogger(), handleSignals: false });
    expect(events).toEqual(["entered:above:90"]);

    mock.updateCard(climate, { out: { humid: 87 } });
    mock.updateCard(climate, { out: { humid: 84 } }); // below the limit but inside the hysteresis band
    mock.updateCard(climate, { out: { humid: 81 } });
    await waitFor(() => events.length === 2);
    expect(events).toEqual(["entered:above:90", "cleared:above:81"]);

    await running.stop();
    mock.updateCard(climate, { out: { humid: 95 } });
    await sleep(100);
    expect(events).toHaveLength(2);
  });

  it("validates its options", () => {
    expect(() => onThreshold({ field: "state.out.humid" }, () => {})).toThrow(/above, below/);
    expect(() => onThreshold({ field: "x", above: 1, below: 2 }, () => {})).toThrow(/less than/);
    expect(() => onThreshold({ field: "x", above: 1, hysteresis: -1 }, () => {})).toThrow(/hysteresis/);
  });
});

describe("onHealthChange and onCardChange", () => {
  it("reports health transitions and field changes with context", async () => {
    const health: string[] = [];
    const changes: string[] = [];
    let setupSawCards = 0;
    const app = defineApp({
      name: "watch",
      setup: (ctx) => {
        setupSawCards = ctx.site().live.size;
      },
      triggers: [
        onHealthChange({ category: "monitor" }, ({ card, priorHealth, health: now }) => {
          health.push(`${card.config.title}:${priorHealth}->${now}`);
        }),
        onCardChange({ cardId: fogger, fields: ["state.in.value"] }, (card, prior, ctx) => {
          changes.push(`${ctx.site.name}:${prior?.state.in.value}->${card.state.in.value}:${ctx.changed.join(",")}`);
        }),
      ],
    });
    running = await runApp(app, { client, logger: captureLogger(), handleSignals: false });
    expect(setupSawCards).toBe(5);

    mock.updateCard(climate, { out: { health: "alert" } });
    await client.site().cards.setInput(fogger, { value: 30 });
    await waitFor(() => health.length === 1 && changes.length === 1);
    expect(health).toEqual(["Greenhouse 1 Climate:ok->alert"]);
    expect(changes).toEqual(["main:0->30:state.in.value"]);
  });
});

describe("runApp", () => {
  it("loads envos.json, logs startup, and closes its own client on stop", async () => {
    const dir = await tempDir();
    await writeFile(join(dir, "envos.json"), JSON.stringify({ sites: { main: { url: mock.url, auth: "view" } } }));
    const log = captureLogger();
    const app = defineApp({ name: "from-config", triggers: [onCardChange({}, () => {})] });

    const started = await runApp(app, { cwd: dir, env: { ENVOS_MAIN_TOKEN: mock.token }, logger: log, handleSignals: false });
    expect(log.entries).toContainEqual(expect.objectContaining({ message: "app started", fields: expect.objectContaining({ app: "from-config" }) }));
    expect(started.client.site().live.connected).toBe(true);

    await started.stop();
    await started.done;
    expect(started.client.site().live.connected).toBe(false);
  });

  it("closes connections when setup fails", async () => {
    const app = defineApp({
      name: "broken",
      triggers: [onCardChange({}, () => {})],
      setup: () => {
        throw new Error("setup failed");
      },
    });
    const own = new EnvosClient({ sites: { main: { url: mock.url, token: mock.token, auth: "view" } } });
    await expect(runApp(app, { client: own, logger: captureLogger(), handleSignals: false })).rejects.toThrow("setup failed");
    await own.close();
  });
});
