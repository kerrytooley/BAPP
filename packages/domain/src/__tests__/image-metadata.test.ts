import { describe, it, expect } from 'vitest';
import { stripImageMetadata } from '../image-metadata';

const bytes = (...parts: (number[] | string | Uint8Array)[]): Uint8Array => {
  const out: number[] = [];
  for (const part of parts) {
    if (typeof part === 'string') for (const c of part) out.push(c.charCodeAt(0));
    else out.push(...part);
  }
  return Uint8Array.from(out);
};
const u16 = (n: number) => [(n >> 8) & 0xff, n & 0xff];
const u32 = (n: number) => [(n >>> 24) & 0xff, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
const segment = (marker: number, payload: Uint8Array) => bytes([0xff, marker], u16(payload.length + 2), payload);
const contains = (haystack: Uint8Array, needle: string) =>
  Buffer.from(haystack).includes(Buffer.from(needle, 'latin1'));

/** A big-endian EXIF block: Orientation and Make in IFD0, plus a GPS IFD with a latitude ref. */
function exif(orientation: number, littleEndian = false): Uint8Array {
  const w16 = (n: number) => (littleEndian ? [n & 0xff, (n >> 8) & 0xff] : u16(n));
  const w32 = (n: number) => (littleEndian ? [...u32(n)].reverse() : u32(n));
  // IFD0 at 8: 3 entries (12 bytes each) + next-IFD offset; then "Make" data; then GPS IFD.
  const ifd0Size = 2 + 3 * 12 + 4;
  const makeOffset = 8 + ifd0Size;
  const make = 'CanonSecret\0';
  const gpsOffset = makeOffset + make.length;
  const tiff = bytes(
    littleEndian ? 'II' : 'MM', w16(42), w32(8),
    w16(3),
    w16(0x010f), w16(2), w32(make.length), w32(makeOffset), // Make
    w16(0x0112), w16(3), w32(1), [...w16(orientation), 0, 0], // Orientation
    w16(0x8825), w16(4), w32(1), w32(gpsOffset), // GPS IFD pointer
    w32(0),
    make,
    w16(1), w16(0x0001), w16(2), w32(2), ['N'.charCodeAt(0), 0, 0, 0], w32(0), // GPSLatitudeRef "N"
    'GPSDATA51.501',
  );
  return bytes('Exif\0\0', tiff);
}

const SOI = [0xff, 0xd8];
const EOI = [0xff, 0xd9];
const jfif = segment(0xe0, bytes('JFIF\0', [1, 1, 0, 0, 1, 0, 1, 0, 0]));
const icc = segment(0xe2, bytes('ICC_PROFILE\0', [1, 1], 'colour'));
const scan = bytes(segment(0xda, bytes([1, 1, 0, 0, 63, 0])), [0x12, 0xff, 0x00, 0x34, 0x56], EOI);

function jpeg(...segments: Uint8Array[]): Uint8Array {
  return bytes(SOI, ...segments, scan);
}

/** The Orientation value in the output's EXIF, or null when there is none. */
function orientationOf(data: Uint8Array): number | null {
  for (let i = 2; i + 4 < data.length;) {
    if (data[i] !== 0xff) return null;
    const marker = data[i + 1];
    const length = (data[i + 2] << 8) | data[i + 3];
    if (marker === 0xda) return null;
    const payload = data.subarray(i + 4, i + 2 + length);
    if (marker === 0xe1 && String.fromCharCode(...payload.subarray(0, 6)) === 'Exif\0\0') {
      const tiff = payload.subarray(6);
      const le = tiff[0] === 0x49;
      const r16 = (o: number) => (le ? tiff[o] | (tiff[o + 1] << 8) : (tiff[o] << 8) | tiff[o + 1]);
      const r32 = (o: number) => (le
        ? (tiff[o] | (tiff[o + 1] << 8) | (tiff[o + 2] << 16) | (tiff[o + 3] << 24)) >>> 0
        : ((tiff[o] << 24) | (tiff[o + 1] << 16) | (tiff[o + 2] << 8) | tiff[o + 3]) >>> 0);
      const ifd = r32(4);
      for (let e = 0; e < r16(ifd); e++) {
        const at = ifd + 2 + e * 12;
        if (r16(at) === 0x0112) return r16(at + 8);
      }
    }
    i += 2 + length;
  }
  return null;
}

describe('stripImageMetadata, JPEG', () => {
  const photo = jpeg(
    jfif,
    segment(0xe1, exif(6)),
    segment(0xe1, bytes('http://ns.adobe.com/xap/1.0/\0', '<x:xmpmeta>GPSLatitude 51.5</x:xmpmeta>')),
    icc,
    segment(0xed, bytes('Photoshop 3.0\0', '8BIM IPTC byline: Jo Bloggs')),
    segment(0xfe, bytes('taken at 10 Downing St')),
  );

  it('removes location, camera, XMP, IPTC and comment metadata', () => {
    const out = stripImageMetadata(photo);
    for (const secret of ['GPSDATA', 'CanonSecret', 'GPSLatitude', 'Jo Bloggs', 'Downing']) {
      expect(contains(out, secret), secret).toBe(false);
    }
  });

  it('keeps the orientation so the photo still shows the right way up', () => {
    expect(orientationOf(stripImageMetadata(photo))).toBe(6);
  });

  it('reads the orientation from little-endian EXIF too', () => {
    const out = stripImageMetadata(jpeg(jfif, segment(0xe1, exif(8, true))));
    expect(orientationOf(out)).toBe(8);
    expect(contains(out, 'GPSDATA')).toBe(false);
  });

  it('keeps the image itself, the JFIF header and the colour profile', () => {
    const out = stripImageMetadata(photo);
    expect(Buffer.from(out).subarray(0, 2)).toEqual(Buffer.from(SOI));
    expect(Buffer.from(out).includes(Buffer.from(scan))).toBe(true);
    expect(contains(out, 'JFIF')).toBe(true);
    expect(contains(out, 'ICC_PROFILE')).toBe(true);
  });

  it('adds no EXIF to a photo that had none', () => {
    const plain = jpeg(jfif);
    expect(stripImageMetadata(plain)).toEqual(plain);
  });

  it('drops orientation 1 (upright), which needs no tag', () => {
    expect(orientationOf(stripImageMetadata(jpeg(jfif, segment(0xe1, exif(1)))))).toBeNull();
  });
});

describe('stripImageMetadata, PNG', () => {
  const chunk = (type: string, data: Uint8Array | string) => {
    const body = typeof data === 'string' ? bytes(data) : data;
    return bytes(u32(body.length), type, body, [0, 0, 0, 0]);
  };
  const SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  const ihdr = chunk('IHDR', bytes(u32(1), u32(1), [8, 6, 0, 0, 0]));
  const idat = chunk('IDAT', bytes([1, 2, 3]));
  const iend = chunk('IEND', '');

  it('removes text and EXIF chunks and keeps the image', () => {
    const png = bytes(SIG, ihdr, chunk('tEXt', 'Author\0Jo Bloggs'), chunk('eXIf', exif(1).subarray(6)),
      chunk('iTXt', 'XML:com.adobe.xmp\0\0\0\0\0GPS'), chunk('zTXt', 'Comment\0\0x'), idat, iend);
    const out = stripImageMetadata(png);
    expect(out).toEqual(bytes(SIG, ihdr, idat, iend));
  });
});

describe('stripImageMetadata, other files', () => {
  it('leaves files that are not JPEG or PNG unchanged (e.g. a PDF site map)', () => {
    const pdf = bytes('%PDF-1.7\n...');
    expect(stripImageMetadata(pdf)).toBe(pdf);
  });

  it('leaves a JPEG it cannot parse unchanged rather than corrupting it', () => {
    const broken = bytes(SOI, [0xff, 0xe1, 0xff, 0xff], 'short');
    expect(stripImageMetadata(broken)).toBe(broken);
  });
});
