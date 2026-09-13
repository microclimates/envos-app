import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { WebSocketServer, type WebSocket } from "ws";
import { WRITE_REQUIREMENTS, authAllows, type AuthLevel, type WriteOp } from "../model/auth.js";
import {
  PERIODS,
  type Card,
  type CardSchema,
  type Component,
  type EventLogEntry,
  type HistoryRow,
  type Metric,
  type MetricSummary,
  type Wire,
} from "../model/types.js";
import { topicMatches } from "../client/transport/comms-socket.js";
import { LIVE_STREAM_PATH } from "../client/url.js";
import { getPath, isPlainObject } from "../util/object.js";

const API = "/api/v2";
const COMMS = LIVE_STREAM_PATH;
const LEGAL = "Copyright (c) 2026 Microclimates, Inc.";
const INVALID = Symbol("invalid");

export interface MockCardHistory {
  /** Retained metrics. Default: every numeric or boolean `state.out` field. */
  metrics?: Metric[];
  /** Rows returned by history queries (returned as given, not filtered by time). */
  data: HistoryRow[];
}

export interface MockEnvosOptions {
  /** Cards on the fake site. See `sampleSite()` and `cardFixture()`. */
  cards?: Card[];
  /** The token the server accepts. Default `"test-token"`. */
  token?: string;
  /** The authority of that token. Default `"admin"`. */
  auth?: AuthLevel;
  envosVersion?: string;
  history?: Record<string, MockCardHistory>;
  events?: Record<string, EventLogEntry[]>;
  /**
   * Simulate a card's logic: called after an input write, returning `state.out` changes.
   * By default only `running` is echoed to `state.out`.
   */
  onInput?: (card: Card, input: Record<string, unknown>) => Record<string, unknown> | void;
}

export interface MockWrite {
  op: WriteOp;
  cardId: string;
  body: unknown;
  time: string;
}

export interface CardPatch {
  config?: Record<string, unknown>;
  in?: Record<string, unknown>;
  out?: Record<string, unknown>;
}

export interface MockEnvos {
  /** Pass as the site `url`. */
  readonly url: string;
  readonly token: string;
  /** Every accepted write, in order. */
  readonly writes: MockWrite[];
  /** Every HTTP request received. */
  readonly requests: Array<{ method: string; path: string; query: string }>;
  /** A copy of a card as the server holds it. */
  card(id: string): Card;
  cards(): Card[];
  /** Change a card the way its own logic would, and publish the change to live clients. */
  updateCard(id: string, patch: CardPatch): Card;
  addCard(card: Card): void;
  removeCard(id: string): void;
  /** Drop every live connection, to exercise reconnects. */
  dropConnections(): void;
  readonly connectionCount: number;
  close(): Promise<void>;
}

/**
 * Start a fake EnvOS site on localhost: the REST API under `/api/v2` and the live stream, with
 * the same envelopes, auth behavior and topics.
 *
 * Differences from a real site: filters support `AND` only; history rows are returned as
 * given; cards have no logic beyond `onInput`.
 *
 * @example
 * const mock = await startMockEnvos({ cards: sampleSite() });
 * const client = new EnvosClient({ sites: { main: { url: mock.url, token: mock.token, auth: "control" } } });
 */
export async function startMockEnvos(options: MockEnvosOptions = {}): Promise<MockEnvos> {
  const token = options.token ?? "test-token";
  const auth = options.auth ?? "admin";
  const envosVersion = options.envosVersion ?? "2026.9.0";
  const cards = new Map<string, Card>();
  for (const card of options.cards ?? []) cards.set(card.id, structuredClone(card));
  const writes: MockWrite[] = [];
  const requests: MockEnvos["requests"] = [];
  const clients = new Map<WebSocket, Set<string>>();

  const envelope = (extra: Record<string, unknown> = {}) => ({
    status: "ok",
    envos_version: envosVersion,
    legal: LEGAL,
    ...extra,
  });
  const errorBody = (code: number, error: string) => ({
    status: "error",
    code,
    error,
    envos_version: envosVersion,
    legal: LEGAL,
  });

  // ── live stream ──────────────────────────────────────────────────────────
  const retained = (): Record<string, unknown> => {
    const components = new Map<string, Component>();
    for (const card of cards.values()) components.set(card.component.id, card.component);
    return {
      "hmi/cards": structuredClone(Object.fromEntries(cards)),
      "hmi/components": structuredClone([...components.values()]),
    };
  };
  const sendTo = (ws: WebSocket, topic: string, data: unknown) => ws.send(JSON.stringify([{ topic, data }]));
  const publish = (topic: string, data: unknown) => {
    for (const [ws, subs] of clients) {
      if ([...subs].some((pattern) => topicMatches(pattern, topic))) sendTo(ws, topic, data);
    }
  };
  const publishCard = (card: Card, prior: Card) => {
    const topic = `hmi/card/${card.id}`;
    publish(topic, { topic, payload: structuredClone(card), priorCard: prior });
  };
  const publishSnapshot = () => publish("hmi/cards", retained()["hmi/cards"]);

  // ── HTTP ─────────────────────────────────────────────────────────────────
  const server = createServer((req, res) => {
    handle(req, res).catch((err: unknown) => {
      if (!res.headersSent) json(res, 500, errorBody(500, String(err)));
    });
  });

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? "/", "http://mock");
    const method = req.method ?? "GET";
    requests.push({ method, path: url.pathname, query: url.search });

    if (!url.pathname.startsWith(API)) return json(res, 404, errorBody(404, "Not found"));
    const route = url.pathname.slice(API.length) || "/";
    const q = url.searchParams;

    if (method === "GET" && route === "/health") return json(res, 200, envelope());
    if (req.headers.authorization !== `Bearer ${token}`) {
      res.writeHead(302, { location: "https://www.microclimates.com/" });
      res.end();
      return;
    }

    const body = method === "GET" ? undefined : await readJson(req);
    if (body === INVALID) return json(res, 400, errorBody(400, "Request body is not valid JSON"));

    const cardOr404 = (id: string): Card | undefined => {
      const card = cards.get(id);
      if (!card) json(res, 404, errorBody(404, `Card with ID "${id}" not found`));
      return card;
    };
    const unknownParam = (allowed: string[]): boolean => {
      for (const key of q.keys()) {
        if (!allowed.includes(key)) {
          json(res, 400, errorBody(400, `Unknown query parameter "${key}". Allowed: ${allowed.join(", ") || "none"}`));
          return true;
        }
      }
      return false;
    };
    let m: RegExpMatchArray | null;

    if (method === "GET" && route === "/cards") {
      if (unknownParam(["filter", "include"])) return;
      let list: unknown[] = [...cards.values()].map(summarize);
      const filter = q.get("filter");
      if (filter) {
        const predicate = parseFilter(filter);
        if (typeof predicate === "string") return json(res, 400, errorBody(400, predicate));
        list = list.filter(predicate);
      }
      return json(res, 200, envelope({ cards: project(list, q.get("include")) }));
    }

    if (method === "GET" && (m = route.match(/^\/cards\/([^/]+)$/))) {
      if (unknownParam(["include"])) return;
      const found: Card[] = [];
      for (const id of decodeURIComponent(m[1] as string).split(",")) {
        const card = cardOr404(id);
        if (!card) return;
        found.push(structuredClone(card));
      }
      return json(res, 200, envelope({ cards: project(found, q.get("include")) }));
    }

    if (method === "PUT" && (m = route.match(/^\/cards\/([^/]+)\/(config|input)$/))) {
      return write(res, m[2] as "config" | "input", decodeURIComponent(m[1] as string), body);
    }
    if (method === "POST" && (m = route.match(/^\/cards\/([^/]+)\/run$/))) {
      return write(res, "run", decodeURIComponent(m[1] as string), body);
    }

    if (method === "GET" && route === "/schemas") {
      if (unknownParam([])) return;
      return json(res, 200, envelope({ schemas: Object.fromEntries([...cards.values()].map((c) => [c.id, schemaFor(c)])) }));
    }
    if (method === "GET" && (m = route.match(/^\/schemas\/([^/]+)$/))) {
      if (unknownParam([])) return;
      const ids = decodeURIComponent(m[1] as string).split(",");
      const schemas: CardSchema[] = [];
      for (const id of ids) {
        const card = cardOr404(id);
        if (!card) return;
        schemas.push(schemaFor(card));
      }
      return json(res, 200, envelope({ schemas: ids.length === 1 ? schemas[0] : schemas }));
    }

    if (method === "GET" && (m = route.match(/^\/cards\/([^/]+)\/history\/metrics$/))) {
      if (unknownParam([])) return;
      const card = cardOr404(decodeURIComponent(m[1] as string));
      if (!card) return;
      return json(res, 200, envelope({ id: card.id, metrics: metricsFor(card) }));
    }

    if (method === "GET" && (m = route.match(/^\/cards\/([^/]+)\/history(\/summary)?$/))) {
      const isSummary = Boolean(m[2]);
      if (unknownParam(isSummary ? ["from", "to", "period", "metrics"] : ["from", "to", "interval", "metrics", "period", "format"])) {
        return;
      }
      const card = cardOr404(decodeURIComponent(m[1] as string));
      if (!card) return;
      const window = resolveWindow(q);
      if (typeof window === "string") return json(res, 400, errorBody(400, window));
      const available = metricsFor(card).map((metric) => metric.name);
      const requested = q.get("metrics")?.split(",").map((s) => s.trim()).filter(Boolean);
      const selected = requested ? requested.filter((name) => available.includes(name)) : available;
      if (requested && selected.length === 0) {
        return json(res, 400, errorBody(400, `None of the requested metrics are kept for this card. Available: ${available.join(", ")}`));
      }
      const rows = (options.history?.[card.id]?.data ?? [currentRow(card, available)]).map((row) => {
        const out: HistoryRow = { t: row.t };
        for (const name of selected) if (name in row) out[name] = row[name] ?? null;
        return out;
      });

      if (isSummary) {
        const summaries = Object.fromEntries(selected.map((name) => [name, summarizeMetric(card, name, rows)]));
        return json(
          res,
          200,
          envelope({ id: card.id, ...window, metrics: selected, summaries, narrative: narrate(summaries) }),
        );
      }
      if (q.get("format") === "csv") {
        const lines = [["timestamp", ...selected].join(",")];
        for (const row of rows) lines.push([row.t, ...selected.map((name) => row[name] ?? "")].join(","));
        return text(res, "text/csv", lines.join("\n") + "\n");
      }
      return json(
        res,
        200,
        envelope({ id: card.id, ...window, interval: q.get("interval") ?? "900s", points: rows.length, metrics: selected, data: rows }),
      );
    }

    if (method === "GET" && (m = route.match(/^\/cards\/([^/]+)\/eventlog$/))) {
      if (unknownParam(["from", "to", "level", "limit", "period", "format"])) return;
      const card = cardOr404(decodeURIComponent(m[1] as string));
      if (!card) return;
      const window = resolveWindow(q);
      if (typeof window === "string") return json(res, 400, errorBody(400, window));
      let entries = [...(options.events?.[card.id] ?? [])];
      const limit = Number(q.get("limit") ?? 1000);
      entries = entries.slice(-limit);
      const level = q.get("level");
      if (level) entries = entries.filter((entry) => entry.level === level);
      const format = q.get("format");
      if (format === "csv") {
        const lines = ["timestamp,level,event,source,message"];
        for (const e of entries) lines.push([e.timestamp, e.level, e.event, e.source, JSON.stringify(e.message)].join(","));
        return text(res, "text/csv", lines.join("\n") + "\n");
      }
      if (format === "text") {
        return text(
          res,
          "text/plain",
          entries.map((e) => `${e.timestamp} [${e.level}] [${e.event}] [${e.source}] ${e.message}`).join("\n"),
        );
      }
      return json(res, 200, envelope({ id: card.id, ...window, count: entries.length, entries }));
    }

    if (method === "GET" && route === "/wires") {
      if (unknownParam(["from", "to", "card"])) return;
      const endpoint = (id: string) => {
        const card = cards.get(id);
        return { id, title: card?.config.title ?? id, category: card?.component.category ?? "" };
      };
      let wires: Wire[] = [];
      for (const card of cards.values()) {
        for (const wire of card.config.wires ?? []) {
          wires.push({ ...wire, from: endpoint(wire.from), to: endpoint(wire.to) });
        }
      }
      const from = q.get("from");
      const to = q.get("to");
      const touching = q.get("card");
      if (from) wires = wires.filter((w) => w.from.id === from);
      if (to) wires = wires.filter((w) => w.to.id === to);
      if (touching) wires = wires.filter((w) => w.from.id === touching || w.to.id === touching);
      return json(res, 200, envelope({ count: wires.length, wires }));
    }

    return json(res, 404, errorBody(404, `No route for ${method} ${route}`));
  }

  function write(res: ServerResponse, op: WriteOp, id: string, body: unknown): void {
    const required = WRITE_REQUIREMENTS[op];
    if (!authAllows(auth, required)) {
      return json(res, 403, errorBody(403, `This token has "${auth}" authority; ${op} requires "${required}"`));
    }
    const card = cards.get(id);
    if (!card) return json(res, 404, errorBody(404, `Card with ID "${id}" not found`));
    const valid = op === "run" ? isPlainObject(body) || Array.isArray(body) : isPlainObject(body);
    if (!valid) return json(res, 400, errorBody(400, "Body must be a JSON object"));

    writes.push({ op, cardId: id, body: structuredClone(body), time: new Date().toISOString() });
    if (op === "run" || !isPlainObject(body)) return json(res, 200, envelope());

    const prior = structuredClone(card);
    if (op === "config") {
      Object.assign(card.config, body);
    } else {
      Object.assign(card.state.in, body);
      if (typeof body.running === "boolean") card.state.out.running = body.running;
      const out = options.onInput?.(structuredClone(card), structuredClone(body));
      if (out) Object.assign(card.state.out, out);
    }
    publishCard(card, prior);
    json(res, 200, envelope());
  }

  // ── WebSocket upgrade ────────────────────────────────────────────────────
  const wss = new WebSocketServer({ noServer: true });
  server.on("upgrade", (req, socket, head) => {
    const path = new URL(req.url ?? "/", "http://mock").pathname;
    if (path !== COMMS) {
      socket.end("HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n");
      return;
    }
    if (req.headers.authorization !== `Bearer ${token}`) {
      socket.end("HTTP/1.1 302 Found\r\nLocation: https://www.microclimates.com/\r\nConnection: close\r\n\r\n");
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      const subs = new Set<string>();
      clients.set(ws, subs);
      ws.on("message", (raw) => {
        let msg: unknown;
        try {
          msg = JSON.parse(raw.toString());
        } catch {
          return;
        }
        if (!isPlainObject(msg) || typeof msg.subscribe !== "string") return;
        subs.add(msg.subscribe);
        for (const [topic, data] of Object.entries(retained())) {
          if (topicMatches(msg.subscribe, topic)) sendTo(ws, topic, data);
        }
      });
      ws.on("close", () => clients.delete(ws));
      ws.on("error", () => {});
    });
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;

  return {
    url: `http://127.0.0.1:${port}`,
    token,
    writes,
    requests,
    card(id) {
      const card = cards.get(id);
      if (!card) throw new Error(`Mock site has no card ${id}`);
      return structuredClone(card);
    },
    cards() {
      return structuredClone([...cards.values()]);
    },
    updateCard(id, patch) {
      const card = cards.get(id);
      if (!card) throw new Error(`Mock site has no card ${id}`);
      const prior = structuredClone(card);
      if (patch.config) Object.assign(card.config, patch.config);
      if (patch.in) Object.assign(card.state.in, patch.in);
      if (patch.out) Object.assign(card.state.out, patch.out);
      publishCard(card, prior);
      return structuredClone(card);
    },
    addCard(card) {
      cards.set(card.id, structuredClone(card));
      publishSnapshot();
    },
    removeCard(id) {
      cards.delete(id);
      publishSnapshot();
    },
    dropConnections() {
      for (const ws of clients.keys()) ws.terminate();
    },
    get connectionCount() {
      return clients.size;
    },
    async close() {
      for (const ws of clients.keys()) ws.terminate();
      wss.close();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

// ── helpers ────────────────────────────────────────────────────────────────

function json(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
}

function text(res: ServerResponse, type: string, body: string): void {
  res.writeHead(200, { "content-type": `${type}; charset=utf-8`, "cache-control": "no-store" });
  res.end(body);
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  const raw = Buffer.concat(chunks).toString("utf8");
  if (!raw) return undefined;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return INVALID;
  }
}

function summarize(card: Card): unknown {
  const { component, config, state } = card;
  return JSON.parse(
    JSON.stringify({
      id: card.id,
      component: { id: component.id, category: component.category, mfr: component.mfr, model: component.model },
      config: { title: config.title, subTitle: config.subTitle, zone: config.zone, tags: config.tags },
      state: { out: { running: state.out.running, health: state.out.health } },
    }),
  ) as unknown;
}

function project<T>(items: T[], include: string | null): unknown[] {
  if (!include) return items;
  const paths = include.split(",").map((p) => p.trim()).filter(Boolean);
  return items.map((item) => {
    const out: Record<string, unknown> = {};
    for (const path of paths) {
      const value = getPath(item, path);
      if (value === undefined) continue;
      let cursor = out;
      const keys = path.split(".");
      keys.forEach((key, i) => {
        if (i === keys.length - 1) cursor[key] = structuredClone(value);
        else cursor = (cursor[key] ??= {}) as Record<string, unknown>;
      });
    }
    return out;
  });
}

function parseFilter(expr: string): ((item: unknown) => boolean) | string {
  if (/\bOR\b|\bNOT\b|[()]/.test(expr)) {
    return "The mock EnvOS server supports only AND-joined comparisons (no OR, NOT or parentheses)";
  }
  const tests: Array<(item: unknown) => boolean> = [];
  for (const clause of expr.split(/\s+AND\s+/)) {
    const m = clause.match(/^\s*([\w.-]+)\s*(!=|<=|>=|=|<|>|:)\s*(.+?)\s*$/);
    if (!m) return `Cannot parse filter clause "${clause}"`;
    const field = m[1] as string;
    const op = m[2] as string;
    const raw = m[3] as string;
    const expected = /^".*"$/.test(raw) ? raw.slice(1, -1) : raw;
    tests.push((item) => compare(getPath(item, field), op, expected));
  }
  return (item) => tests.every((test) => test(item));
}

function compare(actual: unknown, op: string, expected: string): boolean {
  const loose = () => {
    if (typeof actual === "boolean") return (actual ? "1" : "0") === expected || String(actual) === expected;
    if (typeof actual === "number") return actual === Number(expected);
    return String(actual ?? "") === expected;
  };
  switch (op) {
    case ":":
      return (actual !== null && typeof actual === "object" ? JSON.stringify(actual) : String(actual ?? "")).includes(expected);
    case "=":
      return loose();
    case "!=":
      return !loose();
    default: {
      const a = Number(actual);
      const e = Number(expected);
      if (Number.isNaN(a) || Number.isNaN(e)) return false;
      if (op === "<") return a < e;
      if (op === "<=") return a <= e;
      if (op === ">") return a > e;
      return a >= e;
    }
  }
}

function resolveWindow(q: URLSearchParams): { from: string; to: string } | string {
  const period = q.get("period");
  const now = Date.now();
  if (period) {
    if (!(PERIODS as readonly string[]).includes(period)) {
      return `Unknown period "${period}". Valid periods: ${PERIODS.join(", ")}`;
    }
    const m = period.match(/^last_(\d+)(mo|m|h|d|y)$/) as RegExpMatchArray;
    const unit = { m: 60e3, h: 3600e3, d: 86400e3, mo: 30 * 86400e3, y: 365 * 86400e3 }[m[2] as "m"];
    return { from: new Date(now - Number(m[1]) * unit).toISOString(), to: new Date(now).toISOString() };
  }
  const from = q.get("from");
  const to = q.get("to");
  return {
    from: from ? new Date(from).toISOString() : new Date(now - 86400e3).toISOString(),
    to: to ? new Date(to).toISOString() : new Date(now).toISOString(),
  };
}

function metricsFor(card: Card): Metric[] {
  // Mirrors EnvOS: only numeric and boolean outputs are retained.
  return Object.entries(card.state.out)
    .filter(([, value]) => typeof value === "number" || typeof value === "boolean")
    .map(([name, value]) => {
      const def = card.component.outputs?.find((o) => o.key === name);
      const dataType = typeof value === "number" ? "num" : "bool";
      const metric: Metric = { name, metric: `card_${name}_${dataType}`, label: def?.label ?? name, dataType };
      if (def?.unit) metric.unit = def.unit;
      return metric;
    });
}

function currentRow(card: Card, names: string[]): HistoryRow {
  const row: HistoryRow = { t: new Date().toISOString() };
  for (const name of names) {
    const value = card.state.out[name];
    row[name] = typeof value === "boolean" ? Number(value) : (value as number);
  }
  return row;
}

function summarizeMetric(card: Card, name: string, rows: HistoryRow[]): MetricSummary {
  const values = rows.map((row) => row[name]).filter((v): v is number => typeof v === "number");
  const def = card.component.outputs?.find((o) => o.key === name);
  const round = (n: number) => Math.round(n * 100) / 100;
  if (values.length === 0) {
    return { label: def?.label ?? name, min: null, max: null, avg: null, current: null, count: 0, delta: null, trend: "stable" };
  }
  const avg = values.reduce((a, b) => a + b, 0) / values.length;
  const quarter = values.slice(0, Math.max(1, Math.floor(values.length / 4)));
  const firstQuarterAvg = quarter.reduce((a, b) => a + b, 0) / quarter.length;
  const current = values[values.length - 1] as number;
  const delta = current - firstQuarterAvg;
  const trend = Math.abs(delta) > Math.abs(avg) * 0.02 ? (delta > 0 ? "rising" : "falling") : "stable";
  const summary: MetricSummary = {
    label: def?.label ?? name,
    min: Math.min(...values),
    max: Math.max(...values),
    avg: round(avg),
    current,
    count: values.length,
    delta: round(delta),
    trend,
  };
  if (def?.unit) summary.unit = def.unit;
  return summary;
}

function narrate(summaries: Record<string, MetricSummary>): string {
  return Object.values(summaries)
    .filter((s) => s.count)
    .map((s) => {
      const u = s.unit ? ` ${s.unit}` : "";
      const direction = s.trend === "rising" ? "trending up" : s.trend === "falling" ? "trending down" : "steady";
      return `${s.label}: ranged from ${s.min}${u} to ${s.max}${u}, averaged ${s.avg}${u}, currently ${s.current}${u}, ${direction}.`;
    })
    .join(" ");
}

function schemaFor(card: Card): CardSchema {
  const props = (section: Record<string, unknown>) =>
    Object.fromEntries(
      Object.entries(section).map(([key, value]) => [
        key,
        { type: Array.isArray(value) ? "array" : value === null ? "null" : typeof value === "number" ? "number" : typeof value },
      ]),
    );
  return {
    title: card.config.title ?? card.id,
    description: `Instance of ${card.component.id}`,
    "x-class": card.component.id,
    "x-category": card.component.category,
    type: "object",
    properties: {
      id: { type: "string", const: card.id },
      config: {
        type: "object",
        "x-write": { method: "PUT", path: "/cards/{id}/config", body: "partial" },
        properties: props(card.config),
      },
      state: {
        type: "object",
        properties: {
          in: {
            type: "object",
            "x-write": { method: "PUT", path: "/cards/{id}/input", body: "partial" },
            properties: props(card.state.in),
          },
          out: { type: "object", readOnly: true, properties: props(card.state.out) },
        },
      },
    },
  };
}
