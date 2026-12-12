import test from 'node:test';
import assert from 'node:assert/strict';
import { summarizeVideo, generateClusterLabel } from '../src/lib/ai/summarize';

test('patched SDK preserves structured summary and cluster-label requests', async (t) => {
  const saved = process.env.ANTHROPIC_API_KEY;
  process.env.ANTHROPIC_API_KEY = 'synthetic-test-key';
  t.after(() => {
    if (saved === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = saved;
  });
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    assert.equal(new URL(request.url).pathname, '/v1/messages');
    const body = await request.json();
    const name = body.tool_choice.name;
    assert.equal(body.tool_choice.type, 'tool');
    assert.equal(body.tools[0].name, name);
    assert.equal(body.messages[0].role, 'user');
    calls.push(name);
    const toolInput = name === 'record_video_summary'
      ? { summary: ' Indexes speed up selective queries but add write cost. ', key_topics: ['PostgreSQL', 'Indexes', 'Query plans'] }
      : { label: ' Database Index Tradeoffs ', description: ' Indexing costs and query plans. ' };
    return new Response(JSON.stringify({
      id: 'msg_synthetic', type: 'message', role: 'assistant', model: body.model,
      content: [{ type: 'tool_use', id: 'tool_synthetic', name, input: toolInput }],
      stop_reason: 'tool_use', stop_sequence: null, usage: { input_tokens: 10, output_tokens: 10 },
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  });
  const summary = await summarizeVideo({ title: 'Synthetic index lesson', channelName: 'Test', content: 'Indexes trade query speed for write work.' });
  assert.deepEqual(summary, {
    summary: 'Indexes speed up selective queries but add write cost.',
    keyTopics: ['PostgreSQL', 'Indexes', 'Query plans'],
  });
  assert.deepEqual(await generateClusterLabel({ titles: ['Synthetic index lesson'], topics: summary.keyTopics }), {
    label: 'Database Index Tradeoffs', description: 'Indexing costs and query plans.',
  });
  assert.deepEqual(calls, ['record_video_summary', 'record_cluster_label']);
});
