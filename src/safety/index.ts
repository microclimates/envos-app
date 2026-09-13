import { appendFile, mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { WRITE_REQUIREMENTS, canWrite, type AuthLevel, type WriteOp } from "../model/auth.js";
import type { Category, Envelope } from "../model/types.js";
import type { Logger } from "../logging/index.js";
import { errorMessage } from "../util/object.js";
import { WriteDeniedError } from "../client/errors.js";

/** What to do when an app writes inputs or runs tasks directly on a `device` card. */
export type DeviceWritePolicy = "allow" | "warn" | "deny";

export interface AuditEntry {
  time: string;
  site: string;
  op: WriteOp;
  cardId: string;
  body: unknown;
  outcome: "sent" | "dry-run" | "denied" | "failed";
  error?: string;
}

/** Receives a record of every write an app attempts. */
export interface AuditSink {
  record(entry: AuditEntry): void | Promise<void>;
}

/** Audit to a logger at `info` level. */
export function loggerAuditSink(logger: Logger): AuditSink {
  return {
    record(entry) {
      logger.info("write", { ...entry });
    },
  };
}

/** Append one JSON line per write to a file, creating directories as needed. */
export function jsonlAuditSink(filePath: string): AuditSink {
  let ready: Promise<unknown> | undefined;
  return {
    async record(entry) {
      ready ??= mkdir(dirname(filePath), { recursive: true });
      await ready;
      await appendFile(filePath, JSON.stringify(entry) + "\n", "utf8");
    },
  };
}

/** The outcome of a write that was not blocked. */
export interface WriteResult {
  site: string;
  op: WriteOp;
  cardId: string;
  /**
   * True when EnvOS accepted the change onto the card's input queue. Accepted is not applied:
   * read `state.out` back to see what the card did.
   */
  queued: boolean;
  /** True when the site runs with `dryRun` and nothing was sent. */
  dryRun: boolean;
  envosVersion?: string;
}

export interface WriteGuardOptions {
  site: string;
  auth: AuthLevel;
  dryRun?: boolean | undefined;
  deviceWrites?: DeviceWritePolicy | undefined;
  audit?: AuditSink[] | undefined;
  logger: Logger;
  /** Category of a card when it is known locally (e.g. from live data). */
  categoryOf?: ((cardId: string) => Category | undefined) | undefined;
}

/** Checks, audits and (unless dry-running) sends every write. */
export class WriteGuard {
  readonly site: string;
  readonly auth: AuthLevel;
  readonly dryRun: boolean;
  readonly deviceWrites: DeviceWritePolicy;
  readonly #audit: AuditSink[];
  readonly #log: Logger;
  readonly #categoryOf: (cardId: string) => Category | undefined;

  constructor(options: WriteGuardOptions) {
    this.site = options.site;
    this.auth = options.auth;
    this.dryRun = options.dryRun ?? false;
    this.deviceWrites = options.deviceWrites ?? "warn";
    this.#audit = options.audit ?? [];
    this.#log = options.logger;
    this.#categoryOf = options.categoryOf ?? (() => undefined);
  }

  async perform(op: WriteOp, cardId: string, body: unknown, send: () => Promise<Envelope>): Promise<WriteResult> {
    const base = { site: this.site, op, cardId };

    if (!canWrite(this.auth, op)) {
      const err = WriteDeniedError.auth({ ...base, required: WRITE_REQUIREMENTS[op], granted: this.auth });
      await this.#record({ ...base, body, outcome: "denied", error: err.message });
      throw err;
    }

    if (op !== "config" && this.deviceWrites !== "allow" && this.#categoryOf(cardId) === "device") {
      if (this.deviceWrites === "deny") {
        const err = WriteDeniedError.devicePolicy(base);
        await this.#record({ ...base, body, outcome: "denied", error: err.message });
        throw err;
      }
      this.#log.warn(
        "writing directly to a device card; apps should normally drive control cards and let EnvOS stage devices",
        base,
      );
    }

    if (this.dryRun) {
      this.#log.info("dry run: write not sent", { ...base, body });
      await this.#record({ ...base, body, outcome: "dry-run" });
      return { ...base, queued: false, dryRun: true };
    }

    try {
      const envelope = await send();
      await this.#record({ ...base, body, outcome: "sent" });
      return { ...base, queued: true, dryRun: false, envosVersion: envelope.envos_version };
    } catch (err) {
      await this.#record({ ...base, body, outcome: "failed", error: errorMessage(err) });
      throw err;
    }
  }

  async #record(entry: Omit<AuditEntry, "time">): Promise<void> {
    const full: AuditEntry = { time: new Date().toISOString(), ...entry };
    for (const sink of this.#audit) {
      try {
        await sink.record(full);
      } catch (err) {
        this.#log.warn("audit sink failed", { error: errorMessage(err) });
      }
    }
  }
}
