import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

// No workshops are running. The site doesn't link to /workshop/ or the /enroll pages, and the
// workshop pages that stay live for old links and flyers are kept out of search.
const root = new URL('..', import.meta.url);
const read = f => readFileSync(new URL(f, root), 'utf8');
const tracked = execFileSync('git', ['ls-files', '-z', '*.html'], { cwd: root }).toString().split('\0').filter(Boolean);

// Generated pages (shop/, team/) are checked through the build script below.
const WORKSHOP_PAGES = ['workshop/index.html', 'enroll/index.html', 'enroll-adult/index.html'];
const FLYERS = tracked.filter(f => f.startsWith('workshops/'));
const SKIP = /^(shop|team|\.ai)\//;
const LINK = /href="[^"]*(?:\/|^|")(?:workshop\/|enroll(?:-adult)?\/)/;

describe('workshop links', () => {
  const pages = tracked.filter(f => !SKIP.test(f) && !WORKSHOP_PAGES.includes(f) && !FLYERS.includes(f));
  it('covers the main pages', () => expect(pages).toEqual(expect.arrayContaining(['index.html', 'faq/index.html', '404.html'])));
  for (const f of pages) it(`${f} links to no workshop page`, () => expect(read(f)).not.toMatch(LINK));

  it('the shop build writes no workshop link (footer, trust strip)', () => {
    expect(read('scripts/build-shop.js')).not.toMatch(/workshop\/`|workshop\/"/);
  });

  it('the FAQ has no workshop question, in the page or the structured data', () => {
    expect(read('faq/index.html')).not.toMatch(/workshop/i);
  });
});

describe('workshop pages stay live but out of search', () => {
  it('finds the flyers', () => expect(FLYERS.length).toBeGreaterThan(0));
  for (const f of [...WORKSHOP_PAGES, ...FLYERS]) {
    it(`${f} is noindex`, () => expect(read(f)).toContain('<meta name="robots" content="noindex">'));
  }
  for (const f of WORKSHOP_PAGES) {
    it(`${f} says nothing is scheduled and points to WhatsApp`, () => {
      const html = read(f);
      expect(html).toMatch(/No (sessions|workshops) are scheduled right now/);
      expect(html).toContain('https://wa.me/917558783018');
      expect(html).not.toContain('docs.google.com/forms');
      expect(html).not.toMatch(/<a [^>]*href="[^"]*enroll/);
      expect(html).not.toContain('Syllabus_');
      expect(html).not.toMatch(/>Workshops<\/a>/);
    });
  }
});
