# Configuration

## envos.json

The project's sites. It is safe to commit: it never contains tokens.

```json
{
  "$schema": "./node_modules/@microclimates/envos-app/schema/envos.schema.json",
  "sites": {
    "north": {
      "url": "https://c1234-abcd.microclimates.com",
      "auth": "control",
      "tokenEnv": "NORTH_TOKEN",
      "deviceWrites": "deny",
      "description": "North greenhouse, bays 1-6"
    },
    "lab": {
      "url": "https://192.168.10.20:8443",
      "auth": "view",
      "dryRun": true
    }
  }
}
```

The `$schema` line gives editors validation and hover documentation.

| Key | Required | Meaning |
|---|---|---|
| `url` | yes | Site URL. Accepts the bare origin or `…/api/v2`. `http:` is only allowed for `localhost`. |
| `auth` | yes | The level the token was issued with: `view`, `control`, `config`, `admin`. |
| `tokenEnv` | no | Environment variable with the token. Default `ENVOS_<NAME>_TOKEN` (`north` → `ENVOS_NORTH_TOKEN`, `gh-2` → `ENVOS_GH_2_TOKEN`). |
| `dryRun` | no | `true` to log and audit writes without sending them. |
| `deviceWrites` | no | `warn` (default), `deny` or `allow` for inputs and tasks sent straight to device cards. |
| `description` | no | Free text shown to coding agents in AGENTS.md. |

Site names: lowercase letters, digits, `-` and `_`, starting with a letter, up to 40 characters.

envos-app looks for `envos.json` in the current directory and then each parent directory.

Edit it by hand or with the CLI, which also updates `.env.example` and the sites table in AGENTS.md:

```sh
npx envos-app add-site north --url https://c1234-abcd.microclimates.com --auth control --description "North greenhouse"
```

## Tokens

Tokens are read from the environment when the client is created, so a missing token fails at
startup with a message naming the variable.

- `npm start`, `npm run dev`, `envos-app doctor` and `envos-app cards` read `.env`.
- In production, set the variables however your platform provides secrets.
- Never put tokens in `envos.json` (it is rejected), source code, or logs.

## Auth levels

| Level | Reads | `setInput`, `queueTask`, `stopTask`, `setRunning`, `runTask` | `setConfig` |
|---|---|---|---|
| `view` | ✔ | | |
| `control` | ✔ | ✔ | |
| `config` | ✔ | ✔ | ✔ |
| `admin` | ✔ | ✔ | ✔ |

`auth` is a declaration: envos-app uses it to refuse writes early and to tell coding agents what
the app may do. EnvOS enforces the token's real level on the server. If they disagree:

- declared higher than the token: EnvOS rejects the write with `AuthError` (status 403);
- declared lower than the token: envos-app rejects the write with `WriteDeniedError`.

## Without envos.json

For quick scripts, `EnvosClient.fromConfig()` falls back to environment variables when no
`envos.json` is found:

| Variable | Meaning |
|---|---|
| `ENVOS_URL` | Site URL (required for the fallback) |
| `ENVOS_TOKEN` | Token |
| `ENVOS_AUTH` | Auth level, default `view` |

The site is named `default`.

## In code

Everything in `envos.json` can be passed directly, which is how tests configure the client:

```ts
const client = new EnvosClient({
  sites: {
    north: { url, auth: "control", token: process.env.NORTH_TOKEN },
  },
  logger: createConsoleLogger({ level: "debug", json: true }),
  audit: [jsonlAuditSink("audit/writes.jsonl")],
  timeoutMs: 10_000,
  retries: 2,
});
```

| Option | Default | Meaning |
|---|---|---|
| `logger` | silent | Any object with `debug`, `info`, `warn`, `error`, `child`. `createConsoleLogger()` writes to stderr; `ENVOS_LOG_LEVEL` sets its level. |
| `audit` | the logger, when given | Audit sinks, or `false`. |
| `timeoutMs` | 15000 | Per request. |
| `retries` | 2 | Extra attempts for reads on network errors and 502/503/504. Writes are never retried. |
| `env` | `process.env` | Where tokens are read from. |
| `fetch` | global `fetch` | For proxies or instrumentation. |
