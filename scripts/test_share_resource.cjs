const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const script = fs.readFileSync('assets/share-resource.js', 'utf8');

function setup({ campaign = 'free_follow_up_templates', nativeShare = false, clipboard = true,
  pathname = '/-zero-cashflow/free-follow-up.html', errorLabel } = {}) {
  const record = { url: null, share: null, status: '', fields: [] };
  const status = { set textContent(value) { record.status = value; } };
  const container = {
    querySelector(selector) {
      if (selector === '[data-share-status]') return status;
      if (selector === '[data-share-fallback]') return record.fields[0] || null;
      return null;
    },
    appendChild(field) { record.fields.push(field); }
  };
  const attrs = {
    'data-share-resource': campaign,
    'data-share-title': 'Test free resource',
    'data-share-text': 'Try the resource',
  };
  if (errorLabel !== undefined) attrs['data-error'] = errorLabel;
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
  } else if (clipboard) {
    navigator.clipboard = { writeText: async (url) => { record.url = url; } };
  }
  const sandbox = {
    document: {
      title: 'Test',
      querySelectorAll() { return [button]; },
      createElement(tag) {
        assert.equal(tag, 'input');
        return {
          style: {}, attributes: {}, focusCount: 0, selectCount: 0,
          setAttribute(name, value) { this.attributes[name] = value; },
          focus() { this.focusCount++; },
          select() { this.selectCount++; }
        };
      }
    },
    window: {
      location: {
        pathname,
        origin: 'https://cjrry1984-blip.github.io',
        search: '?customer_email=secret@example.com&job=private-project&draft=private-draft&lang=fr',
        hash: '#private-fragment',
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

const manualRoutes = [
  ['default English', 'free-follow-up.html', 'free_follow_up_templates', 'Copy this link'],
  ['en', 'quote-follow-up.html', 'quote_generator', 'Copy this link'],
  ['nl', 'quote-follow-up-nl.html', 'quote_generator', 'Kopieer deze link'],
  ['fr', 'quote-follow-up-fr.html', 'quote_generator', 'Copiez ce lien'],
  ['es', 'quote-follow-up-es.html', 'quote_generator', 'Copia este enlace']
];
for (const [language, file, campaign, expectedLabel] of manualRoutes) {
  test(language + ': manual sharing exposes a named, reusable public-link field', async () => {
    const html = fs.readFileSync(file, 'utf8');
    const button = html.match(/<button\b[^>]*\bdata-share-resource="[^"]+"[^>]*>/)[0];
    const errorLabel = button.match(/\bdata-error="([^"]*)"/)?.[1];
    const { click, record } = setup({campaign, clipboard: false,
      pathname: '/-zero-cashflow/' + file, errorLabel});
    await click();
    assert.equal(record.fields.length, 1);
    const field = record.fields[0];
    assert.equal(field.type, 'text');
    assert.equal(field.readOnly, true);
    assert.equal(field.attributes['aria-label'], expectedLabel);
    assert.equal(field.focusCount, 1);
    assert.equal(field.selectCount, 1);
    const url = new URL(field.value);
    assert.equal(url.origin, 'https://cjrry1984-blip.github.io');
    assert.equal(url.pathname, '/-zero-cashflow/' + file);
    assert.equal(url.hash, '');
    assert.deepEqual([...url.searchParams.entries()], [
      ['utm_source', 'visitor_share'], ['utm_medium', 'share'], ['utm_campaign', campaign]
    ]);
    assert.doesNotMatch(field.value, /secret|private|customer_email|draft|job=|lang=/);
    assert.equal(record.share, null);
    assert.equal(record.url, null);
    await click();
    assert.equal(record.fields.length, 1, 'Repeated clicks reuse the existing field');
    assert.equal(record.fields[0], field);
    assert.equal(field.attributes['aria-label'], expectedLabel);
    assert.equal(field.focusCount, 2);
    assert.equal(field.selectCount, 2);
  });
}
