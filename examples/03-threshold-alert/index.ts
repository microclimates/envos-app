// An app with triggers: alert when a monitor's humidity drops below 55%, and ask the matching
// fogger control for 60% until humidity recovers to 60%. Writes are dry-run unless --live-writes.
//
//   node examples/03-threshold-alert/index.ts --mock
//
// On the mock site the example lowers humidity itself after a few seconds, so you can watch it act.
// On a real site, set CLIMATE_ID and FOGGER_ID to your cards (see `npx envos-app cards`).
import { EnvosClient, createConsoleLogger, defineApp, loadConfig, onHealthChange, onThreshold, runApp } from "@microclimates/envos-app";
import { SAMPLE_IDS, sampleSite, startMockEnvos } from "@microclimates/envos-app/testing";

const useMock = process.argv.includes("--mock");
const dryRun = !process.argv.includes("--live-writes");
const logger = createConsoleLogger();

const CLIMATE_ID = process.env.CLIMATE_ID ?? SAMPLE_IDS.climate;
const FOGGER_ID = process.env.FOGGER_ID ?? SAMPLE_IDS.fogger;

const app = defineApp({
  name: "humidity-guard",
  triggers: [
    onHealthChange({ name: "health", category: "monitor" }, ({ card, priorHealth, health }, ctx) => {
      ctx.log.warn(`${card.config.title}: health ${priorHealth} -> ${health}`);
    }),

    onThreshold(
      { name: "low-humidity", cardId: CLIMATE_ID, field: "state.out.humid", below: 55, hysteresis: 5 },
      async ({ card, state, value }, ctx) => {
        ctx.log.warn(`${card.config.title}: humidity ${state} at ${value}%`);
        // Drive the control card, never the relays behind it. onThreshold fires only on
        // crossings, and the hysteresis band keeps a hovering value from flapping.
        const request = state === "entered" ? 60 : 0;
        const result = await ctx.site.cards.setInput(FOGGER_ID, { value: request });
        ctx.log.info(result.dryRun ? "fogger request logged (dry run)" : "fogger request queued", { value: request });
      },
    ),
  ],
});

let cleanup = async () => {};
let client: EnvosClient;

if (useMock) {
  const mock = await startMockEnvos({ cards: sampleSite(), onInput: (_card, input) => ({ ...input }) });
  client = new EnvosClient({ sites: { default: { url: mock.url, token: mock.token, auth: "control", dryRun } }, logger });
  setTimeout(() => mock.updateCard(CLIMATE_ID, { out: { humid: 48 } }), 2000);
  setTimeout(() => mock.updateCard(CLIMATE_ID, { out: { humid: 62 } }), 4000);
  setTimeout(() => process.kill(process.pid, "SIGINT"), 6000);
  cleanup = () => mock.close();
} else {
  // Use the first configured site, forcing dry run unless --live-writes is given.
  const config = await loadConfig();
  const [name, site] = Object.entries(config.sites)[0]!;
  client = new EnvosClient({ sites: { [name]: { ...site, dryRun: site.dryRun || dryRun } }, logger });
}

const running = await runApp(app, { client, logger });
await running.done;
await client.close();
await cleanup();
