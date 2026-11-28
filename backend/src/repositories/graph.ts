import { type Driver } from 'neo4j-driver';
import { database } from '../db.js';
import { compileRecipe, type GraphRecipe, type Item } from '../crafting/recipes.js';

const loadChallenge = `
  MATCH (challenge:Challenge {id: $id, type: 'daily'})-[offer:OFFERS]->(item:Item)
  WITH challenge, offer, item ORDER BY offer.slot
  RETURN challenge.id AS id, challenge.title AS title, toString(challenge.date) AS date,
         collect(item { .id, .name, .iconPath, slot: offer.slot }) AS items
`;

const loadCandidates = `
  MATCH (recipe:Recipe)-[output:PRODUCES]->(result:Item)
  WHERE recipe.type IN ['minecraft:crafting_shaped', 'minecraft:crafting_shapeless']
  CALL (recipe) {
    MATCH (recipe)-[need:REQUIRES]->(ingredient)
    OPTIONAL MATCH (ingredient:IngredientGroup)-[:ALLOWS]->(member:Item)
    WITH need, ingredient, collect(member.id) AS members
    RETURN collect({ id: ingredient.id, quantity: need.quantity,
      members: CASE WHEN ingredient:Item THEN [ingredient.id] ELSE members END }) AS requirements
  }
  WITH recipe, result, output, requirements
  WHERE size(requirements) > 0
    AND ($size IS NULL OR reduce(total = 0, need IN requirements | total + need.quantity) = $size)
    AND ($ids IS NULL OR all(need IN requirements WHERE any(member IN need.members WHERE member IN $ids)))
  RETURN recipe { .id, .type, .sourceJson, requirements: requirements,
    result: result { .id, .name, .iconPath, count: output.quantity } } AS recipe
  ORDER BY recipe.id
`;

const loadTags = `
  MATCH (tag:IngredientGroup {kind: 'tag'})-[:ALLOWS]->(member:Item)
  RETURN tag.id AS id, collect(member.id) AS members
`;

export type Challenge = { id: string; title: string; date: string; items: Item[] };

export function itemIconPath(id: string): string {
  return `/icons/${id.replace(':', '_')}.png`;
}

function publicItem<T extends Item>(item: T): T {
  return { ...item, iconPath: itemIconPath(item.id) };
}

export class GraphRepository {
  constructor(private readonly driver: Driver) {}

  async ping() {
    await this.driver.executeQuery('RETURN 1', {}, database);
  }

  async daily(id: string): Promise<Challenge | null> {
    const { records: [record] } = await this.driver.executeQuery(loadChallenge, { id }, database);
    if (!record) return null;
    const offers: (Item & { slot: number })[] = record.get('items');
    if (offers.length !== 7 || new Set(offers.map(item => item.id)).size !== 7 ||
        offers.some((item, index) => item.slot !== index)) {
      throw new Error(`Invalid offers for challenge ${id}`);
    }
    return {
      id: record.get('id'), title: record.get('title'), date: record.get('date'),
      items: offers.map(({ id, name, iconPath }) => publicItem({ id, name, iconPath })),
    };
  }

  async recipes(ids: string[] | null, size: number | null = null) {
    const tags = await this.tagMembers();
    const { records } = await this.driver.executeQuery(loadCandidates, { ids, size }, database);
    return records.map(record => {
      const recipe: GraphRecipe = record.get('recipe');
      recipe.result = publicItem(recipe.result);
      return compileRecipe(recipe, tags);
    });
  }

  private async tagMembers(): Promise<Map<string, string[]>> {
    const { records } = await this.driver.executeQuery(loadTags, {}, database);
    return new Map(records.map(record => [record.get('id'), record.get('members')]));
  }
}
