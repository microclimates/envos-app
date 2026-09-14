#!/usr/bin/env node
// Approve a staged npm release: `npm run release:approve [-- <version>]`.
//
// Releasing, start to finish:
//   1. Bump `version` in package.json and src/version.ts, move CHANGELOG entries under it, commit, push.
//   2. git tag vX.Y.Z && git push origin vX.Y.Z
//   3. Wait for the Release workflow (GitHub Actions) to go green. It stages the version on npm;
//      staged versions are hidden until approved.
//   4. npm run release:approve
//      Logs in to npm if needed, finds the staged version matching package.json, asks you to confirm,
//      then approves it. npm opens the browser for 2FA.
//
// Uses a pinned npm (older npm has no `stage` command) and the public registry, whatever ~/.npmrc says.

import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createInterface } from "node:readline/promises";

const NPM = "npm@11.19.1";
const REGISTRY = "https://registry.npmjs.org/";

const root = resolve(import.meta.dirname, "..");
const pkg = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8"));
const version = process.argv[2] ?? pkg.version;
const env = { ...process.env, npm_config_registry: REGISTRY };
const shell = process.platform === "win32";

/** Run npm interactively (browser prompts, 2FA). Returns the exit status. */
const npm = (...args) => spawnSync("npx", ["-y", NPM, ...args], { cwd: root, env, stdio: "inherit", shell }).status;
/** Run npm and capture stdout. */
const npmOut = (...args) =>
  execFileSync("npx", ["-y", NPM, ...args], { cwd: root, env, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"], shell });

const fail = (message) => {
  console.error(`\n${message}`);
  process.exit(1);
};

if (!process.stdin.isTTY || !process.stdout.isTTY) fail("Run this in an interactive terminal: approval needs 2FA in a browser.");

console.log(`Approving ${pkg.name}@${version} on ${REGISTRY}\n`);

// 1. Logged in?
if (spawnSync("npx", ["-y", NPM, "whoami"], { cwd: root, env, stdio: "ignore", shell }).status !== 0) {
  console.log("Not logged in to npm. Logging in (a browser window opens)...");
  if (npm("login") !== 0) fail("npm login failed.");
}
console.log(`Logged in as ${npmOut("whoami").trim()}`);

// 2. Find the staged version.
const staged = JSON.parse(npmOut("stage", "list", pkg.name, "--json") || "[]");
const item = staged.find((s) => s.version === version);
if (!item) {
  const published = await fetch(`${REGISTRY}${pkg.name.replace("/", "%2f")}/${version}`);
  if (published.ok) {
    console.log(`\n${pkg.name}@${version} is already published. Nothing to approve.`);
    process.exit(0);
  }
  const others = staged.map((s) => s.version).join(", ") || "none";
  fail(
    `No staged ${pkg.name}@${version} (staged versions: ${others}).\n` +
      `Push the tag (git push origin v${version}) and wait for the Release workflow to finish, ` +
      `or pass a version: npm run release:approve -- <version>`,
  );
}

console.log(`\nStaged ${item.packageName}@${item.version}`);
console.log(`  id:        ${item.id}`);
console.log(`  staged at: ${item.createdAt}`);
console.log(`  staged by: ${item.actorType ? `${item.actor} (${item.actorType})` : item.actor}`);
if (item.tag) console.log(`  dist-tag:  ${item.tag}`);

// 3. Confirm. Publishing cannot be undone.
const rl = createInterface({ input: process.stdin, output: process.stdout });
const answer = (await rl.question(`\nPublish ${item.packageName}@${item.version} to everyone? [y/N] `)).trim().toLowerCase();
rl.close();
if (answer !== "y" && answer !== "yes") fail("Not approved. Nothing was published.");

// 4. Approve. npm asks for 2FA and offers to open the browser.
if (npm("stage", "approve", item.id) !== 0) fail("Approval failed. The version is still staged; run this again.");

console.log(`\nPublished. Check: https://www.npmjs.com/package/${pkg.name}/v/${item.version}`);
