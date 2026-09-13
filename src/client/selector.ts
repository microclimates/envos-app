import type { Card, Category } from "../model/types.js";

type OneOrMany<T> = T | readonly T[];

/** Picks cards. Every property given must match; omit a property to match all cards. */
export interface CardSelector {
  /** One card id or several. */
  cardId?: OneOrMany<string>;
  /** Card category, e.g. `"monitor"`. */
  category?: OneOrMany<Category>;
  /** Component class id, e.g. `"mcc-multi-climate"`. */
  componentId?: OneOrMany<string>;
  /** `config.zone`, exact match. */
  zone?: OneOrMany<string>;
  /** A tag that must be present in `config.tags`. */
  tag?: string;
  /** Any other test. */
  where?: (card: Card) => boolean;
}

const oneOf = <T>(value: T, allowed: OneOrMany<T> | undefined): boolean =>
  allowed === undefined ||
  (Array.isArray(allowed) ? (allowed as readonly T[]).includes(value) : allowed === value);

export function matchesSelector(card: Card, selector: CardSelector = {}): boolean {
  if (!oneOf(card.id, selector.cardId)) return false;
  if (!oneOf(card.component.category, selector.category)) return false;
  if (!oneOf(card.component.id, selector.componentId)) return false;
  if (selector.zone !== undefined && !oneOf(card.config.zone ?? "", selector.zone)) return false;
  if (selector.tag !== undefined && !(card.config.tags ?? []).includes(selector.tag)) return false;
  if (selector.where && !selector.where(card)) return false;
  return true;
}

/**
 * True when any changed path touches one of `fields`. A changed parent (`state.out`) or child
 * (`state.out.temp.value`) of a watched field both count.
 */
export function touchesFields(changed: readonly string[], fields: readonly string[] | undefined): boolean {
  if (!fields || fields.length === 0) return true;
  return changed.some((c) =>
    fields.some((f) => c === f || c.startsWith(`${f}.`) || f.startsWith(`${c}.`)),
  );
}
