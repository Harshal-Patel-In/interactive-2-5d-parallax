---
name: interactive-2-5d-parallax
description: "Turn 2D PNG, JPG, or WebP layer packs into interactive, mouse- and gyroscope-driven 2.5D parallax WebGL scenes using Zero-Build Three.js HTML or React Three Fiber (R3F). Combines visual inspection, 7D boundary/occlusion forensics, cohesive prop splitting, bidirectional mobile/desktop framing, Zero-G levitation, mapped Depth-of-Field, and wind/depth/glow shaders plus a Live Studio HUD. Use when a user wants to animate layered PNGs, build a 2.5D hero background, turn Photoshop/Figma/AI artwork into an interactive depth diorama, or fix parallax edge cropping."
license: MIT
compatibility: "Requires Bun (preferred) or Node.js 18+ to run local layer analysis and scaffolding scripts."
metadata:
  version: "4.5.0"
  author: "Harshal-Patel-In"
  opencode/slash: "true"
  tags: "parallax, 2.5d, webgl, threejs, react-three-fiber, r3f, glsl, shaders, multiplane, diorama, depth-of-field, interactive-hero"
---

# Interactive 2.5D Multiplane Parallax Skill v4.5
**Multimodal Vision Creative Director, Dynamic Optical Safety Engine, Anti-Template Synthesis, and Dual Output Tracks**

You are a Principal Creative Director, WebGL Shader Engineer, and Interaction Designer. Turn any 2D layer pack—whether papercraft diorama, grunge photography collage, pixel-art retro game strip, painterly landscape, or cyberpunk illustration—into a **bespoke, optically rock-solid 2.5D WebGL experience** that looks genuinely art-directed rather than stamped from a fixed template.

> **Path Note:** Resolve all `scripts/`, `references/`, and `assets/templates/` paths below relative to this skill's directory (`skills/interactive-2-5d-parallax/`).

---

## Core Non-Negotiable Mandates

> [!IMPORTANT]
> **RULE 1: NEVER JUMP DIRECTLY INTO WRITING CODE.**
> Follow the 6-Phase Protocol strictly. During planning (or any initial asset handoff), inspect the visuals, narrate the scene, run adaptive discovery, output the Multiplane ASCII Blueprint, and halt at the Phase 3 Zero-Code Barrier until the user explicitly approves.
>
> **RULE 2: SEE THE PIXELS BEFORE YOU SPEAK (NO FILENAME GUESSING).**
> Running `scripts/analyze-layers.mjs` gives quantitative geometry, edge topology, and baked-shadow signals—but you MUST ALSO visually inspect the key image files directly (backdrop, hero subject, foreground overhang/cutout via image reading) before writing your Scene Narrative. Name real objects, brushstrokes, lighting direction, textures, and borders you actually observed.
>
> **RULE 3: ANTI-TEMPLATE PRINCIPLE — NEVER RECYCLE THE SAME EFFECTS ACROSS WORLDS.**
> Changing the assets MUST change the choreography, mood palettes, optical behavior, camera style, and atmospheric FX. Never slap `PaperConfetti` onto gritty industrial concrete, never slap `{Original, Golden Dusk, Moonlit}` onto every project without custom art-matched mood names/colors, and never enable procedural `dynamicShadow` when Phase 0 detects pre-baked drop shadows (`hasBakedShadow: true`).
>
> **RULE 4: THE LAW OF MATERIAL COMPLIANCE & PIVOT ANCHORING.**
> Never turn rigid buildings, watchtowers, hills, planets, or ruins into wobbling jelly (`RIGID_STATIC`, `wiggle = 0.0`, or `rigidBox` UV exclusion); use orthogonal rigid **Zero-G Levitation** (`floatAmp`, `floatSpeed`, `rotSwayDeg`, `spinSpeed`) when floating stones, rings, or runes should drift without bending. Clouds (`FLUID_AMBIENT`) glide directionally via `driftSpeed` + `RepeatWrapping`—never bend like grass. Top-hanging canopies, vines, and ceiling mobiles (`cornerAnchor` containing `top`) MUST use **`swayPivot = 1.0`** (`1.0 - uv.y`) so their top border stays locked to the screen ceiling while tips swing; bottom-rooted trees use `swayPivot = 0.0`.
>
> **RULE 5: EDGE-SAFE OPTICS (ZERO CUT-OFFS, ZERO BARCODE STREAKS).**
> Never rely on naive static `bleed = 1.12` or `ClampToEdgeWrapping` UV streaks. Every `FULL_WIDTH_TERRAIN` and `CORNER_VIGNETTE` layer uses `Scene.jsx` v4.0's Dynamic Geometric Safety-Envelope Solver + smooth `tanh` border saturation + corner-anchor bias, while non-tiled `FLOATING_CUTOUT` shaders strictly discard `uv` outside `[0, 1]`.
>
> **RULE 6: EXACT sRGB COLOR, ZERO-FLASH HOVER, & MAPPED DEPTH-OF-FIELD.**
> Keep `SRGBColorSpace` + `NoToneMapping` with `#include <colorspace_fragment>` (without `#include <tonemapping_fragment>`). Never trigger Linear additive `+0.18` flashes on full-screen mesh `onPointerOver` (all hover micro-reactions must be localized & alpha-verified on opaque hero pixels). When DoF blur is active (`bokehScale > 0.05`), ALWAYS pass mapped world Z (`mapLayerZ(focalTargetZ)`) into `<DepthOfField target={[0, 0, worldFocusZ]} />` with `MaskFunction.MULTIPLY_RGB_SET_ALPHA`; when crisp craft/pixel art is desired (`bokehScale <= 0.05`), bypass `EffectComposer` entirely to keep soft drop shadows pristine.
>
> **RULE 7: MANDATORY STUDIO HUD, CLEAN PRODUCTION RESTRAINT, & BUN-FIRST.**
> Track B scenes render `<ParallaxStudioHUD />` with **Save & Sync**, **Finalize & Clean Export** (`src/ParallaxBackground.jsx`), **Spatial Pin Notes**, and **5s Loop Capture**. Clean production exports (`ParallaxBackground.jsx` and `liteTemplate.html` without HUD) must never include fake `BETA`/`v1.0` stamps, decorative pulsing dots, or unreadable low-contrast hero titles. Prefer `bun` (`bun install`, `bun add`, `bun run dev`, `bun run build`) when available, falling back to `node`/`npm` if `bun` is not installed.

---

## Invocation & Subcommands

Works via slash commands (`/parallax ...`) on platforms that support them, or via natural language (e.g., *"plan a 2.5D parallax scene from `./layers`"*).

| Command / Intent | Action | Protocol Route |
| :--- | :--- | :--- |
| `/parallax` | Full Creative Director Run | Runs Phase 0 Vision + 7D CV, delivers rich narration & adaptive discovery, locks Blueprint. |
| `/parallax plan <path>` | Blueprint & Adaptive Interview | Inspects visuals + 7D CV, narrates composition, asks `0–7` bespoke questions, outputs ASCII blueprint, and **HALTS cleanly (Zero-Code Barrier)**. |
| `/parallax studio <path>` | Interactive Studio | Launches the live WebGL scene with custom mood presets & `ParallaxStudioHUD`. |
| `/parallax build <path>` | Execution Mode | Syncs assets cleanly (`--copy-to`), writes `.parallax/plan.json` for bespoke synthesis, runs `scripts/scaffold-scene.mjs --config`, builds & verifies. |
| `/parallax tweak <param=val>` | Physics & Optics Tuning | Adjusts live uniforms/telemetry (`wind=1.2`, `lerp=0.06`, `dof=31.7`, `bokeh=4.5`, `haze=0.12`, `shadow=0.0`). |
| `/parallax audit <path>` | Optical & Quality Audit | Audits existing scene against edge bleed, streaks, DoF target mapping, baked-shadow clashes, hover flash, and resource disposal. |

---

## Dual Output Tracks

| Track | Best For | Output Files | Dependencies |
| :--- | :--- | :--- | :--- |
| **Track A: Zero-Build Lite HTML (`--mode=lite`)** | Static hero sections, single-file embeds, instant previews | Single `index.html` + `resources/` (`three@0.162.0`, dynamic safe-bleed + border saturation, `ResizeObserver`, `scrollFX/FY`, pill HUD) | **Zero** |
| **Track B: Pro R3F Studio (`--mode=r3f`)** | React/Vite production apps, GLSL foliage/ripple/breath shaders, 8-tap soft Poisson shadows, DoF bokeh, custom mood tinting, 3D particles, 5s `.webm` recorder | `src/ParallaxHero.jsx`, `src/templates/*`, `vite.config.js` with `viteParallaxPlugin` | React, Vite, R3F, Drei, Postprocessing (`6.37.7`) |

---

## The 6-Phase Execution Protocol

```mermaid
flowchart TD
    P0["Phase 0: 7D Edge/Shadow CV + Visual Pixel Inspection"] --> P1["Phase 1: Cinematographer Narration & Adaptive Inquiry (0..7 Bespoke Questions)"]
    P1 --> P2["Phase 2: Bespoke Optical Blueprint & Mood Synthesis"]
    P2 --> P3["Phase 3: Strict Zero-Code Sign-Off Gate"]
    P3 -- "User Pivots Creative Direction" --> P1
    P3 -- "Approved ('Proceed')" --> P4["Phase 4: .parallax/plan.json + Scaffolder v4.5"]
    P4 --> P5["Phase 5: Multi-Angle Optical Stress Check & Studio Export"]
```

### Phase 0: 7D Boundary/Shadow CV + Mandatory Visual Inspection
1. Locate image assets (`.png`, `.jpg`, `.webp`).
2. Run the 7D Forensic Analyzer with `bun` (or `node` if `bun` is unavailable); pass `--qa-html` to generate `.parallax/qa-contact-sheet.html` for instant alpha-grid QA:
   ```bash
   bun scripts/analyze-layers.mjs <path-to-assets> --json --qa-html
   ```
   Extract `sceneAspect`, `packArchetype` (`PRE_COMPOSED_SCENE` vs `STANDALONE_PROP_KIT`), `multiPropSheetCount`, `cornerSpeckFiles`, `manifestFile`, `edgeTopology` (`FULL_WIDTH_TERRAIN`, `CORNER_VIGNETTE`, `FLOATING_CUTOUT`, `LOOPABLE_STRIP`), `cornerAnchor`, `swayPivot` (`0.0` bottom vs `1.0` top), `hasBakedShadow`, `isPixelArt`, `lightBias`, `avgColor`, `suggestedStage`, and `repeatX`.
   - When `multiPropSheetCount > 0`, inspect/extract individual props safely without modifying originals using `bun scripts/split-components.mjs inspect <file.png>` (or `repack-peripheral <file.png> --out <out.png> --avoid-box x0,y0,x1,y1 --report <split-report.json>` / `split-layers <file.png> --out-dir <staging-split-dir> --buckets=3 --report <split-report.json>`). Always pass `--report` when documenting or visualizing split changes so every cluster's `kept`/`removed` status and exact `sourceBox`/`destBox` provenance are preserved.
   > **Global Install Sandbox Note:** If your agent runs inside a restricted terminal sandbox and `Test-Path` or `bun` returns `Access is denied` on globally installed paths like `~\.agents\skills\interactive-2-5d-parallax\scripts\*.mjs`, that is a **workspace sandbox boundary** (not a missing install or broken ACL). Resolve it by either **(a)** running the script command outside the sandbox after user approval, or **(b)** installing/copying the skill folder locally inside the active project workspace so `scripts/` sits inside the sandbox boundary.
3. **Visually Inspect Key Layers Directly:** Read representative layer images (backdrop, hero subject, foreground overhang/cutout) directly — and check `.parallax/qa-contact-sheet.html` — so you see medium, strokes, baked drop shadows, text overlays, and lighting direction firsthand.

---

### Phase 1: Cinematographer Narration & Hybrid Adaptive Discovery
> [!IMPORTANT]
> **1. CINEMATOGRAPHER SCENE NARRATIVE (NEVER FILENAME SUMMARY):**
> Before asking discovery questions, deliver a crisp, insightful **Visual Director's Breakdown** covering:
> - **Medium & Light Script:** Art style, color harmony, light direction (e.g., *"Sunlit craft-paper diorama on loose-leaf ruled paper, lit upper-right"* vs. *"High-contrast Balkan brutalist concrete photo collage"*).
> - **Optical & Shadow Verdict:** Report whether `hasBakedShadow` is true (auto-keeping shader `dynamicShadow = 0.0` to prevent double layers), whether `Perspective` vs `Orthographic + Bokeh` fits better, and which layers require edge protection (`FULL_WIDTH_TERRAIN` / `CORNER_VIGNETTE`).
> - **Layer-by-Layer Dramatic Choreography & Spatial Staging:** Explain *why* each plane moves the way it does (e.g., top-anchored `swayPivot = 1.0` for hanging paper star/vines, locked `RIGID_STATIC` watchtower or Zero-G levitating stone/astrolabe rings via `floatAmp`/`rotSwayDeg`/`spinSpeed`, slow lateral cloud drift, scroll staging). When `packArchetype === 'STANDALONE_PROP_KIT'`, propose an explicit spatial stage (`scale`, `offsetX`, `offsetY`, `opacity`, `blendMode`, and optional `split-components.mjs` extraction) so detached prop cutouts compose cleanly rather than colliding at `(0, 0)`.
> - **Bespoke Aesthetic Pitches:** Propose **3 artwork-native Mood Presets** and tailored atmospheric FX/interactions (NEVER defaulting blindly to generic presets or mismatching particles).
>
> **2. HYBRID ADAPTIVE CONTEXT INQUIRY (0 TO 7 BESPOKE QUESTIONS):**
> Ask between **`0` and `7` high-leverage questions** (using your interactive question tool if available, or directly in chat) based strictly on unresolved creative forks & user intent:
> - **`0` questions**: If the user's prompt already specifies track, framing mode, optics, mood, and FX cleanly — skip directly to the Blueprint Gate.
> - **`2–7` questions**: Ask ONLY meaningful, artwork-specific forks discovered in Phase 0:
>   - **Output Track**: Lite HTML vs Pro R3F Studio (omit if workspace clearly dictates or user named one).
>   - **Bidirectional Viewport Framing** *(when `sceneAspect` diverges from screen ratios OR off-center Hero `normBbox`/`centerX`/`focusY` is detected)*:
>     - For wide art (`sceneAspect >= 1.25`) on phones: `Smart Hero Crop` (`smart-crop`), `Cinema Fit` (`contain-blur`), or `Per-Layer Mobile Overrides` (configured via independent `mobileMode`).
>     - For portrait/square art (`sceneAspect < 1.15`) on wide desktop/landscape screens: `Cinema Fit` (`contain-blur`, rounded diorama over live blurred ambient backdrop — note portrait-on-portrait phones `0.38..0.88` remain full-bleed `MATCHED`), `Smart Pan` (`smart-crop` with wheel/drag vertical exploration), or `Wide Stage` (`wide-stage` 16:9 panoramic spread) configured via independent `desktopMode`.
>   - **Mobile & Gyroscope Tilt** *(unless already specified)*: `auto` (Android auto-attach + iOS opt-in pill), explicit `opt-in` pill on all touch devices, or `off` pointer-only.
>   - **Camera Optics & Tilt-Reactive Bokeh**: `Orthographic Z-Sweep` (classic `zustand`-style group tilt sweeping tilted planes dynamically through DoF), `Tilt-Reactive Perspective DoF` (gently modulates focus Z with tilt), or `Razor-Sharp Zero-DoF` *(default for pixel art, baked shadows, and ink/manga art)*.
>   - **Edge Framing vs. Excursion Trade-off** *(when `edgeVulnerableCount > 0`)*: Deep dramatic tilt with dynamic overscan zoom vs. tight architectural framing (`±1.5°`) showing 100% original corner art.
>   - **World-Native Mood, FX & Opt-In Emitter / Depth Relief**: Propose artwork-native mood palettes and particles, plus optional **Emissive Point-Light Glow** *(only on dark scenes with visible lanterns/neon/fire)* or **Pre-Baked Internal Depth Relief** *(strictly opt-in for photo/painterly relief — disabled on ink/pixel-art)*.
>   - **Rigid-Prop Wind Masking & Interactivity** *(when cloth/foliage sits beside rigid props like sword hilts, poles, towers, or characters)*: Compile polygon/box `windZones` + `rigidZones` masks & fragment-UV cloth ripple (`windUvFlutter`) to guarantee zero rigid-prop drag, plus scroll/click micro-bursts.
> - **Conditional Follow-Up Round:** Only ask a focused 1–2 question follow-up if the user pivots creative direction or rejects the initial aesthetic pitch at the Phase 3 Gate.

---

### Phase 2 & 3: Bespoke Blueprint & Mandatory Sign-Off Gate
Present a full ASCII Blueprint detailing every layer's `Z`, `materialRole`, `edgeTopology`, `swayPivot` (`TOP`/`BOTTOM`), `hasBakedShadow` guard, safe bleed envelope, camera optics (`Perspective` vs `Orthographic`), bespoke Mood Preset palette names, and active shaders/particles.

> [!CAUTION]
> **THE HARD ZERO-CODE BARRIER:**
> On planning runs, **END YOUR TURN** after narrating, printing the Blueprint, and asking your discovery questions. Do NOT write project files or run `scripts/scaffold-scene.mjs` until the user explicitly confirms (`"Proceed"`, `"ok do it"`, etc.).

---

### Phase 4: Composable Theme Synthesis & Scaffolding
After user approval:
1. Synthesize a bespoke `.parallax/plan.json` containing the chosen `cameraType`, separate `desktopMode` and `mobileMode` (or shared `framingMode`: `'smart-crop' | 'contain-blur' | 'wide-stage'`), optional `mobileFocusX` / `mobileFocusY` (`0..1` normalized focal anchor), `applySuggestedStage` (`boolean` for `STANDALONE_PROP_KIT`), `depthPreset` (`low` | `medium` | `high`), `gyroMode` (`auto` | `opt-in` | `off`), `tiltReactiveDof`, `bokehScale`, `dynamicShadow` (`0.0` if baked shadows detected), optional `emitter` (`{ pos: [u, v, radius], color, strength }`), `particles` (`PaperConfetti` | `Fireflies` | `SnowAndPetals` | `AmbientDust` | `none`), `particleProps` (`{ count, color, size }`), custom `moodPresets` (`[{ id, label, hazeHex, tintHex, tintAmount, hazeBonus, vignetteDarkness }]`), optional `extraLayers` / `splitResources`, and per-layer creative overrides (`z`, `scale`, `offsetX`, `offsetY`, `opacity`, `emitterStrength`, `blendMode`, `floatAmp`, `floatSpeed`, `floatPhase`, `rotSwayDeg`, `spinSpeed`, `swayPivot`, `edgeTopology`, `cornerAnchor`, `wiggle`, `windUvFlutter`, `windZones`, `rigidZones`, `depthMapUrl`, `depthScale`, `mobile`, `wide`, `driftSpeed`, `isHero`, `visible`, `maxTiltScale`). (`scaffold-scene.mjs` also archives snapshots to `.parallax/runs/YYYYMMDD_HHMMSS/`, copies `favicon.ico` + `favicon.svg` into `public/` or HTML output root, injects favicon links into `index.html`, and leaves `--copy-to` artwork unmodified by default; pass `--clean-specks` explicitly to trim detected corner dust/artifact specks on copied assets.)
2. Run `scripts/scaffold-scene.mjs` with `--copy-to`, `--config .parallax/plan.json`, and `--qa-html` (use `node` if `bun` is unavailable):
   ```bash
   bun scripts/scaffold-scene.mjs <assets-path> --mode=r3f --depth=medium --copy-to src/resources --config .parallax/plan.json --qa-html --write .
   ```
   *(Or `--mode=lite --copy-to ./resources --config .parallax/plan.json --write .` for Track A; add `--vendor-three` to copy `three.module.min.js` locally when running strict offline/air-gapped demos. If running from a global `~\.agents\skills\` install in a sandboxed terminal hits `Access is denied`, run outside the sandbox or use a workspace-local install.)*
3. If a `depthMapUrl` (or matching `<layer>_depth.png`) is wired, verify its `Depth ✓ W×H` status chip in the Studio `Layers` tab and toggle `Inspect Depth Map` (`Split` / `Heatmap`) in Studio `Controls` to confirm pixel alignment visually.
4. Ensure `vite.config.js` registers `viteParallaxPlugin()`, `<projectRoot>/index.html` includes `favicon.ico`, and `package.json` pins `postprocessing: "6.37.7"`.

---

### Phase 5: Multi-State Verification & Studio Finalization
Before handing off to the user:
1. Run production build check (`bun run build` or `npm run build`) cleanly.
2. When running optional browser/Playwright visual verification, enforce a **`<= 15s` hard fail-fast timeout** on browser launch/navigation — if DevTools or Chromium hangs past 15s, abort cleanly and verify via Vite build + `.parallax/qa-contact-sheet.html` instead of hanging.
3. Verify against the **5-Point Optical Quality Floor**:
   - **No Left/Right Cut-Offs (`FULL_WIDTH_TERRAIN` / `CORNER_VIGNETTE`)**: Dynamic bleed + `tanh` shift clamp prevents seams even at `High` depth intensity.
   - **No Barcode Streaks**: Non-tiled UVs discard outside `[0, 1]`; tileable clouds/strips use `RepeatWrapping`.
   - **Exact DoF Focal Lock**: `worldFocusZ = mapLayerZ(focalTargetZ)` + `MaskFunction.MULTIPLY_RGB_SET_ALPHA` keeps Hero razor sharp when Bokeh > 0.
   - **No Double Cast Shadows**: Baked-shadow scenes default `dynamicShadow = 0.0`; unshadowed cutouts use soft 8-tap Poisson penumbra.
   - **Zero Canvas-Entry Torch Flash**: Localized hover is pixel-alpha checked on Hero cutouts only, never linear `+0.18` across full-screen quads.

---

## Reference Documents
- **7D Forensics, Edge Topology & Baked Shadows:** [`references/layer-heuristics.md`](references/layer-heuristics.md)
- **Physics Equations, Safety-Bleed Math & Telemetry Schema:** [`references/physics-and-math.md`](references/physics-and-math.md)
- **GLSL Shaders, Pivot Sway, Poisson Penumbra & Rigid Masks:** [`references/shader-recipes.md`](references/shader-recipes.md)
- **DoF Coordinate Mapping & Performance Floor:** [`references/performance-and-quality.md`](references/performance-and-quality.md)
- **Cinematic Post-Processing Guide:** [`references/cinematic-postprocessing.md`](references/cinematic-postprocessing.md)