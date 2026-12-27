export type AppView = 'source' | 'workspace' | 'compare';

export type CropMode = 'square' | 'document' | 'freeform' | 'freeform-document';

export interface Point2D {
  x: number;
  y: number;
}

export interface NormalizedRect {
  x: number; // 0..1
  y: number; // 0..1
  size: number; // 0..1 relative to min(width, height) or width
  width: number; // 0..1 relative to image width
  height: number; // 0..1 relative to image height
}

export interface CropMeta {
  mode: CropMode;
  squareRect?: { x: number; y: number; size: number }; // normalized 0..1 against image width/height (x,y in 0..1, size in pixels or normalized min dim)
  /** Normalized 0..1 corners [TL, TR, BR, BL] */
  corners?: [Point2D, Point2D, Point2D, Point2D];
  /** Normalized 0..1 polygon points for free-form modes */
  polygon?: Point2D[];
  /** Output dimensions after crop */
  outputWidth: number;
  outputHeight: number;
}

export interface ExifGps {
  latitude: number;
  longitude: number;
  altitude?: number;
  latRef: 'N' | 'S';
  lonRef: 'E' | 'W';
  formatted: string;
}

export interface ExifMetadata {
  make?: string;
  model?: string;
  software?: string;
  dateTimeOriginal?: string;
  dateTimeDigitized?: string;
  dateTimeModified?: string;
  exposureTime?: string;
  fNumber?: string;
  iso?: number;
  focalLength?: string;
  lensModel?: string;
  orientation?: number;
  colorSpace?: string;
  pixelWidth?: number;
  pixelHeight?: number;
  fileSizeBytes?: number;
  mimeType?: string;
  gps?: ExifGps;
  rawTags: Record<string, string>;
  extractedStrings?: string[];
  hasExif: boolean;
}

export interface SourceAsset {
  id: string;
  name: string;
  caseTag?: string;
  notes?: string;
  src: string;
  originalSrc: string;
  parentAssetId?: string;
  width: number;
  height: number;
  originalWidth: number;
  originalHeight: number;
  fileFormat: string;
  fileSizeBytes?: number;
  createdAt: string;
  origin: 'sample' | 'uploaded' | 'duplicate' | 'cropped' | 'filtered';
  cropMeta?: CropMeta;
  exif: ExifMetadata;
}

export interface VisualAdjustments {
  hue: number; // -180 to 180
  brightness: number; // 0 to 250 (100 default)
  contrast: number; // 0 to 300 (100 default)
  saturation: number; // 0 to 250 (100 default)
  exposure: number; // -100 to 100 (0 default)
  grayscale: number; // 0 to 100
  sepia: number; // 0 to 100
}

export type BlendMode =
  | 'normal'
  | 'multiply'
  | 'screen'
  | 'overlay'
  | 'difference'
  | 'exclusion'
  | 'darken'
  | 'lighten';

export type ForensicFilterMode =
  | 'none'
  | 'ela'
  | 'channel-r'
  | 'channel-g'
  | 'channel-b'
  | 'luminance'
  | 'invert'
  | 'high-contrast'
  | 'equalize'
  | 'sobel-edges'
  | 'bit-plane'
  | 'color-match';

export interface ForensicFilterSettings {
  mode: ForensicFilterMode;
  elaQuality: number; // 50..98 (default 85)
  elaGain: number; // 5..50 (default 20)
  channelMono: boolean; // true = grayscale luminance of channel, false = tinted
  bitPlaneChannel: 'rgb' | 'r' | 'g' | 'b';
  bitPlaneIndex: number; // 0 (LSB) .. 7 (MSB)
  colorMatchTarget: { r: number; g: number; b: number } | null;
  colorMatchTolerance: number; // 5..120
}

export interface WorkspaceLayer {
  id: string;
  assetId: string;
  name: string;
  src: string;
  originalSrc: string;
  originalWidth: number;
  originalHeight: number;
  naturalWidth: number;
  naturalHeight: number;
  cropMeta?: CropMeta;
  exif: ExifMetadata;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number; // degrees
  opacity: number; // 0..100
  visible: boolean;
  locked: boolean;
  blendMode: BlendMode;
  adjustments: VisualAdjustments;
  forensic: ForensicFilterSettings;
}

export type CanvasTool = 'select' | 'pin' | 'ruler' | 'loupe';

export interface EvidencePin {
  id: string;
  number: number;
  x: number; // workspace board coords
  y: number;
  label: string;
  note: string;
  color: 'crimson' | 'amber' | 'cyan';
}

export interface EvidenceLink {
  id: string;
  fromPinId: string;
  toPinId: string;
  label?: string;
}

export type RulerUnit = 'mm' | 'cm' | 'm' | 'in';

export interface RulerCalibration {
  pixelDistance: number;
  realDistance: number;
  unit: RulerUnit;
}

export interface RulerMeasurement {
  id: string;
  p1: Point2D;
  p2: Point2D;
  isCalibration: boolean;
  label: string;
}

export interface ColorProbeSample {
  id: string;
  r: number;
  g: number;
  b: number;
  hex: string;
  x: number;
  y: number;
  layerName: string;
}

export interface LsbScanResult {
  lsbStrings: string[];
  rawTailStrings: string[];
  entropyBits: number;
  scannedAt: string;
}
