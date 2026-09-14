import { existsSync, readFileSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { CONFIG_FILE, validateConfig, type EnvosConfig, type SiteConfig } from "../config/index.js";
import { ConfigError } from "../client/errors.js";
import type { AuthLevel } from "../model/auth.js";
import { defaultTokenEnv, isValidSiteName } from "../model/names.js";
import { PACKAGE_NAME } from "../version.js";

/** The installed envos-app package directory (works from src/ and dist/). */
export function packageRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (;;) {
    const pkg = join(dir, "package.json");
    if (existsSync(pkg)) {
      try {
        if ((JSON.parse(readFileSync(pkg, "utf8")) as { name?: string }).name === PACKAGE_NAME) return dir;
      } catch {
        // keep looking
      }
    }
    const parent = dirname(dir);
    if (parent === dir) throw new Error("Cannot locate the envos-app package root");
    dir = parent;
  }
}

export const SITES_START = "<!-- envos:sites:start -->";
export const SITES_END = "<!-- envos:sites:end -->";

export const AUTH_ABILITIES: Readonly<Record<AuthLevel, string>> = Object.freeze({
  view: "Read only: cards, schemas, history, events, wires. No writes of any kind.",
  control: "Read, send inputs (`setInput`, `queueTask`, `stopTask`, `setRunning`) and run tasks. No config changes.",
  config: "Read, send inputs, run tasks, and change card config (`setConfig`).",
  admin: "Everything. Apps should not need this; ask for a lower-level token.",
});

/** The generated sites section of a project's AGENTS.md. */
export function renderSitesBlock(config: EnvosConfig): string {
  const names = Object.keys(config.sites);
  const lines = [SITES_START, ""];
  if (names.length === 0) {
    lines.push(
      "No sites are configured yet. Add one with:",
      "",
      "```sh",
      "npx envos-app add-site <name> --url <site url> --auth <view|control|config|admin>",
      "```",
    );
  } else {
    lines.push("| Site | URL | Token auth | Token variable | What this app may do |", "|---|---|---|---|---|");
    for (const name of names) {
      const site = config.sites[name] as SiteConfig;
      const flags = [site.dryRun ? "**dry run: writes are not sent**" : "", site.deviceWrites === "deny" ? "device writes denied" : ""]
        .filter(Boolean)
        .join("; ");
      lines.push(
        `| \`${name}\` | ${site.url} | \`${site.auth}\` | \`${site.tokenEnv ?? defaultTokenEnv(name)}\` | ${AUTH_ABILITIES[site.auth]}${flags ? ` ${flags}` : ""} |`,
      );
      if (site.description) lines.push(`|  | ${site.description} | | | |`);
    }
    lines.push(
      "",
      "Never write above a site's auth level: envos-app throws `WriteDeniedError` before sending. If more authority is",
      "genuinely needed, stop and ask the developer for a new token rather than editing `auth` yourself.",
    );
  }
  lines.push("", SITES_END);
  return lines.join("\n");
}

/** Replace the sites section in AGENTS.md, if the file has one. */
export async function updateSitesBlock(agentsPath: string, config: EnvosConfig): Promise<boolean> {
  let text: string;
  try {
    text = await readFile(agentsPath, "utf8");
  } catch {
    return false;
  }
  const start = text.indexOf(SITES_START);
  const end = text.indexOf(SITES_END);
  if (start === -1 || end === -1 || end < start) return false;
  await writeFile(agentsPath, text.slice(0, start) + renderSitesBlock(config) + text.slice(end + SITES_END.length), "utf8");
  return true;
}

export interface NewSite {
  name: string;
  url: string;
  auth: AuthLevel;
  tokenEnv?: string | undefined;
  description?: string | undefined;
  dryRun?: boolean | undefined;
}

/**
 * Add (or replace) a site in `<dir>/envos.json`, list its token variable in `.env.example`, and
 * refresh the sites section of AGENTS.md.
 */
export async function addSiteToProject(dir: string, site: NewSite): Promise<{ config: EnvosConfig; tokenEnv: string; replaced: boolean }> {
  if (!isValidSiteName(site.name)) {
    throw new ConfigError(`Invalid site name "${site.name}": use lowercase letters, digits, "-" and "_", starting with a letter`);
  }
  const configPath = join(dir, CONFIG_FILE);
  let raw: Record<string, unknown> = { $schema: "./node_modules/@microclimates/envos-app/schema/envos.schema.json", sites: {} };
  if (existsSync(configPath)) {
    try {
      raw = JSON.parse(await readFile(configPath, "utf8")) as Record<string, unknown>;
    } catch (err) {
      throw new ConfigError(`${configPath} is not valid JSON`, { cause: err });
    }
  }
  const sites = (raw.sites ?? {}) as Record<string, unknown>;
  const replaced = site.name in sites;
  const entry: SiteConfig = { url: site.url, auth: site.auth };
  if (site.tokenEnv) entry.tokenEnv = site.tokenEnv;
  if (site.dryRun) entry.dryRun = true;
  if (site.description) entry.description = site.description;
  sites[site.name] = entry;
  raw.sites = sites;

  const { $schema: _schema, ...toValidate } = raw;
  const config = validateConfig(toValidate, configPath);
  await writeFile(configPath, JSON.stringify(raw, null, 2) + "\n", "utf8");

  const tokenEnv = site.tokenEnv ?? defaultTokenEnv(site.name);
  const examplePath = join(dir, ".env.example");
  const example = existsSync(examplePath) ? await readFile(examplePath, "utf8") : "";
  if (!new RegExp(`^${tokenEnv}=`, "m").test(example)) {
    const prefix = example && !example.endsWith("\n") ? "\n" : "";
    await writeFile(
      examplePath,
      `${example}${prefix}# ${site.auth}-level API token for site "${site.name}" (${site.url})\n${tokenEnv}=\n`,
      "utf8",
    );
  }
  await updateSitesBlock(join(dir, "AGENTS.md"), config);
  return { config, tokenEnv, replaced };
}
