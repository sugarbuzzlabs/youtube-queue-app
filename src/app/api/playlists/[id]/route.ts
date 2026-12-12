import { requireAuth } from '@/lib/auth';
import { NextRequest } from 'next/server';
import { db } from '@/lib/db';
import { playlists } from '@/lib/db/schema';
import { eq } from 'drizzle-orm';
import { jsonError, jsonSuccess } from '@/lib/api-utils';

export async function DELETE(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  const denied = await requireAuth(request);
  if (denied) return denied;
  const playlist = await db.query.playlists.findFirst({
    where: eq(playlists.id, params.id),
  });

  if (!playlist) {
    return jsonError('Playlist not found', 404);
  }

  await db.delete(playlists).where(eq(playlists.id, params.id));

  return jsonSuccess({ deleted: true });
}
