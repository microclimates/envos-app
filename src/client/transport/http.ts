import type { Logger } from "../../logging/index.js";
import { silentLogger } from "../../logging/index.js";
import { errorMessage, isPlainObject } from "../../util/object.js";
import { VERSION } from "../../version.js";
import {
  AuthError,
  BadRequestError,
  EnvosHttpError,
  NetworkError,
  NotFoundError,
  ServerError,
  type HttpErrorDetails,
} from "../errors.js";

export type QueryValue = string | number | boolean | Date | null | undefined;

export interface HttpRequest {
  method: "GET" | "PUT" | "POST";
  /** Path relative to the API base, starting with `/`. */
  path: string;
  query?: Record<string, QueryValue>;
  body?: unknown;
  /** `"json"` (default) returns the parsed envelope; `"text"` returns the raw body (CSV, text). */
  responseType?: "json" | "text";
  signal?: AbortSignal | undefined;
}

export interface HttpTransportOptions {
  apiBase: string;
  token?: string | undefined;
  site?: string | undefined;
  /** Per-attempt timeout. Default 15 s. */
  timeoutMs?: number | undefined;
  /** Extra attempts for GET requests after a network error or 502/503/504. Default 2. */
  retries?: number | undefined;
  fetch?: typeof fetch | undefined;
  logger?: Logger | undefined;
}

const RETRYABLE_STATUS = new Set([502, 503, 504]);

/** Talks to `https://<site>/api/v2`. Writes are never retried. */
export class HttpTransport {
  readonly apiBase: string;
  readonly #token: string | undefined;
  readonly #site: string | undefined;
  readonly #timeoutMs: number;
  readonly #retries: number;
  readonly #fetch: typeof fetch;
  readonly #log: Logger;

  constructor(options: HttpTransportOptions) {
    this.apiBase = options.apiBase.replace(/\/+$/, "");
    this.#token = options.token;
    this.#site = options.site;
    this.#timeoutMs = options.timeoutMs ?? 15_000;
    this.#retries = Math.max(0, options.retries ?? 2);
    this.#fetch = options.fetch ?? globalThis.fetch;
    this.#log = options.logger ?? silentLogger;
  }

  async request<T>(req: HttpRequest): Promise<T> {
    const url = this.#url(req.path, req.query);
    const attempts = req.method === "GET" ? this.#retries + 1 : 1;
    for (let attempt = 1; ; attempt++) {
      try {
        return await this.#once<T>(req, url);
      } catch (err) {
        if (attempt >= attempts || !isRetryable(err) || req.signal?.aborted) throw err;
        const delay = 250 * 2 ** (attempt - 1);
        this.#log.debug("retrying request", { method: req.method, path: req.path, attempt, delay });
        await sleep(delay, req.signal);
      }
    }
  }

  async #once<T>(req: HttpRequest, url: string): Promise<T> {
    const headers: Record<string, string> = {
      accept: req.responseType === "text" ? "text/csv, text/plain, application/json" : "application/json",
      "user-agent": `envos-app/${VERSION}`,
    };
    if (this.#token) headers.authorization = `Bearer ${this.#token}`;
    let body: string | undefined;
    if (req.body !== undefined) {
      headers["content-type"] = "application/json";
      body = JSON.stringify(req.body);
    }

    const timeout = AbortSignal.timeout(this.#timeoutMs);
    const signal = req.signal ? AbortSignal.any([req.signal, timeout]) : timeout;
    const details: HttpErrorDetails = { site: this.#site, status: 0, method: req.method, path: req.path };

    let res: Response;
    let text: string;
    try {
      res = await this.#fetch(url, { method: req.method, headers, body, redirect: "manual", signal });
      details.status = res.status;
      if (res.status >= 300 && res.status < 400) {
        await res.body?.cancel();
        throw new AuthError(
          `${req.method} ${req.path} was redirected (HTTP ${res.status}). EnvOS redirects requests ` +
            `with a missing or invalid token${this.#site ? `; check the token for site "${this.#site}"` : ""}.`,
          details,
        );
      }
      text = await res.text();
    } catch (err) {
      if (err instanceof EnvosHttpError || req.signal?.aborted) throw err;
      const timedOut = timeout.aborted;
      throw new NetworkError(
        timedOut
          ? `${req.method} ${req.path} timed out after ${this.#timeoutMs} ms`
          : `${req.method} ${req.path} failed: ${errorMessage(err)}`,
        { site: this.#site, cause: err, timeout: timedOut },
      );
    }

    const contentType = res.headers.get("content-type") ?? "";
    let parsed: unknown;
    if (contentType.includes("json") && text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = undefined;
      }
    }

    const errorBody = isPlainObject(parsed) && parsed.status === "error" ? parsed : undefined;
    if (!res.ok || errorBody) {
      throw toHttpError(res, errorBody, text, details);
    }
    if (req.responseType === "text") return text as T;
    if (parsed === undefined) {
      throw new ServerError(
        `${req.method} ${req.path} returned a non-JSON response (${contentType || "no content-type"})`,
        details,
      );
    }
    return parsed as T;
  }

  #url(path: string, query: Record<string, QueryValue> | undefined): string {
    const url = new URL(this.apiBase + path);
    for (const [key, value] of Object.entries(query ?? {})) {
      if (value === undefined || value === null || value === "") continue;
      url.searchParams.append(key, value instanceof Date ? value.toISOString() : String(value));
    }
    return url.toString();
  }
}

function toHttpError(
  res: Response,
  body: Record<string, unknown> | undefined,
  text: string,
  details: HttpErrorDetails,
): EnvosHttpError {
  const status = typeof body?.code === "number" ? body.code : res.status;
  const withStatus = {
    ...details,
    status,
    envosVersion: typeof body?.envos_version === "string" ? body.envos_version : undefined,
  };
  const reason =
    typeof body?.error === "string" ? body.error : text.trim().slice(0, 300) || res.statusText || "no details";
  const message = `${details.method} ${details.path} failed with HTTP ${status}: ${reason}`;
  if (status === 400) return new BadRequestError(message, withStatus);
  if (status === 401 || status === 403) return new AuthError(message, withStatus);
  if (status === 404) return new NotFoundError(message, withStatus);
  if (status >= 500) return new ServerError(message, withStatus);
  return new EnvosHttpError("ENVOS_HTTP", message, withStatus);
}

function isRetryable(err: unknown): boolean {
  if (err instanceof NetworkError) return true;
  return err instanceof ServerError && RETRYABLE_STATUS.has(err.status);
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        reject(signal.reason);
      },
      { once: true },
    );
  });
}
