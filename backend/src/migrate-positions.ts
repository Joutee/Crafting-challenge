// Upgrade the recipe catalog in one transaction.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { connect } from './db.js';

type Ingredient = string | string[];
type LegacyRecipe = {
  type: string;
  pattern: string[];
  key: Record<string, Ingredient>;
  ingredients: Ingredient[];
  result: { id: string; count?: number };
};
type Input = { edge: string; id: string; group: boolean; quantity: number };
type Update = { edge: string; positions: number[] | null };

const namespaced = (id: string) => id.includes(':') ? id : 'minecraft:' + id;

function target(ingredient: Ingredient, tags: Map<string, string[]>): string {
  if (typeof ingredient === 'string') {
    return ingredient.startsWith('#') ? 'group/' + namespaced(ingredient.slice(1)) : 'item/' + namespaced(ingredient);
  }
  const members = new Set(ingredient.flatMap(choice => {
    if (!choice.startsWith('#')) return [namespaced(choice)];
    const items = tags.get(namespaced(choice.slice(1)));
    assert.ok(items?.length, `Missing tag ${choice}`);
    return items;
  }));
  const hash = createHash('sha256').update(JSON.stringify([...members].sort())).digest('hex');
  return 'group/generated:alternatives_' + hash;
}

function layout(source: LegacyRecipe, inputs: Input[], tags: Map<string, string[]>): Update[] {
  const slots = new Map<string, number[]>();
  function add(ingredient: Ingredient, position: number) {
    const id = target(ingredient, tags);
    if (!slots.has(id)) slots.set(id, []);
    slots.get(id)!.push(position);
  }
  const shaped = source.type === 'minecraft:crafting_shaped';
  if (shaped) {
    const rows = source.pattern;
    assert.ok(rows.length >= 1 && rows.length <= 3 && rows[0].length >= 1 && rows[0].length <= 3);
    assert.ok(rows.every(row => row.length === rows[0].length));
    const cells = rows.flatMap((row, y) => [...row].flatMap((symbol, x) => symbol === ' ' ? [] : [{ x, y, symbol }]));
    assert.ok(cells.length > 0);
    const top = Math.min(...cells.map(cell => cell.y));
    const left = Math.min(...cells.map(cell => cell.x));
    for (const { x, y, symbol } of cells) add(source.key[symbol], (y - top) * 3 + x - left);
  } else {
    assert.equal(source.type, 'minecraft:crafting_shapeless');
    assert.ok(source.ingredients.length >= 1 && source.ingredients.length <= 9);
    source.ingredients.forEach(add);
  }

  const updates = inputs.map(input => {
    const id = (input.group ? 'group/' : 'item/') + input.id;
    const positions = slots.get(id);
    assert.ok(positions && positions.length === input.quantity, `Unexpected requirement or quantity: ${id}`);
    slots.delete(id);
    return { edge: input.edge, positions: shaped ? positions : null };
  });
  assert.equal(slots.size, 0, 'Graph is missing a required ingredient');
  return updates;
}

const driver = connect();
const session = driver.session({ database: 'neo4j' });
try {
  const migrated = await session.executeWrite(async tx => {
    const invalid = await tx.run(`
      MATCH (r:Recipe)
      WHERE (r.type IS NULL AND r.shaped IS NULL)
         OR (r.type IS NOT NULL AND NOT r.type IN ['minecraft:crafting_shaped', 'minecraft:crafting_shapeless'])
         OR (r.shaped IS NOT NULL AND r.shaped IS NOT :: BOOLEAN)
         OR (r.type IS NOT NULL AND r.shaped IS NOT NULL AND r.shaped <> (r.type = 'minecraft:crafting_shaped'))
      RETURN r.id AS id LIMIT 1
    `);
    if (invalid.records.length) throw new Error(`Invalid recipe shape for ${invalid.records[0].get('id')}`);
    const converted = await tx.run(`
      MATCH (r:Recipe)
      WHERE r.type IS NOT NULL OR r.category IS NOT NULL OR r.recipeGroup IS NOT NULL OR r.sourcePath IS NOT NULL
      SET r.shaped = coalesce(r.shaped, r.type = 'minecraft:crafting_shaped')
      REMOVE r.type, r.category, r.recipeGroup, r.sourcePath
      RETURN count(r) AS metadata
    `);
    const metadata = converted.records[0].get('metadata');
    const cleaned = await tx.run(`
      MATCH (g:IngredientGroup) WHERE g.sourceTag IS NOT NULL OR g.memberCount IS NOT NULL
      REMOVE g.sourceTag, g.memberCount RETURN count(g) AS groups
    `);
    const groups = cleaned.records[0].get('groups');
    const cleanedOutputs = await tx.run(`
      MATCH (:Recipe)-[out:PRODUCES]->(:Item) WHERE out.componentsJson IS NOT NULL
      REMOVE out.componentsJson RETURN count(out) AS outputs
    `);
    const outputs = cleanedOutputs.records[0].get('outputs');
    const cleanedOffers = await tx.run(`
      MATCH (:Challenge)-[offer:OFFERS]->(:Item) WHERE offer.slot IS NOT NULL
      REMOVE offer.slot RETURN count(offer) AS offers
    `);
    const offers = cleanedOffers.records[0].get('offers');
    const { records } = await tx.run(`
      MATCH (r:Recipe) WHERE r.sourceJson IS NOT NULL
      RETURN r.id AS id, r.shaped AS shaped, r.sourceJson AS source,
        [(r)-[need:REQUIRES]->(i) | {edge: elementId(need), id: i.id,
          group: i:IngredientGroup, quantity: need.quantity}] AS inputs,
        [(r)-[out:PRODUCES]->(result:Item) | {id: result.id, count: out.quantity}] AS outputs
    `);
    if (!records.length) return { recipes: 0, metadata, groups, outputs, offers };
    const tagRows = await tx.run(`
      MATCH (g:IngredientGroup {kind:'tag'})-[:ALLOWS]->(i:Item)
      RETURN g.id AS id, collect(i.id) AS members
    `);
    const tags = new Map<string, string[]>(tagRows.records.map(row => [row.get('id'), row.get('members')]));
    const updates: Update[] = [];
    for (const record of records) {
      try {
        const source: LegacyRecipe = JSON.parse(record.get('source'));
        assert.equal(source.type, record.get('shaped') ? 'minecraft:crafting_shaped' : 'minecraft:crafting_shapeless');
        const outputs = record.get('outputs');
        assert.equal(outputs.length, 1);
        assert.equal(outputs[0].id, namespaced(source.result.id));
        assert.equal(outputs[0].count, source.result.count ?? 1);
        updates.push(...layout(source, record.get('inputs'), tags));
      } catch (error) {
        throw new Error(`Cannot migrate ${record.get('id')}: ${String(error)}`, { cause: error });
      }
    }
    const written = await tx.run(`
      UNWIND $updates AS row MATCH ()-[need:REQUIRES]->() WHERE elementId(need) = row.edge
      SET need.positions = [p IN row.positions | toInteger(p)] RETURN count(need) AS total
    `, { updates });
    assert.equal(written.records[0].get('total'), updates.length);
    const removed = await tx.run(`
      UNWIND $ids AS id MATCH (r:Recipe {id: id}) WHERE r.sourceJson IS NOT NULL
      REMOVE r.sourceJson RETURN count(r) AS total
    `, { ids: records.map(record => record.get('id')) });
    assert.equal(removed.records[0].get('total'), records.length);
    return { recipes: records.length, metadata, groups, outputs, offers };
  });
  console.log(`Updated metadata on ${migrated.metadata} recipes and migrated ${migrated.recipes} legacy layouts. Cleaned ${migrated.groups} ingredient groups, ${migrated.outputs} outputs and ${migrated.offers} offers.`);
} finally {
  await session.close();
  await driver.close();
}
