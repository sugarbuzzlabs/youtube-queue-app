import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { clusterVideos } from '../src/lib/ai/cluster-core';
import { gradeSummary, pairwiseQuality, type Candidate, type GoldenCase } from './metrics';

async function main() {
  const golden: GoldenCase[] = JSON.parse(readFileSync(resolve('evals/golden.json'), 'utf8'));
  const args = process.argv.slice(2);
  const live = args.includes('--live');
  const fileIndex = args.indexOf('--candidates');
  if (live && fileIndex >= 0) throw new Error('Choose live generation or a candidates file');
  if (fileIndex >= 0 && !args[fileIndex + 1]) throw new Error('--candidates requires a JSON path');
  let candidates: Record<string, Candidate>;
  if (live) {
    if (!process.env.ANTHROPIC_API_KEY || !process.env.VOYAGE_API_KEY) throw new Error('Live eval requires both provider keys');
    const { summarizeVideo } = await import('../src/lib/ai/summarize');
    const { embedSummary } = await import('../src/lib/ai/embeddings');
    candidates = {};
    for (const example of golden) {
      const result = await summarizeVideo(example);
      candidates[example.id] = { summary: result.summary, key_topics: result.keyTopics,
        embedding: await embedSummary({ title: example.title, ...result }) };
    }
  } else if (fileIndex >= 0) {
    candidates = JSON.parse(readFileSync(resolve(args[fileIndex + 1]), 'utf8'));
  } else {
    candidates = Object.fromEntries(golden.map((example) => [example.id, example.baseline]));
  }
  if (Object.keys(candidates).length !== golden.length) throw new Error('Candidate IDs must exactly match the golden set');
  const grades = golden.map((example) => {
    if (!candidates[example.id]) throw new Error(`Missing candidate: ${example.id}`);
    return { id: example.id, ...gradeSummary(example, candidates[example.id]) };
  });
  const clusters = clusterVideos(golden.map((example) => ({ id: example.id, title: example.title,
    keyTopics: candidates[example.id].key_topics, embedding: candidates[example.id].embedding })));
  const assignments = new Map(clusters.flatMap((cluster, i) => cluster.members.map((member) => [member.video.id, i] as const)));
  const quality = pairwiseQuality(golden.map((e) => e.group), golden.map((e) => assignments.get(e.id)!));
  const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
  const aggregate = { topicPrecision: mean(grades.map((g) => g.topicPrecision)), topicRecall: mean(grades.map((g) => g.topicRecall)),
    conceptCoverage: mean(grades.map((g) => g.rubric.conceptCoverage)), clustering: quality };
  const passed = aggregate.topicPrecision >= 0.75 && aggregate.topicRecall >= 0.75 && aggregate.conceptCoverage >= 0.9 &&
    quality.f1 >= 0.9 && grades.every((g) => g.rubric.avoidsForbiddenClaims && g.rubric.conciseProse);
  console.log(JSON.stringify({ mode: live ? 'live-provider' : fileIndex >= 0 ? 'candidate-file' : 'offline-fixture-replay',
    cases: golden.length, aggregate, grades, passed }, null, 2));
  if (!passed) process.exitCode = 1;
}
main().catch((error) => { console.error(error instanceof Error ? error.message : 'Eval failed'); process.exitCode = 1; });
