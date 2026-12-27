import React from 'react';
import {
  Crosshair,
  Move,
  Pipette,
  RotateCcw,
  Ruler,
  Scissors,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import {
  CanvasTool,
  ColorProbeSample,
  EvidenceLink,
  EvidencePin,
  RulerCalibration,
  RulerMeasurement,
  RulerUnit,
} from '../types/forensics';
import { calculateRealWorldDistance } from '../utils/forensicsMath';
import { InlineNumberField } from './NumericInput';

export type PinSubMode = 'place-link' | 'unstring' | 'move';

interface CanvasToolboxProps {
  activeTool: CanvasTool;
  onCloseTool: () => void;
  // Pin & String state
  pinSubMode: PinSubMode;
  onChangePinSubMode: (mode: PinSubMode) => void;
  pins: EvidencePin[];
  links: EvidenceLink[];
  linkingFromPinId: string | null;
  onCancelLinking: () => void;
  onDeleteLink: (linkId: string) => void;
  onUnstringAll: () => void;
  onClearAllPins: () => void;
  // Ruler state
  calibration: RulerCalibration | null;
  measurements: RulerMeasurement[];
  onUpdateCalibrationReal: (realDistance: number, unit: RulerUnit) => void;
  onDeleteMeasurement: (id: string) => void;
  onUndoLastMeasurement: () => void;
  onClearMeasurements: () => void;
  // Loupe state
  loupeZoom: 4 | 8 | 16;
  onChangeLoupeZoom: (z: 4 | 8 | 16) => void;
  colorSamples: ColorProbeSample[];
  onApplyColorMatch: (sample: ColorProbeSample | null) => void;
  onClearColorSamples: () => void;
}

export const CanvasToolbox: React.FC<CanvasToolboxProps> = ({
  activeTool,
  onCloseTool,
  pinSubMode,
  onChangePinSubMode,
  pins,
  links,
  linkingFromPinId,
  onCancelLinking,
  onDeleteLink,
  onUnstringAll,
  onClearAllPins,
  calibration,
  measurements,
  onUpdateCalibrationReal,
  onDeleteMeasurement,
  onUndoLastMeasurement,
  onClearMeasurements,
  loupeZoom,
  onChangeLoupeZoom,
  colorSamples,
  onApplyColorMatch,
  onClearColorSamples,
}) => {
  if (activeTool === 'select') return null;

  return (
    <div
      data-testid="canvas-tool-toolbox"
      onPointerDown={(e) => e.stopPropagation()}
      className="absolute top-3 left-3 z-30 w-72 bg-[#101620]/95 backdrop-blur-sm border border-[#2A364B] rounded-lg shadow-2xl overflow-hidden animate-toolbox-enter"
    >
      {/* Toolbox Header */}
      <div className="px-3 py-2 border-b border-[#1E2634] bg-[#141B27] flex items-center justify-between">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-100">
          {activeTool === 'pin' && (
            <>
              <Crosshair className="w-3.5 h-3.5 text-rose-400" aria-hidden="true" />
              Pin & String Toolbox
            </>
          )}
          {activeTool === 'ruler' && (
            <>
              <Ruler className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
              Scale Ruler Toolbox
            </>
          )}
          {activeTool === 'loupe' && (
            <>
              <Pipette className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
              Loupe & Probe Toolbox
            </>
          )}
        </span>
        <button
          type="button"
          onClick={onCloseTool}
          aria-label="Exit active tool"
          className="p-1 text-slate-400 hover:text-white rounded cursor-pointer"
        >
          <X className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>

      {/* ================= PIN & STRING TOOLBOX ================= */}
      {activeTool === 'pin' && (
        <div className="p-3 space-y-3">
          {/* Sub-mode Switcher */}
          <div className="grid grid-cols-3 gap-1 p-1 bg-[#0B0F17] border border-[#1E2634] rounded-md">
            {(
              [
                { id: 'place-link', label: 'Place / Link', icon: Crosshair },
                { id: 'unstring', label: 'Unstring', icon: Scissors },
                { id: 'move', label: 'Move', icon: Move },
              ] as {
                id: PinSubMode;
                label: string;
                icon: React.ComponentType<{ className?: string }>;
              }[]
            ).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => onChangePinSubMode(id)}
                aria-pressed={pinSubMode === id}
                className={`inline-flex items-center justify-center gap-1 py-1.5 px-1 text-[11px] font-medium rounded cursor-pointer transition-colors ${
                  pinSubMode === id
                    ? id === 'unstring'
                      ? 'bg-rose-500 text-white font-semibold'
                      : 'bg-amber-500 text-[#0A0D12] font-semibold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Icon className="w-3 h-3 shrink-0" aria-hidden="true" />
                <span className="truncate">{label}</span>
              </button>
            ))}
          </div>

          <p className="text-[11px] text-slate-400 leading-relaxed">
            {pinSubMode === 'place-link' &&
              (linkingFromPinId
                ? 'Click another pin to tie a string (or click a linked pin to unstring).'
                : 'Click board to drop a pin. Click two pins to connect or disconnect a string.')}
            {pinSubMode === 'unstring' &&
              'Click directly on any crimson string on the board — or click two linked pins — to unstring them.'}
            {pinSubMode === 'move' &&
              'Drag any pin on the board to reposition it. Attached red strings stay connected.'}
          </p>

          {linkingFromPinId && (
            <button
              type="button"
              onClick={onCancelLinking}
              className="w-full py-1 text-[11px] font-medium text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded cursor-pointer"
            >
              Cancel active pin selection
            </button>
          )}

          {/* Active Strings List with Quick Unstring Buttons */}
          {links.length > 0 && (
            <div className="space-y-1 max-h-32 overflow-y-auto pr-0.5">
              <div className="flex items-center justify-between text-[11px] text-slate-400">
                <span>Active Strings ({links.length})</span>
                <button
                  type="button"
                  onClick={onUnstringAll}
                  className="text-rose-400 hover:text-rose-300 font-medium cursor-pointer"
                >
                  Unstring All
                </button>
              </div>
              {links.map((lk) => {
                const a = pins.find((p) => p.id === lk.fromPinId);
                const b = pins.find((p) => p.id === lk.toPinId);
                return (
                  <div
                    key={lk.id}
                    className="flex items-center justify-between px-2 py-1 rounded bg-[#0B0F17] border border-[#1E2634] text-[11px] font-mono text-slate-200"
                  >
                    <span>
                      Pin #{a?.number ?? '?'} — Pin #{b?.number ?? '?'}
                    </span>
                    <button
                      type="button"
                      onClick={() => onDeleteLink(lk.id)}
                      aria-label={`Unstring Pin ${a?.number ?? '?'} and Pin ${b?.number ?? '?'}`}
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-sans font-medium text-rose-300 hover:text-white hover:bg-rose-500/30 rounded cursor-pointer"
                    >
                      <Scissors className="w-2.5 h-2.5" aria-hidden="true" />
                      Unstring
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {/* Bottom Quick Actions */}
          <div className="pt-2 border-t border-[#1E2634] flex items-center justify-between gap-2">
            <span className="text-[11px] font-mono text-slate-400 tabular-nums">
              {pins.length} pins · {links.length} strings
            </span>
            <div className="flex items-center gap-1.5">
              {links.length > 0 && (
                <button
                  type="button"
                  onClick={onUnstringAll}
                  className="px-2 py-1 text-[11px] font-medium text-rose-300 bg-rose-500/15 hover:bg-rose-500/25 rounded cursor-pointer"
                >
                  Unstring All
                </button>
              )}
              {pins.length > 0 && (
                <button
                  type="button"
                  onClick={onClearAllPins}
                  className="px-2 py-1 text-[11px] font-medium text-slate-300 bg-[#1B2433] hover:bg-rose-500/20 hover:text-rose-300 rounded cursor-pointer"
                >
                  Clear Pins
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ================= SCALE RULER TOOLBOX ================= */}
      {activeTool === 'ruler' && (
        <div className="p-3 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-slate-300">Reference Scale</span>
            <div className="flex items-center gap-1.5">
              <InlineNumberField
                ariaLabel="Toolbox reference scale value"
                value={calibration?.realDistance ?? 10}
                min={0.1}
                max={10000}
                step={0.5}
                onChange={(val) => onUpdateCalibrationReal(val, calibration?.unit ?? 'cm')}
                widthClass="w-14"
              />
              <select
                aria-label="Toolbox reference unit"
                value={calibration?.unit ?? 'cm'}
                onChange={(e) =>
                  onUpdateCalibrationReal(
                    calibration?.realDistance ?? 10,
                    e.target.value as RulerUnit
                  )
                }
                className="px-1.5 py-0.5 text-xs font-mono bg-[#0B0F17] border border-[#253042] rounded text-slate-100"
              >
                <option value="mm">mm</option>
                <option value="cm">cm</option>
                <option value="m">m</option>
                <option value="in">in</option>
              </select>
            </div>
          </div>

          <p className="text-[11px] text-slate-400 leading-relaxed">
            {measurements.length === 0
              ? 'Drag across any known reference distance on the board to calibrate scale.'
              : 'Reference calibrated. Drag new lines anywhere to measure real-world lengths.'}
          </p>

          {measurements.length > 0 && (
            <div className="space-y-1 max-h-36 overflow-y-auto pr-0.5">
              {measurements.map((m, idx) => {
                const dist = calculateRealWorldDistance(m.p1, m.p2, calibration);
                return (
                  <div
                    key={m.id}
                    className="flex items-center justify-between gap-2 px-2 py-1 rounded bg-[#0B0F17] border border-[#1E2634] text-[11px] font-mono tabular-nums"
                  >
                    <span className={m.isCalibration ? 'text-amber-400' : 'text-sky-300'}>
                      {m.isCalibration ? 'Ref' : `#${idx}`}
                    </span>
                    <span className="text-slate-100 flex-1 text-right">
                      {dist.realDistance != null
                        ? `${dist.realDistance} ${dist.unit}`
                        : `${dist.pixelDistance} px`}{' '}
                      <span className="text-slate-500">{dist.angleDeg}°</span>
                    </span>
                    <button
                      type="button"
                      aria-label={`Remove measurement ${idx + 1}`}
                      onClick={() => onDeleteMeasurement(m.id)}
                      className="p-0.5 text-slate-500 hover:text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" aria-hidden="true" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          <div className="pt-2 border-t border-[#1E2634] flex items-center justify-between gap-1.5">
            <button
              type="button"
              disabled={measurements.length === 0}
              onClick={onUndoLastMeasurement}
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-200 bg-[#182130] hover:bg-[#233045] disabled:opacity-40 rounded cursor-pointer"
            >
              <Undo2 className="w-3 h-3" aria-hidden="true" />
              Undo Last
            </button>
            <button
              type="button"
              disabled={measurements.length === 0}
              onClick={onClearMeasurements}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-rose-300 bg-rose-500/15 hover:bg-rose-500/25 disabled:opacity-40 rounded cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" aria-hidden="true" />
              Clear Measurements
            </button>
          </div>
        </div>
      )}

      {/* ================= LOUPE & COLOR PROBE TOOLBOX ================= */}
      {activeTool === 'loupe' && (
        <div className="p-3 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs text-slate-300">Magnification</span>
            <div className="inline-flex rounded border border-[#253042] overflow-hidden">
              {([4, 8, 16] as const).map((z) => (
                <button
                  key={z}
                  type="button"
                  onClick={() => onChangeLoupeZoom(z)}
                  className={`px-2 py-0.5 text-[11px] font-mono cursor-pointer ${
                    loupeZoom === z
                      ? 'bg-amber-500 text-[#0A0D12] font-semibold'
                      : 'bg-[#0B0F17] text-slate-400 hover:text-white'
                  }`}
                >
                  {z}×
                </button>
              ))}
            </div>
          </div>

          <p className="text-[11px] text-slate-400 leading-relaxed">
            Hover over any image to inspect pixels. Click to capture a swatch, then click any swatch below to highlight matching pixels.
          </p>

          {colorSamples.length > 0 && (
            <div className="space-y-2">
              <div className="flex flex-wrap gap-1.5">
                {colorSamples.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    title={`Highlight ${s.hex} across selected layer`}
                    onClick={() => onApplyColorMatch(s)}
                    className="inline-flex items-center gap-1.5 px-2 py-1 rounded bg-[#0B0F17] border border-[#253042] hover:border-amber-400 text-[10px] font-mono text-slate-200 cursor-pointer"
                  >
                    <span
                      className="w-3 h-3 rounded-xs border border-white/25"
                      style={{ backgroundColor: s.hex }}
                    />
                    {s.hex}
                  </button>
                ))}
              </div>
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => onApplyColorMatch(null)}
                  className="text-[11px] text-amber-400 hover:underline cursor-pointer"
                >
                  Reset Highlight
                </button>
                <button
                  type="button"
                  onClick={onClearColorSamples}
                  className="text-[11px] text-slate-400 hover:text-rose-400 cursor-pointer"
                >
                  Clear Swatches
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
