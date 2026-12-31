#!/usr/bin/env python3
"""Check, or write, the Content-Security-Policy and referrer tags of every page (CJR-90).

GitHub Pages cannot send its own headers, so each page carries its policy as a
<meta http-equiv> tag, before any script, style or stylesheet. Scripts written in a
page are allowed only by their SHA-256 hash, never with 'unsafe-inline'.

    python scripts/check_csp.py           check every page; exits with an error on any problem
    python scripts/check_csp.py --write   add or refresh the tags after a page or script changed

No network or JavaScript required.
"""
import argparse
import base64
import hashlib
import posixpath
import re
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
GOATCOUNTER = "https://izzopac-solutions.goatcounter.com"
# Every page gets this base. Styles keep 'unsafe-inline': the pages and the shop pause use style attributes.
BASE = (
    ("default-src", ("'self'",)),
    ("script-src", ("'self'",)),
    ("style-src", ("'self'", "'unsafe-inline'", "https://fonts.googleapis.com")),
    ("font-src", ("'self'", "https://fonts.gstatic.com")),
    ("img-src", ("'self'",)),
    ("connect-src", ("'self'",)),
    ("object-src", ("'none'",)),
    ("base-uri", ("'self'",)),
    ("form-action", ("'self'",)),
)
# Outside addresses a page may use because it loads one of these scripts. Optional statistics
# load only after the visitor says yes; the vendor script sends by beacon or, without it, by image.
# assets/audit-measurement.js sends its count with fetch, so every page that loads it needs the
# counter in connect-src; the check names the page and the address when one is missing.
SCRIPT_NEEDS = {
    "tools/measurement.js": {"script-src": ("https://gc.zgo.at",), "img-src": (GOATCOUNTER,), "connect-src": (GOATCOUNTER,)},
    "assets/audit-measurement.js": {"connect-src": (GOATCOUNTER,)},
}
# Outside addresses used by the script written in the page itself.
PAGE_NEEDS = {"website-auditor.html": {"connect-src": ("https://www.googleapis.com",)}}
REFERRER = "strict-origin-when-cross-origin"
NO_REFERRER = {"quickcards-christmas.html", "quickcards-new-year.html"}  # shared card links keep no-referrer
EXECUTABLE = {"", "text/javascript", "application/javascript", "module", "text/ecmascript"}
CSP_TAG = re.compile(r'<meta http-equiv="Content-Security-Policy" content="[^"]*">')
REFERRER_TAG = '<meta name="referrer" content="{}">'
CHARSET = re.compile(r'<meta charset="?utf-8"?\s*/?>', re.I)


def require(condition, message):
    if not condition:
        raise ValueError(message)


def digest(code):
    # Browsers hash the script text after turning CRLF and CR into LF.
    code = code.replace("\r\n", "\n").replace("\r", "\n")
    return "'sha256-" + base64.b64encode(hashlib.sha256(code.encode("utf-8")).digest()).decode() + "'"


class Scan(HTMLParser):
    """Records inline scripts, script sources, policy and referrer tags, and what comes first."""

    def __init__(self, source):
        super().__init__(convert_charrefs=False)
        self.inline, self.sources, self.policies, self.referrers, self.problems = [], [], [], [], []
        self.loaded_before_policy, self._code, self._head = False, None, False
        self.feed(source)
        self.close()

    def handle_starttag(self, tag, attrs):
        values = dict(attrs)
        if tag == "head":
            self._head = True
        for key, value in attrs:
            if key.startswith("on"):
                self.problems.append(f"inline event handler {key} on <{tag}>")
            if key in ("href", "src", "action", "formaction") and (value or "").strip().lower().startswith("javascript:"):
                self.problems.append(f"javascript: address on <{tag}>")
        if tag == "meta" and (values.get("http-equiv") or "").lower() == "content-security-policy":
            if not self._head:
                self.problems.append("policy tag outside <head>")
            self.policies.append(values.get("content") or "")
        if tag == "meta" and (values.get("name") or "").lower() == "referrer":
            self.referrers.append(values.get("content") or "")
        if tag in ("script", "style", "link", "base") and not self.policies:
            self.loaded_before_policy = True
        if tag == "script":
            if values.get("src"):
                self.sources.append(values["src"])
            elif (values.get("type") or "").strip().lower() in EXECUTABLE:
                self._code = []

    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)

    def handle_endtag(self, tag):
        if tag == "head":
            self._head = False
        if tag == "script" and self._code is not None:
            self.inline.append("".join(self._code))
            self._code = None

    def handle_data(self, data):
        if self._code is not None:
            self._code.append(data)


def loaded_needs(page, scan):
    """(script, outside addresses it needs) for every site script this page loads that needs any."""
    found = []
    for src in scan.sources:
        require(not re.match(r"^([a-z][a-z0-9+.-]*:|//)", src, re.I), f"{page}: script from outside the site: {src}")
        local = posixpath.normpath(posixpath.join(posixpath.dirname(page), src.split("?")[0].split("#")[0]))
        if local in SCRIPT_NEEDS:
            found.append((local, SCRIPT_NEEDS[local]))
    return found


def policy(page, scan):
    """The exact policy this page must carry."""
    extra = {}
    for _, needs in loaded_needs(page, scan):
        for directive, values in needs.items():
            extra.setdefault(directive, []).extend(values)
    for directive, values in PAGE_NEEDS.get(page, {}).items():
        extra.setdefault(directive, []).extend(values)
    hashes = list(dict.fromkeys(digest(code) for code in scan.inline))
    parts = []
    for directive, values in BASE:
        values = list(values) + (hashes if directive == "script-src" else []) + extra.get(directive, [])
        parts.append(directive + " " + " ".join(dict.fromkeys(values)))
    return "; ".join(parts)


def referrer(page):
    return "no-referrer" if page in NO_REFERRER else REFERRER


def pages(root):
    for path in sorted(root.rglob("*")):
        name = path.relative_to(root)
        if path.suffix.lower() in (".html", ".htm") and not {".git", "node_modules"}.intersection(name.parts):
            yield name.as_posix()


def validate(page, text):
    scan = Scan(text)
    if scan.problems:
        raise ValueError(f"{page}: {scan.problems[0]} (blocked by the policy; use addEventListener)")
    require(len(scan.policies) == 1, f"{page}: needs exactly one Content-Security-Policy tag")
    require(not scan.loaded_before_policy, f"{page}: the policy tag must come before every script, style and link")
    script_src = next((p for p in scan.policies[0].split(";") if p.strip().startswith("script-src")), "")
    require("'unsafe-inline'" not in script_src and "'unsafe-eval'" not in script_src,
            f"{page}: scripts may not use 'unsafe-inline' or 'unsafe-eval'")
    directives = {}
    for part in scan.policies[0].split(";"):
        words = part.split()
        if words:
            directives[words[0]] = words[1:]
    for script, needs in loaded_needs(page, scan):
        for directive, values in needs.items():
            for value in values:
                require(value in directives.get(directive, []),
                        f"{page}: loads {script} but {directive} does not allow {value}")
    require(scan.policies[0] == policy(page, scan),
            f"{page}: policy or script hash out of date; run python scripts/check_csp.py --write")
    require(scan.referrers == [referrer(page)], f"{page}: needs one referrer tag with {referrer(page)}")
    return scan


def write(page, text):
    scan = Scan(text)
    if scan.problems:
        raise ValueError(f"{page}: {scan.problems[0]}")
    tag = f'<meta http-equiv="Content-Security-Policy" content="{policy(page, scan)}">'
    found = CSP_TAG.findall(text)
    require(len(found) <= 1, f"{page}: more than one policy tag")
    if found:
        text = text.replace(found[0], tag, 1)
    else:
        charset = CHARSET.search(text)
        require(charset, f"{page}: no <meta charset=\"utf-8\"> to place the policy after")
        add = tag if scan.referrers else tag + REFERRER_TAG.format(referrer(page))
        text = text[:charset.end()] + add + text[charset.end():]
    if not Scan(text).referrers:
        text = text.replace(tag, tag + REFERRER_TAG.format(referrer(page)), 1)
    return text


def check(root, rewrite=False):
    names = list(pages(root))
    require(names, "No pages found")
    hashed = 0
    for page in names:
        file = root / page
        text = file.read_text(encoding="utf-8")
        if rewrite:
            new = write(page, text)
            if new != text:
                file.write_text(new, encoding="utf-8")
                text = new
        hashed += bool(validate(page, text).inline)
    print(f"Content-Security-Policy: {len(names)} pages, {hashed} with hashed inline scripts, no 'unsafe-inline' for scripts")
    return len(names), hashed


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("root", nargs="?", type=Path, default=ROOT)
    parser.add_argument("--write", action="store_true", help="add or refresh the tags")
    args = parser.parse_args()
    try:
        check(args.root.resolve(), args.write)
    except (OSError, ValueError) as error:
        parser.error(str(error))
