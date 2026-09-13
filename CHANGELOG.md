# Changelog

All notable changes to envos-app are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses
[Semantic Versioning](https://semver.org/). Until 1.0, minor versions may contain breaking changes.

## [0.1.0] - Unreleased

First release.

### Added

- `EnvosClient` and `EnvosSite`: typed access to every EnvOS REST v2 operation (cards, schemas,
  history, event logs, wires, writes, tasks), with typed errors and retries for reads.
- Live data over the site's stream: `site.connect()`, `site.live`, `site.onCardChange()`, automatic
  reconnect with catch-up of missed changes, and a shared, copy-on-read component cache.
- Apps: `defineApp()`, `runApp()`, and the `onCardChange`, `onThreshold` and `onHealthChange` triggers.
- Safety: per-site declared auth level enforced before sending, `dryRun`, `deviceWrites` policy,
  and audit sinks.
- `envos.json` configuration with a JSON Schema, tokens from the environment, and multiple sites.
- `envos-app/testing`: a mock EnvOS site (REST and live stream), card fixtures and a sample site.
- `envos-app/portal`: operation list and code snippets for the EnvOS developer portal, checked
  against the EnvOS OpenAPI contract.
- CLI: `create`, `add-site`, `doctor`, `cards`.
- The `basic` app template with AGENTS.md, Claude Code skills, and tests.
- Agent guides: EnvOS concepts, SDK cookbook, safety rules, troubleshooting.
