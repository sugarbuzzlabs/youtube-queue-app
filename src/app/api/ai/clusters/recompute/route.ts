import { requireAuth } from '@/lib/auth';
import { NextRequest } from 'next/server';
import { jsonError, jsonSuccess } from '@/lib/api-utils';
import { recomputeClusters } from '@/lib/ai/clustering';

export async function POST(request: NextRequest) {
  const denied = await requireAuth(request, { allowCron: true });
  if (denied) return denied;

  try {
    const result = await recomputeClusters();
    return jsonSuccess(result);
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Cluster recompute failed';
    return jsonError(msg, 500);
  }
}
