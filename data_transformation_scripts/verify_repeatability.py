"""Run the full pipeline twice; compare all CSV/icon bytes and download provenance."""
import subprocess
import sys
from pathlib import Path

from common import ROOT, paths, sha256, write_json


def snapshot():
    raw, processed, reports = paths()
    files = [path for path in processed.rglob("*") if path.is_file()]
    files += [raw / "sources_manifest.json", reports / "skipped_recipes.csv", reports / "import_guide.md"]
    return {path.relative_to(ROOT).as_posix(): sha256(path) for path in sorted(files)}


def main():
    command = [sys.executable, str(Path(__file__).with_name("run_pipeline.py"))]
    subprocess.run(command, cwd=ROOT, check=True)
    first = snapshot()
    subprocess.run(command, cwd=ROOT, check=True)
    second = snapshot()
    changed = sorted(key for key in first.keys() | second.keys() if first.get(key) != second.get(key))
    report = {"success": not changed, "filesCompared": len(first), "changedFiles": changed,
              "checks": ["CSV bytes identical", "PNG bytes identical", "raw source manifest unchanged",
                         "skipped report and import guide identical"], "sha256": second}
    write_json(paths()[2] / "repeatability_report.json", report)
    print(f"Repeatability {'PASSED' if not changed else 'FAILED'}: {len(first)} files compared")
    return 1 if changed else 0


if __name__ == "__main__":
    raise SystemExit(main())
