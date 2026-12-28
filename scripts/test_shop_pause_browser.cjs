/* Real-browser check of the shop pause (assets/shop-pause.js), in both positions of the switch.
 * Run: node scripts/test_shop_pause_browser.cjs
 * Requires Playwright and Chromium (CHROMIUM_PATH can override the executable).
 * Every page is served locally. Google's scan is answered by a stub and Payhip is never contacted.
 */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const {chromium} = require('playwright');

const root = path.resolve(__dirname, '..');
const basePath = '/-zero-cashflow/';
const mime = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.png': 'image/png'};
const switchFile = fs.readFileSync(path.join(root, 'assets/shop-pause.js'), 'utf8');
const switchLine = /^const SHOP_PAUSED = (?:true|false);$/m;
assert.match(switchFile, switchLine);
const variants = {
  on: switchFile.replace(switchLine, 'const SHOP_PAUSED = true;'),
  off: switchFile.replace(switchLine, 'const SHOP_PAUSED = false;'),
  absent: ''
};
const pages = [];
(function collect(folder) {
  for (const entry of fs.readdirSync(path.join(root, folder), {withFileTypes: true})) {
    const name = path.posix.join(folder, entry.name);
    if (entry.isDirectory() && !['.git', 'node_modules'].includes(entry.name)) collect(name);
    else if (entry.name.endsWith('.html')) pages.push(name);
  }
})('');
const staticLinks = page => (fs.readFileSync(path.join(root, page), 'utf8').match(/<a\b[^>]*href="https:\/\/(?:www\.)?payhip\.com\/(?:b\/|buy)/g) || []).length;
const notices = {
  en: 'is temporarily not for sale.', nl: 'Dit product is tijdelijk niet te koop.',
  fr: 'Ce produit n’est pas en vente pour le moment.', es: 'Este producto no está a la venta temporalmente.'
};
const names = {'4YRqo': 'QuickCards Studio', 'kh8iA': 'Chaos Button Premium', 'xCQTj': 'The Website Fix Playbook', 'AhQ4D': 'This website review'};
const freeVersion = (page, product) => ({
  '4YRqo': 'quickcards-birthday.html',
  'kh8iA': page === 'chaos-button.html' ? 'chaos-button.html#modeTitle' : 'chaos-button.html',
  'xCQTj': page === 'website-fix-checklist.html' ? 'website-auditor.html' : 'website-fix-checklist.html',
  'Q6StN': {'product-nl.html': 'quote-follow-up-nl.html', 'product-fr.html': 'quote-follow-up-fr.html', 'product-es.html': 'quote-follow-up-es.html'}[page] || 'free-follow-up.html',
  'AhQ4D': 'website-auditor.html',
  'Bo4CA': 'tools/roi-calculator.html#calculator'
}[product] || null);

const results = [];
let browser, server, origin;
async function check(name, {state = 'on', width = 390, ...options}, run) {
  const context = await browser.newContext({viewport: {width, height: 850}, isMobile: width < 720, hasTouch: width < 720, ...options});
  context.setDefaultTimeout(5000);
  const errors = [], external = [], configRequests = [];
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.hostname === 'fonts.googleapis.com') return route.fulfill({contentType: 'text/css', body: '/* offline fonts */'});
    if (url.hostname === 'www.googleapis.com') {
      const category = {score: 0.9, auditRefs: []};
      return route.fulfill({contentType: 'application/json', headers: {'access-control-allow-origin': '*'}, body: JSON.stringify({lighthouseResult: {categories: {performance: category, accessibility: category, 'best-practices': category, seo: category}, audits: {}}})});
    }
    if (url.origin !== origin) { external.push(url.href); return route.abort(); }
    if (url.pathname.endsWith('/data/checkout-links.json')) configRequests.push(url.href);
    if (url.pathname === basePath + 'assets/shop-pause.js') return route.fulfill({contentType: 'text/javascript; charset=utf-8', body: variants[state]});
    return route.continue();
  });
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  try {
    await run(page, configRequests);
    assert.deepEqual(errors, [], 'no browser errors');
    assert.deepEqual(external, [], 'no request to Payhip or another third party');
    results.push(true);
    console.log(`PASS ${name}`);
  } catch (error) {
    results.push(false);
    console.error(`FAIL ${name}: ${error.message}`);
  } finally { await context.close(); }
}
const open = (page, target) => page.goto(origin + basePath + target, {waitUntil: 'networkidle'});
const productLinks = page => page.locator('a[href]').evaluateAll(links => links.map(link => new URL(link.href)).filter(url =>
  /(^|\.)payhip\.com$/.test(url.hostname) && /^\/(b\/|buy)/.test(url.pathname)).map(url => url.href));
const overflow = page => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const documentText = page => page.evaluate(() => document.documentElement.outerHTML);

(async () => {
  server = http.createServer((request, response) => {
    let file;
    try {
      const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
      if (!pathname.startsWith(basePath)) { response.writeHead(404); response.end(); return; }
      file = path.resolve(root, pathname.slice(basePath.length));
    } catch { response.writeHead(400); response.end(); return; }
    if (!file.startsWith(root + path.sep) || file.includes(path.sep + '.git' + path.sep)) { response.writeHead(403); response.end(); return; }
    fs.readFile(file, (error, bytes) => {
      response.writeHead(error ? 404 : 200, {'Content-Type': mime[path.extname(file)] || 'application/octet-stream'});
      response.end(error ? 'Not found' : bytes);
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
  const executablePath = process.env.CHROMIUM_PATH || (fs.existsSync('/usr/lib/chromium/chromium') ? '/usr/bin/chromium' : undefined);
  browser = await chromium.launch({executablePath, headless: true, args: ['--no-sandbox']});

  let before = 0, after = 0;
  // While the shop is open, a new page may wait with the switch file: check_shop_pause.py
  // demands it as soon as the pause goes on. While the shop is paused, no page is skipped.
  const paused = /^const SHOP_PAUSED = true;$/m.test(switchFile);
  const waiting = paused ? [] : pages.filter(page => staticLinks(page) && !fs.readFileSync(path.join(root, page), 'utf8').includes('assets/shop-pause.js'));
  if (waiting.length) console.log(`Shop open; not yet prepared for a pause: ${waiting.join(', ')}`);
  const tested = pages.filter(page => !waiting.includes(page));
  const shop = tested.filter(staticLinks);
  assert.ok(shop.length > 0, 'the check must find pages with product links');
  for (const file of tested) {
    const expected = staticLinks(file);
    before += expected;
    for (const width of expected ? [320, 390, 1280] : [390]) {
      await check(`on: ${file} at ${width}px`, {width}, async (page, configRequests) => {
        await open(page, file);
        const left = await productLinks(page);
        after += left.length;
        assert.deepEqual(left, [], 'no product link is left in the page');
        const boxes = await page.locator('[data-shop-paused]').all();
        assert.equal(boxes.length, expected, 'one notice for each removed link');
        const language = await page.locator('html').getAttribute('lang');
        for (const box of boxes) {
          assert.equal(await box.isVisible(), true);
          const text = await box.innerText();
          const product = await box.getAttribute('data-shop-paused');
          const message = language === 'en' ? `${names[product] || 'This product'} ${notices.en}` : notices[language];
          assert.ok(text.startsWith(message), `notice in the language of the page: ${text}`);
          assert.doesNotMatch(text, /€|\d|soon|back|binnenkort|bientôt|pronto/i, 'no price and no promised date');
          const target = freeVersion(file, product);
          const links = await box.locator('a').all();
          assert.equal(links.length, target ? 1 : 0, 'a free link only when there is a free version');
          if (!target) continue;
          const url = new URL(await links[0].getAttribute('href'), page.url());
          assert.equal(url.origin, origin);
          assert.equal(url.pathname.slice(basePath.length) + url.hash, target);
          assert.ok(fs.existsSync(path.join(root, target.split('#')[0])), 'the free page exists');
          await links[0].click({trial: true});
        }
        if (expected) {
          assert.equal(await page.locator('[data-pending-checkout]').count(), 0, 'no second message about the checkout');
          assert.deepEqual(configRequests, [], 'nothing is loaded for a checkout that is not offered');
        }
      });
    }
  }

  for (const file of shop) for (const width of [390, 1280]) {
    const seen = {};
    for (const state of ['absent', 'off', 'on']) await check(`${state}: ${file} compared at ${width}px`, {state, width}, async page => {
      // The free game starts with a random question; give every visit the same one.
      await page.addInitScript(() => { Math.random = () => 0.5; });
      await open(page, file);
      seen[state] = {html: await documentText(page), links: await productLinks(page), overflow: await overflow(page)};
    });
    await check(`off equals no switch file: ${file} at ${width}px`, {}, async () => {
      assert.equal(seen.off.html, seen.absent.html);
      assert.equal(seen.off.links.length, staticLinks(file), 'every product link is back');
      assert.ok(seen.on.overflow <= seen.absent.overflow, 'the notices do not make the page wider');
    });
  }

  for (const width of [390, 1280]) {
    const paused = (page, product) => page.locator(`[data-shop-paused="${product}"] a`).first();
    await check(`free route for the game at ${width}px`, {width}, async page => {
      await open(page, 'start.html');
      await paused(page, 'kh8iA').click();
      await page.waitForURL('**/chaos-button.html');
      await paused(page, 'kh8iA').click();
      const button = page.locator('#next');
      assert.equal(await button.isVisible(), true);
      const question = await page.locator('#question').innerText();
      await button.click();
      assert.notEqual(await page.locator('#question').innerText(), question, 'the free game gives a next question');
    });
    await check(`free route for the website check at ${width}px`, {width}, async page => {
      await open(page, 'index.html');
      await paused(page, 'xCQTj').click();
      await page.waitForURL('**/website-fix-checklist.html');
      await page.waitForLoadState('networkidle');
      await paused(page, 'xCQTj').click();
      await page.waitForURL('**/website-auditor.html');
      await page.locator('#site-url').fill('https://example.com');
      await page.locator('#run').click();
      await page.locator('#result').waitFor({state: 'visible'});
      assert.equal(await page.locator('#scores strong').first().innerText(), '90');
    });
    await check(`free route for the cards at ${width}px`, {width, permissions: ['clipboard-read', 'clipboard-write']}, async page => {
      await open(page, 'quickcards.html');
      await paused(page, '4YRqo').click();
      await page.waitForURL('**/quickcards-birthday.html');
      const button = page.locator('button[data-copy]').first(), message = await button.getAttribute('data-copy');
      await button.click();
      await page.waitForFunction(() => document.querySelector('button[data-copy]').textContent === 'Copied');
      assert.equal(await page.evaluate(() => navigator.clipboard.readText()), message);
    });
  }
  await check('campaign labels follow the existing rules on the free link', {}, async page => {
    const labels = 'utm_source=facebook&utm_medium=organic_social&utm_campaign=quickcards_free';
    await open(page, 'quickcards.html?' + labels + '&email=private%40example.test');
    assert.equal(new URL(await page.locator('[data-shop-paused] a').getAttribute('href')).search.slice(1), labels);
  });

  console.log(`Product links: ${before} in the files, ${after} left in the browser with the shop pause on (${tested.length} pages).`);
  console.log(`Shop pause browser checks: ${results.filter(Boolean).length}/${results.length} passed.`);
  if (results.includes(false) || after) process.exitCode = 1;
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => {
  if (browser) await browser.close();
  if (server) await new Promise(resolve => server.close(resolve));
});
