import test from 'node:test';
import assert from 'node:assert/strict';
import golden from '../evals/golden.json';
import { gradeSummary, pairwiseQuality } from '../evals/metrics';

test('rubric detects off-topic content, missing concepts, and forbidden claims', () => {
  const candidate = { ...golden[0].baseline, summary: 'guaranteed 100x speedup', key_topics: ['Bread baking', 'Fermentation', 'Proofing'] };
  const result = gradeSummary(golden[0], candidate);
  assert.equal(result.topicRecall, 0); assert.equal(result.rubric.conceptCoverage, 0);
  assert.equal(result.rubric.avoidsForbiddenClaims, false); assert.equal(result.rubric.conciseProse, false);
});

test('clustering metric penalizes merged topics and split related pairs', () => {
  const expected = ['a', 'a', 'b', 'b'];
  assert.equal(pairwiseQuality(expected, [0, 0, 1, 1]).f1, 1);
  assert.ok(pairwiseQuality(expected, [0, 0, 0, 0]).precision < 1);
  assert.equal(pairwiseQuality(expected, [0, 1, 2, 3]).recall, 0);
});
