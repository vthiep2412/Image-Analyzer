import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AppView,
  ColorProbeSample,
  CropMeta,
  EvidenceLink,
  EvidencePin,
  RulerCalibration,
  RulerMeasurement,
  SourceAsset,
  WorkspaceLayer,
} from './types/forensics';
import { buildInitialSampleAssets, SAMPLE_DEFINITIONS } from './data/sampleEvidence';
import { embedRealLsbClue, loadHtmlImage } from './utils/canvasProcessor';
import {
  clearSavedCase,
  DEFAULT_CAMERA_PREFS,
  flushCaseStateSync,
  loadCaseStateAsync,
  loadCaseStateSync,
  parseAndValidateCaseState,
  PersistedCaseState,
  saveCaseState,
  serializeCaseState,
  WorkspaceCameraPrefs,
} from './utils/caseStorage';
import { parseExifFromBuffer } from './utils/exifParser';
import {
  createLayerFromAsset,
  mergeUploadedAssetsWithoutSamples,
  reorderLayers,
  uncropLayerToOriginal,
} from './utils/workspaceState';
import { TopBar } from './components/TopBar';
import { SourceLibrary } from './components/SourceLibrary';
import { CropStudioModal, CropStudioTarget } from './components/CropStudioModal';
import { DetectiveWorkspace } from './components/DetectiveWorkspace';
import { CompareView } from './components/CompareView';

interface BoardSnapshot {
  layers: WorkspaceLayer[];
  pins: EvidencePin[];
  links: EvidenceLink[];
  measurements: RulerMeasurement[];
  calibration: RulerCalibration | null;
}

const MAX_HISTORY = 30;

function createDefaultWorkspaceLayers(initialAssets: SourceAsset[]): WorkspaceLayer[] {
  if (initialAssets.length < 3) return [];
  const first = createLayerFromAsset(initialAssets[0], 0, { x: 310, y: 260 });
  const second = createLayerFromAsset(initialAssets[2], 1, { x: 640, y: 310 });
  second.rotation = -4;
  return [first, second];
}

export default function App() {
  // Synchronously read localStorage once on initial boot so reload has zero flash
  const bootCacheRef = useRef<{
    state: PersistedCaseState | null;
    needsAsyncIdb: boolean;
    defaultAssets: SourceAsset[];
    defaultLayers: WorkspaceLayer[];
  } | null>(null);

  if (!bootCacheRef.current) {
    const { state, needsAsyncIdb } = loadCaseStateSync();
    const defaultAssets = state ? state.assets : buildInitialSampleAssets();
    const defaultLayers = state ? state.layers : createDefaultWorkspaceLayers(defaultAssets);
    bootCacheRef.current = { state, needsAsyncIdb, defaultAssets, defaultLayers };
  }

  const boot = bootCacheRef.current;

  const [hydrated, setHydrated] = useState(!boot.needsAsyncIdb);
  const [caseName, setCaseName] = useState<string>(
    () => boot.state?.caseName ?? 'Untitled Investigation'
  );
  const [activeView, setActiveView] = useState<AppView>(() => boot.state?.activeView ?? 'source');
  const [assets, setAssets] = useState<SourceAsset[]>(() => boot.defaultAssets);
  const [layers, setLayers] = useState<WorkspaceLayer[]>(() => boot.defaultLayers);
  const [selectedLayerId, setSelectedLayerId] = useState<string | null>(
    () => boot.state?.selectedLayerId ?? boot.defaultLayers[boot.defaultLayers.length - 1]?.id ?? null
  );

  // Lifted Detective Workspace state (survives tab switches AND auto-saves to browser storage)
  const [pins, setPins] = useState<EvidencePin[]>(() => boot.state?.pins ?? []);
  const [links, setLinks] = useState<EvidenceLink[]>(() => boot.state?.links ?? []);
  const [measurements, setMeasurements] = useState<RulerMeasurement[]>(
    () => boot.state?.measurements ?? []
  );
  const [calibration, setCalibration] = useState<RulerCalibration | null>(
    () => boot.state?.calibration ?? null
  );
  const [colorSamples, setColorSamples] = useState<ColorProbeSample[]>(
    () => boot.state?.colorSamples ?? []
  );
  const [camera, setCamera] = useState<WorkspaceCameraPrefs>(
    () => boot.state?.camera ?? { ...DEFAULT_CAMERA_PREFS }
  );

  // Undo / Redo history for workspace board edits
  const [historyPast, setHistoryPast] = useState<BoardSnapshot[]>([]);
  const [historyFuture, setHistoryFuture] = useState<BoardSnapshot[]>([]);
  const [sampleResetTick, setSampleResetTick] = useState(0);

  const [lastSavedAt, setLastSavedAt] = useState<string | null>(() => boot.state?.savedAt ?? null);
  const [saveBackend, setSaveBackend] = useState<'localStorage' | 'indexedDB' | 'none'>(() =>
    boot.needsAsyncIdb ? 'indexedDB' : boot.state ? 'localStorage' : 'none'
  );

  const [cropStudioTarget, setCropStudioTarget] = useState<CropStudioTarget | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Refs for clean async access without side effects inside React state updaters
  const assetsRef = useRef(assets);
  const layersRef = useRef(layers);
  const pinsRef = useRef(pins);
  const linksRef = useRef(links);
  const measurementsRef = useRef(measurements);
  const calibrationRef = useRef(calibration);
  const historyPastRef = useRef(historyPast);
  const historyFutureRef = useRef(historyFuture);
  const latestCaseRef = useRef<Omit<PersistedCaseState, 'version' | 'savedAt'>>({
    caseName,
    activeView,
    assets,
    layers,
    selectedLayerId,
    pins,
    links,
    measurements,
    calibration,
    colorSamples,
    camera,
  });

  assetsRef.current = assets;
  layersRef.current = layers;
  pinsRef.current = pins;
  linksRef.current = links;
  measurementsRef.current = measurements;
  calibrationRef.current = calibration;
  historyPastRef.current = historyPast;
  historyFutureRef.current = historyFuture;
  latestCaseRef.current = {
    caseName,
    activeView,
    assets,
    layers,
    selectedLayerId,
    pins,
    links,
    measurements,
    calibration,
    colorSamples,
    camera,
  };

  const showToast = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 2800);
    return () => window.clearTimeout(t);
  }, [toast]);

  // If the last session spilled over into IndexedDB (large uploaded photos), hydrate it cleanly
  useEffect(() => {
    if (!boot.needsAsyncIdb) return;
    let cancelled = false;

    void loadCaseStateAsync().then((restored) => {
      if (cancelled) return;
      if (restored) {
        setCaseName(restored.caseName);
        setActiveView(restored.activeView);
        setAssets(restored.assets);
        setLayers(restored.layers);
        setSelectedLayerId(restored.selectedLayerId);
        setPins(restored.pins);
        setLinks(restored.links);
        setMeasurements(restored.measurements);
        setCalibration(restored.calibration);
        setColorSamples(restored.colorSamples);
        setCamera(restored.camera);
        setLastSavedAt(restored.savedAt);
        setSaveBackend('indexedDB');
      }
      setHydrated(true);
    });

    return () => {
      cancelled = true;
    };
  }, [boot.needsAsyncIdb]);

  // Prepare a compact snapshot for storage (avoid persisting the runtime-generated 2MB stego PNG for the built-in sample)
  const buildPersistableSnapshot = useCallback(
    (
      source: Omit<PersistedCaseState, 'version' | 'savedAt'> = latestCaseRef.current
    ): Omit<PersistedCaseState, 'version' | 'savedAt'> => {
      const stegoDef = SAMPLE_DEFINITIONS.find((d) => d.embeddedLsbClue);
      if (!stegoDef) return source;
      return {
        ...source,
        assets: source.assets.map((a) =>
          a.id === stegoDef.id && a.origin === 'sample'
            ? { ...a, src: stegoDef.src, originalSrc: stegoDef.src }
            : a
        ),
        layers: source.layers.map((l) =>
          l.assetId === stegoDef.id && !l.cropMeta
            ? { ...l, src: stegoDef.src, originalSrc: stegoDef.src }
            : l
        ),
      };
    },
    []
  );

  // Track the last saved/baseline fingerprint so boot/LSB-encoding/reset do not trigger spurious saves
  const baselineFingerprintRef = useRef<string | null>(null);
  if (baselineFingerprintRef.current === null && !boot.needsAsyncIdb) {
    baselineFingerprintRef.current = serializeCaseState({
      ...buildPersistableSnapshot(latestCaseRef.current),
      savedAt: '',
    });
  }

  // Debounced auto-save to localStorage (with automatic IndexedDB fallback for large payloads)
  useEffect(() => {
    if (!hydrated) return;
    const snapshot = buildPersistableSnapshot();
    const fingerprint = serializeCaseState({ ...snapshot, savedAt: '' });
    if (baselineFingerprintRef.current === null) {
      baselineFingerprintRef.current = fingerprint;
      return;
    }
    if (fingerprint === baselineFingerprintRef.current) return;

    const timer = window.setTimeout(() => {
      const currentSnap = buildPersistableSnapshot();
      const currentFp = serializeCaseState({ ...currentSnap, savedAt: '' });
      if (currentFp === baselineFingerprintRef.current) return;
      void saveCaseState(currentSnap).then((res) => {
        if (res.ok) {
          baselineFingerprintRef.current = currentFp;
          setLastSavedAt(res.savedAt);
          setSaveBackend(res.backend);
        }
      });
    }, 250);

    return () => window.clearTimeout(timer);
  }, [
    hydrated,
    caseName,
    activeView,
    assets,
    layers,
    selectedLayerId,
    pins,
    links,
    measurements,
    calibration,
    colorSamples,
    camera,
    buildPersistableSnapshot,
  ]);

  // Synchronous best-effort flush when closing/hiding the tab if unsaved changes exist
  useEffect(() => {
    const handleFlush = () => {
      if (!hydrated) return;
      const snap = buildPersistableSnapshot();
      const fp = serializeCaseState({ ...snap, savedAt: '' });
      if (fp === baselineFingerprintRef.current) return;
      if (flushCaseStateSync(snap)) {
        baselineFingerprintRef.current = fp;
      }
    };
    const handleVisChange = () => {
      if (document.visibilityState === 'hidden') handleFlush();
    };
    window.addEventListener('beforeunload', handleFlush);
    document.addEventListener('visibilitychange', handleVisChange);
    return () => {
      window.removeEventListener('beforeunload', handleFlush);
      document.removeEventListener('visibilitychange', handleVisChange);
    };
  }, [hydrated, buildPersistableSnapshot]);

  // Embed a genuine LSB steganographic clue into the Harbor Warehouse Blueprint sample
  // only when the raw sample exhibit is present and not yet PNG-encoded.
  useEffect(() => {
    if (!hydrated) return;
    const stegoSample = SAMPLE_DEFINITIONS.find((d) => d.embeddedLsbClue);
    if (!stegoSample || !stegoSample.embeddedLsbClue) return;
    const existing = assetsRef.current.find((a) => a.id === stegoSample.id);
    if (!existing || existing.src.startsWith('data:image/png')) return;

    let cancelled = false;
    void embedRealLsbClue(stegoSample.src, stegoSample.embeddedLsbClue)
      .then((encodedPngUrl) => {
        if (cancelled) return;
        setAssets((prev) =>
          prev.map((a) =>
            a.id === stegoSample.id
              ? { ...a, src: encodedPngUrl, originalSrc: encodedPngUrl }
              : a
          )
        );
        setLayers((prev) =>
          prev.map((l) =>
            l.assetId === stegoSample.id && !l.cropMeta
              ? { ...l, src: encodedPngUrl, originalSrc: encodedPngUrl }
              : l
          )
        );
      })
      .catch(() => {
        // Fallback to raw image if encoding fails
      });

    return () => {
      cancelled = true;
    };
  }, [hydrated, sampleResetTick]);

  // Snapshot helper for Workspace Undo / Redo
  const commitBoardHistory = useCallback(() => {
    const snap: BoardSnapshot = {
      layers: structuredClone(layersRef.current),
      pins: structuredClone(pinsRef.current),
      links: structuredClone(linksRef.current),
      measurements: structuredClone(measurementsRef.current),
      calibration: calibrationRef.current ? structuredClone(calibrationRef.current) : null,
    };
    setHistoryPast((prev) => [...prev.slice(-(MAX_HISTORY - 1)), snap]);
    setHistoryFuture([]);
  }, []);

  const handleUndo = useCallback(() => {
    const past = historyPastRef.current;
    if (past.length === 0) return;
    const previous = past[past.length - 1];
    const currentSnap: BoardSnapshot = {
      layers: structuredClone(layersRef.current),
      pins: structuredClone(pinsRef.current),
      links: structuredClone(linksRef.current),
      measurements: structuredClone(measurementsRef.current),
      calibration: calibrationRef.current ? structuredClone(calibrationRef.current) : null,
    };
    setHistoryPast(past.slice(0, -1));
    setHistoryFuture([currentSnap, ...historyFutureRef.current.slice(0, MAX_HISTORY - 1)]);
    setLayers(previous.layers);
    setPins(previous.pins);
    setLinks(previous.links);
    setMeasurements(previous.measurements);
    setCalibration(previous.calibration);
    setSelectedLayerId((curr) =>
      curr && previous.layers.some((l) => l.id === curr)
        ? curr
        : previous.layers[previous.layers.length - 1]?.id ?? null
    );
    showToast('Undid last workspace change');
  }, [showToast]);

  const handleRedo = useCallback(() => {
    const future = historyFutureRef.current;
    if (future.length === 0) return;
    const next = future[0];
    const currentSnap: BoardSnapshot = {
      layers: structuredClone(layersRef.current),
      pins: structuredClone(pinsRef.current),
      links: structuredClone(linksRef.current),
      measurements: structuredClone(measurementsRef.current),
      calibration: calibrationRef.current ? structuredClone(calibrationRef.current) : null,
    };
    setHistoryFuture(future.slice(1));
    setHistoryPast([...historyPastRef.current.slice(-(MAX_HISTORY - 1)), currentSnap]);
    setLayers(next.layers);
    setPins(next.pins);
    setLinks(next.links);
    setMeasurements(next.measurements);
    setCalibration(next.calibration);
    setSelectedLayerId((curr) =>
      curr && next.layers.some((l) => l.id === curr)
        ? curr
        : next.layers[next.layers.length - 1]?.id ?? null
    );
    showToast('Redid workspace change');
  }, [showToast]);

  // Upload 1 or multiple images with real binary EXIF + GPS parsing
  const handleUploadFiles = useCallback(
    async (fileList: FileList) => {
      const files = Array.from(fileList).filter((f) => f.type.startsWith('image/'));
      if (files.length === 0) return;

      const created: SourceAsset[] = [];

      for (const file of files) {
        try {
          const [buffer, dataUrl] = await Promise.all([
            file.arrayBuffer(),
            new Promise<string>((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () => resolve(String(reader.result));
              reader.onerror = () => reject(reader.error);
              reader.readAsDataURL(file);
            }),
          ]);

          const img = await loadHtmlImage(dataUrl);
          const exif = parseExifFromBuffer(buffer, {
            fileSizeBytes: file.size,
            mimeType: file.type,
            width: img.naturalWidth,
            height: img.naturalHeight,
          });

          const ext = file.type.split('/')[1]?.toUpperCase() || 'IMG';
          const cleanName = file.name.replace(/\.[^/.]+$/, '');

          created.push({
            id: `upload-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            name: cleanName || 'Uploaded Evidence',
            src: dataUrl,
            originalSrc: dataUrl,
            width: img.naturalWidth,
            height: img.naturalHeight,
            originalWidth: img.naturalWidth,
            originalHeight: img.naturalHeight,
            fileFormat: ext === 'JPEG' ? 'JPEG' : ext,
            fileSizeBytes: file.size,
            createdAt: new Date().toISOString().slice(0, 10),
            origin: 'uploaded',
            exif,
          });
        } catch {
          // Skip unreadable image file
        }
      }

      if (created.length > 0) {
        // Compute merged assets & removed samples cleanly outside React state updaters
        const { assets: nextAssets, removedSampleIds } = mergeUploadedAssetsWithoutSamples(
          assetsRef.current,
          created
        );
        setAssets(nextAssets);

        if (removedSampleIds.size > 0) {
          const filteredLayers = layersRef.current.filter(
            (l) => !removedSampleIds.has(l.assetId)
          );
          setLayers(filteredLayers);
          setSelectedLayerId((curr) =>
            curr && filteredLayers.some((l) => l.id === curr)
              ? curr
              : filteredLayers[filteredLayers.length - 1]?.id ?? null
          );
        }

        showToast(
          created.length === 1
            ? `Loaded "${created[0].name}" — built-in samples cleared`
            : `Loaded ${created.length} images — built-in samples cleared`
        );
      }
    },
    [showToast]
  );

  // Manual Save, Export Case (.json), Import Case (.json), and Reset Case
  const handleSaveNow = useCallback(() => {
    const snap = buildPersistableSnapshot();
    const fp = serializeCaseState({ ...snap, savedAt: '' });
    void saveCaseState(snap).then((res) => {
      if (res.ok) {
        baselineFingerprintRef.current = fp;
        setLastSavedAt(res.savedAt);
        setSaveBackend(res.backend);
        showToast(
          res.backend === 'indexedDB'
            ? 'Case saved locally (IndexedDB for high-res assets)'
            : 'Case saved to localStorage'
        );
      } else {
        showToast(`Could not save locally: ${res.error ?? 'storage full'}`);
      }
    });
  }, [buildPersistableSnapshot, showToast]);

  const handleExportCase = useCallback(() => {
    const json = serializeCaseState(latestCaseRef.current);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const slug = (latestCaseRef.current.caseName || 'case')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    const a = document.createElement('a');
    a.href = url;
    a.download = `ImageAnalyzer-${slug || 'case'}-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast('Exported case archive (.json)');
  }, [showToast]);

  const handleImportCaseFile = useCallback(
    (file: File) => {
      const reader = new FileReader();
      reader.onload = () => {
        const parsed = parseAndValidateCaseState(String(reader.result ?? ''));
        if (!parsed) {
          showToast('Invalid or unsupported ImageAnalyzer case file');
          return;
        }
        setCaseName(parsed.caseName);
        setActiveView(parsed.activeView);
        setAssets(parsed.assets);
        setLayers(parsed.layers);
        setSelectedLayerId(parsed.selectedLayerId);
        setPins(parsed.pins);
        setLinks(parsed.links);
        setMeasurements(parsed.measurements);
        setCalibration(parsed.calibration);
        setColorSamples(parsed.colorSamples);
        setCamera(parsed.camera);
        setHistoryPast([]);
        setHistoryFuture([]);
        showToast(`Imported case "${parsed.caseName}"`);
      };
      reader.onerror = () => {
        showToast('Could not read selected case file');
      };
      reader.readAsText(file);
    },
    [showToast]
  );

  const handleResetCase = useCallback(() => {
    void clearSavedCase();
    const freshAssets = buildInitialSampleAssets();
    const freshLayers = createDefaultWorkspaceLayers(freshAssets);
    const freshSelectedId = freshLayers[freshLayers.length - 1]?.id ?? null;
    const freshCamera = { ...DEFAULT_CAMERA_PREFS };
    // Set baseline fingerprint to the fresh state so auto-save stays quiet until the user edits again
    baselineFingerprintRef.current = serializeCaseState({
      ...buildPersistableSnapshot({
        caseName: 'Untitled Investigation',
        activeView: 'source',
        assets: freshAssets,
        layers: freshLayers,
        selectedLayerId: freshSelectedId,
        pins: [],
        links: [],
        measurements: [],
        calibration: null,
        colorSamples: [],
        camera: freshCamera,
      }),
      savedAt: '',
    });
    setCaseName('Untitled Investigation');
    setActiveView('source');
    setAssets(freshAssets);
    setLayers(freshLayers);
    setSelectedLayerId(freshSelectedId);
    setPins([]);
    setLinks([]);
    setMeasurements([]);
    setCalibration(null);
    setColorSamples([]);
    setCamera(freshCamera);
    setHistoryPast([]);
    setHistoryFuture([]);
    setLastSavedAt(null);
    setSaveBackend('none');
    setSampleResetTick((t) => t + 1);
    showToast('Cleared saved session — started fresh case');
  }, [buildPersistableSnapshot, showToast]);

  // Duplicate a source asset into a new editable asset
  const handleDuplicateAsset = useCallback(
    (asset: SourceAsset) => {
      const copy: SourceAsset = {
        ...asset,
        id: `dup-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: `${asset.name} (Copy)`,
        parentAssetId: asset.id,
        origin: 'duplicate',
        createdAt: new Date().toISOString().slice(0, 10),
        cropMeta: asset.cropMeta ? structuredClone(asset.cropMeta) : undefined,
      };
      setAssets((prev) => [copy, ...prev]);
      showToast(`Created duplicate "${copy.name}"`);
    },
    [showToast]
  );

  const handleOpenSourceStudio = useCallback((asset: SourceAsset) => {
    setCropStudioTarget({
      mode: 'create-from-source',
      id: asset.id,
      name: asset.name,
      originalSrc: asset.originalSrc,
      originalWidth: asset.originalWidth,
      originalHeight: asset.originalHeight,
      existingCropMeta: asset.cropMeta,
    });
  }, []);

  const handleOpenLayerRecrop = useCallback((layer: WorkspaceLayer) => {
    setCropStudioTarget({
      mode: 'edit-layer-crop',
      id: layer.id,
      name: layer.name,
      originalSrc: layer.originalSrc,
      originalWidth: layer.originalWidth,
      originalHeight: layer.originalHeight,
      existingCropMeta: layer.cropMeta,
    });
  }, []);

  const handleConfirmCrop = useCallback(
    (result: {
      name: string;
      dataUrl: string;
      width: number;
      height: number;
      cropMeta: CropMeta;
    }) => {
      if (!cropStudioTarget) return;

      if (cropStudioTarget.mode === 'create-from-source') {
        const parent = assets.find((a) => a.id === cropStudioTarget.id);
        if (!parent) {
          setCropStudioTarget(null);
          return;
        }
        const croppedAsset: SourceAsset = {
          id: `crop-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: result.name,
          caseTag: parent.caseTag,
          notes: `Cropped via ${result.cropMeta.mode} mode from ${parent.name}. Original full frame preserved for uncropping.`,
          src: result.dataUrl,
          originalSrc: parent.originalSrc,
          parentAssetId: parent.id,
          width: result.width,
          height: result.height,
          originalWidth: parent.originalWidth,
          originalHeight: parent.originalHeight,
          fileFormat: 'PNG',
          createdAt: new Date().toISOString().slice(0, 10),
          origin: 'cropped',
          cropMeta: result.cropMeta,
          exif: parent.exif,
        };
        setAssets((prev) => [croppedAsset, ...prev]);
        showToast(`Created cropped asset "${croppedAsset.name}"`);
      } else {
        commitBoardHistory();
        setLayers((prev) =>
          prev.map((layer) => {
            if (layer.id !== cropStudioTarget.id) return layer;
            const cx = layer.x + layer.width / 2;
            const cy = layer.y + layer.height / 2;
            const maxSide = Math.max(layer.width, layer.height, 260);
            const ratio = result.width / Math.max(1, result.height);
            const nextW = ratio >= 1 ? maxSide : Math.round(maxSide * ratio);
            const nextH = ratio >= 1 ? Math.round(maxSide / ratio) : maxSide;
            return {
              ...layer,
              name: result.name,
              src: result.dataUrl,
              naturalWidth: result.width,
              naturalHeight: result.height,
              cropMeta: result.cropMeta,
              width: nextW,
              height: nextH,
              x: Math.round(cx - nextW / 2),
              y: Math.round(cy - nextH / 2),
            };
          })
        );
        showToast(`Updated crop bounds for "${result.name}"`);
      }

      setCropStudioTarget(null);
    },
    [assets, cropStudioTarget, commitBoardHistory, showToast]
  );

  const handleConfirmPreFilter = useCallback(
    (result: { name: string; dataUrl: string; width: number; height: number; summary: string }) => {
      if (!cropStudioTarget) return;
      const parent = assets.find((a) => a.id === cropStudioTarget.id);
      if (!parent) {
        setCropStudioTarget(null);
        return;
      }

      const filteredAsset: SourceAsset = {
        id: `flt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: result.name,
        caseTag: parent.caseTag,
        notes: `Pre-filtered from ${parent.name} (${result.summary}).`,
        src: result.dataUrl,
        originalSrc: parent.originalSrc,
        parentAssetId: parent.id,
        width: result.width,
        height: result.height,
        originalWidth: parent.originalWidth,
        originalHeight: parent.originalHeight,
        fileFormat: 'PNG',
        createdAt: new Date().toISOString().slice(0, 10),
        origin: 'filtered',
        exif: parent.exif,
      };
      setAssets((prev) => [filteredAsset, ...prev]);
      showToast(`Created pre-filtered asset "${filteredAsset.name}"`);
      setCropStudioTarget(null);
    },
    [assets, cropStudioTarget, showToast]
  );

  const handleAddAssetToBoard = useCallback(
    (asset: SourceAsset, dropPos?: { x: number; y: number }, switchToWorkspace = false) => {
      commitBoardHistory();
      const layer = createLayerFromAsset(asset, layersRef.current.length, dropPos);
      setLayers((prev) => [...prev, layer]);
      setSelectedLayerId(layer.id);
      if (switchToWorkspace) {
        setActiveView('workspace');
      }
      showToast(`Loaded "${asset.name}" onto Detective Workspace`);
    },
    [commitBoardHistory, showToast]
  );

  const handleDropAssetToWorkspaceNav = useCallback(
    (assetId: string) => {
      const found = assets.find((a) => a.id === assetId);
      if (found) {
        handleAddAssetToBoard(found, undefined, true);
      }
    },
    [assets, handleAddAssetToBoard]
  );

  const handleDeleteAsset = useCallback(
    (assetId: string) => {
      setAssets((prev) => prev.filter((a) => a.id !== assetId));
      showToast('Removed asset from Source Library');
    },
    [showToast]
  );

  const handleUpdateLayer = useCallback(
    (layerId: string, updater: (layer: WorkspaceLayer) => WorkspaceLayer) => {
      setLayers((prev) => prev.map((l) => (l.id === layerId ? updater(l) : l)));
    },
    []
  );

  const handleReorderLayer = useCallback(
    (fromIndex: number, toIndex: number) => {
      commitBoardHistory();
      setLayers((prev) => reorderLayers(prev, fromIndex, toIndex));
    },
    [commitBoardHistory]
  );

  const handleDuplicateLayer = useCallback(
    (layerId: string) => {
      const target = layersRef.current.find((l) => l.id === layerId);
      if (!target) return;
      commitBoardHistory();
      const dup: WorkspaceLayer = {
        ...structuredClone(target),
        id: `layer-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: `${target.name} (Copy)`,
        x: target.x + 28,
        y: target.y + 28,
      };
      setLayers((prev) => [...prev, dup]);
      setSelectedLayerId(dup.id);
    },
    [commitBoardHistory]
  );

  const handleDeleteLayer = useCallback(
    (layerId: string) => {
      commitBoardHistory();
      setLayers((prev) => prev.filter((l) => l.id !== layerId));
      setSelectedLayerId((prev) => (prev === layerId ? null : prev));
    },
    [commitBoardHistory]
  );

  const handleRestoreOriginalLayer = useCallback(
    (layerId: string) => {
      commitBoardHistory();
      setLayers((prev) =>
        prev.map((l) => (l.id === layerId ? uncropLayerToOriginal(l) : l))
      );
      showToast('Restored layer to full uncropped original');
    },
    [commitBoardHistory, showToast]
  );

  return (
    <div className="h-screen w-screen flex flex-col overflow-hidden bg-[#0A0D12] text-[#F1F5F9]">
      <TopBar
        activeView={activeView}
        onChangeView={setActiveView}
        onUploadFiles={handleUploadFiles}
        onDropAssetToWorkspace={handleDropAssetToWorkspaceNav}
        sourceCount={assets.length}
        layerCount={layers.length}
        caseName={caseName}
        onChangeCaseName={setCaseName}
        lastSavedAt={lastSavedAt}
        saveBackend={saveBackend}
        onSaveNow={handleSaveNow}
        onExportCase={handleExportCase}
        onImportCaseFile={handleImportCaseFile}
        onResetCase={handleResetCase}
      />

      <div key={activeView} className="flex-1 min-h-0 flex flex-col overflow-hidden animate-view-enter">
        {activeView === 'source' && (
          <SourceLibrary
            assets={assets}
            onUploadFiles={handleUploadFiles}
            onOpenAssetStudio={handleOpenSourceStudio}
            onDuplicateAsset={handleDuplicateAsset}
            onLoadToWorkspace={(asset) => handleAddAssetToBoard(asset, undefined, true)}
            onDeleteAsset={handleDeleteAsset}
          />
        )}

        {activeView === 'workspace' && (
          <DetectiveWorkspace
            sourceAssets={assets}
            layers={layers}
            selectedLayerId={selectedLayerId}
            onSelectLayer={setSelectedLayerId}
            onAddAssetToBoard={(asset, pos) => handleAddAssetToBoard(asset, pos, false)}
            onOpenSourceCrop={handleOpenSourceStudio}
            onReorderLayer={handleReorderLayer}
            onUpdateLayer={handleUpdateLayer}
            onDuplicateLayer={handleDuplicateLayer}
            onDeleteLayer={handleDeleteLayer}
            onRestoreOriginalLayer={handleRestoreOriginalLayer}
            onOpenLayerRecrop={handleOpenLayerRecrop}
            pins={pins}
            onChangePins={setPins}
            links={links}
            onChangeLinks={setLinks}
            measurements={measurements}
            onChangeMeasurements={setMeasurements}
            calibration={calibration}
            onChangeCalibration={setCalibration}
            colorSamples={colorSamples}
            onChangeColorSamples={setColorSamples}
            camera={camera}
            onChangeCamera={setCamera}
            canUndo={historyPast.length > 0}
            canRedo={historyFuture.length > 0}
            onUndo={handleUndo}
            onRedo={handleRedo}
            onCommitHistory={commitBoardHistory}
          />
        )}

        {activeView === 'compare' && <CompareView assets={assets} />}
      </div>

      {cropStudioTarget && (
        <CropStudioModal
          target={cropStudioTarget}
          onClose={() => setCropStudioTarget(null)}
          onDuplicate={
            cropStudioTarget.mode === 'create-from-source'
              ? () => {
                  const found = assets.find((a) => a.id === cropStudioTarget.id);
                  if (found) handleDuplicateAsset(found);
                  setCropStudioTarget(null);
                }
              : undefined
          }
          onRestoreOriginal={
            cropStudioTarget.mode === 'edit-layer-crop'
              ? () => {
                  handleRestoreOriginalLayer(cropStudioTarget.id);
                  setCropStudioTarget(null);
                }
              : undefined
          }
          onConfirmCrop={handleConfirmCrop}
          onConfirmPreFilter={
            cropStudioTarget.mode === 'create-from-source' ? handleConfirmPreFilter : undefined
          }
        />
      )}

      {/* Subtle Transient Toast Feedback */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-4 left-1/2 z-50 px-4 py-2 rounded-md bg-[#161E2B] border border-amber-500/50 text-xs font-medium text-slate-100 shadow-xl animate-toast"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
