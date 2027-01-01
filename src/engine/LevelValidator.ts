import type { MissionSpec, SimItem, ValidationReport } from "../data/types";
import { isLocalPointOpaque } from "./AlphaMask";
import { aabbIntersects, localPixelToWorld, worldToLocalPixel } from "./OcclusionEngine";

export interface BlockerEdge {
  b: number;
  m0: number;
  m1: number;
  m2: number;
  m3: number;
}

export interface PrecomputedGraph {
  n: number;
  categories: string[];
  stackZs: Int32Array;
  sampleCounts: Uint16Array;
  blockersOf: BlockerEdge[][];
  dependentsOf: number[][];
  initialRatios: Float32Array;
}

function popcount32(x: number): number {
  let v = x >>> 0;
  v = v - ((v >>> 1) & 0x55555555);
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
  return (Math.imul((v + (v >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24);
}

/**
 * Precomputes exact 128-bit (4 x Uint32) opaque-on-opaque overlap masks once per layout.
 * Enables sub-millisecond Par-5 simulation & mission-queue permutation repair.
 */
export function buildOverlapGraph(placedItems: SimItem[]): PrecomputedGraph {
  const n = placedItems.length;
  const categories = new Array<string>(n);
  const stackZs = new Int32Array(n);
  const sampleCounts = new Uint16Array(n);
  const initialRatios = new Float32Array(n);
  const blockersOf: BlockerEdge[][] = Array.from({ length: n }, () => []);
  const dependentsOf: number[][] = Array.from({ length: n }, () => []);

  for (let i = 0; i < n; i++) {
    categories[i] = placedItems[i].categoryId;
    stackZs[i] = placedItems[i].stackZ;
  }

  for (let i = 0; i < n; i++) {
    const a = placedItems[i];
    const mask = a.itemDef.mask;
    const sc = Math.min(128, mask.sampleCount);
    sampleCounts[i] = sc;
    if (sc === 0) {
      initialRatios[i] = 0;
      continue;
    }

    const wxArr = new Float32Array(sc);
    const wyArr = new Float32Array(sc);
    for (let k = 0; k < sc; k++) {
      const [wx, wy] = localPixelToWorld(a, mask.samplesX[k], mask.samplesY[k]);
      wxArr[k] = wx;
      wyArr[k] = wy;
    }

    let u0 = 0, u1 = 0, u2 = 0, u3 = 0;
    const blist = blockersOf[i];

    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      const b = placedItems[j];
      if (b.stackZ <= a.stackZ) continue;
      if (!aabbIntersects(a, b)) continue;

      let m0 = 0, m1 = 0, m2 = 0, m3 = 0;
      const bMask = b.itemDef.mask;

      for (let k = 0; k < sc; k++) {
        const wx = wxArr[k];
        const wy = wyArr[k];
        if (wx < b.minX || wx > b.maxX || wy < b.minY || wy > b.maxY) continue;
        const [blx, bly] = worldToLocalPixel(b, wx, wy);
        if (isLocalPointOpaque(bMask, blx, bly)) {
          if (k < 32) m0 |= 1 << k;
          else if (k < 64) m1 |= 1 << (k - 32);
          else if (k < 96) m2 |= 1 << (k - 64);
          else m3 |= 1 << (k - 96);
        }
      }

      if (m0 !== 0 || m1 !== 0 || m2 !== 0 || m3 !== 0) {
        blist.push({ b: j, m0, m1, m2, m3 });
        u0 |= m0;
        u1 |= m1;
        u2 |= m2;
        u3 |= m3;
        dependentsOf[j].push(i);
      }
    }

    const occ = popcount32(u0) + popcount32(u1) + popcount32(u2) + popcount32(u3);
    initialRatios[i] = occ / sc;
  }

  return {
    n,
    categories,
    stackZs,
    sampleCounts,
    blockersOf,
    dependentsOf,
    initialRatios,
  };
}

interface SimMission {
  categoryId: string;
  target: number;
  collected: number;
}

function findMatchingMission(activeMissions: SimMission[], catId: string): number {
  for (let i = 0; i < activeMissions.length; i++) {
    if (activeMissions[i].categoryId === catId && activeMissions[i].collected < activeMissions[i].target) {
      return i;
    }
  }
  return -1;
}

function categoryQueueDist(catId: string, pendingQueue: SimMission[]): number {
  for (let i = 0; i < pendingQueue.length; i++) {
    if (pendingQueue[i].categoryId === catId) return i;
  }
  return 99;
}

function updateDependents(
  removedIdx: number,
  g: PrecomputedGraph,
  active: Uint8Array,
  ratios: Float32Array
): void {
  const deps = g.dependentsOf[removedIdx];
  for (let di = 0; di < deps.length; di++) {
    const i = deps[di];
    if (active[i] === 0) continue;
    const sc = g.sampleCounts[i];
    if (sc === 0) {
      ratios[i] = 0;
      continue;
    }
    let u0 = 0, u1 = 0, u2 = 0, u3 = 0;
    const blist = g.blockersOf[i];
    for (let bi = 0; bi < blist.length; bi++) {
      const e = blist[bi];
      if (active[e.b] === 1) {
        u0 |= e.m0;
        u1 |= e.m1;
        u2 |= e.m2;
        u3 |= e.m3;
      }
    }
    ratios[i] = (popcount32(u0) + popcount32(u1) + popcount32(u2) + popcount32(u3)) / sc;
  }
}

function chooseBestBlocker(
  g: PrecomputedGraph,
  active: Uint8Array,
  ratios: Float32Array,
  activeMissions: SimMission[],
  pendingQueue: SimMission[],
  occlusionThreshold: number
): number {
  const scores = new Map<number, number>();

  for (let i = 0; i < g.n; i++) {
    if (active[i] === 0) continue;
    const mi = findMatchingMission(activeMissions, g.categories[i]);
    if (mi === -1) continue;
    const rem = Math.max(1, activeMissions[mi].target - activeMissions[mi].collected);
    const urgency = 16.0 / rem;

    const visited = new Set<number>([i]);
    const frontier: Array<[number, number]> = [[i, 0]];
    while (frontier.length > 0) {
      const [cur, depth] = frontier.shift()!;
      if (depth >= 4) continue;
      const blist = g.blockersOf[cur];
      for (let bi = 0; bi < blist.length; bi++) {
        const b = blist[bi].b;
        if (active[b] === 0 || visited.has(b)) continue;
        visited.add(b);
        if (ratios[b] <= occlusionThreshold) {
          const qDist = categoryQueueDist(g.categories[b], pendingQueue);
          const gain = urgency / (depth + 1) + 5.0 / (qDist + 1);
          scores.set(b, (scores.get(b) ?? 0) + gain);
        } else {
          frontier.push([b, depth + 1]);
        }
      }
    }
  }

  let bestB = -1;
  let bestScore = -1;
  for (const [b, sc] of scores.entries()) {
    if (sc > bestScore) {
      bestScore = sc;
      bestB = b;
    }
  }
  if (bestB !== -1) return bestB;

  let fallback = -1;
  let highestZ = -999999;
  for (let i = 0; i < g.n; i++) {
    if (active[i] === 1 && ratios[i] <= occlusionThreshold && g.stackZs[i] > highestZ) {
      highestZ = g.stackZs[i];
      fallback = i;
    }
  }
  return fallback;
}

export function simulateLevel(
  placedItems: SimItem[],
  missionQueue: MissionSpec[],
  initialActiveSlots: number,
  maxActiveSlots: number,
  occlusionThreshold: number,
  maxAllowedPeakBank = 5,
  minBuriedRatio = 0.2,
  minPeakBank = 0,
  precomputed?: PrecomputedGraph
): ValidationReport {
  const n = placedItems.length;
  const report: ValidationReport = {
    valid: false,
    clearable: false,
    solverPeakBank: 999,
    initialBuriedRatio: 0,
    initialBuriedCount: 0,
    totalItems: n,
    stepsTaken: 0,
    reason: "",
  };

  if (n === 0 || missionQueue.length === 0) {
    report.reason = "empty_board_or_missions";
    return report;
  }

  const g = precomputed ?? buildOverlapGraph(placedItems);
  const active = new Uint8Array(n);
  active.fill(1);
  const ratios = new Float32Array(g.initialRatios);

  let buried = 0;
  for (let i = 0; i < n; i++) {
    if (ratios[i] > occlusionThreshold) buried++;
  }
  report.initialBuriedCount = buried;
  report.initialBuriedRatio = buried / Math.max(1, n);

  if (report.initialBuriedRatio < minBuriedRatio) {
    report.reason = `too_flat_buried_${report.initialBuriedRatio.toFixed(2)}_lt_${minBuriedRatio.toFixed(2)}`;
    return report;
  }

  const pendingQueue: SimMission[] = missionQueue.map((m) => ({
    categoryId: m.categoryId,
    target: m.target,
    collected: 0,
  }));

  const slotCount = Math.max(1, Math.min(initialActiveSlots, maxActiveSlots));
  const activeSlots: Array<SimMission | null> = new Array(slotCount).fill(null);
  const getActiveList = () => activeSlots.filter((m): m is SimMission => m !== null);

  const fillActive = (preferredSlot?: number, avoidCat?: string) => {
    const order: number[] = [];
    if (preferredSlot !== undefined && preferredSlot >= 0 && preferredSlot < slotCount) {
      order.push(preferredSlot);
    }
    for (let i = 0; i < slotCount; i++) {
      if (i !== preferredSlot) order.push(i);
    }
    for (const sIdx of order) {
      if (activeSlots[sIdx] !== null || pendingQueue.length === 0) continue;
      const activeCats = new Set<string>();
      for (const s of activeSlots) {
        if (s !== null) activeCats.add(s.categoryId);
      }
      let idx = -1;
      if (avoidCat && sIdx === preferredSlot) {
        idx = pendingQueue.findIndex((m) => !activeCats.has(m.categoryId) && m.categoryId !== avoidCat);
      }
      if (idx === -1) {
        idx = pendingQueue.findIndex((m) => !activeCats.has(m.categoryId));
      }
      if (idx === -1) continue;
      const [picked] = pendingQueue.splice(idx, 1);
      activeSlots[sIdx] = picked;
    }
  };
  fillActive();

  const findSlotMatching = (catId: string): number => {
    for (let i = 0; i < activeSlots.length; i++) {
      const m = activeSlots[i];
      if (m && m.categoryId === catId && m.collected < m.target) return i;
    }
    return -1;
  };

  const bank: string[] = [];
  let peakBank = 0;
  let remaining = n;
  let safety = n * 4 + 32;

  const autoFlush = () => {
    let flushed = true;
    while (flushed) {
      flushed = false;
      for (let bi = bank.length - 1; bi >= 0; bi--) {
        const mi = findSlotMatching(bank[bi]);
        if (mi !== -1) {
          bank.splice(bi, 1);
          const slotM = activeSlots[mi]!;
          slotM.collected++;
          if (slotM.collected >= slotM.target) {
            const doneCat = slotM.categoryId;
            activeSlots[mi] = null;
            fillActive(mi, doneCat);
          }
          flushed = true;
          break;
        }
      }
    }
  };

  while (remaining > 0 && safety-- > 0) {
    autoFlush();
    if (remaining <= 0) break;

    // Step B: Greedy 0-bank pick of any unblocked active-mission item
    let bestIdx = -1;
    let bestPrio = -1;
    for (let i = 0; i < n; i++) {
      if (active[i] === 0 || ratios[i] > occlusionThreshold) continue;
      const mi = findSlotMatching(g.categories[i]);
      if (mi !== -1) {
        const slotM = activeSlots[mi]!;
        const rem = slotM.target - slotM.collected;
        const prio = 100 - rem;
        if (prio > bestPrio) {
          bestPrio = prio;
          bestIdx = i;
        }
      }
    }

    if (bestIdx !== -1) {
      const mi = findSlotMatching(g.categories[bestIdx]);
      active[bestIdx] = 0;
      remaining--;
      report.stepsTaken++;
      updateDependents(bestIdx, g, active, ratios);
      const slotM = activeSlots[mi]!;
      slotM.collected++;
      if (slotM.collected >= slotM.target) {
        const doneCat = slotM.categoryId;
        activeSlots[mi] = null;
        fillActive(mi, doneCat);
      }
      continue;
    }

    // Step C: Uncover buried active-mission item by parking minimal blocker into Bank
    const chosen = chooseBestBlocker(
      g,
      active,
      ratios,
      getActiveList(),
      pendingQueue,
      occlusionThreshold
    );
    if (chosen === -1) {
      report.reason = "deadlock_no_pickable_blocker";
      return report;
    }

    active[chosen] = 0;
    remaining--;
    report.stepsTaken++;
    updateDependents(chosen, g, active, ratios);
    bank.push(g.categories[chosen]);
    if (bank.length > peakBank) {
      peakBank = bank.length;
      if (peakBank > maxAllowedPeakBank + 3) {
        report.solverPeakBank = peakBank;
        report.reason = `peak_bank_pruned_${peakBank}`;
        return report;
      }
    }
  }

  autoFlush();

  report.solverPeakBank = peakBank;
  report.clearable =
    remaining === 0 &&
    bank.length === 0 &&
    activeSlots.every((s) => s === null) &&
    pendingQueue.length === 0;

  if (!report.clearable) {
    report.reason = `incomplete_clear_rem=${remaining}_bank=${bank.length}`;
    return report;
  }
  if (peakBank > maxAllowedPeakBank) {
    report.reason = `peak_bank_exceeded_${peakBank}_gt_${maxAllowedPeakBank}`;
    return report;
  }
  if (peakBank < minPeakBank) {
    report.reason = `too_easy_peak_bank_${peakBank}_lt_${minPeakBank}`;
    return report;
  }

  report.valid = true;
  report.reason = "ok";
  return report;
}
