# Layer Classification & Forensic Heuristics Guide v4.0
**7D Boundary/Shadow CV Engine, Zero-Name Depth Stratification & Material Compliance Architecture**

This guide establishes the mathematical models, computer vision heuristics, and material classification rules used to analyze arbitrary 2D image assets (PNG, WebP, JPEG) without relying on sequential file names, transforming them into an award-winning 2.5D multiplane WebGL scene.

---

## 1. The Multiplane Layer Taxonomy

In a standard multiplane orthographic setup, the camera is positioned at $Z = 200$, gazing along the negative Z-axis toward world origin ($Z = 0$). Elements are stacked from back ($Z = 0$) to front ($Z = 50$).

```
Viewer / Camera [Z = 200]
      |
      v
-------------------------------------------------------------------------------
[Z = 48..50] FOREGROUND FRAME (Leaves, pine branches, silhouettes, pillars) -> Soft Bokeh
[Z = 36..44] NEAR MIDGROUND (Pines, vegetation slopes, secondary elements)  -> Gentle Sway
[Z = 25..35] HERO FOCUS SUBJECT (Watchtower, character, vehicle, landmark) -> RAZOR SHARP (CoC = 0.0)
[Z = 12..24] MID-DISTANT RIDGES (Mountain ridges, canyon walls, hills)      -> Subtle Softening
[Z = 4..11]  FAR BACKGROUND (Hazy mountain ranges, atmospheric mist)        -> Medium Bokeh
[Z = 0]      CELESTIAL & SKY BACKDROP (Sun disc, gradient sky, stars)       -> Deep Bokeh
-------------------------------------------------------------------------------
World Origin / Deepest Plane [Z = 0]
```

---

## 2. Zero-Name & Pixel-First Forensic Scoring Algorithm (7D Computer Vision Stacker)

Production assets often arrive with arbitrary identifiers (`bg.png`, `IMG_94.png`, `mountains.png`), including sub-8-bit indexed pixel-art PNGs (1/2/4/8-bit palette, grayscale scanlines, and Adam7 interlaced PNGs reconstructed with None/Sub/Up/Average/Paeth unfiltering) as well as `.jpg` and `.webp` dimension headers. The forensic engine combines pixel geometry metrics with light semantic tie-breakers (filename keywords and numeric prefixes) across 7 analytical signals:

$$\Phi_{\text{base}} = 0.35 \cdot (1.0 - \alpha_{cov}) + 0.65 \cdot \bar{Y}_{com}$$

| Forensic Metric | Actual Computation (`analyze-layers.mjs`) | Physical Meaning in Multiplane Layout |
| :--- | :--- | :--- |
| **Alpha Coverage ($\alpha_{cov}$)** | $\frac{\sum [A(x,y) > 25]}{W \times H}$ | $\alpha_{cov} > 0.85 \implies$ Deep Sky / Horizon Plate ($Z = 0$).<br>$\alpha_{cov} < 0.08$ & top centroid $\implies$ Celestial Sun / Stars. |
| **Vertical Center of Mass ($\bar{Y}_{com}$)** | $\frac{\sum y \cdot [A(x,y) > 25]}{\text{Total Opaque} \times H}$ | $\bar{Y} < 0.35 \implies$ Sky / Atmosphere (Top of canvas).<br>$\bar{Y} > 0.70 \implies$ Foreground Ground / Overhanging Canopy. |
| **4-Border Edge Ratios & Center Fill** | Opaque pixel ratios in 4px outer margins vs. central `25%–75%` region | Top margin density with hollow center detects `CORNER_VIGNETTE` overhangs (`swayPivot = 1.0`); left+right margin contact detects `FULL_WIDTH_TERRAIN`. |
| **Pre-Baked Drop-Shadow Halo** | Semi-transparent dark pixels ($8 \le A \le 175, \text{lum} < 110$) relative to opaque pixels | Automatically sets `hasBakedShadow = true` and `dynamicShadow = 0.0` so procedural GLSL shadows never double up on existing paper drop shadows. |
| **RGB Luminance & Light-Direction Bias** | Average RGB swatch (`avgLum`) & quadrant luminance balance | Determines bright/moody backdrop polarity and directional light bias (`top-right`, `bottom-left`, `balanced`) for mood synthesis. |
| **Aspect Ratio & Pixel-Grid Detection** | Native `width × height` ratio vs. max pack aspect & $\le 800\times 600$ check | Sets horizontal tiling (`repeatX`) for narrow strips and selects `NearestFilter` for pixel art. |
| **Semantic & Numeric Tie-Breakers** | Weak filename pattern cues (`bg`, `tower`, `tree`, `cloud`, `vignette`) + `NN_` prefix | Breaks ties on architectural vs. foliage roles (`rigidBox` mask protection) and JPEG/WebP header-only files. |

---

## 3. The Law of Material Compliance (Curing the "Jelly Tower")

Applying uniform vertex wave deformation across a plane containing rigid architectural geometry causes structures to wobble like rubber. Every layer is classified into one of three material compliance tiers:

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                       MATERIAL COMPLIANCE TAXONOMY                          │
├────────────────────────┬──────────────────────────┬─────────────────────────┤
│ Tier 1: RIGID_STATIC   │ Tier 2: ORGANIC_COMPLIANT│ Tier 3: FLUID_AMBIENT   │
├────────────────────────┼──────────────────────────┼─────────────────────────┤
│ • Watchtowers & Cabins │ • Pine & Deciduous Trees │ • Water Surfaces        │
│ • Rocks, Boulders, Soil│ • Grasses & Reeds        │ • Low-Lying Valley Fog  │
│ • Telegraph Poles/Wire │ • Vines & Hanging Moss   │ • Campfire Smoke Plumes │
│ Physics: Wiggle = 0.0  │ Physics: Dynamic Pendulum│ Physics: Continuous UV  │
│ Zero Mesh Displacement │ Height-Weighted Vertex   │ Domain Noise Warping    │
└────────────────────────┴──────────────────────────┴─────────────────────────┘
```

### Spatial Rigid Exclusion Masking:
When an asset contains both trees and a rigid watchtower, the shader accepts a normalized UV bounding box `rigidBox = [minX, minY, maxX, maxY]` and smoothly clamps compliance to $0.0$ inside the structure:

```glsl
vec2 d = max(abs(uv - (rigidBox.xy + rigidBox.zw) * 0.5) - (rigidBox.zw - rigidBox.xy) * 0.5, 0.0);
float distToRigid = length(d);
float compliance = smoothstep(0.0, 0.06, distToRigid);

// Displacement is multiplied by compliance: 0 inside tower, 1 in trees
pos.x += sway * wiggleAmp * heightWeight * compliance;
```

---

## 4. Logarithmic $Z$-Distribution & Differential Tilt

Linear spacing creates flat, artificial diorama stepping. Perceptual depth follows a logarithmic progression:

$$Z_i = Z_{focal} + \operatorname{sign}(i - i_{focal}) \cdot \left| \frac{i - i_{focal}}{N - 1} \right|^\beta \cdot \Delta Z_{max}$$

Where $\beta = 1.35$ compresses distant layers toward the horizon and expands foreground separation.

### Differential Tilt Physics:
- **Foreground Silhouette ($Z = 50$)**: Rotates up to $\pm 4.5^\circ$ with the cursor, inducing authentic perspective keystone divergence.
- **Hero Plane ($Z = 30$)**: Rotates $\pm 1.8^\circ$ around the focal anchor.
- **Backdrop Plate ($Z = 0$)**: Rotates only $\pm 0.2^\circ$, locking the horizon to infinity.

---

## 5. Multi-Aspect Tiling & Seamless Horizontal Wrapping

In production game packs and 2D artwork, background plates and far mountain layers are often illustrated at narrow dimensions (e.g. $272 \times 160$) designed to loop horizontally, while foreground layers are wide panoramic cutouts (e.g. $544 \times 160$ or $3000 \times 455$).

If narrow layers are rendered as unrepeated quads, they float awkwardly as disconnected cards in the center of the screen, with edges cutting off abruptly.

### Autonomous Aspect Normalization Formula:
$$\text{maxAspect} = \max_{i} (\text{aspect}_i)$$
$$\text{repeatX}_i = \begin{cases} \operatorname{round}\left(\frac{\text{maxAspect}}{\text{aspect}_i}\right) & \text{if } \text{aspect}_i < 0.65 \cdot \text{maxAspect} \\ 1 & \text{otherwise} \end{cases}$$

When $\text{repeatX}_i > 1$:
```javascript
texture.wrapS = THREE.RepeatWrapping;
texture.repeat.set(repeatX, 1);
```
This guarantees that far mountains and skies repeat seamlessly across the entire horizon width.

---

## 6. Retro Pixel Art Fidelity & Filtering Heuristics

When textures have low native pixel dimensions ($< 800\text{px}$ width and $< 600\text{px}$ height), bilinear texture filtering and Gaussian Depth-of-Field blur will smudge the crisp retro pixel grid.

### Automatic Detection & Rules:
1. **Texture Sampling:** Apply `THREE.NearestFilter` to both `minFilter` and `magFilter`:
   ```javascript
   texture.magFilter = THREE.NearestFilter;
   texture.minFilter = THREE.NearestFilter;
   ```
2. **DoF Bokeh Clamping:** Default `bokehScale` must be set to `0.0` (disabled) or clamped to subtle micro-blur ($\le 2.0$) so pixel art retains its crisp, retro silhouette integrity.

---

## 7. 4-Border Edge Topology, Corner Anchoring & Baked-Shadow Detection (v4.0)

1. **Boundary Topology Matrix:**
   - `FULL_WIDTH_TERRAIN`: Opaque pixels reach both left and right edges. Requires dynamic safety-envelope bleed + `tanh` translation clamping so borders never slice onto screen under steep tilt.
   - `CORNER_VIGNETTE`: Overhanging branches/canopies/frames touching top or side borders with a hollow center. Requires extra overscan + corner offset bias + `swayPivot = 1.0` (top-anchored) so wind sways the hanging tips instead of detaching the screen edge.
   - `FLOATING_CUTOUT`: Transparent margins around a central subject. Fragment shader strictly discards UVs outside `[0, 1]` to prevent `ClampToEdgeWrapping` barcode streaks.
   - `LOOPABLE_STRIP`: Narrow aspect ratios (`repeatX > 1`) or drifting clouds using `RepeatWrapping`.
2. **Pre-Baked Drop Shadow Guard:** When semi-transparent dark perimeter halos (`8 <= a <= 175`, `lum < 110`) appear across artwork cutouts, `hasBakedShadow` automatically defaults `dynamicShadow = 0.0` so procedural shadows never double up on existing paper drop shadows.
3. **Palette & Light-Direction Extraction:** Extracts per-layer `avgColor`, `avgLum`, `isBright`, and quadrant `lightBias` (`top-right`, `bottom-left`, `balanced`) so the Creative Director can synthesize custom, art-matched mood palettes instead of recycling generic presets.

---

## 8. Pack Archetype, Cohesive Splitting & Corner Speck Forensics (v4.5)

1. **Hollow-Safe Pack Archetype Detection (`PRE_COMPOSED_SCENE` vs `STANDALONE_PROP_KIT`):**
   - Samples `64x64` binary alpha masks strictly across interior `FLOATING_CUTOUT` layers (excluding horizon-spanning `FULL_WIDTH_TERRAIN` / `LOOPABLE_STRIP` layers that naturally overlap sky) and computes pairwise bounding-box IoU (`pairwiseMaxIoU`).
   - When multiple `FLOATING_CUTOUT` props overlap heavily (`rawOcclusionRatio >= 0.50` or high pairwise IoU across center props), flags `packArchetype = 'STANDALONE_PROP_KIT'` and emits `suggestedStage` offsets (`scale`, `offsetX`, `offsetY`) so detached relics spread purposefully rather than stacking at `(0, 0)`.
2. **Normalized Prefix, `_fg_` Guard & Unpredictable Asset Safety:**
   - Normalizes numbered filenames via `n / maxNumPrefix` so 12+ layer kits never saturate at `0.99`.
   - Reserves `CORNER_VIGNETTE` (`1.24×` zoom) strictly for overhanging canopies/vines (`touchesTop` or explicit vignette without rigid structure tokens); bottom-anchored rigid debris/railings receive `FULL_WIDTH_TERRAIN` with `cornerAnchor: 'bottom'` (`wiggle = 0`).
   - Auto `LOOPABLE_STRIP` tiling only activates for terrain/cloud strips (`FULL_WIDTH_TERRAIN` / `isCloud`), preventing tight-cropped `FLOATING_CUTOUT` character PNGs from tiling across landscape backgrounds; empty PNGs auto-mute and opaque foreground layers / high raw VRAM (`> 128 MB`) trigger clear report advisories.
   - Identifies sprite/kit sheets with `componentCount >= 3`; `scripts/split-components.mjs` extracts cohesive props via core/halo multi-source BFS + small-satellite merge (`<3.5%`) while `scaffold-scene.mjs --copy-to` auto-scrubs isolated corner specks.
