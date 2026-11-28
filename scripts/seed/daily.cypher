CREATE CONSTRAINT challenge_id IF NOT EXISTS
FOR (challenge:Challenge) REQUIRE challenge.id IS UNIQUE;

CREATE CONSTRAINT challenge_type_date IF NOT EXISTS
FOR (challenge:Challenge) REQUIRE (challenge.type, challenge.date) IS UNIQUE;

WITH [
  'minecraft:oak_planks', 'minecraft:stick', 'minecraft:iron_ingot',
  'minecraft:string', 'minecraft:coal', 'minecraft:cobblestone', 'minecraft:redstone'
] AS ids
MATCH (item:Item) WHERE item.id IN ids
WITH collect(item) AS offers, count(DISTINCT item.id) AS distinctIds
// Assert before writing, including missing or duplicated Item nodes.
WITH offers, CASE WHEN size(offers) = 7 AND distinctIds = 7
  THEN 7 ELSE 1 / (size(offers) - size(offers)) END AS expected
MERGE (challenge:Challenge {id: 'daily-seed-001'})
SET challenge.type = 'daily', challenge.title = 'Daily Crafting Challenge',
    challenge.date = date('2026-11-28')
WITH challenge, offers, expected
OPTIONAL MATCH (challenge)-[previous:OFFERS]->(target)
WITH challenge, offers, expected, target, collect(previous) AS existing
FOREACH (edge IN CASE WHEN target IN offers THEN tail(existing) ELSE existing END | DELETE edge)
WITH DISTINCT challenge, offers, expected
UNWIND offers AS item
MERGE (challenge)-[offer:OFFERS]->(item)
REMOVE offer.slot
WITH DISTINCT challenge, expected
MATCH (challenge)-[relation:OFFERS]->(item)
WITH challenge, expected, count(relation) AS total, count(DISTINCT item) AS distinctItems
RETURN challenge.id AS challengeId,
  CASE WHEN total = expected AND distinctItems = expected
    THEN total ELSE 1 / (total - total) END AS offerCount;
