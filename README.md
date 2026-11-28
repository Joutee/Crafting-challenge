# Minecraft Crafting Challenge

Denní výzva pro Minecraft Java Edition 1.21.4. Hráč má sedm neomezených surovin a skládá je do mřížky 3 × 3. Po potvrzení výsledku se každý typ předmětu započítá jednou. Objevy zůstávají v prohlížeči pod ID výzvy. Při prvním otevření výzvy se do localStorage uloží čas začátku. Časovač od něj měří uplynulou dobu včetně času stráveného mimo hru. Aktivní výzva `daily-seed-001` se zobrazí každý den bez ohledu na datum.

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
Prohlížeč s lokálním Next.js frontendem
   → HTTPS na 130.61.226.64:443 → Caddy → HTTP na interní Docker adrese
   → Fastify (port 3000 v kontejneru)
   → Bolt v interní síti Compose → Neo4j Community (7687)
```

VPS projekt je v `~/minecraft-crafting-challenge`. Docker Compose spravuje backend a Neo4j Community 2026.10.2. Docker volume `minecraft-crafting-challenge_neo4j-data` uchovává databázi mezi restarty. Neo4j nemá publikované porty. Next.js, TypeScript a Tailwind CSS slouží k lokálnímu vývoji frontendu. Next.js nemá databázové přihlašovací údaje.

| Metoda a cesta | Výsledek |
| --- | --- |
| `GET /api/health` | Stav API a spojení s Neo4j. Při výpadku databáze vrací 503. |
| `GET /api/challenges/daily` | ID, název, datum, sedm položek podle pořadí slotů a `totalResults`. Pole `hints` obsahuje ID a cesty k ikonám dosažitelných výsledků. |
| `POST /api/crafting/check` | Přijímá `challengeId` a devět slotů `grid` v pořadí po řádcích. Vrací `valid`, `recipeId` a `result` s ID, názvem, počtem a cestou k ikoně. |

Prázdný slot je `null`. Chybná struktura žádosti vrací 400, neznámé ID výzvy 404. Syntakticky platné ID mimo nabídku výzvy nebo mřížka bez shody vrací `valid: false`.

## Graf a vyhodnocení receptů

```text
(Challenge)-[:OFFERS {slot}]->(Item)
(Recipe)-[:REQUIRES {quantity}]->(Item)
(Recipe)-[:REQUIRES {quantity}]->(IngredientGroup)
(Recipe)-[:PRODUCES {quantity, componentsJson}]->(Item)
(IngredientGroup)-[:ALLOWS]->(Item)
```

Jedinečné `Challenge.id` identifikuje výzvu. Složená unikátnost `(type, date)` dovoluje jednu denní výzvu pro každý kalendářní den. Seed [daily.cypher](scripts/seed/daily.cypher) v jedné datové transakci kontroluje sedm existujících položek, uloží výzvu a ověří jejích sedm odlišných vazeb.

Parametrizované Cypher dotazy v [graph.ts](backend/src/repositories/graph.ts) čtou nabídku přes `OFFERS` a kandidáty přes `REQUIRES`, členy skupin přes `ALLOWS` a výstupy přes `PRODUCES`. Kandidáti musí mít dostupnou položku pro každý požadavek. Při kontrole mřížky se kandidáti filtrují také podle počtu zaplněných slotů.

Backend spáruje položky, tagy a explicitní alternativy z `Recipe.sourceJson` s požadavky v grafu a ověří množství. Shaped recepty porovnává nad ohraničujícím obdélníkem neprázdných slotů, v původní i horizontálně zrcadlené orientaci. Vnitřní prázdná políčka musí zůstat prázdná. U shapeless receptů musí každý požadavek obsadit vlastní slot, i když mají skupiny společné členy. Při více shodách je výběr stabilní podle ID receptu.

[reachableResults](backend/src/services/challenge.ts) sestavuje množinu dosažitelných ID výsledků z grafu. Každou použitelnou ingredienci lze použít opakovaně. Více receptů se stejným výsledným ID se proto započítá jen jednou.

## HTTPS na VPS

Caddy na portu 443 obsluhuje pro IP `130.61.226.64` cestu `/api/*`. Automaticky získává a obnovuje krátkodobý IP certifikát Let's Encrypt přes HTTP-01 na portu 80. Nastavení `default_sni` umožňuje připojení klientům, kteří při spojení na IP vynechají název serveru.

Na VPS je soubor `deploy/https/docker-compose.override.yml` zkopírovaný vedle hlavního Compose souboru. Zpřístupňuje backend proxy přes bránu sítě `apps_proxy` na `172.21.0.1:18353`. Při změně adresy této brány aktualizuj override i upstream v `crafting.caddyfile`.

Aktivní Caddyfile patří vydání Curiocastu. Pokud ho nové vydání nahradí, znovu aplikuj konfiguraci projektu. Skript zachová ostatní virtuální hosty, ověří výslednou konfiguraci a načte ji signálem SIGUSR1.

```bash
rsync -a deploy/https/ apps-server-admin:minecraft-crafting-challenge/deploy-https/
ssh apps-server-admin 'cd ~/minecraft-crafting-challenge && cp deploy-https/docker-compose.override.yml . && sudo -n docker compose up -d --wait --no-deps backend && sudo -n deploy-https/apply-proxy.sh'
curl -fsS https://130.61.226.64/api/health
```

## Obnova a seed na VPS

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
sudo -n ./scripts/seed/seed.sh
sudo -n docker compose up -d --build --wait
sudo -n docker compose exec -T backend npm run validate
```

Validace kontroluje 1 385 předmětů, 932 receptů včetně `sourceJson`, 230 skupin, 4 781 původních vztahů, jeden uzel výzvy a sedm vazeb `OFFERS`. Každý recept projde také kontrolou shody množství a výstupu mezi grafem a `sourceJson`.

## Ikony a testy

Ikony jsou statické 64 × 64 PNG v `frontend/public/icons/`. API mapuje například `minecraft:iron_ingot` na `/icons/minecraft_iron_ingot.png`. Použitý zdroj poskytuje [ZIP ikon](https://mc.nerothe.com/img/1.21.4/items.zip) a [manifest ID](https://mc.nerothe.com/json/ids_1.21.4.json). [Skript pro rozbalení](scripts/validation/export-icons.py) přijímá oba soubory a JSON seznam ID z grafu.

Z kořene repozitáře ověř API, logiku craftingu a oba režimy prohlížeče.

```bash
npm --prefix backend ci
npm --prefix backend test
export MVP_API_URL=https://130.61.226.64
npm --prefix backend run test:integration
python3 scripts/validation/check-all-results.py
cd frontend
npm ci
npx playwright install chromium
npm run test:e2e
npm run build
```

Úplný seznam obrázků ověříš proti skutečným ID v grafu z kořene repozitáře.

```bash
ssh apps-server-admin 'cd ~/minecraft-crafting-challenge && sudo -n docker compose exec -T backend node dist/validate.js --item-ids' \
  | python3 scripts/validation/icons.py
```

## Aktualizace backendu a zálohování

Lokálně synchronizuj jen backendové zdroje a znovu sestav službu na VPS.

```bash
rsync -a --exclude=node_modules --exclude=dist --exclude='.env*' \
  backend/ apps-server-admin:minecraft-crafting-challenge/backend/
ssh apps-server-admin 'cd ~/minecraft-crafting-challenge && sudo -n docker compose up -d --build --no-deps backend'
curl -fsS https://130.61.226.64/api/health
```

Záloha Community Edition vyžaduje krátkou odstávku Neo4j. Skript zastaví Neo4j, vytvoří nový dump, ověří čitelnost archivu a databázi znovu spustí.

```bash
ssh apps-server-admin
cd ~/minecraft-crafting-challenge
sudo -n ./scripts/restore-db/backup.sh "$PWD/neo4j-backup-$(date +%F-%H%M).dump"
```

Dump uchovej mimo VPS. Obnovu zálohy dělej do prázdného volume vyhrazeného pro obnovu. Schéma, data výzvy a její nabídka jsou součástí dumpu. Heslo k instanci se konfiguruje samostatně přes `.env`. [Dokumentace Neo4j k offline zálohám v Dockeru](https://neo4j.com/docs/operations-manual/current/docker/dump-load/)
