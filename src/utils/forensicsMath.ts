import { ForensicFilterSettings, Point2D, RulerCalibration } from '../types/forensics';

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

/**
 * Computes Error Level Analysis (ELA) pixel buffer from original RGBA vs JPEG-recompressed RGBA.
 */
export function computeElaDiffBuffer(
  origPixels: Uint8ClampedArray,
  recompressedPixels: Uint8ClampedArray,
  gain = 20
): Uint8ClampedArray {
  const len = Math.min(origPixels.length, recompressedPixels.length);
  const out = new Uint8ClampedArray(len);

  for (let i = 0; i < len; i += 4) {
    const dr = Math.abs(origPixels[i] - recompressedPixels[i]) * gain;
    const dg = Math.abs(origPixels[i + 1] - recompressedPixels[i + 1]) * gain;
    const db = Math.abs(origPixels[i + 2] - recompressedPixels[i + 2]) * gain;
    out[i] = clampByte(dr);
    out[i + 1] = clampByte(dg);
    out[i + 2] = clampByte(db);
    out[i + 3] = origPixels[i + 3];
  }
  return out;
}

/**
 * Computes amplified pixel-difference heatmap between two RGBA buffers (for A/B comparator).
 */
export function computeDifferenceHeatmap(
  pixelsA: Uint8ClampedArray,
  pixelsB: Uint8ClampedArray,
  gain = 6
): { pixels: Uint8ClampedArray; diffPercent: number } {
  const len = Math.min(pixelsA.length, pixelsB.length);
  const out = new Uint8ClampedArray(len);
  let changedPixels = 0;
  const totalPixels = Math.max(1, len / 4);

  for (let i = 0; i < len; i += 4) {
    const dr = Math.abs(pixelsA[i] - pixelsB[i]);
    const dg = Math.abs(pixelsA[i + 1] - pixelsB[i + 1]);
    const db = Math.abs(pixelsA[i + 2] - pixelsB[i + 2]);
    const mag = (dr + dg + db) / 3;
    if (mag > 4) changedPixels++;

    const amp = clampByte(mag * gain);
    // Thermal amber-to-crimson ramp on dark background
    if (amp < 12) {
      out[i] = 10;
      out[i + 1] = 14;
      out[i + 2] = 20;
    } else if (amp < 128) {
      out[i] = clampByte(amp * 1.9);
      out[i + 1] = clampByte(amp * 1.1);
      out[i + 2] = 20;
    } else {
      out[i] = 255;
      out[i + 1] = clampByte(255 - (amp - 128) * 1.7);
      out[i + 2] = clampByte((amp - 128) * 0.6);
    }
    out[i + 3] = 255;
  }

  return {
    pixels: out,
    diffPercent: Number(((changedPixels / totalPixels) * 100).toFixed(2)),
  };
}

/**
 * Applies Sobel edge detection to surface faint erased text, indentations, or splice seams.
 */
export function computeSobelEdges(
  src: Uint8ClampedArray,
  width: number,
  height: number
): Uint8ClampedArray {
  const gray = new Float32Array(width * height);
  for (let i = 0, p = 0; i < src.length; i += 4, p++) {
    gray[p] = 0.299 * src[i] + 0.587 * src[i + 1] + 0.114 * src[i + 2];
  }

  const out = new Uint8ClampedArray(src.length);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const idx = y * width + x;
      const gx =
        -gray[idx - width - 1] +
        gray[idx - width + 1] -
        2 * gray[idx - 1] +
        2 * gray[idx + 1] -
        gray[idx + width - 1] +
        gray[idx + width + 1];

      const gy =
        -gray[idx - width - 1] -
        2 * gray[idx - width] -
        gray[idx - width + 1] +
        gray[idx + width - 1] +
        2 * gray[idx + width] +
        gray[idx + width + 1];

      const mag = clampByte(Math.sqrt(gx * gx + gy * gy) * 1.25);
      const o = idx * 4;
      out[o] = mag;
      out[o + 1] = clampByte(mag * 0.92);
      out[o + 2] = clampByte(mag * 0.7);
      out[o + 3] = src[o + 3];
    }
  }
  return out;
}

/**
 * Luminance histogram equalization (reveals clues buried in deep shadows or blown highlights).
 */
export function computeHistogramEqualization(src: Uint8ClampedArray): Uint8ClampedArray {
  const hist = new Uint32Array(256);
  const totalPixels = Math.max(1, src.length / 4);

  for (let i = 0; i < src.length; i += 4) {
    const lum = clampByte(0.299 * src[i] + 0.587 * src[i + 1] + 0.114 * src[i + 2]);
    hist[lum]++;
  }

  const cdf = new Uint32Array(256);
  let running = 0;
  let cdfMin = 0;
  for (let i = 0; i < 256; i++) {
    running += hist[i];
    cdf[i] = running;
    if (cdfMin === 0 && running > 0) cdfMin = running;
  }

  const lut = new Uint8ClampedArray(256);
  const denom = Math.max(1, totalPixels - cdfMin);
  for (let i = 0; i < 256; i++) {
    lut[i] = clampByte(((cdf[i] - cdfMin) / denom) * 255);
  }

  const out = new Uint8ClampedArray(src.length);
  for (let i = 0; i < src.length; i += 4) {
    const lum = Math.max(1, 0.299 * src[i] + 0.587 * src[i + 1] + 0.114 * src[i + 2]);
    const targetLum = lut[clampByte(lum)];
    const ratio = targetLum / lum;
    out[i] = clampByte(src[i] * ratio);
    out[i + 1] = clampByte(src[i + 1] * ratio);
    out[i + 2] = clampByte(src[i + 2] * ratio);
    out[i + 3] = src[i + 3];
  }
  return out;
}

/**
 * Extracts a single bit-plane (0 = LSB .. 7 = MSB) from an RGBA buffer.
 */
export function computeBitPlaneBuffer(
  src: Uint8ClampedArray,
  channel: 'rgb' | 'r' | 'g' | 'b',
  bitIndex: number
): Uint8ClampedArray {
  const bit = Math.max(0, Math.min(7, Math.floor(bitIndex)));
  const mask = 1 << bit;
  const out = new Uint8ClampedArray(src.length);

  for (let i = 0; i < src.length; i += 4) {
    if (channel === 'rgb') {
      out[i] = (src[i] & mask) ? 255 : 0;
      out[i + 1] = (src[i + 1] & mask) ? 255 : 0;
      out[i + 2] = (src[i + 2] & mask) ? 255 : 0;
    } else {
      const chOffset = channel === 'r' ? 0 : channel === 'g' ? 1 : 2;
      const on = (src[i + chOffset] & mask) ? 255 : 0;
      out[i] = on;
      out[i + 1] = on;
      out[i + 2] = on;
    }
    out[i + 3] = src[i + 3];
  }
  return out;
}

/**
 * Encodes an ASCII clue message into the least-significant bits of RGB channels (with null terminator).
 */
export function encodeLsbMessage(rgba: Uint8ClampedArray, message: string): Uint8ClampedArray {
  const out = new Uint8ClampedArray(rgba);
  const payload = `${message}\0`;
  let bitCursor = 0;
  const totalBits = payload.length * 8;

  for (let i = 0; i < out.length && bitCursor < totalBits; i += 4) {
    for (let c = 0; c < 3 && bitCursor < totalBits; c++) {
      const charCode = payload.charCodeAt(Math.floor(bitCursor / 8)) & 0xff;
      const bitPos = 7 - (bitCursor % 8);
      const bitVal = (charCode >> bitPos) & 1;
      out[i + c] = (out[i + c] & 0xfe) | bitVal;
      bitCursor++;
    }
  }
  return out;
}

/**
 * Scans LSB bit-stream from RGBA pixels for hidden printable ASCII strings.
 */
export function extractLsbStrings(
  rgba: Uint8ClampedArray,
  minLen = 6,
  maxBytesToScan = 4096
): string[] {
  const decodedChars: number[] = [];
  let currentByte = 0;
  let bitCount = 0;

  for (let i = 0; i < rgba.length && decodedChars.length < maxBytesToScan; i += 4) {
    for (let c = 0; c < 3 && decodedChars.length < maxBytesToScan; c++) {
      currentByte = (currentByte << 1) | (rgba[i + c] & 1);
      bitCount++;
      if (bitCount === 8) {
        decodedChars.push(currentByte);
        currentByte = 0;
        bitCount = 0;
      }
    }
  }

  const results: string[] = [];
  const seen = new Set<string>();
  let run = '';

  const flush = () => {
    const trimmed = run.trim();
    if (trimmed.length >= minLen && /[A-Za-z0-9]{4,}/.test(trimmed) && !seen.has(trimmed)) {
      seen.add(trimmed);
      results.push(trimmed.slice(0, 140));
    }
    run = '';
  };

  for (const byte of decodedChars) {
    if (byte >= 32 && byte <= 126) {
      run += String.fromCharCode(byte);
    } else {
      flush();
      if (results.length >= 10) break;
    }
  }
  flush();
  return results;
}

/**
 * Estimates Shannon entropy of LSB channel (near 1.0 suggests encrypted/random stego payload or noise).
 */
export function computeLsbEntropy(rgba: Uint8ClampedArray): number {
  let ones = 0;
  let total = 0;
  const step = Math.max(4, Math.floor(rgba.length / 40000) * 4);
  for (let i = 0; i < rgba.length; i += step) {
    ones += (rgba[i] & 1) + (rgba[i + 1] & 1) + (rgba[i + 2] & 1);
    total += 3;
  }
  if (total === 0) return 0;
  const p1 = ones / total;
  const p0 = 1 - p1;
  const h =
    (p1 > 0 ? -p1 * Math.log2(p1) : 0) + (p0 > 0 ? -p0 * Math.log2(p0) : 0);
  return Number(h.toFixed(4));
}

/**
 * Highlights all pixels matching a target RGB color within Euclidean tolerance (Clue Color Matcher).
 */
export function computeColorMatchMask(
  src: Uint8ClampedArray,
  target: { r: number; g: number; b: number },
  tolerance = 35
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(src.length);
  const tolSq = tolerance * tolerance * 3;

  for (let i = 0; i < src.length; i += 4) {
    const dr = src[i] - target.r;
    const dg = src[i + 1] - target.g;
    const db = src[i + 2] - target.b;
    const distSq = dr * dr + dg * dg + db * db;

    if (distSq <= tolSq) {
      // Bright amber highlight for matched clue pixels
      out[i] = 255;
      out[i + 1] = 196;
      out[i + 2] = 36;
      out[i + 3] = src[i + 3];
    } else {
      // Desaturated dark context so matches stand out sharply
      const lum = clampByte((0.299 * src[i] + 0.587 * src[i + 1] + 0.114 * src[i + 2]) * 0.28);
      out[i] = lum;
      out[i + 1] = lum;
      out[i + 2] = lum;
      out[i + 3] = src[i + 3];
    }
  }
  return out;
}

/**
 * Dispatches all non-ELA forensic filter modes over an RGBA pixel buffer.
 */
export function applyForensicFilterPixels(
  src: Uint8ClampedArray,
  width: number,
  height: number,
  settings: ForensicFilterSettings
): Uint8ClampedArray {
  switch (settings.mode) {
    case 'channel-r':
    case 'channel-g':
    case 'channel-b': {
      const out = new Uint8ClampedArray(src.length);
      const ch = settings.mode === 'channel-r' ? 0 : settings.mode === 'channel-g' ? 1 : 2;
      for (let i = 0; i < src.length; i += 4) {
        const v = src[i + ch];
        if (settings.channelMono) {
          out[i] = v;
          out[i + 1] = v;
          out[i + 2] = v;
        } else {
          out[i] = ch === 0 ? v : 0;
          out[i + 1] = ch === 1 ? v : 0;
          out[i + 2] = ch === 2 ? v : 0;
        }
        out[i + 3] = src[i + 3];
      }
      return out;
    }

    case 'luminance': {
      const out = new Uint8ClampedArray(src.length);
      for (let i = 0; i < src.length; i += 4) {
        const lum = clampByte(0.299 * src[i] + 0.587 * src[i + 1] + 0.114 * src[i + 2]);
        out[i] = lum;
        out[i + 1] = lum;
        out[i + 2] = lum;
        out[i + 3] = src[i + 3];
      }
      return out;
    }

    case 'invert': {
      const out = new Uint8ClampedArray(src.length);
      for (let i = 0; i < src.length; i += 4) {
        out[i] = 255 - src[i];
        out[i + 1] = 255 - src[i + 1];
        out[i + 2] = 255 - src[i + 2];
        out[i + 3] = src[i + 3];
      }
      return out;
    }

    case 'high-contrast': {
      const out = new Uint8ClampedArray(src.length);
      const factor = 2.6;
      for (let i = 0; i < src.length; i += 4) {
        out[i] = clampByte((src[i] - 128) * factor + 128);
        out[i + 1] = clampByte((src[i + 1] - 128) * factor + 128);
        out[i + 2] = clampByte((src[i + 2] - 128) * factor + 128);
        out[i + 3] = src[i + 3];
      }
      return out;
    }

    case 'equalize':
      return computeHistogramEqualization(src);

    case 'sobel-edges':
      return computeSobelEdges(src, width, height);

    case 'bit-plane':
      return computeBitPlaneBuffer(src, settings.bitPlaneChannel, settings.bitPlaneIndex);

    case 'color-match':
      if (!settings.colorMatchTarget) return new Uint8ClampedArray(src);
      return computeColorMatchMask(src, settings.colorMatchTarget, settings.colorMatchTolerance);

    default:
      return new Uint8ClampedArray(src);
  }
}

/**
 * Calculates pixel distance, angle in degrees, and calibrated real-world length.
 */
export function calculateRealWorldDistance(
  p1: Point2D,
  p2: Point2D,
  calibration: RulerCalibration | null
): { pixelDistance: number; angleDeg: number; realDistance: number | null; unit: string } {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const pixelDistance = Math.hypot(dx, dy);
  const angleDeg = Number(((Math.atan2(dy, dx) * 180) / Math.PI).toFixed(1));

  if (!calibration || calibration.pixelDistance <= 0) {
    return { pixelDistance: Number(pixelDistance.toFixed(1)), angleDeg, realDistance: null, unit: 'px' };
  }

  const realDistance = Number(
    ((pixelDistance / calibration.pixelDistance) * calibration.realDistance).toFixed(2)
  );
  return {
    pixelDistance: Number(pixelDistance.toFixed(1)),
    angleDeg,
    realDistance,
    unit: calibration.unit,
  };
}

export function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (n: number) => clampByte(n).toString(16).padStart(2, '0').toUpperCase();
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}
