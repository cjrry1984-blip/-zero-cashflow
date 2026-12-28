/* Browser regression for the static Follow-Up Kit sales-page languages.
 * Run: node scripts/test_product_i18n_browser.cjs
 * Requires Playwright and a Chromium executable (CHROMIUM_PATH may override it).
 * All pages are served locally. Google Fonts is stubbed; no Payhip request is made.
 */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '..');
// These regressions describe the open shop; test_shop_pause_browser.cjs covers the paused shop.
const openShop = fs.readFileSync(path.join(root, 'assets/shop-pause.js'), 'utf8').replace(/^const SHOP_PAUSED = true;$/m, 'const SHOP_PAUSED = false;');
const pages = {en: 'product.html', nl: 'product-nl.html', fr: 'product-fr.html', es: 'product-es.html'};
const generators = {en: 'quote-follow-up.html', nl: 'quote-follow-up-nl.html', fr: 'quote-follow-up-fr.html', es: 'quote-follow-up-es.html'};
const notices = {en: /English/i, nl: /Engels/i, fr: /anglais/i, es: /inglés/i};
const relatedTitles = {en: 'Try something free first', nl: 'Probeer eerst iets gratis', fr: 'Essayez d’abord une ressource gratuite', es: 'Prueba primero un recurso gratuito'};
const shareNames = {en: 'Copy this link', nl: 'Kopieer deze link', fr: 'Copiez ce lien', es: 'Copia este enlace'};
const originalExample = 'Hi Alex, as agreed, I’m checking in about the portrait session. Would it help to see the price for digital files without prints?';
const campaign = 'utm_source=facebook&utm_medium=paid_social&utm_campaign=quote30&utm_content=question_a_fr';
const campaignKeys = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content'];
const mime = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon'};
const results = [];
let browser, server, origin;

async function check(name, options, run) {
  const context = await browser.newContext({viewport: {width: 390, height: 844}, ...options});
  context.setDefaultTimeout(5000);
  const errors = [], external = [], failedAssets = [];
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === origin && url.pathname === '/assets/shop-pause.js') return route.fulfill({contentType: 'text/javascript; charset=utf-8', body: openShop});
    if (url.origin === origin) return route.continue();
    if (url.hostname === 'fonts.googleapis.com') return route.fulfill({contentType: 'text/css', body: '/* offline font fallback */'});
    external.push(url.href);
    return route.abort();
  });
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  page.on('response', response => {
    if (response.status() >= 400 && ['document', 'script', 'stylesheet'].includes(response.request().resourceType())) failedAssets.push(response.url());
  });
  try {
    await run(page, context);
    assert.deepEqual(errors, [], 'no uncaught browser errors');
    assert.deepEqual(failedAssets, [], 'all required local pages, scripts and styles loaded');
    assert.deepEqual(external, [], 'no new third-party or checkout requests');
    results.push({name, passed: true});
    console.log(`PASS ${name}`);
  } catch (error) {
    results.push({name, passed: false, error: error.message});
    console.error(`FAIL ${name}: ${error.message}`);
  } finally { await context.close(); }
}

async function noOverflow(page) {
  const expected = page.viewportSize().width;
  const size = await page.evaluate(() => ({width: document.documentElement.clientWidth, actual: document.documentElement.scrollWidth}));
  // Mobile Chromium can enlarge innerWidth to fit overflowing content.
  assert.ok(size.width <= expected + 1 && size.actual <= Math.min(size.width, expected) + 1,
    `horizontal overflow: ${size.actual}px (client ${size.width}px) at configured ${expected}px`);
}

async function purchaseAnchor(page) {
  await page.locator('.product-top-actions .cta').click();
  await page.waitForFunction(() => {
    const top = document.getElementById('purchase').getBoundingClientRect().top;
    return top >= document.querySelector('.site-header').getBoundingClientRect().bottom - 1 && top < document.documentElement.clientHeight - 80;
  });
}

async function keyboardCheckout(page) {
  await page.keyboard.press('Tab');
  // Poll through smooth scrolling: a focused link must become visible without
  // Playwright forcing a scrollIntoView that could conceal a sticky-card defect.
  await page.waitForFunction(() => {
    const link = document.activeElement;
    if (!link.hasAttribute('data-follow-up-checkout')) return false;
    const r = link.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
    const hit = document.elementFromPoint(x, y);
    return y >= document.querySelector('.site-header').getBoundingClientRect().bottom &&
      y < document.documentElement.clientHeight && hit && (hit === link || link.contains(hit));
  });
}

async function content(page, locale, withCampaign = false, dynamic = true) {
  assert.equal(await page.locator('html').getAttribute('lang'), locale);
  assert.equal(await page.locator('.product-price').innerText(), '€17.99');
  const priceLayout = await page.locator('.product-price').evaluate(node => {
    const range = document.createRange(); range.selectNodeContents(node);
    const rects = [...range.getClientRects()];
    return {lines: new Set(rects.map(r => Math.round(r.top))).size, right: Math.max(...rects.map(r => r.right)), cardRight: node.closest('#purchase').getBoundingClientRect().right, fontSize: getComputedStyle(node).fontSize, fontFamily: getComputedStyle(node).fontFamily};
  });
  assert.equal(priceLayout.lines, 1, 'price stays together on one line');
  assert.ok(priceLayout.right <= priceLayout.cardRight - 1, `price stays inside its purchase card: ${JSON.stringify(priceLayout)}`);
  if (page.viewportSize().width <= 720) {
    assert.equal(await page.locator('#purchase').evaluate(node => getComputedStyle(node).order), '-1', 'mobile purchase order is retained');
  }
  const warnings = page.locator('[data-product-download-language]');
  assert.equal(await warnings.count(), 2, 'English-download warning in hero and purchase');
  for (const warning of await warnings.all()) assert.match(await warning.innerText(), notices[locale]);
  assert.equal((await page.locator('.quote-example blockquote').innerText()).trim(), originalExample);
  assert.equal(await page.locator('.quote-example blockquote').getAttribute('lang'), 'en');
  assert.match(await page.locator('.product-top-actions .cta').innerText(), /€17\.99/);
  const checkout = page.locator('[data-follow-up-checkout]');
  assert.match(await checkout.innerText(), /€17\.99/);
  const checkoutUrl = new URL(await checkout.getAttribute('href'));
  assert.equal(checkoutUrl.origin, 'https://payhip.com');
  assert.equal(checkoutUrl.pathname, '/b/Q6StN');
  assert.equal(checkoutUrl.username + checkoutUrl.password + checkoutUrl.hash, '');
  assert.equal(await checkout.getAttribute('target'), '_blank');
  assert.ok((await checkout.getAttribute('rel')).split(/\s+/).includes('noopener'));
  for (const [key, value] of checkoutUrl.searchParams) {
    assert.ok(campaignKeys.includes(key), `unexpected checkout field ${key}`);
    assert.match(value, /^[a-zA-Z0-9_-]{1,80}$/);
  }
  if (withCampaign) for (const [key, value] of new URLSearchParams(campaign)) assert.equal(checkoutUrl.searchParams.get(key), value);
  assert.equal(await page.locator('footer a[href="privacy.html"]').count(), 1);
  assert.equal(await page.locator('.product-faq').count(), 4);
  if (dynamic) {
    assert.equal(await page.locator('#izzopac-next-title').innerText(), relatedTitles[locale]);
    assert.equal(await page.locator('#izzopac-next-steps a').count(), 3);
    for (const link of await page.locator('#izzopac-next-steps a').all()) {
      const visible = (await link.innerText()).trim(), name = await link.getAttribute('aria-label');
      assert.ok(name && name.includes(visible), 'accessible card name includes its visible localized text');
      assert.equal(await page.getByRole('link', {name, exact: true}).count(), 1);
    }
    if (locale !== 'en') assert.doesNotMatch(await page.locator('#izzopac-next-steps').innerText(), /CONTINUE EXPLORING|Explore this option|No sign-in/);
  }
  const languageLinks = page.locator('#product-language a[hreflang]');
  assert.equal(await languageLinks.count(), 4);
  assert.equal(await page.locator('#product-language a[aria-current="page"]').getAttribute('hreflang'), locale);
  for (const [lang, file] of Object.entries(pages)) {
    const url = new URL(await page.locator(`#product-language a[hreflang="${lang}"]`).getAttribute('href'), page.url());
    assert.equal(url.pathname, '/' + file);
    const alternate = page.locator(`head link[rel="alternate"][hreflang="${lang}"]`);
    assert.equal(await alternate.count(), 1);
    assert.ok((await alternate.getAttribute('href')).endsWith('/' + file));
  }
  assert.ok((await page.locator('head link[rel="canonical"]').getAttribute('href')).endsWith('/' + pages[locale]));
}

(async () => {
  server = http.createServer((request, response) => {
    let file;
    try { file = path.resolve(root, '.' + decodeURIComponent(new URL(request.url, 'http://localhost').pathname)); }
    catch { response.writeHead(400); response.end(); return; }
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

  for (const width of [320, 360, 390, 768, 1280]) for (const locale of Object.keys(pages)) {
    await check(`${locale}: layout and purchase at ${width}px`, {viewport: {width, height: 900}, isMobile: width < 720, hasTouch: width < 720}, async page => {
      await page.goto(`${origin}/${pages[locale]}?${campaign}`, {waitUntil: 'networkidle'});
      await content(page, locale, true);
      await noOverflow(page);
      await purchaseAnchor(page);
      await keyboardCheckout(page);
      const button = await page.locator('[data-follow-up-checkout]').boundingBox();
      assert.ok(button.height >= 44 && button.width > 100, 'checkout has a usable mobile target');
      await noOverflow(page);
    });
  }
  for (const width of [320, 768, 881]) for (const locale of Object.keys(pages)) {
    await check(`${locale}: root text 16px to 32px with wide price fallback at ${width}px`, {viewport: {width, height: 900}, isMobile: width < 720, hasTouch: width < 720}, async page => {
      await page.goto(`${origin}/${pages[locale]}`);
      const basePriceSize = await page.locator('.product-price').evaluate(node => parseFloat(getComputedStyle(node).fontSize));
      await page.addStyleTag({content: 'html{font-size:200% !important}'});
      assert.equal(await page.locator('html').evaluate(node => getComputedStyle(node).fontSize), '32px');
      assert.equal(await page.locator('.product-price').evaluate(node => parseFloat(getComputedStyle(node).fontSize)), basePriceSize * 2, 'price retains the full 200% text scale');
      await content(page, locale);
      await noOverflow(page);
      // The broad Ubuntu fallback exposed a real price overflow that narrower
      // local system fonts concealed; exercise it without downloading a font.
      await page.addStyleTag({content: '.product-price{font-family:"DejaVu Sans",monospace!important}'});
      await content(page, locale);
      await noOverflow(page);
      await purchaseAnchor(page);
      await keyboardCheckout(page);
      await noOverflow(page);
    });
  }
  for (const locale of Object.keys(pages)) {
    await check(`${locale}: landscape keyboard checkout at 844x390`, {viewport: {width: 844, height: 390}, isMobile: true, hasTouch: true}, async page => {
      await page.goto(`${origin}/${pages[locale]}`);
      await content(page, locale);
      await noOverflow(page);
      await purchaseAnchor(page);
      await keyboardCheckout(page);
    });
    await check(`${locale}: duplicate checkout labels use safe defaults`, {}, async page => {
      await page.goto(`${origin}/${pages[locale]}?utm_source=facebook&utm_source=instagram&utm_medium=paid_social&utm_medium=organic_social&utm_campaign=quote30&utm_campaign=photographer_booking_flow&utm_content=question_a_fr&utm_content=example_b_nl&email=PRIVATE_EMAIL_TEST`);
      const url = new URL(await page.locator('[data-follow-up-checkout]').getAttribute('href'));
      assert.equal(url.origin + url.pathname, 'https://payhip.com/b/Q6StN');
      assert.deepEqual(Object.fromEntries(url.searchParams), {utm_source: 'izzopac_followup', utm_medium: 'website', utm_campaign: 'followup_kit'});
    });
    await check(`${locale}: accessible manual share fallback without share or clipboard`, {viewport: {width: 320, height: 900}, isMobile: true, hasTouch: true}, async (page, context) => {
      await page.addInitScript(() => {
        Object.defineProperty(navigator, 'share', {configurable: true, value: undefined});
        Object.defineProperty(navigator, 'clipboard', {configurable: true, value: undefined});
      });
      await page.goto(`${origin}/${generators[locale]}?${campaign}&lang=${locale}&email=PRIVATE_EMAIL_TEST#private-fragment`);
      await page.locator('#job').fill('PRIVATE_PROJECT_TEST');
      await page.locator('#draft').fill('PRIVATE_DRAFT_TEST');
      for (let attempt = 0; attempt < 2; attempt++) {
        await page.locator('#share-tool').click();
        const field = page.getByRole('textbox', {name: shareNames[locale], exact: true});
        assert.equal(await field.count(), 1);
        assert.equal(await page.locator('[data-share-fallback]').count(), 1, 'reuses the manual field');
        const state = await field.evaluate(node => ({value: node.value, readOnly: node.readOnly, focused: document.activeElement === node, start: node.selectionStart, end: node.selectionEnd}));
        assert.ok(state.readOnly && state.focused);
        assert.equal(state.start, 0); assert.equal(state.end, state.value.length);
        const url = new URL(state.value);
        assert.equal(url.origin, origin); assert.equal(url.pathname, '/' + generators[locale]); assert.equal(url.hash, '');
        assert.deepEqual(Object.fromEntries(url.searchParams), {utm_source: 'visitor_share', utm_medium: 'share', utm_campaign: 'quote_generator'});
        assert.ok(!state.value.includes('PRIVATE_'));
      }
      await noOverflow(page);
      assert.deepEqual(await page.evaluate(() => ({local: localStorage.length, session: sessionStorage.length})), {local: 0, session: 0});
      assert.deepEqual(await context.cookies(), []);
    });
  }
  for (const locale of Object.keys(pages)) {
    await check(`${locale}: complete static page without JavaScript`, {javaScriptEnabled: false, viewport: {width: 320, height: 900}}, async page => {
      await page.goto(`${origin}/${pages[locale]}`);
      await content(page, locale, false, false);
      await noOverflow(page);
      assert.equal(await page.locator('[data-follow-up-checkout]').getAttribute('href'), 'https://payhip.com/b/Q6StN');
    });
    await check(`${locale}: generator to translated purchase and private draft`, {}, async (page, context) => {
      // An explicit English choice avoids the entry page's existing campaign redirect.
      await page.goto(`${origin}/${generators[locale]}?${campaign}${locale === 'en' ? '&lang=en' : ''}`);
      await page.locator('#lang').selectOption(locale === 'nl' ? 'fr' : 'nl');
      await page.locator('#job').fill('PRIVATE_PROJECT_TEST_736');
      await page.locator('#draft').fill('PRIVATE_DRAFT_TEST_928');
      const url = new URL(await page.locator('#kit').getAttribute('href'), page.url());
      assert.equal(url.pathname, '/' + pages[locale], 'page language controls sales page independently of message language');
      for (const [key, value] of new URLSearchParams(campaign)) assert.equal(url.searchParams.get(key), value);
      assert.ok(!url.href.includes('PRIVATE_'));
      await page.locator('#kit').click();
      await content(page, locale, true);
      const storage = await page.evaluate(() => ({local: localStorage.length, session: sessionStorage.length}));
      assert.deepEqual(storage, {local: 0, session: 0});
      assert.deepEqual(await context.cookies(), []);
    });
  }
  await check('language switching retains only public campaign labels', {}, async page => {
    await page.goto(`${origin}/product-fr.html?${campaign}&email=PRIVATE_EMAIL_TEST&job=PRIVATE_JOB_TEST&draft=PRIVATE_DRAFT_TEST&redirect=https://example.invalid#private-fragment`);
    for (const locale of ['nl', 'es', 'en', 'fr']) {
      const link = page.locator(`#product-language a[hreflang="${locale}"]`);
      const next = new URL(await link.getAttribute('href'), page.url());
      assert.deepEqual([...next.searchParams.keys()].sort(), [...campaignKeys].sort());
      assert.equal(next.hash, '');
      for (const [key, value] of new URLSearchParams(campaign)) assert.equal(next.searchParams.get(key), value);
      await link.click();
      await content(page, locale, true);
    }
  });
  for (const query of [
    'utm_source=facebook&utm_source=instagram&utm_medium=paid_social&utm_campaign=quote30&utm_content=fr',
    'utm_source=facebook&utm_medium=paid_social&utm_campaign=bad%40example.invalid&utm_content=fr',
    'utm_source=facebook&utm_campaign=quote30&utm_content=fr'
  ]) await check(`reject unsafe or incomplete language-link campaign: ${query}`, {}, async page => {
    await page.goto(`${origin}/product-nl.html?${query}`);
    for (const link of await page.locator('#product-language a[hreflang]').all()) {
      const url = new URL(await link.getAttribute('href'), page.url());
      assert.equal(url.search, '');
    }
  });
  await check('keyboard can reach and activate a language choice', {}, async page => {
    await page.goto(`${origin}/product.html`);
    let focused = '';
    for (let i = 0; i < 16; i++) {
      await page.keyboard.press('Tab');
      focused = await page.evaluate(() => document.activeElement?.closest('#product-language') ? document.activeElement.getAttribute('hreflang') : '');
      if (focused && focused !== 'en') break;
    }
    assert.ok(focused && focused !== 'en', 'a translated language link is keyboard reachable');
    const outline = await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle);
    assert.notEqual(outline, 'none', 'focused language link has a visible outline');
    await page.keyboard.press('Enter');
    await page.waitForURL(`**/${pages[focused]}`);
    assert.equal(await page.locator('html').getAttribute('lang'), focused);
  });
  console.log(JSON.stringify({passed: results.filter(r => r.passed).length, total: results.length, results}, null, 2));
  if (results.some(result => !result.passed)) process.exitCode = 1;
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => {
  if (browser) await browser.close();
  if (server) await new Promise(resolve => server.close(resolve));
});
