/* Real-browser regressions for homepage and starter-guide purchase links.
 * Run: node scripts/test_home_checkout_browser.cjs
 * Requires Playwright and Chromium (CHROMIUM_PATH can override the executable).
 * Only the local HTTP server is contacted. Fonts and counts are stubbed,
 * and checkout navigation is prevented before simulating a click.
 */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const {chromium} = require('playwright');

const root = path.resolve(__dirname, '..');
const basePath = '/-zero-cashflow/';
const config = JSON.parse(fs.readFileSync(path.join(root, 'data/checkout-links.json'), 'utf8'));
const specs = [
  {
    file: 'index.html',
    routes: [
      ['chaos_premium', 'kh8iA', 'izzopac_homepage', 'chaos_premium'],
      ['quickcards', '4YRqo', 'izzopac_homepage', 'quickcards_shop'],
      ['website_playbook', 'xCQTj', 'izzopac_homepage', 'website_playbook_shop'],
      ['review_referral_kit', 'XSCjA', 'izzopac_homepage', 'review_referral_kit'],
      ['chaos_premium', 'kh8iA', 'izzopac_shop', 'chaos_premium']
    ],
    free: [
      'website-auditor.html?utm_source=homepage&utm_medium=website&utm_campaign=free_auditor',
      'quote-follow-up.html',
      'quickcards-birthday.html?utm_source=izzopac_home&utm_medium=website&utm_campaign=free_path',
      'chaos-button.html?utm_source=homepage&utm_medium=website&utm_campaign=chaos_button_free',
      'free-follow-up.html?utm_source=homepage&utm_medium=website&utm_campaign=free_sample',
      'website-fix-checklist.html',
      'quickcards-christmas.html',
      'quickcards-new-year.html',
      'tools/roi-calculator.html?utm_source=homepage'
    ],
    prices: ['€29', '€29', '€3.49', '€19', '€12.99', '€3.49']
  },
  {
    file: 'start.html',
    routes: [
      ['chaos_premium', 'kh8iA', 'social_hub', 'chaos_premium'],
      ['website_playbook', 'xCQTj', 'social_hub', 'website_playbook']
    ],
    free: [
      'chaos-button.html?utm_source=social_hub&utm_medium=website&utm_campaign=chaos_free',
      'quickcards-birthday.html',
      'website-fix-checklist.html?utm_source=social_hub&utm_medium=website&utm_campaign=website_checklist'
    ],
    prices: ['€3.49', '€1.99', '€9']
  }
];
const campaign = {utm_source: 'facebook', utm_medium: 'paid_social', utm_campaign: 'quote30', utm_content: 'question_a_fr'};
const mime = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webp': 'image/webp', '.svg': 'image/svg+xml'};
const results = [];
let browser, server, origin;

async function check(name, options, run) {
  const {reply, scriptFailure, javaScriptEnabled = true, width = 390} = options;
  const context = await browser.newContext({viewport: {width, height: 900}, javaScriptEnabled});
  context.setDefaultTimeout(5000);
  const errors = [], external = [], failedAssets = [], requests = [];
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.hostname === 'fonts.googleapis.com') return route.fulfill({contentType: 'text/css', body: '/* offline fonts */'});
    if (url.origin !== origin) { external.push(url.href); return route.abort(); }
    if (url.pathname === basePath + 'data/checkout-links.json') {
      requests.push(url.href);
      return reply ? reply(route) : route.continue();
    }
    if (scriptFailure && url.pathname === basePath + 'assets/activate-checkout.js') {
      return route.fulfill({contentType: 'text/javascript', body: "throw new Error('Checkout script failed before activation');"});
    }
    return route.continue();
  });
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  page.on('response', response => {
    if (response.status() >= 400 && ['document', 'script', 'stylesheet'].includes(response.request().resourceType())) failedAssets.push(response.url());
  });
  try {
    await run(page, context, requests);
    assert.deepEqual(errors, scriptFailure ? ['Checkout script failed before activation'] : [], 'no unexpected browser exceptions');
    assert.deepEqual(failedAssets, [], 'all required local scripts/styles/pages loaded');
    assert.deepEqual(external, [], 'no checkout or other third-party request');
    assert.equal(requests.length, options.configRequests ?? (javaScriptEnabled && !scriptFailure ? 1 : 0), 'configuration is fetched once, only when the checkout script runs');
    assert.deepEqual(await context.cookies(), [], 'checkout adds no cookies');
    results.push({name, passed: true});
    console.log(`PASS ${name}`);
  } catch (error) {
    results.push({name, passed: false, error: error.message});
    console.error(`FAIL ${name}: ${error.message}`);
  } finally { await context.close(); }
}

async function preservedContent(page, spec) {
  const body = await page.locator('body').textContent();
  assert.deepEqual(body.match(/€\d+(?:[.,]\d+)?/g), spec.prices, 'all price amounts and their order remain unchanged');
  assert.match(body, /(?:VAT included|include VAT) where applicable/);
  assert.doesNotMatch(body, /before (?:any )?(?:applicable |checkout )*tax|plus applicable VAT|VAT may be added/i, 'Payhip prices include VAT');
  for (const href of spec.free) {
    const matching = page.locator('a[href=' + JSON.stringify(href) + ']');
    assert.ok(await matching.count(), 'free alternative retained: ' + href);
    for (const link of await matching.all()) assert.equal(await link.isVisible(), true, 'free alternative stays visible: ' + href);
  }
  if (spec.file === 'start.html') {
    const detail = page.locator('a[href="quickcards.html?utm_source=social_hub&utm_medium=website&utm_campaign=quickcards"]');
    assert.equal(await detail.isVisible(), true);
    assert.match(await detail.innerText(), /€1\.99/);
    assert.match(body, /Payhip shows the final total before payment/);
  } else {
    const followup = new URL(await page.locator('#starter-kit a.cta').getAttribute('href'), page.url());
    assert.equal(followup.origin, origin);
    assert.equal(followup.pathname, basePath + 'product.html');
    assert.deepEqual(Object.fromEntries(followup.searchParams), {utm_source: 'izzopac_homepage', utm_medium: 'website', utm_campaign: 'followup_kit'});
  }
  const bypasses = await page.locator('a[href]').evaluateAll(links => links.filter(link => {
    const url = new URL(link.href);
    return ['payhip.com', 'www.payhip.com'].includes(url.hostname) &&
      (url.pathname.startsWith('/b/') || url.pathname.replace(/\/$/, '') === '/buy') &&
      !link.hasAttribute('data-product-checkout');
  }).map(link => link.href));
  assert.deepEqual(bypasses, [], 'no unguarded Payhip purchase links remain on the hub');
}

async function assertState(page, spec, unavailable = [], labels) {
  const links = page.locator('[data-product-checkout]');
  const notices = page.locator('[data-pending-checkout]');
  assert.equal(await links.count(), spec.routes.length);
  assert.equal(await notices.count(), spec.routes.length, 'each checkout placement has a fallback');
  for (let i = 0; i < spec.routes.length; i++) {
    const [key, product, source, campaignName] = spec.routes[i];
    const link = links.nth(i), closed = unavailable.includes(key);
    assert.equal(await link.getAttribute('data-product-checkout'), key);
    assert.equal(await link.isVisible(), !closed, 'expected visibility for ' + key + ' placement ' + i);
    if (closed) {
      assert.equal(await link.evaluate(node => getComputedStyle(node).display), 'none', 'CSS cannot override the hidden purchase state');
      assert.equal(await link.evaluate(node => { node.focus(); return document.activeElement === node; }), false, 'hidden purchase cannot receive keyboard focus');
      continue;
    }
    const target = new URL(await link.getAttribute('href'));
    assert.equal(target.origin, 'https://payhip.com');
    assert.equal(target.pathname, '/b/' + product);
    assert.equal(target.username + target.password + target.hash, '');
    assert.deepEqual(Object.fromEntries(target.searchParams), labels || {utm_source: source, utm_medium: 'website', utm_campaign: campaignName});
    assert.equal([...target.searchParams].length, new Set(target.searchParams.keys()).size, 'no duplicate campaign labels');
    assert.equal(await link.getAttribute('target'), '_blank');
    assert.deepEqual((await link.getAttribute('rel')).split(/\s+/).sort(), ['noopener', 'noreferrer']);
    await link.scrollIntoViewIfNeeded();
    const bounds = await link.boundingBox();
    assert.ok(bounds && bounds.width > 0 && bounds.height > 0, 'activated purchase is rendered');
  }
  for (const notice of await notices.all()) {
    const key = await notice.getAttribute('data-pending-checkout');
    assert.equal(await notice.isVisible(), unavailable.includes(key), 'all notices for ' + key + ' update consistently');
    if (unavailable.includes(key)) assert.match(await notice.innerText(), /temporarily unavailable/i);
  }
  await preservedContent(page, spec);
}

async function isolateCounts(page) {
  await page.addInitScript(() => {
    localStorage.setItem('izzopac_audit_measurement_v1', 'yes');
    window.testCounts = [];
    const original = window.fetch.bind(window);
    window.fetch = (input, options) => {
      const url = new URL(input instanceof Request ? input.url : input, location.href);
      if (url.origin !== 'https://izzopac-solutions.goatcounter.com') return original(input, options);
      window.testCounts.push(url.searchParams.get('p'));
      return Promise.resolve(new Response(null, {status: 204}));
    };
  });
}

async function clickWithoutNavigation(checkout) {
  await checkout.evaluate(link => {
    link.addEventListener('click', event => event.preventDefault(), {once: true});
    link.click();
  });
}

async function ready(page, unavailable) {
  await page.waitForFunction(keys => [...document.querySelectorAll('[data-product-checkout]')].every(link =>
    link.hidden === keys.includes(link.dataset.productCheckout)) &&
    [...document.querySelectorAll('[data-pending-checkout]')].every(notice =>
      notice.hidden !== keys.includes(notice.dataset.pendingCheckout)), unavailable);
}
const fulfillConfig = entries => route => route.fulfill({contentType: 'application/json', body: JSON.stringify(entries)});
const allKeys = spec => [...new Set(spec.routes.map(route => route[0]))];

(async () => {
  server = http.createServer((request, response) => {
    let file;
    try {
      const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
      if (!pathname.startsWith(basePath)) { response.writeHead(404); response.end(); return; }
      file = path.resolve(root, pathname.slice(basePath.length) || 'index.html');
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

  for (const entry of ['', 'index.html']) {
    for (const name of ['page_button', 'page_welcome']) {
      await check(`${entry || '/'}: Facebook ${name} requires renewed consent`, {}, async page => {
        const labels = {utm_source: 'facebook', utm_medium: 'organic_social', utm_campaign: name};
        await isolateCounts(page);
        await page.goto(origin + basePath + entry + '?' + new URLSearchParams(labels));
        await ready(page, []);
        const links = page.locator('a[data-preserve-campaign="facebook-page"]');
        const destinations = (await links.evaluateAll(nodes => nodes.map(a => a.href))).map(href => new URL(href));
        for (const target of ['website-auditor.html', 'product.html', 'quote-follow-up.html', 'free-follow-up.html', 'quickcards-birthday.html', 'chaos-button.html']) {
          assert.ok(destinations.some(url => url.pathname === basePath + target), target);
        }
        for (const url of destinations) assert.deepEqual(Object.fromEntries(url.searchParams), labels);
        const checkout = page.locator('a[data-product-checkout]').first();
        const counts = () => page.evaluate(() => window.testCounts);
        const choice = () => page.evaluate(() => localStorage.getItem('izzopac_audit_measurement_v2'));
        await clickWithoutNavigation(checkout);
        assert.deepEqual(await counts(), [], 'old consent is insufficient');
        await page.click('#audit-measure-decline');
        await clickWithoutNavigation(checkout);
        assert.deepEqual(await counts(), [], 'decline keeps counting off');
        await page.click('#audit-measure-settings');
        await page.click('#audit-measure-allow');
        assert.equal(await choice(), 'yes');
        await clickWithoutNavigation(checkout);
        const expected = ['visit', 'payhip-click'].map(event => `/shop/home/${event}/facebook/${name}`);
        assert.deepEqual(await counts(), expected);
        await page.click('#audit-measure-settings');
        await page.click('#audit-measure-decline');
        assert.equal(await choice(), 'no');
        await clickWithoutNavigation(checkout);
        assert.deepEqual(await counts(), expected, 'withdrawal stops counting immediately');
      });
    }
  }

  // Check real campaign paths against the local site. All counts and payments stay offline.
  const journeys = [
    ['facebook', 'chaos-button', 'chaos_free', '', 'kh8iA'],
    ['facebook', 'quote-follow-up', 'quote30', 'january_reply', 'Q6StN'],
    ['facebook', 'quickcards-thank-you', 'quickcards_free', '', '4YRqo'],
    ['facebook', 'website-fix-checklist', 'free_checklist', '', 'xCQTj'],
    ['pinterest', 'quickcards-thank-you', 'quickcards_free', 'pin_thanks', '4YRqo'],
    ['pinterest', 'quickcards-birthday', 'quickcards_free', 'pin_birthday', '4YRqo'],
    ['pinterest', 'quickcards-new-baby', 'quickcards_free', 'pin_baby', '4YRqo'],
    ['pinterest', 'quickcards-get-well', 'quickcards_free', 'pin_getwell', '4YRqo'],
    ['pinterest', 'chaos-button', 'chaos_free', 'pin_gamenight', 'kh8iA'],
    ['pinterest', 'quickcards-birthday', 'quickcards_free', 'pin_unknown', '4YRqo'],
    ['itchio', 'chaos-button', 'chaos_free', '', 'kh8iA'],
    ['google', 'product', 'quote30', 'ie_tracker', 'Q6StN'],
    ['google', 'quote-follow-up', 'quote30', '', 'Q6StN']
  ];
  for (const [source, landing, campaignName, variant, code] of journeys) {
    const medium = {google:'cpc', itchio:'game_directory'}[source] || 'organic_social';
    const labels = {utm_source:source, utm_medium:medium, utm_campaign:campaignName};
    const query = new URLSearchParams(labels);
    if (variant) query.set('utm_content', variant);
    if (variant && variant !== 'pin_unknown') labels.utm_content = variant;
    const suffix = '/' + source + '/' + campaignName +
      (source === 'pinterest' && labels.utm_content ? '/' + labels.utm_content : '');
    const configRequests = code === 'Q6StN' ? 0 : 1;
    await check(landing+' '+source+' '+variant, {configRequests}, async page => {
      await isolateCounts(page);
      await page.goto(origin + basePath + landing + '.html?' + query);
      const counts = () => page.evaluate(() => window.testCounts);
      assert.deepEqual(await counts(), []);
      await page.click('#audit-measure-allow');
      const start = landing === 'website-fix-checklist' ? '/website-fix/checklist' : '/shop/' + landing;
      assert.deepEqual(await counts(), [start + '/visit' + suffix]);
      const next = landing.startsWith('quickcards-') ? 'a[data-preserve-campaign][href*="quickcards.html"]'
        : landing === 'quote-follow-up' ? '#kit' : null;
      if (next) {
        const link = page.locator(next).first();
        assert.deepEqual(Object.fromEntries(new URL(await link.getAttribute('href'), page.url()).searchParams), labels);
        await link.click();
        await page.waitForURL(url => url.pathname === basePath + (code === 'Q6StN' ? 'product.html' : 'quickcards.html'));
      }
      const checkout = page.locator('a[data-follow-up-checkout], a[data-product-checkout]').first();
      await checkout.waitFor({state:'visible'});
      const destination = new URL(await checkout.getAttribute('href'));
      assert.equal(destination.origin + destination.pathname, 'https://payhip.com/b/' + code);
      assert.deepEqual(Object.fromEntries(destination.searchParams), labels);
      await clickWithoutNavigation(checkout);
      const end = next ? '/shop/' + (code === 'Q6StN' ? 'product' : 'quickcards') : start;
      assert.deepEqual(await counts(), [end + '/visit' + suffix, end + '/payhip-click' + suffix]);
    });
  }

  for (const spec of specs) {
    for (const width of [320, 390, 1280]) {
      await check(`${spec.file}: verified routes and preserved defaults at ${width}px`, {width}, async page => {
        await page.goto(origin + basePath + spec.file, {waitUntil: 'domcontentloaded'});
        await ready(page, []);
        await assertState(page, spec);
        if (spec.file === 'index.html') {
          const card = page.locator('#shop #review-referral-kit');
          await card.scrollIntoViewIfNeeded();
          await card.locator('img').evaluate(img => img.decode());
          assert.ok(await card.evaluate(node => node.scrollWidth <= node.clientWidth), 'kit fits the shop column');
          const link = card.locator('a[data-product-checkout="review_referral_kit"]');
          assert.ok((await link.boundingBox()).height >= 44, 'kit link has a usable tap target');
          await link.click({trial: true});
        }
      });
    }
    await check(`${spec.file}: safe incoming campaigns override each placement`, {}, async page => {
      await page.goto(origin + basePath + spec.file + '?' + new URLSearchParams({...campaign, email: 'private@example.test', redirect: 'https://example.test', coupon: 'private'}) + '#private-fragment', {waitUntil: 'domcontentloaded'});
      await ready(page, []);
      await assertState(page, spec, [], campaign);
    });
    await check(`${spec.file}: duplicate and unsafe labels retain placement defaults`, {}, async page => {
      await page.goto(origin + basePath + spec.file + '?utm_source=one&utm_source=two&utm_medium=person%40example.test&utm_campaign=' + 'A'.repeat(81) + '&utm_content=one&utm_content=one&email=private%40example.test', {waitUntil: 'domcontentloaded'});
      await ready(page, []);
      await assertState(page, spec);
    });

    let release;
    const gate = new Promise(resolve => { release = resolve; });
    await check(`${spec.file}: delayed configuration never exposes stale purchase links`, {reply: async route => { await gate; return fulfillConfig(config)(route); }}, async page => {
      try {
        const request = page.waitForRequest(request => new URL(request.url()).pathname === basePath + 'data/checkout-links.json');
        await page.goto(origin + basePath + spec.file, {waitUntil: 'domcontentloaded'});
        await request;
        const links = page.locator('[data-product-checkout]');
        assert.equal(await links.count(), spec.routes.length);
        for (const link of await links.all()) {
          assert.equal(await link.isVisible(), false);
          assert.equal(await link.evaluate(node => getComputedStyle(node).display), 'none');
        }
        await preservedContent(page, spec);
        release();
        await ready(page, []);
        await assertState(page, spec);
      } finally { release(); }
    });

    const failures = [
      ['network error', route => route.abort('failed')],
      ['HTTP error', route => route.fulfill({status: 503, body: 'Unavailable'})],
      ['invalid JSON', route => route.fulfill({contentType: 'application/json', body: '{broken'})],
      ['missing entries', fulfillConfig({})],
      ['null configuration', fulfillConfig(null)],
      ['pending products', fulfillConfig(Object.fromEntries(Object.keys(config).map(key => [key, {...config[key], status: 'pending'}])))],
      ['invalid checkout host', fulfillConfig(Object.fromEntries(Object.keys(config).map(key => [key, {...config[key], url: 'https://payhip.com.example.test/b/wrong'}])))]
    ];
    for (const [label, reply] of failures) {
      await check(`${spec.file}: ${label} closes purchases and retains free routes`, {reply}, async page => {
        await page.goto(origin + basePath + spec.file, {waitUntil: 'domcontentloaded'});
        await ready(page, allKeys(spec));
        await assertState(page, spec, allKeys(spec));
      });
    }
    await check(`${spec.file}: pending Chaos leaves verified products usable`, {reply: fulfillConfig({...config, chaos_premium: {...config.chaos_premium, status: 'pending'}})}, async page => {
      await page.goto(origin + basePath + spec.file, {waitUntil: 'domcontentloaded'});
      await ready(page, ['chaos_premium']);
      await assertState(page, spec, ['chaos_premium']);
    });
    for (const [label, options] of [['JavaScript disabled', {javaScriptEnabled: false}], ['activation script fails', {scriptFailure: true}]]) {
      await check(`${spec.file}: ${label} keeps static purchases hidden`, options, async page => {
        await page.goto(origin + basePath + spec.file, {waitUntil: 'load'});
        const links = page.locator('[data-product-checkout]');
        assert.equal(await links.count(), spec.routes.length);
        for (const link of await links.all()) {
          assert.equal(await link.isVisible(), false);
          assert.equal(await link.evaluate(node => getComputedStyle(node).display), 'none');
          assert.equal(await link.evaluate(node => { node.focus(); return document.activeElement === node; }), false);
        }
        if (options.javaScriptEnabled === false) {
          assert.equal(await page.locator('noscript').isVisible(), true);
          assert.match(await page.locator('noscript').innerText(), /JavaScript is required.*free resources/);
        }
        await preservedContent(page, spec);
      });
    }
  }
  console.log(`Homepage/starter browser regressions: ${results.filter(result => result.passed).length}/${results.length} passed.`);
  if (results.some(result => !result.passed)) process.exitCode = 1;
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => {
  if (browser) await browser.close();
  if (server) await new Promise(resolve => server.close(resolve));
});
