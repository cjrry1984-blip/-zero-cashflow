/* Preserve public campaign labels on selected, fixed IZZOPAC links. */
(() => {
  'use strict';
  const incoming = new URLSearchParams(location.search);
  const required = ['utm_source', 'utm_medium', 'utm_campaign'];
  const safe = key => {
    const values = incoming.getAll(key);
    return values.length === 1 && /^[a-zA-Z0-9_-]{1,80}$/.test(values[0]) ? values[0] : null;
  };
  if (!required.every(key => safe(key))) return;
  // The homepage's free links keep their own labels, except for our Facebook page button and welcome post.
  const facebookPage = safe('utm_source') === 'facebook' && safe('utm_medium') === 'organic_social' &&
    ['page_button','page_welcome'].includes(safe('utm_campaign'));
  // Filter before forwarding to a product page or a direct Playbook link.
  const pinterestPins = ['pin_thanks', 'pin_birthday', 'pin_baby', 'pin_getwell', 'pin_gamenight'];
  const content = safe('utm_content');
  const keepContent = !facebookPage && content &&
    (safe('utm_source').toLowerCase() !== 'pinterest' || pinterestPins.includes(content));
  const homepageTargets = [
    'website-auditor.html', 'website-fix-checklist.html', 'quote-follow-up.html', 'product.html',
    'quickcards.html', 'quickcards-birthday.html', 'quickcards-christmas.html', 'quickcards-new-year.html',
    'chaos-button.html', 'free-follow-up.html'
  ];
  for (const link of document.querySelectorAll('a[data-preserve-campaign]')) {
    const raw = link.getAttribute('href');
    if (!raw) continue;
    const target = new URL(raw, location.href);
    const localPath = raw.split(/[?#]/, 1)[0];
    if (link.getAttribute('data-preserve-campaign') === 'facebook-page') {
      if (!facebookPage || target.origin !== location.origin || !homepageTargets.includes(localPath)) continue;
      for (const key of required) target.searchParams.set(key, safe(key));
      target.searchParams.delete('utm_content');
      link.href = target.href;
      continue;
    }
    const local = target.origin === location.origin && ['website-fix-checklist.html', 'quickcards.html', 'product.html', 'product-nl.html', 'product-fr.html', 'product-es.html', 'free-follow-up.html', 'quickcards-birthday.html', 'quickcards-thank-you.html', 'quickcards-christmas.html', 'quickcards-new-year.html'].includes(localPath);
    const playbook = target.origin === 'https://payhip.com' && target.pathname === '/b/xCQTj' && !target.username && !target.password;
    // The Facebook page and scheduled follow-ups may continue through the generator.
    const reminder = raw === 'quote-follow-up.html' && target.origin === location.origin &&
      safe('utm_source') === 'facebook' && safe('utm_medium') === 'organic_social' &&
      (facebookPage || (safe('utm_campaign') === 'quote30' && ['january_reply','cleaning_choice'].includes(safe('utm_content'))) ||
       (safe('utm_campaign') === 'jan27_free_followup' && safe('utm_content') === 'new_year_routine'));
    // Extend only the generated pause notices, never ordinary links.
    const freeAlternative = target.origin === location.origin && [
      'chaos-button.html', 'website-auditor.html', 'quote-follow-up-nl.html',
      'quote-follow-up-fr.html', 'quote-follow-up-es.html'
    ].includes(raw) && link.closest?.('[data-shop-paused]');
    if (!local && !playbook && !reminder && !freeAlternative) continue;
    for (const key of required) target.searchParams.set(key, safe(key));
    if (keepContent) target.searchParams.set('utm_content', content);
    else target.searchParams.delete('utm_content');
    link.href = target.href;
  }
})();
