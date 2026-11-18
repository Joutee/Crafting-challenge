"""Behavioral tests; all fixtures stay in temporary directories."""
import hashlib
import contextlib
import io
import json
import shutil
import subprocess
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path

from transform_data import RecipeTransformer, resolve_tags
from validate_data import validate, inspect_icon
from PIL import Image
from common import ROOT, SOURCES, VERSION, paths, sha256, write_json
from download_data import download, extract_archive


class TransformationTests(unittest.TestCase):
    def setUp(self):
        self.items = {"minecraft:oak", "minecraft:coal", "minecraft:charcoal", "minecraft:torch"}
        self.tags = {"minecraft:wood": {"minecraft:oak"}}
        self.transformer = RecipeTransformer(self.items, self.tags)

    def test_shaped_counts_positions_and_preserves_pattern(self):
        recipe = {"type": "minecraft:crafting_shaped", "pattern": ["##", " #"],
                  "key": {"#": "#minecraft:wood"},
                  "result": {"id": "minecraft:torch", "count": 4}}
        inputs, output = self.transformer.parse("minecraft:test", recipe)
        self.assertEqual(inputs, {("group", "minecraft:wood"): 3})
        self.assertEqual(output, ("minecraft:torch", 4, {}))
        self.assertEqual(recipe["pattern"], ["##", " #"])

    def test_shapeless_repeated_items_and_inner_alternatives(self):
        recipe = {"type": "minecraft:crafting_shapeless",
                  "ingredients": ["minecraft:oak", "minecraft:oak",
                                  ["minecraft:coal", "minecraft:charcoal", "minecraft:coal"]],
                  "result": {"id": "minecraft:torch", "components": {"effect": "minecraft:luck"}}}
        inputs, output = self.transformer.parse("minecraft:test", recipe)
        digest = hashlib.sha256(b'["minecraft:charcoal","minecraft:coal"]').hexdigest()
        group = "generated:alternatives_" + digest
        self.assertEqual(inputs, {("item", "minecraft:oak"): 2, ("group", group): 1})
        self.assertEqual(output, ("minecraft:torch", 1, {"effect": "minecraft:luck"}))
        self.assertEqual(self.transformer.alternatives[group], {"minecraft:coal", "minecraft:charcoal"})

    def test_alternative_tags_expand_but_do_not_merge_with_tags(self):
        target = self.transformer.ingredient(["#minecraft:wood", "minecraft:oak"])
        self.assertEqual(target[0], "group")
        self.assertTrue(target[1].startswith("generated:alternatives_"))
        self.assertEqual(self.transformer.alternatives[target[1]], {"minecraft:oak"})

    def test_nested_tags_deduplicate_and_keep_empty_tags(self):
        tags = {"minecraft:a": {"values": ["minecraft:oak"]},
                "minecraft:b": {"values": ["#minecraft:a", "minecraft:oak"]},
                "minecraft:empty": {"values": []}}
        self.assertEqual(resolve_tags(tags, self.items),
                         {"minecraft:a": {"minecraft:oak"}, "minecraft:b": {"minecraft:oak"},
                          "minecraft:empty": set()})

    def test_invalid_tag_references_and_cycles_fail(self):
        for values in (["#minecraft:missing"], ["#minecraft:a"], ["minecraft:missing"]):
            with self.subTest(values=values), self.assertRaises(ValueError):
                resolve_tags({"minecraft:a": {"values": values}}, self.items)

    def test_invalid_supported_recipe_fails(self):
        base = {"type": "minecraft:crafting_shaped", "pattern": ["X"],
                "key": {"X": "minecraft:oak"}, "result": {"id": "minecraft:torch"}}
        patches = [{"pattern": ["Y"]}, {"pattern": ["    "]},
                   {"pattern": ["X", "XX"]}, {"key": {"X": {"item": "minecraft:oak"}}},
                   {"key": {"X": []}}, {"key": {"X": "minecraft:missing"}},
                   {"result": {"id": "minecraft:torch", "count": 0}},
                   {"result": {"id": "minecraft:torch", "count": True}},
                   {"result": {"id": "minecraft:torch", "components": []}}]
        for patch in patches:
            with self.subTest(patch=patch), self.assertRaises(ValueError):
                self.transformer.parse("minecraft:broken", base | patch)


class ValidationTests(unittest.TestCase):
    def test_missing_data_writes_failed_report(self):
        with tempfile.TemporaryDirectory() as temporary:
            with contextlib.redirect_stdout(io.StringIO()):
                report = validate(Path(temporary))
            self.assertFalse(report["success"])
            self.assertTrue(report["errors"])
            saved = json.loads((Path(temporary) / "data/reports/minecraft-1.21.4/validation_report.json").read_text())
            self.assertFalse(saved["success"])

    def test_png_content_dimensions_and_air_exception(self):
        with tempfile.TemporaryDirectory() as temporary:
            path = Path(temporary) / "icon.png"
            Image.new("RGBA", (64, 64)).save(path)
            self.assertTrue(inspect_icon(path, "minecraft:air")["fullyTransparent"])
            with self.assertRaises(ValueError):
                inspect_icon(path, "minecraft:stone")
            Image.new("RGBA", (32, 32), "red").save(path)
            with self.assertRaises(ValueError):
                inspect_icon(path, "minecraft:stone")
            path.write_bytes(b"not a PNG")
            with self.assertRaises(ValueError):
                inspect_icon(path, "minecraft:stone")


class FailurePathTests(unittest.TestCase):
    def test_corrupt_cached_download_is_rejected_before_network(self):
        with tempfile.TemporaryDirectory() as temporary:
            raw, _, _ = paths(temporary)
            raw.mkdir(parents=True)
            path = raw / "items_catalog.json"
            path.write_text("[]")
            entry = {"url": SOURCES[path.name], "minecraftVersion": VERSION,
                     "downloadedAt": "2026-11-17T00:00:00+00:00", "sizeBytes": 2, "sha256": sha256(path)}
            write_json(raw / "sources_manifest.json", {"minecraftVersion": VERSION, "files": {path.name: entry}})
            path.write_text("corrupt")
            with self.assertRaises(ValueError), contextlib.redirect_stdout(io.StringIO()):
                download(Path(temporary))
            self.assertEqual(path.read_text(), "corrupt")

    def test_zip_path_traversal_is_rejected(self):
        with tempfile.TemporaryDirectory() as temporary:
            archive = Path(temporary) / "unsafe.zip"
            with zipfile.ZipFile(archive, "w") as zipped:
                zipped.writestr("../outside.txt", "unsafe")
            with self.assertRaises(ValueError):
                extract_archive(archive, Path(temporary) / "extracted")
            self.assertFalse((Path(temporary) / "outside.txt").exists())

    def test_invalid_supported_recipe_cli_fails_with_source_context(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            raw, _, reports = paths(root)
            raw.mkdir(parents=True)
            write_json(raw / "items_catalog.json", [{"name": "oak", "displayName": "Oak", "stackSize": 64}])
            write_json(raw / "registries.json", {"item": ["oak"]})
            write_json(raw / "icon_ids.json", [])
            with zipfile.ZipFile(raw / "mcmeta.zip", "w") as zipped:
                zipped.writestr("mcmeta-1.21.4-data-json/version.json", json.dumps({"id": VERSION, "name": VERSION}))
                zipped.writestr("mcmeta-1.21.4-data-json/data/minecraft/recipe/broken.json", json.dumps({
                    "type": "minecraft:crafting_shaped", "pattern": ["X"], "key": {"Y": "minecraft:oak"},
                    "result": {"id": "minecraft:oak"}}))
                zipped.writestr("mcmeta-1.21.4-data-json/data/minecraft/tags/item/wood.json", json.dumps({"values": ["minecraft:oak"]}))
            with zipfile.ZipFile(raw / "items_icons.zip", "w"):
                pass
            extract_archive(raw / "mcmeta.zip", raw / "mcmeta")
            extract_archive(raw / "items_icons.zip", raw / "icon_archive")
            entries = {name: {"url": url, "minecraftVersion": VERSION, "downloadedAt": "2026-11-17T00:00:00+00:00",
                              "sizeBytes": (raw / name).stat().st_size, "sha256": sha256(raw / name)}
                       for name, url in SOURCES.items()}
            write_json(raw / "sources_manifest.json", {"minecraftVersion": VERSION, "files": entries})
            result = subprocess.run([sys.executable, str(ROOT / "data_transformation_scripts/transform_data.py"),
                                     "--root", str(root)], capture_output=True, text=True)
            self.assertNotEqual(result.returncode, 0)
            report = json.loads((reports / "validation_report.json").read_text())
            self.assertFalse(report["success"])
            self.assertIn("minecraft:broken", report["errors"][0])
            self.assertIn("data/minecraft/recipe/broken.json", report["errors"][0])
            self.assertFalse((reports / "skipped_recipes.csv").exists())


@unittest.skipUnless((paths()[1] / "items.csv").exists(), "Run the pipeline first for real-data mutation checks")
class RealDataValidationTests(unittest.TestCase):
    @contextlib.contextmanager
    def isolated_dataset(self):
        real_raw, real_processed, real_reports = paths()
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            raw, processed, reports = paths(root)
            raw.parent.mkdir(parents=True)
            raw.symlink_to(real_raw, target_is_directory=True)
            processed.mkdir(parents=True)
            reports.mkdir(parents=True)
            for source in real_processed.glob("*.csv"):
                shutil.copyfile(source, processed / source.name)
            (processed / "icons").symlink_to(real_processed / "icons", target_is_directory=True)
            shutil.copyfile(real_reports / "skipped_recipes.csv", reports / "skipped_recipes.csv")
            yield root, processed, reports

    def test_json_scalar_types_must_equal_original(self):
        import csv

        for filename, field in (("recipes.csv", "sourceJson"), ("recipe_outputs.csv", "componentsJson")):
            with self.subTest(filename=filename), self.isolated_dataset() as (root, processed, reports):
                target = processed / filename
                with target.open(newline="", encoding="utf-8") as handle:
                    reader = csv.DictReader(handle)
                    rows, headers = list(reader), reader.fieldnames
                if field == "sourceJson":
                    row = next(row for row in rows if row["id"] == "minecraft:acacia_boat")
                    data = json.loads(row[field])
                    self.assertIs(type(data["result"]["count"]), int)
                    data["result"]["count"] = True
                else:
                    row = next(row for row in rows if row["itemId"] == "minecraft:suspicious_stew")
                    data = json.loads(row[field])
                    effect = data["minecraft:suspicious_stew_effects"][0]
                    self.assertIs(type(effect["duration"]), int)
                    effect["duration"] = float(effect["duration"])
                row[field] = json.dumps(data)
                with target.open("w", newline="", encoding="utf-8") as handle:
                    writer = csv.DictWriter(handle, fieldnames=headers)
                    writer.writeheader()
                    writer.writerows(rows)
                with contextlib.redirect_stdout(io.StringIO()):
                    report = validate(root)
                self.assertFalse(report["success"], "JSON scalar type changed without detection")

    def test_csv_corruptions_make_validation_cli_fail(self):
        import csv

        # Each mutation retains the production CSV schema and tests an actual invariant.
        cases = [("recipe_item_inputs.csv", "quantity", "0"),
                 ("recipe_item_inputs.csv", "itemId", "minecraft:nonexistent"),
                 ("recipe_outputs.csv", "componentsJson", '{"lostOriginalComponents":true}'),
                 ("recipes.csv", "sourceJson", "invalid JSON")]
        for filename, field, value in cases:
            with self.subTest(filename=filename, field=field), self.isolated_dataset() as (root, processed, reports):
                target = processed / filename
                with target.open(newline="", encoding="utf-8") as handle:
                    reader = csv.DictReader(handle)
                    rows, headers = list(reader), reader.fieldnames
                rows[0][field] = value
                with target.open("w", newline="", encoding="utf-8") as handle:
                    writer = csv.DictWriter(handle, fieldnames=headers)
                    writer.writeheader()
                    writer.writerows(rows)
                result = subprocess.run([sys.executable, str(ROOT / "data_transformation_scripts/validate_data.py"),
                                         "--root", str(root)], capture_output=True, text=True)
                self.assertNotEqual(result.returncode, 0, result.stdout + result.stderr)
                report = json.loads((reports / "validation_report.json").read_text())
                self.assertFalse(report["success"])
                self.assertTrue(report["errors"])


if __name__ == "__main__":
    unittest.main()
