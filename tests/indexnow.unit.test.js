import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { HOST, KEY, KEY_FILE, parseSitemap, changedUrls, payload, describeStatus, send, waitForPages, parseArgs } from '../scripts/indexnow.js';

const sitemap = entries => `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries
  .map(([loc, lastmod]) => `  <url><loc>${loc}</loc>${lastmod ? `<lastmod>${lastmod}</lastmod>` : ''}</url>`).join('\n')}\n</urlset>\n`;
const u = p => `https://www.layerweaver.com/${p}`;

describe('key file', () => {
  it('sits at the site root and holds exactly the key', () => {
    expect(readFileSync(new URL(`../${KEY_FILE}`, import.meta.url), 'utf8')).toBe(KEY);
  });

  it('is a valid IndexNow key (8-128 of a-z, A-Z, 0-9, -)', () => {
    expect(KEY).toMatch(/^[a-zA-Z0-9-]{8,128}$/);
  });
});

describe('parseSitemap', () => {
  it('maps each <loc> to its <lastmod>, or "" when there is none', () => {
    const m = parseSitemap(sitemap([[u(''), '2026-12-15'], [u('faq/'), '']]));
    expect([...m]).toEqual([[u(''), '2026-12-15'], [u('faq/'), '']]);
  });

  it('reads the real sitemap.xml', () => {
    const m = parseSitemap(readFileSync(new URL('../sitemap.xml', import.meta.url), 'utf8'));
    expect(m.size).toBeGreaterThan(10);
    expect(m.has(u(''))).toBe(true);
  });

  it('returns an empty map for empty input', () => {
    expect(parseSitemap('').size).toBe(0);
    expect(parseSitemap(undefined).size).toBe(0);
  });
});

describe('changedUrls', () => {
  const before = sitemap([[u(''), '2026-12-01'], [u('faq/'), '2026-11-30'], [u('shop/products/old/'), '2026-10-01']]);

  it('lists new pages, pages with a new lastmod, and removed pages', () => {
    const after = sitemap([[u(''), '2026-12-15'], [u('faq/'), '2026-11-30'], [u('shop/products/new/'), '2026-12-15']]);
    expect(changedUrls(before, after)).toEqual([u(''), u('shop/products/new/'), u('shop/products/old/')]);
  });

  it('lists nothing when the sitemap is unchanged', () => {
    expect(changedUrls(before, before)).toEqual([]);
  });

  it('treats every page as new when there is no earlier sitemap', () => {
    expect(changedUrls('', before)).toHaveLength(3);
  });

  it('drops URLs on other hosts (IndexNow refuses them)', () => {
    const after = sitemap([[u(''), '2026-12-01'], [u('faq/'), '2026-11-30'], [u('shop/products/old/'), '2026-10-01'], ['https://shop.layerweaver.com/x', '2026-12-15']]);
    expect(changedUrls(before, after)).toEqual([]);
  });

  it('percent-encodes non-ASCII paths', () => {
    const after = sitemap([[u('shop/products/lantern-🎃/'), '2026-12-15']]);
    expect(changedUrls('', after)).toEqual([u('shop/products/lantern-%F0%9F%8E%83/')]);
  });
});

describe('payload', () => {
  it('names the host, the key and where the key file lives', () => {
    expect(payload([u('')])).toEqual({ host: HOST, key: KEY, keyLocation: `https://www.layerweaver.com/${KEY}.txt`, urlList: [u('')] });
  });

  it('caps the list at 10,000 URLs', () => {
    expect(payload(Array.from({ length: 10005 }, (_, i) => u(`p${i}/`))).urlList).toHaveLength(10000);
  });
});

describe('send', () => {
  it('POSTs the payload as JSON and treats 200 and 202 as accepted', async () => {
    let call;
    const fake = async (url, opts) => { call = { url, opts }; return { status: 202 }; };
    const r = await send([u('')], fake);
    expect(call.url).toBe('https://api.indexnow.org/indexnow');
    expect(call.opts.method).toBe('POST');
    expect(JSON.parse(call.opts.body).urlList).toEqual([u('')]);
    expect(r.ok).toBe(true);
    expect((await send([u('')], async () => ({ status: 200 }))).ok).toBe(true);
  });

  it('reports a refused key as not ok', async () => {
    const r = await send([u('')], async () => ({ status: 403 }));
    expect(r.ok).toBe(false);
    expect(r.message).toBe(describeStatus(403));
  });
});

describe('waitForPages', () => {
  const builds = list => { let i = 0; return async () => ({ ok: true, json: async () => list[Math.min(i++, list.length - 1)] }); };
  const opts = { repo: 'o/r', token: 't', sleep: async () => {}, tries: 5 };

  it('waits until the latest build is this commit and built', async () => {
    const f = builds([{ commit: 'old', status: 'built' }, { commit: 'abc', status: 'building' }, { commit: 'abc', status: 'built' }]);
    expect(await waitForPages({ ...opts, sha: 'abc', fetchImpl: f })).toBe('built');
  });

  it('stops on an errored build of this commit', async () => {
    expect(await waitForPages({ ...opts, sha: 'abc', fetchImpl: builds([{ commit: 'abc', status: 'errored' }]) })).toBe('errored');
  });

  it('gives up after the tries run out', async () => {
    expect(await waitForPages({ ...opts, sha: 'abc', fetchImpl: builds([{ commit: 'old', status: 'built' }]) })).toBe('timeout');
  });
});

describe('parseArgs', () => {
  it('reads --from, --url, --send and --wait-pages', () => {
    expect(parseArgs(['--from', 'HEAD^', '--url', u(''), '--send', '--wait-pages', 'abc']))
      .toEqual({ from: 'HEAD^', urls: [u('')], send: true, waitPages: 'abc' });
  });

  it('reads --all', () => {
    expect(parseArgs(['--all']).all).toBe(true);
  });

  it('is a dry run unless --send is given', () => {
    expect(parseArgs(['--from', 'HEAD^']).send).toBe(false);
  });

  it('refuses unknown options', () => {
    expect(() => parseArgs(['--sned'])).toThrow(/Unknown option/);
  });
});
