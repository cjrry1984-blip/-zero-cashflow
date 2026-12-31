/* Static sales-page and campaign regressions. Run with Node; no packages or network. */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const base = 'https://cjrry1984-blip.github.io/-zero-cashflow/';
const pages = {en: 'product.html', nl: 'product-nl.html', fr: 'product-fr.html', es: 'product-es.html'};
const names = {en: 'English', nl: 'Nederlands', fr: 'Français', es: 'Español'};
const keywords = {en: /follow-up|quote/i, nl: /offerte|opvolg|aanvragenoverzicht/i, fr: /devis|relance/i, es: /presupuesto|seguimiento/i};
const notices = {en: /English(?:[ -]only| only)|only (?:available )?in English/i,
  nl: /uitsluitend (?:in het Engels|Engelstalig|Engels)|alleen (?:in het Engels|Engelstalig|Engels)/i,
  fr: /uniquement en anglais|anglais uniquement/i, es: /solo (?:en )?inglés/i};
const singlePayment = {en: /one-time/i, nl: /eenmalig/i, fr: /unique|une seule fois/i, es: /único|una sola vez/i};
const noSubscription = {en: /no recurring subscription/i, nl: /geen (?:terugkerend )?abonnement/i,
  fr: /sans abonnement|pas d.abonnement|aucun abonnement/i, es: /sin suscripci[oó]n/i};
const example = 'Hi Alex, as agreed, I’m checking in about the portrait session. Would it help to see the price for digital files without prints?';
const labels = {utm_source: 'facebook', utm_medium: 'paid_social', utm_campaign: 'quote30', utm_content: 'question_a_fr'};
const decode = value => value.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#(?:39|x27);/gi, "'")
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, '\u00a0');
const attrs = raw => Object.fromEntries([...raw.matchAll(/([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)]
  .map(([, key, a, b, c]) => [key, decode(a ?? b ?? c ?? '')]));
const text = html => decode(html.replace(/<[^>]*>/g, '')).trim();
function nodes(html, tag) {
  return [...html.matchAll(new RegExp('<' + tag + '\\b([^>]*)>', 'g'))].map(match => {
    const start = match.index + match[0].length, end = html.indexOf('</' + tag + '>', start);
    return {attrs: attrs(match[1]), index: match.index, content: end < 0 ? '' : html.slice(start, end)};
  });
}
function languageLinks(html) {
  const nav = nodes(html, 'nav').find(node => node.attrs.id === 'product-language');
  assert.ok(nav, 'Native product language navigation exists');
  assert.ok(nav.attrs['aria-label'], 'Language navigation has an accessible name');
  return nodes(nav.content, 'a');
}

for (const [language, file] of Object.entries(pages)) {
  test(language + ': translated static content and reciprocal search metadata exist without JavaScript', () => {
    const html = read(file), metas = nodes(html, 'meta'), links = nodes(html, 'link');
    assert.equal(nodes(html, 'html')[0].attrs.lang, language);
    assert.match(text(nodes(html, 'title')[0].content), keywords[language]);
    assert.match(metas.find(node => node.attrs.name === 'description').attrs.content, keywords[language]);
    assert.match(metas.find(node => node.attrs.name === 'viewport').attrs.content, /width=device-width/);
    assert.deepEqual(links.filter(node => node.attrs.rel === 'canonical').map(node => node.attrs.href), [base + file]);
    assert.deepEqual(links.filter(node => node.attrs.rel === 'alternate').map(node => [node.attrs.hreflang, node.attrs.href]).sort(),
      [...Object.entries(pages).map(([lang, page]) => [lang, base + page]), ['x-default', base + pages.en]].sort());
    assert.equal(metas.find(node => node.attrs.property === 'og:url').attrs.content, base + file);
    for (const property of ['og:title', 'og:description']) {
      assert.match(metas.find(node => node.attrs.property === property).attrs.content, keywords[language]);
    }
    assert.ok(read('sitemap.xml').includes('<loc>' + base + file + '</loc>'), 'Localized page is listed in sitemap');
    assert.equal(nodes(html, 'div').filter(node => node.attrs.class === 'product-faq').length, 4);
    assert.ok(nodes(html, 'a').some(node => node.attrs.href === 'privacy.html'), 'Privacy policy remains reachable');
  });

  test(language + ': original price, English download warning, purchase terms and PR29 example remain visible', () => {
    const html = read(file), purchase = nodes(html, 'aside').find(node => node.attrs.id === 'purchase');
    assert.ok(purchase);
    assert.equal((text(html).match(/€17\.99/g) || []).length, 3, 'Hero, price and checkout retain the same price');
    const warnings = [...html.matchAll(/<([a-z][a-z0-9]*)\b[^>]*\bdata-product-download-language\b[^>]*>([\s\S]*?)<\/\1>/g)];
    assert.equal(warnings.length, 2, 'English-only notice is present in hero and purchase');
    for (const warning of warnings) assert.match(text(warning[2]), notices[language]);
    assert.ok(warnings[0].index < purchase.index, 'First notice precedes the purchase section');
    assert.match(text(purchase.content), singlePayment[language]);
    assert.match(text(purchase.content), noSubscription[language]);
    assert.match(text(purchase.content), notices[language]);
    const buy = nodes(purchase.content, 'a').find(node => Object.hasOwn(node.attrs, 'data-follow-up-checkout'));
    assert.ok(buy);
    const disclosure = purchase.content.indexOf('data-product-download-language');
    assert.ok(disclosure >= 0 && disclosure < buy.index, 'Language disclosure is before payment link');
    assert.equal(buy.attrs.href, 'https://payhip.com/b/Q6StN', 'Static checkout works even if JavaScript fails');
    assert.equal(buy.attrs.target, '_blank');
    assert.ok(buy.attrs.rel.split(/\s+/).includes('noopener'));
    const quote = nodes(html, 'blockquote');
    assert.equal(quote.length, 1);
    assert.equal(quote[0].attrs.lang, 'en');
    assert.equal(text(quote[0].content), example, 'Original English paid-product example is not rewritten or translated');
    const tracker = nodes(html, 'dl');
    assert.equal(tracker.length, 1);
    assert.equal(tracker[0].attrs.lang, 'en');
    assert.deepEqual(nodes(tracker[0].content, 'dt').map(node => text(node.content)), ['Monday', 'Agreed follow-up', 'Next action']);
    assert.deepEqual(nodes(tracker[0].content, 'dd').map(node => text(node.content)), ['Quote sent', 'Thursday', 'Check print options']);
    assert.match(text(html), /Excel/);
    assert.match(text(html), /\b8\b/);
    assert.match(text(html), /\.xlsx/);
    assert.match(text(html), /PDF/);
    assert.match(text(html), /Markdown/);
  });

  test(language + ': four fixed accessible language links and shared responsive stylesheet', () => {
    const html = read(file), links = languageLinks(html);
    assert.equal(links.length, 4);
    for (const [lang, target] of Object.entries(pages)) {
      const link = links.find(node => node.attrs.hreflang === lang);
      assert.ok(link);
      assert.equal(link.attrs.lang, lang);
      assert.equal(link.attrs.href, target);
      assert.equal(text(link.content), names[lang]);
      assert.ok(Object.hasOwn(link.attrs, 'data-preserve-campaign'));
      assert.equal(link.attrs['aria-current'], lang === language ? 'page' : undefined);
    }
    assert.deepEqual(nodes(html, 'link').filter(node => node.attrs.rel === 'stylesheet').map(node => node.attrs.href),
      ['assets/style.css', 'assets/product.css']);
    const css = read('assets/product.css');
    assert.match(css, /@media\s*\(max-width\s*:\s*720px\)/);
    assert.match(css, /scroll-margin-top/);
    assert.match(css, /focus-visible/);
    assert.match(css, /flex-wrap\s*:\s*wrap/);
    assert.equal(nodes(html, 'form').length, 0, 'No collection or payment form is added');
    const scripts = nodes(html, 'script');
    const allowed = ['assets/activate-checkout.js', 'assets/preserve-campaign.js', 'assets/related-tools.js',
      'assets/audit-measurement.js'];
    assert.ok(scripts.length >= 2);
    for (const script of scripts) {
      assert.ok(allowed.includes(script.attrs.src), 'Only established local scripts are used');
      assert.equal(script.content.trim(), '', 'No inline scripts collect private data');
    }
    for (const script of allowed.slice(0, 2)) assert.equal(scripts.filter(node => node.attrs.src === script).length, 1);
  });
}

function preserve(file, search, rawLinks) {
  const location = new URL(file + search, base);
  const links = (rawLinks || nodes(read(file), 'a').filter(node => Object.hasOwn(node.attrs, 'data-preserve-campaign')).map(node => node.attrs.href))
    .map(raw => ({raw, href: new URL(raw, location).href, getAttribute: name => name === 'href' ? raw : null}));
  const attempts = [], deny = name => () => { attempts.push(name); throw new Error('Forbidden API: ' + name); };
  const document = {querySelectorAll: selector => selector === 'a[data-preserve-campaign]' ? links : []};
  Object.defineProperty(document, 'cookie', {get: deny('cookie'), set: deny('cookie')});
  const context = {location, document, URL, URLSearchParams, fetch: deny('fetch'), XMLHttpRequest: deny('XHR'),
    navigator: {sendBeacon: deny('beacon')}, Image: deny('Image'), WebSocket: deny('WebSocket')};
  for (const name of ['localStorage', 'sessionStorage', 'indexedDB']) Object.defineProperty(context, name, {get: deny(name)});
  context.window = context;
  vm.runInNewContext(read('assets/preserve-campaign.js'), context, {timeout: 1000});
  assert.deepEqual(attempts, [], 'Language/campaign routing does not read or write storage or use network');
  return links;
}
const query = values => '?' + new URLSearchParams(values);
function assertUnchanged(links) {
  for (const link of links) assert.equal(link.href, new URL(link.raw, base).href);
}

test('all product language links preserve public labels only, independently of selected language', () => {
  const pollution = '&lang=es&email=private%40example.test&job=private&draft=private&fbclid=private&gclid=private&utm_term=private&coupon=private&redirect=https://example.test#private';
  for (const file of Object.values(pages)) {
    for (const link of preserve(file, query(labels) + pollution)) {
      const url = new URL(link.href);
      assert.equal(url.origin, new URL(base).origin);
      assert.equal(url.hash, '');
      assert.deepEqual([...url.searchParams].sort(), Object.entries(labels).sort());
    }
  }
});

test('missing, duplicate, malformed and oversized required campaign values leave static language links intact', () => {
  for (const file of Object.values(pages)) for (const key of ['utm_source', 'utm_medium', 'utm_campaign']) {
    const missing = new URLSearchParams(labels); missing.delete(key);
    assertUnchanged(preserve(file, '?' + missing));
    for (const value of ['', 'a space', 'private@example.test', '<script>', 'x'.repeat(81)]) {
      assertUnchanged(preserve(file, query({...labels, [key]: value})));
    }
    for (const value of [labels[key], 'second']) assertUnchanged(preserve(file, query(labels) + '&' + key + '=' + value));
  }
});

test('invalid or duplicate optional content never becomes a language-link query value', () => {
  const expected = {...labels}; delete expected.utm_content;
  for (const file of Object.values(pages)) {
    const cases = ['', 'two words', 'private@example.test', 'x'.repeat(81)].map(value => query({...labels, utm_content: value}));
    cases.push(query(labels) + '&utm_content=second', query(labels) + '&utm_content=' + labels.utm_content);
    for (const search of cases) for (const link of preserve(file, search)) {
      assert.deepEqual([...new URL(link.href).searchParams].sort(), Object.entries(expected).sort());
    }
  }
});

test('campaign forwarding stays restricted to fixed on-site destinations', () => {
  const foreign = ['https://example.test/product-fr.html', '//example.test/product-nl.html',
    'https://payhip.com/b/Q6StN', 'product-de.html', '../product-es.html', 'privacy.html'];
  assertUnchanged(preserve(pages.en, query(labels), foreign));
  for (const link of preserve(pages.en, query(labels), Object.values(pages))) {
    assert.deepEqual([...new URL(link.href).searchParams].sort(), Object.entries(labels).sort());
  }
});

test('related suggestions are translated on each sales page without changing destinations or collecting data', () => {
  class Element {
    constructor(tag) { this.tagName = tag; this.children = []; this.attributes = {}; this.textContent = ''; }
    appendChild(node) { this.children.push(node); return node; }
    setAttribute(name, value) { this.attributes[name] = value; }
    set innerHTML(_) { throw new Error('Use text nodes for recommendations'); }
  }
  const flatten = node => [node, ...node.children.flatMap(flatten)];
  const actions = {en: 'Explore this option', nl: 'Bekijk deze optie', fr: 'Découvrir cette option', es: 'Explorar esta opción'};
  for (const [language, file] of Object.entries(pages)) {
    const main = new Element('main'), head = new Element('head'), attempts = [];
    const deny = name => () => { attempts.push(name); throw new Error('Forbidden API: ' + name); };
    const document = {head, querySelector: selector => selector === 'main' ? main : null,
      getElementById: id => flatten(main).find(node => node.id === id) || null, createElement: tag => new Element(tag)};
    Object.defineProperty(document, 'cookie', {get: deny('cookie'), set: deny('cookie')});
    const context = {document, location: new URL(file + query(labels) + '&email=private&job=private&draft=private#private', base),
      URL, URLSearchParams, fetch: deny('fetch'), XMLHttpRequest: deny('XHR'), navigator: {sendBeacon: deny('beacon')}};
    for (const name of ['localStorage', 'sessionStorage', 'indexedDB']) Object.defineProperty(context, name, {get: deny(name)});
    context.window = context;
    const source = read('assets/related-tools.js');
    vm.runInNewContext(source, context, {timeout: 1000});
    const all = flatten(main), links = all.filter(node => node.tagName === 'a');
    assert.equal(main.children.length, 1);
    assert.equal(links.length, 3);
    assert.deepEqual(links.map(link => new URL(link.href).origin + new URL(link.href).pathname),
      ['free-follow-up.html', 'tools/roi-calculator.html', 'website-auditor.html'].map(file => base + file));
    for (const link of links) {
      assert.equal(link.textContent, actions[language]);
      assert.deepEqual([...new URL(link.href).searchParams].sort(), Object.entries(labels).sort());
      assert.equal(new URL(link.href).hash, '');
      assert.ok(link.attributes['aria-label']);
    }
    if (language !== 'en') {
      assert.doesNotMatch(all.map(node => node.textContent).join(' '), /CONTINUE EXPLORING|Try something free first|No sign-in or tracking cookies/);
    }
    assert.deepEqual(head.children.map(node => node.href), ['assets/related-tools.css']);
    vm.runInNewContext(source, context, {timeout: 1000});
    assert.equal(main.children.length, 1, 'Re-running cannot duplicate suggestions');
    assert.deepEqual(attempts, []);
  }
});
