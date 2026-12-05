import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

// The return policy page, the FAQ and the promise row ("7-day easy returns on
// damaged or wrong items", "Made just for you") must say the same thing (Oct 31,
// 2026). Dec 5, 2026: returns cover damaged or wrong items only, personalised
// included; no change-of-mind returns on any item; we pay the return courier.
const html = readFileSync(new URL('../return-and-exchange-policy/index.html', import.meta.url), 'utf8');
const text = html.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ');

describe('return policy', () => {
  it('7-day easy return window for damaged or wrong items, photos within 7 days of delivery', () => {
    expect(text).toContain('7-day easy return and exchange window for items that arrive damaged or wrong, personalised ones included.');
    expect(text).toContain('Claims can be raised within 7 days of delivery with clear photos');
    expect(text).toContain('Please send photos within 7 days of delivery.');
  });
  it('damaged or wrong items, personalised included, get a replacement or full refund', () => {
    expect(text).toContain('For damaged or wrong items, including personalised ones, we will either send a replacement or issue a full refund (your choice).');
    expect(text).toContain('This includes personalised items.');
    expect(text).toContain('We offer exchanges if the wrong colour was sent or if the item arrived damaged, including personalised items.');
  });
  it('no item is returnable or exchangeable for a change of mind, personalised ones included', () => {
    expect(text).toContain("Items you've changed your mind about. This includes personalised or custom-made products");
    expect(text).toContain("Items can't be exchanged if you change your mind, personalised or not.");
    expect(text).not.toContain('We offer exchanges for non-personalised items');
  });
  it("the general line is 'If something isn't right', and the old 'unhappy for any reason' wording is gone", () => {
    expect(text).toContain("If something isn't right, just reach out and we'll try to figure it out.");
    expect(text).not.toMatch(/unhappy with your purchase/i);
    expect(text).not.toContain('for any reason');
  });
  it('prepaid refunds go back to the payment method used, and the old wording is gone', () => {
    expect(text).toContain('For prepaid orders, the refund goes back to the payment method you used (card, UPI or bank account).');
    expect(text).not.toContain('credited back to your bank account or UPI');
  });
  it('keeps the rules that were already there', () => {
    for (const t of ['Items returned without prior approval.', 'Items damaged due to misuse, dropping, or mishandling after delivery.', 'Shipping charges are non-refundable unless the return is due to our error.', 'within 5–7 business days']) expect(text).toContain(t);
  });
  it('has no em dash, banned claims or far states', () => {
    expect(html).not.toMatch(/—/);
    expect(text).not.toMatch(/non-?toxic|eco-?friendly|biodegradable|sustainable|renewable|child-?safe|\bPLA\b|plastic|far states/i);
  });
  it('return shipping is on us when the item has to come back', () => {
    expect(text).toContain('If we need the item back, return shipping is free: we pay for the courier.');
  });
});

describe('FAQ returns answer', () => {
  const faq = readFileSync(new URL('../faq/index.html', import.meta.url), 'utf8');
  const visible = faq.match(/What is your return and exchange policy\?\s*<i[\s\S]*?<p class="faq-answer">([\s\S]*?)<\/p>/)[1].replace(/<[^>]*>/g, '').replace(/\s+/g, ' ');
  const ld = JSON.parse(faq.match(/<script type="application\/ld\+json">(\{"@context":"https:\/\/schema.org","@type":"FAQPage"[\s\S]*?)<\/script>/)[1])
    .mainEntity.find(q => q.name === 'What is your return and exchange policy?').acceptedAnswer.text;
  it('says what the policy page says, in the visible answer and in FAQPage JSON-LD', () => {
    for (const t of [visible, ld]) {
      expect(t).toContain('7-day easy returns and exchanges for items that arrive damaged or wrong, personalised ones included.');
      expect(t).toContain('a replacement or a full refund, your choice.');
      expect(t).toContain('If we need the item back, we pay for the courier.');
      expect(t).toContain("We can't take items back if you change your mind.");
      expect(t).not.toMatch(/non-returnable|defective/i);
    }
  });
});
