import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Download,
  FolderOpen,
  HardDrive,
  RotateCcw,
  Save,
  Upload,
} from 'lucide-react';
import { AppView } from '../types/forensics';

interface TopBarProps {
  activeView: AppView;
  onChangeView: (view: AppView) => void;
  onUploadFiles: (files: FileList) => void;
  onDropAssetToWorkspace: (assetId: string) => void;
  sourceCount: number;
  layerCount: number;
  caseName: string;
  onChangeCaseName: (name: string) => void;
  lastSavedAt: string | null;
  saveBackend: 'localStorage' | 'indexedDB' | 'none';
  onSaveNow: () => void;
  onExportCase: () => void;
  onImportCaseFile: (file: File) => void;
  onResetCase: () => void;
}

function formatSavedTime(iso: string | null): string {
  if (!iso) return 'Not saved yet';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return 'Saved';
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  } catch {
    return 'Saved';
  }
}

export const TopBar: React.FC<TopBarProps> = ({
  activeView,
  onChangeView,
  onUploadFiles,
  onDropAssetToWorkspace,
  sourceCount,
  layerCount,
  caseName,
  onChangeCaseName,
  lastSavedAt,
  saveBackend,
  onSaveNow,
  onExportCase,
  onImportCaseFile,
  onResetCase,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const caseImportRef = useRef<HTMLInputElement>(null);
  const caseMenuRef = useRef<HTMLDivElement>(null);

  const [isWorkspaceDropOver, setIsWorkspaceDropOver] = useState(false);
  const [caseMenuOpen, setCaseMenuOpen] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);

  useEffect(() => {
    if (!caseMenuOpen) {
      setConfirmReset(false);
      return;
    }
    const handleOutside = (e: PointerEvent) => {
      if (caseMenuRef.current && !caseMenuRef.current.contains(e.target as Node)) {
        setCaseMenuOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCaseMenuOpen(false);
    };
    window.addEventListener('pointerdown', handleOutside, true);
    window.addEventListener('keydown', handleEsc);
    return () => {
      window.removeEventListener('pointerdown', handleOutside, true);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [caseMenuOpen]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      onUploadFiles(e.target.files);
      e.target.value = '';
    }
  };

  const handleImportChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onImportCaseFile(file);
      e.target.value = '';
      setCaseMenuOpen(false);
    }
  };

  return (
    <header className="h-14 shrink-0 border-b border-[#232C3B] bg-[#0D1117] px-3 sm:px-5 flex items-center justify-between gap-3 sm:gap-8">
      {/* Zone 1: Single-element wordmark */}
      <button
        type="button"
        onClick={() => onChangeView('source')}
        className="text-base sm:text-lg font-bold tracking-tight text-[#F8FAFC] hover:text-amber-400 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 rounded-sm cursor-pointer"
      >
        ImageAnalyzer
      </button>

      {/* Zone 2: Concise single-line text nav links */}
      <nav aria-label="Primary navigation" className="flex items-center gap-3 sm:gap-6 h-full overflow-x-auto">
        <button
          type="button"
          onClick={() => onChangeView('source')}
          aria-current={activeView === 'source' ? 'page' : undefined}
          className={`relative h-full flex items-center text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:text-amber-400 ${
            activeView === 'source'
              ? 'text-[#F8FAFC]'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <span className="sm:hidden">Source</span>
          <span className="hidden sm:inline">Source Library</span>
          <span className="ml-1.5 font-mono text-xs text-slate-500 tabular-nums">
            {sourceCount}
          </span>
          {activeView === 'source' && (
            <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-amber-500" />
          )}
        </button>

        <button
          type="button"
          onClick={() => onChangeView('workspace')}
          onDragOver={(e) => {
            e.preventDefault();
            setIsWorkspaceDropOver(true);
          }}
          onDragLeave={() => setIsWorkspaceDropOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsWorkspaceDropOver(false);
            const assetId = e.dataTransfer.getData('application/x-imageanalyzer-asset');
            if (assetId) {
              onDropAssetToWorkspace(assetId);
            }
          }}
          aria-current={activeView === 'workspace' ? 'page' : undefined}
          className={`relative h-full flex items-center text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 px-1 rounded cursor-pointer focus-visible:outline-none focus-visible:text-amber-400 ${
            isWorkspaceDropOver
              ? 'text-amber-300 bg-amber-500/15'
              : activeView === 'workspace'
                ? 'text-[#F8FAFC]'
                : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <span className="sm:hidden">Board</span>
          <span className="hidden sm:inline">Detective Workspace</span>
          <span className="ml-1.5 font-mono text-xs text-slate-500 tabular-nums">
            {layerCount}
          </span>
          {activeView === 'workspace' && (
            <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-amber-500" />
          )}
        </button>

        <button
          type="button"
          onClick={() => onChangeView('compare')}
          aria-current={activeView === 'compare' ? 'page' : undefined}
          className={`relative h-full flex items-center text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:text-amber-400 ${
            activeView === 'compare'
              ? 'text-[#F8FAFC]'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <span className="sm:hidden">Compare</span>
          <span className="hidden sm:inline">Compare View</span>
          {activeView === 'compare' && (
            <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-amber-500" />
          )}
        </button>
      </nav>

      {/* Zone 3: Compact Case Storage Menu + Single Primary Upload CTA */}
      <div className="flex items-center gap-2 shrink-0">
        <input
          ref={caseImportRef}
          type="file"
          accept="application/json,.json"
          onChange={handleImportChange}
          className="hidden"
          aria-label="Import saved case JSON file"
        />

        <div ref={caseMenuRef} className="relative">
          <button
            type="button"
            data-testid="case-menu-btn"
            aria-haspopup="menu"
            aria-expanded={caseMenuOpen}
            onClick={() => setCaseMenuOpen((o) => !o)}
            title="Auto-save, export, import, or reset case"
            className="inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-medium text-slate-200 bg-[#151C28] hover:bg-[#1E2738] border border-[#253042] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <HardDrive className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
            <span className="hidden md:inline">Case</span>
            <ChevronDown className="w-3 h-3 text-slate-400" aria-hidden="true" />
          </button>

          {caseMenuOpen && (
            <div
              role="menu"
              data-testid="case-menu-dropdown"
              className="absolute right-0 mt-2 w-64 bg-[#0D121C] border border-[#2A364B] rounded-lg shadow-2xl p-2 z-50 animate-toolbox-enter"
            >
              <div className="px-1.5 pb-2 border-b border-[#1E2738]">
                <label
                  htmlFor="case-name-input"
                  className="block text-[10px] font-mono uppercase tracking-wider text-slate-400 mb-1"
                >
                  Case Title
                </label>
                <input
                  id="case-name-input"
                  type="text"
                  value={caseName}
                  onChange={(e) => onChangeCaseName(e.target.value)}
                  placeholder="Untitled Investigation"
                  className="w-full px-2 py-1 text-xs bg-[#141B27] border border-[#253042] focus:border-amber-500 rounded text-slate-100 focus:outline-none"
                />
                <div className="mt-1.5 flex items-center justify-between text-[10px] font-mono text-slate-400">
                  {lastSavedAt ? (
                    <span className="inline-flex items-center gap-1 text-emerald-400">
                      <Check className="w-3 h-3" aria-hidden="true" />
                      Auto-saved
                    </span>
                  ) : (
                    <span className="text-slate-400">Auto-save ready</span>
                  )}
                  <span title={`Storage: ${saveBackend}`}>{formatSavedTime(lastSavedAt)}</span>
                </div>
              </div>

              <div className="pt-1.5 space-y-0.5">
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onSaveNow();
                    setCaseMenuOpen(false);
                  }}
                  className="w-full flex items-center gap-2 px-2 py-1.5 text-xs text-slate-200 hover:bg-[#1B2435] hover:text-white rounded transition-colors cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
                  Save Snapshot Now
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onExportCase();
                    setCaseMenuOpen(false);
                  }}
                  className="w-full flex items-center gap-2 px-2 py-1.5 text-xs text-slate-200 hover:bg-[#1B2435] hover:text-white rounded transition-colors cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                  Export Case (.json)
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => caseImportRef.current?.click()}
                  className="w-full flex items-center gap-2 px-2 py-1.5 text-xs text-slate-200 hover:bg-[#1B2435] hover:text-white rounded transition-colors cursor-pointer"
                >
                  <FolderOpen className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                  Import Case (.json)
                </button>

                <div className="my-1 border-t border-[#1E2738]" />

                {!confirmReset ? (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => setConfirmReset(true)}
                    className="w-full flex items-center gap-2 px-2 py-1.5 text-xs text-rose-400 hover:bg-rose-500/15 hover:text-rose-300 rounded transition-colors cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                    Reset / New Case
                  </button>
                ) : (
                  <button
                    type="button"
                    role="menuitem"
                    data-testid="confirm-reset-case-btn"
                    onClick={() => {
                      onResetCase();
                      setConfirmReset(false);
                      setCaseMenuOpen(false);
                    }}
                    className="w-full flex items-center justify-center gap-1.5 px-2 py-1.5 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-500 rounded transition-colors cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                    Confirm Clear Saved Case
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          multiple
          onChange={handleFileChange}
          className="hidden"
          aria-label="Upload one or multiple evidence images"
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="inline-flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2 text-xs font-semibold text-[#0A0D12] bg-amber-500 hover:bg-amber-400 active:bg-amber-600 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0D1117]"
        >
          <Upload className="w-3.5 h-3.5" aria-hidden="true" />
          <span className="sm:hidden">Upload</span>
          <span className="hidden sm:inline">Upload Evidence</span>
        </button>
      </div>
    </header>
  );
};
