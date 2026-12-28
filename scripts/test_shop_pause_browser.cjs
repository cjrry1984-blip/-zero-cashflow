/* Real-browser check of both generated shop states with and without JavaScript.
 * Run: node scripts/test_shop_pause_browser.cjs
 * Requires Playwright and Chromium (CHROMIUM_PATH can override the executable).
 * Every page is served locally. Google's scan is answered by a stub and Payhip is never contacted.
 */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const {execFileSync} = require('node:child_process');
const path = require('node:path');
const {chromium} = require('playwright');

const root = path.resolve(__dirname, '..');
const basePath = '/-zero-cashflow/';
const mime = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.png': 'image/png'};
const origin = 'http://127.0.0.1';
const pages = [];
(function collect(folder) {
  for (const entry of fs.readdirSync(path.join(root, folder), {withFileTypes: true})) {
    const name = path.posix.join(folder, entry.name);
    if (entry.isDirectory() && !['.git', 'node_modules', '_shop'].includes(entry.name)) collect(name);
    else if (entry.isFile() && name.endsWith('.html')) pages.push(name);
  }
})('');

// A fixed baseline catches missing pages, swapped products and silent undercounts.
const products = {
  'index.html': ['kh8iA', '4YRqo', 'xCQTj', 'XSCjA', 'kh8iA'],
  'chaos-button.html': ['kh8iA'], 'start.html': ['kh8iA', 'xCQTj'],
  'quickcards.html': ['4YRqo'], 'website-auditor.html': ['xCQTj'],
  'website-fix-checklist.html': ['xCQTj'], 'photography-website-checklist.html': ['xCQTj'],
  'product.html': ['Q6StN'], 'product-nl.html': ['Q6StN'], 'product-fr.html': ['Q6StN'],
  'product-es.html': ['Q6StN'], 'website-review.html': ['AhQ4D'],
  'tools/roi-calculator.html': ['Bo4CA', 'Bo4CA', 'FXWte', 'TsARD', 'mqa8e', 'Ijg8S', 'Hh1UA'],
  'thank-you-card-after-moving.html': ['4YRqo'], 'party-game-for-strangers.html': ['kh8iA'],
  'slow-homepage-on-phone.html': ['xCQTj']
};
const gated = new Set(['index.html', 'start.html', 'quickcards.html', 'website-auditor.html',
  'website-fix-checklist.html', 'chaos-button.html', 'thank-you-card-after-moving.html',
  'party-game-for-strangers.html', 'slow-homepage-on-phone.html']);
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'izzopac-shop-'));
function stage(state) {
  const folder = path.join(temp, state);
  for (const name of ['assets', 'data', 'tools', '_shop', 'scripts/check_shop_pause.py', ...pages]) {
    const dest = path.join(folder, name);
    fs.mkdirSync(path.dirname(dest), {recursive: true});
    fs.cpSync(path.join(root, name), dest, {recursive: true,
      filter: file => !['.git', 'node_modules'].includes(path.basename(file)) && !fs.lstatSync(file).isSymbolicLink()});
  }
  execFileSync(process.env.PYTHON || 'python', ['scripts/check_shop_pause.py', '--set', state], {cwd: folder});
}
const notices = {
  en: 'is temporarily not for sale.', nl: 'Dit product is tijdelijk niet te koop.',
  fr: 'Ce produit n’est pas en vente pour le moment.', es: 'Este producto no está a la venta temporalmente.'
};
const names = {'4YRqo': 'QuickCards Studio', 'kh8iA': 'Chaos Button Premium', 'xCQTj': 'The Website Fix Playbook', 'AhQ4D': 'This website review'};
const freeVersion = (page, product) => ({
  '4YRqo': page === 'thank-you-card-after-moving.html' ? 'quickcards-thank-you.html' : 'quickcards-birthday.html',
  'kh8iA': page === 'chaos-button.html' ? 'chaos-button.html#modeTitle' : 'chaos-button.html',
  'xCQTj': page === 'website-fix-checklist.html' ? 'website-auditor.html' : 'website-fix-checklist.html',
  'Q6StN': {'product-nl.html': 'quote-follow-up-nl.html', 'product-fr.html': 'quote-follow-up-fr.html', 'product-es.html': 'quote-follow-up-es.html'}[page] || 'free-follow-up.html',
  'AhQ4D': 'website-auditor.html',
  'Bo4CA': 'tools/roi-calculator.html#calculator'
}[product] || null);

const results = [];
let browser;
async function check(name, {state = 'paused', width = 390, ...options}, run) {
  const context = await browser.newContext({serviceWorkers: 'block', viewport: {width, height: 850}, isMobile: width < 720, hasTouch: width < 720, ...options});
  context.setDefaultTimeout(5000);
  const errors = [], external = [], configRequests = [], scripts = [];
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (route.request().resourceType() === 'script') scripts.push(url.pathname);
    if (url.hostname === 'fonts.googleapis.com') return route.fulfill({contentType: 'text/css', body: '/* offline fonts */'});
    if (url.hostname === 'www.googleapis.com') {
      const category = {score: 0.9, auditRefs: []};
      return route.fulfill({contentType: 'application/json', headers: {'access-control-allow-origin': '*'}, body: JSON.stringify({lighthouseResult: {categories: {performance: category, accessibility: category, 'best-practices': category, seo: category}, audits: {}}})});
    }
    if (url.origin !== origin) { external.push(url.href); return route.abort(); }
    if (url.pathname.endsWith('/data/checkout-links.json')) configRequests.push(url.href);
    // Fulfil everything from the staged files, without opening a listening port.
    const folder = path.join(temp, state);
    const file = path.resolve(folder, decodeURIComponent(url.pathname.slice(basePath.length)));
    if (!url.pathname.startsWith(basePath) || !file.startsWith(folder + path.sep) || !fs.existsSync(file)) {
      errors.push('Missing local asset: ' + url.pathname);
      return route.fulfill({status: 404, body: 'Not found'});
    }
    return route.fulfill({path: file, contentType: mime[path.extname(file)] || 'application/octet-stream'});
  });
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  try {
    await run(page, configRequests);
    if (state === 'paused' || options.javaScriptEnabled === false) assert.deepEqual(configRequests, [], 'no checkout configuration requested');
    if (options.javaScriptEnabled === false) assert.deepEqual(scripts, [], 'no scripts requested');
    assert.deepEqual(errors, [], 'no browser errors');
    assert.deepEqual(external, [], 'no request to Payhip or another third party');
    results.push(true);
    console.log(`PASS ${name}`);
  } catch (error) {
    results.push(false);
    console.error(`FAIL ${name}: ${error.stack}`);
  } finally { await context.close(); }
}
async function open(page, target) {
  const response = await page.goto(origin + basePath + target, {waitUntil: 'load'});
  assert.equal(response.status(), 200, target);
}
async function inspect(page, file, state, js, widths, totals) {
  await open(page, file);
  const expected = products[file] || [];
  const paused = state === 'paused';
  if (!paused && js && gated.has(file)) {
    await page.locator('[data-product-checkout]').first().waitFor({state: 'visible'});
  }
  const links = await page.locator('a[href],area[href],form[action],button[formaction]').evaluateAll(nodes =>
    nodes.flatMap(node => {
      const url = new URL(node.href || node.formAction || node.action, document.baseURI);
      const path = decodeURIComponent(url.pathname);
      if (!/(^|\.)payhip\.com\.?$/i.test(url.hostname) || !/^\/(?:b\/|buy(?:\/|$))/i.test(path)) return [];
      const rect = node.getBoundingClientRect();
      return [{code: path.split('/')[2], visible: !!(rect.width && rect.height && getComputedStyle(node).visibility === 'visible')}];
    }));
  assert.deepEqual(links.map(l => l.code), paused ? [] : expected, file + ' product destinations');
  const visible = links.filter(l => l.visible).length;
  assert.equal(visible, paused || (!js && gated.has(file)) ? 0 : expected.length, file + ' visible');
  totals.links += links.length;
  totals.visible += visible;
  if (!expected.length) {
    assert.equal(await page.locator('[data-shop-paused]').count(), 0, file);
    return;
  }
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  if (!paused) widths.set(file, overflow);
  else assert.ok(overflow <= widths.get(file), file + ': notices must not increase horizontal overflow');
  const boxes = await page.locator('[data-shop-paused]').all();
  assert.equal(boxes.length, paused ? expected.length : 0, file + ' notice count');
  if (!paused) return;
  assert.equal(await page.locator('[data-pending-checkout], [data-product-checkout], [data-follow-up-checkout]').count(), 0, file);
  const language = await page.locator('html').getAttribute('lang');
  for (const [i, box] of boxes.entries()) {
    const product = expected[i];
    assert.equal(await box.getAttribute('data-shop-paused'), product, file);
    assert.ok(await box.isVisible(), file + ' ' + product);
    const text = (await box.innerText()).trim();
    const message = language === 'en' ? `${names[product] || 'This product'} ${notices.en}` : notices[language];
    assert.ok(text.startsWith(message), `notice in the language of ${file}: ${text}`);
    assert.doesNotMatch(text, /€|\d|soon|back|binnenkort|bientôt|pronto/i, 'no price and no promised date');
    totals.notices++;
    const target = freeVersion(file, product);
    const alternatives = await box.locator('a').all();
    assert.equal(alternatives.length, target ? 1 : 0, file + ': link only for an existing free version');
    if (!target) continue;
    const url = new URL(await alternatives[0].getAttribute('href'), page.url());
    assert.equal(url.origin + url.pathname + url.hash, origin + basePath + target);
    assert.ok(pages.includes(target.split('#')[0]), 'the free page exists');
    await alternatives[0].click({trial: true});
    totals.free++;
  }
}

(async () => {
  for (const state of ['open', 'paused']) stage(state);
  const executablePath = process.env.CHROMIUM_PATH || (fs.existsSync('/usr/lib/chromium/chromium') ? '/usr/bin/chromium' : undefined);
  browser = await chromium.launch({executablePath, headless: true, args: ['--no-sandbox']});


  console.log('Chromium', browser.version(), 'Playwright', require('playwright/package.json').version, 'Node', process.version);
  for (const width of [320, 390, 1280]) for (const javaScriptEnabled of [false, true]) {
    const widths = new Map();
    const files = width === 390 ? pages : Object.keys(products);
    for (const state of ['open', 'paused']) {
      const name = `${state} JS=${javaScriptEnabled} ${width}px`;
      await check(name, {width, state, javaScriptEnabled}, async page => {
        const totals = {links: 0, visible: 0, notices: 0, free: 0};
        for (const file of files) {
          await inspect(page, file, state, javaScriptEnabled, widths, totals);
        }
        assert.deepEqual(totals, state === 'open'
          ? {links: 27, visible: javaScriptEnabled ? 27 : 13, notices: 0, free: 0}
          : {links: 0, visible: 0, notices: 27, free: 21});
        console.log(name, files.length, 'pages', JSON.stringify(totals));
      });
    }
  }

  await check('free content remains usable without JavaScript', {javaScriptEnabled: false}, async page => {
    const cases = [
      ['start.html', 'kh8iA', 'noscript [data-manual]'],
      ['chaos-button.html', 'kh8iA', 'noscript [data-manual]'],
      ['tools/roi-calculator.html', 'Bo4CA', 'noscript [data-manual]'],
      ['website-review.html', 'AhQ4D', 'noscript [data-manual]'],
      ['photography-website-checklist.html', 'xCQTj', 'article li'],
      ['product.html', 'Q6StN', '#template2'],
      ['quickcards.html', '4YRqo', '.sample p'],
      ...['nl', 'fr', 'es'].map(lang => [`product-${lang}.html`, 'Q6StN', '#draft'])
    ];
    for (const [file, product, selector] of cases) {
      await open(page, file);
      const target = freeVersion(file, product);
      await page.locator(`[data-shop-paused="${product}"] a`).first().click();
      await page.waitForURL(origin + basePath + target);
      if (target.includes('#')) assert.ok(await page.locator('#' + target.split('#')[1]).count(), target);
      const content = page.locator(selector).first();
      assert.ok(await content.isVisible(), target);
      assert.ok((await content.textContent()).trim().length > 15, target + ' provides readable content');
    }
  });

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
  await check('free ROI calculator still recomputes', {}, async page => {
    await open(page, 'tools/roi-calculator.html');
    await page.locator('[data-shop-paused="Bo4CA"] a').first().click();
    await page.waitForURL('**/roi-calculator.html#calculator');
    await page.locator('#minutes').fill('30');
    assert.equal((await page.locator('#annual').innerText()).replace(/[^0-9]/g, ''), '10400');
  });
  await check('campaign labels follow the existing rules on the free link', {}, async page => {
    const labels = 'utm_source=facebook&utm_medium=organic_social&utm_campaign=quickcards_free';
    for (const [file, free] of [['quickcards.html', 'quickcards-birthday.html'], ['thank-you-card-after-moving.html', 'quickcards-thank-you.html']]) {
      await open(page, file + '?' + labels + '&email=private%40example.test');
      const link = new URL(await page.locator('[data-shop-paused] a').getAttribute('href'), page.url());
      assert.equal(link.pathname.split('/').pop(), free);
      assert.equal(link.search.slice(1), labels);
    }
  });

  // All 18 cross-page alternatives must keep public attribution independently
  // of analytics. Three in-page anchors keep the current document instead.
  for (const [source, medium, campaign, content] of [
    ['facebook', 'organic_social', 'page_button'],
    ['facebook', 'organic_social', 'page_welcome'],
    ['pinterest', 'organic_social', 'quickcards_free', 'pin_thanks'],
    ['pinterest', 'organic_social', 'quickcards_free', 'pin_unknown'],
    ['itchio', 'game_directory', 'chaos_free'],
    ['google', 'cpc', 'quote30']
  ]) {
    await check('paused free routes: ' + (content || campaign), {}, async page => {
      const expected = new URLSearchParams({utm_source: source, utm_medium: medium, utm_campaign: campaign});
      const query = new URLSearchParams(expected);
      if (content) query.set('utm_content', content);
      if (content === 'pin_thanks') expected.set('utm_content', content);
      query.set('email', 'private@example.test');
      query.set('redirect', 'private');
      let links = 0, anchors = 0;
      for (const file of Object.keys(products)) {
        await open(page, file + '?' + query);
        const routes = await page.locator('[data-shop-paused] a').evaluateAll(nodes =>
          nodes.map(a => [a.closest('[data-shop-paused]').dataset.shopPaused, a.href]));
        for (const [code, href] of routes) {
          const url = new URL(href);
          assert.equal(url.origin + url.pathname + url.hash, origin + basePath + freeVersion(file, code), file);
          if (url.hash) {
            assert.equal(url.pathname, basePath + file);
            anchors++;
          } else {
            assert.deepEqual([...url.searchParams].sort(), [...expected].sort(), file + ' → ' + url.pathname);
            links++;
          }
        }
      }
      assert.deepEqual({links, anchors}, {links: 18, anchors: 3});
    });
  }

  for (const state of ['paused', 'open']) {
    await check(state + ': consent, click type and withdrawal on Chaos', {state}, async page => {
      await page.addInitScript(() => {
        localStorage.setItem('izzopac_audit_measurement_v1', 'yes');
        window.counts = [];
        const original = window.fetch.bind(window);
        window.fetch = (input, options) => {
          const url = new URL(input, location.href);
          if (url.origin !== 'https://izzopac-solutions.goatcounter.com') return original(input, options);
          window.counts.push(url.searchParams.get('p'));
          return Promise.resolve(new Response(null, {status: 204}));
        };
      });
      await open(page, 'chaos-button.html?utm_source=itchio&utm_medium=game_directory&utm_campaign=chaos_free');
      const link = page.locator(state === 'paused' ? '[data-shop-paused] a' : '[data-product-checkout]');
      await link.waitFor({state: 'visible'});
      await link.evaluate(a => a.addEventListener('click', event => event.preventDefault()));
      const counts = () => page.evaluate(() => window.counts);
      await link.click();
      assert.deepEqual(await counts(), []);
      await page.click('#audit-measure-decline');
      await link.click();
      assert.deepEqual(await counts(), []);
      await page.click('#audit-measure-settings');
      await page.click('#audit-measure-allow');
      await link.click();
      const expected = ['/shop/chaos-button/visit/itchio/chaos_free'];
      if (state === 'open') expected.push('/shop/chaos-button/payhip-click/itchio/chaos_free');
      assert.deepEqual(await counts(), expected);
      await page.click('#audit-measure-settings');
      await page.click('#audit-measure-decline');
      await link.click();
      assert.deepEqual(await counts(), expected);
    });
  }

  console.log(`Shop pause browser checks: ${results.filter(Boolean).length}/${results.length} passed.`);
  if (results.includes(false)) process.exitCode = 1;
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => {
  if (browser) await browser.close();
  fs.rmSync(temp, {recursive: true, force: true});
});
