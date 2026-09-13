import { ConfigError } from "./errors.js";

/** Path of the live stream websocket. */
export const LIVE_STREAM_PATH = "/comms";

/** The addresses envos-app derives from one site URL. */
export interface SiteEndpoints {
  /** e.g. `https://c1234-abcd.microclimates.com` */
  origin: string;
  /** REST base, e.g. `https://c1234-abcd.microclimates.com/api/v2` */
  apiBase: string;
  /** Live stream websocket URL. */
  commsUrl: string;
}

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

/**
 * Resolve a site URL into its REST and stream endpoints.
 *
 * Accepts any of the forms people paste:
 * - `https://c1234-abcd.microclimates.com`
 * - `https://c1234-abcd.microclimates.com/api/v2`
 * - `https://192.168.1.20:8443` (local network)
 *
 * Any other path is kept as a mount prefix.
 *
 * Plain `http:` is only allowed for loopback addresses, so a token is never sent unencrypted
 * across a network.
 */
export function resolveSiteEndpoints(input: string, siteName?: string): SiteEndpoints {
  const raw = typeof input === "string" ? input.trim() : "";
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new ConfigError(
      `Invalid site URL ${JSON.stringify(input)}. Expected something like ` +
        `https://c1234-abcd.microclimates.com`,
      { site: siteName },
    );
  }

  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new ConfigError(`Site URL must use https: (got ${url.protocol})`, { site: siteName });
  }
  if (url.protocol === "http:" && !LOOPBACK.has(url.hostname)) {
    throw new ConfigError(
      `Site URL ${url.origin} uses http:. Use https: so the API token is encrypted in transit.`,
      { site: siteName },
    );
  }

  // Strip the suffix envos-app adds itself; whatever remains is a mount prefix, usually "".
  const prefix = url.pathname.replace(/\/+$/, "").replace(/\/api\/v2$/, "");

  const base = url.origin + prefix;
  return {
    origin: url.origin,
    apiBase: `${base}/api/v2`,
    commsUrl: `${base.replace(/^http/, "ws")}${LIVE_STREAM_PATH}`,
  };
}
