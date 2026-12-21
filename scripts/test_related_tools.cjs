'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const ROOT = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(ROOT, 'assets/related-tools.js'), 'utf8');
const pages = [
  'website-auditor.html', 'website-fix-checklist.html', 'quickcards.html',
  'chaos-button.html', 'product.html', 'product-nl.html', 'product-fr.html', 'product-es.html',
  'free-follow-up.html', 'website-review.html',
  ...['birthday', 'thank-you', 'congratulations', 'love', 'get-well',
    'sorry', 'new-baby', 'thinking-of-you', 'christmas', 'new-year'].map(s => 'quickcards-' + s + '.html')
];
const actions = {
  'product-nl.html': 'Bekijk deze optie',
  'product-fr.html': 'Découvrir cette option',
  'product-es.html': 'Explorar esta opción'
};
class FakeElement {
  constructor(tag) {
    this.tagName = tag;
    this.className = '';
    this.children = [];
    this.attributes = Object.create(null);
    this.textContent = '';
    this.id = '';
    this.href = '';
  }
  appendChild(node) { this.children.push(node); return node; }
  setAttribute(name, value) { this.attributes[name] = value; }
}
function flatten(node) { return [node, ...(node.children||[]).flatMap(flatten)]; }
function render(route, query = '') {
  const main = new FakeElement('main');
  const head = new FakeElement('head');
  const location = new URL('https://cjrry1984-blip.github.io/-zero-cashflow/' + route + query);
  const document = {
    querySelector(selector) { return selector === 'main' ? main : null; },
    getElementById(id) { return flatten(main).find(x => x.id === id) || null; },
    createElement(tag) { return new FakeElement(tag); },
    head
  };
  const ctx = { location, document, URL, URLSearchParams };
  vm.runInNewContext(source, ctx, { timeout: 1000 });
  return { ctx, main, head, links: flatten(main).filter(x=>x.tagName==='a') };
}
for (const page of pages) {
  test(page + ' shows three valid, internal, nonblocking next steps', () => {
    const html = fs.readFileSync(path.join(ROOT, page), 'utf8');
    assert.equal(html.split('src="assets/related-tools.js"').length-1, 1);
    const result = render(page);
    assert.equal(result.main.children.length, 1);
    assert.equal(result.links.length, 3);
    assert.equal(result.head.children.length, 1);
    assert.equal(result.head.children[0].href,'assets/related-tools.css');
    const titles = flatten(result.main).filter(node => node.tagName === 'h3').map(node => node.textContent);
    for (const [index, link] of result.links.entries()) {
      const url = new URL(link.href);
      assert.equal(url.origin,'https://cjrry1984-blip.github.io');
      assert.ok(url.pathname.startsWith('/-zero-cashflow/'));
      assert.ok(link.attributes['aria-label'].length > 8);
      assert.equal(link.textContent, actions[page] || 'Explore this option');
      assert.ok(link.attributes['aria-label'].startsWith(link.textContent),
        'Speech users can activate the link using its visible localized text');
      assert.ok(link.attributes['aria-label'].includes(titles[index]),
        'The accessible name also identifies the specific destination');
    }
    vm.runInNewContext(source, result.ctx, { timeout: 1000 });
    assert.equal(result.main.children.length, 1, 're-running must not duplicate UI');
  });
}
test('preserves only valid, uniquely-occurring public campaign labels', () => {
  const {links} = render('product.html',
    '?utm_source=facebook&utm_medium=organic_social&utm_campaign=dec26_followup&utm_content=one');
  const destination = new URL(links[0].href);
  assert.equal(destination.searchParams.get('utm_source'), 'facebook');
  assert.equal(destination.searchParams.get('utm_campaign'), 'dec26_followup');
  assert.equal(destination.searchParams.get('utm_content'), 'one');
});
test('rejects duplicate or unsafe attribution parameters including personal data', () => {
  const cases = [
    '?utm_source=facebook&utm_source=reddit&utm_medium=organic&utm_campaign=x',
    '?utm_source=test%40example.com&utm_medium=social&utm_campaign=x',
    '?utm_source=facebook&utm_medium=social&utm_campaign=we%20need%20your%20email'
  ];
  for (const q of cases) {
    const {links} = render('free-follow-up.html', q);
    const destination = new URL(links[0].href);
    assert.equal(destination.search, '');
  }
});
test('does nothing on unsupported paths and does not render popups', () => {
  assert.equal(render('index.html').main.children.length, 0);
  assert.equal(render('contact.html').main.children.length, 0);
  const executable = source.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '');
  assert.doesNotMatch(executable, /localStorage|sessionStorage|document\.cookie|window\.open|fetch\(|sendBeacon|analytics\s*\(/i);
});
test('homepage exposes four free paths before the long directory', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.ok(html.indexOf('id="start-free"') > html.indexOf('<main>'));
  assert.ok(html.indexOf('id="start-free"') < html.indexOf('id="directory"'));
  for (const dest of ['website-auditor.html','free-follow-up.html','quickcards-birthday.html','chaos-button.html'])
    assert.ok(html.includes('href="' + dest + '?utm_source=izzopac_home'));
});
test('review fulfils users through intake with email fallback', () => {
  const html=fs.readFileSync(path.join(ROOT,'website-review.html'),'utf8');
  assert.ok(html.includes('href="contact.html#briefing"'));
  assert.ok(html.includes('href="mailto:izzopac-sales@inkboxmail.com?subject='));
  assert.match(html,/form only opens your email app/);
});
