# Playform — Player-to-Game Content Engine

Playform turns a player's interests, mood, play style, and practical limits into ranked game concepts. It includes a local-first generator and an optional server-side OpenAI integration. Provider credentials are read only by the Node server and are never included in the Vite bundle.

## Run locally

Requirements: Node.js 22.12+, 24.x, or 26+ and npm.

```bash
npm install
npm run dev
```

`npm run dev` starts the Vite app and the API server. Open the URL printed by Vite. Without an API key, the app stays local and does not send the profile to the server. To enable provider generation, copy `.env.example` to `.env`, set `OPENAI_API_KEY`, then restart the API server. The UI requires you to opt in before it sends the profile for generation. If the provider is unavailable, the app falls back to its local generator.

```bash
npm test
npm run build
npm start
```

`npm start` serves the production `dist` build and API on `PORT` (default `3001`). Build before starting. In production, terminate TLS at a trusted reverse proxy and route the app and `/api` to the same origin, or configure an equivalent same-origin proxy. Set `TRUST_PROXY_HOPS` only to the known number of trusted proxy hops; it defaults to `0` to prevent spoofed client IPs. The in-memory rate limiter is per process; use a shared rate-limit store when running multiple replicas.

## OpenAI configuration

See `.env.example` for the complete environment variable list. The supported provider is currently OpenAI's official Node SDK and Responses API; the `LLM_PROVIDER` setting accepts only `openai`. `OPENAI_MODEL` defaults to `gpt-4o-mini`. Each strategy uses the same configured output-token ceiling, timeout, structured output schema, constraints, deterministic validation/ranking, and exact same constraint-only retrieved seed set. The generic strategy omits interests, mood, play style, and refinement from the provider prompt; it retains only practical constraints and that shared set of library seeds. This is a controlled comparison within the configured model, not a cross-vendor claim.

The API validates request size and profile shape, rate-limits generation, uses strict structured output plus server-side Zod validation, bounds provider timeouts and transient retries, and returns generic errors without logging profile data. It does not store profiles or evaluation data server-side. The client only sends a profile after the user enables provider consent and the API health check confirms a provider is configured. OpenAI's own retention, usage, content, and availability policies still apply; review the provider terms and select a model suitable for your deployment.

Usage token counts are reported from provider responses. Cost is calculated only when both input and output rates are explicitly configured in USD per million tokens; otherwise it is `Unknown`, never assumed to be zero. Update rates from current provider billing information when they change.

## Product flow

1. **Understand:** collect interests, mood, play style, session length, player count, offline/combat limits, and topics to avoid.
2. **Retrieve:** rank curated concept seeds against preferences for personalized generation; generic generation uses constraint-only retrieval.
3. **Generate:** optionally request schema-constrained concepts from OpenAI. If no opt-in, no configured provider, or a provider/API failure, use the local generator.
4. **Validate and rank:** apply deterministic duration, player-count, offline, and excluded-topic checks, then rank for fit and tag diversity.
5. **Evaluate:** compare shuffled personalized and generic concepts. Evaluation votes and concept pairs are stored only in browser local storage. Metrics can be filtered by OpenAI or local pairs so the two approaches are not silently mixed.

The local fallback is not a controlled LLM baseline. Only provider-backed pairs compare personalized and generic strategies under the same model and token budget. The blind preference metric describes only saved votes in this browser; it is not a population study. No identifiable telemetry or persistent server-side evaluation is collected.

## Project layout.

- `src/types.ts` — runtime profile and concept schemas
- `src/library.ts` — curated retrieval corpus
- `src/engine.ts` — local generation, shared validation, ranking, and metrics
- `src/api.ts` — same-origin API client and response validation
- `src/App.tsx` / `src/styles.css` — profile, consent, concept, comparison, and evaluation experience
- `server/app.ts` — bounded HTTP API, input validation, and rate limits
- `server/provider.ts` — OpenAI Responses adapter and strict structured output
- `server/service.ts` — paired generation orchestration and deterministic finalization
- `.env.example` — documented server-only configuration
