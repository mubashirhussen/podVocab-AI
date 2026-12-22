import zipfile
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
OUT_ZIP = ROOT_DIR.parent / "PodVocab-AI-Complete.zip"

EXCLUDE_PARTS = {
    "__pycache__",
    ".pytest_cache",
    ".git",
    "node_modules",
    ".venv",
    "venv",
}
EXCLUDE_FILES = {".env", "podvocab.db", "podvocab.db-wal", "podvocab.db-shm"}


def package() -> Path:
    if OUT_ZIP.exists():
        OUT_ZIP.unlink()

    with zipfile.ZipFile(OUT_ZIP, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for path in sorted(ROOT_DIR.rglob("*")):
            if path.is_dir():
                continue
            rel = path.relative_to(ROOT_DIR)
            if any(part in EXCLUDE_PARTS for part in rel.parts):
                continue
            if path.name in EXCLUDE_FILES or path.suffix in {".pyc", ".pyo", ".db"}:
                continue
            zf.write(path, arcname=str(Path("PodVocab-AI") / rel))

    print(f"Packaged ZIP: {OUT_ZIP} ({OUT_ZIP.stat().st_size} bytes)")
    return OUT_ZIP


if __name__ == "__main__":
    package()
