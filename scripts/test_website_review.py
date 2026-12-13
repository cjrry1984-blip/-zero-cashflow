#!/usr/bin/env python3
"""Offline Chromium regression tests for the Personal Website Review intake.

Run: python -m pip install playwright; python -m playwright install chromium
     python scripts/test_website_review.py
Or set CHROMIUM_PATH to an installed Chromium executable.
No external HTTP requests, real payments, email clients or deliveries are allowed.
"""
import os
from pathlib import Path
import unittest
from urllib.parse import parse_qs, urljoin, urlsplit

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
PAYPAL = 'https://www.paypal.com/ncp/payment/PLB-XRTSN33FV2HN'
EMAIL = 'izzopac-sales@inkboxmail.com'
SUBJECT = 'Personal Website Review \u2014 order briefing'
CAPTURE_DRAFT = """
window.testDrafts = [];
window.testNavigations = [];
window.testStorageWrites = [];
Storage.prototype.setItem = function(key, value) { window.testStorageWrites.push(key); };
document.addEventListener('click', event => {
  const link = event.target.closest('a[href]');
  if (link) {
    event.preventDefault();
    if (link.href.startsWith('mailto:')) window.testDrafts.push(link.href);
    else window.testNavigations.push(link.getAttribute('href'));
  }
}, true);
"""


class ReviewIntakeTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.origin = 'https://example.com'
        cls.playwright = sync_playwright().start()
        options = {'headless': True}
        if os.getenv('CHROMIUM_PATH'):
            options['executable_path'] = os.environ['CHROMIUM_PATH']
        cls.browser = cls.playwright.chromium.launch(**options)

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.playwright.stop()

    def browser_page(self, width=390, js=True):
        context = self.browser.new_context(viewport={'width': width, 'height': 844},
                                           is_mobile=width < 600, has_touch=width < 600,
                                           java_script_enabled=js, service_workers='block')
        self.addCleanup(context.close)
        allowed = []
        blocked = []

        def route_request(route):
            blocked.append(route.request.url)
            route.abort()

        context.route('**/*', route_request)
        page = context.new_page()
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        return page, allowed, blocked, errors

    def load_html(self, page, target, js=True):
        # Browser policy prohibits network navigation in some sandboxes. Render the
        # exact page markup and JS, with the verified stylesheet inlined and the
        # remote font import omitted. All links are intercepted before navigation.
        parsed = urlsplit(target)
        path = parsed.path.lstrip('/')
        self.assertIn(path, ('website-review.html', 'contact.html', 'privacy.html'))
        html = (ROOT / path).read_text(encoding='utf-8')
        css = (ROOT / 'assets/style.css').read_text(encoding='utf-8')
        css = '\n'.join(line for line in css.splitlines() if not line.startswith('@import '))
        html = html.replace('<link rel="stylesheet" href="assets/style.css">', '<style>' + css + '</style>')
        if js:
            html = html.replace('</head>', '<script>' + CAPTURE_DRAFT + '</script></head>')
        page.set_content(html, wait_until='load')
        if parsed.fragment:
            self.assertEqual(page.locator('[id="' + parsed.fragment + '"]').count(), 1)
            if js:
                page.locator('[id="' + parsed.fragment + '"]').scroll_into_view_if_needed()

    def follow_link(self, page, locator, from_page, mobile=False):
        if mobile:
            locator.tap()
        else:
            locator.click()
        destination = page.evaluate('window.testNavigations.at(-1)')
        self.assertIsNotNone(destination)
        resolved = urljoin(self.origin + '/' + from_page, destination)
        self.assertEqual(urlsplit(resolved).netloc, urlsplit(self.origin).netloc)
        return resolved

    def open_form(self, page):
        self.load_html(page, '/contact.html#briefing')
        self.assertTrue(page.locator('#briefing button').is_enabled())

    def check_draft(self, uri, body=None):
        parsed = urlsplit(uri)
        self.assertEqual((parsed.scheme, parsed.path), ('mailto', EMAIL))
        fields = parse_qs(parsed.query, keep_blank_values=True)
        self.assertEqual(set(fields), {'subject', 'body'})
        self.assertEqual(fields['subject'], [SUBJECT])
        if body is not None:
            self.assertEqual(fields['body'], [body])

    def assert_no_draft(self, page):
        self.assertEqual(page.evaluate('window.testDrafts'), [])

    def fill_form(self, page, website='https://example.com/', reference='SYNTHETIC-ORDER-001', focus=''):
        page.locator('#website').fill(website)
        page.locator('#reference').fill(reference)
        page.locator('#focus').fill(focus)

    def test_mobile_and_desktop_route(self):
        for width in (320, 390, 1280):
            with self.subTest(width=width):
                page, allowed, blocked, errors = self.browser_page(width)
                self.load_html(page, '/website-review.html')
                self.assertEqual(page.locator('.review-buy').get_attribute('href'), PAYPAL)
                self.assertEqual(page.locator('.review-buy').get_attribute('target'), '_blank')
                self.assertEqual(page.locator('.review-steps a[href="contact.html#briefing"]').count(), 1)
                self.assertLessEqual(page.evaluate('document.documentElement.scrollWidth'), width)
                intake = page.locator('.review-intake')
                self.assertEqual(intake.get_attribute('href'), 'contact.html#briefing')
                destination = self.follow_link(page, intake, 'website-review.html', mobile=width < 600)
                self.assertTrue(destination.endswith('/contact.html#briefing'))
                self.load_html(page, destination)
                self.assertTrue(page.locator('#briefing button').is_enabled())
                self.assertLessEqual(page.evaluate('document.documentElement.scrollWidth'), width)
                for selector in ('#website', '#reference', '#focus', '#briefing button'):
                    box = page.locator(selector).bounding_box()
                    self.assertGreaterEqual(box['x'], 0)
                    self.assertLessEqual(box['x'] + box['width'], width + 1)
                self.assertGreaterEqual(page.locator('#briefing button').bounding_box()['height'], 44)
                self.assertEqual(page.locator('#briefing-privacy a').get_attribute('href'), 'privacy.html#website-review')
                destination = self.follow_link(page, page.locator('#briefing-privacy a'), 'contact.html')
                self.assertTrue(destination.endswith('/privacy.html#website-review'))
                self.load_html(page, destination)
                self.assertIn('does not submit or store', page.locator('#website-review').inner_text())
                self.assertIn('does not subscribe you to marketing', page.locator('#website-review').inner_text())
                self.assertFalse(errors)
                self.assertFalse(any('paypal.com' in url for url in allowed + blocked))

    def test_required_and_invalid_urls(self):
        page, _, _, errors = self.browser_page()
        self.open_form(page)
        submit = page.locator('#briefing button')
        for url in ('', 'not-a-url', 'ftp://example.com', 'https://user:pass@example.com',
                    'https:example.com', 'https://example.com/a b', 'http://localhost:8000',
                    'http://127.0.0.1', 'http://2130706433', 'http://[::1]',
                    'https://foo.local', 'https://foo.internal.', 'https://example.com:8443'):
            with self.subTest(url=url):
                self.fill_form(page, website=url)
                submit.click()
                self.assert_no_draft(page)
                self.assertFalse(page.locator('#website').evaluate('(el) => el.validity.valid'))
        self.assertFalse(errors)

    def test_reference_required_and_whitespace(self):
        page, _, _, errors = self.browser_page()
        self.open_form(page)
        for ref in ('', '   '):
            with self.subTest(ref=ref):
                self.fill_form(page, reference=ref)
                page.locator('#briefing button').click()
                self.assert_no_draft(page)
                self.assertFalse(page.locator('#reference').evaluate('(el) => el.validity.valid'))
        page.locator('#reference').fill('SYNTHETIC-ORDER-002')
        page.locator('#briefing button').click()
        self.assertEqual(len(page.evaluate('window.testDrafts')), 1)
        self.assertFalse(errors)

    def test_limits_and_no_named_fields(self):
        page, _, _, errors = self.browser_page()
        self.open_form(page)
        for selector, maximum, overlong in (
                ('#website', 500, 'https://example.com/' + 'a' * 500),
                ('#reference', 120, 'X' * 121),
                ('#focus', 1500, 'X' * 1501)):
            with self.subTest(selector=selector):
                self.fill_form(page)
                field = page.locator(selector)
                self.assertEqual(field.get_attribute('maxlength'), str(maximum))
                self.assertIsNone(field.get_attribute('name'))
                field.evaluate('(el, value) => { el.value = value; el.dispatchEvent(new Event("input")); }', overlong)
                page.locator('#briefing button').click()
                self.assert_no_draft(page)
                self.assertFalse(field.evaluate('(el) => el.validity.valid'))
                field.fill('https://example.com' if selector == '#website' else 'RESET')
        self.assertFalse(errors)

    def test_valid_draft_encoding_and_no_data_requests(self):
        page, allowed, blocked, errors = self.browser_page()
        self.open_form(page)
        url = 'https://example.com/path?a=1&b=two%20words#demo'
        reference = 'SYNTHETIC-ORDER-003 & #?'
        focus = 'Caf\u00e9 & booking + 100%\nCheck? #mobile'
        before = (len(allowed), len(blocked))
        self.fill_form(page, url, ' ' + reference + ' ', focus)
        page.locator('#briefing button').tap()
        drafts = page.evaluate('window.testDrafts')
        self.assertEqual(len(drafts), 1)
        self.check_draft(drafts[0], 'Public website URL: ' + url + '\r\nPayPal transaction reference: ' + reference + '\r\nFocus (optional): ' + focus.replace('\n', '\r\n'))
        self.assertEqual(page.evaluate('window.testNavigations'), [])
        self.assertEqual((len(allowed), len(blocked)), before)
        self.assertEqual(page.evaluate('window.testStorageWrites'), [])
        self.assertEqual(page.context.cookies(), [])
        self.assertFalse(errors)

    def test_valid_http_and_optional_focus(self):
        page, _, _, errors = self.browser_page()
        self.open_form(page)
        self.fill_form(page, website='http://example.com', reference='SYNTHETIC-HTTP')
        page.locator('#briefing button').click()
        self.check_draft(page.evaluate('window.testDrafts')[0], 'Public website URL: http://example.com\r\nPayPal transaction reference: SYNTHETIC-HTTP\r\nFocus (optional): ')
        self.assertFalse(errors)

    def test_fallback_links(self):
        page, _, _, errors = self.browser_page()
        self.load_html(page, '/website-review.html')
        link = page.get_by_role('link', name='email your briefing directly')
        link.click()
        self.check_draft(page.evaluate('window.testDrafts')[0])
        self.load_html(page, '/contact.html#briefing')
        page.locator('#briefing-fallback').click()
        self.check_draft(page.evaluate('window.testDrafts')[0])
        self.assertFalse(errors)

    def test_javascript_disabled_fallback(self):
        page, _, _, _ = self.browser_page(js=False)
        self.load_html(page, '/contact.html#briefing', js=False)
        self.assertTrue(page.locator('#briefing button').is_disabled())
        self.assertTrue(page.locator('noscript p').is_visible())
        self.assertTrue(page.locator('#briefing-fallback').is_visible())
        self.check_draft(page.locator('#briefing-fallback').get_attribute('href'))
        self.assertIn(EMAIL, page.locator('.order-box').inner_text())


if __name__ == '__main__':
    unittest.main(verbosity=2)
