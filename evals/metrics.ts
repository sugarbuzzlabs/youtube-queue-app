import { parseSummary } from '../src/lib/ai/summary-schema';

export interface GoldenCase {
  id: string; title: string; channelName: string; content: string; group: string;
  expectedTopics: string[]; requiredConcepts: string[]; forbiddenClaims: string[];
  baseline: Candidate;
}
export interface Candidate { summary: string; key_topics: string[]; embedding: number[] }

/** Reproducible rubric proxies, not a claim to judge arbitrary factual accuracy. */
export function gradeSummary(golden: GoldenCase, candidate: Candidate) {
  const parsed = parseSummary(candidate);
  const summary = parsed.summary.toLowerCase();
  const actualTags = new Set(parsed.keyTopics.map((tag) => tag.toLowerCase()));
  const expectedTags = golden.expectedTopics.map((tag) => tag.toLowerCase());
  const matching = expectedTags.filter((tag) => actualTags.has(tag)).length;
  const words = parsed.summary.split(/\s+/).length;
  const rubric = {
    conceptCoverage: golden.requiredConcepts.filter((concept) => summary.includes(concept)).length / golden.requiredConcepts.length,
    avoidsForbiddenClaims: !golden.forbiddenClaims.some((claim) => summary.includes(claim)),
    conciseProse: words >= 40 && words <= 400 && !/^\s*[-*] /m.test(parsed.summary),
  };
  return { topicPrecision: matching / actualTags.size, topicRecall: matching / expectedTags.length, rubric };
}

export function pairwiseQuality(expected: string[], actual: number[]) {
  if (expected.length !== actual.length) throw new Error('Assignment counts differ');
  let tp = 0, fp = 0, fn = 0;
  for (let i = 0; i < expected.length; i++) for (let j = i + 1; j < expected.length; j++) {
    const sameTruth = expected[i] === expected[j];
    const samePrediction = actual[i] === actual[j];
    if (sameTruth && samePrediction) tp++;
    else if (samePrediction) fp++;
    else if (sameTruth) fn++;
  }
  const precision = tp + fp ? tp / (tp + fp) : 0;
  const recall = tp + fn ? tp / (tp + fn) : 0;
  return { precision, recall, f1: precision + recall ? 2 * precision * recall / (precision + recall) : 0 };
}
