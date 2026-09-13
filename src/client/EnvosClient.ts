import { loadConfig, resolveToken, type LoadConfigOptions, type SiteConfig } from "../config/index.js";
import type { Logger } from "../logging/index.js";
import { silentLogger } from "../logging/index.js";
import { loggerAuditSink, type AuditSink } from "../safety/index.js";
import { ConfigError } from "./errors.js";
import { EnvosSite } from "./EnvosSite.js";

export interface EnvosClientOptions {
  /** Sites by name. `token` may be given directly; otherwise it is read from `tokenEnv`. */
  sites: Record<string, SiteConfig & { token?: string }>;
  /** Where tokens are read from. Default `process.env`. */
  env?: NodeJS.ProcessEnv | undefined;
  logger?: Logger | undefined;
  /**
   * Where write records go. Default: the logger, when one is given. Pass `false` to disable
   * auditing, or your own sinks (e.g. `jsonlAuditSink("audit/writes.jsonl")`).
   */
  audit?: AuditSink | AuditSink[] | false | undefined;
  fetch?: typeof fetch | undefined;
  timeoutMs?: number | undefined;
  retries?: number | undefined;
}

export type FromConfigOptions = LoadConfigOptions & Omit<EnvosClientOptions, "sites">;

/**
 * Entry point for talking to one or more EnvOS sites.
 *
 * @example
 * const client = await EnvosClient.fromConfig();   // envos.json + tokens from the environment
 * const site = client.site("greenhouse");
 * const monitors = await site.cards.list({ filter: 'component.category="monitor"' });
 */
export class EnvosClient {
  readonly #sites = new Map<string, EnvosSite>();

  /** Build a client from envos.json (searching up from `cwd`) and tokens in the environment. */
  static async fromConfig(options: FromConfigOptions = {}): Promise<EnvosClient> {
    const config = await loadConfig(options);
    return new EnvosClient({ ...options, sites: config.sites });
  }

  constructor(options: EnvosClientOptions) {
    const names = Object.keys(options.sites ?? {});
    if (names.length === 0) {
      throw new ConfigError(
        'No sites are configured. Add one with "npx envos-app add-site <name> --url <url> --auth <level>".',
      );
    }
    const env = options.env ?? process.env;
    const logger = options.logger ?? silentLogger;
    const audit =
      options.audit === false
        ? []
        : options.audit
          ? [options.audit].flat()
          : options.logger
            ? [loggerAuditSink(logger)]
            : [];

    for (const name of names) {
      const site = options.sites[name] as SiteConfig & { token?: string };
      this.#sites.set(
        name,
        new EnvosSite({
          name,
          url: site.url,
          token: site.token ?? resolveToken(name, site, env),
          auth: site.auth,
          dryRun: site.dryRun,
          deviceWrites: site.deviceWrites,
          logger,
          audit,
          fetch: options.fetch,
          timeoutMs: options.timeoutMs,
          retries: options.retries,
        }),
      );
    }
  }

  /**
   * A configured site. The name may be omitted when exactly one site is configured.
   */
  site(name?: string): EnvosSite {
    if (name === undefined) {
      if (this.#sites.size === 1) return this.#sites.values().next().value as EnvosSite;
      throw new ConfigError(
        `Several sites are configured (${this.siteNames.join(", ")}); say which one, e.g. client.site("${this.siteNames[0]}")`,
      );
    }
    const site = this.#sites.get(name);
    if (!site) {
      throw new ConfigError(`No site named "${name}". Configured sites: ${this.siteNames.join(", ")}`, { site: name });
    }
    return site;
  }

  sites(): EnvosSite[] {
    return [...this.#sites.values()];
  }

  get siteNames(): string[] {
    return [...this.#sites.keys()];
  }

  /** Open the live stream for the named sites (default: all of them). */
  async connect(names: readonly string[] = this.siteNames): Promise<void> {
    await Promise.all(names.map((name) => this.site(name).connect()));
  }

  /** Close every live stream. */
  async close(): Promise<void> {
    await Promise.all(this.sites().map((site) => site.close()));
  }
}
