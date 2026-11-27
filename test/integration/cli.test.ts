import { readFile, readdir, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { scaffold } from "../../src/cli/commands/create.js";
import { main } from "../../src/cli/main.js";
import { addSiteToProject } from "../../src/cli/project.js";
import { VERSION } from "../../src/index.js";
import { sampleSite, startMockEnvos, type MockEnvos } from "../../src/testing/index.js";
import { fakeIO, tempDir } from "../helpers.js";

const url = "https://c1234-abcd.microclimates.com";

async function listFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true, recursive: true });
  return entries.filter((e) => e.isFile()).map((e) => relative(dir, join(e.parentPath, e.name)));
}

describe("create", () => {
  it("scaffolds the basic template with a first site", async () => {
    const target = join(await tempDir(), "My Greenhouse App");
    await scaffold({ targetDir: target, site: { name: "gh1", url, auth: "control" } });
    const files = await listFiles(target);

    expect(files).toEqual(expect.arrayContaining([".gitignore", "AGENTS.md", "envos.json", "src/app.ts", "test/app.test.ts"]));
    expect(files).not.toContain("_gitignore");
    expect(files).not.toContain("CLAUDE.md");

    const pkg = JSON.parse(await readFile(join(target, "package.json"), "utf8"));
    expect(pkg.name).toBe("my-greenhouse-app");
    expect(pkg.dependencies["@microclimates/envos-app"]).toBe(`^${VERSION}`);

    const envos = JSON.parse(await readFile(join(target, "envos.json"), "utf8"));
    expect(envos.sites.gh1).toEqual({ url, auth: "control" });
    expect(await readFile(join(target, ".env.example"), "utf8")).toMatch(/^ENVOS_GH1_TOKEN=$/m);

    const agents = await readFile(join(target, "AGENTS.md"), "utf8");
    expect(agents).toContain("| `gh1` |");
    expect(agents).toContain("`control`");

    for (const file of files) {
      expect(await readFile(join(target, file), "utf8"), file).not.toMatch(/\{\{\w+\}\}/);
    }
  });

  it("refuses a directory that is not empty", async () => {
    const dir = await tempDir();
    await writeFile(join(dir, "keep.txt"), "x");
    await expect(scaffold({ targetDir: dir })).rejects.toThrow(/not empty/);
  });

  it("requires --auth with --url when not interactive", async () => {
    const io = fakeIO(await tempDir());
    expect(await main(["create", "app", "--url", url], io)).toBe(1);
    expect(io.stderr.join("\n")).toMatch(/--auth is required/);
  });
});

describe("add-site", () => {
  it("adds and replaces sites, keeping AGENTS.md current", async () => {
    const dir = join(await tempDir(), "app");
    await scaffold({ targetDir: dir });
    const io = fakeIO(dir);

    expect(await main(["add-site", "lab", "--url", url, "--auth", "view", "--description", "Research lab"], io)).toBe(0);
    expect(await main(["add-site", "lab", "--url", url, "--auth", "config", "--dry-run"], io)).toBe(0);
    expect(io.stdout.join("\n")).toContain('Updated site "lab"');

    const envos = JSON.parse(await readFile(join(dir, "envos.json"), "utf8"));
    expect(envos.$schema).toBe("./node_modules/@microclimates/envos-app/schema/envos.schema.json");
    expect(envos.sites.lab).toEqual({ url, auth: "config", dryRun: true });

    const agents = await readFile(join(dir, "AGENTS.md"), "utf8");
    expect(agents).toContain("| `lab` |");
    expect(agents).toContain("dry run");
    expect(agents).not.toContain("No sites are configured yet");
    const example = await readFile(join(dir, ".env.example"), "utf8");
    expect(example.match(/ENVOS_LAB_TOKEN=/g)).toHaveLength(1);
  });

  it("rejects an unknown auth level", async () => {
    const io = fakeIO(await tempDir());
    expect(await main(["add-site", "lab", "--url", url, "--auth", "operator"], io)).toBe(1);
    expect(io.stderr.join("\n")).toMatch(/--auth must be one of/);
  });
});

describe("doctor and cards", () => {
  let mock: MockEnvos;
  let dir: string;

  beforeEach(async () => {
    mock = await startMockEnvos({ cards: sampleSite() });
    dir = await tempDir();
    await addSiteToProject(dir, { name: "main", url: mock.url, auth: "view" });
  });

  afterEach(() => mock.close());

  it("passes against a healthy site, reading the token from .env", async () => {
    await writeFile(join(dir, ".env"), `ENVOS_MAIN_TOKEN=${mock.token}\n`);
    const io = fakeIO(dir);
    expect(await main(["doctor"], io)).toBe(0);
    const out = io.stdout.join("\n");
    expect(out).toContain("EnvOS 2026.9.0");
    expect(out).toContain("5 cards visible");
    expect(out).toContain("5 cards in snapshot");
    expect(out).toContain("All checks passed");
  });

  it("reports a missing token", async () => {
    const io = fakeIO(dir);
    expect(await main(["doctor"], io)).toBe(1);
    expect(io.stdout.join("\n")).toMatch(/No token for site "main"/);
  });

  it("reports a rejected token", async () => {
    const io = fakeIO(dir, { ENVOS_MAIN_TOKEN: "wrong" });
    expect(await main(["doctor"], io)).toBe(1);
    expect(io.stdout.join("\n")).toMatch(/redirected/);
  });

  it("lists cards", async () => {
    const io = fakeIO(dir, { ENVOS_MAIN_TOKEN: mock.token });
    expect(await main(["cards"], io)).toBe(0);
    const out = io.stdout.join("\n");
    expect(out).toContain("Greenhouse 1 Climate");
    expect(out.indexOf("Weather Station")).toBeLessThan(out.indexOf("Greenhouse 1 Climate"));

    const json = fakeIO(dir, { ENVOS_MAIN_TOKEN: mock.token });
    expect(await main(["cards", "--json", "--filter", 'component.category="control"'], json)).toBe(0);
    expect(JSON.parse(json.stdout.join("\n"))).toHaveLength(1);
  });
});

describe("main", () => {
  it("prints help, version, and rejects unknown commands", async () => {
    const io = fakeIO(await tempDir());
    expect(await main([], io)).toBe(0);
    expect(await main(["--version"], io)).toBe(0);
    expect(io.stdout).toContain(VERSION);
    expect(await main(["launch"], io)).toBe(1);
    expect(io.stderr.join("\n")).toContain('Unknown command "launch"');
  });
});
