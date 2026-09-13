import { readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { AUTH_LEVELS, isAuthLevel, type AuthLevel } from "../model/auth.js";
import { defaultTokenEnv, isValidSiteName } from "../model/names.js";
import type { DeviceWritePolicy } from "../safety/index.js";
import { ConfigError } from "../client/errors.js";
import { resolveSiteEndpoints } from "../client/url.js";
import { isPlainObject } from "../util/object.js";

/** The project config file. It never holds secrets. */
export const CONFIG_FILE = "envos.json";

/** One site in envos.json. */
export interface SiteConfig {
  /** Site URL, e.g. `https://c1234-abcd.microclimates.com`. */
  url: string;
  /** The authority the site's token was issued with. */
  auth: AuthLevel;
  /** Environment variable holding the token. Default `ENVOS_<SITE>_TOKEN`. */
  tokenEnv?: string;
  /** Log and audit writes without sending them. */
  dryRun?: boolean;
  /** Inputs and tasks sent straight to device cards. Default `"warn"`. */
  deviceWrites?: DeviceWritePolicy;
  /** Free text for people and coding agents: what this site is. */
  description?: string;
}

export interface EnvosConfig {
  sites: Record<string, SiteConfig>;
}

export interface LoadedConfig extends EnvosConfig {
  /** Absolute path of the envos.json that was read, or undefined when built from environment variables. */
  path: string | undefined;
}

const ENV_NAME = /^[A-Z_][A-Z0-9_]*$/;
const DEVICE_POLICIES = ["allow", "warn", "deny"];
const SITE_KEYS = new Set(["url", "auth", "tokenEnv", "dryRun", "deviceWrites", "description"]);

export { defaultTokenEnv, isValidSiteName };

/** Validate an envos.json object, throwing a {@link ConfigError} that says exactly what to fix. */
export function validateConfig(value: unknown, source = CONFIG_FILE): EnvosConfig {
  if (!isPlainObject(value)) throw new ConfigError(`${source} must contain a JSON object`);
  if (!isPlainObject(value.sites)) {
    throw new ConfigError(`${source} needs a "sites" object, e.g. { "sites": { "main": { ... } } }`);
  }

  const sites: Record<string, SiteConfig> = {};
  for (const [name, raw] of Object.entries(value.sites)) {
    const where = `${source}: sites.${name}`;
    if (!isValidSiteName(name)) {
      throw new ConfigError(
        `${where}: site names are lowercase letters, digits, "-" and "_", starting with a letter`,
      );
    }
    if (!isPlainObject(raw)) throw new ConfigError(`${where} must be an object`);
    if ("token" in raw) {
      throw new ConfigError(
        `${where}: do not put tokens in ${CONFIG_FILE}. Put the token in the environment ` +
          `(${String(raw.tokenEnv ?? defaultTokenEnv(name))}) or in .env, which is git-ignored.`,
        { site: name },
      );
    }
    for (const key of Object.keys(raw)) {
      if (!SITE_KEYS.has(key)) {
        throw new ConfigError(`${where}: unknown key "${key}". Allowed: ${[...SITE_KEYS].join(", ")}`, {
          site: name,
        });
      }
    }
    if (typeof raw.url !== "string") throw new ConfigError(`${where}.url is required`, { site: name });
    resolveSiteEndpoints(raw.url, name);
    if (!isAuthLevel(raw.auth)) {
      throw new ConfigError(
        `${where}.auth must be one of ${AUTH_LEVELS.join(", ")}: the level the site's token was issued with`,
        { site: name },
      );
    }
    const site: SiteConfig = { url: raw.url, auth: raw.auth };
    if (raw.tokenEnv !== undefined) {
      if (typeof raw.tokenEnv !== "string" || !ENV_NAME.test(raw.tokenEnv)) {
        throw new ConfigError(`${where}.tokenEnv must be an environment variable name like ENVOS_MAIN_TOKEN`, {
          site: name,
        });
      }
      site.tokenEnv = raw.tokenEnv;
    }
    if (raw.dryRun !== undefined) {
      if (typeof raw.dryRun !== "boolean") throw new ConfigError(`${where}.dryRun must be true or false`, { site: name });
      site.dryRun = raw.dryRun;
    }
    if (raw.deviceWrites !== undefined) {
      if (typeof raw.deviceWrites !== "string" || !DEVICE_POLICIES.includes(raw.deviceWrites)) {
        throw new ConfigError(`${where}.deviceWrites must be allow, warn or deny`, { site: name });
      }
      site.deviceWrites = raw.deviceWrites as DeviceWritePolicy;
    }
    if (raw.description !== undefined) {
      if (typeof raw.description !== "string") throw new ConfigError(`${where}.description must be a string`, { site: name });
      site.description = raw.description;
    }
    sites[name] = site;
  }
  return { sites };
}

/** Read the token for a site from the environment. */
export function resolveToken(name: string, site: SiteConfig, env: NodeJS.ProcessEnv = process.env): string {
  const variable = site.tokenEnv ?? defaultTokenEnv(name);
  const token = env[variable]?.trim();
  if (!token) {
    throw new ConfigError(
      `No token for site "${name}". Set ${variable} in the environment or in .env ` +
        `(a ${site.auth}-level API token for ${site.url}).`,
      { site: name },
    );
  }
  return token;
}

export interface LoadConfigOptions {
  /** Where to start looking for envos.json (walking up). Default `process.cwd()`. */
  cwd?: string | undefined;
  /** Read this file instead of searching. */
  file?: string | undefined;
  env?: NodeJS.ProcessEnv | undefined;
}

/**
 * Load envos.json from `cwd` or the nearest parent directory.
 *
 * When there is no envos.json but `ENVOS_URL` is set, a single site named `default` is built
 * from `ENVOS_URL`, `ENVOS_AUTH` (default `view`) and `ENVOS_TOKEN`. Handy for one-off scripts.
 */
export async function loadConfig(options: LoadConfigOptions = {}): Promise<LoadedConfig> {
  const env = options.env ?? process.env;
  const path = options.file ? resolve(options.file) : await findUp(CONFIG_FILE, resolve(options.cwd ?? process.cwd()));

  if (!path) {
    if (env.ENVOS_URL) {
      const auth = env.ENVOS_AUTH ?? "view";
      const config = validateConfig(
        { sites: { default: { url: env.ENVOS_URL, auth, tokenEnv: "ENVOS_TOKEN" } } },
        "ENVOS_URL/ENVOS_AUTH environment",
      );
      return { ...config, path: undefined };
    }
    throw new ConfigError(
      `No ${CONFIG_FILE} found in ${options.cwd ?? process.cwd()} or any parent directory. ` +
        `Run "npx envos-app add-site <name> --url <url> --auth <level>", or set ENVOS_URL and ENVOS_TOKEN.`,
    );
  }

  let text: string;
  try {
    text = await readFile(path, "utf8");
  } catch (err) {
    throw new ConfigError(`Cannot read ${path}`, { cause: err });
  }
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (err) {
    throw new ConfigError(`${path} is not valid JSON: ${(err as Error).message}`, { cause: err });
  }
  return { ...validateConfig(json, path), path };
}

async function findUp(fileName: string, start: string): Promise<string | undefined> {
  let dir = start;
  for (;;) {
    const candidate = join(dir, fileName);
    try {
      await readFile(candidate);
      return candidate;
    } catch {
      const parent = dirname(dir);
      if (parent === dir) return undefined;
      dir = parent;
    }
  }
}
