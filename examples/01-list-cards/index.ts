// List the cards on a site, grouped by category along the signal path, with each monitor's
// readings and units.
//
//   node examples/01-list-cards/index.ts --mock
import { exampleClient } from "../_shared.ts";

const { client, done } = await exampleClient();
const site = client.site();

const { envosVersion } = await site.health();
console.log(`Site "${site.name}" running EnvOS ${envosVersion}\n`);

const cards = await site.cards.list();
for (const category of ["device", "monitor", "automation", "control"]) {
  const inCategory = cards.filter((c) => c.component.category === category);
  console.log(`${category} (${inCategory.length})`);
  for (const card of inCategory) {
    console.log(`  ${card.config.title}  [${card.component.id}]  ${card.state.out.health}`);
  }
}

// Summaries leave out readings; fetch the monitors in full to show them.
const monitorIds = cards.filter((c) => c.component.category === "monitor").map((c) => c.id);
if (monitorIds.length > 0) {
  console.log("\nMonitor readings");
  for (const monitor of await site.cards.getMany(monitorIds)) {
    const readings = (monitor.component.outputs ?? [])
      .filter((o) => typeof monitor.state.out[o.key] === "number")
      .map((o) => `${o.label ?? o.key} ${monitor.state.out[o.key]}${o.unit ? ` ${o.unit}` : ""}`);
    console.log(`  ${monitor.config.title}: ${readings.join(", ") || "no numeric readings"}`);
  }
}

await done();
