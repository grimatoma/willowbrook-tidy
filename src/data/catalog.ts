import type {
  CategoryDef,
  ItemDef,
  PlacementZone,
  RawCategoryManifest,
  SceneBlueprint,
  Vec2,
} from "./types";
import { buildAlphaMaskFromRaw } from "../engine/AlphaMask";

export const PAR_BANK_SLOTS = 5;

interface CategoryMeta {
  id: string;
  name: string;
  hint: string;
  color: string;
  exclusive: string[];
  scale: number;
  tilt: number;
}

export const CATEGORY_METAS: CategoryMeta[] = [
  {
    id: "hair_styling",
    name: "Hair Styling",
    hint: "Dryers, curlers, brushes, combs, clips, rollers & salon gear",
    color: "#E88AA4",
    exclusive: ["gardening_tools"],
    scale: 1.0,
    tilt: 24,
  },
  {
    id: "nail_care",
    name: "Nail Care",
    hint: "Nail polish bottles of all shapes, files, clippers, UV lamp & manicure tools",
    color: "#F08C7D",
    exclusive: [],
    scale: 0.9,
    tilt: 16,
  },
  {
    id: "makeup_vanity",
    name: "Makeup & Vanity",
    hint: "Lipsticks, palettes, mirrors, brushes, perfume & vanity essentials",
    color: "#C98BDB",
    exclusive: [],
    scale: 0.92,
    tilt: 20,
  },
  {
    id: "potted_plants",
    name: "Potted Plants",
    hint: "Succulents, flower pots, bouquets, bonsai, ferns & watering cans",
    color: "#6FB37A",
    exclusive: ["gardening_tools"],
    scale: 1.05,
    tilt: 10,
  },
  {
    id: "tea_cups",
    name: "Tea & Cups",
    hint: "Teacups, teapots, mugs, saucers, tea tins, kettles & honey jars",
    color: "#6FAED6",
    exclusive: ["coffee_gear"],
    scale: 0.96,
    tilt: 10,
  },
  {
    id: "baked_goods",
    name: "Baked Goods",
    hint: "Croissants, cupcakes, loaves, pastries, donuts, pies & cookies",
    color: "#E39D52",
    exclusive: [],
    scale: 0.95,
    tilt: 20,
  },
  {
    id: "baking_tools",
    name: "Baking Tools",
    hint: "Rolling pins, whisks, spatulas, tins, bowls, scales & oven mitts",
    color: "#D9765F",
    exclusive: [],
    scale: 1.04,
    tilt: 24,
  },
  {
    id: "coffee_gear",
    name: "Coffee Gear",
    hint: "Portafilters, French presses, moka pots, kettles, grinders & coffee cups",
    color: "#9A6B4C",
    exclusive: ["tea_cups"],
    scale: 1.0,
    tilt: 12,
  },
  {
    id: "fresh_fruit",
    name: "Fresh Fruit",
    hint: "Orchard apples, bananas, berries, citrus, grapes, peaches & melons",
    color: "#E56B6F",
    exclusive: [],
    scale: 0.92,
    tilt: 18,
  },
  {
    id: "gift_ribbons",
    name: "Gifts & Ribbons",
    hint: "Wrapped boxes, ribbons, bows, gift bags, twine, tags & wax seals",
    color: "#E07BA6",
    exclusive: [],
    scale: 0.96,
    tilt: 18,
  },
  {
    id: "picnic_linens",
    name: "Picnic & Linens",
    hint: "Baskets, folded napkins, blankets, aprons, thermos & market totes",
    color: "#63A89C",
    exclusive: [],
    scale: 1.08,
    tilt: 16,
  },
  {
    id: "art_stationery",
    name: "Art & Stationery",
    hint: "Pens, paintbrushes, watercolors, pencils, sketchbooks, rulers & ink",
    color: "#5C8FD6",
    exclusive: [],
    scale: 0.95,
    tilt: 26,
  },
  {
    id: "toys_plushies",
    name: "Toys & Plushies",
    hint: "Teddy bears, wooden trains, ducks, sailboats, yo-yos & vintage toys",
    color: "#F0B44C",
    exclusive: [],
    scale: 1.02,
    tilt: 14,
  },
  {
    id: "gardening_tools",
    name: "Gardening Tools",
    hint: "Trowels, pruning shears, gloves, seed packets, rakes & plant misters",
    color: "#6BA368",
    exclusive: ["potted_plants", "hair_styling"],
    scale: 1.02,
    tilt: 24,
  },
  {
    id: "hats_accessories",
    name: "Hats & Style",
    hint: "Sun hats, beanies, berets, scarves, sunglasses, satchels & watches",
    color: "#B87D63",
    exclusive: [],
    scale: 1.04,
    tilt: 18,
  },
  {
    id: "musical_instruments",
    name: "Music Gear",
    hint: "Ukuleles, tambourines, flutes, drums, maracas, bells & accordions",
    color: "#D48948",
    exclusive: [],
    scale: 1.04,
    tilt: 22,
  },
  {
    id: "lanterns_lighting",
    name: "Lanterns & Lights",
    hint: "Paper lanterns, oil lamps, candles, fairy lights, flashlights & matches",
    color: "#EB9E3E",
    exclusive: [],
    scale: 1.0,
    tilt: 10,
  },
  {
    id: "books_scrolls",
    name: "Books & Scrolls",
    hint: "Hardcover tomes, novels, scrolls, journals, atlases, letters & diaries",
    color: "#5D9E8A",
    exclusive: [],
    scale: 1.02,
    tilt: 22,
  },
];

function makeZone(
  zoneId: string,
  normPts: Array<[number, number]>,
  worldSize: Vec2,
  elevationLayer: number,
  weight: number,
  categoryAffinities: Record<string, number> = {}
): PlacementZone {
  const halfW = worldSize.x * 0.5;
  const halfH = worldSize.y * 0.5;
  const polygon: Vec2[] = normPts.map(([nx, ny]) => ({
    x: nx * worldSize.x - halfW,
    y: ny * worldSize.y - halfH,
  }));
  return { zoneId, polygon, elevationLayer, weight, categoryAffinities };
}

export function buildSceneBlueprints(assetBase = "./assets"): SceneBlueprint[] {
  const s1Size: Vec2 = { x: 1380, y: 1380 };
  const s2Size: Vec2 = { x: 1680, y: 1260 };
  const s3Size: Vec2 = { x: 2100, y: 1180 };

  return [
    {
      sceneId: "scene_1",
      sceneIndex: 0,
      title: "Mina's Beauty Parlor",
      subtitle: "Chapter 1 • Courtyard Cleanup",
      shopkeeperName: "Mina",
      defaultSeed: 1042,
      dioramaUrl: `${assetBase}/dioramas/scene1_parlor.webp`,
      dioramaEdgeColor: "#fbf0da",
      dioramaWorldSize: s1Size,
      mapPinNormalized: { x: 0.28, y: 0.57 },
      categoryIds: ["hair_styling", "nail_care", "makeup_vanity", "potted_plants", "tea_cups"],
      targetItemCount: 46,
      initialActiveMissions: 2,
      maxActiveMissions: 3,
      parTimeSeconds: 150,
      minBuriedRatio: 0.24,
      maxSolverPeakBank: 4,
      minSolverPeakBank: 0,
      clutterScale: 0.215,
      clusterCount: 8,
      zones: [
        makeZone(
          "courtyard_main",
          [[0.34, 0.59], [0.64, 0.46], [0.80, 0.56], [0.50, 0.70]],
          s1Size, 0, 2.8,
          { potted_plants: 1.6, tea_cups: 1.4, hair_styling: 1.2 }
        ),
        makeZone(
          "courtyard_left",
          [[0.23, 0.55], [0.32, 0.52], [0.43, 0.61], [0.33, 0.65]],
          s1Size, 0, 1.1,
          { potted_plants: 2.0, tea_cups: 1.3 }
        ),
        makeZone(
          "salon_porch",
          [[0.36, 0.52], [0.56, 0.43], [0.60, 0.46], [0.40, 0.56]],
          s1Size, 1, 1.5,
          { hair_styling: 2.5, nail_care: 2.4, makeup_vanity: 2.2 }
        ),
      ],
      introDialogue: [
        { speaker: "Mayor Fern", text: "Pip! Last night's autumn gust blew straight through Willowbrook right before the festival!" },
        { speaker: "Mina", text: "My entire salon burst onto the courtyard—hair dryers, nail polishes, teacups, all tangled in piles!" },
        { speaker: "Mina", text: "Match items to my category boxes up top. Tap any box for a peek guide, or park top blockers in your 5-slot Golf-Par Bank!" },
      ],
      midpointToast: 'Mina: "Ooh, I can finally see my cobblestone tiles again!"',
      outroDialogue: [
        { speaker: "Mina", text: "Spotless!! Every curler and nail polish bottle back in its rightful box!" },
        { speaker: "Mayor Fern", text: "Splendid work, Pip! Baker Bram is waving from the corner terrace—let's hurry over!" },
      ],
    },
    {
      sceneId: "scene_2",
      sceneIndex: 1,
      title: "Bram's Corner Bakery",
      subtitle: "Chapter 2 • Café Terrace Chaos",
      shopkeeperName: "Bram",
      defaultSeed: 2088,
      dioramaUrl: `${assetBase}/dioramas/scene2_bakery.webp`,
      dioramaEdgeColor: "#fcf5e2",
      dioramaWorldSize: s2Size,
      mapPinNormalized: { x: 0.72, y: 0.48 },
      categoryIds: [
        "baked_goods", "baking_tools", "coffee_gear", "fresh_fruit",
        "gift_ribbons", "picnic_linens", "potted_plants",
      ],
      targetItemCount: 74,
      initialActiveMissions: 3,
      maxActiveMissions: 3,
      parTimeSeconds: 240,
      minBuriedRatio: 0.3,
      maxSolverPeakBank: 5,
      minSolverPeakBank: 1,
      clutterScale: 0.195,
      clusterCount: 12,
      zones: [
        makeZone(
          "terrace_left",
          [[0.20, 0.55], [0.35, 0.49], [0.47, 0.61], [0.33, 0.69]],
          s2Size, 0, 1.8,
          { coffee_gear: 2.2, baked_goods: 1.8, picnic_linens: 1.5 }
        ),
        makeZone(
          "terrace_center",
          [[0.36, 0.62], [0.56, 0.53], [0.69, 0.64], [0.50, 0.79]],
          s2Size, 0, 2.5,
          { baked_goods: 2.0, fresh_fruit: 1.8, gift_ribbons: 1.8 }
        ),
        makeZone(
          "terrace_right",
          [[0.55, 0.54], [0.69, 0.47], [0.81, 0.58], [0.67, 0.67]],
          s2Size, 0, 1.8,
          { potted_plants: 2.0, picnic_linens: 1.8, baking_tools: 1.6 }
        ),
        makeZone(
          "counter_ledge",
          [[0.30, 0.46], [0.42, 0.52], [0.45, 0.50], [0.33, 0.44]],
          s2Size, 1, 1.0,
          { baking_tools: 2.6, coffee_gear: 2.4, baked_goods: 2.0 }
        ),
      ],
      introDialogue: [
        { speaker: "Bram", text: "Oh, Pip, thank goodness! The wind knocked over every pastry tray and coffee crate on the terrace!" },
        { speaker: "Bram", text: "Pan wide or tilt the 3D diorama in Tune if you want a closer angle—watch your Golf-Par Bank score as you dig!" },
      ],
      midpointToast: 'Bram: "That\'s the rhythm! Half the terrace is already gleaming!"',
      outroDialogue: [
        { speaker: "Bram", text: "Fresh croissants sorted, espresso gear saved, and not a crumb out of place!" },
        { speaker: "Mayor Fern", text: "Only one block left—Willowbrook Market Square! Clear the plaza and we can light the festival lanterns!" },
      ],
    },
    {
      sceneId: "scene_3",
      sceneIndex: 2,
      title: "Willowbrook Market Square",
      subtitle: "Chapter 3 • Festival Plaza Finale",
      shopkeeperName: "Mayor Fern",
      defaultSeed: 3133,
      dioramaUrl: `${assetBase}/dioramas/scene3_square.webp`,
      dioramaEdgeColor: "#fbe1bc",
      dioramaWorldSize: s3Size,
      mapPinNormalized: { x: 0.50, y: 0.29 },
      categoryIds: [
        "art_stationery", "toys_plushies", "gardening_tools", "hats_accessories",
        "musical_instruments", "lanterns_lighting", "books_scrolls", "baked_goods",
      ],
      targetItemCount: 104,
      initialActiveMissions: 3,
      maxActiveMissions: 3,
      parTimeSeconds: 330,
      minBuriedRatio: 0.34,
      maxSolverPeakBank: 5,
      minSolverPeakBank: 1,
      clutterScale: 0.185,
      clusterCount: 16,
      zones: [
        makeZone(
          "plaza_south_main",
          [[0.22, 0.59], [0.50, 0.44], [0.79, 0.59], [0.50, 0.83]],
          s3Size, 0, 3.6,
          { toys_plushies: 1.7, musical_instruments: 1.7, hats_accessories: 1.6, lanterns_lighting: 1.6 }
        ),
        makeZone(
          "plaza_west_stalls",
          [[0.23, 0.55], [0.44, 0.42], [0.51, 0.46], [0.33, 0.60]],
          s3Size, 0, 1.8,
          { art_stationery: 2.3, books_scrolls: 2.2, gardening_tools: 2.0 }
        ),
        makeZone(
          "plaza_east_stall",
          [[0.61, 0.45], [0.69, 0.42], [0.80, 0.55], [0.71, 0.60]],
          s3Size, 0, 1.6,
          { baked_goods: 2.4, lanterns_lighting: 2.0, hats_accessories: 1.8 }
        ),
        makeZone(
          "west_counter",
          [[0.22, 0.46], [0.29, 0.41], [0.31, 0.44], [0.24, 0.49]],
          s3Size, 1, 0.8,
          { gardening_tools: 2.5, art_stationery: 2.0 }
        ),
        makeZone(
          "east_counter",
          [[0.70, 0.42], [0.77, 0.48], [0.75, 0.50], [0.68, 0.44]],
          s3Size, 1, 0.8,
          { baked_goods: 2.5, books_scrolls: 2.0 }
        ),
      ],
      introDialogue: [
        { speaker: "Mayor Fern", text: "Here it is—Willowbrook Market Square! Every festival stall's wares collided right across the cobblestones." },
        { speaker: "Mayor Fern", text: "Pinch to zoom in on tight stacks, pan wide across the plaza, and bring Willowbrook back to life!" },
      ],
      midpointToast: 'Mayor Fern: "The fountain sparkles again—keep going, Pip!"',
      outroDialogue: [
        { speaker: "Mayor Fern", text: "You did it, Pip!! Willowbrook has never looked tidier—let the Autumn Market Festival begin!" },
        { speaker: "Mina & Bram", text: "Thank you for saving the town! Replay any chapter with Remix Clutter to chase an Eagle or Albatross score!" },
      ],
    },
  ];
}

export async function loadCategoryCatalog(
  loadJson: (catId: string) => Promise<RawCategoryManifest>,
  assetBase = "./assets"
): Promise<Map<string, CategoryDef>> {
  const map = new Map<string, CategoryDef>();
  await Promise.all(
    CATEGORY_METAS.map(async (meta) => {
      const manifest = await loadJson(meta.id);
      const sheetUrl = `${assetBase}/sprites/categories/${manifest.sheet}`;
      const items: ItemDef[] = manifest.items.map((raw) => {
        const [, , rw, rh] = raw.region;
        return {
          id: `${meta.id}_${String(raw.index + 1).padStart(2, "0")}`,
          displayName: raw.name,
          categoryId: meta.id,
          sheetFile: manifest.sheet,
          sheetWidth: manifest.width,
          sheetHeight: manifest.height,
          region: raw.region,
          baseScale: meta.scale,
          maxTiltDeg: meta.tilt,
          opaqueRatio: raw.opaque_ratio,
          isBulkyBlocker: raw.opaque_ratio >= 0.52,
          mask: buildAlphaMaskFromRaw(raw.mask, rw, rh),
        };
      });

      map.set(meta.id, {
        id: meta.id,
        displayName: meta.name,
        hintDescription: meta.hint,
        accentColor: meta.color,
        sheetUrl,
        exclusiveWith: meta.exclusive,
        items,
      });
    })
  );
  return map;
}

export function formatGolfScore(parScore: number): string {
  if (parScore === 0) return "E";
  return parScore > 0 ? `+${parScore}` : `${parScore}`;
}

export function getGolfTierName(parScore: number): string {
  if (parScore <= -5) return "Spotless Condor!";
  if (parScore <= -3) return "Albatross!";
  if (parScore === -2) return "Eagle!";
  if (parScore === -1) return "Birdie!";
  if (parScore === 0) return "Even Par";
  if (parScore === 1) return "Bogey (+1)";
  if (parScore === 2) return "Double Bogey (+2)";
  return `+${parScore} Over Par`;
}

export function formatTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, "0")}`;
}
