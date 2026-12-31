import { afterEach, describe, expect, it } from "vitest";
import type { AddressInfo, Server } from "node:net";
import { createApp } from "./app";
import { buildProviderRequest, type LlmProvider } from "./provider";
import { defaultProfile } from "../src/types";
import { contentLibrary } from "../src/library";
import { retrieveLibrary } from "../src/engine";

const servers: Server[] = [];

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise<void>((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  })));
});

function listen(provider: LlmProvider | null, rateLimitMax = 10) {
  const app = createApp({ provider, rateLimitWindowMs: 60_000, rateLimitMax });
  const server = app.listen(0);
  servers.push(server);
  const { port } = server.address() as AddressInfo;
  return `http://127.0.0.1:${port}`;
}

interface ProviderCall {
  strategy: "personalized" | "baseline";
  seedIds: string[];
  promptSeedIds: string[];
  promptPreferences: unknown;
}

function fakeProvider(calls: ProviderCall[] = []): LlmProvider {
  return {
    async generate(profile, strategy, seeds) {
      const request = buildProviderRequest(profile, strategy, seeds);
      const payload = JSON.parse(request.input);
      calls.push({
        strategy,
        seedIds: seeds.map(({ id }) => id),
        promptSeedIds: payload.seeds.map((seed: { id: string }) => seed.id),
        promptPreferences: payload.preferences,
      });
      return {
        concepts: seeds.map((seed) => ({
          sourceId: seed.id,
          title: `${seed.title} Reimagined`,
          tagline: "A fresh idea shaped around a living world.",
          genre: seed.genre,
          setting: seed.setting,
          coreLoop: seed.coreLoop,
          signatureMechanic: seed.mechanic,
          estimatedMinutes: Math.min(seed.minutes, 30),
          tags: seed.tags.slice(0, 5),
          artDirection: seed.art,
        })),
        inputTokens: 110,
        outputTokens: 220,
      };
    },
  };
}

describe("generation API", () => {
  it("reports provider availability without receiving a profile", async () => {
    const baseUrl = listen(null);
    const response = await fetch(`${baseUrl}/api/health`);
    expect(await response.json()).toEqual({ ok: true, providerConfigured: false });
  });

  it("rejects invalid profiles and returns validated paired results from the provider adapter", async () => {
    const providerCalls: ProviderCall[] = [];
    const baseUrl = listen(fakeProvider(providerCalls));
    const shortSessionProfile = {
      ...defaultProfile,
      interests: ["music"],
      minutes: 10,
      players: "Either" as const,
    };
    expect(
      retrieveLibrary(shortSessionProfile, "personalized").slice(0, 5).map(({ id }) => id),
    ).not.toEqual(retrieveLibrary(shortSessionProfile, "baseline").slice(0, 5).map(({ id }) => id));
    const invalid = await fetch(`${baseUrl}/api/generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ profile: { ...shortSessionProfile, minutes: 0 } }),
    });
    expect(invalid.status).toBe(400);

    const response = await fetch(`${baseUrl}/api/generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ profile: shortSessionProfile }),
    });
    expect(response.status).toBe(200);
    const result = await response.json();
    expect(result.personalized.concepts).toHaveLength(5);
    expect(result.baseline.concepts).toHaveLength(5);
    expect(result.personalized.provider).toBe("openai");
    expect(result.baseline.providerInputTokens).toBe(110);
    expect(result.baseline.concepts.some((concept: { constraintPass: boolean }) => !concept.constraintPass)).toBe(true);
    expect(result.baseline.concepts.filter((concept: { constraintPass: boolean; constraintIssues: string[] }) =>
      !concept.constraintPass).every((concept: { constraintIssues: string[] }) => concept.constraintIssues.length > 0)).toBe(true);
    expect(providerCalls.map(({ strategy }) => strategy)).toEqual(["personalized", "baseline"]);
    expect(providerCalls[0].seedIds).toEqual(providerCalls[1].seedIds);
    expect(providerCalls[0].promptSeedIds).toEqual(providerCalls[1].promptSeedIds);
    expect(result.personalized.retrievedIds).toEqual(result.baseline.retrievedIds);
    expect(providerCalls[0].promptPreferences).toBeDefined();
    expect(providerCalls[1].promptPreferences).toBeUndefined();
  });

  it("applies the configured request limit", async () => {
    const baseUrl = listen(null, 1);
    const request = () => fetch(`${baseUrl}/api/generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ profile: defaultProfile }),
    });
    expect((await request()).status).toBe(503);
    expect((await request()).status).toBe(429);
  });

  it("rejects request bodies larger than the configured parser limit", async () => {
    const baseUrl = listen(null);
    const response = await fetch(`${baseUrl}/api/generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ profile: "x".repeat(20_000) }),
    });
    expect(response.status).toBe(413);
  });
});

describe("OpenAI provider request controls", () => {
  it("omits preference data from the generic baseline while retaining shared constraints and seeds", () => {
    const seeds = retrieveLibrary(defaultProfile, "baseline").slice(0, 5);
    const baseline = buildProviderRequest(defaultProfile, "baseline", seeds);
    const personalized = buildProviderRequest(defaultProfile, "personalized", seeds);
    const baselinePayload = JSON.parse(baseline.input);
    const personalizedPayload = JSON.parse(personalized.input);

    expect(baselinePayload).not.toHaveProperty("preferences");
    expect(personalized.instructions.startsWith(baseline.instructions)).toBe(true);
    expect(baseline.instructions).not.toContain("Use the supplied player preferences");
    expect(personalizedPayload.preferences).toEqual({
      interests: defaultProfile.interests,
      mood: defaultProfile.mood,
      playStyle: defaultProfile.playStyle,
      refinement: defaultProfile.refinement,
    });
    expect(baselinePayload.constraints).toEqual(personalizedPayload.constraints);
    expect(baselinePayload.seeds).toHaveLength(5);
    expect(contentLibrary.length).toBeGreaterThan(5);
  });
});
