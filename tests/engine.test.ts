import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { BankManager } from "../src/core/BankManager";
import { MissionManager } from "../src/core/MissionManager";
import { buildSceneBlueprints, loadCategoryCatalog } from "../src/data/catalog";
import type { ItemDef, RawCategoryManifest } from "../src/data/types";
import { buildAlphaMaskFromBits } from "../src/engine/AlphaMask";
import { generateValidatedLevel } from "../src/engine/ClutterGenerator";
import {
  createSimItem,
  recomputeAllOcclusion,
  rebuildSimTransform,
} from "../src/engine/OcclusionEngine";

async function loadLocalCatalog() {
  const dir = resolve(process.cwd(), "public/assets/sprites/categories");
  return loadCategoryCatalog(async (catId) => {
    const raw = readFileSync(resolve(dir, `${catId}.json`), "utf-8");
    return JSON.parse(raw) as RawCategoryManifest;
  });
}

function makeSolidQuadrantItem(id: string, quad: "bl" | "tr"): ItemDef {
  const mw = 48;
  const mh = 48;
  const bits = new Uint8Array(Math.ceil((mw * mh) / 8));
  for (let y = 0; y < mh; y++) {
    for (let x = 0; x < mw; x++) {
      const solid =
        quad === "bl" ? y >= mh / 2 && x < mw / 2 : y < mh / 2 && x >= mw / 2;
      if (solid) {
        const idx = y * mw + x;
        bits[idx >> 3] |= 1 << (idx & 7);
      }
    }
  }
  return {
    id,
    displayName: id,
    categoryId: "test",
    sheetFile: "test.webp",
    sheetWidth: 64,
    sheetHeight: 64,
    region: [0, 0, 64, 64],
    baseScale: 1,
    maxTiltDeg: 0,
    opaqueRatio: 0.25,
    isBulkyBlocker: false,
    mask: buildAlphaMaskFromBits(mw, mh, 64, 64, bits),
  };
}

describe("Willowbrook Tidy 2.5D Engine", () => {
  it("loads all 18 category manifests (288 items) with valid baked alpha masks", async () => {
    const catalog = await loadLocalCatalog();
    expect(catalog.size).toBe(18);
    let total = 0;
    for (const cat of catalog.values()) {
      expect(cat.items.length).toBe(16);
      for (const item of cat.items) {
        expect(item.mask.opaqueCount).toBeGreaterThan(20);
        expect(item.mask.sampleCount).toBeGreaterThan(20);
        total++;
      }
    }
    expect(total).toBe(288);
  });

  it("computes true opaque-pixel occlusion strictly ignoring transparent sprite squares", () => {
    const defA = makeSolidQuadrantItem("a", "bl");
    const defB = makeSolidQuadrantItem("b", "tr");

    // 100% overlapping sprite squares at (0, 0), but 0% touching opaque pixels
    const simA = createSimItem(1, defA, 0, 0, 0, 1, 1, 0);
    const simB = createSimItem(2, defB, 0, 0, 0, 1, 2, 0);
    recomputeAllOcclusion([simA, simB]);
    expect(simA.occlusionRatio).toBe(0);

    // Shift B so its top-right 32x32 opaque block covers exactly half (16x32) of A's bottom-left 32x32 opaque block
    simB.x = -16;
    simB.y = 32;
    rebuildSimTransform(simB);
    recomputeAllOcclusion([simA, simB]);
    expect(Math.abs(simA.occlusionRatio - 0.5)).toBeLessThan(0.06);
  });

  it("tracks Peak Concurrent Golf-Par Bank with under-par scores & infinite expansion", () => {
    const bank = new BankManager();
    const dummy = makeSolidQuadrantItem("d", "bl");
    expect(bank.getParScore()).toBe(-5);

    for (let i = 0; i < 3; i++) bank.addItem(dummy);
    expect(bank.peakConcurrent).toBe(3);
    expect(bank.getParScore()).toBe(-2);

    bank.popMatchingOne("test");
    bank.popMatchingOne("test");
    expect(bank.items.length).toBe(1);
    expect(bank.getParScore()).toBe(-2); // peak preserved!

    for (let i = 0; i < 6; i++) bank.addItem(dummy);
    expect(bank.items.length).toBe(7);
    expect(bank.getParScore()).toBe(2); // +2 Double Bogey, never fails!
  });

  it("never displays duplicate category missions simultaneously", () => {
    const mm = new MissionManager();
    mm.setup(
      [
        { categoryId: "baked_goods", target: 2 },
        { categoryId: "baked_goods", target: 2 },
        { categoryId: "coffee_gear", target: 2 },
        { categoryId: "fresh_fruit", target: 2 },
        { categoryId: "coffee_gear", target: 2 },
      ],
      3,
      3
    );

    const assertNoDuplicates = () => {
      const cats = mm.activeMissions.map((m) => m.categoryId);
      expect(new Set(cats).size).toBe(cats.length);
    };

    assertNoDuplicates();
    let safety = 50;
    while (mm.activeMissions.length > 0 && safety-- > 0) {
      mm.recordDelivery(0);
      assertNoDuplicates();
    }
    expect(mm.totalItemsCollected).toBe(10);
  });

  it("generates 45/45 Par-5 solvable layouts across Chapters 1-3 at 30% occlusion", async () => {
    const catalog = await loadLocalCatalog();
    const scenes = buildSceneBlueprints();
    expect(scenes.length).toBe(3);

    for (const bp of scenes) {
      let passed = 0;
      let totalMs = 0;
      let maxPeak = 0;
      let avgBuried = 0;

      for (let si = 0; si < 15; si++) {
        const t0 = performance.now();
        const lvl = generateValidatedLevel(bp, catalog, bp.defaultSeed + si * 101, 0.3, 35);
        totalMs += performance.now() - t0;
        expect(lvl.report.clearable).toBe(true);
        expect(lvl.report.solverPeakBank).toBeLessThanOrEqual(5);
        passed++;
        maxPeak = Math.max(maxPeak, lvl.report.solverPeakBank);
        avgBuried += lvl.report.initialBuriedRatio;
      }

      console.log(
        `[Stress] ${bp.title}: ${passed}/15 Par-5 solvable (maxPeak=${maxPeak}, avgBuried=${Math.round(
          (avgBuried / 15) * 100
        )}%, avgGen=${(totalMs / 15).toFixed(1)}ms)`
      );
      expect(passed).toBe(15);
    }
  });
});
