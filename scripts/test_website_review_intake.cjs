const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const html=fs.readFileSync('contact.html','utf8');
const review=fs.readFileSync('website-review.html','utf8');
const privacy=fs.readFileSync('privacy.html','utf8');
const code=html.match(/<script>([\s\S]*?)<\/script>/)[1];
function submit(website,reference,focus=''){
  let handler; const alerts=[]; const location={href:''};
  const fields={website:{value:website},reference:{value:reference},focus:{value:focus},briefing:{addEventListener:(event,fn)=>{assert.equal(event,'submit');handler=fn}}};
  vm.runInNewContext(code,{document:{getElementById:id=>fields[id]},location,alert:x=>alerts.push(x),URL,encodeURIComponent});
  let prevented=false; handler({preventDefault:()=>{prevented=true}});
  assert.equal(prevented,true);return {location:location.href,alerts};
}
test('order route points to existing intake and has direct fallback',()=>{assert.match(review,/After payment:<\/strong> <a href="contact\.html#briefing"/);assert.match(review,/If the form does not work,[\s\S]*?mailto:/);assert.match(html,/<form id="briefing">/);assert.match(html,/email app does not open/);assert.match(privacy,/order briefing form/);});
test('synthetic email preserves special characters without sending',()=>{const r=submit('https://example.com/?a=1&b=2','SYNTH-123','caf\u00e9 & #?');assert.equal(r.alerts.length,0);const u=new URL(r.location);assert.equal(u.protocol,'mailto:');assert.match(u.searchParams.get('body'),/a=1&b=2/);assert.match(u.searchParams.get('body'),/caf\u00e9 & #\?/);assert.match(u.searchParams.get('body'),/SYNTH-123/);});
test('required whitespace and newline reference rejected',()=>{for(const r of ['', '   ', 'SYNTH\nBcc: other@example.com']){const x=submit('https://example.com',r);assert.equal(x.location,'');assert.equal(x.alerts.length,1);}});
test('unsupported schemes, credentials and malformed URLs rejected',()=>{for(const url of ['','not-a-url','ftp://example.com','javascript:alert(1)','https://user:pass@example.com']){const x=submit(url,'SYNTH-123');assert.equal(x.location,'');assert.equal(x.alerts.length,1);}});
test('oversize fields rejected',()=>{for(const args of [['https://example.com','x'.repeat(121),''],['https://example.com/'+'a'.repeat(500),'SYNTH',''],['https://example.com','SYNTH','a'.repeat(1501)]])assert.equal(submit(...args).location,'');});
