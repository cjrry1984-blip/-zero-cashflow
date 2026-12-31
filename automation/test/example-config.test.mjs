// The example Worker configuration must list the same products as the receiver tests (CJR-123).
//
// The live receiver filters sales by PRODUCT_KEYS. If someone later deploys from an
// outdated example, a sale of a missing product is silently ignored. These checks keep
// wrangler.example.toml, the comment above its list and the receiver test fixtures in step.
// They only read files in this repository: no deployment, no network, no real sale.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import {configuredProductKeys} from '../worker.mjs';

const testDir = new URL('./', import.meta.url);
const exampleUrl = new URL('../wrangler.example.toml', import.meta.url);
const NUMBER_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];

function exampleList(text = readFileSync(exampleUrl, 'utf8')) {
  const lines = text.split(/\r?\n/);
  const at = lines.flatMap((line, i) => (/^\s*PRODUCT_KEYS\s*=/.test(line) ? [i] : []));
  assert.equal(at.length, 1, 'wrangler.example.toml must set PRODUCT_KEYS exactly once');
  const match = lines[at[0]].match(/^\s*PRODUCT_KEYS\s*=\s*"([^"]*)"\s*$/);
  assert.ok(match, 'PRODUCT_KEYS in wrangler.example.toml must be one plain quoted string');
  return {raw: match[1], comment: at[0] > 0 ? lines[at[0] - 1] : ''};
}

// The receiver tests build one full environment (with WEBHOOK_TOKEN) per file.
// Deliberately malformed lists in single tests are assigned elsewhere and are not matched.
function fixtureLists() {
  const found = [];
  for (const name of readdirSync(testDir).filter(n => n.endsWith('.test.mjs')).sort()) {
    const source = readFileSync(new URL(name, testDir), 'utf8');
    for (const m of source.matchAll(/WEBHOOK_TOKEN[^;]*?PRODUCT_KEYS\s*:\s*'([^']*)'/g)) {
      found.push({name, raw: m[1]});
    }
  }
  return found;
}

test('the example sets one plain product list that the receiver accepts unchanged', () => {
  const {raw} = exampleList();
  const keys = raw.split(',');
  assert.ok(keys.length > 0 && raw.length > 0, 'the example list is empty');
  assert.deepEqual(configuredProductKeys({PRODUCT_KEYS: raw}), keys,
    'the receiver would trim, drop or reject part of the example list');
});

test('the receiver test fixtures use exactly the example list', () => {
  const {raw} = exampleList();
  const fixtures = fixtureLists();
  assert.ok(fixtures.length >= 3, `expected the receiver fixtures in at least three test files, found ${fixtures.length}`);
  for (const fixture of fixtures) {
    assert.deepEqual(fixture.raw.split(','), raw.split(','),
      `${fixture.name} tests with a different product list than wrangler.example.toml`);
  }
});

test('the comment above the example list states the same number of products', () => {
  const {raw, comment} = exampleList();
  const words = comment.toLowerCase().match(/\b[a-z]+\b/g) ?? [];
  const stated = words.filter(word => NUMBER_WORDS.includes(word));
  const digits = comment.match(/\b\d+\b/g) ?? [];
  assert.ok(comment.trim().startsWith('#'), 'expected a comment line directly above PRODUCT_KEYS');
  assert.ok(stated.length + digits.length > 0, 'the comment above PRODUCT_KEYS should say how many products it lists');
  const count = raw.split(',').length;
  for (const word of stated) assert.equal(NUMBER_WORDS.indexOf(word), count, `comment says "${word}", list has ${count}`);
  for (const digit of digits) assert.equal(Number(digit), count, `comment says ${digit}, list has ${count}`);
});

test('the reader finds an outdated list and its comment, and rejects a doubled or non-string list', () => {
  const drifted = 'name = "x"\n[vars]\n# All four storefront products.\nPRODUCT_KEYS = "Q6StN,4YRqo,xCQTj,kh8iA"\n';
  const {raw, comment} = exampleList(drifted);
  assert.equal(raw, 'Q6StN,4YRqo,xCQTj,kh8iA');
  assert.match(comment, /four/);
  assert.throws(() => exampleList('PRODUCT_KEYS = "a"\nPRODUCT_KEYS = "b"\n'), /exactly once/);
  assert.throws(() => exampleList('PRODUCT_KEYS = [ "a" ]\n'), /plain quoted string/);
});
