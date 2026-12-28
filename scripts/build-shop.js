#!/usr/bin/env node
/**
 * build-shop.js
 * Fetches products from Shopify Storefront API and generates static HTML pages.
 * Run via GitHub Actions or locally: node scripts/build-shop.js
 */

const fs = require('fs');
const path = require('path');
const LWPromise = require('../shop/promise-row.js');
const LWHoliday = require('../holiday.js');
const { openAiFeedRows, validateRows } = require('./openai-feed');
const { holidayBarHtml } = require('./apply-holiday-notice.js');
const { GOOGLE_FEED_EXCLUDE, heroSlideImageLoading, listingPageGraph, jsonLdScriptContent, descriptionText, productJsonLd, resizedImageUrl, srcsetFor, croppedImageUrl, imgDimAttrs, coverSizes, escAttr, metaDescription, pageTitle, seoPageTitle, seoMetaDescription, isoDateOnly, buildSitemapXml, gitLastModified, sitemapCollections, productCardHref, buildSimilarityIndex, computeRelatedProducts, rankTestimonials, isPersonalised, sharedShippingAndReturns, variantLabel, parseGoogleTaxonomy, googleProductCategory, buildGoogleFeedXml, ageWarningFor, parseSize, sizeFor, curatedCustomerPhotos, customerPhotosHtml, redirectPageHtml, rankProducts, isUnderPrice } = require('./build-shop-utils');

// Load .env (if present) without adding a dotenv dependency.
const envPath = path.join(__dirname, '..', '.env');
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, 'utf8').split('\n')) {
    const match = line.match(/^\s*([\w.-]+)\s*=\s*(.*)?\s*$/);
    if (!match) continue;
    const key = match[1];
    let value = (match[2] || '').trim();
    if (/^".*"$/.test(value) || /^'.*'$/.test(value)) value = value.slice(1, -1);
    if (!(key in process.env)) process.env[key] = value;
  }
}

const SHOPIFY_DOMAIN = 'shop.layerweaver.com';
const STOREFRONT_TOKEN = process.env.SHOPIFY_STOREFRONT_TOKEN || '7f0eafeb115e99a4a917e044a1fb4125';
let JUDGEME_TOKEN = process.env.JUDGEME_API_TOKEN || '';
const JUDGEME_SHOP = 'ntpjuk-fp.myshopify.com';
const JUDGEME_REVIEW_UUID = 'f101c8b2-8f4d-4a3a-9acb-d51832084fe8';
// Reviews hidden from the build without touching Judge.me itself — e.g. while
// waiting on a customer to update/remove a review about a shipping issue.
// Remove the ID once resolved so the review comes back automatically.
const EXCLUDED_REVIEW_IDS = new Set([]);
const SITE_URL = 'https://www.layerweaver.com';
// Google Merchant Center feed (Oct 25, 2026). Excluded: the Chill Guy lamp
// until its 3D model licence is in place, and items based on other
// companies' characters (Cubone, The Mask), which Google can flag as
// counterfeit. The test feed's 5 products go to Merchant Center first (www
// product pages, checkout on shop.layerweaver.com).
const GOOGLE_FEED_TEST = ['ghost-balloon-lamp', 'sardine-fishbone-jewelry-organizer', 'octopus-table-lamp', 'kumiko-tea-light-lantern', 'ghost-lamp-t-rex-gift-set'];
const BUILD_VER = Date.now();

// Product cards: a 3-column grid (about 380px) on desktop, 2-3 columns on
// tablets, half the screen on phones (image left, text right).
const IMG_WIDTH_GRID = 400;
const IMG_WIDTH_GRID_SRCSET = [200, 300, 400, 600, 800];
const IMG_WIDTH_GRID_SIZES = '(max-width: 480px) 50vw, (max-width: 768px) 48vw, 380px';
// Gallery thumbnails are 72x72 (cover): 160px is sharp on 2x screens.
const IMG_WIDTH_THUMB = 160;
const IMG_WIDTH_THUMB_RAIL = 300;
const IMG_WIDTH_MAIN = 1600;
const IMG_WIDTH_MAIN_SRCSET = [400, 600, 800, 1100, 1600];
const IMG_WIDTH_MAIN_SIZES = '(max-width: 768px) calc(100vw - 40px), 550px';
// Collage cells (shop/collection banner, homepage carousel) are cropped with
// cover; sizes come from coverSizes() per photo. See bannerImgAttrs().
const IMG_WIDTH_BANNER = 400;
const IMG_WIDTH_BANNER_SRCSET = [150, 200, 300, 400, 600, 800];
const IMG_WIDTH_OG = 1200;

async function fetchCollectionsUnfiltered() {
  const query = `{
    collections(first: 50, sortKey: TITLE) {
      edges {
        node {
          handle title description descriptionHtml updatedAt
          seo { title description }
          image { url }
          products(first: 50) {
            edges {
              node {
                id title handle tags description isGiftCard
                priceRange {
                  minVariantPrice { amount currencyCode }
                  maxVariantPrice { amount currencyCode }
                }
                images(first: 5) { edges { node { url altText width height } } }
                options { name optionValues { name swatch { color } } }
                variants(first: 20) {
                  edges {
                    node {
                      id title
                      selectedOptions { name value }
                      price { amount currencyCode }
                      availableForSale
                      image { url altText width height }
                      requiresComponents
                    }
                  }
                }
              }
            }
          }
        }
      }
    }
  }`;

  const res = await fetch(`https://${SHOPIFY_DOMAIN}/api/2025-01/graphql.json`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Shopify-Storefront-Access-Token': STOREFRONT_TOKEN,
    },
    body: JSON.stringify({ query }),
  });

  const data = await res.json();
  if (data.errors) throw new Error(JSON.stringify(data.errors));

  return data.data.collections.edges.map(e => ({
    ...e.node,
    products: e.node.products.edges.map(pe => pe.node),
  }));
}

async function fetchCollections() {
  const collections = await fetchCollectionsUnfiltered();

  // Meta-only collections exist in Shopify purely as Meta ad product sets
  // (price bands, tiny niche sets) - no nav chip, page or sitemap entry here.
  // Plan: LayerWeaverDashboard/meta/categoriesmeta-full.md
  const HIDDEN_COLLECTIONS = [
    'all-products',
    'gifts-under-300',
    'high-value',
    'car-die-cast-lovers',
  ];
  const ORDER = [
    'christmas',
    'halloween',
    'diwali',
    'lamps-and-lighting',
    'lamps-and-decor',              // Home Decor
    'gifts-for-her',
    'made-for-you',                 // Personalized & Name Gifts
    'toys-games-and-desk-buddies',  // Cute Animals & Desk Buddies
    'articulated-fidgets',          // Fidgets & Clickers
    'dino-skeletons',               // Dinosaurs & Prehistoric
    'gamers-and-geek-gifts',
    'plants-and-nature',
    'keychains-pocket-charms',
    'page-pals',                    // Desk & Stationery
    'yarn-and-threads',
    'aquarium-tech-and-accessories',
    'bundles',
  ];

  collections.sort((a, b) => {
    const ai = ORDER.indexOf(a.handle);
    const bi = ORDER.indexOf(b.handle);
    if (ai === -1 && bi === -1) return 0;
    if (ai === -1) return 1;
    if (bi === -1) return -1;
    return ai - bi;
  });

  return collections.filter(c => !HIDDEN_COLLECTIONS.includes(c.handle));
}

async function fetchProducts() {
  const query = `
    query getProducts($cursor: String) {
      products(first: 50, after: $cursor) {
        pageInfo { hasNextPage endCursor }
        edges {
          node {
            id title handle tags productType description descriptionHtml updatedAt isGiftCard
            seo { title description }
            category { name ancestors { name } }
            sizeField: metafield(namespace: "custom", key: "size") { value }
            priceRange {
              minVariantPrice { amount currencyCode }
              maxVariantPrice { amount currencyCode }
            }
            images(first: 20) {
              edges { node { url altText width height } }
            }
            media(first: 50) {
              edges {
                node {
                  mediaContentType
                  alt
                  ... on Video {
                    sources { url mimeType }
                    previewImage { url }
                  }
                  ... on ExternalVideo {
                    embeddedUrl
                    host
                    previewImage { url }
                  }
                  ... on MediaImage {
                    image { url altText width height }
                  }
                }
              }
            }
            options {
              name
              optionValues { name swatch { color } }
            }
            variants(first: 20) {
              edges {
                node {
                  id title
                  selectedOptions { name value }
                  price { amount currencyCode }
                  availableForSale
                  image { url altText width height }
                  requiresComponents
                  components(first: 20) {
                    edges {
                      node {
                        quantity
                        productVariant {
                          id title
                          image { url altText width height }
                          product { title handle }
                        }
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }
    }`;

  const products = [];
  let cursor = null;

  do {
    const res = await fetch(`https://${SHOPIFY_DOMAIN}/api/2025-01/graphql.json`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Shopify-Storefront-Access-Token': STOREFRONT_TOKEN,
      },
      body: JSON.stringify({ query, variables: { cursor } }),
    });

    const data = await res.json();
    if (data.errors) throw new Error(JSON.stringify(data.errors));

    const page = data.data.products;
    products.push(...page.edges.map(e => e.node));
    cursor = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null;
    console.log(`  Fetched ${products.length} products so far…`);
  } while (cursor);

  return products;
}

// Handles by all-time sales, best first (the homepage's best sellers).
async function fetchBestSellingHandles() {
  const res = await fetch(`https://${SHOPIFY_DOMAIN}/api/2025-01/graphql.json`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Shopify-Storefront-Access-Token': STOREFRONT_TOKEN },
    body: JSON.stringify({ query: '{ products(first: 250, sortKey: BEST_SELLING) { nodes { handle } } }' }),
  });
  const data = await res.json();
  if (data.errors) throw new Error(JSON.stringify(data.errors));
  return data.data.products.nodes.map(n => n.handle);
}

function getNumericId(gid) {
  return gid.split('/').pop();
}

async function promptForJudgemeToken() {
  const readline = require('readline/promises');
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    return (await rl.question('Enter Judge.me private API token (leave blank to skip reviews): ')).trim();
  } finally {
    rl.close();
  }
}

function hasVisiblePicture(review) {
  return (review.pictures || []).some(p => !p.hidden && p.urls?.compact);
}

// When the same person has left multiple reviews on a product (e.g. a repeat
// buyer reviewing separate orders), only their most recent one shows in the
// default view - older ones are flagged `isOlderRepeat` so reviewCardHtml()
// tucks them behind the "Show all reviews" expander instead of dropping them.
function markOlderRepeatReviews(reviews) {
  const latestByName = new Map();
  for (const r of reviews) {
    const name = (r.reviewer?.name || '').trim().toLowerCase();
    if (!name) continue;
    const existing = latestByName.get(name);
    if (!existing || new Date(r.created_at) > new Date(existing.created_at)) {
      latestByName.set(name, r);
    }
  }
  return reviews.map(r => {
    const name = (r.reviewer?.name || '').trim().toLowerCase();
    const isOlderRepeat = !!name && latestByName.get(name) !== r;
    return isOlderRepeat ? { ...r, isOlderRepeat: true } : r;
  });
}

// Keeps reviews in their original order, except: reviews with photos are
// moved ahead of photo-less reviews, and any review below 4 stars that
// would land in the first 3 (always-visible) slots gets bumped to right after
// them — out of the spotlight, but not shoved to the bottom of the full list.
// Older reviews from a repeat reviewer (isOlderRepeat, see
// markOlderRepeatReviews) never take a front slot - only their latest review
// does - so they always land behind the "Show all reviews" expander.
function prioritizeTopReviews(reviews) {
  const withPhotos = reviews.filter(hasVisiblePicture);
  const withoutPhotos = reviews.filter(r => !hasVisiblePicture(r));
  const ordered = [...withPhotos, ...withoutPhotos];
  const front = [];
  const bumped = [];
  const rest = [];
  for (const r of ordered) {
    if (front.length < 3 && !r.isOlderRepeat) {
      if (r.rating >= 4) front.push(r);
      else bumped.push(r);
    } else {
      rest.push(r);
    }
  }
  return [...front, ...bumped, ...rest];
}

// Judge.me's public API doesn't expose merchant replies, so replies are kept
// in a CSV manually exported from the Judge.me dashboard (Reviews > Export >
// "All published reviews, in Judge.me format") and dropped in at this path.
// Re-export and overwrite the file whenever a new reply is posted. Reviews
// are matched to CSV rows by product_id + review_date + reviewer_email since
// the export has no numeric review id.
const REVIEW_REPLIES_CSV = path.join(__dirname, 'judgeme-review-replies.csv');

function parseCsvLine(line) {
  const fields = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (inQuotes) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') inQuotes = false;
      else cur += c;
    } else {
      if (c === '"') inQuotes = true;
      else if (c === ',') { fields.push(cur); cur = ''; }
      else cur += c;
    }
  }
  fields.push(cur);
  return fields;
}

function loadReviewReplies() {
  if (!fs.existsSync(REVIEW_REPLIES_CSV)) return new Map();
  const lines = fs.readFileSync(REVIEW_REPLIES_CSV, 'utf8').split('\n').filter(l => l.trim());
  if (lines.length < 2) return new Map();
  const header = parseCsvLine(lines[0]);
  const idx = Object.fromEntries(header.map((h, i) => [h, i]));
  const replies = new Map();
  for (const line of lines.slice(1)) {
    const fields = parseCsvLine(line);
    const reply = fields[idx.reply];
    if (!reply || !reply.trim()) continue;
    const reviewDate = new Date(fields[idx.review_date].replace(' UTC', 'Z').replace(' ', 'T'));
    const key = `${fields[idx.product_id]}|${Math.round(reviewDate.getTime() / 1000)}|${fields[idx.reviewer_email]}`;
    replies.set(key, { reply: reply.trim(), replyDate: fields[idx.reply_date] });
  }
  return replies;
}

// Returns { map, storeReviews, overall }: `map` is per-product review data
// (handle -> {rating, count, reviews}), `storeReviews` is Judge.me's
// store-level reviews (product_external_id 0 — reviews left via the
// "store-review-only" shareable link, not tied to any single product) used
// for the homepage feedback section, and `overall` is {rating, count} across
// every published review site-wide (all products + store reviews, unfiltered
// by rating) — the conventional "★ 4.7 (42 reviews)" trust-badge number.
// REQUIRE_REVIEWS=true (set by the "Rebuild shop" GitHub Actions workflow):
// a Judge.me failure stops the build instead of publishing a shop with every
// rating and review missing. Run by hand, the build still warns and carries on.
const REVIEWS_REQUIRED = process.env.REQUIRE_REVIEWS === 'true';
function noReviews(message) {
  if (REVIEWS_REQUIRED) {
    const err = new Error(`${message} - stopping (REQUIRE_REVIEWS=true), nothing was published`);
    err.reviewsRequired = true;
    throw err;
  }
  console.warn(`  ⚠️  WARNING: ${message}`);
  return { map: {}, storeReviews: [], overall: null, seenIds: null };
}

async function fetchAllReviews(products) {
  if (!JUDGEME_TOKEN && process.stdin.isTTY) {
    JUDGEME_TOKEN = await promptForJudgemeToken();
  }
  if (!JUDGEME_TOKEN) {
    return noReviews('JUDGEME_API_TOKEN not set — skipping reviews, shop will build with no ratings/reviews.');
  }
  console.log('Fetching reviews from Judge.me...');
  const replies = loadReviewReplies();
  console.log(replies.size ? `  Loaded ${replies.size} merchant repl${replies.size === 1 ? 'y' : 'ies'} from ${path.basename(REVIEW_REPLIES_CSV)}` : `  No ${path.basename(REVIEW_REPLIES_CSV)} found — skipping merchant replies`);
  // Judge.me's `external_id`/`product_id` query params on /reviews are not reliable
  // filters (they're silently ignored, returning the unfiltered/paginated list), so
  // instead fetch every review once and group client-side by product_external_id,
  // which each review object reports correctly.
  const byExternalId = {};
  // Every published review this build dealt with, shown or deliberately
  // excluded - written to shop/reviews-built.json so the ops dashboard can
  // list reviews posted since the last build (not on the site yet).
  const seenIds = [];
  let page = 1;
  const PER_PAGE = 100;
  try {
    while (true) {
      const url = `https://judge.me/api/v1/reviews?api_token=${JUDGEME_TOKEN}&shop_domain=${JUDGEME_SHOP}&per_page=${PER_PAGE}&page=${page}`;
      const res = await fetch(url);
      if (!res.ok) {
        return noReviews(`Judge.me request failed: HTTP ${res.status} ${await res.text()}`);
      }
      const data = await res.json();
      const reviews = data.reviews || [];
      for (const r of reviews) {
        if (r.published === false || r.hidden === true) continue;
        seenIds.push(r.id);
        if (EXCLUDED_REVIEW_IDS.has(r.id)) continue;
        const replyKey = `${r.product_external_id}|${Math.round(new Date(r.created_at).getTime() / 1000)}|${r.reviewer?.email || ''}`;
        const match = replies.get(replyKey);
        if (match) { r.reply = match.reply; r.reply_date = match.replyDate; }
        (byExternalId[r.product_external_id] ||= []).push(r);
      }
      if (reviews.length < PER_PAGE) break;
      page += 1;
    }
  } catch (err) {
    if (err.reviewsRequired) throw err;
    return noReviews(`Judge.me request failed: ${err.message}`);
  }

  const map = {};
  for (const product of products) {
    let reviews = byExternalId[getNumericId(product.id)];
    if (!reviews || !reviews.length) continue;
    const avgRating = reviews.reduce((s, r) => s + r.rating, 0) / reviews.length;
    map[product.handle] = {
      rating: avgRating,
      count: reviews.length,
      reviews: prioritizeTopReviews(markOlderRepeatReviews(reviews)),
    };
  }
  console.log(`  Got reviews for ${Object.keys(map).length} product(s)`);
  if (Object.keys(map).length === 0) {
    if (REVIEWS_REQUIRED) noReviews('Judge.me returned 0 reviews for every product — check JUDGEME_API_TOKEN/JUDGEME_SHOP are correct.');
    console.warn('  ⚠️  WARNING: Judge.me returned 0 reviews for every product — check JUDGEME_API_TOKEN/JUDGEME_SHOP are correct.');
  }

  // Store-level reviews use product_external_id 0 (Judge.me's synthetic
  // "store review" product).
  const storeReviews = (byExternalId['0'] || []).filter(r => r.body && r.body.trim());

  const allReviews = Object.values(byExternalId).flat();
  const overall = allReviews.length
    ? { rating: allReviews.reduce((s, r) => s + r.rating, 0) / allReviews.length, count: allReviews.length }
    : null;

  return { map, storeReviews, overall, seenIds };
}

function starsHtml(rating, count, size = 'sm') {
  if (!count) return '';
  const pct = (rating / 5 * 100).toFixed(1);
  return `<div class="product-stars product-stars--${size}">
    <span class="stars-visual" style="--pct:${pct}%"></span>
    <span class="review-count">${rating.toFixed(1)} (${count})</span>
  </div>`;
}

function reviewCardHtml(review, index = 0) {
  const date = new Date(review.created_at).toLocaleDateString('en-IN', { year: 'numeric', month: 'long' });
  const stars = '★'.repeat(review.rating) + '☆'.repeat(5 - review.rating);
  const name = escAttr(review.reviewer?.name || 'Customer');
  const pictures = (review.pictures || []).filter(p => !p.hidden && p.urls?.compact);
  return `<div class="review-card${(index >= 3 || review.isOlderRepeat) ? ' review-card--more' : ''}" id="review-${review.id}">
    <div class="review-header">
      <span class="review-stars">${stars}</span>
      <span class="review-author">${name}</span>
      ${review.verified_buyer ? '<span class="review-verified"><i class="fa-solid fa-circle-check"></i> Verified</span>' : ''}
      <span class="review-date">${date}</span>
    </div>
    ${review.title ? `<p class="review-title">${escAttr(review.title)}</p>` : ''}
    ${review.body ? `<p class="review-body">${escAttr(review.body)}</p>` : ''}
    ${pictures.length ? `<div class="review-pictures">
      ${pictures.map(p => `<button type="button" class="review-picture" data-full="${escAttr(p.urls.original || p.urls.huge || p.urls.compact)}" data-rating="${review.rating}" data-name="${name}" data-body="${escAttr(review.body || '')}" aria-label="Open customer photo from ${name}"><img src="${escAttr(p.urls.compact)}" alt="Customer photo from ${name}" loading="lazy"></button>`).join('\n      ')}
    </div>` : ''}
    ${review.reply ? `<div class="review-reply">
      <span class="review-reply-label">LayerWeaver replied</span>
      <p class="review-reply-body">${escAttr(review.reply)}</p>
    </div>` : ''}
  </div>`;
}

// Build a title→hex map from Shopify's swatch data for a product
function buildSwatchMap(product) {
  const map = {};
  for (const option of product.options) {
    for (const val of option.optionValues) {
      if (val.swatch?.color) map[val.name] = val.swatch.color;
    }
  }
  return map;
}

// A product with a colour option AND another option (Nov 2026: the ghost balloon
// lamp, balloon colour x Christmas accessories). Returns the colour option's name,
// or null. Single-option colour products keep the per-variant swatch path (allColors).
function colourOptionName(product, swatchMap) {
  const opts = product.options || [];
  if (opts.length < 2) return null;
  const o = opts.find(o => o.optionValues.length && o.optionValues.every(v => swatchMap[v.name]));
  return o ? o.name : null;
}

function optionValue(variant, name) {
  return (variant.selectedOptions || []).find(o => o.name === name)?.value;
}

// An add-on option: two values, "None" and the add-on (ghost lamp: Santa cap + gift box).
// Returns { name, value } or null.
function addOnOption(product) {
  for (const o of product.options || []) {
    const names = o.optionValues.map(v => v.name);
    if (names.length === 2 && names.includes('None')) return { name: o.name, value: names.find(n => n !== 'None') };
  }
  return null;
}

// Off season (Dec 25, 2026): these add-ons and add-on-only products are not offered on
// the site. Shopify is untouched (an option change there drafts fixed bundles), so the
// variants stay buyable in Shopify. Empty both lists when the season returns.
const OFF_SEASON_ADD_ONS = ['Santa cap + gift box'];
// Page stays (old links), but no grid card, search, suggestion, feed or sitemap entry.
const OFF_SEASON_PRODUCTS = ['santa-cap-gift-box-for-ghost-lamp'];

// The product as it was before the add-on: only its "None" variants, without that option.
function withoutOffSeasonAddOn(product) {
  const addOn = addOnOption(product);
  if (!addOn || !OFF_SEASON_ADD_ONS.includes(addOn.value)) return product;
  const all = product.variants.edges.map(e => e.node);
  const kept = all.filter(v => optionValue(v, addOn.name) === 'None').map(v => {
    const selectedOptions = v.selectedOptions.filter(o => o.name !== addOn.name);
    return { ...v, selectedOptions, title: selectedOptions.map(o => o.value).join(' / ') };
  });
  const keptImages = new Set(kept.map(v => v.image?.url));
  const addOnImages = new Set(all.map(v => v.image?.url).filter(u => u && !keptImages.has(u)));
  const prices = kept.map(v => v.price).sort((a, b) => parseFloat(a.amount) - parseFloat(b.amount));
  return {
    ...product,
    options: product.options.filter(o => o.name !== addOn.name),
    variants: { edges: kept.map(node => ({ node })) },
    images: { edges: product.images.edges.filter(e => !addOnImages.has(e.node.url)) },
    priceRange: { minVariantPrice: prices[0], maxVariantPrice: prices[prices.length - 1] },
    // Shopify's description explains the add-on in its own paragraph, headed by the option name.
    descriptionHtml: (product.descriptionHtml || '').replace(/<p\b[^>]*>(?:(?!<\/p>)[\s\S])*<\/p>\s*/g, p => p.includes(addOn.name) ? '' : p),
    description: (product.description || '').split('\n').filter(line => !line.startsWith(addOn.name)).join('\n'),
  };
}

// Christmas-only products: still sold, but not picked for the home or shop banner collages.
const OFF_SEASON_BANNER = [
  ...OFF_SEASON_PRODUCTS, 'wobble-santa', 'wobble-snowman', 'sitting-santa', 'snowman-clicker', 'snowman-with-articulated-legs',
  'tree-articulated-legs', 'santa-hat-spiral-fidget', 'personalized-christmas-name-ornament', 'custom-photo-christmas-ornament',
];

// Collection pages whose cards lead with a product's add-on variant (its photo,
// price and swatches, linking to the product page with the add-on chosen).
const ADD_ON_COLLECTIONS = ['christmas'];

// The first variant of each colour (e.g. the plain one), for listing swatches.
function firstVariantPerColour(variants, colourOpt) {
  const seen = new Map();
  for (const v of variants) {
    const c = optionValue(v, colourOpt);
    if (c && !seen.has(c)) seen.set(c, v);
  }
  return [...seen.entries()].map(([colour, v]) => ({ colour, v }));
}

function sanitizeDescriptionHtml(html) {
  if (!html) return '';
  return html
    .replace(/—/g, '-')
    .replace(/<meta[^>]*>/gi, '')           // strip <meta> tags Shopify injects
    .replace(/\s*data-[\w-]+="[^"]*"/g, '') // strip data-* attributes
    .replace(/\s*style="[^"]*"/g, '');      // strip inline style attributes
}

function formatPrice(amount, currencyCode) {
  const n = parseFloat(amount);
  return currencyCode === 'INR' ? `₹${n.toFixed(0)}` : `${currencyCode} ${n.toFixed(2)}`;
}

// Products tagged 'personalized' with a ₹1 placeholder price are contact-only:
// hide price everywhere and replace cart/personalization UI with WhatsApp-only.
function isContactOnly(product) {
  return product.tags.includes('personalized') &&
    parseFloat(product.priceRange.minVariantPrice.amount) <= 1;
}

// Products tagged 'custom_price' show their Shopify price as indicative only.
function isCustomPrice(product) {
  return product.tags.includes('custom_price');
}

// Personalised products whose name is drawn with a solid heart but no other emoji:
// the page says so and the cart refuses the rest (customTextProblem() in cart.js).
// The value is the hint under the text box.
const HEARTS_ONLY_TEXT = {
  'hoodie-pen-pot-with-personalisation': 'Printed in capitals, in black (white on the black hoodie). Hearts work, other emojis do not.',
};

// Per-character personalization pricing: a product tagged 'personalized' +
// 'per_char' + 'char_N' charges its Shopify price for the first character,
// then ₹N per additional character. Since the Storefront API cart can't
// override a line's price, the extra is charged by adding a second cart
// line for a hidden surcharge variant (see PER_CHAR_SURCHARGE_VARIANTS)
// at quantity = extra characters, alongside the base variant at quantity 1.
const PER_CHAR_SURCHARGE_VARIANTS = {
  100: 'gid://shopify/ProductVariant/48547657646302', // Personalization Surcharge · ₹100 per character
};

// Returns the per-character rate (e.g. 100) if this product uses per-char
// pricing, or null otherwise. Throws if 'per_char' is present without a
// matching 'char_N' tag, or if that rate has no surcharge variant configured
// above - better to fail the build than silently undercharge.
function perCharRate(product) {
  if (!product.tags.includes('per_char')) return null;
  const charTag = product.tags.find(t => /^char_\d+$/.test(t));
  if (!charTag) {
    throw new Error(`Product "${product.handle}" is tagged 'per_char' but has no matching 'char_N' tag`);
  }
  const rate = parseInt(charTag.slice('char_'.length), 10);
  if (!PER_CHAR_SURCHARGE_VARIANTS[rate]) {
    throw new Error(`Product "${product.handle}" wants a ₹${rate}/char surcharge, but no surcharge variant is configured for that rate in PER_CHAR_SURCHARGE_VARIANTS`);
  }
  return rate;
}

// Shopify gift card products (the e-gift card, Oct 20): emailed, never
// printed or shipped. Their own page has amount buttons, optional recipient
// fields (cart.js sends Shopify's recipient line properties) and no pincode
// box; they stay out of collections, the shop grid (they're first in the strip's Gifts menu),
// "You may also like" and the review links page.
const GIFT_CARD_HANDLE = 'layerweaver-e-gift-card';
function isGiftCard(product) {
  return product.isGiftCard === true;
}

// "₹1,000" for a gift card amount button (Shopify names them "₹1,000.00").
function giftCardAmountLabel(variant) {
  const n = parseFloat(variant.price.amount);
  return variant.price.currencyCode === 'INR' ? `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 0 })}` : formatPrice(variant.price.amount, variant.price.currencyCode);
}

// IST date (yyyy-mm-dd) n days from now - bounds for the "Send on" picker.
function istDatePlus(days) {
  return new Date(Date.now() + days * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

// Native Shopify Bundles: a bundle variant's `requiresComponents` is true and it
// lists the component products/quantities via `components`.
function isBundle(product) {
  return product.variants.edges.some(e => e.node.requiresComponents);
}

// Flattens the component list of the first bundle variant into { title, handle, image, quantity }.
function bundleComponents(product) {
  const bundleVariant = product.variants.edges.find(e => e.node.requiresComponents)?.node;
  if (!bundleVariant) return [];
  return (bundleVariant.components?.edges || []).map(e => ({
    quantity: e.node.quantity,
    title: e.node.productVariant.product.title,
    variantTitle: e.node.productVariant.title,
    handle: e.node.productVariant.product.handle,
    image: e.node.productVariant.image,
  }));
}

// ── HTML partials (all paths relative to site root via `base`) ────────────────
// base:     path from this file back to site root  (e.g. '../' or '../../../')
// shopBase: path from this file back to shop/       (e.g. './'  or '../../')

// ogType 'product' (product pages) also writes the shown price as product:price:*.
function headHtml(base, shopBase, { title, description, ogImage, ogUrl, structuredData, ogType = 'website', ogPrice }) {
  return `
    <meta charset="UTF-8">
    <!-- Google tag (gtag.js) -->
    <script>
      window.dataLayer = window.dataLayer || [];
      function gtag(){dataLayer.push(arguments);}
      gtag('js', new Date());
      if (location.hostname === 'www.layerweaver.com') {
        gtag('config', 'GT-NC682MJG');
        gtag('config', 'G-00DMH9PYCG');
      }
    </script>
    <!-- Meta Pixel Code -->
    <script>
    if (location.hostname === 'www.layerweaver.com') {
    // Meta's queue only; fbevents.js loads after the page (see below).
    !function(f){if(f.fbq)return;var n=f.fbq=function(){n.callMethod?
    n.callMethod.apply(n,arguments):n.queue.push(arguments)};
    if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';
    n.queue=[]}(window);
    fbq('init', '1677071140197155');
    fbq('track', 'PageView');
    }
    </script>
    <!-- End Meta Pixel Code -->
    <!-- gtag.js and the Meta Pixel load once the page has loaded and gone idle, or on the first
         tap, key or scroll, so they don't hold up the first render. gtag() and fbq() queue
         events until then. -->
    <script>
    if (location.hostname === 'www.layerweaver.com') {
      (function () {
        var started = false;
        function loadTags() {
          if (started) return;
          started = true;
          ['https://www.googletagmanager.com/gtag/js?id=GT-NC682MJG',
           'https://connect.facebook.net/en_US/fbevents.js'].forEach(function (src) {
            var s = document.createElement('script');
            s.async = true;
            s.src = src;
            document.head.appendChild(s);
          });
        }
        ['pointerdown', 'keydown', 'scroll'].forEach(function (type) {
          addEventListener(type, loadTags, { once: true, passive: true });
        });
        addEventListener('load', function () {
          if (window.requestIdleCallback) requestIdleCallback(loadTags, { timeout: 2000 });
          else setTimeout(loadTags, 200);
        });
      })();
    }
    </script>
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${title}</title>
    <meta name="description" content="${description}">
    <meta property="og:title" content="${title}">
    <meta property="og:description" content="${description}">
    <meta property="og:url" content="${ogUrl}">
    <meta property="og:type" content="${ogType}">${ogPrice ? `
    <meta property="product:price:amount" content="${Number(ogPrice.amount).toFixed(2)}">
    <meta property="product:price:currency" content="${ogPrice.currencyCode}">` : ''}
    <link rel="canonical" href="${ogUrl}">
    ${ogImage ? `<meta property="og:image" content="${ogImage}">` : ''}
    ${structuredData ? `<script type="application/ld+json">${jsonLdScriptContent(structuredData)}</script>` : ''}
    <link rel="icon" href="${base}images/spider-fevicon.svg" type="image/svg+xml">
    <link rel="manifest" href="/manifest.json">
    <link rel="apple-touch-icon" href="${base}images/spider-fevicon.svg">
    <meta name="theme-color" content="#A083D5">
    <link rel="stylesheet" href="${base}styles.css">
    <link rel="stylesheet" href="${shopBase}shop.css?v=${BUILD_VER}">
    <link rel="preload" href="${base}fonts/montserrat-latin.woff2" as="font" type="font/woff2" crossorigin>
    <link rel="preload" href="${base}fonts/open-sans-latin.woff2" as="font" type="font/woff2" crossorigin>
    <link rel="stylesheet" href="${base}icons.css">
    <script>
        window.addEventListener('load', () => {
            if (location.hostname !== 'www.layerweaver.com') return;
            const loadFirebasePerf = () => {
                import("https://www.gstatic.com/firebasejs/11.1.0/firebase-app.js").then(({ initializeApp }) => {
                    import("https://www.gstatic.com/firebasejs/11.1.0/firebase-performance.js").then(({ getPerformance }) => {
                        const app = initializeApp({
                            apiKey: "AIzaSyA4v_CLxRxFjNsKO4M3NAiiSNF9HipccBk",
                            authDomain: "layerweaver.firebaseapp.com",
                            projectId: "layerweaver",
                            storageBucket: "layerweaver.firebasestorage.app",
                            messagingSenderId: "1056344018064",
                            appId: "1:1056344018064:web:40f8e04b7dbd02d45a1c15",
                            measurementId: "G-00DMH9PYCG"
                        });
                        getPerformance(app);
                    });
                });
            };
            if ('requestIdleCallback' in window) {
                requestIdleCallback(loadFirebasePerf, { timeout: 5000 });
            } else {
                setTimeout(loadFirebasePerf, 3000);
            }
        });
    </script>`;
}

function shopHeaderHtml(base, shopBase) {
  return `
${LWHoliday.HOLIDAY.off ? '' : `${holidayBarHtml(`${base}shipping-policy/`)}
    <script>(function(){var b=document.currentScript.previousElementSibling,k=b.firstElementChild,t=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'}),on;on=[].filter.call(k.children,function(a){return t>=(a.dataset.from||'')&&t<=a.dataset.to});if(!on.length)return;on.forEach(function(a){a.hidden=false});on.forEach(function(a){var c=a.cloneNode(true);c.classList.add('announcement-dup');c.setAttribute('aria-hidden','true');c.tabIndex=-1;k.appendChild(c)});b.classList.toggle('announcement-rotate',on.length>1);b.hidden=false;document.documentElement.classList.add('has-announcement')})();</script>`}
    <header class="shop-header">
        <div class="container">
            <div class="logo-container">
                <a href="${base}" class="logo-link">
                    <img src="${base}images/layerweaver-logo.svg" alt="LayerWeaver Logo" class="logo" width="368" height="470">
                    <span class="logo-text"><span class="logo-word">Layer</span><span class="logo-word">Weaver</span></span>
                </a>${CHRISTMAS_RIBBON ? `
                <a href="${shopBase}collections/christmas/" class="logo-christmas-ribbon">Christmas gifts 🎄</a>` : ''}
            </div>
            <div class="search-container" data-index-url="${shopBase}search-index.json" data-products-url="${shopBase}products/">
                <div class="search-bar">
                    <i class="fa-solid fa-magnifying-glass search-icon"></i>
                    <input type="search" class="search-input" placeholder="Search products…" aria-label="Search products" autocomplete="off" spellcheck="false">
                    <button class="search-clear" aria-label="Clear search"><i class="fa-solid fa-xmark"></i></button>
                </div>
                <div class="search-dropdown" role="listbox"></div>
            </div>
            <nav class="shop-nav">
                <!-- cart.js injects cart icon here -->
            </nav>
        </div>
    </header>`;
}

// Product page promise row (delivery line + returns line with a policy link), text
// from shop/promise-row.js. price = the lowest variant price. The page sits in
// shop/products/<handle>/, so the policy link is three levels up.
function promiseRowHtml(personalised, price) {
  const lines = LWPromise.promiseLines({ context: 'product', personalised, price });
  const link = l => l ? ` <a href="../../../${l.path}">${l.text}</a>` : '';
  return `<ul class="promise-row">${lines.map(l => `<li><i class="fa-solid ${l.icon}" aria-hidden="true"></i><span>${l.text}${link(l.link)}</span></li>`).join('')}</ul>`;
}

// Product page icon row, below the pincode box and above the details box (replaces the two text lines of the promise
// row, so nothing shows twice). Off switch: PRODUCT_ICON_ROW = false brings the text
// lines back. Links are three levels up, like promiseRowHtml.
const PRODUCT_ICON_ROW = true;
function iconRowHtml(personalised, price) {
  const items = LWPromise.iconRow({ personalised, price });
  if (!items.length) return '';
  const inner = i => `<i class="fa-solid ${i.icon}" aria-hidden="true"></i><span>${i.label}</span>`;
  return `<ul class="promise-icons">${items.map(i => i.path
    ? `<li><a href="../../../${i.path}" title="${escAttr(i.title || '')}">${inner(i)}</a></li>`
    : `<li><div class="promise-icon-item">${inner(i)}</div></li>`).join('')}</ul>`;
}

// "Product details" box above the description (Amazon-style label/value list). Rows
// only where we have the fact: colours from colour variants, size parsed from the
// Shopify description (parseSize). Off switch: PRODUCT_DETAILS_BOX = false.
const PRODUCT_DETAILS_BOX = true;
// Size comes from the Shopify metafield custom.size (null while it does not exist or is empty);
// until the descriptions are cleaned up it falls back to parsing the description. Set false
// when the metafield is the only source.
const SIZE_FALLBACK_TO_DESCRIPTION = true;
function productDetailsHtml(colours, size) {
  const rows = LWPromise.productDetails({ colours, size });
  return `<div class="product-facts"><h3>Product details</h3><dl>${rows.map(r => `<dt>${escAttr(r.label)}</dt><dd>${escAttr(r.value)}</dd>`).join('')}</dl></div>`;
}

// "Photos from customers" under the product gallery - curated: only photos listed for the
// product in shop/customer-photo-picks.json ({ "<handle>": ["<photo id>", ...] }, max 3, file
// order; ids as in photoId(), see the review sheets). A missing or invalid file, or a product
// not in it, shows nothing. Each photo is a .review-strip-photo button, so the page's one
// photo viewer (the lightbox at the end of the page, also used by the review cards) opens it.
// There is no separate "all photos" strip any more. Off switch: PRODUCT_CUSTOMER_PHOTOS = false.
const PRODUCT_CUSTOMER_PHOTOS = true;
let CUSTOMER_PHOTO_PICKS = {};
try {
  const raw = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'shop', 'customer-photo-picks.json'), 'utf8'));
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) CUSTOMER_PHOTO_PICKS = raw;
} catch { /* no picks file yet: the row stays off */ }
function productCustomerPhotosHtml(product, reviews) {
  const photos = curatedCustomerPhotos(reviews, CUSTOMER_PHOTO_PICKS[product.handle], 3);
  if (!photos.length) return '';
  return customerPhotosHtml(photos, `Customer photo of ${toTitleCase(product.title)}`);
}

function shopTrustStripHtml(base) {
  const items = [
    { href: `${base}shipping-policy/`,           icon: 'fa-truck-fast',       color: '#2196F3', label: 'Free Shipping from ₹299' },
    { href: `${base}faq/#material`,                icon: 'fa-leaf',             color: '#4CAF50', label: 'Plant-based. Printed to order in Pune.' },
    { href: `${base}return-and-exchange-policy/`,icon: 'fa-rotate-left',      color: '#2196F3', label: 'Easy Returns &amp; Exchanges' },
    { href: `https://wa.me/917558783018`,        icon: 'fa-whatsapp',         color: '#25D366', label: 'Chat with Us on WhatsApp', target: '_blank', brand: true },
    { href: `https://instagram.com/thelayerweaver`, icon: 'fa-instagram',      color: '#E1306C', label: 'Follow Us for Exciting Builds &amp; Offers', target: '_blank', brand: true },
    { href: `${base}#testimonials`,              icon: 'fa-star',             color: '#FFC107', label: 'Customer Reviews' },
    { href: `${base}services/on-demand/`,        icon: 'fa-pen-ruler',        color: '#A083D5', label: 'Custom Orders Welcome' },
  ];
  const sep = `<span class="trust-sep">✦</span>`;
  const row = items.map(({ href, icon, color, label, target, brand }) => {
    const iconHtml = `<i class="${brand ? 'fa-brands' : 'fa-solid'} ${icon}" style="color:${color}"></i>`;
    const inner = `${iconHtml} ${label}`;
    return href
      ? `<a class="trust-item" href="${href}"${target ? ` target="${target}" rel="noopener"` : ''}>${inner}</a>${sep}`
      : `<span class="trust-item trust-item--muted" style="color:${color}">${inner}</span>${sep}`;
  }).join('');
  return `
    <div class="shop-trust-strip">
        <div class="trust-marquee-track">${row}${row}</div>
    </div>`;
}

// Capitalises the first letter of each all-lowercase word - safe for "3D", "LED", "UNO" etc.
function toTitleCase(str) {
  return str.split(' ').map(word =>
    word === word.toLowerCase() ? word.replace(/^([("'“‘]?)(.)/, (_, open, c) => open + c.toUpperCase()) : word
  ).join(' ');
}

// Meta descriptions: whole sentences, 70-155 characters (see metaDescription),
// from the description HTML read by descriptionText() - the same text as the
// structured data and the feed.
// Products end on where they are made, unless the Shopify text already says
// "3D printed"; a short or empty text is topped up with a plain sentence.
// A description set in Shopify's "Search engine listing" comes first.
function productMetaDescription(product, giftCard) {
  const name = toTitleCase(product.title);
  const text = descriptionText(product.descriptionHtml, product.description);
  const fromSeo = seoMetaDescription(product.seo?.description, giftCard ? 'Spend it on any lamp, toy or gift in the LayerWeaver store.' : `Order the ${name} from LayerWeaver, with delivery across India.`);
  if (fromSeo) return fromSeo;
  if (giftCard) return metaDescription(text, { fallback: 'Spend it on any lamp, toy or gift in the LayerWeaver store.' });
  const suffix = /3d[- ]?print/i.test(text) ? 'Made in Pune, India.' : '3D printed in Pune, India.';
  return metaDescription(text, { suffix, fallback: `Order the ${name} from LayerWeaver, with delivery across India.` });
}

// Collections: the Shopify (or seasonal) text, else a sentence naming a few
// of the collection's products; topped up with where they are made.
// A description set in Shopify's "Search engine listing" comes first.
function collectionMetaDescription(collection, text) {
  const fromSeo = seoMetaDescription(collection.seo?.description, '3D printed to order in Pune, India, and shipped across India.');
  if (fromSeo) return fromSeo;
  const names = collection.products.slice(0, 3).map(p => toTitleCase(p.title));
  const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0];
  const listed = list ? `${collection.title} from LayerWeaver: ${list}${collection.products.length > names.length ? ' and more' : ''}.` : '';
  return metaDescription(text || listed, {
    fallback: `${listed && text ? listed + ' ' : ''}3D printed to order in Pune, India, and shipped across India.`,
  });
}

// Combines product title with a per-image descriptor (variant name or Shopify
// altText) so images aren't left with bare, non-descriptive alt text like "Red".
function productImageAlt(product, descriptor) {
  const title = toTitleCase(product.title);
  const label = variantLabel(descriptor);
  return label && descriptor !== product.title ? `${title} - ${label}` : title;
}

function footerHtml(base) {
  return `
    <footer>
        <div class="container">
            <div class="footer-content">
                <div class="footer-left">
                    <img src="${base}images/layerweaver-logo-white.svg" alt="LayerWeaver Logo" class="logo" width="368" height="470">
                    <div class="footer-text">
                        <h2>LayerWeaver</h2>
                        <p>3D printed gifts and decor · Pune, India</p>
                    </div>
                </div>
                <nav class="footer-nav">
                    <a href="${base}">Home</a>
                    <a href="${base}shop/">Shop</a>
                    <a href="${base}gallery/">Gallery</a>
                    <a href="${base}services/on-demand/">Custom Printing</a>
                    <a href="${base}services/3d-design/">3D Design</a>
                    <a href="${base}#about">About</a>
                    <a href="${base}connect/">Contact Us</a>
                    <a href="${base}faq/">FAQ</a>
                    <a href="${base}return-and-exchange-policy/">Return and Exchange Policy</a>
                    <a href="${base}shipping-policy/">Shipping Policy</a>
                    <a href="${base}privacy-policy/">Privacy Policy</a>
                    <a href="${base}terms-of-service/">Terms of Service</a>
                </nav>
                <div class="footer-right">
                    <div class="footer-social">
                        <a href="https://instagram.com/thelayerweaver" target="_blank" rel="noopener" aria-label="Instagram"><i class="fa-brands fa-instagram"></i></a>
                        <a href="https://wa.me/917558783018" target="_blank" rel="noopener" aria-label="WhatsApp"><i class="fa-brands fa-whatsapp"></i></a>
                    </div>
                    <p>&copy; 2026 <span class="brand-text-small">LayerWeaver</span>, a brand of Sidequest Ventures. All rights reserved.</p>
                </div>
            </div>
        </div>
    </footer>`;
}

// ── Swatch data script tag (injected into every shop page) ───────────────────
// Produces: <script>window.LW_SWATCHES = { "handle": { "Red": "#f61f1f", … }, … }</script>

function swatchDataScript(products) {
  const data = {};
  for (const p of products) {
    const map = buildSwatchMap(p);
    if (Object.keys(map).length) data[p.handle] = map;
  }
  return `<script>window.LW_SWATCHES = ${JSON.stringify(data)};</script>`;
}

// ── Shared product card (used on shop index + collection pages) ───────────────
// productsBase: relative path from current page to shop/products/
//   shop/index.html           → 'products/'
//   shop/collections/*/       → '../../products/'

function productCardHtml(product, productsBase, reviewData = null, eager = false, { preferAddOn = false } = {}) {
  const minPrice    = formatPrice(product.priceRange.minVariantPrice.amount, product.priceRange.minVariantPrice.currencyCode);
  const maxPrice    = formatPrice(product.priceRange.maxVariantPrice.amount, product.priceRange.maxVariantPrice.currencyCode);
  let priceDisplay  = product.priceRange.minVariantPrice.amount === product.priceRange.maxVariantPrice.amount
    ? minPrice : `${minPrice} – ${maxPrice}`;
  // An add-on option (ghost lamp: None / Santa cap) isn't a price range - show the plain price.
  const priceAddOn   = addOnOption(product);
  const plainVariants = priceAddOn ? product.variants.edges.map(e => e.node).filter(v => optionValue(v, priceAddOn.name) === 'None') : [];
  if (plainVariants.length) {
    const lowest = plainVariants.reduce((a, v) => parseFloat(v.price.amount) < parseFloat(a.price.amount) ? v : a);
    priceDisplay = formatPrice(lowest.price.amount, lowest.price.currencyCode);
  }
  let image          = product.images.edges[0]?.node;
  const available    = product.variants.edges.some(v => v.node.availableForSale);
  let firstVariant   = product.variants.edges.find(v => v.node.availableForSale)?.node
                       || product.variants.edges[0].node;
  let cardVariantId  = null;
  // ADD_ON_COLLECTIONS: lead with the add-on variant (photo, price, link with it chosen).
  const addOn        = preferAddOn ? addOnOption(product) : null;
  const addOnVariants = addOn ? product.variants.edges.map(e => e.node).filter(v => optionValue(v, addOn.name) === addOn.value) : [];
  if (addOnVariants.length) {
    firstVariant = addOnVariants.find(v => v.availableForSale) || addOnVariants[0];
    if (firstVariant.image) image = firstVariant.image;
    priceDisplay = formatPrice(firstVariant.price.amount, firstVariant.price.currencyCode);
    cardVariantId = getNumericId(firstVariant.id);
  }
  const cardLink       = productCardHref(productsBase, product.handle, cardVariantId);
  const hasMultiple      = product.variants.edges.length > 1 && product.variants.edges[0].node.title !== 'Default Title';
  const swatchMap        = buildSwatchMap(product);
  const allAreColors     = hasMultiple && product.variants.edges.every(e => swatchMap[e.node.title]);
  const uniqueListingVariantImgs = new Set(product.variants.edges.map(e => e.node.image?.url).filter(Boolean));
  const hasVariantImages = hasMultiple && uniqueListingVariantImgs.size > 1;
  // When variants have distinct images the user must visit the product page to choose;
  // only applies to non-color products (color swatches handle selection inline).
  const listingVariants  = addOnVariants.length ? addOnVariants : product.variants.edges.map(e => e.node);
  const listingColourOpt = hasMultiple && !allAreColors ? colourOptionName(product, swatchMap) : null;
  // Swatches: one per variant, or for colour + another option one per colour (its first variant).
  const swatchItems      = allAreColors ? listingVariants.map(v => ({ colour: v.title, v }))
                         : listingColourOpt ? firstVariantPerColour(listingVariants, listingColourOpt) : null;
  const needsProductPage = hasMultiple && !swatchItems && hasVariantImages;

  const colorSwatchesHtml = swatchItems
    ? `<div class="listing-color-swatches">${
        swatchItems.map(({ colour, v }) => {
          const hex     = swatchMap[colour];
          const isFirst = v.id === firstVariant.id;
          return `<button class="listing-swatch${isFirst ? ' active' : ''}${!v.availableForSale ? ' sold-out' : ''}"
                       style="background:${hex}${hex === '#ffffff' ? ';border-color:#ddd' : ''}"
                       title="${escAttr(colour)}"
                       data-variant-gid="${v.id}"
                       data-variant-id="${getNumericId(v.id)}"
                       data-price="${formatPrice(v.price.amount, v.price.currencyCode)}"
                       ${!v.availableForSale ? 'disabled' : ''}></button>`;
        }).join('')
      }</div>`
    : '';
  // Non-color multi-variant products without per-variant images (e.g. bundles) need
  // a "Choose option" link inside the actions row, sized like the other pill buttons.
  const needsChooseOption = hasMultiple && !swatchItems && !needsProductPage;

  return `
      <div class="shop-product-card">
          <a href="${cardLink}" class="product-card-link">
              <div class="product-image-wrap">
                  ${image
                    ? `<img src="${resizedImageUrl(image.url, IMG_WIDTH_GRID)}" srcset="${srcsetFor(image.url, IMG_WIDTH_GRID_SRCSET)}" sizes="${IMG_WIDTH_GRID_SIZES}" ${imgDimAttrs(image, IMG_WIDTH_GRID)} alt="${escAttr(productImageAlt(product, image.altText))}" ${eager ? 'loading="eager" fetchpriority="high"' : 'loading="lazy"'}>`
                    : '<div class="no-image"><i class="fa-solid fa-cube"></i></div>'
                  }
                  ${!available ? '<span class="sold-out-badge">Sold Out</span>' : ''}
                  ${isBundle(product) ? '<span class="bundle-badge">Bundle</span>' : ''}
                  <button class="wishlist-btn"
                          data-handle="${product.handle}"
                          data-title="${escAttr(product.title)}"
                          data-price="${priceDisplay}"
                          data-image="${image?.url || ''}"
                          data-url="${SITE_URL}/shop/products/${product.handle}/"
                          aria-label="Add to wishlist">
                      <i class="fa-regular fa-heart"></i>
                  </button>
              </div>
              <div class="product-card-info">
                  <h3>${toTitleCase(product.title)}</h3>
                  ${reviewData?.count ? starsHtml(reviewData.rating, reviewData.count) : ''}
                  ${isContactOnly(product) ? '' : `<p class="product-price${isCustomPrice(product) ? ' custom-price' : ''}">${priceDisplay}${isCustomPrice(product) ? '<span class="indicative-label">Final price varies with customization</span>' : ''}</p>`}
              </div>
          </a>
          ${available
            ? `<div class="product-card-actions">
                  ${colorSwatchesHtml}
                  <div class="product-card-actions-row">
                      ${product.tags?.includes('personalized')
                        ? `<a href="${productsBase}${product.handle}/" class="listing-personalize-btn">
                               <i class="fa-solid fa-pen-nib"></i> Personalize
                           </a>`
                        : isCustomPrice(product)
                          ? `<a href="https://wa.me/917558783018?text=I'm interested in ${encodeURIComponent(product.title)}" class="listing-whatsapp-btn" target="_blank">
                                 <i class="fa-brands fa-whatsapp"></i> Order on WhatsApp
                             </a>`
                          : needsProductPage || needsChooseOption
                            ? `<a href="${productsBase}${product.handle}/" class="listing-choose-link">Choose option</a>`
                            : `<button class="listing-add-to-cart"
                                 data-variant-gid="${firstVariant.id}">
                                 Add to Cart
                             </button>`
                      }
                  </div>
              </div>`
            : '<span class="btn-disabled">Sold Out</span>'
          }
      </div>`;
}

// ── Collection nav chip strip ─────────────────────────────────────────────────
// Desktop shows seasonal collections as direct chips and groups the rest into
// dropdowns so the sticky bar fits on one row. Any collection not listed here
// lands in a trailing "More" group, so a new Shopify collection still shows up
// until it's given a home. Mobile renders the same tree as a headed list.
// Off-season collections keep their pages (old WhatsApp and ad links still work) and stay in Shopify
// for Meta, but get no nav chip, dropdown item or "More" entry. Put a handle back in
// COLLECTION_NAV (and take it out of NAV_OFF_SEASON) when its season returns.
const NAV_OFF_SEASON = ['halloween', 'diwali', 'christmas'];
const COLLECTION_NAV = [
  { label: 'Gifts', handles: ['gifts-for-her', 'made-for-you', 'gamers-and-geek-gifts', 'bundles'] },
  { label: 'Home & Decor', handles: ['lamps-and-lighting', 'lamps-and-decor', 'plants-and-nature', 'aquarium-tech-and-accessories'] },
  { label: 'Toys & Fidgets', handles: ['toys-games-and-desk-buddies', 'articulated-fidgets', 'dino-skeletons'] },
  { label: 'Accessories', handles: ['keychains-pocket-charms', 'page-pals', 'yarn-and-threads'] },
];

// Seasonal collections, keyed by handle. Drives the festive nav chip (desktop,
// phone icon chip, dropdown item), the themed collection page (seasonal--<theme>
// body class, eyebrow over the banner) and the homepage hero slide. `featured`
// picks the products for that collection's banner collage and hero slide, in
// order; without it they use the collection's last 5 products.
// Remove an entry when its season ends.
// Old product addresses -> current handle, for handles changed in Shopify.
// Shopify keeps its own redirect on shop.layerweaver.com; this keeps the old
// www.layerweaver.com/shop/products/<old>/ page as a redirect. Keep entries.
const PRODUCT_REDIRECTS = {
  'glowing-halloween-pumpkin-lantern-🎃': 'glowing-halloween-pumpkin-lantern', // Dec 5 2026, emoji out of the address
};

const SEASONAL_THEMES = {
  halloween: {
    theme: 'halloween',
    icon: '🎃',
    eyebrow: 'Spooky season',
    featured: ['glowing-halloween-pumpkin-lantern', 'ghost-balloon-lamp', 'pumpkin-articulated-legs', 'articulated-cute-spider', 'skull-brain-clicker-keychain'],
  },
  christmas: {
    theme: 'christmas',
    icon: '🎄',
    eyebrow: 'Christmas gifts',
    // Shown on the collection page banner and in its meta tags instead of Shopify's collection text.
    description: 'Wobble Santas, snowmen and name ornaments, 3D printed to order in Pune. Gifts and tree decor with a smile.',
    featured: ['wobble-santa', 'wobble-snowman', 'personalized-christmas-name-ornament', 'snowman-clicker', 'tree-articulated-legs'],
  },
  diwali: {
    theme: 'diwali',
    icon: '🪔',
    eyebrow: 'Lamps & decor',
    // Shown on the collection page banner and in its meta tags instead of Shopify's collection text (which says "this Diwali").
    description: '3D printed lamps, nameplates, decor and thoughtful gifts, made in Pune.',
    featured: ['peacock-led-decor-lamp', 'lotus-led-tea-light-holder', 'floating-lotus-flower', 'octopus-table-lamp', 'decorative-vases'],
  },
};

// A collection's featured products (per SEASONAL_THEMES), or null if it has none.
function featuredProducts(collection) {
  const picked = (SEASONAL_THEMES[collection.handle]?.featured || [])
    .map(handle => collection.products.find(p => p.handle === handle))
    .filter(Boolean);
  return picked.length ? picked : null;
}

// Resolves COLLECTION_NAV against the live collections: returns a list of
// items ({ handle, title, href }) and groups ({ label, items }), skipping
// handles that don't exist and dropping groups left empty.
function collectionNavTree(collections, hrefFor) {
  const byHandle = new Map(collections.map(c => [c.handle, c]));
  const used = new Set();
  const itemFor = handle => {
    const c = byHandle.get(handle);
    if (!c || used.has(handle)) return null;
    used.add(handle);
    return { handle, title: c.title, href: hrefFor(handle) };
  };
  const tree = [];
  for (const entry of COLLECTION_NAV) {
    if (typeof entry === 'string') {
      const item = itemFor(entry);
      if (item) tree.push(item);
    } else {
      const items = entry.handles.map(itemFor).filter(Boolean);
      if (items.length) tree.push({ label: entry.label, items });
    }
  }
  const rest = collections.filter(c => !used.has(c.handle) && !NAV_OFF_SEASON.includes(c.handle)).map(c => itemFor(c.handle));
  if (rest.length) tree.push({ label: 'More', items: rest });
  return tree;
}

// shopBase:     path from current page back to shop/
// activeHandle: collection handle to mark active, or null for "All"

function collectionNavHtml(collections, shopBase, activeHandle = null, basePath = 'collections', allHref = shopBase) {
  const tree = [
    { handle: null, title: 'All', href: allHref },
    ...collectionNavTree(collections, handle => `${shopBase}${basePath}/${handle}/`),
  ];
  // The e-gift card isn't in any collection, so it goes first in the Gifts
  // group (desktop menu and phone dropdown), linking to its product page.
  // Nov 19 2026: off (Rahul: too many visits to it). Its page still works by link.
  const GIFT_CARD_IN_MENU = false;
  const giftItem = { handle: '__giftcard', gift: true, title: 'E-gift card', href: `${shopBase}products/${GIFT_CARD_HANDLE}/` };
  const giftsGroup = tree.find(node => node.items && node.label === 'Gifts');
  if (GIFT_CARD_IN_MENU && giftsGroup) giftsGroup.items = [giftItem, ...giftsGroup.items];
  const flatItems = tree.flatMap(node => node.items || [node]).filter(i => !i.gift);
  const activeTitle = flatItems.find(i => i.handle === activeHandle)?.title || 'All';
  const isActive = handle => handle === activeHandle ? ' active' : '';
  const themeClass = (base, handle) => SEASONAL_THEMES[handle] ? ` ${base}--${SEASONAL_THEMES[handle].theme}` : '';
  const themedTitle = ({ handle, title }) => SEASONAL_THEMES[handle]
    ? `<span class="collection-nav-icon" aria-hidden="true">${SEASONAL_THEMES[handle].icon}</span>${title}`
    : title;

  const desktop = tree.map(node => {
    if (!node.items) {
      return `<a href="${node.href}" class="collection-nav-chip${themeClass('collection-nav-chip', node.handle)}${isActive(node.handle)}">${themedTitle(node)}</a>`;
    }
    const groupActive = node.items.some(i => i.handle === activeHandle) ? ' active' : '';
    const links = node.items.map(i => i.gift
      ? `<a href="${i.href}" class="collection-nav-menu-item collection-nav-menu-item--giftcard"><span class="collection-nav-icon" aria-hidden="true">🎁</span>${i.title}</a>`
      : `<a href="${i.href}" class="collection-nav-menu-item${isActive(i.handle)}">${i.title}</a>`
    ).join('\n                  ');
    return `<div class="collection-nav-group">
              <button type="button" class="collection-nav-chip collection-nav-group-btn${groupActive}" aria-expanded="false" aria-haspopup="true">
                  ${node.label} <i class="fa-solid fa-chevron-down collection-filter-chevron"></i>
              </button>
              <div class="collection-nav-menu">
                  ${links}
              </div>
          </div>`;
  }).join('\n          ');

  const dropdownItems = tree.map(node => {
    const itemHtml = i => i.gift
      ? `<a href="${i.href}" class="collection-dropdown-item collection-dropdown-item--giftcard"><span class="collection-nav-icon" aria-hidden="true">🎁</span>${i.title}</a>`
      : `<a href="${i.href}" class="collection-dropdown-item${themeClass('collection-dropdown-item', i.handle)}${isActive(i.handle)}">${themedTitle(i)}</a>`;
    if (!node.items) return itemHtml(node);
    return [`<div class="collection-dropdown-heading">${node.label}</div>`, ...node.items.map(itemHtml)].join('\n          ');
  }).join('\n          ');

  // Phones only get the filter button, so seasonal collections also show as
  // icon-only chips beside it to keep them one tap away.
  const mobileSeasonal = tree
    .filter(node => !node.items && SEASONAL_THEMES[node.handle])
    .map(node => `<a href="${node.href}" class="collection-nav-chip collection-nav-icon-chip${themeClass('collection-nav-chip', node.handle)}${isActive(node.handle)}" aria-label="${node.title}" title="${node.title}"><span aria-hidden="true">${SEASONAL_THEMES[node.handle].icon}</span></a>`)
    .join('\n          ');

  return `
      <div class="collection-nav">
          ${desktop}
      </div>
      <div class="collection-nav-mobile">
          <button class="collection-filter-btn" aria-expanded="false" aria-haspopup="true">
              <i class="fa-solid fa-layer-group"></i>
              <span>${activeTitle}</span>
              <i class="fa-solid fa-chevron-down collection-filter-chevron"></i>
          </button>
          <div class="collection-dropdown" role="menu">
              ${dropdownItems}
          </div>
          ${mobileSeasonal}
          <div class="mobile-inline-search" data-index-url="${shopBase}search-index.json" data-products-url="${shopBase}products/">
              <div class="search-bar">
                  <i class="fa-solid fa-magnifying-glass search-icon"></i>
                  <input type="search" class="search-input" placeholder="Search…" aria-label="Search products" autocomplete="off" spellcheck="false">
                  <button class="search-clear" aria-label="Clear search"><i class="fa-solid fa-xmark"></i></button>
              </div>
              <div class="search-dropdown" role="listbox"></div>
          </div>
      </div>`;
}

// ── Shop index (shop/index.html) ──────────────────────────────────────────────
// depth from root: 1  →  base = '../'   shopBase = './'

function generateShopIndex(products, collections, reviewsMap = {}) {
  const base     = '../';
  const shopBase = './';

  // Bundles are shown only in their own collection, not mixed into the main grid.
  // Gift cards aren't in the grid either: they're first in the collection
  // strip's Gifts menu (collectionNavHtml), in the announcement bar and the cart.
  const singleProducts = products.filter(p => !isBundle(p) && !isGiftCard(p));
  const productCards = singleProducts.map((p, i) => productCardHtml(p, 'products/', reviewsMap[p.handle], i < 4)).join('\n');

  // Pick the first product image from each collection for the "All" banner
  const BANNER_EXCLUDE = ['cone-fidget', ...OFF_SEASON_BANNER];
  const allBannerImages = collections.flatMap(c =>
    c.products
      .filter(p => !BANNER_EXCLUDE.includes(p.handle))
      .slice(-2)
      .map(p => p.images.edges[0]?.node)
  );

  return `<!DOCTYPE html>
<html lang="en">
<head>
    ${headHtml(base, shopBase, {
      title: pageTitle('Shop 3D Printed Products'),
      description: 'Browse and buy unique 3D printed products from LayerWeaver – affordable, handcrafted in Pune, India, and shipped to you.',
      ogUrl: `${SITE_URL}/shop/`,
      ogImage: resizedImageUrl(products[0]?.images.edges[0]?.node.url, IMG_WIDTH_OG),
      structuredData: listingPageGraph({
        siteUrl: SITE_URL,
        url: `${SITE_URL}/shop/`,
        name: 'All Products',
        description: 'Browse our complete collection of 3D printed creations',
        crumbs: [{ name: 'Home', url: `${SITE_URL}/` }, { name: 'Shop', url: `${SITE_URL}/shop/` }],
        productUrls: singleProducts.map(p => `${SITE_URL}/shop/products/${p.handle}/`),
      }),
    })}
</head>
<body>
    ${shopHeaderHtml(base, shopBase)}
    <div class="header-spacer"></div>
    ${shopTrustStripHtml(base)}

    <section class="collection-topbar">
        <div class="container">
            ${collectionNavHtml(collections, shopBase, null, 'collections', shopBase)}
        </div>
    </section>

    <div class="container">
        ${collagebannerHtml('All Products', 'Browse our complete collection of 3D printed creations', allBannerImages)}
    </div>

    <section class="shop-products">
        <div class="container">
            <div class="shop-grid">
${productCards}
            </div>
        </div>
    </section>

    ${footerHtml(base)}
    ${swatchDataScript(products)}
    <script src="auth.js?v=${BUILD_VER}"></script>
    <script src="/holiday.js?v=${BUILD_VER}"></script>
    <script src="promise-row.js?v=${BUILD_VER}"></script>
    <script src="cart.js?v=${BUILD_VER}"></script>
    <script src="search.js?v=${BUILD_VER}"></script>
    <script src="wishlist.js?v=${BUILD_VER}"></script>
    <script src="${base}script.js"></script>
</body>
</html>`;
}

// ── Product page (shop/products/[handle]/index.html) ──────────────────────────
// depth from root: 3  →  base = '../../../'   shopBase = '../../'

function generateProductPage(product, collection, reviewData = null, reviewsMap = {}, allProducts = [], similarityIndex = null) {
  const base     = '../../../';
  const shopBase = '../../';

  // "You may also like" - ranked by title/description text similarity (TF-IDF
  // weighted cosine similarity; title words count 3x a description word, and
  // words rare across the catalog count for more than words nearly every
  // listing shares). Sharing this product's Shopify productType only adds a
  // small nudge on top - it is not the primary signal.
  const giftCard = isGiftCard(product);
  const index = similarityIndex || buildSimilarityIndex(allProducts);
  const relatedProducts = giftCard ? [] : computeRelatedProducts(product, allProducts, index);

  const variants        = product.variants.edges.map(e => e.node);
  const images          = product.images.edges.map(e => e.node);
  const firstAvailable  = variants.find(v => v.availableForSale) || variants[0];
  const charRate        = perCharRate(product);
  const surchargeGid    = charRate ? PER_CHAR_SURCHARGE_VARIANTS[charRate] : null;
  const hasVariants     = variants.length > 1 || variants[0].title !== 'Default Title';
  const swatchMap       = buildSwatchMap(product);
  const allColors       = hasVariants && variants.every(v => swatchMap[v.title]);
  // Colour + another option (see colourOptionName): one row per option - colour
  // swatches, then text buttons. The per-variant .variant-btn buttons stay in the
  // page, hidden, so cart.js and ?variant= links keep working; an option click
  // clicks the matching hidden variant button.
  const colourOpt       = hasVariants && !allColors && !giftCard ? colourOptionName(product, swatchMap) : null;
  const optionNames     = colourOpt ? product.options.map(o => o.name) : [];
  // Only use variant-image mode when variants have 2+ distinct images -
  // color products often share the same image across all variants.
  const uniqueVariantImageUrls = new Set(variants.map(v => v.image?.url).filter(Boolean));
  const hasVariantImages = hasVariants && uniqueVariantImageUrls.size > 1;
  // Group by image URL so the same photo isn't shown as multiple thumbnails -
  // but keep every variant that shares it (e.g. two sizes with an identical
  // product shot) linked to that one thumbnail, rather than silently
  // dropping the later variant's thumbnail/highlight entirely.
  const variantsByImageUrl = new Map();
  if (hasVariantImages) {
    for (const v of variants) {
      if (!v.image?.url) continue;
      if (!variantsByImageUrl.has(v.image.url)) variantsByImageUrl.set(v.image.url, []);
      variantsByImageUrl.get(v.image.url).push(v);
    }
  }
  const variantsWithImages = [...variantsByImageUrl.values()].map(vs => ({
    ...vs[0],
    allVariantIds: vs.map(v => v.id),
  }));
  const mainImage     = hasVariantImages
    ? { ...(firstAvailable.image?.url ? firstAvailable.image : images[0]), altText: firstAvailable.title }
    : images[0];
  const price         = giftCard ? giftCardAmountLabel(firstAvailable) : formatPrice(firstAvailable.price.amount, firstAvailable.price.currencyCode);

  const breadcrumbItems = [
    { '@type': 'ListItem', position: 1, name: 'Home',  item: SITE_URL + '/' },
    { '@type': 'ListItem', position: 2, name: 'Shop',  item: SITE_URL + '/shop/' },
    ...(collection ? [{ '@type': 'ListItem', position: 3, name: collection.title, item: `${SITE_URL}/shop/collections/${collection.handle}/` },
                      { '@type': 'ListItem', position: 4, name: toTitleCase(product.title), item: `${SITE_URL}/shop/products/${product.handle}/` }]
                   : [{ '@type': 'ListItem', position: 3, name: toTitleCase(product.title), item: `${SITE_URL}/shop/products/${product.handle}/` }]),
  ];

  const shipping = sharedShippingAndReturns(variants.map(v => v.price.amount), { pageUrl: `${SITE_URL}/shop/products/${product.handle}/` });
  const structuredData = {
    '@context': 'https://schema.org',
    '@graph': [
      productJsonLd({
        name: toTitleCase(product.title),
        description: descriptionText(product.descriptionHtml, product.description),
        url: `${SITE_URL}/shop/products/${product.handle}/`,
        groupId: getNumericId(product.id),
        images: images.map(i => i.url),
        aggregateRating: reviewData?.count ? {
          '@type': 'AggregateRating',
          ratingValue: Number(reviewData.rating.toFixed(1)),
          reviewCount: reviewData.count,
        } : null,
        hasVariants,
        variants: variants.map(v => ({
          id: getNumericId(v.id),
          title: giftCard ? giftCardAmountLabel(v) : v.title,
          price: v.price.amount,
          currency: v.price.currencyCode,
          available: v.availableForSale,
          image: v.image?.url,
          options: giftCard ? [] : v.selectedOptions,
        })),
        // Google merchant listings: shipping and returns (Oct 25, 2026).
        // A gift card is emailed, so it has neither.
        // Written once per page (shipping.nodes below) and referenced by @id.
        offerExtras: giftCard ? undefined : price => ({ itemCondition: 'https://schema.org/NewCondition', ...shipping.extras(price) }),
        // Contact-only products show no price (their Shopify price is a ₹1 placeholder).
        withOffers: !isContactOnly(product),
      }),
      {
        '@type': 'BreadcrumbList',
        itemListElement: breadcrumbItems,
      },
      ...(giftCard || isContactOnly(product) ? [] : shipping.nodes),
    ].filter(Boolean),
  };

  const variantButtons = hasVariants
    ? variants.map(v => {
        const vPrice  = giftCard ? giftCardAmountLabel(v) : formatPrice(v.price.amount, v.price.currencyCode);
        const colorHex = swatchMap[v.title];
        const variantImage = v.image?.url || '';
        if (allColors && colorHex) {
          return `<button class="variant-btn color-swatch${v.id === firstAvailable.id ? ' active' : ''}"
                      data-variant-id="${getNumericId(v.id)}"
                      data-variant-gid="${v.id}"
                      data-price="${vPrice}"
                      data-image="${variantImage}"
                      title="${escAttr(v.title)}"
                      aria-label="${escAttr(v.title)}"
                      style="background:${colorHex};${colorHex === '#ffffff' ? 'border-color:#ddd;' : ''}"
                      ${!v.availableForSale ? 'disabled' : ''}>
                      ${!v.availableForSale ? '<span class="swatch-cross"></span>' : ''}
                  </button>`;
        }
        return `<button class="variant-btn${v.id === firstAvailable.id ? ' active' : ''}"
                    ${colourOpt ? `data-options="${escAttr(JSON.stringify(optionNames.map(n => optionValue(v, n) || '')))}"` : ''}
                    data-variant-id="${getNumericId(v.id)}"
                    data-variant-gid="${v.id}"
                    data-price="${vPrice}"
                    data-image="${variantImage}"
                    ${!v.availableForSale ? 'disabled' : ''}>
                    ${giftCard ? giftCardAmountLabel(v) : v.title}${!v.availableForSale ? ' (Sold Out)' : ''}
                </button>`;
      }).join('\n')
    : '';

  const optionGroups = colourOpt
    ? product.options.map((o, i) => {
        const current = optionValue(firstAvailable, o.name) || '';
        // A two-value add-on option ("None" + the add-on, e.g. Santa cap + gift box)
        // shows as Exclude / Include +price, with the add-on named in the heading.
        const names = o.optionValues.map(v => v.name);
        const addOn = o.name !== colourOpt && names.length === 2 && names.includes('None') ? names.find(n => n !== 'None') : null;
        const minPrice = val => Math.min(...variants.filter(v => optionValue(v, o.name) === val).map(v => parseFloat(v.price.amount)));
        const extra = addOn ? minPrice(addOn) - minPrice('None') : 0;
        const buttons = o.optionValues.map(val => {
          const active = val.name === current ? ' active' : '';
          const hex = o.name === colourOpt ? swatchMap[val.name] : null;
          if (addOn) {
            // One on/off toggle for the add-on (no Exclude/Include pair, no heading).
            if (val.name === 'None') return '';
            const price = extra > 0 ? ` for ${formatPrice(extra, firstAvailable.price.currencyCode)}` : '';
            return `<button type="button" class="option-btn option-toggle${active}" role="switch" aria-checked="${active ? 'true' : 'false'}" data-option-index="${i}" data-value="${escAttr(val.name)}" data-off-value="None"><span class="option-toggle-text">Include ${escAttr(o.name)}${price}<small>${escAttr(val.name)}</small></span></button>`;
          }
          return hex
            ? `<button type="button" class="option-btn color-swatch${active}" data-option-index="${i}" data-value="${escAttr(val.name)}"
                       title="${escAttr(val.name)}" aria-label="${escAttr(val.name)}"
                       style="background:${hex};${hex === '#ffffff' ? 'border-color:#ddd;' : ''}"></button>`
            : `<button type="button" class="option-btn${active}" data-option-index="${i}" data-value="${escAttr(val.name)}">${escAttr(val.name)}</button>`;
        }).join('\n');
        if (addOn) {
          return `<div class="variant-buttons option-buttons option-toggle-row">${buttons}</div>`;
        }
        return `<p class="variants-label">${o.name === colourOpt ? 'Colour' : escAttr(o.name)}: <span class="option-label" data-option-index="${i}">${escAttr(current)}</span></p>
                        <div class="variant-buttons option-buttons">${buttons}</div>`;
      }).join('\n')
    : '';

  const imageThumbnails = hasVariantImages
    ? variantsWithImages.map(v => `
        <img src="${resizedImageUrl(v.image.url, IMG_WIDTH_THUMB)}" ${imgDimAttrs(v.image, IMG_WIDTH_THUMB)} alt="${escAttr(productImageAlt(product, v.title))}"
             class="thumbnail${v.allVariantIds.includes(firstAvailable.id) ? ' active' : ''}"
             data-full-src="${resizedImageUrl(v.image.url, IMG_WIDTH_MAIN)}"
             data-variant-gid="${v.allVariantIds.join(',')}"
             data-price="${formatPrice(v.price.amount, v.price.currencyCode)}"
             data-variant-title="${v.title}"
             loading="lazy">`).join('')
      // Also include product images not tied to any variant (lifestyle/detail shots) -
      // otherwise they'd never render since variant images replace the gallery above.
      + images.filter(img => !uniqueVariantImageUrls.has(img.url)).map(img => `
          <img src="${resizedImageUrl(img.url, IMG_WIDTH_THUMB)}" ${imgDimAttrs(img, IMG_WIDTH_THUMB)} alt="${escAttr(productImageAlt(product, img.altText))}"
               class="thumbnail" data-full-src="${resizedImageUrl(img.url, IMG_WIDTH_MAIN)}" loading="lazy">`).join('')
    : images.length > 1
      ? images.map((img, i) => `
          <img src="${resizedImageUrl(img.url, IMG_WIDTH_THUMB)}" ${imgDimAttrs(img, IMG_WIDTH_THUMB)} alt="${escAttr(productImageAlt(product, img.altText))}"
               class="thumbnail${i === 0 ? ' active' : ''}" data-full-src="${resizedImageUrl(img.url, IMG_WIDTH_MAIN)}" loading="lazy">`).join('')
      : '';

  const videoItems = (product.media?.edges || [])
    .map(e => e.node)
    .filter(m => m.mediaContentType === 'VIDEO' || m.mediaContentType === 'EXTERNAL_VIDEO');

  const videoThumbnails = videoItems.map(v => {
    const poster = v.previewImage?.url || '';
    if (v.mediaContentType === 'VIDEO') {
      const src = v.sources?.find(s => s.mimeType === 'video/mp4')?.url || v.sources?.[0]?.url || '';
      return `<div class="thumbnail video-thumb"
                   data-video-src="${escAttr(src)}"
                   data-video-poster="${escAttr(poster)}">
                 <img src="${escAttr(resizedImageUrl(poster, IMG_WIDTH_THUMB))}" alt="Video preview" loading="lazy">
                 <span class="video-thumb-play"><i class="fa-solid fa-play"></i></span>
             </div>`;
    } else {
      return `<div class="thumbnail video-thumb"
                   data-embed-url="${escAttr(v.embeddedUrl || '')}"
                   data-video-poster="${escAttr(poster)}">
                 <img src="${escAttr(resizedImageUrl(poster, IMG_WIDTH_THUMB))}" alt="Video preview" loading="lazy">
                 <span class="video-thumb-play"><i class="fa-solid fa-play"></i></span>
             </div>`;
    }
  }).join('');

  const thumbnails = imageThumbnails + videoThumbnails;
  const showThumbnails = thumbnails.length > 0;

  const waText = encodeURIComponent(`Hi! I'm interested in ${product.title}\n${SITE_URL}/shop/products/${product.handle}/`);

  return `<!DOCTYPE html>
<html lang="en">
<head>
    ${headHtml(base, shopBase, {
      title: escAttr(seoPageTitle(product.seo?.title, toTitleCase(product.title))),
      description: escAttr(productMetaDescription(product, giftCard)),
      ogImage: resizedImageUrl(mainImage?.url, IMG_WIDTH_OG),
      ogUrl: `${SITE_URL}/shop/products/${product.handle}/`,
      structuredData,
      ogType: 'product',
      // Contact-only products show no price (₹1 placeholder in Shopify).
      ogPrice: isContactOnly(product) ? null : firstAvailable.price,
    })}
</head>
<body>
    ${shopHeaderHtml(base, shopBase)}
    <div class="header-spacer"></div>
    ${shopTrustStripHtml(base)}

    <section class="product-page">
        <div class="container">
            <nav class="breadcrumb" aria-label="Breadcrumb">
                <a href="${base}">Home</a>
                <span>›</span>
                <a href="${shopBase}">Shop</a>
                ${collection ? `<span>›</span><a href="${shopBase}collections/${collection.handle}/">${collection.title}</a>` : ''}
                <span>›</span>
                <span>${toTitleCase(product.title)}</span>
            </nav>

            <div class="product-layout">
                <div class="product-images">
                    <div class="main-image-wrap">
                        ${mainImage
                          ? `<img id="main-image" src="${resizedImageUrl(mainImage.url, IMG_WIDTH_MAIN)}" srcset="${srcsetFor(mainImage.url, IMG_WIDTH_MAIN_SRCSET)}" sizes="${IMG_WIDTH_MAIN_SIZES}" ${imgDimAttrs(mainImage, IMG_WIDTH_MAIN)} alt="${escAttr(productImageAlt(product, mainImage.altText))}" fetchpriority="high">`
                          : '<div class="no-image"><i class="fa-solid fa-cube"></i></div>'
                        }
                        <video id="main-video" style="display:none" autoplay muted loop playsinline controls></video>
                        <iframe id="main-iframe" style="display:none" frameborder="0" allow="autoplay; fullscreen" allowfullscreen></iframe>
                    </div>
                    ${showThumbnails ? `<div class="thumbnails">${thumbnails}</div>` : ''}
                    ${PRODUCT_CUSTOMER_PHOTOS && !giftCard && reviewData?.reviews?.length ? productCustomerPhotosHtml(product, reviewData.reviews) : ''}
                </div>

                <div class="product-details">
                    <h1>${toTitleCase(product.title)}</h1>
                    ${reviewData?.count ? starsHtml(reviewData.rating, reviewData.count, 'lg') : ''}
                    ${isContactOnly(product) ? '' : `<p class="product-price${isCustomPrice(product) ? ' custom-price' : ''}" id="product-price">${price}${isCustomPrice(product) ? '<span class="indicative-label">Final price varies with customization</span>' : ''}</p>`}

                    ${isBundle(product) ? `
                    <div class="bundle-includes">
                        <p class="bundle-includes-label">This bundle includes</p>
                        <div class="bundle-includes-list">
                            ${bundleComponents(product).map(c => `
                            <a href="${shopBase}products/${c.handle}/" class="bundle-includes-item">
                                ${c.image
                                  ? `<img src="${resizedImageUrl(c.image.url, IMG_WIDTH_THUMB_RAIL)}" ${imgDimAttrs(c.image, IMG_WIDTH_THUMB_RAIL)} alt="${escAttr(c.image.altText || c.title)}" loading="lazy">`
                                  : '<div class="no-image"><i class="fa-solid fa-cube"></i></div>'
                                }
                                <span class="bundle-includes-title">${toTitleCase(c.title)}</span>
                                ${c.variantTitle && c.variantTitle !== 'Default Title' ? `<span class="bundle-includes-variant">${escAttr(c.variantTitle)}</span>` : ''}
                                ${c.quantity > 1 ? `<span class="bundle-includes-qty">× ${c.quantity}</span>` : ''}
                            </a>`).join('')}
                        </div>
                    </div>` : ''}

                    ${hasVariants ? `
                    <div class="variants-section">
                        ${colourOpt ? `${optionGroups}
                        <div class="variant-buttons" id="variant-buttons" style="display:none" data-colour-index="${optionNames.indexOf(colourOpt)}">
                            ${variantButtons}
                        </div>` : `<p class="variants-label">${allColors ? `Colour: <span id="selected-variant-label">${firstAvailable.title}</span>` : giftCard ? 'Amount:' : 'Select Option:'}</p>
                        <div class="variant-buttons" id="variant-buttons">
                            ${variantButtons}
                        </div>`}
                    </div>` : ''}

                    ${product.tags.includes('personalized') ? `
                    <div class="personalization-field">
                        <label for="custom-text">Personalization <span class="required">*</span></label>
                        <input type="text" id="custom-text" maxlength="20" placeholder="Enter the text to be printed">
                        <p class="field-hint">${charRate
                          ? `${formatPrice(firstAvailable.price.amount, firstAvailable.price.currencyCode)} for the first character, +${formatPrice(charRate, firstAvailable.price.currencyCode)} per character after that.`
                          : HEARTS_ONLY_TEXT[product.handle] ?? 'This text will appear on your item exactly as entered.'}</p>${HEARTS_ONLY_TEXT[product.handle] ? `
                        <p class="field-problem" id="custom-text-error" role="alert" hidden></p>` : ''}
                    </div>` : ''}

                    ${giftCard ? `
                    <fieldset class="giftcard-recipient">
                        <legend>Send it to someone <span class="optional">(optional)</span></legend>
                        <p class="field-hint">Leave this empty and the card comes to your email, to forward or print.</p>
                        <div class="personalization-field">
                            <label for="gc-email">Their email</label>
                            <input type="email" id="gc-email" autocomplete="off" placeholder="name@example.com">
                        </div>
                        <div class="personalization-field">
                            <label for="gc-name">Their name</label>
                            <input type="text" id="gc-name" autocomplete="off" maxlength="60">
                        </div>
                        <div class="personalization-field">
                            <label for="gc-message">Your message</label>
                            <textarea id="gc-message" rows="3" maxlength="200" placeholder="Happy birthday!"></textarea>
                        </div>
                        <div class="personalization-field">
                            <label for="gc-send-on">Send on</label>
                            <input type="date" id="gc-send-on" min="${istDatePlus(0)}" max="${istDatePlus(90)}">
                            <p class="field-hint">Leave empty to send it now.</p>
                        </div>
                        <p class="giftcard-error" id="gc-error" role="alert" hidden></p>
                    </fieldset>` : ''}

                    <div class="product-actions">
                        ${isContactOnly(product) || isCustomPrice(product) ? '' : `
                        <button id="add-to-cart-btn"
                                class="btn-primary add-to-cart-btn"
                                data-variant-gid="${firstAvailable.id}"
                                ${product.tags.includes('personalized') ? 'data-personalized="true"' : ''}${HEARTS_ONLY_TEXT[product.handle] ? ' data-hearts-only="true"' : ''}
                                ${giftCard ? 'data-gift-card="true"' : ''}
                                ${variants.every(v => !v.availableForSale) ? 'data-sold-out="true"' : ''}
                                ${charRate ? `data-per-char-rate="${charRate}" data-surcharge-gid="${surchargeGid}" data-base-price="${firstAvailable.price.amount}" data-for-product="${escAttr(toTitleCase(product.title))}"` : ''}>
                            Add to Cart
                        </button>`}
                        <button class="wishlist-btn btn-secondary wishlist-page-btn"
                                data-handle="${product.handle}"
                                data-title="${escAttr(product.title)}"
                                data-price="${isContactOnly(product) ? '' : price}"
                                data-image="${mainImage?.url || ''}"
                                data-url="${SITE_URL}/shop/products/${product.handle}/"
                                aria-label="Add to wishlist">
                            <i class="fa-regular fa-heart"></i> Wishlist
                        </button>
                        <a href="https://wa.me/917558783018?text=${waText}"
                           class="btn-secondary whatsapp-btn"
                           target="_blank">
                            <i class="fa-brands fa-whatsapp"></i> ${isContactOnly(product) || isCustomPrice(product) ? 'Order on WhatsApp' : 'Ask on WhatsApp'}
                        </a>
                    </div>

                    ${giftCard || isContactOnly(product) || isCustomPrice(product) || LWHoliday.HOLIDAY.off || LWHoliday.istToday() > LWHoliday.HOLIDAY.until ? '' : `<p class="holiday-note" data-holiday-from="${LWHoliday.HOLIDAY.from}" data-holiday-to="${LWHoliday.HOLIDAY.until}"><i class="fa-solid fa-calendar-days" aria-hidden="true"></i> ${LWHoliday.COPY.note}</p>`}

                    ${giftCard
                      ? '<p class="giftcard-delivery"><i class="fa-solid fa-envelope"></i> Delivered by email - no shipping. Spend it on anything in the store.</p>'
                      : isContactOnly(product) || isCustomPrice(product) ? '' : `<div class="orderby" data-orderby data-dispatch="${escAttr(LWPromise.dispatchLine({ personalised: isPersonalised(product) }))}"${isPersonalised(product) ? ' data-personalised' : ''} hidden></div>`}

                    ${PRODUCT_ICON_ROW || isContactOnly(product) || isCustomPrice(product) || giftCard ? '' : promiseRowHtml(isPersonalised(product), parseFloat(product.priceRange.minVariantPrice.amount))}

                    ${ageWarningFor(product.handle) ? `<p class="age-warning">${ageWarningFor(product.handle)}</p>` : ''}

                    ${PRODUCT_ICON_ROW && !isContactOnly(product) && !isCustomPrice(product) && !giftCard ? iconRowHtml(isPersonalised(product), parseFloat(product.priceRange.minVariantPrice.amount)) : ''}

                    ${PRODUCT_DETAILS_BOX && !giftCard ? productDetailsHtml(hasVariants && allColors ? variants.map(v => toTitleCase(v.title)) : colourOpt ? product.options.find(o => o.name === colourOpt).optionValues.map(v => toTitleCase(v.name)) : [], sizeFor(product, { fallback: SIZE_FALLBACK_TO_DESCRIPTION })) : ''}

                    <div class="product-description">
                        <h3>About this product</h3>
                        ${sanitizeDescriptionHtml(product.descriptionHtml) || `<p>${product.description}</p>`}
                    </div>
                </div>
            </div>
        </div>

        ${reviewData?.reviews?.length ? `
        <div class="container">
        <div class="reviews-section" id="customer-reviews">
            <h3>Customer Reviews</h3>
            <div class="reviews-aggregate">
                ${starsHtml(reviewData.rating, reviewData.count, 'lg')}
            </div>
            <div class="reviews-list">
                ${reviewData.reviews.map(reviewCardHtml).join('\n')}
            </div>
            ${reviewData.reviews.length > 3 ? `<button type="button" class="reviews-show-all" onclick="this.closest('.reviews-section').classList.add('reviews-section--expanded'); this.remove();">Show all ${reviewData.reviews.length} reviews</button>` : ''}
        </div>
        </div>` : ''}

        ${relatedProducts.length ? `
        <div class="container">
        <div class="related-products-section">
            <h3>You May Also Like</h3>
            <div class="related-products-row">
${relatedProducts.map(p => productCardHtml(p, `${shopBase}products/`, reviewsMap[p.handle])).join('\n')}
            </div>
        </div>
        </div>` : ''}

        <div id="review-lightbox" class="review-lightbox">
            <div class="review-lightbox-content">
                <button type="button" class="review-lightbox-close" aria-label="Close" onclick="closeReviewLightbox()">&times;</button>
                <img id="review-lightbox-img" src="" alt="Customer review photo">
                <div id="review-lightbox-caption" class="review-lightbox-caption">
                    <span id="review-lightbox-stars" class="review-lightbox-stars"></span>
                    <p id="review-lightbox-body" class="review-lightbox-body"></p>
                    <p id="review-lightbox-name" class="review-lightbox-name"></p>
                </div>
            </div>
        </div>
    </section>

    ${footerHtml(base)}

    <script>
        const mainImg   = document.getElementById('main-image');
        const mainVideo = document.getElementById('main-video');
        const mainIframe = document.getElementById('main-iframe');

        function openReviewLightbox(src, rating, name, body) {
            const lightbox = document.getElementById('review-lightbox');
            const img = document.getElementById('review-lightbox-img');
            const caption = document.getElementById('review-lightbox-caption');
            const starsEl = document.getElementById('review-lightbox-stars');
            const bodyEl = document.getElementById('review-lightbox-body');
            const nameEl = document.getElementById('review-lightbox-name');
            if (!lightbox || !img) return;
            img.src = src;
            if (caption && rating) {
                starsEl.textContent = '★'.repeat(rating) + '☆'.repeat(5 - rating);
                bodyEl.textContent = body ? '“' + body + '”' : '';
                nameEl.textContent = name || '';
                caption.style.display = 'block';
            } else if (caption) {
                caption.style.display = 'none';
            }
            lightbox.classList.add('review-lightbox--open');
        }

        function closeReviewLightbox() {
            const lightbox = document.getElementById('review-lightbox');
            if (lightbox) lightbox.classList.remove('review-lightbox--open');
        }
        // a click on the dark backdrop (not on the photo or caption) closes it
        document.getElementById('review-lightbox')?.addEventListener('click', e => {
            if (e.target === e.currentTarget) closeReviewLightbox();
        });

        // "See all reviews" in the photos row: show the whole list (what the Show all button does), then
        // scroll to the section (the href stays as a no-script fallback).
        document.querySelectorAll('.customer-photos-all').forEach(a => a.addEventListener('click', e => {
            const section = document.querySelector('.reviews-section');
            if (!section) return;
            e.preventDefault();
            section.classList.add('reviews-section--expanded');
            section.querySelector('.reviews-show-all')?.remove();
            section.scrollIntoView({ behavior: 'smooth', block: 'start' });   // keeps scroll-margin-top (header offset)
        }));

        document.querySelectorAll('.review-picture, .review-strip-photo').forEach(el => {
            el.addEventListener('click', () => {
                const d = el.dataset;
                openReviewLightbox(d.full, parseInt(d.rating, 10), d.name, d.body);
            });
        });

        document.addEventListener('keydown', e => {
            if (e.key === 'Escape') closeReviewLightbox();
        });

        function showMainImage(src) {
            if (mainVideo) { mainVideo.pause(); mainVideo.style.display = 'none'; }
            if (mainIframe) { mainIframe.src = ''; mainIframe.style.display = 'none'; }
            if (mainImg && src) {
                mainImg.style.display = '';
                const base = src.split('?')[0];
                mainImg.src = \`\${base}?width=${IMG_WIDTH_MAIN}\`;
                mainImg.srcset = [${IMG_WIDTH_MAIN_SRCSET.map(w => `\`\${base}?width=${w} ${w}w\``).join(', ')}].join(', ');
            } else if (mainImg) {
                mainImg.style.display = '';
            }
        }

        function selectVariantBtn(btn, updateUrl = true) {
            document.querySelectorAll('.variant-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            const priceEl = document.getElementById('product-price'); if (priceEl) priceEl.textContent = btn.dataset.price;
            const label = document.getElementById('selected-variant-label');
            if (label) label.textContent = btn.title || btn.textContent.trim();
            // Only swap the image when thumbnails are variant-linked;
            // color-swatch products share one image across variants and should not reset it.
            const hasVariantThumbs = !!document.querySelector('.thumbnail[data-variant-gid]');
            if (btn.dataset.image && hasVariantThumbs) {
                showMainImage(btn.dataset.image);
                // A thumbnail's data-variant-gid can be a comma-separated list when
                // multiple variants share one photo (see build-shop.js variantsWithImages).
                document.querySelectorAll('.thumbnail, .video-thumb').forEach(t => {
                    const gids = (t.dataset.variantGid || '').split(',');
                    t.classList.toggle('active', gids.includes(btn.dataset.variantGid));
                
                });
                revealThumb();
            }
            if (updateUrl) {
                const url = new URL(location.href);
                url.searchParams.set('variant', btn.dataset.variantId);
                history.replaceState(null, '', url);
            }
            syncOptionBtns(btn);
        }

        // Keep the active thumbnail in view in the sideways strip (no page scroll).
        function revealThumb() {
            const strip = document.querySelector('.thumbnails');
            const el = strip && strip.querySelector('.thumbnail.active, .video-thumb.active');
            if (!el) return;
            const left = el.offsetLeft - (strip.clientWidth - el.offsetWidth) / 2;
            strip.scrollTo({ left: Math.max(0, left), behavior: 'smooth' });
        }

        // Option rows (colour + another option): show the active variant's values.
        function syncOptionBtns(btn) {
            if (!btn || !btn.dataset.options) return;
            const vals = JSON.parse(btn.dataset.options);
            document.querySelectorAll('.option-btn').forEach(o => { const on = vals[o.dataset.optionIndex] === o.dataset.value; o.classList.toggle('active', on); if (o.classList.contains('option-toggle')) o.setAttribute('aria-checked', on ? 'true' : 'false'); });
            document.querySelectorAll('.option-label[data-option-index]').forEach(l => { l.textContent = vals[l.dataset.optionIndex] || ''; });
        }

        document.querySelectorAll('.variant-btn').forEach(btn => {
            btn.addEventListener('click', () => selectVariantBtn(btn));
        });

        // An option click picks the hidden variant button with that combination
        // (its click also updates the cart button via cart.js).
        document.querySelectorAll('.option-btn').forEach(ob => {
            ob.addEventListener('click', () => {
                const want = [];
                document.querySelectorAll('.option-btn.active').forEach(o => { want[o.dataset.optionIndex] = o.dataset.value; });
                // A switched-off toggle has no active button: it stands for its off value ("None").
                document.querySelectorAll('.option-toggle:not(.active)').forEach(t => { want[t.dataset.optionIndex] = t.dataset.offValue; });
                // A toggle flips between its add-on value and its off value ("None").
                want[ob.dataset.optionIndex] = ob.classList.contains('option-toggle') && ob.classList.contains('active') ? ob.dataset.offValue : ob.dataset.value;
                const key = JSON.stringify(want);
                const match = [...document.querySelectorAll('.variant-btn[data-options]')].find(b => b.dataset.options === key);
                if (match && !match.disabled) match.click();
            });
        });

        // Preselect the variant named in the URL (e.g. shared/bookmarked link), if any.
        (function() {
            // ?variant= (shared links, history.replaceState) or #variant= (collection add-on cards).
            const wantedId = new URLSearchParams(location.search).get('variant')
                          || new URLSearchParams(location.hash.slice(1)).get('variant');
            if (!wantedId) return;
            const btn = document.querySelector(\`.variant-btn[data-variant-id="\${wantedId}"]\`);
            if (btn) selectVariantBtn(btn, false);
        })();

        // Thumbnail click - handles images and video thumbnails
        document.querySelectorAll('.thumbnail, .video-thumb').forEach(thumb => {
            thumb.addEventListener('click', () => {
                document.querySelectorAll('.thumbnail, .video-thumb').forEach(t => t.classList.remove('active'));
                thumb.classList.add('active');
                revealThumb();

                if (thumb.dataset.videoSrc) {
                    if (mainImg) mainImg.style.display = 'none';
                    if (mainIframe) { mainIframe.src = ''; mainIframe.style.display = 'none'; }
                    if (mainVideo) {
                        mainVideo.src = thumb.dataset.videoSrc;
                        mainVideo.poster = thumb.dataset.videoPoster || '';
                        mainVideo.style.display = '';
                        mainVideo.play();
                    }
                } else if (thumb.dataset.embedUrl) {
                    if (mainImg) mainImg.style.display = 'none';
                    if (mainVideo) { mainVideo.pause(); mainVideo.style.display = 'none'; }
                    if (mainIframe) { mainIframe.src = thumb.dataset.embedUrl; mainIframe.style.display = ''; }
                } else {
                    showMainImage(thumb.dataset.fullSrc || thumb.src);
                    if (thumb.dataset.variantGid) {
                        // Pick the first variant sharing this thumbnail's image as the
                        // one to activate - the others remain reachable via their own
                        // variant buttons, which show the same (correct) image too.
                        const thumbGids = thumb.dataset.variantGid.split(',');
                        let btn = document.querySelector(\`.variant-btn[data-variant-gid="\${thumbGids[0]}"]\`);
                        // Option rows: a photo of one variant changes only the colour; a photo
                        // shared by several (the Santa cap photo, all colours) changes only what
                        // they have in common (the add-on). The other choices stay.
                        const current = document.querySelector('.variant-btn.active');
                        if (btn && btn.dataset.options && current && current.dataset.options) {
                            const cur = JSON.parse(current.dataset.options);
                            const colourIndex = Number(document.getElementById('variant-buttons').dataset.colourIndex);
                            const opts = thumbGids.map(g => document.querySelector('.variant-btn[data-variant-gid="' + g + '"]')).filter(Boolean).map(b => JSON.parse(b.dataset.options));
                            const decides = i => opts.length === 1 ? i === colourIndex : opts.every(o => o[i] === opts[0][i]);
                            const key = JSON.stringify(cur.map((v, i) => decides(i) ? opts[0][i] : v));
                            const keep = [...document.querySelectorAll('.variant-btn[data-options]')].find(b => b.dataset.options === key);
                            if (keep) btn = keep;
                        }
                        if (btn) {
                            document.querySelectorAll('.variant-btn').forEach(b => b.classList.remove('active'));
                            btn.classList.add('active');
                            syncOptionBtns(btn);
                            const priceEl2 = document.getElementById('product-price'); if (priceEl2) priceEl2.textContent = btn.dataset.price || thumb.dataset.price;
                            const label = document.getElementById('selected-variant-label');
                            if (label) label.textContent = thumb.dataset.variantTitle || '';
                            const url = new URL(location.href);
                            url.searchParams.set('variant', btn.dataset.variantId);
                            history.replaceState(null, '', url);
                        }
                    }
                }
            });
        });

        (function() {
            const waBtn = document.querySelector('.whatsapp-btn');
            const customTextInput = document.getElementById('custom-text');
            if (!waBtn || !customTextInput) return;
            const baseText = ${JSON.stringify(`Hi! I'm interested in ${product.title}`)};
            function updateWaLink() {
                const val = customTextInput.value.trim();
                const msg = val ? baseText + '. Custom text: "' + val + '"' : baseText;
                waBtn.href = 'https://wa.me/917558783018?text=' + encodeURIComponent(msg);
            }
            customTextInput.addEventListener('input', updateWaLink);
        })();

        ${charRate ? `
        (function() {
            const addBtn = document.getElementById('add-to-cart-btn');
            const customTextInput = document.getElementById('custom-text');
            const priceEl = document.getElementById('product-price');
            if (!addBtn || !customTextInput || !priceEl) return;
            const basePrice = parseFloat(addBtn.dataset.basePrice);
            const rate = parseFloat(addBtn.dataset.perCharRate);
            const currencyCode = ${JSON.stringify(firstAvailable.price.currencyCode)};
            function fmt(amount) {
                return currencyCode === 'INR' ? '₹' + amount.toFixed(0) : currencyCode + ' ' + amount.toFixed(2);
            }
            function updatePrice() {
                const len = customTextInput.value.trim().length;
                const extraChars = Math.max(0, len - 1);
                priceEl.textContent = fmt(basePrice + extraChars * rate);
            }
            customTextInput.addEventListener('input', updatePrice);
        })();` : ''}

        document.addEventListener('DOMContentLoaded', () => {
            if (typeof gtag === 'function') gtag('event', 'view_item', {
                currency: ${JSON.stringify(firstAvailable.price.currencyCode)},
                value:    ${parseFloat(firstAvailable.price.amount).toFixed(2)},
                items: [{
                    item_id:   ${JSON.stringify(product.handle)},
                    item_name: ${JSON.stringify(product.title)},
                    price:     ${parseFloat(firstAvailable.price.amount).toFixed(2)},
                }],
            });
            if (typeof fbq === 'function') fbq('track', 'ViewContent', {
                content_name: ${JSON.stringify(product.title)},
                content_ids:  [${JSON.stringify(getNumericId(product.id))}],
                content_type: 'product',
                value:        ${parseFloat(firstAvailable.price.amount).toFixed(2)},
                currency:     ${JSON.stringify(firstAvailable.price.currencyCode)},
            });
        });
    </script>
    ${swatchDataScript([product])}
    <script src="${shopBase}auth.js?v=${BUILD_VER}"></script>
    <script src="/holiday.js?v=${BUILD_VER}"></script>
    <script src="${shopBase}promise-row.js?v=${BUILD_VER}"></script>
    <script src="${shopBase}cart.js?v=${BUILD_VER}"></script>
    <script src="${shopBase}search.js?v=${BUILD_VER}"></script>
    <script src="${shopBase}wishlist.js?v=${BUILD_VER}"></script>
    <script src="${base}script.js"></script>
</body>
</html>`;
}

// ── Collage cell images (banner + homepage carousel) ─────────────────────────
// n cells share the row equally; each crops its photo with object-fit: cover.
// Box sizes follow the CSS: .collection-banner (shop.css) is 180px tall up to
// 768px wide and 260px above, inside the 1200px container; the homepage
// .hero-carousel-wrap (styles.css) is 240px tall up to 576px, 300px up to
// 900px, and above that fills 70vh beside the text column (cells about 151px
// wide; 440px tall covers a 2560x1440 screen).
const BANNER_BOXES = {
  banner: n => [
    { maxWidth: 768, w: (768 - 40) / n, h: 180 },
    { w: (1200 - 40) / n, h: 260 },
  ],
  hero: n => [
    { maxWidth: 576, w: (576 - 40) / n, h: 240 },
    { maxWidth: 900, w: (900 - 40) / n, h: 300 },
    { w: 800 / n, h: 440 },
  ],
};

// Homepage carousel cells are tall and narrow: with 5 photos, width/height is
// at most 0.60 on every screen measured (360 to 2560px wide). cover would
// throw away most of a landscape photo's width, so those photos are fetched
// already centre-cropped to 1.25x the widest cell shape (the same pixels show).
// Shop/collection banner cells are near-square or wider: not cropped.
const HERO_MAX_CELL_ASPECT_5 = 0.60;
function heroCropAspect(n) {
  return HERO_MAX_CELL_ASPECT_5 * 5 / n * 1.25;
}

function bannerImgAttrs(img, n, layout) {
  const aspect = img.width > 0 && img.height > 0 ? img.width / img.height : 1;
  const crop = layout === 'hero' && aspect > heroCropAspect(n) ? heroCropAspect(n) : null;
  if (crop) {
    const h = Math.round(IMG_WIDTH_BANNER / crop);
    return `src="${croppedImageUrl(img.url, IMG_WIDTH_BANNER, h)}" srcset="${srcsetFor(img.url, IMG_WIDTH_BANNER_SRCSET, crop)}" sizes="${coverSizes(crop, BANNER_BOXES[layout](n))}" width="${IMG_WIDTH_BANNER}" height="${h}"`;
  }
  return `src="${resizedImageUrl(img.url, IMG_WIDTH_BANNER)}" srcset="${srcsetFor(img.url, IMG_WIDTH_BANNER_SRCSET)}" sizes="${coverSizes(aspect, BANNER_BOXES[layout](n))}" ${imgDimAttrs(img, IMG_WIDTH_BANNER)}`;
}

// ── Collage banner (shared by shop index + collection pages) ─────────────────
// images: array of { url, altText } - up to 5 used

function collagebannerHtml(title, description, images, eyebrow = '') {
  const seen = new Set();
  const imgs = images
    .filter(i => i?.url && !seen.has(i.url) && seen.add(i.url))
    .slice(0, 5);
  const cells = imgs.map(img => `
            <div class="banner-cell">
                <img ${bannerImgAttrs(img, imgs.length, 'banner')} alt="${escAttr(img.altText || title)}" loading="lazy">
            </div>`).join('');
  return `
    <div class="collection-banner">
        <div class="banner-collage">${cells}
        </div>
        <div class="collection-banner-overlay">
            ${eyebrow ? `<p class="collection-banner-eyebrow">${eyebrow}</p>` : ''}
            <h1>${title}</h1>
            ${description ? `<p>${description}</p>` : ''}
        </div>
    </div>`;
}

// ── Homepage hero carousel slides (index.html) ───────────────────────────────
// Generates collage-style slides from each collection's product images,
// matching the same banner-collage pattern used on shop/collection pages.

// ── Homepage hero (index.html) ────────────────────────────────────────────────
// While HERO_FESTIVE is set, the hero's eyebrow, heading, left-hand callouts,
// CTA and carousel are all about its collections. Set it to null after the
// season to restore the evergreen hero below - nothing to hand-edit.
// Nov 9 2026: the Diwali/Halloween festive object is in git history before the Nov 9 2026 cleanup.
// Christmas 2026 (removed Dec 25): that festive object is in git history. A future one has
// theme, heading, collections, callouts and cta, like HERO_EVERGREEN plus `theme` and `collections`.
// `theme` adds hero-eyebrow--<theme>; callout/cta themes style their cards and button (styles.css).
// Prices here are typed by hand - tests/hero.unit.test.js checks "from ₹N" against the product page.
const HERO_FESTIVE = null;

// The Christmas paper strip under the logo on every shop page (hand-written pages:
// node scripts/apply-christmas-ribbon.js, --remove to take it out).
const CHRISTMAS_RIBBON = false;

// The hero outside festivals: shop first (Rahul, Oct 24), services last. Same shape as HERO_FESTIVE;
// the carousel shows every in-season collection.
const HERO_EVERGREEN = {
  heading: 'Gifts and decor, <span class="brand-text">made to order</span>',
  callouts: [
    { faIcon: 'fa-lightbulb', name: 'Lamps &amp; Lighting', desc: 'Table lamps, lanterns &amp; LED tea lights', href: 'shop/collections/lamps-and-lighting/' },
    { faIcon: 'fa-signature', name: 'Made for You', desc: 'Name keyrings, nameplates &amp; personalised gifts', href: 'shop/collections/made-for-you/' },
    { faIcon: 'fa-cube', name: 'Custom 3D Printing', desc: 'Send us your idea or file, we design and print it', href: 'services/on-demand/' },
  ],
  cta: { label: 'Shop all gifts', href: 'shop/' },
};

// Delivery line under the hero button, both seasons. Ranges are the FAQ's (Pune and Mumbai 3-5 days
// up to 6-8 for the rest of India, order to door) - change both together.
// Evergreen carousel: the first few in-season collections (16 dots crowd the caption on phones).
const HERO_EVERGREEN_SLIDES = 6;

const HERO_DELIVERY_LINE = 'Printed to order in Pune. Arrives in 3 to 8 days anywhere in India.';
const HERO_TRUST_ITEMS = [
  { faIcon: 'fa-truck-fast', text: 'Free shipping from ₹299' },
];

// The H1 is the brand and category line (HERO_H1, styled as the small eyebrow); the big seasonal
// heading under it is a <p>, so search engines and assistants read what the site is, not the season
// (SEO plan PR 13).
const HERO_H1 = 'LayerWeaver · 3D printed gifts, Pune';

function heroHeaderHtml(festive) {
  const hero = festive || HERO_EVERGREEN;
  const eyebrowClass = festive ? ` hero-eyebrow--festive${festive.theme ? ` hero-eyebrow--${festive.theme}` : ''}` : '';
  return `                    <h1 class="hero-eyebrow${eyebrowClass}">${HERO_H1}</h1>
                    <p class="hero-title">${hero.heading}</p>`;
}

// ratingBadge: the current badge markup, kept between its own markers so the rating step
// further down can refresh it (and a build without reviews keeps the old one).
function heroLeftHtml(festive, ratingBadge = '') {
  const hero = festive || HERO_EVERGREEN;
  const items = hero.callouts.map(c => {
    const icon = c.faIcon ? `<i class="fa-solid ${c.faIcon}"></i>` : `<span aria-hidden="true">${c.icon}</span>`;
    const linkTheme = c.theme ? ` hero-service-link--${c.theme}` : '';
    return `                    <li class="hero-service-item">
                        <a href="${c.href}" class="hero-service-link${linkTheme}">
                            <div class="hero-service-icon">${icon}</div>
                            <div class="hero-service-info">
                                <span class="hero-service-name">${c.name}</span>
                                <span class="hero-service-desc">${c.desc}</span>
                            </div>
                        </a>
                    </li>`;
  }).join('\n');
  const trust = HERO_TRUST_ITEMS.map(t =>
    `\n                    <span class="hero-trust-item"><i class="fa-solid ${t.faIcon}" aria-hidden="true"></i> ${t.text}</span>`).join('');
  return `                <ul class="hero-services${festive ? ' hero-services--festive' : ''}">
${items}
                </ul>
                <div class="hero-cta">
                <a href="${hero.cta.href}" class="hero-shop-btn${hero.cta.theme ? ` hero-shop-btn--${hero.cta.theme}` : ''}"><i class="fa-solid fa-bag-shopping"></i> ${hero.cta.label}</a>
                <a href="shipping-policy/" class="hero-delivery"><i class="fa-solid fa-box" aria-hidden="true"></i> ${HERO_DELIVERY_LINE}</a>
                <div class="hero-trust">
<!-- HERO-RATING-BADGE-START -->${ratingBadge}<!-- HERO-RATING-BADGE-END -->${trust}
                </div>
                </div>`;
}

// ── Homepage best sellers and categories (index.html) ─────────────────────────

const HOME_BESTSELLERS = 8; // phones show the first 6 (styles.css)
// Tiles under "Shop by category", in order. The price tile is its own page, built
// from current prices (no Shopify collection).
const HOME_CATEGORIES = [
  'lamps-and-lighting', 'keychains-pocket-charms', 'page-pals', 'articulated-fidgets',
  'toys-games-and-desk-buddies', 'gifts-for-her', 'made-for-you',
];
const UNDER_PRICE = 500;
const UNDER_PRICE_HANDLE = `gifts-under-${UNDER_PRICE}`;

// Shown on the homepage: in stock, with a fixed price, and not a season's item.
function isHomeProduct(p) {
  return p.variants.edges.some(e => e.node.availableForSale) && p.images.edges.length > 0
    && !isGiftCard(p) && !isContactOnly(p) && !isCustomPrice(p) && !OFF_SEASON_BANNER.includes(p.handle);
}

function homeBestsellersHtml(bestsellers, reviewsMap) {
  if (!bestsellers.length) return '';
  return `
    <section id="bestsellers" class="home-bestsellers">
        <div class="container">
            <div class="section-header">
                <h2>Best sellers</h2>
            </div>
            <div class="shop-grid">
${bestsellers.map(p => productCardHtml(p, 'shop/products/', reviewsMap[p.handle])).join('\n')}
            </div>
            <p class="home-see-all"><a href="shop/" class="btn-primary">See all products</a></p>
        </div>
    </section>`;
}

// tiles: [{ title, href, products }], products best first. Each tile is a 2x2
// collage, preferring products no earlier tile showed.
function homeCategoriesHtml(tiles) {
  const used = new Set();
  const items = tiles.filter(t => t.products.length).map(t => {
    // The cells are square and crop the photo, so wide or tall photos go last.
    const isSquare = p => { const i = p.images.edges[0].node; return Math.abs(i.width / i.height - 1) < 0.15; };
    const ordered = [...t.products.filter(isSquare), ...t.products.filter(p => !isSquare(p))];
    const picks = [...ordered.filter(p => !used.has(p.handle)), ...ordered.filter(p => used.has(p.handle))].slice(0, 4);
    picks.forEach(p => used.add(p.handle));
    // A category with under four products fills the grid with their other photos.
    const photos = picks.map(p => p.images.edges[0].node.url);
    picks.forEach(p => photos.push(...p.images.edges.slice(1).map(e => e.node.url)));
    const count = photos.length >= 4 ? 4 : 1;
    const from = Math.min(...t.products.map(p => parseFloat(p.priceRange.minVariantPrice.amount)));
    const cells = photos.slice(0, count).map(url => `
                        <img src="${resizedImageUrl(url, 400)}" srcset="${resizedImageUrl(url, 150)} 150w, ${resizedImageUrl(url, 300)} 300w, ${resizedImageUrl(url, 400)} 400w" sizes="(max-width: 768px) 23vw, 135px" alt="" width="400" height="400" loading="lazy">`).join('');
    return `                <a href="${t.href}" class="home-category">
                    <span class="home-category-collage${count === 1 ? ' is-single' : ''}">${cells}
                    </span>
                    <span class="home-category-name">${escAttr(t.title)}</span>
                    <span class="home-category-from">From ${formatPrice(from, t.products[0].priceRange.minVariantPrice.currencyCode)}</span>
                </a>`;
  });
  if (!items.length) return '';
  return `
    <section id="categories" class="home-categories">
        <div class="container">
            <div class="section-header">
                <h2>Shop by category</h2>
            </div>
            <div class="home-category-grid">
${items.join('\n')}
            </div>
        </div>
    </section>`;
}

function heroCarouselSlidesHtml(collections) {
  const BANNER_EXCLUDE = ['cone-fidget', ...OFF_SEASON_BANNER];

  const slides = collections.map((collection, i) => {
    const theme = SEASONAL_THEMES[collection.handle];
    const seen = new Set();
    const imgs = (featuredProducts(collection) || collection.products
      .filter(p => !BANNER_EXCLUDE.includes(p.handle))
      .slice(-5))
      .map(p => ({ img: p.images.edges[0]?.node, title: p.title }))
      .filter(({ img }) => img?.url && !seen.has(img.url) && seen.add(img.url))
      .slice(0, 5);

    // The first slide is the biggest thing on screen: load it eagerly, the others lazily.
    // Only its first image gets fetchpriority="high"; five high-priority images would just
    // compete with each other and with the CSS.
    const cells = imgs.map(({ img, title }, j) => `
                        <div class="banner-cell">
                            <img ${bannerImgAttrs(img, imgs.length, 'hero')} alt="${escAttr(title || img.altText || collection.title)}" ${heroSlideImageLoading(i, j)}>
                        </div>`).join('');

    return `
                        <a href="shop/collections/${collection.handle}/" class="hero-carousel-slide${theme ? ` hero-carousel-slide--${theme.theme}` : ''}${i === 0 ? ' active' : ''}">
                            <div class="banner-collage">${cells}
                            </div>
                            <div class="hero-carousel-caption">
                                <span class="hero-carousel-title">${theme ? `<span class="hero-carousel-icon" aria-hidden="true">${theme.icon}</span>` : ''}${collection.title}</span>
                            </div>
                        </a>`;
  }).join('');

  const dots = collections.map((_, i) =>
    `\n                        <button type="button" class="hero-dot${i === 0 ? ' active' : ''}" aria-label="Show slide ${i + 1}"></button>`
  ).join('');

  return { slides, dots };
}

// ── Homepage hero rating badge (index.html) ────────────────────────────────────
// Small "★ 4.7 (42 reviews)" trust badge, linking down to the "What our
// customers say" section (#testimonials).

function heroRatingBadgeHtml(overall) {
  if (!overall || !overall.count) return '';
  return `<a href="#testimonials" class="hero-rating-badge">
                    <span class="hero-rating-stars"><i class="fa-solid fa-star"></i></span>
                    <span class="hero-rating-value">${overall.rating.toFixed(1)}</span>
                    <span class="hero-rating-count">(${overall.count} review${overall.count === 1 ? '' : 's'})</span>
                </a>`;
}

// ── Homepage feedback/testimonial slides (index.html) ─────────────────────────
// Generates text quote cards from Judge.me store-level reviews (product_
// external_id 0), replacing what used to be hand-picked screenshot images.
// Reviews with a customer photo attached show it alongside the quote. The
// best ones lead (rankTestimonials in build-shop-utils.js: what the review
// says, a photo, the stars).

function testimonialSlidesHtml(storeReviews) {
  const MAX_SLIDES = 8;
  const reviews = rankTestimonials(storeReviews, hasVisiblePicture).slice(0, MAX_SLIDES);

  const slides = reviews.map((r, i) => {
    const pictureUrls = r.pictures?.find(p => !p.hidden)?.urls;
    const photo = pictureUrls?.compact;
    const photoFull = pictureUrls?.original || pictureUrls?.huge || photo;
    const name = escAttr(r.reviewer?.name || 'Verified Buyer');
    const quote = escAttr(r.body.trim());
    const stars = `<div class="testimonial-stars">${
      '<i class="fa-solid fa-star"></i>'.repeat(r.rating) + '<i class="fa-regular fa-star"></i>'.repeat(5 - r.rating)
    }</div>`;
    return `
                <div class="testimonial-slide">
                    <div class="testimonial-card${photo ? ' has-photo' : ''}">
                        ${photo ? `<div class="testimonial-photo"><img src="${photo}" data-full="${photoFull}" alt="Photo from ${name}'s review" loading="lazy"></div>` : ''}
                        <div class="testimonial-body">
                            ${stars}
                            <p class="testimonial-quote">&ldquo;${quote}&rdquo;</p>
                            <p class="testimonial-name">${name}</p>
                        </div>
                    </div>
                </div>`;
  }).join('');

  const dots = reviews.map((_, i) =>
    `\n                <button type="button" class="dot${i === 0 ? ' active' : ''}" aria-label="Show review ${i + 1}"></button>`
  ).join('');

  return { slides, dots };
}

// ── Collection page (shop/collections/[handle]/index.html) ───────────────────
// depth from root: 3  →  base = '../../../'   shopBase = '../../'

function generateCollectionPage(collection, collections, reviewsMap = {}) {
  const base     = '../../../';
  const shopBase = '../../';

  const productCards = collection.products.map((p, i) => productCardHtml(p, '../../products/', reviewsMap[p.handle], i < 4,
    { preferAddOn: ADD_ON_COLLECTIONS.includes(collection.handle) })).join('\n');

  const BANNER_EXCLUDE = ['cone-fidget', ...OFF_SEASON_BANNER];
  const seasonal = SEASONAL_THEMES[collection.handle];
  const bannerImages = (featuredProducts(collection) || collection.products
    .filter(p => !BANNER_EXCLUDE.includes(p.handle))
    .slice(-5))
    .map(p => p.images.edges[0]?.node);
  const collectionText = seasonal?.description || collection.description;   // see SEASONAL_THEMES
  const bannerHtml = collagebannerHtml(collection.title, collectionText, bannerImages, seasonal?.eyebrow);

  return `<!DOCTYPE html>
<html lang="en">
<head>
    ${headHtml(base, shopBase, {
      title: escAttr(seoPageTitle(collection.seo?.title, collection.title)),
      description: escAttr(collectionMetaDescription(collection, seasonal?.description || descriptionText(collection.descriptionHtml, collection.description))),
      ogImage: resizedImageUrl(collection.image?.url, IMG_WIDTH_OG),
      ogUrl: `${SITE_URL}/shop/collections/${collection.handle}/`,
      structuredData: listingPageGraph({
        siteUrl: SITE_URL,
        url: `${SITE_URL}/shop/collections/${collection.handle}/`,
        name: collection.title,
        description: collectionText || undefined,
        crumbs: [
          { name: 'Home', url: `${SITE_URL}/` },
          { name: 'Shop', url: `${SITE_URL}/shop/` },
          { name: collection.title, url: `${SITE_URL}/shop/collections/${collection.handle}/` },
        ],
        productUrls: collection.products.map(p => `${SITE_URL}/shop/products/${p.handle}/`),
      }),
    })}
</head>
<body${seasonal ? ` class="seasonal seasonal--${seasonal.theme}"` : ''}>
    ${shopHeaderHtml(base, shopBase)}
    <div class="header-spacer"></div>
    ${shopTrustStripHtml(base)}

    <section class="collection-topbar">
        <div class="container">
            ${collectionNavHtml(collections, shopBase, collection.handle, 'collections', shopBase)}
        </div>
    </section>

    <div class="container">
        ${bannerHtml}
    </div>

    <section class="shop-products">
        <div class="container">
            <div class="shop-grid">
${productCards}
            </div>
        </div>
    </section>

    ${footerHtml(base)}
    ${swatchDataScript(collection.products)}
    <script src="${shopBase}auth.js?v=${BUILD_VER}"></script>
    <script src="/holiday.js?v=${BUILD_VER}"></script>
    <script src="${shopBase}promise-row.js?v=${BUILD_VER}"></script>
    <script src="${shopBase}cart.js?v=${BUILD_VER}"></script>
    <script src="${shopBase}search.js?v=${BUILD_VER}"></script>
    <script src="${shopBase}wishlist.js?v=${BUILD_VER}"></script>
    <script src="${base}script.js"></script>
</body>
</html>`;
}

// ── Account page (shop/account/index.html) ────────────────────────────────────
// depth from root: 2  →  base = '../../'   shopBase = '../'

function generateAccountPage() {
  const base     = '../../';
  const shopBase = '../';
  return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <!-- Google tag (gtag.js) -->
    <script>
      window.dataLayer = window.dataLayer || [];
      function gtag(){dataLayer.push(arguments);}
      gtag('js', new Date());
      if (location.hostname === 'www.layerweaver.com') {
        gtag('config', 'GT-NC682MJG');
        gtag('config', 'G-00DMH9PYCG');
      }
    </script>
    <!-- Meta Pixel Code -->
    <script>
    if (location.hostname === 'www.layerweaver.com') {
    // Meta's queue only; fbevents.js loads after the page (see below).
    !function(f){if(f.fbq)return;var n=f.fbq=function(){n.callMethod?
    n.callMethod.apply(n,arguments):n.queue.push(arguments)};
    if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';
    n.queue=[]}(window);
    fbq('init', '1677071140197155');
    fbq('track', 'PageView');
    }
    </script>
    <!-- End Meta Pixel Code -->
    <!-- gtag.js and the Meta Pixel load once the page has loaded and gone idle, or on the first
         tap, key or scroll, so they don't hold up the first render. gtag() and fbq() queue
         events until then. -->
    <script>
    if (location.hostname === 'www.layerweaver.com') {
      (function () {
        var started = false;
        function loadTags() {
          if (started) return;
          started = true;
          ['https://www.googletagmanager.com/gtag/js?id=GT-NC682MJG',
           'https://connect.facebook.net/en_US/fbevents.js'].forEach(function (src) {
            var s = document.createElement('script');
            s.async = true;
            s.src = src;
            document.head.appendChild(s);
          });
        }
        ['pointerdown', 'keydown', 'scroll'].forEach(function (type) {
          addEventListener(type, loadTags, { once: true, passive: true });
        });
        addEventListener('load', function () {
          if (window.requestIdleCallback) requestIdleCallback(loadTags, { timeout: 2000 });
          else setTimeout(loadTags, 200);
        });
      })();
    }
    </script>
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>My Account – LayerWeaver</title>
    <meta name="robots" content="noindex">
    <link rel="canonical" href="${SITE_URL}/shop/account/">
    <link rel="icon" href="${base}images/spider-fevicon.svg" type="image/svg+xml">
    <link rel="manifest" href="/manifest.json">
    <link rel="apple-touch-icon" href="${base}images/spider-fevicon.svg">
    <meta name="theme-color" content="#A083D5">
    <link rel="stylesheet" href="${base}styles.css">
    <link rel="stylesheet" href="${shopBase}shop.css?v=${BUILD_VER}">
    <link rel="preload" href="${base}fonts/montserrat-latin.woff2" as="font" type="font/woff2" crossorigin>
    <link rel="preload" href="${base}fonts/open-sans-latin.woff2" as="font" type="font/woff2" crossorigin>
    <link rel="stylesheet" href="${base}icons.css">
    <script>
        window.addEventListener('load', () => {
            if (location.hostname !== 'www.layerweaver.com') return;
            const loadFirebasePerf = () => {
                import("https://www.gstatic.com/firebasejs/11.1.0/firebase-app.js").then(({ initializeApp }) => {
                    import("https://www.gstatic.com/firebasejs/11.1.0/firebase-performance.js").then(({ getPerformance }) => {
                        const app = initializeApp({
                            apiKey: "AIzaSyA4v_CLxRxFjNsKO4M3NAiiSNF9HipccBk",
                            authDomain: "layerweaver.firebaseapp.com",
                            projectId: "layerweaver",
                            storageBucket: "layerweaver.firebasestorage.app",
                            messagingSenderId: "1056344018064",
                            appId: "1:1056344018064:web:40f8e04b7dbd02d45a1c15",
                            measurementId: "G-00DMH9PYCG"
                        });
                        getPerformance(app);
                    });
                });
            };
            if ('requestIdleCallback' in window) {
                requestIdleCallback(loadFirebasePerf, { timeout: 5000 });
            } else {
                setTimeout(loadFirebasePerf, 3000);
            }
        });
    </script>
</head>
<body>
    ${shopHeaderHtml(base, shopBase)}
    <div class="header-spacer"></div>
    ${shopTrustStripHtml(base)}

    <main class="account-page container">
        <div id="account-loading" class="account-state">
            <i class="fa-solid fa-spinner fa-spin"></i>
            <p>Loading your account…</p>
        </div>

        <div id="account-signin" class="account-state" style="display:none">
            <i class="fa-regular fa-user"></i>
            <h2>Sign in to view your account</h2>
            <p>Access your order history and manage your wishlist across devices.</p>
            <div class="account-signin-actions">
                <a href="${shopBase}" class="btn-secondary">
                    <i class="fa-solid fa-arrow-left"></i> Back to Shop
                </a>
                <button id="account-signin-btn" class="btn-primary">
                    <i class="fa-solid fa-right-to-bracket"></i> Sign In
                </button>
            </div>
        </div>

        <div id="account-content" style="display:none">
            <div class="account-hero">
                <div class="account-user-info">
                    <div class="account-avatar"><i class="fa-solid fa-user"></i></div>
                    <div>
                        <h2 id="account-name">-</h2>
                        <p id="account-email">-</p>
                    </div>
                </div>
                <button id="account-logout-btn" class="btn-secondary">
                    <i class="fa-solid fa-right-from-bracket"></i> Sign Out
                </button>
            </div>

            <section class="account-orders-section">
                <h3>Order History</h3>
                <div id="account-orders">
                    <div class="orders-empty">
                        <i class="fa-solid fa-spinner fa-spin"></i>
                        <p>Loading orders…</p>
                    </div>
                </div>
            </section>
        </div>
    </main>

    ${footerHtml(base)}
    <script src="${shopBase}auth.js?v=${BUILD_VER}"></script>
    <script src="/holiday.js?v=${BUILD_VER}"></script>
    <script src="${shopBase}promise-row.js?v=${BUILD_VER}"></script>
    <script src="${shopBase}cart.js?v=${BUILD_VER}"></script>
    <script src="${shopBase}search.js?v=${BUILD_VER}"></script>
    <script src="${shopBase}wishlist.js?v=${BUILD_VER}"></script>
    <script src="${shopBase}account.js?v=${BUILD_VER}"></script>
    <script src="${base}script.js"></script>
</body>
</html>`;
}

// ── Internal team tool: Judge.me "write a review" links ───────────────────────
// depth from root: 2  →  base = '../../'
// Not linked from any nav/sitemap - reachable only via direct URL.

function generateTeamReviewLinksPage(products) {
  const base = '../../';
  const storeLink = `https://judge.me/product_reviews/${JUDGEME_REVIEW_UUID}/new?store-review-only=true&source=shareable-link`;

  const cards = products.filter(p => !isGiftCard(p)).map(p => {
    const numId = getNumericId(p.id);
    const link = `https://judge.me/product_reviews/${JUDGEME_REVIEW_UUID}/new?id=${numId}`;
    const img = p.images.edges[0]?.node.url ? p.images.edges[0].node.url + '&width=300' : '';
    return `
        <li class="card" data-title="${escAttr(p.title.toLowerCase())}">
          <img class="card__img" src="${img}" alt="${escAttr(p.title)}" loading="lazy">
          <div class="card__body">
            <p class="card__title">${escAttr(toTitleCase(p.title))}</p>
            <code class="card__link">${escAttr(link)}</code>
            <button class="copy" type="button" data-link="${escAttr(link)}" aria-label="Copy review link for ${escAttr(p.title)}">
              <svg viewBox="0 0 20 20" class="copy__icon" aria-hidden="true"><path d="M7 2.5h7A1.5 1.5 0 0 1 15.5 4v9M4 6.5h7A1.5 1.5 0 0 1 12.5 8v9A1.5 1.5 0 0 1 11 18.5H4A1.5 1.5 0 0 1 2.5 17V8A1.5 1.5 0 0 1 4 6.5Z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>
              <span class="copy__label">Copy link</span>
            </button>
          </div>
        </li>`;
  }).join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Judge.me Review Links – LayerWeaver Team</title>
    <meta name="robots" content="noindex, nofollow">
    <link rel="icon" href="${base}images/spider-fevicon.svg" type="image/svg+xml">
    <link href="https://fonts.googleapis.com/css2?family=Montserrat:wght@600;700&family=Open+Sans:wght@400;600&display=swap" rel="stylesheet">
    <style>
      :root {
        --ink: #1c1726; --paper: #faf9fc; --paper-raised: #ffffff;
        --primary: #A083D5; --primary-ink: #5c3fa0; --accent: #EFCF20; --accent-ink: #8a7300;
        --line: #e7e2f0; --muted: #756f87; --focus: #5c3fa0;
        --shadow: 0 1px 2px rgba(28,23,38,0.04), 0 8px 24px rgba(28,23,38,0.06);
      }
      @media (prefers-color-scheme: dark) {
        :root { --ink: #f2eef9; --paper: #16121f; --paper-raised: #1f1a2b; --primary: #b39ce0; --primary-ink: #d9cdf0; --accent: #f0d84a; --accent-ink: #f0d84a; --line: #2f2941; --muted: #9992ac; --focus: #d9cdf0; --shadow: 0 1px 2px rgba(0,0,0,0.3), 0 8px 24px rgba(0,0,0,0.4); }
      }
      :root[data-theme="dark"] { --ink: #f2eef9; --paper: #16121f; --paper-raised: #1f1a2b; --primary: #b39ce0; --primary-ink: #d9cdf0; --accent: #f0d84a; --accent-ink: #f0d84a; --line: #2f2941; --muted: #9992ac; --focus: #d9cdf0; --shadow: 0 1px 2px rgba(0,0,0,0.3), 0 8px 24px rgba(0,0,0,0.4); }
      :root[data-theme="light"] { --ink: #1c1726; --paper: #faf9fc; --paper-raised: #ffffff; --primary: #A083D5; --primary-ink: #5c3fa0; --accent: #EFCF20; --accent-ink: #8a7300; --line: #e7e2f0; --muted: #756f87; --focus: #5c3fa0; --shadow: 0 1px 2px rgba(28,23,38,0.04), 0 8px 24px rgba(28,23,38,0.06); }
      * { box-sizing: border-box; }
      body { margin: 0; background: var(--paper); color: var(--ink); font-family: 'Open Sans', system-ui, sans-serif; -webkit-font-smoothing: antialiased; }
      .wrap { max-width: 1180px; margin: 0 auto; padding: 48px 28px 96px; }
      .masthead { display: flex; align-items: center; gap: 16px; margin-bottom: 6px; }
      .masthead__logo { width: 34px; height: 34px; flex-shrink: 0; }
      .masthead h1 { font-family: 'Montserrat', system-ui, sans-serif; font-weight: 700; font-size: clamp(1.4rem, 2.4vw, 1.9rem); letter-spacing: -0.01em; margin: 0; text-wrap: balance; }
      .masthead__eyebrow { display: block; font-family: 'Montserrat', system-ui, sans-serif; font-weight: 600; font-size: 0.72rem; letter-spacing: 0.12em; text-transform: uppercase; color: var(--primary-ink); margin-bottom: 2px; }
      .subhead { color: var(--muted); font-size: 0.95rem; max-width: 60ch; margin: 14px 0 28px; line-height: 1.6; }
      .toolbar { display: grid; grid-template-columns: 1.4fr 1fr; gap: 12px; margin-bottom: 28px; }
      .field { display: flex; flex-direction: column; gap: 6px; }
      .field__label { font-family: 'Montserrat', system-ui, sans-serif; font-weight: 600; font-size: 0.7rem; letter-spacing: 0.08em; text-transform: uppercase; color: var(--muted); }
      .field input { font-family: 'Open Sans', sans-serif; font-size: 0.88rem; color: var(--ink); background: var(--paper-raised); border: 1px solid var(--line); border-radius: 10px; padding: 10px 13px; outline: none; transition: border-color 0.15s, box-shadow 0.15s; }
      .field input::placeholder { color: var(--muted); opacity: 0.7; }
      .field input:focus-visible { border-color: var(--focus); box-shadow: 0 0 0 3px color-mix(in srgb, var(--focus) 20%, transparent); }
      .empty-state { display: none; color: var(--muted); font-size: 0.9rem; padding: 40px 0; text-align: center; }
      .empty-state.is-visible { display: block; }
      @media (max-width: 620px) { .toolbar { grid-template-columns: 1fr; } }
      .featured { display: grid; grid-template-columns: 96px 1fr auto; align-items: center; gap: 20px; background: linear-gradient(135deg, color-mix(in srgb, var(--accent) 12%, var(--paper-raised)) 0%, color-mix(in srgb, var(--primary) 10%, var(--paper-raised)) 100%); border: 1.5px solid var(--accent); border-radius: 14px; padding: 18px 22px; margin-bottom: 40px; box-shadow: var(--shadow); }
      .featured__icon { width: 96px; height: 96px; border-radius: 10px; background: var(--paper-raised); display: flex; align-items: center; justify-content: center; border: 1px solid var(--line); }
      .featured__icon img { width: 60%; height: 60%; }
      .featured__eyebrow { font-family: 'Montserrat', system-ui, sans-serif; font-weight: 600; font-size: 0.7rem; letter-spacing: 0.1em; text-transform: uppercase; color: var(--accent-ink); margin: 0 0 4px; }
      .featured__title { font-family: 'Montserrat', system-ui, sans-serif; font-weight: 700; font-size: 1.15rem; margin: 0 0 8px; }
      .featured code { font-family: ui-monospace, "SF Mono", Menlo, monospace; font-size: 0.72rem; color: var(--muted); display: block; overflow-x: auto; white-space: nowrap; max-width: 100%; }
      .grid { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 16px; }
      .card { background: var(--paper-raised); border: 1px solid var(--line); border-radius: 12px; overflow: hidden; display: flex; flex-direction: column; box-shadow: var(--shadow); }
      .card__img { width: 100%; height: 148px; object-fit: cover; display: block; background: var(--line); }
      .card__body { padding: 14px 16px 16px; display: flex; flex-direction: column; gap: 8px; flex: 1; }
      .card__title { font-family: 'Montserrat', system-ui, sans-serif; font-weight: 600; font-size: 0.88rem; line-height: 1.35; margin: 0; text-wrap: balance; }
      .card__link { font-family: ui-monospace, "SF Mono", Menlo, monospace; font-size: 0.66rem; color: var(--muted); background: var(--paper); border: 1px solid var(--line); padding: 6px 8px; border-radius: 6px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; display: block; }
      .copy { margin-top: auto; display: inline-flex; align-items: center; justify-content: center; gap: 7px; background: var(--primary); color: #fff; border: none; border-radius: 50px; padding: 9px 14px; font-family: 'Open Sans', sans-serif; font-weight: 600; font-size: 0.82rem; cursor: pointer; transition: background 0.15s, transform 0.1s; }
      .copy:hover { background: var(--primary-ink); }
      .copy:active { transform: scale(0.97); }
      .copy:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
      .copy__icon { width: 15px; height: 15px; }
      .copy.is-copied { background: #3f9142; }
      @media (prefers-reduced-motion: reduce) { .copy { transition: none; } }
      @media (max-width: 560px) { .featured { grid-template-columns: 64px 1fr; } .featured__icon { width: 64px; height: 64px; } .featured button.copy { grid-column: 1 / -1; } }
    </style>
</head>
<body>
  <div class="wrap">
    <div class="masthead">
      <img class="masthead__logo" src="${base}images/spider-fevicon.svg" alt="">
      <div>
        <span class="masthead__eyebrow">LayerWeaver · Internal tool</span>
        <h1>Judge.me review links</h1>
      </div>
    </div>
    <p class="subhead">One shareable "write a review" link per product, plus one for an overall store rating. Copy a link and send it to a customer after their order — no Judge.me login required on their end.</p>

    <div class="toolbar">
      <div class="field">
        <label class="field__label" for="prefix">Message prefix (optional)</label>
        <input type="text" id="prefix" placeholder="e.g. Hi! Thanks for your order — mind leaving a quick review?">
      </div>
      <div class="field">
        <label class="field__label" for="search">Search products</label>
        <input type="text" id="search" placeholder="Search by product name…">
      </div>
    </div>

    <div class="featured">
      <div class="featured__icon"><img src="${base}images/spider-fevicon.svg" alt=""></div>
      <div>
        <p class="featured__eyebrow">Store-wide</p>
        <p class="featured__title">Overall store rating</p>
        <code>${escAttr(storeLink)}</code>
      </div>
      <button class="copy" type="button" data-link="${escAttr(storeLink)}" aria-label="Copy store rating link">
        <svg viewBox="0 0 20 20" class="copy__icon" aria-hidden="true"><path d="M7 2.5h7A1.5 1.5 0 0 1 15.5 4v9M4 6.5h7A1.5 1.5 0 0 1 12.5 8v9A1.5 1.5 0 0 1 11 18.5H4A1.5 1.5 0 0 1 2.5 17V8A1.5 1.5 0 0 1 4 6.5Z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>
        <span class="copy__label">Copy link</span>
      </button>
    </div>

    <ul class="grid" id="grid">${cards}
    </ul>
    <p class="empty-state" id="emptyState">No products match "<span id="emptyStateQuery"></span>".</p>
  </div>

  <script>
    function fallbackCopy(text) {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    const prefixInput = document.getElementById('prefix');
    document.querySelectorAll('.copy').forEach(btn => {
      btn.addEventListener('click', async () => {
        const link = btn.getAttribute('data-link');
        const prefix = prefixInput.value.trim();
        const text = prefix ? prefix + ' ' + link : link;
        try { await navigator.clipboard.writeText(text); } catch (e) { fallbackCopy(text); }
        const label = btn.querySelector('.copy__label');
        const original = label.textContent;
        label.textContent = 'Copied';
        btn.classList.add('is-copied');
        setTimeout(() => { label.textContent = original; btn.classList.remove('is-copied'); }, 1400);
      });
    });
    const searchInput = document.getElementById('search');
    const grid = document.getElementById('grid');
    const cardEls = Array.from(grid.querySelectorAll('.card'));
    const emptyState = document.getElementById('emptyState');
    const emptyStateQuery = document.getElementById('emptyStateQuery');
    searchInput.addEventListener('input', () => {
      const q = searchInput.value.trim().toLowerCase();
      let visibleCount = 0;
      cardEls.forEach(card => {
        const match = !q || card.getAttribute('data-title').includes(q);
        card.style.display = match ? '' : 'none';
        if (match) visibleCount++;
      });
      const showEmpty = q && visibleCount === 0;
      emptyState.classList.toggle('is-visible', showEmpty);
      grid.style.display = showEmpty ? 'none' : '';
      if (showEmpty) emptyStateQuery.textContent = searchInput.value.trim();
    });
  </script>
</body>
</html>`;
}

// ── Main ──────────────────────────────────────────────────────────────────────

async function main() {
  console.log('Fetching products from Shopify Storefront API...');
  // Internal-only line items (e.g. the per-char personalization surcharge -
  // see PER_CHAR_SURCHARGE_VARIANTS) are published to the headless channel so
  // cart.js can add them by variant GID, but must never appear as a real
  // product: no product page, no listing card, no search/sitemap entry.
  const products = (await fetchProducts()).filter(p => !p.tags.includes('internal')).map(withoutOffSeasonAddOn);
  const listed = products.filter(p => !OFF_SEASON_PRODUCTS.includes(p.handle));
  console.log(`Found ${products.length} product(s)`);

  console.log('Fetching collections...');
  const collections = await fetchCollections();
  console.log(`Found ${collections.length} collection(s)`);
  const ranked = await fetchBestSellingHandles();
  // A smart collection may pick up the gift card; it only lives on its own page.
  for (const c of collections) c.products = c.products.filter(p => !isGiftCard(p));

  const { map: reviewsMap, storeReviews, overall, seenIds } = await fetchAllReviews(products);

  const shopDir        = path.join(__dirname, '..', 'shop');
  const productsDir    = path.join(shopDir, 'products');
  const collectionsDir = path.join(shopDir, 'collections');
  fs.mkdirSync(productsDir, { recursive: true });
  fs.mkdirSync(collectionsDir, { recursive: true });

  fs.writeFileSync(path.join(shopDir, 'index.html'), generateShopIndex(listed, collections, reviewsMap));
  console.log('Generated shop/index.html');

  const searchIndex = listed.map(p => ({
    handle: p.handle,
    title:  p.title,
    price:  isContactOnly(p) ? '' : formatPrice(p.priceRange.minVariantPrice.amount, p.priceRange.minVariantPrice.currencyCode),
    image:  resizedImageUrl(p.images.edges[0]?.node.url, 120) || '',
    tags:   p.tags.join(' '),
    desc:   p.description.slice(0, 200),
  }));
  fs.writeFileSync(path.join(shopDir, 'search-index.json'), JSON.stringify(searchIndex));
  console.log('Generated shop/search-index.json');

  // Review IDs baked into this build (ids only, nothing personal). The ops
  // dashboard compares them with Judge.me to show reviews not on the site
  // yet. fetched:false = Judge.me failed, so the site has no reviews at all.
  fs.writeFileSync(path.join(shopDir, 'reviews-built.json'), JSON.stringify({
    builtAt: new Date().toISOString(), fetched: seenIds !== null, ids: seenIds ?? [],
  }));
  console.log(`Generated shop/reviews-built.json (${seenIds?.length ?? 0} reviews)`);

  const accountDir = path.join(shopDir, 'account');
  fs.mkdirSync(accountDir, { recursive: true });
  fs.writeFileSync(path.join(accountDir, 'index.html'), generateAccountPage());
  console.log('Generated shop/account/index.html');

  const teamReviewDir = path.join(__dirname, '..', 'team', 'review');
  fs.mkdirSync(teamReviewDir, { recursive: true });
  fs.writeFileSync(path.join(teamReviewDir, 'index.html'), generateTeamReviewLinksPage(products));
  console.log('Generated team/review/index.html');

  for (const collection of collections) {
    const collectionDir = path.join(collectionsDir, collection.handle);
    fs.mkdirSync(collectionDir, { recursive: true });
    fs.writeFileSync(path.join(collectionDir, 'index.html'), generateCollectionPage(collection, collections, reviewsMap));
    console.log(`Generated shop/collections/${collection.handle}/index.html`);
  }

  // Map each product handle to its first collection (for breadcrumbs). Festival
  // collections (Christmas, Diwali, Halloween...) are never a breadcrumb, in
  // season or not (Rahul, Nov 19); a product in nothing else gets Home > Shop.
  const productCollectionMap = {};
  const isFestival = c => c.handle in SEASONAL_THEMES || NAV_OFF_SEASON.includes(c.handle);
  for (const collection of collections.filter(c => !isFestival(c))) {
    for (const product of collection.products) {
      if (!productCollectionMap[product.handle]) {
        productCollectionMap[product.handle] = collection;
      }
    }
  }

  // "You may also like" never suggests the gift card.
  const relatable = listed.filter(p => !isGiftCard(p));
  const similarityIndex = buildSimilarityIndex(relatable);
  for (const product of products) {
    const productDir = path.join(productsDir, product.handle);
    fs.mkdirSync(productDir, { recursive: true });
    fs.writeFileSync(path.join(productDir, 'index.html'), generateProductPage(product, productCollectionMap[product.handle], reviewsMap[product.handle], reviewsMap, relatable, similarityIndex));
    console.log(`Generated shop/products/${product.handle}/index.html`);
  }

  // Google Merchant Center feed (Oct 25, 2026): one item per product at the
  // price its page shows first (the first variant in stock), linking to www (our own pages, not the
  // Shopify theme's). Gift cards and GOOGLE_FEED_EXCLUDE stay out.
  // google-feed-test.xml holds GOOGLE_FEED_TEST only - submit it first to
  // check Merchant Center accepts www pages with checkout on shop.
  const googleTaxonomy = parseGoogleTaxonomy(fs.readFileSync(path.join(__dirname, 'data', 'google-product-taxonomy.txt'), 'utf8'));
  const feedItem = product => {
    const variants = product.variants.edges.map(e => e.node);
    const first = variants.find(v => v.availableForSale) || variants[0];
    const images = product.images.edges.map(e => e.node.url);
    return {
      id: getNumericId(product.id),
      title: toTitleCase(product.title),
      description: (descriptionText(product.descriptionHtml, product.description) || toTitleCase(product.title)).slice(0, 5000),
      // A product with variants links the variant whose price this item carries:
      // the page's ProductGroup has an Offer at exactly that URL and price.
      link: `${SITE_URL}/shop/products/${product.handle}/${variants.length > 1 || variants[0].title !== 'Default Title' ? `?variant=${getNumericId(first.id)}` : ''}`,
      imageLink: first.image?.url || images[0],
      extraImages: images.filter(u => u !== (first.image?.url || images[0])),
      price: parseFloat(first.price.amount),
      available: variants.some(v => v.availableForSale),
      // Our own type (Shopify's product type, else the breadcrumb collection) and
      // Google's category (from the category set on the product in Shopify).
      productType: product.productType || productCollectionMap[product.handle]?.title,
      googleCategory: googleProductCategory(product.category, googleTaxonomy),
    };
  };
  const feedProducts = listed.filter(p => !isGiftCard(p) && !GOOGLE_FEED_EXCLUDE.includes(p.handle) && p.images.edges.length);
  fs.writeFileSync(path.join(shopDir, 'google-feed.xml'), buildGoogleFeedXml(feedProducts.map(feedItem), { siteUrl: SITE_URL }));
  fs.writeFileSync(path.join(shopDir, 'google-feed-test.xml'), buildGoogleFeedXml(feedProducts.filter(p => GOOGLE_FEED_TEST.includes(p.handle)).map(feedItem), { siteUrl: SITE_URL, title: 'LayerWeaver products (test)' }));
  console.log(`Generated shop/google-feed.xml (${feedProducts.length} products) and shop/google-feed-test.xml`);

  // OpenAI (ChatGPT) product feed (Dec 19, 2026): one JSONL row per variant, same
  // exclusions as the Google feed. Hosted at /shop/openai-feed.jsonl.
  const openAiRows = openAiFeedRows(listed);
  const openAiProblems = validateRows(openAiRows);
  if (openAiProblems.length) console.warn(`  ⚠️  WARNING: OpenAI feed has ${openAiProblems.length} problem(s), first: ${openAiProblems[0]}`);
  const openAiJsonl = openAiRows.map(r => JSON.stringify(r)).join('\n') + '\n';
  fs.writeFileSync(path.join(shopDir, 'openai-feed.jsonl'), openAiJsonl);
  // The same file gzipped (OpenAI accepts jsonl.gz); gzipSync writes no timestamp, so an unchanged feed is byte-identical.
  fs.writeFileSync(path.join(shopDir, 'openai-feed.jsonl.gz'), require('zlib').gzipSync(openAiJsonl, { level: 9 }));
  console.log(`Generated shop/openai-feed.jsonl and .jsonl.gz (${openAiRows.length} rows)`);

  // Remove stale product/collection directories no longer in Shopify
  const productHandles = new Set(products.map(p => p.handle));
  for (const entry of fs.readdirSync(productsDir)) {
    if (!productHandles.has(entry)) {
      fs.rmSync(path.join(productsDir, entry), { recursive: true, force: true });
      console.log(`Removed stale shop/products/${entry}`);
    }
  }
  for (const [from, to] of Object.entries(PRODUCT_REDIRECTS)) {
    if (productHandles.has(from) || !productHandles.has(to)) continue;
    fs.mkdirSync(path.join(productsDir, from), { recursive: true });
    fs.writeFileSync(path.join(productsDir, from, 'index.html'), redirectPageHtml(`${SITE_URL}/shop/products/${to}/`));
    console.log(`Wrote redirect shop/products/${from}/ -> ${to}`);
  }
  const collectionHandles = new Set(collections.map(c => c.handle));
  collectionHandles.add(UNDER_PRICE_HANDLE); // our own page, written below
  for (const entry of fs.readdirSync(collectionsDir)) {
    if (!collectionHandles.has(entry)) {
      fs.rmSync(path.join(collectionsDir, entry), { recursive: true, force: true });
      console.log(`Removed stale shop/collections/${entry}`);
    }
  }

  const homeProducts = rankProducts(ranked, listed, isHomeProduct);
  const underPrice = homeProducts.filter(p => isUnderPrice(p, UNDER_PRICE));
  const underCollection = {
    handle: UNDER_PRICE_HANDLE,
    title: `Gifts under ₹${UNDER_PRICE}`,
    description: `3D printed gifts under ₹${UNDER_PRICE}: keychains, desk toys, decor and more, printed to order in Pune.`,
    descriptionHtml: '',
    updatedAt: underPrice.map(p => p.updatedAt).sort().pop(),
    products: underPrice,
  };
  if (underPrice.length) {
    const dir = path.join(collectionsDir, UNDER_PRICE_HANDLE);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'index.html'), generateCollectionPage(underCollection, collections, reviewsMap));
    console.log(`Generated shop/collections/${UNDER_PRICE_HANDLE}/index.html (${underPrice.length} products)`);
  }

  // Update homepage hero carousel with collage slides
  const indexPath = path.join(__dirname, '..', 'index.html');
  let indexHtml = fs.readFileSync(indexPath, 'utf8');
  // Festive hero only if at least one of its collections exists in Shopify
  const festiveCollections = (HERO_FESTIVE?.collections || [])
    .map(handle => collections.find(c => c.handle === handle))
    .filter(Boolean);
  const heroFestive = festiveCollections.length ? HERO_FESTIVE : null;
  if (HERO_FESTIVE && !heroFestive) console.warn('  ⚠️  WARNING: HERO_FESTIVE collections not found in Shopify — using the evergreen hero.');
  indexHtml = indexHtml.replace(
    /<!-- HERO-HEADER-START -->[\s\S]*?<!-- HERO-HEADER-END -->/,
    `<!-- HERO-HEADER-START -->\n${heroHeaderHtml(heroFestive)}\n<!-- HERO-HEADER-END -->`
  );
  // The rating badge now lives inside HERO-LEFT (trust row); carry the current one over.
  const currentBadge = (indexHtml.match(/<!-- HERO-RATING-BADGE-START -->([\s\S]*?)<!-- HERO-RATING-BADGE-END -->/) || [])[1] || '';
  indexHtml = indexHtml.replace(/\n?<!-- HERO-RATING-BADGE-START -->[\s\S]*?<!-- HERO-RATING-BADGE-END -->/, '');
  indexHtml = indexHtml.replace(
    /<!-- HERO-LEFT-START -->[\s\S]*?<!-- HERO-LEFT-END -->/,
    `<!-- HERO-LEFT-START -->\n${heroLeftHtml(heroFestive, currentBadge)}\n<!-- HERO-LEFT-END -->`
  );
  const { slides, dots } = heroCarouselSlidesHtml(heroFestive ? festiveCollections : collections.filter(c => !NAV_OFF_SEASON.includes(c.handle)).slice(0, HERO_EVERGREEN_SLIDES));
  indexHtml = indexHtml.replace(
    /<!-- HERO-CAROUSEL-SLIDES-START -->[\s\S]*?<!-- HERO-CAROUSEL-SLIDES-END -->/,
    `<!-- HERO-CAROUSEL-SLIDES-START -->\n${slides}\n<!-- HERO-CAROUSEL-SLIDES-END -->`
  );
  indexHtml = indexHtml.replace(
    /<!-- HERO-CAROUSEL-DOTS-START -->[\s\S]*?<!-- HERO-CAROUSEL-DOTS-END -->/,
    `<!-- HERO-CAROUSEL-DOTS-START -->${dots}\n<!-- HERO-CAROUSEL-DOTS-END -->`
  );

  // Best sellers, category tiles, and the shop's cart and card files.
  const bestsellers = homeProducts.slice(0, HOME_BESTSELLERS);
  const tiles = HOME_CATEGORIES.map(handle => collections.find(c => c.handle === handle)).filter(Boolean).map(c => {
    const inCollection = new Set(c.products.map(p => p.handle));
    return { title: c.title, href: `shop/collections/${c.handle}/`, products: homeProducts.filter(p => inCollection.has(p.handle)) };
  });
  if (underPrice.length) tiles.push({ title: underCollection.title, href: `shop/collections/${UNDER_PRICE_HANDLE}/`, products: underPrice });
  const homeBlock = (name, html) => {
    indexHtml = indexHtml.replace(new RegExp(`<!-- ${name}-START -->[\\s\\S]*?<!-- ${name}-END -->`), () => `<!-- ${name}-START -->${html}\n<!-- ${name}-END -->`);
  };
  homeBlock('HOME-SHOP-CSS', `\n    <link rel="stylesheet" href="shop/shop.css?v=${BUILD_VER}">`);
  homeBlock('HOME-BESTSELLERS', homeBestsellersHtml(bestsellers, reviewsMap));
  homeBlock('HOME-CATEGORIES', homeCategoriesHtml(tiles));
  homeBlock('HOME-SHOP-SCRIPTS', `
    ${swatchDataScript(bestsellers)}
    <script src="shop/auth.js?v=${BUILD_VER}"></script>
    <script src="/holiday.js?v=${BUILD_VER}"></script>
    <script src="shop/promise-row.js?v=${BUILD_VER}"></script>
    <script src="shop/cart.js?v=${BUILD_VER}"></script>
    <script src="shop/wishlist.js?v=${BUILD_VER}"></script>`);

  // Update homepage feedback section with live Judge.me store reviews
  if (storeReviews.length) {
    const { slides: testimonialSlides, dots: testimonialDots } = testimonialSlidesHtml(storeReviews);
    indexHtml = indexHtml.replace(
      /<!-- TESTIMONIAL-SLIDES-START -->[\s\S]*?<!-- TESTIMONIAL-SLIDES-END -->/,
      `<!-- TESTIMONIAL-SLIDES-START -->${testimonialSlides}\n                <!-- TESTIMONIAL-SLIDES-END -->`
    );
    indexHtml = indexHtml.replace(
      /<!-- TESTIMONIAL-DOTS-START -->[\s\S]*?<!-- TESTIMONIAL-DOTS-END -->/,
      `<!-- TESTIMONIAL-DOTS-START -->${testimonialDots}\n                <!-- TESTIMONIAL-DOTS-END -->`
    );
    console.log(`Updated index.html testimonials (${storeReviews.length} store review(s))`);
  } else {
    console.warn('  ⚠️  WARNING: No Judge.me store-level reviews found — leaving existing index.html testimonials untouched.');
  }

  // Update hero rating badge
  if (overall) {
    indexHtml = indexHtml.replace(
      /<!-- HERO-RATING-BADGE-START -->[\s\S]*?<!-- HERO-RATING-BADGE-END -->/,
      `<!-- HERO-RATING-BADGE-START -->${heroRatingBadgeHtml(overall)}<!-- HERO-RATING-BADGE-END -->`
    );
    console.log(`Updated index.html hero rating badge (${overall.rating.toFixed(1)}★, ${overall.count} reviews)`);
  } else {
    console.warn('  ⚠️  WARNING: No overall rating available — leaving existing index.html hero rating badge untouched.');
  }

  fs.writeFileSync(indexPath, indexHtml);
  console.log('Updated index.html hero carousel');

  // Generate sitemap.xml
  // Hand-written pages: path in the repo (its index.html dates the <lastmod>).
  const STATIC_PATHS = [
    // No workshops are running, so /workshop/ and the /enroll pages stay out.
    '', 'shop/', 'gallery/', 'connect/', 'faq/',
    'services/on-demand/', 'services/3d-design/',
    'privacy-policy/', 'terms-of-service/', 'shipping-policy/', 'return-and-exchange-policy/',
  ];
  const STATIC_URLS = STATIC_PATHS.map(p => ({
    loc: `${SITE_URL}/${p}`,
    // shop/ and the homepage are rebuilt from Shopify data: today when written, else git.
    lastmod: (p === '' || p === 'shop/') ? new Date().toISOString().slice(0, 10) : gitLastModified(`${p}index.html`),
  }));
  const collectionUrls = sitemapCollections(collections, NAV_OFF_SEASON).map(c => ({
    loc: `${SITE_URL}/shop/collections/${c.handle}/`,
    lastmod: isoDateOnly(c.updatedAt),
  }));
  const productUrls = listed.map(p => ({
    loc: `${SITE_URL}/shop/products/${p.handle}/`,
    lastmod: isoDateOnly(p.updatedAt),
  }));
  if (underPrice.length) collectionUrls.push({ loc: `${SITE_URL}/shop/collections/${UNDER_PRICE_HANDLE}/`, lastmod: isoDateOnly(underCollection.updatedAt) });
  const allUrls = [...STATIC_URLS, ...collectionUrls, ...productUrls];
  const sitemapXml = buildSitemapXml(allUrls);
  fs.writeFileSync(path.join(__dirname, '..', 'sitemap.xml'), sitemapXml);
  console.log('Generated sitemap.xml');

  console.log('Build complete.');
}

main().catch(err => { console.error(err); process.exit(1); });
