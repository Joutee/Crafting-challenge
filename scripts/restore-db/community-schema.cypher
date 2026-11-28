// Uniqueness equivalents of the three Enterprise NODE KEY constraints in the source dump.
CREATE CONSTRAINT item_id_unique IF NOT EXISTS
FOR (item:Item) REQUIRE item.id IS UNIQUE;
CREATE CONSTRAINT recipe_id_unique IF NOT EXISTS
FOR (recipe:Recipe) REQUIRE recipe.id IS UNIQUE;
CREATE CONSTRAINT ingredient_group_id_unique IF NOT EXISTS
FOR (group:IngredientGroup) REQUIRE group.id IS UNIQUE;
