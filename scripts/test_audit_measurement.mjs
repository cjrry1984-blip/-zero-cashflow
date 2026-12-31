import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const source = readFileSync(new URL('../assets/audit-measurement.js',import.meta.url),'utf8');
const auditor = readFileSync(new URL('../website-auditor.html',import.meta.url),'utf8');
const checklist = readFileSync(new URL('../website-fix-checklist.html',import.meta.url),'utf8');
const key = 'izzopac_audit_measurement_v2';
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

// CJR-56: the same opt-in counting on the product, quote, QuickCards and Chaos Button pages.
const shopPages=['index.html','quote-follow-up.html','quote-follow-up-es.html','quote-follow-up-fr.html','quote-follow-up-nl.html',
 'product.html','product-es.html','product-fr.html','product-nl.html','chaos-button.html','quickcards.html',
 ...['birthday','christmas','congratulations','get-well','love','new-baby','new-year','sorry','thank-you','thinking-of-you']
  .map(s=>'quickcards-'+s+'.html')];
function shop({choice='',search='',page='product.html',links=[],statusData,legacy,dnt='',gpc=false}={}){
 const calls=[],nodes=new Map(),storage=new Map(choice?[[key,choice]]:[]),handlers={};
 const node=()=>({hidden:false,handlers:{},style:{},focus(){},addEventListener(k,f){this.handlers[k]=f;}});
 const get=id=>{if(!nodes.has(id))nodes.set(id,node());return nodes.get(id)};
 if(legacy)storage.set('izzopac_audit_measurement_v1',legacy);
 if(statusData)get('audit-measure-status').dataset=statusData;
 const base='https://cjrry1984-blip.github.io/-zero-cashflow/';
 const anchors=links.map(href=>Object.assign(node(),{href:new URL(href,base+page).href,dataset:{}}));
 const context={URL,URLSearchParams,location:new URL(base+page+search),
  navigator:{doNotTrack:dnt,globalPrivacyControl:gpc},
  localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},
  window:{addEventListener:(k,f)=>{handlers[k]=f}},
  document:{getElementById:get,querySelectorAll:()=>anchors},
  fetch:(url,opts)=>{calls.push({url,opts});return Promise.resolve({})}};
 vm.runInNewContext(source,context);
 const paths=()=>calls.map(c=>new URL(c.url).searchParams.get('p'));
 return {calls,paths,get,anchors,storage,handlers,click:i=>anchors[i].handlers.click(),choose:id=>get('audit-measure-'+id).handlers.click()};
}
test('shop pages send nothing without a yes, also not for Payhip clicks',()=>{
 for(const page of shopPages){
  const h=shop({page,search:'?utm_source=google&utm_medium=cpc&utm_campaign=quote30',links:['https://payhip.com/b/Q6StN','product.html']});
  h.click(0);h.click(1);h.choose('decline');h.click(0);
  assert.equal(h.calls.length,0,page);assert.equal(h.storage.get(key),'no');
 }
});
test('each channel keeps its label from visit to the Payhip click',()=>{
 for(const [src,medium,campaign] of [['google','cpc','quote30'],['pinterest','social','quickcards_free'],
   ['itchio','referral','chaos_free'],['facebook','paid_social','quote30']]){
  const h=shop({choice:'yes',page:'product.html',search:`?utm_source=${src}&utm_medium=${medium}&utm_campaign=${campaign}&utm_content=ie_tracker`,
   links:['https://payhip.com/b/Q6StN?utm_source=x','https://example.org/elsewhere','product.html#buy']});
  h.click(0);h.click(1);h.click(2);
  assert.deepEqual(h.paths(),[`/shop/product/visit/${src}/${campaign}`,`/shop/product/payhip-click/${src}/${campaign}`]);
  for(const {url,opts} of h.calls){
   const u=new URL(url);assert.equal(u.origin,'https://izzopac-solutions.goatcounter.com');
   assert.equal(u.searchParams.get('q'),'');assert.equal(u.searchParams.get('r'),'');assert.doesNotMatch(url,/ie_tracker|example\.org/);
   assert.equal(opts.credentials,'omit');assert.equal(opts.referrerPolicy,'no-referrer');
  }
 }
});
test('quote, QuickCards and Chaos pages count the step to a product page; hidden links and other labels stay out',()=>{
 const q=shop({choice:'yes',page:'quote-follow-up-nl.html',search:'?utm_source=pinterest&utm_campaign=page_button',links:['product-nl.html?utm_source=quote_tool','privacy.html']});
 q.click(0);q.click(1);
 assert.deepEqual(q.paths(),['/shop/quote-follow-up-nl/visit/pinterest/page_button','/shop/quote-follow-up-nl/product-click/pinterest/page_button']);
 const c=shop({choice:'yes',page:'quickcards-love.html',search:'?utm_source=tiktok&utm_campaign=secret_name&email=a%40b.c',links:['quickcards.html','https://payhip.com/b/4YRqo']});
 c.anchors[1].hidden=true;c.click(1);c.click(0);
 assert.deepEqual(c.paths(),['/shop/quickcards-love/visit/other/other','/shop/quickcards-love/product-click/other/other']);
 assert.doesNotMatch(c.calls.map(x=>x.url).join(' '),/tiktok|secret|a%40b|a@b/);
 const g=shop({choice:'yes',page:'chaos-button.html',search:'?utm_source=itchio&utm_campaign=chaos_free&measurement_test=1',links:['https://payhip.com/b/kh8iA']});
 g.click(0);
 assert.deepEqual(g.paths(),['/test-shop/chaos-button/visit/itchio/chaos_free','/test-shop/chaos-button/payhip-click/itchio/chaos_free']);
 const other=shop({choice:'yes',page:'contact.html',links:['https://payhip.com/b/Q6StN']});
 assert.equal(other.anchors[0].handlers.click,undefined);
 assert.equal(other.calls.length,0,'unrelated pages are not counted');
});
test('consent can be withdrawn on a shop page and the status uses the page language',()=>{
 const h=shop({page:'product-fr.html',links:['https://payhip.com/b/Q6StN'],statusData:{off:'Désactivées.',on:'Activées.',blocked:'Bloquées.'}});
 const status=h.get('audit-measure-status');assert.equal(status.textContent,'Désactivées.');
 h.choose('allow');assert.equal(status.textContent,'Activées.');assert.equal(h.get('audit-measure-choice').style.display,'none');
 assert.equal(h.get('audit-measure-settings').style.display,'');
 h.choose('settings');h.choose('decline');h.click(0);
 assert.equal(status.textContent,'Désactivées.');assert.equal(h.calls.length,1);assert.equal(h.storage.get(key),'no');
});
test('every shop page has the opt-in panel, a privacy link and the deferred script last',()=>{
 for(const page of shopPages){
  const html=readFileSync(new URL('../'+page,import.meta.url),'utf8');
  const lang=html.match(/<html[^>]*\blang="([a-z]{2})"/)[1];
  assert.equal((html.match(/src="assets\/audit-measurement\.js" defer/g)||[]).length,1,page);
  assert.match(html,/<script src="assets\/audit-measurement\.js" defer><\/script><\/body>/,page);
  assert.match(html,/<div id="audit-measure-choice" hidden style="display:none">/,page);
  assert.match(html,/<button type="button" id="audit-measure-settings" hidden style="display:none">/,page);
  const status=html.match(/<p id="audit-measure-status" role="status"[^>]*data-off="([^"]+)" data-on="([^"]+)" data-blocked="([^"]+)">/);
  assert.ok(status,page);
  if(lang!=='en')assert.notEqual(status[1],'Optional statistics are off.',page);
  assert.match(html,/<a href="privacy\.html#auditor-measurement"/,page);
  assert.ok(html.indexOf('audit-measure-choice')<html.indexOf('</main>'),page);
 }
 const privacy=readFileSync(new URL('../privacy.html',import.meta.url),'utf8');
 const section=privacy.match(/<section id="auditor-measurement">[\s\S]*?<\/section>/)[0];
 for(const words of [/homepage/,/previous refusal/,/quote follow-up tool/,/QuickCards/,/Chaos Button/,/Follow-Up Kit/,/izzopac_audit_measurement_v2/,/Pinterest/,/itch\.io/,/clicks to Payhip/,/text you type/])
  assert.match(section,words);
});
test('our five pins are counted apart; other variants and other channels send no variant',()=>{
 const base='&utm_medium=organic_social&utm_campaign=quickcards_free';
 for(const pin of ['pin_thanks','pin_birthday','pin_baby','pin_getwell','pin_gamenight']){
  const h=shop({choice:'yes',page:'quickcards-birthday.html',search:'?utm_source=pinterest'+base+'&utm_content='+pin,links:['quickcards.html']});
  h.click(0);
  assert.deepEqual(h.paths(),['visit','product-click'].map(e=>`/shop/quickcards-birthday/${e}/pinterest/quickcards_free/${pin}`));
  const p=shop({choice:'yes',page:'quickcards.html',search:'?utm_source=pinterest'+base+'&utm_content='+pin,links:['https://payhip.com/b/4YRqo']});
  p.click(0);assert.equal(p.paths()[1],`/shop/quickcards/payhip-click/pinterest/quickcards_free/${pin}`);
 }
 for(const search of ['?utm_source=pinterest'+base+'&utm_content=someone%40example.org','?utm_source=pinterest'+base+'&utm_content=pin_baby&utm_content=pin_thanks',
   '?utm_source=facebook'+base+'&utm_content=pin_baby']){
  const h=shop({choice:'yes',page:'quickcards.html',search});
  assert.match(h.paths()[0],/^\/shop\/quickcards\/visit\/(pinterest|facebook)\/quickcards_free$/);
  assert.doesNotMatch(h.calls[0].url,/example|pin_/);
 }
});

test('only fresh, shared consent counts on all participating pages, including both homepage URLs', () => {
  for (const page of ['', ...shopPages, 'website-auditor.html', 'website-fix-checklist.html']) {
    const links = ['https://payhip.com/b/Q6StN'];
    const h = shop({page, legacy:'yes', links});
    h.click(0);
    assert.equal(h.calls.length, 0, page);
    assert.equal(h.get('audit-measure-choice').hidden, false, page);
    h.choose('allow');
    assert.equal(h.storage.get(key), 'yes');
    h.click(0);
    assert.equal(h.calls.length, 2, page);
    h.handlers.storage({key, newValue:'no'});
    h.click(0);
    assert.equal(h.calls.length, 2, page);
    const refused = shop({page, legacy:'no', links});
    assert.equal(refused.get('audit-measure-choice').hidden, true);
    assert.equal(refused.get('audit-measure-settings').hidden, false);
    refused.click(0);
    assert.equal(refused.calls.length, 0);
    for (const privacy of [{dnt:'1'}, {gpc:true}]) {
      const blocked = shop({page, links, choice:'yes', ...privacy});
      blocked.choose('allow');
      blocked.click(0);
      assert.equal(blocked.calls.length, 0, page);
    }
  }
});

test('both homepage forms count a single visit and only relevant clicks after consent', () => {
  const links = ['website-auditor.html', 'quote-follow-up.html', 'free-follow-up.html',
    'quickcards-birthday.html', 'product.html', 'https://payhip.com/b/4YRqo',
    'privacy.html', 'https://example.org/product.html', 'index.html#recipes'];
  for (const page of ['', 'index.html']) for (const name of ['page_button', 'page_welcome']) {
    const search = '?utm_source=facebook&utm_medium=organic_social&utm_campaign='+name+'&utm_content=private';
    const h = shop({page, links, search});
    h.choose('allow');
    h.handlers.storage({key, newValue:'yes'});
    links.forEach((_,i) => h.click(i));
    const expected = ['visit','tool-click','tool-click','tool-click','tool-click','product-click','payhip-click'];
    assert.deepEqual(h.paths(), expected.map(event => '/shop/home/'+event+'/facebook/'+name));
    h.choose('settings');
    h.click(5);
    assert.equal(h.calls.length, expected.length);
  }
});

test('all consent panels explain the shared scope in the page language', () => {
  const scope = {en:['homepage','free tools','product pages'], nl:['homepage','gratis hulpmiddelen','productpagina’s'],
    fr:['page d’accueil','outils gratuits','pages produits'], es:['página de inicio','herramientas gratuitas','páginas de productos']};
  for (const page of [...shopPages,'website-auditor.html','website-fix-checklist.html']) {
    const html = readFileSync(new URL('../'+page,import.meta.url),'utf8');
    const lang = html.match(/<html[^>]*\blang="([a-z]{2})"/)[1];
    const panel = html.split('id="audit-measure-choice"')[0].split('<section').pop();
    for (const term of ['GoatCounter', ...scope[lang]]) assert.ok(panel.includes(term), page+' '+term);
  }
});
