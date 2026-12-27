import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Copy,
  Crop,
  ImagePlus,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { SourceAsset } from '../types/forensics';
import { formatFileSize } from '../utils/workspaceState';

interface SourceLibraryProps {
  assets: SourceAsset[];
  onUploadFiles: (files: FileList) => void;
  onOpenAssetStudio: (asset: SourceAsset) => void;
  onDuplicateAsset: (asset: SourceAsset) => void;
  onLoadToWorkspace: (asset: SourceAsset) => void;
  onDeleteAsset: (assetId: string) => void;
}

type OriginFilter = 'all' | 'original' | 'cropped' | 'filtered' | 'duplicate';

export const SourceLibrary: React.FC<SourceLibraryProps> = ({
  assets,
  onUploadFiles,
  onOpenAssetStudio,
  onDuplicateAsset,
  onLoadToWorkspace,
  onDeleteAsset,
}) => {
  const [filter, setFilter] = useState<OriginFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [isDragOver, setIsDragOver] = useState(false);
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});
  const dropFileInputRef = useRef<HTMLInputElement>(null);

  const filteredAssets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return assets.filter((a) => {
      if (filter === 'original' && a.origin !== 'sample' && a.origin !== 'uploaded') return false;
      if (filter === 'cropped' && a.origin !== 'cropped') return false;
      if (filter === 'filtered' && a.origin !== 'filtered') return false;
      if (filter === 'duplicate' && a.origin !== 'duplicate') return false;
      if (q) {
        const hay = `${a.name} ${a.caseTag ?? ''} ${a.notes ?? ''} ${a.exif.model ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [assets, filter, searchQuery]);

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      onUploadFiles(e.dataTransfer.files);
    }
  };

  const originLabel = (origin: SourceAsset['origin'], mode?: string) => {
    if (origin === 'cropped') {
      const modeMap: Record<string, string> = {
        square: 'Square Crop',
        document: 'Document Crop',
        freeform: 'Free-form Crop',
        'freeform-document': 'Free-form Doc Crop',
      };
      return mode ? modeMap[mode] ?? 'Cropped' : 'Cropped';
    }
    if (origin === 'filtered') return 'Pre-Filtered';
    if (origin === 'duplicate') return 'Duplicate';
    if (origin === 'uploaded') return 'Uploaded';
    return 'Case Sample';
  };

  return (
    <main className="flex-1 overflow-y-auto bg-[#0A0D12]">
      <div className="max-w-[1360px] mx-auto px-6 py-7 space-y-6">
        {/* Top Intro & Compact Multi-File Drop Bar */}
        <section className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 pb-6 border-b border-[#1E2634]">
          <div className="space-y-1.5 max-w-2xl">
            <h1 className="text-2xl font-bold tracking-tight text-[#F8FAFC] [text-wrap:balance]">
              Evidence Source Library
            </h1>
            <p className="text-sm text-slate-400 leading-relaxed">
              Upload one or multiple images to begin an investigation. Double-click any image to duplicate or crop it using Square, Document 4-corner, Free-form, or Free-form Document tools, or drag it onto the Detective Workspace.
            </p>
          </div>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragOver(true);
            }}
            onDragLeave={() => setIsDragOver(false)}
            onDrop={handleDrop}
            className={`flex items-center justify-between gap-4 px-4 py-3 rounded-lg border border-dashed transition-colors shrink-0 ${
              isDragOver
                ? 'border-amber-400 bg-amber-500/10'
                : 'border-[#2B3648] bg-[#11161F] hover:border-slate-500'
            }`}
          >
            <input
              ref={dropFileInputRef}
              type="file"
              accept="image/*"
              multiple
              onChange={(e) => {
                if (e.target.files && e.target.files.length > 0) {
                  onUploadFiles(e.target.files);
                  e.target.value = '';
                }
              }}
              className="hidden"
            />
            <div className="flex items-center gap-3">
              <ImagePlus className="w-5 h-5 text-amber-400 shrink-0" aria-hidden="true" />
              <div className="text-xs">
                <p className="font-medium text-slate-200">Drop evidence files here</p>
                <p className="text-slate-400">JPEG, PNG, WebP · EXIF parsed automatically</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => dropFileInputRef.current?.click()}
              className="px-3 py-1.5 text-xs font-medium text-slate-100 bg-[#1B2331] hover:bg-[#253042] border border-[#2E3B50] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Browse Files
            </button>
          </div>
        </section>

        {/* Filter Bar & Search */}
        <section className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div
            role="tablist"
            aria-label="Filter evidence assets"
            className="inline-flex items-center gap-1 p-1 bg-[#11161F] border border-[#1E2634] rounded-lg self-start"
          >
            {(
              [
                { id: 'all', label: 'All Exhibits' },
                { id: 'original', label: 'Originals' },
                { id: 'cropped', label: 'Cropped' },
                { id: 'filtered', label: 'Pre-Filtered' },
                { id: 'duplicate', label: 'Duplicates' },
              ] as { id: OriginFilter; label: string }[]
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={filter === tab.id}
                onClick={() => setFilter(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  filter === tab.id
                    ? 'bg-[#1E2736] text-[#F8FAFC]'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-4">
            <span className="text-xs font-mono text-slate-400 tabular-nums">
              {filteredAssets.length} of {assets.length} assets
            </span>
            <div className="relative w-64">
              <Search
                className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search exhibits or cameras..."
                aria-label="Search exhibits"
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-[#11161F] border border-[#1E2634] rounded-md text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
              />
            </div>
          </div>
        </section>

        {/* Evidence Grid */}
        {filteredAssets.length === 0 ? (
          <div className="border border-dashed border-[#232C3B] rounded-lg bg-[#11161F]/60 py-16 px-6 text-center space-y-3">
            <Upload className="w-8 h-8 text-slate-500 mx-auto" aria-hidden="true" />
            <h2 className="text-base font-semibold text-slate-200">No matching evidence assets</h2>
            <p className="text-sm text-slate-400 max-w-md mx-auto">
              Upload one or multiple images from your computer, or clear your active filter to view existing exhibits.
            </p>
            <div className="pt-2 flex items-center justify-center gap-3">
              {filter !== 'all' || searchQuery ? (
                <button
                  type="button"
                  onClick={() => {
                    setFilter('all');
                    setSearchQuery('');
                  }}
                  className="px-4 py-2 text-xs font-medium text-slate-200 bg-[#1B2331] hover:bg-[#253042] rounded-md cursor-pointer"
                >
                  Clear Filters
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => dropFileInputRef.current?.click()}
                className="px-4 py-2 text-xs font-semibold text-[#0A0D12] bg-amber-500 hover:bg-amber-400 rounded-md cursor-pointer"
              >
                Upload Images
              </button>
            </div>
          </div>
        ) : (
          <div
            data-testid="source-asset-grid"
            className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6"
          >
            {filteredAssets.map((asset) => {
              const isBroken = brokenImages[asset.id];
              return (
                <article
                  key={asset.id}
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.setData('application/x-imageanalyzer-asset', asset.id);
                    e.dataTransfer.effectAllowed = 'copy';
                  }}
                  className="group bg-[#11161F] border border-[#1E2634] hover:border-[#3A4A63] rounded-lg overflow-hidden flex flex-col transition-all duration-200 hover:-translate-y-0.5 hover:shadow-xl hover:shadow-black/40"
                >
                  {/* Image Surface — Double-click opens Crop/Duplicate Studio */}
                  <button
                    type="button"
                    onDoubleClick={() => onOpenAssetStudio(asset)}
                    title="Double-click to crop or duplicate this image"
                    aria-label={`Inspect or double-click to crop ${asset.name}`}
                    className="relative aspect-[4/3] w-full overflow-hidden checkerboard-bg text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-amber-500"
                  >
                    {!isBroken ? (
                      <img
                        src={asset.src}
                        alt={asset.name}
                        referrerPolicy="no-referrer"
                        onError={() => setBrokenImages((prev) => ({ ...prev, [asset.id]: true }))}
                        className={`w-full h-full transition-transform duration-200 group-hover:scale-[1.02] ${
                          asset.origin === 'cropped' ? 'object-contain p-2' : 'object-cover'
                        }`}
                      />
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center bg-[#151C28] text-slate-400 p-4 text-center">
                        <ImagePlus className="w-7 h-7 mb-2 text-slate-500" aria-hidden="true" />
                        <span className="text-xs font-medium">{asset.name}</span>
                      </div>
                    )}

                    {/* Subtle bottom hover hint scrim */}
                    <div className="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-black/80 via-black/35 to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex items-end justify-between px-3.5 pb-2.5">
                      <span className="text-xs font-medium text-amber-300">
                        Double-click to crop or duplicate
                      </span>
                      <span className="text-[11px] font-mono text-slate-300">
                        Drag to Workspace
                      </span>
                    </div>
                  </button>

                  {/* Card Details & Clean Unboxed Metadata */}
                  <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                    <div className="space-y-1.5">
                      <div className="flex items-baseline justify-between gap-3">
                        <h2 className="text-sm font-semibold text-[#F8FAFC] truncate">
                          {asset.name}
                        </h2>
                        {asset.caseTag && (
                          <span className="text-xs font-mono text-amber-400/90 whitespace-nowrap shrink-0">
                            {asset.caseTag}
                          </span>
                        )}
                      </div>

                      {/* Zero-pill quiet single-line metadata */}
                      <div className="flex items-center gap-x-1.5 text-[11px] font-mono text-slate-400 tabular-nums whitespace-nowrap overflow-hidden">
                        {asset.origin !== 'sample' && (
                          <>
                            <span className="text-amber-300/90 truncate">
                              {originLabel(asset.origin, asset.cropMeta?.mode)}
                            </span>
                            <span aria-hidden="true">·</span>
                          </>
                        )}
                        <span className="shrink-0">
                          {asset.width} × {asset.height}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="shrink-0">{asset.fileFormat}</span>
                        {asset.fileSizeBytes ? (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="shrink-0">{formatFileSize(asset.fileSizeBytes)}</span>
                          </>
                        ) : null}
                        {asset.exif.hasExif && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-slate-300 shrink-0">
                              {asset.exif.gps ? 'EXIF + GPS' : 'EXIF'}
                            </span>
                          </>
                        )}
                      </div>

                      {asset.notes && (
                        <p className="text-xs text-slate-400 line-clamp-2 pt-0.5 leading-relaxed">
                          {asset.notes}
                        </p>
                      )}
                    </div>

                    {/* Action Row */}
                    <div className="pt-3 border-t border-[#1E2634] flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onOpenAssetStudio(asset)}
                          aria-label={`Crop ${asset.name}`}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-200 bg-[#18202D] hover:bg-[#232E40] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <Crop className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
                          Crop
                        </button>
                        <button
                          type="button"
                          onClick={() => onDuplicateAsset(asset)}
                          aria-label={`Duplicate ${asset.name}`}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:text-slate-100 bg-[#18202D] hover:bg-[#232E40] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                          Duplicate
                        </button>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onLoadToWorkspace(asset)}
                          aria-label={`Load ${asset.name} to Workspace`}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-amber-400 hover:text-[#0A0D12] hover:bg-amber-500 border border-amber-500/35 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          Workspace
                          <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteAsset(asset.id)}
                          aria-label={`Delete ${asset.name}`}
                          className="p-1.5 text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 rounded-md transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </main>
  );
};
