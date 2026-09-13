import type { Envelope, EventLog, EventLogQuery } from "../../model/types.js";
import {
  assertCardId,
  cardPath,
  unwrap,
  windowQuery,
  type RequestOptions,
  type ResourceContext,
} from "./shared.js";

/** Per-card event log: state changes, alerts, task activity, and who caused them. */
export class EventsApi {
  readonly #ctx: ResourceContext;

  constructor(ctx: ResourceContext) {
    this.#ctx = ctx;
  }

  /**
   * Entries oldest-first. A 502 ({@link ServerError}) means the log store did not answer;
   * the card itself is fine.
   *
   * @example await site.events.list(id, { period: "last_24h", level: "error" })
   */
  async list(id: string, query: EventLogQuery = {}, options: RequestOptions = {}): Promise<EventLog> {
    assertCardId(id, "events.list");
    const res = await this.#ctx.http.request<Envelope & EventLog>({
      method: "GET",
      path: cardPath(id, "/eventlog"),
      query: this.#query(query),
      signal: options.signal,
    });
    return unwrap(res);
  }

  /** Entries as `csv` (`timestamp,level,event,source,message`) or `text` (one line each). */
  async export(
    id: string,
    format: "csv" | "text",
    query: EventLogQuery = {},
    options: RequestOptions = {},
  ): Promise<string> {
    assertCardId(id, "events.export");
    return this.#ctx.http.request<string>({
      method: "GET",
      path: cardPath(id, "/eventlog"),
      query: { ...this.#query(query), format },
      responseType: "text",
      signal: options.signal,
    });
  }

  #query(query: EventLogQuery) {
    return { ...windowQuery(query), level: query.level, limit: query.limit };
  }
}
