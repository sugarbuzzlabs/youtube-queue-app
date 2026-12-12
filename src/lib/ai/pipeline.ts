import { enrichVideo } from './enrich';
import { db } from '@/lib/db';
import { videos } from '@/lib/db/schema';
import { eq } from 'drizzle-orm';
import { isAnthropicConfigured } from './anthropic-client';
import { isVoyageConfigured } from './voyage-client';

export type AiProcessOutcome =
  | { status: 'ok'; videoId: string }
  | { status: 'skipped'; videoId: string; reason: string }
  | { status: 'error'; videoId: string; error: string };

/**
 * Process a single video through the full AI pipeline:
 *   transcript -> summary -> embedding -> DB update
 *
 * Idempotent: videos that already have `aiProcessedAt` are skipped unless
 * `force` is true.
 *
 * If Anthropic or Voyage API keys are missing, this function is a no-op
 * and returns `skipped` so callers (like sync.ts) don't fail.
 */
export async function processVideoAi(
  videoId: string,
  options: { force?: boolean } = {}
): Promise<AiProcessOutcome> {
  if (!isAnthropicConfigured() || !isVoyageConfigured()) {
    return {
      status: 'skipped',
      videoId,
      reason: 'AI API keys not configured',
    };
  }

  const video = await db.query.videos.findFirst({
    where: eq(videos.id, videoId),
  });

  if (!video) {
    return { status: 'error', videoId, error: 'Video not found' };
  }

  if (video.unavailable) {
    return { status: 'skipped', videoId, reason: 'Video is unavailable' };
  }

  if (video.aiProcessedAt && !options.force) {
    return { status: 'skipped', videoId, reason: 'Already processed' };
  }

  try {
    const enriched = await enrichVideo(video);

    // Persist everything in one update.
    await db
      .update(videos)
      .set({
        ...enriched,
        aiProcessedAt: new Date(),
        aiError: null,
        updatedAt: new Date(),
      })
      .where(eq(videos.id, videoId));

    return { status: 'ok', videoId };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    await db
      .update(videos)
      .set({ aiError: message, ...(message === 'No transcript and no description available' ? { transcriptSource: 'none' as const } : {}), updatedAt: new Date() })
      .where(eq(videos.id, videoId));
    return { status: 'error', videoId, error: message };
  }
}

/**
 * Process many videos sequentially with a small concurrency limit,
 * swallowing per-video errors so one bad video doesn't abort the batch.
 */
export async function processVideosBatch(
  videoIds: string[],
  options: { concurrency?: number; force?: boolean } = {}
): Promise<AiProcessOutcome[]> {
  const concurrency = options.concurrency ?? 2;
  if (!Number.isInteger(concurrency) || concurrency < 1) throw new Error('Concurrency must be a positive integer');
  const results: AiProcessOutcome[] = [];

  for (let i = 0; i < videoIds.length; i += concurrency) {
    const slice = videoIds.slice(i, i + concurrency);
    const sliceResults = await Promise.all(
      slice.map((id) => processVideoAi(id, { force: options.force }))
    );
    results.push(...sliceResults);
  }

  return results;
}
