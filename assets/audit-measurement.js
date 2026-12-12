/* Opt-in aggregate counts only. No third-party script, identifiers or raw URLs. */
(() => {
  'use strict';
  const page = location.pathname.endsWith('/website-auditor.html') ? 'auditor' :
    location.pathname.endsWith('/website-fix-checklist.html') ? 'checklist' : '';
  if (!page) return;
  const key = 'izzopac_audit_measurement_v1';
  const params = new URLSearchParams(location.search);
  const allow = (name, values) => {
    const v = params.getAll(name);
    return v.length === 1 && values.includes(v[0]) ? v[0] : 'other';
  };
  const source = allow('utm_source', ['auditor','auditor_results','website_auditor','free_checklist','website_fix_checklist','photography_checklist','booking_challenge','facebook','instagram','linkedin','community','organic']);
  const campaign = allow('utm_campaign', ['photographer_booking_flow','free_website_audit','free_audit','free_checklist','checklist_to_playbook','dec_website_audit','auditor','website_fix_playbook']);
  const prefix = params.get('measurement_test') === '1' ? 'test-' : '';
  const events = new Set(['audit-start','audit-success','audit-error','checklist-click','recommendation-click','payhip-click']);
  const blocked = () => navigator.globalPrivacyControl === true || navigator.doNotTrack === '1' || window.doNotTrack === '1';
  const get = id => document.getElementById(id);
  const panel = get('audit-measure-choice'), status = get('audit-measure-status'), settings = get('audit-measure-settings');
  if (!panel || !status || !settings) return;
  let choice = '', sent = false;
  try { choice = localStorage.getItem(key) || ''; } catch (_) {}
  const remember = value => { choice = value; try { localStorage.setItem(key, value); } catch (_) {} };
  function count(event) {
    if (choice !== 'yes' || blocked() || (event !== 'visit' && !events.has(event))) return;
    if (event === 'visit') { if (sent) return; sent = true; }
    // Documented public pixel endpoint. No referrer, query, credentials or screen data.
    const url = new URL('https://izzopac-solutions.goatcounter.com/count');
    url.searchParams.set('p', '/' + prefix + 'website-fix/' + page + '/' + event + '/' + source + '/' + campaign);
    url.searchParams.set('t', 'IZZOPAC ' + page + ' ' + event);
    url.searchParams.set('e', event === 'visit' ? '0' : '1');
    url.searchParams.set('r', '');
    url.searchParams.set('q', '');
    url.searchParams.set('s', '0,0,1');
    try { fetch(url.href, {mode:'no-cors',credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',keepalive:true}).catch(() => {}); } catch (_) {}
  }
  function update() {
    panel.hidden = blocked() || choice === 'yes' || choice === 'no';
    settings.hidden = blocked() || !panel.hidden;
    status.textContent = blocked() ? 'Optional statistics are off because of your browser privacy preference.' :
      choice === 'yes' ? 'Optional statistics: on.' : 'Optional statistics: off.';
    if (choice === 'yes') count('visit');
  }
  get('audit-measure-allow').addEventListener('click', () => { if (!blocked()) remember('yes'); update(); });
  get('audit-measure-decline').addEventListener('click', () => { remember('no'); update(); });
  settings.addEventListener('click', () => { remember(''); update(); if (!panel.hidden) get('audit-measure-allow').focus(); });
  // Stop immediately when consent changes in another tab.
  window.addEventListener('storage', e => { if (e.key === key || e.key === null) { choice = e.newValue || ''; update(); } });
  globalThis.izzopacAuditCount = event => { if (page === 'auditor' && events.has(event)) count(event); };
  document.querySelectorAll('a[data-audit-event]').forEach(a => a.addEventListener('click', () => {
    if (!a.hidden && events.has(a.dataset.auditEvent)) count(a.dataset.auditEvent);
  }));
  update();
})();
