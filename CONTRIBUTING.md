# Contributing

Thanks for helping. Issues and pull requests are welcome.

## Setup

```sh
git clone https://github.com/microclimates/envos-app.git
cd envos-app
nvm use          # Node 24 (22.18+ also works)
npm install
npm run check    # lint, build, typecheck, tests
```

No EnvOS hardware is needed: tests run against the mock site in `src/testing/`.

## Making a change

1. Open an issue first for anything larger than a fix, so we can agree on the approach.
2. Add or update tests. Behavior changes need a test that fails without the change.
3. Update the docs a user would read: `README.md`, `docs/`, and, if agents need to know,
   `agents/` and `templates/basic/AGENTS.md`.
4. Add a line under the unreleased section of `CHANGELOG.md`.
5. `npm run check` passes. For template changes, also run `npm run smoke`.

`AGENTS.md` describes the architecture and the invariants reviewers will check.

## Testing against a real site

```sh
ENVOS_LIVE_URL=https://c1234-abcd.microclimates.com ENVOS_LIVE_TOKEN=<view token> npm run test:live
```

Live tests only read.

## Releases

Maintainers bump `version` in `package.json` and `src/version.ts`, move the changelog entries under
the new version, and push a `vX.Y.Z` tag. GitHub Actions tests the package and stages it on npm
through trusted publishing (no npm token), with provenance. The version stays hidden until a
maintainer approves it with 2FA:

```sh
npm run release:approve   # logs in if needed, finds the staged version, confirms, opens the browser for 2FA
```

The steps are also listed at the top of `scripts/approve-release.mjs`.
