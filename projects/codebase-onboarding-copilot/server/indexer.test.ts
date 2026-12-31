import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildRepositoryIndex, searchRepository } from "./indexer";

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) =>
    rm(directory, { recursive: true, force: true }),
  ));
});

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), "onboarding-index-"));
  temporaryDirectories.push(root);
  await mkdir(join(root, "src"));
  await writeFile(join(root, "src", "main.ts"), [
    'import { rankItems } from "./engine";',
    "export function startFlow(input: string) {",
    "  return rankItems(input);",
    "}",
  ].join("\n"));
  await writeFile(join(root, "src", "engine.ts"), [
    "export function rankItems(value: string) {",
    "  return value.trim();",
    "}",
  ].join("\n"));
  return root;
}

describe("repository indexing", () => {
  it("extracts symbols, resolves local imports, and preserves exact line ranges", async () => {
    const index = await buildRepositoryIndex(await fixture());
    const result = searchRepository(index, "startFlow input");
    const main = result.sources.find((source) => source.path === "src/main.ts");
    const imported = result.sources.find((source) => source.path === "src/engine.ts");

    expect(main?.symbol).toBe("startFlow");
    expect(main?.startLine).toBe(2);
    expect(main?.endLine).toBe(4);
    expect(main?.imports).toContain("src/engine.ts");
    expect(imported?.relationship).toBe("import");
    expect(imported?.snippet).toContain("rankItems");
  });

  it("returns no evidence for a query with no meaningful source match", async () => {
    const index = await buildRepositoryIndex(await fixture());
    expect(searchRepository(index, "moonlit basilisk telescope ledger")).toMatchObject({
      sources: [],
      bestScore: 0,
    });
  });
});
