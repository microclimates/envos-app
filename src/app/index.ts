import { EnvosClient } from "../client/EnvosClient.js";
import type { EnvosSite } from "../client/EnvosSite.js";
import { ConfigError } from "../client/errors.js";
import { createConsoleLogger, type Logger } from "../logging/index.js";
import { errorMessage } from "../util/object.js";
import type { Trigger } from "./triggers.js";

export * from "./triggers.js";

/** Passed to `setup` and `teardown`. */
export interface AppContext {
  app: string;
  client: EnvosClient;
  log: Logger;
  /** A configured site; the name may be omitted when only one site is configured. */
  site(name?: string): EnvosSite;
}

export interface AppDefinition {
  /** Short name shown in logs. */
  name: string;
  /** What the app reacts to. */
  triggers?: Trigger[];
  /** Runs after sites are connected and before triggers start. */
  setup?: (ctx: AppContext) => unknown;
  /** Runs when the app stops, after triggers are detached. */
  teardown?: (ctx: AppContext) => unknown;
}

export interface EnvosApp {
  readonly name: string;
  readonly triggers: readonly Trigger[];
  readonly setup: AppDefinition["setup"];
  readonly teardown: AppDefinition["teardown"];
}

/**
 * Describe an app. Nothing runs until {@link runApp}.
 *
 * @example
 * export default defineApp({
 *   name: "humidity-alerts",
 *   triggers: [
 *     onThreshold({ category: "monitor", field: "state.out.humid", above: 85, hysteresis: 3 }, (e, ctx) =>
 *       ctx.log.warn(`${e.card.config.title} humidity ${e.state}`, { value: e.value })),
 *   ],
 * });
 */
export function defineApp(definition: AppDefinition): EnvosApp {
  if (!definition || typeof definition.name !== "string" || !definition.name.trim()) {
    throw new TypeError("defineApp() needs a name");
  }
  const triggers = definition.triggers ?? [];
  for (const trigger of triggers) {
    if (!trigger || typeof trigger.attach !== "function") {
      throw new TypeError(
        `defineApp("${definition.name}"): every trigger must come from onCardChange(), onThreshold() or onHealthChange()`,
      );
    }
  }
  return Object.freeze({
    name: definition.name,
    triggers: Object.freeze([...triggers]),
    setup: definition.setup,
    teardown: definition.teardown,
  });
}

export interface RunAppOptions {
  /** Use this client instead of loading envos.json. The app will not close it. */
  client?: EnvosClient;
  /** Where to look for envos.json. */
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  logger?: Logger;
  /**
   * Which sites to open live streams for: the sites used by triggers (default), every site,
   * or a list of names.
   */
  connect?: "triggers" | "all" | string[];
  /** Stop cleanly on SIGINT and SIGTERM. Default true. */
  handleSignals?: boolean;
}

export interface RunningApp {
  client: EnvosClient;
  /** Detach triggers, run teardown, close connections. Safe to call more than once. */
  stop(): Promise<void>;
  /** Resolves after the app has stopped. */
  done: Promise<void>;
}

/** Connect, run `setup`, and start every trigger. */
export async function runApp(app: EnvosApp, options: RunAppOptions = {}): Promise<RunningApp> {
  const log = (options.logger ?? createConsoleLogger()).child({ app: app.name });
  const ownsClient = !options.client;
  const client = options.client ?? (await EnvosClient.fromConfig({ cwd: options.cwd, env: options.env, logger: log }));

  const ctx: AppContext = { app: app.name, client, log, site: (name) => client.site(name) };
  const detachers: Array<() => void> = [];

  try {
    const connect = options.connect ?? "triggers";
    const names =
      connect === "all"
        ? client.siteNames
        : connect === "triggers"
          ? [...new Set(app.triggers.map((t) => client.site(t.site).name))]
          : connect;
    await client.connect(names);
    await app.setup?.(ctx);
    for (const trigger of app.triggers) {
      const site = client.site(trigger.site);
      if (!site.live.connected) {
        throw new ConfigError(`Trigger "${trigger.name}" needs site "${site.name}" connected`, { site: site.name });
      }
      detachers.push(trigger.attach({ app: app.name, client, log }));
    }
    log.info("app started", { sites: names, triggers: app.triggers.map((t) => t.name) });
  } catch (err) {
    for (const detach of detachers) detach();
    if (ownsClient) await client.close();
    throw err;
  }

  let resolveDone!: () => void;
  const done = new Promise<void>((resolve) => (resolveDone = resolve));
  let stopping: Promise<void> | undefined;

  const onSignal = (signal: NodeJS.Signals) => {
    log.info(`received ${signal}, stopping`);
    void stop();
  };

  const stop = (): Promise<void> =>
    (stopping ??= (async () => {
      process.off("SIGINT", onSignal);
      process.off("SIGTERM", onSignal);
      for (const detach of detachers) detach();
      try {
        await app.teardown?.(ctx);
      } catch (err) {
        log.error("teardown failed", { error: errorMessage(err) });
      }
      if (ownsClient) await client.close();
      log.info("app stopped");
      resolveDone();
    })());

  if (options.handleSignals ?? true) {
    process.once("SIGINT", onSignal);
    process.once("SIGTERM", onSignal);
  }

  return { client, stop, done };
}
