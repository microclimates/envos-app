/** True for `{}`-style objects (not arrays, not class instances, not null). */
export function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * Read a dotted path such as `"state.out.temp"`. Returns `undefined` when any step is missing.
 *
 * @example getPath(card, "state.out.humid") // 71
 */
export function getPath(target: unknown, path: string): unknown {
  let current: unknown = target;
  for (const key of path.split(".")) {
    if (current === null || typeof current !== "object") return undefined;
    current = (current as Record<string, unknown>)[key];
  }
  return current;
}

/**
 * The dotted paths whose values differ between two objects. Plain objects are compared key by
 * key; arrays and other values are compared as a whole.
 *
 * @example diffPaths({ out: { temp: 1, rh: 2 } }, { out: { temp: 3, rh: 2 } }) // ["out.temp"]
 */
export function diffPaths(before: unknown, after: unknown, prefix = ""): string[] {
  if (isPlainObject(before) && isPlainObject(after)) {
    const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
    const changed: string[] = [];
    for (const key of keys) {
      changed.push(...diffPaths(before[key], after[key], prefix ? `${prefix}.${key}` : key));
    }
    return changed;
  }
  if (Object.is(before, after)) return [];
  if (
    before !== null &&
    after !== null &&
    typeof before === "object" &&
    typeof after === "object" &&
    JSON.stringify(before) === JSON.stringify(after)
  ) {
    return [];
  }
  return [prefix];
}

/** Recursively freeze an object graph in place. */
export function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
