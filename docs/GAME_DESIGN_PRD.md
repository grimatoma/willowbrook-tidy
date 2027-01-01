# Game Design PRD: *Willowbrook Tidy* (Working Title)

**Document Version:** 1.2 (HTML + Three.js 2.5D Web App Spec)  
**Target Platform:** Mobile-First Portrait Web App (iOS Safari, Android Chrome, Desktop Framed)  
**Engine / Stack:** HTML/CSS + TypeScript + Three.js (Vite)  
**Genre:** Cozy Story-Driven Hidden-Object & Layered Sorting Puzzle  
**Scope:** 3-Scene Playable Demo (Isometric Town Dioramas)  
**Monetization / Boosters:** None (MVP)

---

## 1. Executive Summary & Vision

### 1.1 High Concept
**Willowbrook Tidy** is a mobile portrait hidden-object and spatial-sorting puzzle game set across charming, cluttered **isometric town dioramas**. Players clean up entire town blocks piece by piece by fulfilling **category-based missions** (e.g., *Hair Styling*, *Nail Care*, *Baked Goods*) where every item looks distinct—rewarding real visual recognition rather than matching identical clones. Objects physically stack and overlap, forcing players to uncover hidden items layer by layer while managing an **infinitely expandable "Golf-Par" Bank** (Par = 5 slots) that never hard-fails the player but challenges them to finish at or under Par.

### 1.2 Core Design Pillars
1. **Semantic Category Thinking Over Clone-Hunting:** Missions ask for broad, recognizable real-world categories populated by richly varied objects (e.g., *Hair Styling* includes a hair dryer, curling iron, straightener, round brush, hair rollers, and claw clips; *Nail Care* spans many bottle shapes, colors, clippers, and files).
2. **Tactile Layered Uncovering:** Objects stack with true depth and occlusion. Players peel messy piles from top to bottom, deciding when to temporarily park blocking items in their Bank to reach buried targets underneath.
3. **Zero-Wall "Golf-Par" Bank:** Instead of punishing players with hard game-overs or paywalls when the 5-slot Bank fills up, the Bank expands indefinitely—tracking every extra slot beyond 5 as **Over Par (`+1`, `+2`, ...)** for mastery and replayability.
4. **Story-Driven Isometric Diorama Transformations:** Three connected chapters restore a cozy town block-by-block, culminating in sparkling before/after scene reveals and short character story beats.
5. **Procedural Clutter with Guaranteed Par-5 Solvability:** Layouts are procedurally populated inside hand-authored diorama zones and verified by an automated headless solver so every generated board is mathematically guaranteed solvable within 5 Bank slots.

### 1.3 MVP Spec Snapshot

| Dimension | Specification |
| :--- | :--- |
| **Platform & Input** | Mobile Portrait (Touch: tap, drag-pan, pinch-zoom) + Desktop mouse fallback |
| **Engine** | HTML/CSS + TypeScript + Three.js (2.5D Isometric Stage, Vite) |
| **MVP Content** | 3 playable isometric town diorama scenes + lightweight Town Map & Story beats |
| **Missions** | Category-based (`N` distinct/varied items per category), 2–3 active missions at once |
| **Bank (Holding Tray)** | 5 Par slots, infinitely expandable; extra slots beyond 5 tracked as Golf Par score |
| **Pacing** | **Mix:** Unpressured story play (no fail timer) + optional Par-Time / Rush mastery goals |
| **Level Generation** | Procedural placement within diorama zones + automated Par-5 solvability validation |
| **Asset Pipeline** | Large per-category sprite sheets (10–16+ distinct items/variants per category) |
| **Explicitly Deferred** | Boosters, extra interactive mechanics (drawers/doors), monetization, live-ops |

---

## 2. Core Gameplay Loop & Mechanics

### 2.1 Core Loop Flow

```mermaid
flowchart TD
    A["Inspect Isometric Diorama (Pan & Zoom)"] --> B["Player Taps Screen Coordinate"]
    B --> C{"Pixel-Alpha Top-Most Item Hit?"}
    C -- "No (Background)" --> A
    C -- "Yes" --> D{"Opaque-Pixel Occlusion <= 30% (Configurable)?"}
    D -- "No (Buried / Pinned)" --> E["Stuck Wiggle + Highlight Blocking Top Items"]
    E --> A
    D -- "Yes (Pickable)" --> F{"Matches Any Active Mission Category?"}
    F -- "Yes" --> G["Fly Item to Active Mission Box + Recalculate Local Occlusion"]
    F -- "No" --> H["Fly Item to Holding Bank + Recalculate Local Occlusion"]
    H --> I{"Bank Count > Current Capacity?"}
    I -- "Yes (Beyond Slot 5)" --> J["Expand Bank (+1 Overflow Slot) & Update Golf Par Peak"]
    I -- "No" --> A
    J --> A
    G --> K{"Mission Box Full (N/N)?"}
    K -- "No" --> A
    K -- "Yes" --> L["Complete Box Animation & Slide In Next Mission"]
    L --> M["Auto-Flush Matching Items from Bank to New Mission"]
    M --> N{"All Scene Items Cleared?"}
    N -- "No" --> A
    N -- "Yes" --> O["Diorama Before/After Reveal, Golf-Par Scorecard & Story Outro"]
```

### 2.2 Controls & Camera (Mobile Portrait)
- **Tap to Pick:** Single touch release with `< 12 px` travel distance triggers top-most hit evaluation.
- **Drag to Pan:** Single-finger drag moves the `Camera2D` smoothly across the isometric diorama, clamped cleanly to scene margins with subtle rubber-band damping.
- **Pinch to Zoom:** Two-finger pinch zooms smoothly between `0.85×` (full diorama overview) and `2.5×` (detailed pile inspection). Desktop test builds support Mouse Wheel zoom + Left/Right-drag pan.
- **Viewport Safe Areas:** Top HUD and bottom Bank respect `DisplayServer.get_display_safe_area()` for notches, Dynamic Island, and gesture bars.

### 2.3 Category Mission System
- **Active Mission Slots:** Up to **3 active Mission Boxes** pinned at the top of the screen (Scene 1 opens with 2 active boxes for gentle onboarding, scaling to 3 partway through and across Scenes 2–3).
- **Mission Card Display:** Each box displays:
  - **Category Title** (e.g., `Hair Styling`)
  - **Category Emblem Icon** (clear stylized badge representing the theme)
  - **Progress Counter & Fill Bar** (e.g., `2 / 5`)
- **Semantic Variety Requirement:** A mission asking for `5 Hair Styling` items does **not** spawn 5 identical blow dryers; it draws from diverse object types and colorways across the *Hair Styling* sprite sheet (hair dryer, curling iron, flat iron, paddle brush, hair rollers, comb, claw clip).
- **Tap-to-Peek Category Guide (Zero-Frustration UX):** Because semantic categories require thinking, tapping any active Mission Box briefly opens a lightweight tooltip card showing a 1-line hint and 3–4 monochrome example silhouettes (e.g., *"Tools for drying, brushing, curling, or clipping hair"*)—helping players understand category boundaries without revealing locations on the board.
- **Category Exclusivity Rule:** Every category defines an `exclusive_with` list of semantically overlapping categories that **cannot** co-spawn in the same scene (e.g., *Hair Styling* and *Sewing/Crafts* are mutually exclusive so "scissors" never creates ambiguity; *Tea & Cups* and *Coffee Gear* are mutually exclusive or clearly merged).
- **Mission Queue:** Each scene has a deterministic ordered queue of missions covering 100% of items placed in the scene. Upcoming missions remain hidden by default to create meaningful Bank decisions (configurable via `preview_next_mission: bool = false`).

### 2.4 Stacking, Hit-Testing & Occlusion Rules
- **Explicit Layering (`stack_z`):** Every placed object has a deterministic draw/stack order combining its diorama surface elevation and local pile height.
- **Pixel-Accurate Hit-Testing:** Taps iterate candidate items in descending `stack_z` order and query pre-baked alpha bitmasks (`alpha >= 0.15`). A player can never click *through* opaque pixels of an overlapping upper item.
- **Occlusion Lock Threshold (`max_pickable_occlusion = 0.30`, Configurable):**
  - **True Opaque-Pixel Math (Not Bounding Boxes):** Occlusion is computed strictly on **non-transparent object pixels** (`alpha >= 0.15`) against **non-transparent pixels** of higher-`stack_z` items—transparent padding inside either sprite's square rectangle is completely ignored:
    `occlusion_ratio(A) = occluded_opaque_pixels(A) / total_opaque_pixels(A)` where an opaque pixel `p` of `A` is occluded iff some active item `B` with `B.stack_z > A.stack_z` has an **opaque** pixel at `p`'s world coordinate.
  - **Pickable (`<= max_pickable_occlusion`, default `0.30`):** Full brightness; tapping collects or banks the item immediately.
  - **Pinned / Buried (`> max_pickable_occlusion`):** Rendered with a subtle depth darkening tint (`Color(0.78, 0.76, 0.82)`) so players intuitively read depth. Tapping an exposed sliver plays a brief damped wiggle (`±6 px`), soft muted thud, and pulses a warm outline on the blocking item(s) directly overlapping it—teaching players to clear top blockers first.
  - **Live Configurability:** `max_pickable_occlusion` is exposed both as an `@export_range(0.0, 1.0, 0.05)` setting on the board/config resource **and** as a live slider in a collapsible Dev/Tinker Drawer so you can fine-tune the threshold (`0.30`, `0.45`, `0.60`, etc.) in real time during playtesting.
- **Incremental Updates:** Picking an item only recomputes `occlusion_ratio` for lower-`stack_z` items whose bounding boxes intersect the removed item.

### 2.5 Infinitely Expandable "Golf-Par" Bank
- **Base Capacity (Par = 5):** Five visually distinct, grounded slots sit in the bottom tray inside a clean "Par 5" frame.
- **Purpose:** Serves two organic gameplay roles:
  1. **Strategic Uncovering:** Intentionally pulling blocking non-mission items off a pile to free buried targets underneath.
  2. **Misclassification Buffer:** Absorbing wrong taps when a player misjudges an item's category.
- **Auto-Transfer (Auto-Flush):** Whenever a mission completes and a new category box slides in, any matching items already sitting in the Bank **automatically launch** into the new Mission Box in a brisk staggered arc (`0.08s` apart), immediately freeing their slots.
  - *Chain Completion:* If auto-flushed items immediately fill the new box, it completes in a satisfying chain reaction and triggers the next box!
- **Infinite Overflow & Par Tracking:**
  - When all 5 Par slots are full and the player taps another non-mission item, **no game-over occurs**. Instead, the tray smoothly expands to append Slot #6 (`+1`), Slot #7 (`+2`), etc. (transitioning cleanly into a horizontally scrollable or auto-compacting strip once `> 6` slots are active).
  - **Golf-Par Scoring Metric (Peak Concurrent Slots, Including Under-Par):**
    - Track **`peak_bank_used`** (maximum **concurrent** items held in the Bank at any single moment during the scene).
    - **`par_score = peak_bank_used - 5`** (a true signed golf score!).
    - **Live HUD Display:** Starts at `-5` (0 concurrent used) and climbs only when a new peak concurrent high-water mark is reached—creating clean strategic tension as players try to hold an Under-Par score.
    - **End-of-Level Golf Tiers:**
      - **`-5` (Peak 0):** Spotless / Condor
      - **`-4` to `-3` (Peak 1–2):** Albatross
      - **`-2` (Peak 3):** Eagle
      - **`-1` (Peak 4):** Birdie
      - **`E` (Peak 5):** Even Par *(Target Mastery)*
      - **`+1` (Peak 6):** Bogey *(+1 Over Par)*
      - **`+2` (Peak 7):** Double Bogey *(+2 Over Par)*
      - **`+N` (Peak 5 + N):** `+N` Over Par *(still clears the scene and advances the story!)*

### 2.6 Pacing — "Mix" Mode Design
To blend cozy story enjoyment with optional puzzle mastery:
1. **Default Story Play (Relaxed Core):** No countdown game-over timer. Players explore the diorama at their own pace while aiming for **Bank Par (`E`)**.
2. **Mastery Targets (Dual-Goal Scorecard):** Each scene awards two independent completion stamps on the Town Map:
   - **Tidy Par Stamp:** Finish with `0` extra Bank slots (`peak_bank_used <= 5`).
   - **Brisk Pace Stamp:** Finish under the scene's generous **Par Time** (e.g., `2:30` / `4:00` / `5:30`), tracked by an unobtrusive optional timer (toggleable in Pause settings for pure Zen play).
3. **Optional Rush Replay Mode (Post-Clear Toggle):** After clearing a scene once in Story mode, players can optionally replay with a fresh procedural seed in **Timer Challenge** mode for replayability.

---

## 3. Story & 3-Scene Isometric Town MVP

### 3.1 Narrative Premise: *The Great Gust of Willowbrook*
On the eve of the annual **Autumn Market Festival**, a freak hillside windstorm—coupled with an overturned delivery wagon—sweeps through the miniature town of **Willowbrook**, scattering every shopkeeper's wares, tools, and treasures into towering chaotic piles across the town.

You play as **Pip**, Willowbrook's eager apprentice organizer, guided by **Mayor Fern**. Block by block, you restore each isometric neighborhood before the festival lanterns are lit.

### 3.2 Narrative Delivery Format (Lightweight for MVP)
- **Town Map Hub:** A single illustrated isometric overview of the 3 connected town blocks. Uncleared blocks show tiny swirling clutter clouds; cleared blocks glow cleanly with their earned **Par** and **Pace** stamps.
- **Pre-Scene Intro:** 2–3 crisp portrait dialogue lines (`< 10s`, tap-to-advance / Skip button) setting the shopkeeper's predicament.
- **Mid-Scene Micro-Reaction:** At `50%` items cleared, a non-blocking speech toast appears briefly at the top edge (*"Oh! I can finally see my counter again!"*).
- **Post-Scene Transformation:** Camera smoothly pulls back to show the entire sparkling diorama, offers a **"Hold to View Before"** wipe/toggle button, shows the **Golf-Par Scorecard**, and delivers a 2–3 line story payoff unlocking the next scene.

### 3.3 MVP Level Progression Breakdown

| Scene | Location & Shopkeeper | Story Hook | Viewport & Pan | Target Items | Categories | Active Boxes | Stack Depth | Par Time |
| :--- | :--- | :--- | :--- | :---: | :---: | :---: | :---: | :---: |
| **Scene 1** | **Mina's Beauty Parlor & Courtyard** | Mina's festival makeover studio burst open onto the front patio right before her first clients arrive. | Compact (`1.2×` pan) | **48–56** | **5** | 2 → 3 | 2–3 layers | `2:30` |
| **Scene 2** | **Bram's Corner Bakery & Terrace** | Baker Bram's morning crates tumbled across the café awning, counters, and sidewalk tables. | Medium (`1.6×` pan) | **75–90** | **7** | 3 | 3–4 layers | `4:00` |
| **Scene 3** | **Willowbrook Market Square** | The central fountain plaza, florist cart, art booth, and music stand are buried under festival prep. | Wide (`2.0×` pan + zoom) | **110–130** | **9** | 3 | 4–5 layers | `5:30` |

### 3.4 Featured Category Lineup (Showcasing Rich Visual Variety)

#### Scene 1 — *Mina's Beauty Parlor & Courtyard* (5 Categories)
1. **Hair Styling** *(signature showcase)*: Hair dryer, curling iron, flat iron/straightener, diffuser nozzle, paddle brush, round barrel brush, wide-tooth comb, velcro hair rollers, claw clip, hair pins, spray bottle, salon cape.
2. **Nail Care** *(signature showcase)*: Varied nail polish bottles (square, round, diamond, pastel, glitter, neon), emery board/nail file, nail clippers, mini UV lamp, toe separator, cuticle pusher, polish remover bottle, cotton pad jar.
3. **Makeup & Vanity:** Lipstick tube, compact mirror, blush brush, eyeshadow palette, mascara wand, perfume atomizer, beauty sponge, powder puff, eyeliner pencil.
4. **Potted Plants & Florals:** Terracotta succulent, hanging fern, ceramic rose pot, watering can, flower bouquet, mini cactus, herb planter, orchid vase.
5. **Tea & Lounge Cups:** Porcelain teacup, floral teapot, ceramic mug, glass iced-tea tumbler, sugar bowl, saucer, tea tin, infuser spoon.

#### Scene 2 — *Bram's Corner Bakery & Terrace* (7 Categories)
1. **Baked Goods & Pastries:** Croissant, frosted cupcake, baguette, cinnamon roll, berry tart, pretzel, macaron stack, sliced pie, glazed donut, sourdough loaf.
2. **Coffee & Café Gear:** Espresso portafilter, French press, moka pot, pour-over kettle, coffee grinder, milk pitcher, to-go coffee cup, bean bag, tamper.
3. **Baking Tools:** Wooden rolling pin, wire whisk, piping bag, silicone spatula, measuring cups, flour sifter, muffin tin, oven mitt, pastry brush, cookie cutter.
4. **Fresh Fruit & Produce:** Red apple, banana bunch, strawberry basket, lemon, peach, pear, grape cluster, cherry bunch, orange slice, blueberry punnet.
5. **Gift Boxes & Ribbons:** Striped gift box, twine spool, satin bow, paper gift bag, wax seal stamp, scalloped gift tag, polka-dot parcel, ribbon roll.
6. **Picnic & Linens:** Folded checkered napkin, woven picnic basket, gingham tablecloth, thermos flask, bread cloth, apron, potholder, coaster set.
7. **Tableware & Glassware:** Ceramic plate, soup bowl, butter dish, cake stand, milk carafe, jam jar, wooden serving board, honey dipper.

#### Scene 3 — *Willowbrook Market Square* (9 Categories)
1. **Art & Stationery:** Fountain pen, watercolor palette, paintbrushes, sketchbook, colored pencil tin, tape dispenser, ruler, ink bottle, pastel chalks, wax crayons.
2. **Toys & Plushies:** Teddy bear, wooden train, spinning top, rubber duck, stackable rings, toy sailboat, plush bunny, Yo-Yo, miniature rocket, jack-in-the-box.
3. **Gardening Tools:** Hand trowel, pruning shears, gardening gloves, seed packets, bulb planter, spray mister, small rake, twine bundle, kneeling pad.
4. **Hats & Accessories:** Sun hat, knit beanie, beret, baseball cap, scarf, sunglasses, leather satchel, bow tie, wristwatch, umbrella.
5. **Musical Instruments:** Ukulele, tambourine, harmonica, wooden flute, maracas, melodica, hand bell, tuning fork, triangle, mini drum.
6. **Lanterns & Lighting:** Paper festival lantern, brass oil lamp, pillar candle, string-light spool, mason-jar fairy light, flashlight, candlestick, matchbox.
7. **Books & Scrolls:** Hardcover tome, pocket novel, rolled map scroll, leather journal, comic book, recipe binder, postcard stack, bookmark tassel.
8. **Hair Styling** *(reused sheet from Scene 1 — festival booth tie-in!)*
9. **Baked Goods & Pastries** *(reused sheet from Scene 2 — market stall tie-in!)*

> [!TIP]
> Reusing 2 polished category sheets in Scene 3 brings total unique sprite sheets for the 3-scene MVP to **19** (or **15–16** if Scene 2 also shares *Potted Plants* and Scene 3 shares *Tea & Cups* or *Gift Boxes* to keep art production lean).

---

## 4. Procedural Generation & Automated Validation Pipeline

Because levels are **procedurally generated with validation**, clutter must look intentional inside each isometric diorama *and* be mathematically fair.

```mermaid
flowchart LR
    A["SceneBlueprint + Seed"] --> B["1. Category & Variant Sampler"]
    B --> C["2. Zone-Aware Isometric Clutter Placer"]
    C --> D["3. Geometric & Visibility Checks"]
    D -- "Fail" --> C
    D -- "Pass" --> E["4. Build Alpha-Mask Blocking DAG"]
    E --> F["5. Headless Par-5 Solver Simulation"]
    F -- "Peak Bank > 5" --> G{"Mission Queue Swap Works?"}
    G -- "Yes" --> H["Accept Validated Level Layout"]
    G -- "No (Retry < 50)" --> C
    F -- "Peak Bank <= 5 & Depth OK" --> H
```

### 4.1 Diorama Placement Zones (`PlacementZoneData`)
Each isometric scene is not a blank rectangle—it defines **hand-authored isometric surface polygons** (`Polygon2D` regions) on top of the diorama artwork:
- **Zone Attributes:**
  - `zone_id` (e.g., `salon_vanity_table`, `courtyard_cobbles`, `porch_steps`)
  - `polygon: PackedVector2Array` (valid ground/table footprint in diorama space)
  - `elevation_layer: int` (e.g., `0` = street, `1` = porch/steps, `2` = tabletops/counters — ensures proper isometric depth ordering against static architecture!)
  - `affinity_categories: Dictionary` (weights mapping category IDs to spawn likelihood, e.g., `hair_styling: 3.0` on vanity porch, `0.6` on outer cobbles)
  - `max_stack_height: int` (e.g., `2` on narrow ledges, `5` in wide courtyard piles)

### 4.2 Phase 1: Category & Diversity Sampling
1. Load scene's category pool (verified free of `exclusive_with` conflicts).
2. For each category requiring `N` items (typically `N = 6–14` total, split into 1 or 2 missions of `4–8` items):
   - Shuffle the category's available `ItemDefinition` variants from its sprite sheet.
   - Draw **without replacement** first (guaranteeing maximum visual diversity before any sprite variant repeats).
   - Assign all items into the ordered `mission_queue`.

### 4.3 Phase 2: Zone-Aware Isometric Clutter Placement
1. **Cluster Anchors:** Generate `M` organic clutter pile centers inside valid `PlacementZone` polygons (weighted by polygon area and elevation).
2. **Affinity Routing:** Assign ~75% of each category's items to high-affinity zones (so scenes feel believable) and ~25% to wind-scattered spillover zones (keeping the hidden-object search surprising).
3. **Layered Pile Construction:**
   - Order items within each cluster so bulky props and small trinkets mix naturally—deliberately placing a controlled share (`blocker_ratio`, e.g., `0.45–0.65`) of larger items *above* smaller items from earlier or later missions to create genuine uncovering puzzles.
   - Apply subtle natural jitter:
     - **Rotation:** `±25°` for flat-lying clutter (brushes, files, pastries), `±8°` for upright isometric props (bottles, teapots, plants) via `ItemDefinition.max_tilt_deg`.
     - **Scale:** `ItemDefinition.base_scale * randf_range(0.95, 1.05)` so real-world proportions remain believable (a nail clip is never bigger than a hair dryer).
   - Assign final `stack_z` = `(elevation_layer * 1000) + cluster_z_index`.

### 4.4 Phase 3: Geometric Sanity Checks
- **Zone Containment:** Item pivot and ≥80% of its bounding box must stay inside its assigned `PlacementZone` (preventing floating items on walls or off the diorama island).
- **Anti-Duplicate Overlap:** Identical `ItemDefinition` variants never stack directly on top of each other.
- **Peak Coverage Sanity:** Even if an item starts 100% buried beneath a larger item (allowed for exciting reveals!), its bottom-most layer must still be reachable once top layers clear.

### 4.5 Phase 4: Automated Par-5 Solvability Solver
Before presenting any generated layout to the player, `LevelValidator` runs a fast headless simulation:
1. **Pre-compute Pairwise Alpha Overlap Matrix:** Using downscaled `64×64` cached `BitMap`s and AABB broad-phase culling, compute exact initial `occlusion_ratio` for every item and store each item's `blockers` list (higher-`stack_z` overlapping items).
2. **Simulate Player Execution:**
   - Initialize `active_missions` (first 2–3 from `mission_queue`), `bank = []`, `peak_bank = 0`.
   - Loop until all items are cleared:
     - **Step A (Auto-Flush):** Move any items in `bank` matching `active_missions` into their mission boxes; advance completed missions and repeat Step A until stable.
     - **Step B (Zero-Cost Greedy Pick):** Collect any currently pickable (`occlusion_ratio <= max_pickable_occlusion`, default `0.30`) item matching an active mission; update neighbors' occlusion; loop back to Step A.
     - **Step C (Minimal Blocker Uncover):** If no active-mission item is currently pickable, search blocking chains (BFS up to depth 4) for a buried active-mission item with the **lowest-cost blocker chain** (fewest non-mission blockers needed to drop its opaque-pixel `occlusion_ratio <= max_pickable_occlusion`, breaking ties by blockers whose categories appear soonest in `mission_queue`).
     - Push the top-most pickable blocker in that chain into `bank`, record `peak_bank = max(peak_bank, bank.size())`, and continue.
3. **Validation Criteria:**

| Check | Scene 1 Target | Scene 2 Target | Scene 3 Target |
| :--- | :---: | :---: | :---: |
| **100% Clearable (Zero Deadlocks)** | Required | Required | Required |
| **Solver Peak Bank (`<= 5` Par Guarantee)** | `<= 4` | `<= 5` | `<= 5` |
| **Minimum Bank Tension (Not Trivial)** | `>= 1` | `>= 2` | `>= 3` |
| **Layered / Initially Buried Items %** | `30%–50%` | `45%–65%` | `55%–75%` |

4. **Fast Repair Strategy:**
   - If `peak_bank > target`, first run up to **15 Mission Queue Permutations** (bringing heavy bottleneck categories earlier in the queue—solves most overflow cases in `< 10ms` without changing visual layout).
   - If still failing, swap `stack_z` on the worst bottleneck pair or advance the deterministic seed offset and regenerate (budget: `< 200ms` total on mobile; curated verified default seeds stored per story level for instant cold load!).

---

## 5. Sprite Sheet & Isometric Art Pipeline

### 5.1 Large Category Sprite Sheet Standard
Each object category is authored as a **single dedicated sprite sheet PNG** containing diverse item sub-types and color/style variants:
- **Resolution & Format:** `2048×2048 px` PNG (RGBA8, lossless, transparent background).
- **Grid Layout (MVP Standard):** Uniform **`4×4` grid (`512×512 px` cells = up to 16 unique items per sheet)** with `16 px` inner safe padding so items never bleed into neighboring cells. *(Easily scales to `5×4` or tightly packed atlases post-MVP.)*
- **Perspective & Lighting Rules:**
  - Consistent **isometric / 3/4 top-down angle (~30° pitch)** matching the town diorama backgrounds.
  - Consistent **soft top-left directional lighting** across all sheets.
  - **Crisp warm-dark silhouette outline** (`~3–4 px` at `512 px` source) so stacked objects read cleanly against both diorama surfaces and other clutter.
  - **No hard-baked cast shadows** in the PNG: cast shadows are rendered dynamically in Godot via an offset silhouette shadow pass scaled by `stack_z`, making lifting/peeling items feel tactile and grounded.

### 5.2 Godot Automated Sheet Importer (`res://tools/sheet_importer.gd`)
To eliminate tedious manual slicing for 150–200+ items, the MVP includes a lightweight `@tool` / `EditorScript` pipeline:
1. Reads each category PNG from `res://assets/sprites/categories/<category_id>.png` plus an optional simple JSON/CSV manifest (specifying `item_name`, `base_scale`, `max_tilt_deg`).
2. Scans every `512×512` cell, trims empty alpha margins automatically, and generates:
   - An `AtlasTexture` pointing into the shared category PNG (keeping GPU draw calls batched!).
   - An `ItemDefinition.tres` resource with `real_world_scale` and `max_tilt_deg`.
   - A pre-baked downscaled (`64×64`) `BitMap` saved or fast-cached for instant pixel-perfect hit-testing & occlusion math at runtime.

### 5.3 Isometric Diorama Background Layers
Each of the 3 town scenes consists of:
- **Base Clean Diorama PNG** (e.g., `2048×2048` or `2560×1920` floating isometric island block with cozy foliage/sky backdrop).
- **Optional Foreground Occluder Overlays** (e.g., an awning edge or wooden sign post on a higher `elevation_layer` for subtle parallax depth—never obscuring placement zones).
- **Sparkle / Clean-State Details** (hidden until cleared: warm festival lanterns turning on, chimney smoke particles, subtle dust-free shimmer).

---

## 6. Web App & Three.js 2.5D Technical Architecture

### 6.1 Stack & Runtime Configuration
- **Build & Runtime:** Vite 6 + TypeScript (`strict`) + Three.js (`WebGLRenderer`, `SRGBColorSpace`, `dpr <= 2`)
- **Viewport & Layout:** Native HTML/CSS mobile-first portrait shell (`100dvh` full-bleed on phones with `env(safe-area-inset-*)`; centered `500px` portrait frame on desktop)
- **3D 2.5D Stage (`DioramaRenderer.ts`):** Perspective camera with adjustable 3D diorama tilt (`0°–42°`, default `22°`), orbit yaw (`±28°`), smooth pan, pinch/wheel zoom, physical vertical stack height per layer, wooden-token backing rim, soft dynamic drop shadows, and exact 3D raycast → opaque-pixel UV hit-testing.
- **Asset Delivery:** Lazy-loaded `2048×2048` WebP category atlases (~350–420 KB each) with pre-baked `48×48` binary alpha bitmasks embedded in each category JSON manifest (`tools/build_web_assets.py`).

### 6.2 Repository Layout

```text
find/
├── index.html                 # Portrait mobile web entry point
├── package.json / vite.config.ts
├── docs/
│   └── GAME_DESIGN_PRD.md
├── public/assets/
│   ├── dioramas/              # WebP Town Map + Scenes 1-3 clean isometric dioramas
│   └── sprites/categories/    # 18 WebP 4x4 atlases + JSON manifests with baked 48x48 masks
├── src/
│   ├── main.ts / styles.css   # Cozy storybook HTML/CSS mobile UI
│   ├── audio/SoundFX.ts       # Web Audio API procedural ASMR SFX
│   ├── core/                  # BankManager, MissionManager, SaveManager (localStorage)
│   ├── data/                  # Type definitions, 18-category catalog, 3 scene blueprints
│   ├── engine/                # AlphaMask, OcclusionEngine, LevelValidator, ClutterGenerator, DioramaRenderer (Three.js)
│   └── ui/                    # AppController, SpritePreview
├── tests/
│   └── engine.test.ts         # Vitest opaque-pixel, Golf-Par & 45-layout Par-5 stress tests
└── tools/
    ├── process_sheets.py      # 4x4 sprite sheet background removal & atlas packer
    └── build_web_assets.py    # WebP encoder & 48x48 alpha bitmask baker
```

### 6.3 Core Data Schemas (`Resource` Classes)

```gdscript
# scripts/resources/item_definition.gd
class_name ItemDefinition
extends Resource

@export var id: StringName
@export var display_name: String
@export var category_id: StringName
@export var texture: AtlasTexture
@export var base_scale: float = 1.0
@export var max_tilt_deg: float = 20.0
@export var is_bulky_blocker: bool = false
```

```gdscript
# scripts/resources/category_definition.gd
class_name CategoryDefinition
extends Resource

@export var id: StringName
@export var display_name: String
@export var hint_description: String
@export var icon: Texture2D
@export var accent_color: Color = Color.WHITE
@export var sprite_sheet: Texture2D
@export var items: Array[ItemDefinition] = []
@export var exclusive_with: Array[StringName] = []
```

```gdscript
# scripts/resources/scene_blueprint.gd
class_name SceneBlueprint
extends Resource

@export var scene_id: StringName
@export var title: String
@export var default_seed: int = 1001
@export var diorama_scene: PackedScene
@export var category_pool: Array[CategoryDefinition] = []
@export var target_item_count: int = 52
@export var initial_active_missions: int = 2
@export var max_active_missions: int = 3
@export var par_time_seconds: float = 150.0
@export var intro_dialogue: Array[Resource] = []
@export var midpoint_toast: String = ""
@export var outro_dialogue: Array[Resource] = []
```

### 6.4 Performance & Opaque-Pixel Bitmask Optimization
Running true opaque-pixel occlusion (ignoring transparent sprite margins on **both** the target and overlapping blockers) across 130 stacked items on mobile requires care:
- **Downscaled Alpha Mask Cache (`64×64` bits per trimmed sprite):** On sheet load/import, downsample each item's `AtlasTexture` alpha channel (`alpha >= 0.15`) into a `BitMap` (max dimension `64 px`, ~512 bytes per item) and cache its exact list of **opaque pixel local coordinates** (`PackedVector2Array`, e.g., every opaque mask pixel or up to ~250 evenly stratified opaque samples—zero transparent background pixels included!).
- **Broad-Phase AABB Culling:** When calculating `occlusion_ratio` for item `A`, only test overlapping items `B` where `B.stack_z > A.stack_z` and `B.world_rect.intersects(A.world_rect)`.
- **Exact Shape-on-Shape Intersection:** For each cached opaque point `p` of `A`, transform `p` into world space (`A.transform * p`) and into each candidate blocker `B`'s local bitmask space (`B.inv_transform * world_p`). Mark `p` occluded **only if** `B.bitmap.get_bit(local_px)` is `true` (meaning `B`'s actual solid artwork covers `p`, not `B`'s empty transparent corner!).
- **Performance Result:** `occlusion_ratio = occluded_opaque_count / total_opaque_samples` runs in `< 0.3 ms` per pick while remaining 100% faithful to irregular item silhouettes (thin curling iron cords, teacup handles, crescent croissants, etc.).

---

## 7. Mobile Portrait UI, UX & Game Feel

### 7.1 Portrait Screen Layout (`1080×1920`)

```text
┌─────────────────────────────────────┐
│ [Safe Area / Status Bar Margin]     │
│ [← Map]   Mina's Parlor    32/52 ⏸  │  <- Compact Top Bar (~6%)
├─────────────────────────────────────┤
│ ┌──────────┐┌──────────┐┌──────────┐│
│ │ [Icon]   ││ [Icon]   ││ [Icon]   ││  <- Active Mission Boxes (~15%)
│ │ Hair     ││ Nail     ││ Potted   ││     (Tap box for Category Peek)
│ │ Styling  ││ Care     ││ Plants   ││
│ │ ▓▓▓░░ 3/5││ ▓░░░░ 1/5││ ░░░░░ 0/4││
│ └──────────┘└──────────┘└──────────┘│
│                                     │
│                                     │
│     [ Pannable / Zoomable           │  <- Playable Isometric Diorama (~63%)
│       Isometric Town Diorama ]      │     Full-bleed interactive canvas
│                                     │     with layered clutter piles
│                                     │
│                                     │
├─────────────────────────────────────┤
│  BANK (PAR 5)          [ SCORE: -3 ] │  <- Holding Bank Tray (~16%)
│ ┌────┐┌────┐┌────┐┌────┐┌────┐ +... │     5 grounded Par slots +
│ │ 🪮 ││ 🫖 ││    ││    ││    │ (exp)│     infinite overflow strip
│ └────┘└────┘└────┘└────┘└────┘      │
│ [Safe Area / Home Indicator Margin] │
└─────────────────────────────────────┘
```

### 7.2 Tactile Feedback & Cozy ASMR Juice
- **Valid Pick:** Instant `1.0 → 1.18` scale pop, dynamic shadow lifts/fades, item arcs smoothly along a quadratic Bézier curve (`0.30s`, `TRANS_BACK`) to its target Mission Box or Bank Slot.
- **Buried / Blocked Tap:** Damped horizontal wiggle (`±6 px`, `0.18s`), soft muffled wood/cloth thud, and a brief `0.35s` warm highlight pulse on the upper item(s) pinning it.
- **Mission Box Completion:** Box lid/ribbon bounce, soft confetti burst, ascending chord chime, smooth horizontal slide-out replaced by the next mission.
- **Bank Auto-Flush Chain:** Matching items launch from Bank to new Mission Box staggered by `0.08s`, pitching up a cozy marimba/kalimba scale with each chained item!
- **Overflow Expansion (`+1 Over Par`):** Smooth horizontal slide-open of the extra slot with an amber `+1` pill transition on the Par badge—clear feedback without harsh red buzzer sounds.
- **Scene Cleared Reveal:** UI fades cleanly, camera smoothly frames the whole diorama, sparkles pop across cleared surfaces, and a **"Hold to Peek Mess"** button lets players admire the before/after contrast.
- **Haptics:** Subtle mobile haptics (`Input.vibrate_handheld`) on pick (`12 ms`) and mission clear (`25 ms`), toggleable in settings.

---

## 8. MVP Scope, Milestones & Verification Plan

### 8.1 Scope Boundaries

| In Scope (Playable Demo MVP) | Out of Scope (Post-MVP) |
| :--- | :--- |
| 3 story-driven isometric town diorama scenes | Boosters (Hint, Undo, Magnet, Clear Bank) |
| Category missions with rich multi-variant sprite sheets | Extra mechanics (drawers, cabinets, trash sorting, physics drag) |
| Pixel-accurate top-most pick + occlusion depth locking | Monetization (Ads, IAP, Coins, Lives/Energy) |
| Infinitely expandable Bank with Golf-Par scoring (`Par 5`) | Cloud saves, leaderboards, daily live-ops challenges |
| Procedural clutter generator + automated Par-5 solver | Hand-crafted level editor UI (beyond Godot `Polygon2D` zones) |
| Town Map hub, short story dialogues, before/after reveal | Localization, advanced accessibility filters (stubbed cleanly) |
| Local save persistence (`user://save.json`) | Full soundtrack album (1 cozy looping track + SFX for MVP) |

### 8.2 Phased Development Roadmap

1. **Milestone 1 — Core Gameplay Sandbox (Placeholder Shapes):**
   - Godot 4 portrait project setup, `Camera2D` pan/zoom, `ClutterItem` pixel-alpha hit testing, `OcclusionEngine` (`64×64` bitmask sampling), Mission Boxes, and infinitely expandable Golf-Par Bank with auto-flush.
2. **Milestone 2 — Procedural Generator & Par-5 Validator:**
   - Isometric `PlacementZone` authoring, cluster clutter placer, headless `LevelValidator` solver guaranteeing `peak_bank <= 5`, and deterministic seed debugging overlay.
3. **Milestone 3 — Sprite Sheet Pipeline & Category Content:**
   - `@tool` `SpriteSheetImporter`, `CategoryDefinition` / `ItemDefinition` resources, initial category sprite sheets (starting with *Hair Styling*, *Nail Care*, *Makeup*, *Plants*, *Tea* for Scene 1 vertical slice).
4. **Milestone 4 — 3 Isometric Dioramas & Story Loop:**
   - Town Map hub, Scenes 1–3 diorama backgrounds + placement zones, pre/mid/post story dialogue beats, before/after reveal toggle, and local save persistence.
5. **Milestone 5 — Tactile Polish, Audio & Mobile Testing:**
   - Bézier flight animations, dynamic height shadows, ASMR SFX + marimba auto-flush pitch scaling, haptics, Android/iOS portrait export testing.

### 8.3 Acceptance & Verification Criteria
- **Solvability Guarantee:** Running `LevelValidator` across `100` random seeds per scene produces `100%` valid layouts with `solver_peak_bank <= 5` and zero deadlocks.
- **Generator Performance:** Seed generation + validation completes in `< 200 ms` on mid-range mobile hardware (and `< 50 ms` on desktop).
- **Runtime Frame Rate:** Steady `60 FPS` on mobile portrait during dense Scene 3 (`130` items) panning, zooming, and rapid auto-flush animations.
- **Touch Usability:** All pickable items reliably register taps at `1.0×–2.5×` zoom without accidentally triggering pan drags or piercing solid upper sprites.

---

## 9. Finalized Design Decisions (Locked for MVP)

| Decision Area | Locked Choice | Implementation Detail |
| :--- | :--- | :--- |
| **Golf-Par Bank Metric** | **Peak Concurrent Slots** | `par_score = peak_bank_used - 5` (high-water mark of simultaneous items in Bank) |
| **Under-Par Scoring** | **Enabled** | Full signed golf scoring (`-5` to `E` to `+N`) shown live on HUD & final scorecard |
| **Occlusion Threshold** | **Configurable, Default `30%`** | Exposed in Godot Inspector + live in-game Dev/Tinker slider (`0.0`–`1.0`, default `0.30`) |
| **Occlusion Geometry** | **True Opaque Pixels Only** | Computed strictly via opaque-on-opaque alpha `BitMap` overlap (never sprite bounding squares) |
| **MVP Prototype Art** | **Generated / Free Placeholder Art** | Start with generated stylized placeholder category sprite sheets & isometric diorama bases so Milestone 1–3 playtests look and feel close to final immediately |
