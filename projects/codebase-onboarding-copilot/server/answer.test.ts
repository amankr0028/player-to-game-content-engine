import { describe, expect, it } from "vitest";
import { answerQuestion, ProviderNotConfiguredError } from "./answer";
import type { RepositoryIndex } from "./indexer";

const index: RepositoryIndex = {
  root: "C:\\repo",
  name: "repo",
  filesIndexed: 1,
  indexedAt: "2026-01-01T00:00:00.000Z",
  limitations: [],
  chunks: [{
    id: "src\\flow.ts:1-3",
    path: "src/flow.ts",
    startLine: 1,
    endLine: 3,
    snippet: "export function startFlow() { return finishFlow(); }",
    symbol: "startFlow",
    imports: [],
    score: 0,
    relationship: "match",
  }],
};

describe("evidence-grounded answers", () => {
  it("refuses a question with no sufficiently relevant evidence", async () => {
    const result = await answerQuestion(index, "Moonlit basilisk telescope ledger", false, null);
    expect(result.refused).toBe(true);
    expect(result.citations).toEqual([]);
    expect(result.refusalReason).toMatch(/No indexed source evidence/);
  });

  it("returns indexed source lines as citations in local evidence mode", async () => {
    const result = await answerQuestion(index, "Where is startFlow defined?", false, null);
    expect(result.refused).toBe(false);
    expect(result.citations[0]).toMatchObject({
      path: "src/flow.ts",
      startLine: 1,
      endLine: 3,
      symbol: "startFlow",
    });
  });

  it("does not claim provider mode when no provider is configured", async () => {
    await expect(answerQuestion(index, "Where is startFlow defined?", true, null))
      .rejects.toBeInstanceOf(ProviderNotConfiguredError);
  });

  it("refuses a generated answer without citations", async () => {
    const result = await answerQuestion(index, "Where is startFlow defined?", true, {
      answer: async () => ({
        answer: "It starts the flow.",
        refused: false,
        refusalReason: "",
        citationIds: [],
      }),
    });
    expect(result.refused).toBe(true);
    expect(result.citations).toEqual([]);
    expect(result.refusalReason).toMatch(/did not include a verifiable citation/);
  });
});
