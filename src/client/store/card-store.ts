import type { Card, Category, Component } from "../../model/types.js";
import { diffPaths } from "../../util/object.js";
import { ComponentCache, isFullComponent } from "./component-cache.js";

type ComponentRef = Pick<Component, "id" | "category" | "mfr" | "model" | "activeVersion">;

interface StoredCard {
  id: string;
  component: ComponentRef;
  config: Card["config"];
  state: Card["state"];
}

export interface StoreDiff {
  added: string[];
  removed: string[];
  /** Cards whose config or state differ, with the card as it was before. */
  changed: Array<{ id: string; prior: Card }>;
}

/**
 * Live cards held without their component section. Reads return deep copies with a copy of
 * the class definition attached from the {@link ComponentCache}.
 */
export class CardStore {
  readonly components: ComponentCache;
  readonly #cards = new Map<string, StoredCard>();

  constructor(components: ComponentCache = new ComponentCache()) {
    this.components = components;
  }

  upsert(card: Card): void {
    if (isFullComponent(card.component)) this.components.set(card.component);
    this.#cards.set(card.id, strip(card));
  }

  /** Replace every card, reporting what was added, removed and changed. */
  replaceAll(cards: Iterable<Card>): StoreDiff {
    const next = new Map<string, Card>();
    for (const card of cards) next.set(card.id, card);
    const diff: StoreDiff = { added: [], removed: [], changed: [] };

    for (const id of [...this.#cards.keys()]) {
      if (!next.has(id)) {
        diff.removed.push(id);
        this.#cards.delete(id);
      }
    }
    for (const [id, card] of next) {
      const prior = this.get(id);
      if (!prior) diff.added.push(id);
      else if (changedPaths(prior, card).length > 0) diff.changed.push({ id, prior });
      this.upsert(card);
    }
    return diff;
  }

  remove(id: string): boolean {
    return this.#cards.delete(id);
  }

  has(id: string): boolean {
    return this.#cards.has(id);
  }

  /** A deep copy of the card with its component attached, or undefined. */
  get(id: string): Card | undefined {
    const stored = this.#cards.get(id);
    return stored ? this.#hydrate(stored) : undefined;
  }

  /** The card's category, without copying anything. */
  category(id: string): Category | undefined {
    return this.#cards.get(id)?.component.category;
  }

  list(where?: (card: Card) => boolean): Card[] {
    const cards: Card[] = [];
    for (const stored of this.#cards.values()) {
      const card = this.#hydrate(stored);
      if (!where || where(card)) cards.push(card);
    }
    return cards;
  }

  ids(): string[] {
    return [...this.#cards.keys()];
  }

  get size(): number {
    return this.#cards.size;
  }

  clear(): void {
    this.#cards.clear();
  }

  #hydrate(stored: StoredCard): Card {
    const copy = structuredClone(stored);
    return {
      ...copy,
      component: this.components.get(stored.component.id) ?? (copy.component as Component),
    };
  }
}

/** Dotted paths under `config` and `state` that differ between two cards. */
export function changedPaths(prior: Pick<Card, "config" | "state">, card: Pick<Card, "config" | "state">): string[] {
  return diffPaths({ config: prior.config, state: prior.state }, { config: card.config, state: card.state });
}

function strip(card: Card): StoredCard {
  const { id, category, mfr, model, activeVersion } = card.component;
  const ref: ComponentRef = { id, category };
  if (mfr !== undefined) ref.mfr = mfr;
  if (model !== undefined) ref.model = model;
  if (activeVersion !== undefined) ref.activeVersion = activeVersion;
  return structuredClone({ id: card.id, component: ref, config: card.config, state: card.state });
}
