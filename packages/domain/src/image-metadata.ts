/**
 * Removes personal metadata from a photo before it is uploaded: a phone photo's
 * EXIF can carry where it was taken (GPS), when, and the device it came from,
 * and XMP/IPTC can carry names. Only the pixels, the JFIF header, the colour
 * profile and (for JPEG) the orientation are kept, so the photo still shows the
 * right way up. Files that are neither JPEG nor PNG (e.g. a PDF site map) are
 * returned unchanged, as is a JPEG or PNG that can't be parsed, rather than
 * risk corrupting it.
 */
export function stripImageMetadata(data: Uint8Array): Uint8Array {
  try {
    if (isJpeg(data)) return stripJpeg(data);
    if (isPng(data)) return stripPng(data);
  } catch {
    // Malformed: fall through and keep the original.
  }
  return data;
}

const isJpeg = (d: Uint8Array) => d.length > 3 && d[0] === 0xff && d[1] === 0xd8;
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const isPng = (d: Uint8Array) => d.length > 8 && PNG_SIGNATURE.every((b, i) => d[i] === b);

const APP1 = 0xe1;
const APP13 = 0xed;
const COM = 0xfe;
const SOS = 0xda;

function stripJpeg(data: Uint8Array): Uint8Array {
  const kept: Uint8Array[] = [data.subarray(0, 2)];
  let orientation: number | null = null;
  let i = 2;
  for (;;) {
    if (i + 4 > data.length || data[i] !== 0xff) throw new Error('bad JPEG segment');
    const marker = data[i + 1];
    if (marker === SOS) {
      // Entropy-coded image data and everything after it: keep as is.
      kept.push(data.subarray(i));
      break;
    }
    const length = (data[i + 2] << 8) | data[i + 3];
    if (length < 2 || i + 2 + length > data.length) throw new Error('bad JPEG segment length');
    const payload = data.subarray(i + 4, i + 2 + length);
    if (marker === APP1 && startsWith(payload, 'Exif\0\0')) {
      orientation = orientation ?? readOrientation(payload.subarray(6));
    } else if (marker === APP1 || marker === APP13 || marker === COM) {
      // XMP / extended XMP, IPTC (Photoshop), comments: dropped.
    } else {
      kept.push(data.subarray(i, i + 2 + length));
    }
    i += 2 + length;
  }
  if (orientation !== null && orientation !== 1) {
    // After the leading SOI and any JFIF (APP0) header, where EXIF belongs.
    const at = kept.length > 1 && kept[1][1] === 0xe0 ? 2 : 1;
    kept.splice(at, 0, orientationExif(orientation));
  }
  return concat(kept);
}

/** The Orientation (0x0112) value from a TIFF/EXIF block's first IFD, or null. */
function readOrientation(tiff: Uint8Array): number | null {
  if (tiff.length < 8) return null;
  const littleEndian = tiff[0] === 0x49 && tiff[1] === 0x49;
  if (!littleEndian && !(tiff[0] === 0x4d && tiff[1] === 0x4d)) return null;
  const view = new DataView(tiff.buffer, tiff.byteOffset, tiff.byteLength);
  const ifd = view.getUint32(4, littleEndian);
  if (ifd + 2 > tiff.length) return null;
  const count = view.getUint16(ifd, littleEndian);
  for (let e = 0; e < count; e++) {
    const at = ifd + 2 + e * 12;
    if (at + 12 > tiff.length) return null;
    if (view.getUint16(at, littleEndian) === 0x0112) {
      const value = view.getUint16(at + 8, littleEndian);
      return value >= 1 && value <= 8 ? value : null;
    }
  }
  return null;
}

/** An APP1 segment whose EXIF holds only the Orientation tag. */
function orientationExif(orientation: number): Uint8Array {
  const tiff = [
    0x4d, 0x4d, 0x00, 0x2a, 0x00, 0x00, 0x00, 0x08, // big-endian header, IFD0 at 8
    0x00, 0x01, // one entry
    0x01, 0x12, 0x00, 0x03, 0x00, 0x00, 0x00, 0x01, 0x00, orientation, 0x00, 0x00, // Orientation SHORT
    0x00, 0x00, 0x00, 0x00, // no next IFD
  ];
  const payload = [...ascii('Exif\0\0'), ...tiff];
  const length = payload.length + 2;
  return Uint8Array.from([0xff, APP1, length >> 8, length & 0xff, ...payload]);
}

/** PNG chunks that can carry personal text or EXIF. */
const PNG_METADATA = new Set(['tEXt', 'iTXt', 'zTXt', 'eXIf', 'tIME']);

function stripPng(data: Uint8Array): Uint8Array {
  const kept: Uint8Array[] = [data.subarray(0, 8)];
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let i = 8;
  while (i < data.length) {
    if (i + 12 > data.length) throw new Error('bad PNG chunk');
    const length = view.getUint32(i);
    const end = i + 12 + length;
    if (end > data.length) throw new Error('bad PNG chunk length');
    const type = String.fromCharCode(data[i + 4], data[i + 5], data[i + 6], data[i + 7]);
    if (!PNG_METADATA.has(type)) kept.push(data.subarray(i, end));
    i = end;
    if (type === 'IEND') break;
  }
  return concat(kept);
}

function startsWith(data: Uint8Array, prefix: string): boolean {
  if (data.length < prefix.length) return false;
  for (let i = 0; i < prefix.length; i++) if (data[i] !== prefix.charCodeAt(i)) return false;
  return true;
}

function ascii(text: string): number[] {
  return Array.from(text, (c) => c.charCodeAt(0));
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}
