import React, { useCallback, useMemo, useRef } from 'react';
import { Map as MapIcon, Maximize2, Minimize2 } from 'lucide-react';
import {
  EvidenceLink,
  EvidencePin,
  Point2D,
  RulerMeasurement,
  WorkspaceLayer,
} from '../types/forensics';
import {
  computePanToCenterWorldPoint,
  computeWorkspaceBounds,
  getMinimapProjection,
  getViewportWorldRect,
  minimapToWorld,
  worldToMinimap,
} from '../utils/workspaceNavigation';

interface WorkspaceMiniMapProps {
  layers: WorkspaceLayer[];
  selectedLayerId: string | null;
  pins: EvidencePin[];
  links: EvidenceLink[];
  measurements: RulerMeasurement[];
  pan: Point2D;
  zoom: number;
  viewportSize: { width: number; height: number };
  forensicUrls: Record<string, string>;
  open: boolean;
  onToggleOpen: () => void;
  onChangePan: (nextPan: Point2D) => void;
  onFitBoard: () => void;
}

const MAP_W = 216;
const MAP_H = 136;

export const WorkspaceMiniMap: React.FC<WorkspaceMiniMapProps> = ({
  layers,
  selectedLayerId,
  pins,
  links,
  measurements,
  pan,
  zoom,
  viewportSize,
  forensicUrls,
  open,
  onToggleOpen,
  onChangePan,
  onFitBoard,
}) => {
  const mapSvgRef = useRef<SVGSVGElement>(null);
  const draggingRef = useRef(false);

  const viewportWorldRect = useMemo(
    () => getViewportWorldRect(pan, zoom, viewportSize.width, viewportSize.height),
    [pan, zoom, viewportSize.width, viewportSize.height]
  );

  const bounds = useMemo(
    () => computeWorkspaceBounds(layers, pins, measurements, viewportWorldRect, 140),
    [layers, pins, measurements, viewportWorldRect]
  );

  const projection = useMemo(() => getMinimapProjection(bounds, MAP_W, MAP_H, 8), [bounds]);

  const navigateFromClientPoint = useCallback(
    (clientX: number, clientY: number) => {
      const svg = mapSvgRef.current;
      if (!svg) return;
      const rect = svg.getBoundingClientRect();
      const mapX = ((clientX - rect.left) / rect.width) * MAP_W;
      const mapY = ((clientY - rect.top) / rect.height) * MAP_H;
      const worldPt = minimapToWorld({ x: mapX, y: mapY }, bounds, MAP_W, MAP_H, 8);
      const nextPan = computePanToCenterWorldPoint(
        worldPt,
        viewportSize.width,
        viewportSize.height,
        zoom
      );
      onChangePan(nextPan);
    },
    [bounds, viewportSize.width, viewportSize.height, zoom, onChangePan]
  );

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    draggingRef.current = true;
    navigateFromClientPoint(e.clientX, e.clientY);
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!draggingRef.current) return;
    e.stopPropagation();
    navigateFromClientPoint(e.clientX, e.clientY);
  };

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!draggingRef.current) return;
    e.stopPropagation();
    draggingRef.current = false;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  if (!open) {
    return (
      <button
        type="button"
        data-testid="minimap-reopen-btn"
        aria-label="Open Workspace Mini-Map"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          onToggleOpen();
        }}
        className="absolute bottom-3 right-3 z-30 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#0B0F17]/95 backdrop-blur-sm border border-[#253042] hover:border-amber-500/60 text-xs font-medium text-slate-200 shadow-xl transition-all cursor-pointer animate-fade-in"
      >
        <MapIcon className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
        <span>Mini-Map</span>
      </button>
    );
  }

  const vpTopLeft = worldToMinimap(
    { x: viewportWorldRect.x, y: viewportWorldRect.y },
    bounds,
    MAP_W,
    MAP_H,
    8
  );
  const vpW = Math.max(8, viewportWorldRect.width * projection.scale);
  const vpH = Math.max(8, viewportWorldRect.height * projection.scale);

  return (
    <aside
      data-testid="workspace-minimap"
      aria-label="Workspace Mini-Map"
      onPointerDown={(e) => e.stopPropagation()}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      className="absolute bottom-3 right-3 z-30 w-[232px] bg-[#0B0F17]/95 backdrop-blur-sm border border-[#253042] rounded-lg shadow-2xl overflow-hidden animate-toolbox-enter"
    >
      {/* Header */}
      <div className="px-2.5 py-1.5 border-b border-[#1E2634] bg-[#101622] flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <MapIcon className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-hidden="true" />
          <span className="text-[11px] font-semibold text-slate-200 truncate">Mini-Map</span>
          <span className="text-[10px] font-mono text-slate-500 tabular-nums">
            {Math.round(zoom * 100)}%
          </span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onFitBoard();
            }}
            title="Fit all exhibits in view (F)"
            aria-label="Fit board to view"
            className="px-1.5 py-0.5 text-[10px] font-mono text-slate-300 hover:text-amber-400 hover:bg-[#1A2232] rounded transition-colors cursor-pointer"
          >
            <Maximize2 className="w-3 h-3" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleOpen();
            }}
            title="Hide mini-map (M)"
            aria-label="Minimize Mini-Map"
            className="p-0.5 text-slate-400 hover:text-slate-100 rounded transition-colors cursor-pointer"
          >
            <Minimize2 className="w-3 h-3" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Interactive Overview Map */}
      <div className="p-2 bg-[#070A10]">
        <svg
          ref={mapSvgRef}
          data-testid="minimap-surface"
          viewBox={`0 0 ${MAP_W} ${MAP_H}`}
          width={MAP_W}
          height={MAP_H}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="w-full h-[136px] rounded border border-[#1B2332] bg-[#0B1018] cursor-crosshair select-none touch-none block"
        >
          <defs>
            <pattern id="minimapGrid" width="16" height="16" patternUnits="userSpaceOnUse">
              <path
                d="M 16 0 L 0 0 0 16"
                fill="none"
                stroke="#182030"
                strokeWidth="0.6"
              />
            </pattern>
          </defs>

          <rect x={0} y={0} width={MAP_W} height={MAP_H} fill="url(#minimapGrid)" />

          {/* Visible Workspace Layers */}
          {layers.map((layer) => {
            if (!layer.visible) return null;
            const tl = worldToMinimap({ x: layer.x, y: layer.y }, bounds, MAP_W, MAP_H, 8);
            const lw = Math.max(4, layer.width * projection.scale);
            const lh = Math.max(4, layer.height * projection.scale);
            const cx = tl.x + lw / 2;
            const cy = tl.y + lh / 2;
            const isSelected = layer.id === selectedLayerId;
            const thumbSrc = forensicUrls[layer.id] ?? layer.src;

            return (
              <g
                key={layer.id}
                transform={`rotate(${layer.rotation} ${cx} ${cy})`}
                opacity={Math.max(0.25, layer.opacity / 100)}
              >
                <rect
                  x={tl.x}
                  y={tl.y}
                  width={lw}
                  height={lh}
                  fill="#151D2B"
                  stroke={isSelected ? '#F59E0B' : '#475569'}
                  strokeWidth={isSelected ? 1.5 : 0.85}
                  rx={1.5}
                />
                <image
                  href={thumbSrc}
                  x={tl.x}
                  y={tl.y}
                  width={lw}
                  height={lh}
                  preserveAspectRatio="xMidYMid meet"
                  opacity={0.78}
                />
              </g>
            );
          })}

          {/* Ruler Lines */}
          {measurements.map((m) => {
            const p1 = worldToMinimap(m.p1, bounds, MAP_W, MAP_H, 8);
            const p2 = worldToMinimap(m.p2, bounds, MAP_W, MAP_H, 8);
            return (
              <line
                key={m.id}
                x1={p1.x}
                y1={p1.y}
                x2={p2.x}
                y2={p2.y}
                stroke={m.isCalibration ? '#F59E0B' : '#38BDF8'}
                strokeWidth={1}
                strokeDasharray={m.isCalibration ? '2 1.5' : undefined}
              />
            );
          })}

          {/* Red Evidence Strings */}
          {links.map((lk) => {
            const a = pins.find((p) => p.id === lk.fromPinId);
            const b = pins.find((p) => p.id === lk.toPinId);
            if (!a || !b) return null;
            const pa = worldToMinimap(a, bounds, MAP_W, MAP_H, 8);
            const pb = worldToMinimap(b, bounds, MAP_W, MAP_H, 8);
            return (
              <line
                key={lk.id}
                x1={pa.x}
                y1={pa.y}
                x2={pb.x}
                y2={pb.y}
                stroke="#EF4444"
                strokeWidth={1.2}
              />
            );
          })}

          {/* Evidence Pins */}
          {pins.map((pin) => {
            const pt = worldToMinimap(pin, bounds, MAP_W, MAP_H, 8);
            return (
              <circle
                key={pin.id}
                cx={pt.x}
                cy={pt.y}
                r={2.4}
                fill="#EF4444"
                stroke="#0B0F17"
                strokeWidth={0.75}
              />
            );
          })}

          {/* Active Camera Viewport Frame */}
          <rect
            data-testid="minimap-viewport-rect"
            x={vpTopLeft.x}
            y={vpTopLeft.y}
            width={vpW}
            height={vpH}
            fill="rgba(245, 158, 11, 0.11)"
            stroke="#F59E0B"
            strokeWidth={1.35}
            rx={1.5}
          />
        </svg>

        <div className="mt-1.5 flex items-center justify-between gap-2 text-[10px] font-mono text-slate-500 whitespace-nowrap">
          <span>Click/drag to jump</span>
          <span className="text-slate-400">Space+Drag</span>
        </div>
      </div>
    </aside>
  );
};
