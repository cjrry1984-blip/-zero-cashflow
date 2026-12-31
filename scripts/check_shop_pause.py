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


def pause_message(page, code):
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
    return message, alternative


def note(page, code):
    """The pause sentence beside a button that stays. Not a notice: no product code is counted."""
    message, (label, href) = pause_message(page, code)
    return ('<span data-shop-note style="display:block;flex-basis:100%;margin:8px 0;overflow-wrap:anywhere">'
            f'{message} <a data-preserve-campaign href="{href}">{label}</a></span>')


def notice(page, code, original, index):
    message, alternative = pause_message(page, code)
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


# Purchase wording beside the checkout links (CJR-86). Each (open, paused) pair is switched with the
# shop, so the open wording returns unchanged when the shop reopens. A page can have several pairs.
REVIEW_TOP = ('<a class="cta" href="#order">{}</a><a href="website-auditor.html?utm_source=website_review&amp;utm_medium=website'
              '&amp;utm_campaign=free_first">Prefer free? Run the Website Auditor ↗</a>{}</div>')
KIT_TOP = ('<div class="product-top-actions"><a class="cta" href="#purchase">{}</a> <a data-preserve-campaign href="free-follow-up.html'
           '?utm_source=followup_product&amp;utm_medium=website&amp;utm_campaign=free_templates">{}</a>{}</div>')
KIT_FREE = {"product.html": "Try three free message templates",
            "product-nl.html": "Probeer drie gratis berichtsjablonen (Engels)",
            "product-fr.html": "Essayer trois modèles de messages gratuits (en anglais)",
            "product-es.html": "Prueba tres plantillas de mensajes gratuitas (en inglés)"}
KIT_BUTTON = {"product.html": ("View kit &amp; checkout · €17.99", "See what the kit includes"),
              "product-nl.html": ("Bekijk de kit en aankoopinfo · €17.99", "Bekijk wat er in de kit zit"),
              "product-fr.html": ("Voir le kit et les conditions d’achat · €17.99", "Voir le contenu du kit"),
              "product-es.html": ("Ver el kit y los detalles de compra · €17.99", "Ver qué incluye el kit")}
# The line under the buy button of the product pages (CJR-104): (sentence, paused sentence).
KIT_TRIAL = {"product.html": ("Not ready to buy?", "Want to see how it works?"),
             "product-nl.html": ("Nog niet klaar om te kopen?", "Benieuwd hoe het werkt?"),
             "product-fr.html": ("Pas encore prêt à acheter ?", "Envie de voir comment ça marche ?"),
             "product-es.html": ("¿Aún no quieres comprar?", "¿Quieres ver cómo funciona?")}
# The paid kit in the aside of the quote helper: (sentence, paused sentence, link text, paused link text).
QUOTE_KIT = {
    "quote-follow-up.html": ("a daily routine. One-time purchase. VAT included where applicable.",
                             "a daily routine. This product is temporarily not for sale.",
                             "See the English kit (€17.99) and examples", "See the English kit and examples"),
    "quote-follow-up-nl.html": ("een dagelijkse routine. Eenmalige aankoop. Btw inbegrepen waar van toepassing.",
                                "een dagelijkse routine. Dit product is tijdelijk niet te koop.",
                                "Bekijk de Engelstalige kit van € 17,99 en de voorbeelden",
                                "Bekijk de Engelstalige kit en de voorbeelden"),
    "quote-follow-up-fr.html": ("une routine quotidienne. Achat unique. TVA incluse le cas échéant.",
                                "une routine quotidienne. Ce produit n’est pas en vente pour le moment.",
                                "Voir le kit en anglais à 17,99 € et les exemples", "Voir le kit en anglais et les exemples"),
    "quote-follow-up-es.html": ("una rutina diaria. Pago único. IVA incluido cuando corresponda.",
                                "una rutina diaria. Este producto no está a la venta temporalmente.",
                                "Ver el kit en inglés por 17,99 € y los ejemplos", "Ver el kit en inglés y los ejemplos"),
}
COPY = {
    "website-review.html": [
        ("improvements. One-time €29 via Payhip.\">", "improvements. Temporarily not for sale.\">"),
        (REVIEW_TOP.format("See the €29 review ↗", ""),
         REVIEW_TOP.format("See what the review includes ↗", note("website-review.html", "AhQ4D"))),
        ("<h3>Purchase</h3><p>Pay €29 once through the secure Payhip checkout.</p>",
         "<h3>Purchase</h3><p>This website review is temporarily not for sale.</p>"),
        ('Website Fix Playbook</a> is a separate €9 digital download.', 'Website Fix Playbook</a> is temporarily not for sale.'),
        ("<title>Personal Website Review (€29) | IZZOPAC SOLUTIONS</title>", "<title>Personal Website Review | IZZOPAC SOLUTIONS</title>"),
        ('content="Personal Website Review — €29 | IZZOPAC">', 'content="Personal Website Review | IZZOPAC">'),
    ],
    "index.html": [
        ('campaign=followup_shop">See Follow-Up Kit details ↗</a>',
         'campaign=followup_shop">See Follow-Up Kit details ↗</a>' + note("index.html", "Q6StN")),
        ('<p class="eyebrow">PERSONAL WEBSITE CHECK · €29 ONE-TIME</p>',
         '<p class="eyebrow">PERSONAL WEBSITE CHECK · TEMPORARILY NOT FOR SALE</p>'),
        ('campaign=personal_website_review">Explore the €29 Personal Website Review ↗</a>',
         'campaign=personal_website_review">See what the review includes ↗</a>'),
        ("No email required · Paid toolkits available from €19, VAT included where applicable</p>",
         "No email required · Paid toolkits are temporarily not for sale</p>"),
        ('<p class="eyebrow">DIGITAL DOWNLOADS · SECURE CHECKOUT</p>', '<p class="eyebrow">DIGITAL DOWNLOADS · SALES ARE PAUSED</p>'),
        ('<p class="finder-intro">Browse the product details before buying. VAT is included where applicable; '
         'Payhip shows the final total before payment.</p>',
         '<p class="finder-intro">Sales are paused. You can still read the product details and use the free resources.</p>'),
        ('campaign=followup_kit">View Follow-Up Kit &amp; checkout ↗</a>', 'campaign=followup_kit">See Follow-Up Kit details ↗</a>'),
        ('<p class="recipe-note">Digital download · One-time purchase · VAT included where applicable; '
         'Payhip shows the final total before payment</p>',
         '<p class="recipe-note">This product is temporarily not for sale.</p>'),
    ],
    **{page: [(KIT_TOP.format(old, KIT_FREE[page], ""), KIT_TOP.format(new, KIT_FREE[page], note(page, "Q6StN"))),
              ('<p class="product-trial">' + KIT_TRIAL[page][0] + " ", '<p class="product-trial">' + KIT_TRIAL[page][1] + " ")]
       for page, (old, new) in KIT_BUTTON.items()},
    "start.html": [
        ("Choose the digital download if it is useful to you.", "Paid downloads are temporarily not for sale."),
        ('campaign=quickcards">See QuickCards — €1.99</a>',
         'campaign=quickcards">See QuickCards details</a>' + note("start.html", "4YRqo")),
    ],
    "quickcards.html": [
        ('font-weight:750">See the €1.99 digital download</a>',
         'font-weight:750">See what QuickCards Studio includes</a>' + note("quickcards.html", "4YRqo")),
        ("<p>Pay once and download the card maker and printable PDF through Payhip.</p>",
         "<p>Sales are paused. The free card messages are available.</p>"),
        ("<div><strong>Instant access after checkout.</strong> After checkout, Payhip provides the ZIP and emails a link "
         "so you can download it again.</div>",
         "<div><strong>Already bought it?</strong> Use the link Payhip emailed you to download it again.</div>"),
    ],
    "website-auditor.html": [
        ('data-audit-event="recommendation-click">See the Website Fix Playbook (€9)</a>',
         'data-audit-event="recommendation-click">See what the Website Fix Playbook includes</a>'),
        ("For €29 one-time, request a focused manual review of up to three public pages and a concise report with three "
         "prioritized improvements, delivered by email within two business days after receiving your website URL and briefing.",
         "The personal review covers up to three public pages, with three prioritized improvements. "
         "This website review is temporarily not for sale."),
        ('campaign=personal_website_review">See what the €29 review includes</a>',
         'campaign=personal_website_review">See what the review includes</a>'),
        ("Download the ZIP after checkout to access the PDF and quick-start guide.", "The ZIP contains the PDF and quick-start guide."),
    ],
    "tools/roi-calculator.html": [
        ("These are our own products, sold through Payhip. Prices are one-time, in EUR, VAT included where applicable.",
         "These are our own products. They are temporarily not for sale."),
        ("<summary>What happens when I buy a toolkit?</summary><p>Payhip handles checkout and download delivery. ",
         "<summary>I already bought a toolkit. How do I open it?</summary><p>"),
        ('<a href="https://payhip.com/Izzopac/contact">Contact</a> · <a href="https://payhip.com/Izzopac">Shop</a></span></footer>',
         '<a href="https://payhip.com/Izzopac/contact">Contact</a></span></footer>'),
    ],
    **{page: [(sentence + "</p>", paused + "</p>"), (link + " →</a></aside>", paused_link + " →</a></aside>")]
       for page, (sentence, paused, link, paused_link) in QUOTE_KIT.items()},
    "free-follow-up.html": [
        ('<p class="muted">One-time purchase. VAT included where applicable; Payhip shows the final total before payment.</p></section>',
         '<p class="muted">This product is temporarily not for sale.</p></section>'),
    ],
    "photography-booking-form-checklist.html": [
        ('#website-fix-playbook">Explore the optional €9 Website Fix Playbook</a></p>',
         '#website-fix-playbook">Explore the Website Fix Playbook</a>'
         + note("photography-booking-form-checklist.html", "xCQTj") + "</p>"),
    ],
    "chaos-button.html": [
        ('content="The Chaos Button — Play Free, Take Premium Offline">', 'content="The Chaos Button — Play Free">'),
        ('content="Try 15 free conversation prompts. Get 252 in the offline Premium edition with six modes, a timer and scorekeeper.">',
         'content="Try 15 free conversation prompts. Six modes, a timer and scorekeeper.">'),
    ],
}

# Site scripts that write purchase wording into pages (CJR-88). Switched with the pages, in the same way.
ASSET_COPY = {
    "assets/related-tools.js": [
        ("['Optional €9', 'Explore the DIY Website Fix Playbook'", "['Optional', 'Explore the DIY Website Fix Playbook'"),
        ("['Optional €29', 'Get a personal website review'", "['Optional', 'Get a personal website review'"),
        ("['Optional €17.99', 'Explore the Follow-Up Kit'", "['Optional', 'Explore the Follow-Up Kit'"),
        ("['Optional €1.99', 'Explore QuickCards Studio'", "['Optional', 'Explore QuickCards Studio'"),
        # CJR-104: sentences that ask the visitor to buy or order first.
        ("'See the structured guide before deciding to buy.'", "'See what the structured guide covers.'"),
        ("'Need inspiration before deciding?'", "'Need some inspiration?'"),
        ("'Try our free wording ideas. The printable studio remains an optional purchase.'",
         "'Try our free wording ideas. The printable studio is temporarily not for sale.'"),
        ("'See whether the approach works for you before purchasing a toolkit.'", "'See whether the approach works for you.'"),
        ("'Bekijk of deze aanpak bij je past voordat je een toolkit koopt.'", "'Bekijk of deze aanpak bij je past.'"),
        ("'Vérifiez si cette approche vous convient avant d’acheter un kit.'", "'Vérifiez si cette approche vous convient.'"),
        ("'Comprueba si este enfoque te sirve antes de comprar un kit.'", "'Comprueba si este enfoque te sirve.'"),
        ("'Not ready for a paid review?'", "'Want to check your website yourself first?'"),
        ("'Start with free guidance or find the information you need before ordering.'",
         "'Start with free guidance or find the information you need.'"),
    ],
    "assets/engagement-steps.js": [
        ("QuickCards Studio is an optional printable card maker for €1.99, VAT included where applicable.'",
         "QuickCards Studio is temporarily not for sale.'"),
    ],
}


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
    yield from COPY.get(page, ())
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
    for name, variants in ASSET_COPY.items():
        file = root / name
        if not file.is_file():  # a partial copy without this script, as in the unit tests
            continue
        source = text = file.read_text(encoding="utf-8")
        for variant in variants:
            old, new = variant[STATES.index(state)], variant[STATES.index(target)]
            require(text.count(old) == 1, f"{name}: missing or duplicate shop fragment")
            text = text.replace(old, new, 1)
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
