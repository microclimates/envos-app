import { defineApp, onHealthChange, onThreshold } from "@microclimates/envos-app";

/**
 * A starter app that only reads, so it is safe with a view-level token:
 * it reports monitors whose health changes, and humidity above 85%.
 *
 * Replace these triggers with your own. AGENTS.md explains how EnvOS works and the rules.
 */
export default defineApp({
  name: "{{appName}}",

  setup(ctx) {
    const site = ctx.site();
    const monitors = site.live.list({ category: "monitor" });
    ctx.log.info(`watching ${monitors.length} monitors on site "${site.name}"`);
  },

  triggers: [
    onHealthChange({ name: "monitor-health", category: "monitor" }, ({ card, priorHealth, health }, ctx) => {
      ctx.log.warn(`${card.config.title}: health ${priorHealth} -> ${health}`);
    }),

    onThreshold(
      { name: "high-humidity", category: "monitor", field: "state.out.humid", above: 85, hysteresis: 3 },
      (event, ctx) => {
        ctx.log.warn(`${event.card.config.title}: humidity ${event.state} (${event.value}%)`);
      },
    ),
  ],
});
