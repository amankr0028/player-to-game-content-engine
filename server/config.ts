function readBoundedInteger(
  name: string,
  fallback: number,
  minimum: number,
  maximum: number,
): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === "") return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < minimum || value > maximum) {
    throw new Error(`${name} must be an integer from ${minimum} to ${maximum}.`);
  }
  return value;
}

function readOptionalRate(name: string): number | null {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === "") return null;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) {
    throw new Error(`${name} must be a non-negative number.`);
  }
  return value;
}

const provider = process.env.LLM_PROVIDER ?? "openai";
if (provider !== "openai") {
  throw new Error("LLM_PROVIDER currently supports only 'openai'.");
}

export const config = {
  port: readBoundedInteger("PORT", 3001, 1, 65535),
  trustProxyHops: readBoundedInteger("TRUST_PROXY_HOPS", 0, 0, 5),
  apiKey: process.env.OPENAI_API_KEY?.trim() || null,
  model: process.env.OPENAI_MODEL?.trim() || "gpt-4o-mini",
  requestTimeoutMs: readBoundedInteger("OPENAI_TIMEOUT_MS", 20_000, 1_000, 60_000),
  maxOutputTokens: readBoundedInteger("OPENAI_MAX_OUTPUT_TOKENS", 1_800, 256, 4_096),
  rateLimitWindowMs: readBoundedInteger("API_RATE_LIMIT_WINDOW_MS", 15 * 60_000, 1_000, 24 * 60 * 60_000),
  rateLimitMax: readBoundedInteger("API_RATE_LIMIT_MAX", 20, 1, 1_000),
  inputUsdPerMillionTokens: readOptionalRate("OPENAI_INPUT_USD_PER_MILLION_TOKENS"),
  outputUsdPerMillionTokens: readOptionalRate("OPENAI_OUTPUT_USD_PER_MILLION_TOKENS"),
};

export function estimateProviderCost(
  inputTokens: number | null,
  outputTokens: number | null,
): number | null {
  if (
    inputTokens === null ||
    outputTokens === null ||
    config.inputUsdPerMillionTokens === null ||
    config.outputUsdPerMillionTokens === null
  ) return null;
  return (
    inputTokens * config.inputUsdPerMillionTokens +
    outputTokens * config.outputUsdPerMillionTokens
  ) / 1_000_000;
}
