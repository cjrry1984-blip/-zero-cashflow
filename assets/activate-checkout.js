/* IZZOPAC Payhip checkout links: static, validated fallback for products
 * that already have a verified Payhip URL in data/checkout-links.json.
 * Never store paid downloads or credentials in the public repository.
 */
(() => {
  'use strict';
  const pinterestPins = new Set(['pin_thanks', 'pin_birthday', 'pin_baby', 'pin_getwell', 'pin_gamenight']);
  const routeDefaults = new Map([
    ['quickcards', ['izzopac_quickcards', 'quickcards']],
    ['followup_kit', ['izzopac_followup', 'followup_kit']],
    ['chaos_premium', ['izzopac_chaos', 'chaos_premium']],
    ['review_referral_kit', ['izzopac_homepage', 'review_referral_kit']]
  ]);
  // Campaign labels only: no visitor identifiers, cookies, fingerprinting or tracking calls.
  function taggedCheckout(url, key, campaignHref) {
    const valid = validUrl(url);
    if (!valid) return null;
    const target = new URL(valid);
    const incoming = new URLSearchParams(location.search);
    const defaults = new URLSearchParams(validUrl(campaignHref) ? new URL(campaignHref).search : '');
    const safeLabel = (params, key) => {
      const values = params.getAll(key);
      return values.length === 1 && /^[a-zA-Z0-9_-]{1,80}$/.test(values[0]) ? values[0] : null;
    };
    const label = name => safeLabel(incoming, name) || safeLabel(defaults, name);
    // Rebuild only allowlisted campaign fields, never config queries or fragments.
    target.search = '';
    target.hash = '';
    const fromChecklist = key === 'website_playbook' && location.pathname.endsWith('/website-fix-checklist.html');
    const [defaultSource, defaultCampaign] = fromChecklist
      ? ['free_checklist', 'checklist_to_playbook']
      : routeDefaults.get(key) || ['izzopac_auditor', 'free_website_audit'];
    target.searchParams.set('utm_source', label('utm_source') || defaultSource);
    target.searchParams.set('utm_medium', label('utm_medium') || 'website');
    target.searchParams.set('utm_campaign', label('utm_campaign') || defaultCampaign);
    // A pin must come from one unambiguous Pinterest link, never a checkout default.
    const sources = incoming.getAll('utm_source');
    const isPinterest = source => source.toLowerCase() === 'pinterest';
    let variant = label('utm_content');
    if (sources.some(isPinterest) || isPinterest(target.searchParams.get('utm_source'))) {
      variant = safeLabel(incoming, 'utm_content');
      if (sources.length !== 1 || !isPinterest(sources[0]) || !pinterestPins.has(variant)) variant = null;
    }
    if (variant) target.searchParams.set('utm_content', variant);
    return target.href;
  }
  const validUrl = value => {
    try {
      const url = new URL(value);
      return url.origin === 'https://payhip.com' &&
        !url.username && !url.password &&
        /^\/b\/[A-Za-z0-9_-]+\/?$/.test(url.pathname) ? url.href : null;
    } catch { return null; }
  };
  async function activate() {
    const followUp = document.querySelector('[data-follow-up-checkout]');
    if (followUp) {
      const destination = taggedCheckout(followUp.getAttribute('href'), 'followup_kit');
      if (destination) followUp.href = destination;
    }
    const links = [...document.querySelectorAll('[data-product-checkout]')];
    if (!links.length) return;
    const setNotice = (key, message) => {
      for (const node of document.querySelectorAll('[data-pending-checkout="' + key + '"]')) {
        node.textContent = message;
        node.hidden = false;
      }
    };
    // Only a verified configuration may expose a purchase link.
    // Keep pending products unavailable while loading and on network errors.
    for (const link of links) link.hidden = true;
    try {
      const response = await fetch('data/checkout-links.json', {cache: 'no-store'});
      if (!response.ok) throw new Error('Checkout configuration unavailable');
      const config = await response.json();
      for (const link of links) {
        const key = link.dataset.productCheckout;
        const entry = config[key];
        const next = entry?.status === 'verified' ? validUrl(entry.url) : null;
        if (next) {
          // Opt in per link so existing product-page attribution stays unchanged.
          const campaignHref = link.getAttribute('data-checkout-campaign') !== null ? link.getAttribute('href') : null;
          link.href = taggedCheckout(next, key, campaignHref);
          link.hidden = false;
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
          for (const pending of document.querySelectorAll('[data-pending-checkout="' + key + '"]')) {
            pending.hidden = true;
          }
        } else {
          // Explicitly pending or invalid configuration: do not offer a checkout.
          link.hidden = true;
          setNotice(key, 'Checkout is temporarily unavailable. Please contact support.');
        }
      }
    } catch {
      for (const link of links) {
        const key = link.dataset.productCheckout;
        link.hidden = true;
        setNotice(key, 'Checkout is temporarily unavailable. Please contact support.');
      }
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', activate, {once:true});
  else activate();
})();
