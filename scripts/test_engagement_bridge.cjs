'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const test = require('node:test');
const ROOT = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(ROOT, 'assets/engagement-steps.js'), 'utf8');
const preserve = fs.readFileSync(path.join(ROOT, 'assets/preserve-campaign.js'), 'utf8');
const slugList=['birthday','thank-you','congratulations','love','get-well','sorry','new-baby','thinking-of-you','christmas','new-year'];

class Node {
 constructor(tag='div') {this.tag=tag;this.children=[];this.handlers={};this.attributes={};this.textContent='';this.parentElement=null;this.href=null;}
 addEventListener(name,fn){this.handlers[name]=fn;}
 setAttribute(name,value){this.attributes[name]=value;}
 append(...nodes){for(const node of nodes){node.parentElement=this;this.children.push(node);}}
 insertAdjacentElement(where,node){assert.equal(where,'afterend');this.parentElement.append(node);}
 querySelector(selector){
  if(selector!=='.izzopac-after-sample')throw Error('unexpected selector');
  return this.children.find(x=>x.className==='izzopac-after-sample')||null;
 }
 click(){this.handlers.click?.();}
}
function visit(page,search='',buttonCount=3){
 const containerList=Array.from({length:buttonCount},()=>{
  const parent=new Node();
  const button=new Node('button');parent.append(button);
  return {parent,button};
 });
 const doc={
  querySelectorAll(selector){assert.equal(selector,'button[data-copy]');return containerList.map(x=>x.button);},
  createElement(name){return new Node(name);}
 };
 vm.runInNewContext(source,{URL,URLSearchParams,
   location:new URL('https://cjrry1984-blip.github.io/-zero-cashflow/'+page+search),
   document:doc}, {timeout:1000});
 return containerList;
}
for(const slug of slugList){
 test('card sample '+slug+' reveals a helpful optional next step on first copy',()=>{
  const cards=visit('quickcards-'+slug+'.html');
  assert.equal(cards[0].parent.children.length,1);
  cards[0].button.click();
  assert.equal(cards[0].parent.children.length,2);
  const note=cards[0].parent.children[1];
  assert.equal(note.className,'izzopac-after-sample');
  assert.equal(note.attributes.role,'status');
  assert.equal(note.children.length,3);
  assert.match(note.children[2].href,/quickcards\.html/);
  assert.match(note.children[1].textContent,/optional/);
  cards[0].button.click();
  assert.equal(cards[0].parent.children.length,2,'no duplicate prompts');
  assert.equal(cards[1].parent.children.length,1,'no prompts before their own copy action');
 });
}
test('free follow-up sample points to existing paid kit only after interaction',()=>{
 const cards=visit('free-follow-up.html');
 assert.equal(cards[0].parent.children.length,1);
 cards[0].button.click();
 assert.match(cards[0].parent.children[1].children[2].href,/product\.html/);
 assert.match(cards[0].parent.children[1].children[1].textContent,/optional/);
});
test('organic campaign source persists in a free-to-product link',()=>{
 const cards=visit('quickcards-birthday.html','?utm_source=facebook&utm_medium=organic_social&utm_campaign=dec26_quickcards&utm_content=hello');
 cards[0].button.click();
 const url=new URL(cards[0].parent.children[1].children[2].href);
 assert.equal(url.searchParams.get('utm_source'),'facebook');
 assert.equal(url.searchParams.get('utm_campaign'),'dec26_quickcards');
 assert.equal(url.searchParams.get('utm_content'),'hello');
});
test('unsafe duplicate, email-like or oversized campaign labels never get forwarded',()=>{
 for (const search of [
   '?utm_source=facebook&utm_source=reddit&utm_medium=organic_social&utm_campaign=test',
   '?utm_source=foo%40example.com&utm_medium=social&utm_campaign=test',
   '?utm_source=facebook&utm_medium=social&utm_campaign='+('a'.repeat(90)),
 ]) {
  const cards=visit('free-follow-up.html',search);
  cards[0].button.click();
  const url=new URL(cards[0].parent.children[1].children[2].href);
  assert.equal(url.searchParams.get('utm_source'),'free_follow_up');
  assert.equal(url.searchParams.get('utm_campaign'),'followup_kit');
 }
});
test('does nothing on unsupported pages',()=>{
 const cards=visit('index.html');
 cards[0].button.click();
 assert.equal(cards[0].parent.children.length,1);
});
test('free samples load both private JS and optional style; no third parties',()=>{
 for(const page of ['free-follow-up.html',...slugList.map(s=>'quickcards-'+s+'.html')]){
  const html=fs.readFileSync(path.join(ROOT,page),'utf8');
  assert.equal(html.split('src="assets/engagement-steps.js"').length-1,1);
  assert.equal(html.split('src="assets/preserve-campaign.js"').length-1,1);
  assert.match(html,/href="assets\/engagement-steps\.css"/);
  assert.match(html,/data-preserve-campaign href="(product|quickcards)\.html/);
 }
 assert.doesNotMatch(source.replace(/\/\*[\s\S]*?\*\//g,''), /document\.cookie|localStorage|sessionStorage|fetch\(|sendBeacon|XMLHttpRequest/);
});
test('product price and checkout are first on mobile and retain original safe checkout route',()=>{
 const product=fs.readFileSync(path.join(ROOT,'product.html'),'utf8');
 assert.match(product, /href="assets\/product\.css"/);
 const productCss=fs.readFileSync(path.join(ROOT,'assets/product.css'),'utf8');
 assert.match(productCss,/@media\(max-width:720px\)\{\.product-layout\{display:flex;flex-direction:column;/);
 assert.match(productCss, /\.product-box\{order:-1/);
 assert.match(product,/<aside class="product-box" id="purchase">/);
 assert.match(product,/href="#purchase"/);
 assert.equal(product.split('data-follow-up-checkout').length-1,1);
 assert.match(product,/href="https:\/\/payhip\.com\/b\/Q6StN"/);
});
test('QuickCards mobile price card is placed before the long descriptions',()=>{
 const html=fs.readFileSync(path.join(ROOT,'quickcards.html'),'utf8');
 assert.match(html, /\.price\{order:-1;width:100%\}/);
 assert.match(html,/id="quickcards-purchase"/);
 assert.match(html,/href="#quickcards-purchase"/);
 assert.equal(html.split('data-product-checkout="quickcards"').length-1,1);
});
test('campaign whitelist contains intended next-step targets only',()=>{
 assert.match(preserve,/'product\.html'/);
 assert.match(preserve,/'free-follow-up\.html'/);
 assert.match(preserve,/target\.origin === location\.origin/);
 assert.match(preserve,/target\.origin === 'https:\/\/payhip\.com'/);
 assert.match(preserve,/!target\.username && !target\.password/);
});

for (const slug of ['christmas', 'new-year']) {
 test('seasonal '+slug+' copies exactly the visible free message and handles clipboard failure', async()=>{
  const html=fs.readFileSync(path.join(ROOT,'quickcards-'+slug+'.html'),'utf8');
  const samples=[...html.matchAll(/<article class="sample"><span>[^<]+<\/span><p>([^<]+)<\/p><button type="button" data-copy="([^"]+)">Copy this message<\/button><\/article>/g)];
  assert.equal(samples.length,3);
  assert.equal(new Set(samples.map(sample=>sample[1])).size,3);
  const inline=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.equal(inline.length,1);
  const original=fs.readFileSync(path.join(ROOT,'quickcards-thank-you.html'),'utf8');
  assert.equal(inline[0][1],original.match(/<script>([\s\S]*?)<\/script>/)[1]);
  const buttons=samples.map(sample=>{
   assert.equal(sample[1],sample[2]);
   return {dataset:{copy:sample[2]},textContent:'Copy this message',
    addEventListener(name,fn){assert.equal(name,'click');this.click=fn;}};
  });
  const copied=[];
  let reject=false;
  vm.runInNewContext(inline[0][1],{
   document:{querySelectorAll(selector){assert.equal(selector,'[data-copy]');return buttons;}},
   navigator:{clipboard:{async writeText(value){if(reject)throw Error('denied');copied.push(value);}}}
  },{timeout:1000});
  for (const button of buttons) {
   await button.click();
   assert.equal(button.textContent,'Copied');
  }
  assert.deepEqual(copied,samples.map(sample=>sample[1]));
  reject=true;
  await buttons[0].click();
  assert.equal(buttons[0].textContent,'Select the text above to copy');
  assert.equal(copied.length,3);
 });
}
