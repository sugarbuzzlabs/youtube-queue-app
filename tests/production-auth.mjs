import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';

// Exercise the built app over real HTTP. Fixtures never use database/provider credentials.
async function freePort() {
  const server = createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

for (const configured of [false, true]) {
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const env = { ...process.env, NODE_ENV: 'production', NEXT_TELEMETRY_DISABLED: '1' };
  for (const name of ['API_SECRET', 'CRON_SECRET', 'ANTHROPIC_API_KEY', 'VOYAGE_API_KEY', 'DATABASE_URL']) delete env[name];
  if (configured) { env.API_SECRET = 'production-test-api'; env.CRON_SECRET = 'production-test-cron'; }
  const child = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '--hostname', '127.0.0.1', '--port', String(port)], {
    env, stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', (chunk) => { output += chunk; });
  child.stderr.on('data', (chunk) => { output += chunk; });
  try {
    let ready = false;
    for (let attempt = 0; attempt < 100; attempt++) {
      if (child.exitCode !== null) throw new Error(`Server exited: ${output}`);
      try { await fetch(base, { signal: AbortSignal.timeout(1000) }); ready = true; break; }
      catch { await delay(100); }
    }
    assert.ok(ready, `Server did not become ready: ${output}`);
    let checks = 0;
    async function check(path, expected, { method = 'GET', auth, body, headers = {} } = {}) {
      const response = await fetch(base + path, {
        method, headers: { ...(auth ? { authorization: auth } : {}), ...headers },
        body, signal: AbortSignal.timeout(10000),
      });
      assert.equal(response.status, expected, `${method} ${path}`);
      checks++;
      return response;
    }
    for (const path of ['/', '/api/videos', '/api/ai/clusters/fixture']) await check(path, configured ? 401 : 503);
    for (const path of ['/api/sync', '/api/ai/videos/process-batch']) await check(path, configured ? 401 : 503, { method: 'POST' });
    if (configured) {
      const basic = 'Basic ' + Buffer.from('queue:production-test-api').toString('base64');
      const page = await check('/', 200, { auth: basic });
      assert.match(await page.text(), /ClipWeave/);
      await check('/api/tags', 400, { method: 'POST', auth: basic, body: JSON.stringify({ name: '' }), headers: { 'Content-Type': 'application/json' } });
      await check('/api/tags', 403, { method: 'POST', auth: basic, body: '{}', headers: { origin: 'https://different.example' } });
      await check('/api/videos', 401, { auth: 'Bearer production-test-cron' });
      await check('/api/ai/videos/process-batch', 400, { method: 'POST', auth: 'Bearer production-test-cron', body: '{"limit":-1}' });
      const result = await check('/api/ai/videos/async-route-fixture/process', 200, { method: 'POST', auth: 'Bearer production-test-api' });
      assert.deepEqual(await result.json(), { status: 'skipped', videoId: 'async-route-fixture', reason: 'AI API keys not configured' });
    }
    console.log(`Production HTTP checks passed (${configured ? 'configured' : 'unconfigured'}): ${checks}`);
  } finally {
    if (child.exitCode === null) { child.kill('SIGTERM'); await once(child, 'exit'); }
  }
}
