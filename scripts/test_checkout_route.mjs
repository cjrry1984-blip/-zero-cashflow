import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../assets/activate-checkout.js', import.meta.url), 'utf8');
const config = {
  quickcards: {status: 'verified', url: 'https://payhip.com/b/fixture-cards'},
  website_playbook: {status: 'verified', url: 'https://payhip.com/b/fixture-playbook'},
  review_referral_kit: {status: 'verified', url: 'https://payhip.com/b/fixture-referrals'},
  chaos_premium: {status: 'verified', url: 'https://payhip.com/b/fixture-chaos'}
};
const playbookKey = 'website_playbook';
const playbook = config[playbookKey];

async function simulate({
  key = playbookKey,
  search = '',
  page = 'website-auditor.html',
  href = config[key].url,
  preserveCampaign = false,
  getResponse = async () => ({ok: true, json: async () => config})
} = {}) {
  const button = {
    dataset: {productCheckout: key},
    href,
    hidden: false,
    getAttribute(name) {
      if (name === 'data-checkout-campaign') return preserveCampaign ? '' : null;
      return this[name] ?? null;
    },
    hasAttribute(name) { return name === 'data-checkout-campaign' && preserveCampaign; }
  };
  const notice = {hidden: true, textContent: ''};
  const document = {
    readyState: 'complete',
    querySelectorAll(selector) {
      if (selector === '[data-product-checkout]') return [button];
      if (selector === '[data-pending-checkout="' + key + '"]') return [notice];
      return [];
    },
    querySelector(selector) {
      return selector === '[data-pending-checkout="' + key + '"]' ? notice : null;
    }
  };
  const requests = [];
  const fetch = (url, {cache}) => {
    requests.push({url, cache});
    return getResponse();
  };
  const location = new URL('https://izzopac.test/' + page + search);
  vm.runInNewContext(source, {document, location, URL, URLSearchParams, fetch}, {
    filename: 'activate-checkout.js'
  });
  assert.equal(button.hidden, true, 'A static checkout link must stay hidden while fetching');
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(requests, [{url: 'data/checkout-links.json', cache: 'no-store'}]);
  return {button, notice};
}

function assertOpenCheckout({button, notice}, key, labels) {
  assert.equal(button.hidden, false);
  assert.equal(notice.hidden, true);
  assert.equal(button.target, '_blank');
  assert.ok(button.rel.split(/\s+/).includes('noopener'));
  assert.ok(button.rel.split(/\s+/).includes('noreferrer'));

  const target = new URL(button.href);
  const productPath = new URL(config[key].url).pathname;
  assert.equal(target.origin, 'https://payhip.com');
  assert.equal(target.username + target.password, '');
  if (target.pathname === '/buy') {
    assert.deepEqual(target.searchParams.getAll('link'), [productPath.split('/')[2]]);
    target.searchParams.delete('link');
  } else {
    assert.equal(target.pathname, productPath);
  }
  assert.deepEqual([...target.searchParams].sort(), Object.entries(labels).sort());
}

const routes = [
  ['review_referral_kit', 'izzopac_homepage', 'review_referral_kit'],
  ['quickcards', 'izzopac_quickcards', 'quickcards'],
  [playbookKey, 'izzopac_auditor', 'free_website_audit'],
  ['chaos_premium', 'izzopac_chaos', 'chaos_premium']
];
for (const [key, sourceLabel, campaign] of routes) {
  test(key + ' activates a verified route with its default labels', async () => {
    assertOpenCheckout(await simulate({key}), key, {
      utm_source: sourceLabel, utm_medium: 'website', utm_campaign: campaign
    });
  });
}

test('forwards safe photographer labels and excludes unrelated query parameters', async () => {
  const search = '?utm_source=photography_checklist&utm_medium=website&' +
    'utm_campaign=photographer_booking_flow&utm_content=booking-a&' +
    'utm_term=ignored&gclid=ignored&coupon=ignored&link=ignored';
  assertOpenCheckout(await simulate({search}), playbookKey, {
    utm_source: 'photography_checklist', utm_medium: 'website',
    utm_campaign: 'photographer_booking_flow', utm_content: 'booking-a'
  });
});

test('preserves another safe campaign and replaces invalid labels with safe defaults', async () => {
  const search = '?utm_campaign=other&utm_source=person%40example.org&' +
    'utm_medium=two+words&utm_content=' + 'x'.repeat(81);
  assertOpenCheckout(await simulate({search}), playbookKey, {
    utm_source: 'izzopac_auditor', utm_medium: 'website', utm_campaign: 'other'
  });
});

const configurationResponse = entries => async () => ({ok: true, json: async () => entries});
const scenarios = [
  ['network error', async () => { throw new Error('offline'); }],
  ['HTTP error', async () => ({ok: false, json: async () => config})],
  ['invalid JSON', async () => ({ok: true, json: async () => { throw new SyntaxError('invalid JSON'); }})],
  ['missing entry', configurationResponse({})],
  ['pending entry with a stale URL', configurationResponse({[playbookKey]: {...playbook, status: 'pending'}})],
  ['unknown status', configurationResponse({[playbookKey]: {...playbook, status: 'draft'}})]
];
const invalidUrls = [
  ['empty URL', ''],
  ['HTTP URL', 'http://payhip.com/b/fixture-playbook'],
  ['lookalike host', 'https://payhip.com.example.org/b/fixture-playbook'],
  ['nonstandard port', 'https://payhip.com:8443/b/fixture-playbook'],
  ['embedded credentials', 'https://user:password@payhip.com/b/fixture-playbook'],
  ['non-product path', 'https://payhip.com/Izzopac'],
  ['invalid product path', 'https://payhip.com/b/fixture-playbook/extra'],
  ['direct checkout without a product', 'https://payhip.com/buy']
];
for (const [label, url] of invalidUrls) {
  scenarios.push([label, configurationResponse({[playbookKey]: {status: 'verified', url}})]);
}
for (const [label, getResponse] of scenarios) {
  test('keeps checkout hidden after ' + label, async () => {
    const {button, notice} = await simulate({getResponse});
    assert.equal(button.hidden, true);
    assert.equal(notice.hidden, false);
    assert.match(notice.textContent, /temporarily unavailable/i);
  });
}

// The Follow-Up Kit uses its own static checkout element instead of the JSON route.
function simulateFollowUp(search = '', page = 'product.html') {
  const html = readFileSync(new URL('../' + page, import.meta.url), 'utf8');
  const link = html.match(/<a\b(?=[^>]*\bdata-follow-up-checkout\b)[^>]*\bhref="([^"]+)"/);
  assert.ok(link, page + ': static Follow-Up checkout exists');
  const button = {
    href: link[1],
    getAttribute(name) { return this[name] ?? null; }
  };
  const document = {
    readyState: 'complete',
    querySelector(selector) {
      return selector === '[data-follow-up-checkout]' ? button : null;
    },
    querySelectorAll() { return []; }
  };
  const requests = [];
  vm.runInNewContext(source, {
    document, location: new URL('https://izzopac.test/' + page + search),
    URL, URLSearchParams,
    fetch(...args) { requests.push(args); }
  });
  assert.deepEqual(requests, [], 'Follow-Up Kit must not fetch checkout configuration');
  const target = new URL(button.href);
  assert.equal(target.origin, 'https://payhip.com');
  assert.equal(target.pathname, '/b/Q6StN');
  assert.equal([...target.searchParams].length, new Set(target.searchParams.keys()).size, 'Checkout never emits duplicate labels');
  return Object.fromEntries(target.searchParams);
}

test('Follow-Up Kit supplies default checkout labels', () => {
  assert.deepEqual(simulateFollowUp(), {
    utm_source: 'izzopac_followup', utm_medium: 'website',
    utm_campaign: 'followup_kit'
  });
});

test('Follow-Up Kit forwards safe labels but not unrelated incoming parameters', () => {
  assert.deepEqual(simulateFollowUp('?utm_source=partner&utm_medium=email&utm_campaign=winter&utm_content=a&gclid=ignored&coupon=ignored'), {
    utm_source: 'partner', utm_medium: 'email', utm_campaign: 'winter', utm_content: 'a'
  });
});

test('Follow-Up Kit replaces invalid labels and omits an oversized content label', () => {
  assert.deepEqual(simulateFollowUp('?utm_source=bad%40example.test&utm_medium=two+words&utm_campaign=safe&utm_content=' + 'x'.repeat(81)), {
    utm_source: 'izzopac_followup', utm_medium: 'website', utm_campaign: 'safe'
  });
});

test('checklist uses guarded route and preserves its own default attribution', async () => {
  assertOpenCheckout(await simulate({page:'website-fix-checklist.html'}), playbookKey, {
    utm_source:'free_checklist',utm_medium:'website',utm_campaign:'checklist_to_playbook'
  });
  assertOpenCheckout(await simulate({page:'website-fix-checklist.html',search:'?utm_source=facebook&utm_medium=social&utm_campaign=photographer_booking_flow&utm_content=a'}),playbookKey,{
    utm_source:'facebook',utm_medium:'social',utm_campaign:'photographer_booking_flow',utm_content:'a'
  });
  const result = await simulate({page:'website-fix-checklist.html',getResponse:async()=>{throw Error('offline')}});
  assert.equal(result.button.hidden,true);assert.equal(result.notice.hidden,false);
});

const allCheckoutRoutes = [
  ...['product.html', 'product-nl.html', 'product-fr.html', 'product-es.html'].map(page =>
    ({page, key: 'followup_kit', source: 'izzopac_followup', campaign: 'followup_kit'})),
  {page: 'index.html', key: 'review_referral_kit', source: 'izzopac_homepage', campaign: 'review_referral_kit'},
  {page: 'quickcards.html', key: 'quickcards', source: 'izzopac_quickcards', campaign: 'quickcards'},
  {page: 'chaos-button.html', key: 'chaos_premium', source: 'izzopac_chaos', campaign: 'chaos_premium'},
  {page: 'website-auditor.html', key: 'website_playbook', source: 'izzopac_auditor', campaign: 'free_website_audit'},
  {page: 'website-fix-checklist.html', key: 'website_playbook', source: 'free_checklist', campaign: 'checklist_to_playbook'}
];
const publicLabels = {utm_source: 'facebook', utm_medium: 'paid_social', utm_campaign: 'quote30', utm_content: 'question_a_fr'};
const defaultsFor = route => ({utm_source: route.source, utm_medium: 'website', utm_campaign: route.campaign});
async function assertRouteLabels(route, incoming, expected, scenario) {
  const search = '?' + incoming;
  try {
    if (route.key === 'followup_kit') assert.deepEqual(simulateFollowUp(search, route.page), expected);
    else assertOpenCheckout(await simulate({key: route.key, page: route.page, search}), route.key, expected);
  } catch (error) {
    error.message = route.page + ' (' + scenario + '): ' + error.message;
    throw error;
  }
}

test('only the five public Pinterest pins reach either checkout path', async () => {
  for (const pin of ['pin_thanks', 'pin_birthday', 'pin_baby', 'pin_getwell', 'pin_gamenight']) {
    const labels = {utm_source: 'pinterest', utm_medium: 'organic_social',
      utm_campaign: pin === 'pin_gamenight' ? 'chaos_free' : 'quickcards_free', utm_content: pin};
    const search = '?' + new URLSearchParams(labels);
    const key = pin === 'pin_gamenight' ? 'chaos_premium' : 'quickcards';
    assertOpenCheckout(await simulate({key, search}), key, labels);
    assert.deepEqual(simulateFollowUp(search), labels);
  }
});

test('missing, unknown or duplicate Pinterest content cannot fall back to a different pin', async () => {
  const labels = {utm_source: 'pinterest', utm_medium: 'organic_social', utm_campaign: 'quickcards_free'};
  const href = config.quickcards.url + '?utm_content=pin_thanks';
  for (const values of [[], ['pin_unknown'], ['PIN_BABY'], ['private@example.test'],
    ['pin_baby', 'pin_thanks'], ['pin_baby', 'pin_baby']]) {
    const query = new URLSearchParams(labels);
    for (const value of values) query.append('utm_content', value);
    const search = '?' + query;
    assertOpenCheckout(await simulate({key: 'quickcards', search, href, preserveCampaign: true}), 'quickcards', labels);
    assert.deepEqual(simulateFollowUp(search), labels);
  }
  assert.deepEqual(simulateFollowUp('?utm_source=pinterest&utm_source=facebook&utm_content=pin_unknown'),
    {utm_source: 'izzopac_followup', utm_medium: 'website', utm_campaign: 'followup_kit'});
});

test('all checkout routes reject one duplicate label while retaining other valid fields', async () => {
  for (const route of allCheckoutRoutes) for (const key of Object.keys(publicLabels)) {
    const incoming = new URLSearchParams(publicLabels);
    incoming.append(key, 'second');
    const expected = {...publicLabels};
    if (key === 'utm_content') delete expected[key];
    else expected[key] = defaultsFor(route)[key];
    await assertRouteLabels(route, incoming, expected, 'duplicate ' + key);
  }
});

test('duplicate values are rejected even when identical, empty or unsafe in either order', async () => {
  const scenarios = {
    identical: value => [value, value],
    'second empty': value => [value, ''],
    'safe then unsafe': value => [value, 'private@example.test'],
    'unsafe then safe': value => ['private@example.test', value]
  };
  for (const route of allCheckoutRoutes) for (const [scenario, values] of Object.entries(scenarios)) {
    const incoming = new URLSearchParams();
    for (const [key, value] of Object.entries(publicLabels)) for (const entry of values(value)) incoming.append(key, entry);
    await assertRouteLabels(route, incoming, defaultsFor(route), scenario);
  }
});

test('duplicate photographer campaign cannot re-enter through the fallback branch', async () => {
  for (const route of allCheckoutRoutes) {
    const incoming = new URLSearchParams({utm_campaign: 'photographer_booking_flow'});
    incoming.append('utm_campaign', '');
    await assertRouteLabels(route, incoming, defaultsFor(route), 'duplicate photographer campaign');
  }
});

test('all checkout routes keep the 80-character label boundary and omit private parameters', async () => {
  for (const route of allCheckoutRoutes) for (const size of [80, 81]) {
    const expected = Object.fromEntries(Object.keys(publicLabels).map(key => [key, 'A'.repeat(size)]));
    const incoming = new URLSearchParams({...expected, email: 'private@example.test', job: 'PRIVATE_PROJECT',
      draft: 'PRIVATE_DRAFT', gclid: 'PRIVATE_CLICK', fbclid: 'PRIVATE_CLICK', redirect: 'https://example.test', coupon: 'PRIVATE'});
    await assertRouteLabels(route, incoming, size === 80 ? expected : defaultsFor(route), size + '-character labels');
  }
});

// Read the real storefront markup so missing guards and duplicate product links
// cannot be hidden by a synthetic single-button fixture. Browser tests cover CSS.
const storefrontRoutes = {
  'index.html': [
    {key: 'chaos_premium', source: 'izzopac_homepage', campaign: 'chaos_premium'},
    {key: 'quickcards', source: 'izzopac_homepage', campaign: 'quickcards_shop'},
    {key: 'website_playbook', source: 'izzopac_homepage', campaign: 'website_playbook_shop'},
    {key: 'review_referral_kit', source: 'izzopac_homepage', campaign: 'review_referral_kit'},
    {key: 'chaos_premium', source: 'izzopac_shop', campaign: 'chaos_premium'}
  ],
  'start.html': [
    {key: 'chaos_premium', source: 'social_hub', campaign: 'chaos_premium'},
    {key: 'website_playbook', source: 'social_hub', campaign: 'website_playbook'}
  ]
};
const liveConfig = JSON.parse(readFileSync(new URL('../data/checkout-links.json', import.meta.url), 'utf8'));
const publicProductPaths = {quickcards: '/b/4YRqo', website_playbook: '/b/xCQTj', chaos_premium: '/b/kh8iA', review_referral_kit: '/b/XSCjA'};
const freePaths = {
  'index.html': ['website-auditor.html', 'quote-follow-up.html', 'quickcards-birthday.html',
    'chaos-button.html', 'free-follow-up.html', 'website-fix-checklist.html', 'tools/roi-calculator.html'],
  'start.html': ['chaos-button.html', 'quickcards-birthday.html', 'website-fix-checklist.html']
};
const flush = () => new Promise(resolve => setImmediate(resolve));
const decodeHTML = value => value.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'");

function readStorefront(page) {
  const html = readFileSync(new URL('../' + page, import.meta.url), 'utf8');
  const nodes = [...html.matchAll(/<([a-z][\w-]*)\b([^>]*?)>/gi)].map(match => {
    const attrs = Object.fromEntries([...match[2].matchAll(/([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)]
      .map(attribute => [attribute[1], decodeHTML(attribute[2] ?? attribute[3] ?? attribute[4] ?? '')]));
    const node = {
      tagName: match[1].toLowerCase(),
      attrs,
      dataset: Object.fromEntries(Object.entries(attrs).filter(([key]) => key.startsWith('data-'))
        .map(([key, value]) => [key.slice(5).replace(/-([a-z])/g, (_, letter) => letter.toUpperCase()), value])),
      href: attrs.href,
      hidden: Object.hasOwn(attrs, 'hidden'),
      target: attrs.target,
      rel: attrs.rel,
      textContent: decodeHTML(html.slice(match.index + match[0].length).split('</' + match[1] + '>')[0].replace(/<[^>]*>/g, '')),
      getAttribute(name) {
        if (['href', 'target', 'rel'].includes(name)) return this[name] ?? null;
        return Object.hasOwn(this.attrs, name) ? this.attrs[name] : null;
      },
      hasAttribute(name) { return Object.hasOwn(this.attrs, name); }
    };
    return node;
  });
  const buttons = nodes.filter(node => node.hasAttribute('data-product-checkout'));
  const notices = nodes.filter(node => node.hasAttribute('data-pending-checkout'));
  const otherLinks = nodes.filter(node => node.tagName === 'a' && !node.hasAttribute('data-product-checkout'));
  const linkSnapshot = () => otherLinks.map(({href, textContent, hidden}) => ({href, textContent, hidden}));
  const originalLinks = linkSnapshot();
  assert.deepEqual(buttons.map(button => button.dataset.productCheckout), storefrontRoutes[page].map(route => route.key));
  assert.deepEqual(notices.map(node => node.dataset.pendingCheckout).sort(), buttons.map(button => button.dataset.productCheckout).sort());
  for (const [index, button] of buttons.entries()) {
    assert.equal(button.tagName, 'a', page + ': checkout remains an anchor');
    assert.equal(button.hidden, true, page + ': checkout starts hidden even without JavaScript');
    assert.equal(button.hasAttribute('data-checkout-campaign'), true, page + ': link-specific campaigns are explicit');
    assert.deepEqual(Object.fromEntries(new URL(button.href).searchParams), defaultsFor(storefrontRoutes[page][index]));
  }
  for (const path of freePaths[page]) assert.ok(otherLinks.some(link =>
    new URL(link.href, 'https://izzopac.test/').pathname === '/' + path && !link.hidden), page + ': visible free route ' + path);
  return {html, nodes, buttons, notices, otherLinks, page, assertOtherLinksUnchanged() { assert.deepEqual(linkSnapshot(), originalLinks); }};
}

function bootStorefront({page, search = '', getResponse = configurationResponse(liveConfig), readyState = 'complete', mutate} = {}) {
  const fixture = readStorefront(page);
  if (mutate) mutate(fixture);
  const listeners = [];
  const document = {
    readyState,
    querySelectorAll(selector) {
      if (selector === '[data-product-checkout]') return fixture.buttons;
      const notice = selector.match(/^\[data-pending-checkout="([^"]+)"\]$/);
      return notice ? fixture.notices.filter(node => node.dataset.pendingCheckout === notice[1]) : [];
    },
    querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; },
    addEventListener(event, callback, options) { listeners.push({event, callback, options}); }
  };
  const requests = [];
  vm.runInNewContext(source, {
    document, location: new URL('https://izzopac.test/' + page + search), URL, URLSearchParams,
    fetch(url, options) { requests.push({url, options}); return getResponse(); }
  }, {filename: 'activate-checkout.js'});
  for (const button of fixture.buttons) assert.equal(button.hidden, true, page + ': checkout remains hidden while loading');
  return {...fixture, requests, listeners};
}

function assertStorefrontOpen(fixture, labelsFor = defaultsFor) {
  assert.equal(fixture.requests.length, 1, 'Fetch configuration once per page, including repeated products');
  assert.equal(fixture.requests[0].url, 'data/checkout-links.json');
  assert.equal(fixture.requests[0].options.cache, 'no-store');
  for (const [index, button] of fixture.buttons.entries()) {
    const route = storefrontRoutes[fixture.page][index];
    assert.equal(button.hidden, false);
    assert.equal(button.target, '_blank');
    assert.ok(button.rel.split(/\s+/).includes('noopener'));
    assert.ok(button.rel.split(/\s+/).includes('noreferrer'));
    const target = new URL(button.href);
    assert.equal(target.origin, 'https://payhip.com');
    assert.equal(target.pathname, publicProductPaths[route.key]);
    assert.equal(target.username + target.password + target.hash, '');
    assert.deepEqual([...target.searchParams].sort(), Object.entries(labelsFor(route)).sort());
  }
  for (const notice of fixture.notices) assert.equal(notice.hidden, true, 'Every notice is hidden after success');
  fixture.assertOtherLinksUnchanged();
}

function assertStorefrontClosed(fixture) {
  for (const button of fixture.buttons) assert.equal(button.hidden, true);
  for (const notice of fixture.notices) {
    assert.equal(notice.hidden, false, 'Every unavailable route has a visible notice');
    assert.match(notice.textContent, /temporarily unavailable/i);
  }
  fixture.assertOtherLinksUnchanged();
}

for (const page of Object.keys(storefrontRoutes)) {
  test(page + ' activates every real checkout with its original campaign and price text', async () => {
    const fixture = bootStorefront({page});
    const originalText = fixture.buttons.map(button => button.textContent);
    await flush();
    assertStorefrontOpen(fixture);
    assert.deepEqual(fixture.buttons.map(button => button.textContent), originalText);
    if (page === 'index.html') assert.equal(originalText.filter(text => text.includes('€3.49, VAT included where applicable')).length, 2);
    else {
      assert.match(originalText[0], /€3\.49/);
      assert.match(originalText[1], /€9/);
      assert.ok(fixture.otherLinks.some(link => link.textContent.includes('€1.99')));
      assert.match(fixture.html, /Prices above include VAT where applicable; Payhip shows the final total before payment/);
    }
  });

  test(page + ' stays closed before DOM readiness and throughout a delayed configuration response', async () => {
    let respond;
    const pending = new Promise(resolve => { respond = resolve; });
    const fixture = bootStorefront({page, readyState: 'loading', getResponse: () => pending});
    assert.equal(fixture.requests.length, 0);
    assert.equal(fixture.listeners.length, 1);
    assert.equal(fixture.listeners[0].event, 'DOMContentLoaded');
    assert.equal(fixture.listeners[0].options.once, true);
    fixture.listeners[0].callback();
    await flush();
    for (const button of fixture.buttons) assert.equal(button.hidden, true);
    fixture.assertOtherLinksUnchanged();
    respond({ok: true, json: async () => liveConfig});
    await flush();
    assertStorefrontOpen(fixture);
  });

  test(page + ' fails closed for unavailable or malformed configuration', async () => {
    const failures = [
      async () => { throw Error('offline'); },
      async () => ({ok: false, json: async () => liveConfig}),
      async () => ({ok: true, json: async () => { throw SyntaxError('bad JSON'); }}),
      ...[{}, null, [], 'invalid', 42].map(configurationResponse)
    ];
    for (const getResponse of failures) {
      const fixture = bootStorefront({page, getResponse});
      await flush();
      assertStorefrontClosed(fixture);
    }
  });

  test(page + ' isolates missing, pending and invalid products while keeping verified products usable', async () => {
    for (const key of new Set(storefrontRoutes[page].map(route => route.key))) {
      for (const replacement of [undefined, null, {status: 'pending', url: liveConfig[key].url},
        {status: 'verified', url: 'https://payhip.com.example.test/b/wrong'}]) {
        const fixture = bootStorefront({page, getResponse: configurationResponse({...liveConfig, [key]: replacement})});
        await flush();
        for (const button of fixture.buttons) assert.equal(button.hidden, button.dataset.productCheckout === key);
        for (const notice of fixture.notices) assert.equal(notice.hidden, notice.dataset.pendingCheckout !== key);
        fixture.assertOtherLinksUnchanged();
      }
    }
  });

  test(page + ' forwards safe incoming campaigns and removes every unrelated query and fragment', async () => {
    const query = new URLSearchParams({...publicLabels, email: 'private@example.test', job: 'PRIVATE_JOB',
      draft: 'PRIVATE_DRAFT', utm_term: 'PRIVATE_TERM', redirect: 'https://example.test', coupon: 'PRIVATE', gclid: 'PRIVATE', fbclid: 'PRIVATE'});
    const dirtyConfig = Object.fromEntries(Object.entries(liveConfig).map(([key, entry]) => [key, {
      ...entry, url: entry.url + '?email=PRIVATE&coupon=PRIVATE&redirect=https%3A%2F%2Fexample.test&utm_content=PRIVATE#PRIVATE'
    }]));
    const fixture = bootStorefront({page, search: '?' + query + '#PRIVATE', getResponse: configurationResponse(dirtyConfig)});
    await flush();
    assertStorefrontOpen(fixture, () => publicLabels);
  });

  test(page + ' rejects duplicate campaign fields individually without discarding other valid labels', async () => {
    for (const key of Object.keys(publicLabels)) for (const duplicate of ['second', '', publicLabels[key], 'private@example.test']) {
      const incoming = new URLSearchParams(publicLabels);
      incoming.append(key, duplicate);
      const fixture = bootStorefront({page, search: '?' + incoming});
      await flush();
      assertStorefrontOpen(fixture, route => {
        const expected = {...publicLabels};
        if (key === 'utm_content') delete expected[key];
        else expected[key] = defaultsFor(route)[key];
        return expected;
      });
    }
  });

  test(page + ' applies the 80-character limit and rejects unsafe campaign labels', async () => {
    for (const value of ['A'.repeat(80), 'A'.repeat(81), '', 'two words', 'private@example.test', 'a/b', '<script>', 'café']) {
      const labels = Object.fromEntries(Object.keys(publicLabels).map(key => [key, value]));
      const fixture = bootStorefront({page, search: '?' + new URLSearchParams(labels)});
      await flush();
      assertStorefrontOpen(fixture, value === 'A'.repeat(80) ? () => labels : defaultsFor);
    }
  });

  test(page + ' validates link-specific defaults and never copies arbitrary static query data', async () => {
    const fixture = bootStorefront({page, mutate({buttons}) {
      for (const button of buttons) {
        const target = new URL(button.href);
        target.search = '?utm_source=bad%40example.test&utm_medium=two+words&utm_campaign=first&utm_campaign=second&utm_content=bad%2Fcontent&email=PRIVATE&redirect=PRIVATE';
        target.hash = 'PRIVATE';
        button.href = target.href;
      }
    }});
    await flush();
    assertStorefrontOpen(fixture, route => {
      const existing = routes.find(([key]) => key === route.key);
      return {utm_source: existing[1], utm_medium: 'website', utm_campaign: existing[2]};
    });
  });
}

test('existing product routes do not opt into different static campaign defaults', async () => {
  assertOpenCheckout(await simulate({key: 'chaos_premium', href: config.chaos_premium.url + '?utm_source=chaos_free&utm_campaign=old'}), 'chaos_premium', {
    utm_source: 'izzopac_chaos', utm_medium: 'website', utm_campaign: 'chaos_premium'
  });
});
