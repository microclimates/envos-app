// Shared by the examples: a client for your site, or for a mock site when --mock is passed.
import { EnvosClient, type AuthLevel } from "@microclimates/envos-app";
import { sampleSite, startMockEnvos } from "@microclimates/envos-app/testing";

export async function exampleClient(auth: AuthLevel = "view"): Promise<{ client: EnvosClient; done: () => Promise<void> }> {
  if (process.argv.includes("--mock")) {
    const mock = await startMockEnvos({ cards: sampleSite(), onInput: (_card, input) => ({ ...input }) });
    const client = new EnvosClient({ sites: { default: { url: mock.url, token: mock.token, auth } } });
    return { client, done: async () => { await client.close(); await mock.close(); } };
  }
  // envos.json in the current directory, or ENVOS_URL + ENVOS_TOKEN (+ ENVOS_AUTH)
  const client = await EnvosClient.fromConfig();
  return { client, done: () => client.close() };
}
