/* Helpful, opt-in exploration links. No cookies, analytics, pop-ups or network requests. */
(() => {
  'use strict';
  const base = location.pathname.split('/').pop() || 'index.html';
  const route = {
    'website-auditor.html': {
      title: 'What would you like to improve next?',
      intro: 'Your free scan is a starting point. Choose the next step that suits you.',
      links: [
        ['Free', 'Use the 5-step fix checklist', 'Pick two practical changes and retest your website.', 'website-fix-checklist.html'],
        ['Optional €9', 'Explore the DIY Website Fix Playbook', 'See the structured guide before deciding to buy.', 'website-auditor.html#website-fix-playbook'],
        ['Optional €29', 'Get a personal website review', 'A human review of up to three public pages.', 'website-review.html']
      ]
    },
    'website-fix-checklist.html': {
      title: 'Keep making progress',
      intro: 'You can try each of these without creating an account.',
      links: [
        ['Free', 'Run a mobile website audit', 'Check your scores, make a change, and compare.', 'website-auditor.html'],
        ['Free', 'Try customer follow-up templates', 'Three reusable messages to keep enquiries moving.', 'free-follow-up.html'],
        ['Optional', 'Explore the Website Fix Playbook', 'A structured DIY guide, separate from the free checklist.', 'website-auditor.html#website-fix-playbook']
      ]
    },
    'quickcards.html': {
      title: 'Need inspiration before deciding?',
      intro: 'Try our free wording ideas. The printable studio remains an optional purchase.',
      links: [
        ['Free', 'Birthday card ideas', 'Short personal messages you can adapt.', 'quickcards-birthday.html'],
        ['Free', 'Thank-you card ideas', 'Find the right words for a thoughtful note.', 'quickcards-thank-you.html'],
        ['Free', 'Play the Chaos Button', 'A quick conversation game for friends and family.', 'chaos-button.html']
      ]
    },
    'chaos-button.html': {
      title: 'Another small thing to try',
      intro: 'No account needed for these free resources.',
      links: [
        ['Free', 'Birthday card messages', 'A few words that feel personal.', 'quickcards-birthday.html'],
        ['Free', 'Thank-you card messages', 'Get ideas for a quick note.', 'quickcards-thank-you.html'],
        ['Explore', 'See more free tools', 'Browse the full IZZOPAC tool collection.', 'start.html']
      ]
    },
    'product.html': {
      title: 'Try something free first',
      intro: 'See whether the approach works for you before purchasing a toolkit.',
      links: [
        ['Free', 'Copy three follow-up messages', 'Practical examples for enquiries and estimates.', 'free-follow-up.html'],
        ['Free', 'Calculate the value of saved time', 'Use the simple ROI calculator.', 'tools/roi-calculator.html'],
        ['Free', 'Check your business website', 'Explore the free mobile website audit.', 'website-auditor.html']
      ]
    },
    'product-nl.html': {
      eyebrow: 'ONTDEK MEER',
      title: 'Probeer eerst iets gratis',
      intro: 'Bekijk of deze aanpak bij je past voordat je een toolkit koopt.',
      action: 'Bekijk deze optie',
      privacy: 'Je hoeft niet in te loggen en er zijn geen trackingcookies nodig om deze links te bekijken. Betaalde producten en diensten blijven altijd optioneel.',
      links: [
        ['Gratis', 'Kopieer drie opvolgberichten', 'Praktische voorbeelden in het Engels voor aanvragen en offertes.', 'free-follow-up.html'],
        ['Gratis', 'Bereken de waarde van bespaarde tijd', 'Gebruik de eenvoudige ROI-calculator in het Engels.', 'tools/roi-calculator.html'],
        ['Gratis', 'Controleer je bedrijfswebsite', 'Ontdek de gratis mobiele website-audit in het Engels.', 'website-auditor.html']
      ]
    },
    'product-fr.html': {
      eyebrow: 'POUR ALLER PLUS LOIN',
      title: 'Essayez d’abord une ressource gratuite',
      intro: 'Vérifiez si cette approche vous convient avant d’acheter un kit.',
      action: 'Découvrir cette option',
      privacy: 'Aucune connexion ni aucun cookie de suivi n’est nécessaire pour consulter ces liens. Les produits et services payants restent toujours facultatifs.',
      links: [
        ['Gratuit', 'Copiez trois messages de relance', 'Des exemples pratiques en anglais pour les demandes et les devis.', 'free-follow-up.html'],
        ['Gratuit', 'Calculez la valeur du temps gagné', 'Utilisez le calculateur simple de retour sur investissement, en anglais.', 'tools/roi-calculator.html'],
        ['Gratuit', 'Vérifiez votre site professionnel', 'Découvrez l’audit mobile gratuit de votre site, en anglais.', 'website-auditor.html']
      ]
    },
    'product-es.html': {
      eyebrow: 'SIGUE EXPLORANDO',
      title: 'Prueba primero un recurso gratuito',
      intro: 'Comprueba si este enfoque te sirve antes de comprar un kit.',
      action: 'Explorar esta opción',
      privacy: 'No necesitas iniciar sesión ni cookies de seguimiento para visitar estos enlaces. Los productos y servicios de pago siempre son opcionales.',
      links: [
        ['Gratis', 'Copia tres mensajes de seguimiento', 'Ejemplos prácticos en inglés para consultas y presupuestos.', 'free-follow-up.html'],
        ['Gratis', 'Calcula el valor del tiempo ahorrado', 'Utiliza la calculadora sencilla de retorno de la inversión, en inglés.', 'tools/roi-calculator.html'],
        ['Gratis', 'Revisa la web de tu negocio', 'Descubre la auditoría móvil gratuita de tu web, en inglés.', 'website-auditor.html']
      ]
    },
    'free-follow-up.html': {
      title: 'Your next step with customer enquiries',
      intro: 'Keep the free templates, or explore a more structured approach.',
      links: [
        ['Optional €17.99', 'Explore the Follow-Up Kit', 'An Excel tracker, editable prompts and a daily routine.', 'product.html'],
        ['Free', 'Estimate your time savings', 'Try the ROI calculator without signing up.', 'tools/roi-calculator.html'],
        ['Free', 'Review your website', 'Run a mobile website audit.', 'website-auditor.html']
      ]
    },
    'website-review.html': {
      title: 'Not ready for a paid review?',
      intro: 'Start with free guidance or find the information you need before ordering.',
      links: [
        ['Free', 'Run a website audit', 'Get a basic mobile Lighthouse snapshot.', 'website-auditor.html'],
        ['Free', 'Use the website fix checklist', 'Choose improvements you can make yourself.', 'website-fix-checklist.html'],
        ['Support', 'Open the order briefing form', 'After payment, prepare your public URL and order reference.', 'contact.html']
      ]
    }
  };

  const occasions = [
    ['birthday', 'Birthday'], ['thank-you', 'Thank you'], ['congratulations', 'Congratulations'],
    ['love', 'Love'], ['get-well', 'Get well'], ['sorry', 'Sorry'],
    ['new-baby', 'New baby'], ['thinking-of-you', 'Thinking of you'],
    ['christmas', 'Christmas'], ['new-year', 'New Year']
  ];
  const ownOccasion = occasions.findIndex(([slug]) => base === 'quickcards-' + slug + '.html');
  if (ownOccasion !== -1) {
    const others = [1, 2].map(n => occasions[(ownOccasion + n) % occasions.length]);
    route[base] = {
      title: 'More ways to say it',
      intro: 'Browse more free messages, or see what is included in QuickCards Studio.',
      links: [
        ...others.map(([slug, name]) => ['Free', name + ' message ideas', 'Copy and personalise an original message.', 'quickcards-' + slug + '.html']),
        ['Optional €1.99', 'Explore QuickCards Studio', 'A printable, offline card maker and PDF designs.', 'quickcards.html']
      ]
    };
  }
  const config = route[base];
  const main = document.querySelector('main');
  if (!config || !main || document.getElementById('izzopac-next-steps')) return;

  // Copy only public, strictly validated attribution labels to on-site pages.
  // Never preserve arbitrary query parameters or personal details.
  const inbound = new URLSearchParams(location.search);
  const keys = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content'];
  const safe = key => {
    const values = inbound.getAll(key);
    return values.length === 1 && /^[A-Za-z0-9_-]{1,80}$/.test(values[0]) ? values[0] : null;
  };
  const hasAttribution = keys.slice(0, 3).every(key => safe(key));
  const seasonalCampaign = {
    'quickcards-christmas.html': 'quickcards_christmas',
    'quickcards-new-year.html': 'quickcards_new_year'
  }[base];
  const destination = relative => {
    const url = new URL(relative, location.href);
    if (url.origin !== location.origin) return null;
    if (hasAttribution) {
      for (const key of keys) {
        const value = safe(key);
        if (value) url.searchParams.set(key, value);
      }
    } else if (seasonalCampaign) {
      url.searchParams.set('utm_source', 'free_card_ideas');
      url.searchParams.set('utm_medium', 'website');
      url.searchParams.set('utm_campaign', seasonalCampaign);
    }
    return url.href;
  };
  const element = (tag, cls, content) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (content) node.textContent = content;
    return node;
  };
  const section = element('section', 'izzopac-next-steps');
  section.id = 'izzopac-next-steps';
  section.setAttribute('aria-labelledby', 'izzopac-next-title');
  section.appendChild(element('p', 'izzopac-next-eyebrow', config.eyebrow || 'CONTINUE EXPLORING'));
  const heading = element('h2', '', config.title);
  heading.id = 'izzopac-next-title';
  section.appendChild(heading);
  section.appendChild(element('p', 'izzopac-next-intro', config.intro));
  const grid = element('div', 'izzopac-next-grid');
  for (const [kind, title, copy, href] of config.links) {
    const url = destination(href);
    if (!url) continue;
    const card = element('article', 'izzopac-next-card');
    card.appendChild(element('span', 'izzopac-next-kind', kind));
    const h3 = element('h3', '', title);
    card.appendChild(h3);
    card.appendChild(element('p', '', copy));
    const link = element('a', 'izzopac-next-link', config.action || 'Explore this option');
    link.href = url;
    link.setAttribute('aria-label', link.textContent + ': ' + title);
    card.appendChild(link);
    grid.appendChild(card);
  }
  if (!grid.children.length) return;
  section.appendChild(grid);
  section.appendChild(element('p', 'izzopac-next-privacy', config.privacy || 'No sign-in or tracking cookies are needed to browse these links. Paid products and services are always optional.'));
  main.appendChild(section);
  const stylesheet = document.createElement('link');
  stylesheet.rel = 'stylesheet';
  stylesheet.href = 'assets/related-tools.css';
  document.head.appendChild(stylesheet);
})();
