import { buildAlphaMaskFromRaw } from "./AlphaMask";
import { getCacheBustQuery } from "../data/catalog";
import type { ItemDef, RawCategoryManifest } from "../data/types";

export interface SpecialAssetBundle {
  pastryBox: ItemDef;
  cakeCloche: ItemDef;
  leafPileA: ItemDef;
  leafPileB: ItemDef;
  goldenKey: ItemDef;
  lockbox: ItemDef;
  twistsSheetUrl: string;
  relicsSheetUrl: string;
  lockboxSheetUrl: string;
}

function buildDefsFromManifest(
  manifest: RawCategoryManifest,
  categoryId: string,
  baseScale = 1.0
): ItemDef[] {
  return manifest.items.map((raw) => {
    const [, , rw, rh] = raw.region;
    return {
      id: `${categoryId}_${String(raw.index + 1).padStart(2, "0")}`,
      displayName: raw.name,
      categoryId,
      sheetFile: manifest.sheet,
      sheetWidth: manifest.width,
      sheetHeight: manifest.height,
      region: raw.region,
      baseScale,
      maxTiltDeg: 8,
      opaqueRatio: raw.opaque_ratio,
      isBulkyBlocker: true,
      mask: buildAlphaMaskFromRaw(raw.mask, rw, rh),
    };
  });
}

let cachedPromise: Promise<SpecialAssetBundle> | null = null;

export function loadSpecialAssets(assetBase = "./assets"): Promise<SpecialAssetBundle> {
  if (cachedPromise) return cachedPromise;
  const q = getCacheBustQuery();
  const base = `${assetBase}/sprites/specials`;

  cachedPromise = (async () => {
    const [twistsRes, relicsRes, lockboxRes] = await Promise.all([
      fetch(`${base}/twists.json${q}`),
      fetch(`${base}/relics.json${q}`),
      fetch(`${base}/lockbox.json${q}`),
    ]);
    if (!twistsRes.ok || !relicsRes.ok || !lockboxRes.ok) {
      throw new Error("Failed to load special twist asset manifests");
    }
    const [twistsMan, relicsMan, lockboxMan] = (await Promise.all([
      twistsRes.json(),
      relicsRes.json(),
      lockboxRes.json(),
    ])) as [RawCategoryManifest, RawCategoryManifest, RawCategoryManifest];

    const twistDefs = buildDefsFromManifest(twistsMan, "__twist__", 1.0);
    const relicDefs = buildDefsFromManifest(relicsMan, "__relic__", 0.92);
    const lockboxDefs = buildDefsFromManifest(lockboxMan, "__lockbox__", 1.0);

    return {
      pastryBox: twistDefs[0],
      cakeCloche: twistDefs[1],
      leafPileA: twistDefs[2],
      leafPileB: twistDefs[3],
      goldenKey: relicDefs[0],
      lockbox: lockboxDefs[0],
      twistsSheetUrl: `${base}/${twistsMan.sheet}${q}`,
      relicsSheetUrl: `${base}/${relicsMan.sheet}${q}`,
      lockboxSheetUrl: `${base}/${lockboxMan.sheet}${q}`,
    };
  })();

  return cachedPromise;
}
