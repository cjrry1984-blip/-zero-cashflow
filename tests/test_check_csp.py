"""CJR-90: every page carries a Content-Security-Policy with script hashes and a referrer tag."""
import base64
import hashlib
import importlib.util
import re
import shutil
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location("check_csp", ROOT / "scripts/check_csp.py")
csp = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(csp)
SHOP_SPEC = importlib.util.spec_from_file_location("check_shop_pause", ROOT / "scripts/check_shop_pause.py")
shop = importlib.util.module_from_spec(SHOP_SPEC)
SHOP_SPEC.loader.exec_module(shop)

PAGE = '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>T</title></head><body>{}</body></html>'


def sha(code):
    """Written out here, independent of check_csp.digest."""
    return "'sha256-" + base64.b64encode(hashlib.sha256(code.encode()).digest()).decode() + "'"


def counts(root):
    """Pages, and pages with a script written in the page; counted here, independent of check_csp."""
    names = [p for p in root.rglob("*.html") if not {".git", "node_modules"}.intersection(p.parts)]
    inline = re.compile(r"<script(?![^>]*\bsrc=)(?![^>]*application/ld\+json)[^>]*>", re.I)
    return len(names), sum(bool(inline.search(p.read_text(encoding="utf-8"))) for p in names)


def script_src(text):
    return re.search(r'script-src ([^;"]*)', text)[1].split()


def connect_src(text):
    return re.search(r'connect-src ([^;"]*)', text)[1].split()


COUNTER = "https://izzopac-solutions.goatcounter.com"
MEASURED = re.compile(r'<script[^>]*\bsrc="(?:\.\./)?assets/audit-measurement\.js"', re.I)


class Site(unittest.TestCase):
    def setUp(self):
        self.temp = Path(tempfile.mkdtemp())
        self.root = self.temp / "site"
        shutil.copytree(ROOT, self.root, ignore=shutil.ignore_patterns(".git", "node_modules"))

    def tearDown(self):
        shutil.rmtree(self.temp)

    def page(self, name):
        return (self.root / name).read_text(encoding="utf-8")

    def edit(self, name, old, new):
        text = self.page(name)
        self.assertEqual(text.count(old), 1, name)
        (self.root / name).write_text(text.replace(old, new, 1), encoding="utf-8")

    def fails(self, pattern):
        with self.assertRaisesRegex(ValueError, pattern):
            csp.check(self.root)

    def test_committed_site_passes_in_both_shop_states(self):
        expected = counts(self.root)
        self.assertGreaterEqual(expected, (39, 16))
        self.assertEqual(csp.check(self.root), expected)
        shop.check(self.root, "open")
        self.assertEqual(csp.check(self.root), expected)
        shop.check(self.root, "paused")
        self.assertEqual(csp.check(self.root), expected)

    def test_hashes_match_the_scripts_and_never_unsafe_inline(self):
        auditor = self.page("website-auditor.html")
        codes = re.findall(r"<script>(.*?)</script>", auditor, re.S)
        self.assertEqual(len(codes), 2)
        self.assertEqual(script_src(auditor), ["'self'"] + [sha(code) for code in codes])
        for name in csp.pages(self.root):
            text = self.page(name)
            self.assertNotIn("'unsafe-inline'", script_src(text), name)
            self.assertNotIn("'unsafe-eval'", text, name)
            head = text[:text.index("</head>")]
            self.assertLess(head.index("Content-Security-Policy"), min(
                [head.index(tag) for tag in ("<script", "<style", "<link") if tag in head] or [len(head)]), name)

    def test_outside_addresses_only_where_used(self):
        roi, auditor = self.page("tools/roi-calculator.html"), self.page("website-auditor.html")
        self.assertIn("https://gc.zgo.at", script_src(roi))
        self.assertIn("connect-src 'self' https://izzopac-solutions.goatcounter.com https://www.googleapis.com;", auditor)
        for name in csp.pages(self.root):
            text = self.page(name)
            self.assertIn("font-src 'self' https://fonts.gstatic.com;", text, name)
            self.assertIn("object-src 'none'", text, name)
            if name != "tools/roi-calculator.html":
                self.assertNotIn("gc.zgo.at", text, name)
            if name != "website-auditor.html":
                self.assertNotIn("www.googleapis.com", text, name)
            if name != "tools/roi-calculator.html" and not MEASURED.search(text):
                self.assertNotIn(COUNTER, text, name)

    def test_every_page_with_audit_measurement_allows_the_counter(self):
        # Since proposal 40, 23 pages load assets/audit-measurement.js; after a yes it sends with fetch.
        measured = [name for name in csp.pages(self.root) if MEASURED.search(self.page(name))]
        self.assertGreaterEqual(len(measured), 23)
        for name in ("index.html", "product.html", "quickcards-birthday.html", "chaos-button.html"):
            self.assertIn(name, measured)
        for name in measured:
            self.assertIn(COUNTER, connect_src(self.page(name)), name)

    def test_measured_page_without_the_counter_fails(self):
        # The fetch would be blocked silently; the check must name the page and the address.
        for name in ("quickcards-birthday.html", "product-nl.html"):
            self.edit(name, "connect-src 'self' " + COUNTER + ";", "connect-src 'self';")
            self.fails(name + ": loads assets/audit-measurement.js but connect-src does not allow " + COUNTER)
            self.edit(name, "connect-src 'self';", "connect-src 'self' " + COUNTER + ";")
        csp.check(self.root)

    def test_changed_script_without_new_hash_fails(self):
        self.edit("contact.html", "const briefing = document", "const briefing =  document")
        self.fails("contact.html: policy or script hash out of date")

    def test_new_page_without_policy_fails(self):
        # Like a new page from another proposal (39 or 40).
        (self.root / "new-article.html").write_text(PAGE.format("<p>Hi</p>"), encoding="utf-8")
        self.fails("new-article.html: needs exactly one Content-Security-Policy tag")

    def test_missing_or_second_policy_fails(self):
        text = self.page("privacy.html")
        tag = re.search(r'<meta http-equiv="Content-Security-Policy"[^>]*>', text)[0]
        self.edit("privacy.html", tag, "")
        self.fails("privacy.html: needs exactly one")
        self.edit("privacy.html", "<title>", tag + tag + "<title>")
        self.fails("privacy.html: needs exactly one")

    def test_unsafe_inline_for_scripts_fails(self):
        self.edit("privacy.html", "script-src 'self'", "script-src 'self' 'unsafe-inline'")
        self.fails("privacy.html: scripts may not use 'unsafe-inline'")

    def test_policy_after_a_script_fails(self):
        text = self.page("index.html")
        tag = re.search(r'<meta http-equiv="Content-Security-Policy"[^>]*>', text)[0]
        self.edit("index.html", tag, "")
        self.edit("index.html", "</head>", tag + "</head>")
        self.fails("index.html: the policy tag must come before")

    def test_inline_handler_and_javascript_address_fail(self):
        self.edit("privacy.html", "<body", '<body onload="x()"')
        self.fails("privacy.html: inline event handler onload")
        self.edit("privacy.html", ' onload="x()"', "")
        self.edit("privacy.html", "</body>", '<a href="javascript:alert(1)">x</a></body>')
        self.fails("privacy.html: javascript: address")

    def test_outside_script_fails(self):
        self.edit("privacy.html", "</body>", '<script src="https://cdn.example/x.js"></script></body>')
        with self.assertRaisesRegex(ValueError, "script from outside the site"):
            csp.check(self.root, True)

    def test_referrer(self):
        for name in csp.pages(self.root):
            want = "no-referrer" if name in ("quickcards-christmas.html", "quickcards-new-year.html") \
                else "strict-origin-when-cross-origin"
            self.assertEqual(re.findall(r'<meta name="referrer" content="([^"]*)">', self.page(name)), [want], name)
        self.edit("quickcards-new-year.html", 'content="no-referrer"', 'content="strict-origin-when-cross-origin"')
        self.fails("quickcards-new-year.html: needs one referrer tag with no-referrer")

    def test_write_repairs_and_is_stable(self):
        pages, hashed = counts(self.root)
        self.edit("contact.html", "const briefing = document", "const briefing =  document")
        (self.root / "new-article.html").write_text(PAGE.format("<script>let a = 1;</script>"), encoding="utf-8")
        csp.check(self.root, True)
        self.assertEqual(csp.check(self.root), (pages + 1, hashed + 1))
        new = self.page("new-article.html")
        self.assertEqual(script_src(new), ["'self'", sha("let a = 1;")])
        self.assertIn('<meta name="referrer" content="strict-origin-when-cross-origin">', new)
        before = {name: self.page(name) for name in csp.pages(self.root)}
        csp.check(self.root, True)
        self.assertEqual(before, {name: self.page(name) for name in csp.pages(self.root)})

    def test_crlf_is_hashed_like_the_browser(self):
        self.assertEqual(csp.digest("a\r\nb\rc"), sha("a\nb\nc"))

    def test_auditor_strips_trailing_dots_before_the_local_check(self):
        self.assertIn("const host=u.hostname.toLowerCase().replace(/\\.+$/,'');", self.page("website-auditor.html"))


if __name__ == "__main__":
    unittest.main()
