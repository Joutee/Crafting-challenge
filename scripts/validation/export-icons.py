"""Extract the requested Minecraft 1.21.4 icons from the downloaded archive."""
import argparse
import json
from pathlib import Path
from zipfile import ZipFile

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("zip", type=Path)
parser.add_argument("manifest", type=Path)
parser.add_argument("item_ids", type=Path, help="JSON list of Item IDs exported from Neo4j")
args = parser.parse_args()
icons = Path(__file__).resolve().parents[2] / "frontend/public/icons"
icons.mkdir(exist_ok=True, parents=True)
item_ids = set(json.loads(args.item_ids.read_text()))
manifest = set(json.loads(args.manifest.read_text()))
missing = item_ids - manifest
if missing:
    raise ValueError(f"Missing manifest IDs: {sorted(missing)}")

with ZipFile(args.zip) as archive:
    for item_id in sorted(item_ids):
        if not item_id.startswith("minecraft:") or not item_id[10:].replace("_", "").isalnum():
            raise ValueError(f"Unexpected Minecraft item ID: {item_id}")
        name = item_id.replace(":", "_") + ".png"
        (icons / name).write_bytes(archive.read(name))
