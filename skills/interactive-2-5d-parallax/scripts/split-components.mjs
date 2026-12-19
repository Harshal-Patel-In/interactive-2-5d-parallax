#!/usr/bin/env node

/**
 * 2.5D Parallax Component Splitter & Watermark Cleaner v4.5
 * Zero-dependency RGBA PNG processor sharing `decodePngRgba` / `encodePngRgba` from analyze-layers.mjs.
 *
 * Modes:
 * - `clean-specks <inputPngOrDir> --out <fileOrDir>`: Strips tiny isolated AI corner watermark specks cleanly.
 * - `inspect <inputPng> --json`: Reports morphology-merged object clusters without mutating files.
 * - `repack-peripheral <inputPng> --out <file> [--keep-center] [--avoid-box x0,y0,x1,y1] [--report <json>]`: Rebuilds clean peripheral cluster PNG (e.g. prop sheets 09/10).
 * - `split-layers <inputPng> --out-dir <dir> [--prefix <name>] [--buckets=2|3] [--report <json>]`: Splits multi-prop sheets into depth sublayers.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  decodePngRgba,
  encodePngRgba,
  assertRegularFileNoSymlink,
  safeWriteFileNoFollow,
} from './analyze-layers.mjs';

const MAX_SPLIT_BUCKETS = 6;
const MAX_CLUSTERS_FOR_SAT_MATCH = 8192;

function parseFlag(args, name, fallback = null) {
  const eq = args.find((a) => a.startsWith(`${name}=`));
  if (eq) return eq.slice(name.length + 1);
  const idx = args.indexOf(name);
  if (idx >= 0 && idx + 1 < args.length && !/^--(out|out-dir|buckets|prefix|json|keep-center|avoid-box|report)(?:=|$)/.test(args[idx + 1])) {
    return args[idx + 1];
  }
  return fallback;
}

/**
 * Finds core cohesive objects via crisp core-alpha labeling (`alpha > 28`) so soft outer glows and dust halos
 * never bridge separate floating props together, then attaches tiny nearby satellites (<3% area) & halo pixels
 * to their nearest major cluster while isolating tiny AI corner watermark specks.
 */
export function extractCohesiveClusters(rgba, width, height, { coreAlpha = 28, haloAlpha = 4 } = {}) {
  const totalPx = width * height;
  const labelMap = new Int32Array(totalPx);
  const clusters = [];
  const queue = new Int32Array(totalPx);
  let nextLabel = 1;

  for (let i = 0; i < totalPx; i++) {
    if (rgba[i * 4 + 3] <= coreAlpha || labelMap[i] !== 0) continue;
    const label = nextLabel++;
    let qh = 0, qt = 0;
    queue[qt++] = i;
    labelMap[i] = label;

    let minX = width, maxX = 0, minY = height, maxY = 0, count = 0;
    let sumX = 0, sumY = 0;

    while (qh < qt) {
      const idx = queue[qh++];
      const x = idx % width;
      const y = (idx / width) | 0;
      count++;
      sumX += x;
      sumY += y;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;

      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= height) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= width) continue;
          const nIdx = ny * width + nx;
          if (rgba[nIdx * 4 + 3] > coreAlpha && labelMap[nIdx] === 0) {
            labelMap[nIdx] = label;
            queue[qt++] = nIdx;
          }
        }
      }
    }

    clusters.push({
      id: label,
      rawIds: [label],
      count,
      cx: sumX / Math.max(1, count) / width,
      cy: sumY / Math.max(1, count) / height,
      minX, maxX, minY, maxY,
      normBox: [
        parseFloat((minX / width).toFixed(3)),
        parseFloat((minY / height).toFixed(3)),
        parseFloat((maxX / width).toFixed(3)),
        parseFloat((maxY / height).toFixed(3)),
      ],
    });
  }

  if (clusters.length === 0) {
    return { labelMap, clusters: [], cornerSpeckIds: new Set() };
  }

  let maxCount = 0;
  for (const c of clusters) {
    if (c.count > maxCount) maxCount = c.count;
  }
  const majorRaw = clusters.filter((c) => c.count >= Math.max(64, maxCount * 0.03));

  // Detect isolated tiny corner AI watermark specks
  const cornerSpeckIds = new Set();
  for (const c of clusters) {
    const areaFrac = c.count / totalPx;
    const isTiny = areaFrac <= 0.0018 && c.count <= 2500;
    const inCorner = (c.cx > 0.84 || c.cx < 0.16) && (c.cy > 0.84 || c.cy < 0.16);
    if (!isTiny || !inCorner || majorRaw.length === 0) continue;
    let minDist = 999;
    for (const m of majorRaw) {
      const gx = Math.max(0, (m.minX - c.maxX) / width, (c.minX - m.maxX) / width);
      const gy = Math.max(0, (m.minY - c.maxY) / height, (c.minY - m.maxY) / height);
      minDist = Math.min(minDist, Math.hypot(gx, gy));
    }
    if (minDist > 0.06) cornerSpeckIds.add(c.id);
  }

  // Assign small non-speck satellites (< 3.5% of largest object) to their nearest major parent cluster;
  // NEVER merge two large objects just because their AABBs overlap diagonally!
  const majorSorted = majorRaw.filter((c) => !cornerSpeckIds.has(c.id)).sort((a, b) => b.count - a.count);
  const satellites = clusters.filter((c) => !cornerSpeckIds.has(c.id) && !majorSorted.includes(c));
  const parent = new Map(clusters.map((c) => [c.id, c.id]));

  if (majorSorted.length > 0 && satellites.length <= MAX_CLUSTERS_FOR_SAT_MATCH) {
    for (const sat of satellites) {
      let bestMajor = majorSorted[0];
      let bestScore = Infinity;
      for (const maj of majorSorted) {
        const gx = Math.max(0, (maj.minX - sat.maxX) / width, (sat.minX - maj.maxX) / width);
        const gy = Math.max(0, (maj.minY - sat.maxY) / height, (sat.minY - maj.maxY) / height);
        const boxDist = Math.hypot(gx, gy);
        const cDist = Math.hypot(maj.cx - sat.cx, maj.cy - sat.cy);
        const d = boxDist * 2.0 + cDist * 0.25;
        if (d < bestScore) {
          bestScore = d;
          bestMajor = maj;
        }
      }
      if (bestScore < 0.45) {
        parent.set(sat.id, bestMajor.id);
      }
    }
  }

  // Multi-source BFS dilation across soft halo pixels (haloAlpha..coreAlpha) so outer cyan glows stay attached
  let haloHead = 0;
  let haloTail = 0;
  const maxHaloReach = Math.max(12, Math.round(Math.min(width, height) * 0.035));
  const distMap = new Int16Array(totalPx);
  for (let i = 0; i < totalPx; i++) {
    if (labelMap[i] > 0 && !cornerSpeckIds.has(labelMap[i])) {
      labelMap[i] = parent.get(labelMap[i]) || labelMap[i];
      queue[haloTail++] = i;
      distMap[i] = 1;
    }
  }
  while (haloHead < haloTail) {
    const idx = queue[haloHead++];
    const d = distMap[idx];
    if (d >= maxHaloReach) continue;
    const x = idx % width;
    const y = (idx / width) | 0;
    const lbl = labelMap[idx];
    for (let dy = -1; dy <= 1; dy++) {
      const ny = y + dy;
      if (ny < 0 || ny >= height) continue;
      for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx;
        if (nx < 0 || nx >= width) continue;
        const nIdx = ny * width + nx;
        if (labelMap[nIdx] === 0 && rgba[nIdx * 4 + 3] > haloAlpha) {
          labelMap[nIdx] = lbl;
          distMap[nIdx] = d + 1;
          queue[haloTail++] = nIdx;
        }
      }
    }
  }

  // Rebuild final cluster boxes from merged parent groups
  const mergedMap = new Map();
  for (const c of clusters) {
    if (cornerSpeckIds.has(c.id)) continue;
    const root = parent.get(c.id) || c.id;
    if (!mergedMap.has(root)) {
      mergedMap.set(root, {
        id: root,
        rawIds: [root],
        count: c.count,
        sumX: c.cx * width * c.count,
        sumY: c.cy * height * c.count,
        minX: c.minX, maxX: c.maxX, minY: c.minY, maxY: c.maxY,
      });
    } else {
      const m = mergedMap.get(root);
      m.rawIds.push(c.id);
      m.count += c.count;
      m.sumX += c.cx * width * c.count;
      m.sumY += c.cy * height * c.count;
      m.minX = Math.min(m.minX, c.minX);
      m.maxX = Math.max(m.maxX, c.maxX);
      m.minY = Math.min(m.minY, c.minY);
      m.maxY = Math.max(m.maxY, c.maxY);
    }
  }

  const mergedClusters = [...mergedMap.values()]
    .map((m) => ({
      id: m.id,
      rawIdSet: new Set(m.rawIds),
      count: m.count,
      cx: parseFloat((m.sumX / Math.max(1, m.count) / width).toFixed(3)),
      cy: parseFloat((m.sumY / Math.max(1, m.count) / height).toFixed(3)),
      minX: m.minX, maxX: m.maxX, minY: m.minY, maxY: m.maxY,
      normBox: [
        parseFloat((m.minX / width).toFixed(3)),
        parseFloat((m.minY / height).toFixed(3)),
        parseFloat((m.maxX / width).toFixed(3)),
        parseFloat((m.maxY / height).toFixed(3)),
      ],
    }))
    .sort((a, b) => b.count - a.count);

  return { labelMap, clusters: mergedClusters, cornerSpeckIds };
}

function writeMaskedPng(width, height, rgba, labelMap, allowedRawIdSet, outPath, offset = { dx: 0, dy: 0, scale: 1.0 }) {
  const out = new Uint8Array(width * height * 4);
  const { dx = 0, dy = 0, scale = 1.0 } = offset;
  const cxPx = Math.round(dx * width);
  const cyPx = Math.round(dy * height);

  if (scale === 1.0 && cxPx === 0 && cyPx === 0) {
    for (let i = 0; i < width * height; i++) {
      if (!allowedRawIdSet.has(labelMap[i])) continue;
      out[i * 4] = rgba[i * 4];
      out[i * 4 + 1] = rgba[i * 4 + 1];
      out[i * 4 + 2] = rgba[i * 4 + 2];
      out[i * 4 + 3] = rgba[i * 4 + 3];
    }
  } else {
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const sx = Math.round((x - width * 0.5 - cxPx) / scale + width * 0.5);
        const sy = Math.round((y - height * 0.5 - cyPx) / scale + height * 0.5);
        if (sx < 0 || sx >= width || sy < 0 || sy >= height) continue;
        const sIdx = sy * width + sx;
        if (!allowedRawIdSet.has(labelMap[sIdx])) continue;
        const dIdx = y * width + x;
        out[dIdx * 4] = rgba[sIdx * 4];
        out[dIdx * 4 + 1] = rgba[sIdx * 4 + 1];
        out[dIdx * 4 + 2] = rgba[sIdx * 4 + 2];
        out[dIdx * 4 + 3] = rgba[sIdx * 4 + 3];
      }
    }
  }

  return safeWriteFileNoFollow(outPath, encodePngRgba(width, height, out));
}

function copyRegularFileNoFollow(srcFile, dstFile) {
  assertRegularFileNoSymlink(srcFile);
  const absDst = path.resolve(dstFile);
  fs.mkdirSync(path.dirname(absDst), { recursive: true });
  if (fs.existsSync(absDst)) {
    const st = fs.lstatSync(absDst);
    if (st.isSymbolicLink() || !st.isFile()) {
      throw new Error(`Refusing to overwrite symlink or non-regular destination: ${path.basename(absDst)}`);
    }
  }
  fs.copyFileSync(srcFile, absDst);
}

export function cleanCornerSpecksFile(srcFile, dstFile) {
  const decoded = decodePngRgba(srcFile);
  if (!decoded?.rgba) {
    copyRegularFileNoFollow(srcFile, dstFile);
    return { trimmed: 0 };
  }
  const { width, height, rgba } = decoded;
  const { labelMap, cornerSpeckIds } = extractCohesiveClusters(rgba, width, height);
  if (cornerSpeckIds.size === 0) {
    copyRegularFileNoFollow(srcFile, dstFile);
    return { trimmed: 0 };
  }
  const cleaned = new Uint8Array(rgba);
  for (let i = 0; i < width * height; i++) {
    if (cornerSpeckIds.has(labelMap[i])) {
      cleaned[i * 4] = 0;
      cleaned[i * 4 + 1] = 0;
      cleaned[i * 4 + 2] = 0;
      cleaned[i * 4 + 3] = 0;
    }
  }
  safeWriteFileNoFollow(dstFile, encodePngRgba(width, height, cleaned));
  return { trimmed: cornerSpeckIds.size };
}

function parseAvoidBox(raw) {
  if (!raw) return null;
  const parts = String(raw).split(',').map((n) => parseFloat(n.trim()));
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) return null;
  const [x0, y0, x1, y1] = parts;
  return {
    x0: Math.max(0, Math.min(x0, x1)),
    y0: Math.max(0, Math.min(y0, y1)),
    x1: Math.min(1, Math.max(x0, x1)),
    y1: Math.min(1, Math.max(y0, y1)),
  };
}

function boxOverlapsNormalized(normBox, avoidBox) {
  const [bx0, by0, bx1, by1] = normBox;
  return bx0 < avoidBox.x1 && bx1 > avoidBox.x0 && by0 < avoidBox.y1 && by1 > avoidBox.y0;
}

export function repackPeripheral(srcFile, dstFile, { clearCenter = true, avoidBox = null, reportPath = null } = {}) {
  const decoded = decodePngRgba(srcFile);
  if (!decoded?.rgba) throw new Error(`Cannot decode RGBA PNG: ${srcFile}`);
  const { width, height, rgba } = decoded;
  const { labelMap, clusters, cornerSpeckIds } = extractCohesiveClusters(rgba, width, height);

  const exclusion = clearCenter
    ? avoidBox || { x0: 0.28, y0: 0.22, x1: 0.72, y1: 0.78 }
    : null;

  const selected = [];
  const removed = [];
  for (const c of clusters) {
    const hitsExclusion = exclusion
      ? (avoidBox
          ? boxOverlapsNormalized(c.normBox, exclusion)
          : c.cx > exclusion.x0 && c.cx < exclusion.x1 && c.cy > exclusion.y0 && c.cy < exclusion.y1)
      : false;
    if (hitsExclusion) {
      removed.push(c);
    } else {
      selected.push(c);
    }
  }
  const fallbackKept = selected.length === 0;
  const finalSet = fallbackKept ? clusters.slice(1) : selected; // Never wipe whole canvas
  const finalIds = new Set(finalSet.map((c) => c.id));
  const allowed = new Set();
  for (const c of finalSet) {
    for (const id of c.rawIdSet) allowed.add(id);
  }
  writeMaskedPng(width, height, rgba, labelMap, allowed, dstFile);

  const report = {
    sourceFile: path.basename(srcFile),
    outFile: path.basename(dstFile),
    resolution: [width, height],
    avoidBox: exclusion ? [exclusion.x0, exclusion.y0, exclusion.x1, exclusion.y1] : null,
    fallbackApplied: fallbackKept,
    cornerSpecks: cornerSpeckIds.size,
    totalClusters: clusters.length,
    keptClusters: finalSet.length,
    removedClusters: clusters.length - finalSet.length,
    clusters: clusters.map((c, idx) => {
      const kept = finalIds.has(c.id);
      return {
        index: idx + 1,
        id: c.id,
        status: kept ? 'kept' : 'removed',
        areaPx: c.count,
        center: [c.cx, c.cy],
        sourceBox: c.normBox,
        destBox: kept ? c.normBox : null,
        sourcePxBox: [c.minX, c.minY, c.maxX - c.minX + 1, c.maxY - c.minY + 1],
        dx: 0,
        dy: 0,
        scale: 1.0,
      };
    }),
  };

  if (reportPath) {
    safeWriteFileNoFollow(reportPath, Buffer.from(JSON.stringify(report, null, 2), 'utf8'));
  }
  return {
    keptClusters: finalSet.length,
    removedClusters: report.removedClusters,
    totalClusters: clusters.length,
    outPath: dstFile,
    reportPath: reportPath || null,
    report,
  };
}

export function splitIntoBuckets(srcFile, outDir, { buckets = 2, prefix = null, reportPath = null } = {}) {
  const decoded = decodePngRgba(srcFile);
  if (!decoded?.rgba) throw new Error(`Cannot decode RGBA PNG: ${srcFile}`);
  const { width, height, rgba } = decoded;
  const { labelMap, clusters } = extractCohesiveClusters(rgba, width, height);

  const boundedBuckets = Math.min(MAX_SPLIT_BUCKETS, Math.max(1, Number.isFinite(Number(buckets)) ? Math.floor(Number(buckets)) : 2));
  const k = Math.max(1, Math.min(boundedBuckets, clusters.length));
  const rawPrefix = prefix ? path.basename(String(prefix)).replace(/[^a-zA-Z0-9._-]/g, '_') : '';
  const stem = rawPrefix && rawPrefix !== '.' && rawPrefix !== '..'
    ? rawPrefix
    : path.basename(srcFile, path.extname(srcFile));
  const absOutDir = path.resolve(outDir);
  if (fs.existsSync(absOutDir)) {
    const st = fs.lstatSync(absOutDir);
    if (st.isSymbolicLink() || !st.isDirectory()) {
      throw new Error(`Refusing symlink or non-directory output folder: ${outDir}`);
    }
  }
  const bucketLists = Array.from({ length: k }, () => []);
  clusters.forEach((c, i) => bucketLists[i % k].push(c));

  const outputs = [];
  const clusterReport = [];
  bucketLists.forEach((list, bIdx) => {
    const allowed = new Set();
    for (const c of list) for (const id of c.rawIdSet) allowed.add(id);
    const outPath = path.join(absOutDir, `${stem}_split_${bIdx + 1}.png`);
    writeMaskedPng(width, height, rgba, labelMap, allowed, outPath);
    outputs.push({ file: outPath, clusterCount: list.length });
    list.forEach((c) => {
      clusterReport.push({
        bucket: bIdx + 1,
        outFile: path.basename(outPath),
        id: c.id,
        status: 'kept',
        areaPx: c.count,
        center: [c.cx, c.cy],
        sourceBox: c.normBox,
        destBox: c.normBox,
        sourcePxBox: [c.minX, c.minY, c.maxX - c.minX + 1, c.maxY - c.minY + 1],
        dx: 0,
        dy: 0,
        scale: 1.0,
      });
    });
  });
  if (reportPath) {
    safeWriteFileNoFollow(
      reportPath,
      Buffer.from(
        JSON.stringify(
          {
            sourceFile: path.basename(srcFile),
            resolution: [width, height],
            buckets: outputs.length,
            outputs: outputs.map((o) => ({ file: path.basename(o.file), clusterCount: o.clusterCount })),
            clusters: clusterReport,
          },
          null,
          2
        ),
        'utf8'
      )
    );
  }
  return outputs;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  const args = process.argv.slice(2);
  const cmd = args[0];
  const target = args[1];

  if (!cmd || !target) {
    console.log(
      'Usage:\n' +
      '  bun split-components.mjs inspect <input.png> [--json]\n' +
      '  bun split-components.mjs clean-specks <input.png|dir> --out <file|dir>\n' +
      '  bun split-components.mjs repack-peripheral <input.png> --out <output.png> [--keep-center] [--avoid-box x0,y0,x1,y1] [--report <report.json>]\n' +
      '  bun split-components.mjs split-layers <input.png> --out-dir <dir> [--buckets=2|3] [--prefix=name] [--report <report.json>]'
    );
    process.exit(1);
  }

  if (cmd === 'inspect') {
    const decoded = decodePngRgba(target);
    if (!decoded?.rgba) throw new Error(`Cannot decode RGBA PNG: ${target}`);
    const res = extractCohesiveClusters(decoded.rgba, decoded.width, decoded.height);
    const summary = {
      file: path.basename(target),
      resolution: `${decoded.width}x${decoded.height}`,
      cornerSpecks: res.cornerSpeckIds.size,
      clusterCount: res.clusters.length,
      clusters: res.clusters.map((c) => ({ count: c.count, center: [c.cx, c.cy], normBox: c.normBox })),
    };
    console.log(JSON.stringify(summary, null, 2));
  } else if (cmd === 'clean-specks') {
    const outTarget = parseFlag(args, '--out', null);
    if (!outTarget) throw new Error('--out is required for clean-specks');
    const stat = fs.lstatSync(target);
    if (stat.isSymbolicLink()) throw new Error(`Refusing symlink target: ${target}`);
    if (stat.isDirectory()) {
      let totalTrimmed = 0;
      for (const f of fs.readdirSync(target).filter((n) => /\.png$/i.test(n))) {
        const srcEntry = path.join(target, f);
        try {
          if (fs.lstatSync(srcEntry).isSymbolicLink()) continue;
        } catch {
          continue;
        }
        const res = cleanCornerSpecksFile(srcEntry, path.join(outTarget, f));
        totalTrimmed += res.trimmed;
      }
      console.log(`✓ Cleaned specks across directory into ${outTarget} (removed=${totalTrimmed})`);
    } else {
      const res = cleanCornerSpecksFile(target, outTarget);
      console.log(`✓ Cleaned specks (${res.trimmed} corner speck(s)) -> ${outTarget}`);
    }
  } else if (cmd === 'repack-peripheral') {
    const outPath = parseFlag(args, '--out', null);
    if (!outPath) throw new Error('--out is required for repack-peripheral');
    const avoidBox = parseAvoidBox(parseFlag(args, '--avoid-box', null));
    const reportPath = parseFlag(args, '--report', null);
    const res = repackPeripheral(target, outPath, {
      clearCenter: !args.includes('--keep-center'),
      avoidBox,
      reportPath,
    });
    console.log(
      `✓ Repacked ${res.keptClusters}/${res.totalClusters} peripheral clusters -> ${res.outPath}` +
        (res.reportPath ? ` (report: ${res.reportPath})` : '')
    );
  } else if (cmd === 'split-layers') {
    const outDir = parseFlag(args, '--out-dir', '') || path.dirname(target);
    const buckets = parseInt(parseFlag(args, '--buckets', '2'), 10) || 2;
    const prefix = parseFlag(args, '--prefix', null);
    const reportPath = parseFlag(args, '--report', null);
    const outs = splitIntoBuckets(target, outDir, { buckets, prefix, reportPath });
    console.log(`✓ Split into ${outs.length} sublayer PNGs:`, JSON.stringify(outs));
  } else {
    throw new Error(`Unknown command: ${cmd}`);
  }
}
