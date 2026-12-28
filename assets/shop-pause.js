/* IZZOPAC shop pause: one switch for every Payhip purchase link on this website.
 *
 *   true   the paid products are hidden in Payhip. Every purchase link is replaced by
 *          a short notice, with a link to the free version when there is one.
 *   false  the website works exactly as it does without this file.
 *
 * Change only the word true or false on the next line. No other file needs to change.
 */
const SHOP_PAUSED = true;

(() => {
  'use strict';
  if (!SHOP_PAUSED) return;

  const texts = {
    en: {
      notice: 'is temporarily not for sale.',
      product: 'This product',
      cards: 'Use the free card messages',
      game: 'Play the free game',
      checklist: 'Use the free website checklist',
      audit: 'Run the free website check',
      followup: 'Use the free message templates',
      calculator: 'Use the free calculator'
    },
    nl: {notice: 'is tijdelijk niet te koop.', product: 'Dit product', followup: 'Gebruik de gratis berichtgenerator'},
    fr: {notice: 'n’est pas en vente pour le moment.', product: 'Ce produit', followup: 'Utiliser le générateur gratuit de messages'},
    es: {notice: 'no está a la venta temporalmente.', product: 'Este producto', followup: 'Usar el generador gratuito de mensajes'}
  };
  const language = document.documentElement.lang.slice(0, 2).toLowerCase();
  const text = {...texts.en, ...texts[language]};
  const page = location.pathname.split('/').pop() || 'index.html';

  // Named where the notice stands next to a free item, so nobody thinks the free item is gone.
  const names = {'4YRqo': 'QuickCards Studio', 'kh8iA': 'Chaos Button Premium', 'xCQTj': 'The Website Fix Playbook', 'AhQ4D': 'This website review'};

  // Free alternative per Payhip product. Products that are not listed have no free version.
  const free = {
    '4YRqo': ['cards', 'quickcards-birthday.html'],
    'kh8iA': ['game', page === 'chaos-button.html' ? '#modeTitle' : 'chaos-button.html'],
    'xCQTj': page === 'website-fix-checklist.html'
      ? ['audit', 'website-auditor.html']
      : ['checklist', 'website-fix-checklist.html'],
    'Q6StN': ['followup', {nl: 'quote-follow-up-nl.html', fr: 'quote-follow-up-fr.html', es: 'quote-follow-up-es.html'}[language] || 'free-follow-up.html'],
    'AhQ4D': ['audit', 'website-auditor.html'],
    // The ROI Studio is only sold on the page of the free calculator.
    'Bo4CA': ['calculator', '#calculator']
  };

  const productOf = link => {
    let url, path;
    try { url = new URL(link.href); path = decodeURIComponent(url.pathname); } catch { return null; }
    if (!/^(www\.)?payhip\.com\.?$/.test(url.hostname)) return null;
    if (path.replace(/\/+$/, '') === '/buy') return '';
    return path.startsWith('/b/') ? path.slice(3).split('/')[0] : null;
  };

  for (const link of document.querySelectorAll('a[href]')) {
    const product = productOf(link);
    if (product === null) continue;
    // A purchase button keeps its look and place; a link inside a sentence stays inline.
    const button = Boolean(link.className || link.getAttribute('style'));
    const box = document.createElement(button ? 'div' : 'small');
    box.setAttribute('data-shop-paused', product);
    const message = `${Object.hasOwn(names, product) ? names[product] : text.product} ${text.notice}`;
    if (button) {
      const notice = document.createElement('p');
      notice.textContent = message;
      notice.style.cssText = 'margin:0 0 10px;font-weight:700';
      box.style.marginBottom = '14px';
      box.append(notice);
    } else {
      box.style.fontSize = getComputedStyle(link).fontSize;
      box.append(message);
    }
    if (Object.hasOwn(free, product)) {
      const [label, href] = free[product];
      const alternative = document.createElement('a');
      alternative.href = href;
      alternative.textContent = text[label];
      if (link.className) alternative.className = link.className;
      if (link.getAttribute('style')) alternative.setAttribute('style', link.getAttribute('style'));
      // Existing campaign labels travel along only where preserve-campaign.js already allows it.
      alternative.setAttribute('data-preserve-campaign', '');
      box.append(' ', alternative);
    }
    link.replaceWith(box);
    const shown = button && box.querySelector('a');
    if (shown && getComputedStyle(shown).display === 'inline') shown.style.display = 'inline-block';
  }
  // The pause notice replaces the separate "checkout unavailable" messages.
  for (const pending of document.querySelectorAll('[data-pending-checkout]')) pending.remove();
})();
