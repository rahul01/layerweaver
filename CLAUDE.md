# CLAUDE.md

Guidance for Claude Code sessions in this repo (layerweaver.com, a static site on GitHub Pages).
Other notes live in `.ai/plans/` and `.claude/commands/`.

## Working rules

Both partners (Rahul and Amar) work here with Claude Code. These rules come from past work and apply
to every session.

- **This repo is public, and GitHub Pages serves every file in it** (`.nojekyll`, so `.ai/` and
  `.claude/` too). Never commit secrets, customer details, costs, ad results or business decisions.
  Those go in the private dashboard repo (`../LayerWeaverDashboard`, e.g. `docs/`).
- **Push only when the person you're working with says so in that turn.** Committing locally is fine.
  Pull before you push (see below).
- **No em dashes or en dashes anywhere** (pages, copy, commits). Use a hyphen.
- **Links use `https://www.layerweaver.com`.** Never try switching the GitHub Pages custom domain to
  the bare domain: its HTTPS certificate covers www only, and the switch broke HTTPS on a test site
  for days (Sep 2026). Check certificates with `gh api repos/rahul01/layerweaver/pages -q .https_certificate`.
- **Customer-facing words:** no internal terms ("far states": name the places instead) and no
  material jargon ("PLA", "plastic"); answer material questions in chat.
- **Product copy:** short and concrete, 2-3 sentences about what it does and looks like, then bold
  spec lines (Includes / Size / Material). No flowery phrases, no emoji mid-sentence. Reference:
  "Light it up and watch the room glow. This 3D printed peacock sits on a hollow lattice globe that
  scatters warm tea-light glow through its cut-outs."
- **Show every Judge.me review.** Don't hide reviews (no new `EXCLUDED_REVIEW_IDS` entries).
- **Product photos with ChatGPT/Gemini filenames** are real photos cleaned up with AI, not renders.
- **Generated `shop/` output stays out of PRs** unless the build had `JUDGEME_API_TOKEN`: without
  it the build strips every rating. Merge, then press Rebuild site.
- **Preview locally with `npm run serve`** and open `http://localhost:8080/...`, not the HTML file
  directly (absolute paths and fetches break on `file://`).
- **Pages or Actions deploy failing?** Check https://www.githubstatus.com before digging in.
- Shared slash commands are in `.claude/commands/` (`/buildshop`, `/serve`, `/test`) and skills in
  `.claude/skills/` (`pagespeed`).

## Shop build and GitHub Actions

The shop pages are generated, not hand-written: `scripts/build-shop.js` fetches products from
Shopify's Storefront API and reviews from Judge.me, and writes `shop/` (product, collection,
account and index pages, `reviews-built.json`), `team/review/`, parts of the root `index.html`
(testimonials, hero rating) and `sitemap.xml`. The site goes live when those files are pushed to
`main` (GitHub Pages, legacy branch build from `/`).

Two ways to run it:

1. **Locally**: `npm run build-shop` (needs `JUDGEME_API_TOKEN` in `.env`, or it asks; without
   it the build warns and publishes no ratings). Commit the output as
   `chore: rebuild shop output - <what changed>` and push.
2. **GitHub Actions, "Rebuild shop"** (`.github/workflows/rebuild-shop.yml`): started from the
   ops dashboard (LayerWeaverDashboard, Tools tab -> Website -> Rebuild site, admins only) or
   from GitHub (Actions -> Rebuild shop -> Run workflow). **Manual only - there is deliberately
   no schedule.** It:
   - runs `node scripts/build-shop.js` with `REQUIRE_REVIEWS=true` and the repo secret
     `JUDGEME_API_TOKEN` - if Judge.me fails or returns no reviews, the build exits 1 and
     nothing is committed (otherwise every rating would vanish from the site);
   - commits only `shop`, `team/review`, `index.html` and `sitemap.xml`, as `github-actions[bot]`,
     message `chore: rebuild shop output (from dashboard - <reason>)`; no commit if nothing changed;
   - rebases on `main` before pushing (fails cleanly, asking to re-run, if a local rebuild was
     pushed meanwhile);
   - requests a Pages build explicitly (a push made with the workflow's own token may not
     trigger one);
   - runs one at a time (concurrency group `rebuild-shop`), 15-minute timeout.
   - then tells Bing which pages changed (IndexNow, `scripts/indexnow.js`): it waits for the Pages
     build, compares `sitemap.xml` with the commit before, and sends new, re-dated and removed URLs.
   Inputs: `reason` (run name and commit message) and `requested_by` (the dashboard username).

What this means when working here:

- **Pull before you push.** The robot's commits land on `main` at any time.
- **IndexNow** (Bing, Yandex, Naver, Seznam): the key file `44570e55cf71ad16ae460263c1b351cb.txt` at
  the root must stay (it is public by design). `.github/workflows/indexnow.yml` pings after a
  person pushes a changed `sitemap.xml`; run it by hand to submit every page. Dry run locally:
  `node scripts/indexnow.js --from HEAD~1`.
- **Use the workflow to publish data-only changes** (new product, photos, price, reviews in
  Shopify / Judge.me): no local build or commit needed - press Rebuild site.
- **Search snippets are edited in Shopify, not code.** A product's or collection's "Search engine
  listing" (Shopify admin -> the product/collection -> Search engine listing -> Edit) sets its
  `<title>`/`og:title` and meta description; then press Rebuild site. The build still applies
  the site rules (`seoPageTitle` / `seoMetaDescription` in `build-shop-utils.js`): a trailing
  "| LayerWeaver" is dropped and the brand re-added only if the title stays within 60
  characters; descriptions are whole sentences, 70-155 characters. When the fields are empty the
  build writes titles and descriptions from the product/collection name and text as before.
- **Template or code changes to `build-shop.js`** still need a local build to check the output;
  commit the script and the output together (or commit the script and run the workflow).
- The build needs only Node built-ins (no `npm install`), so keep it that way or add an
  install step to the workflow.
- `scripts/judgeme-review-replies.csv` (merchant replies, exported by hand from Judge.me) and
  `EXCLUDED_REVIEW_IDS` in the script are committed inputs - the workflow uses whatever is on
  `main`.
- Dashboard side: `routes/site-rebuild.js` there calls GitHub's API with a fine-grained token
  (`GITHUB_SITE_TOKEN`, this repo only, Actions read/write + Pages read). Changing the
  workflow's file name, inputs or step names means updating that route too.

## Fonts and icons

- Fonts are self-hosted in `fonts/` (`@font-face` at the top of `styles.css`; see `fonts/README.md`).
  Don't add Google Fonts links to pages.
- Icons keep Font Awesome's markup (`<i class="fa-solid fa-heart">`), but the CSS is `icons.css`,
  generated with only the icons in use. After using a new icon anywhere, run
  `node scripts/build-icons.js` (needs `npm install`) and commit `icons.css`;
  `tests/icons.unit.test.js` fails until you do.
