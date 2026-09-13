// Read-only checks against a real EnvOS site. Skipped unless ENVOS_LIVE_URL and ENVOS_LIVE_TOKEN
// are set. Use a view-level token: nothing here writes.
//
//   ENVOS_LIVE_URL=https://c1234-abcd.microclimates.com ENVOS_LIVE_TOKEN=... npm run test:live

import { afterAll, describe, expect, it } from "vitest";
import { EnvosSite } from "../../src/index.js";

const url = process.env.ENVOS_LIVE_URL;
const token = process.env.ENVOS_LIVE_TOKEN;

describe.skipIf(!url || !token)("live EnvOS site", () => {
  const site = new EnvosSite({ name: "live", url: url ?? "https://example.invalid", token, auth: "view" });
  afterAll(() => site.close());

  it("answers health", async () => {
    expect((await site.health()).envosVersion).toMatch(/\S/);
  });

  it("lists cards and reads one in full", async () => {
    const cards = await site.cards.list();
    expect(cards.length).toBeGreaterThan(0);
    const card = await site.cards.get(cards[0]!.id);
    expect(card.component.id).toBe(cards[0]!.component.id);
    expect(card.state.out).toBeTypeOf("object");
  });

  it("reads history metadata and a summary for a monitor", async () => {
    const [monitor] = await site.cards.list({ filter: 'component.category="monitor"' });
    if (!monitor) return;
    const metrics = await site.history.metrics(monitor.id);
    const summary = await site.history.summary(monitor.id, { period: "last_1h", metrics: metrics.slice(0, 2).map((m) => m.name) });
    expect(typeof summary.narrative).toBe("string");
  });

  it("opens the live stream and receives the card snapshot", async () => {
    await site.connect();
    expect(site.live.size).toBeGreaterThan(0);
    const [first] = site.live.list();
    expect(first?.component.id).toBeTruthy();
  }, 30_000);
});
