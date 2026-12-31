import express from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import type { RepositoryIndex } from "./indexer";
import { answerQuestion, ProviderNotConfiguredError } from "./answer";
import type { AnswerProvider } from "./provider";

const askSchema = z.object({
  question: z.string().trim().min(5).max(500),
  useProvider: z.boolean().default(false),
}).strict();

export function createOnboardingApp(options: {
  index: RepositoryIndex;
  provider: AnswerProvider | null;
}) {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "16kb", strict: true }));
  app.use((_request, response, next) => {
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("X-Frame-Options", "DENY");
    response.setHeader("Referrer-Policy", "no-referrer");
    response.setHeader("Cache-Control", "no-store");
    next();
  });
  app.get("/api/status", (_request, response) => {
    response.json({
      name: options.index.name,
      filesIndexed: options.index.filesIndexed,
      providerConfigured: options.provider !== null,
      indexedAt: options.index.indexedAt,
      limitations: options.index.limitations,
    });
  });
  app.post("/api/ask", rateLimit({
    windowMs: 60_000,
    limit: 20,
    standardHeaders: "draft-8",
    legacyHeaders: false,
  }), async (request, response) => {
    const parsed = askSchema.safeParse(request.body);
    if (!parsed.success) {
      response.status(400).json({ error: "Enter a question between 5 and 500 characters." });
      return;
    }
    try {
      response.json(await answerQuestion(
        options.index,
        parsed.data.question,
        parsed.data.useProvider,
        options.provider,
      ));
    } catch (error) {
      if (error instanceof ProviderNotConfiguredError) {
        response.status(503).json({ error: "OpenAI is not configured. Turn off provider mode or configure the server." });
        return;
      }
      console.error("Repository answer failed.", error);
      response.status(502).json({ error: "The answer could not be generated. No answer was returned." });
    }
  });
  app.use("/api", (_request, response) => {
    response.status(404).json({ error: "API route not found." });
  });
  return app;
}
