import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { openAiFeedRows, validateRows } = require('../scripts/openai-feed.js');

const edge = node => ({ node });
const product = (over = {}) => ({
  id: 'gid://shopify/Product/10', title: 'ghost balloon lamp', handle: 'ghost-balloon-lamp', productType: 'Lamps',
  description: 'A ghost lamp.', descriptionHtml: '<p>A ghost lamp.</p>', isGiftCard: false,
  images: { edges: [edge({ url: 'https://cdn.example/a.png' }), edge({ url: 'https://cdn.example/b.png' })] },
  variants: { edges: [
    edge({ id: 'gid://shopify/ProductVariant/1', title: 'Red', selectedOptions: [{ name: 'Balloon', value: 'Red' }], price: { amount: '399.0' }, availableForSale: true, image: { url: 'https://cdn.example/red.png' } }),
    edge({ id: 'gid://shopify/ProductVariant/2', title: 'Blue', selectedOptions: [{ name: 'Balloon', value: 'Blue' }], price: { amount: '549.0' }, availableForSale: false, image: null }),
  ] },
  ...over,
});

describe('openAiFeedRows', () => {
  it('writes one row per variant with the spec fields', () => {
    const rows = openAiFeedRows([product()]);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      item_id: '1', group_id: '10', listing_has_variations: true, variant_dict: { Balloon: 'Red' },
      title: 'Ghost Balloon Lamp - Red', price: '399.00 INR', availability: 'in_stock', shipping_price: '0.00 INR',
      url: 'https://www.layerweaver.com/shop/products/ghost-balloon-lamp/?variant=1', image_url: 'https://cdn.example/red.png',
      seller_name: 'LayerWeaver', brand: 'LayerWeaver', target_countries: ['IN'], store_country: 'IN', accepts_returns: true,
    });
    expect(rows[1]).toMatchObject({ availability: 'out_of_stock', price: '549.00 INR', image_url: 'https://cdn.example/a.png' });
    expect(rows[1].additional_image_urls).toEqual(['https://cdn.example/b.png']);
    expect(validateRows(rows)).toEqual([]);
  });
  it('a one-variant product has no variant fields and a plain URL', () => {
    const p = product({ variants: { edges: [edge({ id: 'gid://shopify/ProductVariant/5', title: 'Default Title', selectedOptions: [{ name: 'Title', value: 'Default Title' }], price: { amount: '199.0' }, availableForSale: true, image: null })] } });
    const [r] = openAiFeedRows([p]);
    expect(r.group_id).toBeUndefined();
    expect(r.listing_has_variations).toBeUndefined();
    expect(r.url).toBe('https://www.layerweaver.com/shop/products/ghost-balloon-lamp/');
    expect(r.shipping_price).toBe('49.00 INR');
  });
  it('leaves out gift cards, excluded handles and products without images', () => {
    const rows = openAiFeedRows([product({ isGiftCard: true }), product({ handle: 'chill-guy-lamp' }), product({ images: { edges: [] } })]);
    expect(rows).toEqual([]);
  });
});

describe('validateRows', () => {
  it('flags a missing seller_name, a bad price, a reused id and a group id equal to the item id', () => {
    const [a] = openAiFeedRows([product()]);
    const bad = [{ ...a, seller_name: '' }, { ...a, price: '399' }, { ...a, group_id: a.item_id }];
    const text = validateRows(bad).join('\n');
    expect(text).toMatch(/missing seller_name/);
    expect(text).toMatch(/price "399" is not/);
    expect(text).toMatch(/item_id used twice/);
    expect(text).toMatch(/group_id equals item_id/);
  });
  it('flags two variants with the same options in one group', () => {
    const [a] = openAiFeedRows([product()]);
    expect(validateRows([a, { ...a, item_id: '99' }]).join()).toMatch(/same options/);
  });
});
