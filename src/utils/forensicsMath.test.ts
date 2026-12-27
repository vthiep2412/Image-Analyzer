import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyForensicFilterPixels,
  calculateRealWorldDistance,
  computeBitPlaneBuffer,
  computeColorMatchMask,
  computeDifferenceHeatmap,
  computeElaDiffBuffer,
  encodeLsbMessage,
  extractLsbStrings,
  rgbToHex,
} from './forensicsMath';
import { DEFAULT_FORENSIC_SETTINGS } from './workspaceState';

test('computeElaDiffBuffer amplifies pixel deltas by gain and clamps at 255', () => {
  const orig = new Uint8ClampedArray([100, 50, 200, 255]);
  const recomp = new Uint8ClampedArray([95, 50, 180, 255]);
  const ela = computeElaDiffBuffer(orig, recomp, 10);
  assert.equal(ela[0], 50); // |100-95|*10
  assert.equal(ela[1], 0);
  assert.equal(ela[2], 200); // |200-180|*10
  assert.equal(ela[3], 255);
});

test('encodeLsbMessage and extractLsbStrings recover embedded steganographic clue', () => {
  const pixels = new Uint8ClampedArray(200 * 4).fill(120);
  const secret = 'CLUE:DOCK-8-KEY-4419';
  const encoded = encodeLsbMessage(pixels, secret);
  const found = extractLsbStrings(encoded, 6);
  assert.ok(
    found.some((s) => s.includes(secret)),
    `Expected LSB strings to contain secret, got: ${JSON.stringify(found)}`
  );
});

test('computeBitPlaneBuffer isolates requested bit plane accurately', () => {
  // R=1 (bit 0 set), G=2 (bit 1 set), B=0
  const pixels = new Uint8ClampedArray([1, 2, 0, 255]);
  const bit0 = computeBitPlaneBuffer(pixels, 'rgb', 0);
  assert.deepEqual(Array.from(bit0), [255, 0, 0, 255]);

  const bit1G = computeBitPlaneBuffer(pixels, 'g', 1);
  assert.deepEqual(Array.from(bit1G), [255, 255, 255, 255]);
});

test('applyForensicFilterPixels supports RGB channel split and invert', () => {
  const pixels = new Uint8ClampedArray([200, 80, 40, 255]);
  const inverted = applyForensicFilterPixels(pixels, 1, 1, {
    ...DEFAULT_FORENSIC_SETTINGS,
    mode: 'invert',
  });
  assert.deepEqual(Array.from(inverted), [55, 175, 215, 255]);

  const redTinted = applyForensicFilterPixels(pixels, 1, 1, {
    ...DEFAULT_FORENSIC_SETTINGS,
    mode: 'channel-r',
    channelMono: false,
  });
  assert.deepEqual(Array.from(redTinted), [200, 0, 0, 255]);
});

test('computeColorMatchMask highlights matching pixels and dims non-matching pixels', () => {
  const pixels = new Uint8ClampedArray([
    180, 20, 25, 255, // close to crimson target
    20, 180, 220, 255, // distant cyan
  ]);
  const mask = computeColorMatchMask(pixels, { r: 185, g: 22, b: 28 }, 25);
  // First pixel highlighted amber (255, 196, 36)
  assert.equal(mask[0], 255);
  assert.equal(mask[1], 196);
  // Second pixel dimmed grayscale
  assert.equal(mask[4], mask[5]);
  assert.ok(mask[4] < 80);
});

test('computeDifferenceHeatmap reports percentage of modified pixels', () => {
  const a = new Uint8ClampedArray([10, 10, 10, 255, 10, 10, 10, 255]);
  const b = new Uint8ClampedArray([10, 10, 10, 255, 200, 200, 200, 255]);
  const res = computeDifferenceHeatmap(a, b, 5);
  assert.equal(res.diffPercent, 50);
});

test('calculateRealWorldDistance computes calibrated units and angle', () => {
  const res = calculateRealWorldDistance(
    { x: 0, y: 0 },
    { x: 300, y: 400 },
    { pixelDistance: 100, realDistance: 2.5, unit: 'cm' }
  );
  assert.equal(res.pixelDistance, 500);
  assert.equal(res.realDistance, 12.5);
  assert.equal(res.unit, 'cm');
  assert.equal(rgbToHex(245, 158, 11), '#F59E0B');
});
