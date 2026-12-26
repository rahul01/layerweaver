import { test, expect } from '@playwright/test';
import { readFileSync, existsSync } from 'node:fs';

const cards = page => page.locator('#bestsellers .shop-product-card');

test('the homepage shows priced best sellers: 8 on desktop, 6 on phones', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');
  await expect(cards(page)).toHaveCount(8);
  await expect(page.locator('#bestsellers .product-price')).toHaveCount(8);
  await page.setViewportSize({ width: 375, height: 812 });
  await expect(cards(page).filter({ visible: true })).toHaveCount(6);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});

test('the homepage has one cart button, in the header row', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');
  const cart = page.locator('#cart-icon-btn');
  await expect(cart).toHaveCount(1);
  const [c, link] = [await cart.boundingBox(), await page.locator('.nav-links a').last().boundingBox()];
  expect(Math.abs((c.y + c.height / 2) - (link.y + link.height / 2))).toBeLessThan(10);
  await cart.click();
  await expect(page.locator('#cart-drawer')).toHaveClass(/open/);
});

test('every card and category tile links to a built page', async () => {
  const html = readFileSync('index.html', 'utf8');
  const hrefs = [...html.matchAll(/href="(shop\/(?:products|collections)\/[^"#?]+\/)/g)].map(m => m[1]);
  expect(hrefs.length).toBeGreaterThan(8);
  expect(hrefs.filter(h => !existsSync(`${h}index.html`))).toEqual([]);
  expect(html).toContain('shop/collections/gifts-under-500/');
});
