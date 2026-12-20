#!/usr/bin/env node

/**
 * 2.5D Parallax Scene Scaffolder v4.0
 *
 * Capabilities:
 * - Propagates 7D Edge Topology (`FULL_WIDTH_TERRAIN`, `CORNER_VIGNETTE`, `FLOATING_CUTOUT`, `LOOPABLE_STRIP`),
 *   `cornerAnchor`, `swayPivot`, and `hasBakedShadow` guards into generated scenes.
 * - Accepts `--config <plan.json>`, `--depth=low|medium|high`, `--qa-html`, and `--vendor-three`.
 * - Computes exact relative import/asset paths from output targets to `--copy-to`.
 * - Archives timestamped creative run snapshots under `.parallax/runs/<timestamp>/`.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  analyzeDirectory,
  summarizeScene,
  generateQaContactSheet,
  assertRegularFileNoSymlink,
  safeWriteFileNoFollow,
} from './analyze-layers.mjs';
import { cleanCornerSpecksFile } from './split-components.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TEMPLATES_DIR = path.resolve(__dirname, '../assets/templates');
const ICONS_DIR = path.resolve(__dirname, '../assets/icons');

const ALLOWED_PARTICLES = new Set(['AmbientDust', 'Fireflies', 'PaperConfetti', 'SnowAndPetals']);
const ALLOWED_FRAMING_MODES = new Set(['smart-crop', 'contain-blur', 'wide-stage', 'cover', 'contain']);
const ALLOWED_CAMERA_TYPES = new Set(['perspective', 'orthographic']);
const ALLOWED_GYRO_MODES = new Set(['auto', 'opt-in', 'off']);
const ALLOWED_MATERIAL_ROLES = new Set(['RIGID_STATIC', 'ORGANIC_COMPLIANT', 'FLUID_AMBIENT']);
const ALLOWED_EDGE_TOPOLOGIES = new Set(['FULL_WIDTH_TERRAIN', 'CORNER_VIGNETTE', 'FLOATING_CUTOUT', 'LOOPABLE_STRIP']);
const ALLOWED_THREE_SRCS = new Set(['./three.module.min.js', 'https://esm.sh/three@0.162.0']);
const VALUE_FLAGS = new Set(['--mode', '--depth', '--copy-to', '--write', '--particles', '--config', '--bleed']);

const DEPTH_PRESETS = {
  low: { parallaxScale: 0.65, motionProfile: 'low', bleed: 1.08, tiltScale: 0.7 },
  medium: { parallaxScale: 1.0, motionProfile: 'medium', bleed: 1.12, tiltScale: 1.0 },
  high: { parallaxScale: 1.65, motionProfile: 'high', bleed: 1.20, tiltScale: 1.35 },
};

let runSeq = 0;

function parseFlag(args, flagName, fallback = null) {
  const eq = args.find((a) => a.startsWith(`${flagName}=`));
  if (eq) return eq.slice(flagName.length + 1);
  const idx = args.indexOf(flagName);
  if (idx >= 0 && idx + 1 < args.length && !args[idx + 1].startsWith('--')) return args[idx + 1];
  return fallback;
}

function findPositionalArg(args) {
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a.startsWith('--')) {
      if (!a.includes('=') && VALUE_FLAGS.has(a)) i++;
      continue;
    }
    return a;
  }
  return null;
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeJsonForHtml(value) {
  return JSON.stringify(value, null, 2)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function escapeTplLiteralText(str) {
  return String(str).replace(/\\/g, '\\\\').replace(/`/g, '\\`').replace(/\$\{/g, '\\${');
}

function sanitizeCssColor(val, fallback = '#141312') {
  const s = String(val ?? '').trim();
  if (
    /^#[0-9a-fA-F]{3,8}$/.test(s) ||
    /^[a-zA-Z]{3,24}$/.test(s) ||
    /^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\)$/.test(s)
  ) {
    return s;
  }
  return fallback;
}

function sanitizeFramingMode(val, fallback = 'smart-crop') {
  const s = String(val ?? '').trim();
  return ALLOWED_FRAMING_MODES.has(s) ? s : fallback;
}

function sanitizeEnum(val, allowedSet, fallback) {
  const s = String(val ?? '').trim();
  return allowedSet.has(s) ? s : fallback;
}

function sanitizeAssetPathSpec(val, fallback = '') {
  const s = String(val ?? '').trim();
  if (!s || /[\x00-\x1f'"`$;{}\r\n]/.test(s) || /^(?:javascript|vbscript|file):/i.test(s)) {
    return fallback;
  }
  return s;
}

function assertNoSymlinkAncestors(targetPath) {
  const abs = path.resolve(targetPath);
  const parsed = path.parse(abs);
  let cur = parsed.root;
  const parts = abs.slice(parsed.root.length).split(path.sep).filter(Boolean);
  for (const part of parts) {
    cur = path.join(cur, part);
    if (fs.existsSync(cur)) {
      const st = fs.lstatSync(cur);
      if (st.isSymbolicLink()) {
        throw new Error(`Refusing symlink path component: ${cur}`);
      }
    }
  }
  return abs;
}

function makeRunId() {
  const d = new Date();
  const p = (n, w = 2) => String(n).padStart(w, '0');
  runSeq = (runSeq + 1) % 10000;
  return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}_${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}_${p(d.getUTCMilliseconds(), 3)}_${runSeq}`;
}

function resolveProjectRoot(writeTarget) {
  if (!writeTarget) return process.cwd();
  const resolved = path.resolve(writeTarget);
  if (/\.(jsx|tsx|js|html)$/i.test(writeTarget)) {
    const parent = path.dirname(resolved);
    const parentParent = path.dirname(parent);
    if (
      path.basename(parent).toLowerCase() === 'src' &&
      parent !== process.cwd() &&
      parentParent !== path.parse(parent).root
    ) {
      return parentParent;
    }
    return parent;
  }
  return resolved;
}

function writeRunSnapshot(projectRoot, snapshotObj) {
  assertNoSymlinkAncestors(projectRoot);
  const runDir = path.join(projectRoot, '.parallax', 'runs', makeRunId());
  assertNoSymlinkAncestors(runDir);
  fs.mkdirSync(runDir, { recursive: true });
  const snapshot = JSON.stringify(snapshotObj, null, 2);
  safeWriteFileNoFollow(path.join(runDir, 'plan.json'), snapshot, 'utf8');
  safeWriteFileNoFollow(path.join(projectRoot, '.parallax', 'latest.json'), snapshot, 'utf8');
  return runDir;
}

function installFavicons(targetRoot, { isLite = false } = {}) {
  if (!fs.existsSync(ICONS_DIR)) return;
  assertNoSymlinkAncestors(targetRoot);
  const iconDest = isLite ? targetRoot : path.join(targetRoot, 'public');
  assertNoSymlinkAncestors(iconDest);
  fs.mkdirSync(iconDest, { recursive: true });
  for (const name of ['favicon.ico', 'favicon.svg']) {
    const src = path.join(ICONS_DIR, name);
    const dst = path.join(iconDest, name);
    if (fs.existsSync(src)) {
      if (fs.existsSync(dst) && fs.lstatSync(dst).isSymbolicLink()) {
        throw new Error(`Refusing symlink destination: ${dst}`);
      }
      fs.copyFileSync(src, dst);
    }
  }
  if (!isLite) {
    const indexPath = path.join(targetRoot, 'index.html');
    if (fs.existsSync(indexPath)) {
      assertRegularFileNoSymlink(indexPath);
      const html = fs.readFileSync(indexPath, 'utf8');
      const headCloseIdx = html.toLowerCase().lastIndexOf('</head>');
      if (!html.includes('favicon.ico') && headCloseIdx >= 0) {
        const links =
          '    <link rel="icon" href="/favicon.ico" sizes="any" />\n' +
          '    <link rel="icon" href="/favicon.svg" type="image/svg+xml" />\n';
        const nextHtml = `${html.slice(0, headCloseIdx)}${links}  ${html.slice(headCloseIdx)}`;
        safeWriteFileNoFollow(indexPath, nextHtml, 'utf8');
      }
    }
  }
}

export function copyAssetsCleanly(sourceDir, destDir, files, options = {}) {
  assertNoSymlinkAncestors(sourceDir);
  assertNoSymlinkAncestors(destDir);
  const absSrcDir = path.resolve(sourceDir);
  const absDestDir = path.resolve(destDir);
  fs.mkdirSync(absDestDir, { recursive: true });

  const safeFiles = files.filter((f) => typeof f === 'string' && f.length > 0 && path.basename(f) === f);
  const expectedSet = new Set(safeFiles.map((f) => f.toLowerCase()));
  const cleanSet = new Set((options.cleanFiles || []).map((f) => String(f).toLowerCase()));
  for (const existing of fs.readdirSync(absDestDir)) {
    if (/\.(png|jpg|jpeg|webp)$/i.test(existing) && !expectedSet.has(existing.toLowerCase())) {
      const target = path.join(absDestDir, existing);
      try {
        const st = fs.lstatSync(target);
        if (!st.isSymbolicLink() && st.isFile()) {
          fs.unlinkSync(target);
        }
      } catch {
        // skip
      }
    }
  }
  let cleanedCount = 0;
  for (const file of safeFiles) {
    const src = path.join(absSrcDir, file);
    const dst = path.join(absDestDir, file);
    if (!fs.existsSync(src)) continue;
    assertRegularFileNoSymlink(src);
    if (fs.existsSync(dst) && fs.lstatSync(dst).isSymbolicLink()) {
      throw new Error(`Refusing symlink asset destination: ${dst}`);
    }
    if (cleanSet.has(file.toLowerCase()) && /\.png$/i.test(file)) {
      const res = cleanCornerSpecksFile(src, dst);
      if ((res?.trimmed || 0) > 0) cleanedCount++;
    } else {
      fs.copyFileSync(src, dst);
    }
  }
  return cleanedCount;
}

export function applyCreativePlan(analyzedLayers, plan = {}, preset = DEPTH_PRESETS.medium) {
  const layerOverrides = plan.layers || {};
  const splitResources = plan.splitResources || {};
  const useSuggestedStage = Boolean(plan.applySuggestedStage);

  const mapped = analyzedLayers.map((l, idx) => {
    const ov = layerOverrides[l.file] || {};
    const stg = useSuggestedStage && l.suggestedStage ? l.suggestedStage : {};
    const resolvedFile = ov.useSplitFile || splitResources[l.file]?.file || l.file;
    return {
      ...l,
      ...ov,
      file: resolvedFile,
      sourceFile: ov.useSplitFile || splitResources[l.file] ? l.file : l.sourceFile,
      zDepth: ov.z ?? ov.zDepth ?? l.zDepth,
      scale: ov.scale ?? stg.scale ?? l.scale ?? 1.0,
      offsetX: ov.offsetX ?? stg.offsetX ?? l.offsetX ?? 0.0,
      offsetY: ov.offsetY ?? stg.offsetY ?? l.offsetY ?? 0.0,
      opacity: ov.opacity ?? l.opacity ?? 1.0,
      emitterStrength: ov.emitterStrength ?? l.emitterStrength ?? 0.0,
      blendMode: ov.blendMode ?? l.blendMode ?? 'normal',
      floatAmp: ov.floatAmp ?? l.floatAmp ?? 0.0,
      floatSpeed: ov.floatSpeed ?? l.floatSpeed ?? 0.4,
      floatPhase: ov.floatPhase ?? l.floatPhase ?? 0.0,
      rotSwayDeg: ov.rotSwayDeg ?? l.rotSwayDeg ?? 0.0,
      spinSpeed: ov.spinSpeed ?? l.spinSpeed ?? 0.0,
      wide: ov.wide ?? l.wide ?? null,
      visible: ov.visible !== undefined ? ov.visible : (l.visible !== undefined ? l.visible : true),
      edgeTopology: ov.edgeTopology || l.edgeTopology,
      cornerAnchor: ov.cornerAnchor !== undefined ? ov.cornerAnchor : l.cornerAnchor,
      swayPivot: ov.swayPivot !== undefined ? ov.swayPivot : l.swayPivot,
      maxTiltScale: ov.maxTiltScale ?? parseFloat(((l.maxTiltScale ?? 1.0) * preset.tiltScale).toFixed(2)),
      _origOrder: idx,
    };
  });

  if (Array.isArray(plan.extraLayers)) {
    plan.extraLayers.forEach((ex, exIdx) => {
      if (!ex?.file) return;
      mapped.push({
        materialRole: 'RIGID_STATIC',
        edgeTopology: 'FLOATING_CUTOUT',
        cornerAnchor: null,
        swayPivot: 0,
        hasBakedShadow: false,
        x: 0,
        y: 0,
        parallaxFactor: 0.08,
        uvFactor: 0.02,
        scrollFX: 0,
        scrollFY: 0,
        wiggle: 0,
        windUvFlutter: 0,
        windZones: null,
        rigidZones: null,
        driftSpeed: 0,
        ripple: 0,
        breath: 0,
        rigidBox: [0, 0, 0, 0],
        repeatX: 1,
        isPixelArt: false,
        isFocalCandidate: false,
        isHero: false,
        isVignette: false,
        centerX: 0.5,
        focusY: 0.5,
        normBbox: null,
        depthScale: 0.05,
        avgColor: '#141312',
        width: 1024,
        height: 1024,
        aspect: 1.0,
        ...ex,
        zDepth: ex.z ?? ex.zDepth ?? 20,
        scale: ex.scale ?? 1.0,
        offsetX: ex.offsetX ?? 0.0,
        offsetY: ex.offsetY ?? 0.0,
        opacity: ex.opacity ?? 1.0,
        emitterStrength: ex.emitterStrength ?? 0.0,
        blendMode: ex.blendMode ?? 'normal',
        floatAmp: ex.floatAmp ?? 0.0,
        floatSpeed: ex.floatSpeed ?? 0.4,
        floatPhase: ex.floatPhase ?? 0.0,
        rotSwayDeg: ex.rotSwayDeg ?? 0.0,
        spinSpeed: ex.spinSpeed ?? 0.0,
        wide: ex.wide ?? null,
        visible: ex.visible !== undefined ? ex.visible : true,
        maxTiltScale: ex.maxTiltScale ?? preset.tiltScale,
        _origOrder: mapped.length + exIdx,
      });
    });
  }

  mapped.sort((a, b) => {
    const dz = (a.zDepth ?? a.z ?? 0) - (b.zDepth ?? b.z ?? 0);
    return dz !== 0 ? dz : a._origOrder - b._origOrder;
  });
  return mapped;
}

export function generateSceneCode(layers, options = {}) {
  const summary = summarizeScene(layers);
  const plan = options.plan || {};
  const presetKey = (plan.depthPreset || options.depthPreset || 'medium').toLowerCase();
  const preset = DEPTH_PRESETS[presetKey] || DEPTH_PRESETS.medium;
  const finalLayers = applyCreativePlan(layers, plan, preset);

  const resourcePrefix = sanitizeAssetPathSpec(options.resourcePrefix, './resources/') || './resources/';
  const auxImports = [];
  const imports = finalLayers
    .map((l, i) => {
      const safeFile = path.basename(String(l.file || `layer_${i}.png`));
      const safeImport = sanitizeAssetPathSpec(l.importPath, '') || `${resourcePrefix}${safeFile}`;
      return `import layer${i}Url from ${JSON.stringify(safeImport)};`;
    })
    .join('\n');

  finalLayers.forEach((l, i) => {
    const dSpec = sanitizeAssetPathSpec(l.depthMapUrl || l.depthMapFile, '');
    if (dSpec && !/^(\/|https?:|data:|blob:)/i.test(dSpec)) {
      const dFile = path.basename(dSpec);
      auxImports.push(`import depth${i}Url from ${JSON.stringify(`${resourcePrefix}${dFile}`)};`);
      l._resolvedDepthExpr = `depth${i}Url`;
    } else if (dSpec) {
      l._resolvedDepthExpr = JSON.stringify(dSpec);
    } else {
      l._resolvedDepthExpr = 'null';
    }

    const wSpec = sanitizeAssetPathSpec(l.windMaskUrl || l.windMaskFile, '');
    if (wSpec && !/^(\/|https?:|data:|blob:)/i.test(wSpec)) {
      const wFile = path.basename(wSpec);
      auxImports.push(`import windMask${i}Url from ${JSON.stringify(`${resourcePrefix}${wFile}`)};`);
      l._resolvedWindMaskExpr = `windMask${i}Url`;
    } else if (wSpec) {
      l._resolvedWindMaskExpr = JSON.stringify(wSpec);
    } else {
      l._resolvedWindMaskExpr = 'null';
    }
  });
  const allImports = [imports, ...auxImports].filter(Boolean).join('\n');

  const layerDefinitions = finalLayers
    .map((l, i) => {
      const safeRole = sanitizeEnum(l.materialRole, ALLOWED_MATERIAL_ROLES, 'RIGID_STATIC');
      const safeTopo = sanitizeEnum(l.edgeTopology, ALLOWED_EDGE_TOPOLOGIES, 'FULL_WIDTH_TERRAIN');
      const safeAnchor = l.cornerAnchor ? JSON.stringify(String(l.cornerAnchor)) : 'null';
      const safeAvgColor = JSON.stringify(sanitizeCssColor(l.avgColor, '#141312'));
      return `    {
      url: layer${i}Url,
      depthMapUrl: ${l._resolvedDepthExpr},
      windMaskUrl: ${l._resolvedWindMaskExpr},
      file: ${JSON.stringify(path.basename(String(l.file || '')))},
      width: ${Number(l.width) || 1920},
      height: ${Number(l.height) || 1080},
      aspect: ${Number(l.aspect) || 1.778},
      alphaCovNum: ${Number(l.alphaCovNum ?? 0.5)},
      materialRole: ${JSON.stringify(safeRole)},
      edgeTopology: ${JSON.stringify(safeTopo)},
      cornerAnchor: ${safeAnchor},
      swayPivot: ${Number(l.swayPivot ?? 0.0)},
      hasBakedShadow: ${Boolean(l.hasBakedShadow)},
      z: ${Number(l.zDepth ?? (l.z ?? i * 8))},
      x: ${Number(l.x ?? 0)},
      y: ${Number(l.y ?? 0)},
      scale: ${Number(l.scale ?? 1.0)},
      offsetX: ${Number(l.offsetX ?? 0.0)},
      offsetY: ${Number(l.offsetY ?? 0.0)},
      opacity: ${Number(l.opacity ?? 1.0)},
      emitterStrength: ${Number(l.emitterStrength ?? 0.0)},
      blendMode: ${JSON.stringify(String(l.blendMode || 'normal'))},
      parallaxFactor: ${Number(l.parallaxFactor ?? 0.05)},
      uvFactor: ${Number(l.uvFactor ?? 0.02)},
      scrollFX: ${Number(l.scrollFX ?? 0.0)},
      scrollFY: ${Number(l.scrollFY ?? 0.0)},
      wiggle: ${Number(l.wiggle ?? 0.0)},
      windUvFlutter: ${Number(l.windUvFlutter ?? 0.0)},
      windZones: ${JSON.stringify(l.windZones || null)},
      rigidZones: ${JSON.stringify(l.rigidZones || null)},
      driftSpeed: ${Number(l.driftSpeed ?? 0.0)},
      ripple: ${Number(l.ripple ?? 0.0)},
      breath: ${Number(l.breath ?? 0.0)},
      floatAmp: ${Number(l.floatAmp ?? 0.0)},
      floatSpeed: ${Number(l.floatSpeed ?? 0.4)},
      floatPhase: ${Number(l.floatPhase ?? 0.0)},
      rotSwayDeg: ${Number(l.rotSwayDeg ?? 0.0)},
      spinSpeed: ${Number(l.spinSpeed ?? 0.0)},
      maxTiltScale: ${Number(l.maxTiltScale ?? 1.0)},
      rigidBox: ${JSON.stringify(l.rigidBox || [0, 0, 0, 0])},
      repeatX: ${Number(l.repeatX ?? 1)},
      isPixelArt: ${Boolean(l.isPixelArt)},
      isHero: ${Boolean(l.isFocalCandidate || l.isHero)},
      isVignette: ${Boolean(l.isVignette)},
      visible: ${l.visible !== false},
      centerX: ${Number(l.centerX ?? 0.5)},
      focusY: ${Number(l.focusY ?? 0.5)},
      normBbox: ${JSON.stringify(l.normBbox || null)},
      mobile: ${JSON.stringify(l.mobile || null)},
      wide: ${JSON.stringify(l.wide || null)},
      depthScale: ${Number(l.depthScale ?? 0.05)},
      avgColor: ${safeAvgColor},
    },`;
    })
    .join('\n');

  const focalLayer = finalLayers.find((l) => l.isHero || l.isFocalCandidate);
  const focalZ = Number(plan.heroFocusZ ?? options.focalZ ?? focalLayer?.zDepth ?? summary.heroZ ?? 31.7) || 31.7;
  const mobileFocusX = Number(plan.mobileFocusX ?? options.mobileFocusX ?? focalLayer?.centerX ?? 0.5);
  const mobileFocusY = Number(plan.mobileFocusY ?? options.mobileFocusY ?? focalLayer?.focusY ?? 0.5);
  const mobileFocusProp = `\n      mobileFocusX={${(Number.isFinite(mobileFocusX) ? mobileFocusX : 0.5).toFixed(3)}}\n      mobileFocusY={${(Number.isFinite(mobileFocusY) ? mobileFocusY : 0.5).toFixed(3)}}`;
  const cameraType = sanitizeEnum(plan.cameraType || options.cameraType, ALLOWED_CAMERA_TYPES, 'perspective');
  const desktopMode = sanitizeFramingMode(
    plan.desktopMode || plan.framingMode || options.desktopMode || options.framingMode || summary.recommendedDesktopFraming || summary.recommendedDefaultFraming,
    'smart-crop'
  );
  const mobileMode = sanitizeFramingMode(
    plan.mobileMode || (summary.sceneAspect >= 0.88 ? (plan.framingMode || options.framingMode) : null) || options.mobileMode || summary.recommendedMobileFraming,
    'smart-crop'
  );
  const tiltReactiveDof = Boolean(plan.tiltReactiveDof ?? options.tiltReactiveDof ?? true);
  const bokehScale = Number(plan.bokehScale ?? options.bokehScale ?? 0.0) || 0.0;
  const dynamicShadow = Number(plan.dynamicShadow ?? options.dynamicShadow ?? summary.recommendedDynamicShadow) || 0.0;
  const lerpFactor = Number(plan.lerpFactor ?? options.lerpFactor ?? 0.06) || 0.06;
  const gyroMode = sanitizeEnum(plan.gyroMode || options.gyroMode, ALLOWED_GYRO_MODES, 'auto');
  const emitter = plan.emitter && typeof plan.emitter === 'object' ? plan.emitter : null;
  const emitterPropStr = emitter ? `\n      emitter={${JSON.stringify(emitter)}}` : '';
  const requestedParticle = plan.particles !== undefined ? plan.particles : (options.particles || 'AmbientDust');
  const particleName = requestedParticle && String(requestedParticle).toLowerCase() === 'none'
    ? null
    : ALLOWED_PARTICLES.has(String(requestedParticle))
    ? String(requestedParticle)
    : 'AmbientDust';
  const hasParticle = Boolean(particleName);
  const particleImport = hasParticle ? `import ${particleName} from './templates/particles/${particleName}';\n` : '';
  const mergedParticleProps = { count: 60, ...(plan.particleProps && typeof plan.particleProps === 'object' ? plan.particleProps : {}) };
  const particleAttrStr = Object.entries(mergedParticleProps)
    .filter(([k, v]) => (
      v !== undefined &&
      v !== null &&
      /^[a-zA-Z][a-zA-Z0-9]*$/.test(k) &&
      !/^on[A-Z]/.test(k) &&
      !['dangerouslySetInnerHTML', 'ref', 'key'].includes(k)
    ))
    .map(([k, v]) => (typeof v === 'string' ? `${k}=${JSON.stringify(v)}` : `${k}={${JSON.stringify(v)}}`))
    .join(' ');
  const particleJsx = hasParticle ? `<${particleName} ${particleAttrStr} />` : 'null';
  const bgColor = sanitizeCssColor(plan.backgroundColor || finalLayers[0]?.avgColor, '#141312');
  const bleedRaw = Number(plan.bleed ?? options.bleed ?? preset.bleed);
  const bleed = Number.isFinite(bleedRaw) ? Math.min(3.0, Math.max(1.0, bleedRaw)) : preset.bleed;
  const customMoods = Array.isArray(plan.moodPresets) && plan.moodPresets.length > 0 ? plan.moodPresets : null;
  const moodPresetsConst = customMoods ? `\nexport const SCENE_MOODS = ${JSON.stringify(customMoods, null, 2)};\n` : '';
  const moodPropStr = customMoods ? `\n      moodPresets={SCENE_MOODS}` : '';
  const titleProp = plan.title ? `\n      title=${JSON.stringify(String(plan.title))}` : '';
  const subtitleProp = plan.subtitle ? `\n      subtitle=${JSON.stringify(String(plan.subtitle))}` : '';

  const tplSafeParticleImport = escapeTplLiteralText(particleImport);
  const tplSafeAllImports = escapeTplLiteralText(allImports);
  const tplSafeMoodConsts = escapeTplLiteralText(moodPresetsConst);
  const tplSafeEmitterProp = escapeTplLiteralText(emitterPropStr);
  const tplSafeTitleProp = escapeTplLiteralText(titleProp);
  const tplSafeSubtitleProp = escapeTplLiteralText(subtitleProp);
  const tplSafeParticleJsx = escapeTplLiteralText(particleJsx);

  return `import React, { useState, useCallback } from 'react';
import Scene from './templates/Scene';
${particleImport}${allImports}

export const PARALLAX_LAYERS = [
${layerDefinitions}
];
${moodPresetsConst}
export default function ParallaxHero({ showStudio = true }) {
  const [studioActive, setStudioActive] = useState(showStudio);

  const generateCleanExportCode = useCallback((liveTelemetry = {}, liveLayers = PARALLAX_LAYERS) => {
    const fileToIdx = Object.fromEntries(PARALLAX_LAYERS.map((orig, i) => [orig.file, i]));
    const cleanTelemetry = { ...(liveTelemetry || {}) };
    delete cleanTelemetry.depthDebug;
    const cleanLayers = liveLayers.map((l, idx) => {
      const origIdx = fileToIdx[l.file] ?? idx;
      return {
        ...l,
        url: \`__layer\${origIdx}Url__\`,
        ...(l.depthMapUrl && typeof l.depthMapUrl === 'string' && !/^(?:\\/|https?:|data:|blob:)/i.test(l.depthMapUrl) ? { depthMapUrl: \`__depth\${origIdx}Url__\` } : {}),
        ...(l.windMaskUrl && typeof l.windMaskUrl === 'string' && !/^(?:\\/|https?:|data:|blob:)/i.test(l.windMaskUrl) ? { windMaskUrl: \`__windMask\${origIdx}Url__\` } : {}),
      };
    });
    const serialized = JSON.stringify(cleanLayers, null, 2).replace(/"__(layer\\d+Url|depth\\d+Url|windMask\\d+Url)__"/g, '$1');
    return \`import React from 'react';
import Scene from './templates/Scene';
${tplSafeParticleImport}${tplSafeAllImports}

export const PARALLAX_LAYERS = \${serialized};
${tplSafeMoodConsts}
export default function ParallaxBackground({ fillContainer = false }) {
  return (
    <Scene
      layersConfig={PARALLAX_LAYERS}
      cameraType=${JSON.stringify(cameraType)}
      desktopMode=${JSON.stringify(desktopMode)}
      mobileMode=${JSON.stringify(mobileMode)}${mobileFocusProp}
      bleed={${bleed}}
      heroFocusZ={\${liveTelemetry.focalTargetZ ?? ${focalZ}}}
      bokehScale={\${liveTelemetry.bokehScale ?? ${bokehScale}}}
      lerpFactor={\${liveTelemetry.lerpAlpha ?? ${lerpFactor}}}
      gyroMode=${JSON.stringify(gyroMode)}
      tiltReactiveDof={${tiltReactiveDof}}${tplSafeEmitterProp}
      initialTelemetry={\${JSON.stringify({ parallaxScale: ${preset.parallaxScale}, motionProfile: ${JSON.stringify(preset.motionProfile)}, desktopMode: ${JSON.stringify(desktopMode)}, mobileMode: ${JSON.stringify(mobileMode)}, ...cleanTelemetry })}}
      backgroundColor=${JSON.stringify(bgColor)}${moodPropStr}${tplSafeTitleProp}${tplSafeSubtitleProp}
      fillContainer={fillContainer}
      showStudio={false}
      particles={${tplSafeParticleJsx}}
    />
  );
}
\`;
  }, []);

  return (
    <Scene
      layersConfig={PARALLAX_LAYERS}
      cameraType=${JSON.stringify(cameraType)}
      desktopMode=${JSON.stringify(desktopMode)}
      mobileMode=${JSON.stringify(mobileMode)}${mobileFocusProp}
      bleed={${bleed}}
      heroFocusZ={${focalZ}}
      bokehScale={${bokehScale}}
      lerpFactor={${lerpFactor}}
      gyroMode=${JSON.stringify(gyroMode)}
      tiltReactiveDof={${tiltReactiveDof}}${emitterPropStr}
      initialTelemetry={{ dynamicShadow: ${dynamicShadow}, parallaxScale: ${preset.parallaxScale}, motionProfile: ${JSON.stringify(preset.motionProfile)}, desktopMode: ${JSON.stringify(desktopMode)}, mobileMode: ${JSON.stringify(mobileMode)} }}
      backgroundColor=${JSON.stringify(bgColor)}${moodPropStr}${titleProp}${subtitleProp}
      showStudio={studioActive}
      onFinalize={() => setStudioActive(false)}
      generateCleanExportCode={generateCleanExportCode}
      particles={${particleJsx}}
    />
  );
}
`;
}

export function generateLiteHtml(layers, options = {}) {
  const template = fs.readFileSync(path.join(TEMPLATES_DIR, 'liteTemplate.html'), 'utf8');
  const summary = summarizeScene(layers);
  const assetDirRel = sanitizeAssetPathSpec(options.assetDirRel, './resources') || './resources';
  const plan = options.plan || {};
  const presetKey = (plan.depthPreset || options.depthPreset || 'medium').toLowerCase();
  const preset = DEPTH_PRESETS[presetKey] || DEPTH_PRESETS.medium;
  const finalLayers = applyCreativePlan(layers, plan, preset);

  const manifest = finalLayers.map((l, idx) => {
    const zVal = l.zDepth ?? l.z;
    const norm = zVal !== undefined
      ? Math.min(1, Math.max(0, zVal / 50.0))
      : (finalLayers.length > 1 ? idx / (finalLayers.length - 1) : 0);
    const bz = parseFloat((-3.0 + norm * 4.1).toFixed(2));
    const medium = parseFloat((0.025 + norm * 0.415).toFixed(3));
    const low = parseFloat((medium * 0.65).toFixed(3));
    const high = parseFloat((medium * 1.65).toFixed(3));
    const safeFile = path.basename(String(l.file || `layer_${idx}.png`));
    return {
      id: `layer_${idx}`,
      name: safeFile,
      src: `${assetDirRel.replace(/\/$/, '')}/${safeFile}`,
      width: l.width || 1920,
      height: l.height || 1080,
      aspect: l.aspect || 1.778,
      alphaCovNum: l.alphaCovNum ?? 0.5,
      bz,
      lowFactor: low,
      mediumFactor: medium,
      highFactor: high,
      scale: l.scale ?? 1.0,
      offsetX: l.offsetX ?? 0.0,
      offsetY: l.offsetY ?? 0.0,
      opacity: l.opacity ?? 1.0,
      blendMode: l.blendMode || 'normal',
      floatAmp: l.floatAmp ?? 0.0,
      floatSpeed: l.floatSpeed ?? 0.4,
      floatPhase: l.floatPhase ?? 0.0,
      rotSwayDeg: l.rotSwayDeg ?? 0.0,
      spinSpeed: l.spinSpeed ?? 0.0,
      wide: l.wide || null,
      visible: l.visible !== false,
      edgeTopology: l.edgeTopology || 'FULL_WIDTH_TERRAIN',
      cornerAnchor: l.cornerAnchor || null,
      scrollFX: l.scrollFX ?? 0,
      scrollFY: l.scrollFY ?? 0,
      driftSpeed: l.driftSpeed ?? 0,
      repeatX: l.repeatX ?? 1,
      isPixelArt: Boolean(l.isPixelArt),
      isHero: Boolean(l.isFocalCandidate || l.isHero),
      centerX: l.centerX ?? 0.5,
      focusY: l.focusY ?? 0.5,
      normBbox: l.normBbox || null,
    };
  });

  const focalLayer = finalLayers.find((l) => l.isHero || l.isFocalCandidate);
  const mfxNum = Number(plan.mobileFocusX ?? options.mobileFocusX ?? focalLayer?.centerX ?? 0.5);
  const mfyNum = Number(plan.mobileFocusY ?? options.mobileFocusY ?? focalLayer?.focusY ?? 0.5);
  const mobileFocusX = Number.isFinite(mfxNum) ? mfxNum : 0.5;
  const mobileFocusY = Number.isFinite(mfyNum) ? mfyNum : 0.5;
  const bgColor = sanitizeCssColor(plan.backgroundColor || finalLayers[0]?.avgColor, '#141312');
  const desktopMode = sanitizeFramingMode(
    plan.desktopMode || plan.framingMode || options.desktopMode || options.framingMode || summary.recommendedDesktopFraming || summary.recommendedDefaultFraming,
    'smart-crop'
  );
  const mobileMode = sanitizeFramingMode(
    plan.mobileMode || (summary.sceneAspect >= 0.88 ? (plan.framingMode || options.framingMode) : null) || options.mobileMode || summary.recommendedMobileFraming,
    'smart-crop'
  );
  const bleedNum = Number(plan.bleed ?? options.bleed ?? (presetKey === 'high' ? 1.22 : presetKey === 'low' ? 1.10 : 1.15));
  const bleed = Number.isFinite(bleedNum) ? Math.min(3.0, Math.max(1.0, bleedNum)) : 1.15;
  const threeImportSrc = ALLOWED_THREE_SRCS.has(options.threeImportSrc)
    ? options.threeImportSrc
    : 'https://esm.sh/three@0.162.0';

  const replacements = {
    __SCENE_TITLE__: escapeHtml(plan.title || options.title || '2.5D Multiplane Parallax Showcase'),
    __BG_COLOR__: bgColor,
    __LAYER_MANIFEST__: safeJsonForHtml(manifest),
    __BLEED__: String(bleed),
    __THREE_IMPORT_SRC__: threeImportSrc,
    __DEFAULT_DEPTH__: presetKey in DEPTH_PRESETS ? presetKey : 'medium',
    __DESKTOP_MODE__: desktopMode,
    __MOBILE_MODE__: mobileMode,
    __MOBILE_FOCUS_X__: mobileFocusX.toFixed(3),
    __MOBILE_FOCUS_Y__: mobileFocusY.toFixed(3),
  };

  return template.replace(
    /__(?:SCENE_TITLE|BG_COLOR|LAYER_MANIFEST|BLEED|THREE_IMPORT_SRC|DEFAULT_DEPTH|DESKTOP_MODE|MOBILE_MODE|MOBILE_FOCUS_X|MOBILE_FOCUS_Y)__/g,
    (tok) => replacements[tok] ?? tok
  );
}

function findLocalThreeModule(projectRoot) {
  let cur = path.resolve(projectRoot);
  const stopRoot = path.resolve(projectRoot);
  for (let depth = 0; depth < 3; depth++) {
    const candidate = path.join(cur, 'node_modules', 'three', 'build', 'three.module.min.js');
    try {
      const st = fs.lstatSync(candidate);
      if (!st.isSymbolicLink() && st.isFile()) return candidate;
    } catch {
      // not present
    }
    const parent = path.dirname(cur);
    if (parent === cur || !cur.startsWith(stopRoot)) break;
    cur = parent;
  }
  return null;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  const args = process.argv.slice(2);
  const targetAssetsDir = findPositionalArg(args);
  if (!targetAssetsDir) {
    console.log('Usage: bun scaffold-scene.mjs <assets-dir> [--mode=r3f|lite] [--depth=low|medium|high] [--copy-to <dir>] [--write <projectDir|file>] [--particles <Name|none>] [--config <plan.json>] [--qa-html] [--vendor-three] [--clean-specks]');
    process.exit(1);
  }

  const mode = parseFlag(args, '--mode', 'r3f');
  const depthPreset = parseFlag(args, '--depth', null);
  const copyTo = parseFlag(args, '--copy-to', null);
  const writeDir = parseFlag(args, '--write', null);
  const particles = parseFlag(args, '--particles', 'AmbientDust');
  const configPath = parseFlag(args, '--config', null);
  const bleedArg = parseFlag(args, '--bleed', null);
  const vendorThree = args.includes('--vendor-three');
  const qaHtmlFlag = args.includes('--qa-html');
  const keepSpecks = args.includes('--keep-specks');
  const cleanSpecks = args.includes('--clean-specks') && !keepSpecks;
  const applySuggestedFlag = args.includes('--apply-suggested-stage');

  let plan = {};
  if (configPath) {
    assertRegularFileNoSymlink(configPath);
    plan = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  }
  if (applySuggestedFlag && plan.applySuggestedStage === undefined) {
    plan.applySuggestedStage = true;
  }

  const effectivePresetKey = (depthPreset || plan.depthPreset || 'medium').toLowerCase();
  const preset = DEPTH_PRESETS[effectivePresetKey] || DEPTH_PRESETS.medium;
  const bleed = bleedArg ? parseFloat(bleedArg) : (mode === 'lite' ? Math.max(1.15, preset.bleed) : preset.bleed);

  const analyzed = analyzeDirectory(targetAssetsDir, { json: false });

  if (copyTo) {
    const auxFiles = analyzed.flatMap((l) => [l.depthMapFile, l.windMaskFile].filter(Boolean));
    const speckFiles = cleanSpecks
      ? analyzed.filter((l) => Array.isArray(l.cornerSpecks) && l.cornerSpecks.length > 0).map((l) => l.file)
      : [];
    const cleanedCount = copyAssetsCleanly(
      targetAssetsDir,
      path.resolve(copyTo),
      [...analyzed.map((l) => l.file), ...auxFiles],
      { cleanFiles: speckFiles }
    );
    console.log(`✓ Synced ${analyzed.length} assets cleanly into ${copyTo}${cleanedCount > 0 ? ` (${cleanedCount} corner-speck copies scrubbed)` : ''}`);
  }

  if (qaHtmlFlag) {
    const summary = summarizeScene(analyzed);
    const qaBaseDir = resolveProjectRoot(writeDir);
    assertNoSymlinkAncestors(qaBaseDir);
    const qaOut = path.join(qaBaseDir, '.parallax', 'qa-contact-sheet.html');
    generateQaContactSheet(targetAssetsDir, summary, analyzed, qaOut, plan);
    console.log(`✓ Generated Pure-HTML QA Contact Sheet at ${qaOut}`);
  }

  if (mode === 'lite') {
    const isHtmlTarget = Boolean(writeDir && /\.html$/i.test(writeDir));
    const htmlOutDir = writeDir ? (isHtmlTarget ? path.dirname(path.resolve(writeDir)) : path.resolve(writeDir)) : process.cwd();
    let assetDirRel = `./${path.basename(targetAssetsDir)}`;
    if (copyTo) {
      let rel = path.relative(htmlOutDir, path.resolve(copyTo)).replace(/\\/g, '/');
      if (!rel.startsWith('.')) rel = `./${rel}`;
      assetDirRel = rel;
    }

    let threeImportSrc = 'https://esm.sh/three@0.162.0';
    if (vendorThree && writeDir) {
      const projectRoot = resolveProjectRoot(writeDir);
      const foundThree = findLocalThreeModule(projectRoot);
      if (foundThree) {
        assertNoSymlinkAncestors(htmlOutDir);
        const vendoredThreeDest = path.join(htmlOutDir, 'three.module.min.js');
        if (fs.existsSync(vendoredThreeDest) && fs.lstatSync(vendoredThreeDest).isSymbolicLink()) {
          throw new Error(`Refusing symlink destination: ${vendoredThreeDest}`);
        }
        fs.mkdirSync(htmlOutDir, { recursive: true });
        fs.copyFileSync(foundThree, vendoredThreeDest);
        threeImportSrc = './three.module.min.js';
        console.log(`✓ Vendored offline Three.js runtime into ${vendoredThreeDest}`);
      } else {
        process.stderr.write('[2.5D Parallax] Warning: --vendor-three requested, but local node_modules/three/build/three.module.min.js not found. Falling back to esm.sh CDN.\n');
      }
    }

    const html = generateLiteHtml(analyzed, {
      assetDirRel,
      bleed,
      plan,
      depthPreset: effectivePresetKey,
      threeImportSrc,
    });
    if (writeDir) {
      const htmlFile = isHtmlTarget ? path.resolve(writeDir) : path.join(path.resolve(writeDir), 'index.html');
      assertNoSymlinkAncestors(path.dirname(htmlFile));
      safeWriteFileNoFollow(htmlFile, html, 'utf8');
      installFavicons(path.dirname(htmlFile), { isLite: true });
      const projectRoot = resolveProjectRoot(writeDir);
      writeRunSnapshot(projectRoot, { timestamp: new Date().toISOString(), mode: 'lite', depthPreset: effectivePresetKey, bleed, plan, layers: analyzed });
      console.log(`✓ Generated zero-build Lite HTML scene + favicons at ${htmlFile}`);
    } else {
      console.log(html);
    }
  } else {
    const isFileTarget = Boolean(writeDir && /\.(jsx|tsx|js)$/i.test(writeDir));
    const componentOutDir = writeDir
      ? isFileTarget
        ? path.dirname(path.resolve(writeDir))
        : path.resolve(writeDir, 'src')
      : path.resolve('src');

    let resourcePrefix = './resources/';
    if (copyTo) {
      let rel = path.relative(componentOutDir, path.resolve(copyTo)).replace(/\\/g, '/');
      if (!rel.startsWith('.')) rel = `./${rel}`;
      if (!rel.endsWith('/')) rel += '/';
      resourcePrefix = rel;
    }

    const code = generateSceneCode(analyzed, { particles, bleed, plan, depthPreset: effectivePresetKey, resourcePrefix });
    if (writeDir) {
      assertNoSymlinkAncestors(componentOutDir);
      const tplDest = path.resolve(componentOutDir, 'templates');
      const absTemplatesDir = path.resolve(TEMPLATES_DIR);
      if (
        tplDest === absTemplatesDir ||
        tplDest.startsWith(absTemplatesDir + path.sep) ||
        absTemplatesDir.startsWith(tplDest + path.sep)
      ) {
        throw new Error(`Refusing destructive template copy overlapping skill TEMPLATES_DIR: ${tplDest}`);
      }
      if (fs.existsSync(tplDest) && fs.lstatSync(tplDest).isSymbolicLink()) {
        throw new Error(`Refusing symlink templates destination: ${tplDest}`);
      }
      fs.rmSync(tplDest, { recursive: true, force: true });
      fs.mkdirSync(tplDest, { recursive: true });
      fs.cpSync(absTemplatesDir, tplDest, {
        recursive: true,
        force: true,
        filter: (src) => !/(?:^|[\\/])(liteTemplate\.html|dependencies\.json)$/.test(src),
      });

      const outFile = isFileTarget ? path.resolve(writeDir) : path.join(componentOutDir, 'ParallaxHero.jsx');
      safeWriteFileNoFollow(outFile, code, 'utf8');

      // Archive timestamped snapshot + latest pointer & wire favicon.ico/svg
      const projectRoot = resolveProjectRoot(writeDir);
      installFavicons(projectRoot, { isLite: false });
      writeRunSnapshot(projectRoot, { timestamp: new Date().toISOString(), mode: 'r3f', depthPreset: effectivePresetKey, particles, bleed, plan, layers: analyzed });

      console.log(`✓ Scaffolded Pro R3F Studio v4.0 (${outFile} + templates/ + public/favicon.ico + run snapshot)`);
    } else {
      console.log('\n============================================================');
      console.log('GENERATED COMPONENT CODE (ParallaxHero.jsx):');
      console.log('============================================================\n');
      console.log(code);
    }
  }
}
