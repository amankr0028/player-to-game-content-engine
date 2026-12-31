import type { EvaluationCase, EvaluationMetrics } from "../shared";
import type { RepositoryIndex } from "./indexer";
import type { AnswerProvider } from "./provider";
import { answerQuestion } from "./answer";

export const evaluationCases: EvaluationCase[] = [
  {
    id: "request-validation",
    question: "Where does askSchema use safeParse to reject invalid question input?",
    expectedFacts: [["createOnboardingApp"], ["askSchema"]],
    expectedFiles: ["projects/codebase-onboarding-copilot/server/app.ts"],
    shouldRefuse: false,
  },
  {
    id: "repository-indexing",
    question: "How are repository files converted into code symbols and searchable chunks?",
    expectedFacts: [["buildRepositoryIndex"], ["symbolsByLine"], ["makeChunks"]],
    expectedFiles: ["projects/codebase-onboarding-copilot/server/indexer.ts"],
    shouldRefuse: false,
  },
  {
    id: "root-configuration",
    question: "How does the server choose the repository root and which port does it listen on?",
    expectedFacts: [["repositoryRoot"], ["buildRepositoryIndex"], ["port"]],
    expectedFiles: [
      "projects/codebase-onboarding-copilot/server/index.ts",
      "projects/codebase-onboarding-copilot/server/indexer.ts",
    ],
    shouldRefuse: false,
  },
  {
    id: "provider-flow",
    question: "Where does server/index.ts read OPENAI_API_KEY to configure createOpenAIAnswerProvider, and where does the provider use responses.create?",
    expectedFacts: [["createOpenAIAnswerProvider"], ["apiKey"], ["OPENAI_API_KEY"]],
    expectedFiles: [
      "projects/codebase-onboarding-copilot/server/index.ts",
      "projects/codebase-onboarding-copilot/server/provider.ts",
    ],
    shouldRefuse: false,
  },
  {
    id: "grounded-answer-and-refusal",
    question: "How does answerQuestion search repository evidence and refuse when nothing relevant is found?",
    expectedFacts: [["answerQuestion"], ["localEvidenceAnswer"], ["searchRepository"]],
    expectedFiles: [
      "projects/codebase-onboarding-copilot/server/answer.ts",
      "projects/codebase-onboarding-copilot/server/indexer.ts",
    ],
    shouldRefuse: false,
  },
  {
    id: "project-commands",
    question: "Where does package.json define the onboarding test and typecheck scripts?",
    expectedFacts: [["onboarding:test"], ["onboarding:typecheck"]],
    expectedFiles: ["package.json"],
    shouldRefuse: false,
  },
  {
    id: "missing-vector-store",
    question: "Which Redis vector database schema and HNSW refresh worker stores embeddings?",
    expectedFacts: [],
    expectedFiles: [],
    shouldRefuse: true,
  },
  {
    id: "missing-profile-migration",
    question: "Which PostgreSQL migration creates the subscription tax jurisdiction ledger and its pgcrypto audit trigger?",
    expectedFacts: [],
    expectedFiles: [],
    shouldRefuse: true,
  },
];

export async function evaluateRepository(
  index: RepositoryIndex,
  provider: AnswerProvider | null = null,
): Promise<{ metrics: EvaluationMetrics; cases: Array<{
  id: string;
  refused: boolean;
  correctnessPercent: number | null;
  citationsAccurate: boolean | null;
}> }> {
  const caseResults = [];
  let correctFactGroups = 0;
  let totalFactGroups = 0;
  let accurateCitationCases = 0;
  let citationCases = 0;
  let properlyRefused = 0;
  let refusalCases = 0;
  let falseRefusals = 0;

  for (const testCase of evaluationCases) {
    const result = await answerQuestion(index, testCase.question, provider !== null, provider);
    if (testCase.shouldRefuse) {
      refusalCases += 1;
      if (result.refused) properlyRefused += 1;
    } else {
      if (result.refused) falseRefusals += 1;
      const matchedFacts = testCase.expectedFacts.filter((alternatives) =>
        alternatives.some((fact) => result.answer.toLowerCase().includes(fact.toLowerCase())),
      );
      for (const alternatives of testCase.expectedFacts) {
        totalFactGroups += 1;
        if (alternatives.some((fact) => result.answer.toLowerCase().includes(fact.toLowerCase()))) {
          correctFactGroups += 1;
        }
      }
      citationCases += 1;
      const citationPaths = new Set(result.citations.map(({ path }) => path));
      const accurate = !result.refused &&
        testCase.expectedFiles.every((path) => citationPaths.has(path)) &&
        result.citations.length > 0 &&
        result.citations.every((citation) =>
          citation.startLine > 0 &&
          citation.endLine >= citation.startLine &&
          citation.endLine <= (index.chunks.find((chunk) => chunk.id === citation.id)?.endLine ?? 0),
        );
      if (accurate) accurateCitationCases += 1;
      caseResults.push({
        id: testCase.id,
        refused: result.refused,
        correctnessPercent: testCase.expectedFacts.length
          ? Math.round((matchedFacts.length / testCase.expectedFacts.length) * 100)
          : null,
        citationsAccurate: accurate,
        missingFacts: testCase.expectedFacts.filter((group) => !matchedFacts.includes(group)).flat(),
        citationPaths: result.citations.map((citation) => `${citation.path}:${citation.startLine}-${citation.endLine}`),
        answerPreview: result.answer.slice(0, 1_000),
      });
      continue;
    }
    caseResults.push({
      id: testCase.id,
      refused: result.refused,
      correctnessPercent: null,
      citationsAccurate: null,
      missingFacts: [],
      citationPaths: [],
      answerPreview: result.answer.slice(0, 1_000),
    });
  }
  return {
    metrics: {
      answerCorrectnessPercent: totalFactGroups
        ? Math.round((correctFactGroups / totalFactGroups) * 100)
        : null,
      citationAccuracyPercent: citationCases
        ? Math.round((accurateCitationCases / citationCases) * 100)
        : null,
      appropriateRefusalPercent: refusalCases
        ? Math.round((properlyRefused / refusalCases) * 100)
        : null,
      falseRefusals,
      cases: evaluationCases.length,
    },
    cases: caseResults,
  };
}
