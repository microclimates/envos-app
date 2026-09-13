import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ConfigError, loadConfig, resolveToken, validateConfig } from "../../src/index.js";
import { tempDir } from "../helpers.js";

const url = "https://c1234-abcd.microclimates.com";

describe("validateConfig", () => {
  it("accepts a complete site", () => {
    const config = validateConfig({
      sites: {
        gh1: { url, auth: "control", tokenEnv: "GH1_TOKEN", dryRun: true, deviceWrites: "deny", description: "Greenhouse 1" },
      },
    });
    expect(config.sites.gh1).toEqual({
      url,
      auth: "control",
      tokenEnv: "GH1_TOKEN",
      dryRun: true,
      deviceWrites: "deny",
      description: "Greenhouse 1",
    });
  });

  it.each([
    [{}, /"sites" object/],
    [{ sites: { Main: { url, auth: "view" } } }, /site names/],
    [{ sites: { main: { auth: "view" } } }, /url is required/],
    [{ sites: { main: { url, auth: "operator" } } }, /auth must be one of/],
    [{ sites: { main: { url, auth: "view", token: "abc" } } }, /do not put tokens/],
    [{ sites: { main: { url, auth: "view", colour: "red" } } }, /unknown key "colour"/],
    [{ sites: { main: { url, auth: "view", tokenEnv: "lower" } } }, /tokenEnv/],
    [{ sites: { main: { url: "http://10.0.0.5", auth: "view" } } }, /https/],
  ])("rejects %j", (value, message) => {
    expect(() => validateConfig(value)).toThrow(message);
  });
});

describe("resolveToken", () => {
  it("reads the default variable", () => {
    expect(resolveToken("gh-1", { url, auth: "view" }, { ENVOS_GH_1_TOKEN: " abc " })).toBe("abc");
  });

  it("explains what is missing", () => {
    expect(() => resolveToken("main", { url, auth: "control" }, {})).toThrow(/Set ENVOS_MAIN_TOKEN.*control-level/);
  });
});

describe("loadConfig", () => {
  it("finds envos.json in a parent directory", async () => {
    const root = await tempDir();
    const nested = join(root, "src", "deep");
    await mkdir(nested, { recursive: true });
    await writeFile(join(root, "envos.json"), JSON.stringify({ sites: { main: { url, auth: "view" } } }));
    const config = await loadConfig({ cwd: nested, env: {} });
    expect(config.path).toBe(join(root, "envos.json"));
    expect(Object.keys(config.sites)).toEqual(["main"]);
  });

  it("falls back to ENVOS_URL", async () => {
    const config = await loadConfig({ cwd: await tempDir(), env: { ENVOS_URL: url, ENVOS_AUTH: "control" } });
    expect(config.path).toBeUndefined();
    expect(config.sites.default).toEqual({ url, auth: "control", tokenEnv: "ENVOS_TOKEN" });
  });

  it("says how to get started when nothing is configured", async () => {
    await expect(loadConfig({ cwd: await tempDir(), env: {} })).rejects.toThrow(/add-site/);
  });

  it("reports invalid JSON with the file path", async () => {
    const root = await tempDir();
    await writeFile(join(root, "envos.json"), "{ nope");
    await expect(loadConfig({ cwd: root, env: {} })).rejects.toBeInstanceOf(ConfigError);
  });
});
