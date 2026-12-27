import {
  AppView,
  ColorProbeSample,
  EvidenceLink,
  EvidencePin,
  Point2D,
  RulerCalibration,
  RulerMeasurement,
  SourceAsset,
  WorkspaceLayer,
} from '../types/forensics';

export interface WorkspaceCameraPrefs {
  pan: Point2D;
  zoom: number;
  wheelMode: 'zoom' | 'pan';
  miniMapOpen: boolean;
}

export interface PersistedCaseState {
  version: 1;
  savedAt: string;
  caseName: string;
  activeView: AppView;
  assets: SourceAsset[];
  layers: WorkspaceLayer[];
  selectedLayerId: string | null;
  pins: EvidencePin[];
  links: EvidenceLink[];
  measurements: RulerMeasurement[];
  calibration: RulerCalibration | null;
  colorSamples: ColorProbeSample[];
  camera: WorkspaceCameraPrefs;
}

export interface SaveResult {
  ok: boolean;
  backend: 'localStorage' | 'indexedDB' | 'none';
  savedAt: string;
  byteSize: number;
  error?: string;
}

interface StorageManifest {
  version: 1;
  savedAt: string;
  caseName: string;
  backend: 'localStorage' | 'indexedDB';
  assetCount: number;
  layerCount: number;
}

export const STORAGE_KEY = 'imageanalyzer.autosave.v1';
export const META_KEY = 'imageanalyzer.autosave.meta.v1';
const IDB_NAME = 'ImageAnalyzerCaseDB';
const IDB_STORE = 'cases';
const IDB_RECORD_KEY = 'autosave';

// Keep localStorage payloads safely below the typical ~5MB browser quota
const MAX_LOCAL_STORAGE_CHARS = 3_600_000;

export const DEFAULT_CAMERA_PREFS: WorkspaceCameraPrefs = {
  pan: { x: 0, y: 0 },
  zoom: 1,
  wheelMode: 'zoom',
  miniMapOpen: true,
};

function isRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

function isValidAppView(v: unknown): v is AppView {
  return v === 'source' || v === 'workspace' || v === 'compare';
}

function sanitizeCameraPrefs(raw: unknown): WorkspaceCameraPrefs {
  if (!isRecord(raw)) return { ...DEFAULT_CAMERA_PREFS };
  const rawPan = isRecord(raw.pan) ? raw.pan : {};
  const px = typeof rawPan.x === 'number' && Number.isFinite(rawPan.x) ? rawPan.x : 0;
  const py = typeof rawPan.y === 'number' && Number.isFinite(rawPan.y) ? rawPan.y : 0;
  const zoom =
    typeof raw.zoom === 'number' && Number.isFinite(raw.zoom)
      ? Math.max(0.25, Math.min(3, raw.zoom))
      : 1;
  const wheelMode = raw.wheelMode === 'pan' ? 'pan' : 'zoom';
  const miniMapOpen = typeof raw.miniMapOpen === 'boolean' ? raw.miniMapOpen : true;
  return { pan: { x: px, y: py }, zoom, wheelMode, miniMapOpen };
}

/**
 * Validates and normalizes a raw JSON string or object into a safe PersistedCaseState.
 * Returns null if the payload is corrupted or incompatible.
 */
export function parseAndValidateCaseState(input: unknown): PersistedCaseState | null {
  try {
    const parsed = typeof input === 'string' ? JSON.parse(input) : input;
    if (!isRecord(parsed)) return null;
    if (parsed.version !== 1) return null;
    if (!Array.isArray(parsed.assets) || !Array.isArray(parsed.layers)) return null;

    const blobs = Array.isArray(parsed.blobs)
      ? parsed.blobs.filter((b): b is string => typeof b === 'string')
      : [];
    const resolveBlob = (val: string): string => {
      if (!val.startsWith('$blob:')) return val;
      const idx = Number(val.slice(6));
      return Number.isInteger(idx) && idx >= 0 && idx < blobs.length ? blobs[idx] : val;
    };

    // Basic structural guard on assets and layers
    const assets = parsed.assets
      .filter(
        (a): a is SourceAsset =>
          isRecord(a) &&
          typeof a.id === 'string' &&
          typeof a.name === 'string' &&
          typeof a.src === 'string' &&
          typeof a.originalSrc === 'string'
      )
      .map((a) => ({
        ...a,
        src: resolveBlob(a.src),
        originalSrc: resolveBlob(a.originalSrc),
      }));

    const layers = parsed.layers
      .filter(
        (l): l is WorkspaceLayer =>
          isRecord(l) &&
          typeof l.id === 'string' &&
          typeof l.assetId === 'string' &&
          typeof l.src === 'string' &&
          typeof l.originalSrc === 'string' &&
          typeof l.x === 'number' &&
          typeof l.y === 'number' &&
          typeof l.width === 'number' &&
          typeof l.height === 'number'
      )
      .map((l) => ({
        ...l,
        src: resolveBlob(l.src),
        originalSrc: resolveBlob(l.originalSrc),
      }));

    const pins = Array.isArray(parsed.pins)
      ? parsed.pins.filter(
          (p): p is EvidencePin =>
            isRecord(p) &&
            typeof p.id === 'string' &&
            typeof p.number === 'number' &&
            typeof p.x === 'number' &&
            typeof p.y === 'number'
        )
      : [];

    const pinIds = new Set(pins.map((p) => p.id));
    const links = Array.isArray(parsed.links)
      ? parsed.links.filter(
          (lk): lk is EvidenceLink =>
            isRecord(lk) &&
            typeof lk.id === 'string' &&
            typeof lk.fromPinId === 'string' &&
            typeof lk.toPinId === 'string' &&
            pinIds.has(lk.fromPinId) &&
            pinIds.has(lk.toPinId)
        )
      : [];

    const measurements = Array.isArray(parsed.measurements)
      ? parsed.measurements.filter(
          (m): m is RulerMeasurement =>
            isRecord(m) &&
            typeof m.id === 'string' &&
            isRecord(m.p1) &&
            isRecord(m.p2) &&
            typeof m.p1.x === 'number' &&
            typeof m.p1.y === 'number' &&
            typeof m.p2.x === 'number' &&
            typeof m.p2.y === 'number'
        )
      : [];

    const calibration =
      isRecord(parsed.calibration) &&
      typeof parsed.calibration.pixelDistance === 'number' &&
      typeof parsed.calibration.realDistance === 'number' &&
      (parsed.calibration.unit === 'mm' ||
        parsed.calibration.unit === 'cm' ||
        parsed.calibration.unit === 'm' ||
        parsed.calibration.unit === 'in')
        ? (parsed.calibration as unknown as RulerCalibration)
        : null;

    const colorSamples = Array.isArray(parsed.colorSamples)
      ? parsed.colorSamples.filter(
          (s): s is ColorProbeSample =>
            isRecord(s) && typeof s.id === 'string' && typeof s.hex === 'string'
        )
      : [];

    const selectedLayerId =
      typeof parsed.selectedLayerId === 'string' &&
      layers.some((l) => l.id === parsed.selectedLayerId)
        ? parsed.selectedLayerId
        : layers[layers.length - 1]?.id ?? null;

    return {
      version: 1,
      savedAt: typeof parsed.savedAt === 'string' ? parsed.savedAt : new Date().toISOString(),
      caseName:
        typeof parsed.caseName === 'string' && parsed.caseName.trim()
          ? parsed.caseName.trim().slice(0, 80)
          : 'Untitled Investigation',
      activeView: isValidAppView(parsed.activeView) ? parsed.activeView : 'source',
      assets,
      layers,
      selectedLayerId,
      pins,
      links,
      measurements,
      calibration,
      colorSamples,
      camera: sanitizeCameraPrefs(parsed.camera),
    };
  } catch {
    return null;
  }
}

export function serializeCaseState(
  state: Omit<PersistedCaseState, 'version' | 'savedAt'> & { savedAt?: string }
): string {
  // Deduplicate large data: URLs shared across assets/layers/originalSrc to cut storage size ~75%
  const blobs: string[] = [];
  const blobIndex = new Map<string, string>();
  const intern = (val: string): string => {
    if (val.length < 1024 || !val.startsWith('data:')) return val;
    const existing = blobIndex.get(val);
    if (existing) return existing;
    const ref = `$blob:${blobs.length}`;
    blobs.push(val);
    blobIndex.set(val, ref);
    return ref;
  };

  const payload = {
    version: 1 as const,
    savedAt: state.savedAt ?? new Date().toISOString(),
    caseName: state.caseName.trim() || 'Untitled Investigation',
    activeView: state.activeView,
    blobs,
    assets: state.assets.map((a) => ({
      ...a,
      src: intern(a.src),
      originalSrc: intern(a.originalSrc),
    })),
    layers: state.layers.map((l) => ({
      ...l,
      src: intern(l.src),
      originalSrc: intern(l.originalSrc),
    })),
    selectedLayerId: state.selectedLayerId,
    pins: state.pins,
    links: state.links,
    measurements: state.measurements,
    calibration: state.calibration,
    colorSamples: state.colorSamples,
    camera: sanitizeCameraPrefs(state.camera),
  };
  return JSON.stringify(payload);
}

// IndexedDB helpers for large image-heavy cases that exceed localStorage's ~5MB quota
function openCaseDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
  });
}

async function idbPut(value: string): Promise<void> {
  const db = await openCaseDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put(value, IDB_RECORD_KEY);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('IndexedDB write failed'));
    };
  });
}

async function idbGet(): Promise<string | null> {
  const db = await openCaseDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readonly');
    const req = tx.objectStore(IDB_STORE).get(IDB_RECORD_KEY);
    req.onsuccess = () => {
      const result = typeof req.result === 'string' ? req.result : null;
      db.close();
      resolve(result);
    };
    req.onerror = () => {
      db.close();
      reject(req.error ?? new Error('IndexedDB read failed'));
    };
  });
}

async function idbDelete(): Promise<void> {
  const db = await openCaseDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).delete(IDB_RECORD_KEY);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('IndexedDB delete failed'));
    };
  });
}

/**
 * Synchronously reads saved state from localStorage if available (used for instant first render).
 */
export function loadCaseStateSync(storage?: Pick<Storage, 'getItem'>): {
  state: PersistedCaseState | null;
  needsAsyncIdb: boolean;
} {
  try {
    const ls = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    if (!ls) return { state: null, needsAsyncIdb: false };

    const metaRaw = ls.getItem(META_KEY);
    if (metaRaw) {
      const meta = JSON.parse(metaRaw) as Partial<StorageManifest>;
      if (meta.backend === 'indexedDB') {
        return { state: null, needsAsyncIdb: true };
      }
    }

    const raw = ls.getItem(STORAGE_KEY);
    if (!raw) return { state: null, needsAsyncIdb: false };
    return { state: parseAndValidateCaseState(raw), needsAsyncIdb: false };
  } catch {
    return { state: null, needsAsyncIdb: false };
  }
}

/**
 * Loads saved state from IndexedDB when a large case overflowed localStorage.
 */
export async function loadCaseStateAsync(): Promise<PersistedCaseState | null> {
  try {
    const raw = await idbGet();
    if (!raw) return null;
    return parseAndValidateCaseState(raw);
  } catch {
    return null;
  }
}

/**
 * Persists case state to localStorage first, gracefully falling back to IndexedDB
 * if large high-resolution uploaded images exceed localStorage's quota.
 */
export async function saveCaseState(
  state: Omit<PersistedCaseState, 'version' | 'savedAt'>,
  storage?: Pick<Storage, 'setItem' | 'removeItem'>
): Promise<SaveResult> {
  const savedAt = new Date().toISOString();
  const json = serializeCaseState({ ...state, savedAt });
  const byteSize = json.length;
  const ls = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);

  const writeManifest = (backend: 'localStorage' | 'indexedDB') => {
    if (!ls) return;
    const manifest: StorageManifest = {
      version: 1,
      savedAt,
      caseName: state.caseName.trim() || 'Untitled Investigation',
      backend,
      assetCount: state.assets.length,
      layerCount: state.layers.length,
    };
    try {
      ls.setItem(META_KEY, JSON.stringify(manifest));
    } catch {
      // Ignore secondary manifest failure
    }
  };

  if (ls && byteSize <= MAX_LOCAL_STORAGE_CHARS) {
    try {
      ls.setItem(STORAGE_KEY, json);
      writeManifest('localStorage');
      return { ok: true, backend: 'localStorage', savedAt, byteSize };
    } catch {
      // QuotaExceededError — clean up localStorage slot and spill over to IndexedDB
      try {
        ls.removeItem(STORAGE_KEY);
      } catch {
        // ignore
      }
    }
  } else if (ls) {
    try {
      ls.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
  }

  try {
    await idbPut(json);
    writeManifest('indexedDB');
    return { ok: true, backend: 'indexedDB', savedAt, byteSize };
  } catch (err) {
    return {
      ok: false,
      backend: 'none',
      savedAt,
      byteSize,
      error: err instanceof Error ? err.message : 'Browser storage unavailable',
    };
  }
}

/**
 * Synchronous best-effort flush for `beforeunload` when payload fits in localStorage.
 */
export function flushCaseStateSync(
  state: Omit<PersistedCaseState, 'version' | 'savedAt'>,
  storage?: Pick<Storage, 'setItem'>
): boolean {
  try {
    const ls = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    if (!ls) return false;
    const savedAt = new Date().toISOString();
    const json = serializeCaseState({ ...state, savedAt });
    if (json.length > MAX_LOCAL_STORAGE_CHARS) return false;
    ls.setItem(STORAGE_KEY, json);
    const manifest: StorageManifest = {
      version: 1,
      savedAt,
      caseName: state.caseName.trim() || 'Untitled Investigation',
      backend: 'localStorage',
      assetCount: state.assets.length,
      layerCount: state.layers.length,
    };
    ls.setItem(META_KEY, JSON.stringify(manifest));
    return true;
  } catch {
    return false;
  }
}

export async function clearSavedCase(
  storage?: Pick<Storage, 'removeItem'>
): Promise<void> {
  const ls = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  try {
    ls?.removeItem(STORAGE_KEY);
    ls?.removeItem(META_KEY);
  } catch {
    // ignore
  }
  try {
    await idbDelete();
  } catch {
    // ignore
  }
}
