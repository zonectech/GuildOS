import path from 'node:path';
import { spawn } from 'node:child_process';
import { TEST_API_PORT, TEST_BACKEND_DIR, TEST_WEB_PORT } from './test-env';
import { assertPortAvailable } from './test-port';

async function main() {
  await assertPortAvailable(TEST_WEB_PORT, 'Test website');
  const site = path.resolve(TEST_BACKEND_DIR, '../web2');
  const next = require.resolve('next/dist/bin/next', { paths: [site] });
  console.log(`[test] Website: http://localhost:${TEST_WEB_PORT} → isolated API http://localhost:${TEST_API_PORT}`);
  const child = spawn(process.execPath, [next, 'dev', '-p', String(TEST_WEB_PORT)], {
    cwd: site, stdio: 'inherit',
    env: { ...process.env, NEXT_PUBLIC_API_URL: `http://localhost:${TEST_API_PORT}`, NEXT_DIST_DIR: '.next-test', NEXT_PUBLIC_NOINDEX: '1' },
  });
  child.once('error', error => { console.error('[test]', error.message); process.exitCode = 1; });
  child.once('exit', code => { process.exitCode = code ?? 1; });
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => child.kill(signal));
}
void main().catch(error => { console.error('[test]', error.message); process.exitCode = 1; });
