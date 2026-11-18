# Ruční import Minecraft Java Edition 1.21.4 do Neo4j

Importuj pouze výstupy s `success: true` v `validation_report.json`.
CSV jsou v `data/processed/minecraft-1.21.4/`, UTF-8, oddělovač čárka,
první řádek je hlavička; uvozovky uvnitř polí se escapují zdvojením.
Nejde o formát hlaviček `neo4j-admin import`.

## Uzly a vlastnosti

| Soubor | Label | Primární klíč | Integer vlastnosti | String vlastnosti kromě id |
|---|---|---|---|---|
| items.csv | Item | id | stackSize | name, iconPath, minecraftVersion |
| recipes.csv | Recipe | id | žádné | type, category, recipeGroup, minecraftVersion, sourcePath, sourceJson |
| ingredient_groups.csv | IngredientGroup | id | memberCount | kind, sourceTag |

`id` je vždy string a unikátní **v rámci labelu**. `Item` i `Recipe` smějí
mít například `minecraft:shield`; při vyhledávání musíš určit label i ID.
`minecraftVersion` zůstává string `1.21.4`. `sourceJson` a `componentsJson`
jsou JSON uložený jako string, nikoli mapy vlastností Neo4j.
Prázdné `category`, `recipeGroup` a `sourceTag` lze ponechat jako prázdný string.

## Vztahy a mapování konců

| Soubor | Začátek | Konec | Směr a typ | Vlastnosti |
|---|---|---|---|---|
| recipe_item_inputs.csv | Recipe.id = recipeId | Item.id = itemId | (Recipe)-[:REQUIRES]->(Item) | quantity: integer |
| recipe_group_inputs.csv | Recipe.id = recipeId | IngredientGroup.id = groupId | (Recipe)-[:REQUIRES]->(IngredientGroup) | quantity: integer |
| recipe_outputs.csv | Recipe.id = recipeId | Item.id = itemId | (Recipe)-[:PRODUCES]->(Item) | quantity: integer, componentsJson: string |
| group_members.csv | IngredientGroup.id = groupId | Item.id = itemId | (IngredientGroup)-[:ALLOWS]->(Item) | žádné |

Dva soubory `REQUIRES` míří na **různé labely**. Sloupce `recipeId`, `itemId`
a `groupId` slouží k propojení uzlů. Není třeba je ukládat jako vlastnosti vztahu.

## Postup v grafickém importéru

1. Vytvoř uzly ze tří uzlových CSV a nastav `id` jako jejich identifikátor.
2. Číselné sloupce nastav na integer podle tabulek výše, ostatní na string.
3. Vytvoř unikátní omezení níže, pokud je již nezaložil importér.
4. Až po uzlech importuj čtyři vztahové soubory s přesným mapováním labelů,
   ID, směru a názvu vztahu podle tabulky.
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
SET r.type = row.type,
    r.category = coalesce(row.category, ''),
    r.recipeGroup = coalesce(row.recipeGroup, ''),
    r.minecraftVersion = row.minecraftVersion,
    r.sourcePath = row.sourcePath,
    r.sourceJson = row.sourceJson;

LOAD CSV WITH HEADERS FROM 'file:///minecraft-1.21.4/ingredient_groups.csv' AS row
MERGE (g:IngredientGroup {id: row.id})
SET g.kind = row.kind,
    g.sourceTag = coalesce(row.sourceTag, ''),
    g.memberCount = toInteger(row.memberCount);
```

Potom importuj vztahy:

```cypher
LOAD CSV WITH HEADERS FROM 'file:///minecraft-1.21.4/recipe_item_inputs.csv' AS row
MATCH (r:Recipe {id: row.recipeId})
MATCH (i:Item {id: row.itemId})
MERGE (r)-[edge:REQUIRES]->(i)
SET edge.quantity = toInteger(row.quantity);

LOAD CSV WITH HEADERS FROM 'file:///minecraft-1.21.4/recipe_group_inputs.csv' AS row
MATCH (r:Recipe {id: row.recipeId})
MATCH (g:IngredientGroup {id: row.groupId})
MERGE (r)-[edge:REQUIRES]->(g)
SET edge.quantity = toInteger(row.quantity);

LOAD CSV WITH HEADERS FROM 'file:///minecraft-1.21.4/recipe_outputs.csv' AS row
MATCH (r:Recipe {id: row.recipeId})
MATCH (i:Item {id: row.itemId})
MERGE (r)-[edge:PRODUCES]->(i)
SET edge.quantity = toInteger(row.quantity),
    edge.componentsJson = row.componentsJson;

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
MATCH (n:Recipe) RETURN count(n) AS recipes;
MATCH (n:IngredientGroup) RETURN count(n) AS ingredientGroups;
MATCH (:Recipe)-[e:REQUIRES]->(:Item) RETURN count(e) AS itemInputs;
MATCH (:Recipe)-[e:REQUIRES]->(:IngredientGroup) RETURN count(e) AS groupInputs;
MATCH (:Recipe)-[e:PRODUCES]->(:Item) RETURN count(e) AS outputs;
MATCH (:IngredientGroup)-[e:ALLOWS]->(:Item) RETURN count(e) AS memberships;

MATCH (r:Recipe {id: 'minecraft:shield'})-[e:REQUIRES]->(ingredient)
RETURN r.id, labels(ingredient), ingredient.id, e.quantity;
```

Shield vyžaduje 6 kusů ze skupiny `minecraft:wooden_tool_materials` a jeden
`minecraft:iron_ingot`. `quantity` skupiny je celkový počet povolených kusů;
mohou pocházet od různých členů skupiny. Není to počet od každého člena.

## Význam a hranice dat

- `iconPath` je relativní k `data/processed/minecraft-1.21.4/`. Soubory
  PNG bude později zpřístupňovat aplikace. Obrázky samotné se do Neo4j neukládají.
- Graf agreguje počty vstupů. Pozice mřížky, mezery a pořadí zůstávají
  v původním `sourceJson`; k rozpoznání shaped receptu použij také tento pattern.
- `recipeGroup` je původní metadata pole `group`, nesouvisí s `IngredientGroup`.
- Item tagy jsou zploštěné na konkrétní členy. Syntetické alternativy mají
  vlastní stabilní SHA-256 ID a neslučují se s tagy.
- `componentsJson` uchovává efekty všech 16 variant suspicious stew. ID efektu
  uvnitř JSON není item ID. Různé recepty se stejným výsledkem zůstávají oddělené.
- Pouze dva základní crafting typy; speciální/dynamické crafting typy i ostatní
  postupy výroby jsou v `skipped_recipes.csv`.
- Data pokrývají základní item typy a hlavní výsledky. Vrácené nádoby (např.
  kbelíky při výrobě dortu), vedlejší výstupy ani úplná simulace inventáře se
  nedoplňují odhadem. Ikony nezobrazují všechny komponentové varianty stacků.
- Samotný import do běžící databáze nebyl v rámci této datové přípravy proveden.

Syntaxe a chování importu vycházejí z oficiální dokumentace
[LOAD CSV](https://neo4j.com/docs/cypher-manual/current/clauses/load-csv/)
a [unikátních omezení](https://neo4j.com/docs/cypher-manual/current/schema/constraints/create-constraints/).
