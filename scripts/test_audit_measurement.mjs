import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const source = readFileSync(new URL('../assets/audit-measurement.js',import.meta.url),'utf8');
const auditor = readFileSync(new URL('../website-auditor.html',import.meta.url),'utf8');
const checklist = readFileSync(new URL('../website-fix-checklist.html',import.meta.url),'utf8');
const key = 'izzopac_audit_measurement_v1';
function boot({choice='',search='',page='website-auditor.html',dnt='',gpc=false}={}) {
  const calls=[],nodes=new Map(),storage=new Map(choice?[[key,choice]]:[]), handlers={};
  const node=()=>({hidden:false,handlers:{},focus(){},addEventListener(k,f){this.handlers[k]=f;}});
  const get=id=>{if(!nodes.has(id))nodes.set(id,node());return nodes.get(id)};
  const anchor=node();anchor.dataset={auditEvent:'payhip-click'};
  const context={URL,URLSearchParams,location:new URL('https://izzopac.test/'+page+search),
    navigator:{doNotTrack:dnt,globalPrivacyControl:gpc},
    localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},
    window:{addEventListener:(k,f)=>{handlers[k]=f}},
    document:{getElementById:get,querySelectorAll:()=>[anchor]},
    fetch:(url,opts)=>{calls.push({url,opts});return Promise.resolve({})}};
  vm.runInNewContext(source,context);
  return {calls,get,anchor,storage,handlers,emit:e=>context.izzopacAuditCount(e),
    click:id=>get('audit-measure-'+id).handlers.click()};
}
test('default off, decline, unknown events and hidden checkout send nothing',()=>{
 const h=boot();h.emit('audit-start');h.anchor.handlers.click();h.click('decline');h.emit('audit-success');
 assert.equal(h.calls.length,0);assert.equal(h.storage.get(key),'no');
});
test('opt-in fixed funnel events, revocation and no sensitive or arbitrary query labels',()=>{
 const h=boot({search:'?utm_source=facebook&utm_campaign=photographer_booking_flow&utm_content=secret&email=test%40example.org&measurement_test=1'});
 h.click('allow');h.emit('audit-start');h.emit('audit-success');h.emit('audit-error');h.emit('unknown-secret');h.anchor.hidden=true;h.anchor.handlers.click();h.anchor.hidden=false;h.anchor.handlers.click();
 assert.equal(h.calls.length,5);
 for(const {url,opts} of h.calls){
  const u=new URL(url);assert.equal(u.origin,'https://izzopac-solutions.goatcounter.com');assert.match(u.searchParams.get('p'),/^\/test-website-fix\/auditor\/(visit|audit-start|audit-success|audit-error|payhip-click)\/facebook\/photographer_booking_flow$/);
  for(const k of ['q','r'])assert.equal(u.searchParams.get(k),'');
  assert.equal(u.searchParams.get('s'),'0,0,1');assert.doesNotMatch(url,/secret|email|example\.org/);
  assert.equal(opts.credentials,'omit');assert.equal(opts.referrerPolicy,'no-referrer');assert.equal(opts.keepalive,true);
 }
 h.click('settings');h.emit('audit-start');h.click('decline');h.emit('audit-success');assert.equal(h.calls.length,5);
});
test('GPC and DNT override stored and attempted consent',()=>{
 for(const privacy of [{dnt:'1'},{gpc:true}]){
  const h=boot({choice:'yes',...privacy});h.click('allow');h.emit('audit-start');assert.equal(h.calls.length,0);assert.equal(h.get('audit-measure-choice').hidden,true);
 }
});
test('consent shared across the two tool pages and revoked via storage event',()=>{
 const h=boot({choice:'yes',page:'website-fix-checklist.html',search:'?utm_source=unknown-identifier&utm_campaign=auditor&utm_campaign=free_checklist'});
 assert.equal(h.calls.length,1);assert.match(new URL(h.calls[0].url).searchParams.get('p'),/\/checklist\/visit\/other\/other$/);
 h.emit('audit-start');assert.equal(h.calls.length,1);h.anchor.handlers.click();assert.equal(h.calls.length,2);
 h.handlers.storage({key,newValue:'no'});h.anchor.handlers.click();assert.equal(h.calls.length,2);
});
test('both pages use opt-in script and local icon, free fallback exists before audit',()=>{
 for(const html of [auditor,checklist]){
  assert.match(html,/href="assets\/favicon.svg"/);assert.match(html,/id="audit-measure-choice" hidden/);
  assert.match(html,/src="assets\/audit-measurement.js" defer/);
 }
 assert.match(auditor,/id="audit-fallback"[^>]*>[\s\S]*?website-fix-checklist\.html[\s\S]*?https:\/\/pagespeed\.web\.dev\//);
 assert.match(checklist,/data-product-checkout="website_playbook"[^>]*hidden[^>]*href="https:\/\/payhip\.com\/b\/xCQTj"/);
 assert.match(checklist,/\[hidden\]\{display:none!important\}/);
});
