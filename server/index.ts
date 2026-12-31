import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { createApp } from "./app";
import { config } from "./config";
import { createOpenAIProvider } from "./provider";

const distribution = resolve(process.cwd(), "dist");
const provider = config.apiKey
  ? createOpenAIProvider({
      apiKey: config.apiKey,
      model: config.model,
      timeoutMs: config.requestTimeoutMs,
      maxOutputTokens: config.maxOutputTokens,
    })
  : null;

const app = createApp({
  provider,
  rateLimitWindowMs: config.rateLimitWindowMs,
  rateLimitMax: config.rateLimitMax,
  trustProxyHops: config.trustProxyHops,
  staticDirectory: existsSync(resolve(distribution, "index.html")) ? distribution : undefined,
});

app.listen(config.port, () => {
  console.log(`Playform API listening on port ${config.port} (${provider ? `OpenAI: ${config.model}` : "local fallback only"}).`);
});
