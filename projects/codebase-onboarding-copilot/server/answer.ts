import type { AnswerResult } from "../shared";
import type { CodeChunk, RepositoryIndex } from "./indexer";
import { searchRepository } from "./indexer";
import type { AnswerProvider } from "./provider";

export class ProviderNotConfiguredError extends Error {
  constructor() {
    super("OpenAI is not configured for this server.");
    this.name = "ProviderNotConfiguredError";
  }
}

function localEvidenceAnswer(question: string, sources: CodeChunk[]): string {
  const matches = sources.filter((source) => source.relationship === "match");
  const locations = matches.slice(0, 8).map((source) => {
    const label = source.symbol ? `the \`${source.symbol}\` symbol` : "this source section";
    return `- \`${source.path}\` contains ${label} at lines ${source.startLine}-${source.endLine}.`;
  });
  const selectedPaths = new Set(sources.map(({ path }) => path));
  const edges = matches
    .flatMap((source) => source.imports
      .filter((path) => selectedPaths.has(path))
      .map((path) => `- \`${source.path}\` imports \`${path}\`.`))
    .slice(0, 5);
  const queryTerms = new Set(question.toLowerCase().match(/[a-z][a-z0-9_]+/g) ?? []);
  const evidenceLines = sources.flatMap((source) => source.snippet.split("\n")
    .map((text, index) => {
      const lineTerms = new Set(text.toLowerCase().match(/[a-z][a-z0-9_]+/g) ?? []);
      const overlap = [...queryTerms].filter((term) =>
        lineTerms.has(term) || lineTerms.has(term.endsWith("s") ? term.slice(0, -1) : `${term}s`),
      ).length;
      const workflowMatch = /test|type.?check|tsc|build/.test(question.toLowerCase()) &&
        /onboarding:(?:test|typecheck|build)|\btsc\b/i.test(text);
      return { source, line: source.startLine + index, text: text.trim(), score: overlap + Number(workflowMatch) };
    })
    .filter((item) => item.score > 0 && item.text.length > 0)
    .sort((left, right) => right.score - left.score))
    .reduce<Array<{ source: CodeChunk; line: number; text: string; score: number }>>((selected, item) => {
      const selectedForSource = selected.filter((entry) => entry.source.id === item.source.id);
      if (selectedForSource.length < 4) selected.push(item);
      return selected;
    }, [])
    .map(({ source, line, text }) => `> \`${source.path}:${line}\` ${text}`);
  return [
    "Local evidence mode does not compose a natural-language code explanation. It found these source locations:",
    ...locations,
    ...edges,
    ...(evidenceLines.length ? ["Relevant indexed lines:", ...evidenceLines] : []),
    "Open a citation below to inspect the exact indexed lines.",
  ].join("\n");
}

function citationsFrom(ids: string[], sources: CodeChunk[]) {
  const uniqueIds = [...new Set(ids)];
  return uniqueIds.map((id) => {
    const source = sources.find((candidate) => candidate.id === id);
    if (!source) throw new Error("A citation did not match retrieved source.");
    return {
      id: source.id,
      path: source.path,
      startLine: source.startLine,
      endLine: source.endLine,
      snippet: source.snippet,
      symbol: source.symbol,
      relationship: source.relationship,
    };
  });
}

export async function answerQuestion(
  index: RepositoryIndex,
  question: string,
  useProvider: boolean,
  provider: AnswerProvider | null,
): Promise<AnswerResult> {
  const search = searchRepository(index, question);
  if (!search.sources.length) {
    return {
      answer: "I couldn't find source excerpts relevant enough to answer this safely.",
      refused: true,
      refusalReason: "No indexed source evidence matched the question strongly enough.",
      citations: [],
      filesIndexed: index.filesIndexed,
      provider: useProvider ? "openai" : "local evidence",
    };
  }
  if (useProvider && !provider) throw new ProviderNotConfiguredError();
  if (!useProvider) {
    return {
      answer: localEvidenceAnswer(question, search.sources),
      refused: false,
      refusalReason: null,
      citations: citationsFrom(search.sources.map(({ id }) => id), search.sources),
      filesIndexed: index.filesIndexed,
      provider: "local evidence",
    };
  }
  if (!provider) throw new ProviderNotConfiguredError();
  const generated = await provider.answer(question, search.sources);
  if (generated.refused) {
    return {
      answer: generated.answer,
      refused: true,
      refusalReason: generated.refusalReason || "The provider reported insufficient source evidence.",
      citations: [],
      filesIndexed: index.filesIndexed,
      provider: "openai",
    };
  }
  if (!generated.citationIds.length) {
    return {
      answer: "I can't return this answer without a source citation.",
      refused: true,
      refusalReason: "The generated answer did not include a verifiable citation.",
      citations: [],
      filesIndexed: index.filesIndexed,
      provider: "openai",
    };
  }
  return {
    answer: generated.answer,
    refused: false,
    refusalReason: null,
    citations: citationsFrom(generated.citationIds, search.sources),
    filesIndexed: index.filesIndexed,
    provider: "openai",
  };
}
