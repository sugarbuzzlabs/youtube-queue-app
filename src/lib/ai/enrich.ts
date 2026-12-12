import { fetchTranscript } from './transcript';
import { summarizeVideo } from './summarize';
import { embedSummary } from './embeddings';
import { EMBEDDING_DIM } from './voyage-client';

export async function enrichVideo(video: {
  youtubeVideoId: string; title: string; channelName: string; description: string | null;
}, dependencies = { fetchTranscript, summarizeVideo, embedSummary }) {
  const transcript = await dependencies.fetchTranscript(video.youtubeVideoId, video);
  if (transcript.source === 'none') throw new Error('No transcript and no description available');
  const { summary, keyTopics } = await dependencies.summarizeVideo({
    title: video.title, channelName: video.channelName, content: transcript.text,
  });
  const embedding = await dependencies.embedSummary({ title: video.title, summary, keyTopics });
  if (embedding.length !== EMBEDDING_DIM || !embedding.every(Number.isFinite) || embedding.every((v) => v === 0)) {
    throw new Error('Invalid embedding returned by provider');
  }
  return { transcript: transcript.text, transcriptSource: transcript.source, summary, keyTopics, embedding };
}
