import type { AuthLevel } from "../model/auth.js";
import { isAuthLevel } from "../model/auth.js";
import type { Card, Envelope } from "../model/types.js";
import type { Logger } from "../logging/index.js";
import { silentLogger } from "../logging/index.js";
import { WriteGuard, type AuditSink, type DeviceWritePolicy } from "../safety/index.js";
import { errorMessage } from "../util/object.js";
import { ConfigError, NetworkError, NotConnectedError } from "./errors.js";
import { CardsApi } from "./resources/cards.js";
import { EventsApi } from "./resources/events.js";
import { HistoryApi } from "./resources/history.js";
import { SchemasApi } from "./resources/schemas.js";
import type { ResourceContext } from "./resources/shared.js";
import { WiresApi } from "./resources/wires.js";
import { matchesSelector, touchesFields, type CardSelector } from "./selector.js";
import { CardStore, changedPaths } from "./store/card-store.js";
import { ComponentCache } from "./store/component-cache.js";
import { CommsSocket, type CommsState } from "./transport/comms-socket.js";
import { CardStream } from "./transport/comms.js";
import { HttpTransport } from "./transport/http.js";
import { resolveSiteEndpoints, type SiteEndpoints } from "./url.js";

export interface EnvosSiteOptions {
  /** Short name used in logs, errors and `client.site(name)`. */
  name: string;
  /** Site URL, e.g. `https://c1234-abcd.microclimates.com`. */
  url: string;
  /** The site's API token. */
  token?: string | undefined;
  /**
   * The authority the token was issued with. envos-app refuses writes above this level before
   * sending them. The server always enforces the token's real level.
   */
  auth: AuthLevel;
  /** Log and audit writes without sending them. */
  dryRun?: boolean | undefined;
  /** Policy for inputs and tasks sent straight to `device` cards. Default `"warn"`. */
  deviceWrites?: DeviceWritePolicy | undefined;
  logger?: Logger | undefined;
  audit?: AuditSink[] | undefined;
  /** Per-request timeout. Default 15 s. */
  timeoutMs?: number | undefined;
  /** Retries for failed reads. Default 2. */
  retries?: number | undefined;
  /** Replace `fetch` (for proxies or tests). */
  fetch?: typeof fetch | undefined;
}

/** Extra details delivered with each card change. */
export interface CardChangeInfo {
  site: string;
  /** Dotted paths under `config` and `state` that changed, e.g. `["state.out.temp"]`. Empty for a new card. */
  changed: string[];
}

export type CardChangeHandler = (card: Card, prior: Card | undefined, info: CardChangeInfo) => unknown;

export interface CardChangeOptions extends CardSelector {
  /** Only fire when one of these dotted paths changed, e.g. `["state.out.humid"]`. */
  fields?: string[];
}

export type ConnectionState = CommsState;

/** Live cards held in memory. Available after `site.connect()`. */
export interface LiveCards {
  readonly connected: boolean;
  /** A copy of the current card, or undefined when the site has no such card. */
  get(id: string): Card | undefined;
  /** Copies of every current card matching the selector. */
  list(selector?: CardSelector): Card[];
  ids(): string[];
  readonly size: number;
}

interface Listener {
  handler: CardChangeHandler;
  options: CardChangeOptions;
}

/**
 * One EnvOS site.
 *
 * - `site.cards`, `site.schemas`, `site.history`, `site.events`, `site.wires`: REST calls,
 *   always fresh.
 * - `site.connect()`, `site.live`, `site.onCardChange()`: the live stream, instant and in memory.
 */
export class EnvosSite {
  readonly name: string;
  readonly auth: AuthLevel;
  readonly endpoints: SiteEndpoints;
  readonly dryRun: boolean;

  readonly cards: CardsApi;
  readonly schemas: SchemasApi;
  readonly history: HistoryApi;
  readonly events: EventsApi;
  readonly wires: WiresApi;
  readonly live: LiveCards;

  /** Component class definitions seen on this site. */
  readonly components = new ComponentCache();

  readonly #token: string | undefined;
  readonly #log: Logger;
  readonly #http: HttpTransport;
  readonly #store = new CardStore(this.components);
  readonly #listeners = new Set<Listener>();
  readonly #stateListeners = new Set<(state: ConnectionState) => void>();
  #socket: CommsSocket | undefined;
  #ready: Promise<void> | undefined;
  #connected = false;

  constructor(options: EnvosSiteOptions) {
    if (!options.name) throw new ConfigError("A site needs a name");
    if (!isAuthLevel(options.auth)) {
      throw new ConfigError(
        `Site "${options.name}" needs "auth" set to view, control, config or admin (got ${JSON.stringify(options.auth)})`,
        { site: options.name },
      );
    }
    this.name = options.name;
    this.auth = options.auth;
    this.dryRun = options.dryRun ?? false;
    this.endpoints = resolveSiteEndpoints(options.url, options.name);
    this.#token = options.token;
    this.#log = (options.logger ?? silentLogger).child({ site: options.name });

    this.#http = new HttpTransport({
      apiBase: this.endpoints.apiBase,
      token: options.token,
      site: options.name,
      timeoutMs: options.timeoutMs,
      retries: options.retries,
      fetch: options.fetch,
      logger: this.#log,
    });
    const guard = new WriteGuard({
      site: options.name,
      auth: options.auth,
      dryRun: options.dryRun,
      deviceWrites: options.deviceWrites,
      audit: options.audit,
      logger: this.#log,
      categoryOf: (id) => this.#store.category(id),
    });
    const ctx: ResourceContext = { site: options.name, http: this.#http, guard };
    this.cards = new CardsApi(ctx);
    this.schemas = new SchemasApi(ctx);
    this.history = new HistoryApi(ctx);
    this.events = new EventsApi(ctx);
    this.wires = new WiresApi(ctx);

    const store = this.#store;
    const requireLive = (what: string) => {
      if (!this.#connected) {
        throw new NotConnectedError(`site.live.${what}() needs live data; call await site.connect() first`, {
          site: this.name,
        });
      }
    };
    const isConnected = () => this.#connected;
    this.live = {
      get connected() {
        return isConnected();
      },
      get(id) {
        requireLive("get");
        return store.get(id);
      },
      list(selector) {
        requireLive("list");
        return store.list((card) => matchesSelector(card, selector));
      },
      ids() {
        requireLive("ids");
        return store.ids();
      },
      get size() {
        return store.size;
      },
    };
  }

  /** Liveness and version. Does not need a token. */
  async health(options: { signal?: AbortSignal } = {}): Promise<{ envosVersion: string }> {
    const res = await this.#http.request<Envelope>({ method: "GET", path: "/health", signal: options.signal });
    return { envosVersion: res.envos_version };
  }

  /**
   * Open the live stream and load every card into memory. Resolves once the first full
   * snapshot has arrived. After that, dropped connections reconnect automatically, and
   * changes missed while disconnected are delivered when the connection returns.
   */
  connect(options: { timeoutMs?: number } = {}): Promise<void> {
    this.#ready ??= this.#connect(options.timeoutMs ?? 20_000).catch((err: unknown) => {
      this.#ready = undefined;
      throw err;
    });
    return this.#ready;
  }

  get connectionState(): ConnectionState {
    return this.#socket?.state ?? "idle";
  }

  /** Called whenever the live connection opens, drops, or closes. Returns an unsubscribe function. */
  onConnectionChange(listener: (state: ConnectionState) => void): () => void {
    this.#stateListeners.add(listener);
    return () => this.#stateListeners.delete(listener);
  }

  /**
   * Call `handler` whenever a card changes. Can be registered before `connect()`.
   * Each call receives its own copies of `card` and `prior`. Errors thrown by the handler
   * (or rejected promises) are logged, never thrown into the stream.
   *
   * @example
   * site.onCardChange((card, prior) => {
   *   console.log(card.config.title, prior?.state.out.humid, "->", card.state.out.humid);
   * }, { category: "monitor", fields: ["state.out.humid"] });
   */
  onCardChange(handler: CardChangeHandler, options: CardChangeOptions = {}): () => void {
    const listener: Listener = { handler, options };
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** Close the live stream. REST calls keep working. */
  async close(): Promise<void> {
    const socket = this.#socket;
    this.#socket = undefined;
    this.#ready = undefined;
    this.#connected = false;
    await socket?.close();
  }

  async #connect(timeoutMs: number): Promise<void> {
    const socket = new CommsSocket({
      url: this.endpoints.commsUrl,
      token: this.#token,
      site: this.name,
      logger: this.#log,
      connectTimeoutMs: timeoutMs,
    });
    const stream = new CardStream(socket);
    this.#socket = socket;

    let resolveSnapshot!: () => void;
    const snapshot = new Promise<void>((resolve) => (resolveSnapshot = resolve));
    let seeded = false;

    socket.onStateChange((state) => {
      if (state === "reconnecting") this.#log.warn("live stream reconnecting");
      for (const listener of [...this.#stateListeners]) {
        try {
          listener(state);
        } catch (err) {
          this.#log.error("connection listener threw", { error: errorMessage(err) });
        }
      }
    });

    stream.onComponents((components) => this.components.setAll(components));

    stream.onSnapshot((cards) => {
      const diff = this.#store.replaceAll(cards);
      if (!seeded) {
        seeded = true;
        this.#connected = true;
        this.#log.info("live stream ready", { cards: this.#store.size });
        resolveSnapshot();
        return;
      }
      for (const id of diff.added) this.#emit(id, undefined);
      for (const { id, prior } of diff.changed) this.#emit(id, prior);
      if (diff.removed.length) this.#log.info("cards removed", { ids: diff.removed });
    });

    stream.onCardUpdate(({ card, prior: serverPrior }) => {
      if (!seeded) return;
      const prior = this.#store.get(card.id) ?? serverPrior;
      this.#store.upsert(card);
      this.#emit(card.id, prior);
    });

    await socket.connect();
    let timer: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        snapshot,
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () =>
              reject(
                new NetworkError(`Connected, but no card snapshot arrived within ${timeoutMs} ms`, {
                  site: this.name,
                  timeout: true,
                }),
              ),
            timeoutMs,
          );
        }),
      ]);
    } catch (err) {
      await this.close();
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  #emit(id: string, prior: Card | undefined): void {
    const current = this.#store.get(id);
    if (!current) return;
    const changed = prior ? changedPaths(prior, current) : [];
    if (prior && changed.length === 0) return;

    for (const { handler, options } of [...this.#listeners]) {
      if (!matchesSelector(current, options)) continue;
      if (prior && !touchesFields(changed, options.fields)) continue;
      const card = this.#store.get(id) as Card;
      const info: CardChangeInfo = { site: this.name, changed: [...changed] };
      try {
        const result = handler(card, prior ? structuredClone(prior) : undefined, info);
        if (result instanceof Promise) {
          result.catch((err: unknown) => this.#handlerFailed(id, err));
        }
      } catch (err) {
        this.#handlerFailed(id, err);
      }
    }
  }

  #handlerFailed(cardId: string, err: unknown): void {
    this.#log.error("card change handler failed", {
      cardId,
      error: errorMessage(err),
      stack: err instanceof Error ? err.stack : undefined,
    });
  }
}
