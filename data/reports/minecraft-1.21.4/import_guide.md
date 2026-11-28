# Ruční import Minecraft Java Edition 1.21.4 do Neo4j

Importuj pouze výstupy s `success: true` v `validation_report.json`.
CSV jsou v `data/processed/minecraft-1.21.4/`, UTF-8, oddělovač čárka,
první řádek je hlavička; uvozovky uvnitř polí se escapují zdvojením.
Nejde o formát hlaviček `neo4j-admin import`.

## Uzly a vlastnosti

| Soubor | Label | Primární klíč | Integer vlastnosti | Boolean vlastnosti | String vlastnosti kromě id |
|---|---|---|---|---|---|
| items.csv | Item | id | stackSize | žádné | name, iconPath, minecraftVersion |
| recipes.csv | Recipe | id | žádné | shaped | minecraftVersion |
| ingredient_groups.csv | IngredientGroup | id | žádné | žádné | kind |

`id` je vždy string a unikátní **v rámci labelu**. `Item` i `Recipe` smějí
mít například `minecraft:shield`; při vyhledávání musíš určit label i ID.
`minecraftVersion` zůstává string `1.21.4`.
`Recipe.shaped` má hodnotu `true` pro recept s pevným tvarem a `false` pro recept bez něj.
U skupiny druhu `tag` je `id` přímo ID tagu. Členy všech skupin určují vazby `ALLOWS`.

## Vztahy a mapování konců

| Soubor | Začátek | Konec | Směr a typ | Vlastnosti |
|---|---|---|---|---|
| recipe_item_inputs.csv | Recipe.id = recipeId | Item.id = itemId | (Recipe)-[:REQUIRES]->(Item) | quantity: integer, positions: seznam integerů u shaped |
| recipe_group_inputs.csv | Recipe.id = recipeId | IngredientGroup.id = groupId | (Recipe)-[:REQUIRES]->(IngredientGroup) | quantity: integer, positions: seznam integerů u shaped |
| recipe_outputs.csv | Recipe.id = recipeId | Item.id = itemId | (Recipe)-[:PRODUCES]->(Item) | quantity: integer |
| group_members.csv | IngredientGroup.id = groupId | Item.id = itemId | (IngredientGroup)-[:ALLOWS]->(Item) | žádné |

Dva soubory `REQUIRES` míří na **různé labely**. Sloupce `recipeId`, `itemId`
a `groupId` slouží k propojení uzlů. U receptů s pevným tvarem obsahuje sloupec
`positions` vzestupně seřazené indexy oddělené středníkem. Například `0;1;3;4`
se načte jako seznam celých čísel `[0, 1, 3, 4]`. U receptů bez pevného tvaru je
sloupec prázdný a vazba má pouze vlastnost `quantity`.

Tento postup je určen pro nový katalog. Pro aktualizaci existujícího grafu nebo
obnovu staršího dumpu použij migraci `migrate:positions` podle kořenového README.

## Postup v grafickém importéru

1. Vytvoř uzly ze tří uzlových CSV a nastav `id` jako jejich identifikátor.
2. Nastav `Item.stackSize` na integer, `Recipe.shaped` na boolean a ostatní vlastnosti uzlů na string.
3. Vytvoř unikátní omezení níže, pokud je již nezaložil importér.
4. Po uzlech importuj `PRODUCES` a `ALLOWS` podle tabulky. Pro oba soubory
   `REQUIRES` použij níže uvedené příkazy LOAD CSV, které převedou `positions`
   na celočíselné pole a vynechají vlastnost u receptů bez pevného tvaru.
5. Ověř počty a vyzkoušej dotaz na shield níže.

`skipped_recipes.csv`, reporty ani ikony se jako uzly neimportují.

## Doporučená unikátní omezení

Cypher pro Neo4j 5 a novější (každý příkaz lze spustit samostatně):

```cypher
CREATE CONSTRAINT item_id_unique IF NOT EXISTS
FOR (i:Item) REQUIRE i.id IS UNIQUE;

CREATE CONSTRAINT recipe_id_unique IF NOT EXISTS
FOR (r:Recipe) REQUIRE r.id IS UNIQUE;

CREATE CONSTRAINT ingredient_group_id_unique IF NOT EXISTS
FOR (g:IngredientGroup) REQUIRE g.id IS UNIQUE;
```

## Alternativa: konkrétní příkazy LOAD CSV

Pro lokální Neo4j zkopíruj sedm CSV do podadresáře `minecraft-1.21.4/`
importního adresáře **serveru**. `file:///` se vztahuje k adresáři
`server.directories.import`, nikoli k disku prohlížeče. Čtení lokálních souborů
musí být povolené; v Aura se používá nahrání přes importér nebo dostupné HTTPS URL.
Tento návod databázi nekonfiguruje ani nespouští.

Po omezeních spusť nejprve všechny tři importy uzlů:

```cypher
LOAD CSV WITH HEADERS FROM 'file:///minecraft-1.21.4/items.csv' AS row
MERGE (i:Item {id: row.id})
SET i.name = row.name,
    i.stackSize = toInteger(row.stackSize),
    i.iconPath = row.iconPath,
    i.minecraftVersion = row.minecraftVersion;

LOAD CSV WITH HEADERS FROM 'file:///minecraft-1.21.4/recipes.csv' AS row
MERGE (r:Recipe {id: row.id})
SET r.shaped = toBoolean(row.shaped),
    r.minecraftVersion = row.minecraftVersion;

LOAD CSV WITH HEADERS FROM 'file:///minecraft-1.21.4/ingredient_groups.csv' AS row
MERGE (g:IngredientGroup {id: row.id})
SET g.kind = row.kind;
```

Potom importuj vztahy:

```cypher
LOAD CSV WITH HEADERS FROM 'file:///minecraft-1.21.4/recipe_item_inputs.csv' AS row
MATCH (r:Recipe {id: row.recipeId})
MATCH (i:Item {id: row.itemId})
MERGE (r)-[edge:REQUIRES]->(i)
SET edge.quantity = toInteger(row.quantity),
    edge.positions = CASE WHEN coalesce(row.positions, '') = '' THEN null
                          ELSE [slot IN split(row.positions, ';') | toInteger(slot)] END;

LOAD CSV WITH HEADERS FROM 'file:///minecraft-1.21.4/recipe_group_inputs.csv' AS row
MATCH (r:Recipe {id: row.recipeId})
MATCH (g:IngredientGroup {id: row.groupId})
MERGE (r)-[edge:REQUIRES]->(g)
SET edge.quantity = toInteger(row.quantity),
    edge.positions = CASE WHEN coalesce(row.positions, '') = '' THEN null
                          ELSE [slot IN split(row.positions, ';') | toInteger(slot)] END;

LOAD CSV WITH HEADERS FROM 'file:///minecraft-1.21.4/recipe_outputs.csv' AS row
MATCH (r:Recipe {id: row.recipeId})
MATCH (i:Item {id: row.itemId})
MERGE (r)-[edge:PRODUCES]->(i)
SET edge.quantity = toInteger(row.quantity);

LOAD CSV WITH HEADERS FROM 'file:///minecraft-1.21.4/group_members.csv' AS row
MATCH (g:IngredientGroup {id: row.groupId})
MATCH (i:Item {id: row.itemId})
MERGE (g)-[:ALLOWS]->(i);
```

`MERGE` umožňuje opakovat import stejných souborů bez nových duplicit.
Import není synchronizace odstraňující stará data; uvedené kontrolní počty
platí pro databázi obsahující právě tento dataset.

## Kontrola po importu

| Data | Počet |
|---|---:|
| Item | 1385 |
| Recipe | 932 |
| IngredientGroup | 230 |
| REQUIRES na Item | 1360 |
| REQUIRES na IngredientGroup | 146 |
| PRODUCES | 932 |
| ALLOWS | 2343 |

```cypher
MATCH (n:Item) RETURN count(n) AS items;
MATCH (n:Recipe) RETURN n.shaped AS shaped, count(n) AS recipes ORDER BY shaped;
MATCH (n:IngredientGroup) RETURN count(n) AS ingredientGroups;
MATCH (:Recipe)-[e:REQUIRES]->(:Item) RETURN count(e) AS itemInputs;
MATCH (:Recipe)-[e:REQUIRES]->(:IngredientGroup) RETURN count(e) AS groupInputs;
MATCH (:Recipe)-[e:PRODUCES]->(:Item) RETURN count(e) AS outputs;
MATCH (:IngredientGroup)-[e:ALLOWS]->(:Item) RETURN count(e) AS memberships;

MATCH (r:Recipe {id: 'minecraft:shield'})-[e:REQUIRES]->(ingredient)
RETURN r.id, labels(ingredient), ingredient.id, e.quantity, e.positions;
```

Shield vyžaduje 6 kusů ze skupiny `minecraft:wooden_tool_materials` a jeden
`minecraft:iron_ingot`. `quantity` skupiny je celkový počet povolených kusů;
mohou pocházet od různých členů skupiny. Není to počet od každého člena.

## Význam a hranice dat

- `iconPath` je relativní k `data/processed/minecraft-1.21.4/`. Soubory
  PNG bude později zpřístupňovat aplikace. Obrázky samotné se do Neo4j neukládají.
- Pozice 0–8 se číslují po řádcích v mřížce široké tři políčka. Vzor je posunutý
  k hornímu a levému okraji. Neobsazené indexy uvnitř vzoru představují mezery.
  Backend při porovnání ořízne okolní prázdná políčka a zkusí také vodorovné zrcadlení.
- Item tagy jsou zploštěné na konkrétní členy. Syntetické alternativy mají
  vlastní stabilní SHA-256 ID a neslučují se s tagy.
- Každý ze 16 receptů na suspicious stew má vlastní ID a vazbu `PRODUCES` na
  stejný výsledný předmět. Efekty jednotlivých variant popisují původní soubory v `data/raw/`.
- Pouze dva základní crafting typy; speciální/dynamické crafting typy i ostatní
  postupy výroby jsou v `skipped_recipes.csv`.
- Data pokrývají základní item typy a hlavní výsledky. Vrácené nádoby (např.
  kbelíky při výrobě dortu), vedlejší výstupy ani úplná simulace inventáře se
  nedoplňují odhadem. Ikony nezobrazují všechny komponentové varianty stacků.
- Uvedené příkazy LOAD CSV byly ověřeny na prázdné databázi Neo4j Community
  2026.10.2. Všech 979 vstupních vazeb receptů s pevným tvarem mělo celočíselné
  pole pozic, u 527 vstupních vazeb receptů bez pevného tvaru vlastnost chyběla.

Syntaxe a chování importu vycházejí z oficiální dokumentace
[LOAD CSV](https://neo4j.com/docs/cypher-manual/current/clauses/load-csv/)
a [unikátních omezení](https://neo4j.com/docs/cypher-manual/current/schema/constraints/create-constraints/).
