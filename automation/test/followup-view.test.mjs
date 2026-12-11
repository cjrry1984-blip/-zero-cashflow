import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';

test('migrations preserve events and make follow-up view product neutral', () => {
 const db=new DatabaseSync(':memory:');
 try {
  const dir=new URL('../migrations/',import.meta.url);
  const files=readdirSync(dir).filter(n=>n.endsWith('.sql')).sort();
  const migration='0004_neutral_followup_view.sql';
  assert.ok(files.includes(migration));
  for(const name of files.filter(n=>n<migration)) db.exec(readFileSync(new URL(name,dir),'utf8'));
  const now=Math.floor(Date.now()/1000);
  const insert=db.prepare('INSERT INTO events(event_key,transaction_id,type,occurred,received,currency,amount,email,opted_out,followup_done) VALUES(?,?,?,?,?,?,?,?,?,?)');
  function add(id,{type='paid',age=4,opted=0,done=0,email='synthetic@example.invalid'}={}) {
   insert.run(type+':'+id,id,type,now-age*86400,now,'EUR',100,email,opted,done);
  }
  for(const key of ['Q6StN','4YRqo','xCQTj','kh8iA']) add(key);
  add('optout',{opted:1}); add('done',{done:1}); add('recent',{age:1});
  add('missing-email',{email:null}); add('refund'); add('refund',{type:'refunded'});
  const before=db.prepare('SELECT * FROM events ORDER BY event_key').all();
  assert.ok(db.prepare('SELECT draft FROM followups_due LIMIT 1').get().draft.includes('Follow-Up Kit'));
  for(const name of files.filter(n=>n>=migration)) db.exec(readFileSync(new URL(name,dir),'utf8'));
  assert.deepEqual(db.prepare('SELECT * FROM events ORDER BY event_key').all(),before);
  const rows=db.prepare('SELECT event_key,draft FROM followups_due ORDER BY event_key').all();
  assert.deepEqual(rows.map(r=>r.event_key),['4YRqo','Q6StN','kh8iA','xCQTj'].map(k=>'paid:'+k).sort());
  for(const row of rows) {
   assert.equal(row.draft,'Thank you for choosing an IZZOPAC product. Have you been able to access your purchase? Reply if you need help getting started.');
  }
 } finally {db.close();}
});
