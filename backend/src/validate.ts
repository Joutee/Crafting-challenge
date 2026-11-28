import assert from 'node:assert/strict';
import { connect, database } from './db.js';
import { GraphRepository } from './repositories/graph.js';

const driver = connect();
try {
  const graph = new GraphRepository(driver);
  const { records: [counts] } = await driver.executeQuery(`
    RETURN COUNT { (:Item) } AS items,
           COUNT { (:Recipe) } AS recipes,
           COUNT { (:Recipe {shaped: true}) } AS shapedRecipes,
           COUNT { (:Recipe {shaped: false}) } AS shapelessRecipes,
           COUNT { (:IngredientGroup) } AS groups,
           COUNT { MATCH (recipe:Recipe) WHERE any(key IN keys(recipe) WHERE key IN
             ['category', 'recipeGroup', 'sourcePath', 'sourceJson', 'type']) } AS legacyRecipeProperties,
           COUNT { MATCH (:Recipe)-[need:REQUIRES]->() WHERE need.positions IS :: LIST<INTEGER NOT NULL> NOT NULL RETURN need } AS positionedInputs,
           COUNT { (:Recipe)-[:REQUIRES]->(:Item) } AS itemInputs,
           COUNT { (:Recipe)-[:REQUIRES]->(:IngredientGroup) } AS groupInputs,
           COUNT { (:Recipe)-[:PRODUCES]->(:Item) } AS outputs,
           COUNT { MATCH ()-[out:PRODUCES]->() WHERE out.componentsJson IS NOT NULL } AS legacyOutputPayloads,
           COUNT { MATCH ()-[offer:OFFERS]->() WHERE offer.slot IS NOT NULL } AS legacyOfferSlots,
           COUNT { (:IngredientGroup)-[:ALLOWS]->(:Item) } AS members,
           COUNT { (source)-[]->() WHERE NOT source:Challenge } AS relationships
  `, {}, database);
  const totals = counts.toObject();
  assert.deepEqual(totals, {
    items: 1385, recipes: 932, shapedRecipes: 655, shapelessRecipes: 277, groups: 230, legacyRecipeProperties: 0, positionedInputs: 979,
    itemInputs: 1360, groupInputs: 146, outputs: 932, legacyOutputPayloads: 0, members: 2343,
    legacyOfferSlots: 0, relationships: 4781,
  });

  const recipes = await graph.recipes();
  assert.equal(recipes.length, 932);
  assert.equal(new Set(recipes.map(recipe => recipe.id)).size, 932);
  const { records: [integrity] } = await driver.executeQuery(`
    RETURN COUNT {
      MATCH (group:IngredientGroup)
      WHERE group.id IS NULL OR group.kind IS NULL OR NOT group.kind IN ['tag', 'alternatives']
        OR group.sourceTag IS NOT NULL OR group.memberCount IS NOT NULL
      RETURN group
    } AS invalidGroups,
    COUNT {
      MATCH (recipe:Recipe)
      WHERE recipe.id IS NULL OR recipe.minecraftVersion IS NULL OR recipe.minecraftVersion <> '1.21.4'
    } AS incompleteRecipes,
    COUNT {
      MATCH (item:Item)
      WHERE item.id IS NULL OR item.name IS NULL OR item.iconPath IS NULL
        OR item.minecraftVersion <> '1.21.4' OR item.minecraftVersion IS NULL
      RETURN item
    } AS incompleteItems
  `, {}, database);
  assert.deepEqual(integrity.toObject(), { invalidGroups: 0, incompleteRecipes: 0, incompleteItems: 0 });

  const { records } = await driver.executeQuery(
    'MATCH (item:Item) RETURN item.id AS id ORDER BY item.id', {}, database);
  const itemIds = records.map(record => record.get('id') as string);
  assert.equal(new Set(itemIds).size, 1385);

  if (process.argv.includes('--item-ids')) console.log(JSON.stringify(itemIds));
  else console.log(JSON.stringify(totals));
} finally {
  await driver.close();
}
