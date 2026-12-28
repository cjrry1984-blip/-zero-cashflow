#!/usr/bin/env python3
"""Check static shop pages, or switch them as a set. No network or JS required."""
import argparse
import json
import re
from collections import Counter
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parents[1]
MODE = "_shop/mode"
CATALOG = "_shop/checkout.json"
STATES = ("open", "paused")
NAMES = {"kh8iA": "Chaos Button Premium", "4YRqo": "QuickCards Studio",
         "xCQTj": "The Website Fix Playbook", "AhQ4D": "This website review"}
AUDIT = ("Use the free website check", "website-auditor.html")
FREE = {
    "kh8iA": ("Play the free game", "chaos-button.html"),
    "4YRqo": ("Use the free card messages", "quickcards-birthday.html"),
    "xCQTj": ("Use the free website checklist", "website-fix-checklist.html"),
    "AhQ4D": AUDIT, "Bo4CA": ("Use the free calculator", "#calculator"),
    "Q6StN": ("Use the free message templates", "free-follow-up.html"),
}
LOCAL = {
    "product-nl.html": ("Dit product is tijdelijk niet te koop.", "Gebruik het gratis voorbeeldbericht", "quote-follow-up-nl.html"),
    "product-fr.html": ("Ce produit n’est pas en vente pour le moment.", "Utiliser le modèle de message gratuit", "quote-follow-up-fr.html"),
    "product-es.html": ("Este producto no está a la venta temporalmente.", "Usar el ejemplo de mensaje gratuito", "quote-follow-up-es.html"),
}

# Only the paused version needs these changes. Preserve existing customer support.
AVAILABILITY = "JavaScript is required to check availability of these paid downloads. You can still use the free resources linked above."
EXTRAS = {
    "index.html": (AVAILABILITY, "Sales are paused. The free resources above are available."),
    "start.html": (AVAILABILITY, "Sales are paused. The free resources above are available."),
    "website-review.html": ("Payhip opens in a new tab. After paying, return to this page to complete your briefing. Do not pay if you need an urgent deadline that has not been agreed.",
                            "Existing customers can still send their briefing below."),
    "chaos-button.html": ('<div class="prompt" id="question"', '''<noscript><section data-manual><h2>Play a quick round</h2>
<p>Take turns answering. You can pass. Vote for the funniest answer after each round.</p>
<ol><li>Would you rather swap playlists for a week or wardrobes for a day?</li>
<li>Which friend would make the best detective, and why?</li>
<li>If your group were a movie, what would its title be?</li></ol></section></noscript><div class="prompt" id="question"'''),
    "website-auditor.html": ('<form id="audit-form"', '''<noscript><section data-manual><h2>Check your site by hand</h2>
<p>Open your site on a phone. Can you read the offer, find the price and reach the contact form without zooming?</p>
<a href="website-fix-checklist.html">Work through the five free checks</a></section></noscript><form id="audit-form"'''),
    "tools/roi-calculator.html": ('<div class="inputs">', '''<div class="inputs"><noscript><section data-manual><h2>Calculate by hand</h2>
<p>Divide minutes per task by 60. Multiply by tasks per week, the fraction of time saved, hourly value and 52 weeks.</p>
<p>Example before costs: 15 ÷ 60 × 20 × 0.80 × €25 × 52 = €5,200 per year. The figures shown are a fixed example.</p></section></noscript>'''),
}
# Hide inactive controls only. The content, notices and free links are real HTML.
NO_JS = {
    "chaos-button.html": ".game #question,.game .actions,.game .timer,.game .clock,.game .muted,.shell .aside,.how",
    "website-auditor.html": "#audit-form,.how",
    "tools/roi-calculator.html": ".inputs>h2,.inputs>.caption,.inputs>.fields,.inputs>.examples,#copy-result",
}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def product(href):
    url = urlsplit(href.replace(chr(92), "/"))
    host = (url.hostname or "").rstrip(".")
    if host == "payhip.com" or host.endswith(".payhip.com"):
        path = unquote(url.path)
        if re.match(r"^/+(b|buy)(/|$)", path, re.I):
            return path.strip("/").split("/")[1:2] or ["buy"]
    return []


class Scan(HTMLParser):
    def __init__(self, source):
        super().__init__()
        self.codes, self.notices, self.checkout = [], [], []
        self.feed(source)
        self.close()

    def handle_starttag(self, tag, attrs):
        for key, value in attrs:
            if key in ("href", "action", "formaction", "src") and value:
                self.codes.extend(product(value))
            if key == "data-shop-paused":
                self.notices.append(value)
            if key in ("data-pending-checkout", "data-product-checkout", "data-follow-up-checkout", "data-product"):
                self.checkout.append(key)


def notice(page, code, original, index):
    message = NAMES.get(code, "This product") + " is temporarily not for sale."
    alternative = FREE.get(code)
    if code == "kh8iA" and page == "chaos-button.html":
        alternative = ("Play the free game", "#modeTitle")
    if code == "4YRqo" and page == "thank-you-card-after-moving.html":
        alternative = ("Use the free thank-you messages", "quickcards-thank-you.html")
    if code == "xCQTj" and page == "website-fix-checklist.html":
        alternative = AUDIT
    if code == "Q6StN" and page in LOCAL:
        message, label, href = LOCAL[page]
        alternative = label, href
    # Keep displayed prices, but never style them as a purchase link.
    price = re.search(r"€[0-9]+(?:[.,][0-9]+)?(?:, VAT included where applicable)?", original)
    line = (price[0] + " · ") if price else ""
    style = "".join(re.findall(r' (?:class|style)="[^"]*"', original.split(">")[0]))
    if code == "Bo4CA" and not style:
        # A wrapped inline link can leave the middle of its hit area on the parent.
        style = ' style="display:block;margin-top:8px;padding:12px 0;line-height:20px"'
    link = ""
    if alternative:
        label, href = alternative
        link = f' <a data-preserve-campaign href="{href}"{style}>{label}</a>'
    layout = "display:block;margin:10px 0;" if page == "start.html" or style else ""
    return (f'<span data-shop-slot="{index}" style="{layout}overflow-wrap:anywhere">{line}'
            f'<span data-shop-paused="{code}">{message}{link}</span></span>')


def pairs(page, blocks):
    for index, original in enumerate(blocks):
        code, = Scan(original).codes
        yield original, notice(page, code, original, index)
    # These pages only need the campaign helper for their paused alternatives.
    if page in {"party-game-for-strangers.html", "slow-homepage-on-phone.html",
                "thank-you-card-after-moving.html", "start.html",
                "photography-website-checklist.html", "website-review.html"}:
        yield "</body>", '<script src="assets/preserve-campaign.js" defer></script></body>'
    if page in EXTRAS:
        yield EXTRAS[page]
    if page in NO_JS:
        yield "</head>", "<noscript><style>" + NO_JS[page] + "{display:none!important}</style></noscript></head>"


def pages(root):
    for path in sorted(root.rglob("*")):
        name = path.relative_to(root)
        if path.suffix.lower() in (".html", ".htm") and not {".git", "node_modules"}.intersection(name.parts):
            yield name.as_posix()


def validate(page, text, expected, mode):
    scan = Scan(text)
    if mode == "paused":
        require(not scan.codes and not scan.checkout, f"{page}: checkout during pause")
        require(scan.notices == expected, f"{page}: wrong pause notices")
    else:
        require(scan.codes == expected and not scan.notices, f"{page}: unexpected checkout or notice")
    require("shop-pause.js" not in text, f"{page}: obsolete runtime switch")


def check(root, target=None):
    mode_file = root / MODE
    state = mode_file.read_text(encoding="utf-8").strip()
    require(state in STATES, "Invalid shop mode")
    target = target or state
    require(target in STATES, "Invalid target")
    catalog = json.loads((root / CATALOG).read_text(encoding="utf-8"))
    names = list(pages(root))
    require(catalog and set(catalog) <= set(names), "Missing checkout page")
    pending, counts = {}, Counter()
    # Preflight the entire site, including new pages, before changing any file.
    for page in names:
        file = root / page
        source = text = file.read_text(encoding="utf-8")
        blocks = catalog.get(page, [])
        codes = [Scan(block).codes[0] for block in blocks]
        counts.update(codes)
        validate(page, source, codes, state)
        for variants in pairs(page, blocks):
            old, new = variants[STATES.index(state)], variants[STATES.index(target)]
            require(text.count(old) == 1, f"{page}: missing or duplicate shop fragment")
            text = text.replace(old, new, 1)
        validate(page, text, codes, target)
        if source != text:
            pending[file] = text
    if state != target:
        pending[mode_file] = target + "\n"
        backup = {file: file.read_bytes() for file in pending}
        try:
            for file, text in pending.items():
                file.write_text(text, encoding="utf-8")
        except (OSError, KeyboardInterrupt):
            for file, data in backup.items():
                file.write_bytes(data)
            raise
    print(f"{target}: {len(names)} HTML pages, {len(catalog)} shop pages, {len(counts)} products, "
          f"{sum(counts.values())} placements, {0 if target == 'paused' else sum(counts.values())} checkout links")
    return target, counts


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", nargs="?", type=Path, default=ROOT)
    parser.add_argument("--set", choices=STATES, dest="target")
    args = parser.parse_args()
    try:
        check(args.root.resolve(), args.target)
    except (OSError, ValueError, IndexError) as error:
        parser.error(str(error))
