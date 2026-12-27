import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDown,
  ArrowDownToLine,
  ArrowUp,
  ArrowUpToLine,
  Copy,
  Crop,
  Crosshair,
  Download,
  Eye,
  EyeOff,
  Focus,
  Layers,
  Lock,
  Map as MapIcon,
  Maximize2,
  MousePointer2,
  Pipette,
  RotateCcw,
  RotateCw,
  Ruler,
  Scissors,
  Sliders,
  Sparkles,
  Trash2,
  Unlock,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { CanvasTool, EvidenceLink, EvidencePin, Point2D, WorkspaceLayer } from '../types/forensics';

export type ContextMenuTarget =
  | { kind: 'canvas'; boardPt: Point2D }
  | { kind: 'layer'; layerId: string; boardPt: Point2D }
  | { kind: 'pin'; pinId: string; boardPt: Point2D }
  | { kind: 'link'; linkId: string; boardPt: Point2D };

export interface WorkspaceContextMenuState {
  clientX: number;
  clientY: number;
  target: ContextMenuTarget;
}

interface WorkspaceContextMenuProps {
  menu: WorkspaceContextMenuState | null;
  layers: WorkspaceLayer[];
  pins: EvidencePin[];
  links: EvidenceLink[];
  measurementsCount: number;
  activeTool: CanvasTool;
  miniMapOpen: boolean;
  onClose: () => void;
  // Layer actions
  onDuplicateLayer: (layerId: string) => void;
  onDeleteLayer: (layerId: string) => void;
  onRotateLayer: (layerId: string, deltaOrExact: number, absolute?: boolean) => void;
  onMoveLayerOrder: (layerId: string, action: 'front' | 'forward' | 'backward' | 'back') => void;
  onToggleLayerVisible: (layerId: string) => void;
  onToggleLayerLocked: (layerId: string) => void;
  onOpenLayerRecrop: (layer: WorkspaceLayer) => void;
  onRestoreOriginalLayer: (layerId: string) => void;
  onQuickForensicMode: (layerId: string, mode: 'none' | 'ela' | 'high-contrast') => void;
  onCenterOnLayer: (layer: WorkspaceLayer) => void;
  // Pin & String actions
  onDropPinAt: (pt: Point2D) => void;
  onStartLinkFromPin: (pinId: string) => void;
  onUnstringPinConnections: (pinId: string) => void;
  onDeletePin: (pinId: string) => void;
  onDeleteLink: (linkId: string) => void;
  onUnstringAll: () => void;
  // Workspace / Canvas actions
  onChangeTool: (tool: CanvasTool) => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onResetZoom: () => void;
  onFitBoard: () => void;
  onToggleMiniMap: () => void;
  onClearMeasurements: () => void;
  onExportPng: () => void;
}

interface MenuItemProps {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  shortcut?: string;
  danger?: boolean;
  accent?: boolean;
  disabled?: boolean;
  onClick: () => void;
}

const MenuItem: React.FC<MenuItemProps> = ({
  icon: Icon,
  label,
  shortcut,
  danger,
  accent,
  disabled,
  onClick,
}) => (
  <button
    type="button"
    role="menuitem"
    disabled={disabled}
    onClick={onClick}
    className={`w-full flex items-center justify-between gap-2.5 px-2.5 py-1 text-left text-xs rounded transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
      danger
        ? 'text-rose-400 hover:bg-rose-500/15 hover:text-rose-300'
        : accent
          ? 'text-amber-300 hover:bg-amber-500/15 hover:text-amber-200'
          : 'text-slate-200 hover:bg-[#1B2435] hover:text-white'
    }`}
  >
    <span className="inline-flex items-center gap-2 min-w-0 truncate">
      <Icon
        className={`w-3.5 h-3.5 shrink-0 ${
          danger ? 'text-rose-400' : accent ? 'text-amber-400' : 'text-slate-400'
        }`}
        aria-hidden="true"
      />
      <span className="truncate">{label}</span>
    </span>
    {shortcut && (
      <span className="text-[10px] font-mono text-slate-500 shrink-0">{shortcut}</span>
    )}
  </button>
);

const MenuDivider = () => <div className="my-1 border-t border-[#1E2738]" role="separator" />;

export const WorkspaceContextMenu: React.FC<WorkspaceContextMenuProps> = ({
  menu,
  layers,
  pins,
  links,
  measurementsCount,
  activeTool,
  miniMapOpen,
  onClose,
  onDuplicateLayer,
  onDeleteLayer,
  onRotateLayer,
  onMoveLayerOrder,
  onToggleLayerVisible,
  onToggleLayerLocked,
  onOpenLayerRecrop,
  onRestoreOriginalLayer,
  onQuickForensicMode,
  onCenterOnLayer,
  onDropPinAt,
  onStartLinkFromPin,
  onUnstringPinConnections,
  onDeletePin,
  onDeleteLink,
  onUnstringAll,
  onChangeTool,
  onZoomIn,
  onZoomOut,
  onResetZoom,
  onFitBoard,
  onToggleMiniMap,
  onClearMeasurements,
  onExportPng,
}) => {
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: 0, top: 0 });

  useLayoutEffect(() => {
    if (!menu) return;
    const el = menuRef.current;
    const rect = el?.getBoundingClientRect();
    const width = rect?.width || 228;
    const height = rect?.height || 400;
    const margin = 12;
    const left = Math.max(margin, Math.min(menu.clientX, window.innerWidth - width - margin));
    const top = Math.max(margin, Math.min(menu.clientY, window.innerHeight - height - margin));
    setPos({ left, top });
  }, [menu]);

  useEffect(() => {
    if (!menu) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('pointerdown', handlePointerDown, true);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown, true);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [menu, onClose]);

  if (!menu) return null;

  const run = (fn: () => void) => {
    fn();
    onClose();
  };

  const target = menu.target;
  const targetLayerId = target.kind === 'layer' ? target.layerId : null;
  const layer = targetLayerId ? layers.find((l) => l.id === targetLayerId) ?? null : null;
  const layerIndex = layer ? layers.findIndex((l) => l.id === layer.id) : -1;

  const targetPinId = target.kind === 'pin' ? target.pinId : null;
  const pin = targetPinId ? pins.find((p) => p.id === targetPinId) ?? null : null;
  const pinLinkCount = pin
    ? links.filter((l) => l.fromPinId === pin.id || l.toPinId === pin.id).length
    : 0;

  const targetLinkId = target.kind === 'link' ? target.linkId : null;
  const link = targetLinkId ? links.find((l) => l.id === targetLinkId) ?? null : null;
  const linkPinA = link ? pins.find((p) => p.id === link.fromPinId) : null;
  const linkPinB = link ? pins.find((p) => p.id === link.toPinId) : null;

  const menuNode = (
    <div
      ref={menuRef}
      role="menu"
      data-testid="workspace-context-menu"
      aria-label="Workspace context menu"
      style={{ left: pos.left, top: pos.top }}
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => e.stopPropagation()}
      className="fixed z-50 w-56 max-h-[88vh] overflow-y-auto bg-[#0D121C] border border-[#2C3950] rounded-lg shadow-[0_18px_42px_rgba(0,0,0,0.75)] p-1.5 select-none"
    >
      {/* ================= LAYER TARGET MENU ================= */}
      {menu.target.kind === 'layer' && layer && (
        <>
          <div className="px-2.5 py-1.5 border-b border-[#1E2738] mb-1">
            <p className="text-[11px] font-semibold text-slate-100 truncate">{layer.name}</p>
            <p className="text-[10px] font-mono text-slate-500 tabular-nums">
              {layer.width}×{layer.height} · {Math.round(layer.rotation)}° · {layer.opacity}%
            </p>
          </div>

          <MenuItem
            icon={Copy}
            label="Duplicate Layer"
            onClick={() => run(() => onDuplicateLayer(layer.id))}
          />
          <MenuItem
            icon={Focus}
            label="Center View on Layer"
            onClick={() => run(() => onCenterOnLayer(layer))}
          />

          <MenuDivider />

          <MenuItem
            icon={RotateCw}
            label="Rotate +90°"
            disabled={layer.locked}
            onClick={() => run(() => onRotateLayer(layer.id, 90))}
          />
          <MenuItem
            icon={RotateCcw}
            label="Rotate -90°"
            disabled={layer.locked}
            onClick={() => run(() => onRotateLayer(layer.id, -90))}
          />
          {layer.rotation !== 0 && (
            <MenuItem
              icon={RotateCcw}
              label="Reset Rotation (0°)"
              disabled={layer.locked}
              onClick={() => run(() => onRotateLayer(layer.id, 0, true))}
            />
          )}

          <MenuDivider />

          <MenuItem
            icon={ArrowUpToLine}
            label="Bring to Front"
            disabled={layerIndex >= layers.length - 1}
            onClick={() => run(() => onMoveLayerOrder(layer.id, 'front'))}
          />
          <MenuItem
            icon={ArrowUp}
            label="Bring Forward"
            shortcut="]"
            disabled={layerIndex >= layers.length - 1}
            onClick={() => run(() => onMoveLayerOrder(layer.id, 'forward'))}
          />
          <MenuItem
            icon={ArrowDown}
            label="Send Backward"
            shortcut="["
            disabled={layerIndex <= 0}
            onClick={() => run(() => onMoveLayerOrder(layer.id, 'backward'))}
          />
          <MenuItem
            icon={ArrowDownToLine}
            label="Send to Back"
            disabled={layerIndex <= 0}
            onClick={() => run(() => onMoveLayerOrder(layer.id, 'back'))}
          />

          <MenuDivider />

          <MenuItem
            icon={Crop}
            label="Re-Crop / Adjust Asset"
            accent
            onClick={() => run(() => onOpenLayerRecrop(layer))}
          />
          {layer.cropMeta && (
            <MenuItem
              icon={Layers}
              label="Uncrop (Restore Original)"
              accent
              onClick={() => run(() => onRestoreOriginalLayer(layer.id))}
            />
          )}
          <MenuItem
            icon={Sparkles}
            label={layer.forensic.mode === 'ela' ? 'Disable ELA View' : 'Toggle ELA Analysis'}
            onClick={() =>
              run(() =>
                onQuickForensicMode(layer.id, layer.forensic.mode === 'ela' ? 'none' : 'ela')
              )
            }
          />
          <MenuItem
            icon={Sliders}
            label={
              layer.forensic.mode === 'high-contrast'
                ? 'Disable High Contrast'
                : 'Toggle High Contrast'
            }
            onClick={() =>
              run(() =>
                onQuickForensicMode(
                  layer.id,
                  layer.forensic.mode === 'high-contrast' ? 'none' : 'high-contrast'
                )
              )
            }
          />

          <MenuDivider />

          <MenuItem
            icon={Crosshair}
            label="Drop Evidence Pin Here"
            onClick={() => run(() => onDropPinAt(menu.target.boardPt))}
          />
          <MenuItem
            icon={layer.visible ? EyeOff : Eye}
            label={layer.visible ? 'Hide Layer' : 'Show Layer'}
            onClick={() => run(() => onToggleLayerVisible(layer.id))}
          />
          <MenuItem
            icon={layer.locked ? Unlock : Lock}
            label={layer.locked ? 'Unlock Layer' : 'Lock Layer'}
            onClick={() => run(() => onToggleLayerLocked(layer.id))}
          />

          <MenuDivider />

          <MenuItem
            icon={Trash2}
            label="Delete Layer"
            shortcut="Del"
            danger
            onClick={() => run(() => onDeleteLayer(layer.id))}
          />
        </>
      )}

      {/* ================= PIN TARGET MENU ================= */}
      {menu.target.kind === 'pin' && pin && (
        <>
          <div className="px-2.5 py-1.5 border-b border-[#1E2738] mb-1">
            <p className="text-[11px] font-semibold text-rose-300">
              Evidence Pin #{pin.number}
            </p>
            <p className="text-[10px] font-mono text-slate-500">
              X:{pin.x} Y:{pin.y} · {pinLinkCount} string{pinLinkCount === 1 ? '' : 's'}
            </p>
          </div>
          <MenuItem
            icon={Crosshair}
            label={`Connect String From Pin #${pin.number}`}
            accent
            onClick={() => run(() => onStartLinkFromPin(pin.id))}
          />
          {pinLinkCount > 0 && (
            <MenuItem
              icon={Scissors}
              label={`Unstring Connected (${pinLinkCount})`}
              onClick={() => run(() => onUnstringPinConnections(pin.id))}
            />
          )}
          <MenuDivider />
          <MenuItem
            icon={Trash2}
            label={`Delete Pin #${pin.number}`}
            danger
            onClick={() => run(() => onDeletePin(pin.id))}
          />
        </>
      )}

      {/* ================= RED STRING TARGET MENU ================= */}
      {menu.target.kind === 'link' && link && (
        <>
          <div className="px-2.5 py-1.5 border-b border-[#1E2738] mb-1">
            <p className="text-[11px] font-semibold text-rose-300">
              Red String #{linkPinA?.number ?? '?'} ↔ #{linkPinB?.number ?? '?'}
            </p>
          </div>
          <MenuItem
            icon={Scissors}
            label="Unstring This Connection"
            accent
            onClick={() => run(() => onDeleteLink(link.id))}
          />
          {links.length > 1 && (
            <MenuItem
              icon={Scissors}
              label={`Unstring All (${links.length})`}
              danger
              onClick={() => run(onUnstringAll)}
            />
          )}
        </>
      )}

      {/* ================= EMPTY CANVAS MENU ================= */}
      {menu.target.kind === 'canvas' && (
        <>
          <div className="px-2.5 py-1.5 border-b border-[#1E2738] mb-1 flex items-center justify-between">
            <span className="text-[11px] font-semibold text-slate-200">Detective Board</span>
            <span className="text-[10px] font-mono text-slate-500 tabular-nums">
              {Math.round(menu.target.boardPt.x)}, {Math.round(menu.target.boardPt.y)}
            </span>
          </div>

          <MenuItem
            icon={Crosshair}
            label="Drop Evidence Pin Here"
            accent
            onClick={() => run(() => onDropPinAt(menu.target.boardPt))}
          />

          <MenuDivider />

          <MenuItem
            icon={MousePointer2}
            label={activeTool === 'select' ? 'Select Tool (Active)' : 'Select Tool'}
            shortcut="V"
            onClick={() => run(() => onChangeTool('select'))}
          />
          <MenuItem
            icon={Crosshair}
            label={activeTool === 'pin' ? 'Pin & String Tool (Active)' : 'Pin & String Tool'}
            shortcut="P"
            onClick={() => run(() => onChangeTool('pin'))}
          />
          <MenuItem
            icon={Ruler}
            label={activeTool === 'ruler' ? 'Scale Ruler Tool (Active)' : 'Scale Ruler Tool'}
            shortcut="R"
            onClick={() => run(() => onChangeTool('ruler'))}
          />
          <MenuItem
            icon={Pipette}
            label={activeTool === 'loupe' ? 'Loupe Probe Tool (Active)' : 'Loupe Probe Tool'}
            shortcut="L"
            onClick={() => run(() => onChangeTool('loupe'))}
          />

          <MenuDivider />

          <MenuItem icon={ZoomIn} label="Zoom In" shortcut="+" onClick={() => run(onZoomIn)} />
          <MenuItem icon={ZoomOut} label="Zoom Out" shortcut="-" onClick={() => run(onZoomOut)} />
          <MenuItem
            icon={Maximize2}
            label="Fit Board to View"
            shortcut="F"
            onClick={() => run(onFitBoard)}
          />
          <MenuItem
            icon={Focus}
            label="Reset Zoom (100%)"
            shortcut="1"
            onClick={() => run(onResetZoom)}
          />
          <MenuItem
            icon={MapIcon}
            label={miniMapOpen ? 'Hide Mini-Map' : 'Show Mini-Map'}
            shortcut="M"
            onClick={() => run(onToggleMiniMap)}
          />

          {(measurementsCount > 0 || links.length > 0) && <MenuDivider />}
          {measurementsCount > 0 && (
            <MenuItem
              icon={Trash2}
              label={`Clear Ruler Measurements (${measurementsCount})`}
              danger
              onClick={() => run(onClearMeasurements)}
            />
          )}
          {links.length > 0 && (
            <MenuItem
              icon={Scissors}
              label={`Unstring All Threads (${links.length})`}
              danger
              onClick={() => run(onUnstringAll)}
            />
          )}

          <MenuDivider />

          <MenuItem icon={Download} label="Export Board PNG" onClick={() => run(onExportPng)} />
        </>
      )}
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(menuNode, document.body) : menuNode;
};
