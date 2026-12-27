import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCssFilterString,
  createLayerFromAsset,
  DEFAULT_ADJUSTMENTS,
  mergeUploadedAssetsWithoutSamples,
  reorderLayers,
  toggleEvidencePinLink,
  uncropLayerToOriginal,
} from './workspaceState';
import { SourceAsset } from '../types/forensics';

const mockAsset: SourceAsset = {
  id: 'a1',
  name: 'Dockside Receipt (Document Crop)',
  src: 'data:image/png;base64,cropped',
  originalSrc: '/src/assets/images/original.jpg',
  width: 400,
  height: 400,
  originalWidth: 1200,
  originalHeight: 900,
  fileFormat: 'PNG',
  createdAt: '2026-10-14',
  origin: 'cropped',
  cropMeta: {
    mode: 'document',
    corners: [
      { x: 0.1, y: 0.1 },
      { x: 0.9, y: 0.1 },
      { x: 0.9, y: 0.9 },
      { x: 0.1, y: 0.9 },
    ],
    outputWidth: 400,
    outputHeight: 400,
  },
  exif: { rawTags: {}, hasExif: false },
};

test('reorderLayers moves layer accurately without mutating source array', () => {
  const l1 = createLayerFromAsset({ ...mockAsset, id: 'a1', name: 'L1' }, 0);
  const l2 = createLayerFromAsset({ ...mockAsset, id: 'a2', name: 'L2' }, 1);
  const l3 = createLayerFromAsset({ ...mockAsset, id: 'a3', name: 'L3' }, 2);
  const moved = reorderLayers([l1, l2, l3], 0, 2);
  assert.deepEqual(
    moved.map((l) => l.name),
    ['L2', 'L3', 'L1']
  );
});

test('uncropLayerToOriginal restores original image source, dimensions, and clears cropMeta', () => {
  const layer = createLayerFromAsset(mockAsset, 0);
  assert.ok(layer.cropMeta);
  const restored = uncropLayerToOriginal(layer);
  assert.equal(restored.src, mockAsset.originalSrc);
  assert.equal(restored.cropMeta, undefined);
  assert.equal(restored.naturalWidth, 1200);
  assert.equal(restored.naturalHeight, 900);
  assert.equal(restored.name, 'Dockside Receipt');
});

test('buildCssFilterString produces valid CSS filter pipeline', () => {
  const str = buildCssFilterString({ ...DEFAULT_ADJUSTMENTS, hue: 45, contrast: 140 });
  assert.ok(str.includes('hue-rotate(45deg)'));
  assert.ok(str.includes('contrast(140%)'));
});

test('mergeUploadedAssetsWithoutSamples removes built-in samples and their derivatives', () => {
  const sample: SourceAsset = { ...mockAsset, id: 's1', origin: 'sample', cropMeta: undefined };
  const sampleDerived: SourceAsset = { ...mockAsset, id: 's1-crop', origin: 'cropped', parentAssetId: 's1' };
  const priorUpload: SourceAsset = { ...mockAsset, id: 'u1', origin: 'uploaded', cropMeta: undefined };
  const newUpload: SourceAsset = { ...mockAsset, id: 'u2', origin: 'uploaded', cropMeta: undefined };

  const res = mergeUploadedAssetsWithoutSamples([sample, sampleDerived, priorUpload], [newUpload]);
  assert.deepEqual(
    res.assets.map((a) => a.id),
    ['u2', 'u1']
  );
  assert.equal(res.removedSampleIds.has('s1'), true);
  assert.equal(res.removedSampleIds.has('s1-crop'), true);
});

test('toggleEvidencePinLink creates a string when absent and unstrings when already linked', () => {
  const first = toggleEvidencePinLink([], 'p1', 'p2', (a, b) => ({
    id: `${a}-${b}`,
    fromPinId: a,
    toPinId: b,
  }));
  assert.equal(first.action, 'linked');
  assert.equal(first.links.length, 1);

  // Clicking in reverse order unstrings the existing thread
  const second = toggleEvidencePinLink(first.links, 'p2', 'p1', (a, b) => ({
    id: `${a}-${b}`,
    fromPinId: a,
    toPinId: b,
  }));
  assert.equal(second.action, 'unstrung');
  assert.equal(second.links.length, 0);
});

