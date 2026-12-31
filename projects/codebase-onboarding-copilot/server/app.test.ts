import { createServer, type Server } from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import { createOnboardingApp } from "./app";
import type { RepositoryIndex } from "./indexer";

const servers: Server[] = [];
const index: RepositoryIndex = {
  root: "C:\\repo",
  name: "repo",
  filesIndexed: 1,
  indexedAt: "2026-01-01T00:00:00.000Z",
  limitations: [],
  chunks: [{
    id: "src/flow.ts:1-1",
    path: "src/flow.ts",
    startLine: 1,
    endLine: 1,
    snippet: "export function startFlow() {}",
    symbol: "startFlow",
    imports: [],
    score: 0,
    relationship: "match",
  }],
};

async function startApi(): Promise<string> {
  const server = createServer(createOnboardingApp({ index, provider: null }));
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Test server did not bind a TCP port.");
  return `http://127.0.0.1:${address.port}`;
}

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) =>
    new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())),
  ));
});

describe("onboarding API", () => {
  it("reports the configured repository without exposing its absolute path", async () => {
    const response = await fetch(`${await startApi()}/api/status`);
    const status = await response.json() as { name: string; filesIndexed: number; root?: string };
    expect(response.status).toBe(200);
    expect(status).toMatchObject({ name: "repo", filesIndexed: 1 });
    expect(status.root).toBeUndefined();
  });

  it("rejects malformed questions and returns an evidence-backed answer", async () => {
    const base = await startApi();
    const invalid = await fetch(`${base}/api/ask`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question: "no" }),
    });
    const valid = await fetch(`${base}/api/ask`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question: "Where is startFlow defined?", useProvider: false }),
    });
    const result = await valid.json() as { refused: boolean; citations: Array<{ path: string; startLine: number }> };
    expect(invalid.status).toBe(400);
    expect(valid.status).toBe(200);
    expect(result.refused).toBe(false);
    expect(result.citations[0]).toMatchObject({ path: "src/flow.ts", startLine: 1 });
  });
});
