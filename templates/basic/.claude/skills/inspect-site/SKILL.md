---
name: inspect-site
description: Discover which cards exist on an EnvOS site and what fields, units, tasks and wires they have. Use before writing any code that reads or writes a specific card, or when the user names a card by title or zone.
---

# Inspect an EnvOS site

Field names differ for every card class, so look them up rather than guessing.

1. List the cards on the site (add `-- --site <name>` when several sites are configured):

   ```sh
   npm run cards
   npm run cards -- --filter 'component.category="monitor"'
   ```

2. Find a card the user described in words:

   ```sh
   node --env-file-if-exists=.env scripts/inspect-card.ts --find "greenhouse 1"
   ```

3. Show one card in full: `state.out` readings with labels and units, writable `state.in` and
   `config` keys, tasks, retained history metrics, and wires in and out:

   ```sh
   node --env-file-if-exists=.env scripts/inspect-card.ts <cardId>
   ```

4. Use exactly the keys printed there (e.g. `state.out.humid`, not `humidity`). If a card has
   several similar keys such as `temp-d1` and `temp-d2`, ask the user which one they mean.

If a command fails with `ENVOS_AUTH` or a missing token, run `npm run doctor` and report what it
says. Do not try to fix tokens yourself.
