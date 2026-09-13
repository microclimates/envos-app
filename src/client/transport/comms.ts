import type { Card, Component } from "../../model/types.js";
import { isPlainObject } from "../../util/object.js";
import type { CommsSocket } from "./comms-socket.js";

/*
 * The EnvOS web app's live topics. This file is the only place in the envos-app client that
 * knows them, so a future stable stream endpoint replaces this file and nothing else.
 *
 * Published by mc-controller-io (mcControllerDevice.js):
 *   hmi/cards       retained  map of every card by id; republished when cards are added/removed
 *   hmi/components  retained  array of component class definitions
 *   hmi/card/<id>   on change { payload: <card>, priorCard: <card> }
 */
const TOPIC_ALL_CARDS = "hmi/cards";
const TOPIC_COMPONENTS = "hmi/components";
const TOPIC_CARD_PREFIX = "hmi/card/";
const TOPIC_CARD_ANY = "hmi/card/#";

export interface CardUpdate {
  card: Card;
  /** The previous card as the server saw it, when it sent one. */
  prior: Card | undefined;
}

/** Card-level events on top of a {@link CommsSocket}. */
export class CardStream {
  readonly #socket: CommsSocket;

  constructor(socket: CommsSocket) {
    this.#socket = socket;
  }

  /** Every card on the site. Sent on subscribe, after each reconnect, and when cards are added or removed. */
  onSnapshot(handler: (cards: Card[]) => void): () => void {
    return this.#socket.subscribe(TOPIC_ALL_CARDS, (_topic, data) => {
      handler(toList(data).map(normalizeCard).filter((c): c is Card => c !== undefined));
    });
  }

  /** Component class definitions. */
  onComponents(handler: (components: Component[]) => void): () => void {
    return this.#socket.subscribe(TOPIC_COMPONENTS, (_topic, data) => {
      handler(
        toList(data).filter(
          (c): c is Component => isPlainObject(c) && typeof c.id === "string",
        ),
      );
    });
  }

  /** One card changed. */
  onCardUpdate(handler: (update: CardUpdate) => void): () => void {
    return this.#socket.subscribe(TOPIC_CARD_ANY, (topic, data) => {
      if (!topic.startsWith(TOPIC_CARD_PREFIX) || !isPlainObject(data)) return;
      const card = normalizeCard(data.payload);
      if (card) handler({ card, prior: normalizeCard(data.priorCard) });
    });
  }
}

function toList(data: unknown): unknown[] {
  if (Array.isArray(data)) return data;
  if (isPlainObject(data)) return Object.values(data);
  return [];
}

/** Accept anything card-shaped and fill in the sections a well-formed card always has. */
export function normalizeCard(value: unknown): Card | undefined {
  if (!isPlainObject(value) || typeof value.id !== "string") return undefined;
  const component = value.component;
  if (!isPlainObject(component) || typeof component.id !== "string") return undefined;
  const state = isPlainObject(value.state) ? value.state : {};
  return {
    ...value,
    id: value.id,
    component: component as Component,
    config: isPlainObject(value.config) ? value.config : {},
    state: {
      in: isPlainObject(state.in) ? state.in : {},
      out: isPlainObject(state.out) ? state.out : {},
    },
  };
}
