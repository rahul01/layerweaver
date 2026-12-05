---
name: pagespeed
description: Audit page performance with Lighthouse (mobile, simulated throttling) run locally against a live URL, extract the performance score, Core Web Vitals lab metrics, LCP breakdown, and load-opportunity/diagnostic savings. Use when asked to run PageSpeed/Lighthouse on a page, investigate a slow LCP/FCP/TBT, or find image/JS/CSS savings.
---

# PageSpeed / Lighthouse audit

The public PageSpeed Insights API (`pagespeedonline.googleapis.com`) has a
`0`-per-day quota without an API key, so it 429s almost immediately - don't
rely on it. Fetching `pagespeed.web.dev` via WebFetch only returns the CrUX
field-data summary at the top of the page; the Lighthouse lab section (score,
opportunities, diagnostics) is rendered client-side and never reaches the
fetched markdown. Instead, run Lighthouse locally via `npx lighthouse`
against the live URL.

## Run the audit

```bash
npx --yes lighthouse "<URL>" \
  --preset=perf --form-factor=mobile --screenEmulation.mobile \
  --throttling-method=simulate --output=json \
  --output-path=<scratchpad>/lh-report.json \
  --chrome-flags="--headless=new" --quiet
```

Swap `--form-factor=mobile --screenEmulation.mobile` for
`--form-factor=desktop --screenEmulation.disabled` for a desktop run. Always
write the JSON report into the scratchpad directory, not the repo.

## Extract the numbers

```bash
node -e '
const r = require("<scratchpad>/lh-report.json");
console.log("score:", Math.round(r.categories.performance.score*100));
for (const m of ["first-contentful-paint","largest-contentful-paint","total-blocking-time","cumulative-layout-shift","speed-index","interactive"]) {
  console.log(m, r.audits[m].displayValue);
}
'
```

For the LCP element and the breakdown of where its time actually goes
(TTFB / resource load delay / resource load duration / render delay):

```bash
node -e 'console.log(JSON.stringify(require("<scratchpad>/lh-report.json").audits["lcp-breakdown-insight"], null, 2))'
```

The breakdown's four subparts should sum close to the reported LCP. If they
don't (e.g. reported LCP is much larger than the subpart sum), treat the
extra time as run-to-run noise from the sandboxed/simulated environment
rather than a real regression - don't chase it.

For opportunities/diagnostics with actionable savings:

```bash
node -e '
const r = require("<scratchpad>/lh-report.json");
const ids = r.categories.performance.auditRefs
  .filter(ref => ref.group === "load-opportunities" || ref.group === "diagnostics")
  .map(ref => ref.id);
for (const id of ids) {
  const a = r.audits[id];
  if (!a || a.score === 1 || a.scoreDisplayMode === "notApplicable") continue;
  console.log("---", a.title, "---", a.displayValue || "");
}
'
```

## Common root causes worth checking directly in code (faster than reading audits)

- **`loading="lazy"` on the actual LCP element.** Grep the template for the
  image/section that Lighthouse names as the LCP node (see breakdown output
  above) and confirm it isn't lazy-loaded. Above-the-fold hero/first-grid-row
  images should be `loading="eager"` (add `fetchpriority="high"` on the
  single most prominent one); everything below the fold should stay lazy.
- Render-blocking CSS/JS in `<head>`.
- Unminified or unused CSS/JS bundle size (`reduce-unused-css`,
  `reduce-unused-javascript`, `unminified-css`, `unminified-javascript`).
- Missing explicit `width`/`height` on `<img>` (CLS risk even if this repo's
  CLS is currently fine).

## Scoping across many generated pages

This repo's shop pages are generated from a handful of templates in
`scripts/build-shop.js` (shop index, product page, collection page, rakhi
page, rakhi collection page). A template-level bug - like the lazy-loading
issue found and fixed in `productCardHtml()` - affects every page built from
that template at once. When asked to audit "all pages," audit one
representative URL per template rather than every generated URL, unless a
specific page is suspected of having unique heavy content (lots of images,
video, etc.) that wouldn't show up in the representative sample.

After changing `scripts/build-shop.js`, rebuild with the `buildshop` skill
and re-run the audit to confirm the fix before committing.
