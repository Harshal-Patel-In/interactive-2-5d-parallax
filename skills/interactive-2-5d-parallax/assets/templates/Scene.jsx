import React, { useRef, useState, useMemo, useEffect, useLayoutEffect, Suspense, useCallback } from 'react';
import {
  Vector3,
  MathUtils,
  RepeatWrapping,
  NearestFilter,
  LinearFilter,
  LinearMipmapLinearFilter,
  SRGBColorSpace,
  NoToneMapping,
  Color,
  CanvasTexture,
  TextureLoader,
  AdditiveBlending,
  NormalBlending,
} from 'three';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Plane, useTexture } from '@react-three/drei';
import { EffectComposer, DepthOfField, Vignette } from '@react-three/postprocessing';
import { MaskFunction } from 'postprocessing';
import './layerMaterial';
import { ParallaxStudioHUD } from './ParallaxStudioHUD';
import { useGyroscope } from './hooks/useGyroscope';

export const DEFAULT_MOOD_PRESETS = [
  { id: 'original', label: 'Original', hazeHex: null, tintHex: '#ffffff', tintAmount: 0.0, hazeBonus: 0.0, vignetteDarkness: 0.25 },
  { id: 'dusk', label: 'Golden Dusk', hazeHex: '#ffb076', tintHex: '#ffe3c2', tintAmount: 0.14, hazeBonus: 0.14, vignetteDarkness: 0.42 },
  { id: 'moonlit', label: 'Moonlit', hazeHex: '#4f6d9a', tintHex: '#8cb3e8', tintAmount: 0.24, hazeBonus: 0.16, vignetteDarkness: 0.62 },
];

const FOV_DEG = 55;
const TAN_HALF_FOV = Math.tan(MathUtils.degToRad(FOV_DEG * 0.5));

function resolveSceneAspect(layersConfig = []) {
  const nonTiled = layersConfig.filter((l) => !((l.repeatX && l.repeatX > 1) || (l.driftSpeed && l.driftSpeed > 0)));
  const pool = nonTiled.length ? nonTiled : layersConfig;
  const backdrop = pool[0];
  if (backdrop?.aspect && ((backdrop.alphaCovNum ?? 0.5) >= 0.8 || backdrop.edgeTopology === 'FULL_WIDTH_TERRAIN')) {
    return Math.min(2.8, Math.max(0.40, backdrop.aspect));
  }
  const aspects = pool.map((l) => l.aspect || 1.778).sort((a, b) => a - b);
  const raw = aspects.length ? aspects[Math.floor(aspects.length / 2)] : 1.778;
  return Math.min(2.8, Math.max(0.40, raw));
}

function classifyViewportRegime(viewportAspect, sceneAspect) {
  const safeScene = Math.max(0.35, sceneAspect);
  const ratio = viewportAspect / safeScene;
  const isPortraitAsset = safeScene < 0.88;
  // Portrait artwork on portrait phone (0.38..0.95) is Portrait-on-Portrait -> MATCHED (never letterboxed as Cinema Fit)
  const isNarrowRegime = isPortraitAsset ? viewportAspect < 0.38 : ratio < 0.82;
  const isWideRegime = ratio > (isPortraitAsset ? 1.18 : 1.15);
  const orientation =
    isPortraitAsset && viewportAspect > 1.12
      ? 'PORTRAIT_IN_WIDE'
      : safeScene > 1.12 && viewportAspect < 0.88
      ? 'WIDE_IN_PORTRAIT'
      : isWideRegime
      ? 'ULTRAWIDE_EXPANDED'
      : isNarrowRegime
      ? 'NARROW_CROP'
      : 'MATCHED';
  return { ratio, orientation, isPortraitAsset, isNarrowRegime, isWideRegime, isConstrainedScreen: isNarrowRegime || isWideRegime };
}

function buildAlphaSampler(image) {
  if (typeof document === 'undefined' || !image) return null;
  try {
    const w = 96;
    const h = 96;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(image, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h).data;
    return { w, h, data };
  } catch {
    return null;
  }
}

function sampleAlphaAtUv(sampler, uv) {
  if (!sampler || !uv) return 255;
  const px = Math.min(sampler.w - 1, Math.max(0, Math.floor(uv.x * sampler.w)));
  const py = Math.min(sampler.h - 1, Math.max(0, Math.floor((1.0 - uv.y) * sampler.h)));
  return sampler.data[(py * sampler.w + px) * 4 + 3];
}

function drawZoneShape(ctx, zone, w, h, fillStyle) {
  ctx.save();
  ctx.fillStyle = fillStyle;
  if (zone.feather) {
    ctx.shadowColor = fillStyle;
    ctx.shadowBlur = zone.feather * w;
  }
  ctx.beginPath();
  if (Array.isArray(zone.points) && zone.points.length >= 3) {
    zone.points.forEach(([ux, uy], i) => {
      const px = ux * w;
      const py = (1.0 - uy) * h;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.closePath();
  } else if (Array.isArray(zone.box) && zone.box.length >= 4) {
    const [x0, y0, x1, y1] = zone.box;
    ctx.rect(x0 * w, (1.0 - y1) * h, (x1 - x0) * w, (y1 - y0) * h);
  }
  ctx.fill();
  ctx.restore();
}

/**
 * Compiles polygon/box `windZones` and `rigidZones` into a crisp 256x256 grayscale CanvasTexture
 * so complex diagonal rigid props (katana handles, flagpoles) keep 0.000 flutter displacement.
 */
function buildWindMaskTexture(layer) {
  if (typeof document === 'undefined') return null;
  const hasWindZones = Array.isArray(layer.windZones) && layer.windZones.length > 0;
  const hasRigidZones = Array.isArray(layer.rigidZones) && layer.rigidZones.length > 0;
  if (!hasWindZones && !hasRigidZones) return null;

  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  if (hasWindZones) {
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, size, size);
    for (const z of layer.windZones) {
      const strength = MathUtils.clamp(z.strength ?? 1.0, 0, 1);
      const c = Math.round(strength * 255);
      const col = `rgb(${c},${c},${c})`;
      let fill = col;
      if (z.pinSide && Array.isArray(z.box) && z.box.length >= 4) {
        const [x0, y0, x1, y1] = z.box;
        const gx0 = z.pinSide === 'left' ? x0 * size : z.pinSide === 'right' ? x1 * size : 0;
        const gx1 = z.pinSide === 'left' ? x1 * size : z.pinSide === 'right' ? x0 * size : 0;
        const gy0 = z.pinSide === 'bottom' ? (1 - y0) * size : z.pinSide === 'top' ? (1 - y1) * size : 0;
        const gy1 = z.pinSide === 'bottom' ? (1 - y1) * size : z.pinSide === 'top' ? (1 - y0) * size : 0;
        const grad = ctx.createLinearGradient(gx0, gy0, gx1, gy1);
        grad.addColorStop(0, 'rgb(0,0,0)');
        grad.addColorStop(0.22, 'rgb(0,0,0)');
        grad.addColorStop(1, col);
        fill = grad;
      }
      drawZoneShape(ctx, z, size, size, fill);
    }
  } else {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, size, size);
  }

  if (hasRigidZones) {
    for (const r of layer.rigidZones) {
      drawZoneShape(ctx, { feather: 0.012, ...r }, size, size, '#000000');
    }
  }

  const tex = new CanvasTexture(canvas);
  tex.minFilter = LinearFilter;
  tex.magFilter = LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Multiplane 2.5D Experience v4.0
 *
 * Optical & Engineering Upgrades:
 * - Dynamic Geometric Safety-Envelope Bleed + Soft Envelope Saturation (prevents border cut-offs under steep tilt).
 * - Corner-Anchor Pinning + Top/Bottom Pivot Sway (keeps hanging canopies rooted to viewport edges).
 * - Strict Coordinate-Mapped Focus Z for DepthOfField (fixes full-scene blur).
 * - Alpha-Verified Localized Hover Micro-Reaction (eliminates canvas-entry white torch flash).
 */
function Experience({
  layersConfig = [],
  cameraType = 'perspective',
  activeMode = 'smart-crop',
  isCinemaFramed = false,
  containerRegime = null,
  mobileFocusX = null,
  mobileFocusY = null,
  composerActive = false,
  bleed = 1.12,
  telemetry,
  moodList = DEFAULT_MOOD_PRESETS,
  targetPointerRef,
  lastPointerActiveRef,
  scrollProgRef,
  verticalPanRef,
  orientationRef,
  focusShiftRef,
  tiltReactiveDof = true,
  emitter,
  particleSlot = null,
  prefersReducedMotion = false,
  recordOrbitRef,
  onTexturesLoaded,
  onDepthStatusChange,
  onLayerClick,
}) {
  const group = useRef();
  const planesRef = useRef([]);
  const materialsRef = useRef([]);
  const hoverTargetRef = useRef(layersConfig.map(() => 0));
  const hoverStateRef = useRef(layersConfig.map(() => 0));
  const clickPulseRef = useRef(layersConfig.map(() => 0));
  const alphaSamplersRef = useRef([]);
  const [movement] = useState(() => new Vector3());
  const [temp] = useState(() => new Vector3());
  const smoothScrollRef = useRef(0);
  const smoothPanYRef = useRef(0);
  const idleTimeRef = useRef(0);
  const { size, camera, gl } = useThree();

  const textureUrls = useMemo(() => layersConfig.map((l) => l.url), [layersConfig]);
  const textures = useTexture(textureUrls);
  const [optionalTexMap, setOptionalTexMap] = useState({});

  // Compile procedural polygon/box windMask textures & load optional external depthMap/windMask images
  const compiledMasks = useMemo(() => layersConfig.map((l) => buildWindMaskTexture(l)), [layersConfig]);
  useEffect(() => {
    return () => {
      compiledMasks.forEach((t) => t?.dispose?.());
    };
  }, [compiledMasks]);

  useEffect(() => {
    let cancelled = false;
    const loader = new TextureLoader();
    const loadedTexs = [];
    const entries = [];
    layersConfig.forEach((l, i) => {
      if (l.windMaskUrl) entries.push({ key: `w_${i}`, url: l.windMaskUrl });
      if (l.depthMapUrl) entries.push({ key: `d_${i}`, url: l.depthMapUrl });
    });
    if (entries.length === 0) {
      setOptionalTexMap({});
      onDepthStatusChange?.({});
      return;
    }
    const statusObj = {};
    Promise.all(
      entries.map(
        ({ key, url }) =>
          new Promise((res) => {
            loader.load(
              url,
              (tex) => {
                tex.minFilter = LinearFilter;
                tex.magFilter = LinearFilter;
                tex.generateMipmaps = false;
                loadedTexs.push(tex);
                if (key.startsWith('d_')) {
                  const idx = Number(key.slice(2));
                  statusObj[idx] = {
                    state: 'loaded',
                    width: tex.image?.width || 0,
                    height: tex.image?.height || 0,
                  };
                }
                res([key, tex]);
              },
              undefined,
              (err) => {
                if (key.startsWith('d_')) {
                  const idx = Number(key.slice(2));
                  statusObj[idx] = { state: 'error', url };
                  console.warn(`[2.5D Parallax] Failed to load depthMapUrl for layer ${idx}: ${url}`, err);
                }
                res([key, null]);
              }
            );
          })
      )
    ).then((pairs) => {
      if (!cancelled) {
        setOptionalTexMap(Object.fromEntries(pairs.filter(([, v]) => Boolean(v))));
        onDepthStatusChange?.(statusObj);
      } else {
        loadedTexs.forEach((t) => t?.dispose?.());
      }
    });
    return () => {
      cancelled = true;
      loadedTexs.forEach((t) => t?.dispose?.());
    };
  }, [layersConfig, onDepthStatusChange]);

  useEffect(() => {
    if (textures && textures.length === layersConfig.length) {
      alphaSamplersRef.current = textures.map((tex, i) => {
        const cfg = layersConfig[i];
        return cfg?.isHero || cfg?.interactive ? buildAlphaSampler(tex?.image) : null;
      });
      onTexturesLoaded?.();
    }
  }, [textures, layersConfig, onTexturesLoaded]);

  const maxZ = useMemo(() => Math.max(...layersConfig.map((l) => l.z || 0), 50), [layersConfig]);
  const minZ = useMemo(() => Math.min(...layersConfig.map((l) => l.z || 0), 0), [layersConfig]);
  const orbitalMaxRad = useMemo(() => {
    const deltaZ = Math.max(1, maxZ - minZ);
    const deg = MathUtils.clamp(120.0 / Math.sqrt(deltaZ + 10.0), 10.0, 24.0);
    return deg * (Math.PI / 180.0);
  }, [maxZ, minZ]);

  const smoothing = telemetry.smoothing !== false;
  const dofActive = (telemetry.bokehScale ?? 0) > 0.05;

  // Map normalized Z (0..50) to Perspective space (-3.0..+1.1) or Orthographic space (0..50)
  const mapLayerZ = useCallback(
    (zVal) => {
      if (cameraType === 'orthographic') return zVal;
      const norm = MathUtils.clamp((zVal || 0) / 50.0, 0, 1);
      return -3.0 + norm * 4.1;
    },
    [cameraType]
  );

  const activeFramingMode = activeMode || 'smart-crop';

  // Configure textures, multi-screen adaptation, & dynamic geometric safety-bleed per layer
  const layers = useMemo(() => {
    const viewportAspect = size.width / Math.max(1, size.height);
    const camZ = cameraType === 'orthographic' ? 200 : 5.0;
    const total = layersConfig.length;
    const heroCinemaAspect = resolveSceneAspect(layersConfig);
    const { isNarrowRegime, isWideRegime, isConstrainedScreen } =
      containerRegime || classifyViewportRegime(viewportAspect, heroCinemaAspect);
    const isContain = Boolean(isCinemaFramed && cameraType === 'perspective');
    const heroCfg = layersConfig.find((l) => l.isHero || l.isFocalCandidate);
    const resolvedFocusX =
      typeof mobileFocusX === 'number' && !Number.isNaN(mobileFocusX)
        ? mobileFocusX
        : heroCfg?.centerX ??
          (Array.isArray(heroCfg?.normBbox) && heroCfg.normBbox.length >= 4
            ? (heroCfg.normBbox[0] + heroCfg.normBbox[2]) * 0.5
            : 0.5);
    const resolvedFocusY =
      typeof mobileFocusY === 'number' && !Number.isNaN(mobileFocusY)
        ? mobileFocusY
        : heroCfg?.focusY ?? 0.5;
    const blendedFocusX = MathUtils.lerp(resolvedFocusX, 0.5, 0.08);
    const blendedFocusY = MathUtils.lerp(resolvedFocusY, 0.5, 0.08);
    const maxAniso = gl?.capabilities?.getMaxAnisotropy ? Math.min(8, gl.capabilities.getMaxAnisotropy()) : 4;
    const refImgW = layersConfig[0]?.width || textures[0]?.image?.naturalWidth || 1920;
    const refImgH = layersConfig[0]?.height || textures[0]?.image?.naturalHeight || 1080;

    return layersConfig.map((layer, index) => {
      const tex = textures[index];
      const devOv = isNarrowRegime ? layer.mobile : isWideRegime ? layer.wide : null;
      const layerVisible = devOv && devOv.visible !== undefined ? devOv.visible : layer.visible;
      const imgW = layer.width || tex?.image?.naturalWidth || tex?.image?.width || 1920;
      const imgH = layer.height || tex?.image?.naturalHeight || tex?.image?.height || 1080;
      const assetAspect = layer.aspect || imgW / Math.max(1, imgH);
      const repeatMult = layer.repeatX && layer.repeatX > 1 ? layer.repeatX : 1;
      const effectiveAspect = assetAspect * repeatMult;
      const isTiled = (layer.repeatX && layer.repeatX > 1) || (layer.driftSpeed && layer.driftSpeed > 0);

      if (tex) {
        tex.colorSpace = SRGBColorSpace;
        const useNearest = layer.isPixelArt && !smoothing;
        if (useNearest) {
          tex.magFilter = NearestFilter;
          tex.minFilter = NearestFilter;
          tex.generateMipmaps = false;
          tex.anisotropy = 1;
        } else {
          tex.magFilter = LinearFilter;
          tex.minFilter = LinearMipmapLinearFilter;
          tex.generateMipmaps = true;
          tex.anisotropy = maxAniso;
        }

        if (isTiled) {
          tex.wrapS = RepeatWrapping;
          if (layer.repeatX && layer.repeatX > 1) {
            tex.repeat.set(layer.repeatX, 1);
          }
        }
        tex.needsUpdate = true;
      }

      const normDepth = MathUtils.clamp((layer.z || 0) / 50.0, 0, 1);
      const worldZ = mapLayerZ(layer.z || 0);
      const dist = cameraType === 'orthographic' ? 200 : Math.max(0.5, camZ - worldZ);

      const vHeightRaw = cameraType === 'orthographic' ? size.height / (camera.zoom || 5) : 2 * TAN_HALF_FOV * dist;
      const vHeight = vHeightRaw;
      const vWidth = vHeight * viewportAspect;

      const isWideStage =
        !isContain && isWideRegime && heroCinemaAspect < 1.15 && activeFramingMode === 'wide-stage' && cameraType === 'perspective';

      const topology =
        layer.edgeTopology ||
        (isTiled
          ? 'LOOPABLE_STRIP'
          : layer.isVignette
          ? 'CORNER_VIGNETTE'
          : layer.isHero
          ? 'FLOATING_CUTOUT'
          : 'FULL_WIDTH_TERRAIN');

      const isWideStageFullBleed =
        isWideStage &&
        (index === 0 ||
          topology === 'FULL_WIDTH_TERRAIN' ||
          topology === 'CORNER_VIGNETTE' ||
          layer.edgeLocked === true);

      let baseW, baseH;
      if (isContain) {
        baseW = viewportAspect >= effectiveAspect ? vWidth : vHeight * effectiveAspect;
        baseH = baseW / effectiveAspect;
      } else if (isWideStage) {
        if (isWideStageFullBleed) {
          baseW = vWidth * 1.14;
          baseH = baseW / effectiveAspect;
        } else {
          baseH = vHeight * 1.04;
          baseW = baseH * effectiveAspect;
        }
      } else if (viewportAspect > effectiveAspect) {
        baseW = vWidth;
        baseH = baseW / effectiveAspect;
      } else {
        baseH = vHeight;
        baseW = baseH * effectiveAspect;
      }

      // Guard tight-cropped Figma/Photoshop cutout PNGs against stretching 100% across a wide backdrop
      const isTightCroppedSprite =
        index > 0 &&
        topology === 'FLOATING_CUTOUT' &&
        !isTiled &&
        refImgW >= 800 &&
        imgW <= refImgW * 0.75 &&
        imgH <= refImgH * 0.75 &&
        (layer.alphaCovNum ?? 0.5) > 0.28;
      if (isTightCroppedSprite && (layer.tightCropScale ?? true)) {
        const refBaseW = viewportAspect > heroCinemaAspect ? vWidth : vHeight * heroCinemaAspect;
        const refBaseH = refBaseW / Math.max(0.4, heroCinemaAspect);
        baseW = Math.max(vWidth * 0.14, refBaseW * (imgW / Math.max(1, refImgW)));
        baseH = Math.max(vHeight * 0.14, refBaseH * (imgH / Math.max(1, refImgH)));
      }

      const isPortraitSmartPan =
        !isContain && !isWideStage && baseH > vHeight * 1.15 && cameraType === 'perspective';

      const edgeProtected =
        isWideStage && !isWideStageFullBleed
          ? false
          : topology === 'FULL_WIDTH_TERRAIN' ||
            topology === 'CORNER_VIGNETTE' ||
            layer.edgeLocked === true ||
            index === 0;

      const pFactor = layer.parallaxFactor ?? layer.factor ?? 0.025 + (total > 1 ? (index / (total - 1)) * 0.42 : 0);
      const maxPlaneDeg = (0.2 + Math.pow(normDepth, 2.0) * 4.3) * 0.65 * (layer.maxTiltScale ?? 1.0);
      const constrainedBaseBleed = isConstrainedScreen && !isContain ? Math.min(bleed, 1.05) : bleed;
      const layerScaleVal = devOv?.scale ?? layer.scale ?? 1.0;
      const hasCustomScale = typeof layerScaleVal === 'number' && layerScaleVal !== 1.0;
      let effectiveBleed = isContain
        ? edgeProtected
          ? Math.max(bleed, 1.12)
          : 1.02
        : isWideStage
        ? isWideStageFullBleed
          ? 1.08
          : 1.0
        : hasCustomScale && !edgeProtected
        ? 1.0
        : constrainedBaseBleed;

      if (edgeProtected && cameraType === 'perspective') {
        const designMaxParallax = 1.65;
        const motionDamp = isContain ? 1.0 : isConstrainedScreen ? 0.42 : 1.0;
        const shiftBudgetX = pFactor * designMaxParallax * (isWideRegime && !isContain ? 0.42 : 1.0) + Math.abs(layer.scrollFX || 0) * 0.5;
        const shiftBudgetY = pFactor * 0.85 * designMaxParallax * motionDamp + Math.abs(layer.scrollFY || 0) * 0.5 * motionDamp;
        const camLeanX = dist * Math.tan(0.032 * designMaxParallax) * (isWideRegime && !isContain ? 0.45 : 1.0);
        const camLeanY = dist * Math.tan(0.022 * designMaxParallax) * motionDamp;
        const rotYRad = MathUtils.degToRad(maxPlaneDeg * designMaxParallax);
        const foreshorten = 1.0 / Math.max(0.86, Math.cos(rotYRad) - 0.14 * Math.sin(rotYRad));

        const reqBleedX = ((vWidth + 2 * (shiftBudgetX + camLeanX)) / Math.max(0.1, baseW)) * foreshorten * 1.03;
        const reqBleedY = ((vHeight + 2 * (shiftBudgetY + camLeanY)) / Math.max(0.1, baseH)) * foreshorten * 1.03;
        const minTopoBleed = isContain
          ? topology === 'CORNER_VIGNETTE'
            ? 1.18
            : 1.12
          : isConstrainedScreen
          ? 1.04
          : topology === 'CORNER_VIGNETTE'
          ? 1.24
          : 1.16;
        const maxCap = isContain ? 1.34 : isConstrainedScreen ? 1.09 : 1.42;
        effectiveBleed = Math.min(maxCap, Math.max(constrainedBaseBleed, minTopoBleed, reqBleedX, reqBleedY));
      } else if (edgeProtected && cameraType === 'orthographic') {
        effectiveBleed = Math.min(1.36, Math.max(bleed, 1.22));
      }

      const wideStageScale = isWideStage && !isWideStageFullBleed ? (topology === 'FLOATING_CUTOUT' ? 1.18 : 1.24) : 1.0;
      const customScaleMult = layerScaleVal * wideStageScale;
      const planeW = baseW * effectiveBleed * customScaleMult;
      const planeH = baseH * effectiveBleed * customScaleMult;

      const anchorStr = String(layer.cornerAnchor || (layer.isVignette ? 'top' : ''));
      const swayPivot = layer.swayPivot ?? (anchorStr.includes('top') ? 1.0 : 0.0);
      const sideBias = isNarrowRegime ? 0.22 : 0.14;
      let baseOffsetX = anchorStr.includes('left') ? (planeW - vWidth) * sideBias : anchorStr.includes('right') ? -(planeW - vWidth) * sideBias : 0;
      if (isNarrowRegime && !isContain && topology !== 'CORNER_VIGNETTE') {
        const panRaw = (0.5 - blendedFocusX) * planeW;
        const maxPan = Math.max(0, (planeW - vWidth) * 0.44);
        baseOffsetX = MathUtils.clamp(panRaw, -maxPan, maxPan);
      }
      let baseOffsetY = anchorStr.includes('top') ? (planeH - vHeight) * 0.18 : anchorStr.includes('bottom') ? -(planeH - vHeight) * 0.14 : 0;
      if (isWideRegime && !isContain && !isWideStage && topology !== 'CORNER_VIGNETTE') {
        const panYRaw = -(0.5 - blendedFocusY) * planeH;
        const maxPanY = Math.max(0, (planeH - vHeight) * 0.44);
        baseOffsetY = MathUtils.clamp(panYRaw, -maxPanY, maxPanY);
      }

      const spreadX = isWideStage && index > 0 ? Math.min(2.0, (viewportAspect / Math.max(0.4, heroCinemaAspect)) * 0.55) : 1.0;
      const explicitOffX = devOv?.offsetX ?? layer.offsetX ?? 0;
      let rawStageX = explicitOffX * baseW * spreadX;
      if (isWideStage && index > 0 && Math.abs(explicitOffX) < 0.005 && topology === 'FLOATING_CUTOUT' && !(layer.isHero || layer.isFocalCandidate)) {
        const naturalOff = (layer.centerX ?? 0.5) - 0.5;
        if (Math.abs(naturalOff) > 0.05) {
          rawStageX = naturalOff * vWidth * 0.48;
        }
      }
      baseOffsetX += isWideStage && index > 0 ? MathUtils.clamp(rawStageX, -vWidth * 0.44, vWidth * 0.44) : rawStageX;
      baseOffsetY += -(devOv?.offsetY ?? layer.offsetY ?? 0) * baseH * (isWideStage && index > 0 ? 1.05 : 1.0);

      const verticalPanTravel = isPortraitSmartPan ? Math.max(0, (baseH - vHeight) * 0.46) : 0;
      const wideStageFeather = isWideStage && index > 0 && (topology === 'FULL_WIDTH_TERRAIN' || topology === 'CORNER_VIGNETTE');

      const wMaskTex = optionalTexMap[`w_${index}`] || compiledMasks[index] || null;
      const dMapTex = optionalTexMap[`d_${index}`] || null;

      return {
        ...layer,
        visible: layerVisible,
        x: devOv?.x ?? layer.x ?? 0,
        y: devOv?.y ?? layer.y ?? 0,
        index,
        texture: tex,
        wMaskTex,
        dMapTex,
        isContainBackdrop: false,
        containFade: isContain ? 1.0 : wideStageFeather ? 2.0 : 0.0,
        verticalPanTravel,
        isPortraitSmartPan,
        isWideStage,
        worldZ,
        dist,
        vWidth,
        vHeight,
        planeW,
        planeH,
        viewportAspect,
        topology,
        isNarrowRegime,
        isWideRegime,
        edgeProtected,
        swayPivot,
        baseOffsetX,
        baseOffsetY,
        computedScale: [planeW, planeH, 1],
        isTiled: isTiled ? 1.0 : 0.0,
        normDepth,
      };
    });
  }, [layersConfig, textures, compiledMasks, optionalTexMap, size.width, size.height, gl, cameraType, activeFramingMode, isCinemaFramed, containerRegime, mobileFocusX, mobileFocusY, camera.zoom, bleed, smoothing, mapLayerZ]);

  const latestUrlsRef = useRef([]);
  latestUrlsRef.current = textureUrls;

  // Clean material/cache disposal strictly on unmount (never dispose live textures on HUD layer reorder)
  useEffect(() => {
    const mats = materialsRef.current;
    return () => {
      mats.forEach((m) => m?.dispose?.());
      useTexture.clear?.(latestUrlsRef.current);
    };
  }, []);

  const activeMood = useMemo(
    () => moodList.find((m) => m.id === telemetry.moodPreset) || moodList[0] || DEFAULT_MOOD_PRESETS[0],
    [moodList, telemetry.moodPreset]
  );

  const baseHazeColor = useMemo(
    () => new Color(activeMood.hazeHex || layersConfig[0]?.avgColor || '#f0ece3'),
    [activeMood.hazeHex, layersConfig]
  );
  const moodTintColor = useMemo(() => new Color(activeMood.tintHex || '#ffffff'), [activeMood.tintHex]);

  // Main 60 FPS animation loop
  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.1);
    idleTimeRef.current += dt;
    const lerpAlpha = telemetry.lerpAlpha ?? 0.06;
    const parallaxScale = telemetry.parallaxScale ?? 1.0;
    const ambientOn = telemetry.ambientEnabled !== false;
    const windMult = ambientOn && !prefersReducedMotion ? (telemetry.windSway ?? 1.0) : 0.0;
    const driftMult = ambientOn && !prefersReducedMotion ? (telemetry.driftMultiplier ?? 1.0) : 0.0;

    let inputX = targetPointerRef.current.x;
    let inputY = targetPointerRef.current.y;

    // Gentle living camera float when untouched (>2s idle)
    const timeSincePointer = performance.now() - (lastPointerActiveRef?.current || 0);
    if (ambientOn && !prefersReducedMotion && timeSincePointer > 2200 && Math.abs(inputX) < 0.02 && Math.abs(inputY) < 0.02) {
      inputX = Math.sin(idleTimeRef.current * 0.45) * 0.14;
      inputY = Math.cos(idleTimeRef.current * 0.35) * 0.08;
    }

    if (recordOrbitRef?.current?.active) {
      const elapsed = (performance.now() - recordOrbitRef.current.startTime) / 1000;
      const angle = (elapsed / 5.0) * Math.PI * 2;
      inputX = Math.sin(angle) * 0.85;
      inputY = Math.sin(angle * 2) * 0.45;
    }

    const gyro = orientationRef?.current || { x: 0, y: 0 };
    const combinedX = prefersReducedMotion ? 0 : MathUtils.clamp(inputX + gyro.x * 0.75, -1.2, 1.2);
    const combinedY = prefersReducedMotion ? 0 : MathUtils.clamp(inputY + gyro.y * 0.75, -1.2, 1.2);

    movement.lerp(temp.set(combinedX, combinedY * 0.25, 0), 0.18);
    smoothScrollRef.current += ((scrollProgRef?.current || 0) - smoothScrollRef.current) * 0.06;
    smoothPanYRef.current += ((verticalPanRef?.current || 0) - smoothPanYRef.current) * 0.09;

    // Master orbital camera/group motion (supports Zustand-style orthographic DoF sweep)
    if (focusShiftRef?.current) {
      focusShiftRef.current.zOffset = tiltReactiveDof ? combinedY * 0.42 + (Math.abs(combinedX) - 0.35) * 0.28 : 0;
    }

    if (group.current && !prefersReducedMotion) {
      if (cameraType === 'orthographic') {
        const yawSweepScale = dofActive ? 0.68 : 0.4;
        group.current.position.x = MathUtils.lerp(group.current.position.x, combinedX * 14 * parallaxScale, lerpAlpha);
        group.current.rotation.y = MathUtils.lerp(group.current.rotation.y, -combinedX * orbitalMaxRad * yawSweepScale * parallaxScale, lerpAlpha);
        group.current.rotation.x = MathUtils.lerp(group.current.rotation.x, combinedY * orbitalMaxRad * 0.22 * parallaxScale, lerpAlpha);
      } else {
        camera.rotation.y = MathUtils.lerp(camera.rotation.y, combinedX * 0.03 * parallaxScale, lerpAlpha);
        camera.rotation.x = MathUtils.lerp(camera.rotation.x, combinedY * 0.02 * parallaxScale, lerpAlpha);
      }
    }

    const camYawAbs = cameraType === 'perspective' ? Math.abs(camera.rotation.y) : Math.abs(group.current?.rotation.y || 0);
    const camPitchAbs = cameraType === 'perspective' ? Math.abs(camera.rotation.x) : Math.abs(group.current?.rotation.x || 0);

    layers.forEach((layer, i) => {
      const plane = planesRef.current[i];
      const mat = materialsRef.current[i];

      hoverStateRef.current[i] = MathUtils.lerp(hoverStateRef.current[i] || 0, hoverTargetRef.current[i] || 0, 0.12);
      clickPulseRef.current[i] = MathUtils.lerp(clickPulseRef.current[i] || 0, 0, 0.12);

      if (mat?.uniforms) {
        mat.uniforms.time.value += dt;
        mat.uniforms.wiggle.value = (layer.wiggle || 0.0) * windMult;
        mat.uniforms.windUvFlutter.value = (layer.windUvFlutter ?? (layer.wMaskTex ? 0.75 : 0.0)) * windMult;
        mat.uniforms.windMask.value = layer.wMaskTex || null;
        mat.uniforms.hasWindMask.value = layer.wMaskTex ? 1.0 : 0.0;
        mat.uniforms.swayPivot.value = layer.swayPivot || 0.0;
        mat.uniforms.driftSpeed.value = (layer.driftSpeed || 0.0) * driftMult;
        mat.uniforms.alphaDiscard.value = dofActive ? 0.02 : 0.0;
        mat.uniforms.dynamicShadow.value = i > 0 ? (telemetry.dynamicShadow ?? 0.0) : 0.0;
        mat.uniforms.inComposer.value = composerActive ? 1.0 : 0.0;

        mat.uniforms.depthMap.value = layer.dMapTex || null;
        mat.uniforms.hasDepthMap.value = layer.dMapTex ? 1.0 : 0.0;
        mat.uniforms.depthScale.value = (layer.depthScale ?? 0.05) * (telemetry.depthRelief ?? 1.0);
        mat.uniforms.depthDebug.value = telemetry.depthDebug ?? 0.0;
        if (layer.dMapTex?.image?.width && layer.dMapTex?.image?.height) {
          mat.uniforms.depthTexel.value = [1.0 / layer.dMapTex.image.width, 1.0 / layer.dMapTex.image.height];
        }

        const activeEmitter = layer.emitter || emitter;
        const eStrength = (layer.emitterStrength ?? activeEmitter?.strength ?? 0.0) * (telemetry.emitterGlow ?? 1.0);
        if (eStrength > 0.005 && activeEmitter) {
          const ep = activeEmitter.pos || [0.5, 0.5, 0.45];
          mat.uniforms.emitterPos.value = [ep[0] ?? 0.5, ep[1] ?? 0.5, ep[2] ?? 0.45];
          mat.uniforms.emitterColor.value.set(activeEmitter.color || '#ffb86b');
        }
        mat.uniforms.emitterStrength.value = eStrength;

        const distFactor = Math.max(0, 1.0 - layer.normDepth * 1.4);
        const containHazeFloor = layer.isContainBackdrop ? 0.18 : 0.0;
        mat.uniforms.hazeColor.value.copy(baseHazeColor);
        mat.uniforms.hazeAmount.value = Math.max(containHazeFloor, distFactor * ((telemetry.hazeStrength ?? 0.0) + (activeMood.hazeBonus || 0.0)));
        mat.uniforms.moodTint.value.copy(moodTintColor);
        mat.uniforms.moodTintAmount.value = activeMood.tintAmount || 0.0;
        mat.uniforms.hoverGlow.value = hoverStateRef.current[i];
      }

      if (plane && !prefersReducedMotion) {
        const pFactor = (layer.parallaxFactor ?? layer.factor ?? 0.05) * parallaxScale;
        const sx = (layer.scrollFX || 0) * smoothScrollRef.current;
        const sy = (layer.scrollFY || 0) * smoothScrollRef.current * (layer.isNarrowRegime || layer.isWideRegime ? 0.45 : 1.0);
        const exploreBoostX = layer.isNarrowRegime && layer.planeW > layer.vWidth * 1.15 ? Math.min(0.55, (layer.planeW / Math.max(0.1, layer.vWidth) - 1.0) * 0.25) : 0;

        // Differential Perspective Keystoning Tilt
        const tiltLimitScale = layer.topology === 'CORNER_VIGNETTE' ? 0.55 : layer.maxTiltScale ?? 1.0;
        const maxRotRad = (0.2 + Math.pow(layer.normDepth, 2.0) * 4.3) * (Math.PI / 180.0) * 0.65 * parallaxScale * tiltLimitScale;
        const bounce = Math.sin(clickPulseRef.current[i] * Math.PI) * 0.05;
        plane.rotation.x = MathUtils.lerp(plane.rotation.x, combinedY * maxRotRad * 0.5, lerpAlpha);
        plane.rotation.y = MathUtils.lerp(plane.rotation.y, -combinedX * maxRotRad + bounce, lerpAlpha);

        // Micro physical hover breath on alpha-verified Hero cutout only
        const microScale = 1.0 + hoverStateRef.current[i] * 0.012;
        plane.scale.set(layer.planeW * microScale, layer.planeH * microScale, 1);

        let rawOffsetX = cameraType === 'perspective' ? combinedX * (pFactor + exploreBoostX) + sx : sx * 12;
        let rawOffsetY = cameraType === 'perspective' ? combinedY * pFactor * (layer.isNarrowRegime || layer.isWideRegime ? 0.42 : 0.72) + sy : sy * 12;
        const panDrive = layer.isPortraitSmartPan
          ? MathUtils.clamp(smoothPanYRef.current - combinedY * 0.34, -1.0, 1.0)
          : 0.0;
        let panOffsetY =
          panDrive * (layer.verticalPanTravel || 0) +
          (layer.isPortraitSmartPan ? (layer.normDepth - 0.4) * 0.16 * panDrive : 0);

        // Rigid-body Zero-G vertical levitation & orbital/tilt sway (zero shader jelly distortion)
        const floatAmp = layer.floatAmp || 0.0;
        const floatY =
          ambientOn && floatAmp > 0.0001
            ? Math.sin(idleTimeRef.current * (layer.floatSpeed || 1.1) + (layer.floatPhase ?? i * 1.17)) * floatAmp * layer.vHeight
            : 0.0;
        const rotZ =
          ambientOn && ((layer.spinSpeed || 0) !== 0 || (layer.rotSwayDeg || 0) > 0)
            ? (layer.spinSpeed || 0) * idleTimeRef.current +
              MathUtils.degToRad(layer.rotSwayDeg || 0) *
                Math.sin(idleTimeRef.current * ((layer.floatSpeed || 1.1) * 0.72) + (layer.floatPhase ?? i * 0.9))
            : 0.0;
        plane.rotation.z = MathUtils.lerp(plane.rotation.z, rotZ, lerpAlpha);

        // Asymmetric Edge-Safety Saturation (accounts for baseOffsetX/Y & vertical pan):
        // Guarantees borders NEVER slice inside the viewport on any aspect ratio (0.46 to 2.40).
        if (layer.edgeProtected) {
          const baseShiftX = (layer.x || 0) + layer.baseOffsetX;
          let baseShiftY = (layer.y || 0) + layer.baseOffsetY + panOffsetY;
          if (cameraType === 'perspective') {
            const pYaw = Math.abs(plane.rotation.y);
            const pPitch = Math.abs(plane.rotation.x);
            const projHalfW = (layer.planeW * 0.5) * Math.max(0.72, Math.cos(pYaw) - TAN_HALF_FOV * layer.viewportAspect * Math.sin(pYaw) * 0.35);
            const projHalfH = (layer.planeH * 0.5) * Math.max(0.72, Math.cos(pPitch) - TAN_HALF_FOV * Math.sin(pPitch) * 0.35);
            const needHalfW = layer.vWidth * 0.5 + layer.dist * Math.tan(camYawAbs);
            const needHalfH = layer.vHeight * 0.5 + layer.dist * Math.tan(camPitchAbs);

            const maxShiftYBound = Math.max(0, projHalfH - needHalfH - 0.04);
            const clampedShiftY = MathUtils.clamp(baseShiftY, -maxShiftYBound, maxShiftYBound);
            panOffsetY += clampedShiftY - baseShiftY;
            baseShiftY = clampedShiftY;

            const maxPosX = Math.max(0.02, projHalfW - needHalfW - 0.02 - baseShiftX);
            const maxNegX = Math.max(0.02, projHalfW - needHalfW - 0.02 + baseShiftX);
            const maxPosY = Math.max(0.02, projHalfH - needHalfH - 0.02 - baseShiftY);
            const maxNegY = Math.max(0.02, projHalfH - needHalfH - 0.02 + baseShiftY);
            rawOffsetX = rawOffsetX >= 0 ? maxPosX * Math.tanh(rawOffsetX / maxPosX) : -maxNegX * Math.tanh(-rawOffsetX / maxNegX);
            rawOffsetY = rawOffsetY >= 0 ? maxPosY * Math.tanh(rawOffsetY / maxPosY) : -maxNegY * Math.tanh(-rawOffsetY / maxNegY);
          } else {
            const budgetX = Math.max(0.02, (layer.planeW - layer.vWidth) * 0.45);
            const budgetY = Math.max(0.02, (layer.planeH - layer.vHeight) * 0.45);
            rawOffsetX = budgetX * Math.tanh(rawOffsetX / budgetX);
            rawOffsetY = budgetY * Math.tanh(rawOffsetY / budgetY);
          }
        }

        const targetX = (layer.x || 0) + layer.baseOffsetX + rawOffsetX;
        const targetY = (layer.y || 0) + layer.baseOffsetY + panOffsetY + rawOffsetY + floatY;
        plane.position.x = MathUtils.lerp(plane.position.x, targetX, lerpAlpha);
        plane.position.y = MathUtils.lerp(plane.position.y, targetY, lerpAlpha);
      }
    });
  });

  return (
    <group ref={group}>
      {particleSlot}

      {layers.map((layer, i) => {
        if (layer.visible === false) return null;
        const isSubdivided = (layer.wiggle || 0) > 0 || (layer.ripple || 0) > 0;
        const subDivs = isSubdivided ? (layer.wMaskTex ? 48 : 32) : 1;
        const canInteract = Boolean(layer.isHero || layer.interactive);

        return (
          <Plane
            key={layer.file || i}
            ref={(el) => (planesRef.current[i] = el)}
            scale={layer.computedScale}
            args={[1, 1, subDivs, subDivs]}
            position={[(layer.x || 0) + layer.baseOffsetX, (layer.y || 0) + layer.baseOffsetY, layer.worldZ]}
            renderOrder={Math.round((layer.z ?? 0) * 1000) + i}
            onPointerMove={
              canInteract
                ? (e) => {
                    const alpha = sampleAlphaAtUv(alphaSamplersRef.current[i], e.uv);
                    hoverTargetRef.current[i] = alpha > 75 ? 1.0 : 0.0;
                  }
                : undefined
            }
            onPointerOut={
              canInteract
                ? () => {
                    hoverTargetRef.current[i] = 0.0;
                  }
                : undefined
            }
            onClick={
              canInteract || (layer.wiggle || 0) > 0
                ? (e) => {
                    if (canInteract) {
                      const alpha = sampleAlphaAtUv(alphaSamplersRef.current[i], e.uv);
                      if (alpha <= 75) return;
                    }
                    clickPulseRef.current[i] = 1.0;
                    onLayerClick?.(layer);
                  }
                : undefined
            }
          >
            <layerMaterial
              ref={(el) => (materialsRef.current[i] = el)}
              transparent
              blending={layer.blendMode === 'additive' ? AdditiveBlending : NormalBlending}
              depthWrite={dofActive}
              depthTest={dofActive}
              movement={movement}
              textr={layer.texture}
              windMask={layer.wMaskTex || null}
              hasWindMask={layer.wMaskTex ? 1.0 : 0.0}
              windUvFlutter={layer.windUvFlutter ?? (layer.wMaskTex ? 0.75 : 0.0)}
              depthMap={layer.dMapTex || null}
              hasDepthMap={layer.dMapTex ? 1.0 : 0.0}
              depthScale={layer.depthScale ?? 0.025}
              factor={cameraType === 'orthographic' ? (layer.uvFactor ?? layer.factor ?? 0.02) : 0.0}
              isTiled={layer.isTiled}
              repeatX={layer.repeatX || 1}
              wiggle={layer.wiggle || 0}
              swayPivot={layer.swayPivot || 0}
              ripple={layer.ripple || 0}
              breath={layer.breath || 0}
              driftSpeed={layer.driftSpeed || 0}
              rigidBox={layer.rigidBox || [0, 0, 0, 0]}
              rigidMargin={0.06}
              containFade={layer.containFade || 0.0}
              layerOpacity={layer.opacity ?? 1.0}
              inComposer={composerActive ? 1.0 : 0.0}
              depthDebug={telemetry.depthDebug ?? 0.0}
              scale={layer.scaleFactor || 1.0}
            />
          </Plane>
        );
      })}
    </group>
  );
}

/**
 * Calibrated Post-Processing:
 * - Maps UI focalTargetZ (0..50) into exact worldZ (-3.0..+1.1) before passing to DepthOfField!
 * - Applies MaskFunction.MULTIPLY_RGB_SET_ALPHA to eliminate foreground blur halo bleed.
 * - Bypasses composer completely when DoF is off & mood is 'original' so drop shadows & sRGB stay pure.
 */
function Effects({ worldFocusZ = 0, bokehScale = 0.0, focalLength = 0.018, vignetteDarkness = 0.25, forceComposer = false, focusShiftRef, cameraType = 'perspective', tiltReactiveDof = true, msaaSamples = 4 }) {
  const dofRef = useRef();
  const dofActive = bokehScale > 0.05;

  useLayoutEffect(() => {
    if (dofActive && dofRef.current?.maskPass) {
      const maskMat = dofRef.current.maskPass.getFullscreenMaterial?.();
      if (maskMat) {
        maskMat.maskFunction = MaskFunction.MULTIPLY_RGB_SET_ALPHA;
      }
    }
  }, [dofActive, bokehScale, worldFocusZ]);

  useFrame(() => {
    if (!dofActive || !tiltReactiveDof || cameraType !== 'perspective' || !dofRef.current?.target) return;
    const shift = focusShiftRef?.current?.zOffset || 0;
    const targetZ = worldFocusZ + shift;
    if (typeof dofRef.current.target.z === 'number') {
      dofRef.current.target.z = MathUtils.lerp(dofRef.current.target.z, targetZ, 0.12);
    }
  });

  if (!dofActive && !forceComposer) {
    return null;
  }

  return (
    <EffectComposer disableNormalPass multisampling={msaaSamples}>
      {dofActive && (
        <DepthOfField
          ref={dofRef}
          target={[0, 0, worldFocusZ]}
          bokehScale={bokehScale}
          focalLength={focalLength}
        />
      )}
      <Vignette eskil={false} offset={0.18} darkness={vignetteDarkness} />
    </EffectComposer>
  );
}

/**
 * Master Scene Component v4.0
 */
export default function Scene({
  layersConfig = [],
  cameraType = 'perspective',
  framingMode = null,
  desktopMode = null,
  mobileMode = 'smart-crop',
  mobileFocusX = null,
  mobileFocusY = null,
  bleed = 1.12,
  heroFocusZ = 31.7,
  bokehScale = 0.0,
  lerpFactor = 0.06,
  gyroMode = 'auto',
  tiltReactiveDof = true,
  emitter = null,
  backgroundColor = '#141312',
  title = '',
  subtitle = '',
  particles,
  moodPresets,
  showStudio = true,
  fillContainer = false,
  initialTelemetry = {},
  onFinalize,
  generateCleanExportCode,
  onLayerClick,
  children,
}) {
  const initSceneAspect = resolveSceneAspect(layersConfig);
  const resolvedDesktopProp = desktopMode || framingMode || (initSceneAspect < 0.88 ? 'contain-blur' : mobileMode);
  const resolvedMobileProp = mobileMode || framingMode || 'smart-crop';
  const resolvedFramingProp = framingMode || mobileMode;
  const containerRef = useRef(null);
  const canvasDomRef = useRef(null);
  const glRef = useRef(null);
  const targetPointerRef = useRef({ x: 0, y: 0 });
  const lastPointerActiveRef = useRef(typeof performance !== 'undefined' ? performance.now() : 0);
  const scrollProgRef = useRef(0);
  const verticalPanRef = useRef(0);
  const dragPanRef = useRef({ active: false, startY: 0, startPan: 0 });
  const pinModeRef = useRef(false);
  const interactionPausedRef = useRef(false);
  const focusShiftRef = useRef({ zOffset: 0 });
  const recordOrbitRef = useRef({ active: false, startTime: 0 });
  const recordTimerRef = useRef(null);

  const [layers, setLayers] = useState(layersConfig);
  const [loaded, setLoaded] = useState(false);
  const [showPanHint, setShowPanHint] = useState(true);
  const [isRecording, setIsRecording] = useState(false);
  const [burstCount, setBurstCount] = useState(0);
  const [notes, setNotes] = useState([]);
  const [depthStatusMap, setDepthStatusMap] = useState({});
  const [isWebGL2, setIsWebGL2] = useState(true);
  const [viewportW, setViewportW] = useState(typeof window !== 'undefined' ? window.innerWidth : 1280);
  const [viewportH, setViewportH] = useState(typeof window !== 'undefined' ? window.innerHeight : 800);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const measure = () => {
      const el = containerRef.current;
      if (fillContainer && el && el.clientWidth > 0 && el.clientHeight > 0) {
        setViewportW(el.clientWidth);
        setViewportH(el.clientHeight);
      } else {
        setViewportW(window.innerWidth);
        setViewportH(window.innerHeight);
      }
    };
    measure();
    let ro = null;
    if (typeof ResizeObserver !== 'undefined' && containerRef.current) {
      ro = new ResizeObserver(measure);
      ro.observe(containerRef.current);
    }
    window.addEventListener('resize', measure, { passive: true });
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [fillContainer]);

  useEffect(() => {
    setLayers(layersConfig);
  }, [layersConfig]);

  const activeMoodList = useMemo(
    () => (Array.isArray(moodPresets) && moodPresets.length > 0 ? moodPresets : DEFAULT_MOOD_PRESETS),
    [moodPresets]
  );

  const [telemetry, setTelemetry] = useState({
    focalTargetZ: heroFocusZ,
    bokehScale,
    windSway: 1.0,
    driftMultiplier: 1.0,
    parallaxScale: 1.0,
    hazeStrength: 0.0,
    dynamicShadow: 0.0,
    lerpAlpha: lerpFactor,
    smoothing: !layersConfig.some((l) => l.isPixelArt),
    motionProfile: 'medium',
    desktopMode: resolvedDesktopProp,
    mobileMode: resolvedMobileProp,
    moodPreset: activeMoodList[0]?.id || 'original',
    ambientEnabled: true,
    emitterGlow: 1.0,
    depthRelief: 1.0,
    depthDebug: 0,
    ...initialTelemetry,
  });

  // Sync HMR / parent prop updates cleanly without overwriting live Studio HUD edits
  const prevSyncRef = useRef({
    desktopMode: resolvedDesktopProp,
    mobileMode: resolvedMobileProp,
    heroFocusZ,
    bokehScale,
    lerpFactor,
  });
  useEffect(() => {
    const prev = prevSyncRef.current;
    const patch = {};
    if (prev.desktopMode !== resolvedDesktopProp) {
      patch.desktopMode = resolvedDesktopProp;
      prev.desktopMode = resolvedDesktopProp;
    }
    if (prev.mobileMode !== resolvedMobileProp) {
      patch.mobileMode = resolvedMobileProp;
      prev.mobileMode = resolvedMobileProp;
    }
    if (prev.heroFocusZ !== heroFocusZ) {
      patch.focalTargetZ = heroFocusZ;
      prev.heroFocusZ = heroFocusZ;
    }
    if (prev.bokehScale !== bokehScale) {
      patch.bokehScale = bokehScale;
      prev.bokehScale = bokehScale;
    }
    if (prev.lerpFactor !== lerpFactor) {
      patch.lerpAlpha = lerpFactor;
      prev.lerpFactor = lerpFactor;
    }
    if (Object.keys(patch).length > 0) {
      setTelemetry((cur) => ({ ...cur, ...patch }));
    }
  }, [resolvedDesktopProp, resolvedMobileProp, heroFocusZ, bokehScale, lerpFactor]);

  const { orientation, gyroActive, needsPermission, isTouchDevice, requestPermission } = useGyroscope({ mode: gyroMode });

  const prefersReducedMotion = useMemo(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }, []);

  const capabilities = useMemo(
    () => ({
      hasWind: layers.some((l) => (l.wiggle || 0) > 0 || (l.windUvFlutter || 0) > 0 || Boolean(l.windZones?.length)),
      hasDrift: layers.some((l) => (l.driftSpeed || 0) > 0),
      hasParticles: Boolean(particles),
      hasEmitter: Boolean(emitter && (emitter.strength ?? 0) > 0) || layers.some((l) => (l.emitterStrength || 0) > 0),
      hasDepthRelief: layers.some((l) => Boolean(l.depthMapUrl)),
      hasFloat: layers.some((l) => (l.floatAmp || 0) > 0 || (l.spinSpeed || 0) !== 0 || (l.rotSwayDeg || 0) > 0),
    }),
    [layers, particles, emitter]
  );

  // Global mouse tracking + smooth mouseleave reset
  useEffect(() => {
    const onMouseMove = (e) => {
      if (interactionPausedRef.current) return;
      lastPointerActiveRef.current = performance.now();
      targetPointerRef.current.x = (e.clientX / window.innerWidth - 0.5) * 2;
      targetPointerRef.current.y = -(e.clientY / window.innerHeight - 0.5) * 2;
    };

    const onMouseLeave = () => {
      if (interactionPausedRef.current) return;
      targetPointerRef.current.x = 0;
      targetPointerRef.current.y = 0;
    };

    const onTouchMove = (e) => {
      if (interactionPausedRef.current || !e.touches?.[0]) return;
      lastPointerActiveRef.current = performance.now();
      targetPointerRef.current.x = (e.touches[0].clientX / window.innerWidth - 0.5) * 2;
      targetPointerRef.current.y = -(e.touches[0].clientY / window.innerHeight - 0.5) * 2;
    };

    window.addEventListener('mousemove', onMouseMove, { passive: true });
    document.addEventListener('mouseleave', onMouseLeave);
    window.addEventListener('touchmove', onTouchMove, { passive: true });

    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('mouseleave', onMouseLeave);
      window.removeEventListener('touchmove', onTouchMove);
    };
  }, []);

  useEffect(() => {
    const updateScroll = () => {
      const el = containerRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const vh = window.innerHeight;
      const mid = rect.top + rect.height * 0.5;
      const prog = (vh * 0.5 - mid) / (vh * 0.5 + rect.height * 0.5);
      scrollProgRef.current = Math.max(-1.4, Math.min(1.4, prog));
    };

    window.addEventListener('scroll', updateScroll, { passive: true });
    updateScroll();
    return () => window.removeEventListener('scroll', updateScroll);
  }, []);

  // Wheel & drag vertical exploration when tall/square scene overflows viewport in Smart Pan
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const isPortraitPanActive = () => {
      const sa = resolveSceneAspect(layers);
      const va = el.clientWidth && el.clientHeight ? el.clientWidth / el.clientHeight : (typeof window !== 'undefined' ? window.innerWidth / Math.max(1, window.innerHeight) : 1.778);
      const reg = classifyViewportRegime(va, sa);
      const modeVal = reg.isWideRegime
        ? (telemetry.desktopMode || telemetry.framingMode || resolvedDesktopProp)
        : (telemetry.mobileMode || resolvedMobileProp);
      return modeVal === 'smart-crop' && cameraType === 'perspective' && reg.isWideRegime && va / Math.max(0.4, sa) > 1.15;
    };
    const onWheel = (e) => {
      if (fillContainer || interactionPausedRef.current || pinModeRef.current || !isPortraitPanActive()) return;
      e.preventDefault();
      verticalPanRef.current = MathUtils.clamp(verticalPanRef.current + e.deltaY * 0.0018, -1.0, 1.0);
      setShowPanHint(false);
    };
    const onPointerDown = (e) => {
      if (interactionPausedRef.current || pinModeRef.current || !isPortraitPanActive()) return;
      if (e.target?.closest?.('#parallax-studio-hud') || e.target?.closest?.('#parallax-export-modal')) return;
      dragPanRef.current = { active: true, startY: e.clientY, startPan: verticalPanRef.current };
    };
    const onPointerMove = (e) => {
      if (!dragPanRef.current.active) return;
      const dy = e.clientY - dragPanRef.current.startY;
      if (Math.abs(dy) > 4) setShowPanHint(false);
      verticalPanRef.current = MathUtils.clamp(dragPanRef.current.startPan - dy * 0.0032, -1.0, 1.0);
    };
    const onPointerUp = () => {
      dragPanRef.current.active = false;
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    return () => {
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
    };
  }, [telemetry.desktopMode, telemetry.framingMode, telemetry.mobileMode, resolvedDesktopProp, resolvedMobileProp, cameraType, layers, fillContainer]);

  useEffect(() => {
    const el = canvasDomRef.current;
    if (!el) return;
    const onLost = (e) => {
      e.preventDefault();
      console.warn('[2.5D Parallax] WebGL Context Lost.');
    };
    const onRestored = () => {
      console.info('[2.5D Parallax] WebGL Context Restored.');
    };
    el.addEventListener('webglcontextlost', onLost, false);
    el.addEventListener('webglcontextrestored', onRestored, false);
    return () => {
      el.removeEventListener('webglcontextlost', onLost);
      el.removeEventListener('webglcontextrestored', onRestored);
    };
  }, [loaded]);

  useEffect(() => {
    return () => {
      if (recordTimerRef.current) clearTimeout(recordTimerRef.current);
    };
  }, []);

  const handleRecordLoop = useCallback(() => {
    const canvas = canvasDomRef.current;
    if (!canvas || typeof canvas.captureStream !== 'function' || typeof MediaRecorder === 'undefined') {
      console.warn('[2.5D Parallax] MediaRecorder / captureStream unavailable in this browser.');
      return;
    }

    const stream = canvas.captureStream(60);
    const hasWebm = typeof MediaRecorder.isTypeSupported === 'function' && MediaRecorder.isTypeSupported('video/webm');
    const mimeType = hasWebm ? 'video/webm' : undefined;
    const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
    const chunks = [];

    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };
    recorder.onstop = () => {
      recordOrbitRef.current.active = false;
      setIsRecording(false);
      const outMime = recorder.mimeType || mimeType || 'video/webm';
      const ext = outMime.includes('mp4') ? 'mp4' : 'webm';
      const blob = new Blob(chunks, { type: outMime });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `parallax-loop-5s.${ext}`;
      a.click();
      URL.revokeObjectURL(url);
    };

    recordOrbitRef.current = { active: true, startTime: performance.now() };
    setIsRecording(true);
    recorder.start();
    if (recordTimerRef.current) clearTimeout(recordTimerRef.current);
    recordTimerRef.current = setTimeout(() => {
      if (recorder.state === 'recording') recorder.stop();
    }, 5000);
  }, []);

  const handleTelemetryChange = useCallback((key, value) => {
    setTelemetry((prev) => ({ ...prev, [key]: value }));
  }, []);

  const handleInteractionPauseChange = useCallback((paused) => {
    interactionPausedRef.current = paused;
  }, []);

  // Compute exact world Z for DepthOfField target
  const rawFocusZ = telemetry.focalTargetZ ?? heroFocusZ;
  const worldFocusZ =
    cameraType === 'orthographic' ? rawFocusZ : -3.0 + MathUtils.clamp(rawFocusZ / 50.0, 0, 1) * 4.1;

  const currentMood = activeMoodList.find((m) => m.id === telemetry.moodPreset) || activeMoodList[0];
  const isDefaultMood = currentMood?.id === (activeMoodList[0]?.id || 'original') && currentMood?.id === 'original';

  const cinemaCardAspect = resolveSceneAspect(layers);
  const viewportAspectWin = viewportW / Math.max(1, viewportH);
  const winRegime = useMemo(
    () => classifyViewportRegime(viewportAspectWin, cinemaCardAspect),
    [viewportAspectWin, cinemaCardAspect]
  );
  const { isNarrowRegime: isNarrowWin, isWideRegime: isWideWin, isConstrainedScreen: isConstrainedWin } = winRegime;
  const activeMode = isNarrowWin
    ? (telemetry.mobileMode || resolvedMobileProp)
    : isWideWin
    ? (telemetry.desktopMode || telemetry.framingMode || resolvedDesktopProp)
    : 'smart-crop';
  const isCinemaFramed = isConstrainedWin && activeMode === 'contain-blur' && cameraType === 'perspective';
  const isPortraitSmartPanActive =
    isWideWin && !isCinemaFramed && activeMode === 'smart-crop' && viewportAspectWin / Math.max(0.4, cinemaCardAspect) > 1.15 && cameraType === 'perspective';

  useEffect(() => {
    if (glRef.current) {
      glRef.current.setClearColor(new Color(backgroundColor), isCinemaFramed ? 0 : 1);
    }
  }, [backgroundColor, isCinemaFramed]);

  const isCompactH = viewportH <= 500;
  const bottomHudReserve = isCompactH ? 74 : 24;
  const availW = Math.max(220, viewportW - 24);
  const availH = Math.max(260, viewportH - bottomHudReserve);
  const cinemaCardSize = isNarrowWin
    ? (() => {
        const w = Math.round(Math.min(availW, viewportH * 0.72 * cinemaCardAspect));
        const h = Math.round(Math.min(availH, w / cinemaCardAspect));
        return { width: Math.round(h * cinemaCardAspect), height: h };
      })()
    : (() => {
        const capH = cinemaCardAspect < 1.0 ? Math.min(availH, viewportH * 0.91) : Math.min(availH, viewportH * 0.84);
        const h = Math.round(Math.min(capH, availW / cinemaCardAspect));
        const w = Math.round(h * cinemaCardAspect);
        return { width: w, height: h };
      })();
  const effectiveBokehScale = isCinemaFramed ? (telemetry.bokehScale ?? 0) * 0.4 : (telemetry.bokehScale ?? 0);
  const forceComposer = !isDefaultMood && (currentMood?.vignetteDarkness ?? 0.25) > 0.28;
  const composerActive = effectiveBokehScale > 0.05 || forceComposer;

  const cameraConfig =
    cameraType === 'orthographic'
      ? { orthographic: true, camera: { zoom: 5, position: [0, 0, 200], far: 300, near: 50 } }
      : { camera: { fov: FOV_DEG, position: [0, 0, 5], near: 0.5, far: 24 } };

  const containerBg = isCinemaFramed
    ? `radial-gradient(ellipse at 50% 48%, ${layersConfig[0]?.avgColor || backgroundColor}33 0%, #0d0c0b 68%, #090807 100%)`
    : backgroundColor;

  return (
    <div
      ref={containerRef}
      style={{
        position: 'relative',
        width: fillContainer ? '100%' : '100vw',
        height: fillContainer ? '100%' : '100vh',
        overflow: 'hidden',
        background: containerBg,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {isCinemaFramed && layers[0]?.url && (
        <>
          <img
            src={layers[0].url}
            alt=""
            aria-hidden="true"
            style={{
              position: 'absolute',
              inset: 0,
              width: '100%',
              height: '100%',
              objectFit: 'cover',
              transform: 'scale(1.18)',
              filter: 'blur(34px) brightness(0.38) saturate(1.15)',
              pointerEvents: 'none',
            }}
          />
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              inset: 0,
              background: 'radial-gradient(ellipse at 50% 48%, transparent 25%, rgba(10, 9, 8, 0.72) 100%)',
              pointerEvents: 'none',
            }}
          />
        </>
      )}
      {title && (
        <div
          style={{
            position: 'absolute',
            top: '20px',
            left: '24px',
            zIndex: 40,
            pointerEvents: 'none',
            fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
          }}
        >
          <div style={{ fontSize: '12px', fontWeight: 700, letterSpacing: '0.14em', textTransform: 'uppercase', color: 'rgba(240,230,210,0.9)', textShadow: '0 2px 8px rgba(0,0,0,0.45)' }}>
            {title}
          </div>
          {subtitle && (
            <div style={{ fontSize: '11px', letterSpacing: '0.05em', color: 'rgba(240,230,210,0.65)', textShadow: '0 1px 6px rgba(0,0,0,0.4)' }}>
              {subtitle}
            </div>
          )}
        </div>
      )}

      {!loaded && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            zIndex: 100,
            backgroundColor: '#141312',
            color: '#f0e6d2',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '12px',
            fontFamily: 'monospace',
            fontSize: '12px',
            letterSpacing: '0.12em',
          }}
        >
          <div>LOADING {layers.length} MULTIPLANE LAYERS...</div>
        </div>
      )}

      <div
        style={
          isCinemaFramed
            ? {
                position: 'relative',
                width: `${cinemaCardSize.width}px`,
                height: `${cinemaCardSize.height}px`,
                flexShrink: 0,
                borderRadius: '18px',
                overflow: 'hidden',
                boxShadow: '0 24px 64px rgba(0, 0, 0, 0.68), 0 0 0 1px rgba(240, 230, 210, 0.14)',
              }
            : { position: 'relative', width: '100%', height: '100%' }
        }
      >
        <Canvas
          {...cameraConfig}
          style={{ width: '100%', height: '100%', display: 'block' }}
          gl={{
            antialias: true,
            alpha: true,
            powerPreference: 'high-performance',
            toneMapping: NoToneMapping,
            outputColorSpace: SRGBColorSpace,
            preserveDrawingBuffer: false,
          }}
          dpr={Math.min(typeof window !== 'undefined' ? window.devicePixelRatio : 1, 2)}
          onCreated={({ gl }) => {
            canvasDomRef.current = gl.domElement;
            glRef.current = gl;
            gl.setClearColor(new Color(backgroundColor), isCinemaFramed ? 0 : 1);
            setIsWebGL2(Boolean(gl.capabilities?.isWebGL2));
          }}
        >
          <Suspense fallback={null}>
            <Experience
              layersConfig={layers}
              cameraType={cameraType}
              activeMode={activeMode}
              isCinemaFramed={isCinemaFramed}
              containerRegime={winRegime}
              mobileFocusX={mobileFocusX}
              mobileFocusY={mobileFocusY}
              composerActive={composerActive}
              bleed={bleed}
              telemetry={telemetry}
              moodList={activeMoodList}
              targetPointerRef={targetPointerRef}
              lastPointerActiveRef={lastPointerActiveRef}
              scrollProgRef={scrollProgRef}
              verticalPanRef={verticalPanRef}
              orientationRef={orientation}
              focusShiftRef={focusShiftRef}
              tiltReactiveDof={tiltReactiveDof}
              emitter={emitter}
              particleSlot={
                particles && React.isValidElement(particles)
                  ? React.cloneElement(particles, { burstSignal: burstCount, cameraType })
                  : particles
              }
              prefersReducedMotion={prefersReducedMotion}
              recordOrbitRef={recordOrbitRef}
              onTexturesLoaded={() => setLoaded(true)}
              onDepthStatusChange={setDepthStatusMap}
              onLayerClick={(layer) => {
                setBurstCount((c) => c + 1);
                onLayerClick?.(layer);
              }}
            />
            <Effects
              worldFocusZ={worldFocusZ}
              bokehScale={effectiveBokehScale}
              focalLength={cameraType === 'orthographic' ? 0.085 : 0.018}
              vignetteDarkness={currentMood?.vignetteDarkness ?? 0.25}
              forceComposer={forceComposer}
              focusShiftRef={focusShiftRef}
              cameraType={cameraType}
              tiltReactiveDof={tiltReactiveDof}
              msaaSamples={isWebGL2 ? 4 : 0}
            />
            {children}
          </Suspense>
        </Canvas>
      </div>

      {showStudio && (
        <ParallaxStudioHUD
          telemetry={telemetry}
          onTelemetryChange={handleTelemetryChange}
          layers={layers}
          onUpdateLayers={setLayers}
          moodPresets={activeMoodList}
          onFinalize={onFinalize}
          generateCleanExportCode={generateCleanExportCode}
          onRecordLoop={handleRecordLoop}
          isRecording={isRecording}
          onInteractionPauseChange={handleInteractionPauseChange}
          capabilities={capabilities}
          sceneAspect={cinemaCardAspect}
          isWideViewport={isWideWin}
          isNarrowViewport={isNarrowWin}
          viewportAspect={viewportAspectWin}
          depthStatusMap={depthStatusMap}
          needsGyroPermission={gyroMode !== 'off' && (needsPermission || ((gyroMode === 'opt-in' || isNarrowWin) && (isTouchDevice || isNarrowWin) && !gyroActive))}
          onRequestGyroPermission={requestPermission}
          onPinModeChange={(pm) => {
            pinModeRef.current = Boolean(pm);
          }}
          notes={notes}
          onAddNote={(n) => setNotes((prev) => [...prev, n])}
        />
      )}

      {isPortraitSmartPanActive && showPanHint && !fillContainer && loaded && (
        <div
          style={{
            position: 'fixed',
            top: '16px',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 60,
            pointerEvents: 'none',
            padding: '5px 12px',
            borderRadius: '9999px',
            backgroundColor: 'rgba(20, 18, 16, 0.72)',
            border: '1px solid rgba(240, 230, 210, 0.16)',
            color: 'rgba(240, 230, 210, 0.85)',
            fontSize: '11px',
            fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
            backdropFilter: 'blur(12px)',
          }}
        >
          Scroll / Drag Vertically to Explore ↕
        </div>
      )}

      {!showStudio && gyroMode !== 'off' && (isTouchDevice || isNarrowWin) && (needsPermission || (gyroMode === 'opt-in' && !gyroActive)) && (
        <button
          onClick={requestPermission}
          aria-label="Enable Motion Tilt"
          style={{
            position: 'fixed',
            bottom: 'max(18px, env(safe-area-inset-bottom))',
            right: '18px',
            zIndex: 9998,
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            padding: '7px 13px',
            borderRadius: '9999px',
            border: '1px solid rgba(240, 230, 210, 0.24)',
            backgroundColor: 'rgba(28, 26, 24, 0.78)',
            color: '#f0e6d2',
            fontSize: '11px',
            fontWeight: 600,
            cursor: 'pointer',
            backdropFilter: 'blur(18px)',
            WebkitBackdropFilter: 'blur(18px)',
            boxShadow: '0 10px 28px rgba(0, 0, 0, 0.36)',
          }}
        >
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="6" y="2" width="12" height="20" rx="2.5" />
            <line x1="12" y1="18" x2="12.01" y2="18" />
          </svg>
          <span>Enable Tilt</span>
        </button>
      )}
    </div>
  );
}
