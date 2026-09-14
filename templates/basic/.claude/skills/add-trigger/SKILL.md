---
name: add-trigger
description: Add behavior that reacts to live EnvOS data (a reading changes, crosses a limit, or a card's health changes), with a test. Use when the user asks the app to watch, alert on, or respond to something on their site.
---

# Add a trigger

1. **Find the real cards and fields** with the `inspect-site` skill. Note each card's id,
   category, and the exact `state.out` key.

2. **Pick the trigger** and add it to `triggers` in `src/app.ts`:

   | The user wants | Use |
   |---|---|
   | React to any change of some fields | `onCardChange({ ..., fields: ["state.out.<key>"] }, (card, prior, ctx) => ...)` |
   | Act once when a value crosses a limit, and once when it returns | `onThreshold({ ..., field, above or below, hysteresis }, (event, ctx) => ...)` |
   | Know when a card goes ok / warn / alert | `onHealthChange({ ... }, ({ card, priorHealth, health }, ctx) => ...)` |

   Select cards with `cardId`, `category`, `componentId`, `zone`, `tag` or `where`, and add
   `site: "<name>"` when envos.json has more than one site. Always give the trigger a `name`.

3. **If the handler writes**, first check the site's auth level in AGENTS.md, then:
   - write to a `control` card, not a `device` card;
   - make sure the write cannot fire the same trigger again (use `onThreshold` hysteresis, or
     compare with `prior`, or keep state to rate-limit);
   - log what was written and why via `ctx.log.info`.

4. **Add a test** in `test/app.test.ts`: start `startMockEnvos({ cards })` with `sampleSite()` or
   your own `cardFixture()` cards using the same field names, call `mock.updateCard(id, { out: {...} })`,
   and assert on logs or on `mock.writes`.

5. Run `npm run typecheck && npm test`.

Recipes with complete code: `node_modules/@microclimates/envos-app/agents/sdk-cookbook.md`.
