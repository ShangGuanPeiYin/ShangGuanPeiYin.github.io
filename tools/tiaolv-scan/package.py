"""Rebuild the website download from an explicit list, excluding captures and venv."""
import argparse
import io
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

SOURCE = Path(__file__).resolve().parent
TARGET = SOURCE.parents[1]/"static/tools/yysls-tiaolv/backpack-scanner.zip"
FILES = ("README.md", "start.cmd", "requirements.txt", "scanner.py", "capture.py", "inventory.py",
         "mobile.py", "replay.py", "probe.py")


def package():
    output = io.BytesIO()
    with ZipFile(output, "w") as archive:
        for name in FILES:
            text = (SOURCE/name).read_text(encoding="utf-8")
            if name.endswith(".cmd"):
                text = text.replace("\n", "\r\n")
            archive.writestr(ZipInfo("tiaolv-scan/"+name), text, compress_type=ZIP_DEFLATED)
    return output.getvalue()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true")
    if parser.parse_args().check:
        if TARGET.read_bytes() != package():
            raise SystemExit("Rebuild backpack-scanner.zip with tools/tiaolv-scan/package.py")
    else:
        TARGET.write_bytes(package())
    print(TARGET)
