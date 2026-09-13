---
name: add-site
description: Connect this app to another EnvOS site, or change a site's URL or auth level. Use when the user gives a site URL, mentions a new greenhouse or facility, or gets a new API token.
---

# Add a site

1. Ask the user for anything missing:
   - a short name (lowercase, e.g. `north`, `gh2`);
   - the site URL (e.g. `https://c1234-abcd.microclimates.com`);
   - the **auth level the token was issued with**: `view`, `control`, `config` or `admin`.
     Do not choose this for them. If they are unsure, use `view`.

2. Add it:

   ```sh
   npx envos-app add-site <name> --url <url> --auth <level> --description "<what this site is>"
   ```

   This updates `envos.json`, `.env.example` and the sites table in `AGENTS.md`.

3. Ask the user to put the token in `.env` under the variable the command printed. Never ask
   them to paste the token into the chat, and never write it into any file yourself.

4. Verify:

   ```sh
   npm run doctor -- --site <name>
   ```

5. With more than one site, every trigger and `ctx.site()` call must name its site:
   `onThreshold({ site: "<name>", ... })`, `ctx.site("<name>")`. Update existing code and tests.
