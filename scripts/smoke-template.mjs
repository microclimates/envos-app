#!/usr/bin/env node
// End-to-end check of what customers get: pack envos-app, scaffold each template, install the
// packed tarball (plus the template's own dependencies from npm), then typecheck and test it.
// Needs network access to the npm registry.

import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const work = mkdtempSync(join(tmpdir(), "envos-app-smoke-"));
const keep = process.argv.includes("--keep");
const run = (cmd, args, cwd) => {
  console.log(`\n$ ${cmd} ${args.join(" ")}   (in ${cwd})`);
  execFileSync(cmd, args, { cwd, stdio: "inherit", shell: process.platform === "win32" });
};

try {
  run("npm", ["pack", "--pack-destination", work], root);
  const tarball = join(work, readdirSync(work).find((f) => f.endsWith(".tgz")));

  for (const template of readdirSync(join(root, "templates"))) {
    const app = join(work, `app-${template}`);
    run("node", [join(root, "dist/cli/index.js"), "create", app, "--yes", "--template", template], work);

    // envos-app is not on npm yet during CI; point the dependency at the packed tarball.
    const pkgPath = join(app, "package.json");
    const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
    pkg.dependencies["envos-app"] = `file:${tarball}`;
    writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + "\n");

    // Always the public registry: the generated project lives outside this repo's .npmrc.
    run("npm", ["install", "--no-audit", "--no-fund", "--registry=https://registry.npmjs.org/"], app);
    run("npm", ["run", "typecheck"], app);
    run("npm", ["test"], app);
  }
  console.log("\nSmoke test passed");
} finally {
  if (keep) console.log(`Kept ${work}`);
  else rmSync(work, { recursive: true, force: true });
}
