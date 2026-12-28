import importlib.util
import json
import re
import shutil
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location("check_shop_pause", ROOT / "scripts/check_shop_pause.py")
shop = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(shop)


class ShopPauseCheck(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        shutil.copytree(ROOT / "_shop", self.root / "_shop")
        self.catalog = json.loads((self.root / shop.CATALOG).read_text(encoding="utf-8"))
        for name in self.catalog:
            dest = self.root / name
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(ROOT / name, dest)

    def snapshot(self):
        return {p.relative_to(self.root): p.read_bytes() for p in self.root.rglob("*") if p.is_file()}

    def test_committed_tree(self):
        state, counts = shop.check(ROOT)
        self.assertIn(state, shop.STATES)
        self.assertEqual((len(self.catalog), len(counts), sum(counts.values())), (16, 12, 27))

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
        def values(mode):
            shop.check(self.root, mode)
            return {name: re.findall(r'€[0-9]+(?:[.,][0-9]+)?|href="https://payhip.com/Izzopac[^"]*"',
                                     re.sub(r"<noscript>.*?</noscript>", "",
                                            (self.root / name).read_text(encoding="utf-8"), flags=re.S))
                    for name in self.catalog}
        self.assertEqual(values("open"), values("paused"))
        self.assertFalse(shop.Scan('<a href="https://payhip.com/Izzopac">Store</a>'
                                   '<a href="https://payhip.com/Izzopac/contact">Contact</a>').codes)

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
