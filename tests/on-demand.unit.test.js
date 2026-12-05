import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

// SEO plan PR 10: the custom printing page is quote-only and states only facts Rahul confirmed
// (Dec 5, 2026): finishes matte, silk, glow-in-the-dark and flexible; most custom prints ship
// within a week of the quote being accepted; size limits decided per job (none listed).
const read = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const text = html => html.replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const page = read('services/on-demand/index.html');
const body = text(page.split('<body>')[1]);
const ld = JSON.parse(page.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
const node = type => ld['@graph'].find(n => n['@type'] === type);

describe('custom printing page copy', () => {
  it('has a title, H1 and description about custom 3D printing, within the length rules', () => {
    const title = page.match(/<title>([^<]*)<\/title>/)[1];
    const desc = page.match(/<meta name="description" content="([^"]*)"/)[1];
    expect(title).toBe('Custom 3D Printing in Pune | LayerWeaver');
    expect(title.length).toBeLessThanOrEqual(60);
    expect(desc.length).toBeGreaterThanOrEqual(70);
    expect(desc.length).toBeLessThanOrEqual(155);
    expect(page).toContain(`<meta property="og:description" content="${desc}">`);
    expect(text(page.match(/<h1>[\s\S]*?<\/h1>/)[0])).toBe('Custom 3D Printing');
  });

  it('states the confirmed finishes and turnaround', () => {
    expect(body).toContain('matte, silk (shiny), glow-in-the-dark and flexible');
    expect(body).toContain('Most custom prints ship within a week of you accepting the quote');
    expect(body).toMatch(/no fixed prices/);
  });

  it('drops the unconfirmed claims and keeps to customer words', () => {
    for (const bad of [/fast turnaround/i, /any material/i, /any quantity/i, /\bbulk\b/i, /\bPLA\b/, /plastic/i, /₹\s?\d+\s*(per|\/)\s*(g|gram)/i])
      expect(page).not.toMatch(bad);
    expect(page).not.toMatch(/[–—]/);
  });

  it('has a How it works section with 4 steps', () => {
    expect(page.match(/class="process-step"/g)).toHaveLength(4);
  });
});

describe('custom printing page structured data', () => {
  it('describes a Service with no price', () => {
    const service = node('Service');
    expect(service.url).toBe('https://www.layerweaver.com/services/on-demand/');
    expect(service.provider['@id']).toBe('https://www.layerweaver.com/#organization');
    expect(JSON.stringify(ld)).not.toMatch(/"(offers|price|priceRange|priceSpecification)"/);
  });

  it('FAQPage matches the visible questions and answers', () => {
    const visible = [...page.matchAll(/<summary>\s*([\s\S]*?)\s*<i[^>]*><\/i>\s*<\/summary>\s*<p class="faq-answer">([\s\S]*?)<\/p>/g)]
      .map(([, q, a]) => ({ q: text(q), a: text(a) }));
    const faq = node('FAQPage').mainEntity.map(e => ({ q: e.name, a: e.acceptedAnswer.text }));
    expect(visible.length).toBe(5);
    expect(faq).toEqual(visible);
  });

  it('llms.txt describes the service with the same facts', () => {
    const line = read('llms.txt').split('\n').find(l => l.includes('/services/on-demand/'));
    expect(line).toContain('matte, silk, glow-in-the-dark and flexible');
    expect(line).toContain('within a week');
    expect(line).toContain('no fixed prices');
  });
});
