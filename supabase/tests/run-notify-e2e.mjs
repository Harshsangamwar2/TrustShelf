// Generates a throwaway self-signed cert, then runs notify.e2e.ts under Deno (installed as a devDependency).
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
const dir = mkdtempSync(path.join(tmpdir(), 'ts-e2e-'));
const key = path.join(dir, 'key.pem'), cert = path.join(dir, 'cert.pem');
execFileSync('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-keyout', key, '-out', cert, '-days', '1', '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost,IP:127.0.0.1'], { stdio: 'ignore' });
const caBundle = process.env.DENO_CERT; // keep corporate/proxy CA working for the npm download, if any
let status = 0;
for (const file of ['notify.e2e.ts', 'notify.lazy.e2e.ts']) {
  const r = spawnSync(path.resolve('node_modules/.bin/deno'), ['run', '-A', '--node-modules-dir=auto', '--cert', cert, file], {
    stdio: 'inherit', env: { ...process.env, TEST_CERT: cert, TEST_KEY: key, DENO_CERT: cert, NODE_EXTRA_CA_CERTS: cert },
  });
  if (r.status !== 0) status = r.status ?? 1;
}
process.exit(status);
