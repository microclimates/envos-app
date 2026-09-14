# Safety rules for EnvOS apps

EnvOS controls heaters, fans, foggers, irrigation valves and lights in buildings with plants,
animals and people in them. A bug in a web app shows the wrong number; a bug in an EnvOS app can
flood a bay or cook a crop. These rules keep apps safe. Each one says why.

## 1. Stay within the site's auth level

Each site in `envos.json` declares the level its token was issued with. envos-app throws
`WriteDeniedError` (code `ENVOS_WRITE_DENIED`, `reason: "auth"`) before sending a write above it.

- Do not raise `auth` in envos.json to make an error go away. The declared level documents what
  the site owner agreed the app may do. Ask the developer for a new token instead.
- Do not use an `admin` token for an app.

*Why:* the token is the site owner's consent. The declared level makes that consent visible to
everyone reading the project, including coding agents.

## 2. A write is a request, not a result

`setInput()` and `runTask()` resolve with `queued: true` once EnvOS has accepted the change onto
the card's queue. The card then applies its own logic and may clamp, stage, delay or refuse.

- Confirm outcomes by reading `state.out`: `waitForCard()` in tests, `onCardChange` or
  `site.cards.get()` in apps.
- Never tell a user "the fogger is on" because a write resolved.

*Why:* interlocks, out-of-service cards, and capacity limits all mean the request and the result
can differ, and that difference is information.

## 3. Drive controls, not devices

An app that acts is an automation. It reads monitors and writes `control` cards; EnvOS stages the
devices behind them.

- Write to `device` cards only when the developer explicitly asks, e.g. "poll this sensor now".
- `deviceWrites` in envos.json: `warn` (default) logs each device write, `deny` refuses them,
  `allow` is silent.

*Why:* controls contain the staging, minimum run times, and interlocks that protect equipment.
Writing a relay directly skips all of it.

## 4. Make trigger writes settle

Triggers fire on every matching change. A write inside a trigger can cause another change that
fires the trigger again.

- Narrow triggers with `fields`.
- Use `onThreshold` with `hysteresis` so a value hovering at a limit does not flap.
- Compare with `prior` and write only when the decision changes.
- Rate-limit repeated writes (e.g. at most once per minute per card).
- Never write to the card whose change triggered the handler unless a condition guarantees it
  stops.

*Why:* a feedback loop can hammer equipment many times a second.

## 5. Develop with dry run

Set `"dryRun": true` on a site in envos.json while building or changing write logic. Writes are
logged and audited but not sent, and results come back with `dryRun: true`.

- Say clearly when dry run is on. Let the developer decide when to turn it off.

## 6. Keep an audit trail

Every write attempt (sent, dry run, denied or failed) goes to the audit sinks. By default that is
the app's logger. For anything that runs unattended, also write a file:

```ts
new EnvosClient({ sites, logger, audit: [loggerAuditSink(logger), jsonlAuditSink("audit/writes.jsonl")] });
```

## 7. Keep tokens secret

- Tokens live in `.env` (git-ignored) or the process environment, never in `envos.json`, source,
  tests, logs or chat.
- Never log `process.env` or request headers.
- Never send a token to a browser. A web page that needs EnvOS data should ask your app's server,
  which holds the token.

## 8. Fail safe

- Handle `ENVOS_NETWORK` and `ENVOS_TIMEOUT` by retrying later, not by assuming a state.
- If live data is disconnected (`site.onConnectionChange`), do not make decisions on stale values.
- Prefer doing nothing over doing something uncertain.

## 9. Test every behavior

Use `startMockEnvos()` from `@microclimates/envos-app/testing` with cards that have the same field names as the
real site. Assert on `mock.writes` for anything that writes, including the cases where it must
**not** write.
