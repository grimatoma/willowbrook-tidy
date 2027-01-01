import type { ItemDef } from "../data/types";

const imgCache = new Map<string, Promise<HTMLImageElement>>();
const thumbDataUrlCache = new Map<string, string>();

function loadHtmlImage(url: string): Promise<HTMLImageElement> {
  const existing = imgCache.get(url);
  if (existing) return existing;
  const p = new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = url;
  });
  imgCache.set(url, p);
  return p;
}

/**
 * Renders a crisp transparent cropped icon data URL from the shared 2048x2048 WebP category
 * sprite sheet for use inside HTML Mission Boxes, Bank Slots, Category Peek cards, and flying sprites.
 */
export async function getItemIconUrl(item: ItemDef, sheetUrl: string): Promise<string> {
  const cached = thumbDataUrlCache.get(item.id);
  if (cached) return cached;

  const img = await loadHtmlImage(sheetUrl);
  const [rx, ry, rw, rh] = item.region;
  const maxDim = 144;
  const scale = Math.min(1, maxDim / Math.max(rw, rh));
  const dw = Math.max(1, Math.round(rw * scale));
  const dh = Math.max(1, Math.round(rh * scale));

  const canvas = document.createElement("canvas");
  canvas.width = maxDim;
  canvas.height = maxDim;
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, maxDim, maxDim);
  const ox = Math.floor((maxDim - dw) / 2);
  const oy = Math.floor((maxDim - dh) / 2);
  ctx.drawImage(img, rx, ry, rw, rh, ox, oy, dw, dh);

  const url = canvas.toDataURL("image/png");
  thumbDataUrlCache.set(item.id, url);
  return url;
}

export function createItemIconImg(item: ItemDef, sheetUrl: string, className = ""): HTMLImageElement {
  const el = document.createElement("img");
  el.alt = item.displayName;
  el.draggable = false;
  if (className) el.className = className;
  const cached = thumbDataUrlCache.get(item.id);
  if (cached) {
    el.src = cached;
  } else {
    getItemIconUrl(item, sheetUrl)
      .then((url) => {
        el.src = url;
      })
      .catch(() => {});
  }
  return el;
}
