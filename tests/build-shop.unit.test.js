import { describe, it, expect } from 'vitest';
import { listingPageGraph, jsonLdScriptContent, descriptionText, productJsonLd, resizedImageUrl, srcsetFor, croppedImageUrl, imgDimAttrs, coverSizes, escAttr, metaDescription, pageTitle, seoPageTitle, seoMetaDescription, isoDateOnly, buildSitemapXml, gitLastModified, sitemapCollections, productCardHref, rankTestimonials, shippingPriceFor, isPersonalised, offerShippingAndReturns, sharedShippingAndReturns, variantLabel, parseGoogleTaxonomy, googleProductCategory, MERCHANT_RETURN_POLICY, buildGoogleFeedXml, ageWarningFor, AGE_WARNING_HANDLES, handlingDays, parseSize, sizeFor, photoId, curatedCustomerPhotos, customerPhotosHtml, redirectPageHtml } from '../scripts/build-shop-utils.js';
import { readFileSync } from 'node:fs';

// ── resizedImageUrl ───────────────────────────────────────────────────────────

describe('resizedImageUrl', () => {
  it('appends width as a query param when the URL has none', () => {
    expect(resizedImageUrl('https://cdn.shopify.com/files/x.png', 500))
      .toBe('https://cdn.shopify.com/files/x.png?width=500');
  });

  it('appends width with & when the URL already has a query string', () => {
    expect(resizedImageUrl('https://cdn.shopify.com/files/x.png?v=123', 900))
      .toBe('https://cdn.shopify.com/files/x.png?v=123&width=900');
  });

  it('passes through falsy input unchanged', () => {
    expect(resizedImageUrl(undefined, 500)).toBeUndefined();
    expect(resizedImageUrl(null, 500)).toBeNull();
    expect(resizedImageUrl('', 500)).toBe('');
  });
});

// ── srcsetFor ─────────────────────────────────────────────────────────────────

describe('srcsetFor', () => {
  it('lists one resized URL per width with its w descriptor', () => {
    expect(srcsetFor('https://cdn.shopify.com/files/x.png?v=1', [200, 400]))
      .toBe('https://cdn.shopify.com/files/x.png?v=1&width=200 200w, https://cdn.shopify.com/files/x.png?v=1&width=400 400w');
  });
});

describe('srcsetFor with a crop shape', () => {
  it('asks for a centre crop of that shape at every width', () => {
    expect(srcsetFor('https://cdn.shopify.com/files/x.png?v=1', [150, 300], 0.75))
      .toBe('https://cdn.shopify.com/files/x.png?v=1&width=150&height=200&crop=center 150w, https://cdn.shopify.com/files/x.png?v=1&width=300&height=400&crop=center 300w');
  });
});

describe('croppedImageUrl', () => {
  it('adds width, height and a centre crop', () => {
    expect(croppedImageUrl('https://cdn.shopify.com/files/x.png?v=1', 400, 533))
      .toBe('https://cdn.shopify.com/files/x.png?v=1&width=400&height=533&crop=center');
  });

  it('passes through falsy input unchanged', () => {
    expect(croppedImageUrl(undefined, 400, 533)).toBeUndefined();
  });
});

// ── imgDimAttrs ───────────────────────────────────────────────────────────────

describe('imgDimAttrs', () => {
  it('scales the original dimensions to the requested width, keeping the aspect ratio', () => {
    expect(imgDimAttrs({ url: 'x', width: 2000, height: 3000 }, 400)).toBe('width="400" height="600"');
  });

  it('keeps the original size when the request is wider (Shopify never upscales)', () => {
    expect(imgDimAttrs({ url: 'x', width: 300, height: 200 }, 400)).toBe('width="300" height="200"');
  });

  it('rounds the height', () => {
    expect(imgDimAttrs({ url: 'x', width: 1000, height: 667 }, 160)).toBe('width="160" height="107"');
  });

  it('returns nothing when the dimensions are unknown, rather than a wrong guess', () => {
    expect(imgDimAttrs({ url: 'x' }, 400)).toBe('');
    expect(imgDimAttrs({ url: 'x', width: 0, height: 0 }, 400)).toBe('');
    expect(imgDimAttrs(undefined, 400)).toBe('');
  });
});

// ── coverSizes ────────────────────────────────────────────────────────────────

describe('coverSizes', () => {
  const boxes = [{ maxWidth: 768, w: 145.6, h: 180 }, { w: 232, h: 260 }];

  it('uses the box width for a photo taller than the box', () => {
    expect(coverSizes(0.5, boxes)).toBe('(max-width: 768px) 146px, 232px');
  });

  it('uses box height x aspect for a photo wider than the box (cover crops its sides)', () => {
    expect(coverSizes(16 / 9, boxes)).toBe('(max-width: 768px) 320px, 463px');
  });

  it('treats an unknown aspect as square', () => {
    expect(coverSizes(NaN, boxes)).toBe('(max-width: 768px) 180px, 260px');
  });
});

// ── escAttr ───────────────────────────────────────────────────────────────────

describe('escAttr', () => {
  it('escapes double quotes so attribute values cannot be broken out of', () => {
    expect(escAttr('Say "hi"')).toBe('Say &quot;hi&quot;');
  });

  it('escapes angle brackets so markup cannot be injected', () => {
    expect(escAttr('<script>alert(1)</script>')).toBe('&lt;script&gt;alert(1)&lt;/script&gt;');
  });

  it('escapes ampersands', () => {
    expect(escAttr('Salt & Pepper')).toBe('Salt &amp; Pepper');
  });

  it('normalizes em dashes to hyphens', () => {
    expect(escAttr('3D printed — handcrafted')).toBe('3D printed - handcrafted');
  });

  it('coerces non-string input to string', () => {
    expect(escAttr(42)).toBe('42');
  });
});

// ── metaDescription ───────────────────────────────────────────────────────────

describe('metaDescription', () => {
  const SUFFIX = '3D printed in Pune, India.';
  const long = 'Keep your aquarium cool and healthy with this adjustable aquarium cooling fan. '
    + 'Designed for planted and freshwater tanks, this clip-on fan blows across the surface to drop the temperature. Quiet.';

  it('keeps whole sentences only, never an ellipsis', () => {
    const d = metaDescription(long, { suffix: SUFFIX });
    expect(d).toBe('Keep your aquarium cool and healthy with this adjustable aquarium cooling fan. 3D printed in Pune, India.');
    expect(d).not.toContain('…');
  });

  it('stays within 155 characters including the suffix', () => {
    const text = 'One short line. '.repeat(30);
    expect(metaDescription(text, { suffix: SUFFIX }).length).toBeLessThanOrEqual(155);
  });

  it('cuts an overlong first sentence at a clause break and closes it', () => {
    const text = 'Display and organize up to 8 Hot Wheels or 1:64 scale die-cast cars in this shipping container-inspired garage, '
      + 'featuring a fold-down ramp, stackable modules and a 1.5 inch door that slides open for easy access to every single car you own.';
    const d = metaDescription(text, { suffix: SUFFIX });
    expect(d.length).toBeLessThanOrEqual(155);
    expect(d).toMatch(/^Display and organize up to 8 Hot Wheels or 1:64 scale die-cast cars in this shipping container-inspired garage[^.]*\. 3D printed in Pune, India\.$/);
  });

  it('does not split a sentence at a decimal point or abbreviation', () => {
    expect(metaDescription('Holds a 1.5 inch pot, e.g. a small succulent, on any desk or shelf in your home.'))
      .toBe('Holds a 1.5 inch pot, e.g. a small succulent, on any desk or shelf in your home.');
  });

  it('tops up a short text with the fallback to reach 70 characters', () => {
    const d = metaDescription('Save more with our curated product bundles.', { fallback: 'Made to order in Pune, India, and shipped across India.' });
    expect(d).toBe('Save more with our curated product bundles. Made to order in Pune, India, and shipped across India.');
  });

  it('skips a fallback sentence that would overflow and tries the next', () => {
    const text = 'Give your ghost lamp a Christmas look.';
    const d = metaDescription(text, { suffix: SUFFIX, fallback: `${'Very long sentence '.repeat(6)}here. Delivered across India.` });
    expect(d).toBe('Give your ghost lamp a Christmas look. 3D printed in Pune, India. Delivered across India.');
  });

  it('uses the fallback alone for an empty text', () => {
    expect(metaDescription('', { fallback: 'Bundles from LayerWeaver: a lamp and a cap. Made in Pune, India.' }))
      .toBe('Bundles from LayerWeaver: a lamp and a cap. Made in Pune, India.');
  });

  it('closes each line of descriptionText() output as a sentence', () => {
    const text = descriptionText('<p>A cooling fan for planted tanks</p><p>Clips on any rim up to 10 mm thick</p>');
    expect(metaDescription(text)).toBe('A cooling fan for planted tanks. Clips on any rim up to 10 mm thick.');
  });

  it('carries a line ending in a comma, or followed by a lowercase one, into the next', () => {
    const text = descriptionText('<p>For every tank and tide,</p><p>Built to keep reefs cool</p><p>and quiet all night long</p>');
    expect(metaDescription(text)).toBe('For every tank and tide, Built to keep reefs cool and quiet all night long.');
    expect(metaDescription(descriptionText('<p>3D printed in Pune,</p><p>India</p>'))).toBe('3D printed in Pune, India.');
  });

  it('gives each list item a full stop instead of running items together', () => {
    const text = descriptionText('<p>A garage for your die-cast cars.</p><ul><li>Fits 8 cars</li><li>Fold-down ramp</li><li>Stackable</li></ul>');
    expect(metaDescription(text)).toBe('A garage for your die-cast cars. Fits 8 cars. Fold-down ramp. Stackable.');
  });

  it('splits at a bullet inside a line too', () => {
    expect(metaDescription('Fits 8 cars • Fold-down ramp •Stackable')).toBe('Fits 8 cars. Fold-down ramp. Stackable.');
  });

  it('keeps a name after a comma as written', () => {
    const text = descriptionText('<p>Made for reef keepers in Pune, India, and beyond.</p>');
    expect(metaDescription(text)).toBe('Made for reef keepers in Pune, India, and beyond.');
  });

  it('adds no full stop after a closing quote that follows one', () => {
    expect(metaDescription('Perfect for cables that always get “borrowed.”')).toBe('Perfect for cables that always get “borrowed.”');
  });

  it('adds no full stop after an emoji', () => {
    expect(metaDescription(descriptionText('<p><strong>Claim your cable with a cat.</strong> 🐾<br>Clips onto any cord.</p>')))
      .toBe('Claim your cable with a cat. 🐾 Clips onto any cord.');
  });

  it('closes a final fragment with a full stop', () => {
    expect(metaDescription('A cute keychain for your bag, ideal as a gift for a friend or a fun desk toy'))
      .toBe('A cute keychain for your bag, ideal as a gift for a friend or a fun desk toy.');
  });
});

// ── pageTitle ─────────────────────────────────────────────────────────────────

describe('pageTitle', () => {
  it('uses the full pattern when it fits in 60 characters', () => {
    expect(pageTitle('Aquarium Cave')).toBe('Aquarium Cave | LayerWeaver | Pune, India');
  });

  it('shortens the place, then drops it, to stay within 60', () => {
    expect(pageTitle('Santa Cap + Gift Box For Ghost Lamp')).toBe('Santa Cap + Gift Box For Ghost Lamp | LayerWeaver | Pune');
    expect(pageTitle('Ghost Lamp + Pumpkin Lantern Halloween Set')).toBe('Ghost Lamp + Pumpkin Lantern Halloween Set | LayerWeaver');
  });

  it('uses the page name alone when even the brand would overflow', () => {
    const name = 'Multi Purpose Dino Box (Pen Holder, Toothbrush Holder)';
    expect(pageTitle(name)).toBe(name);
  });

  it('never exceeds 60 characters unless the name alone does', () => {
    for (const n of ['FAQ', 'Keychains & Pocket Charms', 'Personalized & Name Gifts', 'x'.repeat(48)]) {
      expect(pageTitle(n).length).toBeLessThanOrEqual(60);
    }
  });
});

// ── seoPageTitle / seoMetaDescription (Shopify "Search engine listing") ───────

describe('seoPageTitle', () => {
  it('falls back to the page name when Shopify has no SEO title', () => {
    expect(seoPageTitle(null, 'Octopus Table Lamp')).toBe(pageTitle('Octopus Table Lamp'));
    expect(seoPageTitle('', 'Octopus Table Lamp')).toBe(pageTitle('Octopus Table Lamp'));
    expect(seoPageTitle('   ', 'Octopus Table Lamp')).toBe(pageTitle('Octopus Table Lamp'));
  });

  it('uses the SEO title in place of the page name, with the site pattern', () => {
    expect(seoPageTitle('Octopus Lamp - 3D Printed', 'Octopus Table Lamp')).toBe('Octopus Lamp - 3D Printed | LayerWeaver | Pune, India');
  });

  it('drops a brand typed at the end so it is not repeated', () => {
    for (const t of ['Kumiko Lantern | LayerWeaver', 'Kumiko Lantern - LayerWeaver.com', 'Kumiko Lantern – Layer Weaver', 'Kumiko Lantern: layerweaver']) {
      expect(seoPageTitle(t, 'x')).toBe('Kumiko Lantern | LayerWeaver | Pune, India');
    }
  });

  it('keeps the 60-character limit: a long SEO title stands alone', () => {
    const t = seoPageTitle('Peacock LED Decor Lamp - 3D Printed Tea Light Holder | LayerWeaver', 'x');
    expect(t).toBe('Peacock LED Decor Lamp - 3D Printed Tea Light Holder');
    expect(t.length).toBeLessThanOrEqual(60);
  });

  it('keeps the brand when it is not at the end', () => {
    expect(seoPageTitle('LayerWeaver Gift Card', 'x')).toBe('LayerWeaver Gift Card | LayerWeaver | Pune, India');
  });

  it('collapses whitespace', () => {
    expect(seoPageTitle('  Octopus\n  Lamp  ', 'x')).toBe(pageTitle('Octopus Lamp'));
  });
});

describe('seoMetaDescription', () => {
  it('returns null when Shopify has no SEO description, so the caller falls back', () => {
    expect(seoMetaDescription(null)).toBeNull();
    expect(seoMetaDescription('')).toBeNull();
    expect(seoMetaDescription('  ')).toBeNull();
  });

  it('uses the SEO description as written when it is 70-155 characters', () => {
    const d = '3D printed lotus that floats on water. 8 cm wide, in pink, white or purple. Perfect for urli bowls and festive decor.';
    expect(seoMetaDescription(d, 'Fallback sentence.')).toBe(d);
  });

  it('tops a short SEO description up with the fallback', () => {
    expect(seoMetaDescription('Browse all our products.', 'Order from LayerWeaver, with delivery across India.'))
      .toBe('Browse all our products. Order from LayerWeaver, with delivery across India.');
  });

  it('applies the whole-sentence and 155-character rules', () => {
    const d = seoMetaDescription('A lamp shaped like an octopus. ' + 'It glows warmly at night and makes a lovely gift for anyone. '.repeat(4));
    expect(d.length).toBeLessThanOrEqual(155);
    expect(d.endsWith('.')).toBe(true);
    expect(d).not.toContain('…');
  });
});

// ── isoDateOnly ────────────────────────────────────────────────────────────────

describe('isoDateOnly', () => {
  it('truncates a Shopify updatedAt datetime to just the date', () => {
    expect(isoDateOnly('2026-07-19T14:32:07Z')).toBe('2026-07-19');
  });

  it('returns null for a missing updatedAt so callers can omit <lastmod>', () => {
    expect(isoDateOnly(null)).toBeNull();
    expect(isoDateOnly(undefined)).toBeNull();
    expect(isoDateOnly('')).toBeNull();
  });
});

// ── buildSitemapXml ───────────────────────────────────────────────────────────

describe('buildSitemapXml', () => {
  it('renders <lastmod> for URLs that have one', () => {
    const xml = buildSitemapXml([
      { loc: 'https://www.layerweaver.com/shop/products/cat-cable-clip/', priority: '0.7', changefreq: 'monthly', lastmod: '2026-07-19' },
    ]);
    expect(xml).toContain('<loc>https://www.layerweaver.com/shop/products/cat-cable-clip/</loc><lastmod>2026-07-19</lastmod>');
  });

  it('omits <lastmod> entirely for URLs without one, rather than emitting it empty', () => {
    const xml = buildSitemapXml([
      { loc: 'https://www.layerweaver.com/', priority: '1.0', changefreq: 'weekly', lastmod: null },
    ]);
    expect(xml).toContain('<url><loc>https://www.layerweaver.com/</loc></url>');
    expect(xml).not.toContain('<lastmod>');
  });

  it('produces a well-formed sitemap document with one <url> per entry', () => {
    const xml = buildSitemapXml([
      { loc: 'https://www.layerweaver.com/', priority: '1.0', changefreq: 'weekly', lastmod: null },
      { loc: 'https://www.layerweaver.com/shop/', priority: '0.9', changefreq: 'daily', lastmod: null },
    ]);
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n')).toBe(true);
    expect(xml).toContain('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">');
    expect(xml.match(/<url>/g)).toHaveLength(2);
    expect(xml.trim().endsWith('</urlset>')).toBe(true);
  });

  it('drops priority and changefreq (Google ignores both)', () => {
    const xml = buildSitemapXml([
      { loc: 'https://www.layerweaver.com/shop/collections/lamps-and-decor/', priority: '0.8', changefreq: 'weekly', lastmod: '2026-07-19' },
    ]);
    expect(xml).not.toContain('<priority>');
    expect(xml).not.toContain('<changefreq>');
  });
});

// ── gitLastModified ───────────────────────────────────────────────────────────

describe('gitLastModified', () => {
  it('returns the date git prints for the file', () => {
    let cmd;
    expect(gitLastModified('faq/index.html', c => { cmd = c; return '2026-11-30\n'; })).toBe('2026-11-30');
    expect(cmd).toContain('-- "faq/index.html"');
  });

  it('returns null when the file has no history or git fails', () => {
    expect(gitLastModified('new/index.html', () => '')).toBeNull();
    expect(gitLastModified('x/index.html', () => { throw new Error('not a git repo'); })).toBeNull();
  });

  it('dates a real page of this repo', () => {
    expect(gitLastModified('faq/index.html')).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

// ── sitemapCollections ───────────────────────────────────────────────────────

describe('sitemapCollections', () => {
  const c = (handle, n) => ({ handle, products: Array(n).fill({}) });

  it('keeps collections with products', () => {
    expect(sitemapCollections([c('lamps-and-decor', 3)]).map(x => x.handle)).toEqual(['lamps-and-decor']);
  });

  it('drops empty collections and off-season ones', () => {
    const out = sitemapCollections([c('christmas', 5), c('halloween', 5), c('diwali', 2), c('empty', 0), { handle: 'no-list' }], ['halloween', 'diwali']);
    expect(out.map(x => x.handle)).toEqual(['christmas']);
  });
});

// ── productCardHref ──────────────────────────────────────────────────────────

describe('productCardHref', () => {
  it('links the clean product URL with a trailing slash', () => {
    expect(productCardHref('../../products/', 'aquarium-cave')).toBe('../../products/aquarium-cave/');
  });

  it('passes an add-on variant in the fragment, never the query', () => {
    const href = productCardHref('../../products/', 'ghost-balloon-lamp', '49460901314782');
    expect(href).toBe('../../products/ghost-balloon-lamp/#variant=49460901314782');
    expect(href).not.toContain('?');
  });
});

// ── rankTestimonials (homepage "What our customers say") ─────────────────────

describe('rankTestimonials', () => {
  const r = (id, rating, words, created_at, photo = false) => ({ id, rating, body: Array(words).fill('word').join(' '), created_at, photo });
  const hasPhoto = x => x.photo;

  it('puts real stories above one-liners, even one-liners with a photo', () => {
    const ranked = rankTestimonials([
      r('nice-with-photo', 5, 3, '2026-08-27', true),
      r('great', 5, 1, '2026-09-03'),
      r('story', 5, 80, '2026-10-01'),
      r('photo-and-text', 5, 27, '2026-08-11', true),
      r('text', 5, 31, '2026-08-05'),
    ], hasPhoto);
    expect(ranked.map(x => x.id)).toEqual(['story', 'photo-and-text', 'text', 'nice-with-photo', 'great']);
  });

  it('ranks fewer stars lower and breaks ties by the newer review', () => {
    const ranked = rankTestimonials([
      r('four-star-story', 4, 40, '2026-09-01'),
      r('older', 5, 30, '2026-07-01'),
      r('newer', 5, 30, '2026-09-01'),
    ], hasPhoto);
    expect(ranked.map(x => x.id)).toEqual(['newer', 'older', 'four-star-story']);
  });
});

// ── Google product data (Oct 25, 2026) ───────────────────────────────────────

describe('shippingPriceFor', () => {
  it('charges ₹49 below ₹299 and nothing from ₹299 (the site\'s shipping rule)', () => {
    expect(shippingPriceFor('249.00')).toBe(49);
    expect(shippingPriceFor(298.99)).toBe(49);
    expect(shippingPriceFor('299.00')).toBe(0);
    expect(shippingPriceFor(1599)).toBe(0);
  });
});

describe('isPersonalised', () => {
  it('spots personalised and custom-made items by title or tag', () => {
    expect(isPersonalised({ title: 'Personalized Number plate keychain', tags: [] })).toBe(true);
    expect(isPersonalised({ title: 'Name clicker', tags: ['Personalised'] })).toBe(true);
    expect(isPersonalised({ title: 'Ghost balloon lamp', tags: ['lamp'] })).toBe(false);
  });
});

describe('offerShippingAndReturns', () => {
  it('gives Google the shipping rate, delivery time and 7-day returns', () => {
    const o = offerShippingAndReturns('399.00', { today: '2026-10-01' });
    expect(o.shippingDetails.shippingRate).toEqual({ '@type': 'MonetaryAmount', value: '0.00', currency: 'INR' });
    expect(o.shippingDetails.shippingDestination.addressCountry).toBe('IN');
    expect(o.shippingDetails.deliveryTime.handlingTime).toMatchObject({ minValue: 1, maxValue: 2, unitCode: 'DAY' });
    expect(o.shippingDetails.deliveryTime.transitTime).toMatchObject({ minValue: 2, maxValue: 6, unitCode: 'DAY' });
    // Handling + transit = the 3 to 8 days order-to-door in the hero, FAQ and shipping policy.
    const { handlingTime: h, transitTime: t } = o.shippingDetails.deliveryTime;
    expect([h.minValue + t.minValue, h.maxValue + t.maxValue]).toEqual([3, 8]);
    expect(o.hasMerchantReturnPolicy).toEqual({
      '@type': 'MerchantReturnPolicy', applicableCountry: 'IN',
      returnPolicyCategory: 'https://schema.org/MerchantReturnFiniteReturnWindow', merchantReturnDays: 7,
      returnMethod: 'https://schema.org/ReturnByMail', returnFees: 'https://schema.org/FreeReturn',
      refundType: 'https://schema.org/FullRefund',
      merchantReturnLink: 'https://www.layerweaver.com/return-and-exchange-policy/',
    });
    expect(offerShippingAndReturns('199').shippingDetails.shippingRate.value).toBe('49.00');
  });
  // Damaged or wrong personalised items are covered too, and no item can be returned
  // for a change of mind, so every product has the same policy (Dec 5, 2026).
  it('gives personalised and other items the same policy, matching the homepage', () => {
    expect(offerShippingAndReturns('499').hasMerchantReturnPolicy).toEqual(MERCHANT_RETURN_POLICY);
    const home = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    const graph = JSON.parse(home.match(/<script type="application\/ld\+json">(\{"@context"[^<]*"OnlineStore"[^<]*)<\/script>/)[1])['@graph'];
    expect(graph[0].hasMerchantReturnPolicy).toEqual(MERCHANT_RETURN_POLICY);
  });
});

describe('buildGoogleFeedXml', () => {
  const item = { id: '123', title: 'Ghost Balloon Lamp', description: 'Glows — all evening & more <3', link: 'https://www.layerweaver.com/shop/products/ghost-balloon-lamp/', imageLink: 'https://cdn.shopify.com/a.png', extraImages: ['https://cdn.shopify.com/b.png'], price: 399, available: true };
  it('writes one escaped item with price, brand, no GTIN and India shipping', () => {
    const xml = buildGoogleFeedXml([item], { siteUrl: 'https://www.layerweaver.com', today: '2026-10-01' });
    expect(xml).toContain('xmlns:g="http://base.google.com/ns/1.0"');
    expect(xml).toContain('<g:id>123</g:id>');
    expect(xml).toContain('<g:price>399.00 INR</g:price>');
    expect(xml).toContain('<g:availability>in_stock</g:availability>');
    expect(xml).toContain('<g:brand>LayerWeaver</g:brand>');
    expect(xml).toContain('<g:identifier_exists>no</g:identifier_exists>');
    expect(xml).toContain('<g:additional_image_link>https://cdn.shopify.com/b.png</g:additional_image_link>');
    expect(xml).toContain('Glows - all evening &amp; more &lt;3');
    expect(xml).toMatch(/<g:shipping>\s*<g:country>IN<\/g:country>\s*<g:price>0.00 INR<\/g:price>/);
    expect(xml).toContain('<g:min_transit_time>2</g:min_transit_time>');
    expect(xml).toContain('<g:max_transit_time>6</g:max_transit_time>');
    expect(xml).not.toContain('—');
  });
  it('charges ₹49 shipping on a sub-₹299 item and marks sold-out items', () => {
    const xml = buildGoogleFeedXml([{ ...item, price: 199, available: false }], { siteUrl: 'https://www.layerweaver.com', today: '2026-10-01' });
    expect(xml).toContain('<g:availability>out_of_stock</g:availability>');
    expect(xml).toMatch(/<g:shipping>\s*<g:country>IN<\/g:country>\s*<g:price>49.00 INR<\/g:price>/);
  });
  it('writes our product type and Google\'s category when the item has them', () => {
    const xml = buildGoogleFeedXml([{ ...item, productType: 'Lamps & Decor', googleCategory: 4636 }], { siteUrl: 'https://www.layerweaver.com', today: '2026-10-01' });
    expect(xml).toContain('<g:product_type>Lamps &amp; Decor</g:product_type>');
    expect(xml).toContain('<g:google_product_category>4636</g:google_product_category>');
    const bare = buildGoogleFeedXml([item], { siteUrl: 'https://www.layerweaver.com', today: '2026-10-01' });
    expect(bare).not.toContain('g:product_type');
    expect(bare).not.toContain('g:google_product_category');
  });
});

describe('sharedShippingAndReturns', () => {
  const pageUrl = 'https://www.layerweaver.com/shop/products/ghost-balloon-lamp/';
  it('writes the return policy once and one shipping node per rate, referenced by @id', () => {
    const { nodes, extras } = sharedShippingAndReturns(['399.00', '549.00', '199.00', '399.00'], { pageUrl, today: '2026-10-01' });
    expect(nodes.map(n => n['@id'])).toEqual([`${pageUrl}#return-policy`, `${pageUrl}#shipping-free`, `${pageUrl}#shipping-paid`]);
    expect(nodes[0]).toEqual({ '@id': `${pageUrl}#return-policy`, ...MERCHANT_RETURN_POLICY });
    expect(nodes[1]).toEqual({ '@id': `${pageUrl}#shipping-free`, ...offerShippingAndReturns('399.00', { today: '2026-10-01' }).shippingDetails });
    expect(nodes[2].shippingRate.value).toBe('49.00');
    expect(extras('199')).toEqual({ shippingDetails: { '@id': `${pageUrl}#shipping-paid` }, hasMerchantReturnPolicy: { '@id': `${pageUrl}#return-policy` } });
    expect(extras('399').shippingDetails['@id']).toBe(`${pageUrl}#shipping-free`);
  });
  it('a page whose prices all ship free has no paid shipping node', () => {
    expect(sharedShippingAndReturns(['399', '499'], { pageUrl }).nodes).toHaveLength(2);
  });
});

describe('variantLabel', () => {
  it('drops "None" option values from a variant title', () => {
    expect(variantLabel('Red / None')).toBe('Red');
    expect(variantLabel('Red / Santa cap + gift box')).toBe('Red / Santa cap + gift box');
    expect(variantLabel('None / Blue')).toBe('Blue');
    expect(variantLabel('None')).toBe('');
    expect(variantLabel(undefined)).toBe('');
    expect(variantLabel('Nonesuch')).toBe('Nonesuch');
  });
});

describe('googleProductCategory', () => {
  const taxonomy = parseGoogleTaxonomy(readFileSync(new URL('../scripts/data/google-product-taxonomy.txt', import.meta.url), 'utf8'));
  const cat = path => { const names = path.split(' > '); return { name: names.pop(), ancestors: names.reverse().map(name => ({ name })) }; };
  it('reads Google\'s taxonomy file', () => {
    expect(taxonomy.get('Home & Garden > Lighting > Lamps')).toBe(4636);
    expect(taxonomy.size).toBeGreaterThan(5000);
  });
  it('takes the matching Google category, or its nearest ancestor Google has', () => {
    expect(googleProductCategory(cat('Office Supplies > Book Accessories > Bookmarks'), taxonomy)).toBe(93);
    expect(googleProductCategory(cat('Home & Garden > Lighting > Lamps > Table Lamps'), taxonomy)).toBe(4636);
  });
  it('maps the Shopify names that differ from Google\'s', () => {
    expect(googleProductCategory(cat('Animals & Pet Supplies > Pet Supplies > Fish & Aquatic Supplies > Aquarium Decors > Bubbling Decorations'), taxonomy)).toBe(5019);
  });
  it('gives no category for none, "Uncategorized" or "Gift Cards"', () => {
    expect(googleProductCategory(null, taxonomy)).toBeNull();
    expect(googleProductCategory({ name: 'Uncategorized', ancestors: [] }, taxonomy)).toBeNull();
    expect(googleProductCategory({ name: 'Gift Cards', ancestors: [] }, taxonomy)).toBeNull();
  });
});

// ── ageWarningFor ─────────────────────────────────────────────────────────────

describe('ageWarningFor', () => {
  const LINE = 'Not for children under 5: small parts. Adult supervision recommended.';
  it('gives the plain warning line for listed products', () => {
    for (const h of ['t-rex-skeleton', 'articulated-octopus', 'uno-box', 'night-dragon', 'bird-ocarina']) expect(ageWarningFor(h)).toBe(LINE);
    expect(AGE_WARNING_HANDLES.size).toBe(23);
  });
  it('is empty for keychains, lamps, bookmarks, gift cards and the pen pot box', () => {
    for (const h of ['bunny-keychain', 'chill-guy-lamp', 'cat-bookmark', 'layerweaver-e-gift-card', 'multi-purpose-box-pen-holder-toothbrush-holder']) expect(ageWarningFor(h)).toBe('');
  });
  it('is empty for an unknown or missing handle', () => {
    expect(ageWarningFor('no-such-product')).toBe('');
    expect(ageWarningFor(undefined)).toBe('');
  });
  it('never makes a safety claim', () => {
    expect(LINE).not.toMatch(/safe for|child-safe|non-toxic|\beco|sustainable|PLA|plastic/i);
  });
});

// ── parseSize (Product details box) ───────────────────────────────────────────

describe('parseSize', () => {
  const p = html => parseSize(html);
  it('reads the size a description already states', () => {
    expect(p('<p><strong>Size : 17cm</strong></p>')).toBe('17cm');
    expect(p('<p><strong>Size:</strong> 25 cm</p>')).toBe('25 cm');
    expect(p('<p><strong>Dimensions:</strong> 10 × 20 × 13 cm.</p>')).toBe('10 × 20 × 13 cm');
    expect(p('<p><strong>Length: </strong>15 cm</p>')).toBe('Length 15 cm');
    expect(p('<p><strong>Size</strong>: Measuring approximately <strong>7 cm × 6 cm</strong>,</p>')).toBe('Measuring approximately 7 cm × 6 cm');
  });
  it('keeps every piece of a multi-part size, stops at the next label', () => {
    expect(p('<p><strong>Size : Wingspan 18 cm | nose to tail 11 cm</strong></p>')).toBe('Wingspan 18 cm, nose to tail 11 cm');
    expect(p('<p>Size: Height 3 cm | Width 8 cm | Material: Plant-based filament, 3D printed</p>')).toBe('Height 3 cm, Width 8 cm');
    expect(p('<p><strong>Size:</strong> 9cm | <strong>Material:</strong> Plant-based filament \u00a0|\u00a0 <strong>Great for:</strong> gifts</p>')).toBe('9cm');
    expect(p('<p>Size : Height 8cm | width : 7cm</p>')).toBe('Height 8cm, width: 7cm');
  });
  it('stops at a double-space label', () => {
    expect(p('<p>Size : about 15 x 20 cm &nbsp; &nbsp;Finish : wood brown</p>')).toBe('about 15 x 20 cm');
  });
  it('null when no size is stated: no label, no digit, or Length mid-line', () => {
    expect(p('<p>A great desk toy.</p>')).toBeNull();
    expect(p('<p>Size: large</p>')).toBeNull();
    expect(p('<p>Great for: fans <strong>Length: </strong>15 cm</p>')).toBeNull();
    expect(p('<p>Base: 19 x 22 cm | Height: 25 cm</p>')).toBeNull();
    expect(p('')).toBeNull();
    expect(p(undefined)).toBeNull();
  });
});

// ── Photos from customers: curated by shop/customer-photo-picks.json ───────────

describe('photoId', () => {
  it('is the file name without size, format or query', () => {
    expect(photoId({ original: 'https://review-images.judgeme.com/layerweaver-com/1787421355__1787421337916-86055__original.jpg?quality=80&width=1024' })).toBe('1787421355__1787421337916-86055');
    expect(photoId({ compact: 'https://review-images.judgeme.com/layerweaver-com/1787421355__1787421337916-86055__compact.jpg?width=160' })).toBe('1787421355__1787421337916-86055');
    expect(photoId({})).toBe('');
  });
});

describe('curatedCustomerPhotos', () => {
  const pic = (id, extra = {}) => ({ hidden: false, urls: { compact: `https://x/${id}__compact.jpg`, original: `https://x/${id}__original.jpg` }, ...extra });
  const rev = (rating, pictures, name = 'N') => ({ rating, body: 'b', reviewer: { name }, pictures });
  const reviews = [rev(5, [pic('a'), pic('b')]), rev(4, [pic('c')]), rev(2, [pic('d')]), rev(5, [pic('e', { hidden: true })])];
  it('only the picked photos, in file order, at most 3', () => {
    expect(curatedCustomerPhotos(reviews, ['c', 'a']).map(p => p.id)).toEqual(['c', 'a']);
    expect(curatedCustomerPhotos(reviews, ['a', 'b', 'c', 'd']).map(p => p.id)).toEqual(['a', 'b', 'c']);
    expect(curatedCustomerPhotos(reviews, ['a'])[0]).toEqual({ id: 'a', thumb: 'https://x/a__compact.jpg', full: 'https://x/a__original.jpg', rating: 5, name: 'N', body: 'b' });
  });
  it('no picks, missing handle or a bad value: nothing, even when the product has photos', () => {
    for (const picks of [undefined, null, [], {}, 'a', 7]) expect(curatedCustomerPhotos(reviews, picks)).toEqual([]);
    expect(curatedCustomerPhotos(undefined, ['a'])).toEqual([]);
  });
  it('unknown ids and hidden photos are skipped; a low-rated review is allowed when picked', () => {
    expect(curatedCustomerPhotos(reviews, ['zzz', 'e', 'd']).map(p => p.id)).toEqual(['d']);
  });
});

describe('customerPhotosHtml', () => {
  const photos = [{ id: 'a', thumb: 'https://x/a.jpg?w=160', full: 'https://x/a.jpg?w=1024', rating: 5, name: 'N <b>', body: 'say "hi"' }];
  it('nothing for no photos', () => { expect(customerPhotosHtml([], 'Customer photo of X')).toBe(''); });
  it('heading, a viewer-ready button with a fixed-size lazy image, escaped data', () => {
    const html = customerPhotosHtml(photos, 'Customer photo of Floating Cat');
    expect(html).toContain('Photos from customers');
    expect(html).toContain('class="review-strip-photo customer-photo"');
    expect(html).toContain('alt="Customer photo of Floating Cat" width="72" height="72" loading="lazy"');
    expect(html).toContain('data-name="N &lt;b&gt;"');
  });
  it('ends with a See all reviews link to the reviews section, when the row shows', () => {
    const html = customerPhotosHtml(photos, 'a');
    expect(html).toContain('<a href="#customer-reviews" class="customer-photos-all" data-own-scroll>See all reviews</a>');
    expect(html).not.toContain('See all photos');
    expect(html).not.toContain('review-photos');
    expect(customerPhotosHtml([], 'a')).toBe('');            // no row, no link
  });
});

// ── sizeFor (metafield first, description as fallback) ─────────────────────────

describe('sizeFor', () => {
  const html = '<p><strong>Size : 17cm</strong></p>';
  it('the custom.size metafield wins when it has a value', () => {
    expect(sizeFor({ sizeField: { value: '17 cm' }, descriptionHtml: '<p>Size: 20 cm</p>' })).toBe('17 cm');
    expect(sizeFor({ sizeField: { value: '  Regular 10 x 5.5 x 2 cm, Large 14.5 x 8.5 x 3.5 cm ' }, descriptionHtml: '' })).toBe('Regular 10 x 5.5 x 2 cm, Large 14.5 x 8.5 x 3.5 cm');
  });
  it('a missing definition (null field) or empty value falls back to the description', () => {
    expect(sizeFor({ sizeField: null, descriptionHtml: html })).toBe('17cm');
    expect(sizeFor({ descriptionHtml: html })).toBe('17cm');
    expect(sizeFor({ sizeField: { value: '   ' }, descriptionHtml: html })).toBe('17cm');
  });
  it('fallback off: only the metafield counts', () => {
    expect(sizeFor({ sizeField: null, descriptionHtml: html }, { fallback: false })).toBeNull();
    expect(sizeFor({ sizeField: { value: '17 cm' }, descriptionHtml: html }, { fallback: false })).toBe('17 cm');
  });
  it('no size anywhere: null', () => {
    expect(sizeFor({ sizeField: null, descriptionHtml: '<p>A desk toy.</p>' })).toBeNull();
    expect(sizeFor(undefined)).toBeNull();
  });
});

// ── Holiday notice: handling time in structured data and the feed ─────────────

describe('handlingDays (holiday notice)', () => {
  it('1-2 days on every day while the notice is switched off (holiday.js off: true)', () => {
    for (const d of ['2026-10-01', '2026-11-03', '2026-11-05', '2026-11-10', '2026-11-13']) expect(handlingDays(d)).toEqual([1, 2]);
  });
  it('structured data and the feed carry the normal 1-2 days', () => {
    expect(offerShippingAndReturns('399.00', { today: '2026-11-05' }).shippingDetails.deliveryTime.handlingTime).toMatchObject({ minValue: 1, maxValue: 2 });
  });
});

// ── descriptionText ───────────────────────────────────────────────────────────

describe('descriptionText', () => {
  it('puts each paragraph, line break and list item on its own line', () => {
    const html = '<p>A cave for fish.</p><p>• Clip-on<br>• Quiet</p><ul><li>Feature: legs</li><li><strong>Great</strong> for: desks</li></ul>';
    expect(descriptionText(html)).toBe('A cave for fish.\n• Clip-on\n• Quiet\n• Feature: legs\n• Great for: desks');
  });

  it('breaks the line at a <br> with attributes', () => {
    expect(descriptionText('<p>every tank and tide,<br data-start="38" data-end="41">Built to keep</p>')).toBe('every tank and tide,\nBuilt to keep');
  });
  it('never glues two blocks together the way Shopify\'s plain description does', () => {
    expect(descriptionText('<p>Fun to display.</p><p>Feature: legs</p>')).not.toMatch(/\.\S/);
  });
  it('decodes entities, swaps em dashes and drops empty blocks', () => {
    expect(descriptionText('<p>Tom &amp; Jerry&nbsp;— d&eacute;cor &#8377;399</p><p> </p><p><br></p>')).toBe('Tom & Jerry - d&eacute;cor ₹399');
  });
  it('falls back to the plain description when there is no HTML', () => {
    expect(descriptionText('', 'Plain — text ')).toBe('Plain - text');
    expect(descriptionText(null)).toBe('');
  });
});

// ── productJsonLd ─────────────────────────────────────────────────────────────

describe('productJsonLd', () => {
  const url = 'https://www.layerweaver.com/shop/products/ghost-balloon-lamp/';
  const v = (id, price, options, extra = {}) => ({ id, title: options.map(o => o.value).join(' / '), price, currency: 'INR', available: true, image: `https://cdn/${id}.png`, options, ...extra });
  const base = { name: 'Ghost Balloon Lamp', description: 'Glows.', url, groupId: '916', images: ['https://cdn/a.png', 'https://cdn/b.png'] };

  it('a product without variants is one Product with one Offer at the page URL', () => {
    const p = productJsonLd({ ...base, hasVariants: false, variants: [v('1', '1899.00', [{ name: 'Title', value: 'Default Title' }])], offerExtras: () => ({ itemCondition: 'https://schema.org/NewCondition' }) });
    expect(p['@type']).toBe('Product');
    expect(p['@id']).toBe(`${url}#product`);
    expect(p.url).toBe(url);
    expect(p.sku).toBe('1');
    expect(p.offers).toEqual({ '@type': 'Offer', price: '1899.00', priceCurrency: 'INR', availability: 'https://schema.org/InStock', url, itemCondition: 'https://schema.org/NewCondition' });
  });

  it('variants make a ProductGroup with one Product + Offer each, at a URL that preselects the variant', () => {
    const p = productJsonLd({ ...base, hasVariants: true, variants: [
      v('11', '399.00', [{ name: 'balloon color', value: 'Red' }, { name: 'Christmas accessories', value: 'None' }]),
      v('12', '549.00', [{ name: 'balloon color', value: 'Red' }, { name: 'Christmas accessories', value: 'Santa cap + gift box' }], { available: false, image: undefined }),
    ] });
    expect(p['@type']).toBe('ProductGroup');
    expect(p['@id']).toBe(`${url}#product`);
    expect(p.productGroupID).toBe('916');
    expect(p.url).toBe(url);
    expect(p.variesBy).toEqual(['https://schema.org/color']);
    expect(p.offers).toBeUndefined();
    expect(p.hasVariant.map(x => [x.name, x.color, x.sku, x.image, x.offers.price, x.offers.availability, x.offers.url])).toEqual([
      ['Ghost Balloon Lamp - Red', 'Red', '11', 'https://cdn/11.png', '399.00', 'https://schema.org/InStock', `${url}?variant=11`],
      ['Ghost Balloon Lamp - Red / Santa cap + gift box', 'Red', '12', 'https://cdn/a.png', '549.00', 'https://schema.org/OutOfStock', `${url}?variant=12`],
    ]);
    // Google merchant listings take an Offer, never an AggregateOffer
    expect(JSON.stringify(p)).not.toContain('AggregateOffer');
  });

  it('maps colour and size options to variesBy, but not a property two options claim', () => {
    const tRex = productJsonLd({ ...base, hasVariants: true, variants: [v('1', '299', [{ name: 'Color', value: 'bone white' }, { name: 'Size', value: '15cm' }])] });
    expect(tRex.variesBy).toEqual(['https://schema.org/color', 'https://schema.org/size']);
    expect(tRex.hasVariant[0]).toMatchObject({ color: 'bone white', size: '15cm' });
    const bundle = productJsonLd({ ...base, hasVariants: true, variants: [v('1', '649', [{ name: 'Ghost balloon lamp (balloon color)', value: 'Red' }, { name: 'T-rex skeleton (Color)', value: 'ivory white' }])] });
    expect(bundle.variesBy).toBeUndefined();
    expect(bundle.hasVariant[0].color).toBeUndefined();
    expect(bundle.hasVariant[0].name).toBe('Ghost Balloon Lamp - Red / ivory white');
  });

  it('adds shipping/returns per variant price and keeps the rating on the group', () => {
    const rating = { '@type': 'AggregateRating', ratingValue: 4.9, reviewCount: 12 };
    const p = productJsonLd({ ...base, aggregateRating: rating, hasVariants: true, variants: [v('1', '199', [{ name: 'Size', value: 'S' }])], offerExtras: price => offerShippingAndReturns(price) });
    expect(p.aggregateRating).toEqual(rating);
    expect(p.hasVariant[0].offers.shippingDetails.shippingRate.value).toBe('49.00');
    expect(p.hasVariant[0].offers.hasMerchantReturnPolicy).toBeDefined();
  });

  it('a variant with no options (gift card amounts) is named by its title', () => {
    const p = productJsonLd({ ...base, name: 'E-gift Card', hasVariants: true, variants: [{ id: '5', title: '₹500', price: '500', currency: 'INR', available: true, options: [] }] });
    expect(p.hasVariant[0].name).toBe('E-gift Card - ₹500');
  });

  it('contact-only products carry no offers, and no node at all without a rating', () => {
    const variants = [v('1', '1.00', [{ name: 'Title', value: 'Default Title' }])];
    expect(productJsonLd({ ...base, hasVariants: false, variants, withOffers: false })).toBeNull();
    const rated = productJsonLd({ ...base, hasVariants: false, variants, withOffers: false, aggregateRating: { '@type': 'AggregateRating', ratingValue: '5.0', reviewCount: '3' } });
    expect(rated.offers).toBeUndefined();
    expect(rated.aggregateRating).toBeDefined();
  });
});

// ── listingPageGraph / jsonLdScriptContent ────────────────────────────────────

describe('listingPageGraph', () => {
  const S = 'https://www.layerweaver.com';
  const url = `${S}/shop/collections/christmas/`;
  const crumbs = [{ name: 'Home', url: `${S}/` }, { name: 'Shop', url: `${S}/shop/` }, { name: 'Christmas', url }];
  const productUrls = [`${S}/shop/products/a/`, `${S}/shop/products/b/`];
  const byType = (g, t) => g['@graph'].find(n => n['@type'] === t);

  it('builds a CollectionPage that is part of the homepage WebSite node', () => {
    const page = byType(listingPageGraph({ siteUrl: S, url, name: 'Christmas', description: 'Gifts', crumbs, productUrls }), 'CollectionPage');
    expect(page).toMatchObject({ '@id': `${url}#webpage`, url, name: 'Christmas', description: 'Gifts',
      isPartOf: { '@id': `${S}/#website` }, breadcrumb: { '@id': `${url}#breadcrumb` }, mainEntity: { '@id': `${url}#products` } });
  });

  it('numbers the breadcrumb from 1, Home first', () => {
    const bc = byType(listingPageGraph({ siteUrl: S, url, name: 'Christmas', crumbs, productUrls }), 'BreadcrumbList');
    expect(bc.itemListElement).toEqual([
      { '@type': 'ListItem', position: 1, name: 'Home', item: `${S}/` },
      { '@type': 'ListItem', position: 2, name: 'Shop', item: `${S}/shop/` },
      { '@type': 'ListItem', position: 3, name: 'Christmas', item: url },
    ]);
  });

  it('lists the product URLs in grid order', () => {
    const list = byType(listingPageGraph({ siteUrl: S, url, name: 'Christmas', crumbs, productUrls }), 'ItemList');
    expect(list.numberOfItems).toBe(2);
    expect(list.itemListElement.map(i => [i.position, i.url])).toEqual([[1, productUrls[0]], [2, productUrls[1]]]);
  });

  it('leaves out the ItemList and description when there are none', () => {
    const g = listingPageGraph({ siteUrl: S, url, name: 'Empty', crumbs, productUrls: [] });
    expect(byType(g, 'ItemList')).toBeUndefined();
    const page = byType(g, 'CollectionPage');
    expect(page.mainEntity).toBeUndefined();
    expect('description' in page).toBe(false);
  });
});

describe('jsonLdScriptContent', () => {
  it('escapes "<" so text cannot close the script block', () => {
    const out = jsonLdScriptContent({ name: 'Bad </script><b>' });
    expect(out).not.toContain('<');
    expect(JSON.parse(out).name).toBe('Bad </script><b>');
  });
});

describe('redirectPageHtml', () => {
  it('sends people and crawlers to the new address and keeps the old page out of search', () => {
    const url = 'https://www.layerweaver.com/shop/products/glowing-halloween-pumpkin-lantern/';
    const html = redirectPageHtml(url);
    expect(html).toContain(`<link rel="canonical" href="${url}">`);
    expect(html).toContain(`<meta http-equiv="refresh" content="0; url=${url}">`);
    expect(html).toContain('<meta name="robots" content="noindex">');
    expect(html).toContain(`location.replace("${url}")`);
  });
  it('escapes the address', () => {
    const html = redirectPageHtml('https://x.test/a"b</script>');
    expect(html).not.toContain('a"b');
    expect(html).not.toContain('</script>"');
  });
});


describe('homepage best sellers and price page', () => {
  const p = (handle, max) => ({ handle, priceRange: { maxVariantPrice: { amount: String(max) } } });
  const { rankProducts, isUnderPrice } = require('../scripts/build-shop-utils');

  it('orders eligible products by sales, unranked ones last', () => {
    const out = rankProducts(['c', 'x', 'a'], [p('a'), p('b'), p('c'), p('x')], q => q.handle !== 'x');
    expect(out.map(q => q.handle)).toEqual(['c', 'a', 'b']);
  });

  it('under ₹500 means every variant is below it', () => {
    expect(isUnderPrice(p('a', '499.0'), 500)).toBe(true);
    expect(isUnderPrice(p('b', '500.0'), 500)).toBe(false);
    expect(isUnderPrice(p('c', '799.0'), 500)).toBe(false);
  });
});
