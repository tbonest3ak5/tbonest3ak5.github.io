"""Shrink the full-size photographs for the site, and strip their metadata.

For each image in photos-original/ (kept locally, never published), writes to public/photos/:

    <name>.webp        2400 px on the long side, for the full view
    <name>-1200.webp   1200 px on the long side, for the full view on phones
    <name>-thumb.webp  240 x 160, cropped to 3:2, for the previews beside the pins on the globe

<name> is the original's file name, lower-cased, with spaces as hyphens.

Every output is rotated upright, converted to sRGB, and saved with no metadata at all: camera
files record where each photo was taken (GPS), the camera's serial number and more. Images whose
outputs are already newer than the original are skipped, so run it again after adding photos.

    python scripts/photos.py            (needs Pillow, and pillow-heif for iPhone .heic photos:
                                         python -m pip install pillow pillow-heif)
    python scripts/photos.py --force    redo every image
"""

import io
import sys
from pathlib import Path

from PIL import Image, ImageCms, ImageOps

try:  # iPhones save HEIC, which Pillow can only read with this plugin
    from pillow_heif import register_heif_opener

    register_heif_opener()
    HEIF = {".heic", ".heif"}
except ImportError:
    HEIF = set()

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / "photos-original"
OUTPUT = ROOT / "public" / "photos"

# (suffix, longest side) for the full views; neither is ever enlarged past the original.
FULL = [("", 2400), ("-1200", 1200)]
THUMB = ("-thumb", (240, 160))  # the globe's preview boxes are 3:2, 72 x 48 CSS px at most
QUALITY = {"full": 82, "thumb": 80}

INPUTS = {".jpg", ".jpeg", ".png", ".tif", ".tiff", ".webp"} | HEIF
SRGB = ImageCms.createProfile("sRGB")

# Pillow refuses very large images as a guard against malicious files; these are our own photos,
# and stitched panoramas can pass 100 megapixels.
Image.MAX_IMAGE_PIXELS = 500_000_000


def load(path: Path) -> Image.Image:
    """The image upright, in 8-bit sRGB, with nothing but its pixels."""
    with Image.open(path) as image:
        image = ImageOps.exif_transpose(image)  # cameras store rotation as a tag, not in the pixels
        icc = image.info.get("icc_profile")
        if icc:  # e.g. Adobe RGB or Display P3: convert, or colours come out dull in browsers
            if image.mode in ("RGBA", "LA", "P", "I;16"):  # modes colour profiles can't be applied to
                image = image.convert("RGB")
            image = ImageCms.profileToProfile(
                image, ImageCms.ImageCmsProfile(io.BytesIO(icc)), SRGB, outputMode="RGB"
            )
        else:
            image = image.convert("RGB")
        # A fresh copy of the pixels alone, so no EXIF, XMP, ICC or comment can be carried over.
        clean = Image.new("RGB", image.size)
        clean.paste(image)
        return clean


def save(image: Image.Image, path: Path, quality: int) -> None:
    image.save(path, "WEBP", quality=quality, method=6)


def outputs(name: str) -> list[Path]:
    return [OUTPUT / f"{name}{suffix}.webp" for suffix, _ in FULL] + [OUTPUT / f"{name}{THUMB[0]}.webp"]


def process(path: Path, name: str) -> None:
    image = load(path)
    for suffix, side in FULL:
        full = image.copy()
        full.thumbnail((side, side), Image.Resampling.LANCZOS)  # keeps the aspect ratio
        save(full, OUTPUT / f"{name}{suffix}.webp", QUALITY["full"])
    suffix, size = THUMB
    thumb = ImageOps.fit(image, size, Image.Resampling.LANCZOS)  # cropped about the centre
    save(thumb, OUTPUT / f"{name}{suffix}.webp", QUALITY["thumb"])


def main() -> None:
    force = "--force" in sys.argv[1:]
    if not SOURCE.is_dir():
        sys.exit(f"Put the original photos in {SOURCE} first.")
    OUTPUT.mkdir(parents=True, exist_ok=True)

    sources = sorted(p for p in SOURCE.iterdir() if p.suffix.lower() in INPUTS)
    names: dict[str, Path] = {}
    for path in sources:
        name = path.stem.lower().replace(" ", "-")
        if name in names:
            sys.exit(f"{path.name} and {names[name].name} would both be saved as {name}.webp: rename one.")
        names[name] = path

    done = skipped = 0
    for name, path in names.items():
        made = outputs(name)
        if not force and all(p.exists() and p.stat().st_mtime >= path.stat().st_mtime for p in made):
            skipped += 1
            continue
        print(f"{path.name} -> {name}.webp", flush=True)
        process(path, name)
        done += 1

    others = [p.name for p in SOURCE.iterdir() if p.is_file() and p.suffix.lower() not in INPUTS]
    if others:
        hint = "install pillow-heif for .heic, or " if not HEIF else ""
        print(f"Not read ({hint}export them as JPEG first): {', '.join(others)}")
    print(f"{done} processed, {skipped} already up to date.")


if __name__ == "__main__":
    main()
