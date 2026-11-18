"""Shared paths, CSV contracts and source provenance for Minecraft Java 1.21.4."""
import csv
import hashlib
import json
import re
import zipfile
from pathlib import Path

VERSION = "1.21.4"
ROOT = Path(__file__).resolve().parent.parent
SUPPORTED = {"minecraft:crafting_shaped", "minecraft:crafting_shapeless"}
SOURCES = {
    "items_catalog.json": "https://raw.githubusercontent.com/PrismarineJS/minecraft-data/9b995542ab4a17837dee785439954e43d031b33e/data/pc/1.21.4/items.json",
    "mcmeta.zip": "https://codeload.github.com/misode/mcmeta/zip/refs/tags/1.21.4-data-json",
    "registries.json": "https://raw.githubusercontent.com/misode/mcmeta/1.21.4-summary/registries/data.json",
    "items_icons.zip": "https://mc.nerothe.com/img/1.21.4/items.zip",
    "icon_ids.json": "https://mc.nerothe.com/json/ids_1.21.4.json",
}
SCHEMAS = {
    "items.csv": ["id", "name", "stackSize", "iconPath", "minecraftVersion"],
    "recipes.csv": ["id", "type", "category", "recipeGroup", "minecraftVersion", "sourcePath", "sourceJson"],
    "ingredient_groups.csv": ["id", "kind", "sourceTag", "memberCount"],
    "recipe_item_inputs.csv": ["recipeId", "itemId", "quantity"],
    "recipe_group_inputs.csv": ["recipeId", "groupId", "quantity"],
    "recipe_outputs.csv": ["recipeId", "itemId", "quantity", "componentsJson"],
    "group_members.csv": ["groupId", "itemId"],
    "skipped_recipes.csv": ["id", "sourcePath", "type", "reason"],
}
EXPECTED_COUNTS = dict(zip(list(SCHEMAS)[:7], [1385, 932, 230, 1360, 146, 932, 2343]))
EXPECTED_COUNTS["skipped_recipes.csv"] = 438


def paths(root=ROOT):
    suffix = "minecraft-" + VERSION
    return (Path(root) / "data" / "raw" / suffix,
            Path(root) / "data" / "processed" / suffix,
            Path(root) / "data" / "reports" / suffix)


def load_json(path):
    with Path(path).open(encoding="utf-8") as handle:
        return json.load(handle)


def write_json(path, value):
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    Path(path).write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def compact_json(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"), allow_nan=False)


def sha256(path):
    digest = hashlib.sha256()
    with Path(path).open("rb") as handle:
        for block in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def item_id(value):
    if not isinstance(value, str):
        raise ValueError(f"Expected text ID, got {value!r}")
    value = value if ":" in value else "minecraft:" + value
    if not re.fullmatch(r"minecraft:[a-z0-9_./-]+", value):
        raise ValueError(f"Invalid vanilla namespaced ID: {value!r}")
    return value


def positive_integer(value, context):
    if type(value) is not int or value <= 0:
        raise ValueError(f"{context}: expected positive integer, got {value!r}")
    return value


def icon_filename(identifier):
    return identifier.replace(":", "_", 1) + ".png"


def write_csv(path, rows):
    path = Path(path)
    headers = SCHEMAS[path.name]
    keys = headers[:2] if path.name.startswith("recipe_") or path.name == "group_members.csv" else headers[:1]
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=headers, lineterminator="\n")
        writer.writeheader()
        writer.writerows(sorted(rows, key=lambda row: tuple(row[key] for key in keys)))


def mcmeta_root(raw):
    return Path(raw) / "mcmeta" / "mcmeta-1.21.4-data-json"


def source_definitions(raw, kind):
    base = mcmeta_root(raw)
    directory = base / "data" / "minecraft" / kind
    if not directory.is_dir():
        raise ValueError(f"Missing source directory: {directory}")
    result = {}
    for path in sorted(directory.rglob("*.json")):
        identifier = "minecraft:" + path.relative_to(directory).with_suffix("").as_posix()
        result[identifier] = (path.relative_to(base).as_posix(), load_json(path))
    return result


def verify_sources(raw):
    manifest = load_json(Path(raw) / "sources_manifest.json")
    if manifest.get("minecraftVersion") != VERSION:
        raise ValueError("Source manifest has a different Minecraft version")
    entries = manifest.get("files", {})
    if set(entries) != set(SOURCES):
        raise ValueError("Source manifest must contain exactly the five specified downloads")
    for name, url in SOURCES.items():
        entry = entries[name]
        path = Path(raw) / name
        if entry.get("url") != url or entry.get("minecraftVersion") != VERSION:
            raise ValueError(f"{name}: unexpected source URL/version")
        if not entry.get("downloadedAt"):
            raise ValueError(f"{name}: missing download timestamp")
        if not path.is_file() or path.stat().st_size != entry.get("sizeBytes") or sha256(path) != entry.get("sha256"):
            raise ValueError(f"{name}: missing/corrupt raw file (SHA-256/size mismatch); cache was not replaced")
    return manifest


def verify_extracted_sources(raw):
    """Ensure derived extraction has exactly the bytes from the original ZIPs."""
    for archive, directory in (("mcmeta.zip", "mcmeta"), ("items_icons.zip", "icon_archive")):
        extraction = Path(raw) / directory
        with zipfile.ZipFile(Path(raw) / archive) as zipped:
            expected = {entry.filename for entry in zipped.infolist() if not entry.is_dir()}
            actual = {path.relative_to(extraction).as_posix() for path in extraction.rglob("*") if path.is_file()}
            if expected != actual:
                raise ValueError(f"{directory}: extracted file set does not match {archive}")
            for name in sorted(expected):
                if (extraction / name).read_bytes() != zipped.read(name):
                    raise ValueError(f"{directory}/{name}: extracted bytes do not match {archive}")
