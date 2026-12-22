import json
import re
import shutil
from pathlib import Path


def build(root="."):
    root = Path(root)
    output = root / "_site"
    (output / "data").mkdir(parents=True, exist_ok=True)
    shutil.copytree(root / "site", output, dirs_exist_ok=True)
    files = sorted(
        (path for path in (root / "data").iterdir() if re.fullmatch(r"(0[1-9]|1[0-2])\.\d{4}\.json", path.name)),
        key=lambda path: path.name[3:7] + path.name[:2],
    )
    for path in files:
        raw = path.read_text(encoding="utf-8")
        data = json.loads(raw)
        if data.get("month") != path.stem or not isinstance(data.get("rankings"), list):
            raise ValueError(f"Invalid snapshot: {path.name}")
        (output / "data" / path.name).write_text(raw, encoding="utf-8")
    (output / "data" / "index.json").write_text(json.dumps([path.name for path in files], separators=(",", ":")) + "\n", encoding="utf-8")


if __name__ == "__main__":
    build()
