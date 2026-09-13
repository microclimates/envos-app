import { describe, expect, it } from "vitest";
import { CardStore, ComponentCache, isFullComponent, type Card } from "../../src/index.js";
import { cardFixture } from "../../src/testing/index.js";
import { diffPaths, getPath } from "../../src/util/object.js";
import { matchesSelector, touchesFields } from "../../src/client/selector.js";

const climate = (id: string, humid = 70): Card =>
  cardFixture({
    id,
    componentId: "mcc-multi-climate",
    category: "monitor",
    component: { outputs: [{ key: "humid", label: "Humidity", unit: "%" }] },
    title: `Climate ${id}`,
    zone: "GH1",
    tags: ["Humidity"],
    out: { humid },
  });

describe("ComponentCache", () => {
  it("hands out copies that cannot affect the cached definition", () => {
    const cache = new ComponentCache();
    cache.set(climate("a").component);
    const copy = cache.get("mcc-multi-climate");
    copy!.outputs!.push({ key: "extra" });
    copy!.category = "device";
    expect(cache.get("mcc-multi-climate")?.outputs).toHaveLength(1);
    expect(cache.peek("mcc-multi-climate")?.category).toBe("monitor");
    expect(Object.isFrozen(cache.peek("mcc-multi-climate"))).toBe(true);
  });

  it("ignores summaries and replaces only on a version change", () => {
    const cache = new ComponentCache();
    expect(cache.set({ id: "x", category: "monitor" })).toBe(false);
    expect(isFullComponent({ id: "x", category: "monitor" })).toBe(false);
    expect(cache.set({ id: "x", category: "monitor", activeVersion: "1" })).toBe(true);
    expect(cache.set({ id: "x", category: "monitor", activeVersion: "1", outputs: [] })).toBe(false);
    expect(cache.set({ id: "x", category: "monitor", activeVersion: "2" })).toBe(true);
  });
});

describe("CardStore", () => {
  it("stores one component per class and attaches a copy on every read", () => {
    const store = new CardStore();
    store.upsert(climate("a"));
    store.upsert(climate("b"));
    expect(store.components.size).toBe(1);

    const a = store.get("a")!;
    a.component.outputs!.length = 0;
    a.state.out.humid = 0;

    const b = store.get("b")!;
    expect(b.component.outputs).toHaveLength(1);
    expect(store.get("a")!.state.out.humid).toBe(70);
    expect(store.get("a")!.component.outputs).toHaveLength(1);
  });

  it("reports added, removed and changed cards with their prior state", () => {
    const store = new CardStore();
    store.replaceAll([climate("a", 70), climate("b", 70)]);
    const diff = store.replaceAll([climate("a", 75), climate("c")]);
    expect(diff.added).toEqual(["c"]);
    expect(diff.removed).toEqual(["b"]);
    expect(diff.changed.map((c) => [c.id, c.prior.state.out.humid])).toEqual([["a", 70]]);
    expect(store.ids().sort()).toEqual(["a", "c"]);
  });

  it("knows categories without copying", () => {
    const store = new CardStore();
    store.upsert(climate("a"));
    expect(store.category("a")).toBe("monitor");
    expect(store.category("zzz")).toBeUndefined();
  });
});

describe("object helpers", () => {
  it("diffs nested paths", () => {
    expect(diffPaths({ a: { b: 1, c: [1, 2] }, d: 1 }, { a: { b: 2, c: [1, 2] }, e: 1 }).sort()).toEqual(["a.b", "d", "e"]);
    expect(diffPaths({ a: [1] }, { a: [1, 2] })).toEqual(["a"]);
  });

  it("reads dotted paths", () => {
    expect(getPath({ state: { out: { temp: 3 } } }, "state.out.temp")).toBe(3);
    expect(getPath({ state: null }, "state.out.temp")).toBeUndefined();
  });
});

describe("selectors", () => {
  const card = climate("a");

  it("matches every given property", () => {
    expect(matchesSelector(card, {})).toBe(true);
    expect(matchesSelector(card, { category: ["monitor", "control"], zone: "GH1", tag: "Humidity" })).toBe(true);
    expect(matchesSelector(card, { componentId: "other" })).toBe(false);
    expect(matchesSelector(card, { where: (c) => c.state.out.humid === 70, cardId: ["a", "b"] })).toBe(true);
  });

  it("matches fields by prefix in either direction", () => {
    expect(touchesFields(["state.out.humid"], ["state.out.humid"])).toBe(true);
    expect(touchesFields(["state.out"], ["state.out.humid"])).toBe(true);
    expect(touchesFields(["state.out.humid.value"], ["state.out.humid"])).toBe(true);
    expect(touchesFields(["state.out.humidity"], ["state.out.humid"])).toBe(false);
    expect(touchesFields(["config.title"], undefined)).toBe(true);
  });
});
