import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { ConfigError } from "../../client/errors.js";
import { AUTH_LEVELS, isAuthLevel } from "../../model/auth.js";
import type { CliIO } from "../io.js";
import { style } from "../io.js";
import { addSiteToProject, AUTH_ABILITIES } from "../project.js";

export const ADD_SITE_HELP = `Usage: envos-app add-site <name> --url <url> --auth <level> [options]

Add or replace a site in envos.json.

Options:
      --url <url>           Site URL, e.g. https://c1234-abcd.microclimates.com
      --auth <level>        Auth level the token was issued with: view, control, config, admin
      --token-env <name>    Environment variable for the token (default: ENVOS_<NAME>_TOKEN)
      --description <text> What this site is, for people and coding agents
      --dry-run             Log writes instead of sending them
      --cwd <dir>           Project directory (default: current directory)
  -h, --help                Show this help`;

export async function runAddSite(args: string[], io: CliIO): Promise<number> {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      url: { type: "string" },
      auth: { type: "string" },
      "token-env": { type: "string" },
      description: { type: "string" },
      "dry-run": { type: "boolean" },
      cwd: { type: "string" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help) {
    io.out(ADD_SITE_HELP);
    return 0;
  }

  let name = positionals[0];
  let url = values.url;
  let auth = values.auth;
  if (io.interactive) {
    name ??= await io.prompt("Site name", "main");
    url ??= await io.prompt("Site URL");
    auth ??= await io.prompt(`Auth level of the token (${AUTH_LEVELS.join(", ")})`, "view");
  }
  if (!name || !url || !auth) throw new ConfigError(`Missing arguments.\n\n${ADD_SITE_HELP}`);
  if (!isAuthLevel(auth)) throw new ConfigError(`--auth must be one of ${AUTH_LEVELS.join(", ")}`);

  const dir = resolve(io.cwd, values.cwd ?? ".");
  const { tokenEnv, replaced } = await addSiteToProject(dir, {
    name,
    url,
    auth,
    tokenEnv: values["token-env"],
    description: values.description,
    dryRun: values["dry-run"],
  });

  io.out(style.green(`${replaced ? "Updated" : "Added"} site "${name}"`) + style.dim(` (${auth})`));
  io.out(style.dim(`  ${AUTH_ABILITIES[auth]}`));
  io.out("");
  io.out(`Put the token in .env (git-ignored):  ${tokenEnv}=...`);
  io.out(`Then check it:                        npx envos-app doctor --site ${name}`);
  return 0;
}
