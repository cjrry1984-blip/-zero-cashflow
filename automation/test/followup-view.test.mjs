import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import worker from '../worker.mjs';

const migration = name => readFileSync(new URL('../migrations/'+name, import.meta.url),'utf8');
const draft = 'Thank you for choosing an IZZOPAC product. Have you been able to access your purchase? Reply if you need help getting started.';

test('migration 0004 upgrades existing private view without changing rows or eligibility; matches API', async () => {
 const db=new DatabaseSync(':memory:');
 try {
  for (const name of ['0001_sales.sql','0002_private_reports.sql','0003_followup_view.sql']) db.exec(migration(name));
  const now=Math.floor(Date.now()/1000), aged=now-4*86400;
  const insert=db.prepare('INSERT INTO events(event_key,transaction_id,type,occurred,received,currency,amount,email,opted_out,followup_done) VALUES (?,?,?,?,?,?,?,?,?,?)');
  const paid=(id,when=aged,email='synthetic@example.invalid',optedOut=0,done=0)=>insert.run('paid:'+id,id,'paid',when,now,'USD',100,email,optedOut,done);
  for(const key of ['Q6StN','4YRqo','xCQTj','kh8iA']) paid('synthetic-'+key);
  paid('young',now);paid('no-email',aged,null);paid('opted-out',aged,'synthetic@example.invalid',1);paid('done',aged,'synthetic@example.invalid',0,1);paid('refunded');
  insert.run('refunded:refunded:1:25','refunded','refunded',aged,now,'USD',25,null,1,0);
  db.prepare('INSERT INTO daily_reports VALUES (?,?,?)').run('synthetic-day',now,'{"synthetic":true}');
  const events=()=>db.prepare('SELECT * FROM events ORDER BY event_key').all();
  const reports=()=>db.prepare('SELECT * FROM daily_reports ORDER BY period_start').all();
  const due=()=>db.prepare('SELECT * FROM followups_due ORDER BY event_key').all();
  const beforeEvents=events(), beforeReports=reports(), before=due();
  assert.equal(before.length,4);assert.ok(before.every(row=>row.draft.includes('Follow-Up Kit')));
  const sql=migration('0004_neutral_followup_view.sql');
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
