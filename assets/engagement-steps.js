/* Contextual next step after using a free sample. No storage, cookies, counters or network calls. */
(() => {
  'use strict';
  const page = location.pathname.split('/').pop();
  const isFollowUp = page === 'free-follow-up.html';
  const isCardIdea = /^quickcards-(birthday|thank-you|congratulations|love|get-well|sorry|new-baby|thinking-of-you|christmas|new-year)\.html$/.test(page);
  if (!isFollowUp && !isCardIdea) return;
  const seasonalCampaign = {
    'quickcards-christmas.html': 'quickcards_christmas',
    'quickcards-new-year.html': 'quickcards_new_year'
  }[page];

  // Campaign identifiers may contain only non-personal public labels.
  const inbound = new URLSearchParams(location.search);
  const keys = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content'];
  const valid = key => {
    const values = inbound.getAll(key);
    return values.length === 1 && /^[A-Za-z0-9_-]{1,80}$/.test(values[0]) ? values[0] : null;
  };
  const fullAttribution = keys.slice(0, 3).every(key => valid(key));
  const destination = isFollowUp ? 'product.html' : 'quickcards.html';
  const url = new URL(destination, location.href);
  if (fullAttribution) {
    for (const key of keys) {
      const value = valid(key);
      if (value) url.searchParams.set(key, value);
    }
  } else {
    url.searchParams.set('utm_source', isFollowUp ? 'free_follow_up' : 'free_card_ideas');
    url.searchParams.set('utm_medium', 'website');
    url.searchParams.set('utm_campaign', isFollowUp ? 'followup_kit' : (seasonalCampaign || 'quickcards_studio'));
  }

  for (const button of document.querySelectorAll('button[data-copy]')) {
    button.addEventListener('click', () => {
      const container = button.parentElement;
      if (!container || container.querySelector('.izzopac-after-sample')) return;
      const note = document.createElement('div');
      note.className = 'izzopac-after-sample';
      note.setAttribute('role', 'status');
      const heading = document.createElement('p');
      heading.className = 'izzopac-after-heading';
      heading.textContent = isFollowUp ? 'Want to keep track of the next reply?' : 'Want to turn those words into a card?';
      const detail = document.createElement('p');
      detail.textContent = isFollowUp
        ? 'The free messages are yours to use. The optional Follow-Up Kit adds an Excel tracker and a daily routine.'
        : 'These words are free to copy. QuickCards Studio is an optional printable card maker for €1.99, VAT included where applicable.';
      const anchor = document.createElement('a');
      anchor.href = url.href;
      anchor.textContent = isFollowUp ? 'See what the Follow-Up Kit includes' : 'See printable QuickCards examples';
      note.append(heading, detail, anchor);
      button.insertAdjacentElement('afterend', note);
    });
  }
})();
