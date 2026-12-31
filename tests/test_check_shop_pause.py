import html
import importlib.util
import json
import re
import shutil
import tempfile
import unittest
from collections import Counter
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location("check_shop_pause", ROOT / "scripts/check_shop_pause.py")
shop = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(shop)

# CJR-86: purchase wording that must be gone from every page during the pause,
# and back word for word on its own page when the shop opens. Written out here, independent of shop.COPY.
PURCHASE_WORDING = {
    "website-review.html": ["Pay €29 once through the secure Payhip checkout.", "See the €29 review ↗",
                            "One-time €29 via Payhip.", "is a separate €9 digital download.",
                            "Personal Website Review (€29)", "Personal Website Review — €29"],
    "index.html": ["View Follow-Up Kit & checkout ↗", "PERSONAL WEBSITE CHECK · €29 ONE-TIME",
                   "Digital download · One-time purchase · VAT included where applicable; Payhip shows the final total before payment",
                   "Explore the €29 Personal Website Review ↗", "DIGITAL DOWNLOADS · SECURE CHECKOUT",
                   "Browse the product details before buying.", "Paid toolkits available from €19, VAT included where applicable"],
    # CJR-104: the second sentence is the line under the buy button.
    "product.html": ["View kit & checkout · €17.99", "Not ready to buy?"],
    "product-nl.html": ["Bekijk de kit en aankoopinfo · €17.99", "Nog niet klaar om te kopen?"],
    "product-fr.html": ["Voir le kit et les conditions d’achat · €17.99", "Pas encore prêt à acheter ?"],
    "product-es.html": ["Ver el kit y los detalles de compra · €17.99", "¿Aún no quieres comprar?"],
    "start.html": ["Choose the digital download if it is useful to you.", "See QuickCards — €1.99"],
    "quickcards.html": ["See the €1.99 digital download", "Pay once and download the card maker and printable PDF through Payhip.",
                        "Instant access after checkout.", "After checkout, Payhip provides the ZIP"],
    "website-auditor.html": ["For €29 one-time", "See what the €29 review includes", "See the Website Fix Playbook (€9)",
                             "Download the ZIP after checkout"],
    "tools/roi-calculator.html": ["sold through Payhip. Prices are one-time", "What happens when I buy a toolkit?",
                                  "Payhip handles checkout and download delivery.", 'href="https://payhip.com/Izzopac">Shop</a>'],
    "chaos-button.html": ["Take Premium Offline", "Get 252 in the offline Premium edition"],
    # CJR-88. "One-time purchase" may stay in the product details of the product pages, so these keep their context.
    "quote-follow-up.html": ["a daily routine. One-time purchase.", "See the English kit (€17.99)"],
    "quote-follow-up-nl.html": ["dagelijkse routine. Eenmalige aankoop.", "Engelstalige kit van € 17,99"],
    "quote-follow-up-fr.html": ["routine quotidienne. Achat unique.", "kit en anglais à 17,99 €"],
    "quote-follow-up-es.html": ["rutina diaria. Pago único.", "kit en inglés por 17,99 €"],
    "free-follow-up.html": ["One-time purchase. VAT included where applicable; Payhip shows the final total before payment."],
    "photography-booking-form-checklist.html": ["Explore the optional €9 Website Fix Playbook"],
}
# CJR-88: the same for two site scripts that write purchase wording into pages.
ASSET_WORDING = {
    "assets/related-tools.js": ["'Optional €9'", "'Optional €29'", "'Optional €17.99'", "'Optional €1.99'",
                                # CJR-104
                                "See the structured guide before deciding to buy.",
                                "Need inspiration before deciding?",
                                "The printable studio remains an optional purchase.",
                                "See whether the approach works for you before purchasing a toolkit.",
                                "Bekijk of deze aanpak bij je past voordat je een toolkit koopt.",
                                "Vérifiez si cette approche vous convient avant d’acheter un kit.",
                                "Comprueba si este enfoque te sirve antes de comprar un kit.",
                                "Not ready for a paid review?",
                                "Start with free guidance or find the information you need before ordering."],
    "assets/engagement-steps.js": ["optional printable card maker for €1.99", "VAT included where applicable"],
}


class ShopPauseCheck(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        shutil.copytree(ROOT / "_shop", self.root / "_shop")
        self.catalog = json.loads((self.root / shop.CATALOG).read_text(encoding="utf-8"))
        for name in [*self.catalog, *shop.ASSET_COPY]:
            dest = self.root / name
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(ROOT / name, dest)

    def snapshot(self):
        return {p.relative_to(self.root): p.read_bytes() for p in self.root.rglob("*") if p.is_file()}

    def test_committed_tree(self):
        state, counts = shop.check(ROOT)
        self.assertIn(state, shop.STATES)
        self.assertEqual((len(self.catalog), len(counts), sum(counts.values())), (13, 12, 24))

    def test_repeat_and_reverse_both_states(self):
        for state, other in (("open", "paused"), ("paused", "open")):
            shop.check(self.root, state)
            before = self.snapshot()
            shop.check(self.root, state)
            self.assertEqual(before, self.snapshot())
            shop.check(self.root, other)
            shop.check(self.root, state)
            self.assertEqual(before, self.snapshot())

    def test_preserve_prices_and_store_routes(self):
        pattern = r'€[0-9]+(?:[.,][0-9]+)?|href="https://payhip.com/Izzopac[^"]*"'

        def values(mode):
            shop.check(self.root, mode)
            return {name: re.findall(pattern, re.sub(r"<noscript>.*?</noscript>", "",
                                                     (self.root / name).read_text(encoding="utf-8"), flags=re.S))
                    for name in self.catalog}
        opened, paused = values("open"), values("paused")
        dropped = 0
        for name in self.catalog:
            # Only the purchase wording that is switched with the shop (CJR-86) may drop a price or the store link.
            expected = Counter(opened[name])
            for old, new in shop.COPY.get(name, ()):
                expected.subtract(re.findall(pattern, old))
                expected.update(re.findall(pattern, new))
            self.assertTrue(all(count >= 0 for count in expected.values()), name)
            self.assertEqual(+expected, Counter(paused[name]), name)
            dropped += len(opened[name]) - len(paused[name])
        self.assertEqual(dropped, 19)
        self.assertFalse(shop.Scan('<a href="https://payhip.com/Izzopac">Store</a>'
                                   '<a href="https://payhip.com/Izzopac/contact">Contact</a>').codes)

    def test_purchase_wording_is_switched_with_the_shop(self):
        # Every HTML page of the site, not only the shop pages.
        for page in shop.pages(ROOT):
            dest = self.root / page
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(ROOT / page, dest)

        def text(page):
            return html.unescape((self.root / page).read_text(encoding="utf-8"))
        for state in ("paused", "open", "paused"):
            shop.check(self.root, state)
            for page in shop.pages(self.root):
                for owner, wording in PURCHASE_WORDING.items():
                    for old in wording:
                        if state == "paused":
                            self.assertNotIn(old, text(page), f"{page} still says this during the pause")
                        elif page == owner:
                            self.assertEqual(text(page).count(old), 1, f"{page} must show this again when open")
            for name, wording in ASSET_WORDING.items():
                source = (self.root / name).read_text(encoding="utf-8")
                for old in wording:
                    if state == "paused":
                        self.assertNotIn(old, source, f"{name} still says this during the pause")
                    else:
                        self.assertEqual(source.count(old), 1, f"{name} must show this again when open")
            self.assertNotRegex((self.root / "assets/related-tools.js").read_text(encoding="utf-8")
                                if state == "paused" else "", "€")
        self.assertEqual(sum(map(len, shop.COPY.values())), 46)
        self.assertEqual(sum(map(len, shop.ASSET_COPY.values())), 14)
        for name, variants in shop.ASSET_COPY.items():
            for old, new in variants:
                self.assertNotIn("€", new, name)
        for page, variants in shop.COPY.items():
            self.assertIn(page, PURCHASE_WORDING)
            for old, new in variants:
                self.assertNotIn("data-shop-paused", new, "a note beside a button is not counted as a notice")
                self.assertEqual(shop.product(new), [])
                self.assertNotIn("payhip.com/b/", new)

    def test_switched_scripts_are_in_the_site(self):
        # The scripts are skipped in a partial copy only. The site itself must have them.
        self.assertEqual(sorted(shop.ASSET_COPY), sorted(ASSET_WORDING))
        for name in shop.ASSET_COPY:
            self.assertTrue((ROOT / name).is_file(), name)

    def test_unknown_or_hidden_checkout_in_new_page_aborts_before_writes(self):
        shop.check(self.root, "paused")
        for marker in ('<a hidden href="//WWW.Payhip.com./%62/test">x</a>',
                       '<form action="https://payhip.com/buy?link=test"></form>',
                       '<a href="https://payhip.com/&#98;/abc">x</a>',
                       '<a data-product-checkout="abc" hidden>Buy</a>',
                       '<a href="https://payhip.com/b/new">x</a>'):
            (self.root / "zzz.HTML").write_text(marker, encoding="utf-8")
            before = self.snapshot()
            with self.assertRaisesRegex(ValueError, "checkout during pause"):
                shop.check(self.root, "open")
            self.assertEqual(before, self.snapshot())

    def test_extra_open_link_is_rejected(self):
        shop.check(self.root, "open")
        (self.root / "extra.htm").write_text('<a href="https://payhip.com/b/new">x</a>')
        with self.assertRaisesRegex(ValueError, "unexpected checkout"):
            shop.check(self.root, "paused")

    def test_stale_output_or_unclear_mode_is_rejected(self):
        shop.check(self.root, "paused")
        for state in ("open", "paused\nopen", "", "off"):
            (self.root / shop.MODE).write_text(state)
            with self.assertRaises(ValueError):
                shop.check(self.root)

    def test_missing_page_and_changed_free_link_are_rejected(self):
        shop.check(self.root, "paused")
        page = self.root / "website-review.html"
        page.write_text(page.read_text(encoding="utf-8").replace('href="website-auditor.html"', 'href="broken"'), encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "shop fragment"):
            shop.check(self.root)
        page.unlink()
        with self.assertRaisesRegex(ValueError, "Missing checkout page"):
            shop.check(self.root)

    def test_interrupted_switch_restores_original_files(self):
        shop.check(self.root, "paused")
        before = self.snapshot()
        write = Path.write_text

        def interrupted(path, *args, **kwargs):
            if path.name == "website-review.html":
                raise OSError("test write error")
            return write(path, *args, **kwargs)

        with patch.object(Path, "write_text", interrupted), self.assertRaises(OSError):
            shop.check(self.root, "open")
        self.assertEqual(before, self.snapshot())


if __name__ == "__main__":
    unittest.main()
