import { resolve } from "node:path";
import { buildRepositoryIndex } from "./indexer";
import { createOpenAIAnswerProvider } from "./provider";
import { createOnboardingApp } from "./app";

const port = Number(process.env.ONBOARDING_PORT ?? 3002);
if (!Number.isInteger(port) || port < 1 || port > 65_535) {
  throw new Error("ONBOARDING_PORT must be an integer from 1 to 65535.");
}
const repositoryRoot = process.env.CODEBASE_ROOT?.trim()
  ? resolve(process.env.CODEBASE_ROOT.trim())
  : process.cwd();
const apiKey = process.env.OPENAI_API_KEY?.trim() || null;
const model = process.env.OPENAI_MODEL?.trim() || "gpt-4o-mini";
const timeoutMs = Number(process.env.OPENAI_TIMEOUT_MS ?? 20_000);
if (!Number.isInteger(timeoutMs) || timeoutMs < 1_000 || timeoutMs > 60_000) {
  throw new Error("OPENAI_TIMEOUT_MS must be an integer from 1000 to 60000.");
}

const index = await buildRepositoryIndex(repositoryRoot, [
  "projects/codebase-onboarding-copilot/server/evaluation.ts",
]);
const provider = apiKey ? createOpenAIAnswerProvider({ apiKey, model, timeoutMs }) : null;
createOnboardingApp({ index, provider }).listen(port, "127.0.0.1", () => {
  console.log(`Codebase Onboarding Copilot API listening on http://127.0.0.1:${port}`);
  console.log(`Indexed ${index.filesIndexed} files from ${index.name}${provider ? `; OpenAI model ${model}` : "; local evidence mode"}.`);
});
