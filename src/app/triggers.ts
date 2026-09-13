import type { EnvosClient } from "../client/EnvosClient.js";
import type { CardChangeOptions, EnvosSite } from "../client/EnvosSite.js";
import type { CardSelector } from "../client/selector.js";
import type { Logger } from "../logging/index.js";
import type { Card, Health } from "../model/types.js";
import { errorMessage, getPath } from "../util/object.js";

/** Passed to every trigger handler. */
export interface HandlerContext {
  app: string;
  /** The site the trigger watches. */
  site: EnvosSite;
  /** Every configured site. */
  client: EnvosClient;
  log: Logger;
}

export interface TriggerAttachContext {
  app: string;
  client: EnvosClient;
  log: Logger;
}

/** Something that reacts to live data. Build with {@link onCardChange}, {@link onThreshold} or {@link onHealthChange}. */
export interface Trigger {
  readonly kind: "cardChange" | "threshold" | "healthChange";
  /** The site name, or undefined for the only configured site. */
  readonly site: string | undefined;
  readonly name: string;
  /** Start listening. The site must be connected. Returns a function that stops listening. */
  attach(ctx: TriggerAttachContext): () => void;
}

export interface TriggerOptions extends CardChangeOptions {
  /** Site name from envos.json. Optional when only one site is configured. */
  site?: string;
  /** Shown in logs. */
  name?: string;
}

/**
 * Run `handler` when a matching card changes.
 *
 * @example
 * onCardChange({ category: "monitor", fields: ["state.out.humid"] }, (card, prior, ctx) => {
 *   ctx.log.info("humidity changed", { title: card.config.title, humid: card.state.out.humid });
 * })
 */
export function onCardChange(
  options: TriggerOptions,
  handler: (card: Card, prior: Card | undefined, ctx: HandlerContext & { changed: string[] }) => unknown,
): Trigger {
  const { site: siteName, name = "onCardChange", ...selector } = options;
  return {
    kind: "cardChange",
    site: siteName,
    name,
    attach({ app, client, log }) {
      const site = client.site(siteName);
      const ctx = { app, site, client, log: log.child({ trigger: name, site: site.name }) };
      return site.onCardChange((card, prior, info) => handler(card, prior, { ...ctx, changed: info.changed }), selector);
    },
  };
}

export interface ThresholdOptions extends CardSelector {
  site?: string;
  name?: string;
  /** Dotted path of a numeric field, e.g. `"state.out.humid"`. */
  field: string;
  /** Enter when the value rises above this. */
  above?: number;
  /** Enter when the value falls below this. */
  below?: number;
  /**
   * How far back past the limit the value must move before the condition clears, so a value
   * hovering at the limit does not fire repeatedly. Default 0.
   */
  hysteresis?: number;
  /** Also evaluate the current value of every matching card when the trigger starts. Default true. */
  checkOnStart?: boolean;
}

export interface ThresholdEvent {
  card: Card;
  field: string;
  value: number;
  /** `entered` when the limit is crossed, `cleared` when the value comes back. */
  state: "entered" | "cleared";
  direction: "above" | "below";
  limit: number;
}

/**
 * Run `handler` once when a value crosses a limit, and once when it comes back.
 *
 * @example
 * onThreshold({ category: "monitor", field: "state.out.humid", above: 85, hysteresis: 3 }, (event, ctx) => {
 *   ctx.log.warn(`${event.card.config.title} humidity ${event.state}`, { value: event.value });
 * })
 */
export function onThreshold(
  options: ThresholdOptions,
  handler: (event: ThresholdEvent, ctx: HandlerContext) => unknown,
): Trigger {
  const { site: siteName, name = "onThreshold", field, above, below, hysteresis = 0, checkOnStart = true, ...selector } =
    options;
  if (typeof field !== "string" || !field) throw new TypeError("onThreshold() needs a field, e.g. \"state.out.humid\"");
  if (!isFiniteNumber(above) && !isFiniteNumber(below)) {
    throw new TypeError("onThreshold() needs a numeric above, below, or both");
  }
  if (isFiniteNumber(above) && isFiniteNumber(below) && below >= above) {
    throw new TypeError("onThreshold(): below must be less than above");
  }
  if (!isFiniteNumber(hysteresis) || hysteresis < 0) {
    throw new TypeError("onThreshold(): hysteresis must be a number of 0 or more");
  }

  return {
    kind: "threshold",
    site: siteName,
    name,
    attach({ app, client, log }) {
      const site = client.site(siteName);
      const ctx: HandlerContext = { app, site, client, log: log.child({ trigger: name, site: site.name }) };
      const active = new Map<string, "above" | "below">();

      const evaluate = (card: Card) => {
        const value = getPath(card, field);
        if (!isFiniteNumber(value)) return;
        const current = active.get(card.id);
        let event: Pick<ThresholdEvent, "state" | "direction" | "limit"> | undefined;

        if (!current) {
          if (isFiniteNumber(above) && value > above) {
            active.set(card.id, "above");
            event = { state: "entered", direction: "above", limit: above };
          } else if (isFiniteNumber(below) && value < below) {
            active.set(card.id, "below");
            event = { state: "entered", direction: "below", limit: below };
          }
        } else if (current === "above" && isFiniteNumber(above) && value <= above - hysteresis) {
          active.delete(card.id);
          event = { state: "cleared", direction: "above", limit: above };
        } else if (current === "below" && isFiniteNumber(below) && value >= below + hysteresis) {
          active.delete(card.id);
          event = { state: "cleared", direction: "below", limit: below };
        }

        if (event) safely(ctx.log, () => handler({ card, field, value, ...event }, ctx));
      };

      if (checkOnStart && site.live.connected) {
        for (const card of site.live.list(selector)) evaluate(card);
      }
      return site.onCardChange((card) => evaluate(card), { ...selector, fields: [field] });
    },
  };
}

export interface HealthEvent {
  card: Card;
  prior: Card;
  health: Health | undefined;
  priorHealth: Health | undefined;
}

/**
 * Run `handler` when a card's `state.out.health` changes (ok, warn, alert).
 *
 * @example
 * onHealthChange({}, ({ card, health, priorHealth }, ctx) => {
 *   if (health !== "ok") ctx.log.warn(`${card.config.title}: ${priorHealth} -> ${health}`);
 * })
 */
export function onHealthChange(
  options: TriggerOptions,
  handler: (event: HealthEvent, ctx: HandlerContext) => unknown,
): Trigger {
  const { site: siteName, name = "onHealthChange", ...selector } = options;
  return {
    kind: "healthChange",
    site: siteName,
    name,
    attach({ app, client, log }) {
      const site = client.site(siteName);
      const ctx: HandlerContext = { app, site, client, log: log.child({ trigger: name, site: site.name }) };
      return site.onCardChange(
        (card, prior) => {
          if (!prior) return;
          const health = card.state.out.health;
          const priorHealth = prior.state.out.health;
          if (health === priorHealth) return;
          return handler({ card, prior, health, priorHealth }, ctx);
        },
        { ...selector, fields: ["state.out.health"] },
      );
    },
  };
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function safely(log: Logger, fn: () => unknown): void {
  const fail = (err: unknown) =>
    log.error("trigger handler failed", { error: errorMessage(err), stack: err instanceof Error ? err.stack : undefined });
  try {
    const result = fn();
    if (result instanceof Promise) result.catch(fail);
  } catch (err) {
    fail(err);
  }
}
