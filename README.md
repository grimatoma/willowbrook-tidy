# Willowbrook Tidy (2.5D Web Demo MVP)

**[Play Live Web Demo →](https://grimatoma.github.io/willowbrook-tidy/)**

A cozy, story-driven **2.5D isometric** hidden-object & layered sorting puzzle web app built with **HTML/CSS + TypeScript + Three.js** (mobile portrait first, desktop framed).

See the full Game Design PRD in [docs/GAME_DESIGN_PRD.md](docs/GAME_DESIGN_PRD.md).  
*(The earlier Godot 4.6 prototype is preserved in Git history at tag `godot-mvp-v1`.)*

## Key Features Implemented
- **Three.js 2.5D Isometric Stage + Native HTML/CSS Mobile HUD:**
  - Real 3D camera tilt (`0°–42°`, default `22°`), orbit yaw (right-drag / Shift-drag), pan, and pinch/wheel zoom over floating town dioramas.
  - Stacked objects render with real physical vertical Z-layering, soft drop shadows, and miniature wooden-token thickness rims—keeping `< 150 KB` gzipped JS + lazy-loaded WebP sprite sheets for near-instant web loading.
- **3 Story-Driven Isometric Town Dioramas:**
  1. *Chapter 1 — Mina's Beauty Parlor* (`46` items, 5 categories including **Hair Styling** & **Nail Care**)
  2. *Chapter 2 — Bram's Corner Bakery* (`74` items, 7 categories)
  3. *Chapter 3 — Willowbrook Market Square* (`104` items, 8 categories)
- **18 Category Sprite Sheets (`288` Unique Cutout Props):** `2048×2048` WebP 4×4 atlases with pre-baked `48×48` opaque alpha bitmasks + tap-to-peek Category Guides on Mission Boxes.
- **True Opaque-Pixel Occlusion (Configurable, Default `30%`):** Computed strictly on non-transparent object pixels vs. upper blocker opaque pixels (never sprite bounding squares). Adjust live via **`⚙ Tune`** with an optional live `%` & 3D placement-zone overlay.
- **Infinitely Expandable Concurrent Golf-Par Bank:** Starts at `-5` (0 concurrent), tracks peak concurrent occupancy as a live signed Golf Score (`-5` Spotless → `-2` Eagle → `-1` Birdie → `E` Par → `+1` Bogey...), expands infinitely via native horizontal scroll without hard-failing, and auto-flushes matches in a marimba-pitched chain.
- **Procedural Clutter Generator + 128-Bit Headless Par-5 Validator:** Guarantees 100% clearable Par-5 layouts in `< 4 ms` per scene.

## Local Development & Verification
```powershell
npm install
npm run dev      # Start local Vite dev server (http://localhost:5173)
npm test         # Run opaque-pixel, Golf-Par Bank & 45-layout Par-5 solver tests
npm run build    # Type-check and build production bundle in dist/
```

## Asset Pipeline
- Slice a raw 4×4 white-background sprite sheet PNG into a transparent `2048×2048` atlas:
  ```powershell
  python tools\process_sheets.py <raw_sheet.jpg> assets\sprites\categories\<cat_id>.png
  ```
- Optimize dioramas/sheets to WebP and bake `48×48` alpha bitmasks into `public/assets/`:
  ```powershell
  python tools\build_web_assets.py
  ```
