"""Transform vanilla 1.21.4 sources into ordinary deterministic graph CSVs."""
import argparse
from collections import Counter
import hashlib
from pathlib import Path
import shutil
import tempfile

from common import (ROOT, SUPPORTED, VERSION, compact_json, icon_filename, item_id,
                    load_json, paths, positive_integer, source_definitions,
                    verify_extracted_sources, verify_sources, write_csv, write_json)


def resolve_tags(definitions, items):
    resolved = {}
    visiting = []

    def visit(identifier):
        if identifier in resolved:
            return resolved[identifier]
        if identifier in visiting:
            raise ValueError("Item tag cycle: " + " -> ".join(visiting + [identifier]))
        if identifier not in definitions:
            raise ValueError(f"Missing item tag {identifier}; referenced by {visiting}")
        tag = definitions[identifier]
        if not isinstance(tag, dict) or not isinstance(tag.get("values"), list):
            raise ValueError(f"Tag {identifier}: expected object with values array")
        visiting.append(identifier)
        members = set()
        for value in tag["values"]:
            if not isinstance(value, str) or not value:
                raise ValueError(f"Tag {identifier}: unsupported member {value!r}")
            if value.startswith("#"):
                members.update(visit(item_id(value[1:])))
            else:
                member = item_id(value)
                if member not in items:
                    raise ValueError(f"Tag {identifier}: unknown item {member}")
                members.add(member)
        visiting.pop()
        resolved[identifier] = members
        return members

    for identifier in sorted(definitions):
        visit(identifier)
    return resolved


class RecipeTransformer:
    def __init__(self, items, tags):
        self.items = items
        self.tags = tags
        self.alternatives = {}

    def ingredient(self, value):
        if isinstance(value, str):
            if value.startswith("#"):
                identifier = item_id(value[1:])
                if identifier not in self.tags:
                    raise ValueError(f"Unknown ingredient tag: {value}")
                return "group", identifier
            identifier = item_id(value)
            if identifier not in self.items:
                raise ValueError(f"Unknown ingredient item: {value}")
            return "item", identifier
        if not isinstance(value, list) or not value:
            raise ValueError(f"Invalid 1.21.4 ingredient: {value!r}")
        members = set()
        for alternative in value:
            if not isinstance(alternative, str):
                raise ValueError(f"Alternative must be an item/tag string: {alternative!r}")
            kind, identifier = self.ingredient(alternative)
            members.update({identifier} if kind == "item" else self.tags[identifier])
        if not members:
            raise ValueError(f"Ingredient alternatives resolve to an empty set: {value!r}")
        serialized = compact_json(sorted(members)).encode("utf-8")
        identifier = "generated:alternatives_" + hashlib.sha256(serialized).hexdigest()
        self.alternatives[identifier] = members
        return "group", identifier

    def parse(self, identifier, recipe):
        try:
            return self._parse(recipe)
        except (ValueError, KeyError, TypeError) as error:
            raise ValueError(f"Recipe {identifier}: {error}") from error

    def _parse(self, recipe):
        inputs = Counter()
        if recipe.get("type") == "minecraft:crafting_shaped":
            pattern, key = recipe.get("pattern"), recipe.get("key")
            if (not isinstance(pattern, list) or not 1 <= len(pattern) <= 3
                    or any(not isinstance(row, str) or not 1 <= len(row) <= 3 for row in pattern)
                    or len({len(row) for row in pattern}) != 1):
                raise ValueError("pattern must be a rectangular 1..3 by 1..3 array of strings")
            if not isinstance(key, dict) or any(len(symbol) != 1 or symbol == " " for symbol in key):
                raise ValueError("key must map single non-space symbols to ingredients")
            occurrences = Counter(symbol for row in pattern for symbol in row if symbol != " ")
            if not occurrences or set(occurrences) != set(key):
                raise ValueError(f"pattern/key mismatch: symbols={sorted(occurrences)}, key={sorted(key)}")
            for symbol, quantity in occurrences.items():
                inputs[self.ingredient(key[symbol])] += quantity
        elif recipe.get("type") == "minecraft:crafting_shapeless":
            ingredients = recipe.get("ingredients")
            if not isinstance(ingredients, list) or not 1 <= len(ingredients) <= 9:
                raise ValueError("ingredients must contain 1..9 simultaneous ingredients")
            for ingredient in ingredients:
                inputs[self.ingredient(ingredient)] += 1
        else:
            raise ValueError(f"Unsupported recipe type: {recipe.get('type')!r}")
        result = recipe.get("result")
        if not isinstance(result, dict):
            raise ValueError("result must be an object with id and optional count/components")
        output = item_id(result.get("id"))
        if output not in self.items:
            raise ValueError(f"Unknown output item: {output}")
        quantity = positive_integer(result.get("count", 1), "result.count")
        components = result.get("components", {})
        if not isinstance(components, dict):
            raise ValueError("result.components must be a JSON object")
        compact_json(components)
        for field in ("category", "group"):
            if field in recipe and not isinstance(recipe[field], str):
                raise ValueError(f"{field} must be a string")
        return inputs, (output, quantity, components)


def catalog_items(raw):
    catalog = load_json(raw / "items_catalog.json")
    registry = load_json(raw / "registries.json")
    if not isinstance(catalog, list) or not isinstance(registry.get("item"), list):
        raise ValueError("Expected item catalog array and registry.item array")
    items = {}
    for entry in catalog:
        identifier = item_id(entry["name"])
        if identifier in items:
            raise ValueError(f"Duplicate catalog item: {identifier}")
        if not isinstance(entry.get("displayName"), str) or not entry["displayName"]:
            raise ValueError(f"{identifier}: missing displayName")
        positive_integer(entry.get("stackSize"), f"{identifier}.stackSize")
        items[identifier] = entry
    registry_ids = [item_id(value) for value in registry["item"]]
    if len(registry_ids) != len(set(registry_ids)):
        raise ValueError("Duplicate IDs in item registry")
    if set(items) != set(registry_ids):
        raise ValueError(f"Catalog/registry mismatch: catalog-only={sorted(set(items) - set(registry_ids))}, "
                         f"registry-only={sorted(set(registry_ids) - set(items))}")
    return items


def transform(root=ROOT):
    raw, processed, reports = paths(root)
    verify_sources(raw)
    verify_extracted_sources(raw)
    items = catalog_items(raw)
    tags = resolve_tags({key: value for key, (_, value) in source_definitions(raw, "tags/item").items()}, items)
    transformer = RecipeTransformer(items, tags)
    rows = {name: [] for name in ("items.csv", "recipes.csv", "ingredient_groups.csv",
                                 "recipe_item_inputs.csv", "recipe_group_inputs.csv",
                                 "recipe_outputs.csv", "group_members.csv", "skipped_recipes.csv")}
    for identifier, (source_path, recipe) in source_definitions(raw, "recipe").items():
        if not isinstance(recipe, dict) or not isinstance(recipe.get("type"), str):
            raise ValueError(f"Recipe {identifier} ({source_path}): missing/invalid type")
        if recipe["type"] not in SUPPORTED:
            rows["skipped_recipes.csv"].append({"id": identifier, "sourcePath": source_path,
                                               "type": recipe["type"],
                                               "reason": "Unsupported recipe type; only crafting_shaped and crafting_shapeless are in scope"})
            continue
        try:
            inputs, (output, quantity, components) = transformer.parse(identifier, recipe)
        except ValueError as error:
            raise ValueError(f"{source_path}: {error}") from error
        rows["recipes.csv"].append({"id": identifier, "type": recipe["type"],
                                    "category": recipe.get("category", ""), "recipeGroup": recipe.get("group", ""),
                                    "minecraftVersion": VERSION, "sourcePath": source_path,
                                    "sourceJson": compact_json(recipe)})
        for (kind, target), required in inputs.items():
            name = "recipe_item_inputs.csv" if kind == "item" else "recipe_group_inputs.csv"
            field = "itemId" if kind == "item" else "groupId"
            rows[name].append({"recipeId": identifier, field: target, "quantity": required})
        rows["recipe_outputs.csv"].append({"recipeId": identifier, "itemId": output,
                                           "quantity": quantity, "componentsJson": compact_json(components)})
    for kind, groups in (("tag", tags), ("alternatives", transformer.alternatives)):
        for identifier, members in groups.items():
            rows["ingredient_groups.csv"].append({"id": identifier, "kind": kind,
                                                  "sourceTag": identifier if kind == "tag" else "",
                                                  "memberCount": len(members)})
            rows["group_members.csv"].extend({"groupId": identifier, "itemId": member} for member in members)
    manifest = load_json(raw / "icon_ids.json")
    if not isinstance(manifest, list) or any(not isinstance(value, str) for value in manifest):
        raise ValueError("Icon manifest must be an array of text IDs")
    manifest_ids = set(manifest)
    if len(manifest_ids) != len(manifest) or set(items) - manifest_ids:
        raise ValueError(f"Duplicate icon IDs or missing icons in manifest: {sorted(set(items) - manifest_ids)}")
    # Publish only after every supported recipe and required icon is accounted for.
    processed.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=processed.parent, prefix=".transform-") as temporary:
        staging = Path(temporary) / "output"
        (staging / "icons").mkdir(parents=True)
        for identifier, entry in items.items():
            filename = icon_filename(identifier)
            source = raw / "icon_archive" / filename
            if not source.is_file():
                raise ValueError(f"Missing icon for {identifier}: {source}")
            shutil.copyfile(source, staging / "icons" / filename)
            rows["items.csv"].append({"id": identifier, "name": entry["displayName"],
                                      "stackSize": entry["stackSize"], "iconPath": "icons/" + filename,
                                      "minecraftVersion": VERSION})
        for name, values in rows.items():
            if name != "skipped_recipes.csv":
                write_csv(staging / name, values)
        if processed.exists():
            shutil.rmtree(processed)
        staging.replace(processed)
    write_csv(reports / "skipped_recipes.csv", rows["skipped_recipes.csv"])
    for name, values in rows.items():
        print(f"{name}: {len(values)}", flush=True)
    return {name: len(values) for name, values in rows.items()}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=ROOT)
    args = parser.parse_args()
    try:
        transform(args.root)
    except Exception as error:
        _, _, reports = paths(args.root)
        write_json(reports / "validation_report.json", {"minecraftVersion": VERSION, "success": False,
                   "stage": "transform", "errors": [str(error)]})
        parser.exit(1, f"Transformation failed: {error}\n")


if __name__ == "__main__":
    main()
