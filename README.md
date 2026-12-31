# IZZOPAC SOLUTIONS — ZERO CASHFLOW platform

An independent AI/business tools directory with a free Website Auditor and a new consumer card product, QuickCards. The static website requires no paid API credentials for its core pages; the auditor relies on Google PageSpeed, which may rate-limit requests.

## Preview locally
Run a local static server from the project root (Python 3 required):
```bash
python -m http.server 8000
```
Open `http://localhost:8000`.

## Add a tool
Edit `data/tools.json`. Each entry needs `name`, `category`, `description`, `pricing`, and an HTTPS `url`. Optional `use_cases` can improve search matching.

Allowed pricing labels: `Free`, `Freemium`, `Paid`. Re-check provider pricing before publishing; it changes.

## Validate and create a draft
```bash
python scripts/validate_data.py
python scripts/generate_weekly.py
```
Generated drafts are not automatically published. Review every claim, link, and price.

## Free static hosting
1. Push the project to the repository's `main` branch.
2. In GitHub, open Settings → Pages.
3. Choose deploy from a branch, select `main` and `/ (root)`, then Save.
4. Wait for the Pages deployment and use the URL shown by GitHub.

## GitHub Actions
`.github/workflows/ci.yml` validates the tool data on pushes, pull requests, and manual runs. It uses no secrets and makes no external AI calls.

## Monetization readiness
The data can be extended with legitimate affiliate URLs later. Do not claim a partnership until accepted by the relevant program. Add clear disclosures before using affiliate links. Revenue is not guaranteed.

## Privacy and security
No payment credentials or purchaser details should enter this public repository. See privacy.html for current measurement disclosures and external provider notices. Review applicable e-commerce and privacy obligations before accepting buyers.
## Automation recipes
Recipes live in `data/recipes.json`. Each recipe includes a task, difficulty, setup time, tools, steps, a free-first route and a safety note. The manual versions are designed to be usable without API keys. The website supports search, category/difficulty filters, browser-local saved recipes and copying a checklist. Saved recipe IDs stay in the visitor's browser and are not sent to this site.

## Quality and safety
Run `python scripts/validate_data.py` to validate both the tool directory and recipe data. Review provider pricing, terms, links, privacy and all instructions before publishing changes. Do not claim that an integration is live unless it has actually been connected and tested.


## First digital product
`product.html` is the sales page for the Solo Service Business Follow-Up Kit. The paid download bundle is prepared separately and must be uploaded to a payment platform with protected delivery. The page now links to its Payhip product (Q6StN). A paid purchase and protected delivery for this product remain unverified.

## Izzopac Payhip sales automation

The storefront links to five Payhip products. Since 31 December 2026 the receiver covers all five through PRODUCT_KEYS, the Review & Referral Kit included; real sale delivery is unverified for every product. In addition, the previously deployed single-key receiver and private configuration still require a separately authorized update and verification. A deployed Worker/D1 backend provides sale/refund registration, protected follow-up drafts and private daily reports in Cloudflare D1. Public GitHub report publication has been removed. See [activation steps and verification limits](automation/README.md). The live database health check and scheduled report handler have been verified; real Payhip sale delivery and the first automatic timer execution remain unverified. No buyer data or secrets belong in this repository.

## Optional product updates

The [updates page](updates.html) links to the public IZZOPAC Payhip store, where the **Follow** button exposes a Payhip-hosted email field. On 30 November 2026, a disposable QA-only address was submitted once through the public Follow form and the UI replaced the Follow button with a green checkmark (accepted by the browser interface). The QA address and credentials are deliberately not stored in this repository. The test inbox had no message during checks, so automatic welcome mail is not confirmed. Verification inside Payhip's Followers dashboard, newsletter sending/delivery and self-service unsubscribe remain **open**. Payhip followers are not automatically added to another marketing list. The IZZOPAC static website does not collect subscriber emails or claim an automated newsletter is active. Payhip documents that Followers stay under its dashboard Followers tab until the operator separately exports or integrates them. Do not send a mailing to existing customers to perform a QA test. A dedicated sender-side test requires access to the Payhip marketing account or a connected mailing provider and a verified opt-out mechanism; ensure test followers can be removed afterward. Official reference: https://help.payhip.com/article/213-followers-and-subscribers .

## Storefront checkout status

The [QuickCards](quickcards.html), [Website Auditor](website-auditor.html) and [Chaos Button](chaos-button.html) pages have active Payhip purchase routes for the products listed below. QuickCards also has eight free message pages. Paid ZIP files and private upload assets are stored outside this repository.

| Product | Storefront price (VAT included where applicable) | Download |
| --- | --- | --- |
| QuickCards | €1.99 | Offline card designer, 24 printable cards (12 A4 pages) and 40 example messages |
| Website Fix Playbook | €9 | Nine-page DIY website workbook |
| Chaos Button Premium | €3.49 | Offline party game with 252 questions across six modes |
| AI Review & Referral Kit | €12.99 | English ZIP with 30 messages, 12 optional prompts and an Excel tracker for 200 deliveries |

The [homepage shop](index.html#review-referral-kit) links to [AI Review & Referral Kit](https://payhip.com/b/XSCjA) for communication after delivery. The public listing and Belgian total of €15.72 including VAT were checked on 23 December 2026. Since 27 December 2026, Payhip prices include VAT where applicable, so that earlier Belgian total no longer applies. The test order did not complete. Payment and delivery remain unverified.

[Checkout configuration](data/checkout-links.json) records successful 100% coupon orders on 13 November 2026 for QuickCards, Website Fix Playbook and Chaos Button Premium, including delivery email and download integrity checks. The configuration records paid-payment testing as outstanding.

On these product pages, [the checkout script](assets/activate-checkout.js) reveals each initially hidden button only after it loads a verified entry with a valid HTTPS Payhip product URL. Pending products use an empty URL. A missing, invalid or unavailable configuration keeps the button hidden and shows an availability notice.

### Shop pause

Use one command from the repository root in a clean working copy.
The mode is recorded in `_shop/mode`. Always change it through the command
so the static pages and mode stay together.

```bash
python scripts/check_shop_pause.py --set paused
python scripts/check_shop_pause.py
python -m unittest discover -s tests -p test_check_shop_pause.py -v
node scripts/test_shop_pause_browser.cjs
```

- **Paused.** No direct product links are shipped in HTML. Visitors see a notice and, where available, a free alternative. Without JavaScript, the game has a short playable round, the audit offers manual checks, and the calculator gives a worked example. Store, support and existing order routes remain available. Purchase wording beside the links (prices in buttons, checkout and payment steps) is switched too, so no page invites a purchase while sales are paused; the footer Shop link of the ROI calculator is hidden, and the updates page still links to the Payhip store.
- **Purchase wording.** Each sentence and its paused version are a pair in `COPY` in the script, applied with the shop links. Opening the shop restores the original wording word for word. To change one, work in an open copy and edit the pair; each text must occur once on its page in its own mode. The unit test lists the original sentences separately and fails if one is still shown during the pause. Two site scripts that write purchase wording into pages, `assets/related-tools.js` and `assets/engagement-steps.js`, are switched the same way through `ASSET_COPY`.
- **Open.** Run `python scripts/check_shop_pause.py --set open` only when sales should resume. It restores the original snippets in `_shop/checkout.json`, including campaign tags, hidden states and checkout validation. Re-run the checks above without the first command.
- **Delivery.** Review and commit the mode and generated pages together. The command does not deploy or change Payhip. Neither cached pages nor direct Payhip URLs are controlled by this switch. Keep unavailable products hidden on the provider side.
- **Changes to product links.** Work in an open copy, keep each original anchor and associated pending message in the catalog in page order, and update the alternative and browser expectations. Unregistered links or mixed modes fail validation before writing. Run both modes and return to the intended mode before committing.
- **Tests.** The Playwright check stages both states in separate temporary folders. It requires Python 3, Node, Playwright and Chromium. Set `PYTHON` or `CHROMIUM_PATH` if needed. CI runs the existing checkout regressions on an open copy in its disposable runner.

### Seasonal QuickCards campaign labels

| Entry page | Default `utm_campaign` |
| --- | --- |
| `quickcards-christmas.html` | `quickcards_christmas` |
| `quickcards-new-year.html` | `quickcards_new_year` |

Both defaults use `utm_source=free_card_ideas` and `utm_medium=website`. A complete, valid incoming campaign takes precedence, including an incoming `quickcards_studio` label. The three required labels must each occur once and contain 1–80 letters, digits, underscores or hyphens; optional `utm_content` is validated separately. Incomplete, invalid or duplicated required labels fall back to the entry page's defaults as a group.

The seasonal header, product CTA, Christmas/New Year navigation, recommendations and after-copy link keep this attribution through the QuickCards product page and its guarded checkout. Seasonal return links on the product page also retain valid incoming labels. The campaign identifies the original entry, so Christmas → New Year keeps the Christmas campaign. Labels travel in URLs only; there are no added cookies, storage or tracking requests. Other free card pages retain their existing defaults.

For a new or changed route, confirm the protected ZIP, seller disclosures and VAT settings before release. Record coupon delivery and paid-payment verification separately. See Payhip's guides on [digital products](https://help.payhip.com/article/59-adding-a-digital-product) and [digital EU VAT](https://help.payhip.com/article/127-digital-eu-vat), and the Belgian guidance on [distance-selling information](https://economie.fgov.be/nl/themas/verkoop/vormen-van-verkoop/verkoop-op-afstand/verkoop-op-afstand-informatie).

Run the existing checkout checks in a disposable copy as in [the storefront CI workflow](.github/workflows/ci.yml).

```bash
python scripts/check_shop_pause.py --set open
python scripts/validate_data.py
python scripts/check_sales_pages.py
python scripts/check_chaos_button.py
node scripts/test_checkout_route.mjs
node --test scripts/test_seasonal_campaign.mjs
python scripts/generate_weekly.py
```
