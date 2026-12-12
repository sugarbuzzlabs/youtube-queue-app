import test from 'node:test';
import assert from 'node:assert/strict';
import { enrichVideo } from '../src/lib/ai/enrich';
import { parseSummary } from '../src/lib/ai/summary-schema';
import { clusterVideos, cosine, normalize } from '../src/lib/ai/cluster-core';
import { processVideosBatch } from '../src/lib/ai/pipeline';
import { parseDuration, mapToVideoInsert } from '../src/lib/youtube/youtube-mapper';
import type { YouTubePlaylistItem } from '../src/lib/youtube/youtube-types';

const video = { youtubeVideoId: 'synthetic', title: 'Indexes', channelName: 'Fixture', description: 'Index tutorial' };
test('enrichment carries fallback text through summary and embedding stages', async () => {
  const calls: string[] = [];
  const result = await enrichVideo(video, {
    fetchTranscript: async () => ({ text: 'Synthetic description', source: 'description_fallback' }),
    summarizeVideo: async (input) => {
      calls.push('summary'); assert.equal(input.content, 'Synthetic description');
      return { summary: 'Index tradeoffs', keyTopics: ['Indexes', 'SQL', 'PostgreSQL'] };
    },
    embedSummary: async (input) => {
      calls.push('embedding'); assert.equal(input.summary, 'Index tradeoffs'); assert.equal(input.title, video.title);
      return Array.from({ length: 512 }, (_, i) => i === 0 ? 1 : 0);
    },
  });
  assert.deepEqual(calls, ['summary', 'embedding']);
  assert.equal(result.transcriptSource, 'description_fallback');
  assert.equal(result.embedding.length, 512);
});

test('missing content stops before paid services; provider errors propagate', async () => {
  const fail = async (): Promise<never> => { throw new Error('provider failed'); };
  await assert.rejects(enrichVideo(video, {
    fetchTranscript: async () => ({ text: '', source: 'none' }), summarizeVideo: fail, embedSummary: fail,
  }), /No transcript/);
  await assert.rejects(enrichVideo(video, {
    fetchTranscript: async () => ({ text: 'content', source: 'youtube' }), summarizeVideo: fail, embedSummary: fail,
  }), /provider failed/);
});

test('malformed embeddings are rejected before persistence', async () => {
  for (const embedding of [[], [1, 2], Array(512).fill(0), Array(512).fill(NaN)]) {
    await assert.rejects(enrichVideo(video, {
      fetchTranscript: async () => ({ text: 'content', source: 'youtube' }),
      summarizeVideo: async () => ({ summary: 'valid', keyTopics: ['a', 'b', 'c'] }),
      embedSummary: async () => embedding,
    }), /Invalid embedding/);
  }
});

test('tool output validates summary and topic structure', () => {
  assert.deepEqual(parseSummary({ summary: ' text ', key_topics: [' SQL ', 'Indexes', 'Postgres'] }), {
    summary: 'text', keyTopics: ['SQL', 'Indexes', 'Postgres'],
  });
  for (const input of [null, { summary: ' ', key_topics: ['a', 'b', 'c'] },
    { summary: 'text', key_topics: [4, 'b', 'c'] }, { summary: 'text', key_topics: ['SQL', 'sql', 'b'] }]) {
    assert.throws(() => parseSummary(input));
  }
});

test('greedy clustering groups related vectors and keeps unrelated singletons', () => {
  const candidates = [[1, 0], [0.99, 0.05], [0, 1]].map((embedding, i) => ({ id: String(i), title: '', keyTopics: [], embedding }));
  const clusters = clusterVideos(candidates);
  assert.deepEqual(clusters.map((c) => c.members.map((m) => m.video.id)), [['0', '1'], ['2']]);
  assert.ok(Math.abs(cosine(normalize([3, 4]), normalize([3, 4])) - 1) < 1e-10);
  assert.deepEqual(clusterVideos([]), []);
  assert.throws(() => clusterVideos([{ ...candidates[0], embedding: [0, 0] }]), /Invalid embedding/);
  assert.throws(() => clusterVideos([candidates[0], { ...candidates[1], embedding: [1] }]), /Invalid embedding/);
});

test('invalid batch concurrency cannot loop forever', async () => {
  for (const concurrency of [0, -1, 1.5, NaN]) await assert.rejects(processVideosBatch([], { concurrency }), /positive integer/);
});

test('YouTube mapping handles missing details and prefers the best thumbnail', () => {
  assert.equal(parseDuration('PT1H2M3S'), 3723);
  const item = { snippet: { resourceId: { videoId: 'fixture' }, title: 'Title', channelTitle: 'Channel', channelId: 'channel',
    thumbnails: { high: { url: 'https://example.com/high' }, default: { url: 'https://example.com/low' } },
    publishedAt: '2026-01-01T00:00:00Z', description: 'Description', position: 0 } } as YouTubePlaylistItem;
  const mapped = mapToVideoInsert(item);
  assert.equal(mapped.durationSeconds, 0); assert.equal(mapped.description, 'Description');
  assert.equal(mapped.thumbnailUrl, 'https://example.com/high');
});
