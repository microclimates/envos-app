import { PERIODS, type Envelope, type TimeWindow } from "../../model/types.js";
import type { WriteGuard } from "../../safety/index.js";
import type { HttpTransport, QueryValue } from "../transport/http.js";

export interface ResourceContext {
  site: string;
  http: HttpTransport;
  guard: WriteGuard;
}

export interface RequestOptions {
  /** Abort the request. */
  signal?: AbortSignal;
}

/** Remove the envelope fields, leaving the payload. */
export function unwrap<T extends object>(response: Envelope & T): T {
  const { status: _status, envos_version: _version, legal: _legal, ...payload } = response;
  return payload as unknown as T;
}

export function assertCardId(id: unknown, method: string): asserts id is string {
  if (typeof id !== "string" || id.trim() === "") {
    throw new TypeError(`${method}() needs a card id (a non-empty string)`);
  }
  if (id.includes(",")) {
    const hint = method.endsWith(".get") ? `; use ${method}Many() for several` : "";
    throw new TypeError(`${method}() takes one card id, not a comma-separated list${hint}`);
  }
}

export function cardPath(id: string, suffix = ""): string {
  return `/cards/${encodeURIComponent(id)}${suffix}`;
}

export function idListPath(base: "/cards" | "/schemas", ids: readonly string[], method: string): string {
  if (!Array.isArray(ids) || ids.length === 0) {
    throw new TypeError(`${method}() needs a non-empty array of card ids`);
  }
  for (const id of ids) assertCardId(id, method);
  return `${base}/${ids.map(encodeURIComponent).join(",")}`;
}

export function joinList(values: readonly string[] | undefined): string | undefined {
  return values && values.length > 0 ? values.join(",") : undefined;
}

export function windowQuery(window: TimeWindow): Record<string, QueryValue> {
  if (window.period !== undefined && !(PERIODS as readonly string[]).includes(window.period)) {
    throw new TypeError(`Unknown period "${window.period}". Use one of: ${PERIODS.join(", ")}`);
  }
  return { period: window.period, from: window.from, to: window.to };
}
