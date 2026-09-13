import type {
  Card,
  CardConfig,
  CardStateIn,
  CardSummary,
  Envelope,
  TaskRun,
} from "../../model/types.js";
import type { WriteResult } from "../../safety/index.js";
import { isPlainObject } from "../../util/object.js";
import { NotFoundError } from "../errors.js";
import {
  assertCardId,
  cardPath,
  idListPath,
  joinList,
  type RequestOptions,
  type ResourceContext,
} from "./shared.js";

export interface ListCardsOptions extends RequestOptions {
  /**
   * Server-side filter over the summary fields (`id`, `component.{id,category,mfr,model}`,
   * `config.{title,subTitle,zone,tags}`, `state.out.{running,health}`). Operators:
   * `= != < <= > >= :` (substring), with `AND`, `OR`, `NOT` and parentheses. Compare booleans
   * as `1`/`0`.
   *
   * @example 'component.category="monitor" AND state.out.health!="ok"'
   */
  filter?: string;
  /** Dotted paths to keep in each result, e.g. `["id", "config.title"]`. */
  include?: string[];
}

export interface GetCardOptions extends RequestOptions {
  include?: string[];
}

/** Read and write cards: `/cards`. */
export class CardsApi {
  readonly #ctx: ResourceContext;

  constructor(ctx: ResourceContext) {
    this.#ctx = ctx;
  }

  /** Every card on the site (except the controller card), in summary form. */
  async list(options: ListCardsOptions = {}): Promise<CardSummary[]> {
    const res = await this.#ctx.http.request<Envelope & { cards: CardSummary[] }>({
      method: "GET",
      path: "/cards",
      query: { filter: options.filter, include: joinList(options.include) },
      signal: options.signal,
    });
    return res.cards;
  }

  /** One complete card: component, config (including outbound wires) and state. */
  async get(id: string, options: GetCardOptions = {}): Promise<Card> {
    assertCardId(id, "cards.get");
    const path = cardPath(id);
    const res = await this.#ctx.http.request<Envelope & { cards: Card[] }>({
      method: "GET",
      path,
      query: { include: joinList(options.include) },
      signal: options.signal,
    });
    const card = res.cards[0];
    if (!card) {
      throw new NotFoundError(`Card with ID "${id}" not found`, {
        site: this.#ctx.site,
        status: 404,
        method: "GET",
        path,
      });
    }
    return card;
  }

  /** Several complete cards in one round trip, in the order requested. Any unknown id fails the call. */
  async getMany(ids: readonly string[], options: GetCardOptions = {}): Promise<Card[]> {
    const res = await this.#ctx.http.request<Envelope & { cards: Card[] }>({
      method: "GET",
      path: idListPath("/cards", ids, "cards.getMany"),
      query: { include: joinList(options.include) },
      signal: options.signal,
    });
    return res.cards;
  }

  /**
   * Change the BACK of the card. Send only the keys you are changing; EnvOS merges them.
   * Requires `config` authority. Queued: read the card back to confirm.
   *
   * @example await site.cards.setConfig(id, { notes: "Replaced sensor" })
   */
  async setConfig(id: string, patch: CardConfig, options: RequestOptions = {}): Promise<WriteResult> {
    assertCardId(id, "cards.setConfig");
    assertPatch("setConfig", patch, ["config"]);
    return this.#ctx.guard.perform("config", id, patch, () =>
      this.#ctx.http.request<Envelope>({
        method: "PUT",
        path: cardPath(id, "/config"),
        body: patch,
        signal: options.signal,
      }),
    );
  }

  /**
   * Ask the card to do something by writing `state.in`. A request, not a result: the card
   * applies its own logic and reports what happened in `state.out`. Requires `control`.
   *
   * @example await site.cards.setInput(foggerId, { value: 40 })
   */
  async setInput(id: string, patch: CardStateIn, options: RequestOptions = {}): Promise<WriteResult> {
    assertCardId(id, "cards.setInput");
    assertPatch("setInput", patch, ["in", "state"]);
    return this.#ctx.guard.perform("input", id, patch, () =>
      this.#ctx.http.request<Envelope>({
        method: "PUT",
        path: cardPath(id, "/input"),
        body: patch,
        signal: options.signal,
      }),
    );
  }

  /**
   * Start a task (or queue several) with explicit parameters. `key` must match one of the
   * card's `component.tasks`. Requires `control`.
   *
   * @example await site.cards.runTask(id, { key: "irrigate", name: "Irrigate Plants", inputs: { mins: 20 } })
   */
  async runTask(id: string, task: TaskRun | TaskRun[], options: RequestOptions = {}): Promise<WriteResult> {
    assertCardId(id, "cards.runTask");
    const tasks = Array.isArray(task) ? task : [task];
    if (tasks.length === 0 || tasks.some((t) => !isPlainObject(t) || typeof t.key !== "string" || !t.key)) {
      throw new TypeError('runTask() needs a task object with a "key", or an array of them');
    }
    return this.#ctx.guard.perform("run", id, task, () =>
      this.#ctx.http.request<Envelope>({
        method: "POST",
        path: cardPath(id, "/run"),
        body: task,
        signal: options.signal,
      }),
    );
  }

  /** Start a task by display name with its own defaults. Shorthand for `setInput(id, { queueTask })`. */
  queueTask(id: string, name: string, options?: RequestOptions): Promise<WriteResult> {
    return this.setInput(id, { queueTask: name }, options);
  }

  /** Cancel running tasks with this display name. */
  stopTask(id: string, name: string, options?: RequestOptions): Promise<WriteResult> {
    return this.setInput(id, { stopTask: name }, options);
  }

  /** Put a card in (`true`) or out of (`false`) service. */
  setRunning(id: string, running: boolean, options?: RequestOptions): Promise<WriteResult> {
    return this.setInput(id, { running }, options);
  }
}

function assertPatch(method: string, patch: unknown, wrappers: readonly string[]): void {
  if (!isPlainObject(patch) || Object.keys(patch).length === 0) {
    throw new TypeError(`${method}() takes a non-empty object holding only the keys you are changing`);
  }
  const keys = Object.keys(patch);
  if (keys.length === 1 && wrappers.includes(keys[0] as string)) {
    throw new TypeError(
      `${method}() takes the bare fields, not a wrapping "${keys[0]}" object; ` +
        `the method already says which section you are writing`,
    );
  }
}
