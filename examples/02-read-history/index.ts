// Describe the last 24 hours of the first monitor on the site, then print a few rows.
//
//   node examples/02-read-history/index.ts --mock
import { exampleClient } from "../_shared.ts";

const { client, done } = await exampleClient();
const site = client.site();

const [monitor] = await site.cards.list({ filter: 'component.category="monitor"' });
if (!monitor) {
  console.log("This site has no monitor cards.");
} else {
  console.log(`${monitor.config.title}\n`);

  // Always start here: only these names can be queried.
  const metrics = await site.history.metrics(monitor.id);
  console.log("Retained metrics:", metrics.map((m) => `${m.name}${m.unit ? ` (${m.unit})` : ""}`).join(", "));

  const names = metrics.filter((m) => m.dataType === "num").slice(0, 2).map((m) => m.name);
  const summary = await site.history.summary(monitor.id, { period: "last_24h", metrics: names });
  console.log(`\n${summary.narrative}`);

  const series = await site.history.series(monitor.id, { period: "last_6h", metrics: names, interval: "1h" });
  console.log(`\n${series.points} rows from ${series.from} to ${series.to}`);
  for (const row of series.data.slice(-5)) {
    console.log(`  ${row.t}  ${names.map((n) => `${n}=${row[n]}`).join("  ")}`);
  }
}

await done();
