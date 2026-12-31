#!/usr/bin/env python3
"""Static storefront regression checks. Uses Python stdlib only."""
import json
import re
import xml.etree.ElementTree as ET
from collections import Counter
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import parse_qs, unquote, urljoin, urlsplit

ROOT = Path(__file__).resolve().parent.parent
ACTIVATION_SCRIPT = "assets/activate-checkout.js"
REQUIRED = {
    "quickcards.html": "quickcards",
    "website-auditor.html": "website_playbook",
    "chaos-button.html": "chaos_premium",
}
# Keep each placement: the homepage has two separate Chaos Premium links.
STOREFRONT_CHECKOUTS = {
    "index.html": (
        ("chaos_premium", "izzopac_homepage", "chaos_premium"),
        ("quickcards", "izzopac_homepage", "quickcards_shop"),
        ("website_playbook", "izzopac_homepage", "website_playbook_shop"),
        ("review_referral_kit", "izzopac_homepage", "review_referral_kit"),
        ("chaos_premium", "izzopac_shop", "chaos_premium"),
    ),
    "start.html": (
        ("chaos_premium", "social_hub", "chaos_premium"),
        ("website_playbook", "social_hub", "website_playbook"),
    ),
}
STOREFRONT_FREE_LINKS = {
    "index.html": (
        "website-auditor.html", "quote-follow-up.html", "quickcards-birthday.html",
        "chaos-button.html", "free-follow-up.html", "website-fix-checklist.html",
        "quickcards-christmas.html", "quickcards-new-year.html", "tools/roi-calculator.html",
    ),
    "start.html": ("chaos-button.html", "quickcards-birthday.html", "website-fix-checklist.html"),
}
STOREFRONT_PRICES = {
    "index.html": {"€29": 2, "€3.49": 2, "€19": 1, "€12.99": 1},
    "start.html": {"€3.49": 1, "€1.99": 1, "€9": 1},
}
SEASONAL_CAMPAIGNS = {"christmas": "quickcards_christmas", "new-year": "quickcards_new_year"}
SEASONAL_OCCASIONS = tuple(SEASONAL_CAMPAIGNS)
OCCASIONS = (
    "birthday", "thank-you", "congratulations", "love",
    "get-well", "sorry", "new-baby", "thinking-of-you",
    *SEASONAL_OCCASIONS,
)


class StartTags(HTMLParser):
    def __init__(self):
        super().__init__()
        self.tags = []

    def handle_starttag(self, tag, attrs):
        self.tags.append((tag, dict(attrs)))


def read_tags(page):
    parser = StartTags()
    parser.feed((ROOT / page).read_text(encoding="utf-8"))
    parser.close()
    return parser.tags


def load_checkout_config():
    return json.loads((ROOT / "data/checkout-links.json").read_text(encoding="utf-8"))


def payhip_product_path(value):
    if isinstance(value, str):
        try:
            parsed = urlsplit(value)
        except ValueError:
            return None
        if (parsed.scheme == "https" and parsed.netloc == "payhip.com"
                and re.fullmatch(r"/b/[A-Za-z0-9_-]+/?", parsed.path)):
            return parsed.path.rstrip("/")
    return None


def check_checkout_page(page, keys, config):
    keys = (keys,) if isinstance(keys, str) else tuple(keys)
    expected = Counter(keys)
    if not isinstance(config, dict):
        raise SystemExit(f"{page}: checkout configuration must be an object")
    configured_paths = {}
    for key in expected:
        entry = config.get(key)
        if not isinstance(entry, dict) or entry.get("status") not in ("pending", "verified"):
            raise SystemExit(f"{page}: invalid checkout state for {key}")
        configured_paths[key] = payhip_product_path(entry.get("url"))
        if entry["status"] == "verified" and not configured_paths[key]:
            raise SystemExit(f"{page}: invalid verified Payhip URL for {key}")
        if entry["status"] == "pending" and entry.get("url") not in (None, ""):
            raise SystemExit(f"{page}: unverified checkout URL must remain empty for {key}")

    tags = read_tags(page)
    buttons = [(tag, attrs) for tag, attrs in tags if "data-product-checkout" in attrs]
    if Counter(attrs["data-product-checkout"] for _, attrs in buttons) != expected:
        raise SystemExit(f"{page}: expected guarded checkout counts {dict(expected)}")
    for tag, button in buttons:
        key = button["data-product-checkout"]
        if tag != "a" or "hidden" not in button:
            raise SystemExit(f"{page}: checkout for {key} must be a hidden link")
        if button.get("href") not in (None, "", "#"):
            button_path = payhip_product_path(button["href"])
            configured_path = configured_paths[key]
            if not button_path or (configured_path and button_path != configured_path):
                raise SystemExit(f"{page}: checkout link must match the configured Payhip product")

    for tag, attrs in tags:
        if tag == "a" and "data-product-checkout" not in attrs:
            link = urlsplit(attrs.get("href") or "")
            if ((link.hostname or "").rstrip(".") in ("payhip.com", "www.payhip.com")
                    and (unquote(link.path).startswith("/b/") or unquote(link.path).rstrip("/") == "/buy")):
                raise SystemExit(f"{page}: unguarded Payhip purchase link")

    notices = [attrs for _, attrs in tags if "data-pending-checkout" in attrs]
    if (Counter(attrs["data-pending-checkout"] for attrs in notices) != expected
            or any("hidden" not in attrs for attrs in notices)):
        raise SystemExit(f"{page}: missing hidden fallback notice for each checkout")
    scripts = [attrs for tag, attrs in tags if tag == "script" and attrs.get("src") == ACTIVATION_SCRIPT]
    if len(scripts) != 1 or "defer" not in scripts[0]:
        raise SystemExit(f"{page}: expected one deferred checkout activation script")


def check_storefront_checkouts(page, config):
    """Protect entry-page purchases without blocking their free alternatives."""
    routes = STOREFRONT_CHECKOUTS[page]
    check_checkout_page(page, [key for key, _, _ in routes], config)
    tags = read_tags(page)
    actual = []
    for _, attrs in tags:
        if "data-product-checkout" in attrs:
            query = parse_qs(urlsplit(attrs.get("href") or "").query, keep_blank_values=True)
            if ("data-checkout-campaign" not in attrs
                    or set(query) != {"utm_source", "utm_medium", "utm_campaign"}
                    or any(len(values) != 1 or not re.fullmatch(r"[A-Za-z0-9_-]{1,80}", values[0])
                           for values in query.values())
                    or query.get("utm_medium") != ["website"]):
                raise SystemExit(f"{page}: checkout must preserve safe placement campaign defaults")
            actual.append((attrs["data-product-checkout"], query["utm_source"][0], query["utm_campaign"][0]))
        if "data-pending-checkout" in attrs and attrs.get("role") != "status":
            raise SystemExit(f"{page}: checkout fallback must have role=status")
    if Counter(actual) != Counter(routes):
        raise SystemExit(f"{page}: checkout placement campaign defaults changed")
    for destination in STOREFRONT_FREE_LINKS[page]:
        free = [attrs for tag, attrs in tags if tag == "a"
                and urlsplit(attrs.get("href") or "").path == destination
                and not urlsplit(attrs.get("href") or "").netloc
                and not urlsplit(attrs.get("href") or "").scheme
                and "hidden" not in attrs and "data-product-checkout" not in attrs
                and attrs.get("aria-hidden") != "true" and attrs.get("aria-disabled") != "true"]
        if not free:
            raise SystemExit(f"{page}: free alternative must remain available: {destination}")
    content = (ROOT / page).read_text(encoding="utf-8")
    if Counter(re.findall(r"€\d+(?:\.\d{2})?", content)) != Counter(STOREFRONT_PRICES[page]):
        raise SystemExit(f"{page}: displayed prices changed")


def local_links(page, target):
    for tag, attrs in read_tags(page):
        if tag == "a":
            link = urlsplit(attrs.get("href") or "")
            if not link.scheme and not link.netloc and link.path == target:
                yield link


SITEMAP_BASE = "https://cjrry1984-blip.github.io/-zero-cashflow/"
SITEMAP_NS = "{http://www.sitemaps.org/schemas/sitemap/0.9}"
REQUIRED_SITEMAP = {"updates.html", "website-review.html"}
# Product articles: listed, linked from their free page, one guarded Payhip link,
# no displayed prices (Payhip shows the current price) and no outdated tax wording.
ARTICLES = {
    "thank-you-card-after-moving.html": ("quickcards", "quickcards-thank-you.html"),
    "party-game-for-strangers.html": ("chaos_premium", "chaos-button.html"),
    "slow-homepage-on-phone.html": ("website_playbook", "website-fix-checklist.html"),
}


def check_sitemap():
    try:
        root = ET.parse(ROOT / "sitemap.xml").getroot()
    except ET.ParseError as exc:
        raise SystemExit(f"Invalid sitemap XML: {exc}") from exc
    if root.tag != SITEMAP_NS + "urlset":
        raise SystemExit("Sitemap must use the standard urlset namespace")

    pages = set()
    for entry in root:
        locs = entry.findall(SITEMAP_NS + "loc")
        if entry.tag != SITEMAP_NS + "url" or len(locs) != 1 or len(locs[0]):
            raise SystemExit("Sitemap entry must contain exactly one loc")
        url = (locs[0].text or "").strip()
        lastmods = entry.findall(SITEMAP_NS + "lastmod")
        if len(lastmods) != 1 or not re.fullmatch(r"20\d\d-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])", (lastmods[0].text or "").strip()):
            raise SystemExit(f"Sitemap entry needs one lastmod date (YYYY-MM-DD): {url}")
        if not url.startswith(SITEMAP_BASE) or "?" in url or "#" in url:
            raise SystemExit(f"Non-canonical sitemap URL: {url}")
        relative = url[len(SITEMAP_BASE):]
        if relative and not re.fullmatch(r"(?:[A-Za-z0-9_-]+/)*[A-Za-z0-9_-]+\.html", relative):
            raise SystemExit(f"Invalid sitemap destination: {url}")
        page = relative or "index.html"
        if page in pages:
            raise SystemExit(f"Duplicate sitemap destination: {url}")
        pages.add(page)
        if not (ROOT / page).is_file():
            raise SystemExit(f"Missing sitemap destination: {page}")

        tags = read_tags(page)
        canonicals = [attrs.get("href") for tag, attrs in tags
                      if tag == "link" and "canonical" in (attrs.get("rel") or "").lower().split()]
        # The existing privacy page has no explicit canonical. All other
        # listed pages must self-canonicalize; privacy must match if one is added.
        if canonicals != [url] and not (page == "privacy.html" and not canonicals):
            raise SystemExit(f"{page}: sitemap URL does not match canonical")
        for tag, attrs in tags:
            if tag == "meta" and (attrs.get("name") or "").lower() in ("robots", "googlebot", "bingbot"):
                directives = set(re.split(r"[,;\s]+", (attrs.get("content") or "").lower()))
                if directives & {"noindex", "none"}:
                    raise SystemExit(f"{page}: non-indexable sitemap destination")

    missing = REQUIRED_SITEMAP - pages
    if missing:
        raise SystemExit(f"Missing required sitemap destinations: {', '.join(sorted(missing))}")
    return pages


def check_crawl_discovery(pages):
    """Every sitemap page must be reachable through real, followable HTML links."""
    def destinations(page):
        source = SITEMAP_BASE + ("" if page == "index.html" else page)
        for tag, attrs in read_tags(page):
            if (tag != "a" or not attrs.get("href")
                    or "nofollow" in (attrs.get("rel") or "").lower().split()):
                continue
            link = urlsplit(urljoin(source, attrs["href"]))
            if link.scheme != "https" or link.netloc != urlsplit(SITEMAP_BASE).netloc:
                continue
            prefix = urlsplit(SITEMAP_BASE).path
            if not link.path.startswith(prefix):
                continue
            path = link.path[len(prefix):] or "index.html"
            if path in pages:
                yield path

    reached = {"index.html"}
    pending = ["index.html"]
    while pending:
        for target in destinations(pending.pop()):
            if target not in reached:
                reached.add(target)
                pending.append(target)
    if reached != pages:
        raise SystemExit(f"Sitemap pages unreachable from homepage: {', '.join(sorted(pages - reached))}")
    priority = {"start.html", "quickcards-christmas.html", "quickcards-new-year.html"}
    if not priority <= set(destinations("index.html")):
        raise SystemExit("Homepage must directly link the starter guide and seasonal messages")
    print(f"Crawl discovery checked: {len(reached)} sitemap pages reachable from homepage")


def check_articles(pages, config):
    for page, (key, hub) in ARTICLES.items():
        if page not in pages:
            raise SystemExit(f"{page}: product article missing from sitemap")
        if not any(local_links(hub, page)):
            raise SystemExit(f"{page}: product article must be linked from {hub}")
        check_checkout_page(page, key, config)
        tags = read_tags(page)
        if not any(tag == "html" and attrs.get("lang") == "en" for tag, attrs in tags):
            raise SystemExit(f"{page}: expected English language")
        for tag, attrs in tags:
            if "data-product-checkout" not in attrs:
                continue
            query = parse_qs(urlsplit(attrs.get("href") or "").query, keep_blank_values=True)
            if ("data-checkout-campaign" not in attrs
                    or set(query) != {"utm_source", "utm_medium", "utm_campaign"}
                    or query.get("utm_medium") != ["website"]
                    or any(len(values) != 1 or not re.fullmatch(r"[A-Za-z0-9_-]{1,80}", values[0])
                           for values in query.values())):
                raise SystemExit(f"{page}: article checkout must keep safe campaign defaults")
        content = (ROOT / page).read_text(encoding="utf-8")
        if re.search(r"€\s?\d", content):
            raise SystemExit(f"{page}: articles must not show prices")
        if re.search(r"applicable tax", content, re.IGNORECASE):
            raise SystemExit(f"{page}: Payhip prices include VAT; do not say tax is added")


# Pages with their own landscape share image in assets/share/<page>.jpg.
SHARE_IMAGE_PAGES = (
    "index.html",
    "quote-follow-up.html",
    "quote-follow-up-nl.html",
    "quote-follow-up-fr.html",
    "quote-follow-up-es.html",
    "product.html",
    "product-nl.html",
    "product-fr.html",
    "product-es.html",
    "quickcards-birthday.html",
    "quickcards-thank-you.html",
    "quickcards-congratulations.html",
    "quickcards-love.html",
    "quickcards-get-well.html",
    "quickcards-sorry.html",
    "quickcards-new-baby.html",
    "quickcards-thinking-of-you.html",
    "thank-you-card-after-moving.html",
    "party-game-for-strangers.html",
    "slow-homepage-on-phone.html",
    "free-follow-up.html",
    "website-review.html",
    "updates.html",
    "photography-website-checklist.html",
    "photography-booking-form-checklist.html",
    "fotografen-website-checklist.html",
    "photography-checklist-languages.html",
)


def jpeg_size(data):
    """Width and height from the JPEG frame header (stdlib only)."""
    if not data.startswith(b"\xff\xd8\xff"):
        return None
    at = 2
    while at + 9 <= len(data) and data[at] == 0xFF:
        marker, length = data[at + 1], int.from_bytes(data[at + 2:at + 4], "big")
        if marker in (0xC0, 0xC1, 0xC2):
            return int.from_bytes(data[at + 7:at + 9], "big"), int.from_bytes(data[at + 5:at + 7], "big")
        at += 2 + length
    return None


def check_share_image(page):
    tags = read_tags(page)

    def meta(attribute, key):
        values = [attrs.get("content") for tag, attrs in tags if tag == "meta" and attrs.get(attribute) == key]
        if len(values) != 1 or not values[0]:
            raise SystemExit(f"{page}: missing or duplicate share metadata: {key}")
        return values[0]

    path = f"assets/share/{page[:-5]}.jpg"
    for key in ("og:title", "og:description", "og:type", "og:image:alt"):
        meta("property", key)
    for attribute, key, value in (
        ("property", "og:url", SITEMAP_BASE + ("" if page == "index.html" else page)),
        ("property", "og:image", SITEMAP_BASE + path),
        ("property", "og:image:type", "image/jpeg"),
        ("property", "og:image:width", "1200"),
        ("property", "og:image:height", "630"),
        ("name", "twitter:card", "summary_large_image"),
        ("name", "twitter:image", SITEMAP_BASE + path),
    ):
        if meta(attribute, key) != value:
            raise SystemExit(f"{page}: inconsistent share metadata: {key}")
    if not (ROOT / path).is_file() or jpeg_size((ROOT / path).read_bytes()) != (1200, 630):
        raise SystemExit(f"{page}: share image must be a 1200x630 JPEG: {path}")


def check_seasonal_landing(page):
    tags = read_tags(page)
    url = SITEMAP_BASE + page
    image_path = "assets/campaign/quickcards-lastminute.jpg"

    def meta(attribute, key):
        values = [attrs.get("content") for tag, attrs in tags
                  if tag == "meta" and attrs.get(attribute) == key]
        if len(values) != 1 or not values[0]:
            raise SystemExit(f"{page}: missing or duplicate metadata: {key}")
        return values[0]

    title = meta("property", "og:title")
    description = meta("name", "description")
    expected = {
        ("property", "og:description"): description,
        ("property", "og:url"): url,
        ("property", "og:type"): "website",
        ("property", "og:site_name"): "QuickCards",
        ("property", "og:image"): SITEMAP_BASE + image_path,
        ("property", "og:image:type"): "image/jpeg",
        ("property", "og:image:width"): "1080",
        ("property", "og:image:height"): "1350",
        ("name", "twitter:card"): "summary_large_image",
        ("name", "twitter:title"): title,
        ("name", "twitter:description"): description,
        ("name", "twitter:image"): SITEMAP_BASE + image_path,
    }
    for (attribute, key), value in expected.items():
        if meta(attribute, key) != value:
            raise SystemExit(f"{page}: inconsistent share metadata: {key}")
    content = (ROOT / page).read_text(encoding="utf-8")
    if f"<title>{title}</title>" not in content or not (ROOT / image_path).is_file():
        raise SystemExit(f"{page}: inconsistent title or missing share image")
    if not (ROOT / image_path).read_bytes().startswith(b"\xff\xd8\xff"):
        raise SystemExit(f"{page}: share image must be a JPEG")
    if not any(tag == "html" and attrs.get("lang") == "en" for tag, attrs in tags):
        raise SystemExit(f"{page}: expected English language")
    copies = [attrs.get("data-copy") for tag, attrs in tags
              if tag == "button" and attrs.get("type") == "button" and "data-copy" in attrs]
    if len(copies) != 3 or len(set(copies)) != 3 or not all(copies):
        raise SystemExit(f"{page}: expected three distinct free copyable messages")
    scripts = [attrs.get("src") for tag, attrs in tags if tag == "script"]
    if scripts != [None, "assets/preserve-campaign.js", "assets/related-tools.js",
                   "assets/engagement-steps.js", "assets/audit-measurement.js"]:
        raise SystemExit(f"{page}: unexpected script or tracking integration")
    for tag, attrs in tags:
        if "data-product-checkout" in attrs or "data-pending-checkout" in attrs:
            raise SystemExit(f"{page}: checkout must stay on the guarded product page")
        if tag in ("iframe", "form", "img"):
            raise SystemExit(f"{page}: unexpected embed or form")
        if tag == "a":
            target = urlsplit(attrs.get("href") or "")
            if target.scheme or target.netloc or not (ROOT / target.path).is_file():
                raise SystemExit(f"{page}: unexpected or missing link: {target.geturl()}")
    for occasion in SEASONAL_OCCASIONS:
        links = [attrs for tag, attrs in tags if tag == "a"
                 and urlsplit(attrs.get("href") or "").path == f"quickcards-{occasion}.html"]
        campaign = SEASONAL_CAMPAIGNS[page.removeprefix("quickcards-").removesuffix(".html")]
        expected = {"utm_source": ["free_card_ideas"], "utm_medium": ["website"],
                    "utm_campaign": [campaign]}
        if (len(links) != 1 or "data-preserve-campaign" not in links[0]
                or parse_qs(urlsplit(links[0]["href"]).query) != expected):
            raise SystemExit(f"{page}: seasonal navigation must preserve the entry campaign")


def main():
    landings = [f"quickcards-{name}.html" for name in OCCASIONS]
    checklist = "photography-website-checklist.html"
    files = [
        *STOREFRONT_CHECKOUTS, "sitemap.xml", "privacy.html", "contact.html", "updates.html",
        ACTIVATION_SCRIPT, "data/checkout-links.json", checklist, *REQUIRED, *landings,
    ]
    for page in files:
        if not (ROOT / page).is_file():
            raise SystemExit(f"Missing storefront file: {page}")

    config = load_checkout_config()
    for page in STOREFRONT_CHECKOUTS:
        check_storefront_checkouts(page, config)
    sitemap = check_sitemap()
    check_crawl_discovery(sitemap)
    check_articles(sitemap, config)
    for page, key in REQUIRED.items():
        check_checkout_page(page, key, config)
        if not any(local_links("index.html", page)) or page not in sitemap:
            raise SystemExit(f"Missing homepage or sitemap link: {page}")
    for page in landings:
        if not any(local_links("quickcards.html", page)) or page not in sitemap:
            raise SystemExit(f"Search landing missing from hub/sitemap: {page}")

    if not any(local_links("index.html", checklist)):
        raise SystemExit("Homepage no longer links the photography checklist")
    campaign = ["photographer_booking_flow"]
    if not any(parse_qs(link.query).get("utm_campaign") == campaign
               for link in local_links(checklist, "website-auditor.html")):
        raise SystemExit("Photography checklist no longer links to the auditor with its campaign tag")
    follow = [(tag, attrs) for tag, attrs in read_tags("updates.html")
              if tag == "a" and attrs.get("href") == "https://payhip.com/Izzopac"]
    if len(follow) != 1:
        raise SystemExit("Updates page must link once to the verified Payhip Follow entry")
    updates = (ROOT / "updates.html").read_text(encoding="utf-8")
    updates_tags = read_tags("updates.html")
    previews = [attrs for tag, attrs in updates_tags
                if tag == "meta" and attrs.get("property") == "og:title"]
    if len(previews) != 1 or "IZZOPAC" not in previews[0].get("content", ""):
        raise SystemExit("Updates page needs one descriptive Open Graph title")
    if "not a confirmed automated email newsletter" not in updates:
        raise SystemExit("Updates page must not imply unverified newsletter delivery")
    if "do not need to sign up or buy anything" not in updates:
        raise SystemExit("Updates page must keep free tools independent of Follow")
    removal = [attrs.get("href", "") for tag, attrs in updates_tags if tag == "a"
               and attrs.get("href", "").startswith("mailto:")]
    if len(removal) != 1 or "Payhip%20Follow%20removal%20request" not in removal[0]:
        raise SystemExit("Updates page must retain the follower removal contact")
    if not any(local_links("updates.html", "privacy.html")):
        raise SystemExit("Updates page must link to its privacy disclosure")
    free_cards = list(local_links("updates.html", "quickcards-birthday.html"))
    expected_cards = {
        "utm_source": ["updates"],
        "utm_medium": ["website"],
        "utm_campaign": ["free_card_ideas"],
    }
    if len(free_cards) != 1 or parse_qs(free_cards[0].query) != expected_cards:
        raise SystemExit("Updates page must link to the free birthday ideas with safe campaign tags")
    if not (ROOT / "quickcards-birthday.html").is_file():
        raise SystemExit("Missing destination for free birthday ideas")
    shares = [attrs for tag, attrs in updates_tags
              if tag == "button" and "data-share-resource" in attrs]
    if len(shares) != 1 or shares[0]["data-share-resource"] != "optional_updates":
        raise SystemExit("Updates page needs one safe share button")
    scripts = [attrs.get("src") for tag, attrs in updates_tags if tag == "script"]
    if scripts.count("assets/share-resource.js") != 1:
        raise SystemExit("Updates page needs the existing privacy-friendly share handler")
    privacy = (ROOT / "privacy.html").read_text(encoding="utf-8")
    if "Payhip-hosted email form" not in privacy:
        raise SystemExit("Privacy page must describe the Payhip-hosted Follow form")
    for page, source in (
        ("chaos-button.html", "chaos_free"),
        ("website-auditor.html", "website_auditor"),
        ("quickcards.html", "quickcards"),
        ("free-follow-up.html", "free_follow_up"),
    ):
        update_links = list(local_links(page, "updates.html"))
        expected = {
            "utm_source": [source],
            "utm_medium": ["website"],
            "utm_campaign": ["optional_updates"],
        }
        if len(update_links) != 1 or parse_qs(update_links[0].query) != expected:
            raise SystemExit(f"{page}: missing or incorrect optional updates campaign link")
    for page, campaign in (
        ("website-auditor.html", "free_website_audit"),
        ("free-follow-up.html", "free_follow_up_templates"),
    ):
        tags = read_tags(page)
        shares = [attrs for tag, attrs in tags
                  if tag == "button" and "data-share-resource" in attrs]
        if len(shares) != 1 or shares[0]["data-share-resource"] != campaign:
            raise SystemExit(f"{page}: missing or invalid free resource share button")
        scripts = [attrs.get("src") for tag, attrs in tags if tag == "script"]
        if scripts.count("assets/share-resource.js") != 1:
            raise SystemExit(f"{page}: missing shared privacy-friendly share handler")
    for occasion in OCCASIONS:
        landing = f"quickcards-{occasion}.html"
        content = (ROOT / landing).read_text(encoding="utf-8")
        if "The download is being prepared for sale" in content:
            raise SystemExit(f"{landing}: obsolete unlaunched-product copy")
        links = list(local_links(landing, "quickcards.html"))
        campaign_links = [link for link in links if link.query]
        expected = {
            "utm_source": ["free_card_ideas"],
            "utm_medium": ["website"],
            "utm_campaign": [SEASONAL_CAMPAIGNS.get(occasion, "quickcards_studio")],
        }
        expected_count = 2 if occasion in SEASONAL_CAMPAIGNS else 1
        if (len(campaign_links) != expected_count
                or any(parse_qs(link.query) != expected for link in campaign_links)):
            raise SystemExit(f"{landing}: product discovery link missing safe tags")
        if "message examples above stay free" not in content:
            raise SystemExit(f"{landing}: must preserve free message examples")
    for page in SHARE_IMAGE_PAGES:
        check_share_image(page)
    for occasion in SEASONAL_OCCASIONS:
        check_seasonal_landing(f"quickcards-{occasion}.html")
    if not (ROOT / "assets/share-resource.js").is_file():
        raise SystemExit("Missing privacy-friendly share script")
    check_checkout_page("website-fix-checklist.html", "website_playbook", config)
    print(f"Sales pages checked: 11 guarded checkouts (including 5 homepage and 2 starter guide placements), {len(landings)} search landings, sitemap, Payhip Follow, four opt-in CTAs, three share buttons, free card discovery, {len(ARTICLES)} product articles and {len(SHARE_IMAGE_PAGES)} share images.")


if __name__ == "__main__":
    main()
