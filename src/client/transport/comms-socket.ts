import WebSocket from "ws";
import type { Logger } from "../../logging/index.js";
import { silentLogger } from "../../logging/index.js";
import { errorMessage } from "../../util/object.js";
import { VERSION } from "../../version.js";
import { AuthError, NetworkError } from "../errors.js";

export type CommsHandler = (topic: string, data: unknown) => void;

/**
 * - `connecting`: first connection attempt.
 * - `open`: connected and subscribed.
 * - `reconnecting`: the connection dropped; retrying on the reconnect schedule.
 * - `closed`: `close()` was called. The socket will not reconnect.
 */
export type CommsState = "idle" | "connecting" | "open" | "reconnecting" | "closed";

export interface CommsSocketOptions {
  url: string;
  token?: string | undefined;
  site?: string | undefined;
  logger?: Logger | undefined;
  /** Handshake timeout. Default 15 s. */
  connectTimeoutMs?: number | undefined;
  /** Ping interval; a socket that misses a whole interval is replaced. Default 30 s. */
  keepaliveMs?: number | undefined;
  /** Delay before reconnect attempt `n` (0-based). Default {@link hmiReconnectDelay}. */
  reconnectDelay?: ((attempt: number) => number) | undefined;
}

/** The EnvOS web app's reconnect schedule: 1 s ×10, 2 s ×10, 5 s ×20, then every 10 s. */
export function hmiReconnectDelay(attempt: number): number {
  if (attempt < 10) return 1000;
  if (attempt < 20) return 2000;
  if (attempt < 40) return 5000;
  return 10_000;
}

/** MQTT-style topic match: `+` is one level, a trailing `#` is any number of levels (including none). */
export function topicMatches(pattern: string, topic: string): boolean {
  if (pattern === topic) return true;
  const p = pattern.split("/");
  const t = topic.split("/");
  for (let i = 0; i < p.length; i++) {
    const segment = p[i];
    if (segment === "#") return i === p.length - 1;
    if (i >= t.length) return false;
    if (segment !== "+" && segment !== t[i]) return false;
  }
  return p.length === t.length;
}

interface Pending {
  resolve: () => void;
  reject: (err: Error) => void;
}

/**
 * A connection to the site's live stream (`/comms`): topic subscriptions over a
 * WebSocket, re-subscribed after every reconnect. It knows the wire protocol, not the topics.
 */
export class CommsSocket {
  readonly #url: string;
  readonly #token: string | undefined;
  readonly #site: string | undefined;
  readonly #log: Logger;
  readonly #connectTimeoutMs: number;
  readonly #keepaliveMs: number;
  readonly #reconnectDelay: (attempt: number) => number;
  readonly #subs = new Map<string, Set<CommsHandler>>();
  readonly #stateListeners = new Set<(state: CommsState) => void>();
  #ws: WebSocket | undefined;
  #state: CommsState = "idle";
  #attempt = 0;
  #alive = false;
  #reconnectTimer: NodeJS.Timeout | undefined;
  #keepaliveTimer: NodeJS.Timeout | undefined;

  constructor(options: CommsSocketOptions) {
    this.#url = options.url;
    this.#token = options.token;
    this.#site = options.site;
    this.#log = options.logger ?? silentLogger;
    this.#connectTimeoutMs = options.connectTimeoutMs ?? 15_000;
    this.#keepaliveMs = options.keepaliveMs ?? 30_000;
    this.#reconnectDelay = options.reconnectDelay ?? hmiReconnectDelay;
  }

  get state(): CommsState {
    return this.#state;
  }

  onStateChange(listener: (state: CommsState) => void): () => void {
    this.#stateListeners.add(listener);
    return () => this.#stateListeners.delete(listener);
  }

  /**
   * Open the connection. Resolves on the first successful open; rejects if that first attempt
   * fails. Once connected, dropped connections are retried until {@link close}.
   */
  connect(): Promise<void> {
    if (this.#state === "open") return Promise.resolve();
    if (this.#state === "closed") {
      return Promise.reject(new NetworkError("This live stream was closed; create a new one", { site: this.#site }));
    }
    return new Promise((resolve, reject) => this.#open({ resolve, reject }));
  }

  /** Subscribe to a topic pattern. Returns an unsubscribe function. */
  subscribe(topic: string, handler: CommsHandler): () => void {
    let handlers = this.#subs.get(topic);
    if (!handlers) {
      handlers = new Set();
      this.#subs.set(topic, handlers);
      if (this.#state === "open") this.#send({ subscribe: topic });
    }
    handlers.add(handler);
    return () => {
      const set = this.#subs.get(topic);
      set?.delete(handler);
      // Like the EnvOS web app, stop dispatching locally; the server has no unsubscribe message.
      if (set && set.size === 0) this.#subs.delete(topic);
    };
  }

  async close(): Promise<void> {
    this.#setState("closed");
    clearTimeout(this.#reconnectTimer);
    const ws = this.#ws;
    if (ws) this.#detach(ws);
  }

  #open(pending?: Pending): void {
    this.#setState(pending ? "connecting" : "reconnecting");
    const headers: Record<string, string> = { "user-agent": `envos-app/${VERSION}` };
    if (this.#token) headers.authorization = `Bearer ${this.#token}`;

    const ws = new WebSocket(this.#url, {
      headers,
      handshakeTimeout: this.#connectTimeoutMs,
      followRedirects: false,
    });
    this.#ws = ws;
    let first = pending;

    const failFirst = (err: Error): boolean => {
      if (!first) return false;
      const p = first;
      first = undefined;
      this.#detach(ws);
      this.#setState("idle");
      p.reject(err);
      return true;
    };

    ws.on("unexpected-response", (req, res) => {
      const status = res.statusCode ?? 0;
      this.#detach(ws);
      req.destroy();
      res.resume();
      const err =
        status === 401 || status === 403 || (status >= 300 && status < 400)
          ? new AuthError(
              `The live stream rejected the token (HTTP ${status})` +
                (this.#site ? `; check the token for site "${this.#site}"` : ""),
              { site: this.#site, status, method: "GET", path: new URL(this.#url).pathname },
            )
          : new NetworkError(`The live stream handshake failed with HTTP ${status}`, { site: this.#site });
      if (!failFirst(err)) {
        this.#log.warn("live stream handshake rejected", { status });
        this.#scheduleReconnect();
      }
    });

    ws.on("open", () => {
      this.#attempt = 0;
      this.#alive = true;
      this.#setState("open");
      for (const topic of this.#subs.keys()) this.#send({ subscribe: topic });
      this.#startKeepalive(ws);
      first?.resolve();
      first = undefined;
    });

    ws.on("message", (raw) => {
      this.#alive = true;
      this.#dispatch(raw);
    });
    ws.on("pong", () => {
      this.#alive = true;
    });

    ws.on("error", (err) => {
      if (
        failFirst(
          new NetworkError(`Could not open the live stream at ${this.#url}: ${err.message}`, {
            site: this.#site,
            cause: err,
          }),
        )
      ) {
        return;
      }
      this.#log.debug("live stream error", { error: err.message });
    });

    ws.on("close", () => {
      if (this.#ws !== ws) return;
      this.#detach(ws);
      if (this.#state === "closed") return;
      if (!failFirst(new NetworkError("The live stream closed before it opened", { site: this.#site }))) {
        this.#log.warn("live stream disconnected; reconnecting");
        this.#scheduleReconnect();
      }
    });
  }

  #dispatch(raw: WebSocket.RawData): void {
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw.toString());
    } catch {
      this.#log.debug("ignoring non-JSON live stream message");
      return;
    }
    const messages = Array.isArray(parsed) ? parsed : [parsed];
    for (const msg of messages) {
      if (!msg || typeof msg !== "object") continue;
      const { topic, data } = msg as { topic?: unknown; data?: unknown };
      if (typeof topic !== "string" || topic === "hb") continue;
      for (const [pattern, handlers] of this.#subs) {
        if (!topicMatches(pattern, topic)) continue;
        for (const handler of [...handlers]) {
          try {
            handler(topic, data);
          } catch (err) {
            this.#log.error("live stream handler threw", { topic, error: errorMessage(err) });
          }
        }
      }
    }
  }

  #send(message: unknown): void {
    const ws = this.#ws;
    if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message));
  }

  #scheduleReconnect(): void {
    if (this.#state === "closed") return;
    this.#setState("reconnecting");
    const delay = this.#reconnectDelay(this.#attempt++);
    clearTimeout(this.#reconnectTimer);
    this.#reconnectTimer = setTimeout(() => this.#open(), delay);
  }

  #startKeepalive(ws: WebSocket): void {
    clearInterval(this.#keepaliveTimer);
    this.#keepaliveTimer = setInterval(() => {
      if (!this.#alive) {
        this.#log.warn("live stream unresponsive; reconnecting");
        ws.terminate();
        return;
      }
      this.#alive = false;
      ws.ping();
    }, this.#keepaliveMs);
  }

  #detach(ws: WebSocket): void {
    clearInterval(this.#keepaliveTimer);
    ws.removeAllListeners();
    ws.on("error", () => {});
    if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) ws.terminate();
    if (this.#ws === ws) this.#ws = undefined;
  }

  #setState(state: CommsState): void {
    if (this.#state === state) return;
    if (this.#state === "closed") return;
    this.#state = state;
    for (const listener of [...this.#stateListeners]) {
      try {
        listener(state);
      } catch (err) {
        this.#log.error("connection state listener threw", { error: errorMessage(err) });
      }
    }
  }
}
