MATCH (item:Item) RETURN count(item) AS items;
MATCH (recipe:Recipe) RETURN recipe.shaped AS shaped, count(*) AS recipes ORDER BY shaped;
MATCH (group:IngredientGroup) RETURN count(group) AS ingredientGroups;
MATCH ()-[relation]->() RETURN type(relation) AS relationship, count(relation) AS total ORDER BY relationship;
MATCH (recipe:Recipe {id: 'minecraft:iron_pickaxe'})-[need:REQUIRES]->(ingredient)
RETURN ingredient.id AS ingredient, need.quantity AS quantity, need.positions AS positions ORDER BY positions[0];
