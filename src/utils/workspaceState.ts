import {
  ForensicFilterSettings,
  SourceAsset,
  VisualAdjustments,
  WorkspaceLayer,
} from '../types/forensics';

export const DEFAULT_ADJUSTMENTS: VisualAdjustments = {
  hue: 0,
  brightness: 100,
  contrast: 100,
  saturation: 100,
  exposure: 0,
  grayscale: 0,
  sepia: 0,
};

export const DEFAULT_FORENSIC_SETTINGS: ForensicFilterSettings = {
  mode: 'none',
  elaQuality: 85,
  elaGain: 22,
  channelMono: true,
  bitPlaneChannel: 'rgb',
  bitPlaneIndex: 0,
  colorMatchTarget: null,
  colorMatchTolerance: 34,
};

export const ADJUSTMENT_PRESETS: Record<string, { label: string; values: VisualAdjustments }> = {
  default: {
    label: 'Reset',
    values: { ...DEFAULT_ADJUSTMENTS },
  },
  nightBoost: {
    label: 'Night Shadow Boost',
    values: {
      hue: 0,
      brightness: 155,
      contrast: 145,
      saturation: 85,
      exposure: 28,
      grayscale: 0,
      sepia: 0,
    },
  },
  faintInk: {
    label: 'Faint Ink Pull',
    values: {
      hue: 0,
      brightness: 108,
      contrast: 215,
      saturation: 180,
      exposure: -10,
      grayscale: 0,
      sepia: 0,
    },
  },
  deGlare: {
    label: 'De-Glare Matte',
    values: {
      hue: 0,
      brightness: 88,
      contrast: 135,
      saturation: 115,
      exposure: -18,
      grayscale: 0,
      sepia: 0,
    },
  },
};

export function buildCssFilterString(adj: VisualAdjustments): string {
  const effectiveBrightness = Math.max(10, adj.brightness + adj.exposure * 0.65);
  const parts = [
    `hue-rotate(${adj.hue}deg)`,
    `brightness(${effectiveBrightness.toFixed(0)}%)`,
    `contrast(${adj.contrast}%)`,
    `saturate(${adj.saturation}%)`,
  ];
  if (adj.grayscale > 0) parts.push(`grayscale(${adj.grayscale}%)`);
  if (adj.sepia > 0) parts.push(`sepia(${adj.sepia}%)`);
  return parts.join(' ');
}

export function createLayerFromAsset(
  asset: SourceAsset,
  existingCount: number,
  dropPos?: { x: number; y: number }
): WorkspaceLayer {
  const maxInitialSide = 440;
  const scale = Math.min(1, maxInitialSide / Math.max(asset.width || 600, asset.height || 400));
  const width = Math.max(140, Math.round((asset.width || 600) * scale));
  const height = Math.max(120, Math.round((asset.height || 400) * scale));

  const x = dropPos ? Math.round(dropPos.x - width / 2) : 90 + (existingCount % 5) * 42;
  const y = dropPos ? Math.round(dropPos.y - height / 2) : 70 + (existingCount % 5) * 34;

  return {
    id: `layer-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    assetId: asset.id,
    name: asset.name,
    src: asset.src,
    originalSrc: asset.originalSrc,
    originalWidth: asset.originalWidth,
    originalHeight: asset.originalHeight,
    naturalWidth: asset.width,
    naturalHeight: asset.height,
    cropMeta: asset.cropMeta ? structuredClone(asset.cropMeta) : undefined,
    exif: asset.exif,
    x,
    y,
    width,
    height,
    rotation: 0,
    opacity: 100,
    visible: true,
    locked: false,
    blendMode: 'normal',
    adjustments: { ...DEFAULT_ADJUSTMENTS },
    forensic: { ...DEFAULT_FORENSIC_SETTINGS },
  };
}

/**
 * Reorders layers array (index 0 = bottom, last index = top on canvas).
 */
export function reorderLayers(
  layers: WorkspaceLayer[],
  fromIndex: number,
  toIndex: number
): WorkspaceLayer[] {
  if (
    fromIndex < 0 ||
    fromIndex >= layers.length ||
    toIndex < 0 ||
    toIndex >= layers.length ||
    fromIndex === toIndex
  ) {
    return layers;
  }
  const next = [...layers];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

/**
 * Restores a cropped workspace layer back to its full uncropped original image,
 * preserving center position and sensible aspect ratio.
 */
export function uncropLayerToOriginal(layer: WorkspaceLayer): WorkspaceLayer {
  if (!layer.cropMeta && layer.src === layer.originalSrc) {
    return layer;
  }
  const cx = layer.x + layer.width / 2;
  const cy = layer.y + layer.height / 2;
  const maxSide = Math.max(layer.width, layer.height, 400);
  const ratio =
    layer.originalWidth > 0 && layer.originalHeight > 0
      ? layer.originalWidth / layer.originalHeight
      : 4 / 3;

  let nextW = maxSide;
  let nextH = Math.round(maxSide / ratio);
  if (nextH > maxSide) {
    nextH = maxSide;
    nextW = Math.round(maxSide * ratio);
  }

  return {
    ...layer,
    src: layer.originalSrc,
    naturalWidth: layer.originalWidth,
    naturalHeight: layer.originalHeight,
    cropMeta: undefined,
    width: nextW,
    height: nextH,
    x: Math.round(cx - nextW / 2),
    y: Math.round(cy - nextH / 2),
    name: layer.name.replace(/\s*\((Square|Document|Free-form|FF-Doc)\s*Crop\)$/i, ''),
  };
}

export function formatFileSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return 'Unknown';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Merges newly uploaded user assets while removing all built-in sample exhibits
 * (and any assets derived from built-in samples) so only user-supplied images remain.
 */
export function mergeUploadedAssetsWithoutSamples(
  existingAssets: SourceAsset[],
  newlyUploaded: SourceAsset[]
): { assets: SourceAsset[]; removedSampleIds: Set<string> } {
  const sampleIds = new Set<string>();
  // Identify direct samples and any descendants derived from samples
  let changed = true;
  while (changed) {
    changed = false;
    for (const a of existingAssets) {
      if (sampleIds.has(a.id)) continue;
      if (a.origin === 'sample' || (a.parentAssetId && sampleIds.has(a.parentAssetId))) {
        sampleIds.add(a.id);
        changed = true;
      }
    }
  }

  const keptUserAssets = existingAssets.filter((a) => !sampleIds.has(a.id));
  return {
    assets: [...newlyUploaded, ...keptUserAssets],
    removedSampleIds: sampleIds,
  };
}

/**
 * Toggles a red string connection between two pins (adds if absent, unstrings if already linked).
 */
export function toggleEvidencePinLink<T extends { id: string; fromPinId: string; toPinId: string }>(
  links: T[],
  pinAId: string,
  pinBId: string,
  createLink: (fromPinId: string, toPinId: string) => T
): { links: T[]; action: 'linked' | 'unstrung' } {
  if (pinAId === pinBId) return { links, action: 'unstrung' };
  const existingIdx = links.findIndex(
    (l) =>
      (l.fromPinId === pinAId && l.toPinId === pinBId) ||
      (l.fromPinId === pinBId && l.toPinId === pinAId)
  );
  if (existingIdx >= 0) {
    return {
      links: links.filter((_, i) => i !== existingIdx),
      action: 'unstrung',
    };
  }
  return {
    links: [...links, createLink(pinAId, pinBId)],
    action: 'linked',
  };
}

