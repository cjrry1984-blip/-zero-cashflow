/* Opt-in aggregate counts only. No third-party script, identifiers or raw URLs. */
(() => {
  'use strict';
  const file = location.pathname.split('/').pop();
  // Free tool pages keep their original labels; product and campaign pages are counted under "shop".
  const tools = {'website-auditor.html': 'auditor', 'website-fix-checklist.html': 'checklist'};
  const shop = /^(quote-follow-up(-(es|fr|nl))?|product(-(es|fr|nl))?|quickcards(-[a-z]+(-[a-z]+)*)?|chaos-button)\.html$/.test(file);
  const home = file === '' || file === 'index.html';
  const page = home ? 'home' : tools[file] || (shop ? file.slice(0, -5) : '');
  if (!page) return;
  const section = tools[file] ? 'website-fix' : 'shop';
  // A prior yes covered only two free tools. Require a fresh opt-in for the wider scope.
  const key = 'izzopac_audit_measurement_v2';
  const params = new URLSearchParams(location.search);
  const allow = (name, values) => {
    const v = params.getAll(name);
    return v.length === 1 && values.includes(v[0]) ? v[0] : 'other';
  };
  const source = allow('utm_source', ['auditor','auditor_results','website_auditor','free_checklist','website_fix_checklist','photography_checklist','booking_challenge','facebook','instagram','linkedin','community','organic','google','pinterest','itchio','quote_tool']);
  const campaign = allow('utm_campaign', ['photographer_booking_flow','free_website_audit','free_audit','free_checklist','checklist_to_playbook','dec_website_audit','auditor','website_fix_playbook','quote30','quickcards_free','chaos_free','page_welcome','page_button']);
  // Our five Pinterest pins are counted separately; any other variant is never sent.
  const pin = source === 'pinterest' ? allow('utm_content', ['pin_thanks','pin_birthday','pin_baby','pin_getwell','pin_gamenight']) : 'other';
  const variant = pin === 'other' ? '' : '/' + pin;
  const prefix = params.get('measurement_test') === '1' ? 'test-' : '';
  const events = new Set(['audit-start','audit-success','audit-error','checklist-click','recommendation-click','payhip-click','product-click','tool-click']);
  const blocked = () => navigator.globalPrivacyControl === true || navigator.doNotTrack === '1' || window.doNotTrack === '1';
  const get = id => document.getElementById(id);
  const panel = get('audit-measure-choice'), status = get('audit-measure-status'), settings = get('audit-measure-settings');
  if (!panel || !status || !settings) return;
  const text = status.dataset || {};
  // Some page styles give buttons a display value; keep hidden controls hidden.
  const setHidden = (el, hidden) => { el.hidden = hidden; if (el.style) el.style.display = hidden ? 'none' : ''; };
  let choice = '', sent = false;
  try {
    const saved = localStorage.getItem(key);
    choice = saved || '';
    if (saved == null && localStorage.getItem('izzopac_audit_measurement_v1') === 'no') choice = 'no';
  } catch (_) {}
  const remember = value => { choice = value; try { localStorage.setItem(key, value); } catch (_) {} };
  function count(event) {
    if (choice !== 'yes' || blocked() || (event !== 'visit' && !events.has(event))) return;
    if (event === 'visit') { if (sent) return; sent = true; }
    // Documented public pixel endpoint. No referrer, query, credentials or screen data.
    const url = new URL('https://izzopac-solutions.goatcounter.com/count');
    url.searchParams.set('p', '/' + prefix + section + '/' + page + '/' + event + '/' + source + '/' + campaign + variant);
    url.searchParams.set('t', 'IZZOPAC ' + page + ' ' + event);
    url.searchParams.set('e', event === 'visit' ? '0' : '1');
    url.searchParams.set('r', '');
    url.searchParams.set('q', '');
    url.searchParams.set('s', '0,0,1');
    try { fetch(url.href, {mode:'no-cors',credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',keepalive:true}).catch(() => {}); } catch (_) {}
  }
  function update() {
    setHidden(panel, blocked() || choice === 'yes' || choice === 'no');
    setHidden(settings, blocked() || !panel.hidden);
    status.textContent = blocked() ? (text.blocked || 'Optional statistics are off because of your browser privacy preference.') :
      choice === 'yes' ? (text.on || 'Optional statistics: on.') : (text.off || 'Optional statistics: off.');
    if (choice === 'yes') count('visit');
  }
  get('audit-measure-allow').addEventListener('click', () => { if (!blocked()) remember('yes'); update(); });
  get('audit-measure-decline').addEventListener('click', () => { remember('no'); update(); });
  settings.addEventListener('click', () => { remember(''); update(); if (!panel.hidden) get('audit-measure-allow').focus(); });
  // Stop immediately when consent changes in another tab.
  window.addEventListener('storage', e => { if (e.key === key || e.key === null) { choice = e.newValue || ''; update(); } });
  globalThis.izzopacAuditCount = event => { if (page === 'auditor' && events.has(event)) count(event); };
  // Only the destination type is counted, never the link itself.
  const linkEvent = a => {
    if (a.dataset && a.dataset.auditEvent) return a.dataset.auditEvent;
    let target;
    try { target = new URL(a.href, location.href); } catch (_) { return ''; }
    if (target.protocol === 'https:' && /(^|\.)payhip\.com$/.test(target.hostname)) return 'payhip-click';
    if (home && target.origin === location.origin &&
        /\/(website-auditor|website-fix-checklist|quote-follow-up|free-follow-up|quickcards-(birthday|christmas|new-year))\.html$/.test(target.pathname)) return 'tool-click';
    if (section === 'shop' && target.origin === location.origin &&
        /\/(product(-(es|fr|nl))?|quickcards|chaos-button)\.html$/.test(target.pathname) &&
        target.pathname !== location.pathname) return 'product-click';
    return '';
  };
  document.querySelectorAll('a[data-audit-event], a[href]').forEach(a => a.addEventListener('click', () => {
    const event = linkEvent(a);
    if (!a.hidden && events.has(event)) count(event);
  }));
  update();
})();
