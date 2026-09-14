import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { EnvosSite, WRITE_REQUIREMENTS, getPath } from "../../src/index.js";
import { OPERATIONS, envosAppSnippet, findOperation } from "../../src/portal/index.js";

interface ContractOperation {
  operationId: string;
  method: string;
  path: string;
}

const contract = JSON.parse(readFileSync(new URL("../../openapi/envos-v2.json", import.meta.url), "utf8")) as {
  paths: Record<string, Record<string, { operationId: string }>>;
};
const contractOps: ContractOperation[] = Object.entries(contract.paths).flatMap(([path, methods]) =>
  Object.entries(methods).map(([method, op]) => ({ operationId: op.operationId, method: method.toUpperCase(), path })),
);

describe("portal contract", () => {
  it("covers exactly the operations in the EnvOS OpenAPI contract", () => {
    // If this fails after `npm run sync:openapi`, EnvOS changed its API: update
    // src/portal/index.ts and the SDK method that implements the operation.
    expect(OPERATIONS.map((o) => o.operationId).sort()).toEqual(contractOps.map((o) => o.operationId).sort());
  });

  it("matches the contract's method and path for each operation", () => {
    for (const op of contractOps) {
      const ours = OPERATIONS.find((o) => o.operationId === op.operationId);
      expect(ours, op.operationId).toMatchObject({ method: op.method, path: op.path });
    }
  });

  it("names SDK methods that exist", () => {
    const site = new EnvosSite({ name: "main", url: "https://c1234-abcd.microclimates.com", auth: "view" });
    for (const op of OPERATIONS) {
      expect(typeof getPath({ site }, op.sdk), op.sdk).toBe("function");
    }
  });

  it("uses the write levels the SDK enforces", () => {
    const writes: Record<string, keyof typeof WRITE_REQUIREMENTS> = {
      updateCardConfig: "config",
      updateCardInput: "input",
      runCardTask: "run",
    };
    for (const op of OPERATIONS) {
      const write = writes[op.operationId];
      expect(op.minAuth, op.operationId).toBe(write ? WRITE_REQUIREMENTS[write] : "view");
    }
  });
});

describe("findOperation", () => {
  it("accepts portal and OpenAPI path styles", () => {
    expect(findOperation("get", "/cards/:id/history")?.operationId).toBe("getCardHistory");
    expect(findOperation("GET", "/cards/{id}/history/")?.operationId).toBe("getCardHistory");
    expect(findOperation("DELETE", "/cards/:id")).toBeUndefined();
  });
});

describe("envosAppSnippet", () => {
  it("builds a history query", () => {
    const code = envosAppSnippet({
      method: "GET",
      path: "/cards/:id/history",
      params: { id: "33002660.88319a" },
      query: { period: "last_24h", metrics: "temp,humid", interval: "" },
      siteName: "gh1",
    });
    expect(code).toContain('import { EnvosClient } from "@microclimates/envos-app";');
    expect(code).toContain("ENVOS_GH1_TOKEN");
    expect(code).toContain('const site = client.site("gh1");');
    expect(code).toContain('await site.history.series("33002660.88319a", {\n  period: "last_24h",\n  metrics: ["temp", "humid"],\n})');
    expect(code).not.toContain("interval");
  });

  it("turns a request body into a literal", () => {
    const code = envosAppSnippet({
      method: "PUT",
      path: "/cards/:id/config",
      params: { id: "abc" },
      body: '{"notes": "Serviced", "pollNow-k1": true}',
    });
    expect(code).toContain('site.cards.setConfig("abc", {\n  notes: "Serviced",\n  "pollNow-k1": true,\n})');
  });

  it("uses getMany for several ids and CSV export when asked", () => {
    expect(envosAppSnippet({ method: "GET", path: "/cards/:id", params: { id: "a,b" } })).toContain('site.cards.getMany(["a", "b"])');
    expect(
      envosAppSnippet({ method: "GET", path: "/cards/:id/eventlog", params: { id: "a" }, query: { format: "csv", limit: "50" } }),
    ).toContain('site.events.export("a", "csv", {\n  limit: 50,\n})');
  });

  it("returns undefined for unknown operations", () => {
    expect(envosAppSnippet({ method: "GET", path: "/nope" })).toBeUndefined();
  });
});
