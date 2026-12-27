import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Crop,
  Maximize2,
  PenTool,
  RotateCcw,
  Scan,
  Sliders,
  Square,
  X,
} from 'lucide-react';
import {
  CropMeta,
  CropMode,
  ForensicFilterMode,
  ForensicFilterSettings,
  Point2D,
  VisualAdjustments,
} from '../types/forensics';
import {
  executeDocumentCrop,
  executeFreeFormCrop,
  executeFreeFormDocumentCrop,
  executeSquareCrop,
  renderForensicFilteredImage,
  renderPreFilteredAsset,
} from '../utils/canvasProcessor';
import { extractFourCornersFromPolygon } from '../utils/homography';
import {
  ADJUSTMENT_PRESETS,
  buildCssFilterString,
  DEFAULT_ADJUSTMENTS,
  DEFAULT_FORENSIC_SETTINGS,
} from '../utils/workspaceState';
import { NumericSliderControl } from './NumericInput';

export interface CropStudioTarget {
  mode: 'create-from-source' | 'edit-layer-crop';
  id: string;
  name: string;
  originalSrc: string;
  originalWidth: number;
  originalHeight: number;
  existingCropMeta?: CropMeta;
}

type StudioMode = CropMode | 'prefilter';

interface CropStudioModalProps {
  target: CropStudioTarget;
  onClose: () => void;
  onDuplicate?: () => void;
  onRestoreOriginal?: () => void;
  onConfirmCrop: (result: {
    name: string;
    dataUrl: string;
    width: number;
    height: number;
    cropMeta: CropMeta;
  }) => void;
  onConfirmPreFilter?: (result: {
    name: string;
    dataUrl: string;
    width: number;
    height: number;
    summary: string;
  }) => void;
}

const DEFAULT_CORNERS: [Point2D, Point2D, Point2D, Point2D] = [
  { x: 0.14, y: 0.14 },
  { x: 0.86, y: 0.16 },
  { x: 0.84, y: 0.86 },
  { x: 0.16, y: 0.84 },
];

const DEFAULT_FREEFORM: Point2D[] = [
  { x: 0.22, y: 0.18 },
  { x: 0.78, y: 0.14 },
  { x: 0.85, y: 0.56 },
  { x: 0.72, y: 0.86 },
  { x: 0.24, y: 0.82 },
  { x: 0.15, y: 0.48 },
];

const MODE_LABELS: Record<StudioMode, { label: string; short: string; hint: string }> = {
  square: {
    label: 'Square Crop',
    short: 'Square Crop',
    hint: 'Drag the square frame or its corner handle to extract a 1:1 clue cutout.',
  },
  document: {
    label: 'Document (4-Corner)',
    short: 'Document Crop',
    hint: 'Drag the 4 independent corners (TL, TR, BR, BL) onto any skewed document — a live precision magnifier zooms in on the active dot as you drag.',
  },
  freeform: {
    label: 'Free-form Crop',
    short: 'Free-form Crop',
    hint: 'Click and drag to trace any irregular contour around an object, key, or footprint to cut it out cleanly.',
  },
  'freeform-document': {
    label: 'Free-form Document',
    short: 'FF-Doc Crop',
    hint: 'Draw a free-form selection or drag the 4 snapped corner dots (with precision magnifier) to stretch the region into a clean 1:1 square.',
  },
  prefilter: {
    label: 'Pre-Filter / Adjust',
    short: 'Pre-Filtered',
    hint: 'Adjust hue, color, tone, and forensic filters directly to generate a new pre-filtered image asset in your Source Library.',
  },
};

const PREFILTER_PASSES: { id: ForensicFilterMode; label: string }[] = [
  { id: 'none', label: 'Natural' },
  { id: 'ela', label: 'ELA' },
  { id: 'channel-r', label: 'Red Ch.' },
  { id: 'channel-g', label: 'Green Ch.' },
  { id: 'channel-b', label: 'Blue Ch.' },
  { id: 'invert', label: 'Invert' },
  { id: 'high-contrast', label: 'High Contrast' },
  { id: 'equalize', label: 'Equalize' },
  { id: 'sobel-edges', label: 'Sobel Edges' },
];

export const CropStudioModal: React.FC<CropStudioModalProps> = ({
  target,
  onClose,
  onDuplicate,
  onRestoreOriginal,
  onConfirmCrop,
  onConfirmPreFilter,
}) => {
  const initialMode: StudioMode = target.existingCropMeta?.mode ?? 'document';
  const [studioMode, setStudioMode] = useState<StudioMode>(initialMode);
  const [assetName, setAssetName] = useState(
    target.mode === 'edit-layer-crop'
      ? target.name
      : `${target.name} (${MODE_LABELS[initialMode].short})`
  );

  // 1. Square state
  const [squareRect, setSquareRect] = useState<{ x: number; y: number; size: number }>(
    target.existingCropMeta?.squareRect ?? { x: 0.22, y: 0.15, size: 0.65 }
  );

  // 2. Document 4-corner state
  const [corners, setCorners] = useState<[Point2D, Point2D, Point2D, Point2D]>(
    target.existingCropMeta?.corners ?? DEFAULT_CORNERS
  );

  // 3 & 4. Free-form polygon state
  const [polygon, setPolygon] = useState<Point2D[]>(
    target.existingCropMeta?.polygon && target.existingCropMeta.polygon.length >= 3
      ? target.existingCropMeta.polygon
      : DEFAULT_FREEFORM
  );
  const [ffDocCorners, setFfDocCorners] = useState<[Point2D, Point2D, Point2D, Point2D]>(
    target.existingCropMeta?.mode === 'freeform-document' && target.existingCropMeta.corners
      ? target.existingCropMeta.corners
      : extractFourCornersFromPolygon(DEFAULT_FREEFORM)
  );

  // 5. Pre-Filter / Adjust state
  const [preAdj, setPreAdj] = useState<VisualAdjustments>({ ...DEFAULT_ADJUSTMENTS });
  const [preForensic, setPreForensic] = useState<ForensicFilterSettings>({
    ...DEFAULT_FORENSIC_SETTINGS,
  });
  const [preFilterBaseSrc, setPreFilterBaseSrc] = useState<string>(target.originalSrc);

  // Live preview state (for crop modes)
  const [preview, setPreview] = useState<{
    dataUrl: string;
    width: number;
    height: number;
    cropMeta: CropMeta;
  } | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);

  // Precision Corner Magnifier state while dragging document corner dots
  const [activeMagnifier, setActiveMagnifier] = useState<{
    label: string;
    normPt: Point2D;
    pxX: number;
    pxY: number;
  } | null>(null);
  const magnifierCanvasRef = useRef<HTMLCanvasElement>(null);

  // Image stage display measurements
  const stageRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const [imgAspect, setImgAspect] = useState(
    target.originalWidth / Math.max(1, target.originalHeight)
  );

  // Active drag state
  const dragStateRef = useRef<
    | null
    | {
        type: 'square-move';
        startX: number;
        startY: number;
        origRect: { x: number; y: number; size: number };
      }
    | {
        type: 'square-resize';
        startX: number;
        startY: number;
        origRect: { x: number; y: number; size: number };
      }
    | { type: 'doc-corner'; index: number }
    | { type: 'ffdoc-corner'; index: number }
    | { type: 'freeform-draw' }
  >(null);

  const cornerLabels = ['TL', 'TR', 'BR', 'BL'];

  const handleSwitchMode = (nextMode: StudioMode) => {
    setStudioMode(nextMode);
    setActiveMagnifier(null);
    if (target.mode === 'create-from-source') {
      setAssetName(`${target.name} (${MODE_LABELS[nextMode].short})`);
    }
  };

  // Compute Pre-Filter forensic pass base image whenever preForensic changes
  useEffect(() => {
    if (studioMode !== 'prefilter') return;
    if (preForensic.mode === 'none') {
      setPreFilterBaseSrc(target.originalSrc);
      return;
    }
    let cancelled = false;
    setIsProcessing(true);
    void renderForensicFilteredImage(target.originalSrc, preForensic)
      .then((url) => {
        if (!cancelled) setPreFilterBaseSrc(url);
      })
      .finally(() => {
        if (!cancelled) setIsProcessing(false);
      });
    return () => {
      cancelled = true;
    };
  }, [studioMode, preForensic, target.originalSrc]);

  // Compute live crop preview whenever crop selection changes (debounced 85ms)
  const computeCurrentCrop = useCallback(async () => {
    if (studioMode === 'prefilter') return;
    setIsProcessing(true);
    try {
      let res;
      if (studioMode === 'square') {
        res = await executeSquareCrop(target.originalSrc, squareRect);
      } else if (studioMode === 'document') {
        res = await executeDocumentCrop(target.originalSrc, corners, false);
      } else if (studioMode === 'freeform') {
        const pts = polygon.length >= 3 ? polygon : DEFAULT_FREEFORM;
        res = await executeFreeFormCrop(target.originalSrc, pts);
      } else {
        const pts = polygon.length >= 3 ? polygon : DEFAULT_FREEFORM;
        res = await executeFreeFormDocumentCrop(target.originalSrc, pts, ffDocCorners);
      }
      setPreview(res);
    } catch {
      // ignore transient decode errors
    } finally {
      setIsProcessing(false);
    }
  }, [studioMode, squareRect, corners, polygon, ffDocCorners, target.originalSrc]);

  useEffect(() => {
    if (studioMode === 'prefilter') return;
    const timer = window.setTimeout(() => {
      void computeCurrentCrop();
    }, 85);
    return () => window.clearTimeout(timer);
  }, [studioMode, computeCurrentCrop]);

  // Render zoomed pixels into the precision corner magnifier canvas whenever activeMagnifier updates
  useEffect(() => {
    if (!activeMagnifier || !magnifierCanvasRef.current || !imgRef.current) return;
    const img = imgRef.current;
    if (!img.naturalWidth || !img.naturalHeight) return;
    const canvas = magnifierCanvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const zoomRadiusPx = Math.max(18, Math.round(Math.min(img.naturalWidth, img.naturalHeight) * 0.045));
    const sx = activeMagnifier.normPt.x * img.naturalWidth - zoomRadiusPx;
    const sy = activeMagnifier.normPt.y * img.naturalHeight - zoomRadiusPx;
    const sw = zoomRadiusPx * 2;
    const sh = zoomRadiusPx * 2;

    ctx.fillStyle = '#070A0F';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
  }, [activeMagnifier]);

  const getNormalizedPoint = (clientX: number, clientY: number): Point2D => {
    const el = imgRef.current;
    if (!el) return { x: 0.5, y: 0.5 };
    const rect = el.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    const y = Math.max(0, Math.min(1, (clientY - rect.top) / Math.max(1, rect.height)));
    return { x, y };
  };

  const updateCornerMagnifier = (label: string, pt: Point2D) => {
    const img = imgRef.current;
    const natW = img?.naturalWidth || target.originalWidth;
    const natH = img?.naturalHeight || target.originalHeight;
    setActiveMagnifier({
      label,
      normPt: pt,
      pxX: Math.round(pt.x * natW),
      pxY: Math.round(pt.y * natH),
    });
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    const drag = dragStateRef.current;
    if (!drag) return;
    const pt = getNormalizedPoint(e.clientX, e.clientY);

    if (drag.type === 'doc-corner') {
      setCorners((prev) => {
        const next = [...prev] as [Point2D, Point2D, Point2D, Point2D];
        next[drag.index] = pt;
        return next;
      });
      updateCornerMagnifier(cornerLabels[drag.index], pt);
    } else if (drag.type === 'ffdoc-corner') {
      setFfDocCorners((prev) => {
        const next = [...prev] as [Point2D, Point2D, Point2D, Point2D];
        next[drag.index] = pt;
        return next;
      });
      updateCornerMagnifier(`#${drag.index + 1}`, pt);
    } else if (drag.type === 'square-move') {
      const dx = pt.x - drag.startX;
      const dy = pt.y - drag.startY;
      const normW = imgAspect >= 1 ? drag.origRect.size / imgAspect : drag.origRect.size;
      const normH = imgAspect >= 1 ? drag.origRect.size : drag.origRect.size * imgAspect;
      setSquareRect({
        ...drag.origRect,
        x: Math.max(0, Math.min(1 - normW, drag.origRect.x + dx)),
        y: Math.max(0, Math.min(1 - normH, drag.origRect.y + dy)),
      });
    } else if (drag.type === 'square-resize') {
      const dx = pt.x - drag.origRect.x;
      const dy = pt.y - drag.origRect.y;
      const candidateSize =
        imgAspect >= 1 ? Math.max(dx * imgAspect, dy) : Math.max(dx, dy / imgAspect);
      const maxSizeX = imgAspect >= 1 ? (1 - drag.origRect.x) * imgAspect : 1 - drag.origRect.x;
      const maxSizeY = imgAspect >= 1 ? 1 - drag.origRect.y : (1 - drag.origRect.y) / imgAspect;
      const clamped = Math.max(0.15, Math.min(1, maxSizeX, maxSizeY, candidateSize));
      setSquareRect({
        ...drag.origRect,
        size: clamped,
      });
    } else if (drag.type === 'freeform-draw') {
      setPolygon((prev) => {
        const last = prev[prev.length - 1];
        if (last && Math.hypot(pt.x - last.x, pt.y - last.y) < 0.015) return prev;
        return [...prev, pt];
      });
    }
  };

  const handlePointerUp = () => {
    const drag = dragStateRef.current;
    if (drag?.type === 'freeform-draw') {
      setPolygon((prev) => {
        const usable = prev.length >= 3 ? prev : DEFAULT_FREEFORM;
        if (studioMode === 'freeform-document') {
          setFfDocCorners(extractFourCornersFromPolygon(usable));
        }
        return usable;
      });
    }
    dragStateRef.current = null;
    setActiveMagnifier(null);
  };

  const handleStagePointerDown = (e: React.PointerEvent) => {
    if (studioMode === 'freeform' || studioMode === 'freeform-document') {
      const pt = getNormalizedPoint(e.clientX, e.clientY);
      dragStateRef.current = { type: 'freeform-draw' };
      setPolygon([pt]);
    }
  };

  const handleResetSelection = () => {
    if (studioMode === 'square') {
      setSquareRect({ x: 0.22, y: 0.15, size: 0.65 });
    } else if (studioMode === 'document') {
      setCorners(DEFAULT_CORNERS);
    } else if (studioMode === 'freeform') {
      setPolygon(DEFAULT_FREEFORM);
    } else if (studioMode === 'freeform-document') {
      setPolygon(DEFAULT_FREEFORM);
      setFfDocCorners(extractFourCornersFromPolygon(DEFAULT_FREEFORM));
    } else {
      setPreAdj({ ...DEFAULT_ADJUSTMENTS });
      setPreForensic({ ...DEFAULT_FORENSIC_SETTINGS });
    }
  };

  const handleApply = async () => {
    if (studioMode === 'prefilter' && onConfirmPreFilter) {
      setIsProcessing(true);
      try {
        const baked = await renderPreFilteredAsset(target.originalSrc, preAdj, preForensic);
        const parts: string[] = [];
        if (preForensic.mode !== 'none') parts.push(preForensic.mode.toUpperCase());
        if (preAdj.hue !== 0) parts.push(`Hue ${preAdj.hue}°`);
        if (preAdj.contrast !== 100) parts.push(`Contrast ${preAdj.contrast}%`);
        if (preAdj.brightness !== 100) parts.push(`Brightness ${preAdj.brightness}%`);
        if (preAdj.saturation !== 100) parts.push(`Saturation ${preAdj.saturation}%`);
        onConfirmPreFilter({
          name: assetName.trim() || `${target.name} (Pre-Filtered)`,
          dataUrl: baked.dataUrl,
          width: baked.width,
          height: baked.height,
          summary: parts.length > 0 ? parts.join(', ') : 'Custom Adjustment',
        });
      } finally {
        setIsProcessing(false);
      }
      return;
    }

    let finalRes = preview;
    if (!finalRes) {
      if (studioMode === 'square') {
        finalRes = await executeSquareCrop(target.originalSrc, squareRect);
      } else if (studioMode === 'document') {
        finalRes = await executeDocumentCrop(target.originalSrc, corners, false);
      } else if (studioMode === 'freeform') {
        finalRes = await executeFreeFormCrop(
          target.originalSrc,
          polygon.length >= 3 ? polygon : DEFAULT_FREEFORM
        );
      } else {
        finalRes = await executeFreeFormDocumentCrop(
          target.originalSrc,
          polygon.length >= 3 ? polygon : DEFAULT_FREEFORM,
          ffDocCorners
        );
      }
    }
    onConfirmCrop({
      name: assetName.trim() || `${target.name} (Cropped)`,
      dataUrl: finalRes.dataUrl,
      width: finalRes.width,
      height: finalRes.height,
      cropMeta: finalRes.cropMeta,
    });
  };

  const sqNormW = imgAspect >= 1 ? squareRect.size / imgAspect : squareRect.size;
  const sqNormH = imgAspect >= 1 ? squareRect.size : squareRect.size * imgAspect;
  const preFilterCss = buildCssFilterString(preAdj);

  const modeTabs: {
    id: StudioMode;
    icon: React.ComponentType<{ className?: string }>;
    label: string;
  }[] = [
    { id: 'square', icon: Square, label: 'Square Crop' },
    { id: 'document', icon: Scan, label: 'Document (4-Corner)' },
    { id: 'freeform', icon: PenTool, label: 'Free-form Crop' },
    { id: 'freeform-document', icon: Crop, label: 'Free-form Document' },
    ...(target.mode === 'create-from-source' && onConfirmPreFilter
      ? [{ id: 'prefilter' as StudioMode, icon: Sliders, label: 'Pre-Filter / Adjust' }]
      : []),
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="crop-studio-title"
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4 animate-fade-in"
    >
      <div className="w-full max-w-6xl max-h-[92vh] bg-[#0F141D] border border-[#253042] rounded-xl flex flex-col overflow-hidden shadow-2xl animate-modal-pop">
        {/* Modal Header */}
        <div className="px-5 py-3.5 border-b border-[#1E2634] flex items-center justify-between gap-4 bg-[#11161F]">
          <div className="flex items-center gap-3 min-w-0">
            {studioMode === 'prefilter' ? (
              <Sliders className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
            ) : (
              <Crop className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
            )}
            <h2
              id="crop-studio-title"
              className="text-sm font-semibold text-[#F8FAFC] truncate"
            >
              {target.mode === 'edit-layer-crop'
                ? `Uncrop / Adjust Crop — ${target.name}`
                : `Asset Studio — ${target.name}`}
            </h2>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {target.mode === 'create-from-source' && onDuplicate && (
              <button
                type="button"
                onClick={onDuplicate}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-100 bg-[#1B2433] hover:bg-[#253145] border border-[#2E3C52] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
                Duplicate Full Image
              </button>
            )}
            {target.mode === 'edit-layer-crop' && onRestoreOriginal && (
              <button
                type="button"
                onClick={onRestoreOriginal}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-amber-300 bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
                Restore Full Original
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Asset Studio"
              className="p-1.5 text-slate-400 hover:text-slate-100 hover:bg-[#1B2433] rounded-md transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Studio Mode Selector Bar (4 Crop Modes + Pre-Filter Mode) */}
        <div className="px-5 py-3 border-b border-[#1E2634] bg-[#0C1017] flex flex-wrap items-center justify-between gap-3">
          <div role="tablist" aria-label="Asset studio modes" className="flex flex-wrap items-center gap-1.5">
            {modeTabs.map(({ id, icon: Icon, label }) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={studioMode === id}
                onClick={() => handleSwitchMode(id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                  studioMode === id
                    ? 'bg-amber-500 text-[#0A0D12] font-semibold shadow-sm'
                    : 'bg-[#151C28] text-slate-300 hover:text-slate-100 hover:bg-[#1D2636] border border-[#232D3F]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                {label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleResetSelection}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs text-slate-400 hover:text-slate-100 transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            {studioMode === 'prefilter' ? 'Reset Adjustments' : 'Reset Selection'}
          </button>
        </div>

        {/* Main Split: Interactive Source Canvas (Left) + Live Preview / Pre-Filter Controls (Right) */}
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
          {/* Interactive Source Stage */}
          <div className="flex-1 min-h-[360px] p-5 forensic-grid-bg flex flex-col items-center justify-center relative overflow-hidden select-none">
            <p className="text-xs text-slate-300 mb-3 text-center max-w-xl">
              {MODE_LABELS[studioMode].hint}
            </p>

            <div
              ref={stageRef}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerLeave={handlePointerUp}
              className="relative max-w-full max-h-[56vh] inline-flex items-center justify-center touch-none"
            >
              <img
                ref={imgRef}
                src={studioMode === 'prefilter' ? preFilterBaseSrc : target.originalSrc}
                alt={target.name}
                referrerPolicy="no-referrer"
                draggable={false}
                style={studioMode === 'prefilter' ? { filter: preFilterCss } : undefined}
                onLoad={(e) => {
                  const im = e.currentTarget;
                  if (im.naturalWidth && im.naturalHeight) {
                    setImgAspect(im.naturalWidth / im.naturalHeight);
                  }
                }}
                onPointerDown={handleStagePointerDown}
                className={`max-w-full max-h-[56vh] object-contain rounded border border-[#2A3548] transition-[filter] duration-150 ${
                  studioMode === 'freeform' || studioMode === 'freeform-document'
                    ? 'cursor-crosshair'
                    : 'cursor-default'
                }`}
              />

              {/* SVG Interactive Crop Overlay (hidden in Pre-Filter mode) */}
              {studioMode !== 'prefilter' && (
                <svg
                  viewBox="0 0 100 100"
                  preserveAspectRatio="none"
                  className="absolute inset-0 w-full h-full pointer-events-none"
                >
                  <defs>
                    <mask id="crop-exterior-mask">
                      <rect x="0" y="0" width="100" height="100" fill="white" />
                      {studioMode === 'square' && (
                        <rect
                          x={squareRect.x * 100}
                          y={squareRect.y * 100}
                          width={sqNormW * 100}
                          height={sqNormH * 100}
                          fill="black"
                        />
                      )}
                      {studioMode === 'document' && (
                        <polygon
                          points={corners.map((c) => `${c.x * 100},${c.y * 100}`).join(' ')}
                          fill="black"
                        />
                      )}
                      {studioMode === 'freeform' && polygon.length >= 3 && (
                        <polygon
                          points={polygon.map((p) => `${p.x * 100},${p.y * 100}`).join(' ')}
                          fill="black"
                        />
                      )}
                      {studioMode === 'freeform-document' && (
                        <polygon
                          points={ffDocCorners.map((c) => `${c.x * 100},${c.y * 100}`).join(' ')}
                          fill="black"
                        />
                      )}
                    </mask>
                  </defs>
                  <rect
                    x="0"
                    y="0"
                    width="100"
                    height="100"
                    fill="rgba(4, 7, 12, 0.56)"
                    mask="url(#crop-exterior-mask)"
                  />

                  {/* 1. SQUARE OVERLAY */}
                  {studioMode === 'square' && (
                    <g>
                      <rect
                        x={squareRect.x * 100}
                        y={squareRect.y * 100}
                        width={sqNormW * 100}
                        height={sqNormH * 100}
                        fill="transparent"
                        stroke="#F59E0B"
                        strokeWidth="1.5"
                        vectorEffect="non-scaling-stroke"
                        className="pointer-events-auto cursor-move"
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          const pt = getNormalizedPoint(e.clientX, e.clientY);
                          dragStateRef.current = {
                            type: 'square-move',
                            startX: pt.x,
                            startY: pt.y,
                            origRect: { ...squareRect },
                          };
                        }}
                      />
                      <line
                        x1={(squareRect.x + sqNormW / 2) * 100}
                        y1={squareRect.y * 100}
                        x2={(squareRect.x + sqNormW / 2) * 100}
                        y2={(squareRect.y + sqNormH) * 100}
                        stroke="rgba(245,158,11,0.45)"
                        strokeWidth="1"
                        strokeDasharray="3 3"
                        vectorEffect="non-scaling-stroke"
                      />
                      <line
                        x1={squareRect.x * 100}
                        y1={(squareRect.y + sqNormH / 2) * 100}
                        x2={(squareRect.x + sqNormW) * 100}
                        y2={(squareRect.y + sqNormH / 2) * 100}
                        stroke="rgba(245,158,11,0.45)"
                        strokeWidth="1"
                        strokeDasharray="3 3"
                        vectorEffect="non-scaling-stroke"
                      />
                    </g>
                  )}

                  {/* 2. DOCUMENT 4-CORNER OVERLAY */}
                  {studioMode === 'document' && (
                    <g>
                      <polygon
                        points={corners.map((c) => `${c.x * 100},${c.y * 100}`).join(' ')}
                        fill="transparent"
                        stroke="#F59E0B"
                        strokeWidth="1.6"
                        vectorEffect="non-scaling-stroke"
                      />
                      <line
                        x1={((corners[0].x + corners[3].x) / 2) * 100}
                        y1={((corners[0].y + corners[3].y) / 2) * 100}
                        x2={((corners[1].x + corners[2].x) / 2) * 100}
                        y2={((corners[1].y + corners[2].y) / 2) * 100}
                        stroke="rgba(245, 158, 11, 0.5)"
                        strokeDasharray="3 3"
                        strokeWidth="1"
                        vectorEffect="non-scaling-stroke"
                      />
                      <line
                        x1={((corners[0].x + corners[1].x) / 2) * 100}
                        y1={((corners[0].y + corners[1].y) / 2) * 100}
                        x2={((corners[3].x + corners[2].x) / 2) * 100}
                        y2={((corners[3].y + corners[2].y) / 2) * 100}
                        stroke="rgba(245, 158, 11, 0.5)"
                        strokeDasharray="3 3"
                        strokeWidth="1"
                        vectorEffect="non-scaling-stroke"
                      />
                    </g>
                  )}

                  {/* 3. FREE-FORM POLYGON OVERLAY */}
                  {studioMode === 'freeform' && polygon.length >= 2 && (
                    <polygon
                      points={polygon.map((p) => `${p.x * 100},${p.y * 100}`).join(' ')}
                      fill="transparent"
                      stroke="#F59E0B"
                      strokeWidth="1.6"
                      vectorEffect="non-scaling-stroke"
                    />
                  )}

                  {/* 4. FREE-FORM DOCUMENT OVERLAY */}
                  {studioMode === 'freeform-document' && (
                    <g>
                      {polygon.length >= 2 && (
                        <polygon
                          points={polygon.map((p) => `${p.x * 100},${p.y * 100}`).join(' ')}
                          fill="rgba(56, 189, 248, 0.08)"
                          stroke="#38BDF8"
                          strokeDasharray="3 2"
                          strokeWidth="1.2"
                          vectorEffect="non-scaling-stroke"
                        />
                      )}
                      <polygon
                        points={ffDocCorners.map((c) => `${c.x * 100},${c.y * 100}`).join(' ')}
                        fill="transparent"
                        stroke="#F59E0B"
                        strokeWidth="1.6"
                        vectorEffect="non-scaling-stroke"
                      />
                    </g>
                  )}
                </svg>
              )}

              {/* HTML Draggable Corner Handles */}
              {studioMode === 'square' && (
                <button
                  type="button"
                  aria-label="Resize square crop"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    const pt = getNormalizedPoint(e.clientX, e.clientY);
                    dragStateRef.current = {
                      type: 'square-resize',
                      startX: pt.x,
                      startY: pt.y,
                      origRect: { ...squareRect },
                    };
                  }}
                  style={{
                    left: `${(squareRect.x + sqNormW) * 100}%`,
                    top: `${(squareRect.y + sqNormH) * 100}%`,
                  }}
                  className="absolute -translate-x-1/2 -translate-y-1/2 w-5 h-5 rounded-sm bg-amber-500 border-2 border-[#0A0D12] shadow cursor-nwse-resize"
                />
              )}

              {studioMode === 'document' &&
                corners.map((c, idx) => (
                  <button
                    key={cornerLabels[idx]}
                    type="button"
                    aria-label={`Drag document corner ${cornerLabels[idx]}`}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      e.currentTarget.setPointerCapture?.(e.pointerId);
                      dragStateRef.current = { type: 'doc-corner', index: idx };
                      updateCornerMagnifier(cornerLabels[idx], c);
                    }}
                    style={{ left: `${c.x * 100}%`, top: `${c.y * 100}%` }}
                    className="absolute -translate-x-1/2 -translate-y-1/2 w-6 h-6 rounded-full bg-amber-500 text-[#0A0D12] text-[10px] font-mono font-bold border-2 border-[#0A0D12] shadow-md cursor-grab active:cursor-grabbing flex items-center justify-center hover:scale-110"
                  >
                    {cornerLabels[idx]}
                  </button>
                ))}

              {studioMode === 'freeform-document' &&
                ffDocCorners.map((c, idx) => (
                  <button
                    key={`ff-${cornerLabels[idx]}`}
                    type="button"
                    aria-label={`Drag square stretch corner ${cornerLabels[idx]}`}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      e.currentTarget.setPointerCapture?.(e.pointerId);
                      dragStateRef.current = { type: 'ffdoc-corner', index: idx };
                      updateCornerMagnifier(`#${idx + 1}`, c);
                    }}
                    style={{ left: `${c.x * 100}%`, top: `${c.y * 100}%` }}
                    className="absolute -translate-x-1/2 -translate-y-1/2 w-6 h-6 rounded-full bg-amber-500 text-[#0A0D12] text-[10px] font-mono font-bold border-2 border-[#0A0D12] shadow-md cursor-grab active:cursor-grabbing flex items-center justify-center hover:scale-110"
                  >
                    {idx + 1}
                  </button>
                ))}

              {/* PRECISION CORNER MAGNIFIER LOUPE (active while dragging any document corner dot) */}
              {activeMagnifier && (
                <div
                  data-testid="corner-magnifier-loupe"
                  style={{
                    left: `${activeMagnifier.normPt.x * 100}%`,
                    top: `${activeMagnifier.normPt.y * 100}%`,
                    transform: `translate(${
                      activeMagnifier.normPt.x > 0.68 ? '-115%' : '18%'
                    }, ${activeMagnifier.normPt.y < 0.35 ? '18%' : '-115%'})`,
                  }}
                  className="pointer-events-none absolute z-30 w-[144px] bg-[#0B0F17]/95 border-2 border-amber-400 rounded-lg p-1.5 shadow-2xl animate-fade-in"
                >
                  <div className="relative w-[128px] h-[128px] rounded overflow-hidden border border-[#253042] bg-black">
                    <canvas
                      ref={magnifierCanvasRef}
                      width={128}
                      height={128}
                      className="w-full h-full block"
                    />
                    {/* Fine precision crosshair */}
                    <div className="absolute inset-0 flex items-center justify-center">
                      <div className="absolute inset-x-0 h-px bg-amber-400/70" />
                      <div className="absolute inset-y-0 w-px bg-amber-400/70" />
                      <div className="w-2.5 h-2.5 rounded-full border border-amber-300 shadow" />
                    </div>
                  </div>
                  <div className="mt-1 flex items-center justify-between px-0.5 text-[10px] font-mono tabular-nums">
                    <span className="text-amber-400 font-semibold">{activeMagnifier.label}</span>
                    <span className="text-slate-200">
                      {activeMagnifier.pxX}, {activeMagnifier.pxY}
                    </span>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Right Panel: Live Crop Preview OR Pre-Filter Adjustment Controls */}
          <aside className="w-full lg:w-[340px] shrink-0 border-t lg:border-t-0 lg:border-l border-[#1E2634] bg-[#11161F] p-5 flex flex-col justify-between gap-4 overflow-y-auto">
            {studioMode === 'prefilter' ? (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-200">
                    Pre-Filter & Color Studio
                  </span>
                  <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                    {target.originalWidth} × {target.originalHeight}
                  </span>
                </div>

                {/* Forensic Base Pass */}
                <div className="space-y-1.5">
                  <p className="text-xs text-slate-400">Forensic Pass</p>
                  <div className="grid grid-cols-3 gap-1">
                    {PREFILTER_PASSES.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() =>
                          setPreForensic((prev) => ({ ...prev, mode: p.id }))
                        }
                        className={`px-2 py-1.5 text-[11px] font-medium rounded border cursor-pointer transition-colors ${
                          preForensic.mode === p.id
                            ? 'bg-amber-500 text-[#0A0D12] border-amber-400 font-semibold'
                            : 'bg-[#161E2B] text-slate-300 border-[#232D3F] hover:text-white'
                        }`}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Quick Detective Presets */}
                <div className="grid grid-cols-2 gap-1.5">
                  {Object.entries(ADJUSTMENT_PRESETS).map(([key, preset]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setPreAdj({ ...preset.values })}
                      className="px-2.5 py-1.5 text-[11px] text-slate-200 bg-[#171F2C] hover:bg-[#222D40] border border-[#253042] rounded-md text-left cursor-pointer"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>

                {/* Directly Typable Color / Hue Sliders */}
                <div className="space-y-3 pt-2 border-t border-[#1E2634]">
                  {(
                    [
                      { key: 'hue', label: 'Hue Shift', min: -180, max: 180, suffix: '°', def: 0 },
                      { key: 'brightness', label: 'Brightness', min: 20, max: 240, suffix: '%', def: 100 },
                      { key: 'contrast', label: 'Contrast', min: 20, max: 280, suffix: '%', def: 100 },
                      { key: 'saturation', label: 'Saturation', min: 0, max: 250, suffix: '%', def: 100 },
                      { key: 'exposure', label: 'Exposure', min: -80, max: 80, suffix: '', def: 0 },
                      { key: 'grayscale', label: 'Grayscale', min: 0, max: 100, suffix: '%', def: 0 },
                      { key: 'sepia', label: 'Warm Sepia', min: 0, max: 100, suffix: '%', def: 0 },
                    ] as {
                      key: keyof VisualAdjustments;
                      label: string;
                      min: number;
                      max: number;
                      suffix: string;
                      def: number;
                    }[]
                  ).map((s) => (
                    <NumericSliderControl
                      key={s.key}
                      id={`prefilter-${s.key}`}
                      label={s.label}
                      value={preAdj[s.key]}
                      min={s.min}
                      max={s.max}
                      suffix={s.suffix}
                      resetValue={s.def}
                      onChange={(next) => setPreAdj((prev) => ({ ...prev, [s.key]: next }))}
                    />
                  ))}
                </div>

                <div className="space-y-1.5 pt-2 border-t border-[#1E2634]">
                  <label htmlFor="crop-asset-name" className="block text-xs font-medium text-slate-300">
                    New Asset Label
                  </label>
                  <input
                    id="crop-asset-name"
                    type="text"
                    value={assetName}
                    onChange={(e) => setAssetName(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-[#0B0F17] border border-[#253042] rounded-md text-slate-100 focus:outline-none focus:border-amber-500"
                  />
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-200">Live Output Preview</span>
                  <span className="text-xs font-mono text-slate-400 tabular-nums">
                    {preview ? `${preview.width} × ${preview.height} px` : 'Computing...'}
                  </span>
                </div>

                <div className="aspect-square w-full rounded-lg border border-[#232D3F] checkerboard-bg flex items-center justify-center overflow-hidden p-2">
                  {preview ? (
                    <img
                      src={preview.dataUrl}
                      alt="Cropped output preview"
                      className="max-w-full max-h-full object-contain"
                    />
                  ) : (
                    <span className="text-xs text-slate-500">Generating preview...</span>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="crop-asset-name" className="block text-xs font-medium text-slate-300">
                    New Asset Label
                  </label>
                  <input
                    id="crop-asset-name"
                    type="text"
                    value={assetName}
                    onChange={(e) => setAssetName(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-[#0B0F17] border border-[#253042] rounded-md text-slate-100 focus:outline-none focus:border-amber-500"
                  />
                </div>

                <div className="text-xs text-slate-400 space-y-1 pt-1 border-t border-[#1E2634]">
                  <p>
                    <span className="text-slate-300 font-medium">Non-destructive:</span> Original full frame is preserved so you can uncrop or adjust this boundary later on the Detective Workspace.
                  </p>
                </div>
              </div>
            )}

            <div className="flex items-center gap-2 pt-3 border-t border-[#1E2634]">
              <button
                type="button"
                onClick={onClose}
                className="flex-1 px-3 py-2 text-xs font-medium text-slate-300 bg-[#18202D] hover:bg-[#232D3F] rounded-md transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isProcessing}
                onClick={handleApply}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#0A0D12] bg-amber-500 hover:bg-amber-400 disabled:opacity-60 rounded-md transition-colors whitespace-nowrap cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" aria-hidden="true" />
                {studioMode === 'prefilter'
                  ? 'Create Filtered Asset'
                  : target.mode === 'edit-layer-crop'
                    ? 'Apply Crop'
                    : 'Create Asset'}
              </button>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
};
