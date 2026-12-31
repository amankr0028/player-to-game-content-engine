import express, { type ErrorRequestHandler } from "express";
import { rateLimit } from "express-rate-limit";
import { generatedPairSchema, generationRequestSchema } from "../src/types";
import { ProviderTimeoutError, type LlmProvider } from "./provider";
import { generatePair } from "./service";

export function createApp(options: {
  provider: LlmProvider | null;
  rateLimitWindowMs: number;
  rateLimitMax: number;
  trustProxyHops?: number;
  staticDirectory?: string;
}) {
  const app = express();
  app.disable("x-powered-by");
  if (options.trustProxyHops) app.set("trust proxy", options.trustProxyHops);
  app.use((_request, response, next) => {
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("X-Frame-Options", "DENY");
    response.setHeader("Referrer-Policy", "no-referrer");
    response.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    if (_request.path.startsWith("/api")) response.setHeader("Cache-Control", "no-store");
    next();
  });
  app.use(express.json({ limit: "16kb", strict: true }));
  app.get("/api/health", (_request, response) => response.json({
    ok: true,
    providerConfigured: options.provider !== null,
  }));
  app.post("/api/generate", rateLimit({
    windowMs: options.rateLimitWindowMs,
    limit: options.rateLimitMax,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { error: "Too many generation requests. Please try again later." },
  }), async (request, response) => {
    if (!options.provider) {
      response.status(503).json({ error: "The OpenAI provider is not configured." });
      return;
    }
    const parsed = generationRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      response.status(400).json({ error: "Invalid generation request." });
      return;
    }
    try {
      const result = generatedPairSchema.parse(
        await generatePair(parsed.data.profile, options.provider),
      );
      response.setHeader("Cache-Control", "no-store");
      response.json(result);
    } catch (error) {
      if (error instanceof Error && error.name === "ZodError") {
        response.status(502).json({ error: "The provider returned an invalid concept deck." });
        return;
      }
      if (error instanceof ProviderTimeoutError) {
        response.status(504).json({ error: "Generation timed out. Please try again." });
        return;
      }
      response.status(502).json({ error: "Concept generation failed. Please use the local engine or try again." });
    }
  });
  app.use("/api", (_request, response) => {
    response.status(404).json({ error: "API route not found." });
  });

  if (options.staticDirectory) {
    app.use(express.static(options.staticDirectory, { index: false, maxAge: "1h" }));
    app.get("/{*path}", (_request, response, next) => {
      response.sendFile("index.html", { root: options.staticDirectory }, (error) => {
        if (error) next(error);
      });
    });
  }

  const errorHandler: ErrorRequestHandler = (error, _request, response, _next) => {
    const type = typeof error === "object" && error !== null && "type" in error
      ? (error as { type?: unknown }).type
      : undefined;
    if (error instanceof SyntaxError || type === "entity.too.large") {
      response.status(type === "entity.too.large" ? 413 : 400).json({
        error: "Request body is invalid or too large.",
      });
      return;
    }
    response.status(500).json({ error: "An unexpected server error occurred." });
  };
  app.use(errorHandler);
  return app;
}
