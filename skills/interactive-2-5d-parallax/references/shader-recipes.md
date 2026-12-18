# GPU Shader Recipes for 2.5D Multiplane Surfaces v4.0
**Rigid-Masked Wind Sway, Pivot Anchoring, Fluid Ripples, Respiration Pulse, Cloth Flutter, Cloud Drift, Safe UV Guards, and 8-Tap Soft Poisson Shadows**

All surface deformations and visual dynamics are computed directly on the GPU using custom GLSL shaders via `@react-three/drei`'s `shaderMaterial`.

---

## 1. Pendulum Wind Sway (Organic Foliage, Branches, Hanging Vines)

Used for vegetation that is rooted at the bottom (or hanging from the top). Tips swing with harmonic oscillation while roots stay anchored.

```glsl
// Vertex Shader
uniform float time;
uniform float wiggle;
varying vec2 vUv;
varying vec3 vNormal;

void main() {
  vUv = uv;
  vec3 transformed = vec3(position);

  if (wiggle > 0.0) {
    // Phase offset along Y: tip of the branch swings more than the stem
    float theta = sin(time * 1.5 + position.y * 1.2) * 0.5 * wiggle;
    float c = cos(theta);
    float s = sin(theta);

    // 3D Rotation Matrix around Y axis
    mat3 m = mat3(
      c,   0.0,  s,
      0.0, 1.0,  0.0,
     -s,   0.0,  c
    );

    transformed = transformed * m;
    vNormal = vNormal * m;
  }

  gl_Position = projectionMatrix * modelViewMatrix * vec4(transformed, 1.0);
}
```

> [!TIP]
> **Mesh Geometry Requirement:**
> To allow the GPU to bend the plane smoothly, the geometry must be subdivided:
> `<Plane args={[1, 1, wiggle ? 12 : 1, wiggle ? 12 : 1]}>`

---

## 2. Rigid-Masked Wind Sway (The Law of Material Compliance)

When an asset contains both organic foliage (trees, vines) and a rigid architectural structure (watchtowers, cabins, poles, rocks), uniform vertex sway turns the building into "jelly". We compute the signed distance to `rigidBox = [minX, minY, maxX, maxY]` in normalized UV space to enforce structural rigidity:

```glsl
// Vertex Shader
uniform float time;
uniform float wiggle;
uniform vec4 rigidBox;      // [minX, minY, maxX, maxY] normalized UV bounds
uniform float rigidMargin;  // 0.06 default edge blend margin
varying vec2 vUv;
varying vec3 vNormal;

void main() {
  vUv = uv;
  vec3 transformed = vec3(position);

  // 1. Calculate structural compliance
  float compliance = 1.0;
  if (rigidBox.z > rigidBox.x && rigidBox.w > rigidBox.y) {
    vec2 d = max(abs(uv - (rigidBox.xy + rigidBox.zw) * 0.5) - (rigidBox.zw - rigidBox.xy) * 0.5, 0.0);
    float distToRigid = length(d);
    // 0.0 inside the watchtower (rock solid), 1.0 in surrounding foliage
    compliance = smoothstep(0.0, rigidMargin, distToRigid);
  }

  // 2. Height-Weighted Sway (Roots at uv.y = 0 stay anchored, top canopy sways)
  if (wiggle > 0.0) {
    float heightWeight = pow(clamp(uv.y, 0.0, 1.0), 1.8);
    float swayAngle = sin(time * 1.6 + position.y * 1.5) * 0.45 * wiggle * heightWeight * compliance;
    
    float c = cos(swayAngle);
    float s = sin(swayAngle);
    mat3 rotY = mat3(
      c,   0.0,  s,
      0.0, 1.0,  0.0,
     -s,   0.0,  c
    );
    transformed = transformed * rotY;
    vNormal = vNormal * rotY;
  }

  gl_Position = projectionMatrix * modelViewMatrix * vec4(transformed, 1.0);
}
```

---

## 3. Liquid / Water Surface Ripple

Used for lakes, oceans, rivers, and reflective water puddles:

```glsl
// Vertex Shader
uniform float time;
uniform float rippleStrength;

void main() {
  vUv = uv;
  vec3 transformed = vec3(position);

  if (rippleStrength > 0.0) {
    // 2D wave interference pattern
    float waveX = sin(position.x * 3.5 + time * 2.2);
    float waveY = cos(position.y * 2.8 + time * 1.6);
    transformed.z += (waveX + waveY) * (0.04 * rippleStrength);
  }

  gl_Position = projectionMatrix * modelViewMatrix * vec4(transformed, 1.0);
}
```

---

## 4. Organic Breathing Pulse (Respiration for Hero Subjects)

Gives life to the hero subject at rest by simulating gentle respiration:

```glsl
// Vertex Shader
uniform float time;
uniform float breathIntensity;

void main() {
  vUv = uv;
  vec3 transformed = vec3(position);

  if (breathIntensity > 0.0) {
    // Slow harmonic expansion around center
    float scale = 1.0 + sin(time * 1.8) * (0.015 * breathIntensity);
    transformed.xy *= scale;
  }

  gl_Position = projectionMatrix * modelViewMatrix * vec4(transformed, 1.0);
}
```

---

## 5. Cloth & Flag Sinusoidal Flutter (Capes, Banners, Ribbons)

Simulates wind passing over flexible fabric anchored on the left ($x = -0.5$):

```glsl
// Vertex Shader
uniform float time;
uniform float flutterStrength;

void main() {
  vUv = uv;
  vec3 transformed = vec3(position);

  if (flutterStrength > 0.0) {
    // Amplitude increases with distance from anchor (x = -0.5)
    float distanceRatio = max(0.0, position.x + 0.5);
    float wave = sin(position.x * 5.0 - time * 4.0);
    transformed.z += wave * distanceRatio * (0.1 * flutterStrength);
  }

  gl_Position = projectionMatrix * modelViewMatrix * vec4(transformed, 1.0);
}
```

---

## 6. Infinite Mist & Cloud UV Drift

Enables continuous atmospheric movement without translating 3D quad meshes:

```glsl
// Fragment Shader
uniform sampler2D textr;
uniform float time;
uniform float driftSpeed;
varying vec2 vUv;

void main() {
  // Wrap UV horizontally across time
  vec2 driftedUv = vUv + vec2(time * driftSpeed * 0.02, 0.0);
  vec4 color = texture2D(textr, fract(driftedUv));

  if (color.a < 0.05) discard;
  gl_FragColor = color;
}
```

---

## 7. The Alpha Punch-Through Fragment Shield (CRITICAL)

In Three.js, transparent quads write into the depth buffer unless discarded. This causes Depth-of-Field post-processing to blur empty air around cutouts. The fragment stage MUST discard transparent pixels:

```glsl
// Fragment Shader
uniform sampler2D textr;
uniform vec3 movement;
uniform float factor;
uniform float scale;
varying vec2 vUv;

void main() {
  vec2 uv = vUv / scale + movement.xy * factor;
  vec4 color = texture2D(textr, uv);

  // 1. Discard transparent pixels ONLY when Depth-of-Field depth mask is active
  if (alphaDiscard > 0.0 && color.a < alphaDiscard) discard;
  if (color.a <= 0.002) discard;

  // 2. Preserve full sRGB color and real alpha (smooth soft drop shadows!)
  gl_FragColor = color;
  #include <colorspace_fragment>
}
```

---

## 8. Safe UV Parallax & Strict Bounds Guard [v4.0]

Micro-shifting the texture UV coordinates within non-tiled quads without centering or bounds checks triggers WebGL `ClampToEdgeWrapping` horizontal barcode streaks. Always apply `safeZoom` and discard out-of-range UVs on non-tiled plates:

```glsl
if (isTiled > 0.5) {
  float rep = max(1.0, repeatX);
  vec2 baseUv = vec2(((vUv.x - 0.5) / scale + 0.5) * rep, (vUv.y - 0.5) / scale + 0.5);
  uv = baseUv + shift;
  if (driftSpeed > 0.0) uv.x -= time * driftSpeed * 0.015;
} else {
  float safeZoom = max(scale, 1.0 + abs(factor) * 2.2);
  uv = (vUv - 0.5) / safeZoom + 0.5 + shift;
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) discard;
}
vec4 color = texture2D(textr, uv);
```

---

## 9. Pivot-Aware Canopy Sway, Atmosphere Mood Grading & 8-Tap Soft Poisson Shadow [v4.0]

- **Top-Hanging vs. Bottom-Rooted Sway:** `float distFromAnchor = mix(uv.y, 1.0 - uv.y, swayPivot);` keeps hanging branches/stars (`swayPivot = 1.0`) pinned tightly to the top border while tree roots (`swayPivot = 0.0`) anchor at the base.
- **8-Tap Soft Poisson Penumbra:** Instead of 1-tap `sa > 0.12` stencil silhouettes (which read as separate dark cutout layers), average an 8-tap Poisson ring (`smoothstep(0.08, 0.92, sAcc / 9.5)`) and keep `dynamicShadow = 0.0` automatically whenever `hasBakedShadow: true` is detected.
- **sRGB-Safe Mood Grading & Localized Tactile Rim:** Mix Rayleigh `hazeColor` by `hazeAmount`, multiply by custom `moodTint` via `moodTintAmount`, and apply a subtle localized `* (1.0 + hoverGlow * 0.06)` glow strictly on alpha-verified Hero pixels before `#include <colorspace_fragment>` (with `NoToneMapping` and no `#include <tonemapping_fragment>`).

---

## 10. Pixel-Exact `windMask` + Fragment UV Cloth Flutter, Opt-In `depthMap` & Emitter Glow [v4.5]

1. **Zero-Bleed Polygon/Box Wind Masking (`windZones` + `rigidZones` -> `CanvasTexture`):**
   - Rectangular GLSL boxes (`rigidBox`) and coarse `24x24` triangles bleed motion into diagonal rigid props (katana hilts, bamboo poles).
   - `Scene.jsx` compiles per-layer `windZones` (with optional directional `pinSide` fade) and `rigidZones` polygons into a `256x256` grayscale `windMask` texture (`1.0` cloth, `0.0` rigid), checks a neighborhood minimum in vertex sway, and drives `windUvFlutter` in the **fragment shader** where masked rigid pixels receive strictly `0.000` UV ripple.
2. **Opt-In Pre-Baked Internal Depth Relief (`depthMap` + `depthScale`):**
   - For painterly or photographic layers where intra-layer relief helps (kept off on ink/pixel art), sample grayscale `depthMap` to apply centered micro-parallax `uv += movement.xy * (dCenter - 0.5) * depthScale` plus finite-difference `depthSlope` normals.
3. **Opt-In Emissive Point-Light Spill (`emitterPos`, `emitterColor`, `emitterStrength`):**
   - For confirmed dark/moody light emitters (lanterns, neon signs, campfires), `LayerMaterial` adds radial distance-attenuated spill modulated softly by pointer offset and optional `depthSlope` facing.
