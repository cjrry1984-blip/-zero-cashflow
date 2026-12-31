// CJR-63: the receiver must never keep or return a buyer email address.
//
// Every webhook below carries an address. Afterwards the test reads every table
// and view in the database and every response body as raw text, and requires
// that none of the addresses appears anywhere, in any letter case.
// Synthetic fixtures only: no real sale, buyer or Payhip credential is involved.
import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync, readdirSync} from 'node:fs';
import worker, {digest, normalize} from '../worker.mjs';

const DAY = 86400;
const NOW = 20811 * DAY + 37000; // fixed clock: 2026-12-24T10:16:40Z
const migrationDir = new URL('../migrations/', import.meta.url);
const ADDRESSES = ['first.buyer@example.com', 'Second.Buyer@Example.COM', 'refund.only@example.org',
  'replay.other@example.net', 'ignored.basket@example.com', 'invalid.event@example.com', 'x@y.zz'];

function setup() {
  const db = new DatabaseSync(':memory:');
  for (const name of readdirSync(migrationDir).filter(n => n.endsWith('.sql')).sort()) {
    db.exec(readFileSync(new URL(name, migrationDir), 'utf8'));
  }
  const env = {
    PAYHIP_API_KEY: 'fake-test-key', WEBHOOK_TOKEN: 'fake-webhook-token',
    REPORT_TOKEN: 'fake-report-token', ADMIN_TOKEN: 'fake-admin-token',
    PRODUCT_KEYS: 'Q6StN,4YRqo,xCQTj,kh8iA,XSCjA',
    DB: {prepare(sql) {
      let args = [];
      return {
        bind(...a) { args = a; return this; },
        async run() { return {meta: {changes: Number(db.prepare(sql).run(...args).changes)}}; },
        async first() { return db.prepare(sql).get(...args) ?? null; },
        async all() { return {results: db.prepare(sql).all(...args)}; }
      };
    }}
  };
  return {db, env};
}
async function sale(overrides = {}) {
  return {id: 'sale-1', type: 'paid', date: NOW - 4 * DAY, price: 1799, currency: 'USD',
    email: ADDRESSES[0], unconsented_from_emails: false, items: [{product_key: 'Q6StN'}],
    signature: await digest('fake-test-key'), ...overrides};
}
const hook = body => new Request('https://test/webhook?token=fake-webhook-token',
  {method: 'POST', body: JSON.stringify(body)});
const admin = (path, body, token = 'fake-admin-token') => new Request('https://test' + path, {
  method: body === undefined ? 'GET' : 'POST', headers: {authorization: 'Bearer ' + token},
  body: body === undefined ? undefined : JSON.stringify(body)});

// Everything stored, as text: every row of every table and view.
function storedText(db) {
  const objects = db.prepare("SELECT name FROM sqlite_master WHERE type IN ('table','view') ORDER BY name").all();
  assert.ok(objects.some(o => o.name === 'events') && objects.some(o => o.name === 'followups_due'));
  return objects.map(({name}) => name + ':' + JSON.stringify(db.prepare(`SELECT * FROM "${name}"`).all())).join('\n');
}
const leaks = text => ADDRESSES.filter(a => text.toLowerCase().includes(a.toLowerCase()));

test('normalize never returns a buyer email, also for a valid address', () => {
  const p = {id: 'n-1', type: 'paid', date: NOW - DAY, price: 100, currency: 'EUR',
    email: ADDRESSES[0], unconsented_from_emails: false, items: [{product_key: 'Q6StN'}]};
  const row = normalize(p, ['Q6StN'], NOW);
  assert.equal(row.email, null);
  assert.equal(row.opted_out, 0);
  assert.deepEqual(leaks(JSON.stringify(row)), []);
});

test('no sent address is kept in the database or returned by any endpoint', async t => {
  t.mock.method(Date, 'now', () => NOW * 1000);
  const {db, env} = setup();
  const responses = [];
  const send = async (request, expected) => {
    const response = await worker.fetch(request, env);
    const text = await response.text();
    responses.push(text);
    if (expected) assert.equal(JSON.parse(text).status ?? JSON.parse(text).error, expected, text);
    return JSON.parse(text);
  };
  await send(hook(await sale({id: 'a', email: ADDRESSES[0]})), 'recorded');
  await send(hook(await sale({id: 'b', email: ADDRESSES[1], unconsented_from_emails: true, date: NOW - 5 * DAY})), 'recorded');
  await send(hook(await sale({id: 'c', email: ADDRESSES[6], currency: 'EUR', price: 0})), 'recorded');
  await send(hook(await sale({id: 'a', type: 'refunded', email: ADDRESSES[2],
    date_refunded: NOW - 3600, amount_refunded: 500})), 'recorded');
  await send(hook(await sale({id: 'a', email: ADDRESSES[3], price: 1})), 'duplicate');
  await send(hook(await sale({id: 'd', email: ADDRESSES[4], items: [{product_key: 'untracked'}]})), 'ignored');
  await send(hook(await sale({id: 'e', email: ADDRESSES[5], currency: 'usd'})), 'Invalid event');
  const queue = await send(admin('/followups'));
  assert.deepEqual(queue, {items: [], limit: 100});
  assert.deepEqual(await send(admin('/followups/done', {event_key: 'paid:c'})), {updated: 1});
  const report = await send(admin('/report', undefined, 'fake-report-token'));
  assert.equal(report.followups_due, 0);
  await send(new Request('https://test/health'), 'ready');
  await worker.scheduled({scheduledTime: NOW * 1000}, env);

  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM events').get().n, 4);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM events WHERE email IS NOT NULL').get().n, 0);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM followups_due').get().n, 0);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM daily_reports').get().n, 1);
  // The consent flag is still stored as before; only the address is gone.
  assert.deepEqual(db.prepare("SELECT event_key,opted_out FROM events WHERE type='paid' ORDER BY event_key").all()
    .map(r => [r.event_key, r.opted_out]), [['paid:a', 0], ['paid:b', 1], ['paid:c', 0]]);
  assert.deepEqual(leaks(storedText(db)), [], 'stored data must not contain a buyer address');
  assert.deepEqual(leaks(responses.join('\n')), [], 'responses must not contain a buyer address');
  assert.ok(!/@/.test(storedText(db)), 'no address-like text is stored at all');
});
