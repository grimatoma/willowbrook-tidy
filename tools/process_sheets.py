"""
Sprite sheet background remover & 4x4 atlas standardizer for Willowbrook Tidy.

Takes an AI-generated 4x4 sprite sheet on a flat white background, removes the
exterior white background via border + gutter BFS flood-fill (preserving white
interiors inside closed outlines), cleans anti-aliased white fringes, locates
adaptive 4x4 gutters, trims each sprite cleanly, and packs all 16 sprites into
a standardized 2048x2048 transparent PNG (512x512 cells) plus a JSON manifest.
"""

from __future__ import annotations

import json
import math
import sys
from collections import deque
from pathlib import Path
from PIL import Image


CELL_SIZE = 512
GRID_COLS = 4
GRID_ROWS = 4
PADDING = 24
INNER_MAX = CELL_SIZE - PADDING * 2  # 464 px


def is_bg_white(r: int, g: int, b: int, thresh: int = 232, chroma_max: int = 24) -> bool:
    mn = min(r, g, b)
    mx = max(r, g, b)
    return mn >= thresh and (mx - mn) <= chroma_max


def remove_background_floodfill(img: Image.Image) -> Image.Image:
    """Remove exterior white background via BFS flood-fill + edge de-fringe."""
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

    # Seed full outer perimeter
    for x in range(w):
        try_seed(x, 0)
        try_seed(x, h - 1)
    for y in range(h):
        try_seed(0, y)
        try_seed(w - 1, y)

    # Also seed pure-white pixels along approximate 4x4 interior gutter lines
    # so disconnected pockets between adjacent items get cleared cleanly.
    for gx in (w // 4, w // 2, (3 * w) // 4):
        for y in range(h):
            r, g, b, a = px[gx, y]
            if a < 20 or is_bg_white(r, g, b, thresh=244, chroma_max=12):
                try_seed(gx, y)
    for gy in (h // 4, h // 2, (3 * h) // 4):
        for x in range(w):
            r, g, b, a = px[x, gy]
            if a < 20 or is_bg_white(r, g, b, thresh=244, chroma_max=12):
                try_seed(x, gy)

    # 4-connected BFS flood-fill
    while q:
        x, y = q.popleft()
        if x > 0:
            nx, ny = x - 1, y
            idx = ny * w + nx
            if not visited[idx]:
                r, g, b, a = px[nx, ny]
                if a < 20 or is_bg_white(r, g, b):
                    visited[idx] = 1
                    bg[idx] = 1
                    q.append((nx, ny))
        if x + 1 < w:
            nx, ny = x + 1, y
            idx = ny * w + nx
            if not visited[idx]:
                r, g, b, a = px[nx, ny]
                if a < 20 or is_bg_white(r, g, b):
                    visited[idx] = 1
                    bg[idx] = 1
                    q.append((nx, ny))
        if y > 0:
            nx, ny = x, y - 1
            idx = ny * w + nx
            if not visited[idx]:
                r, g, b, a = px[nx, ny]
                if a < 20 or is_bg_white(r, g, b):
                    visited[idx] = 1
                    bg[idx] = 1
                    q.append((nx, ny))
        if y + 1 < h:
            nx, ny = x, y + 1
            idx = ny * w + nx
            if not visited[idx]:
                r, g, b, a = px[nx, ny]
                if a < 20 or is_bg_white(r, g, b):
                    visited[idx] = 1
                    bg[idx] = 1
                    q.append((nx, ny))

    # Apply transparent alpha to background & soften 1-2px near-white halo edges
    for y in range(h):
        row = y * w
        for x in range(w):
            if bg[row + x]:
                px[x, y] = (0, 0, 0, 0)

    # Punch enclosed pure-white holes (e.g., scissor rings, scrunchie centers, donut holes)
    # ONLY when the enclosed pocket is near-pure uniform white AND surrounded mainly by dark outline.
    hole_vis = bytearray(w * h)
    for y in range(1, h - 1):
        row = y * w
        for x in range(1, w - 1):
            idx = row + x
            if bg[idx] or hole_vis[idx]:
                continue
            r, g, b, a = px[x, y]
            if a < 200 or min(r, g, b) < 246 or (max(r, g, b) - min(r, g, b)) > 8:
                continue
            comp: list[tuple[int, int]] = []
            border_total = 0
            border_dark = 0
            hq: deque[tuple[int, int]] = deque([(x, y)])
            hole_vis[idx] = 1
            while hq:
                cx, cy = hq.popleft()
                comp.append((cx, cy))
                for dx, dy in ((-1, 0), (1, 0), (0, -1), (0, 1)):
                    nx, ny = cx + dx, cy + dy
                    if nx < 0 or nx >= w or ny < 0 or ny >= h:
                        continue
                    nidx = ny * w + nx
                    if bg[nidx]:
                        continue
                    nr, ng, nb, na = px[nx, ny]
                    if min(nr, ng, nb) >= 242 and (max(nr, ng, nb) - min(nr, ng, nb)) <= 12:
                        if not hole_vis[nidx]:
                            hole_vis[nidx] = 1
                            hq.append((nx, ny))
                    else:
                        border_total += 1
                        nlum = (nr * 299 + ng * 587 + nb * 114) // 1000
                        if nlum < 155:
                            border_dark += 1
            if 35 <= len(comp) <= (w * h) // 60 and border_total > 0 and (border_dark / border_total) >= 0.65:
                for cx, cy in comp:
                    bg[cy * w + cx] = 1
                    px[cx, cy] = (0, 0, 0, 0)

    # Second pass: clean 1px bright anti-alias halo touching transparent bg
    halo_updates: list[tuple[int, int, tuple[int, int, int, int]]] = []
    for y in range(1, h - 1):
        row = y * w
        for x in range(1, w - 1):
            if bg[row + x]:
                continue
            # Check if adjacent to background
            touches_bg = (
                bg[row + x - 1]
                or bg[row + x + 1]
                or bg[row - w + x]
                or bg[row + w + x]
            )
            if not touches_bg:
                continue
            r, g, b, a = px[x, y]
            lum = (r * 299 + g * 587 + b * 114) // 1000
            chroma = max(r, g, b) - min(r, g, b)
            if lum > 205 and chroma < 35:
                # Fade bright gray/white fringe smoothly
                new_a = max(0, min(255, int((240 - lum) * 6)))
                if new_a < 20:
                    halo_updates.append((x, y, (0, 0, 0, 0)))
                else:
                    # Un-premultiply slightly toward dark warm outline
                    halo_updates.append((x, y, (int(r * 0.45), int(g * 0.40), int(b * 0.36), new_a)))

    for x, y, val in halo_updates:
        px[x, y] = val

    return rgba


def find_grid_cuts(alpha_img: Image.Image, count: int, axis: int) -> list[int]:
    """Find adaptive gutter cuts near uniform 1/4, 2/4, 3/4 lines."""
    w, h = alpha_img.size
    a_px = alpha_img.load()
    length = w if axis == 0 else h
    other = h if axis == 0 else w

    profile = [0] * length
    step = 2  # fast 2px stride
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
            # Slight tie-breaker favoring proximity to ideal grid line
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


def process_sheet(raw_path: Path, out_png: Path, out_json: Path, item_names: list[str] | None = None) -> dict:
    raw = Image.open(raw_path)
    cutout = remove_background_floodfill(raw)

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

            # Compute opaque fill ratio inside trimmed sprite
            alpha_hist = resized.getchannel("A").histogram()
            opaque_px = sum(alpha_hist[38:])  # alpha >= 0.15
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
