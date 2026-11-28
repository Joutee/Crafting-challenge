import assert from 'node:assert/strict';
import { connect, database } from './db.js';
import { GraphRepository } from './repositories/graph.js';
import { dailyChallengeId, reachableResults } from './services/challenge.js';

const driver = connect();
try {
  const graph = new GraphRepository(driver);
  const { records: [counts] } = await driver.executeQuery(`
    RETURN COUNT { (:Item) } AS items,
           COUNT { (:Recipe) } AS recipes,
           COUNT { (:IngredientGroup) } AS groups,
           COUNT { MATCH (recipe:Recipe) WHERE recipe.sourceJson IS NOT NULL RETURN recipe } AS sourceJson,
           COUNT { (:Recipe)-[:REQUIRES]->(:Item) } AS itemInputs,
           COUNT { (:Recipe)-[:REQUIRES]->(:IngredientGroup) } AS groupInputs,
           COUNT { (:Recipe)-[:PRODUCES]->(:Item) } AS outputs,
           COUNT { (:IngredientGroup)-[:ALLOWS]->(:Item) } AS members,
           COUNT { (:Challenge)-[:OFFERS]->(:Item) } AS offers,
           COUNT { (:Challenge) } AS challenges,
           COUNT { ()-[]->() } AS relationships
  `, {}, database);
  const totals = counts.toObject();
  assert.deepEqual(totals, {
    items: 1385, recipes: 932, groups: 230, sourceJson: 932,
    itemInputs: 1360, groupInputs: 146, outputs: 932, members: 2343,
    offers: 7, challenges: 1, relationships: 4788,
  });

  const recipes = await graph.recipes(null);
  assert.equal(recipes.length, 932);
  assert.equal(new Set(recipes.map(recipe => recipe.id)).size, 932);
  const { records: [integrity] } = await driver.executeQuery(`
    RETURN COUNT {
      MATCH (group:IngredientGroup)
      WHERE group.memberCount IS NULL
        OR group.memberCount <> COUNT { (group)-[:ALLOWS]->(:Item) }
      RETURN group
    } AS incorrectGroupCounts,
    COUNT {
      MATCH (item:Item)
      WHERE item.id IS NULL OR item.name IS NULL OR item.iconPath IS NULL
        OR item.minecraftVersion <> '1.21.4' OR item.minecraftVersion IS NULL
      RETURN item
    } AS incompleteItems
  `, {}, database);
  assert.deepEqual(integrity.toObject(), { incorrectGroupCounts: 0, incompleteItems: 0 });

  const challenge = await graph.daily(dailyChallengeId);
  assert.ok(challenge);
  assert.equal(challenge.date, '2026-11-28');
  assert.equal(challenge.title, 'Daily Crafting Challenge');
  assert.equal(challenge.items.length, 7);
  const results = await reachableResults(graph, challenge);
  const { records } = await driver.executeQuery(
    'MATCH (item:Item) RETURN item.id AS id ORDER BY item.id', {}, database);
  const itemIds = records.map(record => record.get('id') as string);
  assert.equal(new Set(itemIds).size, 1385);

  if (process.argv.includes('--item-ids')) console.log(JSON.stringify(itemIds));
  else console.log(JSON.stringify({ ...totals, totalResults: results.size }));
} finally {
  await driver.close();
}
