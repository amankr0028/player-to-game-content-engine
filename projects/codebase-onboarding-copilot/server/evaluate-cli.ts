import { buildRepositoryIndex } from "./indexer";
import { createOpenAIAnswerProvider } from "./provider";
import { evaluateRepository } from "./evaluation";

const root = process.env.CODEBASE_ROOT?.trim() || process.cwd();
const index = await buildRepositoryIndex(root, [
  "projects/codebase-onboarding-copilot/server/evaluation.ts",
  "projects/codebase-onboarding-copilot/server/answer.test.ts",
  "projects/codebase-onboarding-copilot/server/app.test.ts",
  "projects/codebase-onboarding-copilot/server/indexer.test.ts",
]);
const useProvider = process.argv.includes("--provider");
const apiKey = process.env.OPENAI_API_KEY?.trim() || null;
if (useProvider && !apiKey) {
  throw new Error("Set OPENAI_API_KEY before running provider-backed evaluation.");
}
const timeoutMs = Number(process.env.OPENAI_TIMEOUT_MS ?? 20_000);
const provider = useProvider && apiKey
  ? createOpenAIAnswerProvider({
      apiKey,
      model: process.env.OPENAI_MODEL?.trim() || "gpt-4o-mini",
      timeoutMs,
    })
  : null;
const evaluation = await evaluateRepository(index, provider);
console.log(JSON.stringify({
  mode: provider ? `OpenAI (${process.env.OPENAI_MODEL?.trim() || "gpt-4o-mini"})` : "Local evidence",
  repository: index.name,
  filesIndexed: index.filesIndexed,
  metrics: evaluation.metrics,
  cases: evaluation.cases,
}, null, 2));
