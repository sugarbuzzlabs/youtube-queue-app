import { requireAuth } from '@/lib/auth';
import { NextRequest } from 'next/server';
import { syncAllPlaylists } from '@/lib/sync';
import { jsonSuccess, jsonError } from '@/lib/api-utils';

export async function POST(request: NextRequest) {
  const denied = await requireAuth(request, { allowCron: true });
  if (denied) return denied;

  try {
    const results = await syncAllPlaylists();
    return jsonSuccess({ results });
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Sync failed';
    return jsonError(msg, 500);
  }
}
