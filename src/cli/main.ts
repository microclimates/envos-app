import { EnvosError } from "../client/errors.js";
import { VERSION } from "../version.js";
import { runAddSite } from "./commands/add-site.js";
import { runCards } from "./commands/cards.js";
import { runCreate } from "./commands/create.js";
import { runDoctor } from "./commands/doctor.js";
import { processIO, style, type CliIO } from "./io.js";

export const HELP = `envos-app ${VERSION}: build Node.js apps for EnvOS

Usage: envos-app <command> [options]

Commands:
  create [dir]      Create a new EnvOS app
  add-site <name>   Add a site to envos.json
  doctor            Check config, token and connection for each site
  cards             List the cards on a site

Run "envos-app <command> --help" for options.
Docs: https://github.com/microclimates/envos-app#readme
API explorer: https://go.microclimates.com/developer`;

export async function main(argv: string[], io: CliIO = processIO()): Promise<number> {
  const [command, ...rest] = argv;
  try {
    switch (command) {
      case "create":
        return await runCreate(rest, io);
      case "add-site":
        return await runAddSite(rest, io);
      case "doctor":
        return await runDoctor(rest, io);
      case "cards":
        return await runCards(rest, io);
      case "-v":
      case "--version":
      case "version":
        io.out(VERSION);
        return 0;
      case undefined:
      case "-h":
      case "--help":
      case "help":
        io.out(HELP);
        return 0;
      default:
        io.err(`Unknown command "${command}"\n\n${HELP}`);
        return 1;
    }
  } catch (err) {
    if (err instanceof EnvosError || (err instanceof Error && "code" in err && String(err.code).startsWith("ERR_PARSE_ARGS"))) {
      io.err(style.red(`error: ${err.message}`));
    } else {
      io.err(style.red(err instanceof Error ? (err.stack ?? err.message) : String(err)));
    }
    return 1;
  }
}
