import { performance } from "node:perf_hooks";
import { finalizeGeneratedConcepts, retrieveLibrary } from "../src/engine";
import {
  playerProfileSchema,
  pipelineResultSchema,
  type GeneratedPair,
  type PlayerProfile,
  type Strategy,
} from "../src/types";
import { estimateProviderCost } from "./config";
import type { LlmProvider } from "./provider";

async function generateStrategy(
  profile: PlayerProfile,
  strategy: Strategy,
  seeds: ReturnType<typeof retrieveLibrary>,
  provider: LlmProvider,
) {
  const startedAt = performance.now();
  if (seeds.length !== 5) throw new Error("The curated library does not contain enough unique seeds.");
  const generated = await provider.generate(profile, strategy, seeds);
  const finalized = finalizeGeneratedConcepts(generated.concepts, profile, strategy, seeds);
  return pipelineResultSchema.parse({
    ...finalized,
    provider: "openai",
    providerInputTokens: generated.inputTokens,
    providerOutputTokens: generated.outputTokens,
    providerCostUsd: estimateProviderCost(generated.inputTokens, generated.outputTokens),
    elapsedMs: Math.max(0, performance.now() - startedAt),
  });
}

export async function generatePair(
  rawProfile: unknown,
  provider: LlmProvider,
): Promise<GeneratedPair> {
  const profile = playerProfileSchema.parse(rawProfile);
  const sharedSeeds = retrieveLibrary(profile, "baseline").slice(0, 5);
  const personalized = await generateStrategy(profile, "personalized", sharedSeeds, provider);
  const baseline = await generateStrategy(profile, "baseline", sharedSeeds, provider);
  return { personalized, baseline };
}
