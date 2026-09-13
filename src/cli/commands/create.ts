import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { basename, join, relative, resolve } from "node:path";
import { parseArgs } from "node:util";
import { ConfigError } from "../../client/errors.js";
import { AUTH_LEVELS, isAuthLevel } from "../../model/auth.js";
import { defaultTokenEnv } from "../../model/names.js";
import { VERSION } from "../../version.js";
import type { CliIO } from "../io.js";
import { style } from "../io.js";
import { addSiteToProject, packageRoot, renderSitesBlock, type NewSite } from "../project.js";

export const CREATE_HELP = `Usage: envos-app create [directory] [options]

Create a new EnvOS app.

Options:
  -t, --template <name>   Template to use (default: basic)
      --site <name>       Name for the first site (default: main)
      --url <url>         Site URL, e.g. https://c1234-abcd.microclimates.com
      --auth <level>      Auth level of the site's token: view, control, config, admin
      --token-env <name>  Environment variable for the token (default: ENVOS_<SITE>_TOKEN)
  -y, --yes               Do not ask questions
  -h, --help              Show this help`;

export interface ScaffoldOptions {
  targetDir: string;
  template?: string;
  appName?: string;
  site?: NewSite;
}

/** Copy a template into `targetDir`, fill in placeholders, and add the first site. */
export async function scaffold(options: ScaffoldOptions): Promise<{ dir: string; files: string[] }> {
  const dir = resolve(options.targetDir);
  const template = options.template ?? "basic";
  const templateDir = join(packageRoot(), "templates", template);
  if (!existsSync(templateDir)) {
    const available = await readdir(join(packageRoot(), "templates"));
    throw new ConfigError(`Unknown template "${template}". Available: ${available.join(", ")}`);
  }
  if (existsSync(dir) && (await readdir(dir)).length > 0) {
    throw new ConfigError(`${dir} already exists and is not empty`);
  }

  const appName = toPackageName(options.appName ?? basename(dir));
  const replacements: Record<string, string> = {
    "{{appName}}": appName,
    "{{envosAppVersion}}": `^${VERSION}`,
  };
  const files: string[] = [];
  await copyTemplate(templateDir, dir, replacements, files);

  const agentsPath = join(dir, "AGENTS.md");
  if (existsSync(agentsPath)) {
    const text = await readFile(agentsPath, "utf8");
    await writeFile(agentsPath, text.replace("{{sites}}", renderSitesBlock({ sites: {} })), "utf8");
  }
  if (options.site) await addSiteToProject(dir, options.site);
  return { dir, files: files.map((f) => relative(dir, f)) };
}

async function copyTemplate(from: string, to: string, replacements: Record<string, string>, files: string[]): Promise<void> {
  await mkdir(to, { recursive: true });
  for (const entry of await readdir(from, { withFileTypes: true })) {
    const source = join(from, entry.name);
    // npm drops files named .gitignore from packages, so templates store them as _gitignore.
    const target = join(to, entry.name === "_gitignore" ? ".gitignore" : entry.name);
    if (entry.isDirectory()) {
      await copyTemplate(source, target, replacements, files);
    } else {
      let text = await readFile(source, "utf8");
      for (const [placeholder, value] of Object.entries(replacements)) text = text.replaceAll(placeholder, value);
      await writeFile(target, text, "utf8");
      files.push(target);
    }
  }
}

export function toPackageName(name: string): string {
  const cleaned = name
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^[._-]+|[._-]+$/g, "");
  return cleaned || "my-envos-app";
}

export async function runCreate(args: string[], io: CliIO): Promise<number> {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      template: { type: "string", short: "t" },
      site: { type: "string" },
      url: { type: "string" },
      auth: { type: "string" },
      "token-env": { type: "string" },
      yes: { type: "boolean", short: "y" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help) {
    io.out(CREATE_HELP);
    return 0;
  }
  const ask = io.interactive && !values.yes;

  let directory = positionals[0];
  if (!directory) {
    if (!ask) throw new ConfigError("Give a directory: envos-app create <directory>");
    directory = await io.prompt("Project directory", "my-envos-app");
  }

  let url = values.url;
  if (url === undefined && ask) url = await io.prompt("Site URL (leave blank to add later)", "");
  let site: NewSite | undefined;
  if (url) {
    const name = values.site ?? (ask ? await io.prompt("Site name", "main") : "main");
    let auth = values.auth;
    if (auth === undefined) {
      if (!ask) throw new ConfigError("--auth is required with --url: the level the site's token was issued with");
      auth = await io.prompt(`Auth level of the token (${AUTH_LEVELS.join(", ")})`, "view");
    }
    if (!isAuthLevel(auth)) throw new ConfigError(`--auth must be one of ${AUTH_LEVELS.join(", ")}`);
    site = { name, url, auth, tokenEnv: values["token-env"] };
  }

  const target = resolve(io.cwd, directory);
  const { dir } = await scaffold({ targetDir: target, template: values.template, site });

  const relativeDir = relative(io.cwd, dir) || ".";
  const rel = relativeDir.startsWith("..") ? dir : relativeDir;
  io.out("");
  io.out(style.green(`Created ${rel}`));
  io.out("");
  io.out("Next steps:");
  io.out(`  cd ${rel}`);
  io.out("  npm install");
  if (site) {
    const variable = site.tokenEnv ?? defaultTokenEnv(site.name);
    io.out(`  cp .env.example .env     ${style.dim(`# then set ${variable} to your ${site.auth}-level token`)}`);
  } else {
    io.out(`  npx envos-app add-site main --url <site url> --auth <level>`);
    io.out(`  cp .env.example .env     ${style.dim("# then set the token")}`);
  }
  io.out("  npm run doctor           " + style.dim("# check the connection"));
  io.out("  npm run dev              " + style.dim("# run the app, restarting on changes"));
  io.out("");
  io.out(style.dim("Open the folder in your AI coding tool: AGENTS.md tells it how to build on EnvOS."));
  return 0;
}
