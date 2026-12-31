import { contentLibrary, type LibraryEntry } from "./library";
import {
  evaluationTrialSchema,
  gameConceptSchema,
  pipelineResultSchema,
  playerProfileSchema,
  type EvaluationTrial,
  type GeneratedConcept,
  type GameConcept,
  type PipelineResult,
  type PlayerProfile,
  type Strategy,
} from "./types";

const stopWords = new Set(["and", "the", "with", "for", "into", "that", "from", "your"]);

function tokens(text: string): string[] {
  return text.toLowerCase().match(/[a-z]+/g)?.filter((word) => !stopWords.has(word)) ?? [];
}

function profileTerms(profile: PlayerProfile): Set<string> {
  return new Set([
    ...profile.interests.flatMap(tokens),
    ...tokens(profile.mood),
    ...tokens(profile.playStyle),
    ...tokens(profile.refinement),
  ]);
}

function avoidedTags(profile: PlayerProfile): Set<string> {
  return new Set(profile.avoidTags.map((tag) => tag.toLocaleLowerCase()));
}

export function retrieveLibrary(profile: PlayerProfile, strategy: Strategy): LibraryEntry[] {
  const terms = strategy === "personalized" ? profileTerms(profile) : new Set<string>();
  const avoided = avoidedTags(profile);
  return contentLibrary
    .map((entry, index) => {
      const tagScore = entry.tags.reduce((score, tag) => score + (terms.has(tag) ? 3 : 0), 0);
      const textScore = tokens(`${entry.genre} ${entry.setting} ${entry.coreLoop} ${entry.mechanic}`)
        .reduce((score, word) => score + (terms.has(word) ? 1 : 0), 0);
      const styleScore = strategy === "personalized" ? tagScore + textScore : 0;
      const constraintScore =
        (profile.players === "Either" || entry.playerCount === "Solo / co-op" ||
        entry.playerCount === profile.players ? 0 : -8) +
        (profile.avoidCombat && entry.combat ? -20 : 0) +
        (profile.offlineOnly && !entry.offline ? -20 : 0) +
        (entry.tags.some((tag) => avoided.has(tag.toLocaleLowerCase())) ? -30 : 0);
      return { entry, index, score: styleScore + constraintScore };
    })
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map(({ entry }) => entry);
}

function validateConcept(concept: GameConcept, profile: PlayerProfile): GameConcept {
  const issues: string[] = [];
  const source = contentLibrary.find((item) => item.id === concept.sourceId);
  const avoidedTagsForProfile = avoidedTags(profile);
  if (concept.estimatedMinutes > profile.minutes) {
    issues.push(`Session is ${concept.estimatedMinutes} minutes; limit is ${profile.minutes}.`);
  }
  if (
    profile.players !== "Either" &&
    concept.playerCount !== "Solo / co-op" &&
    concept.playerCount !== profile.players
  ) {
    issues.push(`Does not support ${profile.players.toLowerCase()} play.`);
  }
  if (
    profile.avoidCombat &&
    (source?.combat || concept.tags.some((tag) => tag.toLocaleLowerCase() === "combat"))
  ) {
    issues.push("Includes combat.");
  }
  if (profile.offlineOnly && source && !source.offline) {
    issues.push("Requires an online connection.");
  }
  const avoided = concept.tags.filter((tag) => avoidedTagsForProfile.has(tag.toLocaleLowerCase()));
  if (avoided.length) issues.push(`Includes avoided topic: ${avoided.join(", ")}.`);
  return { ...concept, constraintPass: issues.length === 0, constraintIssues: issues };
}

export function finalizeGeneratedConcepts(
  generated: GeneratedConcept[],
  profile: PlayerProfile,
  strategy: Strategy,
  retrieved: LibraryEntry[],
): PipelineResult {
  const concepts = generated.map((item, index) => {
    const source = retrieved.find((entry) => entry.id === item.sourceId);
    if (!source) {
      throw new Error("Generated concept referenced a seed outside the retrieved library.");
    }
    const candidate: GameConcept = {
      ...item,
      id: `${source.id}-${strategy}-${index}`,
      playerCount: source.playerCount,
      tags: [...new Set([...source.tags, ...item.tags])],
      playerFit: strategy === "baseline"
        ? "A general-purpose concept selected without matching personal interests, mood, or play style."
        : `Generated from a curated seed for a ${profile.mood.toLowerCase()} ${profile.playStyle.toLowerCase()}.`,
      fitScore: 0,
      diversityScore: 0,
      totalScore: 0,
      constraintPass: true,
      constraintIssues: [],
      sourceId: source.id,
    };
    return gameConceptSchema.parse(validateConcept(candidate, profile));
  });
  return pipelineResultSchema.parse({
    concepts: rankConcepts(concepts, profile, strategy),
    retrievedIds: retrieved.map(({ id }) => id),
    elapsedMs: 0,
    provider: "openai",
    providerInputTokens: null,
    providerOutputTokens: null,
    providerCostUsd: null,
  });
}

function makeConcept(
  entry: LibraryEntry,
  profile: PlayerProfile,
  index: number,
  strategy: Strategy,
): GameConcept {
  const extra = profile.refinement.trim();
  const entryTerms = new Set(tokens([
    entry.genre,
    entry.setting,
    entry.coreLoop,
    entry.mechanic,
    ...entry.tags,
  ].join(" ")));
  const matchedInterests = profile.interests
    .filter((interest) => tokens(interest).some((term) => entryTerms.has(term)))
    .slice(0, 2);
  const interestCue = matchedInterests.length
    ? `, with ${matchedInterests.join(" and ")} at the heart`
    : "";
  const styleArticle = /^[aeiou]/i.test(profile.playStyle) ? "an" : "a";
  return {
    id: `${entry.id}-${index}`,
    title: entry.title,
    tagline: strategy === "baseline"
      ? "A fresh game-world idea built from a curated concept seed."
      : extra
        ? `A ${profile.mood.toLowerCase()}-first adventure for ${styleArticle} ${profile.playStyle.toLowerCase()}, shaped around ${extra}.`
        : `A ${profile.mood.toLowerCase()}-first adventure for ${styleArticle} ${profile.playStyle.toLowerCase()}${interestCue}.`,
    genre: entry.genre,
    setting: entry.setting,
    coreLoop: entry.coreLoop,
    signatureMechanic: strategy === "personalized" && extra
      ? `${entry.mechanic} Refinement lens: ${extra}.`
      : entry.mechanic,
    playerCount: entry.playerCount,
    estimatedMinutes: entry.minutes,
    tags: [...entry.tags],
    artDirection: entry.art,
    playerFit: strategy === "baseline"
      ? "A general-purpose concept selected without matching personal interests, mood, or play style."
      : matchedInterests.length
        ? `Retrieved for ${matchedInterests.join(" and ")} and framed for a ${profile.mood.toLowerCase()} ${profile.playStyle.toLowerCase()}.`
        : `Framed for a ${profile.mood.toLowerCase()} ${profile.playStyle.toLowerCase()}.`,
    fitScore: 0,
    diversityScore: 0,
    totalScore: 0,
    constraintPass: true,
    constraintIssues: [],
    sourceId: entry.id,
  };
}

function fitScore(concept: GameConcept, profile: PlayerProfile): number {
  const terms = profileTerms(profile);
  const matched = concept.tags.filter((tag) => terms.has(tag)).length;
  const styleWords = tokens(`${concept.genre} ${concept.coreLoop} ${concept.signatureMechanic}`);
  const narrativeMatch = styleWords.filter((word) => terms.has(word)).length;
  return Math.min(100, Math.round((matched * 17 + narrativeMatch * 3) * (profile.interests.length ? 1 : 0.5)));
}

function rankConcepts(
  concepts: GameConcept[],
  profile: PlayerProfile,
  strategy: Strategy,
): GameConcept[] {
  const remaining = concepts.map((concept) => ({
    ...concept,
    fitScore: strategy === "personalized" ? fitScore(concept, profile) : 0,
  }));
  const ranked: GameConcept[] = [];
  while (remaining.length) {
    let bestIndex = 0;
    let bestDiversity = 0;
    let bestTotal = -Infinity;
    remaining.forEach((candidate, index) => {
      const nearestOverlap = ranked.reduce((max, existing) => {
        const shared = candidate.tags.filter((tag) => existing.tags.includes(tag)).length;
        return Math.max(max, shared / Math.max(1, candidate.tags.length));
      }, 0);
      const diversity = ranked.length === 0 ? 100 : Math.round(100 * (1 - nearestOverlap));
      const total = strategy === "personalized"
        ? candidate.fitScore * 0.72 + diversity * 0.28
        : diversity;
      if (total > bestTotal) {
        bestTotal = total;
        bestIndex = index;
        bestDiversity = diversity;
      }
    });
    const [chosen] = remaining.splice(bestIndex, 1);
    ranked.push({
      ...chosen,
      diversityScore: bestDiversity,
      totalScore: Math.round(bestTotal),
    });
  }
  return ranked;
}

export function runPipeline(input: PlayerProfile, strategy: Strategy): PipelineResult {
  const start = performance.now();
  const profile = playerProfileSchema.parse(input);
  const retrieved = retrieveLibrary(profile, strategy).slice(0, 7);
  const generated = retrieved.slice(0, 5).map((entry, index) =>
    makeConcept(entry, profile, index, strategy),
  );
  const validated = generated.map((concept) =>
    gameConceptSchema.parse(validateConcept(concept, profile)),
  );
  const concepts = rankConcepts(validated, profile, strategy);
  return pipelineResultSchema.parse({
    concepts,
    retrievedIds: retrieved.map((entry) => entry.id),
    elapsedMs: Math.max(0, performance.now() - start),
    provider: "local",
    providerInputTokens: 0,
    providerOutputTokens: 0,
    providerCostUsd: 0,
  });
}

export interface EvaluationMetrics {
  preferenceShare: number | null;
  constraintPassRate: number | null;
  diversity: number | null;
  averageLatencyMs: number | null;
  observedProviderCostUsd: number | null;
  providerInputTokens: number | null;
  providerOutputTokens: number | null;
  voteCount: number;
}

export function calculateEvaluationMetrics(
  trials: EvaluationTrial[],
): EvaluationMetrics {
  const validatedTrials = evaluationTrialSchema.array().parse(trials);
  if (!validatedTrials.length) {
    return {
      preferenceShare: null,
      constraintPassRate: null,
      diversity: null,
      averageLatencyMs: null,
      observedProviderCostUsd: null,
      providerInputTokens: null,
      providerOutputTokens: null,
      voteCount: 0,
    };
  }
  const decisive = validatedTrials.filter((trial) => trial.winner !== "tie");
  const personalizedWins = decisive.filter((trial) => {
    const personalizedSide = trial.leftStrategy === "personalized" ? "left" : "right";
    return trial.winner === personalizedSide;
  }).length;
  const totalConcepts = validatedTrials.length * 2;
  const passed = validatedTrials.reduce(
    (count, trial) => count + Number(trial.personalizedPass) + Number(trial.baselinePass),
    0,
  );
  const tags = validatedTrials.flatMap((trial) => [trial.left.tags, trial.right.tags]);
  const diversity = tags.length < 2
    ? 0
    : Math.round(
        (new Set(tags.map((set) => [...set].sort().join("|"))).size / tags.length) * 100,
      );
  return {
    preferenceShare: decisive.length ? Math.round((personalizedWins / decisive.length) * 100) : null,
    constraintPassRate: Math.round((passed / totalConcepts) * 100),
    diversity,
    averageLatencyMs: Math.round(validatedTrials.reduce((sum, trial) => sum + trial.elapsedMs, 0) / validatedTrials.length),
    observedProviderCostUsd: validatedTrials.every((trial) => trial.providerCostUsd !== null)
      ? validatedTrials.reduce((sum, trial) => sum + (trial.providerCostUsd ?? 0), 0)
      : null,
    providerInputTokens: validatedTrials.every((trial) => trial.providerInputTokens !== null)
      ? validatedTrials.reduce((sum, trial) => sum + (trial.providerInputTokens ?? 0), 0)
      : null,
    providerOutputTokens: validatedTrials.every((trial) => trial.providerOutputTokens !== null)
      ? validatedTrials.reduce((sum, trial) => sum + (trial.providerOutputTokens ?? 0), 0)
      : null,
    voteCount: decisive.length,
  };
}
