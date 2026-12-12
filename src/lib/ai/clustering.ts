import { clusterVideos, cosine, normalize, type CandidateVideo } from './cluster-core';
import { db } from '@/lib/db';
import { videos, videoClusters, videoClusterMembers } from '@/lib/db/schema';
import { isNotNull } from 'drizzle-orm';
import { generateClusterLabel } from './summarize';

const DEFAULT_SIMILARITY_THRESHOLD = 0.78;

/**
 * Threshold-based agglomerative clustering on cosine similarity.
 *
 * Good enough for <10k videos. Greedy: iterate through videos, place each
 * into the most similar existing cluster whose centroid has cosine similarity
 * above the threshold, otherwise spawn a new cluster.
 *
 * The centroid is the mean of member embeddings (re-normalized). This
 * produces decent clusters without a real clustering library.
 */
export async function recomputeClusters(opts: {
  threshold?: number;
  minClusterSize?: number;
} = {}): Promise<{ clusterCount: number; memberCount: number; singletons: number }> {
  const threshold = opts.threshold ?? DEFAULT_SIMILARITY_THRESHOLD;
  const minClusterSize = opts.minClusterSize ?? 2;

  // Load all videos that have been processed
  const rows = await db
    .select({
      id: videos.id,
      title: videos.title,
      keyTopics: videos.keyTopics,
      embedding: videos.embedding,
    })
    .from(videos)
    .where(isNotNull(videos.embedding));

  const candidates: CandidateVideo[] = rows
    .filter((r) => r.embedding && r.embedding.length > 0)
    .map((r) => ({
      id: r.id,
      title: r.title,
      keyTopics: r.keyTopics || [],
      embedding: normalize(r.embedding as number[]),
    }));

  if (candidates.length === 0) {
    return { clusterCount: 0, memberCount: 0, singletons: 0 };
  }

  const clusters = clusterVideos(candidates, threshold);

  const keptClusters = clusters.filter((c) => c.members.length >= minClusterSize);
  const singletons = clusters.length - keptClusters.length;

  // Wipe existing cluster records; this is a full recompute.
  await db.delete(videoClusterMembers);
  await db.delete(videoClusters);

  let memberCount = 0;

  for (const cluster of keptClusters) {
    // Ask Claude for a label
    let label = 'Untitled cluster';
    let description = '';
    try {
      const result = await generateClusterLabel({
        titles: cluster.members.map((m) => m.video.title),
        topics: cluster.members.flatMap((m) => m.video.keyTopics),
      });
      label = result.label || label;
      description = result.description;
    } catch (err) {
      console.error('[clustering] label generation failed:', err);
    }

    const [inserted] = await db
      .insert(videoClusters)
      .values({
        label,
        description,
        centroid: cluster.centroid,
        videoCount: cluster.members.length,
      })
      .returning({ id: videoClusters.id });

    // Recompute similarity of each member to the final centroid for display.
    for (const member of cluster.members) {
      const sim = cosine(member.video.embedding, cluster.centroid);
      await db.insert(videoClusterMembers).values({
        clusterId: inserted.id,
        videoId: member.video.id,
        similarity: sim,
      });
      memberCount++;
    }
  }

  return { clusterCount: keptClusters.length, memberCount, singletons };
}
