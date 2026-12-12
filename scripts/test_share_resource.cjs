const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const script = fs.readFileSync('assets/share-resource.js', 'utf8');

function setup({ campaign = 'free_follow_up_templates', nativeShare = false } = {}) {
  const record = { url: null, share: null, status: '' };
  const status = { set textContent(value) { record.status = value; } };
  const container = { querySelector(selector) { return selector === '[data-share-status]' ? status : null; } };
  const attrs = {
    'data-share-resource': campaign,
    'data-share-title': 'Test free resource',
    'data-share-text': 'Try the resource',
  };
  let onClick;
  const button = {
    parentElement: container,
    getAttribute(name) { return attrs[name] ?? null; },
    addEventListener(event, callback) {
      assert.equal(event, 'click');
      onClick = callback;
    },
  };
  const navigator = {};
  if (nativeShare) {
    navigator.share = async (details) => { record.share = details; };
  } else {
    navigator.clipboard = { writeText: async (url) => { record.url = url; } };
  }
  const sandbox = {
    document: { title: 'Test', querySelectorAll() { return [button]; } },
    window: {
      location: {
        pathname: '/-zero-cashflow/free-follow-up.html',
        origin: 'https://cjrry1984-blip.github.io',
        search: '?customer_email=secret@example.com',
      },
    },
    navigator, URL,
  };
  vm.runInNewContext(script, sandbox, { timeout: 1000 });
  assert.equal(typeof onClick, 'function');
  return { click: onClick, record };
}

test('share link has a safe campaign and never copies personal query parameters', async () => {
  const { click, record } = setup();
  await click();
  assert.ok(record.url);
  const url = new URL(record.url);
  assert.equal(url.hostname, 'cjrry1984-blip.github.io');
  assert.equal(url.pathname, '/-zero-cashflow/free-follow-up.html');
  assert.equal(url.searchParams.get('utm_source'), 'visitor_share');
  assert.equal(url.searchParams.get('utm_medium'), 'share');
  assert.equal(url.searchParams.get('utm_campaign'), 'free_follow_up_templates');
  assert.equal(url.searchParams.has('customer_email'), false);
  assert.equal(record.status, 'Share link copied.');
});

test('native share carries only the intended public URL', async () => {
  const { click, record } = setup({ campaign: 'free_website_audit', nativeShare: true });
  await click();
  assert.equal(record.share.title, 'Test free resource');
  assert.equal(record.share.text, 'Try the resource');
  const url = new URL(record.share.url);
  assert.equal(url.searchParams.get('utm_campaign'), 'free_website_audit');
  assert.equal(url.searchParams.has('customer_email'), false);
});

test('invalid campaign is never shared', async () => {
  const { click, record } = setup({ campaign: 'a space & code=1' });
  await click();
  assert.equal(record.url, null);
  assert.equal(record.share, null);
});
