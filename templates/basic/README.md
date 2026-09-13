# {{appName}}

An [EnvOS](https://www.microclimates.com) app built with [envos-app](https://github.com/microclimates/envos-app).

## What it does

- Warns when a monitor's health changes.
- Warns when a monitor's humidity rises above 85%, and again when it comes back below 82%.

It only reads, so a `view`-level token is enough.

## Setup

```sh
npm install
npx envos-app add-site main --url https://<your-site>.microclimates.com --auth view   # if not done yet
cp .env.example .env    # then paste the token
npm run doctor
```

## Run

```sh
npm run dev      # restarts when files change
npm start
```

## Test

```sh
npm test         # runs the app against a mock EnvOS site
```

## Building with an AI coding tool

Open this folder in Claude Code, Cursor, Copilot or similar. `AGENTS.md` tells the agent how EnvOS
works, which sites it may use, and what it may and may not change.
