export interface Citation {
  id: string;
  path: string;
  startLine: number;
  endLine: number;
  snippet: string;
  symbol: string | null;
  relationship: "match" | "import";
}

export interface AnswerResult {
  answer: string;
  refused: boolean;
  refusalReason: string | null;
  citations: Citation[];
  filesIndexed: number;
  provider: "local evidence" | "openai";
}

export interface RepositoryStatus {
  name: string;
  filesIndexed: number;
  providerConfigured: boolean;
  indexedAt: string;
  limitations: string[];
}

export interface AskRequest {
  question: string;
  useProvider: boolean;
}

export interface EvaluationCase {
  id: string;
  question: string;
  expectedFacts: string[][];
  expectedFiles: string[];
  shouldRefuse: boolean;
}

export interface EvaluationMetrics {
  answerCorrectnessPercent: number | null;
  citationAccuracyPercent: number | null;
  appropriateRefusalPercent: number | null;
  falseRefusals: number;
  cases: number;
}
