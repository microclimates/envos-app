import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { EnvosClient, runApp, type Logger, type RunningApp } from "@microclimates/envos-app";
import { SAMPLE_IDS, sampleSite, startMockEnvos, type MockEnvos } from "@microclimates/envos-app/testing";
import app from "../src/app.ts";

// Runs the real app against a fake EnvOS site: no hardware, no token.

let mock: MockEnvos;
let running: RunningApp;
let warnings: string[];

beforeEach(async () => {
  mock = await startMockEnvos({ cards: sampleSite() });
  const client = new EnvosClient({ sites: { main: { url: mock.url, token: mock.token, auth: "view" } } });
  warnings = [];
  running = await runApp(app, { client, logger: recordWarnings(warnings), handleSignals: false });
});

afterEach(async () => {
  await running.stop();
  await running.client.close();
  await mock.close();
});

describe("app", () => {
  it("warns when a monitor's humidity passes 85%", async () => {
    mock.updateCard(SAMPLE_IDS.climate, { out: { humid: 91 } });
    await expect.poll(() => warnings).toContainEqual(expect.stringContaining("humidity entered"));
  });

  it("warns when a monitor's health changes", async () => {
    mock.updateCard(SAMPLE_IDS.climate, { out: { health: "alert" } });
    await expect.poll(() => warnings).toContainEqual(expect.stringContaining("health ok -> alert"));
  });
});

function recordWarnings(into: string[]): Logger {
  const logger: Logger = {
    debug() {},
    info() {},
    warn: (message) => void into.push(message),
    error: (message) => void into.push(message),
    child: () => logger,
  };
  return logger;
}
