import type { ItemDef, SimItem, Vec2 } from "../data/types";
import { isLocalPointOpaque } from "./AlphaMask";

/** Deterministic Mulberry32 PRNG for reproducible validated layouts. */
export class SeededRNG {
  private state: number;

  constructor(seed: number) {
    this.state = seed >>> 0;
  }

  next(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(this.state ^ (this.state >>> 15), 1 | this.state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  range(min: number, max: number): number {
    return min + this.next() * (max - min);
  }

  intRange(min: number, maxInclusive: number): number {
    return min + Math.floor(this.next() * (maxInclusive - min + 1));
  }

  shuffle<T>(arr: T[]): T[] {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = this.intRange(0, i);
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    return arr;
  }
}

export function createSimItem(
  uid: number,
  itemDef: ItemDef,
  x: number,
  y: number,
  rotation: number,
  scale: number,
  stackZ: number,
  elevationLayer: number
): SimItem {
  const item: SimItem = {
    uid,
    itemDef,
    categoryId: itemDef.categoryId,
    x,
    y,
    rotation,
    scale,
    stackZ,
    elevationLayer,
    active: true,
    cosR: 1,
    sinR: 0,
    invScale: 1,
    minX: 0,
    minY: 0,
    maxX: 0,
    maxY: 0,
    occlusionRatio: 0,
    blockingUids: [],
  };
  rebuildSimTransform(item);
  return item;
}

export function rebuildSimTransform(item: SimItem): void {
  const c = Math.cos(item.rotation);
  const s = Math.sin(item.rotation);
  item.cosR = c;
  item.sinR = s;
  item.invScale = 1.0 / Math.max(1e-5, item.scale);

  const hw = item.itemDef.mask.texW * 0.5 * item.scale;
  const hh = item.itemDef.mask.texH * 0.5 * item.scale;

  const ex = Math.abs(c) * hw + Math.abs(s) * hh;
  const ey = Math.abs(s) * hw + Math.abs(c) * hh;
  item.minX = item.x - ex;
  item.maxX = item.x + ex;
  item.minY = item.y - ey;
  item.maxY = item.y + ey;
}

export function aabbIntersects(a: SimItem, b: SimItem): boolean {
  return !(a.maxX < b.minX || a.minX > b.maxX || a.maxY < b.minY || a.minY > b.maxY);
}

export function worldToLocalPixel(item: SimItem, wx: number, wy: number): [number, number] {
  const dx = wx - item.x;
  const dy = wy - item.y;
  // Inverse of rotate(R) * scale(S)
  const rx = dx * item.cosR + dy * item.sinR;
  const ry = -dx * item.sinR + dy * item.cosR;
  return [rx * item.invScale, ry * item.invScale];
}

export function localPixelToWorld(item: SimItem, lx: number, ly: number): [number, number] {
  const sx = lx * item.scale;
  const sy = ly * item.scale;
  return [
    item.x + sx * item.cosR - sy * item.sinR,
    item.y + sx * item.sinR + sy * item.cosR,
  ];
}

/**
 * Top-most exact opaque-pixel hit test in 2D board coordinates.
 * Expects items sorted by stackZ DESCENDING.
 */
export function hitTestWorldPoint(wx: number, wy: number, descItems: SimItem[]): SimItem | null {
  for (let i = 0; i < descItems.length; i++) {
    const item = descItems[i];
    if (!item.active) continue;
    if (wx < item.minX || wx > item.maxX || wy < item.minY || wy > item.maxY) continue;
    const [lx, ly] = worldToLocalPixel(item, wx, wy);
    if (isLocalPointOpaque(item.itemDef.mask, lx, ly)) {
      return item;
    }
  }
  return null;
}

/**
 * Computes true opaque-on-opaque pixel occlusion ratio for `target` against all
 * active higher-stackZ items, strictly ignoring transparent bounding squares on BOTH sprites.
 */
export function computeItemOcclusion(target: SimItem, allItems: SimItem[]): void {
  if (!target.active) {
    target.occlusionRatio = 0;
    target.blockingUids = [];
    return;
  }

  const mask = target.itemDef.mask;
  const sc = mask.sampleCount;
  if (sc === 0) {
    target.occlusionRatio = 0;
    target.blockingUids = [];
    return;
  }

  const candidates: SimItem[] = [];
  for (let i = 0; i < allItems.length; i++) {
    const b = allItems[i];
    if (!b.active || b.uid === target.uid) continue;
    if (b.stackZ <= target.stackZ) continue;
    if (aabbIntersects(target, b)) {
      candidates.push(b);
    }
  }

  if (candidates.length === 0) {
    target.occlusionRatio = 0;
    target.blockingUids = [];
    return;
  }

  let occluded = 0;
  const blockerSet = new Set<number>();
  const sxArr = mask.samplesX;
  const syArr = mask.samplesY;

  for (let k = 0; k < sc; k++) {
    const [wx, wy] = localPixelToWorld(target, sxArr[k], syArr[k]);
    for (let ci = 0; ci < candidates.length; ci++) {
      const b = candidates[ci];
      if (wx < b.minX || wx > b.maxX || wy < b.minY || wy > b.maxY) continue;
      const [blx, bly] = worldToLocalPixel(b, wx, wy);
      if (isLocalPointOpaque(b.itemDef.mask, blx, bly)) {
        occluded++;
        blockerSet.add(b.uid);
        break;
      }
    }
  }

  target.occlusionRatio = occluded / sc;
  target.blockingUids = Array.from(blockerSet);
}

export function recomputeAllOcclusion(allItems: SimItem[]): void {
  for (let i = 0; i < allItems.length; i++) {
    computeItemOcclusion(allItems[i], allItems);
  }
}

export function recomputeUnderRemoved(removed: SimItem, allItems: SimItem[]): SimItem[] {
  const updated: SimItem[] = [];
  for (let i = 0; i < allItems.length; i++) {
    const s = allItems[i];
    if (!s.active || s.stackZ >= removed.stackZ) continue;
    if (aabbIntersects(s, removed)) {
      computeItemOcclusion(s, allItems);
      updated.push(s);
    }
  }
  return updated;
}

export function pointInPolygon(px: number, py: number, poly: Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersect =
      yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}
