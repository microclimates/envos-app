# Examples

Small, complete programs, from simplest to most involved. Each runs against a real site or, with
`--mock`, against a built-in fake site so you can try it without hardware.

| Example | Shows |
|---|---|
| [01-list-cards](01-list-cards/index.ts) | Connecting, listing cards by category, reading values with units |
| [02-read-history](02-read-history/index.ts) | Retained metrics, a 24-hour summary, and a series |
| [03-threshold-alert](03-threshold-alert/index.ts) | An app with triggers that alerts on humidity and drives a control card, in dry-run mode |

## Running

From the repository root:

```sh
npm install && npm run build

# against the mock site
node examples/01-list-cards/index.ts --mock

# against your site (view-level token is enough for 01 and 02)
ENVOS_URL=https://c1234-abcd.microclimates.com ENVOS_TOKEN=... node examples/01-list-cards/index.ts
```

Node 22.18 or later runs these TypeScript files directly.
