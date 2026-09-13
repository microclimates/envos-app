/**
 * The EnvOS data model, as served by `https://<site>/api/v2`.
 *
 * These are the generic shapes shared by every card on every site. Each card class adds
 * its own keys to `config`, `state.in` and `state.out`; read `site.schemas.get(id)` for
 * the exact fields, units and ranges of one card.
 *
 * Source of truth: `mc-controller-io/cards/devices/mc-controller-device/lib/openapi.js`
 * (snapshot in `openapi/envos-v2.json`).
 */

/**
 * Where a card sits in the site model. The signal path of a healthy site is
 * `device -> monitor -> automation -> control -> device`.
 *
 * - `device`: physical hardware and its driver (the *how*).
 * - `monitor`: a measured piece of the environment (the *what*).
 * - `control`: an effect on the environment, 0-100% of capacity (the *what*).
 * - `automation`: reads monitors, drives controls. Never touches devices directly.
 * - `setting`: the server itself: site-wide settings and health rollup.
 * - `map`: visual surfaces (floorplans, diagrams).
 */
export type Category =
  | "device"
  | "monitor"
  | "control"
  | "automation"
  | "setting"
  | "map"
  | (string & {});

/** Aggregate card health, as reported in `state.out.health`. */
export type Health = "ok" | "warn" | "alert";

/** Field data type used by field definitions, tasks and wires. */
export type DataType = "num" | "str" | "bool" | (string & {});

/** One field definition in `component.configs`, `component.inputs` or `component.outputs`. */
export interface FieldDef {
  key: string;
  label?: string;
  dataType?: DataType;
  unit?: string;
  enum?: unknown[];
  numMin?: number;
  numMax?: number;
  [extra: string]: unknown;
}

/** A parameter of a runnable task. */
export interface TaskInputDef {
  key: string;
  name?: string;
  dataType?: DataType;
  [extra: string]: unknown;
}

/** A runnable task published by a card class, listed in `component.tasks`. */
export interface TaskDef {
  /** Task identifier. This is what `site.cards.runTask()` takes. */
  key: string;
  /** Display name. This is what `queueTask()` / `stopTask()` take. */
  name: string;
  /** Resource locks held while running. `"singleton"` excludes every other task on the card. */
  mutex?: string[];
  inputs?: TaskInputDef[];
  defaults?: Record<string, unknown>;
  [extra: string]: unknown;
}

/** A task to start. The body of `POST /cards/{id}/run`. */
export interface TaskRun {
  /** Must match a `key` in the card's `component.tasks`. */
  key: string;
  /** Display name for the run. Shown in `state.out.currentTask`, used by `stopTask()`. */
  name?: string;
  /** Task parameters keyed by input key. Omitted keys use the task's declared default. */
  inputs?: Record<string, unknown>;
  notes?: string;
  [extra: string]: unknown;
}

/**
 * The card CLASS. Identical for every card with the same `component.id`, and immutable at
 * runtime. envos-app hands out copies, so changing one never affects other cards.
 */
export interface Component {
  id: string;
  category: Category;
  activeVersion?: string;
  mfr?: string;
  model?: string;
  image?: string;
  configs?: FieldDef[];
  inputs?: FieldDef[];
  outputs?: FieldDef[];
  tasks?: TaskDef[];
  alertSpecs?: Record<string, unknown>[];
  [extra: string]: unknown;
}

/** Wire condition operator. `""` sends on every change. */
export type WireOp = "" | "==" | "!=" | "<" | "<=" | ">" | ">=" | "blk" | "!blk";

/** A wire as stored on its source card, in `config.wires`. */
export interface CardWire {
  id: string;
  /** Source card id. */
  from: string;
  /** `state.out` key on the source card. */
  out: string;
  outType?: DataType | "";
  /** Destination card id. */
  to: string;
  /** `state.in` key on the destination card. */
  in: string;
  inType?: DataType | "";
  op?: WireOp;
  value?: number | string | boolean | null;
  /** Who maintains the wire: the source card, the destination card, or `""` (drawn by hand). */
  mgr?: "from" | "to" | "";
  delaySecs?: number;
}

/** Instance configuration: the BACK of the card. Written with `site.cards.setConfig()`. */
export interface CardConfig {
  title?: string;
  subTitle?: string;
  zone?: string;
  tags?: string[];
  notes?: string;
  sortPos?: string;
  wires?: CardWire[];
  tasks?: Record<string, unknown>[];
  [key: string]: unknown;
}

/** The command surface: what you are ASKING the card to do. Written with `site.cards.setInput()`. */
export interface CardStateIn {
  running?: boolean;
  alert?: Record<string, unknown> | null;
  warning?: Record<string, unknown> | null;
  queueTask?: string;
  stopTask?: string;
  [key: string]: unknown;
}

/** Readback: what the card actually reports. Only the card writes here. */
export interface CardStateOut {
  running?: boolean;
  health?: Health;
  alerts?: unknown[];
  warnings?: unknown[];
  tasks?: unknown[];
  currentTask?: string;
  [key: string]: unknown;
}

/** A complete card, as returned by `site.cards.get()` and delivered by live updates. */
export interface Card {
  id: string;
  component: Component;
  config: CardConfig;
  state: {
    in: CardStateIn;
    out: CardStateOut;
  };
}

/** The restricted card shape returned by `site.cards.list()`. */
export interface CardSummary {
  id: string;
  component: Pick<Component, "id" | "category" | "mfr" | "model">;
  config: Pick<CardConfig, "title" | "subTitle" | "zone" | "tags">;
  state: { out: Pick<CardStateOut, "running" | "health"> };
}

/** One end of a wire in the flattened graph, resolved to a title and category. */
export interface WireEndpoint {
  id: string;
  title: string;
  category: Category;
}

/** One directed edge of the site graph, as returned by `site.wires.list()`. */
export interface Wire extends Omit<CardWire, "from" | "to"> {
  from: WireEndpoint;
  to: WireEndpoint;
}

/** One retained time series on a card. */
export interface Metric {
  /** The `state.out` key. This is what history queries take in `metrics`. */
  name: string;
  metric: string;
  label: string;
  dataType: "num" | "bool";
  unit?: string;
}

/** Computed statistics for one metric over a window. */
export interface MetricSummary {
  label?: string;
  unit?: string;
  min: number | null;
  max: number | null;
  avg: number | null;
  current: number | null;
  count: number | null;
  delta: number | null;
  trend: "rising" | "falling" | "stable";
}

/** One event-log entry. */
export interface EventLogEntry {
  timestamp: string;
  level: "info" | "warn" | "error";
  event: string;
  source: string;
  message: string;
  card_title?: string;
}

/** Named relative time windows accepted by history and event-log queries. */
export const PERIODS = [
  "last_5m",
  "last_15m",
  "last_30m",
  "last_1h",
  "last_3h",
  "last_6h",
  "last_12h",
  "last_24h",
  "last_2d",
  "last_7d",
  "last_30d",
  "last_90d",
  "last_6mo",
  "last_1y",
  "last_2y",
  "last_5y",
] as const;

export type Period = (typeof PERIODS)[number];

/** A time window: a named `period`, or an explicit `from`/`to`. Neither means the last 24 hours. */
export interface TimeWindow {
  period?: Period;
  from?: string | Date;
  to?: string | Date;
}

export interface HistoryQuery extends TimeWindow {
  /** Metric keys from `site.history.metrics()`. Omit for all. */
  metrics?: string[];
  /** Sample step such as `"15s"`, `"5m"`, `"1h"`, `"1d"`. Omit for ~100 points. */
  interval?: string;
}

export interface SummaryQuery extends TimeWindow {
  metrics?: string[];
}

export interface EventLogQuery extends TimeWindow {
  /** Exact level match (not a minimum). */
  level?: "info" | "warn" | "error";
  /** Maximum entries fetched. Server default is 1000. */
  limit?: number;
}

/** One history row: `t` is the ISO timestamp, remaining keys are metric values. */
export interface HistoryRow {
  t: string;
  [metric: string]: number | string | null;
}

export interface HistorySeries {
  id: string;
  from: string;
  to: string;
  interval: string;
  points: number;
  metrics: string[];
  data: HistoryRow[];
}

export interface HistorySummary {
  id: string;
  from: string;
  to: string;
  metrics: string[];
  summaries: Record<string, MetricSummary>;
  /** Plain-English rendering, ready for a person or a language model. */
  narrative: string;
}

export interface EventLog {
  id: string;
  from: string;
  to: string;
  count: number;
  entries: EventLogEntry[];
}

export interface WireQuery {
  /** Only wires leaving this card id. */
  from?: string;
  /** Only wires arriving at this card id. */
  to?: string;
  /** Wires touching this card id in either direction. */
  card?: string;
}

/** A JSON Schema for one card instance, with `x-class`, `x-category` and `x-write` hints. */
export interface CardSchema {
  title?: string;
  description?: string;
  "x-class"?: string;
  "x-category"?: Category;
  [key: string]: unknown;
}

/** Fields shared by every successful response. */
export interface Envelope {
  status: "ok";
  envos_version: string;
  legal: string;
}

/** The uniform error body of every non-2xx JSON response. */
export interface ErrorBody {
  status: "error";
  code: number;
  error: string;
  envos_version?: string;
  legal?: string;
}
