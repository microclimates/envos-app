/**
 * Test helpers: `import { startMockEnvos, sampleSite } from "@microclimates/envos-app/testing"`.
 *
 * Run your app against a fake EnvOS site on localhost, with no hardware and no tokens.
 */
export { startMockEnvos } from "./mock-server.js";
export type { CardPatch, MockCardHistory, MockEnvos, MockEnvosOptions, MockWrite } from "./mock-server.js";
export { cardFixture, sampleSite, SAMPLE_IDS } from "./fixtures.js";
export type { CardFixtureInput } from "./fixtures.js";

import type { EnvosSite } from "../client/EnvosSite.js";
import type { Card } from "../model/types.js";

/**
 * Wait until `predicate` passes for a live card, e.g. after `mock.updateCard()`.
 * Rejects after `timeoutMs` (default 2 s).
 */
export function waitForCard(
  site: EnvosSite,
  cardId: string,
  predicate: (card: Card) => boolean,
  timeoutMs = 2000,
): Promise<Card> {
  return new Promise((resolve, reject) => {
    const current = site.live.connected ? site.live.get(cardId) : undefined;
    if (current && predicate(current)) return resolve(current);
    const timer = setTimeout(() => {
      off();
      reject(new Error(`Timed out after ${timeoutMs} ms waiting for card ${cardId}`));
    }, timeoutMs);
    const off = site.onCardChange(
      (card) => {
        if (!predicate(card)) return;
        clearTimeout(timer);
        off();
        resolve(card);
      },
      { cardId },
    );
  });
}
