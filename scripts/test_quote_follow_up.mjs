import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

// Test the shipped HTML and script together without network access or packages.
const root = new URL('../', import.meta.url);
const base = 'https://cjrry1984-blip.github.io/-zero-cashflow/';
const read = file => readFileSync(new URL(file, root), 'utf8');
const pages = {en: 'quote-follow-up.html', es: 'quote-follow-up-es.html',
  fr: 'quote-follow-up-fr.html', nl: 'quote-follow-up-nl.html'};
const products = {en: 'product.html', es: 'product-es.html', fr: 'product-fr.html', nl: 'product-nl.html'};
const languages = Object.keys(pages);
const query = values => '?' + new URLSearchParams(values);
const campaign = variant => ({utm_source: 'facebook', utm_medium: 'organic_social',
  utm_campaign: 'quote30', ...(variant ? {utm_content: variant} : {})});
const defaults = {utm_source: 'quote_tool', utm_medium: 'website', utm_campaign: 'quote30'};
const decode = value => value.replace(/&amp;/g, '&').replace(/&quot;/g, '"')
  .replace(/&#(?:39|x27);/gi, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, '\u00a0');
const attributes = source => Object.fromEntries([...source.matchAll(
  /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g
)].map(([, name, double, single, plain]) => [name, decode(double ?? single ?? plain ?? '')]));

class Element {
  constructor(tagName, attrs, location, content = '') {
    this.tagName = tagName;
    this.attributes = {...attrs};
    this.location = location;
    this.id = attrs.id || '';
    this.lang = attrs.lang || '';
    this.textContent = decode(content.replace(/<[^>]*>/g, ''));
    this.dataset = Object.fromEntries(Object.entries(attrs).filter(([key]) => key.startsWith('data-'))
      .map(([key, value]) => [key.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase()), value]));
    this.options = [];
    this.selectedIndex = 0;
    this._value = tagName === 'textarea' ? decode(content) : attrs.value || '';
    this.handlers = new Map();
    this.focused = false;
    this.selected = false;
  }
  get href() { return new URL(this.attributes.href || '', this.location).href; }
  set href(value) { this.attributes.href = value; }
  get value() { return this.tagName === 'select' ? this.options[this.selectedIndex]?.value || '' : this._value; }
  set value(value) {
    if (this.tagName === 'select') this.selectedIndex = this.options.findIndex(option => option.value === value);
    else this._value = value;
  }
  getAttribute(name) { return this.attributes[name] ?? null; }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  set innerHTML(_) { throw new Error('Runtime HTML insertion is forbidden for private project text'); }
  focus() { this.focused = true; }
  select() { this.selected = true; }
  addEventListener(name, handler) {
    this.handlers.set(name, [...this.handlers.get(name) || [], handler]);
  }
  async fire(name) {
    const event = {target: this, preventDefault() {}};
    if (typeof this['on' + name] === 'function') await this['on' + name](event);
    for (const handler of this.handlers.get(name) || []) await handler(event);
  }
}
function matches(node, selector) {
  if (selector.startsWith('#')) return node.id === selector.slice(1);
  const parsed = selector.match(/^([a-z]+)?(?:\[([^=\]]+)(?:="([^"]*)")?\])?$/);
  assert.ok(parsed, 'Unsupported harness selector: ' + selector);
  const [, tag, attribute, value] = parsed;
  return (!tag || node.tagName === tag) && (!attribute || Object.hasOwn(node.attributes, attribute)) &&
    (value === undefined || node.attributes[attribute] === value);
}
function parsePage(url) {
  const location = new URL(url, base);
  assert.equal(location.origin, new URL(base).origin);
  const file = location.pathname.split('/').pop();
  assert.ok(Object.values(pages).includes(file), 'Navigation stays on fixed generator pages');
  const html = read(file);
  const nodes = [...html.matchAll(/<([a-z][a-z0-9]*)\b([^>]*)>/g)].map(match => {
    const [, tag, raw] = match;
    const start = match.index + match[0].length;
    const end = html.indexOf('</' + tag + '>', start);
    const content = end < 0 ? '' : html.slice(start, end);
    const node = new Element(tag, attributes(raw), location, content);
    if (tag === 'select') {
      node.options = [...content.matchAll(/<option\b([^>]*)>([\s\S]*?)<\/option>/g)].map(([, rawOption, label]) => {
        const attrs = attributes(rawOption);
        return {value: attrs.value ?? decode(label), selected: Object.hasOwn(attrs, 'selected')};
      });
      node.selectedIndex = Math.max(0, node.options.findIndex(option => option.selected));
    }
    return node;
  });
  const document = {
    readyState: 'complete',
    documentElement: nodes.find(node => node.tagName === 'html'),
    getElementById: id => nodes.find(node => node.id === id) || null,
    querySelectorAll: selector => nodes.filter(node => matches(node, selector)),
    querySelector: selector => nodes.find(node => matches(node, selector)) || null
  };
  return {location, file, html, document, nodes, get: id => document.getElementById(id)};
}
function boot(url, {clipboard = 'success'} = {}) {
  const page = parsePage(url);
  const attempts = [], copied = [], redirects = [];
  const deny = name => () => { attempts.push(name); throw new Error('Forbidden API: ' + name); };
  page.location.replace = target => {
    const next = new URL(target, page.location);
    assert.equal(next.origin, new URL(base).origin);
    assert.ok(Object.values(pages).includes(next.pathname.split('/').pop()));
    redirects.push(next.href);
  };
  Object.defineProperty(page.document, 'cookie', {get: deny('cookie read'), set: deny('cookie write')});
  const context = {
    document: page.document, location: page.location, URL, URLSearchParams,
    navigator: {sendBeacon: deny('beacon'), language: 'ja-JP', languages: ['ja-JP']},
    fetch: deny('fetch'), XMLHttpRequest: deny('XMLHttpRequest'), WebSocket: deny('WebSocket'),
    EventSource: deny('EventSource'), Image: deny('Image'), open: deny('window.open')
  };
  if (clipboard !== 'missing') context.navigator.clipboard = {writeText: async value => {
    if (clipboard === 'denied') throw new Error('Clipboard permission denied');
    copied.push(value);
  }};
  for (const name of ['localStorage', 'sessionStorage', 'indexedDB']) {
    Object.defineProperty(context, name, {get: deny(name)});
  }
  context.window = context;
  for (const [, raw, inline] of page.html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
    const attrs = attributes(raw);
    if (attrs.type === 'application/ld+json') { JSON.parse(inline); continue; }
    // The opt-in statistics script has its own tests (test_audit_measurement.mjs); the tool itself stays private.
    if (attrs.src === 'assets/audit-measurement.js') { assert.ok('defer' in attrs); continue; }
    if (attrs.src) assert.ok(['assets/quote-follow-up.js','assets/share-resource.js'].includes(attrs.src));
    vm.runInNewContext(attrs.src ? read(attrs.src) : inline, context,
      {filename: attrs.src || page.file, timeout: 1000});
  }
  assert.deepEqual(attempts, []);
  assertKitDestination(page);
  return {...page, attempts, copied, redirects};
}
function visit(url, options) {
  const trail = [];
  let page;
  for (let hop = 0; hop < 3; hop++) {
    page = boot(url, options);
    if (!page.redirects.length) return {...page, trail};
    assert.equal(page.redirects.length, 1);
    url = page.redirects[0];
    trail.push(url);
  }
  assert.fail('Locale routing must not loop: ' + trail.join(' -> '));
}
function assertLabels(link, expected) {
  assert.deepEqual([...new URL(link.href).searchParams].sort(), Object.entries(expected).sort());
}
function assertPrivate(page) { assert.deepEqual(page.attempts, [], 'No storage, telemetry or network access'); }
function assertKitDestination(page) {
  const language = page.document.documentElement.lang;
  const link = page.get('kit');
  const target = new URL(link.href);
  assert.equal(target.origin + target.pathname, base + products[language], 'Sales page follows the interface language');
  assert.equal(target.username + target.password + target.hash, '');
  assert.equal(link.getAttribute('hreflang'), language);
}

// Independent expectations from the existing 32 message choices in PR #26.
const message = {
  en: {subject: 'Your quote', greeting: 'Hi,', name: '[Your name]', example: 'Studio portraits',
    starts: [['I wanted to check', 'Did you get my quote?'], ['If you’re comparing quotes', 'Would it help if'],
      ['You asked me to check back', 'As agreed, I’m checking back.'], ['I’ll close this enquiry', 'I’ll close this enquiry']]},
  es: {subject: 'Tu presupuesto', greeting: 'Hola,', name: '[Tu nombre]', example: 'Retratos en estudio',
    starts: [['Quería confirmar', '¿Te llegó el presupuesto?'], ['Si estás comparando', '¿Te serviría ver'],
      ['Me pediste que te escribiera', 'Como acordamos, vuelvo a escribirte.'], ['Dejo la consulta', 'Cierro la consulta']]},
  fr: {subject: 'Votre devis', greeting: 'Bonjour,', name: '[Votre nom]', example: 'Portraits en studio',
    starts: [['Je voulais vérifier', 'Avez-vous reçu mon devis ?'], ['Si vous comparez', 'Souhaitez-vous voir'],
      ['Vous m’aviez proposé', 'Comme convenu, je vous recontacte.'], ['Je clos votre demande', 'Je clos la demande']]},
  nl: {subject: 'Je offerte', greeting: 'Hallo,', name: '[Je naam]', example: 'Studioportretten',
    starts: [['Ik wilde even nagaan', 'Heb je mijn offerte ontvangen?'], ['Als je offertes vergelijkt', 'Zal ik de extra opties'],
      ['Je vroeg me om rond deze tijd', 'Zoals afgesproken kom ik even terug'], ['Ik sluit je aanvraag', 'Ik sluit je aanvraag']]}
};
const keywords = {en: /quote|estimate|follow-up/i, es: /presupuesto/i, fr: /devis/i, nl: /offerte/i};
const englishNotice = {en: /English(?:[ -]only| only)|only (?:available )?in English/i,
  es: /solo en inglés/i, fr: /uniquement en anglais/i, nl: /uitsluitend (?:in het Engels|Engelstalig)/i};
const productNotice = {...englishNotice, es: /solo (?:en )?inglés/i,
  fr: /uniquement en anglais|anglais uniquement/i, nl: /uitsluitend (?:in het Engels|Engelstalig|Engels)/i};

for (const ui of languages) {
  test(ui + ': translated HTML, defaults and reciprocal search metadata exist before JavaScript', () => {
    const page = parsePage(pages[ui]);
    assert.equal(page.document.documentElement.lang, ui);
    assert.equal(page.get('lang').value, ui);
    assert.equal(page.get('draft').lang, ui);
    assert.ok(page.get('draft').value.includes(message[ui].starts[0][0]) ||
      page.get('draft').value.includes(message[ui].starts[0][1]), 'Usable translated static draft');
    assert.match(page.document.querySelector('title').textContent, keywords[ui]);
    assert.match(page.document.querySelector('meta[name="description"]').getAttribute('content'), keywords[ui]);
    const canonical = page.document.querySelectorAll('link[rel="canonical"]');
    assert.equal(canonical.length, 1);
    assert.equal(canonical[0].href, base + pages[ui]);
    const alternates = page.document.querySelectorAll('link[rel="alternate"]');
    assert.deepEqual(alternates.map(link => [link.getAttribute('hreflang'), link.href]).sort(),
      [...Object.entries(pages).map(([locale, file]) => [locale, base + file]), ['x-default', base + pages.en]].sort());
    assert.equal(page.document.querySelector('meta[property="og:url"]').getAttribute('content'), base + pages[ui]);
    for (const property of ['og:title', 'og:description']) {
      assert.match(page.document.querySelector('meta[property="' + property + '"]').getAttribute('content'), keywords[ui]);
    }
    assert.equal(page.document.querySelectorAll('a[data-ui-language]').length, 4);
    assert.equal(page.document.querySelectorAll('script[src="assets/quote-follow-up.js"]').length, 1);
    assert.match(page.document.querySelector('aside').textContent, englishNotice[ui]);
    assert.match(page.document.querySelector('noscript').textContent, /\S/);
    assertLabels(page.get('kit'), defaults);
    assertKitDestination(page);
    assert.ok(read('sitemap.xml').includes('<loc>' + base + pages[ui] + '</loc>'));
  });

  test(ui + ': direct entry defaults to page language and ignores browser language', () => {
    const page = visit(pages[ui]);
    assert.equal(page.get('lang').value, ui);
    assert.equal(page.get('draft').lang, ui);
    assert.ok(page.get('draft').value.startsWith(message[ui].subject));
    assert.equal(page.trail.length, 0);
    assertPrivate(page);
  });

  for (const language of languages) {
    test(ui + ' interface / ' + language + ' messages: all four stages and two formats remain usable', async () => {
      const page = visit(pages[ui]);
      const title = page.document.querySelector('title').textContent;
      page.get('lang').value = language;
      for (let stage = 0; stage < 4; stage++) for (let format = 0; format < 2; format++) {
        page.get('stage').selectedIndex = stage;
        page.get('format').selectedIndex = format;
        await page.get('lang').fire('input');
        const draft = page.get('draft').value, expected = message[language];
        assert.ok(draft.includes(expected.starts[stage][format]), `${language}/${stage}/${format}: ${draft}`);
        assert.equal(page.get('draft').lang, language);
        assert.equal(page.get('job').placeholder, expected.example);
        if (format === 0) {
          assert.ok(draft.startsWith(expected.subject + '\n\n' + expected.greeting + '\n\n'));
          assert.ok(draft.endsWith(expected.name));
        } else {
          assert.ok(draft.startsWith(expected.starts[stage][format]));
          assert.equal(draft.includes(expected.name), false);
        }
        assert.equal(page.document.documentElement.lang, ui, 'Message choice does not change interface language');
        assert.equal(page.document.querySelector('title').textContent, title);
        assertKitDestination(page);
      }
      assertPrivate(page);
    });
  }

  test(ui + ': project stays literal, copy uses edits, status and reset preserve language choice', async () => {
    const page = visit(pages[ui]);
    const chosen = languages[(languages.indexOf(ui) + 1) % languages.length];
    page.get('lang').value = chosen;
    const project = ' <img src=x onerror=alert(1)> & private@example.test ';
    page.get('job').value = project;
    await page.get('job').fire('input');
    assert.ok(page.get('draft').value.includes(' — ' + project.trim()));
    page.get('format').selectedIndex = 1;
    await page.get('format').fire('input');
    assert.ok(page.get('draft').value.startsWith(project.trim() + ' · '));
    page.get('draft').value = 'My private edited message <script>alert(1)</script>';
    await page.get('draft').fire('input');
    await page.get('copy').fire('click');
    assert.deepEqual(page.copied, [page.get('draft').value]);
    assert.ok(page.get('status').dataset.copied);
    assert.equal(page.get('status').textContent, page.get('status').dataset.copied);
    await page.get('draft').fire('input');
    assert.equal(page.get('status').textContent, '');
    page.get('stage').selectedIndex = 3;
    await page.get('reset').fire('click');
    assert.equal(page.get('lang').value, chosen);
    assert.equal(page.get('stage').selectedIndex, 0);
    assert.equal(page.get('format').selectedIndex, 0);
    assert.equal(page.get('job').value, '');
    assert.ok(page.get('draft').value.startsWith(message[chosen].subject));
    assert.equal(page.get('status').textContent, '');
    assertLabels(page.get('kit'), defaults);
    assertPrivate(page);
  });

  for (const clipboard of ['denied', 'missing']) {
    test(ui + ': ' + clipboard + ' clipboard offers a localized manual copy fallback', async () => {
      const page = visit(pages[ui], {clipboard});
      const draft = page.get('draft').value;
      await page.get('copy').fire('click');
      assert.equal(page.get('draft').value, draft);
      assert.equal(page.get('draft').focused, true);
      assert.equal(page.get('draft').selected, true);
      assert.ok(page.get('status').dataset.copyFallback);
      assert.equal(page.get('status').textContent, page.get('status').dataset.copyFallback);
      assert.deepEqual(page.copied, []);
      assertPrivate(page);
    });
  }
}

for (const variant of [undefined, 'photo', 'freelance', 'es', 'fr', 'nl']) {
  test('quote30/' + (variant || 'default') + ': campaign selects locale and survives interface changes to checkout', () => {
    const labels = campaign(variant);
    const pollution = '&email=private%40example.test&job=private&draft=private&coupon=other&link=other' +
      '&redirect=https%3A%2F%2Fexample.test&gclid=discard&fbclid=discard&utm_term=discard#private';
    const page = visit(pages.en + query(labels) + pollution);
    const expected = ['es', 'fr', 'nl'].includes(variant) ? variant : 'en';
    assert.equal(page.document.documentElement.lang, expected);
    assert.equal(page.get('lang').value, expected);
    assertLabels(page.get('kit'), labels);
    assert.equal(new URL(page.get('kit').href).pathname, '/-zero-cashflow/' + products[expected]);
    for (const url of page.trail) {
      const target = new URL(url);
      assert.equal(target.hash, '');
      assert.equal([...target.searchParams].some(([key]) => !Object.hasOwn(labels, key) && key !== 'lang'), false);
    }
    for (const link of page.document.querySelectorAll('a[data-ui-language]')) {
      assertLabels(link, {...labels, ...(link.dataset.uiLanguage === 'en' ? {lang: 'en'} : {})});
      assert.equal(new URL(link.href).hash, '');
      const next = visit(link.href);
      assert.equal(next.document.documentElement.lang, link.dataset.uiLanguage);
      assert.equal(next.get('lang').value, link.dataset.uiLanguage);
      assertLabels(next.get('kit'), labels);
      assertCheckout(next.get('kit').href, labels);
      assertPrivate(next);
    }
    assertPrivate(page);
  });
}

test('explicit language selection overrides campaign; a locale URL overrides a conflicting campaign', () => {
  for (const ui of languages) for (const override of languages) {
    const page = visit(pages[ui] + query({...campaign('fr'), lang: override}));
    assert.equal(page.document.documentElement.lang, override);
    assert.equal(page.get('lang').value, override);
    assertLabels(page.get('kit'), campaign('fr'));
  }
  for (const ui of ['es', 'fr', 'nl']) {
    const page = visit(pages[ui] + query(campaign('nl')));
    assert.equal(page.document.documentElement.lang, ui);
    assert.equal(page.get('lang').value, ui);
    assert.equal(page.trail.length, 0);
  }
});

test('unsupported or duplicate lang cannot override a valid campaign or become a destination', () => {
  for (const bad of ['de', '', 'FR', 'fr-FR', '//example.test', '<script>', 'x'.repeat(100)]) {
    const page = visit(pages.en + query({...campaign('fr'), lang: bad}));
    assert.equal(page.document.documentElement.lang, 'fr');
    assertLabels(page.get('kit'), campaign('fr'));
  }
  for (const duplicate of ['fr', 'en']) {
    const page = visit(pages.en + query({...campaign('fr'), lang: 'en'}) + '&lang=' + duplicate);
    assert.equal(page.document.documentElement.lang, 'fr');
  }
});

test('unknown, missing, malformed or duplicate campaign identities retain safe defaults', () => {
  const cases = [];
  for (const key of ['utm_source', 'utm_campaign']) {
    const missing = new URLSearchParams(campaign('fr')); missing.delete(key); cases.push(missing);
    for (const value of ['', 'unknown', 'person@example.test', 'two words', 'x'.repeat(100), '<script>']) {
      const invalid = new URLSearchParams(campaign('fr')); invalid.set(key, value); cases.push(invalid);
    }
    for (const value of [campaign('fr')[key], 'second']) {
      const duplicate = new URLSearchParams(campaign('fr')); duplicate.append(key, value); cases.push(duplicate);
    }
  }
  for (const parameters of cases) {
    const page = visit(pages.en + '?' + parameters);
    assert.equal(page.document.documentElement.lang, 'en');
    assertLabels(page.get('kit'), defaults);
    assertCheckout(page.get('kit').href, defaults);
  }
});

test('unrecognized or duplicate variant is omitted; medium is always the existing normalized label', () => {
  const params = campaign();
  for (const variant of ['', 'en', 'de', 'person@example.test', 'fr/fr', 'FR', '<script>', 'x'.repeat(100)]) {
    const page = visit(pages.en + query({...params, utm_content: variant, utm_medium: 'untrusted'}));
    assert.equal(page.document.documentElement.lang, 'en');
    assertLabels(page.get('kit'), params);
  }
  for (const suffix of ['&utm_content=fr', '&utm_content=nl']) {
    const page = visit(pages.en + query(campaign('fr')) + suffix);
    assert.equal(page.document.documentElement.lang, 'en');
    assertLabels(page.get('kit'), params);
  }
});

function assertCheckout(productUrl, expected) {
  const location = new URL(productUrl);
  const file = location.pathname.split('/').pop();
  assert.ok(Object.values(products).includes(file), 'Checkout starts on a fixed translated sales page');
  assert.equal(location.origin + location.pathname, base + file);
  assert.equal(location.username + location.password + location.hash, '');
  const product = read(file);
  const match = [...product.matchAll(/<a\b([^>]*)>/g)].map(([, raw]) => attributes(raw))
    .find(attrs => Object.hasOwn(attrs, 'data-follow-up-checkout'));
  assert.ok(match, 'Existing Follow-Up Kit checkout link remains in use');
  assert.equal(match.target, '_blank');
  assert.ok(match.rel.split(/\s+/).includes('noopener'));
  const button = {href: match.href, getAttribute(name) { return this[name] ?? null; }};
  const attempts = [];
  vm.runInNewContext(read('assets/activate-checkout.js'), {
    document: {readyState: 'complete', querySelector: selector =>
      selector === '[data-follow-up-checkout]' ? button : null, querySelectorAll: () => []},
    location, URL, URLSearchParams,
    fetch: (...args) => { attempts.push(args); throw new Error('No live checkout requests'); }
  }, {timeout: 1000});
  const checkout = new URL(button.href);
  assert.equal(checkout.origin, 'https://payhip.com');
  assert.equal(checkout.pathname, '/b/Q6StN');
  assert.equal(checkout.username + checkout.password + checkout.hash, '');
  assertLabels(button, expected);
  assert.deepEqual(attempts, []);
}

test('every translated product checkout discloses that the paid kit remains English', () => {
  for (const [language, file] of Object.entries(products)) {
    const product = read(file);
    const purchase = product.match(/<aside\b[^>]*id="purchase"[^>]*>([\s\S]*?)<\/aside>/);
    assert.ok(purchase, file);
    assert.match(purchase[1].replace(/<[^>]*>/g, ''), productNotice[language], file);
  }
});

test('January reminder retains only its known public labels via free templates, generator and kit', () => {
  const match = read('free-follow-up.html').match(/<a\b[^>]*href="quote-follow-up\.html"[^>]*>/);
  assert.ok(match);
  const attrs = attributes(match[0]);
  assert.ok(Object.hasOwn(attrs, 'data-preserve-campaign'));
  const labels = campaign('january_reply');
  function templateLink(search, raw = attrs.href) {
    const location = new URL('free-follow-up.html' + search, base);
    const link = {getAttribute: key => key === 'href' ? raw : null, href: new URL(raw, location).href};
    const document = {querySelectorAll: selector => selector === 'a[data-preserve-campaign]' ? [link] : []};
    vm.runInNewContext(read('assets/preserve-campaign.js'), {URL, URLSearchParams, location, document});
    return link;
  }
  for (const post of [campaign('cleaning_choice'), {...campaign('new_year_routine'),utm_campaign:'jan27_free_followup'}]) {
    const target = templateLink(query(post)+'&job=private&email=private');
    assertLabels(target, post);
    const generator = visit(target.href);
    assertLabels(generator.get('kit'), post);
    assertCheckout(generator.get('kit').href, post);
    assertPrivate(generator);
    for (const key of Object.keys(post)) assertLabels(templateLink(query(post)+'&'+key+'='+post[key]), {});
    assertLabels(templateLink(query({...post,utm_medium:'paid_social'})), {});
    assertLabels(templateLink(query({...post,utm_content:post.utm_content==='cleaning_choice'?'new_year_routine':'cleaning_choice'})), {});
  }
  const link = templateLink(query(labels) + '&job=private&coupon=bad&email=private&redirect=other');
  assertLabels(link, labels);
  const page = visit(link.href);
  assert.equal(page.document.documentElement.lang, 'en');
  assertLabels(page.get('kit'), labels);
  assertCheckout(page.get('kit').href, labels);
  for (const key of Object.keys(labels)) {
    assertLabels(templateLink(query(labels) + '&' + key + '=' + labels[key]), {});
    assertLabels(templateLink(query({...labels,[key]:'unrelated'})), {});
  }
  for (const raw of ['https://example.test/quote-follow-up.html', 'quote-follow-up.html?foo=1']) {
    assert.equal(templateLink(query(labels), raw).href, new URL(raw, base).href);
  }
  assertPrivate(page);
});

test('paid and organic channels retain only approved labels across language changes and checkout', () => {
  for (const utm_source of ['facebook','instagram','linkedin','pinterest','tiktok','youtube','threads','x','reddit']) {
    for (const utm_medium of ['paid_social','organic_social']) {
      for (const utm_content of ['question_a_nl','example_b_fr','question_a_en','example_b_es']) {
        const labels = {...campaign(utm_content), utm_source, utm_medium};
        // Quote variants can choose the UI language, but Pinterest checkout only accepts the five public pins.
        const checkout = utm_source === 'pinterest' ? {utm_source, utm_medium, utm_campaign: 'quote30'} : labels;
        const page = visit(pages.nl + query(labels) + '&email=private&coupon=bad&fbclid=discard');
        assertLabels(page.get('kit'), labels);
        assertCheckout(page.get('kit').href, checkout);
        for (const link of page.document.querySelectorAll('a[data-ui-language]')) {
          const next = visit(link.href);
          assertLabels(next.get('kit'), labels);
          assertCheckout(next.get('kit').href, checkout);
        }
      }
    }
  }
});
test('Google Ads quote30 keeps its paid label across language changes and checkout (CJR-56)', () => {
  const labels = {utm_source: 'google', utm_medium: 'cpc', utm_campaign: 'quote30'};
  for (const ui of Object.keys(pages)) {
    for (const extra of [{}, {utm_content: 'question_a_nl'}]) {
      const expected = {...labels, ...extra};
      const page = visit(pages[ui] + query(expected) + '&gclid=discard&email=private');
      assert.equal(page.document.documentElement.lang, ui, 'A Google visitor stays on the chosen page language');
      assertLabels(page.get('kit'), expected);
      assertCheckout(page.get('kit').href, expected);
      for (const link of page.document.querySelectorAll('a[data-ui-language]')) {
        const next = visit(link.href);
        assertLabels(next.get('kit'), expected);
        assertCheckout(next.get('kit').href, expected);
      }
      assertPrivate(page);
    }
  }
  assertLabels(visit(pages.en + query({...labels, utm_content: 'ie_tracker'})).get('kit'), labels);
  for (const suffix of ['google&utm_medium=cpc&utm_medium=cpc', 'google&utm_medium=paid_social', 'google&utm_medium=organic',
      'bing&utm_medium=cpc', 'google&utm_medium=cpc&utm_source=google', 'Google&utm_medium=cpc']) {
    assertLabels(visit(pages.en + '?utm_campaign=quote30&utm_source=' + suffix).get('kit'), defaults);
  }
  assertLabels(visit(pages.en + '?utm_source=google&utm_medium=cpc&utm_campaign=other').get('kit'), defaults);
});
test('ambiguous medium and unapproved channels cannot claim paid traffic', () => {
  for (const suffix of ['facebook&utm_medium=paid_social&utm_medium=organic_social',
      'instagram&utm_medium=other','unknown&utm_medium=paid_social','instagram&utm_medium=paid_social&utm_source=x']) {
    const page = visit(pages.en + '?utm_campaign=quote30&utm_source=' + suffix);
    assertLabels(page.get('kit'), defaults);
  }
});

test('homepage links directly to the generator before the directory', () => {
  const home=read('index.html');
  assert.ok(home.slice(home.indexOf('id="start-free"'), home.indexOf('id="directory"')).includes('href="quote-follow-up.html"'));
});

test('share only the public tool in the current language, never the draft or incoming parameters', async () => {
  const tags={utm_source:'visitor_share',utm_medium:'share',utm_campaign:'quote_generator'};
  for (const ui of languages) {
    const page=visit(pages[ui]+'?email=private&job=private#private');
    page.get('draft').value='my private quote';
    page.get('job').value='my private project';
    assert.deepEqual(page.copied,[]);
    await page.get('share-tool').fire('click');
    assert.deepEqual(page.copied,[base+pages[ui]+query(tags)]);
    const recipient=visit(page.copied[0]);
    assertLabels(recipient.get('kit'),tags);
    assertCheckout(recipient.get('kit').href,tags);
    assertPrivate(page);
  }
});

test('Facebook page visitors keep their label from the homepage to every free tool and the kit (CJR-56)', () => {
  const home = read('index.html');
  const marked = [...home.matchAll(/<a\b[^>]*data-preserve-campaign="facebook-page"[^>]*>/g)].map(match => attributes(match[0]).href.replaceAll('&amp;', '&'));
  const free = home.slice(home.indexOf('id="start-free"'), home.indexOf('id="directory"')).split('</section>')[0];
  assert.deepEqual([...free.matchAll(/<a\b[^>]*data-preserve-campaign="facebook-page"[^>]*>/g)].map(m => attributes(m[0]).href.split('?')[0]),
    ['website-auditor.html', 'quote-follow-up.html', 'quickcards-birthday.html', 'chaos-button.html', 'free-follow-up.html']);
  const destinations = ['website-auditor', 'website-fix-checklist', 'product', 'free-follow-up', 'quote-follow-up',
    'quickcards', 'quickcards-birthday', 'quickcards-christmas', 'quickcards-new-year', 'chaos-button'];
  const expected = [...home.matchAll(/<a\b[^>]*>/g)].map(m => attributes(m[0]).href)
    .filter(href => destinations.some(name => new URL(href, base).href.split(/[?#]/)[0] === base + name + '.html'));
  assert.deepEqual(marked, expected, 'all matching navigation, hero, free and shop links are covered');
  for (const campaign of ['free_auditor', 'followup_kit']) {
    assert.ok(marked.includes((campaign === 'free_auditor' ? 'website-auditor' : 'product') +
      '.html?utm_source=homepage&utm_medium=website&utm_campaign=' + campaign));
  }
  assert.equal(home.split('src="assets/preserve-campaign.js"').length, 2);
  const leave = (entry, search) => marked.map(raw => {
    const location = new URL(entry + search, base);
    const link = {getAttribute: key => ({href: raw, 'data-preserve-campaign': 'facebook-page'})[key] ?? null, href: new URL(raw, location).href};
    vm.runInNewContext(read('assets/preserve-campaign.js'), {URL, URLSearchParams, location,
      document: {querySelectorAll: selector => selector === 'a[data-preserve-campaign]' ? [link] : []}});
    return link;
  });
  for (const utm_campaign of ['page_button', 'page_welcome']) {
    const labels = {utm_source: 'facebook', utm_medium: 'organic_social', utm_campaign};
    for (const entry of ['', 'index.html']) {
      const links = leave(entry, query(labels) + '&fbclid=discard&email=private&utm_content=private');
      for (const [i, link] of links.entries()) {
        assertLabels(link, labels);
        assert.doesNotMatch(link.href, /fbclid|private/);
        const target = new URL(link.href), original = new URL(marked[i], base);
        assert.equal(target.origin + target.pathname + target.hash, original.origin + original.pathname + original.hash);
        if (target.pathname.endsWith('/product.html')) assertCheckout(link.href, labels);
      }
      const page = visit(links[marked.indexOf('quote-follow-up.html')].href);
      assertLabels(page.get('kit'), labels);
      assertCheckout(page.get('kit').href, labels);
      for (const link of page.document.querySelectorAll('a[data-ui-language]')) {
        const next = visit(link.href);
        assertLabels(next.get('kit'), labels);
        assertCheckout(next.get('kit').href, labels);
      }
    }
    for (const change of [{utm_source: 'instagram'}, {utm_medium: 'paid_social'}, {utm_campaign: 'other'}]) {
      const links = leave('index.html', query({...labels, ...change}));
      assert.deepEqual(links.map(link => link.href), marked.map(raw => new URL(raw, base).href), 'other campaigns keep the homepage labels');
      assertLabels(visit(pages.en + query({...labels, ...change})).get('kit'), defaults);
    }
  }
});

test('Facebook homepage labels survive the free templates detour, language changes and checkout', () => {
  const templates = read('free-follow-up.html');
  const attrs = attributes(templates.match(/<a\b[^>]*href="quote-follow-up\.html"[^>]*>/)[0]);
  assert.ok(Object.hasOwn(attrs, 'data-preserve-campaign'));
  for (const utm_campaign of ['page_button', 'page_welcome']) {
    const labels = {utm_source: 'facebook', utm_medium: 'organic_social', utm_campaign};
    for (const extra of ['', '&utm_content=private', '&utm_source=facebook']) {
      const location = new URL('free-follow-up.html' + query(labels) + extra, base);
      const link = new Element('a', attrs, location);
      const document = {querySelectorAll: selector => selector === 'a[data-preserve-campaign]' ? [link] : []};
      vm.runInNewContext(read('assets/preserve-campaign.js'), {URL, URLSearchParams, location, document});
      if (extra.startsWith('&utm_source=')) { assertLabels(link, {}); continue; }
      assertLabels(link, labels);
      const page = visit(link.href);
      assertCheckout(page.get('kit').href, labels);
      for (const language of page.document.querySelectorAll('a[data-ui-language]')) {
        assertCheckout(visit(language.href).get('kit').href, labels);
      }
    }
  }
});
