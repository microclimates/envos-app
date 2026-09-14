# Getting started

This walks through creating an EnvOS app, connecting it to your site, and changing what it does.

## 1. What you need

- **Node.js 22.18 or later.** Check with `node --version`.
- **Your site's URL.** It is the address you use for the EnvOS web app, such as
  `https://c1234-abcd.microclimates.com`. On the local network, `https://<ip>:8443` also works.
- **An API token** for the site, and the **auth level** it was issued with (`view`, `control`,
  `config` or `admin`). Start with a `view` token: the starter app only reads.

## 2. Create the project

```sh
npx @microclimates/envos-app create my-app --url https://c1234-abcd.microclimates.com --auth view
cd my-app
npm install
```

Without `--url`, `create` asks for it (or you can add a site later with `npx envos-app add-site`).

The project:

```
my-app/
  AGENTS.md            instructions for AI coding tools, including your sites and their auth levels
  CLAUDE.md            points Claude Code at AGENTS.md
  .claude/skills/      inspect-site, add-trigger, add-site
  envos.json           your sites (no secrets)
  .env.example         the token variables to set
  src/app.ts           the app
  src/main.ts          starts it
  scripts/inspect-card.ts
  test/app.test.ts     runs the app against a mock site
```

## 3. Add the token

```sh
cp .env.example .env
```

Open `.env` and paste the token after `ENVOS_MAIN_TOKEN=`. `.env` is git-ignored.

## 4. Check the connection

```sh
npm run doctor
```

```
Site "main"
  ✔ url             https://c1234-abcd.microclimates.com/api/v2
  ✔ token variable  ENVOS_MAIN_TOKEN is set
  ✔ reachable       EnvOS 2026.9.0
  ✔ token accepted  48 cards visible
  ✔ live stream     49 cards in snapshot
  i declared auth   view: Read only: cards, schemas, history, events, wires. No writes of any kind.

All checks passed
```

## 5. Run it

```sh
npm run dev
```

The app logs how many monitors it is watching, then a warning whenever a monitor's health changes
or its humidity passes 85%. Stop it with Ctrl+C.

## 6. Look around your site

```sh
npm run cards
node --env-file-if-exists=.env scripts/inspect-card.ts --find "bay 1"
node --env-file-if-exists=.env scripts/inspect-card.ts <card id>
```

`inspect-card` shows each reading's key, label and unit. Use those exact keys in code.

## 7. Change the app

Edit `src/app.ts`, or ask your AI coding tool. For example: *"Warn when the temperature in any
Greenhouse 1 monitor drops below 40°F."* Then:

```sh
npm run typecheck
npm test
```

## 8. Writing to the site

To let the app act, for example raising a fogger when humidity drops:

1. Get a `control`-level token and update the site:
   `npx envos-app add-site main --url <url> --auth control`.
2. Turn on dry run while developing: add `"dryRun": true` to the site in `envos.json`.
3. Write to **control** cards, not device cards, and make sure the write cannot re-trigger itself.
4. Test with `startMockEnvos({ auth: "control" })` and assert on `mock.writes`.
5. Remove `dryRun` when you are confident.

Read [the safety rules](../agents/safety-rules.md) first.

## Next

- [Configuration](configuration.md): several sites, token variables, dry run, device policy.
- [Cookbook](../agents/sdk-cookbook.md): recipes for common tasks.
- [Examples](../examples/).
