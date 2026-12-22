import json
import re
import sys
from pathlib import Path

EXT_DIR = Path(__file__).resolve().parent.parent / "extension"


def validate() -> None:
    manifest_path = EXT_DIR / "manifest.json"
    if not manifest_path.exists():
        raise FileNotFoundError(f"Missing manifest.json at {manifest_path}")

    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    assert manifest.get("manifest_version") == 3, "manifest_version must be 3"
    assert manifest.get("name"), "Extension name is required"

    required_files = [
        manifest["action"]["default_popup"],
        manifest["background"]["service_worker"],
        "audio/offscreen.html",
        "audio/offscreen.js",
        "dictionary/dictionary.html",
        "revision/revision.html",
        "settings/settings.html",
        "assets/theme.css",
        "assets/icon16.png",
        "assets/icon48.png",
        "assets/icon128.png",
    ]
    for cs in manifest.get("content_scripts", []):
        required_files.extend(cs.get("js", []))
        required_files.extend(cs.get("css", []))

    for rel in required_files:
        target = EXT_DIR / rel
        if not target.exists():
            raise FileNotFoundError(f"Referenced extension file missing: {target}")

    # Security scan: ensure no hardcoded OpenAI/Deepgram API keys in extension source
    secret_pattern = re.compile(r"\bsk-[A-Za-z0-9]{20,}\b")
    for file in EXT_DIR.rglob("*"):
        if file.is_file() and file.suffix in {".js", ".html", ".css", ".json"}:
            text = file.read_text(encoding="utf-8", errors="ignore")
            if secret_pattern.search(text):
                raise ValueError(f"Potential hardcoded API key found in {file}")

    print("Extension validation passed successfully.")


if __name__ == "__main__":
    try:
        validate()
    except Exception as exc:
        print(f"Validation failed: {exc}", file=sys.stderr)
        sys.exit(1)
