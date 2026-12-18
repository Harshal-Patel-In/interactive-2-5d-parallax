# Cinematic Post-Processing & Depth-of-Field Guide v4.0

This guide details how to configure photographic depth separation in WebGL, and explains how to avoid the breaking spherical blur bug on orthographic cameras.

---

## 1. The Circle of Confusion (CoC) Math

In real-world camera optics, objects outside the lens focal plane form a blurred disc of light known as the **Circle of Confusion (CoC)**.

```
Camera [Z = 200]           Near Plane [Z = 150]    Hero Focal Plane [Z = 30]    Far Plane [Z = -50]
      |                             |                        |                           |
      +-----------------------------+------------------------*---------------------------+
                                                           Focus Target
```

### Orthographic Linear Depth Mapping:
Given camera position $Z_{\text{cam}} = 200$, hero plane $Z_{\text{target}} = 30$, $\text{near} = 50$, $\text{far} = 300$:

$$\text{distance} = Z_{\text{cam}} - Z_{\text{target}} = 200 - 30 = 170$$
$$\text{normalizedDepth} = \frac{\text{distance} - \text{near}}{\text{far} - \text{near}} = \frac{170 - 50}{300 - 50} = \frac{120}{250} = \mathbf{0.48}$$

In the post-processing shader:
$$\text{signedDistance} = \text{depth} - \text{focusDistance}$$
$$\text{blurMagnitude} = \text{smoothstep}(0.0, \text{focusRange}, |\text{signedDistance}|)$$

- At $Z = 30$ (Hero Subject): $\text{depth} = 0.48 \implies |\text{signedDistance}| = 0.0 \implies \mathbf{\text{blur} = 0.0\text{ (Razor Sharp)}}$.
- At $Z = 10$ (Background): $\text{depth} = 0.56 \implies |\text{signedDistance}| = 0.08 \implies \mathbf{\text{blur} = 0.89\text{ (Bokeh)}}$.
- At $Z = 49$ (Foreground): $\text{depth} = 0.404 \implies |\text{signedDistance}| = 0.076 \implies \mathbf{\text{blur} = 0.85\text{ (Soft Bokeh)}}$.

> [!CAUTION]
> **PERSPECTIVE MODE TARGET MAPPING RULE (CRITICAL):**
> When layers use normalized Z (`0..50`) mapped into Perspective world coordinates (e.g., `worldZ = -3.0 + (z / 50.0) * 4.1`), you MUST pass the **mapped `worldFocusZ`** (NOT the raw unmapped `31.7`) to `<DepthOfField target={[0, 0, worldFocusZ]} />`! Passing unmapped `31.7` focuses behind a camera placed at `z = +5.0`, uniformly blurring the entire scene. Keep Perspective `near = 0.5, far = 24` and bind `MaskFunction.MULTIPLY_RGB_SET_ALPHA` so the Hero remains razor sharp while foreground and background separate cleanly.

---

## 2. The Orthographic Depth-of-Field Bug (CRITICAL GUARDRAIL)

> [!CAUTION]
> In `postprocessing` versions **$6.38+$ and $6.39+$**, the library author changed depth calculation from normalized linear space to spherical Euclidean distance:
> `float distance = length(viewPosition); // sqrt(x² + y² + z²)`
> 
> In an **Orthographic Camera**, rays are parallel. Spherical distance calculations cause the corners of the flat hero plane to be further from the camera than the center!
> With `focalLength = 0.1`, any pixel more than $10\text{ units}$ away from screen center receives **$100\%$ maximum bokeh blur**, destroying all hero textures.

### The Mandatory Solution: Strict Version Pinning
Always pin `postprocessing` to **`6.37.7`** in `package.json` with `overrides` and `resolutions`:

```json
{
  "dependencies": {
    "postprocessing": "6.37.7",
    "@react-three/postprocessing": "^2.14.13"
  },
  "overrides": {
    "postprocessing": "6.37.7"
  },
  "resolutions": {
    "postprocessing": "6.37.7"
  }
}
```

---

## 3. Alpha Punch-Through Masking

To ensure that the Depth-of-Field pass does not blur cutouts with transparent backgrounds:

1. **In the Fragment Shader (`layerMaterial.js` — only when `bokehScale > 0.05`):**
   ```glsl
   if (alphaDiscard > 0.0 && color.a < alphaDiscard) discard;
   gl_FragColor = color; // Always preserve real alpha! Never hardcode 0.1!
   ```
2. **When `bokehScale <= 0.05` (Default for Sharp / Cardboard / Pixel Art):**
   Bypass `DepthOfField` entirely and set `depthWrite={false}` + `depthTest={false}` + `renderOrder` to preserve velvety-smooth drop shadows and exact sRGB colors.

---

## 4. Full Post-Processing Component Template

```jsx
import { useRef, useLayoutEffect } from 'react';
import { EffectComposer, DepthOfField, Vignette } from '@react-three/postprocessing';
import { MaskFunction } from 'postprocessing';

export default function Effects({ focusZ = 30, bokehScale = 8, focalLength = 0.1 }) {
  const ref = useRef();

  useLayoutEffect(() => {
    if (ref.current?.maskPass) {
      const maskMaterial = ref.current.maskPass.getFullscreenMaterial();
      maskMaterial.maskFunction = MaskFunction.MULTIPLY_RGB_SET_ALPHA;
    }
  }, []);

  return (
    <EffectComposer disableNormalPass multisampling={4}>
      <DepthOfField
        ref={ref}
        target={[0, 0, focusZ]}
        bokehScale={bokehScale}
        focalLength={focalLength}
      />
      <Vignette eskil={false} offset={0.18} darkness={0.25} />
    </EffectComposer>
  );
}
```

---

## 5. Tilt-Reactive DoF, Linear Composer Accuracy & Art-Style Gating [v4.6]

- **Why Perspective DoF Felt Static:** In Orthographic mode (`Z ∈ [0, 50]`), rotating the master `group` (`yawSweepScale = 0.68`) sweeps tilted foreground/background edges physically across the focal plane as the user tilts. In Perspective mode (`Z ∈ [-3.0, +1.1]`), small camera yaw (`±2.8°`) keeps plane Z nearly static, causing uniform deep-layer blur.
- **Dynamic Perspective Focus Shift (`tiltReactiveDof`) & Native Resolution:** `Scene.jsx` modulates `dofRef.current.target.z` in `useFrame` from pointer/gyro tilt magnitude alongside a gentler `focalLength = 0.018` so bokeh breathes dynamically while preserving midground readability. `<EffectComposer>` keeps WebGL2 `multisampling={4}` and native resolution (no `width={1024}` cap), while `LayerMaterial` disables `#include <colorspace_fragment>` (`inComposer = 1.0`) so sRGB gamma is never double-encoded inside the linear composer pipeline.
- **DoF Eligibility:** Keep `bokehScale = 0.0` (bypassing `EffectComposer`) by default on pixel art, pre-baked drop shadows, and sumi-e/ink line art; enable tilt-reactive DoF on atmospheric landscapes and photography dioramas. In `Cinema Fit` portrait/ultrawide framing, `Scene.jsx` automatically dampens DoF (`* 0.40`) to keep miniature scenes legible.

