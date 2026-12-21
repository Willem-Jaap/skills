#!/usr/bin/env node
// Measure Lighthouse performance the same way every time, and say where the
// missing points are. Node standard library only; Lighthouse itself runs
// through npx at a version pinned on first use.
//
//   node lh.mjs <url> [url...] [--runs 3] [--only mobile|desktop] [--full]
//               [--baseline] [--label name] [--dir .lighthouse]
//   node lh.mjs --audit <audit-id> [--page /path] [--only mobile|desktop]
//   node lh.mjs --psi <deployed-url> [url...]

import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const HELP = `Usage:
  node lh.mjs <url> [url...] [options]     measure
  node lh.mjs --audit <id> [--page /path]  print one audit's details from the last measurement
  node lh.mjs --psi <url> [url...]         ask PageSpeed Insights about a deployed URL

Options:
  --runs N       runs per page and form factor (default 3)
  --only FF      mobile or desktop (default both)
  --full         every category, not just performance
  --baseline     save this measurement as the baseline (implies --full, never overwrites)
  --label NAME   keep the reports under runs/NAME (default "latest", overwritten each time)
  --dir DIR      working directory for reports (default .lighthouse)

Environment: CHROME_PATH picks the Chrome binary, PSI_API_KEY lifts the PageSpeed quota.`;

// ---------- arguments ----------

const argv = process.argv.slice(2);
const opts = { runs: 3, only: null, full: false, baseline: false, label: 'latest', dir: '.lighthouse', audit: null, page: null, psi: false };
const urls = [];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  const next = () => {
    if (i + 1 >= argv.length) fail(`${a} needs a value`);
    return argv[++i];
  };
  if (a === '-h' || a === '--help') { console.log(HELP); process.exit(0); }
  else if (a === '--runs') opts.runs = Number(next());
  else if (a === '--only') opts.only = next();
  else if (a === '--full') opts.full = true;
  else if (a === '--baseline') opts.baseline = true;
  else if (a === '--label') opts.label = next();
  else if (a === '--dir') opts.dir = next();
  else if (a === '--audit') opts.audit = next();
  else if (a === '--page') opts.page = next();
  else if (a === '--psi') opts.psi = true;
  else if (a.startsWith('--')) fail(`unknown option ${a}\n\n${HELP}`);
  else urls.push(a);
}
if (opts.only && !['mobile', 'desktop'].includes(opts.only)) fail('--only takes mobile or desktop');
if (!Number.isInteger(opts.runs) || opts.runs < 1) fail('--runs takes a whole number, 1 or more');
if (opts.baseline) { opts.full = true; opts.label = 'baseline'; }
if (!/^[\w.-]+$/.test(opts.label)) fail('--label takes letters, digits, dots and dashes');

const FORM_FACTORS = opts.only ? [opts.only] : ['mobile', 'desktop'];
const BASELINE_FILE = join(opts.dir, 'baseline.json');
const VERSION_FILE = join(opts.dir, 'lighthouse-version');

function fail(msg) { console.error(msg); process.exit(2); }

// ---------- scoring, copied from Lighthouse so targets are exact ----------

function erf(x) {
  const sign = Math.sign(x);
  x = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * x);
  const y = t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))));
  return sign * (1 - y * Math.exp(-x * x));
}

function metricScore({ p10, median }, value) {
  if (value <= 0) return 1;
  const standardizedX = (Math.log(value / median) * 0.9061938024368232) / -Math.log(p10 / median);
  let p = (1 - erf(standardizedX)) / 2;
  if (value <= p10) p = Math.max(0.9, Math.min(1, p));
  else if (value <= median) p = Math.max(0.5, Math.min(0.8999999999999999, p));
  else p = Math.max(0, Math.min(0.49999999999999994, p));
  if (p > 0.9) p += 0.05 * (p - 0.9);
  return Math.floor(p * 100) / 100;
}

// The largest value that still scores 1.00 on this metric.
function fullMarksAt(scoring) {
  let lo = 0, hi = scoring.p10;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (metricScore(scoring, mid) >= 1) lo = mid; else hi = mid;
  }
  return lo;
}

// ---------- formatting ----------

const fmtMs = v => (v >= 1000 ? `${(v / 1000).toFixed(v >= 10000 ? 1 : 2)} s` : `${Math.round(v)} ms`);
const fmtValue = (acronym, v) => (acronym === 'CLS' ? v.toFixed(3) : fmtMs(v));
const fmtKb = bytes => `${Math.round(bytes / 1024).toLocaleString('en-US')} KiB`;
const pad = (s, n) => String(s).padEnd(n);
const padL = (s, n) => String(s).padStart(n);
const slug = path => (path === '/' ? 'home' : path.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || 'home');
const pageKey = url => { const u = new URL(url); return u.pathname + u.search; };
const hostOf = url => { try { return new URL(url).host; } catch { return null; } };

function median(sorted) { return sorted[Math.floor((sorted.length - 1) / 2)]; }

// ---------- reading a report ----------

function summarize(lhr) {
  const perf = lhr.categories.performance;
  const metrics = perf.auditRefs
    .filter(r => r.weight > 0)
    .map(r => {
      const a = lhr.audits[r.id];
      return {
        id: r.id, acronym: r.acronym, weight: r.weight, value: a.numericValue, score: a.score,
        lost: r.weight * (1 - (a.score ?? 0)),
        target: a.scoringOptions ? fullMarksAt(a.scoringOptions) : null,
      };
    });
  const requests = lhr.audits['network-requests']?.details?.items ?? [];
  const pageHost = hostOf(lhr.finalDisplayedUrl ?? lhr.requestedUrl);
  const hosts = [...new Set(requests.map(r => hostOf(r.url)).filter(h => h && h !== pageHost))].sort();
  return {
    score: perf.score == null ? null : Math.round(perf.score * 100),
    metrics,
    categories: Object.fromEntries(Object.values(lhr.categories).map(c => [c.id, c.score == null ? null : Math.round(c.score * 100)])),
    hosts,
    requestCount: requests.length,
    transferBytes: requests.reduce((n, r) => n + (r.transferSize || 0), 0),
    domElements: domSize(lhr),
    benchmarkIndex: lhr.environment?.benchmarkIndex ?? null,
  };
}

function domSize(lhr) {
  const a = lhr.audits['dom-size-insight'] ?? lhr.audits['dom-size'];
  const stat = a?.details?.items?.find?.(i => /total/i.test(i.statistic ?? ''));
  const v = stat?.value?.value ?? stat?.value ?? a?.numericValue;
  return typeof v === 'number' ? v : null;
}

// Audits that have something to fix, most useful first.
function fixes(lhr, metrics) {
  const worst = [...metrics].sort((a, b) => b.lost - a.lost)[0];
  const rows = [];
  for (const ref of lhr.categories.performance.auditRefs) {
    if (ref.group === 'metrics' || ref.group === 'hidden') continue;
    const a = lhr.audits[ref.id];
    if (!a || a.score == null || a.score >= 1) continue;
    const savings = a.metricSavings ?? {};
    const parts = Object.entries(savings).filter(([, v]) => v > 0)
      .map(([k, v]) => `${k} ${k === 'CLS' ? v.toFixed(3) : Math.round(v) + ' ms'}`);
    let note = (a.displayValue ?? '').trim();
    // Lighthouse loads every page with an empty cache, so cache lifetimes
    // cannot change the score. Its savings estimate is for repeat visits.
    const repeatOnly = ref.id === 'cache-insight' || ref.id === 'uses-long-cache-ttl';
    if (repeatOnly) note = `repeat visits only, cannot move this score${note ? ` (${note})` : ''}`;
    rows.push({
      id: ref.id, title: a.title, note, repeatOnly,
      savings: repeatOnly ? '' : parts.join(', '),
      rank: repeatOnly ? -1 : (savings[worst.acronym] ?? 0) * 1000 + Object.values(savings).reduce((n, v) => n + (v > 0 ? v : 0), 0),
    });
  }
  return rows.sort((a, b) => b.rank - a.rank);
}

function lcpFacts(lhr) {
  const out = [];
  const node = findNode(lhr.audits['lcp-breakdown-insight']?.details) ?? findNode(lhr.audits['lcp-discovery-insight']?.details);
  if (node) out.push(`LCP element: ${node.selector ?? node.nodeLabel}   ${String(node.snippet ?? '').slice(0, 110)}`);
  const parts = findSubparts(lhr.audits['lcp-breakdown-insight']?.details);
  if (parts.length) {
    out.push(`LCP breakdown, measured without throttling so read the proportions: ${parts.map(p => `${p.label} ${Math.round(p.duration)} ms`).join(' · ')}`);
  }
  const checks = lhr.audits['lcp-discovery-insight']?.details?.items?.find?.(i => i.type === 'checklist')?.items;
  if (checks) {
    const failed = Object.values(checks).filter(c => c.value === false).map(c => c.label);
    if (failed.length) out.push(`LCP discovery: ${failed.join('; ')}`);
  }
  return out;
}

function findNode(d) {
  if (!d || typeof d !== 'object') return null;
  if (d.type === 'node') return d;
  for (const v of Object.values(d)) { const n = findNode(v); if (n) return n; }
  return null;
}

function findSubparts(d) {
  if (!d || typeof d !== 'object') return [];
  if (Array.isArray(d)) return d.flatMap(findSubparts);
  if (d.subpart && typeof d.duration === 'number') return [d];
  return Object.values(d).flatMap(findSubparts);
}

function diagnostics(lhr, s) {
  const a = lhr.audits;
  const bits = [`${s.requestCount} requests, ${fmtKb(s.transferBytes)}`];
  if (a['mainthread-work-breakdown']?.numericValue != null) bits.push(`main thread ${fmtMs(a['mainthread-work-breakdown'].numericValue)}`);
  if (a['bootup-time']?.numericValue != null) bits.push(`script ${fmtMs(a['bootup-time'].numericValue)}`);
  const longTasks = a['long-tasks']?.details?.items?.length;
  if (longTasks) bits.push(`${longTasks} long tasks`);
  if (s.domElements != null) bits.push(`${s.domElements} DOM elements`);
  const out = [bits.join(' · ')];
  const third = (a['third-parties-insight']?.details?.items ?? [])
    .filter(i => i.entity)
    .sort((x, y) => (y.mainThreadTime ?? 0) - (x.mainThreadTime ?? 0))
    .slice(0, 8)
    .map(i => `${i.entity} ${Math.round(i.mainThreadTime ?? 0)} ms main thread, ${fmtKb(i.transferSize ?? 0)}`);
  if (third.length) out.push(`Third parties: ${third.join(' · ')}`);
  return out;
}

// ---------- running Lighthouse ----------

function lighthouseVersion() {
  if (existsSync(VERSION_FILE)) return readFileSync(VERSION_FILE, 'utf8').trim();
  const r = spawnSync('npm', ['view', 'lighthouse', 'version'], { encoding: 'utf8' });
  const v = r.stdout?.trim();
  if (r.status !== 0 || !/^\d+\.\d+\.\d+/.test(v)) fail(`Could not look up the Lighthouse version with npm:\n${r.stderr}`);
  writeFileSync(VERSION_FILE, `${v}\n`);
  return v;
}

function runOnce(version, url, ff, file) {
  const args = ['-y', `lighthouse@${version}`, url, '--quiet', '--chrome-flags=--headless=new',
    '--output=json', `--output-path=${file}`];
  if (ff === 'desktop') args.push('--preset=desktop');
  if (!opts.full) args.push('--only-categories=performance');
  let last = '';
  for (let attempt = 1; attempt <= 3; attempt++) {
    const r = spawnSync('npx', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    if (r.error) { last = String(r.error.message); continue; }
    if (!existsSync(file)) { last = (r.stderr || r.stdout || '').trim().split('\n').slice(-6).join('\n'); continue; }
    const lhr = JSON.parse(readFileSync(file, 'utf8'));
    if (lhr.runtimeError?.code && lhr.runtimeError.code !== 'NO_ERROR') { last = `${lhr.runtimeError.code}: ${lhr.runtimeError.message}`; continue; }
    if (lhr.categories?.performance?.score == null) { last = 'no performance score, usually a metric that could not be computed'; continue; }
    return lhr;
  }
  console.error(`\nLighthouse failed 3 times on ${url} (${ff}):\n${last}\n` +
    'Check that the URL answers (curl -I), that Chrome is installed or CHROME_PATH is set, and that nothing else is holding the page.');
  return null;
}

async function measure() {
  if (!urls.length) fail(HELP);
  for (const u of urls) { try { new URL(u); } catch { fail(`not a URL: ${u}`); } }
  // A server that died halfway through a long session otherwise shows up as a
  // confusing Chrome error, three attempts per page later.
  for (const u of urls) {
    try {
      const res = await fetch(u, { redirect: 'manual', signal: AbortSignal.timeout(15_000) });
      if (res.status >= 400) fail(`${u} answers ${res.status}. Fix the URL or the server before measuring.`);
    } catch (e) {
      fail(`Nothing answers at ${u} (${e.cause?.code ?? e.name}). Start the production server again and check it is still running.`);
    }
  }
  mkdirSync(opts.dir, { recursive: true });
  if (opts.baseline && existsSync(BASELINE_FILE)) {
    fail(`${BASELINE_FILE} already exists. The baseline is recorded once, before any change, and never replaced.`);
  }
  const ignore = join(opts.dir, '.gitignore');
  if (!existsSync(ignore)) writeFileSync(ignore, 'runs/\nhistory.tsv\nnode_modules/\ntest-results/\nplaywright-report/\n');
  const runDir = join(opts.dir, 'runs', opts.label);
  mkdirSync(runDir, { recursive: true });

  const version = lighthouseVersion();
  const baseline = !opts.baseline && existsSync(BASELINE_FILE) ? JSON.parse(readFileSync(BASELINE_FILE, 'utf8')) : null;
  if (baseline && baseline.lighthouseVersion !== version) {
    console.log(`Note: the baseline was recorded with Lighthouse ${baseline.lighthouseVersion}, this run uses ${version}.`);
  }
  console.log(`Lighthouse ${version} · ${opts.runs} run${opts.runs > 1 ? 's' : ''} · ${opts.full ? 'all categories' : 'performance only'} · reports in ${runDir}`);

  const result = { lighthouseVersion: version, created: new Date().toISOString(), runs: opts.runs, pages: {} };
  const verdict = [];
  let failed = false;

  for (const url of urls) {
    const key = pageKey(url);
    result.pages[key] = {};
    for (const ff of FORM_FACTORS) {
      const reports = [];
      for (let i = 1; i <= opts.runs; i++) {
        const file = join(runDir, `${slug(key)}-${ff}-${i}.json`);
        const lhr = runOnce(version, url, ff, file);
        if (!lhr) { failed = true; break; }
        reports.push({ file, lhr, s: summarize(lhr) });
      }
      if (reports.length < opts.runs) { verdict.push(`${key} ${ff}: failed`); continue; }

      const scores = reports.map(r => r.s.score);
      const med = median([...scores].sort((a, b) => a - b));
      const pick = reports.find(r => r.s.score === med);
      const entry = { median: med, scores, medianReport: pick.file, ...pick.s };
      if (opts.full) {
        // Other categories: the lowest of the runs, so a flaky pass is not recorded as the bar.
        for (const id of Object.keys(entry.categories)) {
          if (id !== 'performance') entry.categories[id] = Math.min(...reports.map(r => r.s.categories[id] ?? 0));
        }
      }
      entry.hosts = [...new Set(reports.flatMap(r => r.s.hosts))].sort();
      result.pages[key][ff] = entry;
      const base = baseline?.pages?.[key]?.[ff];

      console.log(`\n== ${url} · ${ff} ==`);
      const delta = base ? `   baseline ${base.median} (${med - base.median >= 0 ? '+' : ''}${med - base.median})` : '';
      console.log(`score ${med}   runs ${scores.join(' ')}${delta}`);

      // Lighthouse says so itself when the machine was too slow or the page misbehaved.
      const warnings = [...new Set(reports.flatMap(r => r.lhr.runWarnings ?? []))];
      for (const w of warnings) console.log(`WARNING from Lighthouse: ${w}`);
      const spread = Math.max(...scores) - Math.min(...scores);
      if (spread >= 5) {
        console.log(`WARNING: the runs differ by ${spread} points. Something else was using the machine or the page is not deterministic. Measure again before trusting this.`);
      }

      console.log(`\n${pad('metric', 7)}${padL('value', 10)}${padL('score', 7)}${padL('weight', 8)}${padL('lost', 7)}   ${pad('full marks at', 16)}${opts.runs > 1 ? pad('across the runs', 22) : ''}`);
      for (const m of pick.s.metrics) {
        const b = base?.metrics?.find(x => x.id === m.id);
        const all = reports.map(r => r.s.metrics.find(x => x.id === m.id).value);
        const range = opts.runs > 1 ? `${fmtValue(m.acronym, Math.min(...all))} to ${fmtValue(m.acronym, Math.max(...all))}` : '';
        console.log(`${pad(m.acronym, 7)}${padL(fmtValue(m.acronym, m.value), 10)}${padL((m.score ?? 0).toFixed(2), 7)}${padL(m.weight, 8)}${padL(m.lost.toFixed(1), 7)}` +
          `   ${pad(m.target == null ? '' : '≤ ' + fmtValue(m.acronym, m.target), 16)}${pad(range, 22)}${b ? `baseline ${fmtValue(m.acronym, b.value)}` : ''}`);
      }
      const lost = pick.s.metrics.reduce((n, m) => n + m.lost, 0);
      console.log(`points lost ${lost.toFixed(1)}. A page shows 100 when it loses 0.5 or less.`);

      for (const line of lcpFacts(pick.lhr)) console.log(line);
      for (const line of diagnostics(pick.lhr, pick.s)) console.log(line);

      const rows = fixes(pick.lhr, pick.s.metrics);
      if (rows.length) {
        console.log(`\nWhat Lighthouse flags, sorted by what it saves on ${[...pick.s.metrics].sort((a, b) => b.lost - a.lost)[0].acronym}:`);
        const w = Math.max(...rows.map(r => r.id.length)) + 2;
        for (const r of rows) console.log(`  ${pad(r.id, w)}${pad(r.savings || '-', 26)}${r.title}${r.note ? ` · ${r.note}` : ''}`);
        console.log(`Details of one: node ${process.argv[1]} --audit <id> --page ${key} --only ${ff}${opts.label === 'latest' ? '' : ` --label ${opts.label}`}`);
      } else if (lost > 0.5) {
        console.log('\nLighthouse flags nothing more. What is left is in the metric table: read the trace-level audits (long-tasks, mainthread-work-breakdown, network-dependency-tree-insight).');
      }

      if (base) {
        const gone = (base.hosts ?? []).filter(h => !entry.hosts.includes(h));
        if (gone.length) {
          console.log(`\nINTEGRITY: requested at baseline, not requested now: ${gone.join(', ')}`);
          console.log('  Each one needs a line in PERF.md: moved to your own origin, or removed with approval.');
          console.log('  A script that now waits for a click or a scroll is hidden from Lighthouse, and that is not allowed.');
        }
        if (base.domElements && entry.domElements && entry.domElements < base.domElements * 0.9) {
          console.log(`\nINTEGRITY: the page had ${base.domElements} DOM elements at baseline and has ${entry.domElements} now. ` +
            'Content that is rendered later than before is held back from Lighthouse. Explain it in PERF.md or undo it.');
        }
        if (opts.full) {
          const drops = Object.entries(base.categories ?? {})
            .filter(([id, v]) => id !== 'performance' && v != null && entry.categories[id] != null && entry.categories[id] < v)
            .map(([id, v]) => `${id} ${v} -> ${entry.categories[id]}`);
          if (drops.length) console.log(`\nREGRESSION in other categories: ${drops.join(', ')}. These must not drop.`);
        }
      }
      if (opts.full) {
        console.log(`\nOther categories: ${Object.entries(entry.categories).filter(([id]) => id !== 'performance').map(([id, v]) => `${id} ${v}`).join(' · ')}`);
      }

      verdict.push(`${key} ${ff}: ${med}`);
      const m = Object.fromEntries(pick.s.metrics.map(x => [x.acronym, x.value]));
      appendFileSync(join(opts.dir, 'history.tsv'),
        [result.created, opts.label, key, ff, med, scores.join(','), Math.round(m.FCP), Math.round(m.LCP), Math.round(m.TBT), m.CLS.toFixed(3), Math.round(m.SI), version].join('\t') + '\n');
    }
  }

  writeFileSync(join(runDir, 'summary.json'), JSON.stringify(result, null, 2));
  if (opts.baseline && !failed) {
    writeFileSync(BASELINE_FILE, JSON.stringify(result, null, 2));
    console.log(`\nBaseline saved to ${BASELINE_FILE}. Commit it. Every later measurement is compared with it.`);
  }

  console.log(`\n== medians ==\n${verdict.map(v => `  ${v}`).join('\n')}`);
  const all = Object.values(result.pages).flatMap(p => Object.values(p));
  if (!failed && all.length && all.every(e => e.median === 100)) {
    console.log(opts.only ? `All 100 on ${opts.only}. Measure the other form factor too.` : 'All 100.');
  }
  process.exit(failed ? 1 : 0);
}

// ---------- one audit's details ----------

function prune(v, depth = 0) {
  if (Array.isArray(v)) return v.slice(0, 40).map(x => prune(x, depth + 1));
  if (v && typeof v === 'object') {
    const out = {};
    for (const [k, val] of Object.entries(v)) {
      if (['lhId', 'path', 'boundingRect', 'headings', 'debugData', 'isEntityGrouped', 'skipSumming', 'sortedBy'].includes(k)) continue;
      out[k] = prune(val, depth + 1);
    }
    return out;
  }
  if (typeof v === 'string' && v.length > 200) return `${v.slice(0, 200)}...`;
  if (typeof v === 'number' && !Number.isInteger(v)) return Math.round(v * 100) / 100;
  return v;
}

function showAudit() {
  const file = join(opts.dir, 'runs', opts.label, 'summary.json');
  if (!existsSync(file)) fail(`No measurement at ${file}. Measure first.`);
  const summary = JSON.parse(readFileSync(file, 'utf8'));
  const key = opts.page ?? Object.keys(summary.pages)[0];
  const ff = opts.only ?? 'mobile';
  const entry = summary.pages[key]?.[ff];
  if (!entry) fail(`No ${ff} measurement for ${key} under label "${opts.label}". Pages there: ${Object.keys(summary.pages).join(', ')}`);
  const lhr = JSON.parse(readFileSync(entry.medianReport, 'utf8'));
  const a = lhr.audits[opts.audit];
  if (!a) {
    const ids = lhr.categories.performance.auditRefs.map(r => r.id).filter(id => lhr.audits[id]?.details);
    fail(`No audit "${opts.audit}" in ${entry.medianReport}.\nAudits with details: ${ids.join(', ')}`);
  }
  console.log(`${a.id} · ${a.title} · score ${a.score}${a.displayValue ? ` · ${a.displayValue}` : ''}`);
  console.log(`from ${entry.medianReport}\n`);
  console.log(String(a.description ?? '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1'));
  if (a.metricSavings) console.log(`\nEstimated savings: ${JSON.stringify(a.metricSavings)}`);
  console.log(`\n${JSON.stringify(prune(a.details ?? {}), null, 1)}`);
}

// ---------- PageSpeed Insights ----------

async function psi() {
  if (!urls.length) fail('Give the deployed URL: node lh.mjs --psi https://example.com/');
  for (const url of urls) {
    const host = new URL(url).hostname;
    if (host === 'localhost' || host.endsWith('.local') || /^(127\.|10\.|192\.168\.|0\.0\.0\.0)/.test(host)) {
      fail(`${url} is not reachable from Google. PageSpeed Insights only measures public URLs.`);
    }
    for (const strategy of ['mobile', 'desktop']) {
      const api = new URL('https://www.googleapis.com/pagespeedonline/v5/runPagespeed');
      api.searchParams.set('url', url);
      api.searchParams.set('strategy', strategy);
      api.searchParams.set('category', 'performance');
      if (process.env.PSI_API_KEY) api.searchParams.set('key', process.env.PSI_API_KEY);
      const res = await fetch(api);
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        console.log(`${url} · ${strategy}: PageSpeed answered ${res.status}. ${body?.error?.message ?? ''}`);
        if (res.status === 429) console.log('  The shared quota is used up. Set PSI_API_KEY, or ask the user to run pagespeed.web.dev and paste the numbers.');
        continue;
      }
      const lhr = body.lighthouseResult;
      const s = summarize(lhr);
      console.log(`\n== ${url} · ${strategy} · PageSpeed Insights (Lighthouse ${lhr.lighthouseVersion}) ==`);
      console.log(`lab score ${s.score}   ${s.metrics.map(m => `${m.acronym} ${fmtValue(m.acronym, m.value)}`).join(' · ')}`);
      const field = body.loadingExperience?.metrics ? body.loadingExperience : body.originLoadingExperience;
      if (field?.metrics) {
        const scope = field === body.loadingExperience && !field.origin_fallback ? 'this URL' : 'the whole origin';
        const pick = (id, div = 1) => (field.metrics[id] ? `${field.metrics[id].percentile / div} (${field.metrics[id].category})` : 'n/a');
        console.log(`real visitors, last 28 days, ${scope}: ${field.overall_category ?? ''}`);
        console.log(`  LCP ${pick('LARGEST_CONTENTFUL_PAINT_MS')} ms · INP ${pick('INTERACTION_TO_NEXT_PAINT')} ms · CLS ${pick('CUMULATIVE_LAYOUT_SHIFT_SCORE', 100)}`);
      } else {
        console.log('real visitors: not enough traffic for field data');
      }
    }
  }
}

if (opts.psi) await psi();
else if (opts.audit) showAudit();
else await measure();
