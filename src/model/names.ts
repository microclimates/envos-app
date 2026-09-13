// Naming rules shared by the config loader, the CLI and the browser-safe portal module.

const SITE_NAME = /^[a-z][a-z0-9_-]{0,39}$/;

/** Site names are lowercase letters, digits, `-` and `_`, starting with a letter. */
export function isValidSiteName(name: string): boolean {
  return SITE_NAME.test(name);
}

/** The default token variable for a site: `gh-1` → `ENVOS_GH_1_TOKEN`. */
export function defaultTokenEnv(siteName: string): string {
  return `ENVOS_${siteName.toUpperCase().replace(/[^A-Z0-9]/g, "_")}_TOKEN`;
}
