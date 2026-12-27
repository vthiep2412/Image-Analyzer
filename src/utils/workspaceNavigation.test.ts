import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeFitViewTransform,
  computePanToCenterWorldPoint,
  computeWorkspaceBounds,
  computeZoomAroundPoint,
  getRotatedLayerBounds,
  getViewportWorldRect,
  minimapToWorld,
  worldToMinimap,
} from './workspaceNavigation.ts';

test('worldToMinimap and minimapToWorld are exact inverses', () => {
  const viewport = getViewportWorldRect({ x: -120, y: -60 }, 1.25, 1000, 700);
  const bounds = computeWorkspaceBounds(
    [{ x: 100, y: 80, width: 400, height: 300, rotation: 0, visible: true }],
    [{ x: 650, y: 420 }],
    [],
    viewport
  );

  const original = { x: 345, y: 215 };
  const projected = worldToMinimap(original, bounds, 210, 130);
  const roundTripped = minimapToWorld(projected, bounds, 210, 130);

  assert.ok(Math.abs(roundTripped.x - original.x) < 0.001);
  assert.ok(Math.abs(roundTripped.y - original.y) < 0.001);
});

test('computeZoomAroundPoint keeps the world point under the cursor stationary', () => {
  const anchor = { x: 420, y: 280 };
  const currentPan = { x: 50, y: -30 };
  const currentZoom = 1.0;
  const worldBefore = {
    x: (anchor.x - currentPan.x) / currentZoom,
    y: (anchor.y - currentPan.y) / currentZoom,
  };

  const { zoom: nextZoom, pan: nextPan } = computeZoomAroundPoint(
    currentZoom,
    currentPan,
    1.6,
    anchor
  );
  const worldAfter = {
    x: (anchor.x - nextPan.x) / nextZoom,
    y: (anchor.y - nextPan.y) / nextZoom,
  };

  assert.equal(nextZoom, 1.6);
  assert.ok(Math.abs(worldAfter.x - worldBefore.x) < 1.5);
  assert.ok(Math.abs(worldAfter.y - worldBefore.y) < 1.5);
});

test('computePanToCenterWorldPoint places target coordinate in viewport center', () => {
  const pan = computePanToCenterWorldPoint({ x: 500, y: 300 }, 1000, 600, 1.5);
  assert.deepEqual(pan, { x: -250, y: -150 });
});

test('getRotatedLayerBounds expands bounding box accurately for 90-degree rotation', () => {
  const b = getRotatedLayerBounds({ x: 100, y: 100, width: 400, height: 200, rotation: 90 });
  // Center is (300, 200). Rotated 90 deg => width becomes 200, height becomes 400.
  assert.ok(Math.abs(b.minX - 200) < 0.01);
  assert.ok(Math.abs(b.maxX - 400) < 0.01);
  assert.ok(Math.abs(b.minY - 0) < 0.01);
  assert.ok(Math.abs(b.maxY - 400) < 0.01);
});

test('computeFitViewTransform centers and scales all visible content inside viewport', () => {
  const fit = computeFitViewTransform(
    [
      { x: 0, y: 0, width: 400, height: 300, rotation: 0, visible: true },
      { x: 1200, y: 900, width: 400, height: 300, rotation: 0, visible: true },
    ],
    [],
    900,
    600
  );
  // Content is 1600x1200, available is 772x472 => zoom ~0.39
  assert.ok(fit.zoom >= 0.35 && fit.zoom <= 0.45);
  // Center of content (800, 600) should map near viewport center (450, 300)
  const screenCenterX = 800 * fit.zoom + fit.pan.x;
  const screenCenterY = 600 * fit.zoom + fit.pan.y;
  assert.ok(Math.abs(screenCenterX - 450) <= 2);
  assert.ok(Math.abs(screenCenterY - 300) <= 2);
});
