"""One-command download, transform, import-guide generation and validation."""
import argparse
from pathlib import Path
import shutil

from common import ROOT, VERSION, paths, write_json


def run(root=ROOT):
    _, _, reports = paths(root)
    stage = "download"
    write_json(reports / "validation_report.json", {"minecraftVersion": VERSION,
               "success": False, "stage": "starting", "errors": ["Pipeline has not completed"]})
    try:
        from download_data import download
        download(root)
        stage = "transform"
        from transform_data import transform
        transform(root)
        stage = "documentation"
        shutil.copyfile(Path(__file__).with_name("import_guide.template.md"), reports / "import_guide.md")
        stage = "validate"
        from validate_data import validate
        return 0 if validate(root)["success"] else 1
    except Exception as error:
        write_json(reports / "validation_report.json", {"minecraftVersion": VERSION,
                   "success": False, "stage": stage, "outputsMayBeStale": True, "errors": [str(error)]})
        print(f"Pipeline failed during {stage}: {error}", flush=True)
        return 1


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=ROOT)
    raise SystemExit(run(parser.parse_args().root))
