# Datová příprava Minecraft Java Edition 1.21.4 (vanilla)

Pipeline stáhne přesně zadané zdroje, vytvoří sedm běžných CSV pro ruční import
do Neo4j a vybere ikony pro celý registr předmětů. Nespouští aplikaci ani Neo4j
a nepotřebuje přístupové údaje databáze. Vstupy čte z `data/raw/minecraft-1.21.4/`.

## Instalace a spuštění

Z kořene projektu, Python 3.10 nebo novější:

```bash
python -m venv .venv
source .venv/bin/activate
python -m pip install -r data_transformation_scripts/requirements.txt
python data_transformation_scripts/run_pipeline.py
```

První běh potřebuje internet. Po instalaci závislostí a aktivaci prostředí
stačí poslední příkaz. Jediná externí Python závislost je Pillow pro kontrolu PNG.
Příkazy byly ověřeny na Pythonu 3.14 a Pillow 12.0.0.

## Skripty

| Soubor | Účel |
|---|---|
| download_data.py | Stáhne pět originálů, uloží provenienci, ověří cache a bezpečně rozbalí ZIP. |
| transform_data.py | Ověří zdroje, rozbalí tagy, agreguje vstupy, vytvoří CSV a zkopíruje vybrané ikony. |
| validate_data.py | Znovu načte skutečné CSV a nezávisle porovná graf se zdroji, ověří PNG a zapíše report. |
| run_pipeline.py | Spustí všechny fáze a obnoví návod z `import_guide.template.md`. |
| common.py | Cesty, verze, schémata CSV, práce s JSON, SHA-256 a ověření zdrojových bytů. |
| test_pipeline.py | Testy logiky, chybných vstupů, cache, ZIP, PNG a odmítnutí poškozených CSV. |
| verify_repeatability.py | Dva úplné běhy a porovnání SHA-256 všech CSV/ikon, manifestu a návodu. |

Všechny použité pomocné skripty jsou v tomto adresáři. Další balíčky nejsou
potřeba pro síť, ZIP, CSV, JSON, hashování ani testy; používá se standardní knihovna.

## Přesné zdroje

Výhradně Minecraft **Java Edition 1.21.4, vanilla**:

- [PrismarineJS items.json, commit 9b995542ab4a17837dee785439954e43d031b33e](https://raw.githubusercontent.com/PrismarineJS/minecraft-data/9b995542ab4a17837dee785439954e43d031b33e/data/pc/1.21.4/items.json):
  technické názvy, anglické `displayName` a `stackSize`. `recipes.json` z tohoto projektu se nepoužívá.
- [misode/mcmeta 1.21.4-data-json ZIP](https://codeload.github.com/misode/mcmeta/zip/refs/tags/1.21.4-data-json):
  všechny `data/minecraft/recipe/**/*.json` a `data/minecraft/tags/item/**/*.json`.
  `version.json` musí potvrdit `1.21.4`.
- [mcmeta 1.21.4-summary registries/data.json](https://raw.githubusercontent.com/misode/mcmeta/1.21.4-summary/registries/data.json):
  pouze seznam pod klíčem `item`, pro kontrolu úplnosti katalogu.
- [Nerothe items.zip 1.21.4](https://mc.nerothe.com/img/1.21.4/items.zip)
  a [manifest ID 1.21.4](https://mc.nerothe.com/json/ids_1.21.4.json),
  [stránka autora](https://mc.nerothe.com/): základní PNG ikony.

Originály zůstávají v `data/raw/minecraft-1.21.4/` jako `items_catalog.json`,
`mcmeta.zip`, `registries.json`, `items_icons.zip`, `icon_ids.json`. Rozbalené
zdroje jsou pod `mcmeta/` a `icon_archive/`. `sources_manifest.json` obsahuje
pro každý z pěti stažených souborů přesnou URL, verzi hry, UTC čas stažení,
SHA-256 a velikost v bytech. Časy prvního stažení se při použití cache nemění.

## Normalizace a transformace

- Primární klíč je namespaced textové ID. `iron_ingot` se normalizuje na
  `minecraft:iron_ingot`; číselné katalogové `id` se pro spojování nepoužívá.
- ID receptu vzniká z cesty pod `recipe/`, bez `.json`, s namespace;
  podadresáře se zachovají. Například `minecraft:crafting_table` odpovídá
  souboru `data/minecraft/recipe/crafting_table.json` v archivu mcmeta.
  `recipes.csv` obsahuje `id`, `shaped` a `minecraftVersion`. Hodnota `true`
  označuje recept s pevným tvarem, `false` recept bez pevného tvaru.
- Pro shaped se počítá každý neprázdný znak patternu, pro shapeless každá
  položka vnějšího seznamu. Výsledné vstupy se agregují podle receptu a cíle.
  U shaped se vzor zarovná k hornímu a levému okraji a každá vazba `REQUIRES`
  dostane pozice své ingredience číslované od 0 po řádcích mřížky 3 × 3.
  Sloupec `positions` používá středník, například `0;1;3;4` u pracovního stolu.
  V Neo4j se načte jako seznam celých čísel. U shapeless je tento sloupec prázdný.
- Řetězec předmětu míří na `Item`, řetězec `#tag` na `IngredientGroup`.
  Skutečný formát 1.21.4 je string nebo vnitřní seznam stringů; starší
  ingredience `{"item": ...}` / `{"tag": ...}` se nepřijímají.
- Skupina má vlastnosti `id` a `kind`. U druhu `tag` je `id` identifikátor tagu.
  Seznam i počet členů vychází z vazeb `ALLOWS` v `group_members.csv`.
- Všech 173 item tagů se rekurzivně zploští a deduplikuje. Chybějící
  item/tag reference a cykly jsou chyby. Různé tagy se nikdy neslučují.
- Vnitřní seznam v ingredienci tvoří jednu explicitní alternativu. Jeho
  item/tag členové se převedou na unikátní konkrétní ID, lexikograficky seřadí,
  serializují `json.dumps(sorted(set(member_ids)), ensure_ascii=False,
  separators=(",", ":")).encode("utf-8")` a zahashují SHA-256.
  ID je `generated:alternatives_<celý lowercase SHA-256>`. Stejné množiny
  sdílejí skupinu napříč recepty, ale neslučují se se zdrojovými tagy.
- Požadavek skupiny na šest kusů je šest kusů celkem z libovolných povolených
  členů, i smíšených; nevytváří se kombinatoricky rozšířené recepty.
- Vazba `PRODUCES` vede na předmět podle `result.id` a ukládá počet kusů
  z `result.count` (výchozí 1). Efekty jednotlivých variant suspicious stew
  lze dohledat v původních souborech podle ID receptu.
- `minecraft:iron_ingot` se mapuje na `icons/minecraft_iron_ingot.png`,
  relativně k processed adresáři. Vybere se pouze katalog, `canUse:unknown`
  se vyloučí. `minecraft:air` v katalogu i ikonách zůstává.
- CSV mají přesné běžné hlavičky, UTF-8, čárku, korektní CSV escapování a
  LF konce řádků. Jsou řazené podle ID nebo složeného klíče vztahu;
  neobsahují časová razítka ani náhodná ID.

## Výsledky a ověření

`data/processed/minecraft-1.21.4/`:

| Soubor | Datových řádků |
|---|---:|
| items.csv | 1385 |
| recipes.csv | 932 |
| ingredient_groups.csv | 230 |
| recipe_item_inputs.csv | 1360 |
| recipe_group_inputs.csv | 146 |
| recipe_outputs.csv | 932 |
| group_members.csv | 2343 |

K tomu `icons/` s 1385 PNG 64 × 64. Ze 1370 zdrojových receptů se zpracuje
655 shaped a 277 shapeless. Skupiny tvoří 173 tagů (1602 členství) a
57 syntetických alternativ (741 členství).

`data/reports/minecraft-1.21.4/`:

- `validation_report.json`: skutečné počty, jednotlivé kontroly, chyby,
  rozdělení vynechaných typů, všech 16 receptů na suspicious stew
  a seznam průhledných ikon. Importuj pouze při `success: true`.
- `skipped_recipes.csv`: 438 ostatních receptů, jejich ID, zdrojové cesty,
  přesné typy a důvody vynechání.
- `import_guide.md`: konkrétní mapování labelů, vztahů, vlastností a Cypher
  příkazy pro ruční import; obnovuje se ze šablony při každém běhu pipeline.
- `repeatability_report.json`: důkaz shody bytů po dvou bězích; vzniká
  spuštěním pomocného ověření opakovatelnosti.

Počty jsou kontrolní očekávání. Při neshodě validátor hlásí chybu, data
kvůli dosažení těchto počtů neupravuje. Validator používá vlastní rozbalení
tagů a odvození vstupů ze zdrojů, nespoléhá pouze na transformátor.
Ověřuje také referenční integritu pod správnými labely, jedinečnost klíčů,
kladná celá množství, přesné pozice podle zdrojových vzorů, skutečné členství skupin, zpětné čtení CSV,
metadata, výstupní předměty a jejich počty, čtyři konkrétní recepty a skutečný obsah všech PNG.
Rozbalené soubory i vybrané ikony musí odpovídat originálním ZIP bytům.

Samostatné spuštění fází a testů po aktivaci prostředí:

```bash
python data_transformation_scripts/download_data.py
python data_transformation_scripts/transform_data.py
python data_transformation_scripts/validate_data.py
python -m unittest discover -s data_transformation_scripts -v
python data_transformation_scripts/verify_repeatability.py
```

## Opakování a chyby

`run_pipeline.py` při dalším běhu ověří místní originály podle URL, verze,
SHA-256 a velikosti, bez nového stahování. Z těchto originálů znovu rozbalí
zdroje a obnoví CSV, ikony a reporty. Processed adresář je výstup pipeline;
vlastní soubory ukládej jinam. Zápis transformovaných dat se připraví
v dočasném adresáři, aby chybný podporovaný recept nezveřejnil částečný výstup.

Nedostupný zdroj, poškozená cache, chybný podporovaný recept či neúspěšná
validace znamenají nenulový návratový kód a popis chyby. Vadný podporovaný
recept se nikdy nezapisuje mezi vynechané. Při selhání pipeline report
obsahuje fázi chyby; dřívější výstupy mohou být zastaralé a nejsou tím
schválené pro import. Manifestem nepokrytý existující originál se nepřepíše.

Při skutečně poškozené cache nejprve zkontroluj chybu a archivuj celý příslušný
raw adresář mimo výstupní cestu; nové spuštění stáhne znovu **stejné URL**.
Žádné automatické nahrazování jinou verzí, ruční opravy herních dat nebo
odhadování chybějících údajů se neprovádějí. Jednotlivá CLI mají volitelný
`--root` pro izolované testovací adresáře; běžný provoz jej nepotřebuje.

## Omezení rozsahu

- Pouze `minecraft:crafting_shaped` a `minecraft:crafting_shapeless`;
  speciální/dynamické crafting recepty a všechny ostatní typy se evidují
  jako vynechané. Toto není úplná simulace všech Minecraft výrobních postupů.
- Backend skládá vzor z pozic na vstupních vazbách a při vyhodnocení povoluje posun a vodorovné zrcadlení.
- Item tagy se exportují zploštěné, hierarchie zůstává v raw zdrojích.
- Model zachycuje základní typy předmětů a hlavní výsledky včetně počtu vyrobených kusů.
  Vrácené nádoby, například kbelíky při výrobě dortu, ani vedlejší výstupy
  nelze z těchto zdrojů spolehlivě kompletně odvodit; nedoplňují se odhadem.
- Ikony jsou základní vzhledy, nepokrývají všechny komponentové varianty
  stacků. Jediná očekávaná zcela průhledná ikona je air.
- Import sedmi CSV příkazy LOAD CSV byl ověřen na čisté databázi Neo4j Community
  2026.10.2. Backend z výsledného grafu úspěšně sestavil všech 932 receptů.
