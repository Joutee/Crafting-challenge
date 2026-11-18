"""Independently validate the serialized CSVs, raw sources, graph and PNG bytes."""
import argparse
from collections import Counter, defaultdict
import csv
import hashlib
import json
from pathlib import Path
import re

from PIL import Image

from common import (EXPECTED_COUNTS, ROOT, SCHEMAS, SUPPORTED, VERSION,
                    icon_filename, item_id, load_json, mcmeta_root,
                    paths, sha256, source_definitions, verify_extracted_sources,
                    verify_sources, write_json)


def require(condition, message):
    if not condition:
        raise ValueError(message)


def comparison_json(value):
    """Ignore object key order while preserving arrays and scalar JSON types.

    Python equality would incorrectly treat true == 1 and 60.0 == 60.
    """
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False)


def read_csv(path):
    with path.open(encoding="utf-8", newline="") as handle:
        reader = csv.DictReader(handle, strict=True)
        require(reader.fieldnames == SCHEMAS[path.name], f"{path.name}: incorrect CSV header {reader.fieldnames}")
        rows = list(reader)
    require(all(set(row) == set(SCHEMAS[path.name]) and all(value is not None for value in row.values())
                for row in rows), f"{path.name}: malformed CSV row")
    keys = SCHEMAS[path.name][:2] if path.name.startswith("recipe_") or path.name == "group_members.csv" else ["id"]
    values = [tuple(row[key] for key in keys) for row in rows]
    require(values == sorted(values), f"{path.name}: rows are not deterministically sorted")
    require(len(values) == len(set(values)), f"{path.name}: duplicate node/relationship keys")
    return rows


def inspect_icon(path, identifier):
    try:
        with Image.open(path) as picture:
            require(picture.format == "PNG", f"{identifier}: file is not PNG")
            picture.verify()
        with Image.open(path) as picture:
            picture.load()
            require(picture.size == (64, 64), f"{identifier}: icon size is {picture.size}, expected (64, 64)")
            transparent = picture.convert("RGBA").getchannel("A").getbbox() is None
            require(not transparent or identifier == "minecraft:air", f"{identifier}: unexpectedly empty icon")
            return {"width": 64, "height": 64, "fullyTransparent": transparent}
    except Exception as error:
        raise ValueError(f"{path}: {error}") from error


def reference_tags(definitions, items):
    """Independent topological expansion, separate from the transformer's DFS."""
    direct, dependencies = {}, {}
    for identifier, (_, tag) in definitions.items():
        require(isinstance(tag, dict) and isinstance(tag.get("values"), list), f"Invalid tag {identifier}")
        require(all(isinstance(value, str) for value in tag["values"]), f"Invalid tag entry in {identifier}")
        direct[identifier] = {item_id(value) for value in tag["values"] if not value.startswith("#")}
        dependencies[identifier] = {item_id(value[1:]) for value in tag["values"] if value.startswith("#")}
        require(direct[identifier] <= items, f"Tag {identifier}: unknown items {direct[identifier] - items}")
        require(dependencies[identifier] <= definitions.keys(), f"Tag {identifier}: missing tag reference")
    pending, resolved = set(definitions), {}
    while pending:
        ready = sorted(identifier for identifier in pending if dependencies[identifier] <= resolved.keys())
        require(ready, f"Cyclic item tags: {sorted(pending)}")
        for identifier in ready:
            resolved[identifier] = direct[identifier].union(*(resolved[dep] for dep in dependencies[identifier]))
            pending.remove(identifier)
    return resolved


def reference_recipes(sources, tags, items):
    """Derive expected edges from source positions, without transformer helpers."""
    item_inputs, group_inputs, outputs, generated = {}, {}, {}, {}

    def target(value):
        if isinstance(value, str):
            if value.startswith("#"):
                identifier = item_id(value[1:])
                require(identifier in tags, f"Unknown recipe tag: {value}")
                return "group", identifier
            identifier = item_id(value)
            require(identifier in items, f"Unknown recipe item: {value}")
            return "item", identifier
        require(isinstance(value, list) and value, f"Invalid ingredient: {value!r}")
        members = set()
        for member in value:
            require(isinstance(member, str), f"Invalid alternative: {member!r}")
            kind, identifier = target(member)
            members.update(tags[identifier] if kind == "group" else [identifier])
        require(members, "Empty alternatives")
        # Use the exact canonical representation specified by the dataset contract.
        serialized = json.dumps(sorted(set(members)), ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        identifier = "generated:alternatives_" + hashlib.sha256(serialized).hexdigest()
        generated[identifier] = members
        return "group", identifier

    for identifier, (_, recipe) in sources.items():
        if recipe["type"] not in SUPPORTED:
            continue
        if recipe["type"] == "minecraft:crafting_shaped":
            ingredients = [recipe["key"][symbol] for row in recipe["pattern"] for symbol in row if symbol != " "]
        else:
            ingredients = recipe["ingredients"]
        for ingredient in ingredients:
            kind, destination = target(ingredient)
            edges = item_inputs if kind == "item" else group_inputs
            edge = identifier, destination
            edges[edge] = edges.get(edge, 0) + 1
        result = recipe["result"]
        outputs[(identifier, item_id(result["id"]))] = (result.get("count", 1), result.get("components", {}))
    return item_inputs, group_inputs, outputs, generated


def validate(root=ROOT):
    raw, processed, reports = paths(root)
    report = {"minecraftVersion": VERSION, "success": False, "stage": "validate",
              "counts": {}, "expectedCounts": EXPECTED_COUNTS, "checks": [], "errors": []}
    report_path = reports / "validation_report.json"
    write_json(report_path, report)  # Never leave an earlier success report during a new run.

    def check(name, action):
        try:
            detail = action()
            report["checks"].append({"name": name, "success": True, "details": detail})
            return True
        except Exception as error:
            message = f"{name}: {error}"
            report["checks"].append({"name": name, "success": False, "error": str(error)})
            report["errors"].append(message)
            return False

    tables = {}
    for name in SCHEMAS:
        path = (reports if name == "skipped_recipes.csv" else processed) / name

        def load_table(name=name, path=path):
            tables[name] = read_csv(path)
            count = len(tables[name])
            report["counts"][name] = count
            return {"rows": count, "header": SCHEMAS[name]}

        check(f"CSV roundtrip, schema, uniqueness, sorting: {name}", load_table)
        if name in tables:
            check(f"Expected count: {name}", lambda name=name: require(
                len(tables[name]) == EXPECTED_COUNTS[name],
                f"actual={len(tables[name])}, expected={EXPECTED_COUNTS[name]}"))

    raw_ok = check("Raw download provenance (URLs, version, SHA-256, size)", lambda: verify_sources(raw))
    if raw_ok:
        raw_ok = check("Extracted sources equal original ZIP bytes", lambda: verify_extracted_sources(raw))

    def validate_graph():
        items = {row["id"] for row in tables["items.csv"]}
        recipes = {row["id"] for row in tables["recipes.csv"]}
        groups = {row["id"] for row in tables["ingredient_groups.csv"]}
        for filename, start_field, starts, end_field, ends in (
                ("recipe_item_inputs.csv", "recipeId", recipes, "itemId", items),
                ("recipe_group_inputs.csv", "recipeId", recipes, "groupId", groups),
                ("recipe_outputs.csv", "recipeId", recipes, "itemId", items),
                ("group_members.csv", "groupId", groups, "itemId", items)):
            for row in tables[filename]:
                require(row[start_field] in starts and row[end_field] in ends,
                        f"{filename}: missing endpoint under correct label: {row}")
                if "quantity" in row:
                    require(re.fullmatch(r"[1-9][0-9]*", row["quantity"]), f"{filename}: invalid quantity {row}")
        for row in tables["items.csv"]:
            require(re.fullmatch(r"[1-9][0-9]*", row["stackSize"]), f"Invalid stackSize: {row}")
        actual_members = Counter(row["groupId"] for row in tables["group_members.csv"])
        for row in tables["ingredient_groups.csv"]:
            require(re.fullmatch(r"0|[1-9][0-9]*", row["memberCount"]), f"Invalid memberCount: {row}")
            require(int(row["memberCount"]) == actual_members[row["id"]], f"Incorrect memberCount: {row}")
            require(row["kind"] in {"tag", "alternatives"}, f"Invalid group kind: {row}")
            require(row["sourceTag"] == (row["id"] if row["kind"] == "tag" else ""), f"Invalid sourceTag: {row}")
        return {"relationshipEndpoints": "labels and IDs verified", "quantities": "positive integers"}

    if len(tables) == len(SCHEMAS):
        check("Graph endpoints, quantities and group memberCount", validate_graph)

    def validate_sources():
        version = load_json(mcmeta_root(raw) / "version.json")
        require(version.get("id") == VERSION and version.get("name") == VERSION, "mcmeta version mismatch")
        catalog = load_json(raw / "items_catalog.json")
        registry = [item_id(value) for value in load_json(raw / "registries.json")["item"]]
        catalog_ids = [item_id(row["name"]) for row in catalog]
        require(len(catalog_ids) == len(set(catalog_ids)), "Duplicate catalog IDs")
        require(len(registry) == len(set(registry)), "Duplicate registry IDs")
        require(set(registry) == set(catalog_ids),
                f"Catalog/registry mismatch: catalog-only={sorted(set(catalog_ids) - set(registry))}, "
                f"registry-only={sorted(set(registry) - set(catalog_ids))}")
        expected_items = {item_id(row["name"]): {"id": item_id(row["name"]), "name": row["displayName"],
                         "stackSize": str(row["stackSize"]), "iconPath": "icons/" + icon_filename(item_id(row["name"])),
                         "minecraftVersion": VERSION} for row in catalog}
        require({row["id"]: row for row in tables["items.csv"]} == expected_items,
                "Serialized items differ from the full source catalog")
        report["counts"]["registryItems"] = len(registry)
        sources = source_definitions(raw, "recipe")
        definitions = source_definitions(raw, "tags/item")
        tags = reference_tags(definitions, set(catalog_ids))
        imported = {identifier: (path, recipe) for identifier, (path, recipe) in sources.items() if recipe["type"] in SUPPORTED}
        require(set(imported) == {row["id"] for row in tables["recipes.csv"]}, "Supported recipe set differs from source")
        for row in tables["recipes.csv"]:
            path, recipe = imported[row["id"]]
            require(comparison_json(json.loads(row["sourceJson"])) == comparison_json(recipe),
                    f"{row['id']}: sourceJson differs (including arrays/pattern and scalar types)")
            require((row["type"], row["category"], row["recipeGroup"], row["minecraftVersion"], row["sourcePath"]) ==
                    (recipe["type"], recipe.get("category", ""), recipe.get("group", ""), VERSION, path),
                    f"{row['id']}: incorrect recipe metadata")
        skipped = {identifier: (path, recipe["type"]) for identifier, (path, recipe) in sources.items() if recipe["type"] not in SUPPORTED}
        require({row["id"]: (row["sourcePath"], row["type"]) for row in tables["skipped_recipes.csv"]} == skipped,
                "Skipped recipe IDs, paths or exact types differ from source")
        require(all(row["reason"].strip() for row in tables["skipped_recipes.csv"]), "Missing skip reason")
        reference_item, reference_group, reference_output, generated = reference_recipes(sources, tags, set(catalog_ids))
        for filename, field, expected in (("recipe_item_inputs.csv", "itemId", reference_item),
                                          ("recipe_group_inputs.csv", "groupId", reference_group)):
            actual = {(row["recipeId"], row[field]): int(row["quantity"]) for row in tables[filename]}
            require(actual == expected, f"{filename}: ingredient targets/quantities differ from source positions")
        actual_outputs = {(row["recipeId"], row["itemId"]): (int(row["quantity"]), comparison_json(json.loads(row["componentsJson"])))
                          for row in tables["recipe_outputs.csv"]}
        expected_outputs = {key: (quantity, comparison_json(components))
                            for key, (quantity, components) in reference_output.items()}
        require(actual_outputs == expected_outputs, "Recipe output IDs/counts/components differ from original result")
        expected_groups = {identifier: ("tag", identifier, len(members)) for identifier, members in tags.items()}
        expected_groups.update({identifier: ("alternatives", "", len(members)) for identifier, members in generated.items()})
        require({row["id"]: (row["kind"], row["sourceTag"], int(row["memberCount"]))
                 for row in tables["ingredient_groups.csv"]} == expected_groups, "Group definitions differ from original tags/alternatives")
        expected_members = {(group, member) for group, members in (tags | generated).items() for member in members}
        require({(row["groupId"], row["itemId"]) for row in tables["group_members.csv"]} == expected_members,
                "Group members differ from independently flattened source")
        counts = {"sourceRecipes": len(sources), "shapedRecipes": sum(r["type"] == "minecraft:crafting_shaped" for _, r in imported.values()),
                  "shapelessRecipes": sum(r["type"] == "minecraft:crafting_shapeless" for _, r in imported.values()),
                  "tagGroups": len(tags), "alternativeGroups": len(generated),
                  "tagMemberships": sum(map(len, tags.values())), "alternativeMemberships": sum(map(len, generated.values()))}
        report["counts"].update(counts)
        expected = {"sourceRecipes": 1370, "shapedRecipes": 655, "shapelessRecipes": 277,
                    "tagGroups": 173, "alternativeGroups": 57, "tagMemberships": 1602, "alternativeMemberships": 741}
        require(counts == expected, f"Detailed counts differ: actual={counts}, expected={expected}")
        stew = sorted(identifier for identifier, (_, recipe) in imported.items()
                      if recipe["result"]["id"] == "minecraft:suspicious_stew" and "components" in recipe["result"])
        require(len(stew) == 16, f"Expected 16 suspicious stew component recipes, got {len(stew)}")
        report["counts"]["suspiciousStewComponentRecipes"] = len(stew)
        report["suspiciousStewRecipes"] = stew
        report["skippedTypes"] = dict(sorted(Counter(row["type"] for row in tables["skipped_recipes.csv"]).items()))
        return {"catalogRegistryEqual": True, "tagsFullyResolved": True,
                "allSupportedRecipesPreserved": True, "allInputsAndComponentsEqualSource": True, **counts}

    if raw_ok and len(tables) == len(SCHEMAS):
        check("Independent source comparison (catalog, tags, recipes, JSON, components)", validate_sources)

    def validate_examples():
        item_inputs = defaultdict(dict)
        group_inputs = defaultdict(dict)
        outputs = defaultdict(dict)
        members = defaultdict(set)
        for row in tables["recipe_item_inputs.csv"]:
            item_inputs[row["recipeId"]][row["itemId"]] = int(row["quantity"])
        for row in tables["recipe_group_inputs.csv"]:
            group_inputs[row["recipeId"]][row["groupId"]] = int(row["quantity"])
        for row in tables["recipe_outputs.csv"]:
            outputs[row["recipeId"]][row["itemId"]] = int(row["quantity"])
        for row in tables["group_members.csv"]:
            members[row["groupId"]].add(row["itemId"])
        torch_groups = group_inputs["minecraft:torch"]
        require(len(torch_groups) == 1, "torch must require one alternatives group")
        torch_group = next(iter(torch_groups))
        require(torch_group.startswith("generated:alternatives_") and
                members[torch_group] == {"minecraft:coal", "minecraft:charcoal"}, "Incorrect torch alternatives")
        cases = {
            "minecraft:shield": ({"minecraft:iron_ingot": 1}, {"minecraft:wooden_tool_materials": 6}, {"minecraft:shield": 1}),
            "minecraft:stick": ({}, {"minecraft:planks": 2}, {"minecraft:stick": 4}),
            "minecraft:oak_planks": ({}, {"minecraft:oak_logs": 1}, {"minecraft:oak_planks": 4}),
            "minecraft:torch": ({"minecraft:stick": 1}, {torch_group: 1}, {"minecraft:torch": 4}),
        }
        for identifier, expected in cases.items():
            require((item_inputs[identifier], group_inputs[identifier], outputs[identifier]) == expected,
                    f"Incorrect semantic example: {identifier}")
        require(members["minecraft:oak_logs"] == {"minecraft:oak_log", "minecraft:oak_wood",
                "minecraft:stripped_oak_log", "minecraft:stripped_oak_wood"}, "Incorrect oak_logs membership")
        return list(cases)

    if len(tables) == len(SCHEMAS):
        check("Semantic examples: shield, stick, oak_planks, torch", validate_examples)

    def validate_icons():
        rows = tables["items.csv"]
        manifest = load_json(raw / "icon_ids.json")
        require(isinstance(manifest, list) and all(isinstance(value, str) for value in manifest), "Incorrect icon manifest format")
        require(len(manifest) == len(set(manifest)), "Duplicate icon manifest IDs")
        expected_paths = {"icons/" + icon_filename(row["id"]) for row in rows}
        actual_paths = {path.relative_to(processed).as_posix() for path in (processed / "icons").rglob("*") if path.is_file()}
        require(actual_paths == expected_paths, "Processed icons must match the full catalog exactly (no unknown helper)")
        errors, transparent = [], []
        for row in rows:
            try:
                identifier = row["id"]
                expected_path = "icons/" + icon_filename(identifier)
                require(identifier in manifest and identifier != "canUse:unknown", f"{identifier}: missing manifest ID")
                require(row["iconPath"] == expected_path, f"{identifier}: incorrect relative iconPath")
                path = processed / expected_path
                detail = inspect_icon(path, identifier)
                require(sha256(path) == sha256(raw / "icon_archive" / icon_filename(identifier)),
                        f"{identifier}: icon differs from source PNG")
                if detail["fullyTransparent"]:
                    transparent.append(identifier)
            except Exception as error:
                errors.append(str(error))
        report["counts"]["icons"] = len(actual_paths)
        report["transparentIcons"] = transparent
        require(not errors, "\n".join(errors))
        require(len(actual_paths) == 1385, f"Expected 1385 icons, got {len(actual_paths)}")
        return {"pngFiles": len(actual_paths), "size": [64, 64], "fullyTransparent": transparent}

    if "items.csv" in tables and raw_ok:
        check("Every icon: catalog mapping, readable PNG, dimensions, alpha, source bytes", validate_icons)
    report["success"] = not report["errors"]
    write_json(report_path, report)
    print(f"Validation {'PASSED' if report['success'] else 'FAILED'}: {len(report['checks'])} checks, {len(report['errors'])} errors", flush=True)
    for error in report["errors"]:
        print(error, flush=True)
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=ROOT)
    args = parser.parse_args()
    raise SystemExit(0 if validate(args.root)["success"] else 1)


if __name__ == "__main__":
    main()
