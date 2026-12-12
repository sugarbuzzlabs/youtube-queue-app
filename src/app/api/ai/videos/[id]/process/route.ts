import { requireAuth } from '@/lib/auth';
import { NextRequest } from 'next/server';
import { jsonError, jsonSuccess } from '@/lib/api-utils';
import { processVideoAi } from '@/lib/ai/pipeline';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const denied = await requireAuth(request);
  if (denied) return denied;
  const { id } = await params;
  const force = request.nextUrl.searchParams.get('force') === 'true';
  const result = await processVideoAi(id, { force });

  if (result.status === 'error') {
    return jsonError(result.error, 500);
  }
  return jsonSuccess(result);
}
