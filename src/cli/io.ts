import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";
import { parseEnv } from "node:util";

/** Load `<dir>/.env` into `env`, never overriding variables that are already set. */
export function loadDotEnv(dir: string, env: NodeJS.ProcessEnv): void {
  const file = join(dir, ".env");
  if (!existsSync(file)) return;
  for (const [key, value] of Object.entries(parseEnv(readFileSync(file, "utf8")))) {
    if (env[key] === undefined && value !== undefined) env[key] = value;
  }
}

export interface CliIO {
  out(line?: string): void;
  err(line?: string): void;
  /** True when questions can be asked. */
  interactive: boolean;
  prompt(question: string, fallback?: string): Promise<string>;
  cwd: string;
  env: NodeJS.ProcessEnv;
}

export function processIO(): CliIO {
  return {
    out: (line = "") => process.stdout.write(line + "\n"),
    err: (line = "") => process.stderr.write(line + "\n"),
    interactive: Boolean(process.stdin.isTTY && process.stdout.isTTY),
    async prompt(question, fallback) {
      const rl = createInterface({ input: process.stdin, output: process.stdout });
      try {
        const answer = (await rl.question(`${question}${fallback ? ` (${fallback})` : ""}: `)).trim();
        return answer || fallback || "";
      } finally {
        rl.close();
      }
    },
    cwd: process.cwd(),
    env: process.env,
  };
}

const useColor = Boolean(process.stdout.isTTY) && !process.env.NO_COLOR;
const paint = (code: number) => (text: string) => (useColor ? `[${code}m${text}[0m` : text);

export const style = {
  bold: paint(1),
  dim: paint(2),
  red: paint(31),
  green: paint(32),
  yellow: paint(33),
  cyan: paint(36),
};
