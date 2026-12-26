/**
 * build-shop-utils.js
 * Pure helpers used by scripts/build-shop.js, split out so they're importable
 * from tests without pulling in the Shopify fetch + file-write side effects
 * that run at the bottom of build-shop.js.
 */

function resizedImageUrl(url, width) {
  if (!url) return url;
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}width=${width}`;
}

// cropAspect (width / height): ask Shopify's CDN for a centre crop of that
// shape instead of the whole photo. See bannerImgAttrs() in build-shop.js.
function srcsetFor(url, widths, cropAspect) {
  if (!url) return url;
  const at = w => cropAspect ? croppedImageUrl(url, w, Math.round(w / cropAspect)) : resizedImageUrl(url, w);
  return widths.map(w => `${at(w)} ${w}w`).join(', ');
}

// A centre crop of exactly width x height, cut by Shopify's CDN. object-fit:
// cover also crops around the centre, so a crop no narrower than the box
// shows the same pixels as the full photo while sending fewer of them.
function croppedImageUrl(url, width, height) {
  if (!url) return url;
  return `${resizedImageUrl(url, width)}&height=${height}&crop=center`;
}

// width/height attributes for a Shopify image ({ width, height } from the
// Storefront API) requested at `requestedWidth`. They give the browser the
// photo's aspect ratio before it downloads, so the layout doesn't jump when it
// arrives. Shopify never upscales, so a request wider than the original comes
// back at the original size. Returns '' when the dimensions are unknown.
function imgDimAttrs(image, requestedWidth) {
  const w = image?.width, h = image?.height;
  if (!(w > 0 && h > 0)) return '';
  const width = Math.min(w, requestedWidth);
  return `width="${width}" height="${Math.round(width * h / w)}"`;
}

// `sizes` for an image cropped with object-fit: cover into a box. Cover scales
// the photo to fill the box, so the width the browser must download is the
// box width or, for a photo wider than the box's shape, box height x aspect.
// boxes: [{ maxWidth?, w, h }], narrowest media query first, the last one
// without maxWidth. aspect = image width / height (1 when unknown).
function coverSizes(aspect, boxes) {
  const a = aspect > 0 ? aspect : 1;
  return boxes.map(b => {
    const px = `${Math.ceil(Math.max(b.w, b.h * a))}px`;
    return b.maxWidth ? `(max-width: ${b.maxWidth}px) ${px}` : px;
  }).join(', ');
}

function escAttr(str) {
  return String(str).replace(/—/g, '-').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// Sentences of a plain text, each ending in . ! or ? (a final fragment
// without one gets a full stop, unless it ends in an emoji or other symbol:
// "Claim your cable with a cat. 🐾", not "🐾.").
// A sentence ends at . ! or ? followed by a space and a capital, digit or
// quote, so "1.5 inch" and "e.g. this" stay whole.
function sentencesOf(text) {
  return String(text || '').split(/(?<=[.!?])\s+(?=[A-Z0-9"“'‘(])/)
    .map(s => s.trim())
    .filter(s => /[A-Za-z0-9]/.test(s))
    .map(s => s.replace(/[\s,;:–—-]+$/, ''))
    .map(s => (/[.!?]["'”’)\]]*$/.test(s) || !/[\p{L}\p{N})\]"'”’]$/u.test(s) ? s : s + '.'));
}

// Sentences of descriptionText() output (one block per line, list items
// starting "• "). A line that ends in , ; : or a dash, or is followed by one
// starting in lowercase, carries on into the next ("tide," + "Built to keep"
// reads "tide, Built to keep"); every other line, and each "•" item, is closed
// as its own sentence, so list items don't run together.
function descriptionSentences(text) {
  const blocks = [];
  for (const line of String(text || '').split('\n').map(l => l.trim()).filter(Boolean)) {
    const prev = blocks[blocks.length - 1];
    if (prev !== undefined && !line.startsWith('•') && (/[,;:–-]$/.test(prev) || /^[a-z]/.test(line))) blocks[blocks.length - 1] = `${prev} ${line}`;
    else blocks.push(line);
  }
  return blocks.flatMap(b => b.split(/\s*•\s*/)).flatMap(sentencesOf);
}

// Meta description of whole sentences, never cut mid-sentence with "…".
// `text` is descriptionText() output or a plain sentence or two (see
// descriptionSentences). Takes as many leading sentences as fit in `max`
// together with `suffix` (e.g. "3D printed in Pune, India."). A first
// sentence too long on its own is cut at its last clause break (", " or " - ")
// and closed with a full stop. When the result is shorter than `min`, or
// `text` gives nothing usable, `fallback` sentences are appended.
function metaDescription(text, { suffix = '', fallback = '', min = 70, max = 155 } = {}) {
  const join = (...xs) => xs.filter(Boolean).join(' ');
  const budget = max - (suffix ? suffix.length + 1 : 0);
  const sentences = descriptionSentences(text);
  let body = '';
  for (const s of sentences) {
    const next = join(body, s);
    if (next.length > budget) break;
    body = next;
  }
  if (!body && sentences.length) {
    const first = sentences[0];
    const breaks = [...first.slice(0, budget).matchAll(/,\s|\s[-–—]\s/g)].map(m => m.index);
    const at = breaks.filter(i => i >= 40).pop();
    if (at) body = first.slice(0, at).trim() + '.';
  }
  let out = join(body, suffix);
  for (const s of sentencesOf(fallback)) {
    if (out.length >= min) break;
    if (join(out, s).length <= max) out = join(out, s);
  }
  return out;
}

// One title pattern site-wide: "<page> | LayerWeaver | Pune, India", shortened
// to "| Pune" and then to "<page> | LayerWeaver" to stay within 60 characters
// (Google cuts titles near there). A page name too long even for that is used
// alone, and the brand is left to Google's site name.
const TITLE_MAX = 60;
function pageTitle(name, max = TITLE_MAX) {
  const n = String(name).replace(/\s+/g, ' ').trim();
  const options = [`${n} | LayerWeaver | Pune, India`, `${n} | LayerWeaver | Pune`, `${n} | LayerWeaver`];
  return options.find(t => t.length <= max) || n;
}

// Shopify's own "Search engine listing" title (seo.title), when set, replaces
// the page name in the title. A brand typed at the end ("| LayerWeaver",
// "- LayerWeaver.com") is dropped first, so pageTitle() applies the same
// pattern and 60-character limit as on every other page.
function seoPageTitle(seoTitle, name) {
  const t = String(seoTitle || '').replace(/\s+/g, ' ').trim()
    .replace(/\s*[|:\-–—]\s*layer\s?weaver(\.com)?$/i, '').trim();
  return pageTitle(t || name);
}

// Shopify's "Search engine listing" description (seo.description), when set,
// is used instead of the product or collection text. It still goes through
// metaDescription() (whole sentences, 70-155 characters) and is topped up
// with `fallback` when short. Returns null when unset, so the caller builds
// its own description.
function seoMetaDescription(seoDescription, fallback = '') {
  const t = String(seoDescription || '').replace(/\s+/g, ' ').trim();
  return t ? metaDescription(t, { fallback }) : null;
}

// Related-product suggestions, scored from listing text alone (title + description) -
// no productType/collection/tag signal involved. Uses TF-IDF weighted cosine similarity:
// title words count 3x a description word, and words that are rare across the catalog
// (e.g. "octopus") count for more than words nearly every listing has (e.g. "keychain").
const RELATED_STOPWORDS = new Set(`a an the of for and or with to in on at from by is are this that these those
it its as your you perfect ideal great makes make made design designed feature features featuring
3d printed print piece pieces model models product unique style stylish add adds display`.split(/\s+/).filter(Boolean));

function tokenizeForSimilarity(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(w => w.length > 2 && !RELATED_STOPWORDS.has(w));
}

function buildSimilarityIndex(products) {
  const docs = products.map(p => {
    const weighted = new Map();
    for (const w of tokenizeForSimilarity(p.title)) weighted.set(w, (weighted.get(w) || 0) + 3);
    for (const w of tokenizeForSimilarity(p.description)) weighted.set(w, (weighted.get(w) || 0) + 1);
    return weighted;
  });

  const df = new Map();
  for (const doc of docs) {
    for (const w of doc.keys()) df.set(w, (df.get(w) || 0) + 1);
  }
  const n = products.length;
  const idf = new Map();
  for (const [w, count] of df) idf.set(w, Math.log((n + 1) / (count + 1)) + 1);

  const vectors = docs.map(doc => {
    const v = new Map();
    let normSq = 0;
    for (const [w, tf] of doc) {
      const weight = tf * (idf.get(w) || 1);
      v.set(w, weight);
      normSq += weight * weight;
    }
    return { v, norm: Math.sqrt(normSq) };
  });

  return vectors;
}

function cosineSimilarity(a, b) {
  if (a.norm === 0 || b.norm === 0) return 0;
  const [small, large] = a.v.size <= b.v.size ? [a, b] : [b, a];
  let dot = 0;
  for (const [w, weight] of small.v) {
    const otherWeight = large.v.get(w);
    if (otherWeight) dot += weight * otherWeight;
  }
  return dot / (a.norm * b.norm);
}

function productMinPrice(product) {
  const amount = parseFloat(product?.priceRange?.minVariantPrice?.amount);
  return Number.isFinite(amount) && amount > 0 ? amount : null;
}

// Smooth 0-1 similarity from the ratio between two prices (not their raw
// difference) - a ratio-based distance means ₹99 vs ₹149 (1.5x) reads as close
// as ₹990 vs ₹1490 (also 1.5x), which matches how price gaps actually feel to
// a shopper. Equal prices score 1; missing a price on either side scores 0.
function priceSimilarity(priceA, priceB) {
  if (priceA == null || priceB == null) return 0;
  const ratio = Math.max(priceA, priceB) / Math.min(priceA, priceB);
  return 1 / ratio;
}

// Ranks every other product against `product` by title/description text similarity,
// blended with how close the two products are priced. productType/collection are
// deliberately not used - two products can be textually unrelated yet share a
// Shopify category, and the reverse (genuinely similar products filed under
// different categories) happens too, so category isn't a reliable relevance signal
// here. Returns the top matches with a similarity score above `minScore`. Normally
// capped at `baseMax`, but matches ranked beyond that stay in (up to `hardMax`) when
// their score clears `highScore` - e.g. a tight-knit family like the 5 dino
// skeletons, where every member is each other's strongest match, isn't artificially
// trimmed to 5.
// `index` is a pre-built buildSimilarityIndex(allProducts) result, shared across
// every product's lookup so the O(n) TF-IDF pass only runs once per build.
function computeRelatedProducts(product, allProducts, index, { baseMax = 5, hardMax = 8, highScore = 0.5, minScore = 0.03, priceWeight = 0.04 } = {}) {
  const targetIdx = allProducts.findIndex(p => p.handle === product.handle);
  if (targetIdx === -1) return [];
  const targetVec = index[targetIdx];
  const targetPrice = productMinPrice(product);

  const scored = allProducts
    .map((p, i) => {
      if (p.handle === product.handle) return null;
      const textSim = cosineSimilarity(targetVec, index[i]);
      if (textSim < minScore) return null;
      // Price only re-ranks candidates that already qualify on text alone - it's
      // scaled by textSim itself so it can nudge a real match up or down (e.g. among
      // several dino skeletons, the ones priced closer to this one edge ahead) but
      // can never single-handedly promote a product with negligible text overlap
      // (e.g. an aquarium cave and a controller stand that happen to share a price).
      const priceSim = priceSimilarity(targetPrice, productMinPrice(p));
      const score = Math.min(1, textSim * (1 - priceWeight) * 0.85 + priceSim * priceWeight * textSim);
      return score >= minScore ? { product: p, score } : null;
    })
    .filter(Boolean)
    .sort((a, b) => b.score - a.score)
    .slice(0, hardMax)
    .filter((s, i) => i < baseMax || s.score >= highScore);

  return scored.map(s => s.product);
}

// Loading attributes for image `imageIndex` of homepage hero slide `slideIndex`. The first
// slide shows on load, so its images load eagerly; only its first image is fetchpriority="high"
// (the LCP candidate), so the browser doesn't split its bandwidth five ways. Later slides are lazy.
function heroSlideImageLoading(slideIndex, imageIndex) {
  if (slideIndex !== 0) return 'loading="lazy"';
  return imageIndex === 0 ? 'loading="eager" fetchpriority="high"' : 'loading="eager"';
}

// Shopify's updatedAt is a full ISO datetime; sitemap <lastmod> wants just the date.
function isoDateOnly(isoString) {
  return isoString ? isoString.slice(0, 10) : null;
}

// Google ignores <priority> and <changefreq>; it uses <lastmod> when it is accurate,
// so every URL gets a real lastmod (or none) and nothing else.
function buildSitemapXml(urls) {
  const entries = urls.map(u =>
    `  <url><loc>${u.loc}</loc>${u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : ''}</url>`
  ).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries}\n</urlset>\n`;
}

// Last commit date (YYYY-MM-DD) of a file in the repo, for the sitemap <lastmod> of
// hand-written pages. Needs full history: the Rebuild shop workflow checks out with
// fetch-depth 0 (blob-less), or every page would get the date of the latest commit.
// null when git is missing or the file has no history. exec is injectable for tests.
function gitLastModified(relPath, exec = defaultExec) {
  try {
    const out = String(exec(`git log -1 --format=%cs -- "${relPath}"`)).trim();
    return /^\d{4}-\d{2}-\d{2}$/.test(out) ? out : null;
  } catch { return null; }
}
function defaultExec(cmd) {
  return require('child_process').execSync(cmd, { cwd: require('path').join(__dirname, '..'), stdio: ['ignore', 'pipe', 'ignore'] });
}

// Collections worth listing in the sitemap: ones with products, and not out of season
// (offSeason handles keep their pages for old links but are not linked from the nav).
function sitemapCollections(collections, offSeason = []) {
  return collections.filter(c => (c.products || []).length > 0 && !offSeason.includes(c.handle));
}

// Product card href. The add-on variant (ADD_ON_COLLECTIONS) is passed in the fragment,
// not the query, so every card links the one canonical product URL; the product page
// reads #variant= as well as ?variant=.
function productCardHref(productsBase, handle, variantNumericId = null) {
  return `${productsBase}${handle}/${variantNumericId ? `#variant=${variantNumericId}` : ''}`;
}

// JSON-LD for a product listing page (/shop/ and each collection): a CollectionPage
// that is part of the homepage's WebSite node, with its BreadcrumbList and an
// ItemList of the product URLs in grid order. crumbs: [{ name, url }], Home first.
function listingPageGraph({ siteUrl, url, name, description, crumbs, productUrls }) {
  const pageId = `${url}#webpage`;
  const graph = [
    {
      '@type': 'CollectionPage',
      '@id': pageId,
      url,
      name,
      ...(description ? { description } : {}),
      isPartOf: { '@id': `${siteUrl}/#website` },
      breadcrumb: { '@id': `${url}#breadcrumb` },
      ...(productUrls.length ? { mainEntity: { '@id': `${url}#products` } } : {}),
    },
    {
      '@type': 'BreadcrumbList',
      '@id': `${url}#breadcrumb`,
      itemListElement: crumbs.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.name, item: c.url })),
    },
  ];
  if (productUrls.length) {
    graph.push({
      '@type': 'ItemList',
      '@id': `${url}#products`,
      numberOfItems: productUrls.length,
      itemListElement: productUrls.map((u, i) => ({ '@type': 'ListItem', position: i + 1, url: u })),
    });
  }
  return { '@context': 'https://schema.org', '@graph': graph };
}

// JSON for a <script type="application/ld+json"> block: "<" escaped so text from
// Shopify (a title or description with "</script>") cannot end the block early.
function jsonLdScriptContent(data) {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}

// Homepage "What our customers say" carousel: best reviews first. What a
// review says matters most (words written, up to 50), a customer photo adds
// 15, each missing star costs 20; ties go to the newer review. A one-word
// "Great" or a three-word line with a photo sinks below a real story.
function testimonialScore(review, hasPhoto) {
  const words = String(review.body || '').trim().split(/\s+/).filter(Boolean).length;
  return Math.min(words, 50) + (hasPhoto ? 15 : 0) - (5 - (review.rating || 0)) * 20;
}

function rankTestimonials(reviews, hasPhoto = () => false) {
  return reviews
    .map(r => ({ r, score: testimonialScore(r, hasPhoto(r)), at: new Date(r.created_at || 0).getTime() }))
    .sort((a, b) => b.score - a.score || b.at - a.at)
    .map(x => x.r);
}

// ── Google product data (Oct 25, 2026) ───────────────────────────────────────
// Shipping and returns as Google's merchant-listing structured data and the
// Merchant Center feed expect them. Facts, keep in step with the site:
// - shipping: flat ₹49 anywhere in India below ₹299, free from ₹299 (shipping
//   policy; the cart, made to order in 1-2 days, then
//   3-7 days in transit ("usually arrives in 4-9 days" across India).
// - returns: 7 days from delivery for damaged or wrong items, personalised ones
//   included (return-and-exchange-policy); replacement or full refund, and we pay
//   the courier when the item comes back. No change-of-mind returns on any item.
//   Google has no "damaged or wrong only" category, so this is a 7-day window with
//   the policy page linked (Dec 5, 2026).
const SHIPPING_FEE = 49;
const FREE_SHIPPING_FROM = 299;
const HANDLING_DAYS = [1, 2];
// While the holiday notice is on (/holiday.js) every order ships on the ship date, so the
// handling time in structured data and the feed is the days until then (a later rebuild
// goes back to 1-2 by itself). today = an IST date, for tests.
function handlingDays(today) {
  const { HOLIDAY, active, istToday } = require('../holiday.js');
  const t = today || istToday();
  if (!active(t)) return HANDLING_DAYS;
  const d = Math.max(1, Math.round((Date.parse(HOLIDAY.shipDate) - Date.parse(t)) / 86_400_000));
  return [d, d];
}
// Courier days after we ship (Delhivery, from real delivered orders): 2-3 Pune/Mumbai up to 5-6 rest
// of India. With HANDLING_DAYS (1-2) that is the 3 to 8 days order-to-door the site promises.
const TRANSIT_DAYS = [2, 6];
const RETURN_DAYS = 7;
const RETURN_POLICY_URL = 'https://www.layerweaver.com/return-and-exchange-policy/';
// One policy for every product (the homepage Organization JSON-LD carries the same one).
const MERCHANT_RETURN_POLICY = Object.freeze({
  '@type': 'MerchantReturnPolicy',
  applicableCountry: 'IN',
  returnPolicyCategory: 'https://schema.org/MerchantReturnFiniteReturnWindow',
  merchantReturnDays: RETURN_DAYS,
  returnMethod: 'https://schema.org/ReturnByMail',
  returnFees: 'https://schema.org/FreeReturn',
  refundType: 'https://schema.org/FullRefund',
  merchantReturnLink: RETURN_POLICY_URL,
});

function shippingPriceFor(price) {
  return Number(price) >= FREE_SHIPPING_FROM ? 0 : SHIPPING_FEE;
}

function isPersonalised(product) {
  const text = `${product.title || ''} ${(product.tags || []).join(' ')}`;
  return /personali[sz]|custom[- ]made|nameplate|name plate/i.test(text);
}

// Age warning (Oct 31, 2026): a small plain line on these product pages only,
// never a "safe for kids" claim. One list - add or remove a handle to change it.
// Not on keychains, clickers, lamps, lanterns, pen pots, bookmarks, aquarium
// items, name plates or gift cards. Bird Ocarina is left out on purpose: the
// "Not for mouth use" line would contradict the product.
const AGE_WARNING = 'Not for children under 5: small parts. Adult supervision recommended.';
const AGE_WARNING_HANDLES = new Set([
  't-rex-skeleton', 'articulated-stegosaurus-skeleton', 'articulated-brachiosaurus-skeleton',
  'articulated-velociraptor-skeleton', 'articulated-triceratops-skeleton', 'articulated-pteranodon-skeleton',
  'articulated-spinosaurus-skeleton', 'articulated-dilophosaurus-skeleton', 'articulated-wooly-mammoth',
  'cone-fidget', 'infinity-cube', 'articulated-octopus', 'articulated-cute-spider',
  'tree-articulated-legs', 'pumpkin-articulated-legs', 'pineapple-articulated-legs',
  'panda-figurine', 'cute-wobble-penguin-desk-toy', 'floating-cat', 'tetris-balance-game',
  'uno-box', 'bird-ocarina', 'night-dragon',
]);
function ageWarningFor(handle) {
  return AGE_WARNING_HANDLES.has(handle) ? AGE_WARNING : '';
}

// Stable id of a Judge.me photo: the image file name without size/format suffix and query
// ("1787421355__1787421337916-86055" from ".../1787421355__1787421337916-86055__original.jpg?width=160").
function photoId(urls) {
  const u = urls?.original || urls?.huge || urls?.compact || '';
  const base = String(u).split('?')[0].split('/').pop().replace(/\.[a-z0-9]+$/i, '');
  return base.replace(/__[a-z]+$/i, '');
}

// Customer photos for the gallery row (Oct 31, 2026, curated): only the photos listed in
// shop/customer-photo-picks.json for this product, in file order, at most `max`. Photos are
// matched by photoId() against the product's real Judge.me pictures (not hidden, with a
// thumb); an unknown id is skipped. No picks, or none found, gives []. Raw values; the
// caller escapes them.
function curatedCustomerPhotos(reviews, pickIds, max = 3) {
  const byId = new Map();
  for (const r of reviews || []) {
    for (const p of r.pictures || []) {
      if (p.hidden || !p.urls?.compact) continue;
      const id = photoId(p.urls);
      if (id && !byId.has(id)) byId.set(id, { id, thumb: p.urls.compact, full: p.urls.original || p.urls.huge || p.urls.compact, rating: r.rating, name: r.reviewer?.name || 'Customer', body: r.body || '' });
    }
  }
  return (Array.isArray(pickIds) ? pickIds : []).map(id => byId.get(id)).filter(Boolean).slice(0, max);
}

// "Photos from customers" row markup. photos from curatedCustomerPhotos(); alt = the alt
// text / label. Ends with a "See all reviews" link to the reviews section (#customer-reviews,
// the page script expands a collapsed list and scrolls, honouring scroll-margin-top). Empty string when there are no photos.
function customerPhotosHtml(photos, alt) {
  if (!photos.length) return '';
  const a = escAttr(alt);
  return `<div class="customer-photos">
                        <p class="customer-photos-label">Photos from customers</p>
                        <div class="customer-photos-row">
                        ${photos.map(p => `<button type="button" class="review-strip-photo customer-photo" data-full="${escAttr(p.full)}" data-rating="${p.rating}" data-name="${escAttr(p.name)}" data-body="${escAttr(p.body)}" aria-label="${a}">
                            <img src="${escAttr(p.thumb)}" alt="${a}" width="72" height="72" loading="lazy">
                        </button>`).join('\n                        ')}
                        <a href="#customer-reviews" class="customer-photos-all" data-own-scroll>See all reviews</a>
                        </div>
                    </div>`;
}

// The size a product's Shopify description already states, for the "Product details"
// box (Oct 31, 2026). Conservative: only a "Size:", "Dimensions:" or (at the start of
// its own line) "Length:" label counts; the value runs across " | " pieces until the
// next known label (Material, Great for, Feature, ...) or a double space + "Label:";
// it must hold a digit and be short, else null. Never invents a size.
function parseSize(descriptionHtml) {
  if (!descriptionHtml) return null;
  const text = String(descriptionHtml)
    .replace(/<\/(p|div|li|h\d)>|<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '')
    .replace(/&nbsp;|\u00a0/g, ' ').replace(/&times;/g, '×').replace(/&amp;/g, '&').replace(/&#39;|&apos;/g, "'");
  const STOP = /^(material|great for|feature|use|includes|type|finish|fully|fits|colou?r|weight|note)\b/i;
  const cut = x => x.split(/\s{2,}[A-Za-z][A-Za-z ]*\s*:/)[0];
  for (const line of text.split('\n')) {
    const segs = line.split('|').map(x => x.trim());
    for (let i = 0; i < segs.length; i++) {
      const m = segs[i].match(/^(size|dimensions|length)\s*:\s*(.*)$/i);
      if (!m || (/^length$/i.test(m[1]) && i !== 0)) continue;
      const parts = [cut(m[2])];
      for (let j = i + 1; j < segs.length && segs[j] && !STOP.test(segs[j]); j++) parts.push(cut(segs[j]));
      let v = parts.map(x => x.trim()).filter(Boolean).join(', ')
        .replace(/\s+/g, ' ').replace(/\s+:/g, ':').replace(/[\s,;.]+$/, '').trim();
      if (/^length$/i.test(m[1])) v = `Length ${v}`;
      if (v && /\d/.test(v) && v.length <= 120) return v;
    }
  }
  return null;
}

// Size for the Product details box: the Shopify metafield custom.size (fetched as
// product.sizeField) wins; until it is filled, the size parsed from the description
// (parseSize). fallback=false makes the metafield the only source.
function sizeFor(product, { fallback = true } = {}) {
  const fromField = String(product?.sizeField?.value ?? '').trim();
  if (fromField) return fromField;
  return fallback ? parseSize(product?.descriptionHtml) : null;
}

// schema.org OfferShippingDetails + MerchantReturnPolicy for one offer.
function offerShippingAndReturns(price, { today } = {}) {
  return {
    shippingDetails: shippingDetailsNode(price, today),
    hasMerchantReturnPolicy: { ...MERCHANT_RETURN_POLICY },
  };
}

function shippingDetailsNode(price, today) {
  const handling = handlingDays(today);
  const days = ([min, max]) => ({ '@type': 'QuantitativeValue', minValue: min, maxValue: max, unitCode: 'DAY' });
  return {
    '@type': 'OfferShippingDetails',
    shippingRate: { '@type': 'MonetaryAmount', value: shippingPriceFor(price).toFixed(2), currency: 'INR' },
    shippingDestination: { '@type': 'DefinedRegion', addressCountry: 'IN' },
    deliveryTime: { '@type': 'ShippingDeliveryTime', handlingTime: days(handling), transitTime: days(TRANSIT_DAYS) },
  };
}

// The same shipping and returns, written once per page: a product with many
// variants repeated both in every Offer (~13 KB on ghost-balloon-lamp). Returns
// { nodes, extras }: nodes go in the page's @graph (one return policy, and one
// shipping node per shipping rate the prices need: free and/or paid); extras(price)
// gives an Offer the @id references to them.
function sharedShippingAndReturns(prices, { pageUrl, today } = {}) {
  const returnsId = `${pageUrl}#return-policy`;
  const shipId = price => `${pageUrl}#shipping-${shippingPriceFor(price) === 0 ? 'free' : 'paid'}`;
  const byId = new Map();
  for (const price of prices) {
    if (!byId.has(shipId(price))) byId.set(shipId(price), { '@id': shipId(price), ...shippingDetailsNode(price, today) });
  }
  return {
    nodes: [{ '@id': returnsId, ...MERCHANT_RETURN_POLICY }, ...byId.values()],
    extras: price => ({ shippingDetails: { '@id': shipId(price) }, hasMerchantReturnPolicy: { '@id': returnsId } }),
  };
}

// "Red / None" reads "Red": an add-on option left off ("None") isn't part of a
// variant's name, in structured data or in alt text. All "None" gives ''.
function variantLabel(title) {
  return String(title ?? '').split(' / ').filter(x => !/^none$/i.test(x.trim())).join(' / ');
}

// Google product category for the feed, from the category set on the product in
// Shopify. Shopify's taxonomy grew out of Google's, so most paths match one in
// Google's list exactly; a deeper Shopify path ("Lamps > Table Lamps") takes the
// nearest ancestor Google has. taxonomy: Map of "A > B > C" -> id
// (parseGoogleTaxonomy). category: Shopify's { name, ancestors: [{ name }] },
// ancestors nearest first. Returns the id, or null (no category, "Uncategorized").
const TAXONOMY_RENAMES = { 'Fish & Aquatic Supplies': 'Fish Supplies', 'Aquarium Decors': 'Aquarium Decor' };
function parseGoogleTaxonomy(text) {
  const map = new Map();
  for (const line of String(text).split('\n')) {
    const m = line.match(/^(\d+) - (.+)$/);
    if (m) map.set(m[2].trim(), Number(m[1]));
  }
  return map;
}
function googleProductCategory(category, taxonomy) {
  if (!category?.name) return null;
  const path = [...(category.ancestors || []).map(a => a.name).reverse(), category.name].map(n => TAXONOMY_RENAMES[n] || n);
  for (let n = path.length; n > 0; n--) {
    const id = taxonomy.get(path.slice(0, n).join(' > '));
    if (id) return id;
  }
  return null;
}

// Plain text of a Shopify description for structured data and the feed.
// Shopify's own `description` field drops the HTML without spacing, so blocks
// run together ("...collectors.Feature: ..."). Here every paragraph, line
// break and list item becomes its own line; list items start with "• ".
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', ndash: '-', mdash: '-', hellip: '...', bull: '•' };
function descriptionText(html, fallback = '') {
  if (!html) return String(fallback || '').replace(/—/g, '-').trim();
  const text = html
    .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<li[^>]*>/gi, '\n• ')
    .replace(/<br\b[^>]*>|<\/(p|div|li|ul|ol|h[1-6]|tr|blockquote)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
    .replace(/&#x([\da-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m)
    .replace(/—/g, '-');
  return text.split('\n')
    .map(l => l.replace(/[ \t ]+/g, ' ').trim())
    .filter(l => l && l !== '•')
    .join('\n');
}

// Shopify option names that map to a schema.org property Google reads in
// ProductGroup.variesBy ("Color", "balloon color", "Size"). Other options (an
// add-on, a game, a shape) still make distinct variants; they just aren't
// named in variesBy. Returns { optionName: prop } for one product's options;
// a property two options claim (a bundle's "Ghost lamp (balloon color)" and
// "T-rex skeleton (Color)") is ambiguous and left out.
const VARIES_BY = [[/\bcolou?rs?\b/i, 'color'], [/\bsizes?\b/i, 'size'], [/\bmaterials?\b/i, 'material'], [/\bpatterns?\b/i, 'pattern']];
function variesByMap(optionNames) {
  const props = optionNames.map(n => VARIES_BY.find(([re]) => re.test(n))?.[1]);
  const map = {};
  optionNames.forEach((n, i) => {
    if (props[i] && props.filter(p => p === props[i]).length === 1) map[n] = props[i];
  });
  return map;
}

// Product structured data (Google merchant listings + product snippets).
// Google's merchant listings need an Offer (AggregateOffer counts only for
// snippets), and its pattern for variants on one page is a ProductGroup whose
// hasVariant lists one Product + Offer per variant, each at a URL that
// preselects it (?variant=<id>, read by the product page).
// p: { name, description, url, groupId, images, aggregateRating, hasVariants,
//      variants: [{ id, title, price, currency, available, image, options: [{ name, value }] }],
//      offerExtras: price => ({...}) | undefined, withOffers }
// withOffers false (contact-only products, no price on the page) leaves the
// offers out; the node is then dropped unless it carries a rating, since a
// Product needs offers, a review or a rating to be valid.
function productJsonLd(p) {
  const brand = { '@type': 'Brand', name: 'LayerWeaver' };
  const rating = p.aggregateRating ? { aggregateRating: p.aggregateRating } : {};
  const offer = (v, url) => ({
    '@type': 'Offer',
    price: Number(v.price).toFixed(2),
    priceCurrency: v.currency,
    availability: v.available ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
    url,
    ...(p.offerExtras ? p.offerExtras(v.price) : {}),
  });
  if (p.withOffers === false && !p.aggregateRating) return null;
  const offers = v => (p.withOffers === false ? {} : { offers: offer(v, p.hasVariants ? `${p.url}?variant=${v.id}` : p.url) });
  if (!p.hasVariants) {
    const v = p.variants[0];
    return { '@type': 'Product', '@id': `${p.url}#product`, name: p.name, description: p.description, url: p.url, image: p.images, brand, sku: v.id, ...rating, ...offers(v) };
  }
  const propOf = variesByMap([...new Set(p.variants.flatMap(v => (v.options || []).map(o => o.name)))]);
  const varies = [...new Set(Object.values(propOf))];
  return {
    '@type': 'ProductGroup',
    '@id': `${p.url}#product`,
    name: p.name,
    description: p.description,
    url: p.url,
    image: p.images,
    brand,
    productGroupID: p.groupId,
    ...(varies.length ? { variesBy: varies.map(prop => `https://schema.org/${prop}`) } : {}),
    ...rating,
    hasVariant: p.variants.map(v => {
      const props = {};
      for (const o of v.options || []) if (propOf[o.name]) props[propOf[o.name]] = o.value;
      const label = (v.options || []).length ? variantLabel(v.options.map(o => o.value).join(' / ')) : v.title;
      return {
        '@type': 'Product',
        name: label ? `${p.name} - ${label}` : p.name,
        sku: v.id,
        image: v.image || p.images[0],
        ...props,
        ...offers(v),
      };
    }),
  };
}

const xmlEsc = s => String(s ?? '')
  .replace(/—/g, '-')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// Left out of every product feed (Google, OpenAI): the Chill Guy lamp until its 3D
// model licence is in place, and items based on other companies' characters
// (Cubone, The Mask), which can be flagged as counterfeit.
const GOOGLE_FEED_EXCLUDE = ['chill-guy-lamp', 'cubone-keychain', 'the-mask-wooden-loki-mask'];

// Google Merchant Center product feed (RSS 2.0 with the g: namespace). The
// build writes one item per product, at the price its page shows first (the
// first variant in stock); groupId and color are optional, for a future
// per-variant feed. Items:
// { id, groupId, title, description, link, imageLink, extraImages, price
// (number, INR), available, color, productType, googleCategory (id) }. Custom 3D prints have no GTIN/MPN, so
// identifier_exists is "no" and the brand is LayerWeaver.
function buildGoogleFeedXml(items, { siteUrl, title = 'LayerWeaver products', today } = {}) {
  const handling = handlingDays(today);
  const tag = (name, value) => (value === undefined || value === null || value === '' ? '' : `\n      <${name}>${xmlEsc(value)}</${name}>`);
  const entries = items.map(it => `    <item>${tag('g:id', it.id)}${tag('g:item_group_id', it.groupId)}${tag('g:title', it.title)}${tag('g:description', it.description)}${tag('g:link', it.link)}${tag('g:image_link', it.imageLink)}${(it.extraImages || []).slice(0, 10).map(u => tag('g:additional_image_link', u)).join('')}${tag('g:availability', it.available ? 'in_stock' : 'out_of_stock')}${tag('g:price', `${Number(it.price).toFixed(2)} INR`)}${tag('g:brand', 'LayerWeaver')}${tag('g:condition', 'new')}${tag('g:identifier_exists', 'no')}${tag('g:product_type', it.productType)}${tag('g:google_product_category', it.googleCategory)}${tag('g:color', it.color)}
      <g:shipping>
        <g:country>IN</g:country>
        <g:price>${shippingPriceFor(it.price).toFixed(2)} INR</g:price>
        <g:min_handling_time>${handling[0]}</g:min_handling_time>
        <g:max_handling_time>${handling[1]}</g:max_handling_time>
        <g:min_transit_time>${TRANSIT_DAYS[0]}</g:min_transit_time>
        <g:max_transit_time>${TRANSIT_DAYS[1]}</g:max_transit_time>
      </g:shipping>
    </item>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">\n  <channel>\n    <title>${xmlEsc(title)}</title>\n    <link>${xmlEsc(siteUrl)}</link>\n    <description>${xmlEsc(title)}</description>\n${entries}\n  </channel>\n</rss>\n`;
}

// A page left at an old product address after its handle changed (GitHub Pages
// has no server redirects): sends people and search engines to the new page.
// target: the new absolute URL.
function redirectPageHtml(target) {
  const t = escAttr(target);
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Moved</title>
<meta name="robots" content="noindex">
<link rel="canonical" href="${t}">
<meta http-equiv="refresh" content="0; url=${t}">
<script>location.replace(${JSON.stringify(target).replace(/</g, '\\u003c')});</script>
</head>
<body><p>This page has moved: <a href="${t}">${t}</a></p></body>
</html>
`;
}

// Homepage best sellers and price tiles: eligible products in best-selling order
// (ranked = handles from Shopify, best first). Unranked products follow, in given order.
function rankProducts(ranked, products, isEligible) {
  const at = new Map(ranked.map((h, i) => [h, i]));
  return products.filter(isEligible)
    .sort((a, b) => (at.has(a.handle) ? at.get(a.handle) : ranked.length) - (at.has(b.handle) ? at.get(b.handle) : ranked.length));
}

// Every variant costs less than the limit, so "under ₹500" holds whichever one is picked.
function isUnderPrice(product, limit) {
  return parseFloat(product.priceRange.maxVariantPrice.amount) < limit;
}

module.exports = { rankProducts, isUnderPrice, GOOGLE_FEED_EXCLUDE, heroSlideImageLoading, listingPageGraph, jsonLdScriptContent, descriptionText, productJsonLd, resizedImageUrl, srcsetFor, croppedImageUrl, imgDimAttrs, coverSizes, escAttr, metaDescription, pageTitle, seoPageTitle, seoMetaDescription, isoDateOnly, buildSitemapXml, gitLastModified, sitemapCollections, productCardHref, buildSimilarityIndex, computeRelatedProducts, testimonialScore, rankTestimonials, shippingPriceFor, isPersonalised, offerShippingAndReturns, sharedShippingAndReturns, variantLabel, parseGoogleTaxonomy, googleProductCategory, MERCHANT_RETURN_POLICY, buildGoogleFeedXml, ageWarningFor, AGE_WARNING_HANDLES, handlingDays, parseSize, sizeFor, photoId, curatedCustomerPhotos, customerPhotosHtml, redirectPageHtml };
