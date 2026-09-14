/**
 * Developer-portal bindings: `import { OPERATIONS, envosAppSnippet } from "@microclimates/envos-app/portal"`.
 *
 * The EnvOS developer portal (https://go.microclimates.com/developer) shows code for each REST
 * operation. This module gives it the envos-app equivalent, so the portal and the SDK never
 * drift: a unit test fails whenever the EnvOS OpenAPI contract gains an operation that is
 * missing here, or this list names an SDK method that does not exist.
 *
 * Browser-safe: no Node.js imports.
 */
import type { AuthLevel } from "../model/auth.js";
import { defaultTokenEnv } from "../model/names.js";

export interface PortalOperation {
  /** `operationId` in the EnvOS OpenAPI contract. */
  operationId: string;
  method: "GET" | "PUT" | "POST";
  /** OpenAPI path template, relative to `/api/v2`. */
  path: string;
  tag: string;
  summary: string;
  /** The envos-app method that performs the operation. */
  sdk: string;
  /** Minimum token authority. */
  minAuth: AuthLevel;
}

export const OPERATIONS: readonly PortalOperation[] = Object.freeze([
  { operationId: "getHealth", method: "GET", path: "/health", tag: "Service", summary: "Liveness + version.", sdk: "site.health", minAuth: "view" },
  { operationId: "listCards", method: "GET", path: "/cards", tag: "Cards", summary: "List all cards (restricted field set).", sdk: "site.cards.list", minAuth: "view" },
  { operationId: "getCard", method: "GET", path: "/cards/{id}", tag: "Cards", summary: "Get one card (or comma-separated ids).", sdk: "site.cards.get", minAuth: "view" },
  { operationId: "updateCardConfig", method: "PUT", path: "/cards/{id}/config", tag: "Writes", summary: "Update card config (partial merge).", sdk: "site.cards.setConfig", minAuth: "config" },
  { operationId: "updateCardInput", method: "PUT", path: "/cards/{id}/input", tag: "Writes", summary: "Update card inputs / state.in (partial merge).", sdk: "site.cards.setInput", minAuth: "control" },
  { operationId: "runCardTask", method: "POST", path: "/cards/{id}/run", tag: "Writes", summary: "Queue a run action (payload = the task).", sdk: "site.cards.runTask", minAuth: "control" },
  { operationId: "listSchemas", method: "GET", path: "/schemas", tag: "Data Model", summary: "JSON Schemas for all card instances.", sdk: "site.schemas.list", minAuth: "view" },
  { operationId: "getSchema", method: "GET", path: "/schemas/{id}", tag: "Data Model", summary: "JSON Schema for one card (or comma-separated ids).", sdk: "site.schemas.get", minAuth: "view" },
  { operationId: "listCardMetrics", method: "GET", path: "/cards/{id}/history/metrics", tag: "History", summary: "List metrics kept in history for a card.", sdk: "site.history.metrics", minAuth: "view" },
  { operationId: "getCardHistory", method: "GET", path: "/cards/{id}/history", tag: "History", summary: "Time-series history.", sdk: "site.history.series", minAuth: "view" },
  { operationId: "getCardHistorySummary", method: "GET", path: "/cards/{id}/history/summary", tag: "History", summary: "Summary statistics for a card.", sdk: "site.history.summary", minAuth: "view" },
  { operationId: "getCardEventLog", method: "GET", path: "/cards/{id}/eventlog", tag: "Events", summary: "Event log entries.", sdk: "site.events.list", minAuth: "view" },
  { operationId: "listWires", method: "GET", path: "/wires", tag: "Graph", summary: "Full directed wire graph across all cards.", sdk: "site.wires.list", minAuth: "view" },
] satisfies PortalOperation[]);

/** Find an operation by method and path. Accepts `:id` (portal style) or `{id}` (OpenAPI style). */
export function findOperation(method: string, path: string): PortalOperation | undefined {
  const normalized = path.replace(/:([A-Za-z_]\w*)/g, "{$1}").replace(/\/+$/, "") || "/";
  return OPERATIONS.find((op) => op.method === method.toUpperCase() && op.path === normalized);
}

export interface SnippetRequest {
  method: string;
  /** e.g. `/cards/:id/history` */
  path: string;
  params?: Record<string, string>;
  query?: Record<string, string>;
  /** JSON request body, as typed in the portal. */
  body?: string;
  /** Site name to show. Default `"main"`. */
  siteName?: string;
}

/**
 * The envos-app code for a portal request, or undefined for an unknown operation.
 *
 * @example
 * envosAppSnippet({ method: "GET", path: "/cards/:id/history", params: { id: "33002660.88319a" },
 *   query: { period: "last_24h", metrics: "temp,humid" } })
 */
export function envosAppSnippet(request: SnippetRequest): string | undefined {
  const op = findOperation(request.method, request.path);
  if (!op) return undefined;
  const site = request.siteName?.trim() || "main";
  const id = request.params?.id?.trim() || "CARD_ID";
  const query = Object.fromEntries(
    Object.entries(request.query ?? {}).filter(([, v]) => typeof v === "string" && v.trim() !== ""),
  );
  return [
    `import { EnvosClient } from "@microclimates/envos-app";`,
    ``,
    `// Reads envos.json, and the token from ${defaultTokenEnv(site)}`,
    `const client = await EnvosClient.fromConfig();`,
    `const site = client.site(${JSON.stringify(site)});`,
    ``,
    ...callFor(op, id, query, request.body),
    ``,
    `await client.close();`,
  ].join("\n");
}

function callFor(op: PortalOperation, id: string, q: Record<string, string>, body: string | undefined): string[] {
  const ids = id.split(",").map((s) => s.trim()).filter(Boolean);
  const many = ids.length > 1;
  const idArg = many ? literal(ids) : literal(id);
  const list = (value: string | undefined) => (value ? value.split(",").map((s) => s.trim()).filter(Boolean) : undefined);
  const num = (value: string | undefined) => (value && !Number.isNaN(Number(value)) ? Number(value) : undefined);
  const args = (...parts: Array<string | undefined>) => parts.filter((p): p is string => p !== undefined).join(", ");
  const window = { period: q.period, from: q.from, to: q.to };
  const payload = body?.trim() ? bodyLiteral(body) : "{ /* only the keys you are changing */ }";
  const queued = "// Queued, not yet applied: read state.out back to see what the card did.";

  switch (op.operationId) {
    case "getHealth":
      return [`const { envosVersion } = await site.health();`, `console.log(envosVersion);`];
    case "listCards":
      return [`const cards = await site.cards.list(${options({ filter: q.filter, include: list(q.include) })});`, `console.log(cards);`];
    case "getCard":
      return [
        `const ${many ? "cards" : "card"} = await site.cards.${many ? "getMany" : "get"}(${args(idArg, options({ include: list(q.include) }) || undefined)});`,
        `console.log(${many ? "cards" : "card"});`,
      ];
    case "updateCardConfig":
      return [`const result = await site.cards.setConfig(${literal(id)}, ${payload});`, queued];
    case "updateCardInput":
      return [`const result = await site.cards.setInput(${literal(id)}, ${payload});`, queued];
    case "runCardTask":
      return [`const result = await site.cards.runTask(${literal(id)}, ${body?.trim() ? bodyLiteral(body) : '{ key: "TASK_KEY" }'});`, queued];
    case "listSchemas":
      return [`const schemas = await site.schemas.list();`, `console.log(schemas);`];
    case "getSchema":
      return [`const ${many ? "schemas" : "schema"} = await site.schemas.${many ? "getMany" : "get"}(${idArg});`, `console.log(${many ? "schemas" : "schema"});`];
    case "listCardMetrics":
      return [`const metrics = await site.history.metrics(${literal(id)});`, `console.log(metrics);`];
    case "getCardHistory": {
      const opts = options({ ...window, metrics: list(q.metrics), interval: q.interval });
      return q.format === "csv"
        ? [`const csv = await site.history.seriesCsv(${args(literal(id), opts || undefined)});`, `console.log(csv);`]
        : [`const series = await site.history.series(${args(literal(id), opts || undefined)});`, `console.log(series.data);`];
    }
    case "getCardHistorySummary":
      return [
        `const summary = await site.history.summary(${args(literal(id), options({ ...window, metrics: list(q.metrics) }) || undefined)});`,
        `console.log(summary.narrative);`,
      ];
    case "getCardEventLog": {
      const opts = options({ ...window, level: q.level, limit: num(q.limit) });
      return q.format === "csv" || q.format === "text"
        ? [`const log = await site.events.export(${args(literal(id), literal(q.format), opts || undefined)});`, `console.log(log);`]
        : [`const log = await site.events.list(${args(literal(id), opts || undefined)});`, `console.log(log.entries);`];
    }
    case "listWires":
      return [`const wires = await site.wires.list(${options({ from: q.from, to: q.to, card: q.card })});`, `console.log(wires);`];
    default:
      return [`// ${op.sdk}()`];
  }
}

function options(values: Record<string, unknown>): string {
  const defined = Object.fromEntries(Object.entries(values).filter(([, v]) => v !== undefined));
  return Object.keys(defined).length ? literal(defined) : "";
}

function bodyLiteral(body: string): string {
  try {
    return literal(JSON.parse(body));
  } catch {
    return body.trim();
  }
}

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;

/** A JavaScript literal with unquoted keys where possible. */
function literal(value: unknown, indent = ""): string {
  if (Array.isArray(value)) {
    return `[${value.map((v) => literal(v, indent)).join(", ")}]`;
  }
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value);
    if (entries.length === 0) return "{}";
    const inner = indent + "  ";
    const lines = entries.map(([k, v]) => `${inner}${IDENTIFIER.test(k) ? k : JSON.stringify(k)}: ${literal(v, inner)},`);
    return `{\n${lines.join("\n")}\n${indent}}`;
  }
  return JSON.stringify(value);
}
