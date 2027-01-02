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
    hint: "Succulents, flower pots, bouquets, bonsai, snake plants, ferns & herbs",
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
    hint: "Trowels, pruning shears, watering can, gloves, seed packets, rakes & misters",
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

export function getVersionTag(): string {
  const ver = typeof __APP_VERSION__ !== "undefined" ? __APP_VERSION__ : "0.4.0";
  const bid = typeof __BUILD_ID__ !== "undefined" ? __BUILD_ID__ : "dev";
  return `v${ver} (${bid})`;
}

export function getCacheBustQuery(): string {
  const bid = typeof __BUILD_ID__ !== "undefined" ? __BUILD_ID__ : "dev";
  return `?v=${encodeURIComponent(bid)}`;
}

export function buildSceneBlueprints(assetBase = "./assets"): SceneBlueprint[] {
  const q = getCacheBustQuery();
  const s1Size: Vec2 = { x: 2688, y: 1512 };
  const s2Size: Vec2 = { x: 2944, y: 1656 };
  const s3Size: Vec2 = { x: 3200, y: 1800 };

  return [
    {
      sceneId: "scene_1",
      sceneIndex: 0,
      title: "Mina's Beauty Parlor",
      subtitle: "Chapter 1 • Parlor & Patio",
      shopkeeperName: "Mina",
      twistType: "none",
      twistTitle: "Layered Stacking & Up Next",
      twistSummary: "Uncover buried salon props, watch Up Next, and keep your Golf-Par Bank ≤ 5!",
      defaultSeed: 1042,
      dioramaUrl: `${assetBase}/dioramas/scene1_parlor.webp${q}`,
      dioramaEdgeColor: "#e8d2b2",
      dioramaWorldSize: s1Size,
      mapPinNormalized: { x: 0.28, y: 0.57 },
      categoryIds: ["hair_styling", "nail_care", "makeup_vanity", "potted_plants", "tea_cups"],
      targetItemCount: 92,
      initialActiveMissions: 2,
      maxActiveMissions: 2,
      parTimeSeconds: 225,
      minBuriedRatio: 0.34,
      maxSolverPeakBank: 5,
      minSolverPeakBank: 0,
      clutterScale: 0.49,
      clusterCount: 16,
      zones: [
        makeZone(
          "parlor_hardwood",
          [[0.04, 0.36], [0.34, 0.36], [0.31, 0.94], [0.03, 0.94]],
          s1Size, 0, 2.5,
          { hair_styling: 2.3, nail_care: 2.2, makeup_vanity: 2.3, tea_cups: 1.3 }
        ),
        makeZone(
          "courtyard_center",
          [[0.34, 0.39], [0.68, 0.39], [0.67, 0.94], [0.32, 0.94]],
          s1Size, 0, 2.6,
          { tea_cups: 1.8, hair_styling: 1.6, nail_care: 1.6, potted_plants: 1.5, makeup_vanity: 1.5 }
        ),
        makeZone(
          "garden_patio_right",
          [[0.66, 0.39], [0.96, 0.39], [0.96, 0.94], [0.66, 0.94]],
          s1Size, 0, 2.5,
          { potted_plants: 2.5, tea_cups: 1.9, nail_care: 1.3 }
        ),
      ],
      surfaceAnchors: [
        // Long wooden vanity wall shelf under the mirror & windows
        { anchorId: "vanity_shelf_left", normX: 0.135, normY: 0.275, jitterX: 0.015, preferredCategories: ["nail_care", "makeup_vanity"], scaleFactor: 0.78, maxTiltDeg: 5 },
        { anchorId: "vanity_shelf_mid", normX: 0.215, normY: 0.272, jitterX: 0.015, preferredCategories: ["makeup_vanity", "hair_styling"], scaleFactor: 0.78, maxTiltDeg: 5 },
        { anchorId: "vanity_shelf_right", normX: 0.295, normY: 0.275, jitterX: 0.015, preferredCategories: ["nail_care", "potted_plants"], scaleFactor: 0.78, maxTiltDeg: 5 },
        // Woven parlor rug centerpiece
        { anchorId: "parlor_rug_left", normX: 0.155, normY: 0.455, jitterX: 0.02, jitterY: 0.02, preferredCategories: ["hair_styling", "makeup_vanity"], scaleFactor: 0.94, maxTiltDeg: 14 },
        { anchorId: "parlor_rug_right", normX: 0.245, normY: 0.455, jitterX: 0.02, jitterY: 0.02, preferredCategories: ["makeup_vanity", "nail_care"], scaleFactor: 0.94, maxTiltDeg: 14 },
        // Wooden courtyard bench beneath the striped awning
        { anchorId: "awning_bench_left", normX: 0.515, normY: 0.34, jitterX: 0.012, preferredCategories: ["tea_cups", "makeup_vanity"], scaleFactor: 0.84, maxTiltDeg: 6 },
        { anchorId: "awning_bench_right", normX: 0.575, normY: 0.34, jitterX: 0.012, preferredCategories: ["hair_styling", "tea_cups"], scaleFactor: 0.84, maxTiltDeg: 6 },
        // Stone garden wall ledges flanking the wooden gate
        { anchorId: "garden_wall_left", normX: 0.695, normY: 0.268, jitterX: 0.016, preferredCategories: ["potted_plants", "tea_cups"], scaleFactor: 0.78, maxTiltDeg: 5 },
        { anchorId: "garden_wall_right_a", normX: 0.885, normY: 0.272, jitterX: 0.014, preferredCategories: ["potted_plants"], scaleFactor: 0.78, maxTiltDeg: 5 },
        { anchorId: "garden_wall_right_b", normX: 0.945, normY: 0.275, jitterX: 0.012, preferredCategories: ["potted_plants", "tea_cups"], scaleFactor: 0.78, maxTiltDeg: 5 },
      ],
      introDialogue: [
        { speaker: "Mayor Fern", text: "Pip! Last night's autumn gust blew straight through Willowbrook right before the festival!" },
        { speaker: "Mina", text: "My parlor and courtyard are buried from wall to wall—swipe left and right to explore the whole patio!" },
        { speaker: "Mina", text: "Match items to my category boxes up top, and park top blockers in your 5-slot Golf-Par Bank!" },
      ],
      midpointToast: 'Mina: "Ooh, I can finally see my hardwood floor and cobblestones again!"',
      outroDialogue: [
        { speaker: "Mina", text: "Spotless!! Every curler and nail polish bottle back in its rightful box!" },
        { speaker: "Mayor Fern", text: "Splendid work, Pip! Baker Bram is waving from the bakery boulevard—let's hurry over!" },
      ],
    },
    {
      sceneId: "scene_2",
      sceneIndex: 1,
      title: "Bram's Corner Bakery",
      subtitle: "Chapter 2 • Café Boulevard",
      shopkeeperName: "Bram",
      twistType: "pastry_crates",
      twistTitle: "Sweeping Brooms & Buried Pastry Boxes",
      twistSummary: "Pastry Boxes are buried under clutter — dig them out or tap Sweeping Brooms to flip & reshuffle local piles for 0 Bank slots!",
      defaultSeed: 2088,
      dioramaUrl: `${assetBase}/dioramas/scene2_bakery.webp${q}`,
      dioramaEdgeColor: "#e6d2b6",
      dioramaWorldSize: s2Size,
      mapPinNormalized: { x: 0.72, y: 0.48 },
      categoryIds: [
        "baked_goods", "baking_tools", "coffee_gear", "fresh_fruit",
        "gift_ribbons", "picnic_linens", "potted_plants",
      ],
      targetItemCount: 118,
      initialActiveMissions: 2,
      maxActiveMissions: 2,
      parTimeSeconds: 295,
      minBuriedRatio: 0.35,
      maxSolverPeakBank: 5,
      minSolverPeakBank: 1,
      clutterScale: 0.48,
      clusterCount: 18,
      zones: [
        makeZone(
          "boulevard_west",
          [[0.03, 0.35], [0.36, 0.35], [0.36, 0.94], [0.03, 0.94]],
          s2Size, 0, 2.6,
          { baked_goods: 2.2, baking_tools: 2.3, coffee_gear: 2.1, fresh_fruit: 1.4 }
        ),
        makeZone(
          "boulevard_center",
          [[0.34, 0.35], [0.68, 0.35], [0.68, 0.94], [0.34, 0.94]],
          s2Size, 0, 2.6,
          { baked_goods: 1.9, fresh_fruit: 2.0, gift_ribbons: 2.0, picnic_linens: 1.8 }
        ),
        makeZone(
          "boulevard_east",
          [[0.66, 0.35], [0.97, 0.35], [0.97, 0.94], [0.66, 0.94]],
          s2Size, 0, 2.6,
          { potted_plants: 2.4, picnic_linens: 2.1, coffee_gear: 1.8, fresh_fruit: 1.8 }
        ),
      ],
      surfaceAnchors: [
        // Outdoor bakery counter under the red-and-white awning
        { anchorId: "bakery_counter_left", normX: 0.135, normY: 0.215, jitterX: 0.015, preferredCategories: ["baked_goods", "coffee_gear"], scaleFactor: 0.78, maxTiltDeg: 5 },
        { anchorId: "bakery_counter_mid", normX: 0.205, normY: 0.215, jitterX: 0.015, preferredCategories: ["baked_goods", "baking_tools"], scaleFactor: 0.78, maxTiltDeg: 5 },
        // Round wooden café tabletops (coffee, pastries, fruit plated right on the tables!)
        { anchorId: "cafe_table_nw_a", normX: 0.15, normY: 0.535, jitterX: 0.014, preferredCategories: ["coffee_gear", "baked_goods"], scaleFactor: 0.86, maxTiltDeg: 7 },
        { anchorId: "cafe_table_nw_b", normX: 0.185, normY: 0.545, jitterX: 0.012, preferredCategories: ["baked_goods", "fresh_fruit"], scaleFactor: 0.84, maxTiltDeg: 7 },
        { anchorId: "cafe_table_sw_a", normX: 0.315, normY: 0.765, jitterX: 0.014, preferredCategories: ["baked_goods", "coffee_gear"], scaleFactor: 0.88, maxTiltDeg: 7 },
        { anchorId: "cafe_table_sw_b", normX: 0.35, normY: 0.775, jitterX: 0.012, preferredCategories: ["gift_ribbons", "fresh_fruit"], scaleFactor: 0.86, maxTiltDeg: 7 },
        { anchorId: "cafe_table_ne_a", normX: 0.66, normY: 0.525, jitterX: 0.014, preferredCategories: ["coffee_gear", "baked_goods"], scaleFactor: 0.86, maxTiltDeg: 7 },
        { anchorId: "cafe_table_ne_b", normX: 0.695, normY: 0.535, jitterX: 0.012, preferredCategories: ["fresh_fruit", "gift_ribbons"], scaleFactor: 0.84, maxTiltDeg: 7 },
        { anchorId: "cafe_table_se_a", normX: 0.82, normY: 0.755, jitterX: 0.014, preferredCategories: ["baked_goods", "coffee_gear"], scaleFactor: 0.88, maxTiltDeg: 7 },
        { anchorId: "cafe_table_se_b", normX: 0.855, normY: 0.765, jitterX: 0.012, preferredCategories: ["fresh_fruit", "potted_plants"], scaleFactor: 0.86, maxTiltDeg: 7 },
        // Wooden café chair backs & seats (linens, napkins & aprons draped naturally on chairs!)
        { anchorId: "chair_drape_nw", normX: 0.112, normY: 0.505, jitterX: 0.006, preferredCategories: ["picnic_linens", "gift_ribbons"], scaleFactor: 0.76, maxTiltDeg: 9, draped: true },
        { anchorId: "chair_drape_sw", normX: 0.275, normY: 0.745, jitterX: 0.006, preferredCategories: ["picnic_linens"], scaleFactor: 0.78, maxTiltDeg: 9, draped: true },
        { anchorId: "chair_drape_ne", normX: 0.732, normY: 0.502, jitterX: 0.006, preferredCategories: ["picnic_linens", "gift_ribbons"], scaleFactor: 0.76, maxTiltDeg: 9, draped: true },
        { anchorId: "chair_drape_se", normX: 0.888, normY: 0.722, jitterX: 0.006, preferredCategories: ["picnic_linens"], scaleFactor: 0.78, maxTiltDeg: 9, draped: true },
        // Brick garden planter wall ledge on the east terrace
        { anchorId: "terrace_wall_a", normX: 0.765, normY: 0.245, jitterX: 0.016, preferredCategories: ["potted_plants"], scaleFactor: 0.76, maxTiltDeg: 5 },
        { anchorId: "terrace_wall_b", normX: 0.915, normY: 0.245, jitterX: 0.016, preferredCategories: ["potted_plants", "fresh_fruit"], scaleFactor: 0.76, maxTiltDeg: 5 },
      ],
      introDialogue: [
        { speaker: "Bram", text: "Oh, Pip, thank goodness! The wind scattered every pastry tray and coffee crate across the whole boulevard!" },
        { speaker: "Bram", text: "Swipe left and right across the café tables—and watch your Golf-Par Bank score as you dig through the stacks!" },
      ],
      midpointToast: 'Bram: "That\'s the rhythm! Half the boulevard is already gleaming!"',
      outroDialogue: [
        { speaker: "Bram", text: "Fresh croissants sorted, espresso gear saved, and not a crumb out of place!" },
        { speaker: "Mayor Fern", text: "Only one block left—Willowbrook Market Promenade! Clear the square and we can light the festival lanterns!" },
      ],
    },
    {
      sceneId: "scene_3",
      sceneIndex: 2,
      title: "Willowbrook Market Square",
      subtitle: "Chapter 3 • Festival Promenade",
      shopkeeperName: "Mayor Fern",
      twistType: "autumn_leaves",
      twistTitle: "Leaf Piles, Buried Keys/Chests & Brooms",
      twistSummary: "Sweep Autumn Leaf Piles to reveal buried Golden Keys, dig out Locked Chests, and tap Brooms to flip stubborn stacks!",
      defaultSeed: 3133,
      dioramaUrl: `${assetBase}/dioramas/scene3_square.webp${q}`,
      dioramaEdgeColor: "#e8cca7",
      dioramaWorldSize: s3Size,
      mapPinNormalized: { x: 0.50, y: 0.29 },
      categoryIds: [
        "art_stationery", "toys_plushies", "gardening_tools", "hats_accessories",
        "musical_instruments", "lanterns_lighting", "books_scrolls", "baked_goods",
      ],
      targetItemCount: 144,
      initialActiveMissions: 2,
      maxActiveMissions: 2,
      parTimeSeconds: 380,
      minBuriedRatio: 0.36,
      maxSolverPeakBank: 5,
      minSolverPeakBank: 1,
      clutterScale: 0.49,
      clusterCount: 20,
      zones: [
        makeZone(
          "promenade_west",
          [[0.03, 0.31], [0.35, 0.31], [0.35, 0.94], [0.03, 0.94]],
          s3Size, 0, 2.8,
          { gardening_tools: 2.3, art_stationery: 2.2, books_scrolls: 2.1, toys_plushies: 1.5 }
        ),
        makeZone(
          "promenade_center",
          [[0.33, 0.32], [0.67, 0.32], [0.67, 0.94], [0.33, 0.94]],
          s3Size, 0, 2.8,
          { toys_plushies: 2.0, musical_instruments: 2.0, lanterns_lighting: 2.0, hats_accessories: 1.8 }
        ),
        makeZone(
          "promenade_east",
          [[0.65, 0.31], [0.97, 0.31], [0.97, 0.94], [0.65, 0.94]],
          s3Size, 0, 2.8,
          { baked_goods: 2.3, hats_accessories: 2.1, lanterns_lighting: 2.0, musical_instruments: 1.9 }
        ),
      ],
      surfaceAnchors: [
        // Green-striped West Stall counter (gardening & books)
        { anchorId: "stall_green_a", normX: 0.095, normY: 0.228, jitterX: 0.012, preferredCategories: ["gardening_tools", "books_scrolls"], scaleFactor: 0.78, maxTiltDeg: 6 },
        { anchorId: "stall_green_b", normX: 0.145, normY: 0.228, jitterX: 0.012, preferredCategories: ["books_scrolls", "art_stationery"], scaleFactor: 0.78, maxTiltDeg: 6 },
        // Yellow-striped Mid-West Stall counter (toys & music)
        { anchorId: "stall_yellow_a", normX: 0.305, normY: 0.228, jitterX: 0.012, preferredCategories: ["toys_plushies", "musical_instruments"], scaleFactor: 0.78, maxTiltDeg: 6 },
        { anchorId: "stall_yellow_b", normX: 0.355, normY: 0.228, jitterX: 0.012, preferredCategories: ["musical_instruments", "art_stationery"], scaleFactor: 0.78, maxTiltDeg: 6 },
        // Central stone fountain rim (toys & glowing lanterns perched along the fountain basin!)
        { anchorId: "fountain_rim_left", normX: 0.462, normY: 0.275, jitterX: 0.008, preferredCategories: ["lanterns_lighting", "toys_plushies"], scaleFactor: 0.74, maxTiltDeg: 6 },
        { anchorId: "fountain_rim_right", normX: 0.538, normY: 0.275, jitterX: 0.008, preferredCategories: ["lanterns_lighting", "toys_plushies"], scaleFactor: 0.74, maxTiltDeg: 6 },
        // Coral-striped Mid-East Stall counter (baked goods & hats)
        { anchorId: "stall_coral_a", normX: 0.645, normY: 0.228, jitterX: 0.012, preferredCategories: ["baked_goods", "hats_accessories"], scaleFactor: 0.78, maxTiltDeg: 6 },
        { anchorId: "stall_coral_b", normX: 0.695, normY: 0.228, jitterX: 0.012, preferredCategories: ["hats_accessories", "baked_goods"], scaleFactor: 0.78, maxTiltDeg: 6 },
        // Blue-striped East Stall counter (lanterns & art)
        { anchorId: "stall_blue_a", normX: 0.855, normY: 0.228, jitterX: 0.012, preferredCategories: ["lanterns_lighting", "art_stationery"], scaleFactor: 0.78, maxTiltDeg: 6 },
        { anchorId: "stall_blue_b", normX: 0.905, normY: 0.228, jitterX: 0.012, preferredCategories: ["books_scrolls", "lanterns_lighting"], scaleFactor: 0.78, maxTiltDeg: 6 },
      ],
      introDialogue: [
        { speaker: "Mayor Fern", text: "Here it is—Willowbrook Market Promenade! All four festival stalls spilled straight across the cobblestones." },
        { speaker: "Mayor Fern", text: "Scroll wide across the stalls, zoom in on dense stacks, and bring Willowbrook back to life!" },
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
  const q = getCacheBustQuery();
  await Promise.all(
    CATEGORY_METAS.map(async (meta) => {
      const manifest = await loadJson(meta.id);
      const sheetUrl = `${assetBase}/sprites/categories/${manifest.sheet}${q}`;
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
