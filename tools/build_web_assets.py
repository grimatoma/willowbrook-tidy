"""
Converts raw diorama and category sprite-sheet PNGs into web-optimized WebP files
inside public/assets/ and pre-bakes compact 48x48 opaque-pixel alpha bitmasks into
each category JSON manifest for instant zero-stall hit-testing & Par-5 validation.
"""

from __future__ import annotations

import base64
import json
from pathlib import Path
from PIL import Image


ROOT = Path(__file__).resolve().parent.parent
SRC_ASSETS = ROOT / "assets"
DST_ASSETS = ROOT / "public" / "assets"

MASK_MAX_DIM = 48
ALPHA_THRESH = 38  # ~0.15 * 255


def bake_alpha_mask(cropped: Image.Image) -> dict:
    w, h = cropped.size
    scale = min(1.0, MASK_MAX_DIM / max(1, w, h))
    mw = max(4, int(round(w * scale)))
    mh = max(4, int(round(h * scale)))
    small = cropped.resize((mw, mh), Image.Resampling.BILINEAR)
    alpha = small.getchannel("A")
    px = alpha.load()

    total_bits = mw * mh
    packed = bytearray((total_bits + 7) // 8)
    opaque_count = 0
    for y in range(mh):
        row = y * mw
        for x in range(mw):
            if px[x, y] >= ALPHA_THRESH:
                bit_idx = row + x
                packed[bit_idx >> 3] |= 1 << (bit_idx & 7)
                opaque_count += 1

    return {
        "mw": mw,
        "mh": mh,
        "opaqueCount": opaque_count,
        "bitsB64": base64.b64encode(bytes(packed)).decode("ascii"),
    }


def main() -> None:
    diorama_out = DST_ASSETS / "dioramas"
    cat_out = DST_ASSETS / "sprites" / "categories"
    diorama_out.mkdir(parents=True, exist_ok=True)
    cat_out.mkdir(parents=True, exist_ok=True)

    diorama_meta = {}
    for png in sorted((SRC_ASSETS / "dioramas").glob("*.png")):
        im = Image.open(png).convert("RGBA")
        r, g, b, _ = im.getpixel((2, 2))
        out_webp = diorama_out / f"{png.stem}.webp"
        im.save(out_webp, "WEBP", quality=88, method=6)
        diorama_meta[png.stem] = {
            "file": out_webp.name,
            "width": im.width,
            "height": im.height,
            "edgeColor": f"#{r:02x}{g:02x}{b:02x}",
        }
        print(f"[Diorama] {out_webp.name:20s} {im.size} -> {out_webp.stat().st_size / 1024:.0f} KB (edge #{r:02x}{g:02x}{b:02x})")

    (diorama_out / "dioramas.json").write_text(json.dumps(diorama_meta, indent=2), encoding="utf-8")

    total_webp_bytes = 0
    for png in sorted((SRC_ASSETS / "sprites" / "categories").glob("*.png")):
        json_src = png.with_suffix(".json")
        manifest = json.loads(json_src.read_text(encoding="utf-8"))
        im = Image.open(png).convert("RGBA")

        out_webp = cat_out / f"{png.stem}.webp"
        im.save(out_webp, "WEBP", quality=86, alpha_quality=92, method=5)
        sz = out_webp.stat().st_size
        total_webp_bytes += sz

        manifest["sheet"] = out_webp.name
        for item in manifest["items"]:
            rx, ry, rw, rh = item["region"]
            sub = im.crop((rx, ry, rx + rw, ry + rh))
            item["mask"] = bake_alpha_mask(sub)

        out_json = cat_out / f"{png.stem}.json"
        out_json.write_text(json.dumps(manifest, separators=(",", ":")), encoding="utf-8")
        print(f"[Sheet]   {out_webp.name:26s} -> {sz / 1024:5.0f} KB  (json {out_json.stat().st_size / 1024:.1f} KB)")

    print(f"Total category WebPs: {total_webp_bytes / (1024 * 1024):.2f} MB")


if __name__ == "__main__":
    main()
