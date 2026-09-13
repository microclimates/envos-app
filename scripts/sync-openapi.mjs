#!/usr/bin/env node
// Refresh openapi/envos-v2.json, the EnvOS REST contract envos-app is built against.
//
//   node scripts/sync-openapi.mjs --from ../../mc-controller-io
//   node scripts/sync-openapi.mjs --url https://c1234-abcd.microclimates.com   (token in ENVOS_TOKEN)
//
// Per-site card models are removed, leaving only the contract every site shares. After syncing,
// run `npm test`: test/unit/portal.test.ts fails if an operation was added or removed and
// src/portal/index.ts (and the SDK) need to follow.

import { mkdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";

const STATIC_SCHEMAS = [
  "Ok",
  "Error",
  "Card",
  "CardSummary",
  "CardWire",
  "Wire",
  "WireEndpoint",
  "TaskDef",
  "TaskRun",
  "Metric",
  "MetricSummary",
  "EventLogEntry",
];
const CARD_MODELS_HEADING = "## The Cards On This Server";
const OUT = resolve(import.meta.dirname, "../openapi/envos-v2.json");

const { values } = parseArgs({ options: { from: { type: "string" }, url: { type: "string" } } });
if (!values.from && !values.url) {
  console.error("Usage: sync-openapi.mjs --from <mc-controller-io dir> | --url <site url>");
  process.exit(1);
}

let doc;
let source;
if (values.from) {
  const file = join(resolve(values.from), "cards/devices/mc-controller-device/lib/openapi.js");
  const { buildOpenApi } = createRequire(import.meta.url)(file);
  // A controller that is not ready yields the static document without per-site models.
  doc = buildOpenApi({
    getControllerCard() {
      throw new Error("offline");
    },
    cards: {},
    nodes: {},
  });
  source = "mc-controller-io/cards/devices/mc-controller-device/lib/openapi.js";
} else {
  const origin = new URL(values.url).origin;
  const token = process.env.ENVOS_TOKEN;
  const res = await fetch(`${origin}/api/v2/openapi.json`, {
    headers: token ? { authorization: `Bearer ${token}` } : {},
    redirect: "manual",
  });
  if (!res.ok) {
    console.error(`GET openapi.json failed: HTTP ${res.status}${res.status >= 300 && res.status < 400 ? " (token missing or invalid)" : ""}`);
    process.exit(1);
  }
  doc = await res.json();
  source = `${origin}/api/v2/openapi.json`;
}

const schemas = doc.components?.schemas ?? {};
doc.components.schemas = Object.fromEntries(STATIC_SCHEMAS.filter((k) => k in schemas).map((k) => [k, schemas[k]]));
const cut = doc.info.description.indexOf(CARD_MODELS_HEADING);
if (cut !== -1) doc.info.description = doc.info.description.slice(0, cut).replace(/\s*---\s*$/, "").trimEnd() + "\n";
doc["x-envos-app-sync"] = { source, envosVersion: doc.info.version, syncedAt: new Date().toISOString() };

await mkdir(dirname(OUT), { recursive: true });
await writeFile(OUT, JSON.stringify(doc, null, 2) + "\n");
const operations = Object.values(doc.paths).flatMap((p) => Object.values(p).map((op) => op.operationId));
console.log(`Wrote ${OUT}: ${operations.length} operations (${operations.join(", ")})`);
