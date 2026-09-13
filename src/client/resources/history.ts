import type {
  Envelope,
  HistoryQuery,
  HistorySeries,
  HistorySummary,
  Metric,
  SummaryQuery,
} from "../../model/types.js";
import {
  assertCardId,
  cardPath,
  joinList,
  unwrap,
  windowQuery,
  type RequestOptions,
  type ResourceContext,
} from "./shared.js";

/** Time series kept for each card's numeric and boolean outputs. */
export class HistoryApi {
  readonly #ctx: ResourceContext;

  constructor(ctx: ResourceContext) {
    this.#ctx = ctx;
  }

  /** What this card keeps. The `name` values are what `metrics` takes. Call this first. */
  async metrics(id: string, options: RequestOptions = {}): Promise<Metric[]> {
    assertCardId(id, "history.metrics");
    const res = await this.#ctx.http.request<Envelope & { metrics: Metric[] }>({
      method: "GET",
      path: cardPath(id, "/history/metrics"),
      signal: options.signal,
    });
    return res.metrics;
  }

  /**
   * Sampled rows, one per timestamp.
   *
   * @example await site.history.series(id, { period: "last_24h", metrics: ["temp", "humid"], interval: "15m" })
   */
  async series(id: string, query: HistoryQuery = {}, options: RequestOptions = {}): Promise<HistorySeries> {
    assertCardId(id, "history.series");
    const res = await this.#ctx.http.request<Envelope & HistorySeries>({
      method: "GET",
      path: cardPath(id, "/history"),
      query: this.#query(query),
      signal: options.signal,
    });
    return unwrap(res);
  }

  /** The same rows as CSV: a `timestamp` column, then one column per metric. */
  async seriesCsv(id: string, query: HistoryQuery = {}, options: RequestOptions = {}): Promise<string> {
    assertCardId(id, "history.seriesCsv");
    return this.#ctx.http.request<string>({
      method: "GET",
      path: cardPath(id, "/history"),
      query: { ...this.#query(query), format: "csv" },
      responseType: "text",
      signal: options.signal,
    });
  }

  /**
   * Min, max, average, current value, delta and trend per metric, plus a plain-English
   * `narrative`. One call covers any window length.
   */
  async summary(id: string, query: SummaryQuery = {}, options: RequestOptions = {}): Promise<HistorySummary> {
    assertCardId(id, "history.summary");
    const res = await this.#ctx.http.request<Envelope & HistorySummary>({
      method: "GET",
      path: cardPath(id, "/history/summary"),
      query: { ...windowQuery(query), metrics: joinList(query.metrics) },
      signal: options.signal,
    });
    return unwrap(res);
  }

  #query(query: HistoryQuery) {
    return { ...windowQuery(query), metrics: joinList(query.metrics), interval: query.interval };
  }
}
