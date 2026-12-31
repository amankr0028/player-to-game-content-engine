import { describe, expect, it } from "vitest";
import {
  calculateEvaluationMetrics,
  finalizeGeneratedConcepts,
  retrieveLibrary,
  runPipeline,
} from "./engine";
import {
  defaultProfile,
  evaluationTrialSchema,
  gameConceptSchema,
  type EvaluationTrial,
} from "./types";

describe("player-to-game pipeline", () => {
  it("returns typed, ranked concepts and records hard-constraint results", () => {
    const result = runPipeline({ ...defaultProfile, minutes: 20, offlineOnly: true }, "personalized");
    expect(result.concepts).toHaveLength(5);
    expect(result.concepts.every((concept) => concept.id && concept.coreLoop && concept.tags.length)).toBe(true);
    expect(result.concepts.every((concept) => concept.estimatedMinutes <= 20 || !concept.constraintPass)).toBe(true);
    expect(result.providerCostUsd).toBe(0);
    expect(result.retrievedIds.length).toBeGreaterThan(0);
  });

  it("makes personalized retrieval respond to player interests while baseline ignores them", () => {
    const profile = { ...defaultProfile, interests: ["music"] };
    expect(retrieveLibrary(profile, "personalized")[0].id).toBe("stone-song");
    expect(retrieveLibrary(profile, "baseline")[0].id).toBe("mosslight");
  });

  it("uses a generic baseline voice and applies refinement to personalized mechanics", () => {
    const profile = { ...defaultProfile, refinement: "dreamlike" };
    const personalized = runPipeline(profile, "personalized").concepts[0];
    const baseline = runPipeline(profile, "baseline").concepts[0];
    expect(personalized.signatureMechanic).toContain("Refinement lens: dreamlike.");
    expect(personalized.playerFit).toContain("mystery");
    expect(baseline.tagline).not.toContain("Curious");
    expect(baseline.signatureMechanic).not.toContain("dreamlike");
    expect(baseline.playerFit).not.toContain("mystery");
  });

  it("keeps baseline generation and ranking independent of player preferences", () => {
    const baselineSources = runPipeline(defaultProfile, "baseline").concepts.map((concept) => concept.sourceId);
    const changedProfile = {
      ...defaultProfile,
      interests: ["music"],
      mood: "Competitive" as const,
      playStyle: "Strategist" as const,
      refinement: "dreamlike",
    };
    const changedBaseline = runPipeline(changedProfile, "baseline").concepts;
    expect(changedBaseline.map((concept) => concept.sourceId)).toEqual(baselineSources);
    expect(changedBaseline.every((concept) => concept.fitScore === 0)).toBe(true);
  });

  it("validates generated concepts and stored blind trials at runtime", () => {
    const concept = runPipeline(defaultProfile, "personalized").concepts[0];
    expect(gameConceptSchema.safeParse(concept).success).toBe(true);
    expect(gameConceptSchema.safeParse({ ...concept, totalScore: 101 }).success).toBe(false);
    expect(evaluationTrialSchema.safeParse({
      id: "valid-trial",
      createdAt: new Date().toISOString(),
      left: concept,
      right: concept,
      leftStrategy: "personalized",
      rightStrategy: "baseline",
      winner: "tie",
      personalizedPass: true,
      baselinePass: true,
      elapsedMs: 1,
      providerCostUsd: 0,
    }).success).toBe(true);
  });

  it("reports preference share, constraint pass rate, diversity, latency, and observed spend", () => {
    const trial: EvaluationTrial = {
      id: "trial",
      createdAt: new Date().toISOString(),
      left: { ...runPipeline(defaultProfile, "personalized").concepts[0], tags: ["mystery"] },
      right: { ...runPipeline(defaultProfile, "baseline").concepts[0], tags: ["music"] },
      leftStrategy: "personalized",
      rightStrategy: "baseline",
      winner: "left",
      personalizedPass: true,
      baselinePass: false,
      elapsedMs: 12,
      provider: "local",
      providerInputTokens: 0,
      providerOutputTokens: 0,
      providerCostUsd: 0,
    };
    expect(calculateEvaluationMetrics([trial])).toMatchObject({
      preferenceShare: 100,
      constraintPassRate: 50,
      diversity: 100,
      averageLatencyMs: 12,
      observedProviderCostUsd: 0,
      voteCount: 1,
    });
  });

  it("does not fabricate preference results before votes exist", () => {
    expect(calculateEvaluationMetrics([]).preferenceShare).toBeNull();
  });

  it("validates empty profiles and keeps constraint misses explicit", () => {
    expect(() => runPipeline({ ...defaultProfile, interests: [] }, "personalized")).toThrow();
    const constrained = runPipeline(
      { ...defaultProfile, minutes: 10, offlineOnly: true },
      "baseline",
    ).concepts;
    expect(constrained.some((concept) => !concept.constraintPass)).toBe(true);
    expect(constrained.filter((concept) => !concept.constraintPass)
      .every((concept) => concept.constraintIssues.length > 0)).toBe(true);
  });

  it("catches model-generated combat tags even when the source seed is nonviolent", () => {
    const seed = retrieveLibrary(defaultProfile, "baseline")[0];
    const [concept] = finalizeGeneratedConcepts([{
      sourceId: seed.id,
      title: "A Troubled Garden",
      tagline: "A garden with a conflict.",
      genre: seed.genre,
      setting: seed.setting,
      coreLoop: seed.coreLoop,
      signatureMechanic: seed.mechanic,
      estimatedMinutes: seed.minutes,
      tags: ["combat"],
      artDirection: seed.art,
    }], defaultProfile, "personalized", [seed]).concepts;
    expect(concept.constraintPass).toBe(false);
    expect(concept.constraintIssues).toContain("Includes combat.");
  });
});
