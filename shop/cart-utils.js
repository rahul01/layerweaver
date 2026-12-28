export function fmt(amount, code) {
  const n = parseFloat(amount);
  return code === 'INR' ? `₹${n.toFixed(0)}` : `${code} ${n.toFixed(2)}`;
}

export function esc(s) {
  if (!s) return '';
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

export function cartQtyMap(edges) {
  if (!edges || !edges.length) return {};
  const map = {};
  edges.forEach(e => { map[e.node.merchandise.id] = e.node.quantity; });
  return map;
}

// Mirrors shop/cart.js's attributionCartAttributes(). Takes the parsed
// lw_attribution object directly (cart.js does its own localStorage read/parse)
// and the Meta pixel's cookies ({ _fbc, _fbp }, read from document.cookie).
// Keys starting with "_" are hidden from the customer by Shopify but still
// land on the order (Diwali spec item 0: which ad, and a Meta click ID so
// orders Meta can't see itself can be matched to the click later).
export function attributionCartAttributes(attribution, cookies = {}) {
  if (!attribution) return [];
  const map = {
    'Attribution Source':   attribution.source,
    'Attribution Medium':   attribution.utm_medium,
    'Attribution Campaign': attribution.utm_campaign,
    'Landing Page':         attribution.landingPage,
    'Referrer':             attribution.referrer,
    'Attribution Content':  attribution.utm_content,
    'Attribution Term':     attribution.utm_term,
    '_fbclid':              attribution.fbclid,
    '_fbc':                 cookies._fbc || fbcFromClick(attribution),
    '_fbp':                 cookies._fbp,
  };
  return Object.entries(map).filter(([, v]) => v).map(([key, value]) => ({ key, value: String(value) }));
}

// Meta's click ID cookie format, fb.1.<ms timestamp>.<fbclid> - used when the
// pixel hasn't set _fbc (yet) but the visit came with an fbclid.
export function fbcFromClick(attribution) {
  if (!attribution?.fbclid) return null;
  return `fb.1.${attribution.capturedAt || Date.now()}.${attribution.fbclid}`;
}

// { _fbc, _fbp } from a document.cookie string.
export function metaCookies(cookieString) {
  const out = {};
  for (const part of String(cookieString || '').split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    if (k === '_fbc' || k === '_fbp') out[k] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

// Mirrors script.js's captureAttribution(): what lw_attribution should be
// after this page view, or null to keep what's stored.
// - An ad click (any utm_* or an fbclid) always wins - the latest click is
//   the one that brought them back (was: first visit kept for 30 days).
// - Otherwise an external referrer only counts if nothing is stored or the
//   stored visit is over 30 days old; on-site navigation never overwrites.
export const ATTRIBUTION_TTL_DAYS = 30;
export function nextAttribution(existing, { search = '', referrer = '', hostname = '', pathname = '/', now = Date.now() } = {}) {
  const params = new URLSearchParams(search);
  const utm = {};
  ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'].forEach(k => {
    const v = params.get(k);
    if (v) utm[k] = v;
  });
  const fbclid = params.get('fbclid') || '';
  const isClick = Object.keys(utm).length > 0 || !!fbclid;

  let refHost = '';
  try { refHost = referrer ? new URL(referrer).hostname.replace(/^www\./, '') : ''; } catch {}
  const isOwnDomain = !!refHost && refHost === hostname.replace(/^www\./, '');
  const fresh = existing && (now - existing.capturedAt) < ATTRIBUTION_TTL_DAYS * 86400000;

  if (!isClick) {
    if (fresh) return null;
    if ((!referrer || isOwnDomain) && existing) return null;
  }
  return {
    source: utm.utm_source || (fbclid ? 'facebook' : (isOwnDomain ? '' : (refHost || 'direct'))),
    ...utm,
    ...(fbclid ? { fbclid } : {}),
    referrer: (!isOwnDomain && referrer) ? referrer : '',
    landingPage: pathname,
    capturedAt: now,
  };
}

// Mirrors shop/cart.js's AddToCart tracking: only what an add actually
// changed - new lines, or the extra quantity on a line that was already
// there. (Was: every line of an added variant, so re-adding a product
// already in the cart on its own line - e.g. personalised - fired twice.)
// before/after: cart.lines.edges arrays; addedGids: variant IDs just added.
export function addedLines(beforeEdges, afterEdges, addedGids) {
  const before = new Map((beforeEdges || []).map(e => [e.node.id, e.node.quantity]));
  const ids = new Set(addedGids);
  return (afterEdges || [])
    .map(e => e.node)
    .filter(node => ids.has(node.merchandise.id))
    .map(node => ({ node, quantity: node.quantity - (before.get(node.id) || 0) }))
    .filter(x => x.quantity > 0);
}

// Mirrors the shipping-bar math in shop/cart.js's renderShippingBar().
export function shippingProgress(total, min) {
  const isUnlocked = total >= min;
  const pct = Math.min((total / min) * 100, 100);
  const message = isUnlocked
    ? '🎉 Free shipping unlocked!'
    : `🚚 Add ₹${(min - total).toFixed(0)} more for free shipping`;
  return { isUnlocked, pct, message };
}

// Pincode zones by the first three digits: Pune 411-412, Mumbai 400-401, the rest of Maharashtra
// 400-445 except 403 (Goa); metro cities Delhi 110, Faridabad 121, Gurugram 122, Noida/Ghaziabad 201,
// Bengaluru 560, Hyderabad 500, Chennai 600, Kolkata 700; everything else is the rest of India.
const METRO_PREFIXES = new Set([110, 121, 122, 201, 560, 500, 600, 700]);
export function pincodeZone(pin) {
  const p = String(pin ?? '').trim();
  if (!/^[1-9]\d{5}$/.test(p)) return null;
  const p3 = Number(p.slice(0, 3));
  if (p3 === 411 || p3 === 412) return 'pune';
  if (p3 === 400 || p3 === 401) return 'mumbai';
  if (p3 >= 400 && p3 <= 445 && p3 !== 403) return 'maharashtra';
  if (METRO_PREFIXES.has(p3)) return 'metro';
  return 'india';
}
// Mirrors shop/cart.js's arrivesInForPincode(). Order-to-door time by zone,
// p80 of 374 delivered orders (Sep 15 - Oct 30, 2026) - the same ranges
// as the FAQ and the Shipping Policy.
// Shown all year, unlike the Diwali order-by line.
export const ARRIVES_IN = { pune: '3-5', mumbai: '3-5', maharashtra: '3-6', metro: '5-7', india: '6-8' };
// Personalised pieces leave the studio in about a week, so ARRIVES_IN (which assumes the
// normal 2 days) would be too short: they get the courier days after shipping instead,
// AFTER_SHIP in /holiday.js (passed in as afterShip; cart.js reads window.LWHoliday.AFTER_SHIP).
export function arrivesInForPincode(pin, cfg = ARRIVES_IN, holiday = null, { personalised = false, afterShip = null } = {}) {
  const zone = pincodeZone(pin);
  if (!zone) return null;
  if (holiday && holiday.active()) return holiday.arrivesAfterShip(zone); // /holiday.js, while the notice is on
  if (personalised && afterShip?.[zone]) return `Usually arrives ${afterShip[zone]} days after it leaves our studio.`;
  return `Usually arrives in ${cfg[zone]} days from your order.`;
}

// Mirrors script.js's passUtmToWhatsApp(). A WhatsApp chat carries nothing
// but its text, so the visitor's original utm_* tags (lw_attribution) go on
// our site link inside the typed message: added to a layerweaver.com link
// already in it, or the current page's link added when there isn't one.
// The dashboard's webhook reads them back from the chat. No tags stored, or
// a message that already has them: the link is left alone.
const UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'];
export function withUtmTags(href, attr, pageUrl) {
  const tags = UTM_KEYS.filter(k => attr?.[k]).map(k => [k, attr[k]]);
  if (!tags.length) return href;
  let url;
  try { url = new URL(href); } catch { return href; }
  if (!/(^|\.)wa\.me$/.test(url.hostname) && url.hostname !== 'api.whatsapp.com') return href;
  const text = url.searchParams.get('text') ?? '';
  if (/utm_[a-z]+=/i.test(text)) return href;
  const tag = link => {
    const u = new URL(link);
    for (const [k, v] of tags) u.searchParams.set(k, v);
    // Spaces as %20, not +: WhatsApp turns a + in a message into a space and cuts the link there.
    return u.toString().replace(/\+/g, '%20');
  };
  const ours = /https?:\/\/(?:www\.)?layerweaver\.com\/[^\s]*/i;
  const next = ours.test(text)
    ? text.replace(ours, m => tag(m))
    : `${text.trim() || 'Hi!'}\n${tag(pageUrl)}`;
  url.searchParams.set('text', next);
  return url.toString();
}

// Mirrored in shop/cart.js. For products printed with a name where only hearts
// can be drawn (HEARTS_ONLY_TEXT in scripts/build-shop.js): the message to show
// for any other emoji, or ''. Same list as splitHearts() in the dashboard's
// routes/lib/template-text-3mf.js, which draws the name.
export function customTextProblem(text) {
  const heart = /[\u2764\u2665\u{1F499}-\u{1F49C}\u{1F5A4}\u{1F90D}\u{1F90E}\u{1F9E1}\u{1FA75}-\u{1FA77}]/u;
  const emoji = /(?![\u00A9\u00AE\u2122])[\p{Extended_Pictographic}\p{Regional_Indicator}\u20E3]/u;
  return [...String(text)].some(c => emoji.test(c) && !heart.test(c))
    ? "We can print hearts, but not other emojis. Please remove them to continue."
    : '';
}

// Mirrors shop/cart.js's giftCardRecipientAttributes(). The gift card page's
// optional "send it to someone" fields, as the cart line properties Shopify
// reads to email a gift card to a recipient (the same ones its own themes'
// recipient form sends): no email = the card goes to the buyer, as before.
// sendOn is yyyy-mm-dd, today (IST) up to 90 days ahead; empty = send now.
// offsetMinutes is the buyer's Date#getTimezoneOffset() (-330 in India).
// Returns { attributes } or { error, field } for the field to fix.
export const GIFT_MESSAGE_MAX = 200;
export function giftCardRecipientAttributes({ email = '', name = '', message = '', sendOn = '' } = {}, now = Date.now(), offsetMinutes = -330) {
  email = String(email).trim(); name = String(name).trim(); message = String(message).trim(); sendOn = String(sendOn).trim();
  if (!email) {
    return name || message || sendOn
      ? { error: "Add their email, or clear these fields to get the card yourself.", field: 'email' }
      : { attributes: [] };
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: 'Check the email address.', field: 'email' };
  if (message.length > GIFT_MESSAGE_MAX) return { error: `Keep the message under ${GIFT_MESSAGE_MAX} characters.`, field: 'message' };
  if (sendOn) {
    const today = new Date(now).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    const last = new Date(new Date(`${today}T00:00:00Z`).getTime() + 90 * 86_400_000).toISOString().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(sendOn) || sendOn < today) return { error: 'Pick today or a later date.', field: 'sendOn' };
    if (sendOn > last) return { error: 'Pick a date in the next 90 days.', field: 'sendOn' };
  }
  const attributes = [
    { key: '__shopify_send_gift_card_to_recipient', value: 'on' },
    { key: 'Recipient email', value: email },
  ];
  if (name) attributes.push({ key: 'Recipient name', value: name });
  if (message) attributes.push({ key: 'Message', value: message });
  if (sendOn) attributes.push({ key: 'Send on', value: sendOn });
  attributes.push({ key: '__shopify_offset', value: String(offsetMinutes) });
  return { attributes };
}

// Mirrored in shop/cart.js and shop/wishlist.js: a small copy of a Shopify CDN
// photo for 48-72px slots (cart lines, wishlist, sticky bar). The cart API and
// older wishlist entries give the full-size original (often a 1-2 MB PNG).
// Shopify resizes on its CDN from ?width= and picks AVIF/WebP itself.
export function thumbUrl(url, width = 160) {
  if (!url || !/^https:\/\/cdn\.shopify\.com\//.test(url)) return url;
  const u = new URL(url);
  u.searchParams.set('width', String(width));
  return u.toString();
}
