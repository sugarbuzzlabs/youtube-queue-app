export interface CandidateVideo {
  id: string;
  title: string;
  keyTopics: string[];
  embedding: number[];
}

/** Greedy best-centroid assignment, with one membership per input video. */
export function clusterVideos(candidates: CandidateVideo[], threshold = 0.78) {
  if (!Number.isFinite(threshold) || threshold < -1 || threshold > 1) throw new Error('Invalid threshold');
  const dimensions = candidates[0]?.embedding.length;
  for (const candidate of candidates) {
    if (!dimensions || candidate.embedding.length !== dimensions ||
        !candidate.embedding.every(Number.isFinite) || candidate.embedding.every((x) => x === 0)) {
      throw new Error('Invalid embedding');
    }
  }
  // Build clusters in memory
  interface InMemoryCluster {
    centroid: number[];
    members: Array<{ video: CandidateVideo; similarity: number }>;
  }
  const clusters: InMemoryCluster[] = [];

  for (const candidate of candidates) {
    const video = { ...candidate, embedding: normalize(candidate.embedding) };
    let best: { cluster: InMemoryCluster; similarity: number } | null = null;
    for (const cluster of clusters) {
      const sim = cosine(video.embedding, cluster.centroid);
      if (sim >= threshold && (!best || sim > best.similarity)) {
        best = { cluster, similarity: sim };
      }
    }
    if (best) {
      best.cluster.members.push({ video, similarity: best.similarity });
      best.cluster.centroid = recomputeCentroid(
        best.cluster.members.map((m) => m.video.embedding)
      );
    } else {
      clusters.push({
        centroid: video.embedding.slice(),
        members: [{ video, similarity: 1 }],
      });
    }
  }

  return clusters;
}

// ----- vector math helpers -----

export function normalize(v: number[]): number[] {
  let sum = 0;
  for (const x of v) sum += x * x;
  const norm = Math.sqrt(sum);
  if (norm === 0) return v.slice();
  return v.map((x) => x / norm);
}

export function cosine(a: number[], b: number[]): number {
  // Both vectors are assumed normalized, so cosine == dot product.
  let dot = 0;
  if (a.length !== b.length) throw new Error('Embedding dimensions differ');
  const len = a.length;
  for (let i = 0; i < len; i++) dot += a[i] * b[i];
  return dot;
}

function recomputeCentroid(vectors: number[][]): number[] {
  if (vectors.length === 0) return [];
  const dim = vectors[0].length;
  const sum = new Array(dim).fill(0);
  for (const v of vectors) {
    for (let i = 0; i < dim; i++) sum[i] += v[i];
  }
  for (let i = 0; i < dim; i++) sum[i] /= vectors.length;
  return normalize(sum);
}
