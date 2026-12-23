import zipfile
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
EXT_DIR = ROOT_DIR / "extension"
OUT_ZIP = ROOT_DIR.parent / "PodVocab-AI-Store-Upload.zip"


def package_store_zip() -> Path:
    if OUT_ZIP.exists():
        OUT_ZIP.unlink()

    with zipfile.ZipFile(OUT_ZIP, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for path in sorted(EXT_DIR.rglob("*")):
            if path.is_dir():
                continue
            rel = path.relative_to(EXT_DIR)
            zf.write(path, arcname=str(rel))

    print(f"Packaged Store ZIP (manifest.json at root): {OUT_ZIP} ({OUT_ZIP.stat().st_size} bytes)")
    return OUT_ZIP


if __name__ == "__main__":
    package_store_zip()
