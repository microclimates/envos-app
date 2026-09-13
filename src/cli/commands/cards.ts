import { dirname, resolve } from "node:path";
import { parseArgs } from "node:util";
import { EnvosClient } from "../../client/EnvosClient.js";
import { loadConfig } from "../../config/index.js";
import type { CardSummary } from "../../model/types.js";
import type { CliIO } from "../io.js";
import { loadDotEnv, style } from "../io.js";

export const CARDS_HELP = `Usage: envos-app cards [options]

List the cards on a site.

Options:
      --site <name>     Site to list (default: the only site)
      --filter <expr>   Server-side filter, e.g. 'component.category="monitor"'
      --json            Print JSON
      --cwd <dir>       Project directory (default: current directory)
  -h, --help            Show this help`;

const CATEGORY_ORDER = ["device", "monitor", "automation", "control", "setting", "map"];

export async function runCards(args: string[], io: CliIO): Promise<number> {
  const { values } = parseArgs({
    args,
    options: {
      site: { type: "string" },
      filter: { type: "string" },
      json: { type: "boolean" },
      cwd: { type: "string" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help) {
    io.out(CARDS_HELP);
    return 0;
  }

  const cwd = resolve(io.cwd, values.cwd ?? ".");
  loadDotEnv(cwd, io.env);
  const config = await loadConfig({ cwd, env: io.env });
  if (config.path) loadDotEnv(dirname(config.path), io.env);
  const client = new EnvosClient({ sites: config.sites, env: io.env });
  const site = client.site(values.site);
  const cards = await site.cards.list({ filter: values.filter });

  if (values.json) {
    io.out(JSON.stringify(cards, null, 2));
    return 0;
  }

  const rank = (c: CardSummary) => {
    const i = CATEGORY_ORDER.indexOf(c.component.category);
    return i === -1 ? CATEGORY_ORDER.length : i;
  };
  cards.sort((a, b) => rank(a) - rank(b) || (a.config.title ?? "").localeCompare(b.config.title ?? ""));

  const rows = cards.map((c) => [
    c.id,
    c.component.category,
    c.component.id,
    c.config.title ?? "",
    c.config.zone ?? "",
    c.state.out.health ?? "",
  ]);
  const header = ["ID", "CATEGORY", "CLASS", "TITLE", "ZONE", "HEALTH"];
  const widths = header.map((h, i) => Math.max(h.length, ...rows.map((r) => (r[i] ?? "").length)));
  const line = (cells: string[]) => cells.map((cell, i) => cell.padEnd(widths[i] ?? 0)).join("  ").trimEnd();

  io.out(style.bold(line(header)));
  for (const row of rows) io.out(line(row));
  io.out(style.dim(`\n${cards.length} cards on site "${site.name}"`));
  return 0;
}
