import {
  generatedPairSchema,
  type GeneratedPair,
  type PlayerProfile,
} from "./types";

export async function generateWithProvider(profile: PlayerProfile): Promise<GeneratedPair> {
  const health = await fetch("/api/health", { cache: "no-store" });
  if (!health.ok) {
    throw new Error(`Generation API health check returned ${health.status}.`);
  }
  const status: unknown = await health.json();
  if (
    typeof status !== "object" ||
    status === null ||
    !("providerConfigured" in status) ||
    status.providerConfigured !== true
  ) {
    throw new Error("The OpenAI provider is not configured.");
  }
  const response = await fetch("/api/generate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ profile }),
    cache: "no-store",
  });
  if (!response.ok) {
    throw new Error(`Generation API returned ${response.status}.`);
  }
  return generatedPairSchema.parse(await response.json());
}
