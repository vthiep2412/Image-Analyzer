import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyHomography,
  computeDocumentTargetSize,
  extractFourCornersFromPolygon,
  isPointInPolygon,
  solveHomography,
  warpQuadrilateralPixels,
} from './homography';

test('solveHomography accurately maps a skewed quadrilateral to a clean unit square', () => {
  const src: [{ x: number; y: number }, { x: number; y: number }, { x: number; y: number }, { x: number; y: number }] = [
    { x: 120, y: 80 },
    { x: 520, y: 110 },
    { x: 490, y: 420 },
    { x: 90, y: 390 },
  ];
  const dst: [{ x: number; y: number }, { x: number; y: number }, { x: number; y: number }, { x: number; y: number }] = [
    { x: 0, y: 0 },
    { x: 400, y: 0 },
    { x: 400, y: 300 },
    { x: 0, y: 300 },
  ];

  const H = solveHomography(src, dst);
  assert.ok(H, 'Homography matrix should be invertible');

  src.forEach((pt, idx) => {
    const mapped = applyHomography(H!, pt.x, pt.y);
    assert.ok(Math.abs(mapped.x - dst[idx].x) < 1e-4, `Corner ${idx} x mismatch`);
    assert.ok(Math.abs(mapped.y - dst[idx].y) < 1e-4, `Corner ${idx} y mismatch`);
  });
});

test('computeDocumentTargetSize respects maxDimension and aspect proportions', () => {
  const size = computeDocumentTargetSize(
    [
      { x: 0, y: 0 },
      { x: 2400, y: 0 },
      { x: 2400, y: 1200 },
      { x: 0, y: 1200 },
    ],
    1000
  );
  assert.equal(size.width, 1000);
  assert.equal(size.height, 500);
});

test('extractFourCornersFromPolygon extracts 4 ordered corners from free-form contour', () => {
  const poly = [
    { x: 0.2, y: 0.1 },
    { x: 0.5, y: 0.12 },
    { x: 0.85, y: 0.2 },
    { x: 0.82, y: 0.55 },
    { x: 0.78, y: 0.88 },
    { x: 0.45, y: 0.85 },
    { x: 0.15, y: 0.8 },
    { x: 0.18, y: 0.45 },
  ];
  const corners = extractFourCornersFromPolygon(poly);
  assert.equal(corners.length, 4);
  // Top-left has smallest x+y
  assert.equal(corners[0].x, 0.2);
  assert.equal(corners[0].y, 0.1);
  // Bottom-right has largest x+y
  assert.equal(corners[2].x, 0.78);
  assert.equal(corners[2].y, 0.88);
});

test('warpQuadrilateralPixels extracts interior pixel color cleanly', () => {
  // 4x4 RGBA image filled with solid amber (245, 158, 11, 255)
  const src = new Uint8ClampedArray(4 * 4 * 4);
  for (let i = 0; i < src.length; i += 4) {
    src[i] = 245;
    src[i + 1] = 158;
    src[i + 2] = 11;
    src[i + 3] = 255;
  }

  const warped = warpQuadrilateralPixels(
    src,
    4,
    4,
    [
      { x: 0, y: 0 },
      { x: 3, y: 0 },
      { x: 3, y: 3 },
      { x: 0, y: 3 },
    ],
    2,
    2
  );
  assert.equal(warped[0], 245);
  assert.equal(warped[1], 158);
  assert.equal(warped[2], 11);
  assert.equal(warped[3], 255);
});

test('isPointInPolygon classifies inside and outside points accurately', () => {
  const square = [
    { x: 0.2, y: 0.2 },
    { x: 0.8, y: 0.2 },
    { x: 0.8, y: 0.8 },
    { x: 0.2, y: 0.8 },
  ];
  assert.equal(isPointInPolygon({ x: 0.5, y: 0.5 }, square), true);
  assert.equal(isPointInPolygon({ x: 0.1, y: 0.1 }, square), false);
});
