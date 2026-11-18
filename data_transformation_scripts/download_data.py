"""Download only the specified sources, preserve originals and verify cached bytes."""
import argparse
from datetime import datetime, timezone
from pathlib import Path, PurePosixPath
import shutil
import stat
import tempfile
import urllib.request
import zipfile

from common import (ROOT, SOURCES, VERSION, load_json, mcmeta_root, paths,
                    sha256, verify_sources, write_json)


def extract_archive(archive, destination):
    """Rebuild derived extraction from the verified ZIP; reject unsafe entries."""
    destination = Path(destination)
    with tempfile.TemporaryDirectory(dir=destination.parent, prefix=".extract-") as temporary:
        staging = Path(temporary) / "content"
        staging.mkdir()
        with zipfile.ZipFile(archive) as zipped:
            seen = set()
            for entry in zipped.infolist():
                name = PurePosixPath(entry.filename)
                if (name.is_absolute() or ".." in name.parts or "\\" in entry.filename
                        or stat.S_ISLNK(entry.external_attr >> 16) or entry.filename in seen):
                    raise ValueError(f"{archive}: unsafe/duplicate ZIP entry {entry.filename!r}")
                seen.add(entry.filename)
                zipped.extract(entry, staging)
        if destination.exists():
            shutil.rmtree(destination)
        staging.replace(destination)


def download(root=ROOT):
    raw, _, _ = paths(root)
    raw.mkdir(parents=True, exist_ok=True)
    manifest_path = raw / "sources_manifest.json"
    manifest = load_json(manifest_path) if manifest_path.exists() else {"minecraftVersion": VERSION, "files": {}}
    if manifest.get("minecraftVersion") != VERSION:
        raise ValueError("Wrong Minecraft version in existing manifest")
    for name, url in SOURCES.items():
        destination = raw / name
        entry = manifest["files"].get(name)
        if entry:
            if (entry.get("url") != url or entry.get("minecraftVersion") != VERSION
                    or not destination.is_file() or sha256(destination) != entry.get("sha256")
                    or destination.stat().st_size != entry.get("sizeBytes")):
                raise ValueError(f"{name}: existing cache does not match manifest; inspect/archive it before retrying")
            print(f"Verified cache: {name}", flush=True)
            continue
        if destination.exists():
            raise ValueError(f"{destination}: raw file without provenance; refusing to overwrite")
        print(f"Downloading: {url}", flush=True)
        request = urllib.request.Request(url, headers={"User-Agent": "Minecraft-1.21.4-data-preparation/1.0"})
        part = destination.with_suffix(destination.suffix + ".part")
        try:
            with urllib.request.urlopen(request, timeout=120) as response, part.open("wb") as output:
                shutil.copyfileobj(response, output)
            # Parse the downloaded bytes before treating them as a valid cache entry.
            if name.endswith(".json"):
                load_json(part)
            else:
                with zipfile.ZipFile(part) as zipped:
                    bad = zipped.testzip()
                    if bad:
                        raise ValueError(f"Broken ZIP entry: {bad}")
            entry = {"url": url, "minecraftVersion": VERSION,
                     "downloadedAt": datetime.now(timezone.utc).isoformat(),
                     "sha256": sha256(part), "sizeBytes": part.stat().st_size}
            part.replace(destination)
            manifest["files"][name] = entry
            write_json(manifest_path, manifest)
        finally:
            part.unlink(missing_ok=True)
    verify_sources(raw)
    extract_archive(raw / "mcmeta.zip", raw / "mcmeta")
    extract_archive(raw / "items_icons.zip", raw / "icon_archive")
    version = load_json(mcmeta_root(raw) / "version.json")
    if version.get("id") != VERSION or version.get("name") != VERSION:
        raise ValueError(f"mcmeta version.json does not identify {VERSION}: {version!r}")
    print(f"Sources ready: {raw}", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=ROOT)
    args = parser.parse_args()
    try:
        download(args.root)
    except Exception as error:
        parser.exit(1, f"Download failed: {error}\n")


if __name__ == "__main__":
    main()
