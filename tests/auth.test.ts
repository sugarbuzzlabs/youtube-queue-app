import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { NextRequest } from 'next/server';
import { requireAuth } from '../src/lib/auth';
import { proxy } from '../src/proxy';

const original = { API_SECRET: process.env.API_SECRET, CRON_SECRET: process.env.CRON_SECRET };
afterEach(() => {
  for (const [key, value] of Object.entries(original)) {
    if (value === undefined) delete process.env[key]; else process.env[key] = value;
  }
});
const req = (authorization = '', method = 'GET', headers = {}) => new NextRequest('https://queue.example/api/sync', {
  method, headers: { authorization, ...headers },
});

test('missing or blank configuration fails closed, including cron-only deployments', async () => {
  for (const value of [undefined, '', '   ']) {
    delete process.env.CRON_SECRET;
    if (value === undefined) delete process.env.API_SECRET; else process.env.API_SECRET = value;
    assert.equal((await requireAuth(req()))?.status, 503);
  }
  process.env.CRON_SECRET = 'fixture-cron';
  assert.equal((await requireAuth(req('Bearer fixture-cron')))?.status, 503);
  assert.equal(await requireAuth(req('Bearer fixture-cron'), { allowCron: true }), null);
});

test('shared token, browser password, and scoped cron token are enforced', async () => {
  process.env.API_SECRET = 'fixture-api'; process.env.CRON_SECRET = 'fixture-cron';
  for (const invalid of ['', 'Bearer wrong', 'Bearer', 'Basic !!!', 'Basic ' + btoa('wrong:fixture-api')]) {
    assert.equal((await requireAuth(req(invalid)))?.status, 401);
  }
  assert.equal(await requireAuth(req('Bearer fixture-api')), null);
  assert.equal(await requireAuth(req('Basic ' + btoa('queue:fixture-api'))), null);
  assert.equal((await requireAuth(req('Bearer fixture-cron')))?.status, 401);
  assert.equal(await requireAuth(req('Bearer fixture-cron'), { allowCron: true }), null);
});

test('cached browser credentials cannot authorize cross-origin writes', async () => {
  process.env.API_SECRET = 'fixture-api';
  const auth = 'Basic ' + btoa('queue:fixture-api');
  assert.equal((await requireAuth(req(auth, 'POST', { origin: 'https://evil.example' })))?.status, 403);
  assert.equal((await requireAuth(req(auth, 'POST', { 'sec-fetch-site': 'cross-site' })))?.status, 403);
  assert.equal(await requireAuth(req(auth, 'POST', { origin: 'https://queue.example' })), null);
});

test('proxy challenges browser pages and permits authenticated navigation', async () => {
  process.env.API_SECRET = 'fixture-api';
  const denied = await proxy(new NextRequest('https://queue.example/'));
  assert.equal(denied.status, 401);
  assert.match(denied.headers.get('www-authenticate')!, /Basic/);
  const allowed = await proxy(new NextRequest('https://queue.example/', {
    headers: { authorization: 'Basic ' + btoa('queue:fixture-api') },
  }));
  assert.equal(allowed.status, 200);
});

function routes(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? routes(join(directory, entry.name)) :
    entry.name === 'route.ts' ? [join(directory, entry.name)] : []);
}

test('every exported API handler denies before parsing bodies or accessing services', async (t) => {
  let count = 0;
  for (const file of routes(resolve('src/app/api'))) {
    const mod = await import(pathToFileURL(file).href);
    for (const method of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']) {
      if (typeof mod[method] !== 'function') continue;
      count++;
      await t.test(`${file.split('/api/')[1]} ${method}`, async () => {
        delete process.env.API_SECRET; delete process.env.CRON_SECRET;
        assert.equal((await mod[method](req('', method), { params: Promise.resolve({ id: 'fixture' }) })).status, 503);
        process.env.API_SECRET = 'fixture-api'; process.env.CRON_SECRET = 'fixture-cron';
        for (const authorization of ['', 'Bearer wrong']) {
          // Invalid/missing JSON deliberately proves authentication happens first.
          assert.equal((await mod[method](req(authorization, method), { params: Promise.resolve({ id: 'fixture' }) })).status, 401);
        }
      });
    }
  }
  assert.ok(count >= 22, 'expected all current route handlers');
});

test('authorized requests reach request validation on ordinary and maintenance routes', async () => {
  process.env.API_SECRET = 'fixture-api'; process.env.CRON_SECRET = 'fixture-cron';
  const { POST: createTag } = await import('../src/app/api/tags/route');
  const { POST: batch } = await import('../src/app/api/ai/videos/process-batch/route');
  const request = (body: unknown, authorization: string) => new NextRequest('https://queue.example/api/test', {
    method: 'POST', headers: { authorization, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  assert.equal((await createTag(request({ name: '' }, 'Bearer fixture-api'))).status, 400);
  assert.equal((await batch(request({ limit: -1 }, 'Bearer fixture-cron'))).status, 400);
  assert.equal((await createTag(request({ name: '' }, 'Bearer fixture-cron'))).status, 401);
});


test('dynamic AI route awaits Next.js 16 params after authenticating', async () => {
  process.env.API_SECRET = 'fixture-api';
  const savedAnthropic = process.env.ANTHROPIC_API_KEY;
  const savedVoyage = process.env.VOYAGE_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;
  delete process.env.VOYAGE_API_KEY;
  try {
    const { POST } = await import('../src/app/api/ai/videos/[id]/process/route');
    const response = await POST(req('Bearer fixture-api', 'POST'), {
      params: Promise.resolve({ id: 'async-route-fixture' }),
    });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      status: 'skipped', videoId: 'async-route-fixture', reason: 'AI API keys not configured',
    });
  } finally {
    if (savedAnthropic === undefined) delete process.env.ANTHROPIC_API_KEY; else process.env.ANTHROPIC_API_KEY = savedAnthropic;
    if (savedVoyage === undefined) delete process.env.VOYAGE_API_KEY; else process.env.VOYAGE_API_KEY = savedVoyage;
  }
});
