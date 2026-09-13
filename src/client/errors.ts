import type { AuthLevel, WriteOp } from "../model/auth.js";

/**
 * Stable, machine-readable error codes. Compare against `err.code` rather than using
 * `instanceof`, which can fail when two copies of envos-app are installed.
 */
export type EnvosErrorCode =
  | "ENVOS_CONFIG"
  | "ENVOS_NETWORK"
  | "ENVOS_TIMEOUT"
  | "ENVOS_BAD_REQUEST"
  | "ENVOS_AUTH"
  | "ENVOS_NOT_FOUND"
  | "ENVOS_SERVER"
  | "ENVOS_HTTP"
  | "ENVOS_WRITE_DENIED"
  | "ENVOS_NOT_CONNECTED";

export interface EnvosErrorOptions {
  site?: string | undefined;
  cause?: unknown;
}

/** Base class for every error thrown by envos-app. */
export class EnvosError extends Error {
  readonly code: EnvosErrorCode;
  /** Name of the configured site the error relates to, when known. */
  readonly site: string | undefined;

  constructor(code: EnvosErrorCode, message: string, options: EnvosErrorOptions = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = new.target.name;
    this.code = code;
    this.site = options.site;
  }
}

/** The configuration (envos.json, environment, options) is missing or invalid. */
export class ConfigError extends EnvosError {
  constructor(message: string, options?: EnvosErrorOptions) {
    super("ENVOS_CONFIG", message, options);
  }
}

/** The site could not be reached, or did not answer in time. */
export class NetworkError extends EnvosError {
  constructor(message: string, options: EnvosErrorOptions & { timeout?: boolean } = {}) {
    super(options.timeout ? "ENVOS_TIMEOUT" : "ENVOS_NETWORK", message, options);
  }
}

export interface HttpErrorDetails extends EnvosErrorOptions {
  status: number;
  method: string;
  path: string;
  envosVersion?: string | undefined;
}

/** The site answered with a non-2xx status. */
export class EnvosHttpError extends EnvosError {
  readonly status: number;
  readonly method: string;
  /** Request path relative to the API base, without the query string. */
  readonly path: string;
  readonly envosVersion: string | undefined;

  constructor(code: EnvosErrorCode, message: string, details: HttpErrorDetails) {
    super(code, message, details);
    this.status = details.status;
    this.method = details.method;
    this.path = details.path;
    this.envosVersion = details.envosVersion;
  }
}

/** 400: unknown query parameter, unrecognized period, metric not kept, and so on. */
export class BadRequestError extends EnvosHttpError {
  constructor(message: string, details: HttpErrorDetails) {
    super("ENVOS_BAD_REQUEST", message, details);
  }
}

/** The token was missing, invalid, or not allowed to do this (401, 403, or an auth redirect). */
export class AuthError extends EnvosHttpError {
  constructor(message: string, details: HttpErrorDetails) {
    super("ENVOS_AUTH", message, details);
  }
}

/** 404: no card on this site has that id. */
export class NotFoundError extends EnvosHttpError {
  constructor(message: string, details: HttpErrorDetails) {
    super("ENVOS_NOT_FOUND", message, details);
  }
}

/** 5xx: the site had a problem. A 502 on event logs means the log store did not answer. */
export class ServerError extends EnvosHttpError {
  constructor(message: string, details: HttpErrorDetails) {
    super("ENVOS_SERVER", message, details);
  }
}

export type WriteDeniedReason = "auth" | "device-policy";

/**
 * A write was blocked by envos-app before it was sent.
 *
 * - `reason: "auth"`: the site's declared auth level does not allow this write.
 * - `reason: "device-policy"`: the site is configured with `deviceWrites: "deny"` and the
 *   target is a device card.
 */
export class WriteDeniedError extends EnvosError {
  readonly reason: WriteDeniedReason;
  readonly op: WriteOp;
  readonly cardId: string;
  readonly required: AuthLevel | undefined;
  readonly granted: AuthLevel | undefined;

  constructor(
    message: string,
    details: {
      site: string;
      reason: WriteDeniedReason;
      op: WriteOp;
      cardId: string;
      required?: AuthLevel;
      granted?: AuthLevel;
    },
  ) {
    super("ENVOS_WRITE_DENIED", message, { site: details.site });
    this.reason = details.reason;
    this.op = details.op;
    this.cardId = details.cardId;
    this.required = details.required;
    this.granted = details.granted;
  }

  static auth(d: { site: string; op: WriteOp; cardId: string; required: AuthLevel; granted: AuthLevel }) {
    return new WriteDeniedError(
      `Site "${d.site}" is declared with auth "${d.granted}", but writing ${d.op} on card ` +
        `${d.cardId} requires "${d.required}". Use a token with "${d.required}" authority and ` +
        `set "auth": "${d.required}" for this site in envos.json.`,
      { ...d, reason: "auth" },
    );
  }

  static devicePolicy(d: { site: string; op: WriteOp; cardId: string }) {
    return new WriteDeniedError(
      `Card ${d.cardId} is a device card, and site "${d.site}" is configured with ` +
        `deviceWrites: "deny". Drive the control card that stages this device instead.`,
      { ...d, reason: "device-policy" },
    );
  }
}

/** Live data was requested before `site.connect()` finished. */
export class NotConnectedError extends EnvosError {
  constructor(message: string, options?: EnvosErrorOptions) {
    super("ENVOS_NOT_CONNECTED", message, options);
  }
}
