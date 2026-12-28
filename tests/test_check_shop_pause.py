import contextlib
import importlib.util
import io
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SPEC = importlib.util.spec_from_file_location("check_shop_pause", ROOT / "scripts/check_shop_pause.py")
shop = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(shop)

LINK = '<a href="https://payhip.com/b/kh8iA?utm_source=x">Buy</a>'
TAG = '<script src="assets/shop-pause.js" defer></script>'
CHECKOUT = '<script src="assets/activate-checkout.js" defer></script>'


class ShopPauseCheck(unittest.TestCase):
    def site(self, html, switch="const SHOP_PAUSED = true;", page="a.html"):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        root = Path(folder.name)
        (root / "assets").mkdir()
        (root / "assets/shop-pause.js").write_text(f"/* x */\n{switch}\n", encoding="utf-8")
        (root / page).parent.mkdir(parents=True, exist_ok=True)
        (root / page).write_text(html, encoding="utf-8")
        return root

    def assert_rejected(self, root, message):
        with self.assertRaises(SystemExit) as caught, contextlib.redirect_stdout(io.StringIO()):
            shop.check(root)
        self.assertIn(message, str(caught.exception))

    def test_repository_is_covered(self):
        shop.check(ROOT)

    def test_covered_page_is_counted(self):
        self.assertEqual(shop.check(self.site(TAG + LINK + CHECKOUT)), (True, {"a.html": ["kh8iA"]}))

    def test_missing_tag_is_rejected_only_while_paused(self):
        self.assert_rejected(self.site(LINK), "does not load")
        self.assertEqual(shop.check(self.site(LINK, "const SHOP_PAUSED = false;"))[0], False)

    def test_tag_without_defer_or_twice_is_rejected(self):
        self.assert_rejected(self.site(TAG.replace(" defer", "") + LINK), "does not load")
        self.assert_rejected(self.site(TAG + TAG + LINK), "does not load")

    def test_wrong_order_is_rejected(self):
        self.assert_rejected(self.site(CHECKOUT + TAG + LINK), "must come before")

    def test_subfolder_needs_its_own_path(self):
        self.assert_rejected(self.site(TAG + LINK, page="tools/b.html"), "does not load")
        self.assertTrue(shop.check(self.site(TAG.replace("assets", "../assets") + LINK, page="tools/b.html"))[0])

    def test_unclear_switch_is_rejected(self):
        for switch in ("const SHOP_PAUSED = 'true';", "const SHOP_PAUSED = true;\nconst SHOP_PAUSED = false;", ""):
            self.assert_rejected(self.site(TAG + LINK, switch), "expected exactly one line")

    def test_store_and_contact_pages_are_not_product_links(self):
        html = '<a href="https://payhip.com/Izzopac">Shop</a><a href="https://payhip.com/Izzopac/contact">Contact</a>'
        self.assertEqual(shop.check(self.site(html)), (True, {}))


if __name__ == "__main__":
    unittest.main()
