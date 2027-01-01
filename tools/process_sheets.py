"""
Sprite sheet background remover & 4x4 atlas standardizer for Willowbrook Tidy.

Removes exterior white backgrounds AND enclosed interior background holes (scrunchie centers,
claw clip gaps, foliage gaps between stems, scissor rings, mug handles, pretzel/donut holes)
while preserving real painted cream/white objects (cotton pads, mirrors, porcelain, frosting),
followed by anti-aliased edge de-fringing and adaptive 4x4 packing into 2048x2048 PNGs.
"""

from __future__ import annotations

import json
import sys
from collections import deque
from pathlib import Path
from PIL import Image


CELL_SIZE = 512
GRID_COLS = 4
GRID_ROWS = 4
PADDING = 24
INNER_MAX = CELL_SIZE - PADDING * 2  # 464 px


def is_bg_white(r: int, g: int, b: int, thresh: int = 226, chroma_max: int = 26) -> bool:
    mn = min(r, g, b)
    mx = max(r, g, b)
    return mn >= thresh and (mx - mn) <= chroma_max


def remove_background_floodfill(img: Image.Image) -> Image.Image:
    """Remove exterior white background + interior background holes + edge halo de-fringe."""
    rgba = img.convert("RGBA")
    w, h = rgba.size
    px = rgba.load()

    visited = bytearray(w * h)
    bg = bytearray(w * h)
    q: deque[tuple[int, int]] = deque()

    def try_seed(x: int, y: int) -> None:
        idx = y * w + x
        if visited[idx]:
            return
        r, g, b, a = px[x, y]
        if a < 20 or is_bg_white(r, g, b):
            visited[idx] = 1
            bg[idx] = 1
            q.append((x, y))

    # 1. Seed full outer perimeter
    for x in range(w):
        try_seed(x, 0)
        try_seed(x, h - 1)
    for y in range(h):
        try_seed(0, y)
        try_seed(w - 1, y)

    # Also seed pure-white pixels along approximate 4x4 interior gutter lines
    for gx in (w // 4, w // 2, (3 * w) // 4):
        for y in range(h):
            r, g, b, a = px[gx, y]
            if a < 20 or is_bg_white(r, g, b, thresh=242, chroma_max=14):
                try_seed(gx, y)
    for gy in (h // 4, h // 2, (3 * h) // 4):
        for x in range(w):
            r, g, b, a = px[x, gy]
            if a < 20 or is_bg_white(r, g, b, thresh=242, chroma_max=14):
                try_seed(x, gy)

    # 4-connected exterior BFS flood-fill
    while q:
        x, y = q.popleft()
        for dx, dy in ((-1, 0), (1, 0), (0, -1), (0, 1)):
            nx, ny = x + dx, y + dy
            if 0 <= nx < w and 0 <= ny < h:
                idx = ny * w + nx
                if not visited[idx]:
                    r, g, b, a = px[nx, ny]
                    if a < 20 or is_bg_white(r, g, b):
                        visited[idx] = 1
                        bg[idx] = 1
                        q.append((nx, ny))

    # 2. Smart interior hole removal:
    # Detects trapped pure/near-white background pockets (e.g. scrunchie centers, claw clip
    # tooth gaps, gaps between flower stems/leaves, scissor rings, mug/watering-can handles)
    # while preserving shaded cream/white painted surfaces (cotton pads, cards, frosting, porcelain).
    hole_vis = bytearray(w * h)
    max_hole_area = (w * h) // 28

    for y in range(1, h - 1):
        row = y * w
        for x in range(1, w - 1):
            idx = row + x
            if bg[idx] or hole_vis[idx]:
                continue
            r, g, b, a = px[x, y]
            # Seed on neutral bright white pockets (slightly wider tolerance for JPEG edges)
            if a < 200 or min(r, g, b) < 232 or (max(r, g, b) - min(r, g, b)) > 18:
                continue

            comp: list[tuple[int, int]] = []
            border_lums: list[int] = []
            border_chromas: list[int] = []
            pure_white_cnt = 0
            peak_min_rgb = 0
            sum_min_rgb = 0
            sum_chroma = 0

            hq: deque[tuple[int, int]] = deque([(x, y)])
            hole_vis[idx] = 1

            while hq:
                cx, cy = hq.popleft()
                cr, cg, cb, _ = px[cx, cy]
                cmn = min(cr, cg, cb)
                cmx = max(cr, cg, cb)
                cch = cmx - cmn
                comp.append((cx, cy))
                sum_min_rgb += cmn
                sum_chroma += cch
                if cmn > peak_min_rgb:
                    peak_min_rgb = cmn
                if cmn >= 244 and cch <= 10:
                    pure_white_cnt += 1

                for dx, dy in ((-1, 0), (1, 0), (0, -1), (0, 1)):
                    nx, ny = cx + dx, cy + dy
                    if nx < 0 or nx >= w or ny < 0 or ny >= h:
                        continue
                    nidx = ny * w + nx
                    if bg[nidx]:
                        continue
                    nr, ng, nb, na = px[nx, ny]
                    nmn = min(nr, ng, nb)
                    nmx = max(nr, ng, nb)
                    nch = nmx - nmn
                    # Expand through bright neutral pocket pixels (down to 216 near edges)
                    if nmn >= 216 and nch <= 24:
                        if not hole_vis[nidx]:
                            hole_vis[nidx] = 1
                            hq.append((nx, ny))
                    else:
                        nlum = (nr * 299 + ng * 587 + nb * 114) // 1000
                        border_lums.append(nlum)
                        border_chromas.append(nch)

            area = len(comp)
            if area < 3 or area > max_hole_area or not border_lums:
                continue

            avg_min_rgb = sum_min_rgb / area
            avg_chroma = sum_chroma / area
            pure_ratio = pure_white_cnt / area
            avg_border_lum = sum(border_lums) / len(border_lums)
            avg_border_chroma = sum(border_chromas) / len(border_chromas)
            dark_border_ratio = sum(1 for v in border_lums if v < 165) / len(border_lums)
            colored_border_ratio = sum(1 for c in border_chromas if c >= 22) / len(border_chromas)

            # Classify as transparent background hole if:
            # (a) Tiny gap (3..150 px, e.g. claw clip teeth, lavender stems, fern fronds)
            #     with genuine neutral white core (peak >= 243, low chroma <= 12) surrounded by
            #     dark/outlined colored artwork (avg_border_lum < 185 so pastel silk highlights
            #     and warm cream cards are NEVER punched); OR
            # (b) Medium/large hole (e.g. scrunchie center, scissor rings, mug handle, donut/pretzel)
            #     containing a genuine flat pure-white background core surrounded by darker/colored rim.
            is_tiny_gap = (
                area <= 150
                and peak_min_rgb >= 243
                and avg_min_rgb >= 228
                and avg_chroma <= 12
                and avg_border_lum < 185
                and (avg_border_chroma >= 20 or dark_border_ratio >= 0.45)
            )
            is_clear_hole = (
                pure_ratio >= 0.35
                and peak_min_rgb >= 246
                and avg_min_rgb >= 235
                and avg_chroma <= 10
                and (
                    dark_border_ratio >= 0.35
                    or (colored_border_ratio >= 0.45 and avg_border_lum < 195)
                    or avg_border_lum < 188
                )
            )

            if is_tiny_gap or is_clear_hole:
                for cx, cy in comp:
                    bg[cy * w + cx] = 1

    # Apply transparent alpha to all exterior + punched interior hole pixels
    for y in range(h):
        row = y * w
        for x in range(w):
            if bg[row + x]:
                px[x, y] = (0, 0, 0, 0)

    # 3. Two-pass anti-aliased white halo de-fringe around BOTH exterior & interior holes
    for _pass in range(2):
        halo_updates: list[tuple[int, int, tuple[int, int, int, int]]] = []
        for y in range(1, h - 1):
            row = y * w
            for x in range(1, w - 1):
                if bg[row + x]:
                    continue
                touches_bg = (
                    bg[row + x - 1]
                    or bg[row + x + 1]
                    or bg[row - w + x]
                    or bg[row + w + x]
                )
                if not touches_bg:
                    continue
                r, g, b, a = px[x, y]
                if a == 0:
                    continue
                lum = (r * 299 + g * 587 + b * 114) // 1000
                chroma = max(r, g, b) - min(r, g, b)
                # Strip bright pale fringe pixels clinging to transparent borders
                if lum > 195 and chroma < 36:
                    if lum >= 224 and chroma < 24:
                        halo_updates.append((x, y, (0, 0, 0, 0)))
                    else:
                        new_a = max(0, min(255, int((232 - lum) * 6.5)))
                        if new_a < 28:
                            halo_updates.append((x, y, (0, 0, 0, 0)))
                        else:
                            # Pull pale white edge cleanly toward warm dark outline
                            halo_updates.append(
                                (x, y, (int(r * 0.50), int(g * 0.44), int(b * 0.40), new_a))
                            )

        for x, y, val in halo_updates:
            px[x, y] = val
            if val[3] == 0:
                bg[y * w + x] = 1

    return rgba


def find_grid_cuts(alpha_img: Image.Image, count: int, axis: int) -> list[int]:
    """Find adaptive gutter cuts near uniform 1/4, 2/4, 3/4 lines."""
    w, h = alpha_img.size
    a_px = alpha_img.load()
    length = w if axis == 0 else h

    profile = [0] * length
    step = 2
    if axis == 0:
        for x in range(w):
            c = 0
            for y in range(0, h, step):
                if a_px[x, y][3] > 32:
                    c += 1
            profile[x] = c
    else:
        for y in range(h):
            c = 0
            for x in range(0, w, step):
                if a_px[x, y][3] > 32:
                    c += 1
            profile[y] = c

    cuts = [0]
    window = int(length * 0.09)
    for i in range(1, count):
        target = int(round(length * i / count))
        lo = max(1, target - window)
        hi = min(length - 2, target + window)
        best_pos = target
        best_val = 10**9
        for pos in range(lo, hi + 1):
            score = profile[pos] * 1000 + abs(pos - target)
            if score < best_val:
                best_val = score
                best_pos = pos
        cuts.append(best_pos)
    cuts.append(length)
    return cuts


def clean_small_specks(cell: Image.Image, min_pixels: int = 80) -> Image.Image:
    """Remove isolated tiny dust specks inside a cell while keeping real multi-part items."""
    w, h = cell.size
    px = cell.load()
    visited = bytearray(w * h)

    for y in range(h):
        for x in range(w):
            idx = y * w + x
            if visited[idx] or px[x, y][3] < 24:
                continue
            comp: list[tuple[int, int]] = []
            q: deque[tuple[int, int]] = deque([(x, y)])
            visited[idx] = 1
            while q:
                cx, cy = q.popleft()
                comp.append((cx, cy))
                for dx, dy in ((-1, 0), (1, 0), (0, -1), (0, 1)):
                    nx, ny = cx + dx, cy + dy
                    if 0 <= nx < w and 0 <= ny < h:
                        nidx = ny * w + nx
                        if not visited[nidx] and px[nx, ny][3] >= 24:
                            visited[nidx] = 1
                            q.append((nx, ny))
            if len(comp) < min_pixels:
                for cx, cy in comp:
                    px[cx, cy] = (0, 0, 0, 0)
    return cell


def detect_chroma_mode(img: Image.Image) -> tuple[str, tuple[int, int, int]]:
    """Sample perimeter pixels to auto-detect chroma-green, chroma-magenta, or white."""
    rgb = img.convert("RGB")
    w, h = rgb.size
    px = rgb.load()
    rs: list[int] = []
    gs: list[int] = []
    bs: list[int] = []
    step_x = max(1, w // 40)
    step_y = max(1, h // 40)
    for x in range(0, w, step_x):
        for y in (1, h - 2):
            r, g, b = px[x, y]
            rs.append(r)
            gs.append(g)
            bs.append(b)
    for y in range(0, h, step_y):
        for x in (1, w - 2):
            r, g, b = px[x, y]
            rs.append(r)
            gs.append(g)
            bs.append(b)
    rs.sort()
    gs.sort()
    bs.sort()
    mid = len(rs) // 2
    bg_r, bg_g, bg_b = rs[mid], gs[mid], bs[mid]

    if bg_g - max(bg_r, bg_b) > 70:
        return "chroma-green", (bg_r, bg_g, bg_b)
    if min(bg_r, bg_b) - bg_g > 70:
        return "chroma-magenta", (bg_r, bg_g, bg_b)
    return "white", (bg_r, bg_g, bg_b)


def remove_background_chroma(
    img: Image.Image,
    mode: str,
    bg_rgb: tuple[int, int, int],
) -> Image.Image:
    """
    Studio-grade chroma-key matte + un-premultiplication + 2-pass color despill.
    Cleanly removes exterior backdrop AND every enclosed interior hole (scrunchie centers,
    claw clip teeth, bonsai branches, lavender stems, whisk wires, scissor rings, pretzel holes)
    with zero green/magenta halo and zero damage to white/cream/pastel objects.
    """
    rgba = img.convert("RGBA")
    w, h = rgba.size
    px = rgba.load()
    bg_r, bg_g, bg_b = bg_rgb

    is_green = mode == "chroma-green"
    bg_dom = (
        max(120, bg_g - max(bg_r, bg_b))
        if is_green
        else max(120, min(bg_r, bg_b) - bg_g)
    )

    # Tight dual-threshold ramp relative to sampled screen dominance:
    # dom <= lo -> solid foreground; dom >= hi -> pure transparent; between -> unpremultiplied AA
    lo = 20 if is_green else 26
    hi = max(62, int(bg_dom * 0.35)) if is_green else max(76, int(bg_dom * 0.42))
    span = float(hi - lo)

    is_trans = bytearray(w * h)

    for y in range(h):
        row = y * w
        for x in range(w):
            r, g, b, _ = px[x, y]
            if is_green:
                dom = g - (r if r > b else b)
                screen_bright = g >= 58
            else:
                # Hue-pure magenta dominance: penalizes R!=B imbalance so blue-violet
                # lavender petals, purple grapes, and ruby raspberries stay 100% solid!
                dom = (r if r < b else b) - g - int(abs(r - b) * 0.72)
                screen_bright = (r >= 70 and b >= 70) and (r + b >= 155)

            if not screen_bright or dom <= lo:
                continue

            if dom >= hi:
                px[x, y] = (0, 0, 0, 0)
                is_trans[row + x] = 1
                continue

            # Soft anti-aliased transition pixel: recover un-premultiplied foreground color
            t = (dom - lo) / span
            alpha_f = max(0.0, min(1.0, 1.0 - t))
            alpha_i = int(round(alpha_f * 255))
            if alpha_i < 20:
                px[x, y] = (0, 0, 0, 0)
                is_trans[row + x] = 1
                continue

            inv_a = 1.0 / max(alpha_f, 0.22)
            fr = int(max(0, min(255, (r - (1.0 - alpha_f) * bg_r) * inv_a)))
            fg = int(max(0, min(255, (g - (1.0 - alpha_f) * bg_g) * inv_a)))
            fb = int(max(0, min(255, (b - (1.0 - alpha_f) * bg_b) * inv_a)))

            # Despill edge pixel immediately
            if is_green:
                cap = max(fr, fb)
                if fg > cap:
                    fg = cap
            else:
                # Suppress magenta bounce on semi-transparent fringe pixels
                excess = min(fr, fb) - fg
                if excess > 0:
                    fr = max(0, fr - excess)
                    fb = max(0, fb - excess)

            px[x, y] = (fr, fg, fb, alpha_i)

    # 2-pass border despill (strips any faint 1-2px green/magenta bounce clinging to dark outlines)
    near_trans = bytearray(is_trans)
    for _pass in range(2):
        next_near = bytearray(near_trans)
        for y in range(1, h - 1):
            row = y * w
            for x in range(1, w - 1):
                idx = row + x
                if is_trans[idx]:
                    continue
                touches = (
                    near_trans[idx - 1]
                    or near_trans[idx + 1]
                    or near_trans[idx - w]
                    or near_trans[idx + w]
                    or near_trans[idx - w - 1]
                    or near_trans[idx - w + 1]
                    or near_trans[idx + w - 1]
                    or near_trans[idx + w + 1]
                )
                if not touches:
                    continue
                next_near[idx] = 1
                r, g, b, a = px[x, y]
                if a == 0:
                    continue
                if is_green:
                    cap = max(r, b)
                    if g > cap + 2:
                        # Blend away green spill without darkening luminance harshly
                        spill = g - cap
                        new_g = cap + 2
                        # Slightly warm neutral compensation so dark brown outlines stay rich
                        px[x, y] = (min(255, r + spill // 6), new_g, min(255, b + spill // 8), a)
                else:
                    mn_rb = r if r < b else b
                    pure_mag = mn_rb - g - int(abs(r - b) * 0.45)
                    if pure_mag > 2:
                        # Despill balanced magenta fringe right along the transparent border
                        drop = int(pure_mag * (0.92 if _pass == 0 else 0.6))
                        nr = max(g, r - drop)
                        nb = max(g, b - drop)
                        px[x, y] = (nr, g, nb, a)
        near_trans = next_near

    return rgba


def remove_background_auto(img: Image.Image, mode: str = "auto") -> tuple[Image.Image, str]:
    """Auto-select chroma-green, chroma-magenta, or white cutout pipeline."""
    detected_mode, bg_rgb = detect_chroma_mode(img)
    use_mode = detected_mode if mode == "auto" else mode
    if use_mode in ("chroma-green", "chroma-magenta"):
        return remove_background_chroma(img, use_mode, bg_rgb), use_mode
    return remove_background_floodfill(img), "white"


def process_sheet(
    raw_path: Path,
    out_png: Path,
    out_json: Path,
    item_names: list[str] | None = None,
    mode: str = "auto",
) -> dict:
    raw = Image.open(raw_path)
    cutout, used_mode = remove_background_auto(raw, mode=mode)

    x_cuts = find_grid_cuts(cutout, GRID_COLS, axis=0)
    y_cuts = find_grid_cuts(cutout, GRID_ROWS, axis=1)

    atlas = Image.new("RGBA", (CELL_SIZE * GRID_COLS, CELL_SIZE * GRID_ROWS), (0, 0, 0, 0))
    cells_meta = []

    idx = 0
    for row in range(GRID_ROWS):
        for col in range(GRID_COLS):
            crop = cutout.crop((x_cuts[col], y_cuts[row], x_cuts[col + 1], y_cuts[row + 1]))
            crop = clean_small_specks(crop, min_pixels=60)
            bbox = crop.getbbox()

            dest_x = col * CELL_SIZE
            dest_y = row * CELL_SIZE

            if bbox is None:
                idx += 1
                continue

            trimmed = crop.crop(bbox)
            tw, th = trimmed.size
            scale = min(INNER_MAX / max(1, tw), INNER_MAX / max(1, th))
            nw = max(1, int(round(tw * scale)))
            nh = max(1, int(round(th * scale)))
            resized = trimmed.resize((nw, nh), Image.Resampling.LANCZOS)

            off_x = (CELL_SIZE - nw) // 2
            off_y = (CELL_SIZE - nh) // 2
            atlas.paste(resized, (dest_x + off_x, dest_y + off_y), resized)

            alpha_hist = resized.getchannel("A").histogram()
            opaque_px = sum(alpha_hist[38:])
            opaque_ratio = round(opaque_px / max(1, nw * nh), 3)

            name = item_names[idx] if item_names and idx < len(item_names) else f"item_{idx + 1:02d}"
            cells_meta.append(
                {
                    "index": idx,
                    "row": row,
                    "col": col,
                    "name": name,
                    "region": [dest_x + off_x, dest_y + off_y, nw, nh],
                    "cell_region": [dest_x, dest_y, CELL_SIZE, CELL_SIZE],
                    "opaque_ratio": opaque_ratio,
                }
            )
            idx += 1

    out_png.parent.mkdir(parents=True, exist_ok=True)
    out_json.parent.mkdir(parents=True, exist_ok=True)
    atlas.save(out_png, "PNG", optimize=True)

    manifest = {
        "sheet": out_png.name,
        "width": atlas.width,
        "height": atlas.height,
        "cell_size": CELL_SIZE,
        "cutout_mode": used_mode,
        "item_count": len(cells_meta),
        "items": cells_meta,
    }
    out_json.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    return manifest


if __name__ == "__main__":
    if len(sys.argv) < 3:
        print("Usage: python process_sheets.py <raw_png> <out_png> [out_json]")
        sys.exit(1)
    raw_p = Path(sys.argv[1])
    out_p = Path(sys.argv[2])
    json_p = Path(sys.argv[3]) if len(sys.argv) > 3 else out_p.with_suffix(".json")
    info = process_sheet(raw_p, out_p, json_p)
    print(f"Processed {raw_p.name} -> {out_p.name} ({info['item_count']} sprites)")
