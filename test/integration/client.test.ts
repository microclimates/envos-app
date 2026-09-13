import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  BadRequestError,
  ConfigError,
  EnvosClient,
  EnvosSite,
  NotConnectedError,
  type AuditEntry,
  type Card,
  type ConnectionState,
} from "../../src/index.js";
import { SAMPLE_IDS, cardFixture, sampleSite, startMockEnvos, waitForCard, type MockEnvos } from "../../src/testing/index.js";
import { captureLogger, waitFor } from "../helpers.js";

const { climate, fogger, recipe, relays, weatherStation } = SAMPLE_IDS;

let mock: MockEnvos;
let client: EnvosClient;
let site: EnvosSite;

beforeEach(async () => {
  mock = await startMockEnvos({ cards: sampleSite() });
  client = new EnvosClient({ sites: { main: { url: mock.url, token: mock.token, auth: "config" } } });
  site = client.site();
});

afterEach(async () => {
  await client.close();
  await mock.close();
});

describe("reading", () => {
  it("checks health without a token", async () => {
    const anonymous = new EnvosSite({ name: "anon", url: mock.url, auth: "view" });
    expect(await anonymous.health()).toEqual({ envosVersion: "2026.9.0" });
  });

  it("lists cards with a server-side filter", async () => {
    const monitors = await site.cards.list({ filter: 'component.category="monitor"' });
    expect(monitors.map((c) => c.id)).toEqual([climate]);
    expect(monitors[0]).toEqual({
      id: climate,
      component: { id: "mcc-multi-climate", category: "monitor", mfr: "Microclimates", model: "Multi-Climate" },
      config: { title: "Greenhouse 1 Climate", zone: "Greenhouse 1", tags: ["Climate Sensors", "Temperature", "Humidity"] },
      state: { out: { running: true, health: "ok" } },
    });
  });

  it("projects fields with include", async () => {
    const cards = await site.cards.list({ include: ["id", "config.title"] });
    expect(cards).toContainEqual({ id: fogger, config: { title: "Greenhouse 1 Fogger" } });
  });

  it("gets one card or several", async () => {
    const card = await site.cards.get(climate);
    expect(card.component.outputs).toHaveLength(3);
    const many = await site.cards.getMany([fogger, climate]);
    expect(many.map((c) => c.id)).toEqual([fogger, climate]);
  });

  it("maps errors to typed codes", async () => {
    await expect(site.cards.get("missing.card")).rejects.toMatchObject({ code: "ENVOS_NOT_FOUND", status: 404 });
    const wrongToken = new EnvosSite({ name: "bad", url: mock.url, token: "wrong", auth: "view" });
    await expect(wrongToken.cards.list()).rejects.toMatchObject({ code: "ENVOS_AUTH", status: 302 });
    await expect(site.history.series(climate, { metrics: ["nope"] })).rejects.toBeInstanceOf(BadRequestError);
  });

  it("validates arguments before sending", async () => {
    await expect(site.history.series(climate, { period: "yesterday" as never })).rejects.toThrow(/Unknown period/);
    await expect(site.cards.get("")).rejects.toThrow(TypeError);
    await expect(site.cards.get("a,b")).rejects.toThrow(/getMany/);
  });

  it("reads history, summaries and CSV", async () => {
    const metrics = await site.history.metrics(climate);
    // Like EnvOS, every numeric and boolean output is retained, including `running`.
    expect(metrics.map((m) => m.name)).toEqual(["running", "temp", "humid", "vpd"]);
    expect(metrics.find((m) => m.name === "temp")).toMatchObject({ label: "Temperature", unit: "°F", dataType: "num" });
    expect(metrics.find((m) => m.name === "running")).toMatchObject({ dataType: "bool" });

    const series = await site.history.series(climate, { period: "last_24h", metrics: ["humid"] });
    expect(series.metrics).toEqual(["humid"]);
    expect(series.data[0]).toMatchObject({ humid: 71 });
    expect(series).not.toHaveProperty("status");

    const summary = await site.history.summary(climate, { metrics: ["temp"] });
    expect(summary.summaries.temp).toMatchObject({ current: 77.4, unit: "°F" });
    expect(summary.narrative).toContain("Temperature");

    expect(await site.history.seriesCsv(climate, { metrics: ["humid"] })).toMatch(/^timestamp,humid\n/);
  });

  it("reads and exports event logs", async () => {
    const withEvents = await startMockEnvos({
      cards: sampleSite(),
      events: {
        [climate]: [
          { timestamp: "2026-09-01T10:00:00Z", level: "info", event: "state_change", source: "Loren", message: "humid 70 to 71" },
          { timestamp: "2026-09-01T11:00:00Z", level: "error", event: "alert", source: "Greenhouse 1 Climate", message: "sensor offline" },
        ],
      },
    });
    const s = new EnvosSite({ name: "ev", url: withEvents.url, token: withEvents.token, auth: "view" });
    try {
      const log = await s.events.list(climate, { level: "error" });
      expect(log.count).toBe(1);
      expect(log.entries[0]?.message).toBe("sensor offline");
      expect(await s.events.export(climate, "text")).toContain("[state_change] [Loren] humid 70 to 71");
    } finally {
      await withEvents.close();
    }
  });

  it("reads the wire graph and schemas", async () => {
    const wires = await site.wires.list({ card: climate });
    expect(wires.map((w) => `${w.from.title} -> ${w.to.title}`).sort()).toEqual([
      "Greenhouse 1 Climate -> Greenhouse 1 Recipe",
      "Weather Station -> Greenhouse 1 Climate",
    ]);
    expect((await site.schemas.get(climate))["x-class"]).toBe("mcc-multi-climate");
    expect(await site.schemas.getMany([climate, fogger])).toHaveLength(2);
    expect(Object.keys(await site.schemas.list())).toHaveLength(5);
  });
});

describe("writing", () => {
  it("sends inputs and reports them queued", async () => {
    const result = await site.cards.setInput(fogger, { value: 40 });
    expect(result).toMatchObject({ site: "main", op: "input", cardId: fogger, queued: true, dryRun: false, envosVersion: "2026.9.0" });
    expect(mock.writes).toEqual([expect.objectContaining({ op: "input", cardId: fogger, body: { value: 40 } })]);
    expect(mock.card(fogger).state.in.value).toBe(40);
  });

  it("changes config and runs tasks", async () => {
    await site.cards.setConfig(climate, { notes: "Replaced sensor" });
    await site.cards.runTask(recipe, { key: "boost", name: "Humidity Boost", inputs: { mins: 5 } });
    await site.cards.setRunning(fogger, false);
    expect(mock.writes.map((w) => w.op)).toEqual(["config", "run", "input"]);
    expect(mock.card(climate).config.notes).toBe("Replaced sensor");
    expect(mock.card(fogger).state.out.running).toBe(false);
  });

  it("blocks writes above the declared level without sending anything", async () => {
    const viewer = new EnvosSite({ name: "viewer", url: mock.url, token: mock.token, auth: "view" });
    await expect(viewer.cards.setInput(fogger, { value: 1 })).rejects.toMatchObject({
      code: "ENVOS_WRITE_DENIED",
      reason: "auth",
      required: "control",
      granted: "view",
    });
    const controller = new EnvosSite({ name: "controller", url: mock.url, token: mock.token, auth: "control" });
    await expect(controller.cards.setConfig(fogger, { title: "x" })).rejects.toMatchObject({ required: "config" });
    expect(mock.writes).toHaveLength(0);
    expect(mock.requests.filter((r) => r.method !== "GET")).toHaveLength(0);
  });

  it("surfaces a server denial when the token is weaker than declared", async () => {
    const weak = await startMockEnvos({ cards: sampleSite(), auth: "view" });
    const s = new EnvosSite({ name: "weak", url: weak.url, token: weak.token, auth: "control" });
    try {
      await expect(s.cards.setInput(fogger, { value: 1 })).rejects.toMatchObject({ code: "ENVOS_AUTH", status: 403 });
    } finally {
      await weak.close();
    }
  });

  it("audits dry runs without sending", async () => {
    const entries: AuditEntry[] = [];
    const dry = new EnvosSite({
      name: "dry",
      url: mock.url,
      token: mock.token,
      auth: "control",
      dryRun: true,
      audit: [{ record: (entry) => void entries.push(entry) }],
    });
    expect(await dry.cards.queueTask(recipe, "Humidity Boost")).toMatchObject({ dryRun: true, queued: false });
    expect(mock.writes).toHaveLength(0);
    expect(entries).toEqual([
      expect.objectContaining({ site: "dry", outcome: "dry-run", op: "input", body: { queueTask: "Humidity Boost" } }),
    ]);
  });

  it("rejects patches wrapped in their section name", async () => {
    await expect(site.cards.setConfig(climate, { config: { title: "x" } })).rejects.toThrow(/bare fields/);
    await expect(site.cards.setInput(climate, {})).rejects.toThrow(/non-empty/);
    await expect(site.cards.runTask(recipe, { name: "no key" } as never)).rejects.toThrow(/key/);
  });

  it("applies the device write policy to known device cards", async () => {
    const strict = new EnvosSite({ name: "strict", url: mock.url, token: mock.token, auth: "control", deviceWrites: "deny" });
    await strict.connect();
    try {
      await expect(strict.cards.setInput(relays, { "relay-k1": true })).rejects.toMatchObject({ reason: "device-policy" });
      await expect(strict.cards.setInput(fogger, { value: 10 })).resolves.toMatchObject({ queued: true });
    } finally {
      await strict.close();
    }
  });
});

describe("live", () => {
  it("loads every card and component on connect", async () => {
    expect(() => site.live.get(climate)).toThrow(NotConnectedError);
    await site.connect();
    expect(site.live.connected).toBe(true);
    expect(site.live.size).toBe(5);
    expect(site.components.size).toBe(5);
    expect(site.live.get(climate)?.component.outputs).toHaveLength(3);
    expect(site.live.list({ category: "device" }).map((c) => c.id).sort()).toEqual([weatherStation, relays].sort());
  });

  it("delivers changes with the prior card and changed paths", async () => {
    await site.connect();
    const seen: unknown[] = [];
    site.onCardChange(
      (card, prior, info) => void seen.push({ humid: card.state.out.humid, prior: prior?.state.out.humid, changed: info.changed }),
      { cardId: climate },
    );
    mock.updateCard(climate, { out: { humid: 88 } });
    await waitFor(() => seen.length === 1);
    expect(seen[0]).toEqual({ humid: 88, prior: 71, changed: ["state.out.humid"] });
  });

  it("filters by field", async () => {
    await site.connect();
    const temps: unknown[] = [];
    site.onCardChange((card) => void temps.push(card.state.out.temp), { fields: ["state.out.temp"] });
    mock.updateCard(climate, { out: { humid: 60 } });
    mock.updateCard(climate, { out: { temp: 81 } });
    await waitFor(() => temps.length > 0);
    expect(temps).toEqual([81]);
  });

  it("gives each handler its own copy, so one cannot change the component for others", async () => {
    await site.connect();
    site.onCardChange((card) => {
      card.component.outputs!.length = 0;
      card.component.id = "munged";
    });
    let second: Card | undefined;
    site.onCardChange((card) => {
      second = card;
    });
    mock.updateCard(climate, { out: { temp: 80 } });
    await waitFor(() => second);
    expect(second!.component.id).toBe("mcc-multi-climate");
    expect(second!.component.outputs).toHaveLength(3);
    expect(site.live.get(climate)!.component.outputs).toHaveLength(3);
  });

  it("reflects the site's response to a write", async () => {
    await site.connect();
    await site.cards.setInput(fogger, { value: 40 });
    const card = await waitForCard(site, fogger, (c) => c.state.in.value === 40);
    expect(card.state.in.value).toBe(40);
  });

  it("sees cards added to the site", async () => {
    await site.connect();
    const added: Array<string | undefined> = [];
    site.onCardChange((card, prior) => {
      if (!prior) added.push(card.id);
    });
    mock.addCard(cardFixture({ id: "new.card", category: "monitor", title: "New Sensor" }));
    await waitFor(() => added.length === 1);
    expect(added).toEqual(["new.card"]);
    expect(site.live.size).toBe(6);
  });

  it("catches up on changes missed while disconnected", async () => {
    await site.connect();
    const temps: unknown[] = [];
    const states: ConnectionState[] = [];
    site.onCardChange((card) => void temps.push(card.state.out.temp), { cardId: climate });
    site.onConnectionChange((state) => void states.push(state));

    mock.dropConnections();
    await waitFor(() => states.includes("reconnecting"));
    mock.updateCard(climate, { out: { temp: 90 } }); // nobody is connected to hear this
    await waitFor(() => temps.includes(90), 6000);
    expect(states).toContain("open");
  }, 10_000);

  it("rejects a bad token when connecting", async () => {
    const bad = new EnvosSite({ name: "bad", url: mock.url, token: "wrong", auth: "view" });
    await expect(bad.connect()).rejects.toMatchObject({ code: "ENVOS_AUTH" });
  });

  it("logs handler failures instead of breaking the stream", async () => {
    const log = captureLogger();
    const s = new EnvosSite({ name: "logged", url: mock.url, token: mock.token, auth: "view", logger: log });
    await s.connect();
    try {
      s.onCardChange(() => {
        throw new Error("boom");
      });
      s.onCardChange(async () => {
        throw new Error("async boom");
      });
      let delivered = false;
      s.onCardChange(() => {
        delivered = true;
      });
      mock.updateCard(climate, { out: { temp: 70 } });
      await waitFor(() => log.entries.filter((e) => e.level === "error").length === 2);
      expect(delivered).toBe(true);
      expect(log.entries.find((e) => e.fields.error === "boom")?.fields.site).toBe("logged");
    } finally {
      await s.close();
    }
  });
});

describe("EnvosClient", () => {
  it("reads tokens from the environment and picks the only site", async () => {
    const c = new EnvosClient({ sites: { main: { url: mock.url, auth: "view" } }, env: { ENVOS_MAIN_TOKEN: mock.token } });
    expect(await c.site().cards.list()).toHaveLength(5);
  });

  it("fails fast without a token", () => {
    expect(() => new EnvosClient({ sites: { main: { url: mock.url, auth: "view" } }, env: {} })).toThrow(ConfigError);
  });

  it("asks for a name when several sites are configured", () => {
    const c = new EnvosClient({
      sites: { a: { url: mock.url, token: "t", auth: "view" }, b: { url: mock.url, token: "t", auth: "view" } },
    });
    expect(() => c.site()).toThrow(/say which one/);
    expect(() => c.site("zzz")).toThrow(/Configured sites: a, b/);
    expect(c.site("b").name).toBe("b");
  });

  it("audits writes to the logger by default", async () => {
    const log = captureLogger();
    const c = new EnvosClient({ sites: { main: { url: mock.url, token: mock.token, auth: "control" } }, logger: log });
    await c.site().cards.setInput(fogger, { value: 5 });
    expect(log.entries).toContainEqual(
      expect.objectContaining({ message: "write", fields: expect.objectContaining({ outcome: "sent", cardId: fogger }) }),
    );
  });
});
