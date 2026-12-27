import { Point2D } from '../types/forensics';

export type Matrix3x3 = [
  number, number, number,
  number, number, number,
  number, number, number,
];

/**
 * Solves an 8x8 linear system Ax = b using Gaussian elimination with partial pivoting.
 */
function solveLinear8(A: number[][], b: number[]): number[] | null {
  const n = 8;
  const M = A.map((row, i) => [...row, b[i]]);

  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let maxAbs = Math.abs(M[col][col]);
    for (let r = col + 1; r < n; r++) {
      const val = Math.abs(M[r][col]);
      if (val > maxAbs) {
        maxAbs = val;
        pivotRow = r;
      }
    }
    if (maxAbs < 1e-12) return null;

    if (pivotRow !== col) {
      const tmp = M[col];
      M[col] = M[pivotRow];
      M[pivotRow] = tmp;
    }

    const pivot = M[col][col];
    for (let c = col; c <= n; c++) {
      M[col][c] /= pivot;
    }

    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = M[r][col];
      if (Math.abs(factor) < 1e-15) continue;
      for (let c = col; c <= n; c++) {
        M[r][c] -= factor * M[col][c];
      }
    }
  }

  return M.map((row) => row[n]);
}

/**
 * Computes a 3x3 projective homography matrix H mapping 4 source points -> 4 destination points.
 * Uses direct linear transform (8 equations for 8 unknowns with h8 = 1).
 */
export function solveHomography(
  src: [Point2D, Point2D, Point2D, Point2D],
  dst: [Point2D, Point2D, Point2D, Point2D]
): Matrix3x3 | null {
  const A: number[][] = [];
  const b: number[] = [];

  for (let i = 0; i < 4; i++) {
    const sx = src[i].x;
    const sy = src[i].y;
    const dx = dst[i].x;
    const dy = dst[i].y;

    A.push([sx, sy, 1, 0, 0, 0, -dx * sx, -dx * sy]);
    b.push(dx);

    A.push([0, 0, 0, sx, sy, 1, -dy * sx, -dy * sy]);
    b.push(dy);
  }

  const h = solveLinear8(A, b);
  if (!h) return null;

  return [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1];
}

/**
 * Applies a 3x3 homography matrix to a 2D point.
 */
export function applyHomography(H: Matrix3x3, x: number, y: number): Point2D {
  const w = H[6] * x + H[7] * y + H[8];
  const invW = Math.abs(w) < 1e-12 ? 1 : 1 / w;
  return {
    x: (H[0] * x + H[1] * y + H[2]) * invW,
    y: (H[3] * x + H[4] * y + H[5]) * invW,
  };
}

/**
 * Computes natural target dimensions for a 4-corner document crop in pixel coordinates.
 * Ordering: [topLeft, topRight, bottomRight, bottomLeft].
 */
export function computeDocumentTargetSize(
  cornersPx: [Point2D, Point2D, Point2D, Point2D],
  maxDimension = 1200
): { width: number; height: number } {
  const dist = (a: Point2D, b: Point2D) => Math.hypot(b.x - a.x, b.y - a.y);
  const topW = dist(cornersPx[0], cornersPx[1]);
  const bottomW = dist(cornersPx[3], cornersPx[2]);
  const leftH = dist(cornersPx[0], cornersPx[3]);
  const rightH = dist(cornersPx[1], cornersPx[2]);

  let width = Math.max(32, Math.round(Math.max(topW, bottomW)));
  let height = Math.max(32, Math.round(Math.max(leftH, rightH)));

  const largest = Math.max(width, height);
  if (largest > maxDimension) {
    const scale = maxDimension / largest;
    width = Math.max(32, Math.round(width * scale));
    height = Math.max(32, Math.round(height * scale));
  }

  return { width, height };
}

/**
 * Orders 4 arbitrary points into canonical [TL, TR, BR, BL] clockwise order.
 */
export function orderQuadCorners(points: Point2D[]): [Point2D, Point2D, Point2D, Point2D] {
  if (points.length < 4) {
    return [
      { x: 0.1, y: 0.1 },
      { x: 0.9, y: 0.1 },
      { x: 0.9, y: 0.9 },
      { x: 0.1, y: 0.9 },
    ];
  }
  const cx = points.reduce((s, p) => s + p.x, 0) / points.length;
  const cy = points.reduce((s, p) => s + p.y, 0) / points.length;

  // Sort clockwise by angle from center
  const sorted = [...points].sort(
    (a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx)
  );

  // Rotate array so the top-left-most (smallest x + y) is index 0
  let tlIdx = 0;
  let minSum = Infinity;
  for (let i = 0; i < sorted.length; i++) {
    const sum = sorted[i].x + sorted[i].y;
    if (sum < minSum) {
      minSum = sum;
      tlIdx = i;
    }
  }

  const rotated: Point2D[] = [];
  for (let i = 0; i < 4; i++) {
    rotated.push(sorted[(tlIdx + i) % 4]);
  }
  return [rotated[0], rotated[1], rotated[2], rotated[3]];
}

/**
 * Computes the convex hull (Andrew's monotone chain) of a set of 2D points.
 */
export function computeConvexHull(points: Point2D[]): Point2D[] {
  if (points.length <= 3) return points;
  const sorted = [...points].sort((a, b) => (a.x === b.x ? a.y - b.y : a.x - b.x));
  const cross = (o: Point2D, a: Point2D, b: Point2D) =>
    (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

  const lower: Point2D[] = [];
  for (const p of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) {
      lower.pop();
    }
    lower.push(p);
  }

  const upper: Point2D[] = [];
  for (let i = sorted.length - 1; i >= 0; i--) {
    const p = sorted[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) {
      upper.pop();
    }
    upper.push(p);
  }

  upper.pop();
  lower.pop();
  return lower.concat(upper);
}

/**
 * Extracts 4 optimal corner anchors [TL, TR, BR, BL] from an arbitrary free-form polygon
 * so Free-Form Document Crop can stretch the free-form selection cleanly into a square.
 */
export function extractFourCornersFromPolygon(points: Point2D[]): [Point2D, Point2D, Point2D, Point2D] {
  if (points.length < 3) {
    return [
      { x: 0.15, y: 0.15 },
      { x: 0.85, y: 0.15 },
      { x: 0.85, y: 0.85 },
      { x: 0.15, y: 0.85 },
    ];
  }

  const hull = computeConvexHull(points);
  if (hull.length === 4) {
    return orderQuadCorners(hull);
  }

  // Pick extrema along diagonal directions: min(x+y), max(x-y), max(x+y), min(x-y)
  let tl = hull[0];
  let tr = hull[0];
  let br = hull[0];
  let bl = hull[0];

  for (const p of hull) {
    if (p.x + p.y < tl.x + tl.y) tl = p;
    if (p.x - p.y > tr.x - tr.y) tr = p;
    if (p.x + p.y > br.x + br.y) br = p;
    if (p.x - p.y < bl.x - bl.y) bl = p;
  }

  // If degenerate (duplicate points), fall back to bounding box corners
  const unique = new Set([tl, tr, br, bl].map((p) => `${p.x.toFixed(4)},${p.y.toFixed(4)}`));
  if (unique.size < 4) {
    const minX = Math.min(...points.map((p) => p.x));
    const maxX = Math.max(...points.map((p) => p.x));
    const minY = Math.min(...points.map((p) => p.y));
    const maxY = Math.max(...points.map((p) => p.y));
    return [
      { x: minX, y: minY },
      { x: maxX, y: minY },
      { x: maxX, y: maxY },
      { x: minX, y: maxY },
    ];
  }

  return orderQuadCorners([tl, tr, br, bl]);
}

/**
 * Pure RGBA pixel-buffer perspective warp using inverse homography and bilinear interpolation.
 * Maps destination rectangle (0..dstW, 0..dstH) from source quadrilateral corners [TL, TR, BR, BL].
 */
export function warpQuadrilateralPixels(
  srcPixels: Uint8ClampedArray,
  srcW: number,
  srcH: number,
  srcCornersPx: [Point2D, Point2D, Point2D, Point2D],
  dstW: number,
  dstH: number
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(dstW * dstH * 4);
  const dstCorners: [Point2D, Point2D, Point2D, Point2D] = [
    { x: 0, y: 0 },
    { x: dstW - 1, y: 0 },
    { x: dstW - 1, y: dstH - 1 },
    { x: 0, y: dstH - 1 },
  ];

  // Inverse mapping: destination rect -> source quad
  const H = solveHomography(dstCorners, srcCornersPx);
  if (!H) return out;

  const maxSrcX = srcW - 1;
  const maxSrcY = srcH - 1;

  for (let y = 0; y < dstH; y++) {
    for (let x = 0; x < dstW; x++) {
      const denom = H[6] * x + H[7] * y + H[8];
      const invD = Math.abs(denom) < 1e-12 ? 1 : 1 / denom;
      const sx = (H[0] * x + H[1] * y + H[2]) * invD;
      const sy = (H[3] * x + H[4] * y + H[5]) * invD;

      const dstIdx = (y * dstW + x) * 4;
      if (sx < 0 || sy < 0 || sx > maxSrcX || sy > maxSrcY) {
        out[dstIdx] = 0;
        out[dstIdx + 1] = 0;
        out[dstIdx + 2] = 0;
        out[dstIdx + 3] = 0;
        continue;
      }

      const x0 = Math.floor(sx);
      const y0 = Math.floor(sy);
      const x1 = Math.min(x0 + 1, maxSrcX);
      const y1 = Math.min(y0 + 1, maxSrcY);
      const fx = sx - x0;
      const fy = sy - y0;

      const i00 = (y0 * srcW + x0) * 4;
      const i10 = (y0 * srcW + x1) * 4;
      const i01 = (y1 * srcW + x0) * 4;
      const i11 = (y1 * srcW + x1) * 4;

      const w00 = (1 - fx) * (1 - fy);
      const w10 = fx * (1 - fy);
      const w01 = (1 - fx) * fy;
      const w11 = fx * fy;

      out[dstIdx] = Math.round(
        srcPixels[i00] * w00 +
          srcPixels[i10] * w10 +
          srcPixels[i01] * w01 +
          srcPixels[i11] * w11
      );
      out[dstIdx + 1] = Math.round(
        srcPixels[i00 + 1] * w00 +
          srcPixels[i10 + 1] * w10 +
          srcPixels[i01 + 1] * w01 +
          srcPixels[i11 + 1] * w11
      );
      out[dstIdx + 2] = Math.round(
        srcPixels[i00 + 2] * w00 +
          srcPixels[i10 + 2] * w10 +
          srcPixels[i01 + 2] * w01 +
          srcPixels[i11 + 2] * w11
      );
      out[dstIdx + 3] = Math.round(
        srcPixels[i00 + 3] * w00 +
          srcPixels[i10 + 3] * w10 +
          srcPixels[i01 + 3] * w01 +
          srcPixels[i11 + 3] * w11
      );
    }
  }

  return out;
}

/**
 * Ray-casting point-in-polygon check (works for arbitrary non-convex free-form contours).
 */
export function isPointInPolygon(point: Point2D, polygon: Point2D[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i].x;
    const yi = polygon[i].y;
    const xj = polygon[j].x;
    const yj = polygon[j].y;

    const intersect =
      yi > point.y !== yj > point.y &&
      point.x < ((xj - xi) * (point.y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}
