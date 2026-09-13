# Troubleshooting

Start with `npx envos-app doctor`. It checks each site's URL, token variable, reachability, token,
and live stream, and says what is wrong.

Every error envos-app throws has a stable `err.code`. Check the code, not the message.

| `err.code` | Class | Meaning | What to do |
|---|---|---|---|
| `ENVOS_CONFIG` | `ConfigError` | envos.json, a token variable, or an option is missing or invalid. The message says exactly what. | Fix the named file or variable. For tokens, put them in `.env`. |
| `ENVOS_AUTH` | `AuthError` | The token is missing, wrong, or lacks authority. EnvOS redirects bad tokens (status 302); a 403 means the token's real level is lower than the request needs. | Check the token with `doctor`. If `status` is 403, the token was issued at a lower level than `auth` in envos.json: get a new token, or lower `auth`. |
| `ENVOS_WRITE_DENIED` | `WriteDeniedError` | envos-app blocked a write before sending. `reason: "auth"` means above the declared level; `reason: "device-policy"` means `deviceWrites: "deny"`. | Do not raise `auth` to get around it. Write to a control card, or ask the developer for a stronger token. |
| `ENVOS_NOT_FOUND` | `NotFoundError` | No card with that id on this site. | Ids are per site; list cards with `npm run cards`. |
| `ENVOS_BAD_REQUEST` | `BadRequestError` | EnvOS rejected a parameter: unknown period, a metric the card does not keep, a malformed filter. The message lists valid values. | Use `site.history.metrics(id)` for metric names. |
| `ENVOS_SERVER` | `ServerError` | The site had a problem (5xx). A 502 from event logs means the log store did not answer; the card itself is fine. | Retry later. Reads already retry twice. |
| `ENVOS_NETWORK` | `NetworkError` | The site could not be reached. | Check the URL and network. Local-network URLs use port 8443 (42443 on a Veeahub). |
| `ENVOS_TIMEOUT` | `NetworkError` | No answer in time (default 15 s per request). | Retry, or pass `timeoutMs`. |
| `ENVOS_NOT_CONNECTED` | `NotConnectedError` | `site.live.*` was used before `site.connect()`. | `await site.connect()` first, or use `runApp()`, which connects. |

## Common situations

**"No envos.json found"**: run the command from the project directory, or
`npx envos-app add-site <name> --url <url> --auth <level>`.

**"No token for site"**: copy `.env.example` to `.env` and set the variable it names. `npm start`,
`npm run dev`, `doctor` and `cards` all read `.env`. Vitest does not: tests use the mock site.

**A trigger never fires**:
- Is the field name right? Print the card with `scripts/inspect-card.ts <id>`.
- `fields` matches dotted paths under `config` and `state`: `state.out.humid`, not `humid`.
- `onThreshold` fires on crossing, not on every value above the limit. With `checkOnStart`
  (the default) it also fires at startup if the value is already past the limit.
- With several sites, the trigger needs `site: "<name>"`.

**A write resolved but nothing changed**: writes are queued requests. Check `state.out` on the
card, whether it is in service (`state.out.running`), and its event log:
`site.events.list(id, { period: "last_1h" })`.

**Live data stops**: envos-app reconnects on its own (1 s, then backing off to 10 s) and delivers
changes missed in between. Watch `site.onConnectionChange()` to pause decisions while
`reconnecting`.

**TypeScript complains about `.ts` imports or `enum`**: EnvOS app templates run TypeScript
directly in Node, which only strips types. Import local files with `.ts`, and avoid `enum`,
`namespace` and constructor parameter properties.
