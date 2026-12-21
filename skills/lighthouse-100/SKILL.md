---
name: lighthouse-100
description: Get a website to a Lighthouse Performance score of 100 on mobile and desktop without changing how it looks or behaves, and prove both. Locks the design with full-page screenshots and the listed interactions with browser tests before touching anything, measures medians with a bundled script that shows which metric loses the points, applies one fix at a time, and keeps a fix only when the score moved and the locks stayed green. Use when someone asks for Lighthouse 100, a perfect or better PageSpeed Insights score, to "make this site faster without changing the design", to fix LCP, TBT, CLS or Core Web Vitals on a site whose design is signed off, or as /lighthouse-100 with a URL or serve command.
argument-hint: "[deployed URL | build and serve commands] [key pages] [interactions that must keep working]"
metadata:
  summary: "Get a site to Lighthouse 100 without changing how it looks."
  blurb: "Locks the design with full-page screenshots and the interactions with browser tests before touching anything. A bundled script measures medians and shows which metric loses the points. A fix is kept only when the score moved and the locks stayed green."
---

# Lighthouse 100

Two promises, and each one has its own proof:

- **Faster.** The median Lighthouse Performance score is 100 on mobile and on desktop, for every key page, measured on a production build.
- **Unchanged.** The site looks and behaves exactly as it did. A design lock (screenshots) and a behaviour lock (browser tests) are recorded before the first change and never edited after.

The design is signed off. A faster site that looks or behaves differently is a failure, not a trade-off. Keep going until every median is 100, or until everything that is left needs the user's decision. Then stop and say which.

## How the score works

Know this before choosing a fix, because it decides what is worth doing:

- The score is five metrics with fixed weights: TBT 30, LCP 25, CLS 25, FCP 10, SI 10. A page shows 100 when it loses half a point or less in total. The script prints the points each metric loses and the value at which it gets full marks.
- Mobile is simulated: slow 4G and a CPU four times slower. Desktop is almost always the easy half, so work on mobile and check desktop.
- TBT only counts long tasks that run after the first paint. So a fix that makes the page paint sooner can lower the score, because slow script that was hidden behind a slow paint now counts. That is progress: keep it and fix the script next.
- Every run starts with an empty cache. Cache lifetimes cannot move the score, even though Lighthouse lists them with a large saving.
- Scores move a point or two between runs. Use the median, run nothing else on the machine while measuring, and never run two measurements at once.
- Dev servers are meaningless. Measure a production build.

## 1. Get the inputs

From the arguments or the conversation:

- **The site**: the build and serve commands, and the deployed URL if there is one.
- **Key pages**: the paths that must reach 100.
- **Interactions that must keep working**: nav menu, signup form, checkout, search.
- **Third-party scripts with a job**: analytics, consent, chat, ads.

Find what you can yourself: scripts in `package.json`, the routes, the tags in the page source. Ask once for what is still missing. The work needs the site's source in a git repository. With only a URL and no source there is nothing to change: say so and stop.

## 2. Set up

1. Get on a branch for this work. Do not push or deploy unless asked.
   - **A `ship` skill is installed** (`~/.agents/skills/ship/SKILL.md`, or the repo's own overlay of it): read it and follow its steps 1 and 2 to read the repo's conventions, pick the branch and start from the latest base. That covers an issue in the arguments, a busy checkout (it uses a worktree and leaves other work alone) and public repos. Its commit rules apply to every commit below. With no issue, name the branch `perf/lighthouse-100`.
   - **Otherwise**: the working tree must be clean, or ask. Create `perf/lighthouse-100` from the latest default branch, and follow the commit convention in the repo's `AGENTS.md` or `CLAUDE.md`.
2. Build for production and serve it in the background. Wait until it answers. The loop runs against this local build, because every fix has to be rebuilt and checked. The deployed URL is for the final comparison.
3. Check what the local server leaves out: `curl -sI -H 'accept-encoding: br, gzip' <url>`. Without `content-encoding`, transfer sizes are inflated and the local score is lower than production will be. Prefer a preview server that compresses, or note the gap in `PERF.md`.
4. Run every command below from the repository root. Install the locks. They live in `.lighthouse/` with their own `package.json`, so the project's dependencies and lockfile stay untouched:

```bash
mkdir -p .lighthouse && cp -R ~/.agents/skills/lighthouse-100/assets/lock/. .lighthouse/
npm install --prefix .lighthouse && (cd .lighthouse && npx playwright install chromium)
```

## 3. Lock the design and the behaviour

Do this on the untouched site, before any other change.

1. In `.lighthouse/lock.config.json`, list every key page under `pages`. Add a viewport for any breakpoint where the layout changes and the two defaults (390 and 1440 wide) do not show it.
2. In `.lighthouse/interactions.lock.mjs`, write one test for every interaction the user listed, and one for every third-party script with a job (the request it sends on a plain page view, with no scroll and no click). The file has examples. A screenshot of the open state (`toHaveScreenshot`) locks menus and dialogs too.
3. Record:

```bash
URL=http://localhost:3000 npm --prefix .lighthouse run record
```

It records the baseline, then runs the lock twice more against the same site. If that fails, something on the page changes by itself. Open the `*-diff.png` under `.lighthouse/test-results/` to see what, then in `lock.config.json`:

- `mask`: selectors of elements that change but keep their size: a clock, a date, a video, a carousel in a fixed box. Mask only that element. This is the first choice.
- `freezeTimers: true`: when the element changes size as it moves (a rotating quote, a ticker), so a mask cannot hold the layout still. The page's timers then only advance when the lock advances them.
- `fixedTime: "2026-01-15T10:00:00Z"`: only when a printed date changes the layout and a mask is not enough. Leave it `null` otherwise: anything that measures elapsed time stands still under a fixed clock, so script-driven animations stay on their first frame.

Record again until it passes. Note every mask in `PERF.md`.

4. Look at two or three images in `.lighthouse/baseline/`. They must show the real page, not a cookie wall, an error page or a half-loaded hero.

How the lock judges. It compares every key page, top to bottom, at each viewport, in slices of 2000px, and each slice twice:

- **Layout and text**, with images hidden: at most 50 changed pixels. One changed word costs more than that, and so does anything that moves by a pixel.
- **Images**: at most 0.5% of the image pixels in the slice. Re-encoding costs close to nothing and resizing a detailed photo a few tenths of a percent. Another image or another crop costs many times more.

What it does not see: hover and focus states, the order things appear in while loading, colour shifts too small for the per-pixel threshold, and widths between the viewports. The rules in section 7 cover those, so a green lock is necessary and not sufficient.

To run one test, pass Playwright's filter through: `npm --prefix .lighthouse run lock -- -g "mobile /pricing"`. Each run empties `test-results/`, so open a diff image before running again.

## 4. Measure the baseline

```bash
node ~/.agents/skills/lighthouse-100/scripts/lh.mjs http://localhost:3000/ http://localhost:3000/pricing --baseline
```

This runs every category three times per page and form factor, pins the Lighthouse version for the rest of the task, and saves `.lighthouse/baseline.json`. Later measurements print their difference from it.

Start `PERF.md` in the repository root with the baseline (see the template below). Then commit `.lighthouse/` and `PERF.md` as `chore: lighthouse baseline and design lock` (or the same in the repo's commit convention).

**From this commit on, everything in `.lighthouse/` is fixed.** Do not update a snapshot, add a mask, raise a threshold, edit a test or delete a file there. `record` refuses once the baseline is committed. A failing lock means the change altered the site.

## 5. Research the stack

Find the framework or platform and its exact version in the lockfile or config. Read its official performance guidance for that version, and the host's docs. Note what applies in `PERF.md`, with links. Prefer the framework's built-in options (its image component, font loader, script strategy) over hand-written fixes, and ignore advice written for other versions. A site without a framework has nothing to look up here: say so in `PERF.md` and work from the reference below.

`~/.agents/skills/lighthouse-100/references/fixes.md` maps each metric to the levers that move it and says which ones can change the look. Read it once before the first fix.

## 6. The loop

1. **Measure** on mobile the pages that are not at 100 yet, and read the metric table:

```bash
node ~/.agents/skills/lighthouse-100/scripts/lh.mjs http://localhost:3000/ --only mobile
```

   Work on the page and the metric that lose the most points. Take the first flagged item that saves on it and read its details: `lh.mjs --audit <id>`. Items marked "repeat visits only" are not for the loop.
2. **Apply one fix** and rebuild. One at a time, so you know what each change did. Restart the server and confirm it serves the new build: a stale server measures the old one.
3. **Run the locks**: `URL=http://localhost:3000 npm --prefix .lighthouse run lock`. If one fails, open the diff image, then fix the change or revert it. A failure that passes on an immediate rerun with nothing changed is the page, not the fix: note it and go on. Two failures are real.
4. **Measure again** with the same command. Keep the fix when the metric it aimed at clearly improved: by more than the "across the runs" column shows the runs differ, or from failing to full marks. Keep it too when the score fell only because the fix exposed a cost that was already there (see "How the score works"), and take that cost next. Revert when its own metric did not move, or when it made something worse that was not there before: `git restore .` and remove the files the fix added. Commit a kept fix with its `PERF.md` line, one commit per fix, as `perf: <fix> (mobile 74 -> 88)` or the same in the repo's convention.
5. **Log it** in `PERF.md` either way: what you tried, the numbers before and after, kept or reverted, and why.
6. **Check everything** after every few kept fixes: all pages, both form factors, without `--only`. A fix for one page can cost another.
7. **Three fixes in a row that did not move the score**: stop guessing. Read `lh.mjs --audit lcp-breakdown-insight` (which of the four LCP parts is slow), `network-dependency-tree-insight` and `long-tasks`, check the docs again, and change approach.

When the script prints `INTEGRITY`, a host that was requested at baseline is gone, or the page has far fewer elements. Each case needs a line in `PERF.md` that says why (self-hosted, or removed with approval). If the reason is that it now waits for a click or a scroll, undo it.

## 7. What may change

**Without asking**, because the result on screen is the same and the lock proves it:

- Images: AVIF or WebP at the same displayed size, sized for the box they fill at up to 2x, `srcset` and `sizes`, explicit `width` and `height`, lazy loading below the fold, priority for the LCP image. If the lock fails, raise the quality until it passes. When no quality passes, the resize is the cause: see `references/fixes.md` section 5.
- Fonts: the same font files, self-hosted, subset to the scripts the site uses, preloaded, with `font-display: swap` and a fallback whose metrics are overridden so nothing shifts. If the site sets a `font-display` value on purpose, keep it and ask.
- Delivery: minify, compress, split and defer the site's own code, inline critical CSS, remove code that provably never runs, preconnect, cache headers in config the repository owns.
- Main thread: break up long tasks, or move work later or off the thread, when the visitor gets the same result.

**Ask first**, because someone gets something different or the change is outside the code:

- Anything about a third-party script that its vendor does not document as supported: removing it, loading it later, self-hosting or proxying it, moving it to a worker, or replacing an embed with a click-to-load placeholder. Delaying analytics or consent until interaction changes what they record. A tag without documentation is a blocker, not a guess.
- Removing the site's own code that does run but whose result nothing seems to use.
- Dropping or changing anything visible: a font weight, an animation, a section, an autoplaying video.
- Hosting, CDN or DNS changes, a framework major upgrade, a new rendering mode, a new build dependency of real size.

**Never**:

- Serve Lighthouse anything other than what visitors get: no user-agent or headless detection, no holding the site's own content or scripts back until a click or a scroll.
- Touch the locks after the baseline commit.
- Report the best run instead of the median, or a dev-server number.
- Use workarounds where the framework has a documented option.

## 8. Finish

When every page is at 100, or everything left is a blocker:

1. Apply what helps real visitors but cannot move the score, each as its own commit, when the locks stay green and the score does not drop: lazy loading below the fold, priority for the LCP image, cache headers the repository owns. `references/fixes.md` section 9 lists them. Say in `PERF.md` that they are not score fixes.
2. Measure everything once more, five runs, every category:

```bash
node ~/.agents/skills/lighthouse-100/scripts/lh.mjs <every key page> --full --runs 5 --label final
```

   The other categories must not be below the baseline. The script prints `REGRESSION` if one is.
3. Run the locks one last time. Then prove they were not touched. Both commands must print nothing, apart from re-records the user signed off (below):

```bash
git status --short .lighthouse
git diff --stat <baseline commit> HEAD -- .lighthouse
```

4. If the site is deployed, ask PageSpeed Insights: `node ~/.agents/skills/lighthouse-100/scripts/lh.mjs --psi https://example.com/`. It measures what is live, so until this branch ships it is the production "before", not the result. Say so. After a deploy, a gap with the local score has known causes: Google's machines are slower and vary more, the real server has latency and redirects that localhost does not, and production loads tags that a local build may skip. The field data it prints (real visitors, 28 days) is what search uses, and it moves weeks after the lab score. Without `PSI_API_KEY` the shared quota is often used up: then ask the user to run pagespeed.web.dev and paste the numbers.
5. End `PERF.md` with the summary, and tell the user the same in a few lines:

   - **Done**: every median is 100, the locks are green and untouched, no other category dropped. Give the scores before and after per page and form factor, with the five runs.
   - **Stuck**: say what the score is, and list each blocker with the points it costs (from the metric table, or an estimate that says it is one), why it needs a decision, and the options with their numbers. Typical ones: a third-party tag, server response time, an image that cannot get smaller without looking different, a feature that is the cost.

   Never round up. 99 is reported as 99, with what the last point would take.
6. Stop the servers you started. The branch is left local. If the user asked for a pull request, open it the way the `ship` skill does when it is installed (its step 6: push, draft PR, what, why, how and the tested list, with the before and after scores as the evidence). Otherwise say the branch is ready, and that `/dpr` opens the draft PR when they have it. `.lighthouse/` sits in its own first commit, so the user can keep it as a regression check or drop it before merging.

### When the user signs off a visible change

A blocker can end with the user accepting a change the lock refuses, such as a softer image or a tag loaded later. Only then, and only for what was named: apply the change, re-record the snapshots it affects with `cd .lighthouse && URL=<url> npx playwright test -g "<test>" --update-snapshots=changed`, look at the new images, and commit that alone as `chore: re-record <what> after sign-off`. Write in `PERF.md` what was signed off, by whom and when. A re-record without that line is a broken lock.

## PERF.md

```markdown
# Lighthouse 100: <site>

## Baseline (<date>, Lighthouse <version>, commit <sha of the untouched site>)
| Page | Mobile | Desktop | A11y | Best practices | SEO |
Mobile metrics per page: FCP, LCP, TBT, CLS, SI, and the points each loses.
Build and serve: <commands>. Local server compresses: yes/no.
Locked: <pages>, <viewports>, <interactions>. Masked: <selectors and why>.

## Stack
<framework and version, host, the guidance that applies, with links>

## Log
| # | Change | Aimed at | Mobile before -> after | Locks | Kept | Commit |

## Tried, not applied
<probes that never went into the site, with their numbers>

## For real visitors, not for the score
<what was done or is worth doing, and why the score cannot show it>

## Hosts no longer requested
<host: why>

## Signed off
<visible change, who approved it, when, which snapshots were re-recorded>

## Open blockers
<blocker: points it costs, why it needs a decision, options>

## Summary
<scores before and after, each kept fix and its gain, masks, blockers>
```
