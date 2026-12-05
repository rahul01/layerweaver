import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

// SEO plan PR 13: the homepage says what LayerWeaver is (H1 + answer block), and the FAQ's
// structured data matches what the page shows, question for question.
const read = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const text = html => html.replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const index = read('index.html');

describe('homepage H1 and answer block', () => {
  it('has one H1, the brand and category line in the hero (the season is not the H1)', () => {
    const h1s = index.match(/<h1[\s>][\s\S]*?<\/h1>/g);
    expect(h1s).toHaveLength(1);
    const header = index.split('<!-- HERO-HEADER-START -->')[1].split('<!-- HERO-HEADER-END -->')[0];
    expect(header).toContain(h1s[0]);
    expect(text(h1s[0])).toMatch(/^LayerWeaver .*3D printed gifts.*Pune$/);
    expect(text(h1s[0])).not.toMatch(/christmas|diwali|halloween|rakhi/i);
  });

  const block = index.match(/<section id="what-we-do"[\s\S]*?<\/section>/)?.[0] || '';
  const words = text(block);

  it('sits right after the hero', () => {
    expect(block).not.toBe('');
    expect(index.indexOf('id="what-we-do"')).toBeGreaterThan(index.indexOf('<!-- HERO-HEADER-END -->'));
    expect(index.indexOf('id="what-we-do"')).toBeLessThan(index.indexOf('id="testimonials"'));
  });

  it('answers what, where, how to order and returns in about 100 words', () => {
    const n = words.split(' ').length;
    expect(n).toBeGreaterThan(80);
    expect(n).toBeLessThan(140);
    for (const t of ['Pune, India', 'Sidequest Ventures', 'printed when you order it', 'WhatsApp', 'within 7 days', 'replacement or a full refund'])
      expect(words).toContain(t);
    expect(words).not.toContain('\u2014');
    expect(words).not.toContain('\u2013');
  });

  it('uses the same shipping and delivery facts as the shipping policy, FAQ and hero', () => {
    expect(words).toContain('free from ₹299 and a flat ₹49');
    expect(read('shipping-policy/index.html')).toContain('Free shipping on orders of ₹299 or more. For orders below ₹299, shipping is a flat ₹49');
    expect(words).toContain('leave the studio within 2 days');
    expect(read('faq/index.html')).toContain('most orders leave our studio within 2 days');
    expect(words).toContain('3 to 8 days anywhere in India');
    expect(read('scripts/build-shop.js')).toContain("HERO_DELIVERY_LINE = 'Printed to order in Pune. Arrives in 3 to 8 days anywhere in India.'");
  });
});

describe('FAQ structured data', () => {
  const faq = read('faq/index.html');
  const visible = [...faq.matchAll(/<summary>\s*([\s\S]*?)\s*<i[^>]*><\/i>\s*<\/summary>\s*<p class="faq-answer">([\s\S]*?)<\/p>/g)]
    .map(([, q, a]) => ({ q: text(q), a: text(a) }));
  const ld = JSON.parse(faq.match(/<script type="application\/ld\+json">(\{"@context":"https:\/\/schema.org","@type":"FAQPage"[\s\S]*?)<\/script>/)[1])
    .mainEntity.map(e => ({ q: e.name, a: e.acceptedAnswer.text }));

  it('lists every visible question, in the same order, with the same answer', () => {
    expect(visible.length).toBeGreaterThan(7);
    expect(ld).toEqual(visible);
  });

  it('has the articulated-toy and layer-line answers', () => {
    expect(faq).toContain('id="moving"');
    expect(faq).toContain('id="layer-lines"');
  });

  // PR 13 part 2: Rahul's answers (Dec 5, 2026). Aquarium pieces are freshwater only with no
  // coating; personalised and custom orders mostly ship within a week. No food-contact claim.
  const answer = id => visible[[...faq.matchAll(/<details class="faq-item" id="([^"]+)"/g)].map(m => m[1]).indexOf(id)].a;

  it('says aquarium pieces are for freshwater tanks only, uncoated', () => {
    expect(answer('aquarium')).toMatch(/freshwater/);
    expect(answer('aquarium')).toMatch(/no paint or coating/);
    expect(answer('aquarium')).toMatch(/saltwater/);
  });

  it('gives the same dispatch time for personalised and custom orders in the FAQ and shipping policy', () => {
    expect(answer('delivery')).toContain('Personalised and custom pieces take longer: most ship within a week.');
    expect(answer('custom')).toContain('Most custom prints ship within a week of you accepting the quote.');
    const policy = text(read('shipping-policy/index.html'));
    expect(policy).toContain('Personalised and custom pieces take longer: most ship within a week.');
    expect(policy).not.toContain('can take a little longer');
  });

  it('makes no food-contact claim', () => {
    expect(text(faq)).not.toMatch(/food[- ](safe|contact|grade)/i);
  });
});
