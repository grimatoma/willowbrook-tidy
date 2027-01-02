import type {
  CategoryDef,
  GeneratedLevel,
  ItemDef,
  MissionSpec,
  PlacementZone,
  SceneBlueprint,
  SimItem,
  Vec2,
} from "../data/types";
import { buildOverlapGraph, simulateLevel } from "./LevelValidator";
import { createSimItem, pointInPolygon, SeededRNG } from "./OcclusionEngine";

interface Cluster {
  zone: PlacementZone;
  center: Vec2;
  count: number;
  radius: number;
}

export function generateValidatedLevel(
  blueprint: SceneBlueprint,
  categoriesMap: Map<string, CategoryDef>,
  baseSeed: number,
  occlusionThreshold = 0.3,
  maxAttempts = 35
): GeneratedLevel {
  let bestFallback: GeneratedLevel | null = null;
  let bestFallbackPeak = 999;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const seedVal = (baseSeed + attempt * 7919) >>> 0;
    const candidate = generateCandidate(blueprint, categoriesMap, seedVal);
    candidate.attempts = attempt + 1;

    const graph = buildOverlapGraph(candidate.items);
    for (let i = 0; i < candidate.items.length; i++) {
      candidate.items[i].occlusionRatio = graph.initialRatios[i];
    }

    const rep = simulateLevel(
      candidate.items,
      candidate.missionQueue,
      blueprint.initialActiveMissions,
      blueprint.maxActiveMissions,
      occlusionThreshold,
      blueprint.maxSolverPeakBank,
      blueprint.minBuriedRatio,
      blueprint.minSolverPeakBank,
      graph
    );
    candidate.report = rep;

    if (rep.valid) {
      return candidate;
    }

    // Fast Repair: reuse precomputed 128-bit overlap graph across smart mission queue permutations!
    if (rep.initialBuriedRatio >= blueprint.minBuriedRatio) {
      const rng = new SeededRNG(seedVal + 99991);
      for (let p = 0; p < 16; p++) {
        const altQueue = permuteMissionQueue(candidate.missionQueue, candidate.items, rng);
        const altRep = simulateLevel(
          candidate.items,
          altQueue,
          blueprint.initialActiveMissions,
          blueprint.maxActiveMissions,
          occlusionThreshold,
          blueprint.maxSolverPeakBank,
          blueprint.minBuriedRatio,
          blueprint.minSolverPeakBank,
          graph
        );
        if (altRep.valid) {
          candidate.missionQueue = altQueue;
          candidate.report = altRep;
          return candidate;
        }
        if (altRep.clearable && altRep.solverPeakBank < bestFallbackPeak) {
          bestFallbackPeak = altRep.solverPeakBank;
          bestFallback = {
            seedUsed: seedVal,
            attempts: attempt + 1,
            items: candidate.items,
            missionQueue: altQueue,
            report: altRep,
          };
        }
      }
    }

    if (rep.clearable && rep.solverPeakBank < bestFallbackPeak) {
      bestFallbackPeak = rep.solverPeakBank;
      bestFallback = candidate;
    }
  }

  return bestFallback ?? generateCandidate(blueprint, categoriesMap, baseSeed);
}

function generateCandidate(
  blueprint: SceneBlueprint,
  categoriesMap: Map<string, CategoryDef>,
  seedVal: number
): GeneratedLevel {
  const rng = new SeededRNG(seedVal);

  // 1. Resolve compatible categories (enforcing exclusivity guards)
  const chosenCats: CategoryDef[] = [];
  const chosenIds = new Set<string>();
  for (const cid of blueprint.categoryIds) {
    const cat = categoriesMap.get(cid);
    if (!cat || cat.items.length === 0) continue;
    if (cat.exclusiveWith.some((ex) => chosenIds.has(ex))) continue;
    chosenCats.push(cat);
    chosenIds.add(cid);
  }

  const emptyReport = {
    valid: false,
    clearable: false,
    solverPeakBank: 999,
    initialBuriedRatio: 0,
    initialBuriedCount: 0,
    totalItems: 0,
    stepsTaken: 0,
    reason: "unsimulated",
  };

  if (chosenCats.length === 0) {
    return { seedUsed: seedVal, attempts: 1, items: [], missionQueue: [], report: emptyReport };
  }

  // 2. Partition targetItemCount into category missions with rich non-repeating variants
  const nCats = chosenCats.length;
  const basePerCat = Math.max(4, Math.floor(blueprint.targetItemCount / nCats));
  const remainder = Math.max(0, blueprint.targetItemCount - basePerCat * nCats);

  const shuffledCats = rng.shuffle([...chosenCats]);
  const wave1Missions: MissionSpec[] = [];
  const wave2Missions: MissionSpec[] = [];
  const wave3Missions: MissionSpec[] = [];
  const spawnPool: ItemDef[] = [];

  for (let i = 0; i < shuffledCats.length; i++) {
    const cat = shuffledCats[i];
    const totalForCat = basePerCat + (i < remainder ? 1 : 0);

    // Split larger category pools into snappy 5-8 item waves kept far apart in the queue
    if (totalForCat >= 16) {
      const w1 = Math.floor(totalForCat / 3);
      const w2 = Math.floor((totalForCat - w1) / 2);
      const w3 = totalForCat - w1 - w2;
      wave1Missions.push({ categoryId: cat.id, target: w1 });
      wave2Missions.push({ categoryId: cat.id, target: w2 });
      wave3Missions.push({ categoryId: cat.id, target: w3 });
    } else if (totalForCat >= 10) {
      const w1 = Math.floor(totalForCat / 2);
      const w2 = totalForCat - w1;
      wave1Missions.push({ categoryId: cat.id, target: w1 });
      wave2Missions.push({ categoryId: cat.id, target: w2 });
    } else {
      wave1Missions.push({ categoryId: cat.id, target: totalForCat });
    }

    const variants = rng.shuffle([...cat.items]);
    for (let k = 0; k < totalForCat; k++) {
      spawnPool.push(variants[k % variants.length]);
    }
  }

  // Keep waves naturally separated across the mission queue
  rng.shuffle(wave1Missions);
  rng.shuffle(wave2Missions);
  rng.shuffle(wave3Missions);
  const missionQueue: MissionSpec[] = [...wave1Missions, ...wave2Missions, ...wave3Missions];

  // 3. Stratified organic clutter clusters covering EVERY zone & quadrant evenly (zero empty thirds!)
  const worldScale = blueprint.dioramaWorldSize.x / 1400;
  const zones = blueprint.zones;
  const clusters: Cluster[] = [];
  const subCols = 2;
  const subRows = 2;
  for (const z of zones) {
    let minX = z.polygon[0].x, maxX = z.polygon[0].x;
    let minY = z.polygon[0].y, maxY = z.polygon[0].y;
    for (const p of z.polygon) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
    const cellW = (maxX - minX) / subCols;
    const cellH = (maxY - minY) / subRows;
    for (let ry = 0; ry < subRows; ry++) {
      for (let rx = 0; rx < subCols; rx++) {
        let center: Vec2 | null = null;
        for (let attempt = 0; attempt < 16; attempt++) {
          const cx = minX + (rx + rng.range(0.18, 0.82)) * cellW;
          const cy = minY + (ry + rng.range(0.18, 0.82)) * cellH;
          if (pointInPolygon(cx, cy, z.polygon)) {
            center = { x: cx, y: cy };
            break;
          }
        }
        clusters.push({
          zone: z,
          center: center ?? randomPointInPolygon(z.polygon, rng),
          count: 0,
          radius: rng.range(110, 175) * worldScale,
        });
      }
    }
  }
  const clusterTotal = Math.max(clusters.length, blueprint.clusterCount);
  while (clusters.length < clusterTotal) {
    const z = pickWeightedZone(zones, rng);
    clusters.push({
      zone: z,
      center: randomPointInPolygon(z.polygon, rng),
      count: 0,
      radius: rng.range(115, 185) * worldScale,
    });
  }

  // 4. Mission-aware soft layer biasing (+/- 2.4 jitter creates natural 2-4 layer uncovering puzzles)
  const catFirstRank = new Map<string, number>();
  for (let mi = 0; mi < missionQueue.length; mi++) {
    const cid = missionQueue[mi].categoryId;
    if (!catFirstRank.has(cid)) catFirstRank.set(cid, mi);
  }

  const keyedPool = spawnPool.map((def) => {
    const rank = catFirstRank.get(def.categoryId) ?? missionQueue.length * 0.5;
    return { def, prio: -rank + rng.range(-2.4, 2.4) };
  });
  keyedPool.sort((a, b) => a.prio - b.prio);

  const items: SimItem[] = [];

  // 4b. Assign architectural surface anchors (shelves, café tables, draped chairs, market stalls,
  //     stone wall ledges) to matching items so props genuinely live IN the background scene!
  const anchorAssignments = new Map<number, (typeof blueprint.surfaceAnchors)[number]>();
  const availableAnchors = rng.shuffle([...(blueprint.surfaceAnchors ?? [])]);
  for (const anchor of availableAnchors) {
    // Pick a matching item from keyedPool (preferring upper-half priority so shelf/table items
    // feel prominently staged and fun to discover on the scenery!)
    let chosenIdx = -1;
    for (let idx = keyedPool.length - 1; idx >= 0; idx--) {
      if (anchorAssignments.has(idx)) continue;
      if (anchor.preferredCategories.includes(keyedPool[idx].def.categoryId)) {
        chosenIdx = idx;
        break;
      }
    }
    if (chosenIdx !== -1) {
      anchorAssignments.set(chosenIdx, anchor);
    }
  }

  const halfW = blueprint.dioramaWorldSize.x * 0.5;
  const halfH = blueprint.dioramaWorldSize.y * 0.5;

  for (let idx = 0; idx < keyedPool.length; idx++) {
    const idef = keyedPool[idx].def;
    const anchor = anchorAssignments.get(idx);

    if (anchor) {
      const jx = (anchor.jitterX ?? 0.008) * blueprint.dioramaWorldSize.x;
      const jy = (anchor.jitterY ?? 0.006) * blueprint.dioramaWorldSize.y;
      const ax = anchor.normX * blueprint.dioramaWorldSize.x - halfW + rng.range(-jx, jx);
      const ay = anchor.normY * blueprint.dioramaWorldSize.y - halfH + rng.range(-jy, jy);
      const maxTilt = anchor.maxTiltDeg ?? 6;
      const rotRad = (rng.range(-maxTilt, maxTilt) * Math.PI) / 180;
      const sc =
        blueprint.clutterScale *
        (anchor.scaleFactor ?? 0.84) *
        idef.baseScale *
        rng.range(0.95, 1.05);
      // Surface props sit crisply grounded at elevationLayer 0 with high local order
      const stackZ = idx * 2;
      items.push(createSimItem(idx + 1, idef, ax, ay, rotRad, sc, stackZ, 0));
      continue;
    }

    const cl = pickClusterForCategory(clusters, idef.categoryId, rng);
    const z = cl.zone;
    const localStackIdx = cl.count++;

    let bestPos: Vec2 = { ...cl.center };
    let bestScore = -1;
    const spread = cl.radius * (localStackIdx % 3 === 1 ? 0.72 : 1.15);

    for (let t = 0; t < 12; t++) {
      let cand: Vec2;
      if (rng.next() < 0.3) {
        cand = randomPointInPolygon(z.polygon, rng);
      } else {
        const angle = rng.range(0, Math.PI * 2);
        const dist = Math.sqrt(rng.next()) * spread;
        cand = {
          x: cl.center.x + Math.cos(angle) * dist,
          y: cl.center.y + Math.sin(angle) * dist * 0.65,
        };
      }
      if (!pointInPolygon(cand.x, cand.y, z.polygon)) continue;

      let minD = 9999;
      for (let pi = 0; pi < items.length; pi++) {
        const dx = cand.x - items[pi].x;
        const dy = cand.y - items[pi].y;
        const d = Math.hypot(dx, dy);
        if (d < minD) minD = d;
      }
      const sweetDist = 52 * worldScale;
      const minTarget = 46 * worldScale;
      const score = minD < minTarget ? minD : minTarget + (75 * worldScale - Math.abs(minD - sweetDist)) * 0.2;
      if (score > bestScore) {
        bestScore = score;
        bestPos = cand;
      }
    }

    const rotRad = (rng.range(-idef.maxTiltDeg, idef.maxTiltDeg) * Math.PI) / 180;
    const sc = blueprint.clutterScale * idef.baseScale * rng.range(0.92, 1.08);
    const stackZ = z.elevationLayer * 1000 + idx * 2;
    items.push(createSimItem(idx + 1, idef, bestPos.x, bestPos.y, rotRad, sc, stackZ, z.elevationLayer));
  }

  return {
    seedUsed: seedVal,
    attempts: 1,
    items,
    missionQueue,
    report: emptyReport,
  };
}

function permuteMissionQueue(origQueue: MissionSpec[], items: SimItem[], rng: SeededRNG): MissionSpec[] {
  const catExp = new Map<string, number>();
  const catCnt = new Map<string, number>();
  for (const s of items) {
    catExp.set(s.categoryId, (catExp.get(s.categoryId) ?? 0) + (1 - s.occlusionRatio));
    catCnt.set(s.categoryId, (catCnt.get(s.categoryId) ?? 0) + 1);
  }
  const scored = origQueue.map((m) => {
    const avg = (catExp.get(m.categoryId) ?? 0.5) / Math.max(1, catCnt.get(m.categoryId) ?? 1);
    return { mission: { ...m }, score: avg + rng.range(-0.35, 0.35) };
  });
  scored.sort((a, b) => b.score - a.score);
  return scored.map((e) => e.mission);
}

function pickWeightedZone(zones: PlacementZone[], rng: SeededRNG): PlacementZone {
  let total = 0;
  for (const z of zones) total += Math.max(0.1, z.weight);
  let roll = rng.next() * total;
  for (const z of zones) {
    roll -= Math.max(0.1, z.weight);
    if (roll <= 0) return z;
  }
  return zones[0];
}

function pickClusterForCategory(clusters: Cluster[], catId: string, rng: SeededRNG): Cluster {
  // Strong load-balancing ensures the ENTIRE panorama fills richly from wall to wall
  const weights: number[] = [];
  let total = 0;
  const randomMix = rng.next() < 0.25;
  for (const cl of clusters) {
    const aff = randomMix ? 1.0 : (cl.zone.categoryAffinities[catId] ?? 1.0);
    const penalty = 1.0 / (1.0 + cl.count * 0.58);
    const w = Math.max(0.04, aff * penalty);
    weights.push(w);
    total += w;
  }
  let roll = rng.next() * total;
  for (let i = 0; i < clusters.length; i++) {
    roll -= weights[i];
    if (roll <= 0) return clusters[i];
  }
  return clusters[0];
}

export function randomPointInPolygon(poly: Vec2[], rng: SeededRNG): Vec2 {
  let minX = poly[0].x, maxX = poly[0].x;
  let minY = poly[0].y, maxY = poly[0].y;
  let cx = 0, cy = 0;
  for (const p of poly) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
    cx += p.x;
    cy += p.y;
  }
  cx /= poly.length;
  cy /= poly.length;

  for (let i = 0; i < 40; i++) {
    const x = rng.range(minX, maxX);
    const y = rng.range(minY, maxY);
    if (pointInPolygon(x, y, poly)) return { x, y };
  }
  return { x: cx, y: cy };
}
