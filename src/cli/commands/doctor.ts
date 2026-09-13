import { dirname, resolve } from "node:path";
import { parseArgs } from "node:util";
import { EnvosSite } from "../../client/EnvosSite.js";
import { ConfigError } from "../../client/errors.js";
import { resolveSiteEndpoints } from "../../client/url.js";
import { loadConfig, resolveToken, type SiteConfig } from "../../config/index.js";
import { defaultTokenEnv } from "../../model/names.js";
import { errorMessage } from "../../util/object.js";
import type { CliIO } from "../io.js";
import { loadDotEnv, style } from "../io.js";
import { AUTH_ABILITIES } from "../project.js";

export const DOCTOR_HELP = `Usage: envos-app doctor [options]

Check configuration, connectivity, token and live stream for each site.

Options:
      --site <name>     Check one site (default: all)
      --cwd <dir>       Project directory (default: current directory)
      --timeout <ms>    Per-check timeout (default: 15000)
  -h, --help            Show this help`;

export async function runDoctor(args: string[], io: CliIO): Promise<number> {
  const { values } = parseArgs({
    args,
    options: {
      site: { type: "string" },
      cwd: { type: "string" },
      timeout: { type: "string" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help) {
    io.out(DOCTOR_HELP);
    return 0;
  }
  const timeoutMs = Number(values.timeout ?? 15_000);
  const cwd = resolve(io.cwd, values.cwd ?? ".");
  loadDotEnv(cwd, io.env);
  const config = await loadConfig({ cwd, env: io.env });
  if (config.path) loadDotEnv(dirname(config.path), io.env);
  io.out(style.dim(`Config: ${config.path ?? "ENVOS_URL environment variable"}`));

  const names = values.site ? [values.site] : Object.keys(config.sites);
  if (names.length === 0) throw new ConfigError("No sites configured. Add one with: npx envos-app add-site <name> --url <url> --auth <level>");
  let problems = 0;

  for (const name of names) {
    const siteConfig = config.sites[name] as SiteConfig | undefined;
    if (!siteConfig) throw new ConfigError(`No site named "${name}". Configured: ${Object.keys(config.sites).join(", ")}`);
    const check = (ok: boolean, label: string, detail = "") => {
      if (!ok) problems++;
      io.out(`  ${ok ? style.green("✔") : style.red("✖")} ${label.padEnd(15)} ${ok ? style.dim(detail) : detail}`);
    };

    io.out("");
    io.out(style.bold(`Site "${name}"`));
    check(true, "url", resolveSiteEndpoints(siteConfig.url, name).apiBase);

    let token: string | undefined;
    try {
      token = resolveToken(name, siteConfig, io.env);
      check(true, "token variable", `${siteConfig.tokenEnv ?? defaultTokenEnv(name)} is set`);
    } catch (err) {
      check(false, "token variable", errorMessage(err));
    }

    const site = new EnvosSite({ name, url: siteConfig.url, token, auth: siteConfig.auth, timeoutMs, retries: 0 });
    try {
      const { envosVersion } = await site.health();
      check(true, "reachable", `EnvOS ${envosVersion}`);
    } catch (err) {
      check(false, "reachable", errorMessage(err));
      continue;
    }
    if (!token) continue;

    try {
      const cards = await site.cards.list({ include: ["id"] });
      check(true, "token accepted", `${cards.length} cards visible`);
    } catch (err) {
      check(false, "token accepted", errorMessage(err));
      continue;
    }

    try {
      await site.connect({ timeoutMs });
      check(true, "live stream", `${site.live.size} cards in snapshot`);
    } catch (err) {
      check(false, "live stream", errorMessage(err));
    } finally {
      await site.close();
    }

    io.out(`  ${style.cyan("i")} ${"declared auth".padEnd(15)} ${siteConfig.auth}: ${AUTH_ABILITIES[siteConfig.auth]}`);
    io.out(style.dim(`    EnvOS enforces the token's real level. If writes fail with ENVOS_AUTH, the token is lower than declared.`));
    if (siteConfig.dryRun) io.out(style.yellow("  ! dryRun is on: writes are logged, not sent"));
  }

  io.out("");
  io.out(problems ? style.red(`${problems} problem${problems === 1 ? "" : "s"} found`) : style.green("All checks passed"));
  return problems ? 1 : 0;
}
