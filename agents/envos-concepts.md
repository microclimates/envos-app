# EnvOS concepts

For coding agents and developers building on EnvOS. This is the model the whole system follows;
code that respects it is simple, and code that fights it is wrong in subtle ways.

EnvOS runs on site, on an edge controller in the building. Your app talks to that machine
directly: readings are real time, and writes change running equipment.

## Cards

A **card** is one thing that matters on a site: a temperature sensor, a relay board, a climate
monitor for one greenhouse bay, an irrigation program, a camera. Every card has four parts.

| Part | What it is | Who writes it |
|---|---|---|
| `id` | Unique instance id, e.g. `33002660.88319a` | EnvOS |
| `component` | The card's **class**: `id` (e.g. `mcc-multi-climate`), `category`, field definitions (`configs`, `inputs`, `outputs` with labels, units, ranges), `tasks`. Identical for every card of the same class. | Nobody at runtime (read-only) |
| `config` | How this card is set up: `title`, `zone`, `tags`, `notes`, class-specific settings, and its outbound `wires`. The **back** of the card in the web app. | People and apps with `config` authority, via `setConfig()` |
| `state.in` | The command surface: what you are **asking** the card to do. | People, wires, and apps with `control` authority, via `setInput()` |
| `state.out` | The readback: what the card **reports**. The front of the card. | Only the card itself |

The split between `state.in` and `state.out` is the safety model. A write to `state.in` is a
request. The card applies its own logic (clamping, staging, interlocks, hysteresis, locks) and
then publishes what it actually did in `state.out`. Never assume your input became the output:
read it back.

Common keys on every card:

- `state.in.running` / `state.out.running`: in service. Set `running: false` to take a card out
  of service; it stops acting on inputs and will not start tasks.
- `state.out.health`: `ok`, `warn` or `alert`, with details in `state.out.alerts` / `warnings`.
- `state.in.queueTask` / `stopTask`: start or cancel a task by display name.

Everything else is specific to the class. `mcc-multi-climate` reports `temp`, `humid`, `vpd`; a
LoRaWAN sensor might report `temp-d1`, `rssi`, `battery`. **Look field names up; never guess.**
`component.outputs` lists each output's `key`, `label`, `unit` and `dataType`, and
`site.schemas.get(id)` gives the full JSON Schema with ranges and which sections are writable.

## Wires

A **wire** carries one card's `state.out` value into another card's `state.in`:

```
from: <card id>, out: "humid"   →   to: <card id>, in: "humid"
```

Wires are directed and owned by their source card (`config.wires`). A wire can be conditional
(`op` and `value`, e.g. send only when `== true`) and delayed (`delaySecs`). `site.wires.list()`
returns the whole graph with both ends resolved to a title and category.

Cards are the nodes and wires are the edges: together they describe the entire site.

## Categories: what versus how

`component.category` is the most useful field on a card.

| Category | Meaning | Think of it as |
|---|---|---|
| `device` | A physical piece of hardware and its driver: raw readings, signal strength, battery, relay states. | The **how**. Says nothing about why it was installed. |
| `monitor` | A measured piece of the environment: one greenhouse bay's climate, the weight on a scale. | The **what**. Where operators live day to day. |
| `control` | An effect exerted on the environment, expressed as 0-100% of available capacity. One humidity control may drive five staged relays. | The **what** again. The devices behind it are the how. |
| `automation` | The decision maker: reads monitors, applies recipes and setpoints, drives controls. **Never touches devices directly.** | The logic. |
| `setting` | The server itself: site-wide settings and the health rollup. | |
| `map` | Visual surfaces: floorplans, diagrams. | |

A healthy site follows one signal path:

```
device  →  monitor  →  automation  →  control  →  device
 (how)      (what)      (decide)       (what)      (how)
```

### What this means for apps

- **Answer at the layer the question was asked.** "Is greenhouse 1 too dry?" is a monitor
  question: read the monitor, not the sensor devices behind it. "Why isn't the fogger running?"
  starts at the control and follows wires back to the automation and monitor.
- **An app that acts is an automation.** It should read monitors and write controls, and let
  EnvOS stage the hardware. Writing straight to a device bypasses the staging, interlocks and
  capacity logic the control provides. envos-app warns when you do it (`deviceWrites` policy).
- **Devices are for diagnosis.** Signal strength, battery and raw readings belong to
  troubleshooting, not to everyday logic.

## Tasks

Some classes publish **tasks** in `component.tasks`: named, multi-step operations with parameters,
such as "Irrigate Plants" or "Fill Tank".

- `site.cards.runTask(id, { key: "irrigate", name: "Irrigate Plants", inputs: { mins: 20 } })` starts one with explicit parameters (`key` must match the class).
- `site.cards.queueTask(id, "Irrigate Plants")` starts one by display name with its defaults.
- `site.cards.stopTask(id, "Irrigate Plants")` cancels it.
- Progress shows in `state.out.tasks` and `state.out.currentTask`. Tasks declare mutexes, so
  overlapping work waits rather than collides.

## History and events

Every numeric and boolean output is kept as a time series; string outputs are not.

- `site.history.metrics(id)` lists what a card keeps. Call it first.
- `site.history.series(id, { period, metrics, interval })` returns rows.
- `site.history.summary(id, { period })` returns min, max, average, current, delta and trend per
  metric, plus a plain-English `narrative`. Prefer it over fetching rows when you need to
  describe a period.
- `site.events.list(id, { period, level })` returns state changes, alerts and task activity, and
  who caused them.

Periods: `last_5m`, `last_15m`, `last_30m`, `last_1h`, `last_3h`, `last_6h`, `last_12h`,
`last_24h`, `last_2d`, `last_7d`, `last_30d`, `last_90d`, `last_6mo`, `last_1y`, `last_2y`,
`last_5y`, or explicit `from`/`to`.

## Authority

Every API token is issued at one level, and each level includes the ones before it:

| Level | Can |
|---|---|
| `view` | Read everything. |
| `control` | Also send inputs and run tasks. |
| `config` | Also change card configuration. |
| `admin` | Everything, including site administration. Apps should not need it. |

envos-app knows each site's declared level (from `envos.json`) and refuses writes above it before
anything is sent. EnvOS enforces the token's real level on the server regardless.

## Live data

EnvOS pushes every card change as it happens. After `site.connect()` (which `runApp()` does for
you), envos-app keeps every card in memory:

- `site.live.get(id)` and `site.live.list(selector)` return copies, instantly.
- `site.onCardChange(handler, options)` and the triggers deliver `(card, prior)` for each change.
- Dropped connections reconnect on their own, and changes missed while disconnected are delivered
  when the connection returns.

Component definitions are shared by every card of a class. envos-app stores one copy per class
and gives every reader its own deep copy, so no code can change a class for other cards by
accident.
