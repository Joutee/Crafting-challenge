"""Check 64×64 PNG files against the JSON list of IDs exported from Neo4j."""
import json
from pathlib import Path
import struct
import sys

icons = Path(__file__).resolve().parents[2] / "frontend/public/icons"
ids = json.load(sys.stdin)
for item_id in ids:
    path = icons / (item_id.replace(":", "_") + ".png")
    with path.open("rb") as file:
        header = file.read(24)
    if (not header.startswith(b"\x89PNG\r\n\x1a\n")
            or header[12:16] != b"IHDR" or struct.unpack(">II", header[16:24]) != (64, 64)):
        raise ValueError(f"Expected a 64×64 PNG: {path}")
print(f"Verified {len(ids)} icons against Neo4j.")
