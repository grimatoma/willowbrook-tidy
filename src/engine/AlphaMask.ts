import type { AlphaMaskData, RawMaskJson } from "../data/types";

const MAX_SAMPLES = 128;

function decodeBase64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

export function buildAlphaMaskFromRaw(
  raw: RawMaskJson,
  texW: number,
  texH: number
): AlphaMaskData {
  const bits = decodeBase64ToBytes(raw.bitsB64);
  return buildAlphaMaskFromBits(raw.mw, raw.mh, texW, texH, bits);
}

export function buildAlphaMaskFromBits(
  mw: number,
  mh: number,
  texW: number,
  texH: number,
  bits: Uint8Array
): AlphaMaskData {
  const opaqueX: number[] = [];
  const opaqueY: number[] = [];

  for (let y = 0; y < mh; y++) {
    const row = y * mw;
    for (let x = 0; x < mw; x++) {
      const idx = row + x;
      if ((bits[idx >> 3] & (1 << (idx & 7))) !== 0) {
        opaqueX.push(x);
        opaqueY.push(y);
      }
    }
  }

  const opaqueCount = opaqueX.length;
  const sampleCount = Math.min(MAX_SAMPLES, opaqueCount);
  const samplesX = new Float32Array(sampleCount);
  const samplesY = new Float32Array(sampleCount);

  if (sampleCount > 0) {
    const step = opaqueCount / sampleCount;
    const halfW = texW * 0.5;
    const halfH = texH * 0.5;
    for (let i = 0; i < sampleCount; i++) {
      const srcIdx = Math.min(opaqueCount - 1, Math.floor(i * step));
      const u = (opaqueX[srcIdx] + 0.5) / mw;
      const v = (opaqueY[srcIdx] + 0.5) / mh;
      samplesX[i] = u * texW - halfW;
      samplesY[i] = v * texH - halfH;
    }
  }

  return {
    mw,
    mh,
    texW,
    texH,
    opaqueCount,
    bits,
    samplesX,
    samplesY,
    sampleCount,
  };
}

/**
 * Checks whether centered sprite-pixel coordinate (lx, ly) hits an actual
 * non-transparent pixel of the sprite (strictly ignoring transparent square padding).
 */
export function isLocalPointOpaque(mask: AlphaMaskData, lx: number, ly: number): boolean {
  const u = (lx + mask.texW * 0.5) / mask.texW;
  const v = (ly + mask.texH * 0.5) / mask.texH;
  if (u < 0 || u >= 1 || v < 0 || v >= 1) return false;
  const mx = Math.min(mask.mw - 1, Math.max(0, Math.floor(u * mask.mw)));
  const my = Math.min(mask.mh - 1, Math.max(0, Math.floor(v * mask.mh)));
  const idx = my * mask.mw + mx;
  return (mask.bits[idx >> 3] & (1 << (idx & 7))) !== 0;
}
