import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_CAMERA_PREFS,
  flushCaseStateSync,
  loadCaseStateSync,
  META_KEY,
  parseAndValidateCaseState,
  saveCaseState,
  serializeCaseState,
  STORAGE_KEY,
} from './caseStorage.ts';
import { DEFAULT_ADJUSTMENTS, DEFAULT_FORENSIC_SETTINGS } from './workspaceState.ts';

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
    dump: () => map,
  };
}

const samplePayload = {
  caseName: 'Harbor Pier Inquiry',
  activeView: 'workspace' as const,
  assets: [
    {
      id: 'asset-1',
      name: 'Receipt Photo',
      src: 'data:image/png;base64,AAAA',
      originalSrc: 'data:image/png;base64,AAAA',
      width: 800,
      height: 600,
      originalWidth: 800,
      originalHeight: 600,
      fileFormat: 'PNG',
      createdAt: '2026-12-16',
      origin: 'uploaded' as const,
      exif: { rawTags: {}, hasExif: false },
    },
  ],
  layers: [
    {
      id: 'layer-1',
      assetId: 'asset-1',
      name: 'Receipt Photo',
      src: 'data:image/png;base64,AAAA',
      originalSrc: 'data:image/png;base64,AAAA',
      originalWidth: 800,
      originalHeight: 600,
      naturalWidth: 800,
      naturalHeight: 600,
      exif: { rawTags: {}, hasExif: false },
      x: 120,
      y: 80,
      width: 400,
      height: 300,
      rotation: 15,
      opacity: 90,
      visible: true,
      locked: false,
      blendMode: 'normal' as const,
      adjustments: { ...DEFAULT_ADJUSTMENTS },
      forensic: { ...DEFAULT_FORENSIC_SETTINGS },
    },
  ],
  selectedLayerId: 'layer-1',
  pins: [{ id: 'p1', number: 1, x: 200, y: 150, label: 'Clue #1', note: 'Ink smudge', color: 'crimson' as const }],
  links: [],
  measurements: [],
  calibration: null,
  colorSamples: [],
  camera: { ...DEFAULT_CAMERA_PREFS, zoom: 1.35, pan: { x: -40, y: 20 } },
};

test('saveCaseState and loadCaseStateSync round-trip complete case via localStorage', async () => {
  const mem = createMemoryStorage();
  const res = await saveCaseState(samplePayload, mem);

  assert.equal(res.ok, true);
  assert.equal(res.backend, 'localStorage');
  assert.ok(mem.getItem(STORAGE_KEY));
  assert.ok(mem.getItem(META_KEY));

  const loaded = loadCaseStateSync(mem);
  assert.equal(loaded.needsAsyncIdb, false);
  assert.ok(loaded.state);
  assert.equal(loaded.state.caseName, 'Harbor Pier Inquiry');
  assert.equal(loaded.state.activeView, 'workspace');
  assert.equal(loaded.state.layers[0].rotation, 15);
  assert.equal(loaded.state.pins[0].note, 'Ink smudge');
  assert.equal(loaded.state.camera.zoom, 1.35);
});

test('parseAndValidateCaseState prunes orphan links and rejects corrupted JSON safely', () => {
  assert.equal(parseAndValidateCaseState('{bad json'), null);
  assert.equal(parseAndValidateCaseState({ version: 99, assets: [], layers: [] }), null);

  const json = serializeCaseState({
    ...samplePayload,
    links: [{ id: 'orphan-link', fromPinId: 'p1', toPinId: 'missing-pin' }],
  });
  const parsed = parseAndValidateCaseState(json);
  assert.ok(parsed);
  assert.equal(parsed.links.length, 0);
});

test('flushCaseStateSync saves synchronously and clamps out-of-range zoom on load', () => {
  const mem = createMemoryStorage();
  const ok = flushCaseStateSync(
    { ...samplePayload, camera: { ...DEFAULT_CAMERA_PREFS, zoom: 99 } },
    mem
  );
  assert.equal(ok, true);
  const loaded = loadCaseStateSync(mem);
  assert.ok(loaded.state);
  assert.equal(loaded.state.camera.zoom, 3);
});

test('serializeCaseState deduplicates identical large data URLs across assets and layers', () => {
  const bigDataUrl = `data:image/png;base64,${'A'.repeat(2048)}`;
  const payload = {
    ...samplePayload,
    assets: [{ ...samplePayload.assets[0], src: bigDataUrl, originalSrc: bigDataUrl }],
    layers: [{ ...samplePayload.layers[0], src: bigDataUrl, originalSrc: bigDataUrl }],
  };
  const json = serializeCaseState(payload);
  // Stored once instead of 4x (~8KB -> ~2.5KB)
  assert.ok(json.length < 4000);
  const parsed = parseAndValidateCaseState(json);
  assert.ok(parsed);
  assert.equal(parsed.assets[0].src, bigDataUrl);
  assert.equal(parsed.layers[0].originalSrc, bigDataUrl);
});
