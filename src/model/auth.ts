/**
 * Authorization levels. Every API token on an EnvOS site is bound to one of these, and each
 * level includes everything below it.
 *
 * - `view`: read cards, schemas, history, events, wires.
 * - `control`: also send inputs (`state.in`) and run tasks.
 * - `config`: also change card configuration.
 * - `admin`: everything, including site administration. Apps should never need this.
 */
export const AUTH_LEVELS = ["view", "control", "config", "admin"] as const;

export type AuthLevel = (typeof AUTH_LEVELS)[number];

/** The kinds of write the API accepts. */
export type WriteOp = "config" | "input" | "run";

/** The minimum level the server requires for each write. */
export const WRITE_REQUIREMENTS: Readonly<Record<WriteOp, AuthLevel>> = Object.freeze({
  config: "config",
  input: "control",
  run: "control",
});

export function isAuthLevel(value: unknown): value is AuthLevel {
  return typeof value === "string" && (AUTH_LEVELS as readonly string[]).includes(value);
}

/** True when `granted` includes `required`. */
export function authAllows(granted: AuthLevel, required: AuthLevel): boolean {
  return AUTH_LEVELS.indexOf(granted) >= AUTH_LEVELS.indexOf(required);
}

/** True when a token at `granted` may perform `op`. */
export function canWrite(granted: AuthLevel, op: WriteOp): boolean {
  return authAllows(granted, WRITE_REQUIREMENTS[op]);
}
