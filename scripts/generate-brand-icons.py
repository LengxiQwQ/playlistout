#!/usr/bin/env python3
"""Generate every square app icon from the single project icon source."""

from __future__ import annotations

import base64
import hashlib
import io
from pathlib import Path
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from PIL import Image


ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "web" / "src" / "assets" / "logo" / "logo-master.png"
SOURCE_DIR = ROOT / "web" / "src" / "assets" / "logo"
PUBLIC_DIR = ROOT / "web" / "public"
CLI_DIR = ROOT / "cli" / "packaging"
PNG_SIZES = (16, 32, 48, 64, 128, 180, 256, 512)
WEBP_SIZES = (104, 128, 256, 512)
ICO_SIZES = ((16, 16), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256))
ICON_TILT_DEGREES = 7  # Pillow uses counterclockwise angles, matching the site's former CSS -7deg.
MANIFEST = SOURCE_DIR / ".generated-logo-master.sha256"


def render_square(source: Image.Image, size: int) -> Image.Image:
    """Fit the source inside a transparent square without cropping its artwork."""
    from PIL import Image

    scale = min(size / source.width, size / source.height)
    fitted_size = (
        max(1, round(source.width * scale)),
        max(1, round(source.height * scale)),
    )
    fitted = source.resize(fitted_size, Image.Resampling.LANCZOS)
    square = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    square.alpha_composite(
        fitted,
        ((size - fitted.width) // 2, (size - fitted.height) // 2),
    )
    return square


def encode_png(image: Image.Image) -> bytes:
    output = io.BytesIO()
    image.save(output, format="PNG", compress_level=6)
    return output.getvalue()


def main() -> None:
    if not SOURCE.is_file():
        raise FileNotFoundError(f"Canonical PlaylistOut icon is missing: {SOURCE}")

    # Changes to the generator also invalidate the committed variants.
    source_hash = hashlib.sha256(SOURCE.read_bytes())
    source_hash.update(Path(__file__).read_text(encoding="utf-8").encode("utf-8"))
    generation_hash = source_hash.hexdigest()
    generated_paths = [
        directory / f"logo-{size}.png"
        for directory in (SOURCE_DIR, PUBLIC_DIR)
        for size in PNG_SIZES
    ]
    generated_paths.extend(directory / "logo.png" for directory in (SOURCE_DIR, PUBLIC_DIR))
    generated_paths.extend(
        directory / f"logo-{size}.webp"
        for directory in (SOURCE_DIR, PUBLIC_DIR)
        for size in WEBP_SIZES
    )
    generated_paths.extend((
        SOURCE_DIR / "logo-1024.png",
        SOURCE_DIR / "favicon.ico",
        PUBLIC_DIR / "favicon.ico",
        PUBLIC_DIR / "favicon.svg",
        CLI_DIR / "icon.ico",
        CLI_DIR / "icon.png",
    ))
    if MANIFEST.is_file() and MANIFEST.read_text(encoding="ascii").strip() == generation_hash:
        if all(path.is_file() for path in generated_paths):
            print("Project icon variants already match logo-master.png")
            return

    try:
        from PIL import Image
    except ImportError as exc:
        raise RuntimeError(
            "Pillow is required to regenerate brand icons after logo-master.png or generator changes. "
            "Install it via: pip install -r cli/requirements-icons.txt"
        ) from exc

    with Image.open(SOURCE) as opened:
        tilted = opened.convert("RGBA").rotate(
            ICON_TILT_DEGREES, resample=Image.Resampling.BICUBIC, expand=True
        )
    master = tilted.crop(tilted.getbbox())

    png_assets = {size: encode_png(render_square(master, size)) for size in PNG_SIZES}
    webp_assets = {}
    for size in WEBP_SIZES:
        webp = io.BytesIO()
        render_square(master, size).save(
            webp,
            format="WEBP",
            lossless=True,
            quality=100,
            method=4,
        )
        webp_assets[size] = webp.getvalue()
    png_1024 = encode_png(render_square(master, 1024))

    for directory in (SOURCE_DIR, PUBLIC_DIR):
        directory.mkdir(parents=True, exist_ok=True)
        for size, data in png_assets.items():
            (directory / f"logo-{size}.png").write_bytes(data)
        (directory / "logo.png").write_bytes(png_assets[512])

        for size, data in webp_assets.items():
            (directory / f"logo-{size}.webp").write_bytes(data)

    (SOURCE_DIR / "logo-1024.png").write_bytes(png_1024)

    icon_file = io.BytesIO()
    render_square(master, 256).save(icon_file, format="ICO", sizes=ICO_SIZES)
    ico_data = icon_file.getvalue()
    for path in (
        SOURCE_DIR / "favicon.ico",
        PUBLIC_DIR / "favicon.ico",
        CLI_DIR / "icon.ico",
    ):
        path.write_bytes(ico_data)

    favicon_png = base64.b64encode(png_assets[64]).decode("ascii")
    (PUBLIC_DIR / "favicon.svg").write_text(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">'
        f'<image href="data:image/png;base64,{favicon_png}" width="64" height="64"/>'
        '</svg>\n',
        encoding="ascii",
        newline="\n",
    )
    (CLI_DIR / "icon.png").write_bytes(png_assets[256])
    MANIFEST.write_text(f"{generation_hash}\n", encoding="ascii", newline="\n")
    print(f"Generated web and CLI icon assets from {SOURCE.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
