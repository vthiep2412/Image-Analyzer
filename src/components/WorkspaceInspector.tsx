import React from 'react';
import {
  ArrowDown,
  ArrowUp,
  Binary,
  Copy,
  Crop,
  Crosshair,
  Eye,
  EyeOff,
  Layers,
  Link2,
  Lock,
  MapPin,
  Maximize2,
  Pipette,
  RotateCcw,
  Ruler,
  ScanEye,
  Scissors,
  Sliders,
  Trash2,
  Unlock,
} from 'lucide-react';
import {
  BlendMode,
  CanvasTool,
  ColorProbeSample,
  EvidenceLink,
  EvidencePin,
  ForensicFilterMode,
  LsbScanResult,
  RulerCalibration,
  RulerMeasurement,
  RulerUnit,
  VisualAdjustments,
  WorkspaceLayer,
} from '../types/forensics';
import { calculateRealWorldDistance } from '../utils/forensicsMath';
import {
  ADJUSTMENT_PRESETS,
  DEFAULT_ADJUSTMENTS,
  formatFileSize,
} from '../utils/workspaceState';
import { InlineNumberField, NumericSliderControl } from './NumericInput';

export type InspectorTab = 'layers' | 'adjust' | 'forensics' | 'tools';

interface WorkspaceInspectorProps {
  activeTab: InspectorTab;
  onChangeTab: (tab: InspectorTab) => void;
  layers: WorkspaceLayer[];
  selectedLayer: WorkspaceLayer | null;
  onSelectLayer: (layerId: string) => void;
  onReorderLayer: (fromIndex: number, toIndex: number) => void;
  onUpdateLayer: (layerId: string, updater: (layer: WorkspaceLayer) => WorkspaceLayer) => void;
  onDuplicateLayer: (layerId: string) => void;
  onDeleteLayer: (layerId: string) => void;
  onRestoreOriginalLayer: (layerId: string) => void;
  onOpenLayerRecrop: (layer: WorkspaceLayer) => void;
  // Forensics & Stego
  lsbScanResult: LsbScanResult | null;
  isScanningLsb: boolean;
  onRunLsbScan: () => void;
  // Color Probe & Match
  colorSamples: ColorProbeSample[];
  onApplyColorMatch: (sample: ColorProbeSample | null) => void;
  onDeleteColorSample: (sampleId: string) => void;
  // Evidence Pins & Threads
  pins: EvidencePin[];
  links: EvidenceLink[];
  onUpdatePin: (pinId: string, patch: Partial<EvidencePin>) => void;
  onDeletePin: (pinId: string) => void;
  onDeleteLink: (linkId: string) => void;
  onUnstringAll: () => void;
  // Scale Ruler
  calibration: RulerCalibration | null;
  measurements: RulerMeasurement[];
  onUpdateCalibrationReal: (realDistance: number, unit: RulerUnit) => void;
  onDeleteMeasurement: (id: string) => void;
  onClearMeasurements: () => void;
  activeTool: CanvasTool;
  onSelectTool: (tool: CanvasTool) => void;
}

const BLEND_MODES: { value: BlendMode; label: string }[] = [
  { value: 'normal', label: 'Normal' },
  { value: 'multiply', label: 'Multiply' },
  { value: 'difference', label: 'Difference (Compare)' },
  { value: 'screen', label: 'Screen' },
  { value: 'overlay', label: 'Overlay' },
  { value: 'exclusion', label: 'Exclusion' },
  { value: 'darken', label: 'Darken' },
  { value: 'lighten', label: 'Lighten' },
];

const FORENSIC_MODES: { id: ForensicFilterMode; label: string; group: string }[] = [
  { id: 'none', label: 'Original', group: 'base' },
  { id: 'ela', label: 'ELA Analysis', group: 'base' },
  { id: 'channel-r', label: 'Red Channel', group: 'rgb' },
  { id: 'channel-g', label: 'Green Channel', group: 'rgb' },
  { id: 'channel-b', label: 'Blue Channel', group: 'rgb' },
  { id: 'luminance', label: 'Luminance', group: 'rgb' },
  { id: 'invert', label: 'Invert Negative', group: 'enhance' },
  { id: 'high-contrast', label: 'High Contrast', group: 'enhance' },
  { id: 'equalize', label: 'Histogram Stretch', group: 'enhance' },
  { id: 'sobel-edges', label: 'Sobel Edges', group: 'enhance' },
];

export const WorkspaceInspector: React.FC<WorkspaceInspectorProps> = ({
  activeTab,
  onChangeTab,
  layers,
  selectedLayer,
  onSelectLayer,
  onReorderLayer,
  onUpdateLayer,
  onDuplicateLayer,
  onDeleteLayer,
  onRestoreOriginalLayer,
  onOpenLayerRecrop,
  lsbScanResult,
  isScanningLsb,
  onRunLsbScan,
  colorSamples,
  onApplyColorMatch,
  onDeleteColorSample,
  pins,
  links,
  onUpdatePin,
  onDeletePin,
  onDeleteLink,
  onUnstringAll,
  calibration,
  measurements,
  onUpdateCalibrationReal,
  onDeleteMeasurement,
  onClearMeasurements,
  activeTool,
  onSelectTool,
}) => {
  const updateAdj = <K extends keyof VisualAdjustments>(key: K, value: VisualAdjustments[K]) => {
    if (!selectedLayer) return;
    onUpdateLayer(selectedLayer.id, (layer) => ({
      ...layer,
      adjustments: { ...layer.adjustments, [key]: value },
    }));
  };

  const setForensicMode = (mode: ForensicFilterMode) => {
    if (!selectedLayer) return;
    onUpdateLayer(selectedLayer.id, (layer) => ({
      ...layer,
      forensic: { ...layer.forensic, mode },
    }));
  };

  const layersTopFirst = [...layers].map((layer, index) => ({ layer, index })).reverse();

  return (
    <aside
      aria-label="Forensic Inspector"
      className="w-full lg:w-80 xl:w-[344px] max-h-[42vh] lg:max-h-none shrink-0 border-t lg:border-t-0 lg:border-l border-[#1E2634] bg-[#11161F] flex flex-col min-h-0"
    >
      {/* Inspector Tab Bar */}
      <div
        role="tablist"
        aria-label="Inspector sections"
        className="grid grid-cols-4 border-b border-[#1E2634] bg-[#0D1118] shrink-0"
      >
        {(
          [
            { id: 'layers', label: 'Layers', icon: Layers },
            { id: 'adjust', label: 'Adjust', icon: Sliders },
            { id: 'forensics', label: 'Forensics', icon: ScanEye },
            { id: 'tools', label: 'Tools', icon: Binary },
          ] as {
            id: InspectorTab;
            label: string;
            icon: React.ComponentType<{ className?: string }>;
          }[]
        ).map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={activeTab === id}
            onClick={() => onChangeTab(id)}
            className={`relative py-2.5 px-1 flex flex-col items-center gap-1 text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === id
                ? 'text-amber-400 bg-[#141B26]'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Icon className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{label}</span>
            {activeTab === id && (
              <span className="absolute bottom-0 inset-x-2 h-0.5 bg-amber-500" />
            )}
          </button>
        ))}
      </div>

      {/* Scrollable Inspector Content */}
      <div key={activeTab} className="flex-1 overflow-y-auto p-4 space-y-5 animate-fade-in">
        {/* ======================== TAB 1: LAYERS ======================== */}
        {activeTab === 'layers' && (
          <>
            {selectedLayer && (
              <section className="space-y-3 pb-4 border-b border-[#1E2634]">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-xs font-semibold text-slate-200 truncate">
                    Selected Layer Controls
                  </h2>
                </div>

                {/* Directly Typable Opacity */}
                <NumericSliderControl
                  id="layer-opacity"
                  label="Opacity"
                  value={selectedLayer.opacity}
                  min={0}
                  max={100}
                  suffix="%"
                  resetValue={100}
                  onChange={(val) =>
                    onUpdateLayer(selectedLayer.id, (l) => ({ ...l, opacity: Math.round(val) }))
                  }
                />

                {/* Directly Typable Rotation */}
                <NumericSliderControl
                  id="layer-rotation"
                  label="Rotation"
                  value={Math.round(selectedLayer.rotation)}
                  min={-180}
                  max={180}
                  suffix="°"
                  resetValue={0}
                  onChange={(val) =>
                    onUpdateLayer(selectedLayer.id, (l) => ({ ...l, rotation: Math.round(val) }))
                  }
                />

                {/* Blend Mode */}
                <div className="space-y-1">
                  <label htmlFor="layer-blend" className="block text-xs text-slate-400">
                    Overlap Blend Mode
                  </label>
                  <select
                    id="layer-blend"
                    value={selectedLayer.blendMode}
                    onChange={(e) =>
                      onUpdateLayer(selectedLayer.id, (l) => ({
                        ...l,
                        blendMode: e.target.value as BlendMode,
                      }))
                    }
                    className="w-full px-2.5 py-1.5 text-xs bg-[#0B0F17] border border-[#253042] rounded-md text-slate-100 focus:outline-none focus:border-amber-500"
                  >
                    {BLEND_MODES.map((bm) => (
                      <option key={bm.value} value={bm.value}>
                        {bm.label}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Non-Destructive Uncrop / Adjust Crop Section */}
                {selectedLayer.cropMeta || selectedLayer.src !== selectedLayer.originalSrc ? (
                  <div className="pt-2 border-t border-[#1E2634] space-y-2">
                    <p className="text-xs text-slate-300 font-medium">
                      Cropped Layer Recovery
                    </p>
                    <p className="text-[11px] text-slate-400 leading-relaxed">
                      Original full frame ({selectedLayer.originalWidth} ×{' '}
                      {selectedLayer.originalHeight} px) is preserved. Restore it or adjust the crop area.
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => onRestoreOriginalLayer(selectedLayer.id)}
                        className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-[#0A0D12] bg-amber-500 hover:bg-amber-400 rounded-md transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
                        Uncrop Full
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenLayerRecrop(selectedLayer)}
                        className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-200 bg-[#1B2433] hover:bg-[#253145] border border-[#2E3C52] rounded-md transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <Crop className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
                        Adjust Crop
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="pt-2 border-t border-[#1E2634]">
                    <button
                      type="button"
                      onClick={() => onOpenLayerRecrop(selectedLayer)}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-[#18202D] hover:bg-[#222D3F] border border-[#253042] rounded-md transition-colors cursor-pointer"
                    >
                      <Crop className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
                      Crop This Layer
                    </button>
                  </div>
                )}
              </section>
            )}

            {/* Layer Stack List */}
            <section className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold text-slate-200">
                  Layer Stack ({layers.length})
                </h2>
                <span className="text-[11px] text-slate-500">Top renders first</span>
              </div>

              {layersTopFirst.length === 0 ? (
                <p className="text-xs text-slate-400 py-6 text-center border border-dashed border-[#232D3F] rounded-lg">
                  Drag an image from the left tray or load one from Source Library.
                </p>
              ) : (
                <div className="space-y-1.5" data-testid="layer-list">
                  {layersTopFirst.map(({ layer, index }) => {
                    const isSelected = selectedLayer?.id === layer.id;
                    return (
                      <div
                        key={layer.id}
                        className={`p-2 rounded-lg border transition-colors ${
                          isSelected
                            ? 'bg-[#182232] border-amber-500/60'
                            : 'bg-[#0E131B] border-[#1E2634] hover:border-[#2E3A4E]'
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            aria-label={`Select layer ${layer.name}`}
                            onClick={() => onSelectLayer(layer.id)}
                            className="flex-1 min-w-0 flex items-center gap-2.5 text-left cursor-pointer"
                          >
                            <img
                              src={layer.src}
                              alt=""
                              className="w-9 h-9 rounded object-cover border border-[#253042] shrink-0 checkerboard-bg"
                            />
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-medium text-slate-100 truncate">
                                {layer.name}
                              </p>
                              <p className="text-[11px] font-mono text-slate-400 truncate tabular-nums">
                                {layer.opacity}% · {layer.blendMode}
                                {layer.cropMeta ? ' · Cropped' : ''}
                              </p>
                            </div>
                          </button>

                          <div className="flex items-center gap-0.5 shrink-0">
                            <button
                              type="button"
                              aria-label={`Move ${layer.name} up`}
                              disabled={index === layers.length - 1}
                              onClick={() => onReorderLayer(index, index + 1)}
                              className="p-1 text-slate-400 hover:text-slate-100 disabled:opacity-30 cursor-pointer"
                            >
                              <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              aria-label={`Move ${layer.name} down`}
                              disabled={index === 0}
                              onClick={() => onReorderLayer(index, index - 1)}
                              className="p-1 text-slate-400 hover:text-slate-100 disabled:opacity-30 cursor-pointer"
                            >
                              <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              aria-label={layer.visible ? `Hide ${layer.name}` : `Show ${layer.name}`}
                              onClick={() =>
                                onUpdateLayer(layer.id, (l) => ({ ...l, visible: !l.visible }))
                              }
                              className={`p-1 cursor-pointer ${
                                layer.visible ? 'text-slate-300 hover:text-white' : 'text-slate-600'
                              }`}
                            >
                              {layer.visible ? (
                                <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                              ) : (
                                <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                              )}
                            </button>
                            <button
                              type="button"
                              aria-label={layer.locked ? `Unlock ${layer.name}` : `Lock ${layer.name}`}
                              onClick={() =>
                                onUpdateLayer(layer.id, (l) => ({ ...l, locked: !l.locked }))
                              }
                              className={`p-1 cursor-pointer ${
                                layer.locked ? 'text-amber-400' : 'text-slate-500 hover:text-slate-200'
                              }`}
                            >
                              {layer.locked ? (
                                <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                              ) : (
                                <Unlock className="w-3.5 h-3.5" aria-hidden="true" />
                              )}
                            </button>
                            <button
                              type="button"
                              aria-label={`Duplicate layer ${layer.name}`}
                              onClick={() => onDuplicateLayer(layer.id)}
                              className="p-1 text-slate-400 hover:text-slate-100 cursor-pointer"
                            >
                              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              aria-label={`Delete layer ${layer.name}`}
                              onClick={() => onDeleteLayer(layer.id)}
                              className="p-1 text-slate-500 hover:text-rose-400 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </>
        )}

        {/* ======================== TAB 2: VISUAL ADJUSTMENTS ======================== */}
        {activeTab === 'adjust' && (
          <>
            {!selectedLayer ? (
              <p className="text-xs text-slate-400 py-8 text-center">
                Select an image layer on the canvas to adjust hue, color, brightness, contrast, and saturation.
              </p>
            ) : (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-xs font-semibold text-slate-200 truncate">
                    Color & Tone — {selectedLayer.name}
                  </h2>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateLayer(selectedLayer.id, (l) => ({
                        ...l,
                        adjustments: { ...DEFAULT_ADJUSTMENTS },
                      }))
                    }
                    className="inline-flex items-center gap-1 text-xs text-amber-400 hover:text-amber-300 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" aria-hidden="true" />
                    Reset
                  </button>
                </div>

                {/* Quick Detective Enhancement Presets */}
                <div className="grid grid-cols-2 gap-1.5">
                  {Object.entries(ADJUSTMENT_PRESETS).map(([key, preset]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() =>
                        onUpdateLayer(selectedLayer.id, (l) => ({
                          ...l,
                          adjustments: { ...preset.values },
                        }))
                      }
                      className="px-2.5 py-1.5 text-xs text-slate-200 bg-[#171F2C] hover:bg-[#222D40] border border-[#253042] rounded-md transition-colors text-left cursor-pointer"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>

                {/* Individual Directly Typable Sliders */}
                <div className="space-y-3.5 pt-2 border-t border-[#1E2634]">
                  {(
                    [
                      { key: 'hue', label: 'Hue Shift', min: -180, max: 180, suffix: '°', def: 0 },
                      { key: 'brightness', label: 'Brightness', min: 20, max: 240, suffix: '%', def: 100 },
                      { key: 'contrast', label: 'Contrast', min: 20, max: 280, suffix: '%', def: 100 },
                      { key: 'saturation', label: 'Saturation', min: 0, max: 250, suffix: '%', def: 100 },
                      { key: 'exposure', label: 'Exposure Lift', min: -80, max: 80, suffix: '', def: 0 },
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
                      id={`adj-${s.key}`}
                      label={s.label}
                      value={selectedLayer.adjustments[s.key]}
                      min={s.min}
                      max={s.max}
                      suffix={s.suffix}
                      resetValue={s.def}
                      onChange={(val) => updateAdj(s.key, Math.round(val))}
                    />
                  ))}
                </div>
              </div>
            )}
          </>
        )}

        {/* ======================== TAB 3: FORENSIC INSPECTOR ======================== */}
        {activeTab === 'forensics' && (
          <>
            {!selectedLayer ? (
              <p className="text-xs text-slate-400 py-8 text-center">
                Select a layer on the canvas to run Error Level Analysis, RGB channel splits, and inspect EXIF metadata.
              </p>
            ) : (
              <div className="space-y-5">
                {/* Forensic View Quick Toggles */}
                <section className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h2 className="text-xs font-semibold text-slate-200">
                      Forensic View Modes
                    </h2>
                    {selectedLayer.forensic.mode !== 'none' && (
                      <button
                        type="button"
                        onClick={() => setForensicMode('none')}
                        className="text-xs text-amber-400 hover:underline cursor-pointer"
                      >
                        Reset View
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-1.5">
                    {FORENSIC_MODES.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setForensicMode(m.id)}
                        aria-pressed={selectedLayer.forensic.mode === m.id}
                        className={`px-2.5 py-2 text-xs font-medium rounded-md border text-left transition-colors cursor-pointer ${
                          selectedLayer.forensic.mode === m.id
                            ? 'bg-amber-500 text-[#0A0D12] border-amber-400 font-semibold'
                            : 'bg-[#161E2B] text-slate-200 border-[#232D3F] hover:border-slate-500'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>

                  {/* ELA Calibration Sliders (Typable) */}
                  {selectedLayer.forensic.mode === 'ela' && (
                    <div className="p-3 rounded-lg bg-[#0D121B] border border-[#232D3F] space-y-3 animate-fade-in">
                      <p className="text-[11px] text-slate-400 leading-relaxed">
                        Re-compresses the layer at the target JPEG quality and amplifies residual error differences.
                      </p>
                      <NumericSliderControl
                        id="ela-quality"
                        label="JPEG Re-save Quality"
                        value={selectedLayer.forensic.elaQuality}
                        min={50}
                        max={98}
                        suffix="%"
                        resetValue={85}
                        onChange={(val) =>
                          onUpdateLayer(selectedLayer.id, (l) => ({
                            ...l,
                            forensic: { ...l.forensic, elaQuality: Math.round(val) },
                          }))
                        }
                      />

                      <NumericSliderControl
                        id="ela-gain"
                        label="Error Amplification"
                        value={selectedLayer.forensic.elaGain}
                        min={5}
                        max={50}
                        suffix="×"
                        resetValue={22}
                        onChange={(val) =>
                          onUpdateLayer(selectedLayer.id, (l) => ({
                            ...l,
                            forensic: { ...l.forensic, elaGain: Math.round(val) },
                          }))
                        }
                      />
                    </div>
                  )}

                  {/* RGB Channel Monochrome vs Tinted toggle */}
                  {(selectedLayer.forensic.mode === 'channel-r' ||
                    selectedLayer.forensic.mode === 'channel-g' ||
                    selectedLayer.forensic.mode === 'channel-b') && (
                    <div className="p-3 rounded-lg bg-[#0D121B] border border-[#232D3F] flex items-center justify-between animate-fade-in">
                      <span className="text-xs text-slate-300">Channel Rendering</span>
                      <div className="inline-flex rounded-md border border-[#253042] overflow-hidden">
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateLayer(selectedLayer.id, (l) => ({
                              ...l,
                              forensic: { ...l.forensic, channelMono: true },
                            }))
                          }
                          className={`px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
                            selectedLayer.forensic.channelMono
                              ? 'bg-amber-500 text-[#0A0D12]'
                              : 'bg-[#141B26] text-slate-400'
                          }`}
                        >
                          Monochrome
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateLayer(selectedLayer.id, (l) => ({
                              ...l,
                              forensic: { ...l.forensic, channelMono: false },
                            }))
                          }
                          className={`px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
                            !selectedLayer.forensic.channelMono
                              ? 'bg-amber-500 text-[#0A0D12]'
                              : 'bg-[#141B26] text-slate-400'
                          }`}
                        >
                          Tinted
                        </button>
                      </div>
                    </div>
                  )}
                </section>

                {/* EXIF Metadata Reader */}
                <section
                  data-testid="exif-inspector"
                  className="pt-4 border-t border-[#1E2634] space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <h2 className="text-xs font-semibold text-slate-200">
                      EXIF & Camera Metadata
                    </h2>
                    <span className="text-[11px] font-mono text-slate-400">
                      {selectedLayer.exif.hasExif ? 'EXIF Present' : 'No EXIF Header'}
                    </span>
                  </div>

                  <dl className="divide-y divide-[#1A2230] border-y border-[#1E2634] text-xs">
                    {[
                      [
                        'Timestamp',
                        selectedLayer.exif.dateTimeOriginal ??
                          selectedLayer.exif.dateTimeModified ??
                          'Not recorded',
                      ],
                      [
                        'Camera',
                        [selectedLayer.exif.make, selectedLayer.exif.model]
                          .filter(Boolean)
                          .join(' ') || 'Unknown',
                      ],
                      [
                        'Exposure',
                        [
                          selectedLayer.exif.exposureTime,
                          selectedLayer.exif.fNumber,
                          selectedLayer.exif.iso ? `ISO ${selectedLayer.exif.iso}` : '',
                        ]
                          .filter(Boolean)
                          .join(' · ') || 'Not recorded',
                      ],
                      ['Focal Length', selectedLayer.exif.focalLength ?? 'Not recorded'],
                      ['Software', selectedLayer.exif.software ?? 'None detected'],
                      [
                        'Dimensions',
                        `${selectedLayer.naturalWidth} × ${selectedLayer.naturalHeight} px · ${formatFileSize(selectedLayer.exif.fileSizeBytes)}`,
                      ],
                    ].map(([label, val]) => (
                      <div key={label} className="py-1.5 flex items-baseline justify-between gap-3">
                        <dt className="text-slate-400 shrink-0">{label}</dt>
                        <dd className="font-mono text-slate-100 text-right truncate tabular-nums">
                          {val}
                        </dd>
                      </div>
                    ))}
                  </dl>

                  {/* GPS Location Block */}
                  {selectedLayer.exif.gps ? (
                    <div className="p-3 rounded-lg bg-[#0D121B] border border-[#232D3F] space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-400">
                          <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
                          GPS Coordinates
                        </span>
                        {selectedLayer.exif.gps.altitude != null && (
                          <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                            Alt {selectedLayer.exif.gps.altitude} m
                          </span>
                        )}
                      </div>
                      <p className="text-xs font-mono text-slate-100 tabular-nums">
                        {selectedLayer.exif.gps.formatted}
                      </p>
                      <p className="text-[11px] font-mono text-slate-400 tabular-nums">
                        {selectedLayer.exif.gps.latitude.toFixed(5)},{' '}
                        {selectedLayer.exif.gps.longitude.toFixed(5)}
                      </p>
                    </div>
                  ) : (
                    <p className="text-xs text-slate-500">
                      No GPS geolocation tags found in this image header.
                    </p>
                  )}
                </section>
              </div>
            )}
          </>
        )}

        {/* ======================== TAB 4: SURPRISE DETECTIVE TOOLS ======================== */}
        {activeTab === 'tools' && (
          <div className="space-y-5">
            {/* SURPRISE 1: LSB Bit-Plane Slicer & Steganography Scanner */}
            <section className="space-y-2.5 pb-4 border-b border-[#1E2634]">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                  <Binary className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
                  LSB Bit-Plane & Stego Scanner
                </h2>
                {selectedLayer?.forensic.mode === 'bit-plane' && (
                  <button
                    type="button"
                    onClick={() => setForensicMode('none')}
                    className="text-[11px] text-amber-400 hover:underline cursor-pointer"
                  >
                    Exit Plane
                  </button>
                )}
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                Inspect individual color bit-planes (Bit 0–7) to expose hidden watermarks or tampered noise, and decode hidden ASCII clues from pixel least-significant bits.
              </p>

              {selectedLayer ? (
                <div className="space-y-2.5">
                  <div className="grid grid-cols-4 gap-1">
                    {(['rgb', 'r', 'g', 'b'] as const).map((ch) => (
                      <button
                        key={ch}
                        type="button"
                        onClick={() =>
                          onUpdateLayer(selectedLayer.id, (l) => ({
                            ...l,
                            forensic: {
                              ...l.forensic,
                              mode: 'bit-plane',
                              bitPlaneChannel: ch,
                            },
                          }))
                        }
                        className={`py-1 text-[11px] font-mono uppercase rounded border cursor-pointer ${
                          selectedLayer.forensic.mode === 'bit-plane' &&
                          selectedLayer.forensic.bitPlaneChannel === ch
                            ? 'bg-amber-500 text-[#0A0D12] border-amber-400 font-semibold'
                            : 'bg-[#151C28] text-slate-300 border-[#232D3F]'
                        }`}
                      >
                        {ch}
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-4 gap-1">
                    {[0, 1, 2, 3, 4, 5, 6, 7].map((bit) => (
                      <button
                        key={bit}
                        type="button"
                        onClick={() =>
                          onUpdateLayer(selectedLayer.id, (l) => ({
                            ...l,
                            forensic: {
                              ...l.forensic,
                              mode: 'bit-plane',
                              bitPlaneIndex: bit,
                            },
                          }))
                        }
                        className={`py-1 text-[11px] font-mono rounded border cursor-pointer ${
                          selectedLayer.forensic.mode === 'bit-plane' &&
                          selectedLayer.forensic.bitPlaneIndex === bit
                            ? 'bg-amber-500 text-[#0A0D12] border-amber-400 font-semibold'
                            : 'bg-[#151C28] text-slate-300 border-[#232D3F]'
                        }`}
                      >
                        Bit {bit}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    disabled={isScanningLsb}
                    onClick={onRunLsbScan}
                    className="w-full py-2 px-3 text-xs font-semibold text-[#0A0D12] bg-amber-500 hover:bg-amber-400 disabled:opacity-60 rounded-md transition-colors cursor-pointer"
                  >
                    {isScanningLsb ? 'Scanning Pixel Bitstream...' : 'Scan Hidden LSB Data'}
                  </button>

                  {lsbScanResult && (
                    <div
                      data-testid="lsb-scan-results"
                      className="p-3 rounded-lg bg-[#0B0F17] border border-[#232D3F] space-y-2 animate-fade-in"
                    >
                      <div className="flex items-center justify-between text-[11px] font-mono">
                        <span className="text-slate-400">LSB Entropy</span>
                        <span className="text-amber-400 tabular-nums">
                          {lsbScanResult.entropyBits} bits
                        </span>
                      </div>
                      {lsbScanResult.lsbStrings.length > 0 ? (
                        <div className="space-y-1">
                          <p className="text-[11px] font-semibold text-emerald-400">
                            Decoded LSB Payload Detected:
                          </p>
                          {lsbScanResult.lsbStrings.slice(0, 4).map((str, i) => (
                            <p
                              key={i}
                              className="text-xs font-mono text-slate-100 bg-[#141C29] px-2 py-1.5 rounded border border-emerald-500/30 break-all"
                            >
                              {str}
                            </p>
                          ))}
                        </div>
                      ) : (
                        <p className="text-[11px] text-slate-400">
                          No readable ASCII steganographic payload found in LSB plane.
                        </p>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <p className="text-xs text-slate-500">Select a layer to scan bit-planes.</p>
              )}
            </section>

            {/* SURPRISE 2: Magnifier Loupe & Clue Color Matcher */}
            <section className="space-y-2.5 pb-4 border-b border-[#1E2634]">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                  <Pipette className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
                  Loupe & Clue Color Matcher
                </h2>
                <button
                  type="button"
                  onClick={() => onSelectTool(activeTool === 'loupe' ? 'select' : 'loupe')}
                  className={`px-2 py-1 text-[11px] font-medium rounded cursor-pointer ${
                    activeTool === 'loupe'
                      ? 'bg-amber-500 text-[#0A0D12] font-semibold'
                      : 'bg-[#18202D] text-slate-300 hover:text-white'
                  }`}
                >
                  {activeTool === 'loupe' ? 'Loupe Active' : 'Activate Loupe'}
                </button>
              </div>

              {selectedLayer?.forensic.mode === 'color-match' && (
                <div className="space-y-2 p-2.5 rounded bg-[#0D121B] border border-[#232D3F]">
                  <NumericSliderControl
                    id="color-tol"
                    label="Match Tolerance"
                    value={selectedLayer.forensic.colorMatchTolerance}
                    min={6}
                    max={110}
                    resetValue={34}
                    onChange={(val) =>
                      onUpdateLayer(selectedLayer.id, (l) => ({
                        ...l,
                        forensic: {
                          ...l.forensic,
                          colorMatchTolerance: Math.round(val),
                        },
                      }))
                    }
                  />
                  <button
                    type="button"
                    onClick={() => onApplyColorMatch(null)}
                    className="text-[11px] text-slate-400 hover:text-slate-200 cursor-pointer"
                  >
                    Clear Color Highlight
                  </button>
                </div>
              )}

              {colorSamples.length === 0 ? (
                <p className="text-[11px] text-slate-500">
                  No colors sampled yet. Activate Loupe and click any clue on the canvas.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {colorSamples.map((s) => (
                    <div
                      key={s.id}
                      className="flex items-center justify-between gap-2 p-2 rounded bg-[#0D121B] border border-[#1E2634]"
                    >
                      <button
                        type="button"
                        onClick={() => onApplyColorMatch(s)}
                        className="flex items-center gap-2 min-w-0 text-left cursor-pointer"
                      >
                        <span
                          className="w-5 h-5 rounded border border-white/20 shrink-0"
                          style={{ backgroundColor: s.hex }}
                        />
                        <div className="min-w-0">
                          <p className="text-xs font-mono text-slate-100">{s.hex}</p>
                          <p className="text-[10px] font-mono text-slate-400 truncate">
                            ({s.x}, {s.y}) · Highlight matches
                          </p>
                        </div>
                      </button>
                      <button
                        type="button"
                        aria-label={`Remove color sample ${s.hex}`}
                        onClick={() => onDeleteColorSample(s.id)}
                        className="p-1 text-slate-500 hover:text-rose-400 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* SURPRISE 3A: Evidence Pins & Red-String Investigation Threads */}
            <section className="space-y-2.5 pb-4 border-b border-[#1E2634]">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                  <Crosshair className="w-3.5 h-3.5 text-rose-400" aria-hidden="true" />
                  Evidence Pins & Threads ({pins.length})
                </h2>
                <button
                  type="button"
                  onClick={() => onSelectTool(activeTool === 'pin' ? 'select' : 'pin')}
                  className={`px-2 py-1 text-[11px] font-medium rounded cursor-pointer ${
                    activeTool === 'pin'
                      ? 'bg-rose-500 text-white font-semibold'
                      : 'bg-[#18202D] text-slate-300 hover:text-white'
                  }`}
                >
                  {activeTool === 'pin' ? 'Pin Tool Active' : 'Open Pin Tool'}
                </button>
              </div>

              {pins.length > 0 && (
                <div className="space-y-2">
                  {pins.map((pin) => (
                    <div
                      key={pin.id}
                      className="p-2.5 rounded bg-[#0D121B] border border-[#1E2634] space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-mono font-semibold text-rose-400">
                          Pin #{pin.number}
                        </span>
                        <button
                          type="button"
                          aria-label={`Delete Pin ${pin.number}`}
                          onClick={() => onDeletePin(pin.id)}
                          className="p-0.5 text-slate-500 hover:text-rose-400 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                      <input
                        type="text"
                        value={pin.note}
                        onChange={(e) => onUpdatePin(pin.id, { note: e.target.value })}
                        placeholder="Add detective clue note..."
                        aria-label={`Note for Pin ${pin.number}`}
                        className="w-full px-2 py-1 text-xs bg-[#141C29] border border-[#253042] rounded text-slate-100 focus:outline-none focus:border-amber-500"
                      />
                    </div>
                  ))}
                </div>
              )}

              {links.length > 0 && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <p className="text-[11px] text-slate-400 font-medium">
                      Red String Connections ({links.length})
                    </p>
                    <button
                      type="button"
                      onClick={onUnstringAll}
                      className="text-[11px] text-rose-400 hover:text-rose-300 cursor-pointer"
                    >
                      Unstring All
                    </button>
                  </div>
                  {links.map((lk) => {
                    const from = pins.find((p) => p.id === lk.fromPinId);
                    const to = pins.find((p) => p.id === lk.toPinId);
                    return (
                      <div
                        key={lk.id}
                        className="flex items-center justify-between text-xs font-mono text-slate-300 bg-[#0D121B] px-2.5 py-1.5 rounded border border-[#1E2634]"
                      >
                        <span className="inline-flex items-center gap-1.5">
                          <Link2 className="w-3 h-3 text-rose-400" aria-hidden="true" />
                          Pin #{from?.number ?? '?'} → Pin #{to?.number ?? '?'}
                        </span>
                        <button
                          type="button"
                          aria-label={`Unstring Pin ${from?.number ?? '?'} and Pin ${to?.number ?? '?'}`}
                          onClick={() => onDeleteLink(lk.id)}
                          className="inline-flex items-center gap-1 text-[11px] font-sans text-rose-300 hover:text-white cursor-pointer"
                        >
                          <Scissors className="w-3 h-3" aria-hidden="true" />
                          Unstring
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* SURPRISE 3B: Calibrated Scale Ruler */}
            <section className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                  <Ruler className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
                  Calibrated Scale Ruler
                </h2>
                <button
                  type="button"
                  onClick={() => onSelectTool(activeTool === 'ruler' ? 'select' : 'ruler')}
                  className={`px-2 py-1 text-[11px] font-medium rounded cursor-pointer ${
                    activeTool === 'ruler'
                      ? 'bg-amber-500 text-[#0A0D12] font-semibold'
                      : 'bg-[#18202D] text-slate-300 hover:text-white'
                  }`}
                >
                  {activeTool === 'ruler' ? 'Ruler Active' : 'Open Ruler'}
                </button>
              </div>

              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-400 shrink-0">Reference</span>
                <InlineNumberField
                  ariaLabel="Inspector reference distance"
                  value={calibration?.realDistance ?? 10}
                  min={0.1}
                  max={10000}
                  step={0.5}
                  onChange={(val) => onUpdateCalibrationReal(val, calibration?.unit ?? 'cm')}
                  widthClass="w-16"
                />
                <select
                  aria-label="Reference measurement unit"
                  value={calibration?.unit ?? 'cm'}
                  onChange={(e) =>
                    onUpdateCalibrationReal(
                      calibration?.realDistance ?? 10,
                      e.target.value as RulerUnit
                    )
                  }
                  className="px-2 py-1 text-xs font-mono bg-[#0B0F17] border border-[#253042] rounded text-slate-100"
                >
                  <option value="mm">mm</option>
                  <option value="cm">cm</option>
                  <option value="m">m</option>
                  <option value="in">in</option>
                </select>
                {measurements.length > 0 && (
                  <button
                    type="button"
                    onClick={onClearMeasurements}
                    className="ml-auto text-[11px] text-rose-400 hover:text-rose-300 cursor-pointer"
                  >
                    Clear All
                  </button>
                )}
              </div>

              {measurements.length > 0 && (
                <div className="space-y-1.5">
                  {measurements.map((m, idx) => {
                    const dist = calculateRealWorldDistance(m.p1, m.p2, calibration);
                    return (
                      <div
                        key={m.id}
                        className="flex items-center justify-between gap-2 text-xs font-mono px-2.5 py-1.5 rounded bg-[#0D121B] border border-[#1E2634] tabular-nums"
                      >
                        <span className={m.isCalibration ? 'text-amber-400' : 'text-slate-300'}>
                          {m.isCalibration ? 'Ref Scale' : `Measure #${idx}`}
                        </span>
                        <span className="text-slate-100 ml-auto">
                          {dist.realDistance != null
                            ? `${dist.realDistance} ${dist.unit}`
                            : `${dist.pixelDistance} px`}{' '}
                          <span className="text-slate-500">({dist.angleDeg}°)</span>
                        </span>
                        <button
                          type="button"
                          aria-label={`Delete measurement ${idx + 1}`}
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
            </section>
          </div>
        )}
      </div>
    </aside>
  );
};
