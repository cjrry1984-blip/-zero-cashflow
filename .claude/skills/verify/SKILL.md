---
name: verify
description: "Controleer elke wijziging aan IZZOPAC (-zero-cashflow) end-to-end: build de webshop, open de belangrijkste pagina's, test de checkout-flow en de productdisplay. Gebruik voor elke wijziging aan code, templates of configuratie, niet voor losse docs of README-aanpassingen."
user-invocable: true
---

# Verify — IZZOPAC webshop

Doel: voorkom dat een wijziging live gaat die de webshop breekt of verkoop blokkeert.

## 1. Build

```bash
# vanaf de root van -zero-cashflow
npm ci
npm run build
```

Als build faalt: geef de volledige foutmelding, stop hier, maak geen PR.

## 2. Lokaal draaien en kritieke paden openen

```bash
npm run dev &
DEV_PID=$!
sleep 5
```

Open in volgorde en controleer dat elk een 200 geeft en geen console-errors toont:

1. `/` — homepage: logo, hoofdmenu, minstens één productkaart
2. 2. `/shop` of `/producten` — alle digitale producten worden getoond met prijs
   3. 3. `/product/[eerste-slug]` — productdetail laadt, "In winkelmandje" werkt
      4. 4. `/cart` — mandje toont toegevoegd item met juiste prijs
         5. 5. `/checkout` — formulier laadt, PayPal-knop verschijnt
            6. 6. `/404-test-pagina` — nette 404 i.p.v. serverfout
              
               7. Gebruik `curl -sI` voor statuscodes, de ingebouwde browser of Chrome voor visuele check.
              
            7. ## 3. Edge cases
         6. Probeer bewust te breken:
      5. - Checkout met leeg mandje → moet redirecten of foutmelding tonen
         - - Twee keer dezelfde productvariant toevoegen → aantal verhoogt, geen duplicaat
           - - Product-URL met rare karakters (`/product/%20`, `/product/..`) → nette afhandeling
             - - Formulier met lege verplichte velden → validatie, geen 500
              
               - ## 4. Veiligheid en bundle
              
             - ```bash
             npm audit --omit=dev
             du -sh .next/static 2>/dev/null || du -sh dist/ 2>/dev/null
             ```

             - Flag high/critical vulnerabilities in dependencies die in productie draaien
             - Noteer bundle size; als die >10% groeit sinds vorige meting, onderzoek waarom

             ## 5. Opruimen

             ```bash
             kill $DEV_PID 2>/dev/null
             ```

             ## 6. Rapporteren

             Zeg exact wat u heeft gedraaid en wat elke stap teruggaf. Als iets niet werkte: geef de volledige fout, niet een samenvatting. Als alles slaagt: geef één regel per stap met ✅.

             Als deze verify faalt: géén merge naar main. Open een voorstel met de gevonden fouten voor de eigenaar.
             
