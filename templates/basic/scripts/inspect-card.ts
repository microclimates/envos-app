// Print what a card really contains, so code uses real field names and units.
//
//   node --env-file-if-exists=.env scripts/inspect-card.ts <cardId> [site]
//   node --env-file-if-exists=.env scripts/inspect-card.ts --find "Greenhouse 1" [site]
import { EnvosClient, type FieldDef } from "@microclimates/envos-app";

const [first, second, third] = process.argv.slice(2);
const finding = first === "--find";
const query = finding ? second : first;
const siteName = finding ? third : second;
if (!query) {
  console.error("Usage: scripts/inspect-card.ts <cardId> [site]\n       scripts/inspect-card.ts --find <title text> [site]");
  process.exit(1);
}

const client = await EnvosClient.fromConfig();
const site = client.site(siteName);

if (finding) {
  const needle = query.toLowerCase();
  const matches = (await site.cards.list()).filter((c) =>
    [c.config.title, c.config.zone, c.component.id].some((v) => v?.toLowerCase().includes(needle)),
  );
  for (const c of matches) console.log(`${c.id}  ${c.component.category.padEnd(10)} ${c.config.title}  (${c.config.zone ?? ""})`);
  if (matches.length === 0) console.log(`No card title, zone or class contains "${query}"`);
  process.exit(0);
}

const card = await site.cards.get(query);
const [metrics, wires] = await Promise.all([site.history.metrics(card.id).catch(() => []), site.wires.list({ card: card.id })]);

const fields = (title: string, defs: FieldDef[] | undefined, values: Record<string, unknown>) => {
  console.log(`\n${title}`);
  const keys = new Set([...(defs ?? []).map((d) => d.key), ...Object.keys(values)]);
  for (const key of keys) {
    const def = defs?.find((d) => d.key === key);
    const detail = [def?.label, def?.unit, def?.dataType].filter(Boolean).join(", ");
    console.log(`  ${key.padEnd(24)} ${JSON.stringify(values[key])}${detail ? `   (${detail})` : ""}`);
  }
};

console.log(`${card.config.title}  [${card.component.category}: ${card.component.id}]`);
console.log(`id ${card.id}   zone ${card.config.zone || "-"}   health ${card.state.out.health}`);
fields("state.out (readback)", card.component.outputs, card.state.out);
fields("state.in (write with site.cards.setInput)", card.component.inputs, card.state.in);
const { wires: _wires, ...config } = card.config;
fields("config (write with site.cards.setConfig)", card.component.configs, config);

if (card.component.tasks?.length) {
  console.log("\ntasks (site.cards.runTask / queueTask)");
  for (const t of card.component.tasks) console.log(`  ${t.key.padEnd(24)} "${t.name}"  inputs: ${(t.inputs ?? []).map((i) => i.key).join(", ") || "-"}`);
}
console.log("\nhistory metrics");
console.log(`  ${metrics.map((m) => m.name).join(", ") || "-"}`);
console.log("\nwires");
for (const w of wires) console.log(`  ${w.from.title}.${w.out} -> ${w.to.title}.${w.in}${w.op ? `  when ${w.op} ${w.value}` : ""}`);
if (wires.length === 0) console.log("  -");

await client.close();
