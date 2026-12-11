import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import worker from '../worker.mjs';

const migrationDir = new URL('../migrations/', import.meta.url);
const migration = name => readFileSync(new URL(name,migrationDir),'utf8');
const targetMigration = '0004_neutral_followup_view.sql';
const draft = 'Thank you for choosing an IZZOPAC product. Have you been able to access your purchase? Reply if you need help getting started.';

test('migration 0004 upgrades existing private view without changing rows or eligibility; matches API', async () => {
 const db=new DatabaseSync(':memory:');
 try {
  const files=readdirSync(migrationDir).filter(name=>name.endsWith('.sql')).sort();
  const targetIndex=files.indexOf(targetMigration);
  assert.ok(targetIndex>=0,'migration 0004 must exist');
  // Recreate the historical schema, then test only the migration under review.
  for (const name of files.slice(0,targetIndex)) db.exec(migration(name));
  const now=Math.floor(Date.now()/1000), aged=now-4*86400;
  const insert=db.prepare('INSERT INTO events(event_key,transaction_id,type,occurred,received,currency,amount,email,opted_out,followup_done) VALUES (?,?,?,?,?,?,?,?,?,?)');
  const paid=(id,when=aged,email='synthetic@example.invalid',optedOut=0,done=0)=>insert.run('paid:'+id,id,'paid',when,now,'USD',100,email,optedOut,done);
  const keys=['Q6StN','4YRqo','xCQTj','kh8iA'];
  for(const key of keys) paid('synthetic-'+key);
  paid('young',now);paid('no-email',aged,null);paid('opted-out',aged,'synthetic@example.invalid',1);paid('done',aged,'synthetic@example.invalid',0,1);paid('refunded');
  insert.run('refunded:refunded:1:25','refunded','refunded',aged,now,'USD',25,null,1,0);
  db.prepare('INSERT INTO daily_reports VALUES (?,?,?)').run('synthetic-day',now,'{"synthetic":true}');
  const events=()=>db.prepare('SELECT * FROM events ORDER BY event_key').all();
  const reports=()=>db.prepare('SELECT * FROM daily_reports ORDER BY period_start').all();
  const due=()=>db.prepare('SELECT * FROM followups_due ORDER BY event_key').all();
  const beforeEvents=events(), beforeReports=reports(), before=due();
  assert.deepEqual(before.map(row=>row.event_key),keys.map(key=>'paid:synthetic-'+key).sort());
  assert.ok(before.every(row=>row.draft.includes('Follow-Up Kit')));
  const sql=migration(targetMigration);
  db.exec(sql);db.exec(sql);
  const after=due();
  assert.deepEqual(after.map(row=>({...row})),before.map(row=>({...row,draft})));
  assert.deepEqual(events(),beforeEvents);assert.deepEqual(reports(),beforeReports);
  const env={ADMIN_TOKEN:'synthetic-admin',DB:{prepare(sql){let args=[];return {bind(...values){args=values;return this;},async all(){return {results:db.prepare(sql).all(...args)};}};}}};
  const res=await worker.fetch(new Request('https://synthetic.invalid/followups',{headers:{authorization:'Bearer synthetic-admin'}}),env);
  assert.equal(res.status,200);assert.equal(res.headers.get('cache-control'),'no-store');
  const items=(await res.json()).items.sort((a,b)=>a.event_key<b.event_key?-1:a.event_key>b.event_key?1:0);
  assert.deepEqual(items.map(row=>[row.event_key,row.email,row.draft]),after.map(row=>[row.event_key,row.email,row.draft]));
  assert.equal((await worker.fetch(new Request('https://synthetic.invalid/followups'),env)).status,401);
 } finally {db.close();}
});
