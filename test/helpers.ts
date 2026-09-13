import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { CliIO } from "../src/cli/io.js";
import type { LogFields, Logger } from "../src/index.js";

export interface LogEntry {
  level: "debug" | "info" | "warn" | "error";
  message: string;
  fields: LogFields;
}

/** A logger that records everything. */
export function captureLogger(): Logger & { entries: LogEntry[] } {
  const entries: LogEntry[] = [];
  const make = (base: LogFields): Logger => {
    const write = (level: LogEntry["level"]) => (message: string, fields?: LogFields) => {
      entries.push({ level, message, fields: { ...base, ...fields } });
    };
    return {
      debug: write("debug"),
      info: write("info"),
      warn: write("warn"),
      error: write("error"),
      child: (fields) => make({ ...base, ...fields }),
    };
  };
  return Object.assign(make({}), { entries });
}

/** Poll until `predicate` is truthy. */
export async function waitFor(predicate: () => unknown, timeoutMs = 3000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error(`waitFor timed out after ${timeoutMs} ms`);
    await sleep(10);
  }
}

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function tempDir(prefix = "envos-app-test-"): Promise<string> {
  return mkdtemp(join(tmpdir(), prefix));
}

export function fakeIO(cwd: string, env: NodeJS.ProcessEnv = {}): CliIO & { stdout: string[]; stderr: string[] } {
  const stdout: string[] = [];
  const stderr: string[] = [];
  return {
    stdout,
    stderr,
    out: (line = "") => void stdout.push(line),
    err: (line = "") => void stderr.push(line),
    interactive: false,
    prompt: () => Promise.reject(new Error("prompt() called in a non-interactive test")),
    cwd,
    env,
  };
}
