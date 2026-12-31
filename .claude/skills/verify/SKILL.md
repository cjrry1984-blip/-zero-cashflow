---
name: verify
description: "Controleer een wijziging aan de IZZOPAC-website (-zero-cashflow) met dezelfde controles als GitHub (.github/workflows/ci.yml), bekijk de gewijzigde pagina's op telefoon- en computerbreedte en laat de winkel op pauze staan. Gebruik voor elke wijziging aan pagina's, scripts, data of tests; niet voor alleen README of docs."
user-invocable: true
---

# Verify — IZZOPAC-website

Dit is een statische website: losse `.html`-pagina's (zoals `product-nl.html`), geen `package.json`, geen build, geen winkelmandje. Betalen gaat via Payhip. De winkel staat met opzet op pauze (`_shop/mode` is `paused`).

**Bron:** `.github/workflows/ci.yml`. Volg die; dit bestand houdt bewust geen tweede lijst bij.

Werk vanaf de root van de repo, op een vastgelegde versie (na `git commit` op een tak `cjr…`).

## 1. De controles uit ci.yml

Voer elke `run:`-stap uit `ci.yml` uit, in dezelfde volgorde: eerst job `validate`, dan job `product-mobile`. Toon ze met:

```bash
grep -n 'run:' .github/workflows/ci.yml
```

De volgorde is: de datacontrole (`validate_data.py`), de tests, de winkelpauze in beide standen (eerst zoals vastgelegd, dan `--set open`), de pagina's (`check_sales_pages.py`, `check_chaos_button.py`, `node --test …`) en de browsertests (job `product-mobile`). Gebruik lokaal `python3` waar `python` staat.

De browsertests hebben Playwright nodig, zoals in `ci.yml`:

```bash
npm install --no-save --package-lock=false playwright@1.62.1   # geen package.json; node_modules/ staat in .gitignore
[ -x "${CHROMIUM_PATH:-}" ] || npx playwright install chromium  # of zet CHROMIUM_PATH naar een Chromium die er al is
```

`--with-deps` uit `ci.yml` vraagt beheerrechten en is lokaal niet nodig als Chromium al werkt.

## 2. Altijd terug naar pauze

In GitHub begint elke job op een schone kopie, lokaal niet. Zet daarom na job `validate` én na job `product-mobile` de winkel terug en kijk na:

```bash
python3 scripts/check_shop_pause.py --set paused
python3 scripts/check_shop_pause.py   # moet slagen
git status --porcelain                # moet leeg zijn: geen bestand gewijzigd
```

## 3. De gewijzigde pagina's bekijken

In de pauzestand, op telefoonbreedte (390 px) en op computerbreedte (1280 px). Niets kopen, geen formulier versturen, niet op een Payhip-knop klikken.

```bash
python3 -m http.server 8765 --bind 127.0.0.1 >/dev/null 2>&1 & SRV=$!; sleep 1
for f in $(git diff --name-only origin/main...HEAD -- '*.html'); do
  node -e 'const {chromium}=require("playwright");(async()=>{const f=process.argv[1];const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:["--no-sandbox"]});for(const w of [390,1280]){const p=await b.newPage({viewport:{width:w,height:850}});await p.goto("http://127.0.0.1:8765/"+f);const s="/tmp/verify-"+w+"-"+f.replace(/\W/g,"_")+".png";await p.screenshot({path:s,fullPage:true});console.log(w,f,"breedte",await p.evaluate(()=>document.documentElement.scrollWidth),s)}await b.close()})()' "$f"
done
kill $SRV
```

Open elk beeld. Goed is: de breedte is niet groter dan 390 of 1280 (niets steekt uit), tekst en knoppen zijn leesbaar, en waar de winkel dicht is staat de pauzezin. Geen gewijzigde pagina's: niets te bekijken, zeg dat.

## 4. Als een controle faalt

Niet samenvoegen. Zet de letterlijke fout op de Linear-kaart: de opdracht, de exit-code en de foutregels zoals ze verschenen, geen samenvatting. Herstel, leg vast en draai alles opnieuw.

## 5. Geslaagd is geen toestemming

Een geslaagde controle is geen toestemming om samen te voegen. Dat blijft een aparte stap, na onafhankelijk nazicht door iemand die de wijziging niet schreef. Na een push van een tak `cjr…` opent GitHub vanzelf een voorstel (`open-cody-pr.yml`); ook de controles daarop moeten groen zijn.

## Verslag

Eén regel per stap: de opdracht en de exit-code (0 is goed). Daarna: winkel terug op pauze (ja/nee), `git status` leeg (ja/nee), en per bekeken pagina de twee beelden met hun breedte.
