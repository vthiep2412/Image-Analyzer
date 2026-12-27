import { ExifGps, ExifMetadata } from '../types/forensics';

const EXIF_TAG_NAMES: Record<number, string> = {
  0x010f: 'Make',
  0x0110: 'Model',
  0x0112: 'Orientation',
  0x0131: 'Software',
  0x0132: 'DateTime',
  0x829a: 'ExposureTime',
  0x829d: 'FNumber',
  0x8827: 'ISO',
  0x9003: 'DateTimeOriginal',
  0x9004: 'DateTimeDigitized',
  0x920a: 'FocalLength',
  0xa001: 'ColorSpace',
  0xa002: 'PixelXDimension',
  0xa003: 'PixelYDimension',
  0xa434: 'LensModel',
};

function readAscii(view: DataView, offset: number, length: number): string {
  let out = '';
  const end = Math.min(view.byteLength, offset + length);
  for (let i = offset; i < end; i++) {
    const c = view.getUint8(i);
    if (c === 0) break;
    out += String.fromCharCode(c);
  }
  return out.trim();
}

function readRational(view: DataView, offset: number, littleEndian: boolean): [number, number] {
  if (offset + 8 > view.byteLength) return [0, 1];
  const num = view.getUint32(offset, littleEndian);
  const den = view.getUint32(offset + 4, littleEndian);
  return [num, den === 0 ? 1 : den];
}

function formatDms(decimal: number, posRef: string, negRef: string): string {
  const ref = decimal >= 0 ? posRef : negRef;
  const abs = Math.abs(decimal);
  const deg = Math.floor(abs);
  const minFloat = (abs - deg) * 60;
  const min = Math.floor(minFloat);
  const sec = (minFloat - min) * 60;
  return `${deg}° ${min}' ${sec.toFixed(2)}" ${ref}`;
}

function parseIfd(
  view: DataView,
  tiffStart: number,
  ifdOffset: number,
  littleEndian: boolean
): Map<number, { type: number; count: number; valueOffset: number; rawValue: unknown }> {
  const entries = new Map<
    number,
    { type: number; count: number; valueOffset: number; rawValue: unknown }
  >();
  const start = tiffStart + ifdOffset;
  if (start + 2 > view.byteLength) return entries;

  const count = view.getUint16(start, littleEndian);
  for (let i = 0; i < count; i++) {
    const entryOffset = start + 2 + i * 12;
    if (entryOffset + 12 > view.byteLength) break;

    const tag = view.getUint16(entryOffset, littleEndian);
    const type = view.getUint16(entryOffset + 2, littleEndian);
    const numValues = view.getUint32(entryOffset + 4, littleEndian);
    const typeSizes: Record<number, number> = {
      1: 1, // BYTE
      2: 1, // ASCII
      3: 2, // SHORT
      4: 4, // LONG
      5: 8, // RATIONAL
      7: 1, // UNDEFINED
      9: 4, // SLONG
      10: 8, // SRATIONAL
    };
    const byteCount = (typeSizes[type] ?? 1) * numValues;
    const valueOffset =
      byteCount <= 4
        ? entryOffset + 8
        : tiffStart + view.getUint32(entryOffset + 8, littleEndian);

    let rawValue: unknown = null;
    if (valueOffset >= 0 && valueOffset < view.byteLength) {
      if (type === 2) {
        rawValue = readAscii(view, valueOffset, numValues);
      } else if (type === 3 && valueOffset + 2 <= view.byteLength) {
        rawValue = view.getUint16(valueOffset, littleEndian);
      } else if (type === 4 && valueOffset + 4 <= view.byteLength) {
        rawValue = view.getUint32(valueOffset, littleEndian);
      } else if (type === 5) {
        if (numValues === 1) {
          rawValue = readRational(view, valueOffset, littleEndian);
        } else {
          const arr: [number, number][] = [];
          for (let k = 0; k < Math.min(numValues, 6); k++) {
            arr.push(readRational(view, valueOffset + k * 8, littleEndian));
          }
          rawValue = arr;
        }
      } else if (type === 1 && valueOffset < view.byteLength) {
        rawValue = view.getUint8(valueOffset);
      }
    }

    entries.set(tag, { type, count: numValues, valueOffset, rawValue });
  }
  return entries;
}

/**
 * Extracts readable ASCII strings (length >= minLen) from raw file bytes, useful for finding
 * embedded comments, editing software signatures, or hidden trailing payloads.
 */
export function extractPrintableStrings(buffer: ArrayBuffer, minLen = 6, maxResults = 14): string[] {
  const bytes = new Uint8Array(buffer);
  const found: string[] = [];
  const seen = new Set<string>();
  let current = '';

  // Focus scan on header (first 32KB) and tail (last 16KB) for fast forensic inspection
  const ranges: [number, number][] =
    bytes.length <= 49152
      ? [[0, bytes.length]]
      : [
          [0, 32768],
          [bytes.length - 16384, bytes.length],
        ];

  for (const [start, end] of ranges) {
    current = '';
    for (let i = start; i < end; i++) {
      const b = bytes[i];
      if (b >= 32 && b <= 126) {
        current += String.fromCharCode(b);
      } else {
        if (current.length >= minLen) {
          const trimmed = current.trim();
          if (
            trimmed.length >= minLen &&
            /[A-Za-z]{3,}/.test(trimmed) &&
            !seen.has(trimmed)
          ) {
            seen.add(trimmed);
            found.push(trimmed.slice(0, 120));
            if (found.length >= maxResults) return found;
          }
        }
        current = '';
      }
    }
    if (current.length >= minLen) {
      const trimmed = current.trim();
      if (trimmed.length >= minLen && /[A-Za-z]{3,}/.test(trimmed) && !seen.has(trimmed)) {
        seen.add(trimmed);
        found.push(trimmed.slice(0, 120));
        if (found.length >= maxResults) return found;
      }
    }
  }
  return found;
}

/**
 * Parses PNG tEXt metadata chunks if present.
 */
function parsePngTextChunks(view: DataView): Record<string, string> {
  const tags: Record<string, string> = {};
  if (view.byteLength < 8) return tags;
  // PNG magic: 89 50 4E 47 0D 0A 1A 0A
  if (
    view.getUint8(0) !== 0x89 ||
    view.getUint8(1) !== 0x50 ||
    view.getUint8(2) !== 0x4e ||
    view.getUint8(3) !== 0x47
  ) {
    return tags;
  }

  let offset = 8;
  while (offset + 12 <= view.byteLength) {
    const length = view.getUint32(offset, false);
    const type = readAscii(view, offset + 4, 4);
    const dataStart = offset + 8;
    if (type === 'tEXt' && dataStart + length <= view.byteLength) {
      let sep = dataStart;
      while (sep < dataStart + length && view.getUint8(sep) !== 0) sep++;
      const key = readAscii(view, dataStart, sep - dataStart);
      const val = readAscii(view, sep + 1, dataStart + length - (sep + 1));
      if (key && val) tags[key] = val;
    }
    if (type === 'IEND') break;
    offset += 12 + length;
  }
  return tags;
}

/**
 * Real binary EXIF / TIFF / GPS parser for JPEG and PNG ArrayBuffers.
 */
export function parseExifFromBuffer(
  buffer: ArrayBuffer,
  meta?: { fileSizeBytes?: number; mimeType?: string; width?: number; height?: number }
): ExifMetadata {
  const view = new DataView(buffer);
  const rawTags: Record<string, string> = {};
  const result: ExifMetadata = {
    rawTags,
    hasExif: false,
    fileSizeBytes: meta?.fileSizeBytes ?? buffer.byteLength,
    mimeType: meta?.mimeType,
    pixelWidth: meta?.width,
    pixelHeight: meta?.height,
    extractedStrings: extractPrintableStrings(buffer),
  };

  if (view.byteLength < 12) return result;

  // Check PNG chunks first
  if (view.getUint8(0) === 0x89 && view.getUint8(1) === 0x50) {
    const pngTags = parsePngTextChunks(view);
    Object.assign(rawTags, pngTags);
    if (Object.keys(pngTags).length > 0) {
      result.hasExif = true;
      result.software = pngTags.Software ?? pngTags.Creator;
      result.dateTimeOriginal = pngTags.CreationTime ?? pngTags['Creation Time'];
    }
    return result;
  }

  // Must start with JPEG SOI marker 0xFFD8
  if (view.getUint16(0, false) !== 0xffd8) {
    return result;
  }

  let offset = 2;
  while (offset + 4 < view.byteLength) {
    if (view.getUint8(offset) !== 0xff) break;
    const marker = view.getUint8(offset + 1);
    if (marker === 0xda || marker === 0xd9) break; // SOS / EOI
    const segLen = view.getUint16(offset + 2, false);
    if (segLen < 2 || offset + 2 + segLen > view.byteLength) break;

    // APP1 marker (0xE1) starting with "Exif\0\0"
    if (marker === 0xe1 && offset + 10 < view.byteLength) {
      const header = readAscii(view, offset + 4, 4);
      if (header === 'Exif') {
        const tiffStart = offset + 10;
        const endianMark = view.getUint16(tiffStart, false);
        const littleEndian = endianMark === 0x4949; // 'II'
        if (endianMark === 0x4949 || endianMark === 0x4d4d) {
          const firstIfdOffset = view.getUint32(tiffStart + 4, littleEndian);
          const ifd0 = parseIfd(view, tiffStart, firstIfdOffset, littleEndian);

          if (ifd0.size > 0) {
            result.hasExif = true;
          }

          const applyCommonTags = (
            entries: Map<number, { type: number; count: number; valueOffset: number; rawValue: unknown }>
          ) => {
            entries.forEach((entry, tag) => {
              const name = EXIF_TAG_NAMES[tag];
              const val = entry.rawValue;
              if (val == null) return;

              if (tag === 0x010f && typeof val === 'string') result.make = val;
              else if (tag === 0x0110 && typeof val === 'string') result.model = val;
              else if (tag === 0x0131 && typeof val === 'string') result.software = val;
              else if (tag === 0x0132 && typeof val === 'string') result.dateTimeModified = val;
              else if (tag === 0x9003 && typeof val === 'string') result.dateTimeOriginal = val;
              else if (tag === 0x9004 && typeof val === 'string') result.dateTimeDigitized = val;
              else if (tag === 0xa434 && typeof val === 'string') result.lensModel = val;
              else if (tag === 0x0112 && typeof val === 'number') result.orientation = val;
              else if (tag === 0x8827 && typeof val === 'number') result.iso = val;
              else if (tag === 0xa002 && typeof val === 'number') result.pixelWidth = val;
              else if (tag === 0xa003 && typeof val === 'number') result.pixelHeight = val;
              else if (tag === 0xa001 && typeof val === 'number') {
                result.colorSpace = val === 1 ? 'sRGB' : val === 65535 ? 'Uncalibrated' : `Code ${val}`;
              } else if (tag === 0x829a && Array.isArray(val)) {
                const [num, den] = val as [number, number];
                if (num > 0 && den > 0) {
                  result.exposureTime =
                    num < den ? `1/${Math.round(den / num)} s` : `${(num / den).toFixed(1)} s`;
                }
              } else if (tag === 0x829d && Array.isArray(val)) {
                const [num, den] = val as [number, number];
                result.fNumber = `f/${(num / den).toFixed(1)}`;
              } else if (tag === 0x920a && Array.isArray(val)) {
                const [num, den] = val as [number, number];
                result.focalLength = `${(num / den).toFixed(1)} mm`;
              }

              if (name) {
                if (Array.isArray(val) && typeof val[0] === 'number') {
                  rawTags[name] = `${val[0]}/${val[1]}`;
                } else {
                  rawTags[name] = String(val);
                }
              }
            });
          };

          applyCommonTags(ifd0);

          // Parse Exif Sub-IFD (tag 0x8769)
          const exifPtr = ifd0.get(0x8769);
          if (exifPtr && typeof exifPtr.rawValue === 'number') {
            const exifIfd = parseIfd(view, tiffStart, exifPtr.rawValue, littleEndian);
            applyCommonTags(exifIfd);
          }

          // Parse GPS Sub-IFD (tag 0x8825)
          const gpsPtr = ifd0.get(0x8825);
          if (gpsPtr && typeof gpsPtr.rawValue === 'number') {
            const gpsIfd = parseIfd(view, tiffStart, gpsPtr.rawValue, littleEndian);
            const latRef = (gpsIfd.get(0x0001)?.rawValue as string) || 'N';
            const latArr = gpsIfd.get(0x0002)?.rawValue as [number, number][] | undefined;
            const lonRef = (gpsIfd.get(0x0003)?.rawValue as string) || 'E';
            const lonArr = gpsIfd.get(0x0004)?.rawValue as [number, number][] | undefined;
            const altVal = gpsIfd.get(0x0006)?.rawValue as [number, number] | undefined;

            if (latArr && latArr.length >= 3 && lonArr && lonArr.length >= 3) {
              const dmsToDec = (arr: [number, number][]) =>
                arr[0][0] / arr[0][1] +
                arr[1][0] / arr[1][1] / 60 +
                arr[2][0] / arr[2][1] / 3600;

              let lat = dmsToDec(latArr);
              let lon = dmsToDec(lonArr);
              if (latRef.toUpperCase() === 'S') lat = -lat;
              if (lonRef.toUpperCase() === 'W') lon = -lon;

              const gps: ExifGps = {
                latitude: Number(lat.toFixed(6)),
                longitude: Number(lon.toFixed(6)),
                altitude: altVal ? Number((altVal[0] / altVal[1]).toFixed(1)) : undefined,
                latRef: lat >= 0 ? 'N' : 'S',
                lonRef: lon >= 0 ? 'E' : 'W',
                formatted: `${formatDms(lat, 'N', 'S')}, ${formatDms(lon, 'E', 'W')}`,
              };
              result.gps = gps;
              rawTags['GPSLatitude'] = `${gps.latitude}`;
              rawTags['GPSLongitude'] = `${gps.longitude}`;
            }
          }
        }
        break;
      }
    }

    offset += 2 + segLen;
  }

  return result;
}

export interface SyntheticExifSpec {
  make: string;
  model: string;
  software: string;
  dateTimeOriginal: string;
  exposureNum: number;
  exposureDen: number;
  fNumberNum: number;
  fNumberDen: number;
  iso: number;
  focalLengthMm: number;
  gps?: { latitude: number; longitude: number; altitude?: number };
}

/**
 * Builds a valid binary JPEG APP1 EXIF segment (Little-Endian TIFF with IFD0, ExifIFD, and GPSIFD).
 * Used both for deterministic unit testing and injecting authentic EXIF into sample forensic images.
 */
export function buildExifApp1Segment(spec: SyntheticExifSpec): Uint8Array {
  const bytes: number[] = [];

  const pushU16 = (v: number) => {
    bytes.push(v & 0xff, (v >> 8) & 0xff);
  };
  const pushU32 = (v: number) => {
    bytes.push(v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >> 24) & 0xff);
  };
  const pushAscii = (s: string) => {
    for (let i = 0; i < s.length; i++) bytes.push(s.charCodeAt(i) & 0x7f);
    bytes.push(0);
  };

  // TIFF Header (8 bytes): 'II', 0x002A, offset to IFD0 = 8
  bytes.push(0x49, 0x49); // 'II' little-endian
  pushU16(0x002a);
  pushU32(8);

  const hasGps = Boolean(spec.gps);
  const ifd0Count = hasGps ? 5 : 4; // Make, Model, Software, ExifIFD, [GPSIFD]
  const ifd0Size = 2 + ifd0Count * 12 + 4;

  const exifCount = 5; // DateTimeOriginal, ExposureTime, FNumber, ISO, FocalLength
  const exifIfdOffset = 8 + ifd0Size;
  const exifIfdSize = 2 + exifCount * 12 + 4;

  const gpsCount = 5; // LatRef, Lat, LonRef, Lon, Alt
  const gpsIfdOffset = exifIfdOffset + exifIfdSize;
  const gpsIfdSize = hasGps ? 2 + gpsCount * 12 + 4 : 0;

  let dataCursor = gpsIfdOffset + gpsIfdSize;
  const extraChunks: Uint8Array[] = [];

  const allocAscii = (str: string): { offset: number; len: number } => {
    const arr = new Uint8Array(str.length + 1);
    for (let i = 0; i < str.length; i++) arr[i] = str.charCodeAt(i) & 0x7f;
    arr[str.length] = 0;
    const offset = dataCursor;
    dataCursor += arr.length;
    extraChunks.push(arr);
    return { offset, len: arr.length };
  };

  const allocRationals = (pairs: [number, number][]): number => {
    const arr = new Uint8Array(pairs.length * 8);
    const dv = new DataView(arr.buffer);
    pairs.forEach(([n, d], idx) => {
      dv.setUint32(idx * 8, n, true);
      dv.setUint32(idx * 8 + 4, d, true);
    });
    const offset = dataCursor;
    dataCursor += arr.length;
    extraChunks.push(arr);
    return offset;
  };

  const makeA = allocAscii(spec.make);
  const modelA = allocAscii(spec.model);
  const softA = allocAscii(spec.software);
  const dateA = allocAscii(spec.dateTimeOriginal);
  const expOff = allocRationals([[spec.exposureNum, spec.exposureDen]]);
  const fnumOff = allocRationals([[spec.fNumberNum, spec.fNumberDen]]);
  const focalOff = allocRationals([[Math.round(spec.focalLengthMm * 10), 10]]);

  let latOff = 0;
  let lonOff = 0;
  let altOff = 0;
  if (spec.gps) {
    const toDmsRationals = (dec: number): [number, number][] => {
      const abs = Math.abs(dec);
      const deg = Math.floor(abs);
      const minF = (abs - deg) * 60;
      const min = Math.floor(minF);
      const sec = Math.round((minF - min) * 60 * 100);
      return [
        [deg, 1],
        [min, 1],
        [sec, 100],
      ];
    };
    latOff = allocRationals(toDmsRationals(spec.gps.latitude));
    lonOff = allocRationals(toDmsRationals(spec.gps.longitude));
    altOff = allocRationals([[Math.round((spec.gps.altitude ?? 14) * 10), 10]]);
  }

  const pushEntry = (tag: number, type: number, count: number, valueOrOffset: number) => {
    pushU16(tag);
    pushU16(type);
    pushU32(count);
    pushU32(valueOrOffset);
  };

  // IFD0
  pushU16(ifd0Count);
  pushEntry(0x010f, 2, makeA.len, makeA.offset);
  pushEntry(0x0110, 2, modelA.len, modelA.offset);
  pushEntry(0x0131, 2, softA.len, softA.offset);
  pushEntry(0x8769, 4, 1, exifIfdOffset);
  if (hasGps) {
    pushEntry(0x8825, 4, 1, gpsIfdOffset);
  }
  pushU32(0); // next IFD

  // ExifIFD
  pushU16(exifCount);
  pushEntry(0x829a, 5, 1, expOff);
  pushEntry(0x829d, 5, 1, fnumOff);
  pushEntry(0x8827, 3, 1, spec.iso);
  pushEntry(0x9003, 2, dateA.len, dateA.offset);
  pushEntry(0x920a, 5, 1, focalOff);
  pushU32(0);

  // GPSIFD
  if (spec.gps) {
    pushU16(gpsCount);
    const latRefChar = spec.gps.latitude >= 0 ? 78 : 83; // 'N' : 'S'
    const lonRefChar = spec.gps.longitude >= 0 ? 69 : 87; // 'E' : 'W'
    pushEntry(0x0001, 2, 2, latRefChar);
    pushEntry(0x0002, 5, 3, latOff);
    pushEntry(0x0003, 2, 2, lonRefChar);
    pushEntry(0x0004, 5, 3, lonOff);
    pushEntry(0x0006, 5, 1, altOff);
    pushU32(0);
  }

  // Append extra data chunks
  for (const chunk of extraChunks) {
    for (let i = 0; i < chunk.length; i++) bytes.push(chunk[i]);
  }

  // Wrap in JPEG APP1 segment: FF E1 <len_be> "Exif\0\0" <tiff>
  const tiffLen = bytes.length;
  const app1Len = 2 + 6 + tiffLen;
  const segment = new Uint8Array(2 + app1Len);
  segment[0] = 0xff;
  segment[1] = 0xe1;
  segment[2] = (app1Len >> 8) & 0xff;
  segment[3] = app1Len & 0xff;
  // "Exif\0\0"
  segment[4] = 0x45;
  segment[5] = 0x78;
  segment[6] = 0x69;
  segment[7] = 0x66;
  segment[8] = 0x00;
  segment[9] = 0x00;
  segment.set(bytes, 10);
  return segment;
}

/**
 * Injects a binary APP1 EXIF segment right after the JPEG SOI marker (0xFFD8).
 */
export function injectExifIntoJpeg(jpegBytes: Uint8Array, spec: SyntheticExifSpec): Uint8Array {
  if (jpegBytes.length < 4 || jpegBytes[0] !== 0xff || jpegBytes[1] !== 0xd8) {
    return jpegBytes;
  }
  const segment = buildExifApp1Segment(spec);
  const out = new Uint8Array(2 + segment.length + (jpegBytes.length - 2));
  out[0] = 0xff;
  out[1] = 0xd8;
  out.set(segment, 2);
  out.set(jpegBytes.subarray(2), 2 + segment.length);
  return out;
}
