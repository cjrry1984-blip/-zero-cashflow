/* Shared quote generator. Campaign labels stay separate from the chosen language. */
(() => {
'use strict';
const byId=id=>document.getElementById(id);
const pages={en:'quote-follow-up.html',es:'quote-follow-up-es.html',fr:'quote-follow-up-fr.html',nl:'quote-follow-up-nl.html'};
const params=new URLSearchParams(location.search);
const single=key=>{const values=params.getAll(key);return values.length===1?values[0]:''};
const variant=single('utm_content');
const source=single('utm_source');
const medium=single('utm_medium');
const social=['facebook','instagram','linkedin','pinterest','tiktok','youtube','threads','x','reddit'].includes(source);
const campaign=single('utm_campaign')==='quote30' && social && params.getAll('utm_medium').length<=1
 && (['paid_social','organic_social'].includes(medium) || source==='facebook');
const organicPost=source==='facebook' && medium==='organic_social' &&
 ((single('utm_campaign')==='jan27_free_followup' && variant==='new_year_routine') ||
  (single('utm_campaign')==='quote30' && variant==='cleaning_choice'));
// Our Facebook page button and pinned welcome post arrive through the homepage and carry no variant.
const facebookPage=source==='facebook' && medium==='organic_social' &&
 ['page_button','page_welcome'].includes(single('utm_campaign')) && !params.has('utm_content');
const sharedTool=source==='visitor_share' && medium==='share' && single('utm_campaign')==='quote_generator';
// The Google Ads quote30 campaign keeps its own paid label; no other search source or medium qualifies.
const googleAds=source==='google' && medium==='cpc' && single('utm_campaign')==='quote30';
const knownVariant=['photo','freelance','es','nl','fr','january_reply'].includes(variant) || /^(question_a|example_b)_(en|nl|fr|es)$/.test(variant);
function tagCampaign(url){
 if(organicPost || sharedTool || facebookPage){
  url.searchParams.set('utm_source',source);
  url.searchParams.set('utm_medium',medium);
  url.searchParams.set('utm_campaign',single('utm_campaign'));
  if(organicPost)url.searchParams.set('utm_content',variant);
  else url.searchParams.delete('utm_content');
  return url;
 }
 if(googleAds){
  url.searchParams.set('utm_source','google');url.searchParams.set('utm_medium','cpc');
  url.searchParams.set('utm_campaign','quote30');
  if(knownVariant)url.searchParams.set('utm_content',variant);
  return url;
 }
 if(campaign){
  url.searchParams.set('utm_source',source);url.searchParams.set('utm_medium',medium==='paid_social'?'paid_social':'organic_social');
  url.searchParams.set('utm_campaign','quote30');
  if(knownVariant)url.searchParams.set('utm_content',variant);
 }
 return url;
}
const pageLanguage=document.documentElement.lang;
const explicit=single('lang');
// An explicit choice wins; only the English entry page infers a campaign language.
const language=Object.hasOwn(pages,explicit)?explicit:
 pageLanguage==='en' && campaign && ['es','nl','fr'].includes(variant)?variant:pageLanguage;
function languageUrl(lang){
 const url=tagCampaign(new URL(pages[lang],location.href));
 // Keep an intentional English choice from being overridden by the entry campaign.
 if(lang==='en')url.searchParams.set('lang','en');
 return url;
}
if(language!==pageLanguage){location.replace(languageUrl(language).href);return;}
for(const link of document.querySelectorAll('a[data-ui-language]'))link.href=languageUrl(link.dataset.uiLanguage).href;
byId('kit').href=tagCampaign(new URL(byId('kit').href)).href;
byId('lang').value=pageLanguage;
const words={
en:['Your quote','Hi,','Best,','[Your name]','Studio portraits',
['I wanted to check that my quote reached you. Would you like me to resend it?','Did you get my quote? I can resend it if needed.'],
['If you’re comparing quotes, I can separate the essentials from the optional items. Would a breakdown help?','Would it help if I listed the extras separately?'],
['You asked me to check back around now. Is this a good time to revisit the quote?','As agreed, I’m checking back. Is now a good time to revisit the quote?'],
['I’ll close this enquiry for now. If you want to pick it up again, you’re welcome to reply here. No reply needed today.','I’ll close this enquiry for now. Feel free to get back in touch if things change.']],
es:['Tu presupuesto','Hola,','Un saludo,','[Tu nombre]','Retratos en estudio',
['Quería confirmar que recibiste el presupuesto. ¿Te gustaría que te lo enviara de nuevo?','¿Te llegó el presupuesto? Puedo reenviártelo.'],
['Si estás comparando presupuestos, puedo separar lo imprescindible de los extras. ¿Te ayudaría ese desglose?','¿Te serviría ver los extras por separado?'],
['Me pediste que te escribiera por estas fechas. ¿Te viene bien retomar el presupuesto ahora?','Como acordamos, vuelvo a escribirte. ¿Revisamos el presupuesto?'],
['Dejo la consulta cerrada por ahora. Si quieres retomar el proyecto, puedes responder a este correo. No hace falta que contestes hoy.','Cierro la consulta por ahora. Si cambia algo, puedes volver a escribirme.']],
fr:['Votre devis','Bonjour,','Bien cordialement,','[Votre nom]','Portraits en studio',
['Je voulais vérifier que vous aviez bien reçu mon devis. Souhaitez-vous que je vous le renvoie ?','Avez-vous reçu mon devis ? Je peux vous le renvoyer.'],
['Si vous comparez plusieurs devis, je peux détailler les options à part. Est-ce que cela vous aiderait ?','Souhaitez-vous voir le prix des options séparément ?'],
['Vous m’aviez proposé de reprendre contact à cette période. Est-ce le bon moment pour revoir le devis ?','Comme convenu, je vous recontacte. On reprend le devis ?'],
['Je clos votre demande pour le moment. Si le projet reprend, vous pouvez me répondre ici. Aucune réponse nécessaire aujourd’hui.','Je clos la demande pour le moment. Vous pouvez me recontacter si besoin.']],
nl:['Je offerte','Hallo,','Met vriendelijke groeten,','[Je naam]','Studioportretten',
['Ik wilde even nagaan of je mijn offerte goed ontvangen hebt. Zal ik ze nog eens doorsturen?','Heb je mijn offerte ontvangen? Ik kan ze opnieuw sturen.'],
['Als je offertes vergelijkt, kan ik de extra opties apart zetten. Zou dat helpen?','Zal ik de extra opties apart vermelden?'],
['Je vroeg me om rond deze tijd opnieuw contact op te nemen. Past het nu om de offerte verder te bespreken?','Zoals afgesproken kom ik even terug op de offerte. Past het nu?'],
['Ik sluit je aanvraag voorlopig af. Als je het project weer wilt oppakken, kun je hierop antwoorden. Je hoeft nu niets te doen.','Ik sluit je aanvraag voorlopig af. Laat gerust iets weten als je verder wilt.']]
};
function render(){
 const lang=byId('lang').value,w=words[lang],short=byId('format').selectedIndex,job=byId('job');
 job.placeholder=w[4];
 const title=w[0]+(job.value.trim()?' — '+job.value.trim():'');
 const body=w[5+byId('stage').selectedIndex][short];
 const draft=byId('draft');draft.lang=lang;
 draft.value=short?(job.value.trim()?job.value.trim()+' · ':'')+body:[title,w[1],body,w[2]+'\n'+w[3]].join('\n\n');
 byId('status').textContent='';
}
for(const id of ['lang','stage','format','job'])byId(id).oninput=render;
byId('draft').oninput=()=>byId('status').textContent='';
// Reset the quote details while retaining the user's freely chosen message language.
byId('reset').onclick=()=>{for(const id of ['stage','format'])byId(id).selectedIndex=0;byId('job').value='';render()};
byId('copy').onclick=async()=>{const draft=byId('draft'),status=byId('status');try{await navigator.clipboard.writeText(draft.value);status.textContent=status.dataset.copied}catch{draft.focus();draft.select();status.textContent=status.dataset.copyFallback}};
render();
})();
