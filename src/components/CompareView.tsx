import React, { useEffect, useState } from 'react';
import { Columns2, Flame, Pause, Play, Zap } from 'lucide-react';
import { ForensicFilterMode, SourceAsset } from '../types/forensics';
import {
  renderDifferenceHeatmapUrl,
  renderForensicFilteredImage,
} from '../utils/canvasProcessor';
import { DEFAULT_FORENSIC_SETTINGS } from '../utils/workspaceState';
import { InlineNumberField } from './NumericInput';

interface CompareViewProps {
  assets: SourceAsset[];
}

type CompareMode = 'split' | 'blink' | 'diff';
type RightSourceOption = 'asset' | 'ela' | 'invert' | 'channel-r' | 'sobel-edges' | 'bit-plane';

export const CompareView: React.FC<CompareViewProps> = ({ assets }) => {
  const [compareMode, setCompareMode] = useState<CompareMode>('split');
  const [assetAId, setAssetAId] = useState<string>(assets[0]?.id ?? '');
  const [rightMode, setRightMode] = useState<RightSourceOption>('ela');
  const [assetBId, setAssetBId] = useState<string>(assets[1]?.id ?? assets[0]?.id ?? '');

  // Split slider 0..100
  const [splitPos, setSplitPos] = useState(50);

  // Blink comparator state
  const [blinkPlaying, setBlinkPlaying] = useState(true);
  const [blinkHz, setBlinkHz] = useState(2.5);
  const [showingB, setShowingB] = useState(false);

  // Derived forensic / diff URLs
  const [resolvedBSrc, setResolvedBSrc] = useState<string>('');
  const [isComputingB, setIsComputingB] = useState(false);
  const [diffResult, setDiffResult] = useState<{ dataUrl: string; diffPercent: number } | null>(
    null
  );
  const [diffGain, setDiffGain] = useState(7);

  // Keep selected asset IDs valid whenever assets list changes (e.g. samples cleared on upload)
  useEffect(() => {
    if (assets.length === 0) return;
    if (!assets.some((a) => a.id === assetAId)) {
      setAssetAId(assets[0].id);
    }
    if (!assets.some((a) => a.id === assetBId)) {
      setAssetBId((assets[1] ?? assets[0]).id);
    }
  }, [assets, assetAId, assetBId]);

  const assetA = assets.find((a) => a.id === assetAId) ?? assets[0] ?? null;
  const assetB =
    assets.find((a) => a.id === assetBId) ??
    assets.find((a) => a.id !== assetA?.id) ??
    assets[0] ??
    null;

  // When user switches View B to "Another Exhibit Image...", automatically choose a distinct image if possible
  const handleRightModeChange = (next: RightSourceOption) => {
    setRightMode(next);
    if (next === 'asset' && assetA && assetB && assetA.id === assetB.id && assets.length >= 2) {
      const alt = assets.find((a) => a.id !== assetA.id);
      if (alt) setAssetBId(alt.id);
    }
  };

  useEffect(() => {
    if (!assetA) return;
    let cancelled = false;

    if (rightMode === 'asset') {
      setResolvedBSrc(assetB?.src ?? assetA.src);
      setIsComputingB(false);
      return;
    }

    const modeMap: Record<Exclude<RightSourceOption, 'asset'>, ForensicFilterMode> = {
      ela: 'ela',
      invert: 'invert',
      'channel-r': 'channel-r',
      'sobel-edges': 'sobel-edges',
      'bit-plane': 'bit-plane',
    };

    setIsComputingB(true);
    void renderForensicFilteredImage(assetA.src, {
      ...DEFAULT_FORENSIC_SETTINGS,
      mode: modeMap[rightMode],
      bitPlaneIndex: 0,
    })
      .then((url) => {
        if (!cancelled) setResolvedBSrc(url);
      })
      .finally(() => {
        if (!cancelled) setIsComputingB(false);
      });

    return () => {
      cancelled = true;
    };
  }, [assetA, assetB, rightMode]);

  // Blink interval timer: flips cleanly between permanently mounted Frame A and Frame B
  useEffect(() => {
    if (compareMode !== 'blink' || !blinkPlaying) return;
    const clampedHz = Math.max(0.5, Math.min(10, blinkHz));
    const intervalMs = Math.max(50, Math.round(1000 / (clampedHz * 2)));
    const id = window.setInterval(() => {
      setShowingB((prev) => !prev);
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [compareMode, blinkPlaying, blinkHz]);

  // Pixel difference heatmap calculation
  useEffect(() => {
    if (compareMode !== 'diff' || !assetA || !resolvedBSrc) return;
    let cancelled = false;
    void renderDifferenceHeatmapUrl(assetA.src, resolvedBSrc, diffGain).then((res) => {
      if (!cancelled) setDiffResult(res);
    });
    return () => {
      cancelled = true;
    };
  }, [compareMode, assetA, resolvedBSrc, diffGain]);

  if (!assetA) {
    return (
      <main className="flex-1 flex items-center justify-center bg-[#0A0D12] text-slate-400 text-sm">
        Upload at least one image in Source Library to use the A/B Forensic Comparator.
      </main>
    );
  }

  const labelB =
    rightMode === 'asset'
      ? assetB?.name ?? 'Asset B'
      : {
          ela: 'ELA (Error Level Analysis)',
          invert: 'Invert Negative',
          'channel-r': 'Red Channel Split',
          'sobel-edges': 'Sobel Edge Pass',
          'bit-plane': 'LSB Bit-Plane 0',
        }[rightMode];

  const activeFrameB = showingB && Boolean(resolvedBSrc);

  return (
    <main className="flex-1 min-h-0 flex flex-col bg-[#080B10] overflow-hidden">
      {/* Control Ribbon */}
      <div className="px-6 py-3.5 border-b border-[#1E2634] bg-[#11161F] flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex items-center gap-1 p-1 bg-[#0B0F17] border border-[#232D3F] rounded-lg">
            {(
              [
                { id: 'split', label: 'Split Curtain', icon: Columns2 },
                { id: 'blink', label: 'Blink Comparator', icon: Zap },
                { id: 'diff', label: 'Difference Heatmap', icon: Flame },
              ] as {
                id: CompareMode;
                label: string;
                icon: React.ComponentType<{ className?: string }>;
              }[]
            ).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setCompareMode(id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  compareMode === id
                    ? 'bg-amber-500 text-[#0A0D12] font-semibold'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Source Selectors */}
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <div className="flex items-center gap-2">
            <label htmlFor="compare-a" className="text-slate-400 font-medium">
              View A
            </label>
            <select
              id="compare-a"
              value={assetA.id}
              onChange={(e) => setAssetAId(e.target.value)}
              className="px-2.5 py-1.5 bg-[#0B0F17] border border-[#253042] rounded-md text-slate-100 max-w-[200px]"
            >
              {assets.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="compare-b-mode" className="text-slate-400 font-medium">
              View B
            </label>
            <select
              id="compare-b-mode"
              value={rightMode}
              onChange={(e) => handleRightModeChange(e.target.value as RightSourceOption)}
              className="px-2.5 py-1.5 bg-[#0B0F17] border border-[#253042] rounded-md text-slate-100"
            >
              <option value="ela">Forensic Pass: ELA</option>
              <option value="channel-r">Forensic Pass: Red Channel</option>
              <option value="invert">Forensic Pass: Invert</option>
              <option value="sobel-edges">Forensic Pass: Sobel Edges</option>
              <option value="bit-plane">Forensic Pass: LSB Bit-Plane 0</option>
              <option value="asset">Another Exhibit Image...</option>
            </select>

            {rightMode === 'asset' && (
              <select
                aria-label="Second exhibit image"
                value={assetB?.id ?? ''}
                onChange={(e) => setAssetBId(e.target.value)}
                className="px-2.5 py-1.5 bg-[#0B0F17] border border-[#253042] rounded-md text-slate-100 max-w-[200px]"
              >
                {assets.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>
      </div>

      {/* Main Comparison Stage */}
      <div className="flex-1 min-h-0 p-6 forensic-grid-bg flex flex-col items-center justify-center gap-4 overflow-hidden">
        {/* 1. SPLIT CURTAIN MODE */}
        {compareMode === 'split' && (
          <div className="w-full max-w-4xl flex flex-col items-center gap-4 animate-fade-in">
            <div
              data-testid="compare-split-stage"
              onPointerDown={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                const updatePos = (clientX: number) => {
                  const pct = Math.max(
                    0,
                    Math.min(
                      100,
                      Math.round(((clientX - rect.left) / Math.max(1, rect.width)) * 100)
                    )
                  );
                  setSplitPos(pct);
                };
                updatePos(e.clientX);
                const onMove = (ev: PointerEvent) => updatePos(ev.clientX);
                const onUp = () => {
                  window.removeEventListener('pointermove', onMove);
                  window.removeEventListener('pointerup', onUp);
                };
                window.addEventListener('pointermove', onMove);
                window.addEventListener('pointerup', onUp);
              }}
              className="relative w-full aspect-[4/3] max-h-[66vh] rounded-lg overflow-hidden border border-[#253042] bg-[#0B0F17] select-none cursor-ew-resize touch-none"
            >
              {/* Layer B (Right / Base) */}
              {resolvedBSrc && (
                <img
                  src={resolvedBSrc}
                  alt={labelB}
                  draggable={false}
                  referrerPolicy="no-referrer"
                  className="absolute inset-0 w-full h-full object-contain pointer-events-none"
                />
              )}
              {/* Layer A (Left Clipped) */}
              <div
                style={{ clipPath: `inset(0 ${100 - splitPos}% 0 0)` }}
                className="absolute inset-0 pointer-events-none"
              >
                <img
                  src={assetA.src}
                  alt={assetA.name}
                  draggable={false}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-contain"
                />
              </div>

              {/* Vertical Curtain Divider Line + Center Handle */}
              <div
                style={{ left: `${splitPos}%` }}
                className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-amber-400 shadow-[0_0_12px_rgba(245,158,11,0.8)]"
              >
                <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-amber-500 border-2 border-[#0A0D12] shadow-lg flex items-center justify-center text-[#0A0D12] font-mono text-[10px] font-bold">
                  ↔
                </div>
              </div>

              {/* Clean Scrim Labels */}
              <div className="pointer-events-none absolute top-3 left-3 px-2.5 py-1 rounded bg-black/75 text-xs font-mono text-slate-100">
                A · {assetA.name}
              </div>
              <div className="pointer-events-none absolute top-3 right-3 px-2.5 py-1 rounded bg-black/75 text-xs font-mono text-amber-300">
                B · {labelB}
              </div>
            </div>

            <div className="w-full max-w-md flex items-center gap-3">
              <span className="text-xs font-mono text-slate-400">A</span>
              <input
                type="range"
                aria-label="Split curtain position"
                min={0}
                max={100}
                value={splitPos}
                onChange={(e) => setSplitPos(Number(e.target.value))}
                className="flex-1 forensic-slider"
              />
              <InlineNumberField
                ariaLabel="Split curtain percentage"
                value={splitPos}
                min={0}
                max={100}
                suffix="%"
                onChange={setSplitPos}
                widthClass="w-10"
              />
            </div>
          </div>
        )}

        {/* 2. BLINK COMPARATOR MODE (Dual pre-mounted images toggled by opacity for zero-lag flicker) */}
        {compareMode === 'blink' && (
          <div className="w-full max-w-4xl flex flex-col items-center gap-4 animate-fade-in">
            <div
              data-testid="compare-blink-stage"
              data-active-frame={activeFrameB ? 'B' : 'A'}
              className="relative w-full aspect-[4/3] max-h-[64vh] rounded-lg overflow-hidden border border-[#253042] bg-[#0B0F17]"
            >
              {/* Frame A — permanently mounted */}
              <img
                src={assetA.src}
                alt={assetA.name}
                referrerPolicy="no-referrer"
                style={{ opacity: activeFrameB ? 0 : 1 }}
                className="absolute inset-0 w-full h-full object-contain pointer-events-none"
              />
              {/* Frame B — permanently mounted */}
              {resolvedBSrc && (
                <img
                  src={resolvedBSrc}
                  alt={labelB}
                  referrerPolicy="no-referrer"
                  style={{ opacity: activeFrameB ? 1 : 0 }}
                  className="absolute inset-0 w-full h-full object-contain pointer-events-none"
                />
              )}

              <div className="absolute top-3 left-3 px-3 py-1.5 rounded bg-black/80 border border-[#2A3548] text-xs font-mono flex items-center gap-2">
                <span className={activeFrameB ? 'text-slate-500' : 'text-amber-400 font-semibold'}>
                  FRAME A
                </span>
                <span className="text-slate-600">/</span>
                <span className={activeFrameB ? 'text-amber-400 font-semibold' : 'text-slate-500'}>
                  FRAME B
                </span>
                <span className="text-slate-400 ml-1">
                  · {activeFrameB ? labelB : assetA.name}
                </span>
              </div>

              {isComputingB && (
                <div className="absolute bottom-3 right-3 px-2.5 py-1 rounded bg-black/80 text-[11px] font-mono text-slate-300">
                  Rendering Frame B...
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-4 bg-[#11161F] px-4 py-2.5 rounded-lg border border-[#232D3F]">
              <button
                type="button"
                onClick={() => setBlinkPlaying((p) => !p)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0A0D12] bg-amber-500 hover:bg-amber-400 rounded-md cursor-pointer"
              >
                {blinkPlaying ? (
                  <>
                    <Pause className="w-3.5 h-3.5" aria-hidden="true" />
                    Pause Blink
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5" aria-hidden="true" />
                    Start Blink
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  setBlinkPlaying(false);
                  setShowingB((s) => !s);
                }}
                className="px-3 py-1.5 text-xs font-medium text-slate-200 bg-[#1B2433] hover:bg-[#253145] rounded-md cursor-pointer"
              >
                Manual Step (A / B)
              </button>

              <div className="flex items-center gap-2">
                <label htmlFor="blink-hz" className="text-xs text-slate-400">
                  Rate
                </label>
                <input
                  id="blink-hz"
                  type="range"
                  min={0.5}
                  max={8}
                  step={0.5}
                  value={blinkHz}
                  onChange={(e) => setBlinkHz(Number(e.target.value))}
                  className="w-28 forensic-slider"
                />
                <InlineNumberField
                  ariaLabel="Blink rate in Hertz"
                  value={blinkHz}
                  min={0.5}
                  max={10}
                  step={0.5}
                  precision={1}
                  suffix="Hz"
                  onChange={setBlinkHz}
                  widthClass="w-10"
                />
              </div>
            </div>
          </div>
        )}

        {/* 3. DIFFERENCE HEATMAP MODE */}
        {compareMode === 'diff' && (
          <div className="w-full max-w-4xl flex flex-col items-center gap-4 animate-fade-in">
            <div className="relative w-full aspect-[4/3] max-h-[64vh] rounded-lg overflow-hidden border border-[#253042] bg-[#0B0F17] flex items-center justify-center">
              {diffResult ? (
                <img
                  src={diffResult.dataUrl}
                  alt="Amplified pixel difference heatmap"
                  className="w-full h-full object-contain"
                />
              ) : (
                <span className="text-xs text-slate-400">Computing pixel difference heatmap...</span>
              )}
              {diffResult && (
                <div className="absolute top-3 left-3 px-3 py-1 rounded bg-black/80 text-xs font-mono text-amber-300 tabular-nums">
                  Delta Pixels: {diffResult.diffPercent}% · {assetA.name} vs {labelB}
                </div>
              )}
            </div>

            <div className="flex items-center gap-3 bg-[#11161F] px-4 py-2 rounded-lg border border-[#232D3F]">
              <label htmlFor="diff-gain" className="text-xs text-slate-300">
                Difference Sensitivity
              </label>
              <input
                id="diff-gain"
                type="range"
                min={2}
                max={24}
                value={diffGain}
                onChange={(e) => setDiffGain(Number(e.target.value))}
                className="w-36 forensic-slider"
              />
              <InlineNumberField
                ariaLabel="Difference sensitivity gain"
                value={diffGain}
                min={1}
                max={30}
                suffix="×"
                onChange={setDiffGain}
                widthClass="w-10"
              />
            </div>
          </div>
        )}
      </div>
    </main>
  );
};
