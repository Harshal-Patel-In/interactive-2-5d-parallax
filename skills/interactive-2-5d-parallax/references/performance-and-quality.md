# The Unwaivable Quality Floor & Performance Engineering v4.0

Inspired by the design and engineering standards of `awwwards` and `hallmark`, every 2.5D interactive scene generated through this skill must adhere to the **Quality Floor**. None of these rules are waivable.

---

## 1. The Quality Floor (Hard Guardrails)

1. **60 FPS Sustained Target:** The animation loop must maintain $60\text{ fps}$ on mid-tier laptops and mobile devices.
2. **Device Pixel Ratio Clamping:** Never allow `gl.pixelRatio` to exceed $2.0$. Ultra-dense 3× and 4× mobile displays cause severe fill-rate bottlenecks in multi-layer post-processing passes.
3. **`prefers-reduced-motion` Support:** Users with vestibular motion sensitivities must receive a calm, static scene where group rotation and wind sway are disabled.
4. **Zero Memory Leaks:** Every geometry, texture, shader material, and render target must be explicitly disposed of when unmounting.
5. **Context-Aware Alpha Punch-Through:** When DoF blur is active (`bokehScale > 0.05`), set `alphaDiscard = 0.12` with `depthWrite={true}` and `MaskFunction.MULTIPLY_RGB_SET_ALPHA` so cutouts punch clean holes in the depth buffer. When DoF is off (`bokehScale <= 0.05`), disable `EffectComposer` and discard only near-zero alpha (`color.a <= 0.002`) so soft baked drop shadows remain smooth.
6. **Continuous Aspect Ratio & Safety Bleed:** Scale all planes continuously per viewport ratio using dynamic safety-envelope bleed (or `useAspect` in orthographic mode) so parallax tilt never produces edge clipping or stretched pixels.

---

## 1B. The v4.0 5-Point Optical Quality Floor

- **No Left/Right Cut-Offs (`FULL_WIDTH_TERRAIN` / `CORNER_VIGNETTE`):** Dynamic bleed + `tanh` shift clamping keeps terrain and framing edges sealed even under High depth motion.
- **No Barcode Streaks:** Non-tiled cutouts strictly discard UVs outside `[0, 1]`; tileable strips/clouds bind `THREE.RepeatWrapping`.
- **Exact DoF Focal Lock:** Perspective scenes always pass mapped world Z (`worldFocusZ = mapLayerZ(focalTargetZ)`) into `<DepthOfField target={[0, 0, worldFocusZ]} />`.
- **No Double Cast Shadows:** Assets with pre-baked drop shadows (`hasBakedShadow: true`) default `dynamicShadow = 0.0`; flat cutouts use soft 8-tap Poisson penumbra shadows.
- **Zero Canvas-Entry Torch Flash:** Hover micro-reactions use alpha-sampled `hoverGlow` modulation (`<= +6%`) on opaque Hero pixels only — never full-quad Linear additive flashes.

---

## 2. Implementing the Floor in Code

### 1. Device Pixel Ratio Clamping & Reduced Motion
In `Scene.jsx`:
```javascript
const dpr = Math.min(typeof window !== 'undefined' ? window.devicePixelRatio : 1, 2);
const prefersReducedMotion = typeof window !== 'undefined' 
  ? window.matchMedia('(prefers-reduced-motion: reduce)').matches 
  : false;
```

Inside the animation frame:
```javascript
useFrame((state, delta) => {
  if (prefersReducedMotion) return; // Freeze dynamic tilt and vertex sway
  // ... physics and sway loop
});
```

---

### 2. Explicit Resource Disposal Lifecycle
When a component unmounts during navigation or hot-reloads, R3F materials and Drei texture caches should be cleaned up cleanly (avoid disposing `useTexture`-managed `THREE.Texture` instances during mid-session layer reorders):

```javascript
const latestUrlsRef = useRef([]);
latestUrlsRef.current = textureUrls;

useEffect(() => {
  const mats = materialsRef.current;
  return () => {
    mats.forEach((mat) => mat?.dispose?.());
    useTexture.clear?.(latestUrlsRef.current);
  };
}, []);
```

---

### 3. WebGL Context Loss Listeners
Mobile browsers may evict WebGL contexts when switching tabs. `Scene.jsx` prevents default reload collapse and logs loss/restoration events (extend `onLost` / `onRestored` with custom React fallback state if full GPU state recovery is required):

```javascript
useEffect(() => {
  const canvasEl = canvasDomRef.current;
  if (!canvasEl) return;
  const handleContextLost = (e) => {
    e.preventDefault();
    console.warn('[2.5D Parallax] WebGL Context Lost.');
  };
  const handleContextRestored = () => {
    console.info('[2.5D Parallax] WebGL Context Restored.');
  };

  canvasEl.addEventListener('webglcontextlost', handleContextLost, false);
  canvasEl.addEventListener('webglcontextrestored', handleContextRestored, false);

  return () => {
    canvasEl.removeEventListener('webglcontextlost', handleContextLost);
    canvasEl.removeEventListener('webglcontextrestored', handleContextRestored);
  };
}, [loaded]);
```

---

## 3. Anti-Slop & Clean Production Visual Restraint Checklist

Before finalizing any **Clean Production Export** (`studio: false`), audit the scene and UI overlay against these mandatory restraint rules:

1. **Zero Fake Status Stamps & Decorative Dots:**
   - Remove fake version/status badges (`BETA`, `v1.0`, `PREVIEW`, `EXPERIMENTAL`, `AI POWERED`), decorative pulsing indicator dots (`animate-ping`, `animate-pulse` dots next to headings), and unnecessary pill clutter.
   - Strip all developer studio HUD panels (`ParallaxStudioHUD`), telemetry drawers, spatial pin debug markers, FPS meters, and Z-depth numeric tables from production exports.
2. **Hero Typography & Viewport Breathing Room:**
   - Leave at least **20%–35% unobstructed artwork** across the focal zone so the parallax planes carry the scene.
   - Limit hero overlays to **1 headline group** (optional short eyebrow/subtitle + single action) plus **at most 1 compact 3-tier depth pill** (`Low` / `Medium` / `High`) if user interactivity controls were requested.
3. **Guaranteed Contrast Over Dynamic WebGL Layers (WCAG 2.1 AA):**
   - Never rely on raw low-opacity white text (`rgba(255,255,255,0.4)`) or heavy frosted neon cards over shifting artwork.
   - Enforce **>= 4.5:1** contrast for normal body/label text and **>= 3.0:1** for large display headings (`>= 24px` or `>= 18.66px` bold), using a soft edge-less radial gradient scrim or subtle text shadow behind typography when canvas backgrounds are bright or high-frequency.
   - Verify rendered viewports with `scripts/qa-verify.mjs` (enforcing a strict **`<= 15s` fail-fast timeout** on Chromium launch/navigation so stalled headless browsers never hang verification), checking `<canvas>` health, Portrait-in-Wide card framing (`Portrait Showcase` / `Smart Pan` vertical explore / `Wide Stage`), Zero-G rigid props (`wiggle = 0`), and WCAG 2.1 luminance contrast ratios across desktop and mobile viewports.


