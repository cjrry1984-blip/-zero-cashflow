import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

// Exercise the real HTML wiring and scripts without dependencies or live payments.
const root = new URL('../', import.meta.url);
const base = 'https://cjrry1984-blip.github.io/-zero-cashflow/';
const read = file => readFileSync(new URL(file, root), 'utf8');
// Isolate attribution tests from a legitimate production switch to pending.
// The static storefront checks validate the repository's actual configuration.
const checkoutConfig = {
  quickcards: {status: 'verified', url: 'https://payhip.com/b/fixture-cards'}
};
const seasons = [
  ['quickcards-christmas.html', 'quickcards_christmas'],
  ['quickcards-new-year.html', 'quickcards_new_year']
];
const defaults = campaign => ({
  utm_source: 'free_card_ideas', utm_medium: 'website', utm_campaign: campaign
});
const query = values => '?' + new URLSearchParams(values);
const inbound = {
  utm_source: 'facebook', utm_medium: 'organic_social',
  utm_campaign: 'Winter_2026-A', utm_content: 'post_3'
};
const decode = value => value.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
const attributes = source => Object.fromEntries([...source.matchAll(
  /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g
)].map(([, name, double, single, plain]) => [name, decode(double ?? single ?? plain ?? '')]));

class Element {
  constructor(tagName, location, attrs = {}) {
    this.tagName = tagName;
    this.location = location;
    this.attributes = {...attrs};
    this.children = [];
    this.handlers = new Map();
    this.parentElement = null;
    this.hidden = Object.hasOwn(attrs, 'hidden');
    this.className = attrs.class || '';
    this.id = attrs.id || '';
    this.textContent = '';
    this.dataset = Object.fromEntries(Object.entries(attrs).filter(([key]) => key.startsWith('data-'))
      .map(([key, value]) => [key.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase()), value]));
  }
  get href() { return new URL(this.attributes.href || '', this.location).href; }
  set href(value) { this.attributes.href = value; }
  getAttribute(name) { return this.attributes[name] ?? null; }
  setAttribute(name, value) { this.attributes[name] = value; }
  appendChild(node) { node.parentElement = this; this.children.push(node); return node; }
  append(...nodes) { nodes.forEach(node => this.appendChild(node)); }
  insertAdjacentElement(position, node) {
    assert.equal(position, 'afterend');
    node.parentElement = this.parentElement;
    this.parentElement.children.splice(this.parentElement.children.indexOf(this) + 1, 0, node);
  }
  addEventListener(name, handler) {
    this.handlers.set(name, [...(this.handlers.get(name) || []), handler]);
  }
  async click() { for (const handler of this.handlers.get('click') || []) await handler(); }
  querySelector(selector) { return descendants(this).find(node => matches(node, selector)) || null; }
}
const descendants = node => node.children.flatMap(child => [child, ...descendants(child)]);
function matches(node, selector) {
  if (selector.startsWith('.')) return node.className.split(/\s+/).includes(selector.slice(1));
  const parsed = selector.match(/^([a-z]+)?(?:\[([^=\]]+)(?:="([^"]*)")?\])?$/);
  assert.ok(parsed, 'Unsupported test selector: ' + selector);
  const [, tag, attribute, value] = parsed;
  return (!tag || node.tagName === tag) && (!attribute || Object.hasOwn(node.attributes, attribute)) &&
    (value === undefined || node.attributes[attribute] === value);
}

function parsePage(url) {
  const location = new URL(url, base);
  assert.ok(location.href.startsWith(base), 'Test navigation must stay on the storefront');
  const html = read(location.pathname.split('/').pop());
  const main = new Element('main', location);
  const head = new Element('head', location);
  for (const [, tag, source] of html.matchAll(/<(a|button|span)\b([^>]*)>/g)) {
    const node = new Element(tag, location, attributes(source));
    if (tag === 'button') {
      const article = new Element('article', location);
      article.appendChild(node);
      main.appendChild(article);
    } else main.appendChild(node);
  }
  const all = () => [main, ...descendants(main), head, ...descendants(head)];
  const document = {
    readyState: 'complete', head,
    querySelectorAll: selector => all().filter(node => matches(node, selector)),
    querySelector: selector => all().find(node => matches(node, selector)) || null,
    getElementById: id => all().find(node => node.id === id) || null,
    createElement: tag => new Element(tag, location)
  };
  return {location, html, document, all};
}

async function visit(url, {copy = true, response} = {}) {
  const page = parsePage(url);
  const {document, location, html} = page;
  const attempts = [];
  const deny = name => () => { attempts.push(name); throw new Error('Forbidden API: ' + name); };
  Object.defineProperty(document, 'cookie', {get: deny('cookie read'), set: deny('cookie write')});
  const requests = [];
  const copied = [];
  const context = {
    document, location, URL, URLSearchParams,
    navigator: {clipboard: {writeText: async text => { copied.push(text); }}, sendBeacon: deny('beacon')},
    XMLHttpRequest: deny('XMLHttpRequest'), WebSocket: deny('WebSocket'), EventSource: deny('EventSource'),
    fetch: async (target, options) => {
      requests.push({target, cache: options?.cache});
      assert.equal(location.pathname.split('/').pop(), 'quickcards.html');
      assert.equal(target, 'data/checkout-links.json');
      assert.equal(options?.cache, 'no-store');
      return response ? response() : {ok: true, json: async () => checkoutConfig};
    }
  };
  for (const name of ['localStorage', 'sessionStorage', 'indexedDB']) {
    Object.defineProperty(context, name, {get: deny(name)});
  }
  context.window = context;
  const scriptNames = [];
  for (const [, raw, inline] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
    const attrs = attributes(raw);
    const name = attrs.src;
    if (name) {
      assert.ok(['assets/preserve-campaign.js', 'assets/related-tools.js',
        'assets/engagement-steps.js', 'assets/activate-checkout.js', 'assets/shop-pause.js'].includes(name), name);
      scriptNames.push(name);
    }
    // These routes describe the open shop; test_shop_pause_browser.cjs covers the paused shop.
    const source = name ? read(name).replace(/^const SHOP_PAUSED = true;$/m, 'const SHOP_PAUSED = false;') : inline;
    vm.runInNewContext(source, context, {filename: name || 'copy-handler', timeout: 1000});
    if (name === 'assets/activate-checkout.js') {
      assert.ok(document.querySelector('[data-product-checkout]').hidden, 'Checkout hidden during configuration fetch');
    }
  }
  await new Promise(resolve => setImmediate(resolve));
  if (copy) for (const button of document.querySelectorAll('button[data-copy]')) await button.click();
  assert.deepEqual(attempts, [], 'Campaign routes must not access tracking or storage APIs');
  if (location.pathname.endsWith('/quickcards.html')) {
    assert.equal(scriptNames.filter(name => name === 'assets/activate-checkout.js').length, 1);
    assert.deepEqual(requests, [{target: 'data/checkout-links.json', cache: 'no-store'}]);
  } else {
    assert.deepEqual(requests, [], 'Seasonal page must not fetch or contact a third party');
    assert.equal(copied.length, copy ? 3 : 0);
  }
  return page;
}

const linksTo = (page, file) => page.document.querySelectorAll('a').filter(link =>
  new URL(link.href).pathname === '/-zero-cashflow/' + file);
function assertLabels(link, expected) {
  const url = new URL(link.href);
  assert.deepEqual([...url.searchParams].sort(), Object.entries(expected).sort(), url.href);
}
function assertSeasonalLinks(page, expected, {copied = true} = {}) {
  const products = linksTo(page, 'quickcards.html');
  assert.equal(products.length, copied ? 6 : 3, 'Header, main CTA, recommendation and three after-copy CTAs');
  const seasonal = seasons.flatMap(([file]) => linksTo(page, file));
  assert.ok(seasonal.length >= 2, 'Both seasonal navigation links must exist');
  const recommendations = page.document.querySelectorAll('a').filter(link => link.className === 'izzopac-next-link');
  assert.equal(recommendations.length, 3);
  for (const link of [...products, ...seasonal, ...recommendations]) assertLabels(link, expected);
  return products;
}
async function assertCheckout(productLink, expected) {
  const product = await visit(productLink.href);
  const button = product.document.querySelector('[data-product-checkout="quickcards"]');
  assert.equal(button.hidden, false);
  assert.equal(button.target, '_blank');
  assert.ok(button.rel.split(/\s+/).includes('noopener'));
  assert.ok(button.rel.split(/\s+/).includes('noreferrer'));
  const url = new URL(button.href);
  assert.equal(url.origin, 'https://payhip.com');
  assert.equal(url.pathname, new URL(checkoutConfig.quickcards.url).pathname);
  assert.equal(url.username + url.password, '');
  assertLabels(button, expected);
  assert.equal(product.document.querySelector('[data-pending-checkout="quickcards"]').hidden, true);
  return product;
}

for (const [file, campaign] of seasons) {
  const expected = defaults(campaign);
  const other = seasons.find(([name]) => name !== file)[0];
  test(file + ': static defaults work before JavaScript, and checkout stays on the product page', () => {
    const page = parsePage(file);
    const productLinks = linksTo(page, 'quickcards.html');
    assert.equal(productLinks.length, 2);
    for (const link of [...productLinks, ...seasons.flatMap(([name]) => linksTo(page, name))]) {
      assertLabels(link, expected);
      assert.notEqual(link.getAttribute('data-preserve-campaign'), null);
    }
    assert.equal(page.document.querySelectorAll('[data-product-checkout]').length, 0);
    assert.ok(parsePage('quickcards.html').document.querySelector('[data-product-checkout]').hidden);
  });

  test(file + ': every product discovery route carries its own default to guarded checkout', async () => {
    const page = await visit(file);
    for (const link of assertSeasonalLinks(page, expected)) await assertCheckout(link, expected);
    await page.document.querySelector('button[data-copy]').click();
    assert.equal(linksTo(page, 'quickcards.html').length, 6, 'Repeated copy must not duplicate the CTA');
  });

  test(file + ': cross-season and product-page return navigation retain the original default', async () => {
    const page = await visit(file);
    for (const link of linksTo(page, other)) {
      const next = await visit(link.href);
      const product = await assertCheckout(assertSeasonalLinks(next, expected)[0], expected);
      const returns = linksTo(product, file);
      assert.equal(returns.length, 1);
      assertLabels(returns[0], expected);
      const returned = await visit(returns[0].href);
      assertSeasonalLinks(returned, expected);
      const back = await visit(linksTo(returned, other)[0].href);
      await assertCheckout(assertSeasonalLinks(back, expected)[0], expected);
    }
  });

  for (const labels of [inbound, {...inbound, utm_campaign: 'quickcards_studio'}, {
    utm_source: 'S', utm_medium: 'm_-0', utm_campaign: 'A'.repeat(80), utm_content: 'b'.repeat(80)
  }]) {
    test(file + ': valid inbound campaign ' + labels.utm_campaign + ' wins on every route', async () => {
      const pollution = '&email=person%40example.test&gclid=discard&fbclid=discard&coupon=discard' +
        '&redirect=https%3A%2F%2Fexample.test&link=other&utm_term=discard';
      const page = await visit(file + query(labels) + pollution);
      for (const link of assertSeasonalLinks(page, labels)) await assertCheckout(link, labels);
      const next = await visit(linksTo(page, other)[0].href);
      const product = await assertCheckout(assertSeasonalLinks(next, labels)[0], labels);
      const returned = await visit(linksTo(product, file)[0].href);
      assertSeasonalLinks(returned, labels);
    });
  }

  test(file + ': invalid, incomplete or duplicate required labels fall back as a whole bundle', async () => {
    const cases = [];
    for (const key of ['utm_source', 'utm_medium', 'utm_campaign']) {
      const missing = new URLSearchParams(inbound); missing.delete(key); cases.push(missing);
      for (const value of ['', 'person@example.test', 'two words', 'x'.repeat(81), 'snow☃', 'x/y', '<script>', 'x\n']) {
        const invalid = new URLSearchParams(inbound); invalid.set(key, value); cases.push(invalid);
      }
      for (const value of [inbound[key], 'second']) {
        const duplicate = new URLSearchParams(inbound); duplicate.append(key, value); cases.push(duplicate);
      }
    }
    for (const parameters of cases) {
      const page = await visit(file + '?' + parameters);
      const links = assertSeasonalLinks(page, expected);
      await assertCheckout(links[0], expected);
    }
  });

  test(file + ': unsafe or duplicate optional content is omitted without replacing valid required labels', async () => {
    const required = {...inbound}; delete required.utm_content;
    const cases = ['', 'person@example.test', 'two words', 'c'.repeat(81), 'x\n'];
    for (const value of cases) {
      const page = await visit(file + query({...required, utm_content: value}));
      await assertCheckout(assertSeasonalLinks(page, required)[0], required);
    }
    const page = await visit(file + query(inbound) + '&utm_content=second');
    await assertCheckout(assertSeasonalLinks(page, required)[0], required);
  });
}

test('seasonal routing keeps the existing fixed destination allowlist', () => {
  const location = new URL(base + seasons[0][0] + query(inbound));
  const allowed = ['website-fix-checklist.html', 'quickcards.html', 'product.html',
    'free-follow-up.html', 'quickcards-birthday.html', ...seasons.map(([file]) => file),
    'https://payhip.com/b/xCQTj'];
  const forbidden = ['index.html', 'unlisted.html', 'quickcards-unlisted.html',
    '../quickcards-christmas.html', './quickcards-christmas.html',
    'https://example.test/quickcards-christmas.html', '//example.test/quickcards-new-year.html',
    'javascript:void(0)', 'data:text/plain,test', 'https://payhip.com/b/other',
    'https://payhip.com.example.test/b/xCQTj', 'http://payhip.com/b/xCQTj',
    'https://payhip.com:8443/b/xCQTj', 'https://user:pass@payhip.com/b/xCQTj'];
  const links = [...allowed, ...forbidden].map(href => new Element('a', location, {href, 'data-preserve-campaign': ''}));
  vm.runInNewContext(read('assets/preserve-campaign.js'), {
    location, URL, URLSearchParams, document: {querySelectorAll: () => links}
  }, {timeout: 1000});
  links.slice(0, allowed.length).forEach(link => assertLabels(link, inbound));
  links.slice(allowed.length).forEach((link, index) => assert.equal(link.getAttribute('href'), forbidden[index]));
});

test('QuickCards checkout fails closed after seasonal navigation on unavailable or unsafe configuration', async () => {
  const page = await visit(seasons[0][0]);
  const productLink = linksTo(page, 'quickcards.html')[0];
  const configured = entry => async () => ({ok: true, json: async () => ({quickcards: entry})});
  const cases = [
    ['network failure', async () => { throw new Error('offline'); }],
    ['HTTP error', async () => ({ok: false})],
    ['invalid JSON', async () => ({ok: true, json: async () => { throw new SyntaxError('bad JSON'); }})],
    ['missing route', async () => ({ok: true, json: async () => ({})})],
    ['pending route', configured({...checkoutConfig.quickcards, status: 'pending'})],
    ['unknown status', configured({...checkoutConfig.quickcards, status: 'draft'})],
    ...['http://payhip.com/b/test', 'https://payhip.com.example.test/b/test',
      'https://user:pass@payhip.com/b/test', 'https://payhip.com:8443/b/test',
      'https://payhip.com/buy', 'https://payhip.com/b/test/extra'].map(url => [url, configured({status: 'verified', url})])
  ];
  for (const [name, response] of cases) {
    const product = await visit(productLink.href, {response});
    assert.ok(product.document.querySelector('[data-product-checkout="quickcards"]').hidden, name);
    const notice = product.document.querySelector('[data-pending-checkout="quickcards"]');
    assert.equal(notice.hidden, false, name);
    assert.match(notice.textContent, /temporarily unavailable/i);
  }
});
