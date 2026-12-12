import { requireAuth } from '@/lib/auth';
import { NextRequest } from 'next/server';
import { db } from '@/lib/db';
import { tags } from '@/lib/db/schema';
import { eq } from 'drizzle-orm';
import { updateTagSchema } from '@/lib/validators';
import { parseBody, jsonError, jsonSuccess } from '@/lib/api-utils';

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const denied = await requireAuth(request);
  if (denied) return denied;
  const { id } = await params;
  const body = await request.json();
  const parsed = parseBody(updateTagSchema, body);

  if ('error' in parsed) return jsonError(parsed.error);

  const existing = await db.query.tags.findFirst({
    where: eq(tags.id, id),
  });
  if (!existing) return jsonError('Tag not found', 404);

  const updateData: Record<string, unknown> = {};
  if (parsed.data.name) updateData.name = parsed.data.name;
  if (parsed.data.color) updateData.color = parsed.data.color;

  await db.update(tags).set(updateData).where(eq(tags.id, id));

  const updated = await db.query.tags.findFirst({
    where: eq(tags.id, id),
  });

  return jsonSuccess(updated);
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const denied = await requireAuth(request);
  if (denied) return denied;
  const { id } = await params;
  const existing = await db.query.tags.findFirst({
    where: eq(tags.id, id),
  });
  if (!existing) return jsonError('Tag not found', 404);

  await db.delete(tags).where(eq(tags.id, id));

  return jsonSuccess({ deleted: true });
}
