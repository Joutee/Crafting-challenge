CREATE CONSTRAINT challenge_id IF NOT EXISTS
FOR (challenge:Challenge) REQUIRE challenge.id IS UNIQUE;

CREATE CONSTRAINT challenge_type_date IF NOT EXISTS
FOR (challenge:Challenge) REQUIRE (challenge.type, challenge.date) IS UNIQUE;

WITH [
  'minecraft:oak_planks', 'minecraft:stick', 'minecraft:iron_ingot',
  'minecraft:string', 'minecraft:coal', 'minecraft:cobblestone', 'minecraft:redstone'
] AS ids
UNWIND range(0, size(ids) - 1) AS slot
OPTIONAL MATCH (item:Item {id: ids[slot]})
WITH collect({slot: slot, item: item}) AS offers
// Assert before writing, including missing or duplicated Item nodes.
WITH offers, CASE WHEN size(offers) = 7 AND all(offer IN offers WHERE offer.item IS NOT NULL)
  THEN 7 ELSE 1 / (size(offers) - size(offers)) END AS expected
MERGE (challenge:Challenge {id: 'daily-seed-001'})
SET challenge.type = 'daily', challenge.title = 'Daily Crafting Challenge',
    challenge.date = date('2026-11-28')
WITH challenge, offers, expected
OPTIONAL MATCH (challenge)-[previous:OFFERS]->(target)
WHERE none(offer IN offers WHERE previous.slot = offer.slot AND target = offer.item)
DELETE previous
WITH DISTINCT challenge, offers, expected
UNWIND offers AS offer
WITH challenge, offer.item AS item, offer.slot AS slot, expected
MERGE (challenge)-[:OFFERS {slot: slot}]->(item)
WITH DISTINCT challenge, expected
MATCH (challenge)-[relation:OFFERS]->(item)
WITH challenge, expected, count(relation) AS total, count(DISTINCT item) AS distinctItems
RETURN challenge.id AS challengeId,
  CASE WHEN total = expected AND distinctItems = expected
    THEN total ELSE 1 / (total - total) END AS offerCount;
