# Physics & Mathematical Formulations for 2.5D Parallax v4.0
**Differential Perspective Dynamics, Logarithmic Stratification, Inertial Lerp, Harmonic Oscillators, Mobile Gyroscope, and Live Studio Telemetry**

This comprehensive mathematical and physical reference defines the foundational formulas, coordinate projections, and dynamic equations governing camera movement, multiplane depth, organic inertia, and real-time interaction.

---

## 1. Normalized Device Coordinates (NDC) Projection

To achieve resolution-independent cursor interaction across arbitrary desktop monitors and aspect ratios, window pointer coordinates are projected into Normalized Device Coordinates (NDC) within the range $[-1.0, +1.0]$:

$$\text{pointer.x} = \left(\frac{\text{clientX}}{\text{windowWidth}}\right) \times 2.0 - 1.0$$
$$\text{pointer.y} = -\left[\left(\frac{\text{clientY}}{\text{windowHeight}}\right) \times 2.0 - 1.0\right]$$

In Three.js / React Three Fiber, pointer coordinates update smoothly in `useFrame`:
```javascript
useFrame((state) => {
  const nx = state.pointer.x; // Range: -1.0 to +1.0
  const ny = state.pointer.y; // Range: -1.0 to +1.0
});
```

---

## 2. Physics Engine: Inertial Lerp Model

The primary camera tracking model utilizes Linear Interpolation (`lerp`) to apply mass, momentum, and physical drag:

$$P_{t} = P_{t-1} + (P_{\text{target}} - P_{t-1}) \cdot \alpha$$

```javascript
useFrame((state, delta) => {
  // 1. Smooth pointer vector
  movement.lerp(temp.set(state.pointer.x, state.pointer.y * 0.2, 0), 0.2);

  // 2. Horizontal Translation (Sliding camera rig across the scene)
  group.position.x = MathUtils.lerp(
    group.position.x,
    state.pointer.x * mouseSensitivity.shiftX,
    lerpFactor
  );

  // 3. Pitch Tilt (Vertical rotation)
  group.rotation.x = MathUtils.lerp(
    group.rotation.x,
    state.pointer.y / mouseSensitivity.pitch,
    lerpFactor
  );

  // 4. Yaw Tilt (Horizontal rotation)
  group.rotation.y = MathUtils.lerp(
    group.rotation.y,
    -state.pointer.x / mouseSensitivity.yaw,
    lerpFactor
  );
});
```

### Parameter Tuning Guide for $\alpha$:
- $\alpha = 0.15$: **Light / Snappy**: Minimal latency, feels crisp and immediate.
- $\alpha = 0.05$ (Default): **Balanced Inertia**: Cinematic weight, feels like moving a physical camera rig.
- $\alpha = 0.01$: **Heavy Mechanical**: Slow, massive, theatrical feel.

---

## 3. Non-Linear Logarithmic $Z$-Stratification

Linear layer spacing ($Z = 0, 10, 20, 30, 40, 50$) produces an unnatural diorama stepping effect. Human stereoscopic depth perception follows a non-linear logarithmic curve where distant mountain ridges compress toward the horizon while foreground elements expand:

$$Z_i = Z_{\text{min}} + \left(\frac{i}{N - 1}\right)^\beta \cdot (Z_{\text{max}} - Z_{\text{min}})$$

Where:
- $N$ is the total number of layers.
- $\beta = 1.35$ (Logarithmic Depth Curvature).
- $Z_{\text{min}} = 0.0$ (Deep sky / horizon infinity plane).
- $Z_{\text{max}} = 50.0$ (Extreme foreground silhouettes).

---

## 4. Differential Perspective Angular Tilt

Uniform angular rotation tilts all layers together like a solid wooden diorama box, destroying depth. In real optics, objects nearer to the lens experience higher angular parallax (keystoning).

Each layer plane $i$ computes its own rotational keystoning relative to its normalized depth:

$$\theta_{\text{max}, i} = 0.2^\circ + 4.3^\circ \cdot \left(\frac{Z_i}{Z_{\text{max}}}\right)^2$$
$$R_{x, i} = \text{pointer.y} \cdot \left(\frac{\theta_{\text{max}, i} \cdot \pi}{180^\circ}\right) \cdot 0.5$$
$$R_{y, i} = -\text{pointer.x} \cdot \left(\frac{\theta_{\text{max}, i} \cdot \pi}{180^\circ}\right)$$

### Stratified Tilt Ranges:
- **Backdrop Plate ($Z = 0$)**: Rotates only $\pm 0.2^\circ$, keeping the horizon locked to infinity.
- **Hero Subject Plane ($Z = 30$)**: Rotates $\pm 1.8^\circ$, maintaining structural balance and eye contact.
- **Foreground Framing Canopy ($Z = 50$)**: Rotates up to $\pm 4.5^\circ$, inducing authentic perspective keystone divergence.

---

## 5. Dual-Layer Volumetric UV Parallax

Translating a 2D mesh in 3D world space moves its outer boundary. To simulate physical internal thickness (so trees and rock cliffs do not look like paper cutouts), the texture coordinates within the quad's sampler receive a counter-shift:

$$\Delta \vec{UV}_i = \vec{M}_{\text{pointer}} \cdot \mu_{\text{uv}} \cdot \left(\frac{Z_i - Z_{\text{focal}}}{Z_{\text{range}}}\right)$$

Inside the GLSL fragment shader:
```glsl
vec2 uv = vUv / scale + movement.xy * factor;
vec4 color = texture2D(textr, uv);
```

---

## 6. Physics Engine: Spring-Damper Model (Harmonic Oscillator)

For natural elasticity, overshoot, and organic bounce, the spring-damper model computes acceleration based on Hooke's Law with viscous damping:

$$F = -k \cdot (x - x_{\text{target}}) - c \cdot v$$
$$a = \frac{F}{m}$$
$$v_{t+1} = v_t + a \cdot \Delta t$$
$$x_{t+1} = x_t + v_{t+1} \cdot \Delta t$$

### Implementation Hook:
```javascript
import { useRef } from 'react';
import { Vector3 } from 'three';

export function useSpringVector(target, { stiffness = 120, damping = 14, mass = 1.0 } = {}) {
  const current = useRef(new Vector3());
  const velocity = useRef(new Vector3());

  return (delta) => {
    const dt = Math.min(delta, 0.1);
    const force = target.clone().sub(current.current).multiplyScalar(stiffness);
    const dampingForce = velocity.current.clone().multiplyScalar(damping);
    const acceleration = force.sub(dampingForce).divideScalar(mass);

    velocity.current.add(acceleration.multiplyScalar(dt));
    current.current.add(velocity.current.clone().multiplyScalar(dt));
    return current.current;
  };
}
```

---

## 7. Mobile Gyroscope / DeviceOrientation Normalization

Enables realistic physical viewing on smartphones and tablets by translating hardware accelerometer angles into NDC coords:

```javascript
import { MathUtils } from 'three';

export function setupGyroscope(onTilt) {
  const handleOrientation = (e) => {
    // gamma: [-90, 90] (Roll left/right)
    // beta:  [-180, 180] (Pitch forward/back)
    if (e.gamma === null || e.beta === null) return;

    // Clamp tilt angles to comfortable viewing window (±30 degrees)
    const normX = MathUtils.clamp(e.gamma / 30.0, -1.0, 1.0);
    const normY = MathUtils.clamp((e.beta - 45.0) / 30.0, -1.0, 1.0); // Calibrated to 45° phone hold

    onTilt(normX, normY);
  };

  if (
    typeof DeviceOrientationEvent !== 'undefined' &&
    typeof DeviceOrientationEvent.requestPermission === 'function'
  ) {
    // iOS 13+ permission flow
    return {
      needsPermission: true,
      request: () =>
        DeviceOrientationEvent.requestPermission().then(
          (r) => r === 'granted' && window.addEventListener('deviceorientation', handleOrientation)
        ),
    };
  } else {
    window.addEventListener('deviceorientation', handleOrientation);
    return { needsPermission: false };
  }
}
```

---

## 8. Camera Frustum & Aspect Ratio Preservation (`useAspect`)

To prevent 2D quads from squishing or letterboxing when the browser window is resized, `@react-three/drei`'s `useAspect` calculates the visible frustum units at distance:

```javascript
const scaleWide = useAspect(3000, 455, 1.05); // Ultra-panoramic layers with 5% bleed margin
const scaleNarrow = useAspect(1600, 1000, 1.05); // Central hero quad
```

The scale vector $[S_x, S_y, 1.0]$ scales the unit plane mesh to fill the camera frustum exactly, preserving the source artwork's pixel aspect ratio and preventing black border slippage during mouse tilt.

---

## 9. Live Studio Telemetry JSON Schema (`.parallax/session.json`)

When adjusted live in the browser via `ParallaxStudioHUD`, parameters are persisted into `.parallax/session.json`:

```json
{
  "version": "4.0.0",
  "timestamp": "2026-11-26T10:00:00.000Z",
  "telemetry": {
    "motionProfile": "medium",
    "parallaxScale": 1.0,
    "ambientEnabled": true,
    "moodPreset": "original",
    "hazeStrength": 0.0,
    "dynamicShadow": 0.0,
    "windSway": 1.0,
    "driftMultiplier": 1.0,
    "focalTargetZ": 31.7,
    "bokehScale": 0.0,
    "lerpAlpha": 0.06,
    "smoothing": true
  },
  "scene": {
    "camera": {
      "type": "Perspective",
      "fovDeg": 55,
      "near": 0.5,
      "far": 24.0,
      "cameraZ": 5.0
    },
    "optics": {
      "focalTargetZ": 31.7,
      "worldFocusZ": -0.4,
      "bokehScale": 0.0,
      "depthOfFieldEnabled": false
    },
    "physics": {
      "lerpAlpha": 0.06,
      "tiltSensitivityX": 0.045,
      "tiltSensitivityY": 0.030,
      "dualLayerUvFactor": 0.025
    }
  },
  "notes": [
    {
      "id": 1794543579000,
      "x": 0.485,
      "y": 0.320,
      "text": "Watchtower is wobbling like jelly. Keep it rigid.",
      "resolved": false
    }
  ]
}
```

---

## 10. Perspective World-$Z$ Mapping & $Z$-Spread Clamping (v4.0)

In Perspective Mode (`FOV = 55°`, camera at `z = 5.0`), normalized layer depths $Z \in [0, 50]$ map cleanly into optical camera space (`[-3.0, +1.1]`):

$$Z_{\text{world}} = -3.0 + \operatorname{clamp}\left(\frac{Z_i}{50.0}, 0.0, 1.0\right) \cdot 4.1$$

Both plane placement and `<DepthOfField target={[0, 0, worldFocusZ]} />` use `mapLayerZ(z)` so the DoF focal plane locks identically onto the hero layer. For Orthographic Camera orbital swings, the maximum group rotation scales smoothly with the total layer depth span $\Delta Z = \max(Z) - \min(Z)$:

$$\theta_{\text{orbital}} = \operatorname{clamp}\left(\frac{120^\circ}{\sqrt{\Delta Z + 10}}, 10^\circ, 24^\circ\right)$$

---

## 11. Dynamic Geometric Safety-Envelope Solver & Smooth `tanh` Clamping (v4.0)

When `FULL_WIDTH_TERRAIN` or `CORNER_VIGNETTE` layers undergo combined camera yaw/pitch, layer translation, and plane rotation, static margins can expose edges. `Scene.jsx` v4.0 computes exact geometric bleed dynamically per viewport ratio and saturates offset displacement continuously with $\tanh$:

$$\text{shiftBudget}_x = p_i \cdot 1.65 + |\text{scrollFX}_i| \cdot 0.5, \quad \text{camLean}_x = \text{dist}_i \cdot \tan(0.032 \cdot 1.65)$$
$$\text{reqBleed}_x = \frac{V_W + 2(\text{shiftBudget}_x + \text{camLean}_x)}{\text{baseW}} \cdot \text{foreshorten} \cdot 1.03$$
$$\text{effectiveBleed}_i = \min\left(1.42, \max\left(\text{bleed}, \text{minTopoBleed}, \text{reqBleed}_x, \text{reqBleed}_y\right)\right)$$

Where `minTopoBleed` is `1.24` for `CORNER_VIGNETTE`, `1.16` for matched-aspect `FULL_WIDTH_TERRAIN`, and constrained to `1.04–1.09` (`motionDamp = 0.42`) across narrow/ultrawide regimes so excess orthogonal over-zoom never crops tall figures. Runtime translation uses asymmetric remaining margin ($\pm \text{budget}_{x/y}$ around `baseOffset`) saturated continuously with $\tanh$:

$$\text{clampedOffset}_x = \text{budget}_{\pm x} \cdot \tanh\left(\frac{\text{rawOffset}_x}{\text{budget}_{\pm x}}\right)$$

---

## 12. Bidirectional Responsive Framing, WebGL Swapchain Invariants & Zero-G Levitation (v4.5)

`Scene.jsx` (and `liteTemplate.html`) measures container bounds via `ResizeObserver` and classifies viewport orientation against non-tiled `sceneAspect` (`0.40..2.80`), with separate `desktopMode` and `mobileMode` framing policies and strict `isContain === isCinemaFramed` consistency:
- **Matched Regime (`MATCHED`):** Artwork and viewport share orientation (`0.38..0.88` portrait phones viewing `9:16` / `4:5` portrait art, or `0.82x..1.15x` aspect match). Renders edge-to-edge without artificial letterboxing (`gl.setClearColor(bgColor, 1)` + `preserveDrawingBuffer: false` eliminates stale swapchain pixels).
- **Wide Art on Narrow Viewport (`WIDE_IN_PORTRAIT` — Phones, Portrait Tablets):** Controlled by `mobileMode`: in `Smart Crop` (`smart-crop`), pans layers horizontally toward `mobileFocusX` (`±(planeW - V_W) * 0.44`); in `Cinema Fit` (`contain-blur`), frames the full diorama in a rounded card over an ambient blurred backdrop while **keeping `edgeProtected` bleed & `tanh` clamping active** (`1.12–1.34×`) so `High` depth tilt never exposes card borders.
- **Portrait / Square Art (`sceneAspect < 1.15`) on Wide Desktop (`PORTRAIT_IN_WIDE`):** Controlled independently by `desktopMode`:
  - `Cinema Fit` (`contain-blur`, default for `< 0.88`): Fits the full vertical composition height-wise inside a rounded card flanked by an atmospheric blurred backdrop.
  - `Smart Pan` (`smart-crop`): Scales planes across viewport width and enables clamped vertical wheel/drag pan whenever `baseH > V_H * 1.15` (disabled in `fillContainer` hero embeds and Studio Pin Mode; renders transient `"Scroll / Drag Vertically to Explore ↕"` cue).
  - `Wide Stage` (`wide-stage`): Applies per-layer `wide` placement (or natural off-center cutout spread) and edge feathering (`containFade >= 1.5`) across 16:9 desktops cleanly.
- **Tight-Cropped Mixed-Resolution Sprites:** Interior `FLOATING_CUTOUT` assets exported tightly smaller than the backdrop canvas (`<= 75%` of reference dimensions) automatically scale proportionally (`imgW / refW`) instead of stretching across the entire viewport width.
- **Rigid Zero-G Levitation Kinematics:** Rigid props (`wiggle = 0`) use transform-only oscillation rather than vertex bending:
  $$\Delta y = \text{floatAmp}\cdot\sin(t\cdot\text{floatSpeed} + \text{floatPhase}),\quad \Delta\theta_z = \text{rotSwayDeg}\cdot\sin(t\cdot 0.75 + \text{floatPhase}) + t\cdot\text{spinSpeed}$$
- **Corner-Anchor Vignettes:** Tucks pinned corners cleanly past frustum bounds (`left` shifts $+(\text{planeW}-V_W)\cdot\text{bias}$, `right` shifts $-(\text{planeW}-V_W)\cdot\text{bias}$):

$$\text{baseOffset}_y = \begin{cases} +(\text{planeH} - V_H) \cdot 0.18 & \text{if } \text{top} \\ -(\text{planeH} - V_H) \cdot 0.14 & \text{if } \text{bottom} \\ 0 & \text{otherwise} \end{cases}$$
