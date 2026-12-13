const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const html=fs.readFileSync('contact.html','utf8');
const review=fs.readFileSync('website-review.html','utf8');
const privacy=fs.readFileSync('privacy.html','utf8');
const code=html.match(/<script>([\s\S]*?)<\/script>/)[1];
function submit(website,reference,focus=''){
  let handler; const errors=[];const drafts=[];const button={disabled:true};
  const field=value=>({value,addEventListener(){},setCustomValidity(message){if(message)errors.push(message)},reportValidity(){}});
  const fields={website:field(website),reference:field(reference),focus:field(focus),briefing:{addEventListener:(event,fn)=>{assert.equal(event,'submit');handler=fn},querySelector:()=>button}};
  const doc={getElementById:id=>fields[id],body:{appendChild(){}},createElement:tag=>{assert.equal(tag,'a');return {href:'',hidden:false,click(){drafts.push(this.href)},remove(){}}}};
  vm.runInNewContext(code,{document:doc,URL,encodeURIComponent});
  assert.equal(button.disabled,false);
  let prevented=false;handler({preventDefault:()=>{prevented=true}});assert.equal(prevented,true);
  return {drafts,errors};
}
test('order route, fallback, privacy and visitor tools retained',()=>{assert.match(review,/class="review-intake" href="contact\.html#briefing"/);assert.match(review,/email your briefing directly/);assert.match(review,/assets\/related-tools\.js/);assert.match(html,/<form id="briefing"[^>]*>/);assert.match(html,/id="briefing-fallback"/);assert.match(privacy,/id="website-review"/);assert.match(html,/<button type="submit" disabled>/);});
test('synthetic email preserves special characters and CRLF without sending',()=>{const r=submit('https://example.com/?a=1&b=2','SYNTH-123','caf\u00e9 & #?\nnext');assert.equal(r.errors.length,0);assert.equal(r.drafts.length,1);const u=new URL(r.drafts[0]);assert.equal(u.protocol,'mailto:');assert.deepEqual([...u.searchParams.keys()],['subject','body']);assert.equal(u.searchParams.get('body'),'Public website URL: https://example.com/?a=1&b=2\r\nPayPal transaction reference: SYNTH-123\r\nFocus (optional): caf\u00e9 & #?\r\nnext');});
test('required whitespace and newline reference rejected',()=>{for(const r of ['', '   ', 'SYNTH\nBcc: other@example.com']){const x=submit('https://example.com',r);assert.equal(x.drafts.length,0);assert.equal(x.errors.length,1);}});
test('unsupported schemes, credentials and malformed URLs rejected',()=>{for(const url of ['','not-a-url','ftp://example.com','javascript:alert(1)','https://user:pass@example.com','https:example.com','https://example.com/a b']){const x=submit(url,'SYNTH-123');assert.equal(x.drafts.length,0);assert.equal(x.errors.length,1);}});
test('oversize fields rejected',()=>{for(const args of [['https://example.com','x'.repeat(121),''],['https://example.com/'+'a'.repeat(500),'SYNTH',''],['https://example.com','SYNTH','a'.repeat(1501)]])assert.equal(submit(...args).drafts.length,0);});

test('local and IP addresses, reserved names and custom ports rejected',()=>{for(const url of ['http://localhost','http://localhost.','http://a.localhost','http://127.0.0.1','http://2130706433','http://0x7f000001','http://10.0.0.1','http://169.254.169.254','http://[::1]','http://[fc00::1]','http://router','https://foo.local','https://foo.internal.','https://foo.lan','https://foo.home.arpa','https://foo.test','https://foo.invalid','https://foo.example','https://foo.onion','https://example.com:8443']){const x=submit(url,'SYNTH-123');assert.equal(x.drafts.length,0,url);assert.equal(x.errors.length,1,url);}});
test('normal public domain syntax preserved',()=>{for(const url of ['https://example.com','http://example.org','https://www.example.net/path?q=1','https://example.com.','https://example.com:443'])assert.equal(submit(url,'SYNTH-123').drafts.length,1,url);});
