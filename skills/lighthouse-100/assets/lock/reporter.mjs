// A short report: one line per failed check, with the number that matters and
// the image to open. Playwright's own output prints forty lines per failure.
import { relative } from 'node:path';

const strip = s => String(s ?? '').replace(/\u001b\[[0-9;]*m/g, '');

export default class LockReporter {
  constructor() { this.passed = 0; this.failed = []; }

  onTestEnd(test, result) {
    const title = test.titlePath().slice(2).join(' ');
    if (result.status === 'passed') { this.passed++; return; }
    if (result.status === 'skipped') return;
    const lines = [];
    for (const error of result.errors) {
      const text = strip(error.message);
      const head = text.split('\n')[0].replace(/^Error:\s*/, '');
      const pixels = text.match(/([\d,]+) pixels \(ratio/);
      const size = text.match(/Expected an image [^.]+\./);
      const timeout = /Timeout \d+ms exceeded/.test(text) && /stable screenshot|screenshot/.test(text);
      let detail = '';
      if (size) detail = size[0];
      else if (pixels) detail = `${pixels[1]} pixels changed.`;
      else if (timeout) detail = 'The page never held still long enough for a screenshot: something on it keeps changing.';
      else detail = text.split('\n').slice(1, 4).map(l => l.trim()).filter(Boolean).join(' ').slice(0, 300);
      lines.push(`  ${head}\n      ${detail}`);
    }
    const diffs = result.attachments.filter(a => a.path && /-diff\.png$/.test(a.path)).map(a => relative(process.cwd(), a.path));
    this.failed.push(`FAIL ${title}\n${lines.join('\n')}${diffs.length ? `\n  open: ${diffs.join(', ')}` : ''}`);
  }

  onEnd() {
    for (const f of this.failed) console.log(`${f}\n`);
    console.log(`${this.passed} passed, ${this.failed.length} failed`);
    if (this.failed.length) console.log('The -diff.png files show the changed pixels in red. test-results/ is emptied by the next run.');
  }

  printsToStdio() { return true; }
}
