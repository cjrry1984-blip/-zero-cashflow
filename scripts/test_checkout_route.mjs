import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../assets/activate-checkout.js', import.meta.url), 'utf8');
const config = {
  quickcards: {status: 'verified', url: 'https://payhip.com/b/fixture-cards'},
  website_playbook: {status: 'verified', url: 'https://payhip.com/b/fixture-playbook'},
  chaos_premium: {status: 'verified', url: 'https://payhip.com/b/fixture-chaos'}
};
const playbookKey = 'website_playbook';
const playbook = config[playbookKey];

async function simulate({
  key = playbookKey,
  search = '',
  page = 'website-auditor.html',
  getResponse = async () => ({ok: true, json: async () => config})
} = {}) {
  const button = {
    dataset: {productCheckout: key},
    href: config[key].url,
    hidden: false,
    getAttribute(name) { return this[name] ?? null; }
  };
  const notice = {hidden: true, textContent: ''};
  const document = {
    readyState: 'complete',
    querySelectorAll(selector) {
      return selector === '[data-product-checkout]' ? [button] : [];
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
