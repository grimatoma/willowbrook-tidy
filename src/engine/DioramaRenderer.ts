import * as THREE from "three";
import type { CategoryDef, GeneratedLevel, SceneBlueprint, SimItem } from "../data/types";
import {
  createSimItem,
  hitTestWorldPoint,
  recomputeAllOcclusion,
  recomputeUnderRemoved,
} from "./OcclusionEngine";

interface VisualProp {
  sim: SimItem;
  group: THREE.Group;
  frontMesh: THREE.Mesh;
  frontMat: THREE.MeshBasicMaterial;
  baseX: number;
  baseY: number;
  baseZ: number;
  wiggleTime: number;
  pulseTime: number;
  currentTint: THREE.Color;
  targetTint: THREE.Color;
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

export interface DioramaCallbacks {
  onItemPicked: (sim: SimItem, screenX: number, screenY: number) => void;
  onItemBlocked: (sim: SimItem) => void;
  onScrollChanged?: (normCenter: number, visibleRatio: number) => void;
}

const COLOR_BRIGHT = new THREE.Color(0xffffff);
const COLOR_BURIED = new THREE.Color(0xb8b2c4);
const COLOR_PULSE = new THREE.Color(0xffe0a3);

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

  private propsByUid = new Map<number, VisualProp>();
  private simItems: SimItem[] = [];
  private descSimItems: SimItem[] = [];
  private sparkles: SparkleParticle[] = [];

  private blueprint: SceneBlueprint | null = null;
  private occlusionThreshold = 0.3;
  private showDebug = false;
  private inputEnabled = true;
  private victoryMode = false;

  // Zero-parallax orthographic pan & zoom camera state
  private panX = 0;
  private panY = 0;
  private targetPanX = 0;
  private targetPanY = 0;
  private zoom = 1.0;
  private targetZoom = 1.0;
  private baseViewHeight = 1400;

  // Pointer & touch interaction state
  private activePointers = new Map<number, { x: number; y: number }>();
  private primaryStart = { x: 0, y: 0 };
  private primaryMoved = false;
  private pinchStartDist = 0;
  private pinchStartZoom = 1;
  private lastPointerPos = { x: 0, y: 0 };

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

    this.scene.add(this.boardGroup);
    this.scene.add(this.beforeSnapshotGroup);
    this.scene.add(this.clutterGroup);
    this.scene.add(this.debugZonesGroup);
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

  setOcclusionThreshold(val: number): void {
    this.occlusionThreshold = Math.min(1, Math.max(0, val));
    for (const vp of this.propsByUid.values()) {
      this.updatePropVisualState(vp, false);
    }
  }

  zoomBy(factor: number): void {
    this.targetZoom = THREE.MathUtils.clamp(this.targetZoom * factor, this.getMinZoom(), 2.6);
    this.clampPan();
  }

  resetCameraView(): void {
    if (!this.blueprint) return;
    this.configureCameraForScene(this.blueprint, true);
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

  async loadLevel(
    bp: SceneBlueprint,
    level: GeneratedLevel,
    categories: Map<string, CategoryDef>,
    occlusionThreshold: number,
    showDebug: boolean
  ): Promise<void> {
    this.blueprint = bp;
    this.occlusionThreshold = occlusionThreshold;
    this.showDebug = showDebug;
    this.victoryMode = false;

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
    await Promise.all(loadPromises);

    // 1. Wide full-bleed landscape scene background plane at z = 0
    const dioTex = await this.loadTexture(bp.dioramaUrl);
    const dioGeo = new THREE.PlaneGeometry(bp.dioramaWorldSize.x, bp.dioramaWorldSize.y);
    const dioMat = new THREE.MeshBasicMaterial({ map: dioTex, transparent: false });
    const dioMesh = new THREE.Mesh(dioGeo, dioMat);
    dioMesh.position.set(0, 0, 0);
    this.boardGroup.add(dioMesh);

    // 2. Clone SimItems & compute exact opaque-pixel occlusion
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
    recomputeAllOcclusion(this.simItems);

    const asc = [...this.simItems].sort((a, b) => a.stackZ - b.stackZ);
    for (let rank = 0; rank < asc.length; rank++) {
      const sim = asc[rank];
      const cat = categories.get(sim.categoryId);
      if (!cat) continue;
      const sheetTex = await this.loadTexture(cat.sheetUrl);

      const vp = this.createVisualProp(sim, sheetTex, rank);
      this.clutterGroup.add(vp.group);
      this.propsByUid.set(sim.uid, vp);

      const snapMesh = this.createSnapshotMesh(sim, sheetTex, vp.baseZ);
      this.beforeSnapshotGroup.add(snapMesh);
    }

    this.descSimItems = [...this.simItems].sort((a, b) => b.stackZ - a.stackZ);

    this.buildDebugZones(bp);
    this.configureCameraForScene(bp, false);
  }

  enterVictoryShowcase(): void {
    if (!this.blueprint) return;
    this.victoryMode = true;
    this.targetPanX = 0;
    this.targetPanY = 0;
    this.targetZoom = Math.max(this.getMinZoom(), 0.72);
    this.spawnVictorySparkles(this.blueprint);
  }

  private createVisualProp(
    sim: SimItem,
    sheetTex: THREE.Texture,
    stackRank: number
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
    // Flat strict layer Z ordering — ZERO parallax drift under OrthographicCamera!
    const baseZ = 2.0 + stackRank * 0.25;
    group.position.set(baseX, baseY, baseZ);
    group.rotation.z = -sim.rotation;

    // 1. Soft grounded drop shadow
    const shadowMat = new THREE.MeshBasicMaterial({
      map: sheetTex,
      color: new THREE.Color(0x2c170b),
      transparent: true,
      opacity: 0.25,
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
      group,
      frontMesh,
      frontMat,
      baseX,
      baseY,
      baseZ,
      wiggleTime: 0,
      pulseTime: 0,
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
    const canvas = document.createElement("canvas");
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext("2d")!;
    ctx.clearRect(0, 0, 64, 64);
    ctx.fillStyle = "#FFF5B8";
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

    const starTex = new THREE.CanvasTexture(canvas);
    starTex.colorSpace = THREE.SRGBColorSpace;

    for (let i = 0; i < 28; i++) {
      const mat = new THREE.SpriteMaterial({
        map: starTex,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const sp = new THREE.Sprite(mat);
      const bx = (Math.random() - 0.5) * bp.dioramaWorldSize.x * 0.85;
      const by = (Math.random() - 0.5) * bp.dioramaWorldSize.y * 0.65;
      const sz = 40 + Math.random() * 36;
      sp.scale.set(sz, sz, 1);
      sp.position.set(bx, by, 80);
      this.sparklesGroup.add(sp);
      this.sparkles.push({
        sprite: sp,
        baseX: bx,
        baseY: by,
        baseZ: 80,
        phase: Math.random() * Math.PI * 2,
        speed: 1.6 + Math.random() * 1.4,
      });
    }
  }

  private getMinZoom(): number {
    if (!this.blueprint) return 0.5;
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    const aspect = w / h;
    // Allow zooming out enough to inspect the full width (or height) of the wide panorama
    const fullWidthViewH = this.blueprint.dioramaWorldSize.x / Math.max(0.3, aspect);
    const fitAllZoom = this.baseViewHeight / Math.max(this.baseViewHeight, fullWidthViewH);
    return Math.max(0.38, Math.min(0.85, fitAllZoom * 0.94));
  }

  private configureCameraForScene(bp: SceneBlueprint, smooth = false): void {
    // Frame the full height of the wide landscape playfield cleanly in the clear center
    // between Top Mission HUD (~18%) and Bottom Bank HUD (~17%), maximizing playable area
    // and naturally creating rich horizontal scrolling across the wide street!
    this.baseViewHeight = bp.dioramaWorldSize.y / 0.68;

    // Start centered horizontally (or slightly left-of-center) and centered vertically
    this.targetPanX = 0;
    this.targetPanY = bp.dioramaWorldSize.y * 0.02;
    this.targetZoom = 1.05;
    this.clampPan();

    if (!smooth) {
      this.panX = this.targetPanX;
      this.panY = this.targetPanY;
      this.zoom = this.targetZoom;
      this.updateCameraTransform();
    }
  }

  private getViewDimensions(): { viewW: number; viewH: number } {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    const aspect = w / h;
    const viewH = this.baseViewHeight / Math.max(0.25, this.zoom);
    const viewW = viewH * aspect;
    return { viewW, viewH };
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
  }

  private clampPan(): void {
    if (!this.blueprint) return;
    const { viewW, viewH } = this.getViewDimensions();
    const worldW = this.blueprint.dioramaWorldSize.x;
    const worldH = this.blueprint.dioramaWorldSize.y;

    // Clamp horizontally tightly to the wide landscape edges (smooth horizontal scroll!)
    const maxPanX = Math.max(0, (worldW - viewW) * 0.5 + 40);
    this.targetPanX = THREE.MathUtils.clamp(this.targetPanX, -maxPanX, maxPanX);

    // Allow enough vertical travel so top counters and bottom foreground edges can always
    // be pulled cleanly out from behind the Top HUD & Bottom Bank!
    const hudMarginWorld = viewH * 0.24;
    const maxPanY = Math.max(hudMarginWorld, (worldH - viewH) * 0.5 + hudMarginWorld);
    this.targetPanY = THREE.MathUtils.clamp(this.targetPanY, -maxPanY, maxPanY);
  }

  private updatePropVisualState(vp: VisualProp, instant: boolean): void {
    const blocked = vp.sim.occlusionRatio > this.occlusionThreshold;
    vp.targetTint.copy(blocked ? COLOR_BURIED : COLOR_BRIGHT);
    if (instant) {
      vp.currentTint.copy(vp.targetTint);
      vp.frontMat.color.copy(vp.currentTint);
    }
    if (vp.debugEl) {
      if (this.showDebug && vp.sim.active) {
        const pct = Math.round(vp.sim.occlusionRatio * 100);
        vp.debugEl.textContent = `${pct}%`;
        vp.debugEl.classList.toggle("blocked", blocked);
        vp.debugEl.style.display = "block";
      } else {
        vp.debugEl.style.display = "none";
      }
    }
  }

  private tryPickAtClientPoint(clientX: number, clientY: number): void {
    if (!this.inputEnabled || this.victoryMode) return;
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ndcY = -((clientY - rect.top) / rect.height) * 2 + 1;

    // Exact orthographic conversion -> 2D board coords (100% identical to OcclusionEngine!)
    const { viewW, viewH } = this.getViewDimensions();
    const boardX = this.panX + ndcX * viewW * 0.5;
    const boardY = -(this.panY + ndcY * viewH * 0.5);

    const hitSim = hitTestWorldPoint(boardX, boardY, this.descSimItems);
    if (!hitSim) return;

    const chosen = this.propsByUid.get(hitSim.uid);
    if (!chosen) return;

    if (hitSim.occlusionRatio > this.occlusionThreshold) {
      chosen.wiggleTime = 0.24;
      for (const buid of hitSim.blockingUids) {
        const bvp = this.propsByUid.get(buid);
        if (bvp && bvp.sim.active) {
          bvp.pulseTime = 0.34;
        }
      }
      this.callbacks.onItemBlocked(hitSim);
      return;
    }

    const screenPt = this.projectWorldToClient(chosen.group.position);
    hitSim.active = false;
    this.clutterGroup.remove(chosen.group);
    if (chosen.debugEl) {
      chosen.debugEl.remove();
      chosen.debugEl = undefined;
    }
    this.propsByUid.delete(hitSim.uid);

    const updated = recomputeUnderRemoved(hitSim, this.simItems);
    for (const u of updated) {
      const uvp = this.propsByUid.get(u.uid);
      if (uvp) this.updatePropVisualState(uvp, false);
    }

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
      el.setPointerCapture(e.pointerId);
      this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (this.activePointers.size === 1) {
        this.primaryStart = { x: e.clientX, y: e.clientY };
        this.lastPointerPos = { x: e.clientX, y: e.clientY };
        this.primaryMoved = false;
      } else if (this.activePointers.size === 2) {
        this.primaryMoved = true;
        const pts = Array.from(this.activePointers.values());
        this.pinchStartDist = Math.max(10, Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y));
        this.pinchStartZoom = this.targetZoom;
      }
    });

    el.addEventListener("pointermove", (e) => {
      if (!this.inputEnabled || !this.activePointers.has(e.pointerId)) return;
      this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (this.activePointers.size === 1) {
        const dx = e.clientX - this.lastPointerPos.x;
        const dy = e.clientY - this.lastPointerPos.y;
        this.lastPointerPos = { x: e.clientX, y: e.clientY };

        if (Math.hypot(e.clientX - this.primaryStart.x, e.clientY - this.primaryStart.y) > 12) {
          this.primaryMoved = true;
        }
        if (this.primaryMoved) {
          // Exact 1:1 finger-to-world orthographic drag!
          const { viewH } = this.getViewDimensions();
          const worldPerPx = viewH / Math.max(100, this.container.clientHeight);
          this.targetPanX -= dx * worldPerPx;
          this.targetPanY += dy * worldPerPx;
          this.clampPan();
        }
      } else if (this.activePointers.size === 2) {
        this.primaryMoved = true;
        const pts = Array.from(this.activePointers.values());
        const dist = Math.max(10, Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y));
        this.targetZoom = THREE.MathUtils.clamp(
          this.pinchStartZoom * (dist / this.pinchStartDist),
          this.getMinZoom(),
          2.6
        );
        this.clampPan();
      }
    });

    const handleUp = (e: PointerEvent) => {
      if (!this.activePointers.has(e.pointerId)) return;
      const wasTap = this.activePointers.size === 1 && !this.primaryMoved && e.button === 0;
      this.activePointers.delete(e.pointerId);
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
        // Trackpad horizontal scroll (deltaX) pans horizontally; vertical wheel zooms!
        if (Math.abs(e.deltaX) > Math.abs(e.deltaY) * 1.2) {
          const { viewH } = this.getViewDimensions();
          const worldPerPx = viewH / Math.max(100, this.container.clientHeight);
          this.targetPanX += e.deltaX * worldPerPx;
          this.clampPan();
        } else {
          const factor = e.deltaY < 0 ? 1.14 : 1 / 1.14;
          this.targetZoom = THREE.MathUtils.clamp(this.targetZoom * factor, this.getMinZoom(), 2.6);
          this.clampPan();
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

    const damp = 1 - Math.exp(-14 * dt);
    this.panX = THREE.MathUtils.lerp(this.panX, this.targetPanX, damp);
    this.panY = THREE.MathUtils.lerp(this.panY, this.targetPanY, damp);
    this.zoom = THREE.MathUtils.lerp(this.zoom, this.targetZoom, damp);

    if (this.victoryMode && this.blueprint) {
      // Gentle panoramic sweep across the sparkling clean street on victory!
      const { viewW } = this.getViewDimensions();
      const sweep = Math.max(0, (this.blueprint.dioramaWorldSize.x - viewW) * 0.35);
      this.targetPanX = Math.sin(this.clockSec * 0.45) * sweep;
    }

    this.updateCameraTransform();

    const rect = this.renderer.domElement.getBoundingClientRect();
    const tmpV = new THREE.Vector3();

    for (const vp of this.propsByUid.values()) {
      let offX = 0;
      let scMul = 1;

      if (vp.wiggleTime > 0) {
        vp.wiggleTime = Math.max(0, vp.wiggleTime - dt);
        const progress = vp.wiggleTime / 0.24;
        offX = Math.sin(progress * Math.PI * 5) * 10 * progress;
      }

      if (vp.pulseTime > 0) {
        vp.pulseTime = Math.max(0, vp.pulseTime - dt);
        const p = Math.sin((vp.pulseTime / 0.34) * Math.PI);
        scMul = 1 + p * 0.11;
        vp.frontMat.color.copy(vp.targetTint).lerp(COLOR_PULSE, p * 0.88);
      } else {
        vp.currentTint.lerp(vp.targetTint, Math.min(1, dt * 10));
        vp.frontMat.color.copy(vp.currentTint);
      }

      vp.group.position.set(vp.baseX + offX, vp.baseY, vp.baseZ);
      vp.group.scale.setScalar(scMul);

      if (this.showDebug && vp.debugEl && vp.sim.active) {
        tmpV.set(vp.baseX, vp.baseY, vp.baseZ).project(this.camera);
        const sx = (tmpV.x * 0.5 + 0.5) * rect.width;
        const sy = (-tmpV.y * 0.5 + 0.5) * rect.height;
        vp.debugEl.style.transform = `translate(${sx}px, ${sy}px) translate(-50%, -50%)`;
      }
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
      this.clampPan();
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
    clearGroup(this.sparklesGroup);
  }
}
