// Local check: everything that must be green before a push (there is no hosted CI, ADR 0012).
// `npm run check` runs lint, types, tests and the panel build; `npm run check -- --no-tests` skips the tests.
import { spawnSync } from 'node:child_process';

const skipTests = process.argv.includes('--no-tests');
const steps = [
  ['lint', 'npx', ['eslint', 'packages/contracts/src', 'api/src', 'api/seed', 'api/scripts', 'api/test', 'web/src', 'mobile/src', 'mobile/app']],
  ['types: contracts', 'npm', ['run', 'typecheck', '-w', '@faro/contracts']],
  ['types: api', 'npm', ['run', 'typecheck', '-w', 'api']],
  ['types: web', 'npm', ['run', 'typecheck', '-w', 'web']],
  ['types: mobile', 'npm', ['run', 'typecheck', '-w', 'mobile']],
  ...(skipTests ? [] : [
    ['tests: api', 'npm', ['run', 'test', '-w', 'api']],
    ['tests: web', 'npm', ['run', 'test', '-w', 'web']],
    ['tests: mobile', 'npm', ['run', 'test', '-w', 'mobile']],
  ]),
  ['build: web', 'npm', ['run', 'build', '-w', 'web']],
];

const results = [];
for (const [name, cmd, args] of steps) {
  const start = Date.now();
  console.log(`\n== ${name}`);
  const r = spawnSync(cmd, args, { stdio: 'inherit', shell: process.platform === 'win32' });
  results.push([name, r.status === 0, ((Date.now() - start) / 1000).toFixed(1)]);
  if (r.status !== 0) break;
}
console.log('\n== summary');
for (const [name, ok, secs] of results) console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} (${secs} s)`);
const failed = results.some(([, ok]) => !ok) || results.length < steps.length;
process.exit(failed ? 1 : 0);
