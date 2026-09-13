export type LogLevel = "debug" | "info" | "warn" | "error" | "silent";

export type LogFields = Record<string, unknown>;

/** The logger envos-app writes to. Adapt pino, winston, etc. by implementing these five methods. */
export interface Logger {
  debug(message: string, fields?: LogFields): void;
  info(message: string, fields?: LogFields): void;
  warn(message: string, fields?: LogFields): void;
  error(message: string, fields?: LogFields): void;
  /** A logger that adds `fields` to every entry. */
  child(fields: LogFields): Logger;
}

const RANK: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40, silent: 99 };

export interface ConsoleLoggerOptions {
  /** Minimum level written. Default `"info"`, or `ENVOS_LOG_LEVEL` when set. */
  level?: LogLevel;
  /** Write one JSON object per line instead of human-readable text. */
  json?: boolean;
  fields?: LogFields;
}

/** A dependency-free logger that writes to stderr. */
export function createConsoleLogger(options: ConsoleLoggerOptions = {}): Logger {
  const envLevel = process.env.ENVOS_LOG_LEVEL as LogLevel | undefined;
  const level: LogLevel = options.level ?? (envLevel && envLevel in RANK ? envLevel : "info");
  const json = options.json ?? false;
  const base = options.fields ?? {};

  const write = (lvl: Exclude<LogLevel, "silent">, message: string, fields?: LogFields) => {
    if (RANK[lvl] < RANK[level]) return;
    const all = { ...base, ...fields };
    if (json) {
      process.stderr.write(
        JSON.stringify({ time: new Date().toISOString(), level: lvl, msg: message, ...all }) + "\n",
      );
      return;
    }
    const extras = Object.entries(all)
      .map(([k, v]) => `${k}=${typeof v === "string" ? v : JSON.stringify(v)}`)
      .join(" ");
    process.stderr.write(`${lvl.toUpperCase().padEnd(5)} ${message}${extras ? " " + extras : ""}\n`);
  };

  return {
    debug: (m, f) => write("debug", m, f),
    info: (m, f) => write("info", m, f),
    warn: (m, f) => write("warn", m, f),
    error: (m, f) => write("error", m, f),
    child: (fields) => createConsoleLogger({ level, json, fields: { ...base, ...fields } }),
  };
}

/** A logger that discards everything. */
export const silentLogger: Logger = {
  debug() {},
  info() {},
  warn() {},
  error() {},
  child() {
    return silentLogger;
  },
};
