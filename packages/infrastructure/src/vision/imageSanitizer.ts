import { fail, ok, type Result, type VisionError } from "@devsecops/core";

export const DEFAULT_MAX_IMAGE_BYTES = 5 * 1024 * 1024;

const BASE64_PATTERN = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const REMOVED_PNG_CHUNKS: ReadonlySet<string> = new Set(["eXIf", "tEXt", "zTXt", "iTXt"]);

/**
 * Validates an image data URL payload and strips metadata that can carry
 * prompt-injection text before the bytes reach the VLM (frontera F3).
 *
 * - Accepts only `image/png`, `image/jpeg` and `image/webp`.
 * - Checks the decoded size budget and the real magic bytes.
 * - JPEG: drops every APPn (EXIF/XMP/IPTC/Adobe) and COM segment.
 * - PNG: drops eXIf, tEXt, zTXt and iTXt chunks.
 * - WebP: drops EXIF and XMP chunks and rewrites the RIFF size.
 */
export function sanitizeImageBase64(
  base64: string,
  mimeType: string,
  maxBytes = DEFAULT_MAX_IMAGE_BYTES,
): Result<string, VisionError> {
  if (!Number.isFinite(maxBytes) || maxBytes <= 0) {
    return invalidImage("The image size limit is invalid.");
  }

  const compact = base64.trim();
  if (compact.length === 0) {
    return invalidImage("The image payload is empty.");
  }
  if (!BASE64_PATTERN.test(compact)) {
    return invalidImage("The image payload is not valid base64.");
  }

  // Reject oversized payloads before allocating the decoded buffer.
  const maximumEncodedLength = Math.ceil(maxBytes / 3) * 4;
  if (compact.length > maximumEncodedLength) {
    return invalidImage(`The image exceeds the ${maxBytes} byte limit.`);
  }

  const bytes = Buffer.from(compact, "base64");
  if (bytes.length === 0) {
    return invalidImage("The image payload is empty.");
  }
  if (bytes.length > maxBytes) {
    return invalidImage(`The image exceeds the ${maxBytes} byte limit.`);
  }

  switch (mimeType) {
    case "image/png": {
      if (!hasPngMagic(bytes)) {
        return invalidImage("The declared image/png type does not match the image magic bytes.");
      }
      const sanitized = sanitizePng(bytes);
      if (!sanitized.ok) {
        return sanitized;
      }
      return ok(sanitized.value.toString("base64"));
    }
    case "image/jpeg": {
      if (!hasJpegMagic(bytes)) {
        return invalidImage("The declared image/jpeg type does not match the image magic bytes.");
      }
      const sanitized = sanitizeJpeg(bytes);
      if (!sanitized.ok) {
        return sanitized;
      }
      return ok(sanitized.value.toString("base64"));
    }
    case "image/webp": {
      if (!hasWebpMagic(bytes)) {
        return invalidImage("The declared image/webp type does not match the image magic bytes.");
      }
      const sanitized = sanitizeWebp(bytes);
      if (!sanitized.ok) {
        return sanitized;
      }
      return ok(sanitized.value.toString("base64"));
    }
    default:
      return invalidImage("Unsupported image type; use image/png, image/jpeg or image/webp.");
  }
}

function sanitizePng(bytes: Buffer): Result<Buffer, VisionError> {
  const output: Buffer[] = [bytes.subarray(0, PNG_SIGNATURE.length)];
  let offset = PNG_SIGNATURE.length;
  let sawHeader = false;
  let sawEnd = false;

  while (offset + 8 <= bytes.length) {
    const length = bytes.readUInt32BE(offset);
    const type = bytes.toString("ascii", offset + 4, offset + 8);
    const total = 12 + length;

    if (offset + total > bytes.length) {
      return invalidImage("The PNG payload is truncated.");
    }

    if (!sawHeader) {
      if (type !== "IHDR") {
        return invalidImage("The PNG payload does not start with an IHDR chunk.");
      }
      sawHeader = true;
    }

    if (!REMOVED_PNG_CHUNKS.has(type)) {
      output.push(bytes.subarray(offset, offset + total));
    }
    offset += total;

    if (type === "IEND") {
      sawEnd = true;
      break;
    }
  }

  if (!sawHeader || !sawEnd) {
    return invalidImage("The PNG payload is truncated or missing IEND.");
  }

  return ok(Buffer.concat(output));
}

function sanitizeJpeg(bytes: Buffer): Result<Buffer, VisionError> {
  const output: Buffer[] = [bytes.subarray(0, 2)];
  let offset = 2;
  let sawEnd = false;

  while (offset < bytes.length) {
    if (bytes[offset] !== 0xff) {
      return invalidImage("The JPEG payload has an invalid segment marker.");
    }

    const markerStart = offset;
    while (offset < bytes.length && bytes[offset] === 0xff) {
      offset += 1;
    }
    if (offset >= bytes.length) {
      return invalidImage("The JPEG payload is truncated.");
    }

    const marker = bytes[offset];
    if (marker === undefined) {
      return invalidImage("The JPEG payload is truncated.");
    }
    offset += 1;

    if (marker === 0xd9) {
      output.push(bytes.subarray(markerStart, offset));
      sawEnd = true;
      break;
    }
    if (marker === 0x00 || marker === 0xd8) {
      return invalidImage("The JPEG payload has an invalid segment marker.");
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      output.push(bytes.subarray(markerStart, offset));
      continue;
    }

    if (offset + 2 > bytes.length) {
      return invalidImage("The JPEG payload is truncated.");
    }
    const length = bytes.readUInt16BE(offset);
    if (length < 2 || offset + length > bytes.length) {
      return invalidImage("The JPEG payload has an invalid segment length.");
    }
    const segmentEnd = offset + length;

    // Keep only structural markers. Every APPn and COM is metadata and may
    // carry arbitrary text, so the policy is a strict allowlist, not a denylist.
    if (isKeptJpegMarker(marker)) {
      output.push(bytes.subarray(markerStart, segmentEnd));
    }
    offset = segmentEnd;

    if (marker === 0xda) {
      const dataStart = offset;
      while (offset < bytes.length) {
        if (bytes[offset] !== 0xff) {
          offset += 1;
          continue;
        }

        let probe = offset + 1;
        while (probe < bytes.length && bytes[probe] === 0xff) {
          probe += 1;
        }
        if (probe >= bytes.length) {
          return invalidImage("The JPEG payload is truncated.");
        }

        const next = bytes[probe];
        if (next === undefined) {
          return invalidImage("The JPEG payload is truncated.");
        }
        if (next === 0x00 || (next >= 0xd0 && next <= 0xd7)) {
          offset = probe + 1;
          continue;
        }

        break;
      }
      output.push(bytes.subarray(dataStart, offset));
    }
  }

  if (!sawEnd) {
    return invalidImage("The JPEG payload is missing its EOI marker.");
  }

  return ok(Buffer.concat(output));
}

function isKeptJpegMarker(marker: number): boolean {
  // TEM, RSTn, SOI/EOI, SOS, DQT, DNL, DRI, DHP, EXP.
  if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd9)) {
    return true;
  }
  if (marker === 0xda || marker === 0xdb || (marker >= 0xdc && marker <= 0xdf)) {
    return true;
  }
  // SOF0-SOF15, DHT and DAC; 0xC8 (JPG) is reserved and not kept.
  return marker >= 0xc0 && marker <= 0xcf && marker !== 0xc8;
}

function sanitizeWebp(bytes: Buffer): Result<Buffer, VisionError> {
  if (bytes.length < 12) {
    return invalidImage("The WebP payload is truncated.");
  }

  const riffSize = bytes.readUInt32LE(4);
  const riffEnd = 8 + riffSize;
  if (riffEnd < 12 || riffEnd > bytes.length) {
    return invalidImage("The WebP payload has an invalid RIFF size.");
  }

  const chunks: Buffer[] = [];
  let offset = 12;
  let hasImageChunk = false;

  while (offset + 8 <= riffEnd) {
    const type = bytes.toString("ascii", offset, offset + 4);
    const size = bytes.readUInt32LE(offset + 4);
    const paddedSize = size + (size % 2);
    const total = 8 + paddedSize;

    if (offset + total > riffEnd) {
      return invalidImage("The WebP payload is truncated.");
    }

    if (type !== "EXIF" && type !== "XMP ") {
      chunks.push(bytes.subarray(offset, offset + total));
      if (
        type === "VP8 " ||
        type === "VP8L" ||
        type === "VP8X" ||
        type === "ANIM" ||
        type === "ANMF"
      ) {
        hasImageChunk = true;
      }
    }

    offset += total;
  }

  if (offset !== riffEnd) {
    return invalidImage("The WebP payload has a truncated chunk.");
  }
  if (!hasImageChunk) {
    return invalidImage("The WebP payload has no image chunk after sanitization.");
  }

  const body = Buffer.concat(chunks);
  const output = Buffer.alloc(12 + body.length);
  output.write("RIFF", 0, "ascii");
  output.writeUInt32LE(4 + body.length, 4);
  output.write("WEBP", 8, "ascii");
  body.copy(output, 12);
  return ok(output);
}

function hasPngMagic(bytes: Buffer): boolean {
  return (
    bytes.length >= PNG_SIGNATURE.length &&
    bytes.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)
  );
}

function hasJpegMagic(bytes: Buffer): boolean {
  return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}

function hasWebpMagic(bytes: Buffer): boolean {
  return (
    bytes.length >= 12 &&
    bytes.toString("ascii", 0, 4) === "RIFF" &&
    bytes.toString("ascii", 8, 12) === "WEBP"
  );
}

function invalidImage(message: string): Result<never, VisionError> {
  return fail({ kind: "parse", message });
}
