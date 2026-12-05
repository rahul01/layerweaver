import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { sourceFiles, usedIcons, svgToMask, buildIconsCss, faDirectory } from '../scripts/build-icons.js';
import { heroSlideImageLoading } from '../scripts/build-shop-utils.js';

const ROOT = path.join(__dirname, '..');
const iconsCss = fs.readFileSync(path.join(ROOT, 'icons.css'), 'utf8');
const texts = sourceFiles(ROOT).map(f => fs.readFileSync(path.join(ROOT, f), 'utf8'));

describe('icons.css', () => {
  it('is up to date with the icons the site uses (run node scripts/build-icons.js)', () => {
    const faDir = faDirectory();
    const version = JSON.parse(fs.readFileSync(path.join(faDir, 'package.json'), 'utf8')).version;
    expect(buildIconsCss(usedIcons(texts), faDir, version).css).toBe(iconsCss);
  });

  it('has a rule for every Font Awesome icon in the pages, scripts and build templates', () => {
    const faDir = faDirectory();
    const { names, regular } = usedIcons(texts);
    for (const name of names) {
      const exists = ['solid', 'regular', 'brands'].some(s => fs.existsSync(path.join(faDir, 'svgs', s, `${name}.svg`)));
      if (!exists) continue; // not an icon (e.g. a fa-<uuid> token in data)
      expect(iconsCss, `.fa-${name}`).toContain(`.fa-${name}{`);
    }
    // Outline variants the JS toggles to (wishlist heart, account icon).
    for (const name of ['heart', 'user']) {
      expect(regular.has(name)).toBe(true);
      expect(iconsCss).toContain(`.fa-regular.fa-${name}{`);
    }
  });

  it('no page still loads Font Awesome or Google Fonts from a CDN', () => {
    const pages = ['index.html', 'faq/index.html', 'connect/index.html', '404.html', 'shop/collage/index.html'];
    for (const p of pages) {
      const html = fs.readFileSync(path.join(ROOT, p), 'utf8');
      expect(html, p).not.toMatch(/font-awesome|fonts\.googleapis|fonts\.gstatic/);
      expect(html, p).toMatch(/<link rel="stylesheet" href="[./]*icons\.css">/);
    }
    const tpl = fs.readFileSync(path.join(ROOT, 'scripts/build-shop.js'), 'utf8');
    expect(tpl).not.toMatch(/font-awesome/);
    // Only the internal (noindex) review-links page still uses Google Fonts.
    expect(tpl.match(/fonts\.googleapis/g)).toHaveLength(1);
  });
});

describe('svgToMask', () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 448 512"><!--! comment --><path d="M0 0h448v512H0z"/></svg>';
  const { width, dataUri } = svgToMask(svg);

  it('sizes the icon by its viewBox, 1em tall', () => {
    expect(width).toBe(0.875);
  });

  it('drops the comment and URL-encodes the characters CSS url() needs', () => {
    expect(dataUri).not.toContain('<');
    expect(dataUri).not.toContain('comment');
    expect(dataUri).not.toContain('"');
    expect(dataUri.startsWith('data:image/svg+xml,%3Csvg')).toBe(true);
  });
});

describe('usedIcons', () => {
  it('collects icon names from markup and JS, skipping styles and modifiers', () => {
    const { names, regular } = usedIcons([
      '<i class="fa-solid fa-spinner fa-spin"></i>',
      "icon.className = active ? 'fa-solid fa-heart' : 'fa-regular fa-heart';",
      "{ icon: 'fa-truck-fast' }",
    ]);
    expect([...names].sort()).toEqual(['heart', 'spinner', 'truck-fast']);
    expect([...regular]).toEqual(['heart']);
  });
});

describe('heroSlideImageLoading', () => {
  it('gives fetchpriority="high" to the first image of the first slide only', () => {
    expect(heroSlideImageLoading(0, 0)).toBe('loading="eager" fetchpriority="high"');
    expect(heroSlideImageLoading(0, 1)).toBe('loading="eager"');
    expect(heroSlideImageLoading(0, 4)).toBe('loading="eager"');
    expect(heroSlideImageLoading(1, 0)).toBe('loading="lazy"');
  });
});

describe('analytics loading', () => {
  const pages = ['index.html', 'faq/index.html', 'scripts/build-shop.js'];
  it('no page loads gtag.js or fbevents.js with a blocking tag; both go through the deferred loader', () => {
    for (const p of pages) {
      const html = fs.readFileSync(path.join(ROOT, p), 'utf8');
      expect(html, p).not.toMatch(/<script async src="https:\/\/www\.googletagmanager\.com/);
      expect(html, p).not.toMatch(/t\.src=v/);
      expect(html, p).toContain("requestIdleCallback(loadTags, { timeout: 2000 })");
      // Events still queue before the scripts arrive.
      expect(html, p).toContain('function gtag(){dataLayer.push(arguments);}');
      expect(html, p).toContain("fbq('track', 'PageView');");
    }
  });
});
