# Fixes by metric

Start from the metric that loses the most points in the `lh.mjs` table, not from this list. Each item says what it moves and whether it can change what a visitor sees. "Lock decides" means: allowed, and the design lock is the judge. "Ask" means: stop and ask the user first.

Use the framework's own feature where it has one (image component, font loader, script strategy, CSS handling). The names differ per framework and version, so read its docs for the version in the lockfile.

## Contents

1. LCP: which of the four parts is slow
2. FCP and Speed Index: the render path
3. TBT: the main thread
4. CLS: things that move
5. Images
6. Fonts
7. Third-party scripts
8. Server and host
9. What does not move the score
10. Looks like a win, is not allowed

## 1. LCP: which of the four parts is slow

`lh.mjs --audit lcp-breakdown-insight` splits LCP into four parts. The numbers are measured without throttling, so read which part is largest, not the milliseconds.

| Part | It means | Levers |
|---|---|---|
| Time to first byte | The server is slow, or redirects come first | Section 8 |
| Resource load delay | The browser found the LCP image late | Put it in the HTML as an `<img>`, not in CSS or script. `fetchpriority="high"`. No `loading="lazy"`. Preload it when it has to stay a CSS background |
| Resource load duration | The file is too big for a slow connection | Section 5 |
| Element render delay | The image is there but something blocks painting | Render-blocking CSS and scripts, fonts, hydration, client-side rendering. Section 2 |

When the LCP element is text, there is no image to tune: it is the render path and the fonts.

`lh.mjs` prints the LCP element. Check it is the element you expect. A cookie banner or a late-loading carousel slide as LCP element is a finding in itself.

## 2. FCP and Speed Index: the render path

Nothing paints until the HTML, the blocking CSS and the blocking scripts in `<head>` have arrived. On simulated slow 4G every extra origin costs about a second of connection setup, and every 100 KiB about half a second.

- **Blocking stylesheets**: ship less CSS on the critical path. Remove unused rules through the framework's or bundler's purge, split CSS per route, inline the critical part. Lock decides: a purge that removes a rule in use shows up as a diff.
- **Blocking scripts in `<head>`**: `defer`, or `type="module"`. Order between deferred scripts is kept, order against inline scripts is not, so run the behaviour lock.
- **Third-party stylesheets and fonts on another origin**: self-host them. Section 6.
- **`@import` inside CSS**: each one is a request that starts only after the previous file arrived. Bundle them.
- **Preconnect** to an origin that must stay third-party and is needed early. Two or three at most.
- **Client-side rendering** of the first screen: prerender or server-render it with the framework's documented mode. Changing the rendering mode of a whole app is a decision: ask.

Speed Index follows from the same work. It gets worse when a large area paints late: a hero image, a font swap that changes line breaks, content injected after load.

## 3. TBT: the main thread

TBT counts the part of every main-thread task over 50 ms, between first paint and the page going quiet, with the CPU slowed four times. 20 ms of script on your machine is 80 ms there. It has the largest weight.

Read `lh.mjs --audit long-tasks`, `bootup-time` and `mainthread-work-breakdown` to see which scripts run long.

- **Ship less script**: remove dead code and unused dependencies, drop polyfills the browser targets do not need (`legacy-javascript-insight`), fix duplicated modules (`duplicated-javascript-insight`).
- **Load it later**: code-split by route, and load components below the fold or behind an interaction with the framework's dynamic import. The behaviour lock must still pass, and the element must look the same once loaded.
- **Hydrate less**: use the framework's partial or lazy hydration, server components, or islands where it has them.
- **Break up long tasks**: yield to the main thread between chunks of work (`scheduler.yield()` where supported, with a fallback). The work still happens, in pieces under 50 ms.
- **Move work off the critical moment**: run non-urgent setup when the browser is idle or after load. Not "on first interaction": that hides it from Lighthouse and from visitors who do not interact.
- **Third-party scripts** are often most of TBT. Section 7.

## 4. CLS: things that move

`lh.mjs --audit cls-culprits-insight` names the elements that shifted.

- **Images, video and iframes without dimensions**: add `width` and `height` attributes, or `aspect-ratio`. With `height: auto` in CSS the final size is the same. Lock decides.
- **Fonts**: a swap to a font with different metrics reflows text. Section 6.
- **Content injected above existing content** (banners, consent bars, embeds, ads): reserve the space it will take. The reserved size must be the final size, or the layout changes.
- **Animations** that change layout properties: animate `transform` and `opacity` instead. This changes how an animation is implemented, so compare it by eye too.

CLS is also measured in the lock's blind spot: it is about what happens while loading. Fixing it never justifies changing the final layout.

## 5. Images

Usually the largest saving on LCP. Re-encoding is safe. Resizing is where the lock can object, so test in this order when an image is the LCP element:

1. Make the variant at the target width without loss (PNG, or lossless WebP or AVIF) and run the lock. If that fails, the resize itself changes the picture, and no quality setting will fix it. Try a larger width, or it is a blocker with numbers.
2. Then lower the quality until the lock is about to object, and stay a step above.

- **Format**: AVIF or WebP, with the original as fallback in `<picture>` or through the framework's image component. Start around AVIF quality 60 or WebP quality 80. If the lock fails, raise the quality.
- **Size**: serve the pixels the box needs, at 1x and 2x. Use `srcset` with `sizes` that match the real layout. A 3200px file in a 400px box is the common case. Never go below the displayed size times the device pixel ratio the lock tests (2x on mobile).
- **Exact aspect ratio**: pick widths that divide into a whole height. A 16:9 image at 1080 wide is 607.5 high, the encoder rounds it, and the box grows by half a pixel. 1088 by 612 keeps it.
- **Chroma**: keep the source's subsampling. A 4:4:4 source encoded as 4:2:0 is a third of the size and visibly different in fine coloured detail.
- **Grain and noise** barely compress and change under every resize. Such an image as LCP element is often a blocker: list the options with their file size, score and changed pixels.
- **Dimensions**: explicit `width` and `height` on every image.
- **Below the fold**: `loading="lazy"` and `decoding="async"`. Never on the LCP image, and only on images that have dimensions. It rarely moves the score, and the request total in `lh.mjs` still counts those images because Lighthouse's full-page screenshot loads them. It saves real visitors the bytes.
- **The LCP image**: `fetchpriority="high"`, in the HTML, not lazy. One image per page gets this.
- **Decorative backgrounds in CSS**: `image-set()` for formats, or move to an `<img>` when it is the LCP element.
- **SVG and icons**: minify them. Inline the few that are above the fold, and do not inline megabytes.

## 6. Fonts

Keep the same fonts, the same weights and the same glyphs. Only how they arrive may change.

- **Self-host** the exact files the site uses now. A different version of the same family can have different metrics, and the lock will show it. A font service can serve different files per browser and platform (with or without hinting, other subsets): download with a current desktop Chrome user agent, prefer the fuller file, and say in `PERF.md` which platforms the lock did not see.
- **Subset** to the scripts the site uses (`unicode-range`, or a subset file). Check every language and symbol the site prints. A missing glyph falls back to another font, and that is a visible change.
- **Preload** the one or two files used above the fold, as `woff2`, with `crossorigin`.
- **`font-display: swap`** so text paints at once, with a fallback face whose metrics are overridden (`size-adjust`, `ascent-override`, `descent-override`, `line-gap-override`) so the swap moves nothing. Most frameworks' font loaders generate this. Without one, a tool such as `npx fontpie <file>` prints the fallback `@font-face` from the font file. Check its output against the lock.
- **Not `font-display: optional`** and not a system font instead: some visitors would then never see the brand font. Ask.
- `swap` shows fallback text for a moment where `block` shows none. That is a change while loading, which the lock cannot see. It is allowed by default. When the site sets `font-display` on purpose, keep its value and ask.
- Variable fonts: one file can replace several weights only when it renders the same. Lock decides.

## 7. Third-party scripts

Analytics, tag managers, consent tools, chat, ads, embeds, A/B testing. They are often what stands between 90 and 100, and they are not yours to change.

First measure what each costs: `lh.mjs` prints main-thread time and bytes per third party, and `--audit third-parties-insight` lists the URLs.

Without asking:

- `async` or `defer` on a tag whose vendor documents that it supports it, when the behaviour lock still sees its request on a plain page view. Measure it: a blocking tag runs before the first paint and costs FCP, the same tag loaded `async` runs after it and costs TBT, which weighs three times as much. It can lose more than it wins.
- Preconnect to its origin.
- Remove a tag that is loaded twice, or a tag for a vendor nothing on the page uses any more. Say so in `PERF.md`.

Ask, with the cost in points and the trade-off:

- Loading it after the page is idle or after load: it records later and misses short visits.
- Loading it on first interaction: it never sees visitors who do not interact, and Lighthouse never sees it. That is why the score jumps, and why it needs a deliberate yes.
- Self-hosting or proxying the vendor's script: it stops updating and may break their terms.
- Moving it to a web worker.
- A click-to-load placeholder for a video, map or chat widget: the first click then loads it.
- Removing it.

The points a tag costs are not in the metric table. Estimate them from its main-thread time and from what `render-blocking-insight` says it blocks, and say that it is an estimate.

A tag manager loads other tags that are not in the repository. Their cost shows up in the report, and only the user can change the container.

## 8. Server and host

Localhost answers in a few milliseconds, so a slow server only shows on the deployed URL. Check production with `curl -sIL` and in the PageSpeed result.

- **Redirects before the page** (http to https, apex to www, a missing trailing slash): each is a full round trip on slow 4G. Link to the final URL, and fix the chain at the host.
- **Compression**: Brotli or gzip for HTML, CSS, JS, SVG and JSON.
- **Protocol**: HTTP/2 or HTTP/3.
- **HTML that can be cached or prerendered** but is rendered per request: static generation, or caching at the edge.
- **Slow server response**: the cause is in the backend or the hosting plan.

What lives in the repository (a headers file, framework config, server config that is checked in) can be changed. What lives in a hosting dashboard, a CDN or DNS: ask, and list it as a blocker with its cost.

## 9. What does not move the score

Worth doing for real visitors once the score is done, and worth saying so in `PERF.md`, but not part of the loop:

- **Cache lifetimes** (`cache-insight`): Lighthouse loads with an empty cache. Its estimated saving is for repeat visits.
- **Back/forward cache** (`bf-cache`).
- **INP**: it needs real interactions. TBT is the lab stand-in.
- **Total page weight below the fold** once it is lazy-loaded.
- **Speculation rules and prefetching**: they speed up the next page, not this one.

## 10. Looks like a win, is not allowed

- Detecting Lighthouse, PageSpeed or headless Chrome and serving them less.
- Holding the site's own content, images or scripts back until the first scroll, click or touch.
- Rendering the first screen as an image or a skeleton and the real page later.
- Lowering image quality or resolution until the lock's tolerance just holds across many images, so the page as a whole looks softer. The tolerance is for codec noise, not a budget to spend.
- Removing an animation, a section, a font weight or a feature because it is slow, without asking.
- `content-visibility: auto` or lazy-rendering sections without checking that anchors, find-in-page and the scroll height still work. Lock decides the height, you check the rest.
