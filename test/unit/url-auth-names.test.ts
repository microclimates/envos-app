import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  AUTH_LEVELS,
  VERSION,
  authAllows,
  canWrite,
  defaultTokenEnv,
  isAuthLevel,
  isValidSiteName,
  resolveSiteEndpoints,
} from "../../src/index.js";
import { LIVE_STREAM_PATH } from "../../src/client/url.js";
import { PACKAGE_NAME } from "../../src/version.js";

describe("resolveSiteEndpoints", () => {
  const expected = {
    origin: "https://c1234-abcd.microclimates.com",
    apiBase: "https://c1234-abcd.microclimates.com/api/v2",
    commsUrl: "wss://c1234-abcd.microclimates.com/comms",
  };

  it.each([
    "https://c1234-abcd.microclimates.com",
    "https://c1234-abcd.microclimates.com/",
    "https://c1234-abcd.microclimates.com/api/v2",
    " https://c1234-abcd.microclimates.com/api/v2/ ",
  ])("accepts %s", (url) => {
    expect(resolveSiteEndpoints(url)).toEqual(expected);
  });

  it("keeps any other path as a mount prefix", () => {
    expect(resolveSiteEndpoints("https://proxy.example.com/envos/api/v2")).toEqual({
      origin: "https://proxy.example.com",
      apiBase: "https://proxy.example.com/envos/api/v2",
      commsUrl: "wss://proxy.example.com/envos/comms",
    });
  });

  it("keeps local ports", () => {
    expect(resolveSiteEndpoints("https://192.168.1.20:8443").apiBase).toBe("https://192.168.1.20:8443/api/v2");
  });

  it("allows plain http only on loopback", () => {
    expect(resolveSiteEndpoints("http://127.0.0.1:4000").commsUrl).toBe(`ws://127.0.0.1:4000${LIVE_STREAM_PATH}`);
    expect(LIVE_STREAM_PATH).toBe("/comms");
    expect(() => resolveSiteEndpoints("http://192.168.1.20")).toThrow(/Use https/);
  });

  it("rejects things that are not URLs", () => {
    expect(() => resolveSiteEndpoints("c1234-abcd.microclimates.com")).toThrow(/Invalid site URL/);
    expect(() => resolveSiteEndpoints("ftp://x.example")).toThrow(/https/);
  });
});

describe("auth levels", () => {
  it("is ordered view < control < config < admin", () => {
    expect(AUTH_LEVELS).toEqual(["view", "control", "config", "admin"]);
    expect(authAllows("config", "control")).toBe(true);
    expect(authAllows("control", "config")).toBe(false);
    expect(authAllows("view", "view")).toBe(true);
  });

  it("maps writes to the levels EnvOS enforces", () => {
    expect(canWrite("view", "input")).toBe(false);
    expect(canWrite("control", "input")).toBe(true);
    expect(canWrite("control", "run")).toBe(true);
    expect(canWrite("control", "config")).toBe(false);
    expect(canWrite("config", "config")).toBe(true);
  });

  it("recognizes levels", () => {
    expect(isAuthLevel("control")).toBe(true);
    expect(isAuthLevel("operator")).toBe(false);
  });
});

describe("names", () => {
  it("derives token variables", () => {
    expect(defaultTokenEnv("main")).toBe("ENVOS_MAIN_TOKEN");
    expect(defaultTokenEnv("gh-1")).toBe("ENVOS_GH_1_TOKEN");
  });

  it("validates site names", () => {
    expect(isValidSiteName("greenhouse_2")).toBe(true);
    expect(isValidSiteName("Greenhouse")).toBe(false);
    expect(isValidSiteName("2nd")).toBe(false);
  });
});

describe("VERSION", () => {
  it("matches package.json", () => {
    const pkg = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as { name: string; version: string };
    expect(VERSION).toBe(pkg.version);
    expect(PACKAGE_NAME).toBe(pkg.name);
  });
});
