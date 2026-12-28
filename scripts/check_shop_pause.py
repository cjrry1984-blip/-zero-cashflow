#!/usr/bin/env python3
"""Counts direct Payhip product links and checks that the shop pause covers them.

While SHOP_PAUSED is true in assets/shop-pause.js, every page with a product link must
load that file once, deferred and before activate-checkout.js. Uses Python stdlib only.
Usage: check_shop_pause.py [repository folder]
"""
import posixpath
import re
import sys
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urlsplit

SWITCH = "assets/shop-pause.js"
CHECKOUT = "assets/activate-checkout.js"


class PageParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.products = []
        self.scripts = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "script" and attrs.get("src"):
            self.scripts.append((attrs["src"], "defer" in attrs))
        if tag == "a":
            link = urlsplit(attrs.get("href") or "")
            path = unquote(link.path)
            if (link.hostname or "").rstrip(".") in ("payhip.com", "www.payhip.com"):
                if path.startswith("/b/"):
                    self.products.append(path[3:].split("/")[0])
                elif path.rstrip("/") == "/buy":
                    self.products.append("buy")


def is_paused(root):
    source = (root / SWITCH).read_text(encoding="utf-8")
    values = re.findall(r"^const SHOP_PAUSED = (true|false);$", source, re.MULTILINE)
    if len(values) != 1:
        raise SystemExit(f"{SWITCH}: expected exactly one line 'const SHOP_PAUSED = true;' or 'false;'")
    return values[0] == "true"


def check(root):
    paused = is_paused(root)
    found = {}
    for file in sorted(root.rglob("*.html")):
        page = file.relative_to(root).as_posix()
        if page.startswith((".git/", "node_modules/")):
            continue
        parser = PageParser()
        parser.feed(file.read_text(encoding="utf-8"))
        parser.close()
        if not parser.products:
            continue
        found[page] = parser.products
        if not paused:
            continue
        folder = posixpath.dirname(page)
        scripts = [(posixpath.normpath(posixpath.join(folder, src)), defer) for src, defer in parser.scripts]
        names = [name for name, _ in scripts]
        if names.count(SWITCH) != 1 or (SWITCH, True) not in scripts:
            raise SystemExit(f"{page}: the shop is paused, but this page has product links and does not load {SWITCH} (once, with defer)")
        if CHECKOUT in names and names.index(CHECKOUT) < names.index(SWITCH):
            raise SystemExit(f"{page}: {SWITCH} must come before {CHECKOUT}")
    return paused, found


def main():
    root = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else Path(__file__).resolve().parent.parent
    paused, found = check(root)
    for page, products in found.items():
        print(f"{page}: {len(products)} ({', '.join(products)})")
    total = sum(map(len, found.values()))
    codes = {code for products in found.values() for code in products}
    print(f"Shop pause {'ON' if paused else 'OFF'}: {total} product links to {len(codes)} products on {len(found)} pages checked.")


if __name__ == "__main__":
    main()
