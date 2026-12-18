// IndexNow: tells Bing (and Yandex, Naver, Seznam, which share submissions)
// which pages changed, so they recrawl them now instead of on their own schedule.
// The changed pages are the sitemap entries that are new, have a new <lastmod>,
// or were removed, between two versions of sitemap.xml.
//
//   node scripts/indexnow.js --from <git ref>            dry run: lists what it would send
//   node scripts/indexnow.js --from <git ref> --send     sends them
//   node scripts/indexnow.js --all --send               every page in sitemap.xml (first submission)
//   node scripts/indexnow.js --url <url> [--url ...] --send
//   --wait-pages <sha>   first wait until GitHub Pages has published that commit
//                        (needs GITHUB_TOKEN and GITHUB_REPOSITORY, as in Actions)
//
// The key is public by design: Bing checks we own the site by reading it from
// the key file at the site root (KEY_FILE below). Only Node built-ins.

const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const HOST = 'www.layerweaver.com';
const KEY = '44570e55cf71ad16ae460263c1b351cb';
const KEY_FILE = `${KEY}.txt`;
const ENDPOINT = 'https://api.indexnow.org/indexnow';
const MAX_URLS = 10000; // IndexNow's limit per request

// <loc> -> <lastmod> ('' when the entry has none).
function parseSitemap(xml) {
  const entries = new Map();
  for (const m of String(xml || '').matchAll(/<url>([\s\S]*?)<\/url>/g)) {
    const loc = (m[1].match(/<loc>\s*([^<]+?)\s*<\/loc>/) || [])[1];
    if (!loc) continue;
    const lastmod = (m[1].match(/<lastmod>\s*([^<]+?)\s*<\/lastmod>/) || [])[1] || '';
    entries.set(loc, lastmod);
  }
  return entries;
}

// URLs that are new, have a different <lastmod>, or are gone (they now 404 or
// redirect, which search engines should hear about too). Only our own host.
function changedUrls(oldXml, newXml) {
  const before = parseSitemap(oldXml);
  const after = parseSitemap(newXml);
  const changed = [];
  for (const [loc, lastmod] of after) if (before.get(loc) !== lastmod) changed.push(loc);
  for (const loc of before.keys()) if (!after.has(loc)) changed.push(loc);
  // new URL() percent-encodes non-ASCII paths (an old emoji handle), which IndexNow needs.
  return changed.flatMap(u => { try { const url = new URL(u); return url.hostname === HOST ? [url.href] : []; } catch { return []; } });
}

function payload(urls) {
  return { host: HOST, key: KEY, keyLocation: `https://${HOST}/${KEY_FILE}`, urlList: urls.slice(0, MAX_URLS) };
}

// What IndexNow's status codes mean, for the log.
function describeStatus(status) {
  if (status === 200) return 'accepted';
  if (status === 202) return 'accepted (key check pending)';
  if (status === 400) return 'bad request';
  if (status === 403) return 'key not valid - is the key file live at the site root?';
  if (status === 422) return 'URLs do not belong to the host, or the key does not match';
  if (status === 429) return 'too many requests';
  return `unexpected status ${status}`;
}

async function send(urls, fetchImpl = fetch) {
  const res = await fetchImpl(ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify(payload(urls)),
  });
  return { ok: res.status === 200 || res.status === 202, status: res.status, message: describeStatus(res.status) };
}

// Waits until the latest GitHub Pages build is `sha` and built, so search
// engines fetch the new pages, not the old ones. Returns 'built', 'errored'
// or 'timeout'.
async function waitForPages({ sha, repo, token, fetchImpl = fetch, sleep = ms => new Promise(r => setTimeout(r, ms)), tries = 24, intervalMs = 15000 }) {
  for (let i = 0; i < tries; i++) {
    const res = await fetchImpl(`https://api.github.com/repos/${repo}/pages/builds/latest`, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' },
    });
    if (res.ok) {
      const build = await res.json();
      if (build.commit === sha && build.status === 'built') return 'built';
      if (build.commit === sha && build.status === 'errored') return 'errored';
    }
    if (i < tries - 1) await sleep(intervalMs);
  }
  return 'timeout';
}

function sitemapAt(ref) {
  try { return execFileSync('git', ['show', `${ref}:sitemap.xml`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); }
  catch { return ''; }
}

function parseArgs(argv) {
  const args = { urls: [], send: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--send') args.send = true;
    else if (a === '--all') args.all = true;
    else if (a === '--from') args.from = argv[++i];
    else if (a === '--url') args.urls.push(argv[++i]);
    else if (a === '--wait-pages') args.waitPages = argv[++i];
    else throw new Error(`Unknown option: ${a}`);
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const root = path.join(__dirname, '..');
  if (fs.readFileSync(path.join(root, KEY_FILE), 'utf8').trim() !== KEY) throw new Error(`${KEY_FILE} does not hold the key`);

  let urls = args.urls;
  if (args.from || args.all) {
    const current = fs.readFileSync(path.join(root, 'sitemap.xml'), 'utf8');
    urls = [...urls, ...changedUrls(args.all ? '' : sitemapAt(args.from), current)];
  }
  urls = [...new Set(urls)];
  if (!urls.length) { console.log('IndexNow: no changed pages to send.'); return; }
  console.log(`IndexNow: ${urls.length} changed page(s):`);
  for (const u of urls) console.log(`  ${u}`);
  if (!args.send) { console.log('Dry run - add --send to submit them.'); return; }

  if (args.waitPages) {
    const { GITHUB_TOKEN: token, GITHUB_REPOSITORY: repo } = process.env;
    if (!token || !repo) throw new Error('--wait-pages needs GITHUB_TOKEN and GITHUB_REPOSITORY');
    console.log('Waiting for GitHub Pages to publish', args.waitPages.slice(0, 7), '...');
    const state = await waitForPages({ sha: args.waitPages, repo, token });
    if (state !== 'built') throw new Error(`GitHub Pages build ${state} - not sending, the pages may not be live`);
  }

  const result = await send(urls);
  console.log(`IndexNow: ${result.status} ${result.message}`);
  if (!result.ok) process.exitCode = 1;
}

if (require.main === module) main().catch(e => { console.error(`IndexNow: ${e.message}`); process.exitCode = 1; });

module.exports = { HOST, KEY, KEY_FILE, ENDPOINT, parseSitemap, changedUrls, payload, describeStatus, send, waitForPages, parseArgs };
