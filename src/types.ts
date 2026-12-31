import { z } from "zod";

export const playerProfileSchema = z.object({
  interests: z.array(z.string().trim().min(1).max(80))
    .min(1, "Add at least one interest.")
    .max(20, "Use up to 20 interests."),
  mood: z.enum(["Cozy", "Curious", "Competitive", "Unwind", "Adventurous"]),
  playStyle: z.enum(["Explorer", "Strategist", "Story seeker", "Builder", "Social player"]),
  minutes: z.number().int().min(5).max(180),
  players: z.enum(["Solo", "Co-op", "Either"]),
  avoidCombat: z.boolean(),
  offlineOnly: z.boolean(),
  avoidTags: z.array(z.string().trim().min(1).max(80)).max(20),
  refinement: z.string().max(240).default(""),
}).strict();

export type PlayerProfile = z.infer<typeof playerProfileSchema>;
export type Strategy = "personalized" | "baseline";

export const generatedConceptSchema = z.object({
  sourceId: z.string().min(1).max(80),
  title: z.string().trim().min(1).max(100),
  tagline: z.string().trim().min(1).max(240),
  genre: z.string().trim().min(1).max(80),
  setting: z.string().trim().min(1).max(500),
  coreLoop: z.string().trim().min(1).max(500),
  signatureMechanic: z.string().trim().min(1).max(500),
  estimatedMinutes: z.number().int().min(5).max(180),
  tags: z.array(z.string().trim().min(1).max(40)).min(1).max(8),
  artDirection: z.string().trim().min(1).max(300),
}).strict();
export type GeneratedConcept = z.infer<typeof generatedConceptSchema>;

export const generatedConceptOutputSchema = z.object({
  concepts: z.array(generatedConceptSchema).length(5),
}).strict().superRefine(({ concepts }, context) => {
  const sources = concepts.map(({ sourceId }) => sourceId);
  if (new Set(sources).size !== sources.length) {
    context.addIssue({
      code: "custom",
      message: "Each generated concept must use a different library seed.",
    });
  }
});
export type GeneratedConceptOutput = z.infer<typeof generatedConceptOutputSchema>;

export const generationRequestSchema = z.object({
  profile: playerProfileSchema,
}).strict();

export const gameConceptSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  tagline: z.string().min(1),
  genre: z.string().min(1),
  setting: z.string().min(1),
  coreLoop: z.string().min(1),
  signatureMechanic: z.string().min(1),
  playerCount: z.enum(["Solo", "Co-op", "Solo / co-op"]),
  estimatedMinutes: z.number().int().positive(),
  tags: z.array(z.string().min(1)).min(1),
  artDirection: z.string().min(1),
  playerFit: z.string().min(1),
  fitScore: z.number().min(0).max(100),
  diversityScore: z.number().min(0).max(100),
  totalScore: z.number().min(0).max(100),
  constraintPass: z.boolean(),
  constraintIssues: z.array(z.string()),
  sourceId: z.string().min(1),
}).strict();
export type GameConcept = z.infer<typeof gameConceptSchema>;

export const pipelineResultSchema = z.object({
  concepts: z.array(gameConceptSchema).min(1),
  retrievedIds: z.array(z.string().min(1)),
  elapsedMs: z.number().nonnegative(),
  provider: z.enum(["local", "openai"]).default("local"),
  providerInputTokens: z.number().int().nonnegative().nullable().default(0),
  providerOutputTokens: z.number().int().nonnegative().nullable().default(0),
  providerCostUsd: z.number().nonnegative().nullable().default(0),
}).strict();
export type PipelineResult = z.infer<typeof pipelineResultSchema>;

export const generatedPairSchema = z.object({
  personalized: pipelineResultSchema,
  baseline: pipelineResultSchema,
}).strict();
export type GeneratedPair = z.infer<typeof generatedPairSchema>;

export const evaluationTrialSchema = z.object({
  id: z.string().min(1),
  createdAt: z.string().datetime(),
  left: gameConceptSchema,
  right: gameConceptSchema,
  leftStrategy: z.enum(["personalized", "baseline"]),
  rightStrategy: z.enum(["personalized", "baseline"]),
  winner: z.enum(["left", "right", "tie"]),
  personalizedPass: z.boolean(),
  baselinePass: z.boolean(),
  elapsedMs: z.number().nonnegative(),
  provider: z.enum(["local", "openai"]).default("local"),
  providerInputTokens: z.number().int().nonnegative().nullable().default(0),
  providerOutputTokens: z.number().int().nonnegative().nullable().default(0),
  providerCostUsd: z.number().nonnegative().nullable().default(0),
}).strict().refine((trial) => trial.leftStrategy !== trial.rightStrategy, {
  message: "A blind pair must compare one personalized concept with one generic baseline.",
});
export type EvaluationTrial = z.infer<typeof evaluationTrialSchema>;

export const defaultProfile: PlayerProfile = {
  interests: ["mystery", "gardening", "folklore"],
  mood: "Curious",
  playStyle: "Explorer",
  minutes: 30,
  players: "Solo",
  avoidCombat: true,
  offlineOnly: false,
  avoidTags: [],
  refinement: "",
};
