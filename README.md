# Minecraft Crafting Challenge

Denní a sdílené výzvy pro Minecraft Java Edition 1.21.4. Hráč má sedm neomezených surovin a skládá je do mřížky 3 × 3. Po potvrzení výsledku se každý typ předmětu započítá jednou. Objevy zůstávají v prohlížeči pod ID výzvy. Při prvním otevření výzvy se do localStorage uloží čas začátku. Časovač od něj měří uplynulou dobu včetně času stráveného mimo hru. Denní výzva vznikne při prvním načtení v daném dni UTC a zůstane uložená v Neo4j.

**Produkce** · [Hra na Vercelu](https://crafting-challenge.vercel.app) · [Stav HTTPS API na VPS](https://130.61.226.64/api/health)

**Semestrální práce** · [Dokumentace projektu (DOCX)](Minecraft_Crafting_Challenge_dokumentace.docx) · [Datová pipeline](data_transformation_scripts/README.md) · [Návod k importu CSV do Neo4j](data/reports/minecraft-1.21.4/import_guide.md)

| Stránka | Použití |
| --- | --- |
| `/` | Rovnou otevře Daily Challenge. Horní lišta umožňuje hrát denní výzvu, vytvořit vlastní nebo se připojit kódem. |
| `/daily` | Původní statická denní výzva. |
| `/create` | Jeden editor pro generování a individuální výměnu všech sedmi surovin. |
| `/join` | Otevření výzvy pomocí sdílecího kódu. |
| `/challenge/[code]` | Hraní uložené výzvy bez účtu. |

Při otevření editor automaticky vygeneruje sedm předmětů. Kliknutím na libovolný slot otevři vyhledávání náhrady. Předměty použité v ostatních slotech jsou ve výběru zakázané. **Reroll** vymění celou sedmici. Po ruční výměně editor s krátkou prodlevou aktualizuje počet unikátních výsledků. Sdílet lze i výzvu s nulovým počtem výsledků.

**Create & Share** atomicky uloží výzvu a nabídne **Copy Code**, **Copy Link** a **Play Challenge** na stejné stránce. Složení uložené výzvy je neměnné. Hráči používají stejnou herní komponentu jako u Daily Challenge. Jejich objevy a časovač mají v prohlížeči vlastní klíč podle ID výzvy.

## Spuštění lokálního frontendu

Z kořene repozitáře spusť následující příkazy. Použij Node.js 24 nebo novější.

```bash
curl -fsS https://130.61.226.64/api/health
cd frontend
cp .env.local.example .env.local
npm ci
npm run dev
```

Otevři [http://localhost:3000](http://localhost:3000). `NEXT_PUBLIC_API_BASE_URL` nastavuje adresu dostupnou z prohlížeče. Výchozí konfigurace povoluje CORS pro `localhost:3000` a `127.0.0.1:3000`. Pro jiný původ uprav na VPS `FRONTEND_ORIGINS` a znovu vytvoř kontejner backendu. Pro SSH tunel lze nastavit `NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:18353` a spustit `ssh -o ExitOnForwardFailure=yes -N -L 127.0.0.1:18353:127.0.0.1:18353 apps-server-admin`.

Surovinu přetáhni nebo vyber kliknutím a vkládej klikáním či klepáním na sloty. Při přetahování suroviny podrž Shift a přejeď myší přes sloty, které jí chceš vyplnit. Vybranou surovinu odebereš opakovaným klepnutím. Pro přesun vypni výběr suroviny a klepni na obsazený slot a pak na cílový slot. Dva obsazené sloty se vymění. Jednotlivý slot lze vyprázdnit také pomocí Shift + kliknutí, pravým kliknutím nebo klávesou Delete. Kliknutím na výsledek potvrdíš výrobu a vyprázdníš mřížku. První výroba přidá předmět mezi objevy, při další se zobrazí zpráva o předchozí výrobě. Volba **Automaticky vyrábět nové předměty** pod mřížkou je ve výchozím stavu vypnutá. Po zapnutí se nový výsledek rovnou přidá mezi objevy a mřížka se vyprázdní. Už objevený výsledek můžeš dál potvrdit ručně. Pod přehledem můžeš rozbalit nápovědu se siluetami předmětů, které ti ještě zbývá objevit.

## Architektura a API

```text
Prohlížeč s Next.js frontendem z Vercelu nebo localhostu
   → HTTPS na 130.61.226.64:443 → Caddy → HTTP na interní Docker adrese
   → Fastify (port 3000 v kontejneru)
   → Bolt v interní síti Compose → Neo4j Community (7687)
```

VPS projekt je v `~/minecraft-crafting-challenge`. Docker Compose spravuje backend a Neo4j Community 2026.10.2. Docker volume `minecraft-crafting-challenge_neo4j-data` uchovává databázi mezi restarty. Neo4j nemá publikované porty. Next.js, TypeScript a Tailwind CSS tvoří frontend obsluhovaný Vercel Hobby. Statické PNG ikony jsou v `frontend/public/icons`. Databázové přihlašovací údaje používá výhradně backend a Neo4j.

| Metoda a cesta | Výsledek |
| --- | --- |
| `GET /api/health` | Stav API a spojení s Neo4j. Při výpadku databáze vrací 503. |
| `GET /api/challenges/daily` | Vyhledá nebo vytvoří výzvu pro aktuální UTC den. Vrací `daily-YYYY-MM-DD`, datum, sedm položek seřazených podle `Item.id`, `totalResults` (také jako `maxDiscoverable`) a `hints` s ikonami unikátních výsledků. Odpověď má `Cache-Control: no-store`. |
| `GET /api/items/search?q=...` | Vrací `items` s ID, názvem a cestou k ikoně. Hledá podle názvu nebo ID bez ohledu na velikost písmen. Limit je 40 položek. |
| `POST /api/challenges/generate` | Vrací `items` a `totalResults`. Volitelné `exclude` obsahuje sedm ID předchozího návrhu pro reroll. Pouze čtení. |
| `POST /api/challenges/preview` | Přijímá `{ items: string[] }` a pro sedm existujících unikátních ID vrací `totalResults`. Pouze čtení. |
| `POST /api/challenges` | Přijímá stejná pole jako preview a vrací HTTP 201 s `id`, `type`, `shareCode` a `shareUrl`. |
| `GET /api/challenges/:code` | Vrací vlastní výzvu s typem, názvem, sedmi položkami seřazenými podle `Item.id`, `totalResults` a nápovědami. Chybějící nebo neplatný kód vrací 404. |
| `POST /api/crafting/check` | Přijímá `challengeId` a devět slotů `grid` v pořadí po řádcích. Vrací `valid`, `recipeId` a `result` s ID, názvem, počtem a cestou k ikoně. |

Prázdný slot je `null`. Chybná struktura žádosti vrací 400, neznámé ID výzvy 404. Syntakticky platné ID mimo nabídku výzvy nebo mřížka bez shody vrací `valid: false`.

## Graf a vyhodnocení receptů

```text
(Challenge)-[:OFFERS]->(Item)
(Recipe)-[:REQUIRES {quantity, positions}]->(Item)
(Recipe)-[:REQUIRES {quantity, positions}]->(IngredientGroup)
(Recipe)-[:PRODUCES {quantity}]->(Item)
(IngredientGroup)-[:ALLOWS]->(Item)
```

Uzel `Recipe` ukládá `id`, `shaped` a `minecraftVersion`. Hodnota `shaped = true` označuje recept s pevným tvarem, `false` recept bez pevného tvaru.

Uzel `IngredientGroup` ukládá `id` a `kind` (`tag` nebo `alternatives`). Jeho členy i jejich počet určuje sada vazeb `ALLOWS`.

Vazba `REQUIRES` má vždy `quantity`. U receptu s pevným tvarem nese také `positions`, seznam indexů v mřížce o třech sloupcích. Index je `3 × řádek + sloupec` od levého horního rohu nejmenšího obdélníku kolem obsazených políček. Pro čtyři prkna pracovního stolu tedy stačí jediná vazba s `quantity: 4` a `positions: [0, 1, 3, 4]`. U receptu bez pevného tvaru se pozice vynechávají.

Omezení unikátnosti `Challenge.id` backend ověří při startu pomocí `CREATE CONSTRAINT … IF NOT EXISTS`. Vlastní výzva dostane 16znakový URL-safe kód z 96 kryptograficky náhodných bitů. Při kolizi backend zkusí nový kód. Jedna transakce najde sedm existujících různých uzlů `Item`, vytvoří výzvu typu `custom` s časem vytvoření a uloží i ověří sedm vazeb `OFFERS` bez vlastností. Produkční Neo4j má navíc omezení unikátnosti `(type, date)`. Datumy denních výzev mají databázový typ `date` a vlastní výzvy se ukládají bez data.

Parametrizované Cypher dotazy v [graph.ts](backend/src/repositories/graph.ts) čtou nabídku přes `OFFERS`, ingredience přes `REQUIRES`, členy skupin přes `ALLOWS` a výstupy přes `PRODUCES`. Fastify sdílí tentýž zkompilovaný katalog pro hru, náhled a generátor. Při dalším požadavku po 60 sekundách se katalog obnoví z grafu. Při kontrole mřížky se nejdřív ověří příslušnost surovin k výzvě a počet obsazených slotů.

Backend sestaví vzor z pozic na vazbách a pro každé políčko načte povolené předměty. Ověří rozsah, jedinečnost pozic i shodu jejich počtu s množstvím. Shaped recepty porovnává nad ohraničujícím obdélníkem neprázdných slotů, v původní i horizontálně zrcadlené orientaci. Vnitřní prázdná políčka musí zůstat prázdná. U shapeless receptů musí každý požadavek obsadit vlastní slot, i když mají skupiny společné členy. Při více shodách je výběr stabilní podle ID receptu.

[Výpočet dostupných výsledků](backend/src/crafting/recipes.ts) sestavuje množinu dosažitelných ID výsledků. Každou nabídnutou ingredienci lze použít opakovaně. Každý recept musí mít vhodnou nabídnutou položku pro každý obsazený slot, včetně alternativ. Opakované výstupní ID se počítá jednou. Výsledky se mezi ingredience nepřidávají.

[Generátor](backend/src/services/generate.ts) náhodně vybírá recepty z grafu. Pro jednotlivé pozice zkouší už vybrané předměty nebo vylosuje povolenou alternativu s ikonou. Započítává pouze výběry, které pokryjí celý recept a vejdou se do sedmi různých surovin. Zbývající sloty doplní z dostupných ingrediencí receptů. Stejnou funkcí jako preview ověří výsledky celé kombinace. Přijme první návrh s alespoň `CHALLENGE_MIN_RESULTS` různými výsledky. Výchozí hodnota je 5. Generátor zkouší nejvýše 48 kandidátů s výpočetním rozpočtem 250 ms a při neúspěchu vrací 503.

## Automatické denní výzvy

Lazy initialization znamená, že první požadavek v novém UTC dni spustí vytvoření přímo ve Fastify. Dny bez návštěv mohou zůstat bez výzvy. Plánovač ani samostatný worker nejsou potřeba. Po restartu backend načte uložený záznam stejným postupem.

[`getOrCreateDailyChallenge`](backend/src/services/daily.ts) načte uzel `Challenge` s ID `daily-YYYY-MM-DD`. Když chybí, zavolá `generateChallengeItems` se stejným katalogem a limitem `CHALLENGE_MIN_RESULTS` jako editor. Generování probíhá před zapisovací transakcí. Společná transakce ověří sedm různých položek, vytvoří uzel s `type: 'daily'`, `date` a `createdAt` a potvrdí ho se sedmi vazbami `OFFERS`.

Současné požadavky v jedné instanci Fastify sdílejí probíhající operaci pro dané datum. Při závodu mezi instancemi jedinečný `Challenge.id` propustí jediný zápis. Druhá instance po kolizi načte výzvu vítěze a při krátké prodlevě to zkusí znovu. Každá dříve vygenerovaná denní výzva zůstává uložená.

Při selhání API vrátí 503 a další požadavek může generovat znovu. Logy obsahují datum, ID, výsledek operace, počet dosažitelných výsledků, dobu generování a chybu, pokud nastala. Interní CLI pouze čte. Bez argumentu kontroluje dnešní UTC datum a vrací nenulový stav při chybějící výzvě.

```bash
npm --prefix backend run build
npm --prefix backend run daily:check -- 2026-12-01
sudo -n docker compose exec -T backend npm run daily:check
```

API a požadavek z prohlížeče používají `no-store`. Otevřená hra kontroluje UTC datum z místního času i při návratu do záložky. Oznámení **New Daily Challenge available** umožní hráči přejít na novou sedmici stiskem **Load new challenge**. Objevy a čas jsou v prohlížeči vedené podle ID výzvy.

### Ukázky Cypher

Vyhledání denní výzvy pro parametr `$date` ve formátu `YYYY-MM-DD`.

```cypher
MATCH (c:Challenge {id: 'daily-' + $date, type: 'daily', date: date($date)})
RETURN c.id AS id, c.date AS date, c.createdAt AS createdAt;
```

Načtení nabídky denní výzvy seřazené podle ID předmětů.

```cypher
MATCH (:Challenge {id: 'daily-' + $date, type: 'daily'})-[:OFFERS]->(item:Item)
RETURN item.id AS id, item.name AS name
ORDER BY id;
```

Pro den, kdy výzva vznikla, očekávej `dailyCount = 1`.

```cypher
MATCH (c:Challenge {type: 'daily', date: date($date)})
RETURN count(c) AS dailyCount;
```


Vytvoření s připravenými parametry `$id` (nový bezpečný kód) a `$ids` (sedm různých ID předmětů). Použij v zapisovací transakci a potvrď ji až po vrácení `offerCount = 7`.

```cypher
UNWIND $ids AS itemId
MATCH (item:Item {id: itemId})
WITH collect(item) AS offers, count(DISTINCT item) AS distinctItems
WHERE size(offers) = 7 AND distinctItems = 7
CREATE (c:Challenge {id: $id, type: 'custom',
  title: 'Custom Crafting Challenge', createdAt: datetime()})
WITH c, offers
UNWIND offers AS item
CREATE (c)-[r:OFFERS]->(item)
RETURN c.id AS id, count(r) AS offerCount;
```

Načtení výzvy a její nabídky podle kódu `$id`.

```cypher
MATCH (c:Challenge {id: $id})-[:OFFERS]->(item:Item)
WITH c, item ORDER BY item.id
RETURN c.id AS id, c.type AS type, c.title AS title,
  collect(item { .id, .name, .iconPath }) AS items;
```

Předvýběr crafting receptů pro nabídku `$ids`. Při hraní pak backend ověří konkrétní mřížku podle pozic na vazbách `REQUIRES`.

```cypher
MATCH (recipe:Recipe)-[output:PRODUCES]->(result:Item)
MATCH (recipe)-[need:REQUIRES]->(ingredient)
OPTIONAL MATCH (ingredient:IngredientGroup)-[:ALLOWS]->(member:Item)
WITH recipe, output, result, need, ingredient, collect(member.id) AS alternatives
WITH recipe, result, output, collect({
  quantity: need.quantity,
  choices: CASE WHEN ingredient:Item THEN [ingredient.id] ELSE alternatives END
}) AS requirements
WHERE all(need IN requirements WHERE any(id IN need.choices WHERE id IN $ids))
RETURN recipe.id AS recipeId, result.id AS resultId, output.quantity AS outputCount, requirements
ORDER BY recipeId;
```

## HTTPS na VPS

HTTP server backendu má desetisekundovou lhůtu pro příjem hlaviček i celého požadavku. Vypršení kontroluje každou sekundu. Tělo požadavku má limit 4 096 bajtů. Lhůta se vztahuje na příjem dat backendem a běží od chvíle, kdy k němu požadavek dorazí.

Caddy na portu 443 obsluhuje pro IP `130.61.226.64` cestu `/api/*`. Automaticky získává a obnovuje krátkodobý IP certifikát Let's Encrypt přes HTTP-01 na portu 80. Nastavení `default_sni` umožňuje připojení klientům, kteří při spojení na IP vynechají název serveru.

Na VPS je soubor `deploy/https/docker-compose.override.yml` zkopírovaný vedle hlavního Compose souboru. Zpřístupňuje backend proxy přes bránu sítě `apps_proxy` na `172.21.0.1:18353`. Při změně adresy této brány aktualizuj override i upstream v `crafting.caddyfile`.

Z jedné klientské IP lze uložit **10 vlastních výzev za kalendářní den UTC**. Zařízení za stejnou veřejnou IP sdílejí kvótu. Započítá se jen úspěšné vytvoření přes `POST /api/challenges`. Neo4j aktualizuje počítadlo a uloží výzvu v jedné transakci. Klíč počítadla obsahuje datum a otisk IP pro daný den. Po vyčerpání denní kvóty vrací API HTTP `429` s kódem `DAILY_CHALLENGE_LIMIT` a hlavičkou `Retry-After` v sekundách do půlnoci UTC.

Před zpracováním požadavku platí také minutové limity na IP. Kontroly craftingu mají limit 180, vyhledávání 90, generování 20, preview 60, pokusy o uložení vlastní výzvy 10 a načítání vlastní výzvy 60. Daily a kontrola stavu mají základní limit 30 za minutu. Minutová počítadla jsou v paměti backendu a při překročení API vrací HTTP `429` s vlastním `Retry-After`. Compose override zapíná `BEHIND_CADDY`, aby Fastify použil klientskou IP předanou nejbližší proxy. Tuto volbu používej u backendu přístupného přes Caddy a interní porty.

Aktivní Caddyfile patří vydání Curiocastu. Pokud ho nové vydání nahradí, znovu aplikuj konfiguraci projektu. Skript zachová ostatní virtuální hosty, ověří výslednou konfiguraci a načte ji signálem SIGUSR1.

```bash
rsync -a deploy/https/ apps-server-admin:minecraft-crafting-challenge/deploy-https/
ssh apps-server-admin 'cd ~/minecraft-crafting-challenge && cp deploy-https/docker-compose.override.yml . && sudo -n docker compose up -d --wait --no-deps backend && sudo -n deploy-https/apply-proxy.sh'
curl -fsS https://130.61.226.64/api/health
```

## Produkční frontend na Vercelu

Projekt `joutees-projects/crafting-challenge` na Hobby používá framework Next.js a Root Directory `frontend`. `NEXT_PUBLIC_API_BASE_URL` v produkčním prostředí nastav na `https://130.61.226.64`. Vercel použije standardní `next build`. Odkazy směřují na stabilní produkční doménu `https://crafting-challenge.vercel.app`. [Nastavení buildu Vercelu](https://vercel.com/docs/builds/configure-a-build)

Git integrace projektu Vercel sleduje větev `main` repozitáře `Joutee/Crafting-challenge`. Aktuální produkce byla nasazena z tohoto pracovního stromu přes Vercel CLI. Pro další ruční nasazení spusť z kořene repozitáře následující příkazy. [Dokumentace Vercel CLI](https://vercel.com/docs/cli/deploy)

```bash
npx vercel login
npx vercel link --project crafting-challenge --scope joutees-projects
npx vercel deploy --prod --build-env NEXT_PUBLIC_API_BASE_URL=https://130.61.226.64
```

| Proměnná | Kde a k čemu |
| --- | --- |
| `NEXT_PUBLIC_API_BASE_URL` | Ve Vercelu nebo `frontend/.env.local`. Základní URL HTTPS API pro prohlížeč. |
| `PUBLIC_FRONTEND_URL` | V projektovém `.env` na VPS. Základní adresa sdílecích odkazů. Výchozí je `http://localhost:3000`. |
| `FRONTEND_ORIGINS` | V projektovém `.env` na VPS. Přesný seznam povolených originů oddělených čárkou. V produkci obsahuje doménu Vercelu a lokální originy pro vývoj. |
| `CHALLENGE_MIN_RESULTS` | V projektovém `.env` backendu. Nejmenší počet různých výsledků při generování. Výchozí hodnota je 5. |
| `NEO4J_PASSWORD` | V projektovém `.env` na VPS nebo v prostředí samostatně spuštěného backendu. |
| `NEO4J_URI`, `NEO4J_USER` | Interní připojení z backendu, v Compose `bolt://neo4j:7687` a `neo4j`. |
| `API_HOST_PORT`, `BEHIND_CADDY` | Publikovaný port backendu na loopbacku a důvěra v nejbližší reverzní proxy. Produkční Compose override nastavuje proxy režim. |

Aktualizuj backend před nasazením frontendu, který používá nové API. Při prvním přechodu na automatické Daily ověř případnou historickou testovací výzvu se stejným datem. V produkci byl po exportu a potvrzení odstraněn testovací seed `daily-seed-001` s datem 28. 11. 2026, aby první GET mohl založit výzvu pod novým ID. Ostatní výzvy a katalog zůstaly uložené. Při změně produkční domény aktualizuj `PUBLIC_FRONTEND_URL` i `FRONTEND_ORIGINS` a znovu vytvoř backendový kontejner.

## Obnova dat na VPS

Při prvním nasazení zkopíruj `docker-compose.yml`, `.env.example`, `backend/` se zdrojovými soubory, `scripts/` a kompatibilní dump do vyhrazeného projektového adresáře. V `.env` s právy `600` nastav `NEO4J_PASSWORD`. Pro Docker na tomto serveru se používá `sudo -n`.

Dodaný dump `neo4j-2026-11-28T09-54-32.dump` měl formát úložiště `block`. Byl převeden offline pomocí nástrojů Neo4j Desktop Enterprise 2026.10.2 do formátu `aligned`, který podporuje Community. Původní dump zůstal zachovaný. Převod v dočasném adresáři vytvoří offline kopii v novém formátu a odděleně exportuje původní schéma. Soubor [community-schema.cypher](scripts/restore-db/community-schema.cypher) vytváří podporovaná omezení unikátnosti místo tří Enterprise omezení `NODE KEY`. [Dokumentace Neo4j ke kopírování databáze](https://neo4j.com/docs/operations-manual/current/backup-restore/copy-database/)

```bash
mkdir -p /tmp/crafting-aligned
scripts/restore-db/convert-aligned.sh /cesta/k/enterprise/bin/neo4j-admin \
  neo4j-2026-11-28T09-54-32.dump /tmp/crafting-aligned
scp /tmp/crafting-aligned/neo4j.dump apps-server-admin:minecraft-crafting-challenge/neo4j-community.dump
```

Pro převod nastav `JAVA_HOME` na verzi Javy požadovanou použitými nástroji Neo4j. Na VPS pak proveď obnovu do prázdného projektového volume. Skript používá `neo4j-admin database load` bez přepsání cíle.

```bash
ssh apps-server-admin
cd ~/minecraft-crafting-challenge
sudo -n ./scripts/restore-db/restore.sh neo4j-community.dump
sudo -n ./scripts/validation/cypher.sh < scripts/restore-db/community-schema.cypher
sudo -n ./scripts/validation/cypher.sh < scripts/validation/graph.cypher
sudo -n docker compose up -d --build --wait
sudo -n docker compose exec -T backend npm run validate
```

Při obnově skript spustí `migrate:positions` nad obnovenou databází. Na uzlech `Recipe` převede původní `type` na boolean `shaped` a odstraní `type`, `category`, `recipeGroup` a `sourcePath`. U starších receptů porovná typ, vstupní vazby, množství a výstup s uloženým JSONem. V jedné transakci nastaví `positions` a odstraní `Recipe.sourceJson`. Také odstraní staré vlastnosti `sourceTag` a `memberCount` ze skupin, `componentsJson` z výstupních vazeb a `slot` z nabídek uložených výzev. Tato část migrace funguje i u dříve převedených receptů. Pokud narazí na nesoulad, transakce se vrátí zpět. Po převodu skript ověří celý katalog. Pokud obnova skončí chybou až po načtení dumpu, oprav příčinu a samostatně zopakuj příkazy pro migraci a validaci z oddílu o aktualizaci backendu.

Validace kontroluje 1 385 předmětů, 932 receptů (655 s pevným tvarem a 277 bez něj), 230 skupin a 4 781 vztahů katalogu. Z vazeb všech receptů sestaví katalog a zkontroluje rozložení i množství. Denní výzvy lze ověřit přes `daily:check` nebo pomocí Cypher dotazů výše.

Při čistě lokálním vývoji použij stejný Compose v kořeni repozitáře. Vytvoř `.env` z `.env.example` a nastav vlastní `NEO4J_PASSWORD`. Pro čistou databázi spusť `docker compose up -d --wait neo4j` a načti sedm CSV z repozitáře podle [návodu k importu](data/reports/minecraft-1.21.4/import_guide.md). Pokud už máš kompatibilní vývojový dump, můžeš jej obnovit do prázdného volume podle postupu výše. Po načtení dat spusť `docker compose up -d --build --wait backend` a nastav `NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:18353` ve frontendové konfiguraci.

## Ikony a testy

Ikony jsou statické 64 × 64 PNG v `frontend/public/icons/`. API mapuje například `minecraft:iron_ingot` na `/icons/minecraft_iron_ingot.png`. Použitý zdroj poskytuje [ZIP ikon](https://mc.nerothe.com/img/1.21.4/items.zip) a [manifest ID](https://mc.nerothe.com/json/ids_1.21.4.json). [Skript pro rozbalení](scripts/validation/export-icons.py) přijímá oba soubory a JSON seznam ID z grafu.

Z kořene repozitáře ověř API, logiku craftingu a oba režimy prohlížeče.

```bash
npm --prefix backend ci
npm --prefix backend test
export MVP_API_URL=http://127.0.0.1:18353
npm --prefix backend run test:integration
python3 scripts/validation/check-all-results.py
cd frontend
npm ci
npx playwright install chromium
NEXT_PUBLIC_API_BASE_URL="$MVP_API_URL" npm run test:e2e
npm run build
```

Integrační sada vytváří testovací výzvy. Pro lokální běh použij izolovanou vývojovou databázi s importovaným katalogem. Při opakování počítej s minutovým limitem pokusů a denní kvótou úspěšných zápisů. Restart backendu vynuluje pouze minutová počítadla. Při lokálním E2E nastav `NEXT_PUBLIC_API_BASE_URL` na stejné API a `PUBLIC_FRONTEND_URL` na URL lokálního frontendu.

Souběžná vytvoření, restart a obnovení kvóty o půlnoci ověříš nad izolovanou Neo4j s importovanými předměty. Nastav její `NEO4J_PASSWORD` v prostředí shellu a spusť:

```bash
QUOTA_TEST_NEO4J_URI=bolt://127.0.0.1:7687 npm --prefix backend run test:quota
```

Přímý integrační test zapisovací transakce, počtu nabízených předmětů a vlastností vazeb i chování při kolizi spusť s přístupem k vývojové Neo4j. `NEO4J_PASSWORD` nastav v prostředí shellu a `NEO4J_URI` nasměruj na svou testovací databázi nebo SSH tunel.

```bash
npm --prefix backend run test:graph
```

Testy přechodu UTC dne, závodu dvou instancí a opakování po selhání spouštěj nad čerstvou izolovanou databází s importovaným katalogem. Sada používá injektované časy 1.–3. prosince 2026, tato data proto nikdy netestuj proti produkčnímu grafu.

```bash
DAILY_TEST_NEO4J_URI=bolt://127.0.0.1:7687 npm --prefix backend run test:daily
```

Produkční E2E použije aktivní doménu a skutečné API. Test vytváří sdílené výzvy ve skutečné databázi.

```bash
PLAYWRIGHT_BASE_URL=https://crafting-challenge.vercel.app npm --prefix frontend run test:e2e -- --workers=1
```

Úplný seznam obrázků ověříš proti skutečným ID v grafu z kořene repozitáře.

```bash
ssh apps-server-admin 'cd ~/minecraft-crafting-challenge && sudo -n docker compose exec -T backend node dist/validate.js --item-ids' \
  | python3 scripts/validation/icons.py
```

## Aktualizace backendu a zálohování

Při migraci starší databáze nejprve připrav zálohu podle příkazu níže a nahraj aktuální zdroje backendu. V projektovém adresáři zastav původní API, proveď migraci a spusť novou verzi. Obnova z dumpu používá stejný migrační příkaz. Výzvy i počítadla zůstávají v původním volume.

```bash
sudo -n docker compose build backend
sudo -n docker compose stop backend
sudo -n docker compose run --rm --no-deps -T backend npm run migrate:positions
sudo -n docker compose run --rm --no-deps -T backend npm run validate
sudo -n docker compose up -d --wait --no-deps backend
```

Při dalších aktualizacích lokálně synchronizuj backendové zdroje a případné změny hlavního Compose souboru. Aktualizuj službu `backend` samostatně, aby Neo4j zůstala v provozu.

```bash
rsync -a --exclude=node_modules --exclude=dist --exclude='.env*' \
  backend/ apps-server-admin:minecraft-crafting-challenge/backend/
rsync -a docker-compose.yml apps-server-admin:minecraft-crafting-challenge/
ssh apps-server-admin 'cd ~/minecraft-crafting-challenge && sudo -n docker compose up -d --wait --build --no-deps backend'
curl -fsS https://130.61.226.64/api/health
```

Záloha Community Edition vyžaduje krátkou odstávku Neo4j. Skript zastaví Neo4j, vytvoří nový dump, ověří čitelnost archivu a databázi znovu spustí.

```bash
ssh apps-server-admin
cd ~/minecraft-crafting-challenge
sudo -n ./scripts/restore-db/backup.sh "$PWD/neo4j-backup-$(date +%F-%H%M).dump"
```

Dump uchovej mimo VPS. Obnovu zálohy dělej do prázdného volume vyhrazeného pro obnovu. Schéma, data výzvy a její nabídka jsou součástí dumpu. Heslo k instanci se konfiguruje samostatně přes `.env`. [Dokumentace Neo4j k offline zálohám v Dockeru](https://neo4j.com/docs/operations-manual/current/docker/dump-load/)
