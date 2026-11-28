MATCH (item:Item) RETURN count(item) AS items;
MATCH (recipe:Recipe) RETURN count(recipe) AS recipes, count(recipe.sourceJson) AS withSourceJson;
MATCH (group:IngredientGroup) RETURN count(group) AS ingredientGroups;
MATCH ()-[relation]->() RETURN type(relation) AS relationship, count(relation) AS total ORDER BY relationship;
MATCH (recipe:Recipe {id: 'minecraft:iron_pickaxe'}) RETURN recipe.sourceJson AS sampleSourceJson;
