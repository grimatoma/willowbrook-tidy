# Willowbrook Tidy (Playable Demo MVP)

**[Play Live Web Demo →](https://grimatoma.github.io/willowbrook-tidy/)**

A cozy, story-driven isometric hidden-object & layered sorting puzzle game built in **Godot 4.6** for **mobile portrait** (`1080×1920`).

See the full Game Design PRD in [docs/GAME_DESIGN_PRD.md](docs/GAME_DESIGN_PRD.md).

## Key Features Implemented
- **3 Story-Driven Isometric Town Dioramas:**
  1. *Chapter 1 — Mina's Beauty Parlor & Courtyard* (`46` items, 5 categories including **Hair Styling** & **Nail Care**)
  2. *Chapter 2 — Bram's Corner Bakery & Terrace* (`74` items, 7 categories)
  3. *Chapter 3 — Willowbrook Market Square* (`104` items, 8 categories)
- **18 Category Sprite Sheets (`288` Unique Cutout Props):** `2048×2048` transparent 4×4 atlases with rich semantic variety per category + tap-to-peek Category Guides on Mission Boxes.
- **True Opaque-Pixel Occlusion (Configurable, Default `30%`):** Computed strictly on non-transparent object pixels (ignoring transparent sprite bounding boxes on both target and upper blockers). Adjust live from `0%–100%` via the in-game **`⚙ Tune`** drawer, with an optional live `%` & zone overlay toggle.
- **Infinitely Expandable Concurrent Golf-Par Bank:** Starts with 5 Par slots and expands infinitely without hard-failing. Tracks peak concurrent usage as a live signed Golf Score (`-5` Spotless → `-2` Eagle → `-1` Birdie → `E` Par → `+1` Bogey...) with staggered marimba-pitched auto-flush chains.
- **Procedural Clutter Generator + Automated Par-5 Validator:** Places layered clutter piles inside hand-authored isometric `PlacementZoneData` polygons and runs a headless solver guaranteeing `100%` clearability within Par (`<= 5` peak concurrent slots).

## How to Play / Run in Godot 4.6
1. Open Godot `4.6.2` and import `project.godot` from this folder.
2. Press **F5** (Play) to launch the portrait mobile preview window (`460×820` scaled from `1080×1920`).
3. On the **Town Map**, click **Chapter 1** (or toggle **Unlock All Chapters (Demo)** at the bottom to jump straight into Chapters 2 or 3).
4. **Controls (Touch & Desktop Mouse):**
   - **Tap / Left-Click:** Pick top-most unblocked object (or tap any Mission Box to open its Category Guide).
   - **Drag / Left-Drag:** Pan across the isometric diorama.
   - **Pinch / Mouse Wheel:** Zoom in & out (`0.55×`–`2.60×`).
   - **`⚙ Tune` Button:** Tinker with the **Max Pickable Opaque Occlusion %** slider (`0%–100%`, starts at `30%`), toggle live opaque `%` badges & placement zones, or generate a fresh validated seed.

## Asset & Verification Tools
- **Process a raw 4×4 white-background sprite sheet into a transparent `2048×2048` atlas:**
  ```powershell
  python tools\process_sheets.py <raw_sheet.jpg> assets\sprites\categories\<cat_id>.png
  ```
- **Run the headless Godot automated verification & Par-5 solver stress test:**
  ```powershell
  Godot_v4.6.2-stable_win64_console.exe --headless --path . --script res://tools/verify_mvp.gd
  ```
