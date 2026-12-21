// Record the baseline, then run the lock twice more against the same site. If
// either run fails, something on the page changes by itself and needs a mask.
// Refuses once the baseline is committed: from then on it is fixed.
import { spawnSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';

if (!existsSync('.gitignore')) writeFileSync('.gitignore', 'runs/\nhistory.tsv\nnode_modules/\ntest-results/\nplaywright-report/\n');

const tracked = spawnSync('git', ['ls-files', '--', 'baseline'], { encoding: 'utf8' }).stdout?.trim();
if (tracked) {
  console.error('The baseline is committed. It is recorded once, on the untouched site, and never again.\n' +
    'A failing lock means the change altered the design: fix the change or revert it.');
  process.exit(1);
}

const run = args => spawnSync('npx', ['playwright', 'test', ...args], { stdio: 'inherit' }).status === 0;

const UNSTABLE = 'Something on the page changes by itself. Open the *-diff.png files under test-results/ when there are any.\n' +
  'Then, in lock.config.json:\n' +
  '  - add the selector of the moving element to "mask" when it keeps its size (a clock, a video, a slider in a fixed box), or\n' +
  '  - set "freezeTimers": true when it changes size as it moves (a rotating quote, a ticker).\n' +
  'Then record again. Do not commit until this passes.';

console.log('Recording the baseline...');
if (!run(['--update-snapshots=all'])) {
  console.error('\nRecording failed. Read the lines above.\n' +
    '  - A check in design.lock.mjs that never got a stable screenshot: ' + UNSTABLE.replace(/\n/g, '\n    ') + '\n' +
    '  - A test in interactions.lock.mjs: it does not pass on the site as it is. Fix the test, not the site.');
  process.exit(1);
}
console.log('\nChecking that the untouched site matches itself, twice...');
if (!run(['--repeat-each=2'])) {
  console.error('\nThe site does not match its own baseline. ' + UNSTABLE);
  process.exit(1);
}
console.log('\nBaseline recorded and stable. Look at a few images in baseline/, then commit .lighthouse/.');
