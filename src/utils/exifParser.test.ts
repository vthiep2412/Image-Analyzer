import test from 'node:test';
import assert from 'node:assert/strict';
import { injectExifIntoJpeg, parseExifFromBuffer } from './exifParser';

test('injectExifIntoJpeg and parseExifFromBuffer round-trip camera, timestamp, and signed GPS', () => {
  // Minimal valid JPEG skeleton: SOI (FFD8) + EOI (FFD9)
  const bareJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
  const enriched = injectExifIntoJpeg(bareJpeg, {
    make: 'Leica Camera AG',
    model: 'Leica Q2 Monochrom',
    software: 'ImageAnalyzer Lab 2.4',
    dateTimeOriginal: '2026:10:14 23:42:18',
    exposureNum: 1,
    exposureDen: 125,
    fNumberNum: 28,
    fNumberDen: 10,
    iso: 800,
    focalLengthMm: 28,
    gps: {
      latitude: 51.5074,
      longitude: -0.1278,
      altitude: 18.5,
    },
  });

  const parsed = parseExifFromBuffer(enriched.buffer as ArrayBuffer, {
    mimeType: 'image/jpeg',
    width: 1200,
    height: 900,
  });

  assert.equal(parsed.hasExif, true);
  assert.equal(parsed.make, 'Leica Camera AG');
  assert.equal(parsed.model, 'Leica Q2 Monochrom');
  assert.equal(parsed.software, 'ImageAnalyzer Lab 2.4');
  assert.equal(parsed.dateTimeOriginal, '2026:10:14 23:42:18');
  assert.equal(parsed.exposureTime, '1/125 s');
  assert.equal(parsed.fNumber, 'f/2.8');
  assert.equal(parsed.iso, 800);
  assert.equal(parsed.focalLength, '28.0 mm');

  assert.ok(parsed.gps, 'GPS metadata should be extracted');
  assert.equal(parsed.gps!.latRef, 'N');
  assert.equal(parsed.gps!.lonRef, 'W');
  assert.ok(Math.abs(parsed.gps!.latitude - 51.5074) < 0.001);
  assert.ok(Math.abs(parsed.gps!.longitude - -0.1278) < 0.001);
  assert.equal(parsed.gps!.altitude, 18.5);
});

test('parseExifFromBuffer safely handles non-EXIF buffers', () => {
  const random = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  const parsed = parseExifFromBuffer(random.buffer as ArrayBuffer);
  assert.equal(parsed.hasExif, false);
  assert.equal(parsed.gps, undefined);
});
