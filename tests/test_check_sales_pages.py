"""Mutation regressions for the real homepage and starter-guide checkout markup.

Each case uses a private temporary copy. No network or purchase is involved.
"""
import copy
import importlib.util
import re
import tempfile
import unittest
from html import unescape
from pathlib import Path
from unittest.mock import patch
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location("check_sales_pages", ROOT / "scripts/check_sales_pages.py")
CHECKER = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(CHECKER)
PAGES = ("index.html", "start.html")
GUARD = re.compile(r'<a\b[^>]*\bdata-product-checkout="[^"]+"[^>]*>')
NOTICE = re.compile(r'<(?:span|p)\b[^>]*\bdata-pending-checkout="[^"]+"[^>]*>')
SCRIPT = re.compile(r'<script\b[^>]*\bsrc="assets/activate-checkout\.js"[^>]*></script>')


def change_first(pattern, transform):
    def mutate(content):
        result, count = pattern.subn(lambda match: transform(match[0]), content, count=1)
        if count != 1:
            raise AssertionError("Expected one real markup fixture to mutate")
        return result
    return mutate


def change_free_link(destination, remove=False):
    def mutate(content):
        count = 0

        def rewrite(match):
            nonlocal count
            href = re.search(r'\bhref="([^"]*)"', match[0])
            if href and urlsplit(unescape(href[1])).path == destination:
                count += 1
                if remove:
                    return match[0].replace(href[0], 'href="#removed"')
                return match[0].replace("<a ", "<a hidden ", 1)
            return match[0]

        result = re.sub(r'<a\b[^>]*>', rewrite, content)
        if not count:
            raise AssertionError("Expected a real free alternative to mutate")
        return result
    return mutate


class StorefrontCheckoutTests(unittest.TestCase):
    def setUp(self):
        self.content = {page: (ROOT / page).read_text(encoding="utf-8") for page in PAGES}
        self.config = CHECKER.load_checkout_config()

    def check(self, page, mutate=None, config=None, error=None):
        content = mutate(self.content[page]) if mutate else self.content[page]
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / page).write_text(content, encoding="utf-8")
            with patch.object(CHECKER, "ROOT", root):
                if error:
                    with self.assertRaisesRegex(SystemExit, error):
                        CHECKER.check_storefront_checkouts(page, self.config if config is None else config)
                else:
                    CHECKER.check_storefront_checkouts(page, self.config if config is None else config)

    def each_page(self, mutate, error):
        for page in PAGES:
            with self.subTest(page=page):
                self.check(page, mutate, error=error)

    def test_real_pages_pass_and_have_all_storefront_guards(self):
        for page, count in (("index.html", 5), ("start.html", 2)):
            with self.subTest(page=page):
                self.assertEqual(len(GUARD.findall(self.content[page])), count)
                self.check(page)

    def test_existing_single_product_guards_still_pass(self):
        for page, key in (
            ("quickcards.html", "quickcards"),
            ("website-auditor.html", "website_playbook"),
            ("website-fix-checklist.html", "website_playbook"),
            ("chaos-button.html", "chaos_premium"),
        ):
            with self.subTest(page=page):
                CHECKER.check_checkout_page(page, key, self.config)

    def test_pending_products_with_empty_urls_are_valid_configuration(self):
        config = {key: {"status": "pending", "url": ""} for key in self.config}
        for page in PAGES:
            with self.subTest(page=page):
                self.check(page, config=config)

    def test_invalid_configuration_entries_fail_for_each_product(self):
        invalid = (None, {}, [], {"status": "draft", "url": ""},
                   {"status": "verified", "url": ""})
        for key in self.config:
            for entry in invalid:
                with self.subTest(key=key, entry=entry):
                    config = copy.deepcopy(self.config)
                    config[key] = entry
                    self.check("index.html", config=config, error="invalid checkout state|invalid verified Payhip URL")

    def test_missing_product_and_non_object_configuration_fail(self):
        self.check("index.html", config={}, error="invalid checkout state")
        for value in ([], "invalid", 7):
            with self.subTest(value=value):
                self.check("index.html", config=value, error="must be an object")
        with self.assertRaisesRegex(SystemExit, "must be an object"):
            CHECKER.check_checkout_page("index.html", ("quickcards",), None)

    def test_pending_product_cannot_keep_a_stale_purchase_url(self):
        for key in self.config:
            with self.subTest(key=key):
                config = copy.deepcopy(self.config)
                config[key]["status"] = "pending"
                self.check("index.html", config=config, error="unverified checkout URL must remain empty")

    def test_unsafe_verified_destinations_fail(self):
        for url in (
            "http://payhip.com/b/kh8iA", "https://payhip.com.example.test/b/kh8iA",
            "https://user:password@payhip.com/b/kh8iA", "https://payhip.com:8443/b/kh8iA",
            "https://payhip.com/buy?link=kh8iA", "https://payhip.com/b/kh8iA/extra",
            "https://[invalid/b/kh8iA",
        ):
            with self.subTest(url=url):
                config = copy.deepcopy(self.config)
                config["chaos_premium"]["url"] = url
                self.check("index.html", config=config, error="invalid verified Payhip URL")

    def test_missing_or_duplicate_guard_fails(self):
        for transform in (lambda tag: tag.replace("data-product-checkout", "data-old-checkout"),
                          lambda tag: tag + "Extra purchase</a>" + tag):
            self.each_page(change_first(GUARD, transform), "expected guarded checkout counts")

    def test_repeated_chaos_product_is_counted_by_placement(self):
        self.check("index.html", change_first(GUARD, lambda tag: tag.replace(
            'data-product-checkout="chaos_premium"', 'data-product-checkout="website_playbook"')),
            error="expected guarded checkout counts")

    def test_guard_must_be_a_hidden_anchor(self):
        for transform in (lambda tag: tag.replace(" hidden", "", 1), lambda tag: tag.replace("<a ", "<button ", 1)):
            self.each_page(change_first(GUARD, transform), "must be a hidden link")

    def test_guard_cannot_point_to_another_product(self):
        self.each_page(change_first(GUARD, lambda tag: tag.replace("/b/kh8iA", "/b/wrong-product")),
                       "must match the configured Payhip product")

    def test_extra_direct_purchase_links_are_rejected(self):
        for href in (
            "https://payhip.com/b/kh8iA", "https://www.payhip.com/b/kh8iA",
            "//payhip.com/b/kh8iA", "https://payhip.com/buy?link=kh8iA",
            "https://payhip.com./b/kh8iA", "https://payhip.com/%62uy?link=kh8iA",
        ):
            with self.subTest(href=href):
                self.each_page(lambda content: content + '<a href="' + href + '">Buy</a>',
                               "unguarded Payhip purchase link")

    def test_fallback_required_for_every_purchase(self):
        for transform in (lambda tag: tag.replace("data-pending-checkout", "data-old-notice"),
                          lambda tag: tag.replace(" hidden", "", 1),
                          lambda tag: tag + "Unavailable</span>" + tag):
            self.each_page(change_first(NOTICE, transform), "missing hidden fallback notice")

    def test_fallback_is_accessible_status(self):
        self.each_page(change_first(NOTICE, lambda tag: tag.replace('role="status"', 'role="note"')),
                       "fallback must have role=status")

    def test_activation_script_required_once_and_deferred(self):
        for transform in (lambda tag: "", lambda tag: tag + tag, lambda tag: tag.replace(" defer", "")):
            self.each_page(change_first(SCRIPT, transform), "expected one deferred checkout activation script")

    def test_placement_campaign_opt_in_is_required(self):
        self.each_page(change_first(GUARD, lambda tag: tag.replace(" data-checkout-campaign", "")),
                       "preserve safe placement campaign defaults")

    def test_unsafe_duplicate_or_unrelated_static_campaign_parameters_fail(self):
        changes = (
            lambda tag: re.sub(r"utm_source=[^&\"]+", "utm_source=private%40example.test", tag),
            lambda tag: re.sub(r"utm_source=[^&\"]+", "utm_source=", tag),
            lambda tag: tag.replace("utm_source=", "utm_source=duplicate&amp;utm_source=", 1),
            lambda tag: tag.replace("utm_source=", "email=private%40example.test&amp;utm_source=", 1),
            lambda tag: re.sub(r"utm_campaign=[^&\"]+", "utm_campaign=" + "A" * 81, tag),
        )
        for transform in changes:
            self.each_page(change_first(GUARD, transform), "preserve safe placement campaign defaults")

    def test_safe_but_changed_placement_attribution_fails(self):
        self.each_page(change_first(GUARD, lambda tag: re.sub(
            r"utm_source=[^&\"]+", "utm_source=changed", tag)), "placement campaign defaults changed")

    def test_existing_free_alternatives_cannot_be_removed_or_hidden(self):
        for page, destinations in {
            "index.html": ("website-auditor.html", "quote-follow-up.html", "quickcards-birthday.html",
                           "chaos-button.html", "free-follow-up.html", "website-fix-checklist.html",
                           "quickcards-christmas.html", "quickcards-new-year.html", "tools/roi-calculator.html"),
            "start.html": ("chaos-button.html", "quickcards-birthday.html", "website-fix-checklist.html"),
        }.items():
            for destination in destinations:
                for remove in (False, True):
                    with self.subTest(page=page, destination=destination, remove=remove):
                        self.check(page, change_free_link(destination, remove), error="free alternative must remain available")

    def test_prices_are_preserved(self):
        for page, prices in {"index.html": ("€29", "€3.49", "€19", "€12.99"),
                             "start.html": ("€3.49", "€1.99", "€9")}.items():
            for price in prices:
                with self.subTest(page=page, price=price):
                    self.check(page, lambda content: content.replace(price, "€999", 1), error="displayed prices changed")



class ProductArticleTests(unittest.TestCase):
    """Each article keeps its sitemap entry, hub link, guarded checkout and VAT-safe copy."""

    def setUp(self):
        self.config = CHECKER.load_checkout_config()
        self.pages = CHECKER.check_sitemap()

    def check(self, page, mutate, error, pages=None):
        hub = CHECKER.ARTICLES[page][1]
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            for name in (page, hub):
                content = (ROOT / name).read_text(encoding="utf-8")
                if name == page:
                    content = mutate(content)
                (root / name).write_text(content, encoding="utf-8")
            with patch.object(CHECKER, "ROOT", root), patch.object(CHECKER, "ARTICLES", {page: CHECKER.ARTICLES[page]}):
                with self.assertRaisesRegex(SystemExit, error):
                    CHECKER.check_articles(self.pages if pages is None else pages, self.config)

    def test_real_articles_pass(self):
        self.assertEqual(len(CHECKER.ARTICLES), 3)
        CHECKER.check_articles(self.pages, self.config)

    def test_article_must_stay_in_sitemap(self):
        for page in CHECKER.ARTICLES:
            with self.subTest(page=page):
                self.check(page, lambda content: content, "missing from sitemap", pages=self.pages - {page})

    def test_article_must_stay_linked_from_its_free_page(self):
        for page, (_, hub) in CHECKER.ARTICLES.items():
            with self.subTest(page=page):
                with tempfile.TemporaryDirectory() as directory:
                    root = Path(directory)
                    (root / page).write_text((ROOT / page).read_text(encoding="utf-8"), encoding="utf-8")
                    hub_content = (ROOT / hub).read_text(encoding="utf-8").replace(f'href="{page}"', 'href="#removed"')
                    (root / hub).write_text(hub_content, encoding="utf-8")
                    with patch.object(CHECKER, "ROOT", root), patch.object(CHECKER, "ARTICLES", {page: CHECKER.ARTICLES[page]}):
                        with self.assertRaisesRegex(SystemExit, "must be linked from"):
                            CHECKER.check_articles(self.pages, self.config)

    def test_article_checkout_stays_guarded(self):
        for page in CHECKER.ARTICLES:
            with self.subTest(page=page):
                self.check(page, lambda content: content.replace(" hidden href=", " href=", 1), "must be a hidden link")
                self.check(page, lambda content: content.replace(" data-checkout-campaign", "", 1), "safe campaign defaults")

    def test_article_must_not_show_prices_or_added_tax(self):
        for page in CHECKER.ARTICLES:
            with self.subTest(page=page):
                self.check(page, lambda content: content.replace("</article>", "<p>Only €9.</p></article>", 1), "must not show prices")
                self.check(page, lambda content: content.replace("</article>", "<p>+ applicable tax</p></article>", 1), "do not say tax is added")


class SitemapLastmodTests(unittest.TestCase):
    """Every sitemap entry keeps one plain lastmod date (CJR-56)."""

    def assert_rejected(self, transform):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            for path in ROOT.rglob("*.html"):
                if ".git" in path.parts:
                    continue
                target = root / path.relative_to(ROOT)
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(path.read_bytes())
            sitemap = (ROOT / "sitemap.xml").read_text(encoding="utf-8")
            changed = transform(sitemap)
            self.assertNotEqual(changed, sitemap)
            (root / "sitemap.xml").write_text(changed, encoding="utf-8")
            with patch.object(CHECKER, "ROOT", root):
                with self.assertRaisesRegex(SystemExit, "lastmod"):
                    CHECKER.check_sitemap()

    def test_real_sitemap_has_dates(self):
        sitemap = (ROOT / "sitemap.xml").read_text(encoding="utf-8")
        self.assertEqual(sitemap.count("<lastmod>"), sitemap.count("<url>"))
        CHECKER.check_sitemap()

    def test_missing_duplicate_or_malformed_lastmod_is_rejected(self):
        first = re.compile(r"<lastmod>[^<]*</lastmod>")
        for transform in (
                lambda s: first.sub("", s, count=1),
                lambda s: s.replace("<lastmod>", "<lastmod>2026-12-28</lastmod><lastmod>", 1),
                lambda s: first.sub("<lastmod>28-12-2026</lastmod>", s, count=1),
                lambda s: first.sub("<lastmod>2026-13-01</lastmod>", s, count=1),
                lambda s: first.sub("<lastmod></lastmod>", s, count=1)):
            with self.subTest():
                self.assert_rejected(transform)


class ShareImageTests(unittest.TestCase):
    """CJR-56: every listed page has one consistent landscape share image."""

    def check(self, mutate=None, image=None, page="product-nl.html", error=None):
        content = (ROOT / page).read_text(encoding="utf-8")
        data = (ROOT / f"assets/share/{page[:-5]}.jpg").read_bytes() if image is None else image
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "assets/share").mkdir(parents=True)
            (root / page).write_text(mutate(content) if mutate else content, encoding="utf-8")
            (root / f"assets/share/{page[:-5]}.jpg").write_bytes(data)
            with patch.object(CHECKER, "ROOT", root):
                if error:
                    with self.assertRaisesRegex(SystemExit, error):
                        CHECKER.check_share_image(page)
                else:
                    CHECKER.check_share_image(page)

    def test_all_listed_pages_pass(self):
        for page in CHECKER.SHARE_IMAGE_PAGES:
            with self.subTest(page=page):
                self.check(page=page)

    def test_missing_duplicate_or_other_image_is_rejected(self):
        tag = re.compile(r'<meta property="og:image" [^>]*>')
        self.check(lambda c: tag.sub("", c), error="missing or duplicate")
        self.check(lambda c: tag.sub(lambda m: m[0] * 2, c), error="missing or duplicate")
        self.check(lambda c: c.replace("share/product-nl.jpg", "share/product.jpg"), error="inconsistent")

    def test_image_must_be_a_landscape_jpeg(self):
        self.check(image=b"not an image", error="1200x630 JPEG")
        self.check(image=(ROOT / "assets/campaign/chaos-launch.png").read_bytes(), error="1200x630 JPEG")


if __name__ == "__main__":
    unittest.main()
