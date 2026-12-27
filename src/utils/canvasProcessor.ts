import {
  CropMeta,
  ForensicFilterSettings,
  LsbScanResult,
  Point2D,
  VisualAdjustments,
} from '../types/forensics';
import { buildCssFilterString } from './workspaceState';
import {
  computeDocumentTargetSize,
  extractFourCornersFromPolygon,
  warpQuadrilateralPixels,
} from './homography';
import {
  applyForensicFilterPixels,
  computeDifferenceHeatmap,
  computeElaDiffBuffer,
  computeLsbEntropy,
  encodeLsbMessage,
  extractLsbStrings,
} from './forensicsMath';

export function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = src;
  });
}

/**
 * 1. Square Crop — crops a 1:1 square region from the source image.
 */
export async function executeSquareCrop(
  src: string,
  rect: { x: number; y: number; size: number } // x, y in 0..1 of width/height, size in 0..1 of min(width, height)
): Promise<{ dataUrl: string; width: number; height: number; cropMeta: CropMeta }> {
  const img = await loadHtmlImage(src);
  const minSide = Math.min(img.naturalWidth, img.naturalHeight);
  const pxSize = Math.max(32, Math.round(rect.size * minSide));
  const sx = Math.max(0, Math.min(img.naturalWidth - pxSize, Math.round(rect.x * img.naturalWidth)));
  const sy = Math.max(0, Math.min(img.naturalHeight - pxSize, Math.round(rect.y * img.naturalHeight)));

  const outSize = Math.min(pxSize, 1200);
  const canvas = document.createElement('canvas');
  canvas.width = outSize;
  canvas.height = outSize;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(img, sx, sy, pxSize, pxSize, 0, 0, outSize, outSize);

  return {
    dataUrl: canvas.toDataURL('image/png'),
    width: outSize,
    height: outSize,
    cropMeta: {
      mode: 'square',
      squareRect: rect,
      outputWidth: outSize,
      outputHeight: outSize,
    },
  };
}

/**
 * 2. Document Crop (4-side / 4-corner perspective rectification via 8-DOF homography).
 */
export async function executeDocumentCrop(
  src: string,
  cornersNorm: [Point2D, Point2D, Point2D, Point2D],
  forceSquare = false
): Promise<{ dataUrl: string; width: number; height: number; cropMeta: CropMeta }> {
  const img = await loadHtmlImage(src);
  const srcW = img.naturalWidth;
  const srcH = img.naturalHeight;

  // Draw source image onto working canvas (cap internal processing at 1400px for crisp speed)
  const workScale = Math.min(1, 1400 / Math.max(srcW, srcH));
  const wW = Math.max(64, Math.round(srcW * workScale));
  const wH = Math.max(64, Math.round(srcH * workScale));

  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = wW;
  srcCanvas.height = wH;
  const srcCtx = srcCanvas.getContext('2d')!;
  srcCtx.drawImage(img, 0, 0, wW, wH);
  const srcData = srcCtx.getImageData(0, 0, wW, wH);

  const cornersPx: [Point2D, Point2D, Point2D, Point2D] = [
    { x: cornersNorm[0].x * wW, y: cornersNorm[0].y * wH },
    { x: cornersNorm[1].x * wW, y: cornersNorm[1].y * wH },
    { x: cornersNorm[2].x * wW, y: cornersNorm[2].y * wH },
    { x: cornersNorm[3].x * wW, y: cornersNorm[3].y * wH },
  ];

  const natural = computeDocumentTargetSize(cornersPx, 1000);
  const dstW = forceSquare ? Math.max(256, Math.min(900, Math.max(natural.width, natural.height))) : natural.width;
  const dstH = forceSquare ? dstW : natural.height;

  const warpedPixels = warpQuadrilateralPixels(
    srcData.data,
    wW,
    wH,
    cornersPx,
    dstW,
    dstH
  );

  const dstCanvas = document.createElement('canvas');
  dstCanvas.width = dstW;
  dstCanvas.height = dstH;
  const dstCtx = dstCanvas.getContext('2d')!;
  const outImageData = dstCtx.createImageData(dstW, dstH);
  outImageData.data.set(warpedPixels);
  dstCtx.putImageData(outImageData, 0, 0);

  return {
    dataUrl: dstCanvas.toDataURL('image/png'),
    width: dstW,
    height: dstH,
    cropMeta: {
      mode: forceSquare ? 'freeform-document' : 'document',
      corners: cornersNorm,
      outputWidth: dstW,
      outputHeight: dstH,
    },
  };
}

/**
 * 3. Free-Form Crop — clips the image to any arbitrary user-drawn polygon with transparent cutout.
 */
export async function executeFreeFormCrop(
  src: string,
  polygonNorm: Point2D[]
): Promise<{ dataUrl: string; width: number; height: number; cropMeta: CropMeta }> {
  const img = await loadHtmlImage(src);
  const srcW = img.naturalWidth;
  const srcH = img.naturalHeight;

  const pts = polygonNorm.map((p) => ({ x: p.x * srcW, y: p.y * srcH }));
  const minX = Math.max(0, Math.floor(Math.min(...pts.map((p) => p.x))));
  const maxX = Math.min(srcW, Math.ceil(Math.max(...pts.map((p) => p.x))));
  const minY = Math.max(0, Math.floor(Math.min(...pts.map((p) => p.y))));
  const maxY = Math.min(srcH, Math.ceil(Math.max(...pts.map((p) => p.y))));

  const boxW = Math.max(32, maxX - minX);
  const boxH = Math.max(32, maxY - minY);
  const scale = Math.min(1, 1100 / Math.max(boxW, boxH));
  const outW = Math.max(32, Math.round(boxW * scale));
  const outH = Math.max(32, Math.round(boxH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d')!;

  ctx.save();
  ctx.beginPath();
  pts.forEach((p, idx) => {
    const ox = (p.x - minX) * scale;
    const oy = (p.y - minY) * scale;
    if (idx === 0) ctx.moveTo(ox, oy);
    else ctx.lineTo(ox, oy);
  });
  ctx.closePath();
  ctx.clip();
  ctx.drawImage(img, minX, minY, boxW, boxH, 0, 0, outW, outH);
  ctx.restore();

  return {
    dataUrl: canvas.toDataURL('image/png'),
    width: outW,
    height: outH,
    cropMeta: {
      mode: 'freeform',
      polygon: polygonNorm,
      outputWidth: outW,
      outputHeight: outH,
    },
  };
}

/**
 * 4. Free-Form Document Crop — extracts 4 stretch corners from a free-form selection
 * (or user-adjusted corner overrides) and warps the region into a clean 1:1 square.
 */
export async function executeFreeFormDocumentCrop(
  src: string,
  polygonNorm: Point2D[],
  cornerOverrides?: [Point2D, Point2D, Point2D, Point2D]
): Promise<{ dataUrl: string; width: number; height: number; cropMeta: CropMeta }> {
  const corners = cornerOverrides ?? extractFourCornersFromPolygon(polygonNorm);
  const result = await executeDocumentCrop(src, corners, true);
  return {
    ...result,
    cropMeta: {
      mode: 'freeform-document',
      polygon: polygonNorm,
      corners,
      outputWidth: result.width,
      outputHeight: result.height,
    },
  };
}

/**
 * Computes a forensic filter output DataURL (ELA, RGB Channel Split, High Contrast, Invert,
 * Histogram Equalize, Sobel Edges, Bit-Plane Slicer, or Clue Color Matcher).
 */
export async function renderForensicFilteredImage(
  src: string,
  settings: ForensicFilterSettings
): Promise<string> {
  if (settings.mode === 'none') return src;

  const img = await loadHtmlImage(src);
  const scale = Math.min(1, 1000 / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(32, Math.round(img.naturalWidth * scale));
  const h = Math.max(32, Math.round(img.naturalHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(img, 0, 0, w, h);
  const origData = ctx.getImageData(0, 0, w, h);

  if (settings.mode === 'ela') {
    // Re-encode to JPEG at requested quality and diff against original
    const q = Math.max(0.4, Math.min(0.98, settings.elaQuality / 100));
    const recompressedUrl = canvas.toDataURL('image/jpeg', q);
    const recompImg = await loadHtmlImage(recompressedUrl);
    const recompCanvas = document.createElement('canvas');
    recompCanvas.width = w;
    recompCanvas.height = h;
    const recompCtx = recompCanvas.getContext('2d')!;
    recompCtx.drawImage(recompImg, 0, 0, w, h);
    const recompData = recompCtx.getImageData(0, 0, w, h);

    const diff = computeElaDiffBuffer(origData.data, recompData.data, settings.elaGain);
    const outData = ctx.createImageData(w, h);
    outData.data.set(diff);
    ctx.putImageData(outData, 0, 0);
    return canvas.toDataURL('image/png');
  }

  const processed = applyForensicFilterPixels(origData.data, w, h, settings);
  const outData = ctx.createImageData(w, h);
  outData.data.set(processed);
  ctx.putImageData(outData, 0, 0);
  return canvas.toDataURL('image/png');
}

/**
 * Generates an amplified pixel-difference heatmap between two images (for A/B Compare View).
 */
export async function renderDifferenceHeatmapUrl(
  srcA: string,
  srcB: string,
  gain = 7
): Promise<{ dataUrl: string; diffPercent: number }> {
  const [imgA, imgB] = await Promise.all([loadHtmlImage(srcA), loadHtmlImage(srcB)]);
  const w = Math.min(900, Math.max(imgA.naturalWidth, imgB.naturalWidth));
  const ratio = imgA.naturalHeight / Math.max(1, imgA.naturalWidth);
  const h = Math.max(64, Math.round(w * ratio));

  const cA = document.createElement('canvas');
  cA.width = w;
  cA.height = h;
  const ctxA = cA.getContext('2d')!;
  ctxA.drawImage(imgA, 0, 0, w, h);

  const cB = document.createElement('canvas');
  cB.width = w;
  cB.height = h;
  const ctxB = cB.getContext('2d')!;
  ctxB.drawImage(imgB, 0, 0, w, h);

  const { pixels, diffPercent } = computeDifferenceHeatmap(
    ctxA.getImageData(0, 0, w, h).data,
    ctxB.getImageData(0, 0, w, h).data,
    gain
  );

  const out = ctxA.createImageData(w, h);
  out.data.set(pixels);
  ctxA.putImageData(out, 0, 0);
  return { dataUrl: cA.toDataURL('image/png'), diffPercent };
}

/**
 * Runs real LSB bit-stream scanning + Shannon entropy estimation on an image.
 */
export async function scanImageSteganography(
  src: string,
  rawStrings: string[] = []
): Promise<LsbScanResult> {
  const img = await loadHtmlImage(src);
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(img, 0, 0);
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;

  const lsbStrings = extractLsbStrings(data, 6, 4096);
  const entropyBits = computeLsbEntropy(data);

  return {
    lsbStrings,
    rawTailStrings: rawStrings,
    entropyBits,
    scannedAt: new Date().toLocaleTimeString(),
  };
}

/**
 * Embeds a real LSB hidden clue into an image and returns a lossless PNG DataURL
 * so detectives using the LSB Steganography Scanner can genuinely decode it from the pixels!
 */
export async function embedRealLsbClue(src: string, clueMessage: string): Promise<string> {
  const img = await loadHtmlImage(src);
  const scale = Math.min(1, 1200 / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(64, Math.round(img.naturalWidth * scale));
  const h = Math.max(64, Math.round(img.naturalHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(img, 0, 0, w, h);
  const imgData = ctx.getImageData(0, 0, w, h);
  const encoded = encodeLsbMessage(imgData.data, clueMessage);
  imgData.data.set(encoded);
  ctx.putImageData(imgData, 0, 0);
  return canvas.toDataURL('image/png');
}

/**
 * Bakes visual adjustments (hue, brightness, contrast, saturation, exposure, grayscale, sepia)
 * and an optional forensic filter pass into a standalone PNG DataURL for Pre-Filtered assets.
 */
export async function renderPreFilteredAsset(
  src: string,
  adjustments: VisualAdjustments,
  forensic: ForensicFilterSettings
): Promise<{ dataUrl: string; width: number; height: number }> {
  const baseSrc =
    forensic.mode !== 'none' ? await renderForensicFilteredImage(src, forensic) : src;
  const img = await loadHtmlImage(baseSrc);
  const scale = Math.min(1, 1400 / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(32, Math.round(img.naturalWidth * scale));
  const h = Math.max(32, Math.round(img.naturalHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.filter = buildCssFilterString(adjustments);
  ctx.drawImage(img, 0, 0, w, h);

  return {
    dataUrl: canvas.toDataURL('image/png'),
    width: w,
    height: h,
  };
}

