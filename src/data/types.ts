export interface RawMaskJson {
  mw: number;
  mh: number;
  opaqueCount: number;
  bitsB64: string;
}

export interface RawItemJson {
  index: number;
  row: number;
  col: number;
  name: string;
  region: [number, number, number, number];
  cell_region: [number, number, number, number];
  opaque_ratio: number;
  mask: RawMaskJson;
}

export interface RawCategoryManifest {
  sheet: string;
  width: number;
  height: number;
  cell_size: number;
  item_count: number;
  items: RawItemJson[];
}

export interface AlphaMaskData {
  mw: number;
  mh: number;
  texW: number;
  texH: number;
  opaqueCount: number;
  bits: Uint8Array;
  /** Up to 128 stratified opaque sample points in centered sprite pixel coords [-texW/2..+texW/2] */
  samplesX: Float32Array;
  samplesY: Float32Array;
  sampleCount: number;
}

export interface ItemDef {
  id: string;
  displayName: string;
  categoryId: string;
  sheetFile: string;
  sheetWidth: number;
  sheetHeight: number;
  region: [number, number, number, number]; // [x, y, w, h]
  baseScale: number;
  maxTiltDeg: number;
  opaqueRatio: number;
  isBulkyBlocker: boolean;
  mask: AlphaMaskData;
}

export interface CategoryDef {
  id: string;
  displayName: string;
  hintDescription: string;
  accentColor: string;
  sheetUrl: string;
  exclusiveWith: string[];
  items: ItemDef[];
}

export interface Vec2 {
  x: number;
  y: number;
}

export interface PlacementZone {
  zoneId: string;
  polygon: Vec2[];
  elevationLayer: number;
  weight: number;
  categoryAffinities: Record<string, number>;
}

export interface DialogueLine {
  speaker: string;
  text: string;
}

export type ChapterTwistType = "none" | "pastry_crates" | "autumn_leaves";

export interface SurfaceAnchor {
  anchorId: string;
  /** Normalized [0..1] X/Y position directly on a real background surface (shelf, table, bench, chair, stall) */
  normX: number;
  normY: number;
  /** Optional small spread radius in normalized coords for placing 1-2 grouped props on that surface */
  jitterX?: number;
  jitterY?: number;
  /** Preferred categories that naturally belong on this architectural spot */
  preferredCategories: string[];
  /** Scale multiplier relative to scene clutterScale (e.g. 0.84 for distant shelves/ledges) */
  scaleFactor?: number;
  /** Tight upright max tilt in degrees (e.g. 5 deg on shelves/tables so bottles sit upright) */
  maxTiltDeg?: number;
  /** Visual grounding hint (e.g. draped cloth/linen over chair back) */
  draped?: boolean;
}

export interface SceneBlueprint {
  sceneId: string;
  sceneIndex: number;
  title: string;
  subtitle: string;
  shopkeeperName: string;
  twistType: ChapterTwistType;
  twistTitle: string;
  twistSummary: string;
  defaultSeed: number;
  dioramaUrl: string;
  dioramaEdgeColor: string;
  dioramaWorldSize: Vec2;
  mapPinNormalized: Vec2;
  categoryIds: string[];
  targetItemCount: number;
  initialActiveMissions: number;
  maxActiveMissions: number;
  parTimeSeconds: number;
  minBuriedRatio: number;
  maxSolverPeakBank: number;
  minSolverPeakBank: number;
  clutterScale: number;
  clusterCount: number;
  zones: PlacementZone[];
  surfaceAnchors: SurfaceAnchor[];
  introDialogue: DialogueLine[];
  midpointToast: string;
  outroDialogue: DialogueLine[];
}

export interface SimItem {
  uid: number;
  itemDef: ItemDef;
  categoryId: string;
  x: number;
  y: number;
  rotation: number; // radians
  scale: number;
  stackZ: number;
  elevationLayer: number;
  active: boolean;
  // Cached transform & AABB
  cosR: number;
  sinR: number;
  invScale: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  occlusionRatio: number;
  blockingUids: number[];
}

export interface MissionSpec {
  categoryId: string;
  target: number;
}

export interface ActiveMission {
  uid: number;
  categoryId: string;
  target: number;
  collected: number;
}

export interface ValidationReport {
  valid: boolean;
  clearable: boolean;
  solverPeakBank: number;
  initialBuriedRatio: number;
  initialBuriedCount: number;
  totalItems: number;
  stepsTaken: number;
  reason: string;
}

export interface GeneratedLevel {
  seedUsed: number;
  attempts: number;
  items: SimItem[];
  missionQueue: MissionSpec[];
  report: ValidationReport;
}

export interface SceneRecord {
  completed: boolean;
  clears: number;
  bestParScore: number;
  bestPeakBank: number;
  bestTimeSec: number;
  earnedParStamp: boolean;
  earnedPaceStamp: boolean;
}

export interface SaveSettings {
  occlusionThreshold: number;
  showTimer: boolean;
  sfxEnabled: boolean;
  debugOverlay: boolean;
}

export interface SaveData {
  scenes: Record<string, SceneRecord>;
  settings: SaveSettings;
}
