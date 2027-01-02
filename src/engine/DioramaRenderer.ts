import * as THREE from "three";
import type { CategoryDef, GeneratedLevel, ItemDef, SceneBlueprint, SimItem } from "../data/types";
import {
  createSimItem,
  hitTestWorldPoint,
  recomputeAllOcclusion,
  recomputeUnderRemoved,
  SeededRNG,
} from "./OcclusionEngine";
import type { SpecialAssetBundle } from "./SpecialAssets";

type SpecialKind = "prop" | "crate" | "leaf_pile" | "key" | "lockbox";

interface VisualProp {
  sim: SimItem;
  kind: SpecialKind;
  group: THREE.Group;
  frontMesh: THREE.Mesh;
  frontMat: THREE.MeshBasicMaterial;
  auraSprite?: THREE.Sprite;
  baseX: number;
  baseY: number;
  baseZ: number;
  fromX: number;
  fromY: number;
  popAnim: number; // 0 -> 1 spring-out animation
  popDelay: number;
  wiggleTime: number;
  pulseTime: number;
  glimmerTime: number;
  currentTint: THREE.Color;
  targetTint: THREE.Color;
  hiddenUids?: number[];
  debugEl?: HTMLDivElement;
}

interface SparkleParticle {
  sprite: THREE.Sprite;
  baseX: number;
  baseY: number;
  baseZ: number;
  phase: number;
  speed: number;
}

interface AmbientMote {
  sprite: THREE.Sprite;
  x: number;
  y: number;
  vx: number;
  vy: number;
  wobblePhase: number;
  wobbleAmp: number;
  rotSpeed: number;
  baseOpacity: number;
}

interface BurstParticle {
  sprite: THREE.Sprite;
  vx: number;
  vy: number;
  gravity: number;
  spin: number;
  age: number;
  life: number;
  startScale: number;
  endScale: number;
}

export interface FtueTargetInfo {
  kind: SpecialKind;
  uid: number;
  label: string;
  categoryId?: string;
  boardX: number;
  boardY: number;
}

export interface DirectionHint {
  dir: "left" | "right" | "in_view" | "none";
  boardX: number;
  boardY: number;
}

export interface DioramaCallbacks {
  onItemPicked: (sim: SimItem, screenX: number, screenY: number) => void;
  onItemBlocked: (sim: SimItem) => void;
  onCrateOpened?: (crateUid: number, revealedCount: number, remainingCrates: number, screenX: number, screenY: number) => void;
  onLeafPileSwept?: (pileUid: number, remainingPiles: number, screenX: number, screenY: number) => void;
  onKeyCollected?: (keyUid: number, screenX: number, screenY: number) => void;
  onChestUnlocked?: (chestUid: number, revealedCount: number, remainingChests: number, screenX: number, screenY: number) => void;
  onLockedChestRattled?: (chestUid: number, screenX: number, screenY: number) => void;
  onScrollChanged?: (normCenter: number, visibleRatio: number) => void;
  onCameraMoved?: () => void;
}

const COLOR_BRIGHT = new THREE.Color(0xffffff);
const COLOR_BURIED = new THREE.Color(0xb8b2c4);
const COLOR_PULSE = new THREE.Color(0xffe0a3);
const COLOR_GLIMMER = new THREE.Color(0xfff1b8);

export class DioramaRenderer {
  private container: HTMLElement;
  private debugOverlayLayer: HTMLElement;
  private callbacks: DioramaCallbacks;

  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.OrthographicCamera;
  private textureLoader = new THREE.TextureLoader();
  private textureCache = new Map<string, Promise<THREE.Texture>>();

  private boardGroup = new THREE.Group();
  private clutterGroup = new THREE.Group();
  private beforeSnapshotGroup = new THREE.Group();
  private debugZonesGroup = new THREE.Group();
  private sparklesGroup = new THREE.Group();
  private ambientGroup = new THREE.Group();
  private burstGroup = new THREE.Group();

  private propsByUid = new Map<number, VisualProp>();
  private simItems: SimItem[] = [];
  private descSimItems: SimItem[] = [];
  private sparkles: SparkleParticle[] = [];
  private ambientMotes: AmbientMote[] = [];
  private burstParticles: BurstParticle[] = [];

  private starTex: THREE.CanvasTexture;
  private puffTex: THREE.CanvasTexture;
  private leafTex: THREE.CanvasTexture;
  private glowTex: THREE.CanvasTexture;

  private blueprint: SceneBlueprint | null = null;
  private occlusionThreshold = 0.3;
  private showDebug = false;
  private inputEnabled = true;
  private victoryMode = false;
  private activeQuestCatIds = new Set<string>();
  private keysHeld = 0;

  // Interactive FTUE filter (when set, only tapping that exact live target fires!)
  private ftueFilter: { kind: SpecialKind; uid: number } | null = null;

  // Zero-parallax orthographic pan & zoom camera state
  private panX = 0;
  private panY = 0;
  private targetPanX = 0;
  private targetPanY = 0;
  private zoom = 1.0;
  private targetZoom = 1.0;
  private baseViewHeight = 1400;

  // Pointer & touch interaction state (zero-jump incremental tracking)
  private activePointers = new Map<number, { x: number; y: number }>();
  private gestureHadMultiTouch = false;
  private primaryStart = { x: 0, y: 0 };
  private lastSinglePos = { x: 0, y: 0 };
  private primaryMoved = false;
  private lastPinchDist = 0;
  private lastPinchMid = { x: 0, y: 0 };

  private rafId = 0;
  private lastFrameMs = 0;
  private clockSec = 0;
  private resizeObserver: ResizeObserver;

  constructor(
    container: HTMLElement,
    debugOverlayLayer: HTMLElement,
    callbacks: DioramaCallbacks
  ) {
    this.container = container;
    this.debugOverlayLayer = debugOverlayLayer;
    this.callbacks = callbacks;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color("#fbf0da");

    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    this.camera = new THREE.OrthographicCamera(-w / 2, w / 2, h / 2, -h / 2, 1, 2000);
    this.camera.position.set(0, 0, 500);
    this.camera.lookAt(0, 0, 0);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: "high-performance",
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.domElement.style.display = "block";
    this.renderer.domElement.style.width = "100%";
    this.renderer.domElement.style.height = "100%";
    this.renderer.domElement.style.touchAction = "none";
    container.appendChild(this.renderer.domElement);

    this.starTex = this.createStarTexture();
    this.puffTex = this.createPuffTexture();
    this.leafTex = this.createLeafTexture();
    this.glowTex = this.createGlowTexture();

    this.scene.add(this.boardGroup);
    this.scene.add(this.beforeSnapshotGroup);
    this.scene.add(this.clutterGroup);
    this.scene.add(this.debugZonesGroup);
    this.scene.add(this.ambientGroup);
    this.scene.add(this.burstGroup);
    this.scene.add(this.sparklesGroup);
    this.beforeSnapshotGroup.visible = false;
    this.debugZonesGroup.visible = false;

    this.bindInputEvents();

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    this.lastFrameMs = performance.now();
    this.animate(this.lastFrameMs);
  }

  dispose(): void {
    cancelAnimationFrame(this.rafId);
    this.resizeObserver.disconnect();
    this.clearSceneGroups();
    this.starTex.dispose();
    this.puffTex.dispose();
    this.leafTex.dispose();
    this.glowTex.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }

  setInputEnabled(enabled: boolean): void {
    this.inputEnabled = enabled;
    if (!enabled) {
      this.activePointers.clear();
    }
  }

  setActiveQuestCategories(catIds: string[]): void {
    this.activeQuestCatIds = new Set(catIds);
  }

  setKeysHeld(count: number): void {
    this.keysHeld = Math.max(0, count);
  }

  setFtueFilter(kind: SpecialKind | null, uid: number | null): void {
    this.ftueFilter = kind && uid !== null ? { kind, uid } : null;
  }

  setOcclusionThreshold(val: number): void {
    this.occlusionThreshold = Math.min(1, Math.max(0, val));
    for (const vp of this.propsByUid.values()) {
      this.updatePropVisualState(vp, false);
    }
  }

  zoomBy(factor: number): void {
    const next = this.clampCameraState(this.targetPanX, this.targetPanY, this.targetZoom * factor);
    this.targetPanX = next.panX;
    this.targetPanY = next.panY;
    this.targetZoom = next.zoom;
  }

  resetCameraView(): void {
    if (!this.blueprint) return;
    this.configureCameraForScene(this.blueprint, true);
  }

  focusBoardPoint(boardX: number, boardY: number, zoomBoost = 1.0): void {
    const desiredZ = Math.max(this.getMinZoom(), this.getMinZoom() * zoomBoost);
    const next = this.clampCameraState(boardX, -boardY, desiredZ);
    this.targetPanX = next.panX;
    this.targetPanY = next.panY;
    this.targetZoom = next.zoom;
  }

  panTowardBoardX(boardX: number): void {
    const next = this.clampCameraState(boardX, this.targetPanY, this.targetZoom);
    this.targetPanX = next.panX;
  }

  projectBoardPointToClient(boardX: number, boardY: number): { x: number; y: number } {
    return this.projectWorldToClient(new THREE.Vector3(boardX, -boardY, 20));
  }

  setDebugOverlay(enabled: boolean): void {
    this.showDebug = enabled;
    this.debugZonesGroup.visible = enabled;
    this.debugOverlayLayer.style.display = enabled ? "block" : "none";
    for (const vp of this.propsByUid.values()) {
      this.updatePropVisualState(vp, true);
    }
  }

  setPeekBefore(showBefore: boolean): void {
    this.beforeSnapshotGroup.visible = showBefore;
  }

  /**
   * Finds the best live board target for an interactive FTUE guided step.
   */
  getFtueTarget(kind: SpecialKind, activeCats: string[]): FtueTargetInfo | null {
    const catSet = new Set(activeCats);
    let best: VisualProp | null = null;
    let bestScore = -1e9;

    for (const vp of this.propsByUid.values()) {
      if (!vp.sim.active || !vp.group.visible) continue;
      if (kind === "prop") {
        if (vp.kind !== "prop") continue;
        if (!catSet.has(vp.sim.categoryId)) continue;
        if (vp.sim.occlusionRatio > this.occlusionThreshold) continue;
        // Prefer an unblocked matching prop near the middle of the panorama!
        const centerBias = -Math.abs(vp.sim.x) * 0.4;
        const score = 1000 - vp.sim.occlusionRatio * 500 + centerBias;
        if (score > bestScore) {
          bestScore = score;
          best = vp;
        }
      } else {
        if (vp.kind !== kind) continue;
        if (kind === "key" && vp.sim.occlusionRatio > this.occlusionThreshold) continue;
        const score = -Math.abs(vp.sim.x);
        if (score > bestScore) {
          bestScore = score;
          best = vp;
        }
      }
    }

    if (!best) return null;
    return {
      kind: best.kind,
      uid: best.sim.uid,
      label: best.sim.itemDef.displayName,
      categoryId: best.kind === "prop" ? best.sim.categoryId : undefined,
      boardX: best.sim.x,
      boardY: best.sim.y,
    };
  }

  /**
   * Determines whether pickable/remaining items of a category are visible on screen,
   * or off to the left / right of the current camera viewport (for directional hint arrows!).
   */
  getCategoryViewportDirection(categoryId: string): DirectionHint {
    const { viewW } = this.getViewDimensions();
    const minVisX = this.panX - viewW * 0.44;
    const maxVisX = this.panX + viewW * 0.44;

    const pickable: VisualProp[] = [];
    const buried: VisualProp[] = [];
    const containers: VisualProp[] = [];

    for (const vp of this.propsByUid.values()) {
      if (vp.kind === "prop" && vp.sim.active && vp.group.visible && vp.sim.categoryId === categoryId) {
        if (vp.sim.occlusionRatio <= this.occlusionThreshold) pickable.push(vp);
        else buried.push(vp);
      } else if ((vp.kind === "crate" || vp.kind === "lockbox") && vp.sim.active && vp.hiddenUids) {
        const hasMatch = vp.hiddenUids.some((uid) => {
          const child = this.propsByUid.get(uid);
          return child && child.sim.categoryId === categoryId;
        });
        if (hasMatch) containers.push(vp);
      }
    }

    const pool = pickable.length > 0 ? pickable : buried.length > 0 ? buried : containers;
    if (pool.length === 0) return { dir: "none", boardX: 0, boardY: 0 };

    // If any target in the highest-priority pool is already inside the viewport -> in_view!
    for (const vp of pool) {
      if (vp.sim.x >= minVisX && vp.sim.x <= maxVisX) {
        return { dir: "in_view", boardX: vp.sim.x, boardY: vp.sim.y };
      }
    }

    // Otherwise point toward the nearest target horizontally
    let nearest = pool[0];
    let bestDist = Math.abs(nearest.sim.x - this.panX);
    for (const vp of pool) {
      const d = Math.abs(vp.sim.x - this.panX);
      if (d < bestDist) {
        bestDist = d;
        nearest = vp;
      }
    }
    return {
      dir: nearest.sim.x < this.panX ? "left" : "right",
      boardX: nearest.sim.x,
      boardY: nearest.sim.y,
    };
  }

  getKeyViewportDirection(): DirectionHint {
    const { viewW } = this.getViewDimensions();
    const minVisX = this.panX - viewW * 0.44;
    const maxVisX = this.panX + viewW * 0.44;

    const keys: VisualProp[] = [];
    for (const vp of this.propsByUid.values()) {
      if (vp.kind === "key" && vp.sim.active && vp.group.visible) keys.push(vp);
    }
    if (keys.length === 0) return { dir: "none", boardX: 0, boardY: 0 };

    for (const k of keys) {
      if (k.sim.x >= minVisX && k.sim.x <= maxVisX) {
        return { dir: "in_view", boardX: k.sim.x, boardY: k.sim.y };
      }
    }
    let nearest = keys[0];
    let bestDist = Math.abs(nearest.sim.x - this.panX);
    for (const k of keys) {
      const d = Math.abs(k.sim.x - this.panX);
      if (d < bestDist) {
        bestDist = d;
        nearest = k;
      }
    }
    return {
      dir: nearest.sim.x < this.panX ? "left" : "right",
      boardX: nearest.sim.x,
      boardY: nearest.sim.y,
    };
  }

  getSpecialCounts(): { crates: number; leaves: number; chests: number; keys: number } {
    let crates = 0;
    let leaves = 0;
    let chests = 0;
    let keys = 0;
    for (const vp of this.propsByUid.values()) {
      if (!vp.sim.active) continue;
      if (vp.kind === "crate") crates++;
      else if (vp.kind === "leaf_pile") leaves++;
      else if (vp.kind === "lockbox") chests++;
      else if (vp.kind === "key") keys++;
    }
    return { crates, leaves, chests, keys };
  }

  async loadLevel(
    bp: SceneBlueprint,
    level: GeneratedLevel,
    categories: Map<string, CategoryDef>,
    occlusionThreshold: number,
    showDebug: boolean,
    specials?: SpecialAssetBundle
  ): Promise<void> {
    this.blueprint = bp;
    this.occlusionThreshold = occlusionThreshold;
    this.showDebug = showDebug;
    this.victoryMode = false;
    this.keysHeld = 0;
    this.ftueFilter = null;

    this.clearSceneGroups();
    this.scene.background = new THREE.Color(bp.dioramaEdgeColor);
    this.beforeSnapshotGroup.visible = false;
    this.debugZonesGroup.visible = showDebug;
    this.debugOverlayLayer.style.display = showDebug ? "block" : "none";

    const usedCatIds = new Set(level.items.map((it) => it.categoryId));
    const loadPromises: Promise<unknown>[] = [this.loadTexture(bp.dioramaUrl)];
    for (const cid of usedCatIds) {
      const cat = categories.get(cid);
      if (cat) loadPromises.push(this.loadTexture(cat.sheetUrl));
    }
    if (specials) {
      loadPromises.push(
        this.loadTexture(specials.twistsSheetUrl),
        this.loadTexture(specials.relicsSheetUrl),
        this.loadTexture(specials.lockboxSheetUrl)
      );
    }
    await Promise.all(loadPromises);

    // 1. Wide full-bleed landscape scene background plane at z = 0
    const dioTex = await this.loadTexture(bp.dioramaUrl);
    const dioGeo = new THREE.PlaneGeometry(bp.dioramaWorldSize.x, bp.dioramaWorldSize.y);
    const dioMat = new THREE.MeshBasicMaterial({ map: dioTex, transparent: false });
    const dioMesh = new THREE.Mesh(dioGeo, dioMat);
    dioMesh.position.set(0, 0, 0);
    this.boardGroup.add(dioMesh);

    // 2. Clone regular clutter SimItems
    this.simItems = level.items.map((src) =>
      createSimItem(
        src.uid,
        src.itemDef,
        src.x,
        src.y,
        src.rotation,
        src.scale,
        src.stackZ,
        src.elevationLayer
      )
    );

    const asc = [...this.simItems].sort((a, b) => a.stackZ - b.stackZ);
    let maxRank = asc.length;
    for (let rank = 0; rank < asc.length; rank++) {
      const sim = asc[rank];
      const cat = categories.get(sim.categoryId);
      if (!cat) continue;
      const sheetTex = await this.loadTexture(cat.sheetUrl);

      const vp = this.createVisualProp(sim, sheetTex, rank, "prop");
      // Gentle playful entrance pop wave across the scene
      vp.popAnim = 0;
      vp.popDelay = Math.min(0.32, (rank / Math.max(1, asc.length)) * 0.28);
      this.clutterGroup.add(vp.group);
      this.propsByUid.set(sim.uid, vp);

      const snapMesh = this.createSnapshotMesh(sim, sheetTex, vp.baseZ);
      this.beforeSnapshotGroup.add(snapMesh);
    }

    // 3. Inject Chapter-Specific Interactive Twists (preserving 100% Par-5 solvability!)
    if (specials) {
      const rng = new SeededRNG(level.seedUsed ^ 0x51a7c3);
      let nextUid = 10000;
      let maxStackZ = asc.length > 0 ? asc[asc.length - 1].stackZ : 100;

      if (bp.twistType === "pastry_crates") {
        // Chapter 2 Twist: 4 Sealed Pastry Boxes & Cake Cloches hiding 3-4 boulevard props each!
        const twistsTex = await this.loadTexture(specials.twistsSheetUrl);
        const targetNormXs = [-0.30, -0.06, 0.14, 0.34];
        const claimed = new Set<number>();

        for (let ci = 0; ci < targetNormXs.length; ci++) {
          const targetX = targetNormXs[ci] * bp.dioramaWorldSize.x;
          // Find 3-4 nearby floor items (y > 0 so we don't scoop items off the upper counter!)
          const candidates = this.simItems
            .filter((s) => !claimed.has(s.uid) && s.y > -bp.dioramaWorldSize.y * 0.05)
            .sort((a, b) => Math.hypot(a.x - targetX, a.y - 120) - Math.hypot(b.x - targetX, b.y - 120));

          const groupCount = Math.min(4, candidates.length);
          if (groupCount < 3) continue;
          const hidden = candidates.slice(0, groupCount);
          let cx = 0;
          let cy = 0;
          for (const h of hidden) {
            claimed.add(h.uid);
            cx += h.x;
            cy += h.y;
            h.active = false;
            const hvp = this.propsByUid.get(h.uid);
            if (hvp) hvp.group.visible = false;
          }
          cx /= hidden.length;
          cy /= hidden.length;

          const def = ci % 2 === 0 ? specials.pastryBox : specials.cakeCloche;
          maxStackZ += 12;
          maxRank += 1;
          const crateSim = createSimItem(
            nextUid++,
            def,
            cx,
            cy,
            rng.range(-0.08, 0.08),
            bp.clutterScale * 1.18,
            maxStackZ,
            1
          );
          this.simItems.push(crateSim);
          const vp = this.createVisualProp(crateSim, twistsTex, maxRank, "crate", true);
          vp.hiddenUids = hidden.map((h) => h.uid);
          vp.popAnim = 0;
          vp.popDelay = 0.25 + ci * 0.05;
          this.clutterGroup.add(vp.group);
          this.propsByUid.set(crateSim.uid, vp);
        }
      } else if (bp.twistType === "autumn_leaves") {
        // Chapter 3 Twist:
        // (a) 4 Gust-Blown Autumn Leaf Piles covering dense stacks (free tap-to-sweep!)
        // (b) 2 Locked Brass Festival Chests (hiding 4 items each) + 2 Golden Festival Keys hidden elsewhere!
        const twistsTex = await this.loadTexture(specials.twistsSheetUrl);
        const lockboxTex = await this.loadTexture(specials.lockboxSheetUrl);
        const relicsTex = await this.loadTexture(specials.relicsSheetUrl);

        const claimed = new Set<number>();

        // 1. Place 2 Locked Chests (West & East Promenade)
        const chestNormXs = [-0.28, 0.28];
        for (let ci = 0; ci < chestNormXs.length; ci++) {
          const targetX = chestNormXs[ci] * bp.dioramaWorldSize.x;
          const candidates = this.simItems
            .filter((s) => !claimed.has(s.uid) && s.y > -bp.dioramaWorldSize.y * 0.06)
            .sort((a, b) => Math.hypot(a.x - targetX, a.y - 160) - Math.hypot(b.x - targetX, b.y - 160));
          const groupCount = Math.min(4, candidates.length);
          if (groupCount < 3) continue;
          const hidden = candidates.slice(0, groupCount);
          let cx = 0;
          let cy = 0;
          for (const h of hidden) {
            claimed.add(h.uid);
            cx += h.x;
            cy += h.y;
            h.active = false;
            const hvp = this.propsByUid.get(h.uid);
            if (hvp) hvp.group.visible = false;
          }
          cx /= hidden.length;
          cy /= hidden.length;

          maxStackZ += 12;
          maxRank += 1;
          const chestSim = createSimItem(
            nextUid++,
            specials.lockbox,
            cx,
            cy,
            rng.range(-0.06, 0.06),
            bp.clutterScale * 1.24,
            maxStackZ,
            1
          );
          this.simItems.push(chestSim);
          const vp = this.createVisualProp(chestSim, lockboxTex, maxRank, "lockbox", true);
          vp.hiddenUids = hidden.map((h) => h.uid);
          vp.popAnim = 0;
          vp.popDelay = 0.28 + ci * 0.06;
          this.clutterGroup.add(vp.group);
          this.propsByUid.set(chestSim.uid, vp);
        }

        // 2. Place 2 Hidden Golden Festival Keys on OPPOSITE sides of the square (accessible & glowing!)
        const keyCoords: Array<[number, number]> = [
          [0.06 * bp.dioramaWorldSize.x, 0.14 * bp.dioramaWorldSize.y], // Center-East (first FTUE key!)
          [-0.36 * bp.dioramaWorldSize.x, 0.24 * bp.dioramaWorldSize.y], // Far West promenade
        ];
        for (let ki = 0; ki < keyCoords.length; ki++) {
          const [kx, ky] = keyCoords[ki];
          maxStackZ += 10;
          maxRank += 1;
          const keySim = createSimItem(
            nextUid++,
            specials.goldenKey,
            kx + rng.range(-70, 70),
            ky + rng.range(-45, 45),
            rng.range(-0.35, 0.35),
            bp.clutterScale * 0.96,
            maxStackZ,
            1
          );
          this.simItems.push(keySim);
          const vp = this.createVisualProp(keySim, relicsTex, maxRank, "key", true);
          vp.popAnim = 0;
          vp.popDelay = 0.32 + ki * 0.06;
          this.clutterGroup.add(vp.group);
          this.propsByUid.set(keySim.uid, vp);
        }

        // 3. Place 4 Autumn Leaf Piles right on top of dense floor stacks (genuine opaque blockers!)
        const leafNormXs = [-0.08, -0.35, 0.18, 0.38];
        for (let li = 0; li < leafNormXs.length; li++) {
          const targetX = leafNormXs[li] * bp.dioramaWorldSize.x;
          const targetY = (li % 2 === 0 ? 0.10 : 0.24) * bp.dioramaWorldSize.y;
          const def = li % 2 === 0 ? specials.leafPileA : specials.leafPileB;
          maxStackZ += 14;
          maxRank += 1;
          const leafSim = createSimItem(
            nextUid++,
            def,
            targetX + rng.range(-55, 55),
            targetY + rng.range(-40, 40),
            rng.range(-0.3, 0.3),
            bp.clutterScale * 1.48,
            maxStackZ,
            2
          );
          this.simItems.push(leafSim);
          const vp = this.createVisualProp(leafSim, twistsTex, maxRank, "leaf_pile", false);
          vp.popAnim = 0;
          vp.popDelay = 0.34 + li * 0.05;
          this.clutterGroup.add(vp.group);
          this.propsByUid.set(leafSim.uid, vp);
        }
      }
    }

    // 4. Compute initial exact opaque-pixel occlusion (including Autumn Leaf Piles!)
    recomputeAllOcclusion(this.simItems);
    for (const vp of this.propsByUid.values()) {
      this.updatePropVisualState(vp, true);
    }

    this.descSimItems = [...this.simItems].sort((a, b) => b.stackZ - a.stackZ);

    this.buildDebugZones(bp);
    this.spawnAmbientAtmosphere(bp);
    this.configureCameraForScene(bp, false);
  }

  enterVictoryShowcase(): void {
    if (!this.blueprint) return;
    this.victoryMode = true;
    const minZ = this.getMinZoom();
    const clamped = this.clampCameraState(0, 0, minZ);
    this.targetPanX = clamped.panX;
    this.targetPanY = clamped.panY;
    this.targetZoom = clamped.zoom;
    this.spawnVictorySparkles(this.blueprint);
  }

  private createVisualProp(
    sim: SimItem,
    sheetTex: THREE.Texture,
    stackRank: number,
    kind: SpecialKind,
    addGoldenAura = false
  ): VisualProp {
    const [rx, ry, rw, rh] = sim.itemDef.region;
    const sw = sim.itemDef.sheetWidth;
    const sh = sim.itemDef.sheetHeight;
    const u0 = rx / sw;
    const u1 = (rx + rw) / sw;
    const vTop = 1.0 - ry / sh;
    const vBottom = 1.0 - (ry + rh) / sh;

    const worldW = rw * sim.scale;
    const worldH = rh * sim.scale;
    const geo = this.makeSubRegionPlane(worldW, worldH, u0, u1, vBottom, vTop);

    const group = new THREE.Group();
    const baseX = sim.x;
    const baseY = -sim.y;
    const baseZ = 2.0 + stackRank * 0.25;
    group.position.set(baseX, baseY, baseZ);
    group.rotation.z = -sim.rotation;

    let auraSprite: THREE.Sprite | undefined;
    if (addGoldenAura) {
      const auraMat = new THREE.SpriteMaterial({
        map: this.glowTex,
        color: kind === "key" ? 0xffdd55 : kind === "lockbox" ? 0xffc65c : 0xffe49e,
        transparent: true,
        opacity: kind === "key" ? 0.85 : 0.42,
        depthWrite: false,
      });
      auraSprite = new THREE.Sprite(auraMat);
      const auraSz = Math.max(worldW, worldH) * 1.45;
      auraSprite.scale.set(auraSz, auraSz, 1);
      auraSprite.position.set(0, 0, -0.14);
      auraSprite.renderOrder = stackRank * 3 - 1;
      group.add(auraSprite);
    }

    // 1. Soft grounded drop shadow
    const shadowMat = new THREE.MeshBasicMaterial({
      map: sheetTex,
      color: new THREE.Color(0x2c170b),
      transparent: true,
      opacity: 0.26,
      alphaTest: 0.14,
      depthWrite: false,
    });
    const shadowMesh = new THREE.Mesh(geo, shadowMat);
    shadowMesh.position.set(4.5, -6.5, -0.10);
    shadowMesh.renderOrder = stackRank * 3;
    group.add(shadowMesh);

    // 2. Subtle warm-wood 2.5D sticker thickness rim
    const rimMat = new THREE.MeshBasicMaterial({
      map: sheetTex,
      color: new THREE.Color(0x6b442a),
      transparent: true,
      opacity: 0.9,
      alphaTest: 0.2,
      depthWrite: false,
    });
    const rimMesh = new THREE.Mesh(geo, rimMat);
    rimMesh.position.set(0.8, -2.2, -0.05);
    rimMesh.renderOrder = stackRank * 3 + 1;
    group.add(rimMesh);

    // 3. Crisp illustrated prop face
    const frontMat = new THREE.MeshBasicMaterial({
      map: sheetTex,
      color: new THREE.Color(0xffffff),
      transparent: true,
      alphaTest: 0.14,
      depthWrite: false,
    });
    const frontMesh = new THREE.Mesh(geo, frontMat);
    frontMesh.position.set(0, 0, 0);
    frontMesh.renderOrder = stackRank * 3 + 2;
    group.add(frontMesh);

    const debugEl = document.createElement("div");
    debugEl.className = "occ-debug-pill";
    this.debugOverlayLayer.appendChild(debugEl);

    const vp: VisualProp = {
      sim,
      kind,
      group,
      frontMesh,
      frontMat,
      auraSprite,
      baseX,
      baseY,
      baseZ,
      fromX: baseX,
      fromY: baseY,
      popAnim: 1,
      popDelay: 0,
      wiggleTime: 0,
      pulseTime: 0,
      glimmerTime: 0,
      currentTint: COLOR_BRIGHT.clone(),
      targetTint: COLOR_BRIGHT.clone(),
      debugEl,
    };

    this.updatePropVisualState(vp, true);
    return vp;
  }

  private createSnapshotMesh(
    sim: SimItem,
    sheetTex: THREE.Texture,
    baseZ: number
  ): THREE.Mesh {
    const [rx, ry, rw, rh] = sim.itemDef.region;
    const sw = sim.itemDef.sheetWidth;
    const sh = sim.itemDef.sheetHeight;
    const geo = this.makeSubRegionPlane(
      rw * sim.scale,
      rh * sim.scale,
      rx / sw,
      (rx + rw) / sw,
      1.0 - (ry + rh) / sh,
      1.0 - ry / sh
    );
    const mat = new THREE.MeshBasicMaterial({
      map: sheetTex,
      transparent: true,
      alphaTest: 0.14,
      depthWrite: false,
    });
    const m = new THREE.Mesh(geo, mat);
    m.position.set(sim.x, -sim.y, baseZ);
    m.rotation.z = -sim.rotation;
    m.renderOrder = Math.round(baseZ * 10);
    return m;
  }

  private makeSubRegionPlane(
    w: number,
    h: number,
    u0: number,
    u1: number,
    vBottom: number,
    vTop: number
  ): THREE.PlaneGeometry {
    const geo = new THREE.PlaneGeometry(w, h);
    const uv = geo.attributes.uv;
    uv.setXY(0, u0, vTop);
    uv.setXY(1, u1, vTop);
    uv.setXY(2, u0, vBottom);
    uv.setXY(3, u1, vBottom);
    uv.needsUpdate = true;
    return geo;
  }

  // ========================================================
  // COZY PROCEDURAL PARTICLE TEXTURES & BURSTS
  // ========================================================
  private createStarTexture(): THREE.CanvasTexture {
    const canvas = document.createElement("canvas");
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext("2d")!;
    ctx.clearRect(0, 0, 64, 64);
    ctx.fillStyle = "#FFF7C2";
    ctx.strokeStyle = "#E09634";
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const r = i % 2 === 0 ? 26 : 9;
      const a = (i * Math.PI) / 4;
      const px = 32 + Math.cos(a) * r;
      const py = 32 + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private createPuffTexture(): THREE.CanvasTexture {
    const canvas = document.createElement("canvas");
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext("2d")!;
    const grad = ctx.createRadialGradient(32, 32, 4, 32, 32, 28);
    grad.addColorStop(0, "rgba(255,250,240,0.95)");
    grad.addColorStop(0.6, "rgba(248,233,210,0.6)");
    grad.addColorStop(1, "rgba(248,233,210,0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private createLeafTexture(): THREE.CanvasTexture {
    const canvas = document.createElement("canvas");
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext("2d")!;
    ctx.clearRect(0, 0, 64, 64);
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = "#5c3a21";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(32, 6);
    ctx.quadraticCurveTo(56, 22, 46, 44);
    ctx.quadraticCurveTo(32, 56, 18, 44);
    ctx.quadraticCurveTo(8, 22, 32, 6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(32, 12);
    ctx.lineTo(32, 58);
    ctx.stroke();
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private createGlowTexture(): THREE.CanvasTexture {
    const canvas = document.createElement("canvas");
    canvas.width = 96;
    canvas.height = 96;
    const ctx = canvas.getContext("2d")!;
    const grad = ctx.createRadialGradient(48, 48, 8, 48, 48, 46);
    grad.addColorStop(0, "rgba(255, 240, 170, 0.95)");
    grad.addColorStop(0.5, "rgba(255, 210, 95, 0.45)");
    grad.addColorStop(1, "rgba(255, 210, 95, 0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 96, 96);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private spawnBurst(
    worldX: number,
    worldY: number,
    style: "star" | "puff" | "confetti" | "leaves" | "gold"
  ): void {
    const count =
      style === "leaves" ? 13 : style === "confetti" || style === "gold" ? 14 : style === "star" ? 9 : 7;
    const palette =
      style === "leaves"
        ? [0xe67e32, 0xd64a2e, 0xf0b23a, 0xc75c2a]
        : style === "confetti"
        ? [0xe57a6b, 0x4fa87b, 0xf2c14e, 0x85b4e8, 0xd98ce0]
        : style === "gold"
        ? [0xffe066, 0xffc83b, 0xfff5c0]
        : style === "star"
        ? [0xffe57f, 0xffa69e, 0x9be5b8]
        : [0xfff5e4, 0xebd7bc];

    for (let i = 0; i < count; i++) {
      const tex =
        style === "leaves"
          ? this.leafTex
          : style === "puff"
          ? this.puffTex
          : this.starTex;
      const mat = new THREE.SpriteMaterial({
        map: tex,
        color: palette[i % palette.length],
        transparent: true,
        opacity: 1,
        depthWrite: false,
      });
      const sp = new THREE.Sprite(mat);
      const angle = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.55;
      const speed =
        style === "leaves"
          ? 240 + Math.random() * 260
          : style === "puff"
          ? 90 + Math.random() * 110
          : 150 + Math.random() * 220;
      const startScale =
        style === "leaves"
          ? 52 + Math.random() * 34
          : style === "puff"
          ? 44 + Math.random() * 30
          : 34 + Math.random() * 26;
      sp.scale.set(startScale, startScale, 1);
      sp.position.set(worldX, worldY, 120 + Math.random() * 10);
      sp.renderOrder = 2000;
      this.burstGroup.add(sp);

      this.burstParticles.push({
        sprite: sp,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed + (style === "leaves" ? 90 : 40),
        gravity: style === "puff" ? -30 : style === "leaves" ? 180 : 280,
        spin: (Math.random() - 0.5) * (style === "leaves" ? 10 : 6),
        age: 0,
        life: style === "leaves" ? 0.85 : style === "puff" ? 0.45 : 0.62,
        startScale,
        endScale: style === "puff" ? startScale * 1.45 : startScale * 0.25,
      });
    }
  }

  private spawnAmbientAtmosphere(bp: SceneBlueprint): void {
    const isAutumnSquare = bp.twistType === "autumn_leaves";
    const count = isAutumnSquare ? 24 : 18;
    const hw = bp.dioramaWorldSize.x * 0.5;
    const hh = bp.dioramaWorldSize.y * 0.5;

    for (let i = 0; i < count; i++) {
      const useLeaf = isAutumnSquare && i % 3 === 0;
      const mat = new THREE.SpriteMaterial({
        map: useLeaf ? this.leafTex : this.glowTex,
        color: useLeaf
          ? [0xe88635, 0xd85538, 0xf2ba44][i % 3]
          : 0xfff3d1,
        transparent: true,
        opacity: useLeaf ? 0.42 : 0.34,
        depthWrite: false,
      });
      const sp = new THREE.Sprite(mat);
      const sz = useLeaf ? 34 + Math.random() * 20 : 24 + Math.random() * 22;
      sp.scale.set(sz, sz, 1);
      const x = (Math.random() * 2 - 1) * hw;
      const y = (Math.random() * 2 - 1) * hh;
      sp.position.set(x, y, 110);
      sp.renderOrder = 1900;
      this.ambientGroup.add(sp);

      this.ambientMotes.push({
        sprite: sp,
        x,
        y,
        vx: useLeaf ? 22 + Math.random() * 26 : 8 + Math.random() * 14,
        vy: useLeaf ? -(14 + Math.random() * 18) : 5 + Math.random() * 10,
        wobblePhase: Math.random() * Math.PI * 2,
        wobbleAmp: useLeaf ? 16 : 8,
        rotSpeed: useLeaf ? (Math.random() - 0.5) * 2.2 : 0,
        baseOpacity: useLeaf ? 0.42 : 0.32,
      });
    }
  }

  private buildDebugZones(bp: SceneBlueprint): void {
    const palette = [0x3fd973, 0x4ca6f2, 0xf29940, 0xd959bf];
    bp.zones.forEach((z, idx) => {
      if (z.polygon.length < 3) return;
      const shape = new THREE.Shape();
      z.polygon.forEach((p, i) => {
        if (i === 0) shape.moveTo(p.x, -p.y);
        else shape.lineTo(p.x, -p.y);
      });
      shape.closePath();

      const col = palette[idx % palette.length];
      const fillGeo = new THREE.ShapeGeometry(shape);
      const fillMat = new THREE.MeshBasicMaterial({
        color: col,
        transparent: true,
        opacity: 0.16,
        depthWrite: false,
      });
      const fillMesh = new THREE.Mesh(fillGeo, fillMat);
      fillMesh.position.z = 0.5;
      this.debugZonesGroup.add(fillMesh);

      const pts = z.polygon.map((p) => new THREE.Vector3(p.x, -p.y, 0.8));
      pts.push(pts[0].clone());
      const lineGeo = new THREE.BufferGeometry().setFromPoints(pts);
      const lineMat = new THREE.LineBasicMaterial({ color: col });
      this.debugZonesGroup.add(new THREE.Line(lineGeo, lineMat));
    });
  }

  private spawnVictorySparkles(bp: SceneBlueprint): void {
    for (let i = 0; i < 28; i++) {
      const mat = new THREE.SpriteMaterial({
        map: this.starTex,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const sp = new THREE.Sprite(mat);
      const bx = (Math.random() - 0.5) * bp.dioramaWorldSize.x * 0.85;
      const by = (Math.random() - 0.5) * bp.dioramaWorldSize.y * 0.65;
      const sz = 40 + Math.random() * 36;
      sp.scale.set(sz, sz, 1);
      sp.position.set(bx, by, 130);
      this.sparklesGroup.add(sp);
      this.sparkles.push({
        sprite: sp,
        baseX: bx,
        baseY: by,
        baseZ: 130,
        phase: Math.random() * Math.PI * 2,
        speed: 1.6 + Math.random() * 1.4,
      });
    }
  }

  // ========================================================
  // ZERO-VOID ORTHOGRAPHIC CAMERA
  // ========================================================
  private getMinZoom(): number {
    if (!this.blueprint) return 1.0;
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    const canvasAspect = w / h;
    const mapAspect = this.blueprint.dioramaWorldSize.x / Math.max(1, this.blueprint.dioramaWorldSize.y);
    return Math.max(1.0, canvasAspect / mapAspect);
  }

  private getMaxZoom(): number {
    return Math.max(3.2, this.getMinZoom() * 2.6);
  }

  private configureCameraForScene(bp: SceneBlueprint, smooth = false): void {
    this.baseViewHeight = bp.dioramaWorldSize.y;
    const startZoom = this.getMinZoom();
    const clamped = this.clampCameraState(0, 0, startZoom);
    this.targetPanX = clamped.panX;
    this.targetPanY = clamped.panY;
    this.targetZoom = clamped.zoom;

    if (!smooth) {
      this.panX = clamped.panX;
      this.panY = clamped.panY;
      this.zoom = clamped.zoom;
      this.updateCameraTransform();
    }
  }

  private getViewDimensionsFor(zoomVal: number): { viewW: number; viewH: number } {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    const aspect = w / h;
    const viewH = this.baseViewHeight / Math.max(0.1, zoomVal);
    const viewW = viewH * aspect;
    return { viewW, viewH };
  }

  private getViewDimensions(): { viewW: number; viewH: number } {
    return this.getViewDimensionsFor(this.zoom);
  }

  private clampCameraState(
    px: number,
    py: number,
    z: number
  ): { panX: number; panY: number; zoom: number } {
    if (!this.blueprint) return { panX: px, panY: py, zoom: z };
    const cz = THREE.MathUtils.clamp(z, this.getMinZoom(), this.getMaxZoom());
    const { viewW, viewH } = this.getViewDimensionsFor(cz);
    const maxPanX = Math.max(0, (this.blueprint.dioramaWorldSize.x - viewW) * 0.5);
    const maxPanY = Math.max(0, (this.blueprint.dioramaWorldSize.y - viewH) * 0.5);
    return {
      panX: THREE.MathUtils.clamp(px, -maxPanX, maxPanX),
      panY: THREE.MathUtils.clamp(py, -maxPanY, maxPanY),
      zoom: cz,
    };
  }

  private clientToWorld(
    clientX: number,
    clientY: number,
    px: number,
    py: number,
    z: number
  ): { x: number; y: number } {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndcX = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    const ndcY = -((clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
    const { viewW, viewH } = this.getViewDimensionsFor(z);
    return {
      x: px + ndcX * viewW * 0.5,
      y: py + ndcY * viewH * 0.5,
    };
  }

  private updateCameraTransform(): void {
    const { viewW, viewH } = this.getViewDimensions();
    this.camera.left = -viewW * 0.5;
    this.camera.right = viewW * 0.5;
    this.camera.top = viewH * 0.5;
    this.camera.bottom = -viewH * 0.5;
    this.camera.position.set(this.panX, this.panY, 500);
    this.camera.lookAt(this.panX, this.panY, 0);
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();

    if (this.blueprint && this.callbacks.onScrollChanged) {
      const worldW = this.blueprint.dioramaWorldSize.x;
      const visibleRatio = Math.min(1, viewW / Math.max(1, worldW));
      const maxOff = Math.max(1, (worldW - viewW) * 0.5);
      const normCenter = visibleRatio >= 0.99 ? 0.5 : (this.panX + maxOff) / (2 * maxOff);
      this.callbacks.onScrollChanged(THREE.MathUtils.clamp(normCenter, 0, 1), visibleRatio);
    }
    this.callbacks.onCameraMoved?.();
  }

  private updatePropVisualState(vp: VisualProp, instant: boolean): void {
    const blocked =
      vp.kind === "crate" || vp.kind === "leaf_pile" || vp.kind === "lockbox"
        ? false
        : vp.sim.occlusionRatio > this.occlusionThreshold;
    vp.targetTint.copy(blocked ? COLOR_BURIED : COLOR_BRIGHT);
    if (instant) {
      vp.currentTint.copy(vp.targetTint);
      vp.frontMat.color.copy(vp.currentTint);
    }
    if (vp.debugEl) {
      if (this.showDebug && vp.sim.active && vp.group.visible && vp.kind === "prop") {
        const pct = Math.round(vp.sim.occlusionRatio * 100);
        vp.debugEl.textContent = `${pct}%`;
        vp.debugEl.classList.toggle("blocked", blocked);
        vp.debugEl.style.display = "block";
      } else {
        vp.debugEl.style.display = "none";
      }
    }
  }

  // ========================================================
  // INTERACTION & SPECIAL OBSTACLE OPENING
  // ========================================================
  private removeVisualProp(vp: VisualProp): void {
    vp.sim.active = false;
    this.clutterGroup.remove(vp.group);
    if (vp.debugEl) {
      vp.debugEl.remove();
      vp.debugEl = undefined;
    }
    this.propsByUid.delete(vp.sim.uid);
  }

  private popContainerItems(containerVp: VisualProp): number {
    const hiddenUids = containerVp.hiddenUids ?? [];
    let revealed = 0;
    for (let i = 0; i < hiddenUids.length; i++) {
      const child = this.propsByUid.get(hiddenUids[i]);
      if (!child) continue;
      child.sim.active = true;
      child.group.visible = true;
      child.fromX = containerVp.baseX;
      child.fromY = containerVp.baseY;
      child.popAnim = 0;
      child.popDelay = i * 0.045;
      if (this.activeQuestCatIds.has(child.sim.categoryId)) {
        child.glimmerTime = 0.7;
      }
      revealed++;
    }
    this.removeVisualProp(containerVp);
    recomputeAllOcclusion(this.simItems);
    for (const vp of this.propsByUid.values()) {
      this.updatePropVisualState(vp, false);
    }
    return revealed;
  }

  private refreshOcclusionAfterRemoval(removed: SimItem): void {
    // Capture which items were blocked BEFORE removal so we can glimmer newly freed active-quest items!
    const wasBlocked = new Set<number>();
    for (const vp of this.propsByUid.values()) {
      if (vp.kind === "prop" && vp.sim.active && vp.sim.occlusionRatio > this.occlusionThreshold) {
        wasBlocked.add(vp.sim.uid);
      }
    }

    const updated = recomputeUnderRemoved(removed, this.simItems);
    for (const u of updated) {
      const uvp = this.propsByUid.get(u.uid);
      if (!uvp) continue;
      this.updatePropVisualState(uvp, false);
      if (
        uvp.kind === "prop" &&
        wasBlocked.has(u.uid) &&
        u.occlusionRatio <= this.occlusionThreshold &&
        this.activeQuestCatIds.has(u.categoryId)
      ) {
        uvp.glimmerTime = 0.65;
      }
    }
  }

  private tryPickAtClientPoint(clientX: number, clientY: number): void {
    if (!this.inputEnabled || this.victoryMode) return;
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ndcY = -((clientY - rect.top) / rect.height) * 2 + 1;

    const { viewW, viewH } = this.getViewDimensions();
    const boardX = this.panX + ndcX * viewW * 0.5;
    const boardY = -(this.panY + ndcY * viewH * 0.5);

    const hitSim = hitTestWorldPoint(boardX, boardY, this.descSimItems);
    if (!hitSim) return;

    const chosen = this.propsByUid.get(hitSim.uid);
    if (!chosen) return;

    // During an interactive FTUE guided step, only tapping the spotlighted target fires!
    if (this.ftueFilter) {
      if (chosen.kind !== this.ftueFilter.kind || chosen.sim.uid !== this.ftueFilter.uid) {
        chosen.wiggleTime = 0.2;
        return;
      }
    }

    const screenPt = this.projectWorldToClient(chosen.group.position);

    // 1. Chapter 2 Sealed Pastry Box / Cake Cloche
    if (chosen.kind === "crate") {
      this.spawnBurst(chosen.baseX, chosen.baseY, "confetti");
      const revealed = this.popContainerItems(chosen);
      const rem = this.getSpecialCounts().crates;
      this.callbacks.onCrateOpened?.(hitSim.uid, revealed, rem, screenPt.x, screenPt.y);
      return;
    }

    // 2. Chapter 3 Gust-Blown Autumn Leaf Pile (free tap-to-sweep!)
    if (chosen.kind === "leaf_pile") {
      this.spawnBurst(chosen.baseX, chosen.baseY, "leaves");
      this.removeVisualProp(chosen);
      this.refreshOcclusionAfterRemoval(hitSim);
      const rem = this.getSpecialCounts().leaves;
      this.callbacks.onLeafPileSwept?.(hitSim.uid, rem, screenPt.x, screenPt.y);
      return;
    }

    // 3. Chapter 3 Locked Brass Festival Chest
    if (chosen.kind === "lockbox") {
      if (this.keysHeld <= 0) {
        chosen.wiggleTime = 0.3;
        this.spawnBurst(chosen.baseX, chosen.baseY, "puff");
        this.callbacks.onLockedChestRattled?.(hitSim.uid, screenPt.x, screenPt.y);
        return;
      }
      this.spawnBurst(chosen.baseX, chosen.baseY, "gold");
      this.spawnBurst(chosen.baseX, chosen.baseY, "confetti");
      const revealed = this.popContainerItems(chosen);
      const rem = this.getSpecialCounts().chests;
      this.callbacks.onChestUnlocked?.(hitSim.uid, revealed, rem, screenPt.x, screenPt.y);
      return;
    }

    // 4. Chapter 3 Golden Festival Key (respects opaque occlusion!)
    if (chosen.kind === "key") {
      if (hitSim.occlusionRatio > this.occlusionThreshold) {
        chosen.wiggleTime = 0.26;
        for (const buid of hitSim.blockingUids) {
          const bvp = this.propsByUid.get(buid);
          if (bvp && bvp.sim.active) bvp.pulseTime = 0.36;
        }
        this.callbacks.onItemBlocked(hitSim);
        return;
      }
      this.spawnBurst(chosen.baseX, chosen.baseY, "gold");
      this.removeVisualProp(chosen);
      this.refreshOcclusionAfterRemoval(hitSim);
      this.callbacks.onKeyCollected?.(hitSim.uid, screenPt.x, screenPt.y);
      return;
    }

    // 5. Regular Hidden-Object Clutter Prop
    if (hitSim.occlusionRatio > this.occlusionThreshold) {
      chosen.wiggleTime = 0.28;
      for (const buid of hitSim.blockingUids) {
        const bvp = this.propsByUid.get(buid);
        if (bvp && bvp.sim.active) bvp.pulseTime = 0.36;
      }
      this.callbacks.onItemBlocked(hitSim);
      return;
    }

    const isQuestMatch = this.activeQuestCatIds.has(hitSim.categoryId);
    this.spawnBurst(chosen.baseX, chosen.baseY, isQuestMatch ? "star" : "puff");
    this.removeVisualProp(chosen);
    this.refreshOcclusionAfterRemoval(hitSim);

    this.callbacks.onItemPicked(hitSim, screenPt.x, screenPt.y);
  }

  private projectWorldToClient(worldPos: THREE.Vector3): { x: number; y: number } {
    const v = worldPos.clone().project(this.camera);
    const rect = this.renderer.domElement.getBoundingClientRect();
    return {
      x: rect.left + (v.x * 0.5 + 0.5) * rect.width,
      y: rect.top + (-v.y * 0.5 + 0.5) * rect.height,
    };
  }

  private bindInputEvents(): void {
    const el = this.renderer.domElement;

    el.addEventListener("contextmenu", (e) => e.preventDefault());

    el.addEventListener("pointerdown", (e) => {
      if (!this.inputEnabled) return;
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if capture is unsupported
      }
      this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (this.activePointers.size === 1) {
        this.gestureHadMultiTouch = false;
        this.primaryStart = { x: e.clientX, y: e.clientY };
        this.lastSinglePos = { x: e.clientX, y: e.clientY };
        this.primaryMoved = false;
      } else if (this.activePointers.size === 2) {
        this.gestureHadMultiTouch = true;
        this.primaryMoved = true;
        this.targetPanX = this.panX;
        this.targetPanY = this.panY;
        this.targetZoom = this.zoom;
        const pts = Array.from(this.activePointers.values());
        this.lastPinchDist = Math.max(10, Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y));
        this.lastPinchMid = {
          x: (pts[0].x + pts[1].x) * 0.5,
          y: (pts[0].y + pts[1].y) * 0.5,
        };
      }
    });

    el.addEventListener("pointermove", (e) => {
      if (!this.inputEnabled || !this.activePointers.has(e.pointerId)) return;
      this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (this.activePointers.size === 1) {
        const dx = e.clientX - this.lastSinglePos.x;
        const dy = e.clientY - this.lastSinglePos.y;
        this.lastSinglePos = { x: e.clientX, y: e.clientY };

        if (
          !this.primaryMoved &&
          Math.hypot(e.clientX - this.primaryStart.x, e.clientY - this.primaryStart.y) > 10
        ) {
          this.primaryMoved = true;
          this.targetPanX = this.panX;
          this.targetPanY = this.panY;
          this.targetZoom = this.zoom;
        }
        if (this.primaryMoved) {
          const { viewH } = this.getViewDimensionsFor(this.zoom);
          const worldPerPx = viewH / Math.max(100, this.container.clientHeight);
          const next = this.clampCameraState(
            this.panX - dx * worldPerPx,
            this.panY + dy * worldPerPx,
            this.zoom
          );
          this.panX = this.targetPanX = next.panX;
          this.panY = this.targetPanY = next.panY;
          this.zoom = this.targetZoom = next.zoom;
        }
      } else if (this.activePointers.size === 2) {
        this.gestureHadMultiTouch = true;
        this.primaryMoved = true;
        const pts = Array.from(this.activePointers.values());
        const newDist = Math.max(10, Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y));
        const newMid = {
          x: (pts[0].x + pts[1].x) * 0.5,
          y: (pts[0].y + pts[1].y) * 0.5,
        };

        const anchorWorld = this.clientToWorld(
          this.lastPinchMid.x,
          this.lastPinchMid.y,
          this.panX,
          this.panY,
          this.zoom
        );
        const rawRatio = newDist / Math.max(10, this.lastPinchDist);
        const safeRatio = THREE.MathUtils.clamp(rawRatio, 0.72, 1.38);
        const desiredZoom = THREE.MathUtils.clamp(
          this.zoom * safeRatio,
          this.getMinZoom(),
          this.getMaxZoom()
        );

        const rect = this.renderer.domElement.getBoundingClientRect();
        const newNdcX = ((newMid.x - rect.left) / Math.max(1, rect.width)) * 2 - 1;
        const newNdcY = -((newMid.y - rect.top) / Math.max(1, rect.height)) * 2 + 1;
        const { viewW: nextW, viewH: nextH } = this.getViewDimensionsFor(desiredZoom);

        const next = this.clampCameraState(
          anchorWorld.x - newNdcX * nextW * 0.5,
          anchorWorld.y - newNdcY * nextH * 0.5,
          desiredZoom
        );
        this.panX = this.targetPanX = next.panX;
        this.panY = this.targetPanY = next.panY;
        this.zoom = this.targetZoom = next.zoom;

        this.lastPinchDist = newDist;
        this.lastPinchMid = newMid;
      }
    });

    const handleUp = (e: PointerEvent) => {
      if (!this.activePointers.has(e.pointerId)) return;
      const wasTap =
        e.type === "pointerup" &&
        this.activePointers.size === 1 &&
        !this.primaryMoved &&
        !this.gestureHadMultiTouch &&
        e.button === 0;
      this.activePointers.delete(e.pointerId);

      if (this.activePointers.size === 1) {
        const rem = Array.from(this.activePointers.values())[0];
        this.lastSinglePos = { x: rem.x, y: rem.y };
        this.primaryStart = { x: rem.x, y: rem.y };
        this.primaryMoved = true;
      } else if (this.activePointers.size === 2) {
        const pts = Array.from(this.activePointers.values());
        this.lastPinchDist = Math.max(10, Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y));
        this.lastPinchMid = {
          x: (pts[0].x + pts[1].x) * 0.5,
          y: (pts[0].y + pts[1].y) * 0.5,
        };
      } else if (this.activePointers.size === 0) {
        this.gestureHadMultiTouch = false;
        this.primaryMoved = false;
      }

      if (wasTap) {
        this.tryPickAtClientPoint(e.clientX, e.clientY);
      }
    };

    el.addEventListener("pointerup", handleUp);
    el.addEventListener("pointercancel", handleUp);

    el.addEventListener(
      "wheel",
      (e) => {
        if (!this.inputEnabled) return;
        e.preventDefault();
        if (Math.abs(e.deltaX) > Math.abs(e.deltaY) * 1.2) {
          const { viewH } = this.getViewDimensionsFor(this.targetZoom);
          const worldPerPx = viewH / Math.max(100, this.container.clientHeight);
          const next = this.clampCameraState(
            this.targetPanX + e.deltaX * worldPerPx,
            this.targetPanY,
            this.targetZoom
          );
          this.targetPanX = next.panX;
          this.targetPanY = next.panY;
        } else {
          const factor = e.deltaY < 0 ? 1.14 : 1 / 1.14;
          const anchor = this.clientToWorld(
            e.clientX,
            e.clientY,
            this.targetPanX,
            this.targetPanY,
            this.targetZoom
          );
          const desiredZ = THREE.MathUtils.clamp(
            this.targetZoom * factor,
            this.getMinZoom(),
            this.getMaxZoom()
          );
          const rect = this.renderer.domElement.getBoundingClientRect();
          const ndcX = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
          const ndcY = -((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
          const { viewW: nextW, viewH: nextH } = this.getViewDimensionsFor(desiredZ);
          const next = this.clampCameraState(
            anchor.x - ndcX * nextW * 0.5,
            anchor.y - ndcY * nextH * 0.5,
            desiredZ
          );
          this.targetPanX = next.panX;
          this.targetPanY = next.panY;
          this.targetZoom = next.zoom;
        }
      },
      { passive: false }
    );
  }

  private animate = (nowMs: number): void => {
    this.rafId = requestAnimationFrame(this.animate);
    const dt = Math.min(0.05, Math.max(0.001, (nowMs - this.lastFrameMs) / 1000));
    this.lastFrameMs = nowMs;
    this.clockSec += dt;

    const damp = 1 - Math.exp(-12 * dt);
    const nextPanX = THREE.MathUtils.lerp(this.panX, this.targetPanX, damp);
    const nextPanY = THREE.MathUtils.lerp(this.panY, this.targetPanY, damp);
    const nextZoom = THREE.MathUtils.lerp(this.zoom, this.targetZoom, damp);
    const clampedLive = this.clampCameraState(nextPanX, nextPanY, nextZoom);
    this.panX = clampedLive.panX;
    this.panY = clampedLive.panY;
    this.zoom = clampedLive.zoom;

    if (this.victoryMode && this.blueprint) {
      const { viewW } = this.getViewDimensions();
      const sweep = Math.max(0, (this.blueprint.dioramaWorldSize.x - viewW) * 0.45);
      this.targetPanX = Math.sin(this.clockSec * 0.45) * sweep;
    }

    this.updateCameraTransform();

    const rect = this.renderer.domElement.getBoundingClientRect();
    const tmpV = new THREE.Vector3();

    // Update props, cozy spring-ins, squash-stretch wiggles, uncover shimmers & special breathing!
    for (const vp of this.propsByUid.values()) {
      if (!vp.group.visible) continue;

      let px = vp.baseX;
      let py = vp.baseY;
      let sxMul = 1;
      let syMul = 1;

      // 1. Playful elastic spring-in / crate pop-out arc!
      if (vp.popAnim < 1) {
        if (vp.popDelay > 0) {
          vp.popDelay = Math.max(0, vp.popDelay - dt);
          vp.group.scale.set(0.001, 0.001, 1);
          continue;
        }
        vp.popAnim = Math.min(1, vp.popAnim + dt * 3.1);
        const t = vp.popAnim;
        // Back-out elastic overshoot
        const c1 = 1.70158;
        const c3 = c1 + 1;
        const ease = 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
        px = THREE.MathUtils.lerp(vp.fromX, vp.baseX, Math.min(1, t * 1.12));
        py = THREE.MathUtils.lerp(vp.fromY, vp.baseY, Math.min(1, t * 1.12)) + Math.sin(t * Math.PI) * 52;
        sxMul *= Math.max(0.05, ease);
        syMul *= Math.max(0.05, ease);
      }

      // 2. Cute jelly squash-and-stretch wiggle on blocked taps / rattled lockbox!
      if (vp.wiggleTime > 0) {
        vp.wiggleTime = Math.max(0, vp.wiggleTime - dt);
        const progress = vp.wiggleTime / 0.28;
        px += Math.sin(progress * Math.PI * 5) * 11 * progress;
        const squash = Math.sin(progress * Math.PI * 4) * 0.1 * progress;
        sxMul *= 1 + squash;
        syMul *= 1 - squash;
      }

      // 3. Gentle cozy breathing on unopened Crates, glowing Keys, & ready-to-unlock Chests
      if (vp.kind === "crate") {
        const b = Math.sin(this.clockSec * 2.8 + vp.sim.uid) * 0.025;
        sxMul *= 1 + b;
        syMul *= 1 - b * 0.6;
      } else if (vp.kind === "lockbox") {
        const ready = this.keysHeld > 0;
        const amp = ready ? 0.05 : 0.018;
        const speed = ready ? 5.2 : 2.2;
        const b = Math.sin(this.clockSec * speed + vp.sim.uid) * amp;
        sxMul *= 1 + b;
        syMul *= 1 - b * 0.5;
        if (vp.auraSprite) {
          vp.auraSprite.material.opacity = ready ? 0.65 + 0.3 * Math.sin(this.clockSec * 6) : 0.25;
        }
      } else if (vp.kind === "key" && vp.auraSprite) {
        const exposed = vp.sim.occlusionRatio <= this.occlusionThreshold;
        vp.auraSprite.material.opacity = exposed ? 0.58 + 0.36 * Math.sin(this.clockSec * 4.5 + vp.sim.uid) : 0.18;
        const bob = exposed ? Math.sin(this.clockSec * 3.5 + vp.sim.uid) * 5 : 0;
        py += bob;
      }

      // 4. Blocker highlight pulse & newly-uncovered active-quest glimmer hop!
      if (vp.pulseTime > 0) {
        vp.pulseTime = Math.max(0, vp.pulseTime - dt);
        const p = Math.sin((vp.pulseTime / 0.36) * Math.PI);
        sxMul *= 1 + p * 0.12;
        syMul *= 1 + p * 0.12;
        vp.frontMat.color.copy(vp.targetTint).lerp(COLOR_PULSE, p * 0.88);
      } else if (vp.glimmerTime > 0) {
        vp.glimmerTime = Math.max(0, vp.glimmerTime - dt);
        const g = Math.sin((vp.glimmerTime / 0.65) * Math.PI);
        py += g * 16;
        sxMul *= 1 + g * 0.09;
        syMul *= 1 + g * 0.09;
        vp.frontMat.color.copy(vp.targetTint).lerp(COLOR_GLIMMER, g * 0.72);
      } else {
        vp.currentTint.lerp(vp.targetTint, Math.min(1, dt * 10));
        vp.frontMat.color.copy(vp.currentTint);
      }

      vp.group.position.set(px, py, vp.baseZ);
      vp.group.scale.set(sxMul, syMul, 1);

      if (this.showDebug && vp.debugEl && vp.sim.active && vp.kind === "prop") {
        tmpV.set(vp.baseX, vp.baseY, vp.baseZ).project(this.camera);
        const sx = (tmpV.x * 0.5 + 0.5) * rect.width;
        const sy = (-tmpV.y * 0.5 + 0.5) * rect.height;
        vp.debugEl.style.transform = `translate(${sx}px, ${sy}px) translate(-50%, -50%)`;
      }
    }

    // Update cozy drifting ambient motes / autumn leaves
    if (this.blueprint) {
      const hw = this.blueprint.dioramaWorldSize.x * 0.54;
      const hh = this.blueprint.dioramaWorldSize.y * 0.54;
      for (const m of this.ambientMotes) {
        m.x += m.vx * dt;
        m.y += m.vy * dt;
        if (m.x > hw) m.x = -hw;
        if (m.x < -hw) m.x = hw;
        if (m.y > hh) m.y = -hh;
        if (m.y < -hh) m.y = hh;
        const wob = Math.sin(this.clockSec * 1.4 + m.wobblePhase) * m.wobbleAmp;
        m.sprite.position.set(m.x, m.y + wob, 110);
        if (m.rotSpeed !== 0) {
          m.sprite.material.rotation += m.rotSpeed * dt;
        }
        m.sprite.material.opacity =
          m.baseOpacity * (0.7 + 0.3 * Math.sin(this.clockSec * 1.8 + m.wobblePhase));
      }
    }

    // Update active burst particles (stars, puffs, confetti, swirling autumn leaves)
    for (let i = this.burstParticles.length - 1; i >= 0; i--) {
      const p = this.burstParticles[i];
      p.age += dt;
      if (p.age >= p.life) {
        this.burstGroup.remove(p.sprite);
        p.sprite.material.dispose();
        this.burstParticles.splice(i, 1);
        continue;
      }
      const t = p.age / p.life;
      p.vy -= p.gravity * dt;
      p.sprite.position.x += p.vx * dt;
      p.sprite.position.y += p.vy * dt;
      p.sprite.material.rotation += p.spin * dt;
      const sc = THREE.MathUtils.lerp(p.startScale, p.endScale, t);
      p.sprite.scale.set(sc, sc, 1);
      p.sprite.material.opacity = Math.max(0, 1 - t * t);
    }

    for (const sp of this.sparkles) {
      const wave = 0.5 + 0.5 * Math.sin(this.clockSec * sp.speed + sp.phase);
      sp.sprite.material.opacity = wave * 0.95;
      sp.sprite.position.y = sp.baseY + Math.sin(this.clockSec * 1.3 + sp.phase) * 16;
    }

    this.renderer.render(this.scene, this.camera);
  };

  private handleResize(): void {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.renderer.setSize(w, h);
    if (this.blueprint) {
      const cTarget = this.clampCameraState(this.targetPanX, this.targetPanY, this.targetZoom);
      this.targetPanX = cTarget.panX;
      this.targetPanY = cTarget.panY;
      this.targetZoom = cTarget.zoom;
      const cLive = this.clampCameraState(this.panX, this.panY, this.zoom);
      this.panX = cLive.panX;
      this.panY = cLive.panY;
      this.zoom = cLive.zoom;
      this.updateCameraTransform();
    }
  }

  private loadTexture(url: string): Promise<THREE.Texture> {
    const cached = this.textureCache.get(url);
    if (cached) return cached;
    const promise = new Promise<THREE.Texture>((resolve, reject) => {
      this.textureLoader.load(
        url,
        (tex) => {
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.minFilter = THREE.LinearMipmapLinearFilter;
          tex.magFilter = THREE.LinearFilter;
          tex.anisotropy = Math.min(4, this.renderer.capabilities.getMaxAnisotropy());
          resolve(tex);
        },
        undefined,
        reject
      );
    });
    this.textureCache.set(url, promise);
    return promise;
  }

  private clearSceneGroups(): void {
    for (const vp of this.propsByUid.values()) {
      vp.debugEl?.remove();
    }
    this.propsByUid.clear();
    this.simItems = [];
    this.descSimItems = [];
    this.sparkles = [];
    this.ambientMotes = [];
    this.burstParticles = [];
    this.debugOverlayLayer.innerHTML = "";

    const clearGroup = (g: THREE.Group) => {
      while (g.children.length > 0) {
        const obj = g.children[0];
        g.remove(obj);
        obj.traverse((child) => {
          if (child instanceof THREE.Mesh) {
            child.geometry.dispose();
            if (Array.isArray(child.material)) child.material.forEach((m) => m.dispose());
            else child.material.dispose();
          } else if (child instanceof THREE.Sprite) {
            child.material.dispose();
          } else if (child instanceof THREE.Line) {
            child.geometry.dispose();
            (child.material as THREE.Material).dispose();
          }
        });
      }
    };

    clearGroup(this.boardGroup);
    clearGroup(this.clutterGroup);
    clearGroup(this.beforeSnapshotGroup);
    clearGroup(this.debugZonesGroup);
    clearGroup(this.ambientGroup);
    clearGroup(this.burstGroup);
    clearGroup(this.sparklesGroup);
  }
}
