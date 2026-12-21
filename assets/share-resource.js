/* Visitor-initiated sharing of a public free resource. No analytics, cookies or PII. */
(() => {
  'use strict';
  document.querySelectorAll('[data-share-resource]').forEach((button) => {
    button.addEventListener('click', async () => {
      const campaign = button.getAttribute('data-share-resource') || '';
      if (!/^[a-z0-9_]{1,40}$/.test(campaign)) return;
      const link = new URL(window.location.pathname, window.location.origin);
      link.searchParams.set('utm_source', 'visitor_share');
      link.searchParams.set('utm_medium', 'share');
      link.searchParams.set('utm_campaign', campaign);
      const url = link.toString();
      const title = button.getAttribute('data-share-title') || document.title;
      const message = button.getAttribute('data-share-text') || title;
      const container = button.parentElement;
      const status = container && container.querySelector('[data-share-status]');
      try {
        if (typeof navigator.share === 'function') {
          await navigator.share({title, text: message, url});
          if (status) status.textContent = button.getAttribute('data-closed') || 'Share dialog closed.';
        } else if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
          await navigator.clipboard.writeText(url);
          if (status) status.textContent = button.getAttribute('data-copied') || 'Share link copied.';
        } else if (container) {
          let field = container.querySelector('[data-share-fallback]');
          if (!field) {
            field = document.createElement('input');
            field.type = 'text';
            field.readOnly = true;
            field.style.maxWidth = '100%';
            field.setAttribute('data-share-fallback', '');
            container.appendChild(field);
          }
          field.setAttribute('aria-label', button.getAttribute('data-error') || 'Copy this link');
          field.value = url;
          field.focus();
          field.select();
          if (status) status.textContent = button.getAttribute('data-manual') || 'Copy the selected link.';
        }
      } catch (error) {
        if (error && error.name === 'AbortError') return;
        if (status) status.textContent = (button.getAttribute('data-error') || 'Copy this link') + ' ' + url;
      }
    });
  });
})();
