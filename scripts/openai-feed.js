#!/usr/bin/env node
// OpenAI (ChatGPT) product feed, Dec 19 2026. DRY RUN ONLY for now: nothing here
// uploads or publishes. Spec: https://developers.openai.com/commerce/specs/feed.md
//
// One JSONL row per purchasable VARIANT (Google's feed has one item per product).
// Run:  node scripts/openai-feed.js [out.jsonl]   - fetches the live catalogue from
// the Storefront API, writes the rows (default: openai-feed.jsonl in the current
// folder) and prints a check report. Exit code 1 if a row fails the checks.
'use strict';
const fs = require('fs');
const {
  GOOGLE_FEED_EXCLUDE, descriptionText, variantLabel, shippingPriceFor, MERCHANT_RETURN_POLICY,
} = require('./build-shop-utils');

const SITE_URL = 'https://www.layerweaver.com';
const SELLER = 'LayerWeaver';
const SHOPIFY_DOMAIN = process.env.SHOPIFY_DOMAIN || 'shop.layerweaver.com';
const STOREFRONT_TOKEN = process.env.SHOPIFY_STOREFRONT_TOKEN || '7f0eafeb115e99a4a917e044a1fb4125';

const numericId = gid => String(gid).split('/').pop();
// Same rule as build-shop.js: only all-lowercase words get a capital.
function toTitleCase(str) {
  return String(str).split(' ').map(word =>
    word === word.toLowerCase() ? word.replace(/^([("'“‘]?)(.)/, (_, open, c) => open + c.toUpperCase()) : word
  ).join(' ');
}
const money = n => `${Number(n).toFixed(2)} INR`;

// products: Storefront API product nodes (see QUERY). Returns the feed rows (objects).
function openAiFeedRows(products, { siteUrl = SITE_URL } = {}) {
  const rows = [];
  for (const product of products) {
    if (product.isGiftCard === true || GOOGLE_FEED_EXCLUDE.includes(product.handle)) continue;
    const productImages = (product.images?.edges || []).map(e => e.node.url);
    if (!productImages.length) continue;
    const variants = (product.variants?.edges || []).map(e => e.node);
    const hasVariations = variants.length > 1 || (variants[0] && variants[0].title !== 'Default Title');
    const baseTitle = toTitleCase(product.title);
    const description = (descriptionText(product.descriptionHtml, product.description) || baseTitle).slice(0, 5000);
    for (const v of variants) {
      const label = hasVariations ? variantLabel(v.title) : '';
      const image = v.image?.url || productImages[0];
      const price = parseFloat(v.price.amount);
      const row = {
        item_id: numericId(v.id),
        title: (label ? `${baseTitle} - ${label}` : baseTitle).slice(0, 150),
        description,
        url: `${siteUrl}/shop/products/${product.handle}/${hasVariations ? `?variant=${numericId(v.id)}` : ''}`,
        brand: SELLER,
        seller_name: SELLER,
        seller_url: siteUrl,
        image_url: image,
        availability: v.availableForSale ? 'in_stock' : 'out_of_stock',
        price: money(price),
        condition: 'new',
        shipping_price: money(shippingPriceFor(price)),
        accepts_returns: true,
        return_deadline_in_days: MERCHANT_RETURN_POLICY.merchantReturnDays,
        return_policy: MERCHANT_RETURN_POLICY.merchantReturnLink,
        target_countries: ['IN'],
        store_country: 'IN',
      };
      const extra = productImages.filter(u => u !== image).slice(0, 10);
      if (extra.length) row.additional_image_urls = extra;
      if (product.productType) row.product_category = product.productType;
      if (hasVariations) {
        row.group_id = numericId(product.id);
        row.listing_has_variations = true;
        const dict = {};
        for (const o of v.selectedOptions || []) if (o.name && o.value) dict[o.name] = o.value;
        if (Object.keys(dict).length) row.variant_dict = dict;
      }
      rows.push(row);
    }
  }
  return rows;
}

const REQUIRED = ['item_id', 'title', 'description', 'url', 'brand', 'seller_name', 'image_url', 'availability', 'price', 'target_countries', 'store_country'];
const AVAILABILITY = new Set(['in_stock', 'out_of_stock', 'pre_order', 'backorder', 'unknown']);
const MONEY = /^\d+(\.\d{1,2})? [A-Z]{3}$/;

// Returns a list of problems (strings); empty = every row passes the spec's own rules.
function validateRows(rows) {
  const problems = [];
  const ids = new Set();
  const combos = new Set();
  for (const r of rows) {
    const at = `item ${r.item_id}`;
    for (const k of REQUIRED) {
      const v = r[k];
      if (v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length)) problems.push(`${at}: missing ${k}`);
    }
    if (ids.has(r.item_id)) problems.push(`${at}: item_id used twice`);
    ids.add(r.item_id);
    if (r.title && r.title.length > 150) problems.push(`${at}: title over 150 characters`);
    if (r.description && r.description.length > 5000) problems.push(`${at}: description over 5000 characters`);
    if (!AVAILABILITY.has(r.availability)) problems.push(`${at}: availability "${r.availability}"`);
    for (const k of ['price', 'sale_price', 'shipping_price']) {
      if (r[k] !== undefined && !MONEY.test(r[k])) problems.push(`${at}: ${k} "${r[k]}" is not "amount CUR"`);
    }
    if (r.price && parseFloat(r.price) <= 0) problems.push(`${at}: price must be above zero`);
    for (const k of ['url', 'image_url', 'seller_url', 'return_policy']) {
      if (r[k] !== undefined && !/^https:\/\//.test(r[k])) problems.push(`${at}: ${k} is not an https URL`);
    }
    if (r.listing_has_variations) {
      if (!r.group_id) problems.push(`${at}: variant row without group_id`);
      if (r.group_id === r.item_id) problems.push(`${at}: group_id equals item_id`);
      if (!r.variant_dict) problems.push(`${at}: variant row without variant_dict`);
      else {
        const key = `${r.group_id}|${JSON.stringify(Object.entries(r.variant_dict).sort())}`;
        if (combos.has(key)) problems.push(`${at}: same options as another variant in group ${r.group_id}`);
        combos.add(key);
      }
    }
  }
  return problems;
}

const QUERY = `
  query getProducts($cursor: String) {
    products(first: 50, after: $cursor) {
      pageInfo { hasNextPage endCursor }
      edges { node {
        id title handle productType description descriptionHtml isGiftCard
        images(first: 20) { edges { node { url } } }
        variants(first: 100) { edges { node {
          id title selectedOptions { name value } price { amount currencyCode } availableForSale image { url }
        } } }
      } }
    }
  }`;

async function fetchProducts() {
  const products = [];
  let cursor = null;
  do {
    const res = await fetch(`https://${SHOPIFY_DOMAIN}/api/2025-01/graphql.json`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Shopify-Storefront-Access-Token': STOREFRONT_TOKEN },
      body: JSON.stringify({ query: QUERY, variables: { cursor } }),
    });
    const data = await res.json();
    if (data.errors) throw new Error(JSON.stringify(data.errors));
    products.push(...data.data.products.edges.map(e => e.node));
    cursor = data.data.products.pageInfo.hasNextPage ? data.data.products.pageInfo.endCursor : null;
  } while (cursor);
  return products;
}

async function main() {
  const out = process.argv[2] || 'openai-feed.jsonl';
  const products = await fetchProducts();
  const rows = openAiFeedRows(products);
  const problems = validateRows(rows);
  fs.writeFileSync(out, rows.map(r => JSON.stringify(r)).join('\n') + '\n');
  const groups = new Set(rows.map(r => r.group_id || r.item_id));
  console.log(`${products.length} products from Shopify -> ${rows.length} rows (${groups.size} listings) written to ${out}`);
  console.log(`in stock ${rows.filter(r => r.availability === 'in_stock').length}, out of stock ${rows.filter(r => r.availability === 'out_of_stock').length}`);
  console.log(problems.length ? `PROBLEMS (${problems.length}):\n  ${problems.slice(0, 40).join('\n  ')}` : 'All rows pass the spec checks.');
  process.exit(problems.length ? 1 : 0);
}

if (require.main === module) main().catch(err => { console.error(err); process.exit(1); });
module.exports = { openAiFeedRows, validateRows };
