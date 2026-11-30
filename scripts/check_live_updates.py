#!/usr/bin/env python3
"""Read-only smoke check for public IZZOPAC updates and the Payhip store.

No subscriber data, logins, form submissions or purchases.
"""
import sys
from html.parser import HTMLParser
from urllib.error import HTTPError
from urllib.parse import urlsplit
from urllib.request import Request, urlopen

BASE = "https://cjrry1984-blip.github.io/-zero-cashflow/"
PAYHIP = "https://payhip.com/Izzopac"
TIMEOUT_SECONDS = 18


class Anchors(HTMLParser):
    def __init__(self):
        super().__init__()
        self.hrefs = []

    def handle_starttag(self, tag, attrs):
        if tag == "a":
            self.hrefs.append(dict(attrs).get("href", ""))


def get_html(url):
    request = Request(url, headers={
        "User-Agent": "Mozilla/5.0 (compatible; IZZOPAC-PublicSmoke/1.0)",
        "Accept": "text/html",
    })
    with urlopen(request, timeout=TIMEOUT_SECONDS) as response:
        final = response.geturl()
        if response.status != 200:
            raise AssertionError(f"unexpected HTTP {response.status}: {url}")
        expected = urlsplit(url)
        actual = urlsplit(final)
        if actual.scheme != "https" or actual.hostname != expected.hostname:
            raise AssertionError(f"unexpected redirect host: {final}")
        return response.read(2_000_000).decode("utf-8", errors="replace")


def links(html):
    parser = Anchors()
    parser.feed(html)
    parser.close()
    return parser.hrefs


def check():
    updates = get_html(BASE + "updates.html")
    hrefs = links(updates)
    assert PAYHIP in hrefs, "Payhip Follow link missing"
    assert "Follow IZZOPAC on Payhip" in updates, "Follow CTA missing"
    assert "contact IZZOPAC support" in updates, "removal contact missing"
    assert not any(link.startswith("mailto:") and "opt-in" in link.lower()
                   for link in hrefs), "old signup request link returned"
    print("PASS updates page, public Follow link and contact")

    privacy = get_html(BASE + "privacy.html")
    assert "Payhip Followers" in privacy, "privacy Followers disclosure missing"
    assert "izzopac-sales@inkboxmail.com" in privacy, "privacy contact missing"
    print("PASS privacy disclosure and removal contact")

    home = get_html(BASE)
    assert any(urlsplit(link).path == "updates.html" for link in links(home)), (
        "homepage no longer links to updates"
    )
    print("PASS homepage updates link")

    try:
        store = get_html(PAYHIP)
    except HTTPError as exc:
        if exc.code not in (403, 429):
            raise
        print(f"INCONCLUSIVE Payhip rejects automated requests (HTTP {exc.code}); "
              "check storefront with a browser, not this probe")
    else:
        assert "IZZOPAC" in store.upper(), "Payhip shop body unexpected"
        print("PASS Payhip public store availability")
    print("NOTE: Does not test form submission, email sending or unsubscribe.")


if __name__ == "__main__":
    try:
        check()
    except Exception as exc:
        print(f"FAIL: {type(exc).__name__}: {exc}", file=sys.stderr)
        sys.exit(1)
