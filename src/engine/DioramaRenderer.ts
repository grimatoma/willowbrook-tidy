import * as THREE from "three";
import type { CategoryDef, GeneratedLevel, SceneBlueprint, SimItem } from "../data/types";
import { isLocalPointOpaque } from "./AlphaMask";
import {
  createSimItem,
  recomputeAllOcclusion,
  recomputeUnderRemoved,
} from "./OcclusionEngine";

interface VisualProp {
  sim: SimItem;
  group: THREE.Group;
  frontMesh: THREE.Mesh;
  frontMat: THREE.MeshBasicMaterial;
  rimMesh: THREE.Mesh;
  shadowMesh: THREE.Mesh;
  baseX: number;
  baseY: number;
  baseZ: number;
  uvBounds: [number, number, number, number]; // [u0, u1, vBottom, vTop]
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
}

const COLOR_BRIGHT = new THREE.Color(0xffffff);
const COLOR_BURIED = new THREE.Color(0xbab4c6);
const COLOR_PULSE = new THREE.Color(0xffe0a3);

export class DioramaRenderer {
  private container: HTMLElement;
  private debugOverlayLayer: HTMLElement;
  private callbacks: DioramaCallbacks;

  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private raycaster = new THREE.Raycaster();
  private textureLoader = new THREE.TextureLoader();
  private textureCache = new Map<string, Promise<THREE.Texture>>();

  private boardGroup = new THREE.Group();
  private clutterGroup = new THREE.Group();
  private beforeSnapshotGroup = new THREE.Group();
  private debugZonesGroup = new THREE.Group();
  private sparklesGroup = new THREE.Group();

  private propsByUid = new Map<number, VisualProp>();
  private simItems: SimItem[] = [];
  private descProps: VisualProp[] = [];
  private sparkles: SparkleParticle[] = [];

  private blueprint: SceneBlueprint | null = null;
  private occlusionThreshold = 0.3;
  private showDebug = false;
  private inputEnabled = true;
  private victoryMode = false;

  // Camera rig state (smoothly damped 3D pan + zoom + tilt + yaw)
  private panX = 0;
  private panY = 0;
  private targetPanX = 0;
  private targetPanY = 0;
  private zoom = 1.0;
  private targetZoom = 1.0;
  private baseCamDistance = 2100;
  private tiltAngleDeg = 22;
  private targetTiltDeg = 22;
  private orbitYawDeg = 0;
  private targetOrbitYawDeg = 0;

  // Pointer & touch interaction state
  private activePointers = new Map<number, { x: number; y: number }>();
  private primaryStart = { x: 0, y: 0 };
  private primaryMoved = false;
  private isOrbitDrag = false;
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
    this.camera = new THREE.PerspectiveCamera(34, w / h, 20, 12000);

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

  setTiltAngle(deg: number): void {
    this.targetTiltDeg = Math.min(42, Math.max(0, deg));
  }

  setOrbitYaw(deg: number): void {
    this.targetOrbitYawDeg = Math.min(28, Math.max(-28, deg));
  }

  zoomBy(factor: number): void {
    this.targetZoom = THREE.MathUtils.clamp(this.targetZoom * factor, 0.45, 3.2);
    this.clampPan();
  }

  resetCameraView(): void {
    if (!this.blueprint) return;
    this.configureCameraForDiorama(this.blueprint, true);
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
    tiltAngleDeg: number,
    showDebug: boolean
  ): Promise<void> {
    this.blueprint = bp;
    this.occlusionThreshold = occlusionThreshold;
    this.showDebug = showDebug;
    this.victoryMode = false;
    this.targetTiltDeg = tiltAngleDeg;
    this.tiltAngleDeg = tiltAngleDeg;
    this.targetOrbitYawDeg = 0;
    this.orbitYawDeg = 0;

    this.clearSceneGroups();
    this.scene.background = new THREE.Color(bp.dioramaEdgeColor);
    this.beforeSnapshotGroup.visible = false;
    this.debugZonesGroup.visible = showDebug;
    this.debugOverlayLayer.style.display = showDebug ? "block" : "none";

    // Preload diorama + only the categories needed for this chapter!
    const usedCatIds = new Set(level.items.map((it) => it.categoryId));
    const loadPromises: Promise<unknown>[] = [this.loadTexture(bp.dioramaUrl)];
    for (const cid of usedCatIds) {
      const cat = categories.get(cid);
      if (cat) loadPromises.push(this.loadTexture(cat.sheetUrl));
    }
    await Promise.all(loadPromises);

    // 1. Build 3D isometric diorama stage plane
    const dioTex = await this.loadTexture(bp.dioramaUrl);
    const dioGeo = new THREE.PlaneGeometry(bp.dioramaWorldSize.x, bp.dioramaWorldSize.y);
    const dioMat = new THREE.MeshBasicMaterial({ map: dioTex, transparent: true });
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

    // Sort ascending for clean 3D physical height stacking
    const asc = [...this.simItems].sort((a, b) => a.stackZ - b.stackZ);

    for (let rank = 0; rank < asc.length; rank++) {
      const sim = asc[rank];
      const cat = categories.get(sim.categoryId);
      if (!cat) continue;
      const sheetTex = await this.loadTexture(cat.sheetUrl);

      const vp = this.createVisualProp(sim, sheetTex, rank);
      this.clutterGroup.add(vp.group);
      this.propsByUid.set(sim.uid, vp);

      // Build lightweight Before-Mess snapshot mesh
      const snapMesh = this.createSnapshotMesh(sim, sheetTex, vp.baseZ, vp.uvBounds);
      this.beforeSnapshotGroup.add(snapMesh);
    }

    this.descProps = Array.from(this.propsByUid.values()).sort(
      (a, b) => b.sim.stackZ - a.sim.stackZ
    );

    // 3. Build optional 3D debug PlacementZone polygons
    this.buildDebugZones(bp);

    // 4. Frame camera snugly on the diorama
    this.configureCameraForDiorama(bp);
  }

  enterVictoryShowcase(): void {
    if (!this.blueprint) return;
    this.victoryMode = true;
    this.targetPanX = 0;
    this.targetPanY = 0;
    this.targetZoom = 0.56;
    this.targetTiltDeg = Math.max(this.targetTiltDeg, 26);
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
    // Physical 2.5D vertical lift per stacked layer!
    const baseZ = 4.0 + sim.elevationLayer * 14.0 + stackRank * 2.1;
    group.position.set(baseX, baseY, baseZ);
    group.rotation.z = -sim.rotation;

    // 1. Soft grounded drop shadow
    const shadowMat = new THREE.MeshBasicMaterial({
      map: sheetTex,
      color: new THREE.Color(0x2e190c),
      transparent: true,
      opacity: 0.24,
      alphaTest: 0.14,
      depthWrite: false,
    });
    const shadowMesh = new THREE.Mesh(geo, shadowMat);
    const shadowShift = Math.min(12, 3.5 + stackRank * 0.12);
    shadowMesh.position.set(shadowShift * 0.75, -shadowShift, -1.55);
    shadowMesh.renderOrder = stackRank * 3;
    group.add(shadowMesh);

    // 2. Physical 2.5D warm-wood thickness backing rim
    const rimMat = new THREE.MeshBasicMaterial({
      map: sheetTex,
      color: new THREE.Color(0x6b442a),
      transparent: true,
      opacity: 0.92,
      alphaTest: 0.2,
      depthWrite: true,
    });
    const rimMesh = new THREE.Mesh(geo, rimMat);
    rimMesh.position.set(0.6, -2.4, -0.7);
    rimMesh.renderOrder = stackRank * 3 + 1;
    group.add(rimMesh);

    // 3. Crisp illustrated prop face
    const frontMat = new THREE.MeshBasicMaterial({
      map: sheetTex,
      color: new THREE.Color(0xffffff),
      transparent: true,
      alphaTest: 0.14,
      depthWrite: true,
    });
    const frontMesh = new THREE.Mesh(geo, frontMat);
    frontMesh.position.set(0, 0, 0);
    frontMesh.renderOrder = stackRank * 3 + 2;
    frontMesh.userData.uid = sim.uid;
    group.add(frontMesh);

    const debugEl = document.createElement("div");
    debugEl.className = "occ-debug-pill";
    this.debugOverlayLayer.appendChild(debugEl);

    const vp: VisualProp = {
      sim,
      group,
      frontMesh,
      frontMat,
      rimMesh,
      shadowMesh,
      baseX,
      baseY,
      baseZ,
      uvBounds: [u0, u1, vBottom, vTop],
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
    baseZ: number,
    uvBounds: [number, number, number, number]
  ): THREE.Mesh {
    const [, , rw, rh] = sim.itemDef.region;
    const geo = this.makeSubRegionPlane(
      rw * sim.scale,
      rh * sim.scale,
      uvBounds[0],
      uvBounds[1],
      uvBounds[2],
      uvBounds[3]
    );
    const mat = new THREE.MeshBasicMaterial({
      map: sheetTex,
      transparent: true,
      alphaTest: 0.14,
      opacity: 0.96,
    });
    const m = new THREE.Mesh(geo, mat);
    m.position.set(sim.x, -sim.y, baseZ);
    m.rotation.z = -sim.rotation;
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
        opacity: 0.18,
        depthWrite: false,
      });
      const fillMesh = new THREE.Mesh(fillGeo, fillMat);
      fillMesh.position.z = 1.5 + z.elevationLayer * 0.5;
      this.debugZonesGroup.add(fillMesh);

      const pts = z.polygon.map((p) => new THREE.Vector3(p.x, -p.y, 2.0 + z.elevationLayer * 0.5));
      pts.push(pts[0].clone());
      const lineGeo = new THREE.BufferGeometry().setFromPoints(pts);
      const lineMat = new THREE.LineBasicMaterial({ color: col });
      this.debugZonesGroup.add(new THREE.Line(lineGeo, lineMat));
    });
  }

  private spawnVictorySparkles(bp: SceneBlueprint): void {
    // Build a crisp glowing golden star canvas texture once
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

    for (let i = 0; i < 24; i++) {
      const mat = new THREE.SpriteMaterial({
        map: starTex,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const sp = new THREE.Sprite(mat);
      const bx = (Math.random() - 0.5) * bp.dioramaWorldSize.x * 0.62;
      const by = (Math.random() - 0.5) * bp.dioramaWorldSize.y * 0.45 - 40;
      const bz = 25 + Math.random() * 140;
      const sz = 28 + Math.random() * 26;
      sp.scale.set(sz, sz, 1);
      sp.position.set(bx, by, bz);
      this.sparklesGroup.add(sp);
      this.sparkles.push({
        sprite: sp,
        baseX: bx,
        baseY: by,
        baseZ: bz,
        phase: Math.random() * Math.PI * 2,
        speed: 1.5 + Math.random() * 1.4,
      });
    }
  }

  private configureCameraForDiorama(bp: SceneBlueprint, smooth = false): void {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    const aspect = w / h;
    const vFovRad = THREE.MathUtils.degToRad(this.camera.fov);
    const hFovRad = 2 * Math.atan(Math.tan(vFovRad * 0.5) * aspect);

    // Compute exact bounding box of the playable clutter zones so the camera frames the
    // ACTUAL mess BIG and readable right away (with smooth pan & zoom out to see full island!).
    let zMinX = Infinity, zMaxX = -Infinity, zMinY = Infinity, zMaxY = -Infinity;
    for (const z of bp.zones) {
      for (const p of z.polygon) {
        if (p.x < zMinX) zMinX = p.x;
        if (p.x > zMaxX) zMaxX = p.x;
        if (-p.y < zMinY) zMinY = -p.y;
        if (-p.y > zMaxY) zMaxY = -p.y;
      }
    }
    const zoneW = Math.max(400, (zMaxX - zMinX) * 1.15);
    const zoneH = Math.max(400, (zMaxY - zMinY) * 1.55);
    const centerX = isFinite(zMinX) ? (zMinX + zMaxX) * 0.5 : 0;
    const centerY = isFinite(zMinY) ? (zMinY + zMaxY) * 0.5 : 0;

    const fitZoneWidth = zoneW / (2 * Math.tan(hFovRad * 0.5));
    const fitZoneHeight = zoneH / (2 * Math.tan(vFovRad * 0.5));
    // Start comfortably close into the clutter play area (users can zoom out to 0.45x or zoom in to 3.2x!)
    this.baseCamDistance = Math.min(
      Math.max(fitZoneWidth, fitZoneHeight),
      Math.max(
        (bp.dioramaWorldSize.x * 0.72) / (2 * Math.tan(hFovRad * 0.5)),
        (bp.dioramaWorldSize.y * 0.92) / (2 * Math.tan(vFovRad * 0.5))
      )
    );

    this.targetPanX = centerX;
    this.targetPanY = centerY;
    this.targetZoom = 1.15;
    this.targetOrbitYawDeg = 0;

    if (!smooth) {
      this.panX = this.targetPanX;
      this.panY = this.targetPanY;
      this.zoom = this.targetZoom;
      this.orbitYawDeg = 0;
      this.updateCameraTransform();
    }
  }

  private updateCameraTransform(): void {
    const dist = this.baseCamDistance / Math.max(0.5, this.zoom);
    const tiltRad = THREE.MathUtils.degToRad(this.tiltAngleDeg);
    const yawRad = THREE.MathUtils.degToRad(this.orbitYawDeg);

    // Offset camera south (-Y) & slightly yawed around Z for lush 2.5D tabletop perspective
    const horiz = dist * Math.sin(tiltRad);
    const camZ = dist * Math.cos(tiltRad);
    const camX = this.panX + horiz * Math.sin(yawRad);
    const camY = this.panY - horiz * Math.cos(yawRad);

    this.camera.position.set(camX, camY, camZ);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(this.panX, this.panY, 12);
    this.camera.updateMatrixWorld();
  }

  private clampPan(): void {
    if (!this.blueprint) return;
    const maxX = this.blueprint.dioramaWorldSize.x * 0.48;
    const maxY = this.blueprint.dioramaWorldSize.y * 0.46;
    this.targetPanX = THREE.MathUtils.clamp(this.targetPanX, -maxX, maxX);
    this.targetPanY = THREE.MathUtils.clamp(this.targetPanY, -maxY, maxY);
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

    this.raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.camera);

    const activeMeshes: THREE.Mesh[] = [];
    for (let i = 0; i < this.descProps.length; i++) {
      if (this.descProps[i].sim.active) {
        activeMeshes.push(this.descProps[i].frontMesh);
      }
    }

    const hits = this.raycaster.intersectObjects(activeMeshes, false);
    if (hits.length === 0) return;

    // Sort hits strictly by descending stackZ (ties broken by camera distance)
    hits.sort((a, b) => {
      const pa = this.propsByUid.get(a.object.userData.uid);
      const pb = this.propsByUid.get(b.object.userData.uid);
      const dz = (pb?.sim.stackZ ?? 0) - (pa?.sim.stackZ ?? 0);
      return dz !== 0 ? dz : a.distance - b.distance;
    });

    // Find top-most hit whose ACTUAL opaque pixel (not transparent square corner!) was clicked
    let chosen: VisualProp | null = null;
    for (const h of hits) {
      const vp = this.propsByUid.get(h.object.userData.uid);
      if (!vp || !vp.sim.active || !h.uv) continue;
      const [u0, u1, vBottom, vTop] = vp.uvBounds;
      const nu = (h.uv.x - u0) / Math.max(1e-6, u1 - u0);
      const nv = (vTop - h.uv.y) / Math.max(1e-6, vTop - vBottom);
      const rw = vp.sim.itemDef.region[2];
      const rh = vp.sim.itemDef.region[3];
      const lx = (nu - 0.5) * rw;
      const ly = (nv - 0.5) * rh;
      if (isLocalPointOpaque(vp.sim.itemDef.mask, lx, ly)) {
        chosen = vp;
        break;
      }
    }

    if (!chosen) return;

    if (chosen.sim.occlusionRatio > this.occlusionThreshold) {
      chosen.wiggleTime = 0.24;
      for (const buid of chosen.sim.blockingUids) {
        const bvp = this.propsByUid.get(buid);
        if (bvp && bvp.sim.active) {
          bvp.pulseTime = 0.34;
        }
      }
      this.callbacks.onItemBlocked(chosen.sim);
      return;
    }

    // Valid pick! Compute exact viewport coordinates for seamless HTML flight handoff
    const screenPt = this.projectWorldToClient(chosen.group.position);
    chosen.sim.active = false;
    this.clutterGroup.remove(chosen.group);
    if (chosen.debugEl) {
      chosen.debugEl.remove();
      chosen.debugEl = undefined;
    }
    this.propsByUid.delete(chosen.sim.uid);
    this.descProps = this.descProps.filter((p) => p.sim.uid !== chosen!.sim.uid);

    const updated = recomputeUnderRemoved(chosen.sim, this.simItems);
    for (const u of updated) {
      const uvp = this.propsByUid.get(u.uid);
      if (uvp) this.updatePropVisualState(uvp, false);
    }

    this.callbacks.onItemPicked(chosen.sim, screenPt.x, screenPt.y);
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
        this.isOrbitDrag = e.button === 2 || e.shiftKey;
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
          if (this.isOrbitDrag) {
            this.targetOrbitYawDeg = THREE.MathUtils.clamp(this.targetOrbitYawDeg - dx * 0.16, -28, 28);
            this.targetTiltDeg = THREE.MathUtils.clamp(this.targetTiltDeg + dy * 0.16, 0, 42);
          } else {
            const dist = this.baseCamDistance / Math.max(0.5, this.zoom);
            const vFovRad = THREE.MathUtils.degToRad(this.camera.fov);
            const worldPerPx = (2 * dist * Math.tan(vFovRad * 0.5)) / Math.max(200, this.container.clientHeight);
            const yawRad = THREE.MathUtils.degToRad(this.orbitYawDeg);
            const wx = -dx * worldPerPx;
            const wy = dy * worldPerPx;
            this.targetPanX += wx * Math.cos(yawRad) - wy * Math.sin(yawRad);
            this.targetPanY += wx * Math.sin(yawRad) + wy * Math.cos(yawRad);
            this.clampPan();
          }
        }
      } else if (this.activePointers.size === 2) {
        this.primaryMoved = true;
        const pts = Array.from(this.activePointers.values());
        const dist = Math.max(10, Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y));
        this.targetZoom = THREE.MathUtils.clamp(
          this.pinchStartZoom * (dist / this.pinchStartDist),
          0.45,
          3.2
        );
      }
    });

    const handleUp = (e: PointerEvent) => {
      if (!this.activePointers.has(e.pointerId)) return;
      const wasTap = this.activePointers.size === 1 && !this.primaryMoved && !this.isOrbitDrag && e.button === 0;
      this.activePointers.delete(e.pointerId);
      if (this.activePointers.size === 0) {
        this.isOrbitDrag = false;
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
        const factor = e.deltaY < 0 ? 1.14 : 1 / 1.14;
        this.targetZoom = THREE.MathUtils.clamp(this.targetZoom * factor, 0.45, 3.2);
      },
      { passive: false }
    );
  }

  private animate = (nowMs: number): void => {
    this.rafId = requestAnimationFrame(this.animate);
    const dt = Math.min(0.05, Math.max(0.001, (nowMs - this.lastFrameMs) / 1000));
    this.lastFrameMs = nowMs;
    this.clockSec += dt;

    // Smoothly damp 3D camera rig
    const damp = 1 - Math.exp(-12 * dt);
    this.panX = THREE.MathUtils.lerp(this.panX, this.targetPanX, damp);
    this.panY = THREE.MathUtils.lerp(this.panY, this.targetPanY, damp);
    this.zoom = THREE.MathUtils.lerp(this.zoom, this.targetZoom, damp);
    this.tiltAngleDeg = THREE.MathUtils.lerp(this.tiltAngleDeg, this.targetTiltDeg, damp);
    if (this.victoryMode) {
      this.targetOrbitYawDeg = Math.sin(this.clockSec * 0.65) * 9;
    }
    this.orbitYawDeg = THREE.MathUtils.lerp(this.orbitYawDeg, this.targetOrbitYawDeg, damp);
    this.updateCameraTransform();

    // Update prop animations (tint smoothing, blocked wiggle, blocker golden hop, debug projection)
    const rect = this.renderer.domElement.getBoundingClientRect();
    const tmpV = new THREE.Vector3();

    for (const vp of this.propsByUid.values()) {
      // Blocked horizontal rattle
      let offX = 0;
      let offZ = 0;
      let scMul = 1;

      if (vp.wiggleTime > 0) {
        vp.wiggleTime = Math.max(0, vp.wiggleTime - dt);
        const progress = vp.wiggleTime / 0.24;
        offX = Math.sin(progress * Math.PI * 5) * 9 * progress;
      }

      if (vp.pulseTime > 0) {
        vp.pulseTime = Math.max(0, vp.pulseTime - dt);
        const p = Math.sin((vp.pulseTime / 0.34) * Math.PI);
        offZ = p * 18;
        scMul = 1 + p * 0.1;
        vp.frontMat.color.copy(vp.targetTint).lerp(COLOR_PULSE, p * 0.85);
      } else {
        vp.currentTint.lerp(vp.targetTint, Math.min(1, dt * 10));
        vp.frontMat.color.copy(vp.currentTint);
      }

      vp.group.position.set(vp.baseX + offX, vp.baseY, vp.baseZ + offZ);
      vp.group.scale.setScalar(scMul);

      if (this.showDebug && vp.debugEl && vp.sim.active) {
        tmpV.set(vp.baseX, vp.baseY, vp.baseZ + 4).project(this.camera);
        const sx = (tmpV.x * 0.5 + 0.5) * rect.width;
        const sy = (-tmpV.y * 0.5 + 0.5) * rect.height;
        vp.debugEl.style.transform = `translate(${sx}px, ${sy}px) translate(-50%, -50%)`;
      }
    }

    // Victory sparkles gentle float & twinkle
    for (const sp of this.sparkles) {
      const wave = 0.5 + 0.5 * Math.sin(this.clockSec * sp.speed + sp.phase);
      sp.sprite.material.opacity = wave * 0.95;
      sp.sprite.position.z = sp.baseZ + Math.sin(this.clockSec * 1.1 + sp.phase) * 18;
    }

    this.renderer.render(this.scene, this.camera);
  };

  private handleResize(): void {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    if (this.blueprint) {
      const prevZoom = this.targetZoom;
      this.configureCameraForDiorama(this.blueprint);
      this.targetZoom = prevZoom;
      this.zoom = prevZoom;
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
    this.descProps = [];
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
