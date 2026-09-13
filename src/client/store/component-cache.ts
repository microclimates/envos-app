import type { Component } from "../../model/types.js";
import { deepFreeze } from "../../util/object.js";

const DEFINITION_KEYS = ["configs", "inputs", "outputs", "tasks", "activeVersion", "alertSpecs"];

/**
 * True for a complete class definition, as opposed to the `{ id, category, mfr, model }`
 * summary that `GET /cards` returns.
 */
export function isFullComponent(component: unknown): component is Component {
  if (component === null || typeof component !== "object") return false;
  const c = component as Record<string, unknown>;
  return typeof c.id === "string" && DEFINITION_KEYS.some((key) => key in c);
}

/**
 * One copy of each component class definition, shared by every card of that class.
 *
 * Entries are stored frozen and handed out as deep copies, so code that changes a component
 * it was given can never alter the definition seen by the rest of the app.
 */
export class ComponentCache {
  readonly #byId = new Map<string, Component>();

  /**
   * Cache a definition. Summaries are ignored. An existing entry is replaced only when
   * `activeVersion` changes, because a class is immutable within a version.
   * Returns true when the cache changed.
   */
  set(component: Component): boolean {
    if (!isFullComponent(component)) return false;
    const existing = this.#byId.get(component.id);
    if (existing && existing.activeVersion === component.activeVersion) return false;
    this.#byId.set(component.id, deepFreeze(structuredClone(component)));
    return true;
  }

  setAll(components: Iterable<Component>): void {
    for (const component of components) this.set(component);
  }

  has(id: string): boolean {
    return this.#byId.has(id);
  }

  /** A deep, mutable copy of the definition. */
  get(id: string): Component | undefined {
    const component = this.#byId.get(id);
    return component ? structuredClone(component) : undefined;
  }

  /** The shared frozen definition, without copying. Use for read-only lookups in hot paths. */
  peek(id: string): Readonly<Component> | undefined {
    return this.#byId.get(id);
  }

  ids(): string[] {
    return [...this.#byId.keys()];
  }

  get size(): number {
    return this.#byId.size;
  }

  clear(): void {
    this.#byId.clear();
  }
}
