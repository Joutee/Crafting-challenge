# Minecraft crafting — kontext projektu

## Záměr a rozsah první verze

Semestrální projekt webové aplikace nad grafovou databází Neo4j.
Tématem jsou Minecraft recepty a jejich výroba v crafting tabulce.

- Aplikace má jednu hlavní stránku připomínající Minecraft crafting table UI.
- Hráč skládá sedm neomezených surovin denní výzvy do crafting mřížky 3 × 3.
- Vyhodnocení receptu zohledňuje předměty, jejich množství a požadované rozmístění.
- Platný recept zobrazí výsledný předmět a počet kusů ve výstupním políčku.
- Vizuální reference dodaná uživatelem obsahuje crafting mřížku, šipku,
  výstupní políčko, inventář a hotbar.
- Další funkce jsou mimo současný rozsah, dokud je uživatel nezadá.
  Nepřidávej automaticky účty, multiplayer, další herní mechaniky ani další stránky.

## Schválené technologie

- **Frontend:** Next.js, React, TypeScript a Tailwind CSS. Frontend se spouští lokálně.
- **Vzhled:** vlastní CSS pro Minecraft UI; preferuj běžné HTML komponenty
  a CSS Grid pro políčka. Herní engine není pro současný rozsah potřeba.
- **Databáze:** Neo4j. Recepty a jejich vztahy mají využívat grafovou databázi;
  nenahrazuj ji jinou databází ani trvalým seznamem receptů pouze ve frontendu.
- **Backend:** Node.js, TypeScript, Fastify a neo4j-driver.
- **Provoz:** backend a Neo4j Community běží na VPS v samostatném Docker
  Compose projektu. Lokální frontend používá veřejné HTTPS API na IP adrese VPS. Pro vývoj lze využít také SSH tunel.

## Aktuální obsah repozitáře

- `items/` — PNG obrázky předmětů, například `minecraft_oak_planks.png`.
- `mcmeta-1.21.4-data-json/` — Minecraft data pro verzi **1.21.4**,
  potvrzenou souborem `version.json`.
- `mcmeta-1.21.4-data-json/data/minecraft/recipe/` — JSON definice receptů.
  Obsahují například `minecraft:crafting_shaped` a `minecraft:crafting_shapeless`.
- Zdrojové recepty mohou odkazovat na konkrétní ID předmětu i na tag,
  například `#minecraft:planks`. Při práci s importem ověř skutečný formát
  a navazující tagy v dodaných datech.
- `frontend/` — Next.js obrazovka statické denní výzvy, herní stav a ikony.
- `backend/` — Fastify API, dotazy do Neo4j a ověřování receptů.
- `scripts/` — konverze a obnova dumpu, záloha, seed a validace.
- `docker-compose.yml` — backend a Neo4j s persistentním volume a interní sítí.
- `data_transformation_scripts/` — implementovaná Python pipeline pro stažení,
  transformaci a validaci vanilla dat Java Edition 1.21.4; závislosti a popis
  jsou v jejím `README.md`. Po aktivaci Python prostředí a instalaci
  `requirements.txt` se spouští `python data_transformation_scripts/run_pipeline.py`.
- `data/raw/minecraft-1.21.4/` — pět původních stažených zdrojů, manifest
  s SHA-256 a rozbalená data; kořenové původní podklady se nemění.
- `data/processed/minecraft-1.21.4/` — sedm CSV a ikony všech 1385 předmětů.
  Graf obsahuje 932 shaped/shapeless receptů, 173 item tagů a 57 skupin
  explicitních alternativ. Patterny a komponenty zůstávají v JSON sloupcích.
- `data/reports/minecraft-1.21.4/` — validace, 438 vynechaných receptů a návod
  k ručnímu importu. Nasazená databáze vychází z dodaného dumpu.

Existující obrázky a herní data používej jako podklady. Neměň hromadně jejich
obsah ani strukturu bez konkrétní potřeby. Po zavedení implementace udržuj
popis aktuálního stavu v tomto dokumentu pravdivý.

## Hranice implementace

- Frontend řeší vykreslování, stav crafting mřížky a objevy uložené v prohlížeči podle ID výzvy.
- Frontend komunikuje s backendem přes API; přístup k Neo4j patří do backendu.
  Přihlašovací údaje databáze nesmí být součástí frontendového balíčku.
- Backend zodpovídá za vyhodnocení receptů podle dat v Neo4j.
- Náhled výsledku se ověřuje přes API a potvrzení objevu probíhá kliknutím. Suroviny se nespotřebovávají.
- Rozlišuj počet kusů ve stacku od množství požadovaného pro jednu výrobu.
- Grafový model musí umět zachovat informace o pozicích surovin;
  samotný seznam vstupních předmětů nestačí pro recepty s daným rozložením.
- Recepty mají stabilní Minecraft ID; způsob převodu ID na název obrázku
  řeš jednotně.

## Další fáze

- Graf používá `Challenge` s vazbami `OFFERS` na uzly `Item`. API pro MVP
  načítá statickou výzvu `daily-seed-001`.
- Automatické denní výzvy, vlastní sdílené výzvy a hosting frontendu jsou
  samostatné budoucí fáze.

## Pravidla další práce

- Komunikuj s uživatelem česky; v kódu používej srozumitelné anglické názvy.
- Zachovej rozpoznatelný Minecraft vzhled podle reference: pixelové textury,
  hranaté sloty, plastické okraje a čitelné počty předmětů.
- Preferuj malé komponenty a oddělení UI od logiky receptů a API komunikace.
- Přidávej závislosti podle skutečné potřeby; jedna stránka zatím nevyžaduje router.
- Nevkládej do repozitáře hesla ani skutečné `.env` soubory.
  Při zavádění konfigurace přidej příklad bez tajných hodnot.
- Respektuj existující necommitnuté změny uživatele a nevracej je zpět.
- Ověřuj změny přiměřeně jejich dopadu. U logiky receptů ověř také neplatné
  kombinace, rozmístění a množství; u dokumentace stačí kontrola obsahu a diffu.
- Příkazy pro vývoj, testy a provoz udržuj v `README.md`.
