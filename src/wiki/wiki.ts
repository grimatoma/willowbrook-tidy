import {
  buildSceneBlueprints,
  CATEGORY_METAS,
  formatTime,
  getCacheBustQuery,
  getVersionTag,
  loadCategoryCatalog,
  PAR_BANK_SLOTS,
} from "../data/catalog";
import type { CategoryDef, ItemDef, RawCategoryManifest, SceneBlueprint } from "../data/types";
import { loadSpecialAssets, type SpecialAssetBundle } from "../engine/SpecialAssets";
import { createItemIconImg } from "../ui/SpritePreview";
import "./wiki.css";

type WikiTab = "items" | "levels" | "atlases" | "matrix";
type BackdropMode = "bg-checker" | "bg-cobble" | "bg-dark" | "bg-white" | "bg-chroma";

interface ExtendedManifest extends RawCategoryManifest {
  cutout_mode?: string;
}

const BACKDROPS: Array<{ id: BackdropMode; label: string }> = [
  { id: "bg-checker", label: "Checker" },
  { id: "bg-cobble", label: "Patio" },
  { id: "bg-dark", label: "Walnut" },
  { id: "bg-white", label: "White" },
  { id: "bg-chroma", label: "Night" },
];

const ZONE_COLORS = ["#3fd973", "#4ca6f2", "#f29940", "#d959bf"];

class WikiApp {
  private root: HTMLElement;
  private scenes: SceneBlueprint[] = [];
  private categories = new Map<string, CategoryDef>();
  private specials: SpecialAssetBundle | null = null;
  private cutoutModes = new Map<string, string>();
  private maskDataUrls = new Map<string, string>();
  private fullSheetCache = new Map<string, Promise<HTMLImageElement>>();

  private activeTab: WikiTab = "items";
  private searchQuery = "";
  private chapterFilter = "all"; // "all" | "scene_1" | "scene_2" | "scene_3" | "unused"
  private backdrop: BackdropMode = "bg-checker";
  private showMaskOverlay = false;
  private showZoneOverlays = true;

  private contentHost!: HTMLElement;
  private toolbarHost!: HTMLDivElement;
  private tabButtons = new Map<WikiTab, HTMLButtonElement>();
  private modalHost!: HTMLDivElement;

  constructor(root: HTMLElement) {
    this.root = root;
  }

  async boot(): Promise<void> {
    this.root.innerHTML = `
      <div class="wiki-loading">
        <div class="wiki-spinner"></div>
        <div>Loading Willowbrook Asset Catalog...</div>
      </div>
    `;

    const q = getCacheBustQuery();
    this.scenes = buildSceneBlueprints("./assets");
    const [cats, specs] = await Promise.all([
      loadCategoryCatalog(async (catId) => {
        const res = await fetch(`./assets/sprites/categories/${catId}.json${q}`);
        if (!res.ok) throw new Error(`Failed to fetch ${catId}.json`);
        const data = (await res.json()) as ExtendedManifest;
        if (data.cutout_mode) {
          this.cutoutModes.set(catId, data.cutout_mode);
        }
        return data;
      }, "./assets"),
      loadSpecialAssets("./assets").catch(() => null),
    ]);
    this.categories = cats;
    this.specials = specs;

    this.renderShell();
    this.renderActiveTab();
  }

  private getChaptersUsingCategory(catId: string): SceneBlueprint[] {
    return this.scenes.filter((s) => s.categoryIds.includes(catId));
  }

  private getTotalItems(): number {
    let total = 0;
    for (const c of this.categories.values()) total += c.items.length;
    return total;
  }

  private getMaskOverlayUrl(item: ItemDef): string {
    const cached = this.maskDataUrls.get(item.id);
    if (cached) return cached;

    const { mw, mh, bits } = item.mask;
    const canvas = document.createElement("canvas");
    canvas.width = mw;
    canvas.height = mh;
    const ctx = canvas.getContext("2d")!;
    const imgData = ctx.createImageData(mw, mh);
    const data = imgData.data;

    for (let y = 0; y < mh; y++) {
      for (let x = 0; x < mw; x++) {
        const bitIdx = y * mw + x;
        const opaque = (bits[bitIdx >> 3] & (1 << (bitIdx & 7))) !== 0;
        const off = bitIdx * 4;
        if (opaque) {
          data[off] = 46;
          data[off + 1] = 216;
          data[off + 2] = 128;
          data[off + 3] = 215;
        } else {
          data[off + 3] = 0;
        }
      }
    }
    ctx.putImageData(imgData, 0, 0);
    const url = canvas.toDataURL("image/png");
    this.maskDataUrls.set(item.id, url);
    return url;
  }

  private loadSheetImage(url: string): Promise<HTMLImageElement> {
    const cached = this.fullSheetCache.get(url);
    if (cached) return cached;
    const p = new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = url;
    });
    this.fullSheetCache.set(url, p);
    return p;
  }

  private renderShell(): void {
    const shell = document.createElement("div");
    shell.className = "wiki-shell";

    // Header
    const header = document.createElement("header");
    header.className = "wiki-header";
    header.innerHTML = `
      <div class="wiki-brand">
        <div class="wiki-title-row">
          <h1>📖 Willowbrook Tidy — Asset Wiki</h1>
          <span class="wiki-ver">${getVersionTag()}</span>
        </div>
        <div class="wiki-sub">Live Game Catalog • Items, Alpha Masks, 4×4 Sprite Atlases, Chapters &amp; Placement Zones</div>
      </div>
      <div class="wiki-header-actions">
        <a class="wiki-btn mint" href="./index.html">← Play Game</a>
      </div>
    `;
    shell.appendChild(header);

    // Quick Stats Strip
    const totalProps = this.getTotalItems();
    const totalLevelItems = this.scenes.reduce((acc, s) => acc + s.targetItemCount, 0);
    const stats = document.createElement("section");
    stats.className = "wiki-stats-grid";
    stats.innerHTML = `
      <div class="stat-card"><div class="stat-num">${this.scenes.length}</div><div class="stat-lbl">Playable Chapters</div></div>
      <div class="stat-card"><div class="stat-num">${this.categories.size}</div><div class="stat-lbl">Item Categories</div></div>
      <div class="stat-card"><div class="stat-num">${totalProps}</div><div class="stat-lbl">Unique Prop Sprites</div></div>
      <div class="stat-card"><div class="stat-num">${totalLevelItems}</div><div class="stat-lbl">Clutter Spawns / Run</div></div>
      <div class="stat-card"><div class="stat-num">${PAR_BANK_SLOTS} Par</div><div class="stat-lbl">Golf Bank Target</div></div>
    `;
    shell.appendChild(stats);

    // Sticky Nav & Toolbar
    const navWrap = document.createElement("div");
    navWrap.className = "wiki-nav-wrap";

    const tabs = document.createElement("nav");
    tabs.className = "wiki-tabs";
    const tabDefs: Array<{ id: WikiTab; label: string }> = [
      { id: "items", label: `🧩 Items & Categories (${totalProps})` },
      { id: "levels", label: `🗺️ Levels & Maps (${this.scenes.length + 1})` },
      { id: "atlases", label: `🖼️ 4×4 Atlases (${this.categories.size})` },
      { id: "matrix", label: "📊 Coverage Matrix" },
    ];
    for (const td of tabDefs) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `wiki-tab ${this.activeTab === td.id ? "active" : ""}`;
      btn.textContent = td.label;
      btn.addEventListener("click", () => {
        this.activeTab = td.id;
        this.updateTabButtons();
        this.renderActiveTab();
      });
      tabs.appendChild(btn);
      this.tabButtons.set(td.id, btn);
    }
    navWrap.appendChild(tabs);

    this.toolbarHost = document.createElement("div");
    navWrap.appendChild(this.toolbarHost);
    shell.appendChild(navWrap);

    this.contentHost = document.createElement("main");
    shell.appendChild(this.contentHost);

    this.modalHost = document.createElement("div");
    shell.appendChild(this.modalHost);

    this.root.innerHTML = "";
    this.root.appendChild(shell);
  }

  private updateTabButtons(): void {
    for (const [id, btn] of this.tabButtons.entries()) {
      btn.classList.toggle("active", id === this.activeTab);
    }
  }

  private renderActiveTab(): void {
    this.toolbarHost.innerHTML = "";
    this.contentHost.innerHTML = "";

    if (this.activeTab === "items") {
      this.renderItemsToolbar();
      this.renderItemsTab();
    } else if (this.activeTab === "levels") {
      this.renderLevelsToolbar();
      this.renderLevelsTab();
    } else if (this.activeTab === "atlases") {
      this.renderBackdropOnlyToolbar("Inspect all 18 full 2048×2048 4×4 sprite atlases over any backdrop:");
      this.renderAtlasesTab();
    } else {
      this.renderMatrixTab();
    }
  }

  // ========================================================
  // TAB 1: ITEMS & CATEGORIES
  // ========================================================
  private renderItemsToolbar(): void {
    const bar = document.createElement("div");
    bar.className = "wiki-toolbar";

    const search = document.createElement("input");
    search.type = "search";
    search.className = "wiki-search";
    search.placeholder = "Search 288 items or 18 categories (e.g. scrunchie, bonsai, whisk)...";
    search.value = this.searchQuery;
    search.addEventListener("input", () => {
      this.searchQuery = search.value.trim().toLowerCase();
      this.renderItemsTab();
    });
    bar.appendChild(search);

    // Chapter filter pills
    const chGroup = document.createElement("div");
    chGroup.className = "pill-group";
    const chLabel = document.createElement("span");
    chLabel.className = "pill-label";
    chLabel.textContent = "Chapter:";
    chGroup.appendChild(chLabel);

    const chOpts: Array<{ id: string; label: string }> = [
      { id: "all", label: "All (18)" },
      ...this.scenes.map((s) => ({ id: s.sceneId, label: `Ch ${s.sceneIndex + 1}` })),
    ];
    const unusedCount = CATEGORY_METAS.filter((m) => this.getChaptersUsingCategory(m.id).length === 0).length;
    if (unusedCount > 0) {
      chOpts.push({ id: "unused", label: `Unused (${unusedCount})` });
    }

    for (const opt of chOpts) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `filter-pill ${this.chapterFilter === opt.id ? "active" : ""}`;
      btn.textContent = opt.label;
      btn.addEventListener("click", () => {
        this.chapterFilter = opt.id;
        this.renderItemsToolbar();
        this.renderItemsTab();
      });
      chGroup.appendChild(btn);
    }
    bar.appendChild(chGroup);

    // Backdrop QA pills
    bar.appendChild(this.buildBackdropPicker(() => this.renderItemsTab()));

    // Opaque Mask Overlay toggle
    const maskLbl = document.createElement("label");
    maskLbl.className = "mask-toggle";
    const maskCb = document.createElement("input");
    maskCb.type = "checkbox";
    maskCb.checked = this.showMaskOverlay;
    maskCb.addEventListener("change", () => {
      this.showMaskOverlay = maskCb.checked;
      this.renderItemsTab();
    });
    maskLbl.append(maskCb, document.createTextNode("48×48 Opaque Mask"));
    bar.appendChild(maskLbl);

    this.toolbarHost.innerHTML = "";
    this.toolbarHost.appendChild(bar);
  }

  private buildBackdropPicker(onChange: () => void): HTMLDivElement {
    const bgGroup = document.createElement("div");
    bgGroup.className = "pill-group";
    const bgLabel = document.createElement("span");
    bgLabel.className = "pill-label";
    bgLabel.textContent = "Backdrop:";
    bgGroup.appendChild(bgLabel);

    for (const bd of BACKDROPS) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `filter-pill ${this.backdrop === bd.id ? "active" : ""}`;
      btn.textContent = bd.label;
      btn.addEventListener("click", () => {
        this.backdrop = bd.id;
        // Update active state inside this picker
        Array.from(bgGroup.querySelectorAll(".filter-pill")).forEach((el) =>
          el.classList.remove("active")
        );
        btn.classList.add("active");
        onChange();
      });
      bgGroup.appendChild(btn);
    }
    return bgGroup;
  }

  private renderItemsTab(): void {
    const list = document.createElement("div");
    list.className = "category-list";

    let matchedCats = 0;
    let matchedItems = 0;

    for (const meta of CATEGORY_METAS) {
      const cat = this.categories.get(meta.id);
      if (!cat) continue;

      const chapters = this.getChaptersUsingCategory(cat.id);
      if (this.chapterFilter === "unused" && chapters.length > 0) continue;
      if (
        this.chapterFilter !== "all" &&
        this.chapterFilter !== "unused" &&
        !chapters.some((s) => s.sceneId === this.chapterFilter)
      ) {
        continue;
      }

      const q = this.searchQuery;
      const catMatches =
        !q ||
        cat.displayName.toLowerCase().includes(q) ||
        cat.id.toLowerCase().includes(q) ||
        cat.hintDescription.toLowerCase().includes(q);

      const filteredItems = catMatches
        ? cat.items
        : cat.items.filter(
            (it) =>
              it.displayName.toLowerCase().includes(q) || it.id.toLowerCase().includes(q)
          );

      if (filteredItems.length === 0) continue;
      matchedCats++;
      matchedItems += filteredItems.length;

      const card = document.createElement("section");
      card.className = "category-card";
      card.id = `cat-${cat.id}`;

      // Header
      const head = document.createElement("div");
      head.className = "category-head";

      const titleWrap = document.createElement("div");
      titleWrap.className = "cat-title-wrap";
      titleWrap.innerHTML = `
        <div class="cat-swatch" style="background:${cat.accentColor}"></div>
        <div>
          <div class="cat-name-row">
            <h2>${cat.displayName}</h2>
            <span class="code-tag">${cat.id}</span>
            <span class="chip">${filteredItems.length} / ${cat.items.length} props</span>
          </div>
          <div class="cat-hint">${cat.hintDescription}</div>
        </div>
      `;

      const badges = document.createElement("div");
      badges.className = "cat-badges";

      if (chapters.length > 0) {
        for (const ch of chapters) {
          const chChip = document.createElement("span");
          chChip.className = "chip ch";
          chChip.textContent = `Ch ${ch.sceneIndex + 1}: ${ch.shopkeeperName}`;
          badges.appendChild(chChip);
        }
      } else {
        const unChip = document.createElement("span");
        unChip.className = "chip";
        unChip.textContent = "Unassigned";
        badges.appendChild(unChip);
      }

      const mode = this.cutoutModes.get(cat.id);
      if (mode) {
        const modeChip = document.createElement("span");
        modeChip.className = `chip ${mode}`;
        modeChip.textContent = mode === "chroma-green" ? "Green Key" : mode === "chroma-magenta" ? "Magenta Key" : mode;
        badges.appendChild(modeChip);
      }

      if (cat.exclusiveWith.length > 0) {
        const exChip = document.createElement("span");
        exChip.className = "chip warn";
        exChip.textContent = `Excludes: ${cat.exclusiveWith.join(", ")}`;
        badges.appendChild(exChip);
      }

      const atlasBtn = document.createElement("button");
      atlasBtn.type = "button";
      atlasBtn.className = "wiki-btn secondary";
      atlasBtn.style.padding = "5px 11px";
      atlasBtn.style.fontSize = "13px";
      atlasBtn.textContent = "View 4×4 Sheet";
      atlasBtn.addEventListener("click", () => this.openAtlasModal(cat));
      badges.appendChild(atlasBtn);

      head.append(titleWrap, badges);
      card.appendChild(head);

      // Grid of items
      const grid = document.createElement("div");
      grid.className = "item-grid";

      for (const item of filteredItems) {
        const tile = document.createElement("button");
        tile.type = "button";
        tile.className = "item-tile";
        tile.addEventListener("click", () => this.openItemInspector(item, cat));

        const preview = document.createElement("div");
        preview.className = `item-preview-box ${this.backdrop}`;
        preview.appendChild(createItemIconImg(item, cat.sheetUrl));

        if (this.showMaskOverlay) {
          const maskImg = document.createElement("img");
          maskImg.className = "item-mask-overlay";
          maskImg.src = this.getMaskOverlayUrl(item);
          maskImg.alt = "";
          preview.appendChild(maskImg);
        }

        const nameEl = document.createElement("div");
        nameEl.className = "item-name";
        nameEl.textContent = item.displayName;

        const metaEl = document.createElement("div");
        metaEl.className = "item-meta";
        const pct = Math.round(item.opaqueRatio * 100);
        metaEl.innerHTML = `<span>${pct}% solid</span>${item.isBulkyBlocker ? `<span class="bulky-dot">Bulky</span>` : ""}`;

        tile.append(preview, nameEl, metaEl);
        grid.appendChild(tile);
      }

      card.appendChild(grid);
      list.appendChild(card);
    }

    this.contentHost.innerHTML = "";
    if (matchedCats === 0) {
      this.contentHost.innerHTML = `<div class="empty-state">No items or categories match "${this.searchQuery}". Try clearing the search or chapter filter!</div>`;
    } else {
      const summary = document.createElement("div");
      summary.style.cssText = "font-size:13px;font-weight:800;color:var(--brown-soft);margin:0 4px 10px;";
      summary.textContent = `Showing ${matchedItems} items across ${matchedCats} categories — click any item to open the high-res Asset & Mask Inspector.`;
      this.contentHost.append(summary, list);
    }
  }

  // ========================================================
  // TAB 2: LEVELS & MAPS
  // ========================================================
  private renderLevelsToolbar(): void {
    const bar = document.createElement("div");
    bar.className = "wiki-toolbar";
    bar.style.justifyContent = "space-between";

    const note = document.createElement("span");
    note.style.cssText = "font-size:13.5px;font-weight:800;color:var(--brown-soft);";
    note.textContent = "Inspect the Town Map Hub and all 3 panoramic chapter scenes, clutter zones, tuning stats & story dialogue.";

    const zoneToggle = document.createElement("label");
    zoneToggle.className = "mask-toggle";
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.checked = this.showZoneOverlays;
    cb.addEventListener("change", () => {
      this.showZoneOverlays = cb.checked;
      this.renderLevelsTab();
    });
    zoneToggle.append(cb, document.createTextNode("Show Placement Zone Polygons & Map Pins"));

    bar.append(note, zoneToggle);
    this.toolbarHost.innerHTML = "";
    this.toolbarHost.appendChild(bar);
  }

  private renderLevelsTab(): void {
    const wrap = document.createElement("div");
    wrap.className = "levels-grid";

    // 1. Town Map Hub Card
    const hubCard = document.createElement("section");
    hubCard.className = "level-card";
    hubCard.innerHTML = `
      <div class="level-head">
        <div>
          <h2>🏡 Willowbrook Town Map (Hub)</h2>
          <div class="cat-hint">Floating isometric town island linking all 3 story chapters</div>
        </div>
        <span class="code-tag">public/assets/dioramas/town_map.webp</span>
      </div>
    `;
    const hubBody = document.createElement("div");
    hubBody.className = "level-body";

    const hubPreview = document.createElement("div");
    hubPreview.className = "scene-preview-wrap town-hub-preview";
    const hubImg = document.createElement("img");
    hubImg.src = `./assets/dioramas/town_map.webp${getCacheBustQuery()}`;
    hubImg.alt = "Willowbrook Town Map";
    hubPreview.appendChild(hubImg);

    if (this.showZoneOverlays) {
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("viewBox", "0 0 100 100");
      svg.setAttribute("preserveAspectRatio", "none");
      svg.setAttribute("class", "scene-zone-svg");
      for (const s of this.scenes) {
        const cx = s.mapPinNormalized.x * 100;
        const cy = s.mapPinNormalized.y * 100;
        const g = document.createElementNS("http://www.w3.org/2000/svg", "g");
        g.innerHTML = `
          <circle cx="${cx}" cy="${cy}" r="4.4" fill="#e57a6b" stroke="#5c3a21" stroke-width="0.9" />
          <text x="${cx}" y="${cy + 1.5}" text-anchor="middle" font-size="4.4" font-weight="800" fill="#ffffff">${s.sceneIndex + 1}</text>
        `;
        svg.appendChild(g);
      }
      hubPreview.appendChild(svg);
    }

    const hubInfo = document.createElement("div");
    hubInfo.innerHTML = `
      <div class="level-specs">
        <div class="spec-box"><div class="spec-k">Total Chapters</div><div class="spec-v">${this.scenes.length}</div></div>
        <div class="spec-box"><div class="spec-k">Par Bank Target</div><div class="spec-v">${PAR_BANK_SLOTS} Slots (Infinite Overflow)</div></div>
        <div class="spec-box"><div class="spec-k">Default Occlusion</div><div class="spec-v">30% Opaque Pixels</div></div>
        <div class="spec-box"><div class="spec-k">Camera Mode</div><div class="spec-v">Zero-Parallax Orthographic</div></div>
      </div>
      <div class="level-section-title">Pin Coordinates (Normalized)</div>
    `;
    const pinList = document.createElement("div");
    pinList.style.cssText = "display:flex;flex-direction:column;gap:6px;font-size:13.5px;font-weight:700;";
    for (const s of this.scenes) {
      const row = document.createElement("div");
      row.innerHTML = `<span class="chip ch">Ch ${s.sceneIndex + 1}</span> <b>${s.title}</b> — <span class="code-tag">x=${s.mapPinNormalized.x.toFixed(2)}, y=${s.mapPinNormalized.y.toFixed(2)}</span>`;
      pinList.appendChild(row);
    }
    hubInfo.appendChild(pinList);

    hubBody.append(hubPreview, hubInfo);
    hubCard.appendChild(hubBody);
    wrap.appendChild(hubCard);

    // 2. Chapter Cards
    for (const bp of this.scenes) {
      const card = document.createElement("section");
      card.className = "level-card";

      const head = document.createElement("div");
      head.className = "level-head";
      head.innerHTML = `
        <div>
          <h2>Chapter ${bp.sceneIndex + 1}: ${bp.title}</h2>
          <div class="cat-hint">${bp.subtitle} • Shopkeeper: <b>${bp.shopkeeperName}</b></div>
        </div>
        <span class="code-tag">${bp.sceneId} • Seed #${bp.defaultSeed}</span>
      `;
      card.appendChild(head);

      const body = document.createElement("div");
      body.className = "level-body";

      // Wide scene preview + optional SVG zone polygons
      const preview = document.createElement("div");
      preview.className = "scene-preview-wrap";
      const img = document.createElement("img");
      img.src = bp.dioramaUrl;
      img.alt = bp.title;
      preview.appendChild(img);

      if (this.showZoneOverlays) {
        const w = bp.dioramaWorldSize.x;
        const h = bp.dioramaWorldSize.y;
        const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
        svg.setAttribute("class", "scene-zone-svg");

        bp.zones.forEach((z, zi) => {
          const col = ZONE_COLORS[zi % ZONE_COLORS.length];
          const pts = z.polygon.map((p) => `${p.x + w * 0.5},${p.y + h * 0.5}`).join(" ");
          let cx = 0;
          let cy = 0;
          for (const p of z.polygon) {
            cx += p.x + w * 0.5;
            cy += p.y + h * 0.5;
          }
          cx /= z.polygon.length;
          cy /= z.polygon.length;

          const g = document.createElementNS("http://www.w3.org/2000/svg", "g");
          g.innerHTML = `
            <polygon points="${pts}" fill="${col}" fill-opacity="0.22" stroke="${col}" stroke-width="8" />
            <rect x="${cx - 210}" y="${cy - 36}" width="420" height="72" rx="18" fill="rgba(36,22,12,0.78)" />
            <text x="${cx}" y="${cy + 12}" text-anchor="middle" font-size="34" font-weight="800" fill="#fff">${z.zoneId} (w:${z.weight})</text>
          `;
          svg.appendChild(g);
        });

        // Draw golden markers for architectural Surface Anchors (shelves, café tables, chairs, stalls!)
        for (const a of bp.surfaceAnchors ?? []) {
          const ax = a.normX * w;
          const ay = a.normY * h;
          const ag = document.createElementNS("http://www.w3.org/2000/svg", "g");
          ag.innerHTML = `
            <circle cx="${ax}" cy="${ay}" r="26" fill="${a.draped ? "#e57a6b" : "#f5c242"}" fill-opacity="0.88" stroke="#5c3a21" stroke-width="6" />
          `;
          svg.appendChild(ag);
        }
        preview.appendChild(svg);
      }

      // Specs + Categories + Story
      const info = document.createElement("div");
      info.innerHTML = `
        <div class="level-specs">
          <div class="spec-box"><div class="spec-k">Chapter Twist</div><div class="spec-v">${bp.twistTitle}</div></div>
          <div class="spec-box"><div class="spec-k">Surface Anchors</div><div class="spec-v">${bp.surfaceAnchors.length} Scenery Spots</div></div>
          <div class="spec-box"><div class="spec-k">Clutter Items</div><div class="spec-v">${bp.targetItemCount} Props</div></div>
          <div class="spec-box"><div class="spec-k">Active Quests</div><div class="spec-v">${bp.initialActiveMissions} + Up Next</div></div>
          <div class="spec-box"><div class="spec-k">World Size</div><div class="spec-v">${bp.dioramaWorldSize.x} × ${bp.dioramaWorldSize.y}</div></div>
          <div class="spec-box"><div class="spec-k">Par Time</div><div class="spec-v">${formatTime(bp.parTimeSeconds)}</div></div>
        </div>
        <div class="cat-hint" style="margin-bottom:10px;">✨ <b>Twist:</b> ${bp.twistSummary}</div>
        <div class="level-section-title">Assigned Categories (${bp.categoryIds.length}) — click to view items</div>
      `;

      const catLinks = document.createElement("div");
      catLinks.className = "cat-link-row";
      for (const cid of bp.categoryIds) {
        const cat = this.categories.get(cid);
        if (!cat) continue;
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "cat-link-btn";
        btn.innerHTML = `<span class="cat-link-dot" style="background:${cat.accentColor}"></span>${cat.displayName}`;
        btn.addEventListener("click", () => {
          this.activeTab = "items";
          this.chapterFilter = bp.sceneId;
          this.searchQuery = "";
          this.updateTabButtons();
          this.renderActiveTab();
          requestAnimationFrame(() => {
            document.getElementById(`cat-${cid}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
          });
        });
        catLinks.appendChild(btn);
      }
      info.appendChild(catLinks);

      // Story dialogue accordion
      const story = document.createElement("details");
      story.className = "story-details";
      story.innerHTML = `
        <summary>📜 Story Beats (${bp.introDialogue.length} Intro • 1 Midpoint • ${bp.outroDialogue.length} Outro)</summary>
        ${bp.introDialogue.map((d) => `<div class="story-line"><span class="story-speaker">[Intro] ${d.speaker}:</span> ${d.text}</div>`).join("")}
        <div class="story-line"><span class="story-speaker">[50% Toast]</span> ${bp.midpointToast}</div>
        ${bp.outroDialogue.map((d) => `<div class="story-line"><span class="story-speaker">[Outro] ${d.speaker}:</span> ${d.text}</div>`).join("")}
      `;
      info.appendChild(story);

      body.append(preview, info);
      card.appendChild(body);
      wrap.appendChild(card);
    }

    // Special Interactive Twist Props Card (Pastry Box, Cake Cloche, Leaf Piles, Key, Lockbox)
    if (this.specials) {
      const spCard = document.createElement("section");
      spCard.className = "category-card";
      spCard.innerHTML = `
        <div class="category-head">
          <div class="cat-title-wrap">
            <div class="cat-swatch" style="background:#e8a838"></div>
            <div>
              <div class="cat-name-row">
                <h2>✨ Interactive Chapter Twist Props</h2>
                <span class="chip">Ch 2 &amp; Ch 3 Specials</span>
              </div>
              <div class="cat-hint">Sealed Pastry Boxes, Gust-Blown Autumn Leaf Piles, Hidden Golden Keys &amp; Locked Festival Chests</div>
            </div>
          </div>
        </div>
      `;
      const spGrid = document.createElement("div");
      spGrid.className = "item-grid";
      const spEntries: Array<{ def: ItemDef; sheet: string; tag: string }> = [
        { def: this.specials.broom, sheet: this.specials.broomSheetUrl, tag: "Ch 2 & 3 Shuffler" },
        { def: this.specials.pastryBox, sheet: this.specials.twistsSheetUrl, tag: "Ch 2 Buried Box" },
        { def: this.specials.cakeCloche, sheet: this.specials.twistsSheetUrl, tag: "Ch 2 Buried Box" },
        { def: this.specials.leafPileA, sheet: this.specials.twistsSheetUrl, tag: "Ch 3 Leaf Cover" },
        { def: this.specials.leafPileB, sheet: this.specials.twistsSheetUrl, tag: "Ch 3 Leaf Cover" },
        { def: this.specials.goldenKey, sheet: this.specials.relicsSheetUrl, tag: "Ch 3 Buried Key" },
        { def: this.specials.lockbox, sheet: this.specials.lockboxSheetUrl, tag: "Ch 3 Buried Chest" },
      ];
      for (const e of spEntries) {
        const tile = document.createElement("div");
        tile.className = "item-tile";
        const box = document.createElement("div");
        box.className = `item-preview-box ${this.backdrop}`;
        box.appendChild(createItemIconImg(e.def, e.sheet));
        const nm = document.createElement("div");
        nm.className = "item-name";
        nm.textContent = e.def.displayName;
        const mt = document.createElement("div");
        mt.className = "item-meta";
        mt.innerHTML = `<span class="bulky-dot">${e.tag}</span>`;
        tile.append(box, nm, mt);
        spGrid.appendChild(tile);
      }
      spCard.appendChild(spGrid);
      wrap.appendChild(spCard);
    }

    this.contentHost.innerHTML = "";
    this.contentHost.appendChild(wrap);
  }

  // ========================================================
  // TAB 3: FULL 4×4 ATLAS GALLERY
  // ========================================================
  private renderBackdropOnlyToolbar(labelText: string): void {
    const bar = document.createElement("div");
    bar.className = "wiki-toolbar";
    bar.style.justifyContent = "space-between";
    const note = document.createElement("span");
    note.style.cssText = "font-size:13.5px;font-weight:800;color:var(--brown-soft);";
    note.textContent = labelText;
    bar.append(note, this.buildBackdropPicker(() => this.renderAtlasesTab()));
    this.toolbarHost.innerHTML = "";
    this.toolbarHost.appendChild(bar);
  }

  private renderAtlasesTab(): void {
    const grid = document.createElement("div");
    grid.className = "atlas-grid";

    for (const meta of CATEGORY_METAS) {
      const cat = this.categories.get(meta.id);
      if (!cat) continue;
      const mode = this.cutoutModes.get(cat.id) ?? "auto";

      const card = document.createElement("div");
      card.className = "atlas-card";

      const thumb = document.createElement("div");
      thumb.className = `atlas-thumb ${this.backdrop}`;
      const img = document.createElement("img");
      img.src = cat.sheetUrl;
      img.alt = `${cat.displayName} 4×4 Sprite Sheet`;
      img.loading = "lazy";
      thumb.appendChild(img);
      thumb.addEventListener("click", () => this.openAtlasModal(cat));

      const foot = document.createElement("div");
      foot.className = "atlas-foot";
      foot.innerHTML = `
        <div>
          <div class="atlas-title">${cat.displayName}</div>
          <div class="code-tag">${cat.items[0]?.sheetFile ?? ""} • 2048×2048</div>
        </div>
        <span class="chip ${mode}">${mode === "chroma-green" ? "Green Key" : mode === "chroma-magenta" ? "Magenta Key" : mode}</span>
      `;

      card.append(thumb, foot);
      grid.appendChild(card);
    }

    this.contentHost.innerHTML = "";
    this.contentHost.appendChild(grid);
  }

  // ========================================================
  // TAB 4: COVERAGE MATRIX
  // ========================================================
  private renderMatrixTab(): void {
    const card = document.createElement("div");
    card.className = "matrix-card";

    const table = document.createElement("table");
    table.className = "matrix-table";
    table.innerHTML = `
      <thead>
        <tr>
          <th>Category</th>
          <th class="center">Props</th>
          <th class="center">Ch 1<br/><small>Parlor</small></th>
          <th class="center">Ch 2<br/><small>Bakery</small></th>
          <th class="center">Ch 3<br/><small>Market</small></th>
          <th class="center">Avg Solid</th>
          <th>Chroma Key</th>
          <th>Exclusivity Guards</th>
        </tr>
      </thead>
      <tbody></tbody>
    `;
    const tbody = table.querySelector("tbody")!;

    for (const meta of CATEGORY_METAS) {
      const cat = this.categories.get(meta.id);
      if (!cat) continue;
      const avgOpaque =
        cat.items.reduce((s, it) => s + it.opaqueRatio, 0) / Math.max(1, cat.items.length);
      const mode = this.cutoutModes.get(cat.id) ?? "white";

      const tr = document.createElement("tr");
      const chCells = this.scenes
        .map((s) =>
          s.categoryIds.includes(cat.id)
            ? `<td class="center"><span class="matrix-check">✓</span></td>`
            : `<td class="center"><span class="matrix-dash">—</span></td>`
        )
        .join("");

      tr.innerHTML = `
        <td>
          <div style="display:flex;align-items:center;gap:8px;">
            <span class="cat-link-dot" style="background:${cat.accentColor};width:12px;height:12px;"></span>
            <div>
              <b>${cat.displayName}</b><br/>
              <span class="code-tag">${cat.id}</span>
            </div>
          </div>
        </td>
        <td class="center"><b>${cat.items.length}</b></td>
        ${chCells}
        <td class="center"><b>${Math.round(avgOpaque * 100)}%</b></td>
        <td><span class="chip ${mode}">${mode === "chroma-green" ? "Green" : mode === "chroma-magenta" ? "Magenta" : mode}</span></td>
        <td>${cat.exclusiveWith.length > 0 ? cat.exclusiveWith.map((e) => `<span class="code-tag">${e}</span>`).join(" ") : `<span class="matrix-dash">None</span>`}</td>
      `;
      tbody.appendChild(tr);
    }

    card.appendChild(table);
    this.contentHost.innerHTML = "";
    this.contentHost.appendChild(card);
  }

  // ========================================================
  // MODALS: HIGH-RES ITEM INSPECTOR & FULL ATLAS VIEWER
  // ========================================================
  private openItemInspector(item: ItemDef, cat: CategoryDef): void {
    const backdrop = document.createElement("div");
    backdrop.className = "wiki-modal-backdrop";
    const close = () => backdrop.remove();
    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) close();
    });

    const modal = document.createElement("div");
    modal.className = "wiki-modal";

    const head = document.createElement("div");
    head.className = "wiki-modal-head";
    head.innerHTML = `
      <div>
        <h3>${item.displayName}</h3>
        <div class="cat-hint">${cat.displayName} • <span class="code-tag">${item.id}</span></div>
      </div>
    `;
    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "wiki-btn secondary";
    closeBtn.textContent = "✕ Close";
    closeBtn.addEventListener("click", close);
    head.appendChild(closeBtn);
    modal.appendChild(head);

    // Side-by-side high-res sprite & 48x48 opaque-pixel mask
    const stage = document.createElement("div");
    stage.className = "inspector-stage";

    const spritePane = document.createElement("div");
    spritePane.className = `inspector-pane ${this.backdrop}`;
    spritePane.innerHTML = `<span class="inspector-pane-lbl">Hi-Res Alpha Cutout</span>`;
    const hiCanvas = document.createElement("canvas");
    hiCanvas.width = 464;
    hiCanvas.height = 464;
    hiCanvas.className = "inspector-canvas";
    spritePane.appendChild(hiCanvas);

    void this.loadSheetImage(cat.sheetUrl).then((sheetImg) => {
      const [rx, ry, rw, rh] = item.region;
      const ctx = hiCanvas.getContext("2d")!;
      ctx.clearRect(0, 0, hiCanvas.width, hiCanvas.height);
      const sc = Math.min(hiCanvas.width / rw, hiCanvas.height / rh);
      const dw = Math.round(rw * sc);
      const dh = Math.round(rh * sc);
      ctx.drawImage(
        sheetImg,
        rx,
        ry,
        rw,
        rh,
        Math.floor((hiCanvas.width - dw) / 2),
        Math.floor((hiCanvas.height - dh) / 2),
        dw,
        dh
      );
    });

    const maskPane = document.createElement("div");
    maskPane.className = "inspector-pane bg-dark";
    maskPane.innerHTML = `<span class="inspector-pane-lbl">Baked ${item.mask.mw}×${item.mask.mh} Occlusion Mask</span>`;
    const maskImg = document.createElement("img");
    maskImg.className = "inspector-canvas pixelated";
    maskImg.src = this.getMaskOverlayUrl(item);
    maskImg.alt = `${item.displayName} opaque mask`;
    maskPane.appendChild(maskImg);

    stage.append(spritePane, maskPane);
    modal.appendChild(stage);

    // Quick modal backdrop switcher
    const bgRow = document.createElement("div");
    bgRow.style.marginBottom = "14px";
    bgRow.appendChild(
      this.buildBackdropPicker(() => {
        spritePane.className = `inspector-pane ${this.backdrop}`;
      })
    );
    modal.appendChild(bgRow);

    const chapters = this.getChaptersUsingCategory(cat.id);
    const [rx, ry, rw, rh] = item.region;
    const specs = document.createElement("div");
    specs.className = "level-specs";
    specs.innerHTML = `
      <div class="spec-box"><div class="spec-k">Atlas Region (px)</div><div class="spec-v">[${rx}, ${ry}, ${rw}×${rh}]</div></div>
      <div class="spec-box"><div class="spec-k">Opaque Pixel Fill</div><div class="spec-v">${Math.round(item.opaqueRatio * 100)}% (${item.mask.opaqueCount} mask px)</div></div>
      <div class="spec-box"><div class="spec-k">Occlusion Samples</div><div class="spec-v">${item.mask.sampleCount} / 128 pts</div></div>
      <div class="spec-box"><div class="spec-k">Blocker Class</div><div class="spec-v">${item.isBulkyBlocker ? "Bulky Blocker (≥52%)" : "Standard Prop"}</div></div>
      <div class="spec-box"><div class="spec-k">Scale / Max Tilt</div><div class="spec-v">${item.baseScale}× / ±${item.maxTiltDeg}°</div></div>
      <div class="spec-box"><div class="spec-k">Appears In</div><div class="spec-v">${chapters.length ? chapters.map((c) => `Ch ${c.sceneIndex + 1}`).join(", ") : "Unassigned"}</div></div>
    `;
    modal.appendChild(specs);

    backdrop.appendChild(modal);
    this.modalHost.innerHTML = "";
    this.modalHost.appendChild(backdrop);
  }

  private openAtlasModal(cat: CategoryDef): void {
    const backdrop = document.createElement("div");
    backdrop.className = "wiki-modal-backdrop";
    const close = () => backdrop.remove();
    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) close();
    });

    const modal = document.createElement("div");
    modal.className = "wiki-modal";
    modal.style.maxWidth = "900px";

    const head = document.createElement("div");
    head.className = "wiki-modal-head";
    head.innerHTML = `
      <div>
        <h3>${cat.displayName} — 4×4 Sprite Atlas</h3>
        <div class="cat-hint"><span class="code-tag">${cat.items[0]?.sheetFile ?? ""}</span> • 2048×2048 WebP RGBA • 16 Items</div>
      </div>
    `;
    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "wiki-btn secondary";
    closeBtn.textContent = "✕ Close";
    closeBtn.addEventListener("click", close);
    head.appendChild(closeBtn);
    modal.appendChild(head);

    const img = document.createElement("img");
    img.className = `atlas-modal-img ${this.backdrop}`;
    img.src = cat.sheetUrl;
    img.alt = cat.displayName;

    const bgRow = document.createElement("div");
    bgRow.style.marginBottom = "10px";
    bgRow.appendChild(
      this.buildBackdropPicker(() => {
        img.className = `atlas-modal-img ${this.backdrop}`;
      })
    );
    modal.append(bgRow, img);

    backdrop.appendChild(modal);
    this.modalHost.innerHTML = "";
    this.modalHost.appendChild(backdrop);
  }
}

const root = document.getElementById("wiki-app");
if (root) {
  const app = new WikiApp(root);
  void app.boot();
}
