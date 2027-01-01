import { SoundFX } from "../audio/SoundFX";
import { BankManager } from "../core/BankManager";
import { MissionManager } from "../core/MissionManager";
import { SaveManager } from "../core/SaveManager";
import {
  buildSceneBlueprints,
  formatGolfScore,
  formatTime,
  getCacheBustQuery,
  getGolfTierName,
  getVersionTag,
  loadCategoryCatalog,
  PAR_BANK_SLOTS,
} from "../data/catalog";
import type {
  CategoryDef,
  DialogueLine,
  GeneratedLevel,
  ItemDef,
  RawCategoryManifest,
  SceneBlueprint,
  SimItem,
} from "../data/types";
import { generateValidatedLevel } from "../engine/ClutterGenerator";
import { DioramaRenderer } from "../engine/DioramaRenderer";
import { createItemIconImg, getItemIconUrl } from "./SpritePreview";

function golfColor(parScore: number): string {
  if (parScore < 0) return "#4FA87B";
  if (parScore === 0) return "#5A9B8E";
  if (parScore === 1) return "#E8A838";
  return "#D97A2B";
}

export class AppController {
  private rootEl: HTMLElement;
  private shellEl: HTMLDivElement;

  private save = new SaveManager();
  private sfx = new SoundFX();
  private bank = new BankManager();
  private missions = new MissionManager();

  private categories = new Map<string, CategoryDef>();
  private scenes: SceneBlueprint[] = [];

  private unlockAllDemo = false;
  private renderer: DioramaRenderer | null = null;
  private currentBlueprint: SceneBlueprint | null = null;
  private currentLevel: GeneratedLevel | null = null;
  private lastGenMs = 0;

  private isPlaying = false;
  private levelCleared = false;
  private autoFlushing = false;
  private midpointShown = false;
  private elapsedSec = 0;
  private timerHandle = 0;

  // Live Gameplay DOM handles
  private fxLayer!: HTMLDivElement;
  private topHudEl!: HTMLDivElement;
  private bottomHudEl!: HTMLDivElement;
  private navTitleEl!: HTMLDivElement;
  private navProgressEl!: HTMLSpanElement;
  private navTimerEl!: HTMLSpanElement;
  private missionRowEl!: HTMLDivElement;
  private toastHostEl!: HTMLDivElement;
  private bankMetaEl!: HTMLSpanElement;
  private golfPillEl!: HTMLSpanElement;
  private bankScrollEl!: HTMLDivElement;
  private scrollTrackEl!: HTMLDivElement;
  private scrollThumbEl!: HTMLDivElement;
  private modalHostEl!: HTMLDivElement;
  private victoryHostEl!: HTMLDivElement;
  private missionCardEls: HTMLElement[] = [];
  private lastMissionSlotUids: Array<number | null> = [];
  private bankSlotEls: HTMLElement[] = [];

  constructor(rootEl: HTMLElement) {
    this.rootEl = rootEl;
    this.sfx.enabled = this.save.data.settings.sfxEnabled;

    this.shellEl = document.createElement("div");
    this.shellEl.className = "phone-shell";
    this.rootEl.appendChild(this.shellEl);
  }

  async boot(): Promise<void> {
    this.shellEl.innerHTML = `
      <div class="loading-screen">
        <div class="spinner"></div>
        <div>Loading Willowbrook Tidy...</div>
      </div>
    `;

    const q = getCacheBustQuery();
    this.scenes = buildSceneBlueprints("./assets");
    this.categories = await loadCategoryCatalog(async (catId) => {
      const res = await fetch(`./assets/sprites/categories/${catId}.json${q}`);
      if (!res.ok) throw new Error(`Failed to load ${catId}.json`);
      return (await res.json()) as RawCategoryManifest;
    }, "./assets");

    this.showTownMap();
  }

  // ========================================================
  // TOWN MAP HUB
  // ========================================================
  private showTownMap(): void {
    this.stopTimer();
    if (this.renderer) {
      this.renderer.dispose();
      this.renderer = null;
    }

    const clearedCount = this.scenes.filter((s) => this.save.isSceneCompleted(s.sceneId)).length;

    const screen = document.createElement("div");
    screen.className = "town-map-screen";

    const stage = document.createElement("div");
    stage.className = "town-map-stage";

    const bgImg = document.createElement("img");
    bgImg.className = "town-map-bg";
    bgImg.src = `./assets/dioramas/town_map.webp${getCacheBustQuery()}`;
    bgImg.alt = "Willowbrook Town Map";
    stage.appendChild(bgImg);

    const header = document.createElement("div");
    header.className = "sb-card town-header";
    header.innerHTML = `
      <div class="town-title-row">
        <h1>WILLOWBROOK TIDY</h1>
        <span class="version-badge">${getVersionTag()}</span>
      </div>
      <div class="subtitle">2.5D Cozy Town Cleanup • ${clearedCount} / ${this.scenes.length} Blocks Restored</div>
    `;
    screen.appendChild(header);

    const content = document.createElement("div");
    content.className = "town-content";
    content.appendChild(stage);

    const chapterList = document.createElement("div");
    chapterList.className = "town-chapter-list";

    this.scenes.forEach((bp, idx) => {
      const unlocked = this.unlockAllDemo || this.save.isSceneUnlocked(idx);
      const rec = this.save.getSceneRecord(bp.sceneId);
      const completed = Boolean(rec?.completed);
      const statusCls = completed ? "completed" : unlocked ? "" : "locked";

      let metaHtml = `${bp.targetItemCount} Items • ${bp.categoryIds.length} Categories`;
      let metaColor = "";
      if (completed && rec) {
        const stamps = [rec.earnedParStamp ? "★ Par" : "", rec.earnedPaceStamp ? "⚡ Pace" : ""]
          .filter(Boolean)
          .join(" ");
        metaHtml = `Best: ${formatGolfScore(rec.bestParScore)} • ${formatTime(rec.bestTimeSec)} ${stamps}`;
        metaColor = `color:${golfColor(rec.bestParScore)}`;
      } else if (!unlocked) {
        metaHtml = `🔒 Restore Chapter ${idx} First`;
      }

      const startChapterClick = () => {
        if (!unlocked) return;
        this.sfx.playUiTap();
        this.openGameplay(idx, -1, false);
      };

      // 1. Portrait floating pin card on the map
      const pin = document.createElement("div");
      pin.className = `sb-card town-pin ${statusCls}`;
      pin.style.left = `${bp.mapPinNormalized.x * 100}%`;
      pin.style.top = `${bp.mapPinNormalized.y * 100}%`;
      pin.innerHTML = `
        <div class="pin-ch">CHAPTER ${idx + 1}</div>
        <div class="pin-title">${bp.title}</div>
        <div class="pin-meta" style="${metaColor}">${metaHtml}</div>
      `;
      const btn = document.createElement("button");
      btn.className = `sb-btn ${completed ? "mint" : ""}`;
      btn.disabled = !unlocked;
      btn.textContent = completed ? "Replay Block" : unlocked ? "Tidy This Block!" : "Locked";
      btn.addEventListener("click", startChapterClick);
      pin.appendChild(btn);
      stage.appendChild(pin);

      // 2. Landscape unobstructed numbered marker dot pinned onto the island
      const dot = document.createElement("button");
      dot.type = "button";
      dot.className = `map-dot-badge ${statusCls}`;
      dot.style.left = `${bp.mapPinNormalized.x * 100}%`;
      dot.style.top = `${bp.mapPinNormalized.y * 100}%`;
      dot.disabled = !unlocked;
      dot.title = `Chapter ${idx + 1}: ${bp.title}`;
      dot.textContent = completed ? "✓" : `${idx + 1}`;
      dot.addEventListener("click", startChapterClick);
      stage.appendChild(dot);

      // 3. Landscape side-panel chapter card (zero overlap!)
      const rowCard = document.createElement("div");
      rowCard.className = `sb-card chapter-row-card ${statusCls}`;
      rowCard.innerHTML = `
        <div class="chapter-row-badge ${statusCls}">${completed ? "✓" : idx + 1}</div>
        <div class="chapter-row-info">
          <div class="pin-ch">CHAPTER ${idx + 1}</div>
          <div class="pin-title">${bp.title}</div>
          <div class="pin-meta" style="${metaColor}">${metaHtml}</div>
        </div>
      `;
      const rowBtn = document.createElement("button");
      rowBtn.className = `sb-btn ${completed ? "mint" : ""}`;
      rowBtn.disabled = !unlocked;
      rowBtn.textContent = completed ? "Replay" : unlocked ? "Tidy!" : "Locked";
      rowBtn.addEventListener("click", startChapterClick);
      rowCard.appendChild(rowBtn);
      chapterList.appendChild(rowCard);
    });

    content.appendChild(chapterList);
    screen.appendChild(content);

    const footer = document.createElement("div");
    footer.className = "town-footer";

    const unlockBtn = document.createElement("button");
    unlockBtn.className = "sb-btn secondary";
    unlockBtn.textContent = this.unlockAllDemo ? "All Chapters Unlocked ✓" : "Unlock All Chapters (Demo)";
    unlockBtn.addEventListener("click", () => {
      this.sfx.playUiTap();
      this.unlockAllDemo = !this.unlockAllDemo;
      this.showTownMap();
    });

    const wikiLink = document.createElement("a");
    wikiLink.className = "sb-btn secondary";
    wikiLink.href = "./wiki.html";
    wikiLink.textContent = "📖 Asset Wiki";
    wikiLink.style.textDecoration = "none";

    const resetBtn = document.createElement("button");
    resetBtn.className = "sb-btn secondary";
    resetBtn.textContent = "Reset Save";
    resetBtn.addEventListener("click", () => {
      this.sfx.playUiTap();
      this.save.resetProgress();
      this.showTownMap();
    });

    footer.append(unlockBtn, wikiLink, resetBtn);
    screen.appendChild(footer);

    this.shellEl.innerHTML = "";
    this.shellEl.appendChild(screen);
  }

  // ========================================================
  // GAMEPLAY SCREEN (Three.js 2.5D + HTML HUD)
  // ========================================================
  private async openGameplay(sceneIdx: number, seedOverride = -1, skipIntro = false): Promise<void> {
    this.stopTimer();
    if (this.renderer) {
      this.renderer.dispose();
      this.renderer = null;
    }

    const screen = document.createElement("div");
    screen.className = "gameplay-screen";

    // Top HUD (clean flex header above playfield — never hides items!)
    this.topHudEl = document.createElement("div");
    this.topHudEl.className = "top-hud";

    const topHudInner = document.createElement("div");
    topHudInner.className = "hud-inner top-hud-inner";

    const navBar = document.createElement("div");
    navBar.className = "sb-card nav-bar";

    const mapBtn = document.createElement("button");
    mapBtn.className = "sb-btn secondary";
    mapBtn.textContent = "← Map";
    mapBtn.addEventListener("click", () => {
      this.sfx.playUiTap();
      this.showTownMap();
    });

    const navCenter = document.createElement("div");
    navCenter.className = "nav-center";
    this.navTitleEl = document.createElement("div");
    this.navTitleEl.className = "nav-title";
    const navSub = document.createElement("div");
    navSub.className = "nav-sub";
    this.navProgressEl = document.createElement("span");
    this.navTimerEl = document.createElement("span");
    navSub.append(this.navProgressEl, this.navTimerEl);
    navCenter.append(this.navTitleEl, navSub);

    const tuneBtn = document.createElement("button");
    tuneBtn.className = "sb-btn secondary";
    tuneBtn.textContent = "⚙ Tune";
    tuneBtn.addEventListener("click", () => {
      this.sfx.playUiTap();
      this.openTinkerModal();
    });

    navBar.append(mapBtn, navCenter, tuneBtn);

    this.missionRowEl = document.createElement("div");
    this.missionRowEl.className = "mission-row";

    topHudInner.append(navBar, this.missionRowEl);
    this.topHudEl.appendChild(topHudInner);
    screen.appendChild(this.topHudEl);

    // Middle Playfield Viewport (fills 100% between Top HUD & Bottom HUD, ZERO off-map void!)
    const playfield = document.createElement("div");
    playfield.className = "playfield-viewport";

    const stage = document.createElement("div");
    stage.className = "three-stage";
    playfield.appendChild(stage);

    const debugLayer = document.createElement("div");
    debugLayer.className = "debug-overlay-layer";
    playfield.appendChild(debugLayer);

    this.toastHostEl = document.createElement("div");
    this.toastHostEl.className = "toast-host";
    playfield.appendChild(this.toastHostEl);

    const camControls = document.createElement("div");
    camControls.className = "cam-controls";

    const zoomInBtn = document.createElement("button");
    zoomInBtn.className = "cam-btn";
    zoomInBtn.title = "Zoom In";
    zoomInBtn.textContent = "+";
    zoomInBtn.addEventListener("click", () => {
      this.sfx.playUiTap();
      this.renderer?.zoomBy(1.25);
    });

    const zoomOutBtn = document.createElement("button");
    zoomOutBtn.className = "cam-btn";
    zoomOutBtn.title = "Zoom Out";
    zoomOutBtn.textContent = "−";
    zoomOutBtn.addEventListener("click", () => {
      this.sfx.playUiTap();
      this.renderer?.zoomBy(0.8);
    });

    const resetViewBtn = document.createElement("button");
    resetViewBtn.className = "cam-btn";
    resetViewBtn.title = "Reset Camera";
    resetViewBtn.textContent = "⌖";
    resetViewBtn.addEventListener("click", () => {
      this.sfx.playUiTap();
      this.renderer?.resetCameraView();
    });

    camControls.append(zoomInBtn, zoomOutBtn, resetViewBtn);
    playfield.appendChild(camControls);

    // Horizontal scroll panorama indicator floating cleanly at bottom-center of playfield
    this.scrollTrackEl = document.createElement("div");
    this.scrollTrackEl.className = "pan-indicator";
    this.scrollTrackEl.innerHTML = `<span class="pan-arrow">◀</span><div class="pan-track"><div class="pan-thumb"></div></div><span class="pan-arrow">▶</span>`;
    this.scrollThumbEl = this.scrollTrackEl.querySelector(".pan-thumb") as HTMLDivElement;
    playfield.appendChild(this.scrollTrackEl);

    screen.appendChild(playfield);

    // Bottom Golf-Par Bank HUD (clean flex footer below playfield)
    this.bottomHudEl = document.createElement("div");
    this.bottomHudEl.className = "bottom-hud";

    const bottomHudInner = document.createElement("div");
    bottomHudInner.className = "hud-inner";

    const bankPanel = document.createElement("div");
    bankPanel.className = "sb-card bank-panel";

    const bankHeader = document.createElement("div");
    bankHeader.className = "bank-header";
    this.bankMetaEl = document.createElement("span");
    this.bankMetaEl.className = "bank-meta";
    this.golfPillEl = document.createElement("span");
    this.golfPillEl.className = "golf-pill";
    bankHeader.append(this.bankMetaEl, this.golfPillEl);

    this.bankScrollEl = document.createElement("div");
    this.bankScrollEl.className = "bank-scroll";

    bankPanel.append(bankHeader, this.bankScrollEl);
    bottomHudInner.appendChild(bankPanel);
    this.bottomHudEl.appendChild(bottomHudInner);
    screen.appendChild(this.bottomHudEl);

    this.fxLayer = document.createElement("div");
    this.fxLayer.className = "fx-layer";
    screen.appendChild(this.fxLayer);

    this.victoryHostEl = document.createElement("div");
    screen.appendChild(this.victoryHostEl);

    this.modalHostEl = document.createElement("div");
    screen.appendChild(this.modalHostEl);

    this.shellEl.innerHTML = "";
    this.shellEl.appendChild(screen);

    this.renderer = new DioramaRenderer(stage, debugLayer, {
      onItemPicked: (sim, sx, sy) => this.handleBoardItemPicked(sim, sx, sy),
      onItemBlocked: () => {
        this.sfx.playBlocked();
        this.sfx.vibrate(18);
      },
      onScrollChanged: (normCenter, visibleRatio) => {
        this.updatePanIndicator(normCenter, visibleRatio);
      },
    });

    await this.startChapter(sceneIdx, seedOverride, skipIntro);
  }

  private async startChapter(sceneIdx: number, seedOverride = -1, skipIntro = false): Promise<void> {
    const bp = this.scenes[Math.max(0, Math.min(this.scenes.length - 1, sceneIdx))];
    this.currentBlueprint = bp;
    const seedVal = seedOverride >= 0 ? seedOverride : bp.defaultSeed;
    const settings = this.save.data.settings;

    this.levelCleared = false;
    this.midpointShown = false;
    this.autoFlushing = false;
    this.isPlaying = false;
    this.elapsedSec = 0;
    this.modalHostEl.innerHTML = "";
    this.victoryHostEl.innerHTML = "";
    this.toastHostEl.innerHTML = "";
    this.topHudEl.style.display = "flex";
    this.bottomHudEl.style.display = "flex";

    const t0 = performance.now();
    this.currentLevel = generateValidatedLevel(
      bp,
      this.categories,
      seedVal,
      settings.occlusionThreshold,
      35
    );
    this.lastGenMs = Math.round(performance.now() - t0);

    this.bank.reset();
    this.missions.setup(
      this.currentLevel.missionQueue,
      bp.initialActiveMissions,
      bp.maxActiveMissions
    );
    this.lastMissionSlotUids = new Array<number | null>(this.missions.slots.length).fill(null);

    this.navTitleEl.textContent = bp.title;
    this.updateProgressHud();
    this.updateTimerHud();
    this.renderMissionCards();
    this.renderBankTray();

    await this.renderer?.loadLevel(
      bp,
      this.currentLevel,
      this.categories,
      settings.occlusionThreshold,
      settings.debugOverlay
    );

    if (!skipIntro && bp.introDialogue.length > 0) {
      this.renderer?.setInputEnabled(false);
      this.showDialogue(bp.introDialogue, () => {
        this.isPlaying = true;
        this.renderer?.setInputEnabled(true);
        this.startTimer();
      });
    } else {
      this.isPlaying = true;
      this.renderer?.setInputEnabled(true);
      this.startTimer();
    }
  }

  // ========================================================
  // GAMEPLAY INTERACTION & AUTO-FLUSH
  // ========================================================
  private handleBoardItemPicked(sim: SimItem, screenX: number, screenY: number): void {
    if (!this.isPlaying || this.levelCleared || this.autoFlushing) return;

    const missionIdx = this.missions.findActiveMissionIndex(sim.categoryId);
    const cat = this.categories.get(sim.categoryId);

    if (missionIdx !== -1) {
      this.sfx.playPickMission();
      this.sfx.vibrate(12);
      const targetPt = this.getMissionCardCenter(missionIdx);
      if (cat) this.spawnFlyingSprite(sim.itemDef, cat.sheetUrl, screenX, screenY, targetPt.x, targetPt.y, 260);

      const { boxCompleted, allCompleted } = this.missions.recordDelivery(missionIdx);
      this.renderMissionCards();
      this.updateProgressHud();
      this.checkMidpointToast();

      if (boxCompleted) {
        this.sfx.playBoxComplete();
        this.sfx.vibrate(24);
        if (allCompleted) {
          this.handleVictory();
        } else {
          void this.runBankAutoFlush();
        }
      }
    } else {
      this.sfx.playPickBank();
      this.sfx.vibrate(12);
      const { slotIndex, overflowExpanded } = this.bank.addItem(sim.itemDef);
      this.renderBankTray();
      if (overflowExpanded) {
        this.sfx.playOverflow();
        this.golfPillEl.classList.add("pop");
        setTimeout(() => this.golfPillEl.classList.remove("pop"), 220);
      }
      if (this.bank.items.length > PAR_BANK_SLOTS) {
        this.bankScrollEl.scrollLeft = this.bankScrollEl.scrollWidth;
      }
      const targetPt = this.getBankSlotCenter(slotIndex);
      if (cat) this.spawnFlyingSprite(sim.itemDef, cat.sheetUrl, screenX, screenY, targetPt.x, targetPt.y, 270);
    }
  }

  private async runBankAutoFlush(): Promise<void> {
    if (this.autoFlushing || this.levelCleared) return;
    this.autoFlushing = true;
    this.renderer?.setInputEnabled(false);

    let step = 0;
    while (!this.levelCleared) {
      let matched = false;
      for (let mi = 0; mi < this.missions.slots.length; mi++) {
        const slotMission = this.missions.slots[mi];
        if (!slotMission) continue;
        const catId = slotMission.categoryId;
        const popped = this.bank.popMatchingOne(catId);
        if (popped) {
          matched = true;
          const fromPt = this.getBankSlotCenter(popped.index);
          const toPt = this.getMissionCardCenter(mi);
          const cat = this.categories.get(catId);
          this.sfx.playFlushNote(step++);
          if (cat) {
            this.spawnFlyingSprite(popped.itemDef, cat.sheetUrl, fromPt.x, fromPt.y, toPt.x, toPt.y, 230);
          }

          const { boxCompleted, allCompleted } = this.missions.recordDelivery(mi);
          this.renderBankTray();
          this.renderMissionCards();
          this.updateProgressHud();
          this.checkMidpointToast();

          if (boxCompleted) {
            this.sfx.playBoxComplete();
          }
          if (allCompleted) {
            this.autoFlushing = false;
            this.handleVictory();
            return;
          }
          await new Promise((r) => setTimeout(r, 90));
          break;
        }
      }
      if (!matched) break;
    }

    this.autoFlushing = false;
    if (!this.levelCleared) {
      this.renderer?.setInputEnabled(true);
    }
  }

  private handleVictory(): void {
    if (this.levelCleared || !this.currentBlueprint) return;
    this.levelCleared = true;
    this.isPlaying = false;
    this.stopTimer();
    this.renderer?.setInputEnabled(false);

    const bp = this.currentBlueprint;
    const parScore = this.bank.getParScore();
    this.save.recordSceneClear(bp.sceneId, parScore, this.bank.peakConcurrent, this.elapsedSec, bp.parTimeSeconds);

    setTimeout(() => {
      this.sfx.playSceneClear();
      this.topHudEl.style.display = "none";
      this.bottomHudEl.style.display = "none";
      this.renderer?.enterVictoryShowcase();

      setTimeout(() => {
        if (bp.outroDialogue.length > 0) {
          this.showDialogue(bp.outroDialogue, () => this.showVictoryScorecard());
        } else {
          this.showVictoryScorecard();
        }
      }, 650);
    }, 320);
  }

  // ========================================================
  // HUD RENDERING
  // ========================================================
  private renderMissionCards(): void {
    this.missionRowEl.innerHTML = "";
    this.missionCardEls = [];

    this.missions.slots.forEach((m, idx) => {
      const prevUid = this.lastMissionSlotUids[idx] ?? null;

      if (!m) {
        // Keep a subtle completed placeholder so the remaining quest NEVER shifts!
        const placeholder = document.createElement("div");
        placeholder.className = "mission-card done-slot";
        placeholder.innerHTML = `<div class="mission-done-label">✓ All Sorted</div>`;
        this.missionRowEl.appendChild(placeholder);
        this.missionCardEls.push(placeholder);
        this.lastMissionSlotUids[idx] = null;
        return;
      }

      const cat = this.categories.get(m.categoryId);
      const card = document.createElement("button");
      card.type = "button";
      const isNewArrival = prevUid !== null && prevUid !== m.uid;
      card.className = `mission-card${isNewArrival ? " just-arrived" : ""}`;
      card.addEventListener("click", () => {
        this.sfx.playUiTap();
        this.openCategoryPeekModal(m.categoryId);
      });

      const top = document.createElement("div");
      top.className = "mission-top";
      if (cat && cat.items[0]) {
        top.appendChild(createItemIconImg(cat.items[0], cat.sheetUrl, "mission-icon"));
      }
      const cnt = document.createElement("span");
      cnt.className = "mission-count";
      cnt.textContent = `${m.collected}/${m.target}`;
      top.appendChild(cnt);

      const details = document.createElement("div");
      details.className = "mission-details";

      const name = document.createElement("div");
      name.className = "mission-name";
      name.textContent = cat ? cat.displayName : m.categoryId;

      const track = document.createElement("div");
      track.className = "mission-bar-track";
      const fill = document.createElement("div");
      fill.className = "mission-bar-fill";
      fill.style.width = `${Math.min(100, (m.collected / Math.max(1, m.target)) * 100)}%`;
      fill.style.background = cat ? cat.accentColor : "#4FA87B";
      track.appendChild(fill);

      details.append(name, track);
      card.append(top, details);
      this.missionRowEl.appendChild(card);
      this.missionCardEls.push(card);
      this.lastMissionSlotUids[idx] = m.uid;
    });
  }

  private renderBankTray(): void {
    this.bankScrollEl.innerHTML = "";
    this.bankSlotEls = [];

    const parScore = this.bank.getParScore();
    this.bankMetaEl.textContent = `BANK: ${this.bank.items.length} / ${PAR_BANK_SLOTS} PAR (Peak: ${this.bank.peakConcurrent})`;
    this.golfPillEl.textContent = `GOLF: ${formatGolfScore(parScore)}`;
    this.golfPillEl.style.background = golfColor(parScore);

    const slotCount = this.bank.getVisibleSlotCount();
    for (let i = 0; i < slotCount; i++) {
      if (i === PAR_BANK_SLOTS) {
        const div = document.createElement("div");
        div.className = "bank-par-divider";
        this.bankScrollEl.appendChild(div);
      }

      const isOverflow = i >= PAR_BANK_SLOTS;
      const slot = document.createElement("div");
      slot.className = `bank-slot ${isOverflow ? "overflow" : ""}`;

      if (i < this.bank.items.length) {
        const entry = this.bank.items[i];
        const cat = this.categories.get(entry.categoryId);
        if (cat) {
          slot.appendChild(createItemIconImg(entry.itemDef, cat.sheetUrl, "bank-slot-img"));
        }
        const tag = document.createElement("div");
        tag.className = "bank-slot-tag";
        tag.textContent = cat ? cat.displayName : entry.itemDef.displayName;
        slot.appendChild(tag);
      } else {
        const num = document.createElement("span");
        num.className = "bank-slot-num";
        num.textContent = isOverflow ? `+${i - PAR_BANK_SLOTS + 1}` : `${i + 1}`;
        slot.appendChild(num);
      }

      this.bankScrollEl.appendChild(slot);
      this.bankSlotEls.push(slot);
    }
  }

  private updatePanIndicator(normCenter: number, visibleRatio: number): void {
    if (!this.scrollTrackEl || !this.scrollThumbEl) return;
    if (visibleRatio >= 0.97) {
      this.scrollTrackEl.style.opacity = "0";
      return;
    }
    this.scrollTrackEl.style.opacity = "1";
    const widthPct = Math.max(18, Math.min(92, visibleRatio * 100));
    const leftPct = normCenter * (100 - widthPct);
    this.scrollThumbEl.style.width = `${widthPct}%`;
    this.scrollThumbEl.style.left = `${leftPct}%`;
  }

  private updateProgressHud(): void {
    this.navProgressEl.textContent = `${this.missions.totalItemsCollected} / ${this.missions.totalItemsTarget} Cleared`;
  }

  private updateTimerHud(): void {
    const show = this.save.data.settings.showTimer;
    this.navTimerEl.style.display = show ? "inline" : "none";
    if (show && this.currentBlueprint) {
      this.navTimerEl.textContent = `⏱ ${formatTime(this.elapsedSec)} / ${formatTime(this.currentBlueprint.parTimeSeconds)}`;
    }
  }

  private checkMidpointToast(): void {
    if (this.midpointShown || !this.currentBlueprint?.midpointToast) return;
    if (
      this.missions.totalItemsTarget > 0 &&
      this.missions.totalItemsCollected * 2 >= this.missions.totalItemsTarget
    ) {
      this.midpointShown = true;
      const toast = document.createElement("div");
      toast.className = "midpoint-toast";
      toast.textContent = this.currentBlueprint.midpointToast;
      this.toastHostEl.innerHTML = "";
      this.toastHostEl.appendChild(toast);
      setTimeout(() => {
        toast.style.transition = "opacity 0.4s ease";
        toast.style.opacity = "0";
        setTimeout(() => toast.remove(), 420);
      }, 3400);
    }
  }

  // ========================================================
  // MODALS: CATEGORY PEEK, TUNE DRAWER, DIALOGUE, VICTORY
  // ========================================================
  private openCategoryPeekModal(catId: string): void {
    const cat = this.categories.get(catId);
    if (!cat) return;
    this.renderer?.setInputEnabled(false);

    const backdrop = document.createElement("div");
    backdrop.className = "modal-backdrop";
    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) close();
    });

    const close = () => {
      backdrop.remove();
      if (this.isPlaying && !this.levelCleared) this.renderer?.setInputEnabled(true);
    };

    const card = document.createElement("div");
    card.className = "sb-card modal-card";
    card.innerHTML = `
      <h2 class="modal-title">${cat.displayName} — Guide</h2>
      <p class="modal-desc">${cat.hintDescription}</p>
    `;

    const grid = document.createElement("div");
    grid.className = "peek-grid";
    cat.items.slice(0, 8).forEach((idef) => {
      const tile = document.createElement("div");
      tile.className = "peek-tile";
      tile.appendChild(createItemIconImg(idef, cat.sheetUrl));
      const lbl = document.createElement("span");
      lbl.textContent = idef.displayName;
      tile.appendChild(lbl);
      grid.appendChild(tile);
    });
    card.appendChild(grid);

    const actions = document.createElement("div");
    actions.className = "modal-actions";
    const okBtn = document.createElement("button");
    okBtn.className = "sb-btn";
    okBtn.style.background = cat.accentColor;
    okBtn.textContent = "Got It!";
    okBtn.addEventListener("click", close);
    actions.appendChild(okBtn);
    card.appendChild(actions);

    backdrop.appendChild(card);
    this.modalHostEl.innerHTML = "";
    this.modalHostEl.appendChild(backdrop);
  }

  private openTinkerModal(): void {
    this.renderer?.setInputEnabled(false);
    const s = this.save.data.settings;
    const rep = this.currentLevel?.report;

    const backdrop = document.createElement("div");
    backdrop.className = "modal-backdrop";
    const close = () => {
      backdrop.remove();
      if (this.isPlaying && !this.levelCleared) this.renderer?.setInputEnabled(true);
    };
    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) close();
    });

    const card = document.createElement("div");
    card.className = "sb-card modal-card";

    const title = document.createElement("h2");
    title.className = "modal-title";
    title.textContent = "⚙ Gameplay & Occlusion Tuner";
    card.appendChild(title);

    // 1. Live Opaque-Pixel Occlusion % Slider (starts at 30%)
    const occGroup = document.createElement("div");
    occGroup.className = "tinker-group";
    const occValSpan = document.createElement("span");
    occValSpan.textContent = `${Math.round(s.occlusionThreshold * 100)}%`;
    const occLbl = document.createElement("div");
    occLbl.className = "tinker-label";
    occLbl.innerHTML = `<span>Max Pickable Opaque Occlusion</span>`;
    occLbl.appendChild(occValSpan);

    const occSlider = document.createElement("input");
    occSlider.type = "range";
    occSlider.className = "tinker-range";
    occSlider.min = "0";
    occSlider.max = "100";
    occSlider.step = "5";
    occSlider.value = String(Math.round(s.occlusionThreshold * 100));
    occSlider.addEventListener("input", () => {
      const v = Number(occSlider.value) / 100;
      occValSpan.textContent = `${occSlider.value}%`;
      this.save.updateSetting("occlusionThreshold", v);
      this.renderer?.setOcclusionThreshold(v);
    });

    const occNote = document.createElement("div");
    occNote.className = "tinker-note";
    occNote.textContent =
      "Measured strictly on non-transparent object pixels (zero parallax, zero sprite-square approximation). Lower = stricter stacking; 100% = grab any visible pixel.";
    occGroup.append(occLbl, occSlider, occNote);
    card.appendChild(occGroup);

    // 2. Toggles
    const makeToggle = (label: string, checked: boolean, onChange: (v: boolean) => void) => {
      const row = document.createElement("label");
      row.className = "tinker-toggle";
      row.innerHTML = `<span>${label}</span>`;
      const input = document.createElement("input");
      input.type = "checkbox";
      input.checked = checked;
      input.addEventListener("change", () => onChange(input.checked));
      row.appendChild(input);
      return row;
    };

    card.appendChild(
      makeToggle("Show Live Opaque Occlusion % & Zones", s.debugOverlay, (on) => {
        this.save.updateSetting("debugOverlay", on);
        this.renderer?.setDebugOverlay(on);
      })
    );
    card.appendChild(
      makeToggle("Show Pace Timer on HUD", s.showTimer, (on) => {
        this.save.updateSetting("showTimer", on);
        this.updateTimerHud();
      })
    );
    card.appendChild(
      makeToggle("Cozy SFX Enabled", s.sfxEnabled, (on) => {
        this.save.updateSetting("sfxEnabled", on);
        this.sfx.enabled = on;
      })
    );

    if (this.currentLevel && rep) {
      const valBox = document.createElement("div");
      valBox.className = "validator-box";
      valBox.innerHTML = `
        Validated Seed <b>#${this.currentLevel.seedUsed}</b> (${this.lastGenMs} ms, ${this.currentLevel.attempts} try)<br/>
        Solver Peak Bank: <b>${rep.solverPeakBank} / 5 (${formatGolfScore(rep.solverPeakBank - 5)})</b> • Initially Buried: <b>${Math.round(rep.initialBuriedRatio * 100)}%</b>
      `;
      card.appendChild(valBox);
    }

    const actions = document.createElement("div");
    actions.className = "modal-actions";

    const shuffleBtn = document.createElement("button");
    shuffleBtn.className = "sb-btn mint";
    shuffleBtn.textContent = "🔀 New Validated Seed";
    shuffleBtn.addEventListener("click", () => {
      this.sfx.playUiTap();
      backdrop.remove();
      if (this.currentBlueprint) {
        const nextSeed = Math.floor(100 + Math.random() * 999900);
        void this.startChapter(this.currentBlueprint.sceneIndex, nextSeed, true);
      }
    });

    const resumeBtn = document.createElement("button");
    resumeBtn.className = "sb-btn";
    resumeBtn.textContent = "Resume";
    resumeBtn.addEventListener("click", close);

    actions.append(shuffleBtn, resumeBtn);
    card.appendChild(actions);

    backdrop.appendChild(card);
    this.modalHostEl.innerHTML = "";
    this.modalHostEl.appendChild(backdrop);
  }

  private showDialogue(lines: DialogueLine[], onDone: () => void): void {
    let idx = 0;
    const backdrop = document.createElement("div");
    backdrop.className = "modal-backdrop bottom-align";

    const card = document.createElement("div");
    card.className = "sb-card modal-card";

    const speakerEl = document.createElement("div");
    speakerEl.className = "dialogue-speaker";
    const textEl = document.createElement("div");
    textEl.className = "dialogue-text";

    const actions = document.createElement("div");
    actions.className = "modal-actions";
    actions.style.justifyContent = "flex-end";

    const finish = () => {
      backdrop.remove();
      onDone();
    };

    const skipBtn = document.createElement("button");
    skipBtn.className = "sb-btn secondary";
    skipBtn.textContent = "Skip";
    skipBtn.addEventListener("click", () => {
      this.sfx.playUiTap();
      finish();
    });

    const nextBtn = document.createElement("button");
    nextBtn.className = "sb-btn";
    nextBtn.textContent = "Continue →";
    nextBtn.addEventListener("click", () => {
      this.sfx.playUiTap();
      idx++;
      renderLine();
    });

    const renderLine = () => {
      if (idx >= lines.length) {
        finish();
        return;
      }
      speakerEl.textContent = lines[idx].speaker;
      textEl.textContent = lines[idx].text;
      nextBtn.textContent = idx === lines.length - 1 ? "Let's Tidy! →" : "Continue →";
    };

    actions.append(skipBtn, nextBtn);
    card.append(speakerEl, textEl, actions);
    backdrop.appendChild(card);

    this.modalHostEl.innerHTML = "";
    this.modalHostEl.appendChild(backdrop);
    renderLine();
  }

  private showVictoryScorecard(): void {
    if (!this.currentBlueprint) return;
    const bp = this.currentBlueprint;
    const parScore = this.bank.getParScore();
    const hasNext = bp.sceneIndex + 1 < this.scenes.length;

    const layer = document.createElement("div");
    layer.className = "victory-layer";

    const top = document.createElement("div");
    top.className = "victory-top";

    const banner = document.createElement("div");
    banner.className = "sb-card victory-banner";
    banner.textContent = `✨ ${bp.title} Restored! ✨`;

    const peekBtn = document.createElement("button");
    peekBtn.className = "sb-btn secondary";
    peekBtn.textContent = "👀 Hold to Peek Before Mess";
    const startPeek = () => this.renderer?.setPeekBefore(true);
    const endPeek = () => this.renderer?.setPeekBefore(false);
    peekBtn.addEventListener("pointerdown", startPeek);
    peekBtn.addEventListener("pointerup", endPeek);
    peekBtn.addEventListener("pointerleave", endPeek);
    peekBtn.addEventListener("pointercancel", endPeek);

    top.append(banner, peekBtn);

    const card = document.createElement("div");
    card.className = "sb-card victory-card";

    const parStamp = parScore <= 0 ? "★ Par Stamp Earned!" : "Aim ≤ 5 Peak for Par Stamp";
    const paceStamp =
      this.elapsedSec <= bp.parTimeSeconds
        ? "⚡ Pace Stamp Earned!"
        : `Par Time ${formatTime(bp.parTimeSeconds)}`;

    card.innerHTML = `
      <div class="victory-score" style="color:${golfColor(parScore)}">GOLF SCORE: ${formatGolfScore(parScore)}</div>
      <div class="victory-tier">${getGolfTierName(parScore)}</div>
      <div class="victory-stats">
        Peak Concurrent Bank: <b>${this.bank.peakConcurrent} / ${PAR_BANK_SLOTS}</b> • Time: <b>${formatTime(this.elapsedSec)}</b><br/>
        ${parStamp} • ${paceStamp}
      </div>
    `;

    const actions = document.createElement("div");
    actions.className = "modal-actions";

    const mapBtn = document.createElement("button");
    mapBtn.className = "sb-btn secondary";
    mapBtn.textContent = "Town Map";
    mapBtn.addEventListener("click", () => {
      this.sfx.playUiTap();
      this.showTownMap();
    });

    const remixBtn = document.createElement("button");
    remixBtn.className = "sb-btn gold";
    remixBtn.textContent = "🔀 Remix";
    remixBtn.addEventListener("click", () => {
      this.sfx.playUiTap();
      const nextSeed = Math.floor(100 + Math.random() * 999900);
      void this.startChapter(bp.sceneIndex, nextSeed, true);
    });

    const nextBtn = document.createElement("button");
    nextBtn.className = "sb-btn mint";
    nextBtn.textContent = hasNext ? "Next Chapter →" : "Finish Demo ★";
    nextBtn.addEventListener("click", () => {
      this.sfx.playUiTap();
      if (hasNext) {
        void this.startChapter(bp.sceneIndex + 1, -1, false);
      } else {
        this.showTownMap();
      }
    });

    actions.append(mapBtn, remixBtn, nextBtn);
    card.appendChild(actions);

    layer.append(top, card);
    this.victoryHostEl.innerHTML = "";
    this.victoryHostEl.appendChild(layer);
  }

  // ========================================================
  // FLYING BÉZIER SPRITES & TIMERS
  // ========================================================
  private getMissionCardCenter(slotIdx: number): { x: number; y: number } {
    const el = this.missionCardEls[slotIdx];
    if (el) {
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width * 0.5, y: r.top + r.height * 0.5 };
    }
    const sr = this.shellEl.getBoundingClientRect();
    return { x: sr.left + sr.width * 0.5, y: sr.top + 110 };
  }

  private getBankSlotCenter(slotIdx: number): { x: number; y: number } {
    const el = this.bankSlotEls[slotIdx];
    if (el) {
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width * 0.5, y: r.top + r.height * 0.5 };
    }
    const sr = this.shellEl.getBoundingClientRect();
    return { x: sr.left + sr.width * 0.5, y: sr.bottom - 60 };
  }

  private spawnFlyingSprite(
    itemDef: ItemDef,
    sheetUrl: string,
    fromX: number,
    fromY: number,
    toX: number,
    toY: number,
    durationMs: number
  ): void {
    const img = document.createElement("img");
    img.className = "flying-sprite";
    getItemIconUrl(itemDef, sheetUrl)
      .then((u) => {
        img.src = u;
      })
      .catch(() => {});
    this.fxLayer.appendChild(img);

    const midX = (fromX + toX) * 0.5;
    const midY = Math.min(fromY, toY) - 70;
    const t0 = performance.now();

    const step = (now: number) => {
      const raw = Math.min(1, (now - t0) / durationMs);
      // Smooth quad ease-in-out
      const t = raw < 0.5 ? 2 * raw * raw : 1 - Math.pow(-2 * raw + 2, 2) / 2;
      const omt = 1 - t;
      const x = omt * omt * fromX + 2 * omt * t * midX + t * t * toX;
      const y = omt * omt * fromY + 2 * omt * t * midY + t * t * toY;
      const sc = 1.18 - 0.45 * t;
      img.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%) scale(${sc})`;
      if (raw < 1) {
        requestAnimationFrame(step);
      } else {
        img.remove();
      }
    };
    requestAnimationFrame(step);
  }

  private startTimer(): void {
    this.stopTimer();
    this.timerHandle = window.setInterval(() => {
      if (this.isPlaying && !this.levelCleared) {
        this.elapsedSec += 1;
        this.updateTimerHud();
      }
    }, 1000);
  }

  private stopTimer(): void {
    if (this.timerHandle) {
      clearInterval(this.timerHandle);
      this.timerHandle = 0;
    }
  }
}
