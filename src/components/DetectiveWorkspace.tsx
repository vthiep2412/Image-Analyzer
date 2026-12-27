import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Crosshair,
  Download,
  Hand,
  Map as MapIcon,
  Maximize2,
  Minus,
  MousePointer2,
  PanelLeftClose,
  PanelLeftOpen,
  Pipette,
  Plus,
  Redo2,
  RotateCw,
  Ruler,
  Search,
  Undo2,
} from 'lucide-react';
import {
  CanvasTool,
  ColorProbeSample,
  EvidenceLink,
  EvidencePin,
  LsbScanResult,
  Point2D,
  RulerCalibration,
  RulerMeasurement,
  RulerUnit,
  SourceAsset,
  WorkspaceLayer,
} from '../types/forensics';
import {
  loadHtmlImage,
  renderForensicFilteredImage,
  scanImageSteganography,
} from '../utils/canvasProcessor';
import { WorkspaceCameraPrefs } from '../utils/caseStorage';
import { calculateRealWorldDistance, rgbToHex } from '../utils/forensicsMath';
import {
  computeFitViewTransform,
  computePanToCenterWorldPoint,
  computeZoomAroundPoint,
  getRotatedLayerBounds,
} from '../utils/workspaceNavigation';
import { buildCssFilterString, toggleEvidencePinLink } from '../utils/workspaceState';
import { CanvasToolbox, PinSubMode } from './CanvasToolbox';
import { InlineNumberField } from './NumericInput';
import {
  WorkspaceContextMenu,
  WorkspaceContextMenuState,
} from './WorkspaceContextMenu';
import { WorkspaceInspector, InspectorTab } from './WorkspaceInspector';
import { WorkspaceMiniMap } from './WorkspaceMiniMap';

interface DetectiveWorkspaceProps {
  sourceAssets: SourceAsset[];
  layers: WorkspaceLayer[];
  selectedLayerId: string | null;
  onSelectLayer: (layerId: string | null) => void;
  onAddAssetToBoard: (asset: SourceAsset, dropPos?: { x: number; y: number }) => void;
  onOpenSourceCrop: (asset: SourceAsset) => void;
  onReorderLayer: (fromIndex: number, toIndex: number) => void;
  onUpdateLayer: (layerId: string, updater: (layer: WorkspaceLayer) => WorkspaceLayer) => void;
  onDuplicateLayer: (layerId: string) => void;
  onDeleteLayer: (layerId: string) => void;
  onRestoreOriginalLayer: (layerId: string) => void;
  onOpenLayerRecrop: (layer: WorkspaceLayer) => void;
  // Lifted persistent board annotations & camera
  pins: EvidencePin[];
  onChangePins: React.Dispatch<React.SetStateAction<EvidencePin[]>>;
  links: EvidenceLink[];
  onChangeLinks: React.Dispatch<React.SetStateAction<EvidenceLink[]>>;
  measurements: RulerMeasurement[];
  onChangeMeasurements: React.Dispatch<React.SetStateAction<RulerMeasurement[]>>;
  calibration: RulerCalibration | null;
  onChangeCalibration: React.Dispatch<React.SetStateAction<RulerCalibration | null>>;
  colorSamples: ColorProbeSample[];
  onChangeColorSamples: React.Dispatch<React.SetStateAction<ColorProbeSample[]>>;
  camera: WorkspaceCameraPrefs;
  onChangeCamera: React.Dispatch<React.SetStateAction<WorkspaceCameraPrefs>>;
  // Undo / Redo
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onCommitHistory: () => void;
}

interface LoupeState {
  visible: boolean;
  clientX: number;
  clientY: number;
  imgX: number;
  imgY: number;
  r: number;
  g: number;
  b: number;
  hex: string;
  layerName: string;
  layerId: string;
}

export const DetectiveWorkspace: React.FC<DetectiveWorkspaceProps> = ({
  sourceAssets,
  layers,
  selectedLayerId,
  onSelectLayer,
  onAddAssetToBoard,
  onOpenSourceCrop,
  onReorderLayer,
  onUpdateLayer,
  onDuplicateLayer,
  onDeleteLayer,
  onRestoreOriginalLayer,
  onOpenLayerRecrop,
  pins,
  onChangePins: setPins,
  links,
  onChangeLinks: setLinks,
  measurements,
  onChangeMeasurements: setMeasurements,
  calibration,
  onChangeCalibration: setCalibration,
  colorSamples,
  onChangeColorSamples: setColorSamples,
  camera,
  onChangeCamera,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onCommitHistory,
}) => {
  const [trayOpen, setTrayOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('layers');
  const [activeTool, setActiveTool] = useState<CanvasTool>('select');
  const [pinSubMode, setPinSubMode] = useState<PinSubMode>('place-link');
  const [hoveredLinkId, setHoveredLinkId] = useState<string | null>(null);
  const [loupeZoom, setLoupeZoom] = useState<4 | 8 | 16>(8);
  const [isSpaceHeld, setIsSpaceHeld] = useState(false);
  const [isDraggingPan, setIsDraggingPan] = useState(false);
  const [viewportSize, setViewportSize] = useState({ width: 960, height: 680 });
  const [contextMenu, setContextMenu] = useState<WorkspaceContextMenuState | null>(null);
  const [isCanvasDropOver, setIsCanvasDropOver] = useState(false);

  const { zoom, pan, wheelMode, miniMapOpen } = camera;

  const setZoom = useCallback(
    (updater: number | ((z: number) => number)) => {
      onChangeCamera((prev) => ({
        ...prev,
        zoom: typeof updater === 'function' ? updater(prev.zoom) : updater,
      }));
    },
    [onChangeCamera]
  );

  const setPan = useCallback(
    (updater: Point2D | ((p: Point2D) => Point2D)) => {
      onChangeCamera((prev) => ({
        ...prev,
        pan: typeof updater === 'function' ? updater(prev.pan) : updater,
      }));
    },
    [onChangeCamera]
  );

  const setWheelMode = useCallback(
    (updater: 'zoom' | 'pan' | ((m: 'zoom' | 'pan') => 'zoom' | 'pan')) => {
      onChangeCamera((prev) => ({
        ...prev,
        wheelMode: typeof updater === 'function' ? updater(prev.wheelMode) : updater,
      }));
    },
    [onChangeCamera]
  );

  const setMiniMapOpen = useCallback(
    (updater: boolean | ((o: boolean) => boolean)) => {
      onChangeCamera((prev) => ({
        ...prev,
        miniMapOpen: typeof updater === 'function' ? updater(prev.miniMapOpen) : updater,
      }));
    },
    [onChangeCamera]
  );

  const spaceHeldRef = useRef(false);
  const zoomRef = useRef(zoom);
  const panRef = useRef(pan);
  useEffect(() => {
    zoomRef.current = zoom;
  }, [zoom]);
  useEffect(() => {
    panRef.current = pan;
  }, [pan]);

  // Cached forensic rendered URLs keyed by layerId + filter signature
  const [forensicUrls, setForensicUrls] = useState<Record<string, string>>({});
  const forensicKeyRef = useRef<Record<string, string>>({});

  // Transient interactive tool state
  const [linkingFromPinId, setLinkingFromPinId] = useState<string | null>(null);
  const [draftRuler, setDraftRuler] = useState<{ p1: Point2D; p2: Point2D } | null>(null);

  const [loupe, setLoupe] = useState<LoupeState | null>(null);
  const loupeCanvasRef = useRef<HTMLCanvasElement>(null);
  const probeImageCacheRef = useRef<
    Map<string, { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; w: number; h: number }>
  >(new Map());

  const [lsbScanResult, setLsbScanResult] = useState<LsbScanResult | null>(null);
  const [isScanningLsb, setIsScanningLsb] = useState(false);

  const boardRef = useRef<HTMLDivElement>(null);

  const selectedLayer = useMemo(
    () => layers.find((l) => l.id === selectedLayerId) ?? null,
    [layers, selectedLayerId]
  );

  // Track board viewport dimensions for accurate mini-map & Fit-to-View calculations
  useEffect(() => {
    const el = boardRef.current;
    if (!el) return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setViewportSize({ width: rect.width, height: rect.height });
      }
    };
    updateSize();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(updateSize);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', updateSize);
    return () => window.removeEventListener('resize', updateSize);
  }, []);

  const handleFitBoard = useCallback(() => {
    const rect = boardRef.current?.getBoundingClientRect();
    const w = rect?.width || viewportSize.width;
    const h = rect?.height || viewportSize.height;
    const fit = computeFitViewTransform(layers, pins, w, h, 56);
    setZoom(fit.zoom);
    setPan(fit.pan);
  }, [layers, pins, viewportSize.width, viewportSize.height]);

  const handleResetView = useCallback(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, []);

  const handleZoomByStep = useCallback(
    (delta: number) => {
      const rect = boardRef.current?.getBoundingClientRect();
      const anchor = {
        x: (rect?.width ?? viewportSize.width) / 2,
        y: (rect?.height ?? viewportSize.height) / 2,
      };
      const next = computeZoomAroundPoint(
        zoomRef.current,
        panRef.current,
        zoomRef.current + delta,
        anchor,
        0.25,
        3
      );
      setZoom(next.zoom);
      setPan(next.pan);
    },
    [viewportSize.width, viewportSize.height]
  );

  const handleDropPinAt = useCallback(
    (boardPt: Point2D) => {
      onCommitHistory();
      setPins((prev) => {
        const nextNumber = prev.length > 0 ? Math.max(...prev.map((p) => p.number)) + 1 : 1;
        return [
          ...prev,
          {
            id: `pin-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            number: nextNumber,
            x: Math.round(boardPt.x),
            y: Math.round(boardPt.y),
            label: `Clue #${nextNumber}`,
            note: '',
            color: 'crimson',
          },
        ];
      });
    },
    [onCommitHistory, setPins]
  );

  // Non-passive wheel listener for smooth cursor-anchored zoom and 2D pan navigation
  useEffect(() => {
    const el = boardRef.current;
    if (!el) return;

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      setContextMenu(null);

      const rect = el.getBoundingClientRect();
      const anchor = { x: e.clientX - rect.left, y: e.clientY - rect.top };
      const shouldZoom =
        e.ctrlKey || e.metaKey || (wheelMode === 'zoom' && !e.shiftKey && !e.altKey);

      if (shouldZoom) {
        const intensity = e.ctrlKey || e.metaKey ? 0.004 : 0.0018;
        const zoomFactor = Math.exp(-e.deltaY * intensity);
        const targetZoom = zoomRef.current * zoomFactor;
        const next = computeZoomAroundPoint(
          zoomRef.current,
          panRef.current,
          targetZoom,
          anchor,
          0.25,
          3
        );
        setZoom(next.zoom);
        setPan(next.pan);
      } else {
        // Pan with scroll wheel (Shift+wheel pans horizontally in zoom mode; full 2D pan in pan mode)
        const dx =
          e.shiftKey && Math.abs(e.deltaX) < 1
            ? -e.deltaY
            : -e.deltaX;
        const dy = e.shiftKey && Math.abs(e.deltaX) < 1 ? 0 : -e.deltaY;
        setPan((prev) => ({
          x: Math.round(prev.x + dx),
          y: Math.round(prev.y + dy),
        }));
      }
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [wheelMode]);

  // Global keyboard controls for Space+drag panning, arrows, zoom, tool switching, and layer nudging
  useEffect(() => {
    const isTypingTarget = (target: EventTarget | null): boolean => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        target.isContentEditable
      );
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target)) return;

      if (e.code === 'Space') {
        e.preventDefault();
        if (!spaceHeldRef.current) {
          spaceHeldRef.current = true;
          setIsSpaceHeld(true);
        }
        return;
      }

      if (e.key === 'Escape') {
        setContextMenu(null);
        setLinkingFromPinId(null);
        setLoupe(null);
        setActiveTool('select');
        return;
      }

      // Arrow keys: nudge selected unlocked layer, or pan canvas when no layer selected
      if (
        e.key === 'ArrowUp' ||
        e.key === 'ArrowDown' ||
        e.key === 'ArrowLeft' ||
        e.key === 'ArrowRight'
      ) {
        e.preventDefault();
        const step = e.shiftKey ? 20 : 4;
        const panStep = e.shiftKey ? 160 : 64;
        if (selectedLayer && !selectedLayer.locked) {
          const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
          const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
          onUpdateLayer(selectedLayer.id, (l) => ({ ...l, x: l.x + dx, y: l.y + dy }));
        } else {
          const dx = e.key === 'ArrowLeft' ? panStep : e.key === 'ArrowRight' ? -panStep : 0;
          const dy = e.key === 'ArrowUp' ? panStep : e.key === 'ArrowDown' ? -panStep : 0;
          setPan((prev) => ({ x: prev.x + dx, y: prev.y + dy }));
        }
        return;
      }

      // Undo / Redo shortcuts (Ctrl/Cmd + Z, Ctrl/Cmd + Shift + Z, Ctrl/Cmd + Y)
      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        const lowerMod = e.key.toLowerCase();
        if (lowerMod === 'z') {
          e.preventDefault();
          if (e.shiftKey) onRedo();
          else onUndo();
          return;
        }
        if (lowerMod === 'y') {
          e.preventDefault();
          onRedo();
          return;
        }
        return;
      }

      if (e.altKey) return;

      const lower = e.key.toLowerCase();
      if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        handleZoomByStep(0.15);
      } else if (e.key === '-') {
        e.preventDefault();
        handleZoomByStep(-0.15);
      } else if (lower === 'f' || e.key === '0') {
        e.preventDefault();
        handleFitBoard();
      } else if (e.key === '1') {
        e.preventDefault();
        handleResetView();
      } else if (lower === 'm') {
        e.preventDefault();
        setMiniMapOpen((o) => !o);
      } else if (lower === 'v') {
        setActiveTool('select');
        setLoupe(null);
        setLinkingFromPinId(null);
      } else if (lower === 'p') {
        setActiveTool('pin');
        setLoupe(null);
      } else if (lower === 'r') {
        setActiveTool('ruler');
        setLoupe(null);
        setLinkingFromPinId(null);
      } else if (lower === 'l') {
        setActiveTool('loupe');
        setLinkingFromPinId(null);
      } else if (e.key === ']' && selectedLayer) {
        const idx = layers.findIndex((l) => l.id === selectedLayer.id);
        if (idx >= 0 && idx < layers.length - 1) onReorderLayer(idx, idx + 1);
      } else if (e.key === '[' && selectedLayer) {
        const idx = layers.findIndex((l) => l.id === selectedLayer.id);
        if (idx > 0) onReorderLayer(idx, idx - 1);
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedLayer && !selectedLayer.locked) {
        e.preventDefault();
        onDeleteLayer(selectedLayer.id);
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        spaceHeldRef.current = false;
        setIsSpaceHeld(false);
      }
    };

    const handleBlur = () => {
      spaceHeldRef.current = false;
      setIsSpaceHeld(false);
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleBlur);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleBlur);
    };
  }, [
    selectedLayer,
    layers,
    onUpdateLayer,
    onReorderLayer,
    onDeleteLayer,
    handleZoomByStep,
    handleFitBoard,
    handleResetView,
    onUndo,
    onRedo,
    setPan,
    setMiniMapOpen,
  ]);

  // Clear stale LSB scan when switching layers
  useEffect(() => {
    setLsbScanResult(null);
  }, [selectedLayerId]);

  // Recompute forensic filtered DataURL whenever a layer's forensic filter settings change
  // and prune deleted layer entries so cached DataURLs don't leak memory.
  useEffect(() => {
    let cancelled = false;
    const activeIds = new Set(layers.map((l) => l.id));

    for (const cachedId of Object.keys(forensicKeyRef.current)) {
      if (!activeIds.has(cachedId)) {
        delete forensicKeyRef.current[cachedId];
      }
    }
    setForensicUrls((prev) => {
      const stale = Object.keys(prev).filter((id) => !activeIds.has(id));
      if (stale.length === 0) return prev;
      const next = { ...prev };
      stale.forEach((id) => delete next[id]);
      return next;
    });

    layers.forEach((layer) => {
      const f = layer.forensic;
      const sig = JSON.stringify([
        layer.src,
        f.mode,
        f.elaQuality,
        f.elaGain,
        f.channelMono,
        f.bitPlaneChannel,
        f.bitPlaneIndex,
        f.colorMatchTarget,
        f.colorMatchTolerance,
      ]);

      if (f.mode === 'none') {
        if (forensicKeyRef.current[layer.id] !== 'none') {
          forensicKeyRef.current[layer.id] = 'none';
          setForensicUrls((prev) => {
            const next = { ...prev };
            delete next[layer.id];
            return next;
          });
        }
        return;
      }

      if (forensicKeyRef.current[layer.id] === sig) return;
      forensicKeyRef.current[layer.id] = sig;

      void renderForensicFilteredImage(layer.src, f).then((url) => {
        if (cancelled) return;
        if (forensicKeyRef.current[layer.id] === sig) {
          setForensicUrls((prev) => ({ ...prev, [layer.id]: url }));
        }
      });
    });

    return () => {
      cancelled = true;
    };
  }, [layers]);

  // Convert client pointer coords into logical board coordinates
  const clientToBoard = useCallback(
    (clientX: number, clientY: number): Point2D => {
      const rect = boardRef.current?.getBoundingClientRect();
      if (!rect) return { x: 0, y: 0 };
      return {
        x: (clientX - rect.left - pan.x) / zoom,
        y: (clientY - rect.top - pan.y) / zoom,
      };
    },
    [pan, zoom]
  );

  // Layer / Pin / Ruler transform drag refs
  const dragRef = useRef<
    | null
    | { type: 'pan'; startX: number; startY: number; origPan: Point2D }
    | { type: 'move-layer'; layerId: string; startBoard: Point2D; origX: number; origY: number }
    | {
        type: 'resize-layer';
        layerId: string;
        startBoard: Point2D;
        origW: number;
        origH: number;
        aspect: number;
      }
    | {
        type: 'rotate-layer';
        layerId: string;
        centerX: number;
        centerY: number;
        startAngle: number;
        origRotation: number;
      }
    | { type: 'move-pin'; pinId: string }
    | { type: 'draw-ruler'; p1: Point2D }
  >(null);

  const startBoardPan = useCallback(
    (clientX: number, clientY: number) => {
      setIsDraggingPan(true);
      dragRef.current = {
        type: 'pan',
        startX: clientX,
        startY: clientY,
        origPan: { ...panRef.current },
      };
    },
    []
  );

  const handleBoardPointerDown = (e: React.PointerEvent) => {
    // Ignore right-click here (handled by custom context menu)
    if (e.button === 2) return;
    setContextMenu(null);

    // Space + Drag OR Middle-Mouse Drag always pans the workspace regardless of active tool
    if (spaceHeldRef.current || e.button === 1) {
      e.preventDefault();
      startBoardPan(e.clientX, e.clientY);
      return;
    }

    const boardPt = clientToBoard(e.clientX, e.clientY);

    if (activeTool === 'pin') {
      if (pinSubMode === 'place-link') {
        handleDropPinAt(boardPt);
        setLinkingFromPinId(null);
      } else {
        setLinkingFromPinId(null);
      }
      return;
    }

    if (activeTool === 'ruler') {
      dragRef.current = { type: 'draw-ruler', p1: boardPt };
      setDraftRuler({ p1: boardPt, p2: boardPt });
      return;
    }

    if (activeTool === 'select') {
      onSelectLayer(null);
      startBoardPan(e.clientX, e.clientY);
    }
  };

  // Ensure probe offscreen canvas is cached for fast Loupe pixel sampling
  const ensureProbeCanvas = useCallback(
    async (layer: WorkspaceLayer) => {
      const src = forensicUrls[layer.id] ?? layer.src;
      const key = `${layer.id}::${src.slice(0, 64)}::${src.length}`;
      const existing = probeImageCacheRef.current.get(key);
      if (existing) return existing;

      const img = await loadHtmlImage(src);
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
      ctx.drawImage(img, 0, 0);
      const entry = { canvas, ctx, w: img.naturalWidth, h: img.naturalHeight };
      // Cap offscreen probe canvas cache to 12 entries to prevent memory leaks
      if (probeImageCacheRef.current.size >= 12) {
        const oldestKey = probeImageCacheRef.current.keys().next().value;
        if (oldestKey) probeImageCacheRef.current.delete(oldestKey);
      }
      probeImageCacheRef.current.set(key, entry);
      return entry;
    },
    [forensicUrls]
  );

  const updateLoupeOnLayer = useCallback(
    async (e: React.PointerEvent, layer: WorkspaceLayer) => {
      const boardPt = clientToBoard(e.clientX, e.clientY);
      const cx = layer.x + layer.width / 2;
      const cy = layer.y + layer.height / 2;
      const rad = (-layer.rotation * Math.PI) / 180;
      const dx = boardPt.x - cx;
      const dy = boardPt.y - cy;
      const localX = dx * Math.cos(rad) - dy * Math.sin(rad) + layer.width / 2;
      const localY = dx * Math.sin(rad) + dy * Math.cos(rad) + layer.height / 2;

      if (localX < 0 || localY < 0 || localX > layer.width || localY > layer.height) {
        setLoupe(null);
        return;
      }

      const cached = await ensureProbeCanvas(layer);
      const imgX = Math.max(
        0,
        Math.min(cached.w - 1, Math.floor((localX / layer.width) * cached.w))
      );
      const imgY = Math.max(
        0,
        Math.min(cached.h - 1, Math.floor((localY / layer.height) * cached.h))
      );
      const px = cached.ctx.getImageData(imgX, imgY, 1, 1).data;

      setLoupe({
        visible: true,
        clientX: e.clientX,
        clientY: e.clientY,
        imgX,
        imgY,
        r: px[0],
        g: px[1],
        b: px[2],
        hex: rgbToHex(px[0], px[1], px[2]),
        layerName: layer.name,
        layerId: layer.id,
      });

      const lc = loupeCanvasRef.current;
      if (lc) {
        const lctx = lc.getContext('2d')!;
        lctx.imageSmoothingEnabled = false;
        lctx.clearRect(0, 0, lc.width, lc.height);
        const sampleRadius = loupeZoom === 16 ? 5 : loupeZoom === 8 ? 10 : 18;
        lctx.drawImage(
          cached.canvas,
          imgX - sampleRadius,
          imgY - sampleRadius,
          sampleRadius * 2 + 1,
          sampleRadius * 2 + 1,
          0,
          0,
          lc.width,
          lc.height
        );
      }
    },
    [clientToBoard, ensureProbeCanvas, loupeZoom]
  );

  const handleBoardPointerMove = (e: React.PointerEvent) => {
    const drag = dragRef.current;
    if (!drag) return;

    if (drag.type === 'pan') {
      setPan({
        x: drag.origPan.x + (e.clientX - drag.startX),
        y: drag.origPan.y + (e.clientY - drag.startY),
      });
    } else if (drag.type === 'move-layer') {
      const pt = clientToBoard(e.clientX, e.clientY);
      const dx = pt.x - drag.startBoard.x;
      const dy = pt.y - drag.startBoard.y;
      onUpdateLayer(drag.layerId, (l) => ({
        ...l,
        x: Math.round(drag.origX + dx),
        y: Math.round(drag.origY + dy),
      }));
    } else if (drag.type === 'resize-layer') {
      const pt = clientToBoard(e.clientX, e.clientY);
      const dx = pt.x - drag.startBoard.x;
      const nextW = Math.max(80, Math.round(drag.origW + dx));
      const nextH = Math.max(60, Math.round(nextW / drag.aspect));
      onUpdateLayer(drag.layerId, (l) => ({ ...l, width: nextW, height: nextH }));
    } else if (drag.type === 'rotate-layer') {
      const pt = clientToBoard(e.clientX, e.clientY);
      const angle = (Math.atan2(pt.y - drag.centerY, pt.x - drag.centerX) * 180) / Math.PI;
      let nextRot = drag.origRotation + (angle - drag.startAngle);
      if (e.shiftKey) {
        nextRot = Math.round(nextRot / 15) * 15;
      }
      while (nextRot > 180) nextRot -= 360;
      while (nextRot < -180) nextRot += 360;
      onUpdateLayer(drag.layerId, (l) => ({ ...l, rotation: Math.round(nextRot) }));
    } else if (drag.type === 'move-pin') {
      const pt = clientToBoard(e.clientX, e.clientY);
      setPins((prev) =>
        prev.map((p) =>
          p.id === drag.pinId ? { ...p, x: Math.round(pt.x), y: Math.round(pt.y) } : p
        )
      );
    } else if (drag.type === 'draw-ruler') {
      const pt = clientToBoard(e.clientX, e.clientY);
      setDraftRuler({ p1: drag.p1, p2: pt });
    }
  };

  const handleBoardPointerUp = () => {
    const drag = dragRef.current;
    if (drag?.type === 'draw-ruler' && draftRuler) {
      const dist = Math.hypot(draftRuler.p2.x - draftRuler.p1.x, draftRuler.p2.y - draftRuler.p1.y);
      if (dist >= 12) {
        onCommitHistory();
        const isFirst = measurements.length === 0;
        const m: RulerMeasurement = {
          id: `ruler-${Date.now()}`,
          p1: draftRuler.p1,
          p2: draftRuler.p2,
          isCalibration: isFirst,
          label: isFirst ? 'Reference' : `M${measurements.length}`,
        };
        setMeasurements((prev) => [...prev, m]);
        if (isFirst) {
          setCalibration({
            pixelDistance: dist,
            realDistance: 10,
            unit: 'cm',
          });
        }
      }
      setDraftRuler(null);
    }
    setIsDraggingPan(false);
    dragRef.current = null;
  };

  const handleDeleteMeasurement = useCallback(
    (id: string) => {
      onCommitHistory();
      setMeasurements((prev) => {
        const next = prev.filter((m) => m.id !== id);
        if (next.length === 0) {
          setCalibration(null);
        } else if (!next.some((m) => m.isCalibration)) {
          const first = next[0];
          const dist = Math.hypot(first.p2.x - first.p1.x, first.p2.y - first.p1.y);
          next[0] = { ...first, isCalibration: true, label: 'Reference' };
          setCalibration((c) => ({
            pixelDistance: dist,
            realDistance: c?.realDistance ?? 10,
            unit: c?.unit ?? 'cm',
          }));
        }
        return next;
      });
    },
    [onCommitHistory, setMeasurements, setCalibration]
  );

  const handleUndoLastMeasurement = useCallback(() => {
    onCommitHistory();
    setMeasurements((prev) => {
      if (prev.length === 0) return prev;
      const next = prev.slice(0, -1);
      if (next.length === 0) setCalibration(null);
      return next;
    });
  }, [onCommitHistory, setMeasurements, setCalibration]);

  const handleRunLsbScan = async () => {
    if (!selectedLayer) return;
    setIsScanningLsb(true);
    try {
      const res = await scanImageSteganography(
        selectedLayer.src,
        selectedLayer.exif.extractedStrings ?? []
      );
      setLsbScanResult(res);
    } finally {
      setIsScanningLsb(false);
    }
  };

  const handleApplyColorMatch = (sample: ColorProbeSample | null) => {
    if (!selectedLayer) return;
    if (!sample) {
      onUpdateLayer(selectedLayer.id, (l) => ({
        ...l,
        forensic: { ...l.forensic, mode: 'none', colorMatchTarget: null },
      }));
      return;
    }
    onUpdateLayer(selectedLayer.id, (l) => ({
      ...l,
      forensic: {
        ...l.forensic,
        mode: 'color-match',
        colorMatchTarget: { r: sample.r, g: sample.g, b: sample.b },
      },
    }));
  };

  const handleExportBoardPng = async () => {
    // Compute full bounding box across all visible layers, pins, and ruler measurements
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    for (const layer of layers) {
      if (!layer.visible) continue;
      const b = getRotatedLayerBounds(layer);
      minX = Math.min(minX, b.minX);
      minY = Math.min(minY, b.minY);
      maxX = Math.max(maxX, b.maxX);
      maxY = Math.max(maxY, b.maxY);
    }
    for (const pin of pins) {
      minX = Math.min(minX, pin.x - 24);
      minY = Math.min(minY, pin.y - 24);
      maxX = Math.max(maxX, pin.x + 24);
      maxY = Math.max(maxY, pin.y + 24);
    }
    for (const m of measurements) {
      minX = Math.min(minX, m.p1.x - 48, m.p2.x - 48);
      minY = Math.min(minY, m.p1.y - 28, m.p2.y - 28);
      maxX = Math.max(maxX, m.p1.x + 48, m.p2.x + 48);
      maxY = Math.max(maxY, m.p1.y + 28, m.p2.y + 28);
    }

    const margin = 60;
    const hasContent = Number.isFinite(minX) && Number.isFinite(maxX);
    const originX = hasContent ? Math.floor(minX - margin) : 0;
    const originY = hasContent ? Math.floor(minY - margin) : 0;
    const rawW = hasContent ? Math.ceil(maxX - minX + margin * 2) : 1600;
    const rawH = hasContent ? Math.ceil(maxY - minY + margin * 2) : 1000;

    const maxEdge = 2400;
    const scale = Math.min(1, maxEdge / Math.max(rawW, rawH, 1));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(400, Math.round(rawW * scale));
    canvas.height = Math.max(300, Math.round(rawH * scale));
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#080B10';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.save();
    ctx.scale(scale, scale);
    ctx.translate(-originX, -originY);

    for (const layer of layers) {
      if (!layer.visible) continue;
      try {
        const img = await loadHtmlImage(forensicUrls[layer.id] ?? layer.src);
        ctx.save();
        ctx.globalAlpha = layer.opacity / 100;
        ctx.filter = buildCssFilterString(layer.adjustments);
        ctx.globalCompositeOperation =
          layer.blendMode === 'normal'
            ? 'source-over'
            : (layer.blendMode as GlobalCompositeOperation);
        const cx = layer.x + layer.width / 2;
        const cy = layer.y + layer.height / 2;
        ctx.translate(cx, cy);
        ctx.rotate((layer.rotation * Math.PI) / 180);
        ctx.drawImage(img, -layer.width / 2, -layer.height / 2, layer.width, layer.height);
        ctx.restore();
      } catch {
        // skip unloaded image
      }
    }

    // Draw calibrated ruler measurements
    measurements.forEach((m) => {
      const info = calculateRealWorldDistance(m.p1, m.p2, calibration);
      const color = m.isCalibration ? '#F59E0B' : '#38BDF8';
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      if (m.isCalibration) ctx.setLineDash([5, 3]);
      ctx.beginPath();
      ctx.moveTo(m.p1.x, m.p1.y);
      ctx.lineTo(m.p2.x, m.p2.y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(m.p1.x, m.p1.y, 4, 0, Math.PI * 2);
      ctx.arc(m.p2.x, m.p2.y, 4, 0, Math.PI * 2);
      ctx.fill();

      const labelText = m.isCalibration
        ? `REF ${calibration?.realDistance ?? 10} ${calibration?.unit ?? 'cm'}`
        : info.realDistance != null
          ? `${info.realDistance} ${info.unit}`
          : `${info.pixelDistance} px`;
      const mx = (m.p1.x + m.p2.x) / 2;
      const my = (m.p1.y + m.p2.y) / 2;
      ctx.fillStyle = '#0B0F17';
      ctx.fillRect(mx - 44, my - 22, 88, 18);
      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      ctx.strokeRect(mx - 44, my - 22, 88, 18);
      ctx.fillStyle = '#F8FAFC';
      ctx.font = '10px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(labelText, mx, my - 13);
      ctx.restore();
    });

    ctx.strokeStyle = '#EF4444';
    ctx.lineWidth = 2.5;
    links.forEach((lk) => {
      const a = pins.find((p) => p.id === lk.fromPinId);
      const b = pins.find((p) => p.id === lk.toPinId);
      if (a && b) {
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
    });

    pins.forEach((pin) => {
      ctx.fillStyle = '#EF4444';
      ctx.beginPath();
      ctx.arc(pin.x, pin.y, 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.font = 'bold 11px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(pin.number), pin.x, pin.y);
    });

    ctx.restore();

    const a = document.createElement('a');
    a.href = canvas.toDataURL('image/png');
    a.download = `ImageAnalyzer-Board-${Date.now()}.png`;
    a.click();
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden bg-[#080B10]">
      {/* ================= LEFT COLLAPSIBLE SOURCE EVIDENCE TRAY ================= */}
      {trayOpen && (
        <aside
          aria-label="Source evidence tray"
          className="w-full lg:w-60 max-h-44 lg:max-h-none shrink-0 border-b lg:border-b-0 lg:border-r border-[#1E2634] bg-[#11161F] flex flex-col min-h-0 animate-fade-in"
        >
          <div className="px-3.5 py-3 border-b border-[#1E2634] flex items-center justify-between">
            <div>
              <h2 className="text-xs font-semibold text-slate-200">Source Tray</h2>
              <p className="text-[11px] text-slate-400">Drag onto board or click +</p>
            </div>
            <button
              type="button"
              onClick={() => setTrayOpen(false)}
              aria-label="Collapse source tray"
              className="p-1 text-slate-400 hover:text-slate-100 rounded cursor-pointer"
            >
              <PanelLeftClose className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
            {sourceAssets.map((asset) => (
              <div
                key={asset.id}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData('application/x-imageanalyzer-asset', asset.id);
                  e.dataTransfer.effectAllowed = 'copy';
                }}
                onDoubleClick={() => onOpenSourceCrop(asset)}
                title="Drag onto canvas to place, or double-click to crop or pre-filter"
                className="group p-2 rounded-lg bg-[#0C1018] border border-[#1E2634] hover:border-amber-500/50 transition-all duration-150 cursor-grab active:cursor-grabbing"
              >
                <div className="aspect-[16/10] w-full rounded overflow-hidden checkerboard-bg mb-2">
                  <img
                    src={asset.src}
                    alt={asset.name}
                    referrerPolicy="no-referrer"
                    className={`w-full h-full transition-transform duration-200 group-hover:scale-[1.03] ${
                      asset.origin === 'cropped' ? 'object-contain p-1' : 'object-cover'
                    }`}
                  />
                </div>
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-slate-200 truncate">{asset.name}</p>
                    <p className="text-[10px] font-mono text-slate-500 tabular-nums">
                      {asset.width} × {asset.height}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label={`Add ${asset.name} to board`}
                    onClick={() => onAddAssetToBoard(asset)}
                    className="p-1.5 rounded bg-[#182130] hover:bg-amber-500 text-amber-400 hover:text-[#0A0D12] transition-colors shrink-0 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </aside>
      )}

      {/* ================= CENTER DETECTIVE BOARD CANVAS ================= */}
      <div className="flex-1 min-w-0 flex flex-col relative overflow-hidden">
        {/* Workspace Precision Toolbar */}
        <div className="min-h-11 py-1.5 shrink-0 border-b border-[#1E2634] bg-[#0D121A] px-2.5 flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex items-center gap-1">
            {!trayOpen && (
              <button
                type="button"
                onClick={() => setTrayOpen(true)}
                aria-label="Open source tray"
                className="p-1.5 mr-0.5 text-slate-400 hover:text-slate-100 hover:bg-[#18202D] rounded cursor-pointer"
              >
                <PanelLeftOpen className="w-4 h-4" aria-hidden="true" />
              </button>
            )}

            {(
              [
                { id: 'select', label: 'Select', icon: MousePointer2 },
                { id: 'pin', label: 'Pin & String', icon: Crosshair },
                { id: 'ruler', label: 'Ruler', icon: Ruler },
                { id: 'loupe', label: 'Loupe', icon: Pipette },
              ] as {
                id: CanvasTool;
                label: string;
                icon: React.ComponentType<{ className?: string }>;
              }[]
            ).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setActiveTool(id);
                  setLoupe(null);
                  setLinkingFromPinId(null);
                }}
                aria-pressed={activeTool === id}
                className={`inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-md transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTool === id
                    ? 'bg-amber-500 text-[#0A0D12] font-semibold shadow-sm'
                    : 'text-slate-300 hover:text-white hover:bg-[#171F2C]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{label}</span>
              </button>
            ))}

            <div className="h-4 w-px bg-[#232D3F] mx-0.5 hidden sm:block" />

            <button
              type="button"
              onClick={onUndo}
              disabled={!canUndo}
              aria-label="Undo workspace change"
              title="Undo (Ctrl+Z)"
              className="p-1 text-slate-300 hover:text-white hover:bg-[#171F2C] rounded transition-colors disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
            >
              <Undo2 className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onRedo}
              disabled={!canRedo}
              aria-label="Redo workspace change"
              title="Redo (Ctrl+Shift+Z)"
              className="p-1 text-slate-300 hover:text-white hover:bg-[#171F2C] rounded transition-colors disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
            >
              <Redo2 className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {/* Scroll Wheel Mode Toggle (Zoom vs Pan) */}
            <button
              type="button"
              onClick={() => setWheelMode((m) => (m === 'zoom' ? 'pan' : 'zoom'))}
              title={
                wheelMode === 'zoom'
                  ? 'Scroll wheel zooms toward cursor (click to switch to Scroll = Pan)'
                  : 'Scroll wheel pans board (Ctrl+Scroll zooms; click to switch to Scroll = Zoom)'
              }
              aria-label={`Scroll wheel mode: ${wheelMode}`}
              className="hidden sm:inline-flex items-center gap-1 px-1.5 py-1 text-[11px] font-mono text-slate-300 hover:text-white bg-[#131924] hover:bg-[#1B2435] border border-[#232D3F] rounded-md transition-colors cursor-pointer whitespace-nowrap"
            >
              <span>Wheel:</span>
              <span className="text-amber-400 font-semibold uppercase">{wheelMode}</span>
            </button>

            {/* Mini-Map Toggle */}
            <button
              type="button"
              onClick={() => setMiniMapOpen((o) => !o)}
              aria-pressed={miniMapOpen}
              aria-label="Toggle Workspace Mini-Map"
              title="Toggle Mini-Map (M)"
              className={`inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                miniMapOpen
                  ? 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                  : 'bg-[#131924] text-slate-300 border-[#232D3F] hover:text-white'
              }`}
            >
              <MapIcon className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden xl:inline">Map</span>
            </button>

            {/* Directly Typable Zoom Controls */}
            <div className="inline-flex items-center gap-0.5 bg-[#131924] border border-[#232D3F] rounded-md px-1 py-0.5">
              <button
                type="button"
                aria-label="Zoom out"
                onClick={() => handleZoomByStep(-0.15)}
                className="p-1 text-slate-300 hover:text-white cursor-pointer"
              >
                <Minus className="w-3 h-3" aria-hidden="true" />
              </button>
              <InlineNumberField
                ariaLabel="Canvas zoom percentage"
                value={Math.round(zoom * 100)}
                min={25}
                max={300}
                step={5}
                suffix="%"
                onChange={(pct) => setZoom(pct / 100)}
                widthClass="w-9"
                className="border-transparent bg-transparent py-0"
              />
              <button
                type="button"
                aria-label="Zoom in"
                onClick={() => handleZoomByStep(0.15)}
                className="p-1 text-slate-300 hover:text-white cursor-pointer"
              >
                <Plus className="w-3 h-3" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={handleFitBoard}
                title="Fit all exhibits into view (F)"
                aria-label="Fit board to view"
                className="inline-flex items-center gap-1 px-1.5 text-[10px] font-mono text-slate-400 hover:text-amber-400 border-l border-[#232D3F] cursor-pointer"
              >
                <Maximize2 className="w-3 h-3" aria-hidden="true" />
                Fit
              </button>
            </div>

            <button
              type="button"
              onClick={handleExportBoardPng}
              className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-200 bg-[#171F2C] hover:bg-[#222D3F] border border-[#253042] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
              Export
            </button>
          </div>
        </div>

        {/* Interactive Board Viewport */}
        <div
          ref={boardRef}
          data-testid="workspace-canvas"
          onContextMenu={(e) => {
            e.preventDefault();
            setContextMenu({
              clientX: e.clientX,
              clientY: e.clientY,
              target: { kind: 'canvas', boardPt: clientToBoard(e.clientX, e.clientY) },
            });
          }}
          onDragOver={(e) => {
            e.preventDefault();
            setIsCanvasDropOver(true);
          }}
          onDragLeave={() => setIsCanvasDropOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsCanvasDropOver(false);
            const assetId = e.dataTransfer.getData('application/x-imageanalyzer-asset');
            const asset = sourceAssets.find((a) => a.id === assetId);
            if (asset) {
              const pt = clientToBoard(e.clientX, e.clientY);
              onAddAssetToBoard(asset, pt);
            }
          }}
          onPointerDown={handleBoardPointerDown}
          onPointerMove={handleBoardPointerMove}
          onPointerUp={handleBoardPointerUp}
          onPointerLeave={() => {
            handleBoardPointerUp();
            setLoupe(null);
          }}
          className={`flex-1 relative overflow-hidden forensic-grid-bg select-none touch-none ${
            isCanvasDropOver ? 'ring-2 ring-inset ring-amber-400' : ''
          } ${
            isSpaceHeld || isDraggingPan
              ? isDraggingPan
                ? 'cursor-grabbing'
                : 'cursor-grab'
              : activeTool === 'ruler' ||
                  activeTool === 'loupe' ||
                  (activeTool === 'pin' && pinSubMode === 'place-link')
                ? 'cursor-crosshair'
                : activeTool === 'pin' && pinSubMode === 'unstring'
                  ? 'cursor-pointer'
                  : 'cursor-grab active:cursor-grabbing'
          }`}
        >
          {/* DEDICATED FLOATING TOOLBOX FOR PIN / RULER / LOUPE */}
          <CanvasToolbox
            activeTool={activeTool}
            onCloseTool={() => {
              setActiveTool('select');
              setLoupe(null);
              setLinkingFromPinId(null);
            }}
            pinSubMode={pinSubMode}
            onChangePinSubMode={(m) => {
              setPinSubMode(m);
              setLinkingFromPinId(null);
            }}
            pins={pins}
            links={links}
            linkingFromPinId={linkingFromPinId}
            onCancelLinking={() => setLinkingFromPinId(null)}
            onDeleteLink={(id) => {
              onCommitHistory();
              setLinks((prev) => prev.filter((l) => l.id !== id));
            }}
            onUnstringAll={() => {
              onCommitHistory();
              setLinks([]);
            }}
            onClearAllPins={() => {
              onCommitHistory();
              setPins([]);
              setLinks([]);
              setLinkingFromPinId(null);
            }}
            calibration={calibration}
            measurements={measurements}
            onUpdateCalibrationReal={(realDistance, unit: RulerUnit) =>
              setCalibration((prev) => ({
                pixelDistance: prev?.pixelDistance ?? 100,
                realDistance,
                unit,
              }))
            }
            onDeleteMeasurement={handleDeleteMeasurement}
            onUndoLastMeasurement={handleUndoLastMeasurement}
            onClearMeasurements={() => {
              onCommitHistory();
              setMeasurements([]);
              setCalibration(null);
            }}
            loupeZoom={loupeZoom}
            onChangeLoupeZoom={setLoupeZoom}
            colorSamples={colorSamples}
            onApplyColorMatch={handleApplyColorMatch}
            onClearColorSamples={() => {
              setColorSamples([]);
              handleApplyColorMatch(null);
            }}
          />

          {/* Empty Workspace Prompt */}
          {layers.length === 0 && (
            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none px-6 text-center">
              <Search className="w-8 h-8 text-slate-600 mb-3" aria-hidden="true" />
              <p className="text-sm font-semibold text-slate-300">Detective Board Ready</p>
              <p className="text-xs text-slate-500 mt-1 max-w-sm">
                Drag any evidence image from the Source Tray on the left onto this board, or click the + button to load layers for overlapping, rotating, and forensic inspection.
              </p>
            </div>
          )}

          {/* World Transform Container */}
          <div
            data-testid="workspace-world"
            style={{
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
              transformOrigin: '0 0',
            }}
            className="absolute inset-0"
          >
            {/* Image Layers */}
            {layers.map((layer, zIdx) => {
              if (!layer.visible) return null;
              const isSelected = selectedLayerId === layer.id;
              const displaySrc = forensicUrls[layer.id] ?? layer.src;
              const cssFilter = buildCssFilterString(layer.adjustments);

              return (
                <div
                  key={layer.id}
                  data-testid={`workspace-layer-${layer.id}`}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    onSelectLayer(layer.id);
                    setContextMenu({
                      clientX: e.clientX,
                      clientY: e.clientY,
                      target: {
                        kind: 'layer',
                        layerId: layer.id,
                        boardPt: clientToBoard(e.clientX, e.clientY),
                      },
                    });
                  }}
                  onPointerDown={(e) => {
                    // Ignore right-click (handled by custom context menu)
                    if (e.button === 2) return;
                    // Allow Space+drag or middle-mouse to bubble cleanly to board pan
                    if (spaceHeldRef.current || e.button === 1) return;

                    setContextMenu(null);
                    if (activeTool === 'loupe') {
                      e.stopPropagation();
                      onSelectLayer(layer.id);
                      if (loupe && loupe.layerId === layer.id) {
                        const newSample: ColorProbeSample = {
                          id: `clr-${Date.now()}`,
                          r: loupe.r,
                          g: loupe.g,
                          b: loupe.b,
                          hex: loupe.hex,
                          x: loupe.imgX,
                          y: loupe.imgY,
                          layerName: layer.name,
                        };
                        setColorSamples((prev) => [newSample, ...prev].slice(0, 8));
                      }
                      return;
                    }
                    if (activeTool !== 'select') return;
                    e.stopPropagation();
                    onSelectLayer(layer.id);
                    if (layer.locked) return;
                    onCommitHistory();
                    dragRef.current = {
                      type: 'move-layer',
                      layerId: layer.id,
                      startBoard: clientToBoard(e.clientX, e.clientY),
                      origX: layer.x,
                      origY: layer.y,
                    };
                  }}
                  onPointerMove={(e) => {
                    if (activeTool === 'loupe' && !spaceHeldRef.current) {
                      void updateLoupeOnLayer(e, layer);
                    }
                  }}
                  style={{
                    left: layer.x,
                    top: layer.y,
                    width: layer.width,
                    height: layer.height,
                    transform: `rotate(${layer.rotation}deg)`,
                    opacity: layer.opacity / 100,
                    mixBlendMode: layer.blendMode,
                    zIndex: zIdx + 1,
                  }}
                  className={`absolute ${
                    activeTool === 'select' && !layer.locked ? 'cursor-move' : ''
                  }`}
                >
                  <img
                    src={displaySrc}
                    alt={layer.name}
                    draggable={false}
                    referrerPolicy="no-referrer"
                    style={{ filter: cssFilter }}
                    className={`w-full h-full object-contain pointer-events-none select-none transition-[filter] duration-150 ${
                      isSelected ? 'ring-2 ring-amber-400' : 'ring-1 ring-white/10'
                    }`}
                  />

                  {/* Selection Transform Handles (Rotate + Resize) */}
                  {isSelected && activeTool === 'select' && !layer.locked && (
                    <>
                      <div className="absolute -top-9 left-1/2 -translate-x-1/2 flex flex-col items-center">
                        <button
                          type="button"
                          aria-label={`Rotate ${layer.name}`}
                          onPointerDown={(e) => {
                            if (e.button === 2 || spaceHeldRef.current || e.button === 1) return;
                            e.stopPropagation();
                            onCommitHistory();
                            const cx = layer.x + layer.width / 2;
                            const cy = layer.y + layer.height / 2;
                            const pt = clientToBoard(e.clientX, e.clientY);
                            dragRef.current = {
                              type: 'rotate-layer',
                              layerId: layer.id,
                              centerX: cx,
                              centerY: cy,
                              startAngle: (Math.atan2(pt.y - cy, pt.x - cx) * 180) / Math.PI,
                              origRotation: layer.rotation,
                            };
                          }}
                          className="w-6 h-6 rounded-full bg-amber-500 text-[#0A0D12] border-2 border-[#0A0D12] shadow flex items-center justify-center cursor-grab active:cursor-grabbing hover:scale-110"
                        >
                          <RotateCw className="w-3 h-3" aria-hidden="true" />
                        </button>
                        <div className="w-px h-3 bg-amber-400" />
                      </div>

                      <button
                        type="button"
                        aria-label={`Resize ${layer.name}`}
                        onPointerDown={(e) => {
                          if (e.button === 2 || spaceHeldRef.current || e.button === 1) return;
                          e.stopPropagation();
                          onCommitHistory();
                          dragRef.current = {
                            type: 'resize-layer',
                            layerId: layer.id,
                            startBoard: clientToBoard(e.clientX, e.clientY),
                            origW: layer.width,
                            origH: layer.height,
                            aspect: layer.width / Math.max(1, layer.height),
                          };
                        }}
                        className="absolute -right-2 -bottom-2 w-4 h-4 rounded-xs bg-amber-500 border-2 border-[#0A0D12] shadow cursor-nwse-resize"
                      />

                      <div className="pointer-events-none absolute -bottom-7 left-0 px-2 py-0.5 bg-[#0D121B]/90 border border-[#253042] rounded text-[10px] font-mono text-slate-200 whitespace-nowrap tabular-nums">
                        {layer.name} · {Math.round(layer.rotation)}°
                        {layer.forensic.mode !== 'none'
                          ? ` · ${layer.forensic.mode.toUpperCase()}`
                          : ''}
                      </div>
                    </>
                  )}
                </div>
              );
            })}

            {/* Red-String Investigation Threads (Clickable to Unstring!) & Scale Ruler SVG Overlay */}
            <svg
              className="absolute inset-0 overflow-visible pointer-events-none"
              style={{ zIndex: layers.length + 10 }}
            >
              {/* Red Evidence Strings */}
              {links.map((lk) => {
                const a = pins.find((p) => p.id === lk.fromPinId);
                const b = pins.find((p) => p.id === lk.toPinId);
                if (!a || !b) return null;
                const isHovered = hoveredLinkId === lk.id;
                const canClickString = activeTool === 'pin';
                const mx = (a.x + b.x) / 2;
                const my = (a.y + b.y) / 2;
                return (
                  <g key={lk.id}>
                    <line
                      x1={a.x}
                      y1={a.y}
                      x2={b.x}
                      y2={b.y}
                      stroke="rgba(0,0,0,0.65)"
                      strokeWidth={isHovered ? 6 : 4}
                    />
                    <line
                      x1={a.x}
                      y1={a.y}
                      x2={b.x}
                      y2={b.y}
                      stroke={isHovered ? '#FBBF24' : '#EF4444'}
                      strokeWidth={isHovered ? 3 : 2}
                      strokeDasharray={isHovered && pinSubMode === 'unstring' ? '5 3' : undefined}
                      strokeLinecap="round"
                    />
                    {/* Wide invisible hit target so clicking (in Pin mode) or right-clicking any red string unstrings it cleanly */}
                    <line
                      x1={a.x}
                      y1={a.y}
                      x2={b.x}
                      y2={b.y}
                      stroke="transparent"
                      strokeWidth={16}
                      className={
                        canClickString
                          ? 'pointer-events-auto cursor-pointer'
                          : 'pointer-events-auto'
                      }
                      onPointerEnter={() => canClickString && setHoveredLinkId(lk.id)}
                      onPointerLeave={() =>
                        setHoveredLinkId((curr) => (curr === lk.id ? null : curr))
                      }
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setContextMenu({
                          clientX: e.clientX,
                          clientY: e.clientY,
                          target: {
                            kind: 'link',
                            linkId: lk.id,
                            boardPt: clientToBoard(e.clientX, e.clientY),
                          },
                        });
                      }}
                      onPointerDown={(e) => {
                        if (e.button === 2 || spaceHeldRef.current || e.button === 1) return;
                        if (!canClickString) return;
                        e.stopPropagation();
                        setLinks((prev) => prev.filter((item) => item.id !== lk.id));
                        setHoveredLinkId(null);
                      }}
                    >
                      <title>
                        {canClickString ? 'Click to unstring' : 'Right-click to unstring'}
                      </title>
                    </line>
                    {isHovered && canClickString && (
                      <g className="pointer-events-none">
                        <rect
                          x={mx - 42}
                          y={my - 24}
                          width={84}
                          height={18}
                          rx={4}
                          fill="#0B0F17"
                          stroke="#F59E0B"
                          strokeWidth={1}
                        />
                        <text
                          x={mx}
                          y={my - 12}
                          textAnchor="middle"
                          fill="#FBBF24"
                          fontSize={10}
                          fontFamily="Plus Jakarta Sans, sans-serif"
                        >
                          Click to unstring
                        </text>
                      </g>
                    )}
                  </g>
                );
              })}

              {/* Calibrated Ruler Measurements */}
              {measurements.map((m) => {
                const info = calculateRealWorldDistance(m.p1, m.p2, calibration);
                const mx = (m.p1.x + m.p2.x) / 2;
                const my = (m.p1.y + m.p2.y) / 2;
                const labelText = m.isCalibration
                  ? `REF ${calibration?.realDistance ?? 10} ${calibration?.unit ?? 'cm'}`
                  : info.realDistance != null
                    ? `${info.realDistance} ${info.unit}`
                    : `${info.pixelDistance} px`;
                return (
                  <g key={m.id}>
                    <line
                      x1={m.p1.x}
                      y1={m.p1.y}
                      x2={m.p2.x}
                      y2={m.p2.y}
                      stroke={m.isCalibration ? '#F59E0B' : '#38BDF8'}
                      strokeWidth={2}
                      strokeDasharray={m.isCalibration ? '5 3' : undefined}
                    />
                    <circle
                      cx={m.p1.x}
                      cy={m.p1.y}
                      r={4}
                      fill={m.isCalibration ? '#F59E0B' : '#38BDF8'}
                    />
                    <circle
                      cx={m.p2.x}
                      cy={m.p2.y}
                      r={4}
                      fill={m.isCalibration ? '#F59E0B' : '#38BDF8'}
                    />
                    <rect
                      x={mx - 44}
                      y={my - 22}
                      width={88}
                      height={18}
                      rx={3}
                      fill="#0B0F17"
                      stroke={m.isCalibration ? '#F59E0B' : '#38BDF8'}
                      strokeWidth={1}
                    />
                    <text
                      x={mx}
                      y={my - 10}
                      textAnchor="middle"
                      fill="#F8FAFC"
                      fontSize={10}
                      fontFamily="IBM Plex Mono, monospace"
                    >
                      {labelText}
                    </text>
                  </g>
                );
              })}

              {/* Live Draft Ruler */}
              {draftRuler && (
                <line
                  x1={draftRuler.p1.x}
                  y1={draftRuler.p1.y}
                  x2={draftRuler.p2.x}
                  y2={draftRuler.p2.y}
                  stroke="#F59E0B"
                  strokeWidth={2}
                  strokeDasharray="4 3"
                />
              )}
            </svg>

            {/* Interactive Numbered Evidence Pins */}
            {pins.map((pin) => {
              const isLinkSource = linkingFromPinId === pin.id;
              return (
                <button
                  key={pin.id}
                  type="button"
                  aria-label={`Evidence Pin ${pin.number}${pin.note ? `: ${pin.note}` : ''}`}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setContextMenu({
                      clientX: e.clientX,
                      clientY: e.clientY,
                      target: {
                        kind: 'pin',
                        pinId: pin.id,
                        boardPt: { x: pin.x, y: pin.y },
                      },
                    });
                  }}
                  onPointerDown={(e) => {
                    if (e.button === 2) return;
                    if (spaceHeldRef.current || e.button === 1) return;
                    e.stopPropagation();
                    setContextMenu(null);
                    if (activeTool === 'pin') {
                      if (pinSubMode === 'move') {
                        dragRef.current = { type: 'move-pin', pinId: pin.id };
                        return;
                      }
                      // Place/Link or Unstring: clicking two pins toggles (links or unstrings) the connection
                      if (!linkingFromPinId) {
                        setLinkingFromPinId(pin.id);
                      } else if (linkingFromPinId === pin.id) {
                        setLinkingFromPinId(null);
                      } else {
                        setLinks((prev) => {
                          const { links: nextLinks } = toggleEvidencePinLink(
                            prev,
                            linkingFromPinId,
                            pin.id,
                            (fromPinId, toPinId) => ({
                              id: `link-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                              fromPinId,
                              toPinId,
                            })
                          );
                          return nextLinks;
                        });
                        setLinkingFromPinId(null);
                      }
                    }
                  }}
                  style={{ left: pin.x, top: pin.y, zIndex: layers.length + 20 }}
                  className={`absolute -translate-x-1/2 -translate-y-1/2 w-7 h-7 rounded-full font-mono text-xs font-bold text-white shadow-lg flex items-center justify-center border-2 transition-transform hover:scale-110 animate-pin-pop ${
                    activeTool === 'pin' && pinSubMode === 'move'
                      ? 'cursor-move'
                      : 'cursor-pointer'
                  } ${
                    isLinkSource
                      ? 'bg-amber-500 text-[#0A0D12] border-white scale-110'
                      : 'bg-rose-600 border-[#0A0D12]'
                  }`}
                >
                  {pin.number}
                  {pin.note && (
                    <span className="pointer-events-none absolute left-8 top-1/2 -translate-y-1/2 px-2 py-0.5 bg-[#0D121B]/95 border border-rose-500/40 rounded text-[11px] font-sans font-normal text-slate-100 whitespace-nowrap max-w-[180px] truncate">
                      {pin.note}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Floating Forensic Magnifier Loupe HUD */}
          {activeTool === 'loupe' && loupe?.visible && (
            <div
              style={{
                left: Math.min(window.innerWidth - 420, loupe.clientX + 24),
                top: Math.max(70, loupe.clientY - 190),
              }}
              className="fixed z-40 pointer-events-none bg-[#0D121B] border border-amber-500/70 rounded-lg p-2 shadow-2xl w-[166px] animate-fade-in"
            >
              <div className="relative w-[148px] h-[148px] rounded overflow-hidden border border-[#253042] bg-black">
                <canvas
                  ref={loupeCanvasRef}
                  width={148}
                  height={148}
                  className="w-full h-full block"
                />
                <div className="absolute inset-0 flex items-center justify-center">
                  <div className="w-2.5 h-2.5 border border-amber-400" />
                </div>
              </div>
              <div className="mt-2 flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
                <span className="inline-flex items-center gap-1.5 text-slate-100">
                  <span
                    className="w-3 h-3 rounded-xs border border-white/20"
                    style={{ backgroundColor: loupe.hex }}
                  />
                  {loupe.hex}
                </span>
                <span className="text-slate-400">
                  {loupe.imgX},{loupe.imgY}
                </span>
              </div>
              <p className="text-[10px] text-amber-400/90 mt-0.5">
                {loupeZoom}× · Click to save color
              </p>
            </div>
          )}

          {/* Space-Panning Live Indicator */}
          {isSpaceHeld && (
            <div
              data-testid="space-pan-indicator"
              className="pointer-events-none absolute bottom-3 left-3 z-30 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-amber-500 text-[#0A0D12] text-xs font-semibold shadow-lg animate-fade-in"
            >
              <Hand className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Pan Mode — Drag to move board</span>
            </div>
          )}

          {/* INTERACTIVE WORKSPACE MINI-MAP */}
          <WorkspaceMiniMap
            layers={layers}
            selectedLayerId={selectedLayerId}
            pins={pins}
            links={links}
            measurements={measurements}
            pan={pan}
            zoom={zoom}
            viewportSize={viewportSize}
            forensicUrls={forensicUrls}
            open={miniMapOpen}
            onToggleOpen={() => setMiniMapOpen((o) => !o)}
            onChangePan={setPan}
            onFitBoard={handleFitBoard}
          />
        </div>
      </div>

      {/* CUSTOM WORKSPACE RIGHT-CLICK CONTEXT MENU (mounted outside canvas overflow-hidden) */}
      <WorkspaceContextMenu
        menu={contextMenu}
        layers={layers}
        pins={pins}
        links={links}
        measurementsCount={measurements.length}
        activeTool={activeTool}
        miniMapOpen={miniMapOpen}
        onClose={() => setContextMenu(null)}
        onDuplicateLayer={onDuplicateLayer}
        onDeleteLayer={onDeleteLayer}
        onRotateLayer={(layerId, deltaOrExact, absolute) =>
          onUpdateLayer(layerId, (l) => {
            let next = absolute ? deltaOrExact : l.rotation + deltaOrExact;
            while (next > 180) next -= 360;
            while (next < -180) next += 360;
            return { ...l, rotation: Math.round(next) };
          })
        }
        onMoveLayerOrder={(layerId, action) => {
          const idx = layers.findIndex((l) => l.id === layerId);
          if (idx < 0) return;
          if (action === 'front') onReorderLayer(idx, layers.length - 1);
          else if (action === 'forward') onReorderLayer(idx, Math.min(layers.length - 1, idx + 1));
          else if (action === 'backward') onReorderLayer(idx, Math.max(0, idx - 1));
          else if (action === 'back') onReorderLayer(idx, 0);
        }}
        onToggleLayerVisible={(layerId) =>
          onUpdateLayer(layerId, (l) => ({ ...l, visible: !l.visible }))
        }
        onToggleLayerLocked={(layerId) =>
          onUpdateLayer(layerId, (l) => ({ ...l, locked: !l.locked }))
        }
        onOpenLayerRecrop={onOpenLayerRecrop}
        onRestoreOriginalLayer={onRestoreOriginalLayer}
        onQuickForensicMode={(layerId, mode) =>
          onUpdateLayer(layerId, (l) => ({
            ...l,
            forensic: { ...l.forensic, mode },
          }))
        }
        onCenterOnLayer={(layer) => {
          const cx = layer.x + layer.width / 2;
          const cy = layer.y + layer.height / 2;
          setPan(
            computePanToCenterWorldPoint(
              { x: cx, y: cy },
              viewportSize.width,
              viewportSize.height,
              zoomRef.current
            )
          );
        }}
        onDropPinAt={(pt) => {
          handleDropPinAt(pt);
          setActiveTool('pin');
        }}
        onStartLinkFromPin={(pinId) => {
          setActiveTool('pin');
          setPinSubMode('place-link');
          setLinkingFromPinId(pinId);
        }}
        onUnstringPinConnections={(pinId) =>
          setLinks((prev) =>
            prev.filter((l) => l.fromPinId !== pinId && l.toPinId !== pinId)
          )
        }
        onDeletePin={(pinId) => {
          setPins((prev) => prev.filter((p) => p.id !== pinId));
          setLinks((prev) =>
            prev.filter((l) => l.fromPinId !== pinId && l.toPinId !== pinId)
          );
        }}
        onDeleteLink={(linkId) =>
          setLinks((prev) => prev.filter((l) => l.id !== linkId))
        }
        onUnstringAll={() => setLinks([])}
        onChangeTool={(tool) => {
          setActiveTool(tool);
          setLoupe(null);
          setLinkingFromPinId(null);
        }}
        onZoomIn={() => handleZoomByStep(0.15)}
        onZoomOut={() => handleZoomByStep(-0.15)}
        onResetZoom={handleResetView}
        onFitBoard={handleFitBoard}
        onToggleMiniMap={() => setMiniMapOpen((o) => !o)}
        onClearMeasurements={() => {
          setMeasurements([]);
          setCalibration(null);
        }}
        onExportPng={handleExportBoardPng}
      />

      {/* ================= RIGHT FORENSIC INSPECTOR DOCK ================= */}
      <WorkspaceInspector
        activeTab={inspectorTab}
        onChangeTab={setInspectorTab}
        layers={layers}
        selectedLayer={selectedLayer}
        onSelectLayer={(id) => onSelectLayer(id)}
        onReorderLayer={onReorderLayer}
        onUpdateLayer={onUpdateLayer}
        onDuplicateLayer={onDuplicateLayer}
        onDeleteLayer={onDeleteLayer}
        onRestoreOriginalLayer={onRestoreOriginalLayer}
        onOpenLayerRecrop={onOpenLayerRecrop}
        lsbScanResult={lsbScanResult}
        isScanningLsb={isScanningLsb}
        onRunLsbScan={handleRunLsbScan}
        colorSamples={colorSamples}
        onApplyColorMatch={handleApplyColorMatch}
        onDeleteColorSample={(id) =>
          setColorSamples((prev) => prev.filter((s) => s.id !== id))
        }
        pins={pins}
        links={links}
        onUpdatePin={(pinId, patch) =>
          setPins((prev) => prev.map((p) => (p.id === pinId ? { ...p, ...patch } : p)))
        }
        onDeletePin={(pinId) => {
          setPins((prev) => prev.filter((p) => p.id !== pinId));
          setLinks((prev) => prev.filter((l) => l.fromPinId !== pinId && l.toPinId !== pinId));
        }}
        onDeleteLink={(linkId) => setLinks((prev) => prev.filter((l) => l.id !== linkId))}
        onUnstringAll={() => setLinks([])}
        calibration={calibration}
        measurements={measurements}
        onUpdateCalibrationReal={(realDistance, unit: RulerUnit) =>
          setCalibration((prev) => ({
            pixelDistance: prev?.pixelDistance ?? 100,
            realDistance,
            unit,
          }))
        }
        onDeleteMeasurement={handleDeleteMeasurement}
        onClearMeasurements={() => {
          setMeasurements([]);
          setCalibration(null);
        }}
        activeTool={activeTool}
        onSelectTool={(t) => {
          setActiveTool(t);
          setLoupe(null);
          setLinkingFromPinId(null);
        }}
      />
    </div>
  );
};
