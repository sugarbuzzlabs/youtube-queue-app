import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { runInNewContext } from 'node:vm';

const require = createRequire(import.meta.url);

test('legacy Drizzle loader transforms TypeScript with the patched esbuild', async () => {
  const drizzleRequire = createRequire(require.resolve('drizzle-kit'));
  const loaderRequire = createRequire(drizzleRequire.resolve('@esbuild-kit/esm-loader'));
  const core = loaderRequire('@esbuild-kit/core-utils') as {
    transformSync: (code: string, path: string) => { code: string };
    transform: (code: string, path: string) => Promise<{ code: string }>;
  };
  const sync = core.transformSync('const answer: number = 42; module.exports = answer;', '/fixture/security.cts');
  const fixtureModule = { exports: {} };
  runInNewContext(sync.code, { module: fixtureModule, exports: fixtureModule.exports }, { timeout: 1000 });
  assert.equal(fixtureModule.exports, 42);

  const asyncResult = await core.transform('const answer: number = 42; export default answer;', '/fixture/security.mts');
  const loaded = await import(`data:text/javascript;base64,${Buffer.from(asyncResult.code).toString('base64')}`);
  assert.equal(loaded.default, 42);
});

test('Drizzle generates SQL from the actual schema without a database', () => {
  const directory = mkdtempSync(join(tmpdir(), 'queue-drizzle-security-'));
  try {
    const config = join(directory, 'drizzle.config.ts');
    const output = join(directory, 'generated');
    // Deliberately omit credentials. Generate reads schema files, not a database.
    writeFileSync(config, `export default ${JSON.stringify({
      schema: resolve('src/lib/db/schema.ts'), out: output, dialect: 'postgresql',
    })};\n`);
    const env = { ...process.env };
    delete env.DATABASE_URL;
    execFileSync(process.execPath, [resolve('node_modules/drizzle-kit/bin.cjs'), 'generate', `--config=${config}`], {
      env, cwd: process.cwd(), timeout: 30000, stdio: 'pipe',
    });
    const sqlFiles = readdirSync(output).filter((name) => name.endsWith('.sql'));
    assert.ok(sqlFiles.length > 0, 'Expected a generated migration');
    const sql = sqlFiles.map((name) => readFileSync(join(output, name), 'utf8')).join('\n');
    assert.match(sql, /CREATE TABLE "videos"/);
    assert.match(sql, /CREATE TABLE "video_clusters"/);
    assert.match(sql, /vector\(512\)/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
