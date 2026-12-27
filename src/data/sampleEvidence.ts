import { SourceAsset } from '../types/forensics';
import { injectExifIntoJpeg, parseExifFromBuffer, SyntheticExifSpec } from '../utils/exifParser';

interface SampleDefinition {
  id: string;
  name: string;
  caseTag: string;
  notes: string;
  src: string;
  width: number;
  height: number;
  fileFormat: string;
  exifSpec: SyntheticExifSpec;
  embeddedLsbClue?: string;
}

export const SAMPLE_DEFINITIONS: SampleDefinition[] = [
  {
    id: 'sample-desk-note',
    name: 'Dockside Inn Receipt & Manifest',
    caseTag: 'Exhibit A-01',
    notes: 'Skewed receipt and C.G. Carriers shipping manifest photographed at an angle. Ideal for 4-corner Document Crop.',
    src: '/src/assets/images/evidence_desk_note_1797410352986.jpg',
    width: 1200,
    height: 900,
    fileFormat: 'JPEG',
    exifSpec: {
      make: 'Leica Camera AG',
      model: 'Leica M11',
      software: 'Forensic Capture Desk 4.2',
      dateTimeOriginal: '2026:10:15 01:14:09',
      exposureNum: 1,
      exposureDen: 60,
      fNumberNum: 40,
      fNumberDen: 10,
      iso: 400,
      focalLengthMm: 35,
      gps: {
        latitude: 51.5033,
        longitude: -0.0195,
        altitude: 12.4,
      },
    },
  },
  {
    id: 'sample-alley-cam',
    name: 'Warehouse Alley Surveillance Frame',
    caseTag: 'Exhibit B-04',
    notes: 'Low-light nighttime street surveillance capture. Use High Contrast, Histogram Equalize, or Loupe to inspect rear vehicle plate and brick signage.',
    src: '/src/assets/images/evidence_alley_cam_1797410350902.jpg',
    width: 1408,
    height: 768,
    fileFormat: 'JPEG',
    exifSpec: {
      make: 'Sony Corporation',
      model: 'ILCE-7SM3',
      software: 'CCTV Archiver v3.1',
      dateTimeOriginal: '2026:10:14 23:42:51',
      exposureNum: 1,
      exposureDen: 30,
      fNumberNum: 18,
      fNumberDen: 10,
      iso: 6400,
      focalLengthMm: 50,
      gps: {
        latitude: 50.0875,
        longitude: 14.4213,
        altitude: 214.0,
      },
    },
  },
  {
    id: 'sample-blueprint-map',
    name: 'Harbor Warehouse No. 4 Blueprint',
    caseTag: 'Exhibit C-02',
    notes: 'Archival cyan blueprint with red grease-pencil circles and waterfront map insert. Try RGB Channel Splitting and LSB Steganography Scanner.',
    src: '/src/assets/images/evidence_blueprint_map_1797410352488.jpg',
    width: 1200,
    height: 900,
    fileFormat: 'PNG',
    exifSpec: {
      make: 'Hasselblad',
      model: 'X2D 100C',
      software: 'Archival CopyStand 2.1',
      dateTimeOriginal: '2026:10:16 09:28:40',
      exposureNum: 1,
      exposureDen: 125,
      fNumberNum: 80,
      fNumberDen: 10,
      iso: 100,
      focalLengthMm: 55,
      gps: {
        latitude: 50.8225,
        longitude: -0.1372,
        altitude: 9.2,
      },
    },
    embeddedLsbClue: 'HIDDEN-CLUE: DOCK-8 BAY-11 PASSCODE 7492-NORTH-PIER',
  },
  {
    id: 'sample-watch-receipt',
    name: 'Evidence Mat — Watch & Luggage Tag',
    caseTag: 'Exhibit D-07',
    notes: 'Macro photograph on calibrated millimeter forensic mat. Use Calibrated Scale Ruler to measure watch bezel and luggage tag.',
    src: '/src/assets/images/evidence_watch_receipt_1797410353734.jpg',
    width: 1200,
    height: 900,
    fileFormat: 'JPEG',
    exifSpec: {
      make: 'Nikon Corporation',
      model: 'NIKON Z 8',
      software: 'Lab Studio Macro 1.8',
      dateTimeOriginal: '2026:10:15 14:05:33',
      exposureNum: 1,
      exposureDen: 200,
      fNumberNum: 56,
      fNumberDen: 10,
      iso: 200,
      focalLengthMm: 105,
      gps: {
        latitude: 51.4700,
        longitude: -0.4543,
        altitude: 25.1,
      },
    },
  },
];

/**
 * Generates initial SourceAssets using our real binary EXIF injector + parser so every sample
 * exhibit starts with authentic parsed EXIF/GPS tags immediately on first paint.
 */
export function buildInitialSampleAssets(): SourceAsset[] {
  return SAMPLE_DEFINITIONS.map((def) => {
    const bareJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
    const withExif = injectExifIntoJpeg(bareJpeg, def.exifSpec);
    const parsedExif = parseExifFromBuffer(withExif.buffer as ArrayBuffer, {
      mimeType: def.fileFormat === 'PNG' ? 'image/png' : 'image/jpeg',
      width: def.width,
      height: def.height,
      fileSizeBytes: def.id === 'sample-alley-cam' ? 482310 : 394820,
    });

    return {
      id: def.id,
      name: def.name,
      caseTag: def.caseTag,
      notes: def.notes,
      src: def.src,
      originalSrc: def.src,
      width: def.width,
      height: def.height,
      originalWidth: def.width,
      originalHeight: def.height,
      fileFormat: def.fileFormat,
      fileSizeBytes: parsedExif.fileSizeBytes,
      createdAt: def.exifSpec.dateTimeOriginal.slice(0, 10).replace(/:/g, '-'),
      origin: 'sample',
      exif: parsedExif,
    };
  });
}
