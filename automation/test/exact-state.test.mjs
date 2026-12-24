// Exact end-state checks for the Payhip receiver (CJR-23).
//
// The other receiver tests mostly check status strings and row counts. A count
// can stay correct while the stored values are wrong, so these tests compare the
// complete database state after every request with an independently written
// expectation, and require that rejected or ignored requests change nothing.
// Synthetic fixtures only: no real sale, buyer or Payhip credential is involved.
import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync, readdirSync} from 'node:fs';
import worker, {digest} from '../worker.mjs';

const DAY = 86400;
const NOW = 20811 * DAY + 37000; // fixed clock: 2026-12-24T10:16:40Z
const PERIOD_END = Math.floor(NOW / DAY) * DAY;
const PERIOD_START = PERIOD_END - DAY;
const DRAFT = 'Thank you for choosing an IZZOPAC product. Have you been able to access your purchase? Reply if you need help getting started.';
const migrationDir = new URL('../migrations/', import.meta.url);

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

const plain = rows => rows.map(row => ({...row}));
function snapshot(db) {
  return {
    events: plain(db.prepare('SELECT * FROM events ORDER BY event_key').all()),
    reports: plain(db.prepare('SELECT * FROM daily_reports ORDER BY period_start').all())
  };
}

async function sale(overrides = {}) {
  return {
    id: 'sale-1', type: 'paid', date: NOW - 4 * DAY, price: 1799, currency: 'USD',
    email: 'buyer@example.com', unconsented_from_emails: false,
    items: [{product_key: 'Q6StN'}], signature: await digest('fake-test-key'), ...overrides
  };
}
const hook = (body, token = 'fake-webhook-token') => new Request(
  'https://test/webhook' + (token === null ? '' : '?token=' + token),
  {method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body)});
const admin = (path, body, token = 'fake-admin-token') => new Request('https://test' + path, {
  method: body === undefined ? 'GET' : 'POST',
  headers: {authorization: 'Bearer ' + token},
  body: body === undefined ? undefined : JSON.stringify(body)
});
async function call(env, request) {
  const response = await worker.fetch(request, env);
  return {status: response.status, body: await response.json()};
}
// The row the contract requires for a stored event, written out independently of worker.mjs.
function expectedRow(p, {followup_done = 0} = {}) {
  const paid = p.type === 'paid';
  const occurred = paid ? p.date : p.date_refunded;
  const amount = paid ? p.price : p.amount_refunded;
  return {
    event_key: paid ? 'paid:' + p.id : `refunded:${p.id}:${occurred}:${amount}`,
    transaction_id: p.id, type: p.type, occurred, received: NOW,
    currency: p.currency, amount, email: p.email, opted_out: 0, followup_done
  };
}
const byKey = rows => [...rows].sort((a, b) => a.event_key < b.event_key ? -1 : 1);
const clock = t => t.mock.method(Date, 'now', () => NOW * 1000);

test('a recorded sale stores exactly the contract row and nothing else', async t => {
  clock(t);
  const {db, env} = setup();
  const p = await sale({items: [{product_key: 'untracked'}, {product_key: 'Q6StN'}]});
  assert.deepEqual(await call(env, hook(p)), {status: 200, body: {status: 'recorded'}});
  assert.deepEqual(snapshot(db), {events: [expectedRow(p)], reports: []});
});

test('accepted boundary values are stored exactly', async t => {
  clock(t);
  const {db, env} = setup();
  const longEmail = 'a'.repeat(254 - '@example.com'.length) + '@example.com';
  const p = await sale({id: 'Az09_-'.repeat(16) + 'Az09', date: NOW + 300, price: 0,
    currency: 'EUR', email: longEmail});
  assert.equal(p.id.length, 100);
  assert.equal(longEmail.length, 254);
  assert.deepEqual(await call(env, hook(p)), {status: 200, body: {status: 'recorded'}});
  assert.deepEqual(snapshot(db), {events: [expectedRow(p)], reports: []});
});

test('a replay with changed fields is a duplicate and keeps the first row unchanged', async t => {
  clock(t);
  const {db, env} = setup();
  const first = await sale();
  await call(env, hook(first));
  const before = snapshot(db);
  const replay = await sale({price: 1, currency: 'EUR', date: NOW - DAY,
    email: 'other@example.com', unconsented_from_emails: true});
  assert.deepEqual(await call(env, hook(replay)), {status: 200, body: {status: 'duplicate'}});
  assert.deepEqual(snapshot(db), before);
  assert.deepEqual(before.events, [expectedRow(first)]);
});

test('every rejected or ignored webhook leaves the database exactly unchanged', async t => {
  clock(t);
  const unauthorized = {status: 401, body: {error: 'Unauthorized'}};
  const badBody = {status: 400, body: {error: 'Invalid body (maximum 64 KiB)'}};
  const invalid = {status: 400, body: {error: 'Invalid event'}};
  const ignored = {status: 200, body: {status: 'ignored'}};
  const base = await sale({id: 'probe'});
  const {signature, ...unsigned} = base;
  const cases = [
    ['wrong URL token', hook(base, 'wrong'), unauthorized],
    ['missing URL token', hook(base, null), unauthorized],
    ['wrong signature', hook({...base, signature: '0'.repeat(64)}), unauthorized],
    ['missing signature', hook(unsigned), unauthorized],
    ['malformed JSON', hook('{"id":'), badBody],
    ['body over 64 KiB', hook({...base, padding: 'x'.repeat(70000)}), badBody],
    ['negative amount', hook({...base, price: -1}), invalid],
    ['fractional amount', hook({...base, price: 17.99}), invalid],
    ['amount as text', hook({...base, price: '1799'}), invalid],
    ['lowercase currency', hook({...base, currency: 'usd'}), invalid],
    ['missing currency', hook({...base, currency: undefined}), invalid],
    ['transaction id with a space', hook({...base, id: 'a b'}), invalid],
    ['transaction id over 100 characters', hook({...base, id: 'x'.repeat(101)}), invalid],
    ['time more than five minutes ahead', hook({...base, date: NOW + 301}), invalid],
    ['negative time', hook({...base, date: -1}), invalid],
    ['refund without refunded amount', hook({...base, type: 'refunded', date_refunded: NOW - 10}), invalid],
    ['unknown event type', hook({...base, type: 'chargeback'}), ignored],
    ['only untracked products', hook({...base, items: [{product_key: 'untracked'}]}), ignored],
    ['items not a list', hook({...base, items: {product_key: 'Q6StN'}}), ignored],
    ['empty basket entry', hook({...base, items: [null]}), ignored],
    ['wrong method', new Request('https://test/webhook?token=fake-webhook-token'), {status: 404, body: {error: 'Not found'}}]
  ];
  const {db, env} = setup();
  await call(env, hook(await sale({id: 'existing'})));
  for (const [label, request, expected] of cases) {
    const before = snapshot(db);
    assert.deepEqual(await call(env, request), expected, label);
    assert.deepEqual(snapshot(db), before, label + ' must not change stored data');
  }
  const broken = setup();
  broken.env.PRODUCT_KEYS = 'Q6StN,,4YRqo';
  assert.deepEqual(await call(broken.env, hook(base)), {status: 503, body: {error: 'Not configured'}});
  assert.deepEqual(snapshot(broken.db), {events: [], reports: []});
});

test('buyer email and consent are mapped exactly and drive the follow-up queue', async t => {
  clock(t);
  const {db, env} = setup();
  const long = 'a'.repeat(255 - '@example.com'.length) + '@example.com';
  const cases = [
    // [id, email sent, consent field sent, stored email, stored opted_out]
    ['c-ok', 'ok@example.com', false, 'ok@example.com', 0],
    ['c-true', 'yes@example.com', true, 'yes@example.com', 1],
    ['c-missing', 'none@example.com', undefined, 'none@example.com', 1],
    ['c-text', 'text@example.com', 'false', 'text@example.com', 1],
    ['c-zero', 'zero@example.com', 0, 'zero@example.com', 1],
    ['c-bad', 'not-an-email', false, null, 0],
    ['c-space', 'a b@example.com', false, null, 0],
    ['c-long', long, false, null, 0],
    ['c-number', 42, false, null, 0]
  ];
  const expected = [];
  for (const [index, [id, email, consent, storedEmail, optedOut]] of cases.entries()) {
    const p = await sale({id, email, unconsented_from_emails: consent, date: NOW - 4 * DAY - index});
    assert.deepEqual(await call(env, hook(p)), {status: 200, body: {status: 'recorded'}}, id);
    expected.push({...expectedRow(p), email: storedEmail, opted_out: optedOut});
  }
  assert.deepEqual(snapshot(db), {events: byKey(expected), reports: []});
  const due = expected.filter(r => r.email !== null && r.opted_out === 0)
    .sort((a, b) => a.occurred - b.occurred)
    .map(r => ({event_key: r.event_key, email: r.email, occurred: r.occurred, draft: DRAFT}));
  assert.deepEqual(await call(env, admin('/followups')), {status: 200, body: {items: due, limit: 100}});
  assert.deepEqual(due.map(item => item.event_key), ['paid:c-ok']);
});

test('a refund stores its own exact row and leaves the paid row untouched', async t => {
  clock(t);
  const {db, env} = setup();
  const paid = await sale({id: 'r-1'});
  const refund = await sale({id: 'r-1', type: 'refunded', date_refunded: NOW - 3600, amount_refunded: 500});
  await call(env, hook(paid));
  assert.deepEqual(await call(env, hook(refund)), {status: 200, body: {status: 'recorded'}});
  assert.deepEqual(snapshot(db), {events: byKey([expectedRow(paid), expectedRow(refund)]), reports: []});
  assert.equal(expectedRow(refund).event_key, `refunded:r-1:${NOW - 3600}:500`);
  assert.deepEqual(await call(env, admin('/followups')), {status: 200, body: {items: [], limit: 100}});
});

test('marking a follow-up done changes one field of one paid row only', async t => {
  clock(t);
  const {db, env} = setup();
  const a = await sale({id: 'd-a', date: NOW - 6 * DAY});
  const b = await sale({id: 'd-b', date: NOW - 5 * DAY});
  const c = await sale({id: 'd-c', date: NOW - 4 * DAY});
  const refund = await sale({id: 'd-c', type: 'refunded', date_refunded: NOW - DAY, amount_refunded: 1799});
  for (const p of [a, b, c, refund]) await call(env, hook(p));
  const rows = [expectedRow(a), expectedRow(b), expectedRow(c), expectedRow(refund)];
  assert.deepEqual(await call(env, admin('/followups/done', {event_key: 'paid:d-a'})), {status: 200, body: {updated: 1}});
  rows[0] = expectedRow(a, {followup_done: 1});
  assert.deepEqual(snapshot(db), {events: byKey(rows), reports: []});
  const unchanged = [
    ['refund key', admin('/followups/done', {event_key: expectedRow(refund).event_key}), {status: 200, body: {updated: 0}}],
    ['unknown key', admin('/followups/done', {event_key: 'paid:missing'}), {status: 200, body: {updated: 0}}],
    ['key that is not text', admin('/followups/done', {event_key: 7}), {status: 400, body: {error: 'Invalid key'}}],
    ['report token', admin('/followups/done', {event_key: 'paid:d-b'}, 'fake-report-token'), {status: 401, body: {error: 'Unauthorized'}}]
  ];
  for (const [label, request, expected] of unchanged) {
    assert.deepEqual(await call(env, request), expected, label);
    assert.deepEqual(snapshot(db), {events: byKey(rows), reports: []}, label + ' must not change stored data');
  }
  const queue = await call(env, admin('/followups'));
  assert.deepEqual(queue, {status: 200, body: {limit: 100, items: [
    {event_key: 'paid:d-b', email: 'buyer@example.com', occurred: NOW - 5 * DAY, draft: DRAFT}
  ]}});
});

test('report totals equal an independent recount and the stored daily report matches', async t => {
  clock(t);
  const {db, env} = setup();
  const fixtures = [
    await sale({id: 'p-start', date: PERIOD_START, price: 1000}),
    await sale({id: 'p-mid', date: PERIOD_START + 5000, price: 250}),
    await sale({id: 'p-eur', date: PERIOD_START + 6000, price: 1900, currency: 'EUR'}),
    await sale({id: 'p-end', date: PERIOD_END, price: 7777}),
    await sale({id: 'p-before', date: PERIOD_START - 1, price: 3333}),
    await sale({id: 'p-mid', type: 'refunded', date_refunded: PERIOD_START + 7000, amount_refunded: 100}),
    await sale({id: 'p-old', date: NOW - 5 * DAY, price: 500}),
    await sale({id: 'p-old-optout', date: NOW - 5 * DAY, price: 500, unconsented_from_emails: true}),
    await sale({id: 'p-old-refunded', date: NOW - 6 * DAY, price: 500}),
    await sale({id: 'p-old-refunded', type: 'refunded', date_refunded: NOW - 4 * DAY, amount_refunded: 500})
  ];
  for (const p of fixtures) assert.equal((await call(env, hook(p))).body.status, 'recorded', p.id);
  const totals = new Map();
  for (const row of fixtures.map(p => expectedRow(p))) {
    if (row.occurred < PERIOD_START || row.occurred >= PERIOD_END) continue;
    const key = row.currency + '|' + row.type;
    const sum = totals.get(key) ?? {currency: row.currency, type: row.type, events: 0, amount_minor: 0};
    sum.events += 1; sum.amount_minor += row.amount;
    totals.set(key, sum);
  }
  const expectedTotals = [...totals.keys()].sort().map(key => totals.get(key));
  assert.deepEqual(expectedTotals.map(x => [x.currency, x.type, x.events, x.amount_minor]),
    [['EUR', 'paid', 1, 1900], ['USD', 'paid', 2, 1250], ['USD', 'refunded', 1, 100]]);
  const response = await call(env, admin('/report', undefined, 'fake-report-token'));
  assert.equal(response.status, 200);
  const {basis, warning, ...report} = response.body;
  assert.equal(typeof basis, 'string');
  assert.equal(typeof warning, 'string');
  assert.deepEqual(report, {
    period_start: '2026-12-23T00:00:00.000Z', period_end: '2026-12-24T00:00:00.000Z',
    totals: expectedTotals, followups_due: 1, last_received: NOW
  });
  const events = snapshot(db).events;
  await worker.scheduled({scheduledTime: NOW * 1000}, env);
  await worker.scheduled({scheduledTime: NOW * 1000}, env);
  const after = snapshot(db);
  assert.deepEqual(after.events, events, 'the scheduled report must not change events');
  assert.equal(after.reports.length, 1);
  assert.equal(after.reports[0].period_start, '2026-12-23T00:00:00.000Z');
  assert.equal(after.reports[0].generated_at, NOW);
  assert.deepEqual(JSON.parse(after.reports[0].report_json), response.body);
  assert.ok(!after.reports[0].report_json.includes('buyer@example.com'));
});
