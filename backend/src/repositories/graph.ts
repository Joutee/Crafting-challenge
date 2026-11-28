import { Neo4jError, type Driver } from 'neo4j-driver';
import { database } from '../db.js';
import { compileRecipe, type GraphRecipe, type Item } from '../crafting/recipes.js';

const loadChallenge = `
  MATCH (challenge:Challenge {id: $id})
  OPTIONAL MATCH (challenge)-[offer:OFFERS]->(item:Item)
  WITH challenge, offer, item ORDER BY offer.slot
  RETURN challenge.id AS id, challenge.type AS type, challenge.title AS title, toString(challenge.date) AS date,
         collect(item { .id, .name, .iconPath, slot: offer.slot }) AS items
`;

const loadRecipes = `
  MATCH (recipe:Recipe)-[output:PRODUCES]->(result:Item)
  WHERE recipe.type IN ['minecraft:crafting_shaped', 'minecraft:crafting_shapeless']
  CALL (recipe) {
    MATCH (recipe)-[need:REQUIRES]->(ingredient)
    OPTIONAL MATCH (ingredient:IngredientGroup)-[:ALLOWS]->(member:Item)
    WITH need, ingredient, collect(member.id) AS members
    RETURN collect({ id: ingredient.id, quantity: need.quantity,
      members: CASE WHEN ingredient:Item THEN [ingredient.id] ELSE members END }) AS requirements
  }
  RETURN recipe { .id, .type, .sourceJson, requirements: requirements,
    result: result { .id, .name, .iconPath, count: output.quantity } } AS recipe
  ORDER BY recipe.id
`;

const loadTags = `
  MATCH (tag:IngredientGroup {kind: 'tag'})-[:ALLOWS]->(member:Item)
  RETURN tag.id AS id, collect(member.id) AS members
`;

const itemsById = `
  UNWIND range(0, size($ids) - 1) AS slot
  MATCH (item:Item {id: $ids[slot]})
  RETURN item { .id, .name, .iconPath } AS item ORDER BY slot
`;

const createChallenge = `
  UNWIND range(0, size($ids) - 1) AS slot
  MATCH (item:Item {id: $ids[slot]})
  WITH collect({item: item, slot: slot}) AS offers, count(DISTINCT item) AS distinctItems
  WHERE size(offers) = 7 AND distinctItems = 7
  CREATE (challenge:Challenge {
    id: $id, type: $type, title: $title, date: date($date), createdAt: datetime()
  })
  WITH challenge, offers
  UNWIND offers AS offer
  WITH challenge, offer.slot AS slot, offer.item AS item
  CREATE (challenge)-[relationship:OFFERS {slot: slot}]->(item)
  RETURN count(relationship) AS count
`;

const graphTimeout = { timeout: 3500 };

export class DailyChallengeLimitError extends Error {}
export type CreationQuota = { key: string; pruneBefore: string };

type ChallengeItem = Item & { slot: number };
export type Challenge = { id: string; type: 'daily' | 'custom'; title: string; date: string | null; items: ChallengeItem[] };

export function itemIconPath(id: string): string {
  return `/icons/${id.replace(':', '_')}.png`;
}

function publicItem<T extends Item>(item: T): T {
  return { ...item, iconPath: itemIconPath(item.id) };
}

export class GraphRepository {
  private catalog?: { expires: number; data: ReturnType<GraphRepository['loadCatalog']> };

  constructor(private readonly driver: Driver) {}

  async ensureChallengeConstraint() {
    await this.driver.executeQuery(
      'CREATE CONSTRAINT challenge_id IF NOT EXISTS FOR (challenge:Challenge) REQUIRE challenge.id IS UNIQUE',
      {}, { database: 'neo4j', transactionConfig: graphTimeout },
    );
    await this.driver.executeQuery(
      'CREATE CONSTRAINT custom_challenge_quota_key IF NOT EXISTS FOR (q:CustomChallengeQuota) REQUIRE q.key IS UNIQUE',
      {}, { database: 'neo4j', transactionConfig: graphTimeout },
    );
  }

  async items(ids: string[]): Promise<Item[]> {
    const { records } = await this.driver.executeQuery(itemsById, { ids },
      { ...database, transactionConfig: graphTimeout });
    return records.map(record => publicItem(record.get('item')));
  }

  async search(query: string): Promise<Item[]> {
    const { records } = await this.driver.executeQuery(`
      MATCH (item:Item)
      WHERE item.iconPath IS NOT NULL
      WITH item, toLower(item.name) AS name, toLower(item.id) AS id
      WHERE name CONTAINS $query OR id CONTAINS $query
      WITH item, name, id, CASE
        WHEN name = $query OR id = $query THEN 0
        WHEN name STARTS WITH $query OR id STARTS WITH $query THEN 1
        ELSE 2 END AS rank
      RETURN item { .id, .name, .iconPath } AS item
      ORDER BY rank, name, id LIMIT 40
    `, { query: query.trim().toLowerCase() }, { ...database, transactionConfig: graphTimeout });
    return records.map(record => publicItem(record.get('item')));
  }

  async create(id: string, ids: string[], date: string | null = null, quota?: CreationQuota): Promise<'created' | 'invalid' | 'collision'> {
    if (ids.length !== 7 || new Set(ids).size !== 7) return 'invalid';
    const type = date ? 'daily' : 'custom';
    const title = date ? 'Daily Crafting Challenge' : 'Custom Crafting Challenge';
    const session = this.driver.session({ database: 'neo4j' });
    try {
      return await session.executeWrite(async tx => {
        const { records: [record] } = await tx.run(createChallenge, { id, ids, type, title, date });
        const count = record.get('count');
        if (count === 0) return 'invalid';
        if (count !== 7) throw new Error('Challenge did not create seven offers');
        if (quota) {
          // Updating the property from its own value takes a Neo4j write lock.
          // Refusing the 11th creation rolls back its offers and the increment together.
          const { records: [counter] } = await tx.run(`
            MERGE (q:CustomChallengeQuota {key: $key})
            ON CREATE SET q.count = 0
            SET q.count = q.count + 1
            RETURN q.count AS count
          `, { key: quota.key });
          const createdToday = counter.get('count');
          if (createdToday > 10) throw new DailyChallengeLimitError();
          if (createdToday === 1) {
            await tx.run(`
              MATCH (q:CustomChallengeQuota) WHERE q.key < $pruneBefore
              WITH q ORDER BY q.key LIMIT 100
              DELETE q
            `, { pruneBefore: quota.pruneBefore });
          }
        }
        return 'created';
      }, graphTimeout);
    } catch (error) {
      if (error instanceof Neo4jError && error.code === 'Neo.ClientError.Schema.ConstraintValidationFailed') {
        return 'collision';
      }
      throw error;
    } finally {
      await session.close();
    }
  }

  recipeCatalog() {
    if (this.catalog && this.catalog.expires > Date.now()) return this.catalog.data;
    const data = this.loadCatalog();
    this.catalog = { data, expires: Date.now() + 60_000 };
    void data.catch(() => {
      if (this.catalog?.data === data) this.catalog = undefined;
    });
    return data;
  }

  private async loadCatalog() {
    const [recipes, { records }] = await Promise.all([
      this.recipes(),
      this.driver.executeQuery(
        'MATCH (item:Item) WHERE item.iconPath IS NOT NULL RETURN item { .id, .name, .iconPath } AS item',
        {}, { ...database, transactionConfig: graphTimeout },
      ),
    ]);
    const items = records.map(record => record.get('item') as Item)
      .filter(item => item.iconPath === itemIconPath(item.id).slice(1))
      .map(publicItem);
    return { recipes, items };
  }

  async ping() {
    await this.driver.executeQuery('RETURN 1', {}, database);
  }

  async challenge(id: string): Promise<Challenge | null> {
    const { records: [record] } = await this.driver.executeQuery(loadChallenge, { id },
      { ...database, transactionConfig: graphTimeout });
    if (!record) return null;
    const offers: ChallengeItem[] = record.get('items');
    if (offers.length !== 7 || new Set(offers.map(item => item.id)).size !== 7 ||
        offers.some((item, index) => item.slot !== index)) {
      throw new Error(`Invalid offers for challenge ${id}`);
    }
    return {
      id: record.get('id'), type: record.get('type'), title: record.get('title'), date: record.get('date'),
      items: offers.map(publicItem),
    };
  }

  async recipes() {
    const [tags, { records }] = await Promise.all([
      this.tagMembers(),
      this.driver.executeQuery(loadRecipes, {}, { ...database, transactionConfig: graphTimeout }),
    ]);
    return records.map(record => {
      const recipe: GraphRecipe = record.get('recipe');
      recipe.result = publicItem(recipe.result);
      return compileRecipe(recipe, tags);
    });
  }

  private async tagMembers(): Promise<Map<string, string[]>> {
    const { records } = await this.driver.executeQuery(loadTags, {}, { ...database, transactionConfig: graphTimeout });
    return new Map(records.map(record => [record.get('id'), record.get('members')]));
  }
}
