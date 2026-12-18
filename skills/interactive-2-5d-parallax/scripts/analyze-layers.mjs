#!/usr/bin/env node

/**
 * 2.5D Parallax Asset Forensic Analyzer v4.5
 * 7D Computer Vision Engine: Full PNG Scanlines + 64x64 Occlusion Matrix + Speck/Watermark Guard
 *
 * Capabilities:
 * - Full PNG Scanline Unfiltering (None, Sub, Up, Average, Paeth) across RGBA, Grayscale+Alpha, RGB, Palette, and Adam7.
 * - Exported `decodePngRgba` / `encodePngRgba` primitives shared with `split-components.mjs`.
 * - Normalized numeric prefix ranking (`n / maxNumPrefix`) so packs with >= 8 layers never saturate or invert.
 * - Border-verified CORNER_VIGNETTE + strict rigid mineral/architectural/FX compliance exclusions.
 * - Hollow-safe 64x64 alpha occupancy occlusion matrix + connected-component clustering (`packArchetype`).
 * - Corner-speck AI watermark detector (`trimmedBbox` + `cornerSpecks`) + auto `suggestedStage` layout for prop kits.
 * - Dual-Canvas Stacked Composite Inspector in `--qa-html`.
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

function paethPredictor(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function unfilterScanlines(inflated, width, height, channels, bitDepth, startOffset = 0) {
  const rowBytes = Math.ceil((width * channels * bitDepth) / 8);
  const bpp = Math.max(1, Math.floor((channels * bitDepth) / 8));
  const needed = height * (1 + rowBytes);
  if (startOffset + needed > inflated.length) {
    return null;
  }

  const out = Buffer.alloc(height * rowBytes);
  let inOffset = startOffset;

  for (let y = 0; y < height; y++) {
    const filter = inflated[inOffset++];
    const rowStart = y * rowBytes;
    const prevRowStart = (y - 1) * rowBytes;

    for (let x = 0; x < rowBytes; x++) {
      const raw = inflated[inOffset++];
      const left = x >= bpp ? out[rowStart + x - bpp] : 0;
      const up = y > 0 ? out[prevRowStart + x] : 0;
      const upleft = y > 0 && x >= bpp ? out[prevRowStart + x - bpp] : 0;

      let val = raw;
      if (filter === 1) val = (raw + left) & 0xff;
      else if (filter === 2) val = (raw + up) & 0xff;
      else if (filter === 3) val = (raw + ((left + up) >> 1)) & 0xff;
      else if (filter === 4) val = (raw + paethPredictor(left, up, upleft)) & 0xff;

      out[rowStart + x] = val;
    }
  }
  return { data: out, rowBytes, nextOffset: inOffset };
}

function unfilterScanlinesAdam7(inflated, width, height, channels, bitDepth) {
  const startRow = [0, 0, 4, 0, 2, 0, 1];
  const rowInc = [8, 8, 8, 4, 4, 2, 2];
  const startCol = [0, 4, 0, 2, 0, 1, 0];
  const colInc = [8, 8, 4, 4, 2, 2, 1];
  const fullRowBytes = Math.ceil((width * channels * bitDepth) / 8);
  const out = Buffer.alloc(height * fullRowBytes);
  let offset = 0;

  for (let pass = 0; pass < 7; pass++) {
    const passW = Math.ceil((width - startCol[pass]) / colInc[pass]);
    const passH = Math.ceil((height - startRow[pass]) / rowInc[pass]);
    if (passW <= 0 || passH <= 0) continue;

    const passRes = unfilterScanlines(inflated, passW, passH, channels, bitDepth, offset);
    if (!passRes) return null;
    offset = passRes.nextOffset;

    if (bitDepth >= 8) {
      const sampleBytes = (channels * bitDepth) / 8;
      for (let py = 0; py < passH; py++) {
        const yFull = startRow[pass] + py * rowInc[pass];
        const passRowStart = py * passRes.rowBytes;
        const fullRowStart = yFull * fullRowBytes;
        for (let px = 0; px < passW; px++) {
          const xFull = startCol[pass] + px * colInc[pass];
          passRes.data.copy(out, fullRowStart + xFull * sampleBytes, passRowStart + px * sampleBytes, passRowStart + (px + 1) * sampleBytes);
        }
      }
    } else {
      const mask = (1 << bitDepth) - 1;
      const perByte = 8 / bitDepth;
      for (let py = 0; py < passH; py++) {
        const yFull = startRow[pass] + py * rowInc[pass];
        const passRowStart = py * passRes.rowBytes;
        const fullRowStart = yFull * fullRowBytes;
        for (let px = 0; px < passW; px++) {
          const xFull = startCol[pass] + px * colInc[pass];
          const srcByte = passRes.data[passRowStart + Math.floor(px / perByte)];
          const srcShift = (perByte - 1 - (px % perByte)) * bitDepth;
          const sample = (srcByte >> srcShift) & mask;
          const dstShift = (perByte - 1 - (xFull % perByte)) * bitDepth;
          out[fullRowStart + Math.floor(xFull / perByte)] |= sample << dstShift;
        }
      }
    }
  }
  return { data: out, rowBytes: fullRowBytes };
}

const MAX_PNG_DIM = 8192;
const MAX_PNG_PIXELS = 33554432; // 8192 * 4096 (~128 MiB RGBA max)
const MAX_DIR_IMAGES = 128;

export function assertRegularFileNoSymlink(filePath) {
  const st = fs.lstatSync(filePath);
  if (st.isSymbolicLink() || !st.isFile()) {
    throw new Error(`Refusing non-regular or symlinked file: ${path.basename(filePath)}`);
  }
  return st;
}

export function safeWriteFileNoFollow(targetPath, data, encoding = 'utf8') {
  const abs = path.resolve(targetPath);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  if (fs.existsSync(abs)) {
    const st = fs.lstatSync(abs);
    if (st.isSymbolicLink() || !st.isFile()) {
      throw new Error(`Refusing to overwrite symlink or non-regular file: ${path.basename(abs)}`);
    }
  }
  fs.writeFileSync(abs, data, encoding);
  return abs;
}

function maxExpectedPngInflatedBytes(width, height, channels, bitDepth, interlace) {
  const bitsPerPx = channels * bitDepth;
  if (interlace === 0) {
    return height * (1 + Math.ceil((width * bitsPerPx) / 8));
  }
  const startRow = [0, 0, 4, 0, 2, 0, 1];
  const stepRow = [8, 8, 8, 4, 4, 2, 2];
  const startCol = [0, 4, 0, 2, 0, 1, 0];
  const stepCol = [8, 8, 4, 4, 2, 2, 1];
  let total = 0;
  for (let p = 0; p < 7; p++) {
    const pw = width > startCol[p] ? Math.ceil((width - startCol[p]) / stepCol[p]) : 0;
    const ph = height > startRow[p] ? Math.ceil((height - startRow[p]) / stepRow[p]) : 0;
    if (pw > 0 && ph > 0) {
      total += ph * (1 + Math.ceil((pw * bitsPerPx) / 8));
    }
  }
  return total;
}

/**
 * Decodes an in-memory PNG Buffer into tight 8-bit RGBA Uint8Array { width, height, rgba } or null if non-PNG/corrupt.
 */
export function decodePngRgbaFromBuffer(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 24 || buf[0] !== 0x89 || buf[1] !== 0x50 || buf[2] !== 0x4e || buf[3] !== 0x47) {
    return null;
  }

  let offset = 8;
  let ihdr = null;
  const idatChunks = [];
  let plte = null;
  let trns = null;

  while (offset + 12 <= buf.length) {
    const len = buf.readUInt32BE(offset);
    const type = buf.toString('ascii', offset + 4, offset + 8);
    if (offset + 12 + len > buf.length) break;
    const data = buf.subarray(offset + 8, offset + 8 + len);
    offset += 12 + len;

    if (type === 'IHDR') {
      if (len !== 13 || data.length < 13) return null;
      ihdr = {
        width: data.readUInt32BE(0),
        height: data.readUInt32BE(4),
        bitDepth: data.readUInt8(8),
        colorType: data.readUInt8(9),
        interlace: data.readUInt8(12),
      };
    } else if (type === 'PLTE') {
      plte = data;
    } else if (type === 'tRNS') {
      trns = data;
    } else if (type === 'IDAT') {
      idatChunks.push(data);
    } else if (type === 'IEND') {
      break;
    }
  }
  if (!ihdr) return null;

  const { width, height, bitDepth, colorType, interlace } = ihdr;
  if (
    width < 1 || height < 1 ||
    width > MAX_PNG_DIM || height > MAX_PNG_DIM ||
    width * height > MAX_PNG_PIXELS ||
    ![1, 2, 4, 8, 16].includes(bitDepth) ||
    ![0, 2, 3, 4, 6].includes(colorType) ||
    (interlace !== 0 && interlace !== 1)
  ) {
    return { width, height, rgba: null, decodeFailed: true };
  }

  const rgba = new Uint8Array(width * height * 4);

  try {
    const channels = colorType === 6 ? 4 : colorType === 4 ? 2 : colorType === 2 ? 3 : 1;
    const maxOutputLength = maxExpectedPngInflatedBytes(width, height, channels, bitDepth, interlace);
    if (maxOutputLength <= 0 || maxOutputLength > MAX_PNG_PIXELS * 8 + MAX_PNG_DIM * 8) {
      return { width, height, rgba: null, decodeFailed: true };
    }
    const inflated = zlib.inflateSync(Buffer.concat(idatChunks), { maxOutputLength });
    let unfiltered = null;
    if (interlace === 0) {
      unfiltered = unfilterScanlines(inflated, width, height, channels, bitDepth);
    } else if (interlace === 1) {
      unfiltered = unfilterScanlinesAdam7(inflated, width, height, channels, bitDepth);
    }
    if (!unfiltered?.data) return { width, height, rgba: null, decodeFailed: true };
    const raw = unfiltered.data;
    const rowBytes = unfiltered.rowBytes;

    if (colorType === 6) {
      const step = bitDepth === 16 ? 2 : 1;
      for (let i = 0, p = 0; p < width * height; p++, i += 4 * step) {
        rgba[p * 4] = raw[i];
        rgba[p * 4 + 1] = raw[i + step];
        rgba[p * 4 + 2] = raw[i + 2 * step];
        rgba[p * 4 + 3] = raw[i + 3 * step];
      }
    } else if (colorType === 4) {
      const step = bitDepth === 16 ? 2 : 1;
      for (let i = 0, p = 0; p < width * height; p++, i += 2 * step) {
        const v = raw[i];
        rgba[p * 4] = v;
        rgba[p * 4 + 1] = v;
        rgba[p * 4 + 2] = v;
        rgba[p * 4 + 3] = raw[i + step];
      }
    } else if (colorType === 2) {
      const step = bitDepth === 16 ? 2 : 1;
      for (let i = 0, p = 0; p < width * height; p++, i += 3 * step) {
        rgba[p * 4] = raw[i];
        rgba[p * 4 + 1] = raw[i + step];
        rgba[p * 4 + 2] = raw[i + 2 * step];
        rgba[p * 4 + 3] = 255;
      }
    } else if (colorType === 3 && (bitDepth === 8 || bitDepth === 4 || bitDepth === 2 || bitDepth === 1)) {
      const mask = (1 << bitDepth) - 1;
      const perByte = 8 / bitDepth;
      for (let y = 0; y < height; y++) {
        const rowStart = y * rowBytes;
        for (let x = 0; x < width; x++) {
          const idx = bitDepth === 8
            ? raw[rowStart + x]
            : (raw[rowStart + Math.floor(x / perByte)] >> ((perByte - 1 - (x % perByte)) * bitDepth)) & mask;
          const p = (y * width + x) * 4;
          rgba[p] = plte && idx * 3 + 2 < plte.length ? plte[idx * 3] : 128;
          rgba[p + 1] = plte && idx * 3 + 2 < plte.length ? plte[idx * 3 + 1] : 128;
          rgba[p + 2] = plte && idx * 3 + 2 < plte.length ? plte[idx * 3 + 2] : 128;
          rgba[p + 3] = trns && idx < trns.length ? trns[idx] : 255;
        }
      }
    } else if (colorType === 0 && (bitDepth === 16 || bitDepth === 8 || bitDepth === 4 || bitDepth === 2 || bitDepth === 1)) {
      const mask = (1 << bitDepth) - 1;
      const perByte = bitDepth < 8 ? 8 / bitDepth : 1;
      const step = bitDepth === 16 ? 2 : 1;
      for (let y = 0; y < height; y++) {
        const rowStart = y * rowBytes;
        for (let x = 0; x < width; x++) {
          const v = bitDepth >= 8
            ? raw[rowStart + x * step]
            : Math.round((((raw[rowStart + Math.floor(x / perByte)] >> ((perByte - 1 - (x % perByte)) * bitDepth)) & mask) / mask) * 255);
          const p = (y * width + x) * 4;
          rgba[p] = v;
          rgba[p + 1] = v;
          rgba[p + 2] = v;
          rgba[p + 3] = 255;
        }
      }
    } else {
      return { width, height, rgba: null, decodeFailed: true };
    }
    return { width, height, rgba, decodeFailed: false };
  } catch {
    return { width, height, rgba: null, decodeFailed: true };
  }
}

export function decodePngRgba(filePath) {
  assertRegularFileNoSymlink(filePath);
  return decodePngRgbaFromBuffer(fs.readFileSync(filePath));
}

const PNG_CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32Png(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = PNG_CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makePngChunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 4, 'ascii');
  data.copy(out, 8);
  out.writeUInt32BE(crc32Png(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

/**
 * Encodes a flat 8-bit RGBA Uint8Array/Buffer into a valid RGBA PNG Buffer.
 */
export function encodePngRgba(width, height, rgba) {
  const rowBytes = width * 4;
  const raw = Buffer.alloc(height * (1 + rowBytes));
  for (let y = 0; y < height; y++) {
    const srcOff = y * rowBytes;
    const dstOff = y * (1 + rowBytes);
    raw[dstOff] = 1; // Sub filter compresses crisp RGBA graphics well
    for (let x = 0; x < rowBytes; x++) {
      const left = x >= 4 ? rgba[srcOff + x - 4] : 0;
      raw[dstOff + 1 + x] = (rgba[srcOff + x] - left) & 0xff;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const idat = zlib.deflateSync(raw, { level: 6 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    makePngChunk('IHDR', ihdr),
    makePngChunk('IDAT', idat),
    makePngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function parseJpegDimensions(buf) {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let i = 2;
  while (i + 4 <= buf.length) {
    if (buf[i] !== 0xff) {
      i++;
      continue;
    }
    while (i < buf.length && buf[i] === 0xff) i++;
    if (i >= buf.length) break;
    const marker = buf[i++];
    if (marker === 0x00 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd9)) continue;
    if (i + 2 > buf.length) break;
    const segLen = buf.readUInt16BE(i);
    if (segLen < 2 || i + segLen > buf.length) break;
    const isSof =
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf);
    if (isSof && segLen >= 7) {
      return {
        width: buf.readUInt16BE(i + 5),
        height: buf.readUInt16BE(i + 3),
        hasAlpha: false,
        format: 'jpeg',
      };
    }
    i += segLen;
  }
  return null;
}

function parseWebpDimensions(buf) {
  if (buf.length < 30 || buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WEBP') {
    return null;
  }
  let offset = 12;
  while (offset + 8 <= buf.length) {
    const chunkId = buf.toString('ascii', offset, offset + 4);
    const chunkSize = buf.readUInt32LE(offset + 4);
    const dataStart = offset + 8;
    if (chunkId === 'VP8 ' && dataStart + 10 <= buf.length) {
      if (buf[dataStart + 3] === 0x9d && buf[dataStart + 4] === 0x01 && buf[dataStart + 5] === 0x2a) {
        return {
          width: buf.readUInt16LE(dataStart + 6) & 0x3fff,
          height: buf.readUInt16LE(dataStart + 8) & 0x3fff,
          hasAlpha: false,
          format: 'webp',
        };
      }
    } else if (chunkId === 'VP8L' && dataStart + 5 <= buf.length) {
      if (buf[dataStart] === 0x2f) {
        const bits = buf.readUInt32LE(dataStart + 1);
        return {
          width: (bits & 0x3fff) + 1,
          height: ((bits >> 14) & 0x3fff) + 1,
          hasAlpha: Boolean((bits >> 28) & 1),
          format: 'webp',
        };
      }
    } else if (chunkId === 'VP8X' && dataStart + 10 <= buf.length) {
      const flags = buf[dataStart];
      return {
        width: buf.readUIntLE(dataStart + 4, 3) + 1,
        height: buf.readUIntLE(dataStart + 7, 3) + 1,
        hasAlpha: Boolean(flags & 0x10),
        format: 'webp',
      };
    }
    offset = dataStart + chunkSize + (chunkSize & 1);
  }
  return null;
}

function rgbToHex(r, g, b) {
  const toHex = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

/**
 * Connected-component cluster extractor on a 128x128 downsampled binary mask
 * with optional proximity dilation so shattered parts/gears stay attached to parent objects
 * while separated AI corner watermarks & independent sheet props are cleanly identified.
 */
function analyzeGridClusters(rgba, width, height, gridN = 128, dilateRadius = 1) {
  const totalGrid = gridN * gridN;
  const solid = new Uint8Array(totalGrid);
  const pixelCounts = new Uint32Array(totalGrid);

  for (let gy = 0; gy < gridN; gy++) {
    const y0 = Math.floor((gy / gridN) * height);
    const y1 = Math.max(y0 + 1, Math.floor(((gy + 1) / gridN) * height));
    const stepY = Math.max(1, Math.floor((y1 - y0) / 4));
    for (let gx = 0; gx < gridN; gx++) {
      const x0 = Math.floor((gx / gridN) * width);
      const x1 = Math.max(x0 + 1, Math.floor(((gx + 1) / gridN) * width));
      const stepX = Math.max(1, Math.floor((x1 - x0) / 4));
      let hits = 0;
      let samples = 0;
      for (let y = y0; y < y1; y += stepY) {
        for (let x = x0; x < x1; x += stepX) {
          samples++;
          if (rgba[(y * width + x) * 4 + 3] > 32) hits++;
        }
      }
      if (hits > 0 && hits / Math.max(1, samples) >= 0.08) {
        solid[gy * gridN + gx] = 1;
        pixelCounts[gy * gridN + gx] = hits;
      }
    }
  }

  // Raw (undilated) components to detect tiny isolated corner-watermark specks
  const rawVisited = new Uint8Array(totalGrid);
  const rawClusters = [];
  const queue = new Int32Array(totalGrid);
  for (let i = 0; i < totalGrid; i++) {
    if (!solid[i] || rawVisited[i]) continue;
    let qh = 0;
    let qt = 0;
    queue[qt++] = i;
    rawVisited[i] = 1;
    let minX = gridN, maxX = 0, minY = gridN, maxY = 0, cells = 0, weight = 0;
    while (qh < qt) {
      const idx = queue[qh++];
      const x = idx % gridN;
      const y = (idx / gridN) | 0;
      cells++;
      weight += pixelCounts[idx] || 1;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= gridN) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= gridN) continue;
          const nIdx = ny * gridN + nx;
          if (solid[nIdx] && !rawVisited[nIdx]) {
            rawVisited[nIdx] = 1;
            queue[qt++] = nIdx;
          }
        }
      }
    }
    rawClusters.push({
      cells,
      weight,
      cx: ((minX + maxX + 1) * 0.5) / gridN,
      cy: ((minY + maxY + 1) * 0.5) / gridN,
      normBox: [
        parseFloat((minX / gridN).toFixed(3)),
        parseFloat((minY / gridN).toFixed(3)),
        parseFloat(((maxX + 1) / gridN).toFixed(3)),
        parseFloat(((maxY + 1) / gridN).toFixed(3)),
      ],
    });
  }

  const totalSolidCells = rawClusters.reduce((s, c) => s + c.cells, 0) || 1;
  const cornerSpecks = [];
  const majorRaw = rawClusters.filter((c) => c.cells >= Math.max(8, totalSolidCells * 0.015));

  for (const c of rawClusters) {
    const areaFrac = c.cells / totalGrid;
    const isTiny = areaFrac <= 0.0022 && c.cells <= 28;
    const inCornerZone =
      (c.cx > 0.84 || c.cx < 0.16) && (c.cy > 0.84 || c.cy < 0.16);
    if (!isTiny || !inCornerZone || majorRaw.length === 0) continue;

    // Confirm isolated from every major body by > 6% normalized gap
    let minGap = 999;
    for (const m of majorRaw) {
      const gx = Math.max(0, m.normBox[0] - c.normBox[2], c.normBox[0] - m.normBox[2]);
      const gy = Math.max(0, m.normBox[1] - c.normBox[3], c.normBox[1] - m.normBox[3]);
      minGap = Math.min(minGap, Math.hypot(gx, gy));
    }
    if (minGap > 0.06) {
      const corner = `${c.cy > 0.5 ? 'bottom' : 'top'}-${c.cx > 0.5 ? 'right' : 'left'}`;
      cornerSpecks.push({ corner, normBox: c.normBox, cells: c.cells });
    }
  }

  // Build speck-excluded solid mask + dilated cluster mask to count true distinct visual props
  const cleanSolid = new Uint8Array(solid);
  for (const sp of cornerSpecks) {
    const x0 = Math.max(0, Math.floor(sp.normBox[0] * gridN) - 1);
    const y0 = Math.max(0, Math.floor(sp.normBox[1] * gridN) - 1);
    const x1 = Math.min(gridN - 1, Math.ceil(sp.normBox[2] * gridN) + 1);
    const y1 = Math.min(gridN - 1, Math.ceil(sp.normBox[3] * gridN) + 1);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) cleanSolid[y * gridN + x] = 0;
    }
  }

  const dilated = new Uint8Array(totalGrid);
  for (let y = 0; y < gridN; y++) {
    for (let x = 0; x < gridN; x++) {
      if (!cleanSolid[y * gridN + x]) continue;
      for (let dy = -dilateRadius; dy <= dilateRadius; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= gridN) continue;
        for (let dx = -dilateRadius; dx <= dilateRadius; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= gridN) continue;
          dilated[ny * gridN + nx] = 1;
        }
      }
    }
  }

  const dilVisited = new Uint8Array(totalGrid);
  const majorGroups = [];
  for (let i = 0; i < totalGrid; i++) {
    if (!dilated[i] || dilVisited[i]) continue;
    let qh = 0, qt = 0;
    queue[qt++] = i;
    dilVisited[i] = 1;
    let origCells = 0, minX = gridN, maxX = 0, minY = gridN, maxY = 0;
    while (qh < qt) {
      const idx = queue[qh++];
      const x = idx % gridN;
      const y = (idx / gridN) | 0;
      if (cleanSolid[idx]) {
        origCells++;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= gridN) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= gridN) continue;
          const nIdx = ny * gridN + nx;
          if (dilated[nIdx] && !dilVisited[nIdx]) {
            dilVisited[nIdx] = 1;
            queue[qt++] = nIdx;
          }
        }
      }
    }
    if (origCells >= Math.max(12, totalSolidCells * 0.025)) {
      majorGroups.push({
        cells: origCells,
        cx: parseFloat((((minX + maxX + 1) * 0.5) / gridN).toFixed(3)),
        cy: parseFloat((((minY + maxY + 1) * 0.5) / gridN).toFixed(3)),
        normBox: [
          parseFloat((minX / gridN).toFixed(3)),
          parseFloat((minY / gridN).toFixed(3)),
          parseFloat(((maxX + 1) / gridN).toFixed(3)),
          parseFloat(((maxY + 1) / gridN).toFixed(3)),
        ],
      });
    }
  }

  return { cornerSpecks, componentCount: majorGroups.length, componentBoxes: majorGroups };
}

/**
 * Downsampled 64x64 boolean occupancy mask for hollow-safe inter-layer occlusion measurement.
 */
function buildOccupancyMask64(rgba, width, height, speckBoxes = []) {
  const N = 64;
  const mask = new Uint8Array(N * N);
  for (let gy = 0; gy < N; gy++) {
    const ny = (gy + 0.5) / N;
    const py = Math.min(height - 1, Math.floor((gy / N) * height));
    const py1 = Math.min(height, Math.max(py + 1, Math.floor(((gy + 1) / N) * height)));
    const stepY = Math.max(1, Math.floor((py1 - py) / 3));
    for (let gx = 0; gx < N; gx++) {
      const nx = (gx + 0.5) / N;
      if (speckBoxes.some((b) => nx >= b[0] - 0.01 && nx <= b[2] + 0.01 && ny >= b[1] - 0.01 && ny <= b[3] + 0.01)) {
        continue;
      }
      const px = Math.min(width - 1, Math.floor((gx / N) * width));
      const px1 = Math.min(width, Math.max(px + 1, Math.floor(((gx + 1) / N) * width)));
      const stepX = Math.max(1, Math.floor((px1 - px) / 3));
      let opaque = false;
      for (let y = py; y < py1 && !opaque; y += stepY) {
        for (let x = px; x < px1; x += stepX) {
          if (rgba[(y * width + x) * 4 + 3] > 28) {
            opaque = true;
            break;
          }
        }
      }
      if (opaque) mask[gy * N + gx] = 1;
    }
  }
  return mask;
}

/**
 * Analyzes an image asset to extract geometry, alpha topology, baked shadows,
 * watermark specks, connected component clustering, and normalized depth ranking.
 */
function analyzePngFile(filePath, fileIndex = 0, totalFiles = 1, maxNumPrefix = 1) {
  assertRegularFileNoSymlink(filePath);
  const buf = fs.readFileSync(filePath);
  const baseName = path.basename(filePath);
  const filename = baseName.toLowerCase();

  const isBackdropName = /(?:^|[_\-\s])(bg|backdrop|sky|horizon|background\d*)(?:[_\-\s.]|$)/i.test(filename) || filename.startsWith('00_');
  const isFgPrefix = /(?:^|[_\-])fg(?:[_\-.]|$)/i.test(filename);
  const isExplicitVignette = /(vignette|canopy|overhang|leaves|vines|branch(?:es)?)/i.test(filename);
  const isForegroundName = /(fore|front|bank|ground|grass|balustrade|rail|debris)/i.test(filename);
  const isHeroName = /(hero|tower|cabin|watchtower|character|landmark|castle|house|lens|telescope|astrolabe|observatory|dome|portal|relic|artifact|statue|crystal|mech|ship|lantern|altar|shrine|monolith)/i.test(filename);
  const isFxSparseName = /(dust|spark|sparks|ember|embers|mote|motes|particle|particles|bokeh|orb|orbs|halo|glow|mist|fog|cloud|clouds|rain|snow|vignette)/i.test(filename);
  const isCloudName = /(cloud|clouds|mist|fog|smoke|steam)/i.test(filename);
  const isFoliage = /(?:^|[_\-\s]|(?=[A-Z]))(trees?|pines?|grove|leaf|leaves|branch(?:es)?|foliage|bush(?:es)?|shrubs?|vines?|grass|moss)/i.test(baseName);
  const isClothName = /(cloth|fabric|banner|flag|scarf|cape|cloak|sail|curtain|ribbon|parchment|scroll)/i.test(filename);
  const hasRigidStructure = /(tower|watchtower|cabin|house|castle|pole|wire|rock|mountain|muntain|ridge|hill|bank|stone|brick|marble|balustrade|rail(?:ing)?|column|pillar|debris|rubble|arch(?:way)?|stair|dome|brass|copper|metal|lens|astrolabe|telescope|statue|artifact|relic|orb|orbs|sphere|dust|spark|sparks|ember|mote|chart|sword|katana|blade|handle|hilt|(?:^|[_\-\s])ground(?:[_\-\s.]|$))/i.test(filename);

  const numPrefix = filename.match(/^(\d{1,3})[_\-\s]/);
  const normPrefix = numPrefix
    ? Math.max(0.02, Math.min(0.98, parseInt(numPrefix[1], 10) / Math.max(1, maxNumPrefix)))
    : null;

  const decoded = decodePngRgbaFromBuffer(buf);
  if (!decoded) {
    const headerMeta = parseJpegDimensions(buf) || parseWebpDimensions(buf);
    const width = headerMeta?.width || 1920;
    const height = headerMeta?.height || 1080;
    const hasAlpha = Boolean(headerMeta?.hasAlpha);
    const format = headerMeta?.format || 'unknown';

    if (!headerMeta) {
      process.stderr.write(`[2.5D Parallax] Warning: Could not parse header dimensions for "${baseName}". Using 1920x1080 fallback.\n`);
    } else {
      process.stderr.write(`[2.5D Parallax] Info: "${baseName}" (${format.toUpperCase()} ${width}x${height}) uses header-only geometry metrics (alpha=${hasAlpha ? 'present' : 'opaque'}).\n`);
    }

    let fallbackScore = totalFiles > 1 ? 0.12 + (fileIndex / (totalFiles - 1)) * 0.72 : 0.05;
    if (isBackdropName || !hasAlpha) fallbackScore = 0.04;
    if (isCloudName) fallbackScore = 0.30;
    if (isHeroName) fallbackScore = 0.72;
    if (isForegroundName || isFgPrefix || isExplicitVignette) fallbackScore = 0.90;
    if (normPrefix !== null) fallbackScore = isBackdropName && normPrefix <= 0.15 ? 0.04 : normPrefix;

    const edgeTopology = isExplicitVignette
      ? 'CORNER_VIGNETTE'
      : hasAlpha
      ? 'FLOATING_CUTOUT'
      : 'FULL_WIDTH_TERRAIN';

    return {
      file: baseName,
      width,
      height,
      resolution: `${width}x${height}`,
      aspect: parseFloat((width / Math.max(1, height)).toFixed(3)),
      isPixelArt: width <= 800 && height <= 600,
      pixelScan: headerMeta ? `header-only (${format})` : 'fallback',
      alphaCoverage: hasAlpha ? 'Unknown (WebP)' : '100.0%',
      alphaCovNum: hasAlpha ? 0.5 : 1.0,
      centerX: 0.5,
      centerY: 0.5,
      focusY: 0.5,
      depthScore: parseFloat(fallbackScore.toFixed(3)),
      materialRole: isCloudName ? 'FLUID_AMBIENT' : isFoliage && !hasRigidStructure ? 'ORGANIC_COMPLIANT' : 'RIGID_STATIC',
      edgeTopology,
      cornerAnchor: isExplicitVignette ? 'top' : null,
      swayPivot: isExplicitVignette ? 1.0 : 0.0,
      hasBakedShadow: false,
      wiggle: isFoliage && !hasRigidStructure ? 0.75 : 0.0,
      driftSpeed: isCloudName ? 0.028 : 0.0,
      isHero: isHeroName && !isFxSparseName,
      isFxSparse: isFxSparseName,
      isVignette: isExplicitVignette,
      avgColor: '#1a1917',
      avgLum: 30,
      isBright: false,
      lightBias: 'balanced',
      bbox: `[0..${width - 1}, 0..${height - 1}]`,
      normBbox: [0, 0, 1, 1],
      trimmedBbox: [0, 0, 1, 1],
      cornerSpecks: [],
      componentCount: 1,
      isMultiPropSheet: false,
      rigidBox: null,
      _occMask64: null,
    };
  }

  const { width, height, rgba, decodeFailed } = decoded;
  const totalPixels = width * height;
  let opaquePixels = 0;
  let semiShadowPixels = 0;
  let sumX = 0;
  let sumY = 0;
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let lightBiasX = 0;
  let lightBiasY = 0;
  let topBorderOpaque = 0;
  let bottomBorderOpaque = 0;
  let leftBorderOpaque = 0;
  let rightBorderOpaque = 0;
  let centerOpaque = 0;
  let centerTotal = 0;
  let minX = width, maxX = 0, minY = height, maxY = 0;
  let tMinX = width, tMaxX = 0, tMinY = height, tMaxY = 0;
  let tCount = 0;

  let clusterInfo = { cornerSpecks: [], componentCount: 1, componentBoxes: [] };
  let occMask64 = null;

  if (rgba && !decodeFailed) {
    clusterInfo = analyzeGridClusters(rgba, width, height, 128, 0);
    const speckBoxes = clusterInfo.cornerSpecks.map((s) => s.normBox);
    occMask64 = buildOccupancyMask64(rgba, width, height, speckBoxes);

    const cMinX = Math.floor(width * 0.25);
    const cMaxX = Math.floor(width * 0.75);
    const cMinY = Math.floor(height * 0.25);
    const cMaxY = Math.floor(height * 0.75);
    const halfW = width * 0.5;
    const halfH = height * 0.5;

    for (let y = 0; y < height; y++) {
      const ny = y / Math.max(1, height);
      const inCenterY = y >= cMinY && y <= cMaxY;
      for (let x = 0; x < width; x++) {
        const idx = (y * width + x) * 4;
        const r = rgba[idx];
        const g = rgba[idx + 1];
        const b = rgba[idx + 2];
        const a = rgba[idx + 3];
        const inCenter = inCenterY && x >= cMinX && x <= cMaxX;
        if (inCenter) centerTotal++;

        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        if (a >= 8 && a <= 175 && lum < 110) semiShadowPixels++;

        if (a > 25) {
          opaquePixels++;
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
          if (y < 4) topBorderOpaque++;
          if (y >= height - 4) bottomBorderOpaque++;
          if (x < 4) leftBorderOpaque++;
          if (x >= width - 4) rightBorderOpaque++;
          if (inCenter) centerOpaque++;

          const nx = x / Math.max(1, width);
          const inSpeck = speckBoxes.length > 0 && speckBoxes.some((sb) => nx >= sb[0] - 0.01 && nx <= sb[2] + 0.01 && ny >= sb[1] - 0.01 && ny <= sb[3] + 0.01);
          if (!inSpeck) {
            tCount++;
            sumX += x;
            sumY += y;
            sumR += r;
            sumG += g;
            sumB += b;
            lightBiasX += lum * (x >= halfW ? 1 : -1);
            lightBiasY += lum * (y < halfH ? 1 : -1);
            if (x < tMinX) tMinX = x;
            if (x > tMaxX) tMaxX = x;
            if (y < tMinY) tMinY = y;
            if (y > tMaxY) tMaxY = y;
          }
        }
      }
    }
  } else {
    opaquePixels = totalPixels;
    tCount = totalPixels;
    sumX = (width / 2) * totalPixels;
    sumY = (height / 2) * totalPixels;
    sumR = 128 * totalPixels;
    sumG = 128 * totalPixels;
    sumB = 128 * totalPixels;
    minX = 0; maxX = width - 1; minY = 0; maxY = height - 1;
    tMinX = 0; tMaxX = width - 1; tMinY = 0; tMaxY = height - 1;
  }

  if (opaquePixels === 0) {
    minX = 0; maxX = width - 1; minY = 0; maxY = height - 1;
  }
  if (tCount === 0) {
    tMinX = minX; tMaxX = maxX; tMinY = minY; tMaxY = maxY;
    tCount = Math.max(1, opaquePixels);
  }

  const alphaCoverage = opaquePixels / totalPixels;
  const centerX = (sumX / tCount) / width;
  const centerY = (sumY / tCount) / height;
  const bboxSpanY = Math.max(0.05, (tMaxY - tMinY) / Math.max(1, height));
  const upperSubjectY = (tMinY / Math.max(1, height)) + bboxSpanY * 0.32;
  const focusY =
    alphaCoverage > 0.85 || isBackdropName
      ? 0.5
      : Math.max(0.28, Math.min(0.58, upperSubjectY));
  const avgR = sumR / tCount;
  const avgG = sumG / tCount;
  const avgB = sumB / tCount;
  const avgLum = Math.round(0.299 * avgR + 0.587 * avgG + 0.114 * avgB);
  const avgColor = rgbToHex(avgR, avgG, avgB);

  const topBorderRatio = topBorderOpaque / Math.max(1, width * 4);
  const bottomBorderRatio = bottomBorderOpaque / Math.max(1, width * 4);
  const leftBorderRatio = leftBorderOpaque / Math.max(1, height * 4);
  const rightBorderRatio = rightBorderOpaque / Math.max(1, height * 4);
  const centerFillRatio = centerTotal > 0 ? centerOpaque / centerTotal : 0;

  const normBbox = [
    parseFloat((minX / width).toFixed(3)),
    parseFloat((minY / height).toFixed(3)),
    parseFloat((maxX / width).toFixed(3)),
    parseFloat((maxY / height).toFixed(3)),
  ];
  const trimmedBbox = [
    parseFloat((tMinX / width).toFixed(3)),
    parseFloat((tMinY / height).toFixed(3)),
    parseFloat((tMaxX / width).toFixed(3)),
    parseFloat((tMaxY / height).toFixed(3)),
  ];

  // Border-verified 4-Border Edge Topology Classifier
  const touchesLeft = leftBorderRatio > 0.05 || trimmedBbox[0] < 0.02;
  const touchesRight = rightBorderRatio > 0.05 || trimmedBbox[2] > 0.98;
  const touchesTop = topBorderRatio > 0.06;
  const touchesBottom = bottomBorderRatio > 0.06;
  const hasRealEdgeAnchor = touchesTop || touchesBottom || (touchesLeft && touchesRight);

  const isCloud = isCloudName;
  const isEmpty = !decodeFailed && rgba && opaquePixels === 0;
  const looksLikeCornerVignette =
    !isCloudName &&
    !isBackdropName &&
    !isFxSparseName &&
    !isHeroName &&
    !hasRigidStructure &&
    ((isExplicitVignette && hasRealEdgeAnchor) ||
      (isFgPrefix && touchesTop && centerFillRatio < 0.25 && alphaCoverage < 0.35) ||
      (topBorderRatio > 0.12 && centerFillRatio < 0.08 && alphaCoverage < 0.30));

  let edgeTopology = 'FLOATING_CUTOUT';
  let cornerAnchor = null;

  if (looksLikeCornerVignette) {
    edgeTopology = 'CORNER_VIGNETTE';
    const horiz = touchesLeft && !touchesRight ? '-left' : touchesRight && !touchesLeft ? '-right' : '';
    cornerAnchor = `${touchesTop ? 'top' : touchesBottom ? 'bottom' : 'top'}${horiz}`;
  } else if (
    alphaCoverage > 0.80 ||
    isBackdropName ||
    (touchesLeft && touchesRight) ||
    (touchesBottom && !touchesTop && trimmedBbox[2] - trimmedBbox[0] > 0.65)
  ) {
    edgeTopology = 'FULL_WIDTH_TERRAIN';
    if (touchesBottom && !touchesTop && centerFillRatio < 0.35) {
      cornerAnchor = 'bottom';
    }
  }

  // Pre-Baked Drop Shadow Halo Detection
  const shadowHaloRatio = semiShadowPixels / Math.max(1, opaquePixels);
  const hasBakedShadow =
    alphaCoverage < 0.85 &&
    semiShadowPixels > Math.max(300, totalPixels * 0.0018) &&
    shadowHaloRatio > 0.006;

  const normLBX = lightBiasX / (tCount * 255);
  const normLBY = lightBiasY / (tCount * 255);
  const lightBias =
    Math.abs(normLBX) < 0.08 && Math.abs(normLBY) < 0.08
      ? 'balanced'
      : `${normLBY >= 0 ? 'top' : 'bottom'}-${normLBX >= 0 ? 'right' : 'left'}`;

  let depthScore = 0.5;
  if (alphaCoverage > 0.85 || isBackdropName) {
    depthScore = 0.02;
  } else if (looksLikeCornerVignette) {
    depthScore = normPrefix !== null ? Math.max(0.88, normPrefix) : 0.98;
  } else if (alphaCoverage < 0.08 && centerY < 0.35 && topBorderRatio < 0.02 && !isHeroName && !isFoliage && normPrefix === null) {
    depthScore = 0.05;
  } else {
    let rawScore = (1.0 - alphaCoverage) * 0.35 + centerY * 0.65;

    if (/(far|distant|00_|01_)/i.test(filename)) rawScore = Math.min(rawScore, 0.28);
    if (isCloudName) rawScore = Math.max(0.18, Math.min(0.45, rawScore));
    if (/(mid|hill|ridge|03_)/i.test(filename)) rawScore = Math.max(0.38, Math.min(0.62, rawScore));
    if (isFoliage && !isForegroundName && !looksLikeCornerVignette) rawScore = Math.max(0.58, Math.min(0.75, rawScore));
    if (isHeroName && !isFxSparseName) rawScore = Math.max(0.70, Math.min(0.84, rawScore));
    if (isForegroundName || isFgPrefix) rawScore = Math.max(0.86, Math.min(0.95, rawScore));

    if (normPrefix !== null) {
      // Normalized prefix dominates ties cleanly without saturating above layer 07
      rawScore = rawScore * 0.18 + normPrefix * 0.82;
    }

    depthScore = parseFloat(Math.max(0.06, Math.min(0.99, rawScore)).toFixed(3));
  }

  let materialRole = 'RIGID_STATIC';
  let wiggle = 0.0;
  let swayPivot = 0.0; // 0.0 = bottom root, 1.0 = top ceiling anchor
  let driftSpeed = 0.0;
  let rigidBox = null;

  if (alphaCoverage > 0.85 || isBackdropName) {
    materialRole = 'RIGID_STATIC';
    wiggle = 0.0;
  } else if (isCloudName && !looksLikeCornerVignette) {
    materialRole = 'FLUID_AMBIENT';
    wiggle = 0.0;
    driftSpeed = 0.028;
  } else if (isFoliage && !hasRigidStructure) {
    materialRole = 'ORGANIC_COMPLIANT';
    wiggle = looksLikeCornerVignette ? 0.35 : 0.85;
    swayPivot = touchesTop ? 1.0 : 0.0;
  } else if (isFoliage && hasRigidStructure) {
    materialRole = 'ORGANIC_COMPLIANT';
    wiggle = 0.5;
    swayPivot = touchesTop ? 1.0 : 0.0;
    rigidBox = [0.38, 0.20, 0.62, 0.85];
  } else if (looksLikeCornerVignette && !hasRigidStructure && !isFxSparseName) {
    materialRole = 'ORGANIC_COMPLIANT';
    wiggle = 0.35;
    swayPivot = touchesTop ? 1.0 : 0.0;
  } else if (isClothName && !hasRigidStructure) {
    materialRole = 'ORGANIC_COMPLIANT';
    wiggle = 0.0; // Default cloth flutter uses windUvFlutter rather than full quad wiggle
  } else {
    materialRole = 'RIGID_STATIC';
    wiggle = 0.0;
    swayPivot = touchesTop ? 1.0 : 0.0;
  }

  const isMultiPropSheet =
    !isBackdropName &&
    edgeTopology === 'FLOATING_CUTOUT' &&
    clusterInfo.componentCount >= 3 &&
    alphaCoverage > 0.05 &&
    alphaCoverage < 0.70;

  return {
    file: path.basename(filePath),
    width,
    height,
    resolution: `${width}x${height}`,
    aspect: parseFloat((width / height).toFixed(3)),
    isPixelArt: width <= 800 && height <= 600,
    alphaCoverage: `${(alphaCoverage * 100).toFixed(1)}%`,
    alphaCovNum: parseFloat(alphaCoverage.toFixed(3)),
    centerX: parseFloat(centerX.toFixed(3)),
    centerY: parseFloat(centerY.toFixed(3)),
    focusY: parseFloat(focusY.toFixed(3)),
    depthScore,
    materialRole,
    edgeTopology,
    cornerAnchor,
    swayPivot,
    hasBakedShadow,
    wiggle,
    driftSpeed,
    isCloud,
    isEmpty,
    visible: !isEmpty,
    isOpaqueNonAlpha: !decodeFailed && rgba && opaquePixels / Math.max(1, totalPixels) > 0.985,
    isHero: isHeroName && !isFxSparseName && !isEmpty,
    isFxSparse: isFxSparseName,
    isVignette: looksLikeCornerVignette,
    avgColor,
    avgLum,
    isBright: avgLum > 145,
    lightBias,
    bbox: `[${minX}..${maxX}, ${minY}..${maxY}]`,
    normBbox,
    trimmedBbox,
    cornerSpecks: clusterInfo.cornerSpecks,
    componentCount: clusterInfo.componentCount,
    componentBoxes: clusterInfo.componentBoxes,
    isMultiPropSheet,
    centerFillRatio: parseFloat(centerFillRatio.toFixed(3)),
    rigidBox,
    _occMask64: occMask64,
  };
}

/**
 * Computes hollow-safe 64x64 pairwise pixel occlusion & auto spatial staging baseline
 * when a pack is detected as STANDALONE_PROP_KIT rather than a pre-composed diorama.
 */
function computeInterLayerForensics(evaluated) {
  const N = 64;
  const occLayers = [];

  for (let i = 1; i < evaluated.length; i++) {
    const cur = evaluated[i];
    if (!cur._occMask64) {
      cur.rawOcclusionRatio = 0;
      continue;
    }
    let selfOpaque = 0;
    let coveredOpaque = 0;
    const blockers = new Map();

    for (let p = 0; p < N * N; p++) {
      if (!cur._occMask64[p]) continue;
      selfOpaque++;
      for (let j = i + 1; j < evaluated.length; j++) {
        const fg = evaluated[j];
        if (!fg._occMask64 || fg.alphaCovNum >= 0.72 || fg.alphaCovNum < 0.03) continue;
        // Horizon terrain bands naturally layer bottom-up; only score inter-prop cutout crowding for standalone kit detection
        if (fg._occMask64[p]) {
          coveredOpaque++;
          blockers.set(fg.file, (blockers.get(fg.file) || 0) + 1);
          break;
        }
      }
    }

    const ratio = selfOpaque > 0 ? parseFloat((coveredOpaque / selfOpaque).toFixed(3)) : 0;
    cur.rawOcclusionRatio = ratio;
    const majorBlockers = [...blockers.entries()]
      .filter(([, cnt]) => cnt / Math.max(1, selfOpaque) > 0.12)
      .sort((a, b) => b[1] - a[1])
      .map(([name]) => name);
    cur.majorOccludedBy = majorBlockers;
    const isInteriorProp =
      cur.edgeTopology === 'FLOATING_CUTOUT' && !cur.isFxSparse && !cur.needsTiling && cur.alphaCovNum > 0.10;
    const hasInteriorBlocker = majorBlockers.some((bName) => {
      const bf = evaluated.find((e) => e.file === bName);
      return bf && bf.edgeTopology === 'FLOATING_CUTOUT' && !bf.isFxSparse && !bf.needsTiling;
    });
    if (ratio > 0.50 && isInteriorProp && hasInteriorBlocker) occLayers.push(cur);
  }

  // Pairwise bounding-box IoU & center-crowd forensics across interior props
  const centerProps = evaluated.slice(1).filter(
    (l) => !l.isEmpty && !l.isFxSparse && l.edgeTopology === 'FLOATING_CUTOUT' && !l.needsTiling && (l.centerFillRatio ?? 0) > 0.06
  );
  let maxPairwiseIoU = 0;
  for (let a = 0; a < centerProps.length; a++) {
    const ba = centerProps[a].trimmedBbox || centerProps[a].normBbox || [0, 0, 1, 1];
    for (let b = a + 1; b < centerProps.length; b++) {
      const bb = centerProps[b].trimmedBbox || centerProps[b].normBbox || [0, 0, 1, 1];
      const ix = Math.max(0, Math.min(ba[2], bb[2]) - Math.max(ba[0], bb[0]));
      const iy = Math.max(0, Math.min(ba[3], bb[3]) - Math.max(ba[1], bb[1]));
      const inter = ix * iy;
      const areaA = Math.max(1e-5, (ba[2] - ba[0]) * (ba[3] - ba[1]));
      const areaB = Math.max(1e-5, (bb[2] - bb[0]) * (bb[3] - bb[1]));
      const iou = inter / (areaA + areaB - inter);
      if (iou > maxPairwiseIoU) maxPairwiseIoU = iou;
    }
  }
  const refW = evaluated[0]?.width || 1920;
  const refH = evaluated[0]?.height || 1080;
  for (let i = 1; i < evaluated.length; i++) {
    const l = evaluated[i];
    if (
      l.edgeTopology === 'FLOATING_CUTOUT' &&
      !l.needsTiling &&
      refW >= 800 &&
      l.width <= refW * 0.75 &&
      l.height <= refH * 0.75 &&
      (l.alphaCovNum ?? 0.5) > 0.28
    ) {
      l.isTightCroppedCutout = true;
    }
  }

  const multiSheets = evaluated.filter((l) => l.isMultiPropSheet && !l.isFoliage && l.alphaCovNum > 0.05);
  const packArchetype =
    occLayers.length >= 2 || (occLayers.length >= 1 && multiSheets.length >= 1) || (centerProps.length >= 3 && maxPairwiseIoU > 0.45)
      ? 'STANDALONE_PROP_KIT'
      : 'PRE_COMPOSED_SCENE';

  if (packArchetype === 'STANDALONE_PROP_KIT') {
    // Deterministic radial/zone staging baseline for immediate visual inspection in --qa-html
    const peripheralSlots = [
      { ox: 0.24, oy: 0.04, scale: 0.54 },
      { ox: -0.22, oy: 0.08, scale: 0.42 },
      { ox: 0.22, oy: -0.18, scale: 0.46 },
      { ox: -0.24, oy: -0.16, scale: 0.44 },
    ];
    let slotIdx = 0;

    for (let i = 1; i < evaluated.length; i++) {
      const l = evaluated[i];
      if (l.edgeTopology === 'FULL_WIDTH_TERRAIN' || l.edgeTopology === 'CORNER_VIGNETTE' || l.isFxSparse) {
        l.suggestedStage = { scale: 1.0, offsetX: 0, offsetY: 0 };
        continue;
      }
      const span = l.trimmedBbox || l.normBbox || [0, 0, 1, 1];
      const spanW = Math.max(0.1, span[2] - span[0]);
      const spanH = Math.max(0.1, span[3] - span[1]);
      const maxSpan = Math.max(spanW, spanH);

      if (l.isMultiPropSheet) {
        l.suggestedStage = { scale: 1.0, offsetX: 0, offsetY: 0, splitRecommended: true };
      } else if (l.isFocalCandidate) {
        const targetScale = maxSpan > 0.65 ? parseFloat((0.38 / maxSpan).toFixed(2)) : 0.72;
        l.suggestedStage = { scale: Math.max(0.32, Math.min(0.85, targetScale)), offsetX: -0.14, offsetY: 0.08 };
      } else if (l.rawOcclusionRatio > 0.45 && maxSpan > 0.55) {
        const slot = peripheralSlots[slotIdx++ % peripheralSlots.length];
        const fitScale = parseFloat(Math.max(0.36, Math.min(0.70, slot.scale / maxSpan * 0.75)).toFixed(2));
        const ox = slotIdx === 1 ? 0 : slot.ox;
        const oy = slotIdx === 1 ? -0.12 : slot.oy;
        l.suggestedStage = { scale: fitScale, offsetX: ox, offsetY: oy };
      } else {
        l.suggestedStage = { scale: maxSpan > 0.68 ? 0.66 : 1.0, offsetX: 0, offsetY: 0.06 };
      }
    }
  }

  return {
    packArchetype,
    heavilyOccludedCount: occLayers.length,
    multiPropSheetCount: multiSheets.length,
    pairwiseMaxIoU: parseFloat(maxPairwiseIoU.toFixed(3)),
  };
}

export function summarizeScene(layers, extra = {}) {
  const backdrop = layers[0] || {};
  const bakedCount = layers.filter((l, i) => i > 0 && l.hasBakedShadow).length;
  const hero = layers.find((l) => l.isFocalCandidate) || layers.find((l) => l.isHero);
  const sceneHasBakedShadows = bakedCount >= 2 || Boolean(hero?.hasBakedShadow);
  const hasPixelArt = layers.some((l) => l.isPixelArt);
  const edgeVulnerableCount = layers.filter((l) => l.edgeProtected).length;

  const nonTiled = layers.filter((l) => !l.needsTiling && (l.driftSpeed || 0) === 0);
  const aspectSource = nonTiled.length ? nonTiled : layers;
  const sceneAspect = parseFloat((aspectSource[0]?.aspect || backdrop.aspect || 1.778).toFixed(3));
  const aspectRegimeHint = sceneAspect < 0.88 ? 'PORTRAIT' : sceneAspect <= 1.12 ? 'SQUARE' : 'LANDSCAPE';
  const speckFiles = layers.filter((l) => Array.isArray(l.cornerSpecks) && l.cornerSpecks.length > 0).map((l) => l.file);
  const emptyFiles = layers.filter((l) => l.isEmpty).map((l) => l.file);
  const opaqueFgWarnings = layers.slice(1).filter((l) => l.isOpaqueNonAlpha || (!l.pixelScan?.includes('png') && l.alphaCovNum >= 0.99)).map((l) => l.file);
  const tightCropCount = layers.filter((l) => l.isTightCroppedCutout).length;
  const estimatedVramMB = Math.round(layers.reduce((sum, l) => sum + ((l.width || 1920) * (l.height || 1080) * 4), 0) / (1024 * 1024));

  return {
    layerCount: layers.length,
    sceneAspect,
    aspectRegimeHint,
    recommendedDesktopFraming: sceneAspect < 0.88 ? 'contain-blur' : 'smart-crop',
    recommendedMobileFraming: 'smart-crop',
    recommendedDefaultFraming: sceneAspect < 0.88 ? 'contain-blur' : 'smart-crop',
    packArchetype: extra.packArchetype || 'PRE_COMPOSED_SCENE',
    heavilyOccludedCount: extra.heavilyOccludedCount || 0,
    multiPropSheetCount: extra.multiPropSheetCount || 0,
    pairwiseMaxIoU: extra.pairwiseMaxIoU || 0,
    cornerSpeckFiles: speckFiles,
    emptyFiles,
    opaqueFgWarnings,
    tightCropCount,
    estimatedVramMB,
    manifestFile: extra.manifestFile || null,
    backdropColor: backdrop.avgColor || '#141312',
    isBrightScene: Boolean(backdrop.isBright),
    hasPixelArt,
    sceneHasBakedShadows,
    recommendedDynamicShadow: sceneHasBakedShadows ? 0.0 : 0.25,
    recommendedBokehScale: hasPixelArt || sceneHasBakedShadows ? 0.0 : 3.5,
    edgeVulnerableCount,
    heroFile: hero?.file || null,
    heroZ: hero?.zDepth ?? 31.7,
    paletteSwatches: layers.slice(0, 6).map((l) => ({ file: l.file, color: l.avgColor })),
  };
}

export function analyzeDirectory(dirPath, options = {}) {
  if (!fs.existsSync(dirPath)) {
    throw new Error(`Directory not found: ${dirPath}`);
  }
  const dirStat = fs.lstatSync(dirPath);
  if (dirStat.isSymbolicLink() || !dirStat.isDirectory()) {
    throw new Error(`Refusing symlink or non-directory path: ${dirPath}`);
  }

  const allEntries = fs.readdirSync(dirPath).filter((f) => {
    try {
      const st = fs.lstatSync(path.join(dirPath, f));
      return !st.isSymbolicLink() && st.isFile();
    } catch {
      return false;
    }
  });
  const manifestFile = allEntries.find((f) => /(manifest|layer_guide).*\.(txt|json|md)$/i.test(f)) || null;
  const allImageFiles = allEntries.filter((f) => /\.(png|jpg|jpeg|webp)$/i.test(f));
  const unsupportedImages = allEntries.filter((f) => /\.(svg|gif|avif|tiff?|bmp|heic|psd)$/i.test(f));

  if (allImageFiles.length > MAX_DIR_IMAGES) {
    throw new Error(`Too many image files in ${dirPath} (${allImageFiles.length} > max ${MAX_DIR_IMAGES}).`);
  }

  const auxDepthMap = new Map();
  const auxWindMap = new Map();
  const files = [];
  for (const f of allImageFiles) {
    const mDepth = f.match(/^(.+?)_(depth|depthmap)\.(png|jpg|jpeg|webp)$/i);
    const mWind = f.match(/^(.+?)_(windmask|mask)\.(png|jpg|jpeg|webp)$/i);
    if (mDepth) {
      auxDepthMap.set(mDepth[1].toLowerCase(), f);
    } else if (mWind) {
      auxWindMap.set(mWind[1].toLowerCase(), f);
    } else {
      files.push(f);
    }
  }

  if (files.length === 0) {
    const extraHint = unsupportedImages.length
      ? ` Found unsupported format(s): ${unsupportedImages.join(', ')} — export layers as PNG (preferred for alpha/prop splitting), JPG, or WebP.`
      : ' Provide a folder containing PNG, JPG, or WebP layer files.';
    throw new Error(`No supported raster image files found in ${dirPath}.${extraHint}`);
  }

  const prefixNumbers = files
    .map((f) => f.match(/^(\d{1,3})[_\-\s]/))
    .filter(Boolean)
    .map((m) => parseInt(m[1], 10));
  const maxNumPrefix = prefixNumbers.reduce((acc, n) => (n > acc ? n : acc), Math.max(files.length, 1));

  const evaluated = files.map((file, idx) => {
    const info = analyzePngFile(path.join(dirPath, file), idx, files.length, maxNumPrefix);
    const stem = path.basename(file, path.extname(file)).toLowerCase();
    if (auxDepthMap.has(stem)) info.depthMapFile = auxDepthMap.get(stem);
    if (auxWindMap.has(stem)) info.windMaskFile = auxWindMap.get(stem);
    return info;
  });
  evaluated.sort((a, b) => a.depthScore - b.depthScore);

  const total = evaluated.length;
  const Z_MIN = 0.0;
  const Z_MAX = 50.0;

  // Pick Hero focal layer by explicit structural hero match, or centrality + non-FX score
  let focalIndex = -1;
  const heroCandidates = evaluated
    .map((e, idx) => ({ e, idx }))
    .filter(({ e }) => e.isHero && !e.isFxSparse);
  if (heroCandidates.length > 0) {
    heroCandidates.sort((a, b) => b.e.depthScore - a.e.depthScore);
    focalIndex = heroCandidates[0].idx;
  } else {
    let bestScore = -1;
    evaluated.forEach((e, idx) => {
      if (idx === 0 || e.isEmpty || e.isFxSparse || e.edgeTopology === 'CORNER_VIGNETTE') return;
      const distCenter = Math.hypot((e.centerX ?? 0.5) - 0.5, (e.centerY ?? 0.5) - 0.5);
      const rankMid = 1.0 - Math.abs(idx / Math.max(1, total - 1) - 0.65);
      const score = rankMid * 0.5 + (1.0 - distCenter) * 0.35 + (e.alphaCovNum > 0.12 && e.alphaCovNum < 0.60 ? 0.15 : 0);
      if (score > bestScore) {
        bestScore = score;
        focalIndex = idx;
      }
    });
    if (focalIndex < 0) focalIndex = Math.floor(total * 0.65);
  }

  const maxAspect = evaluated.reduce((acc, e) => (e.aspect > acc ? e.aspect : acc), 1.0);
  evaluated.forEach((item, idx) => {
    const isOpaqueStaticBackdrop = idx === 0 && item.alphaCovNum >= 0.85 && (item.driftSpeed || 0) === 0;
    const isTileCandidate = item.edgeTopology === 'FULL_WIDTH_TERRAIN' || item.isCloud;
    if (!isOpaqueStaticBackdrop && isTileCandidate && item.aspect < maxAspect * 0.65) {
      item.repeatX = Math.min(16, Math.max(1, Math.round(maxAspect / Math.max(0.05, item.aspect))));
      item.needsTiling = true;
      item.edgeTopology = 'LOOPABLE_STRIP';
    } else {
      item.repeatX = 1;
      item.needsTiling = false;
      if (item.driftSpeed > 0) item.edgeTopology = 'LOOPABLE_STRIP';
    }
  });

  evaluated.forEach((item, index) => {
    const normRank = total > 1 ? index / (total - 1) : 0;
    const zDepth = parseFloat((Z_MIN + Math.pow(normRank, 1.35) * (Z_MAX - Z_MIN)).toFixed(1));
    item.zDepth = zDepth;

    const zDistFromFocal = (index - focalIndex) / Math.max(1, total - 1);
    item.parallaxFactor = parseFloat((0.025 + normRank * 0.42).toFixed(3));
    item.uvFactor = parseFloat((Math.abs(zDistFromFocal) * 0.045 + 0.005).toFixed(3));
    item.maxTiltDeg = parseFloat((0.2 + Math.pow(normRank, 2.0) * 4.3).toFixed(1));

    item.scrollFY = parseFloat((0.04 + normRank * 0.24).toFixed(2));
    item.scrollFX = item.driftSpeed > 0 ? 0.16 : 0.0;
    item.edgeProtected =
      item.edgeTopology === 'FULL_WIDTH_TERRAIN' ||
      item.edgeTopology === 'CORNER_VIGNETTE' ||
      index === 0;

    if (index === focalIndex) {
      item.isFocalCandidate = true;
      item.focalRole = 'HERO_FOCAL_TARGET';
      item.expectedBokeh = '0.0 (Razor Sharp)';
    } else {
      item.isFocalCandidate = false;
      item.focalRole = index < focalIndex ? 'BACKGROUND_PLATE' : 'FOREGROUND_SILHOUETTE';
      const signedDist = Math.abs(zDistFromFocal);
      item.expectedBokeh = signedDist > 0.4 ? 'Heavy Bokeh' : 'Soft Softening';
    }
  });

  const interLayer = computeInterLayerForensics(evaluated);
  const summary = summarizeScene(evaluated, { ...interLayer, manifestFile });

  // Strip raw 64x64 mask buffers before serialization
  for (const item of evaluated) {
    delete item._occMask64;
  }

  if (options.qaHtml) {
    const outPath = typeof options.qaHtml === 'string' ? options.qaHtml : '.parallax/qa-contact-sheet.html';
    generateQaContactSheet(dirPath, summary, evaluated, outPath, options.plan || null);
    if (!options.json) {
      console.log(`✓ Generated Pure-HTML Layer QA Contact Sheet: ${outPath}`);
    }
  }

  if (options.json) {
    if (!options.silent) console.log(JSON.stringify({ summary, layers: evaluated }, null, 2));
    return evaluated;
  }

  if (options.silent) return evaluated;

  console.log(`\n============================================================`);
  console.log(`2.5D PARALLAX 7D FORENSIC REPORT v4.5 (${evaluated.length} Assets)`);
  console.log(`Target: ${dirPath}`);
  console.log(`Aspect Regime: ${summary.sceneAspect} (${summary.aspectRegimeHint}) | Recommended Framing: ${summary.recommendedDefaultFraming}`);
  console.log(`Pack Archetype: ${summary.packArchetype} (Occluded=${summary.heavilyOccludedCount}, MultiPropSheets=${summary.multiPropSheetCount})`);
  if (summary.manifestFile) console.log(`Detected Manifest: ${summary.manifestFile}`);
  if (summary.cornerSpeckFiles.length) console.log(`Warning — Corner Speck/Watermark Detected In: ${summary.cornerSpeckFiles.join(', ')}`);
  if (summary.emptyFiles.length) console.log(`Warning — Fully Transparent (Empty) Layers Auto-Muted: ${summary.emptyFiles.join(', ')}`);
  if (summary.opaqueFgWarnings.length) console.log(`Warning — Opaque Foreground Image May Hide Back Planes (consider alpha/additive): ${summary.opaqueFgWarnings.join(', ')}`);
  if (summary.estimatedVramMB > 128) console.log(`Advisory — High Raw Texture Memory (~${summary.estimatedVramMB} MB VRAM across ${summary.layerCount} layers); consider downscaling copies for mobile Safari if needed.`);
  console.log(`Backdrop Tone: ${summary.backdropColor} (${summary.isBrightScene ? 'Bright / Daylight' : 'Dark / Moody'})`);
  console.log(`Pre-Baked Shadows: ${summary.sceneHasBakedShadows ? 'DETECTED (dynamicShadow -> 0.0 auto)' : 'None (Poisson Penumbra 0.25 available)'}`);
  console.log(`============================================================\n`);

  console.table(
    evaluated.map((r) => ({
      File: r.file,
      Res: r.resolution,
      'Z-Depth': `Z=${r.zDepth}`,
      Role: r.materialRole,
      EdgeTopology: r.edgeTopology,
      Occluded: r.rawOcclusionRatio !== undefined ? `${Math.round(r.rawOcclusionRatio * 100)}%` : '0%',
      Clusters: r.componentCount ?? 1,
      Wiggle: r.wiggle,
      Specks: r.cornerSpecks?.length || 0,
    }))
  );

  console.log(`\n------------------------------------------------------------`);
  console.log(`MULTI-PLANE BLUEPRINT (STACKED FROM FOREGROUND TO BACKDROP):`);
  console.log(`------------------------------------------------------------`);

  evaluated.slice().reverse().forEach((r) => {
    const isHero = r.isFocalCandidate ? ' <--- HERO FOCAL PLANE' : '';
    const extra = r.driftSpeed > 0 ? `, Drift: ${r.driftSpeed}` : '';
    const anchor = r.cornerAnchor ? `, Anchor: ${r.cornerAnchor}` : '';
    const occNote = r.rawOcclusionRatio > 0.5 ? ` [OCCLUDED ${Math.round(r.rawOcclusionRatio * 100)}% by ${(r.majorOccludedBy || []).join(', ')}]` : '';
    console.log(`[Z = ${r.zDepth.toString().padEnd(4)}] ${r.materialRole.padEnd(18)} "${r.file}" [${r.edgeTopology}${anchor}] (Wiggle: ${r.wiggle}${extra}, Tilt: ±${r.maxTiltDeg}°)${occNote}${isHero}`);
    if (r.suggestedStage && (r.suggestedStage.scale !== 1 || r.suggestedStage.offsetX || r.suggestedStage.offsetY || r.suggestedStage.splitRecommended)) {
      console.log(`         └─ Suggested Stage: scale=${r.suggestedStage.scale}, offset=[${r.suggestedStage.offsetX}, ${r.suggestedStage.offsetY}]${r.suggestedStage.splitRecommended ? ' (MULTI_PROP_SHEET: split/repack recommended)' : ''}`);
    }
    if (r.rigidBox) {
      console.log(`         └─ Rigid Exclusion Shield Active: UV [${r.rigidBox.join(', ')}]`);
    }
  });

  console.log(`------------------------------------------------------------\n`);
  return evaluated;
}

function escapeHtml(str) {
  return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function generateQaContactSheet(dirPath, summary, layers, outPath = '.parallax/qa-contact-sheet.html', plan = null) {
  const absOut = path.resolve(outPath);
  fs.mkdirSync(path.dirname(absOut), { recursive: true });
  const planLayers = plan?.layers || {};

  const layerPayload = layers.map((l) => {
    const ov = planLayers[l.file] || {};
    const stage = {
      scale: ov.scale ?? l.suggestedStage?.scale ?? 1.0,
      offsetX: ov.offsetX ?? l.suggestedStage?.offsetX ?? 0.0,
      offsetY: ov.offsetY ?? l.suggestedStage?.offsetY ?? 0.0,
    };
    return {
      file: l.file,
      src: path.relative(path.dirname(absOut), path.resolve(dirPath, l.file)).replace(/\\/g, '/'),
      zDepth: ov.z ?? ov.zDepth ?? l.zDepth,
      stage,
    };
  });

  const cards = layers.slice().reverse().map((l) => {
    const relSrc = path.relative(path.dirname(absOut), path.resolve(dirPath, l.file)).replace(/\\/g, '/');
    const occPct = Math.round((l.rawOcclusionRatio || 0) * 100);
    return `
      <div class="card">
        <div class="thumb-wrap">
          <img src="${escapeHtml(relSrc)}" alt="${escapeHtml(l.file)}" loading="lazy" />
          <span class="z-pill">Z = ${l.zDepth}</span>
          ${l.isFocalCandidate ? '<span class="hero-pill">HERO</span>' : ''}
        </div>
        <div class="meta">
          <div class="title-row">
            <strong>${escapeHtml(l.file)}</strong>
            <span class="swatch" style="background:${escapeHtml(l.avgColor)};" title="${escapeHtml(l.avgColor)}"></span>
          </div>
          <div class="tags">
            <span>${escapeHtml(l.resolution)}</span>
            <span>Alpha ${escapeHtml(l.alphaCoverage)}</span>
            <span>${escapeHtml(l.materialRole)}</span>
            <span>${escapeHtml(l.edgeTopology)}</span>
            <span>Pivot ${l.swayPivot > 0.5 ? 'TOP' : 'BOTTOM'}</span>
            ${occPct >= 45 ? `<span class="warn">Occluded ${occPct}%</span>` : `<span>Vis ${100 - occPct}%</span>`}
            ${l.isMultiPropSheet ? `<span class="info">PropSheet (${l.componentCount} clusters)</span>` : ''}
            ${l.cornerSpecks?.length ? `<span class="warn">${l.cornerSpecks.length} Corner Speck</span>` : ''}
            ${l.hasBakedShadow ? '<span class="warn">BakedShadow</span>' : ''}
            ${l.repeatX > 1 ? `<span class="info">${l.repeatX}x Strip</span>` : ''}
            ${l.isPixelArt ? '<span class="info">PixelArt</span>' : ''}
          </div>
        </div>
      </div>`;
  }).join('\n');

  const aspectVal = summary.sceneAspect || (layers[0]?.aspect || 1.778);
  const compW = aspectVal < 1 ? 270 : 440;
  const compH = Math.round(compW / Math.max(0.4, aspectVal));

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <link rel="icon" type="image/svg+xml" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='4 4 56 56'%3E%3Cstyle%3E.p%7Bfill:%23000%7D@media(prefers-color-scheme:dark)%7B.p%7Bfill:%23fff%7D%7D%3C/style%3E%3Cpolygon class='p' points='8,34 22,34 34,56 20,56'/%3E%3Cpolygon class='p' points='19,21 33,21 45,43 31,43'/%3E%3Cpolygon class='p' points='30,8 44,8 56,30 42,30'/%3E%3C/svg%3E" />
  <title>Parallax 7D Layer QA Contact Sheet — ${escapeHtml(dirPath)}</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: system-ui, -apple-system, sans-serif; background: #111113; color: #eceae4; padding: 24px; }
    header { margin-bottom: 20px; padding-bottom: 14px; border-bottom: 1px solid #27272a; }
    h1 { font-size: 18px; margin-bottom: 6px; }
    .sub { font-size: 12px; color: #a1a1aa; font-family: monospace; line-height: 1.5; }
    .composite-section { display: flex; flex-wrap: wrap; gap: 20px; margin-bottom: 24px; padding: 16px; background: #18181b; border: 1px solid #27272a; border-radius: 14px; align-items: flex-start; }
    .canvas-box { display: flex; flex-direction: column; gap: 8px; }
    .canvas-box h2 { font-size: 12px; text-transform: uppercase; letter-spacing: 0.08em; color: #e5c99f; }
    .canvas-box canvas { border-radius: 10px; border: 1px solid rgba(255,255,255,0.12); background: #0b0b0e; display: block; }
    .toggles { flex: 1; min-width: 240px; display: flex; flex-direction: column; gap: 6px; max-height: ${Math.max(320, compH)}px; overflow-y: auto; }
    .toggles label { display: flex; align-items: center; gap: 8px; font-size: 11px; font-family: monospace; color: #d4d4d8; cursor: pointer; }
    .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(290px, 1fr)); gap: 16px; }
    .card { background: #18181b; border: 1px solid #27272a; border-radius: 12px; overflow: hidden; }
    .thumb-wrap {
      position: relative; height: 190px; display: flex; align-items: center; justify-content: center; padding: 10px;
      background-image: repeating-conic-gradient(#262629 0% 25%, #1c1c1f 0% 50%);
      background-size: 16px 16px;
    }
    .thumb-wrap img { max-width: 100%; max-height: 100%; object-fit: contain; }
    .z-pill, .hero-pill {
      position: absolute; top: 8px; padding: 2px 7px; border-radius: 6px; font-size: 10px; font-family: monospace; font-weight: 700;
    }
    .z-pill { left: 8px; background: rgba(0,0,0,0.78); color: #fbbf24; border: 1px solid rgba(251,191,36,0.35); }
    .hero-pill { right: 8px; background: #10b981; color: #052e16; }
    .meta { padding: 12px; }
    .title-row { display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; font-size: 13px; }
    .swatch { width: 16px; height: 16px; border-radius: 4px; border: 1px solid rgba(255,255,255,0.2); }
    .tags { display: flex; flex-wrap: wrap; gap: 5px; }
    .tags span { background: #27272a; color: #d4d4d8; padding: 2px 6px; border-radius: 5px; font-size: 10px; font-family: monospace; }
    .tags .warn { background: rgba(245,158,11,0.18); color: #fbbf24; }
    .tags .info { background: rgba(56,189,248,0.18); color: #7dd3fc; }
  </style>
</head>
<body>
  <header>
    <h1>7D Layer QA Contact Sheet (${summary.layerCount} Layers · ${escapeHtml(summary.packArchetype)})</h1>
    <div class="sub">Source: ${escapeHtml(dirPath)} · Aspect: ${aspectVal} (${escapeHtml(summary.aspectRegimeHint)}) · Hero: ${escapeHtml(summary.heroFile || 'Auto')} (Z=${summary.heroZ}) · BakedShadows: ${summary.sceneHasBakedShadows ? 'Yes' : 'No'} · Shadow=${summary.recommendedDynamicShadow}${summary.manifestFile ? ` · Manifest: ${escapeHtml(summary.manifestFile)}` : ''}${summary.cornerSpeckFiles?.length ? ` · CornerSpecks: ${escapeHtml(summary.cornerSpeckFiles.join(', '))}` : ''}</div>
  </header>
  <section class="composite-section">
    <div class="canvas-box">
      <h2>Raw 1:1 Stacked Composite</h2>
      <canvas id="raw-stack" width="${compW}" height="${compH}"></canvas>
    </div>
    <div class="canvas-box">
      <h2>${plan ? 'Planned Stage Composite' : 'Suggested Auto-Stage Composite'}</h2>
      <canvas id="staged-stack" width="${compW}" height="${compH}"></canvas>
    </div>
    <div class="toggles">
      <div style="font-size:11px;font-weight:700;color:#e5c99f;margin-bottom:4px;">Toggle Stacked Layers</div>
      <div id="layer-checks"></div>
    </div>
  </section>
  <main class="grid">${cards}</main>
  <script>
    const LAYERS = ${JSON.stringify(layerPayload).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')};
    const rawCanvas = document.getElementById('raw-stack');
    const stagedCanvas = document.getElementById('staged-stack');
    const rawCtx = rawCanvas.getContext('2d');
    const stagedCtx = stagedCanvas.getContext('2d');
    const checksEl = document.getElementById('layer-checks');
    const state = LAYERS.map(() => true);
    const loadedImgs = [];

    function renderStacks() {
      rawCtx.clearRect(0, 0, rawCanvas.width, rawCanvas.height);
      stagedCtx.clearRect(0, 0, stagedCanvas.width, stagedCanvas.height);
      LAYERS.forEach((l, i) => {
        const img = loadedImgs[i];
        if (!state[i] || !img) return;
        rawCtx.drawImage(img, 0, 0, rawCanvas.width, rawCanvas.height);
        const s = l.stage || { scale: 1, offsetX: 0, offsetY: 0 };
        const dw = stagedCanvas.width * (s.scale ?? 1);
        const dh = stagedCanvas.height * (s.scale ?? 1);
        const dx = (stagedCanvas.width - dw) * 0.5 + (s.offsetX || 0) * stagedCanvas.width;
        const dy = (stagedCanvas.height - dh) * 0.5 + (s.offsetY || 0) * stagedCanvas.height;
        stagedCtx.drawImage(img, dx, dy, dw, dh);
      });
    }

    Promise.all(LAYERS.map((l, i) => new Promise((res) => {
      const img = new Image();
      img.onload = () => { loadedImgs[i] = img; res(); };
      img.onerror = () => { loadedImgs[i] = null; res(); };
      img.src = l.src;
    }))).then(renderStacks);

    LAYERS.slice().reverse().forEach((l, revIdx) => {
      const idx = LAYERS.length - 1 - revIdx;
      const lbl = document.createElement('label');
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = true;
      cb.onchange = () => { state[idx] = cb.checked; renderStacks(); };
      lbl.appendChild(cb);
      lbl.appendChild(document.createTextNode(\`[Z=\${l.zDepth}] \${l.file}\`));
      checksEl.appendChild(lbl);
    });
  </script>
</body>
</html>`;
  safeWriteFileNoFollow(absOut, html, 'utf8');
  return absOut;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  const args = process.argv.slice(2);
  const dir = args.find((a) => !a.startsWith('--')) || '.';
  const isJson = args.includes('--json');
  const qaIdx = args.indexOf('--qa-html');
  const qaEq = args.find((a) => a.startsWith('--qa-html='));
  const qaHtml = qaEq ? qaEq.slice('--qa-html='.length) : qaIdx >= 0 ? (args[qaIdx + 1] && !args[qaIdx + 1].startsWith('--') ? args[qaIdx + 1] : true) : false;
  try {
    analyzeDirectory(dir, { json: isJson, qaHtml });
  } catch (err) {
    if (isJson) {
      console.log(JSON.stringify({ error: err.message, supportedFormats: ['png', 'jpg', 'jpeg', 'webp'] }, null, 2));
    } else {
      console.error(`[2.5D Parallax] Error: ${err.message}`);
    }
    process.exit(1);
  }
}
