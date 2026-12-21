<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/banners/github-preview-banner-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="assets/banners/github-preview-banner-light.png" />
    <img src="assets/banners/github-preview-banner-dark.png" alt="Interactive 2.5D Multiplane Parallax" width="100%" />
  </picture>
</p>

# Interactive 2.5D Multiplane Parallax v4.5
**Universal Open-Source WebGL Parallax Engine with 7D Boundary/Occlusion CV, Cohesive Prop Splitting, Dynamic Safety-Envelope Bleed, Dual Tracks (Lite HTML & Pro R3F), Live Studio HUD, and Built-In MCP Server**

[![Live Demo](https://img.shields.io/badge/Live%20Demo-Showcase%20Site-d9462f.svg)](https://interactive-2-5d-parallax-site.harshalpatel0210.workers.dev/)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![npm](https://img.shields.io/npm/v/interactive-2-5d-parallax?color=cb3837&label=npm)](https://www.npmjs.com/package/interactive-2-5d-parallax)
[![skills.sh](https://img.shields.io/badge/skills.sh-interactive--2--5d--parallax-black.svg)](https://skills.sh/Harshal-Patel-In/interactive-2-5d-parallax)
[![Context7](https://img.shields.io/badge/Context7-Indexed-10b981.svg)](https://context7.com/harshal-patel-in/interactive-2-5d-parallax)
[![Ask DeepWiki](https://deepwiki.com/badge.svg)](https://deepwiki.com/Harshal-Patel-In/interactive-2-5d-parallax)
[![Architecture diagram](https://gitdiagram.com/diagram-badge.svg)](https://gitdiagram.com/harshal-patel-in/interactive-2-5d-parallax?utm_source=readme&utm_medium=badge)
[![Three.js](https://img.shields.io/badge/Three.js-r154%2B-black.svg)](https://threejs.org/)
[![React Three Fiber](https://img.shields.io/badge/R3F-v8-white.svg)](https://docs.pmnd.rs/react-three-fiber/)
[![Agent Skill v4.5.1](https://img.shields.io/badge/Agent%20Skill-v4.5.1-green.svg)](skills/interactive-2-5d-parallax/SKILL.md)
[![MCP Ready](https://img.shields.io/badge/MCP-Stdio%20%2B%20HTTP-amber.svg)](skills/interactive-2-5d-parallax/scripts/mcp-server.mjs)

A universal, **zero-API-key, zero-Python** creative development framework, Agent Skill (`agentskills.io`), and Model Context Protocol (MCP) server to transform flat 2D image layers (PNG, JPG, WebP) from Photoshop, Figma, or AI generators into a responsive, interactive 2.5D multiplane WebGL background with physical mouse & gyroscope tracking, atmospheric depth, Zero-G levitation, and custom GLSL shaders.

**Live Showcase & Interactive Diorama Lab:** [interactive-2-5d-parallax-site.harshalpatel0210.workers.dev](https://interactive-2-5d-parallax-site.harshalpatel0210.workers.dev/)

Inspired by the iconic [Zustand demo](https://github.com/pmndrs/zustand/tree/main/examples/demo), generalized into a dual-track system (**Zero-Build Lite HTML** or **Pro React Three Fiber Studio**) that works across coding agents (`Claude Code`, `Codex CLI`, `Gemini CLI`, `Antigravity`, `Cursor`) and MCP clients (`ChatGPT Apps SDK`, `Claude Web/Desktop`).

---

## <img src="assets/icons/wrench.svg" width="20" height="20" align="absmiddle" alt="" /> Multi-Platform Installation & Discovery

| Platform | How to Install / Connect |
| :--- | :--- |
| **[`skills.sh`](https://skills.sh/Harshal-Patel-In/interactive-2-5d-parallax) (Vercel Agent Skills CLI)** | `npx skills add Harshal-Patel-In/interactive-2-5d-parallax --skill interactive-2-5d-parallax` |
| **[npm](https://www.npmjs.com/package/interactive-2-5d-parallax) (Package + `parallax-mcp` CLI)** | `npm install interactive-2-5d-parallax` or run MCP directly via `npx -y -p interactive-2-5d-parallax parallax-mcp` |
| **Claude Code CLI (Plugin + MCP)** | `/plugin marketplace add Harshal-Patel-In/interactive-2-5d-parallax` then `/plugin install interactive-2-5d-parallax@interactive-2-5d-parallax-marketplace` (or `claude --plugin-dir ./`) |
| **Claude.ai Web UI (`.zip`)** | Enable **Settings > Capabilities > Code execution**, run `npm run release:zip` (or download from GitHub Releases), then **Customize / Plugins > Upload** `interactive-2-5d-parallax-v4.5.1.zip` |
| **OpenAI Codex CLI** | Install via `npx skills add Harshal-Patel-In/interactive-2-5d-parallax --skill interactive-2-5d-parallax` (populates `.agents/skills/interactive-2-5d-parallax/SKILL.md`, invoke `$interactive-2-5d-parallax`) |
| **ChatGPT Apps SDK / Remote MCP** | Start Streamable HTTP server via `PARALLAX_MCP_TOKEN=<secret> npm run mcp:http` (`POST http://127.0.0.1:8787/mcp` with `Authorization: Bearer <secret>`), set `PARALLAX_ALLOWED_ORIGINS` if exposing via ngrok/Cloudflare Tunnel |
| **Google Antigravity (`agy`) & Gemini CLI** | `agy plugin install https://github.com/Harshal-Patel-In/interactive-2-5d-parallax` or `gemini skills install https://github.com/Harshal-Patel-In/interactive-2-5d-parallax --path skills/interactive-2-5d-parallax` |
| **Cursor IDE** | Uses `.cursor-plugin/plugin.json` + `.mcp.json` |
| **[Context7](https://context7.com/harshal-patel-in/interactive-2-5d-parallax) CLI** | `npx ctx7 skills install /Harshal-Patel-In/interactive-2-5d-parallax interactive-2-5d-parallax` |
| **Zero-Build Standalone HTML** | `node skills/interactive-2-5d-parallax/scripts/scaffold-scene.mjs <assets> --mode=lite --copy-to ./resources --write .` *(add `--vendor-three` for offline Three.js)* |

> Explore indexed architecture docs and Q&A on **[DeepWiki](https://deepwiki.com/Harshal-Patel-In/interactive-2-5d-parallax)** and interactive system diagrams on **[GitDiagram](https://gitdiagram.com/harshal-patel-in/interactive-2-5d-parallax)**.

### Runtime Support Expectations

| Environment | Interactive File/CV Scripts (`analyze-layers.mjs`, `split-components.mjs`, `scaffold-scene.mjs`) | Notes |
| :--- | :--- | :--- |
| **Coding Agents (`Claude Code`, `Codex CLI`, `Gemini CLI`, `Antigravity`, `Cursor`)** | **Full Local Execution** | Reads PNG/JPG/WebP directly, builds Zero-Build HTML or Vite R3F Studio locally. |
| **MCP Clients (`ChatGPT Apps` HTTP / `Claude Desktop` Stdio)** | **Via Included Zero-Key MCP Server** | Exposes `analyze_layers`, `scaffold_parallax_scene`, and `split_prop_sheet` over JSON-RPC (`/mcp` HTTP or `stdio`). |
| **Prompt-Only Web Chats (No Code Execution / No MCP)** | **Prompt & Blueprint Planning Only** | Cannot read local folders or start localhost preview servers without MCP/code execution. |

---

## <img src="assets/icons/camera.svg" width="20" height="20" align="absmiddle" alt="" /> The Concept: Digital Multiplane Camera

Instead of building heavy 3D sculpts, this framework uses the **Multiplane Camera** technique pioneered in classic animation, placing 2D textured image planes along the 3D Z-axis:

```
Camera [Z = 200, Orthographic, Zoom = 5.0]
      |
      v
-------------------------------------------------------------------------------
[Z = 50]  FOREGROUND FRAME (Overhanging pines/rocks)  -> Dynamic Wind Sway + Differential Tilt (±4.5°) + Bokeh
[Z = 34]  MIDGROUND PINES (Organic vegetation slopes) -> Gentle Breeze Sway (±2.6°)
[Z = 20]  HERO FOCUS SUBJECT (Watchtower / Subject)   -> 100% RAZOR SHARP (Camera Target, CoC = 0.0, Wiggle = 0.0)
[Z = 8]   FAR MOUNTAINS (Hazy canyon ridges)          -> Subtle Softening (±0.5°)
[Z = 0]   BASE BACKDROP (Sky, sun disc, stars)        -> Deep Bokeh Blur (Locked Horizon at ±0.2°)
-------------------------------------------------------------------------------
World Origin [Z = 0]
```

---

## <img src="assets/icons/sparkles.svg" width="20" height="20" align="absmiddle" alt="" /> Features in v4.5

- <img src="assets/icons/scan-eye.svg" width="16" height="16" align="absmiddle" alt="" /> **7D Pixel + Header CV Engine (`analyze-layers.mjs`):**
  - Full pure-JS PNG scanline unfiltering across RGBA, Grayscale+Alpha, RGB, 1/2/4/8-bit indexed Palette, and Adam7 interlaced PNGs, plus pure-JS JPEG (`SOF`) and WebP (`VP8`/`VP8L`/`VP8X`) dimension header parsing.
  - Detects `PRE_COMPOSED_SCENE` vs. `STANDALONE_PROP_KIT` via 64×64 hollow-safe alpha occlusion matrices, normalizes prefix depth ranking (`n / maxNumPrefix`), flags tiny corner AI watermark specks (`cornerSpecks`), identifies tight-cropped Figma/Photoshop sprite cutouts, auto-mutes empty layers, calculates raw VRAM budgets, and writes a dual-canvas (`raw-stack` vs. `staged-stack`) `--qa-html` contact sheet.
- <img src="assets/icons/scissors.svg" width="16" height="16" align="absmiddle" alt="" /> **Cohesive Multi-Prop Splitter & Speck Cleaner (`split-components.mjs`):**
  - Extracts cohesive objects (`inspect`, `split-layers`, `repack-peripheral`, `clean-specks`) while preserving soft outer glow halos and small attached satellites without mutating source originals (`scaffold-scene.mjs --copy-to` automatically strips isolated corner specks on PNG runtime copies).
- <img src="assets/icons/smartphone.svg" width="16" height="16" align="absmiddle" alt="" /> **Bidirectional Desktop & Mobile Framing Engine:**
  - Independently tunes **Desktop Framing** (`Cinema Fit`, `Smart Pan` vertical exploration, `Wide Stage` panoramic spread) and **Mobile Framing** (`Smart Crop` focal pan or `Cinema Fit`) across `9:16`, `4:5`, `1:1`, `4:3`, `16:9`, and `21:9` aspect ratios—preserving full-bleed portrait-on-portrait phone display without letterbox squeeze, stale WebGL framebuffer ghosting (`preserveDrawingBuffer: false` + reactive `setClearColor`), or tilt edge slice.
- <img src="assets/icons/layers.svg" width="16" height="16" align="absmiddle" alt="" /> **Dual Output Tracks (`--mode=r3f` & `--mode=lite`):**
  - **Track A (Zero-Build Lite HTML):** Single self-contained `index.html` using Three.js (`esm.sh` CDN or offline `--vendor-three`), dynamic safety bleed + `tanh` clamping, vertical pan exploration, gyroscope tilt, and floating pill HUD.
  - **Track B (Pro R3F Studio):** React Three Fiber scene with polygon/box `windZones` + `rigidZones` masks, GLSL foliage/ripple/breath/emitter/depth-relief shaders, 8-tap Poisson penumbra shadows, mapped DoF, Zero-G levitation (`floatAmp`, `rotSwayDeg`, `spinSpeed`), 5-second `.webm` loop capture, and Vite middleware plugin (`viteParallaxPlugin`).
- <img src="assets/icons/sliders.svg" width="16" height="16" align="absmiddle" alt="" /> **Live Studio HUD (`ParallaxStudioHUD.jsx`):**
  - Glassmorphic pill Studio drawer with live Desktop/Mobile Framing toggles, interactive `Stage` controls (`Scale`, `Float`, `Offset X`, `Offset Y`), **Save & Sync**, **Spatial Pin Notes**, **Inspect Depth Map** (`Split`/`Heatmap`), and **Finalize & Clean Export**.
- <img src="assets/icons/plug.svg" width="16" height="16" align="absmiddle" alt="" /> **Built-In Zero-Dependency MCP Server (`mcp-server.mjs`):**
  - Ready-to-run `stdio` and Streamable HTTP (`POST /mcp`) JSON-RPC 2.0 server exposing `analyze_layers`, `scaffold_parallax_scene`, `split_prop_sheet`, and `check_environment`.

---

## <img src="assets/icons/rocket.svg" width="20" height="20" align="absmiddle" alt="" /> Quick Start

### 1. Install Dependencies

Add the battle-tested, dependency-locked packages to your `package.json`:

```json
{
  "dependencies": {
    "three": "^0.154.0",
    "@react-three/fiber": "^8.13.7",
    "@react-three/drei": "^9.78.2",
    "@react-three/postprocessing": "^2.14.13",
    "postprocessing": "6.37.7",
    "meshline": "^3.1.6"
  },
  "overrides": {
    "postprocessing": "6.37.7"
  },
  "resolutions": {
    "postprocessing": "6.37.7"
  }
}
```

> [!IMPORTANT]
> Always pin `postprocessing: "6.37.7"`. Releases $6.38+$ introduce spherical distance calculations that break orthographic depth-of-field.

### 2. Analyze Your PNG / JPG / WebP Assets

Run the 7D analyzer with `node` or `bun` against any folder containing `.png`, `.jpg`, or `.webp` layers (pass `--qa-html` to write `.parallax/qa-contact-sheet.html`):

```bash
node skills/interactive-2-5d-parallax/scripts/analyze-layers.mjs ./layers --qa-html
```

Example Output (5-layer pixel-art mountain landscape):
```text
============================================================
2.5D PARALLAX 7D FORENSIC REPORT v4.5 (5 Assets)
Target: ./layers
Aspect Regime: 1.7 (LANDSCAPE) | Recommended Framing: smart-crop
Pack Archetype: PRE_COMPOSED_SCENE (Occluded=0, MultiPropSheets=0)
Backdrop Tone: #98678a (Dark / Moody)
Pre-Baked Shadows: None (Poisson Penumbra 0.25 available)
============================================================

┌───┬──────────────────────┬─────────┬─────────┬───────────────────┬────────────────────┬──────────┬──────────┬────────┬────────┐
│   │ File                 │ Res     │ Z-Depth │ Role              │ EdgeTopology       │ Occluded │ Clusters │ Wiggle │ Specks │
├───┼──────────────────────┼─────────┼─────────┼───────────────────┼────────────────────┼──────────┼──────────┼────────┼────────┤
│ 0 │ bg.png               │ 272x160 │ Z=0     │ RIGID_STATIC      │ FULL_WIDTH_TERRAIN │ 0%       │ 1        │ 0      │ 0      │
│ 1 │ mountain-far.png     │ 272x160 │ Z=7.7   │ RIGID_STATIC      │ LOOPABLE_STRIP     │ 96%      │ 1        │ 0      │ 0      │
│ 2 │ mountains.png        │ 544x160 │ Z=19.6  │ RIGID_STATIC      │ FULL_WIDTH_TERRAIN │ 55%      │ 1        │ 0      │ 0      │
│ 3 │ trees.png            │ 544x160 │ Z=33.9  │ ORGANIC_COMPLIANT │ FULL_WIDTH_TERRAIN │ 43%      │ 1        │ 0.85   │ 0      │
│ 4 │ foreground-trees.png │ 544x160 │ Z=50    │ ORGANIC_COMPLIANT │ FULL_WIDTH_TERRAIN │ 0%       │ 10       │ 0.85   │ 0      │
└───┴──────────────────────┴─────────┴─────────┴───────────────────┴────────────────────┴──────────┴──────────┴────────┴────────┘
```

### 3. Mount the Scene

```jsx
import React, { useState } from 'react';
import Scene from './templates/Scene';
import Fireflies from './templates/particles/Fireflies';

import bgUrl from './resources/bg.png';
import mountainFarUrl from './resources/mountain-far.png';
import mountainsUrl from './resources/mountains.png';
import treesUrl from './resources/trees.png';
import foregroundTreesUrl from './resources/foreground-trees.png';

export const PARALLAX_LAYERS = [
  { url: bgUrl, file: 'bg.png', materialRole: 'RIGID_STATIC', edgeTopology: 'FULL_WIDTH_TERRAIN', repeatX: 1, z: 0, parallaxFactor: 0.025, uvFactor: 0.028, wiggle: 0, aspect: 1.7, isPixelArt: true },
  { url: mountainFarUrl, file: 'mountain-far.png', materialRole: 'RIGID_STATIC', edgeTopology: 'LOOPABLE_STRIP', repeatX: 2, z: 7.7, parallaxFactor: 0.13, uvFactor: 0.016, wiggle: 0, aspect: 1.7, isPixelArt: true },
  { url: mountainsUrl, file: 'mountains.png', materialRole: 'RIGID_STATIC', edgeTopology: 'FULL_WIDTH_TERRAIN', z: 19.6, parallaxFactor: 0.235, uvFactor: 0.005, wiggle: 0, aspect: 3.4, isHero: true, isPixelArt: true },
  { url: treesUrl, file: 'trees.png', materialRole: 'ORGANIC_COMPLIANT', edgeTopology: 'FULL_WIDTH_TERRAIN', cornerAnchor: 'bottom', z: 33.9, parallaxFactor: 0.34, uvFactor: 0.016, wiggle: 0.85, aspect: 3.4, isPixelArt: true },
  { url: foregroundTreesUrl, file: 'foreground-trees.png', materialRole: 'ORGANIC_COMPLIANT', edgeTopology: 'FULL_WIDTH_TERRAIN', cornerAnchor: 'bottom', z: 50, parallaxFactor: 0.445, uvFactor: 0.028, wiggle: 0.85, aspect: 3.4, isPixelArt: true },
];

export default function ParallaxHero({ showStudio = true }) {
  const [studioActive, setStudioActive] = useState(showStudio);

  return (
    <div style={{ width: '100vw', height: '100vh', background: '#050505', overflow: 'hidden' }}>
      <Scene
        layersConfig={PARALLAX_LAYERS}
        cameraType="perspective"
        heroFocusZ={33.9}
        bokehScale={0.0}
        lerpFactor={0.06}
        initialTelemetry={{ motionProfile: 'medium', parallaxScale: 1.0 }}
        showStudio={studioActive}
        onFinalize={() => setStudioActive(false)}
        particles={<Fireflies count={30} colors={['#ffaa44', '#ff7733']} />}
      />
    </div>
  );
}
```

---

## <img src="assets/icons/terminal.svg" width="20" height="20" align="absmiddle" alt="" /> AI Skill & Slash Command Usage

When installed in **Antigravity** or **Claude Code** (via [`commands/`](commands/)), invoke any of the four shipped workflows:

- `/parallax <path>`: Autonomous Creative Director scans assets, analyzes layers, and pitches concepts.
- `/parallax plan <path>` *(or `/parallax-plan <path>` in Claude Code)*: Analyzes images and outputs a visual ASCII blueprint for approval without modifying code.
- `/parallax studio <path>` *(or `/parallax-studio <path>` in Claude Code)*: Launches the live scene with the `ParallaxStudioHUD` overlay for real-time slider tuning.
- `/parallax build <path>` *(or `/parallax-build <path>` in Claude Code)*: Scaffolds the scene component tree and verifies 60 FPS build.

You can also ask in natural language (e.g., *"plan a 2.5D parallax scene from `./layers`"*, *"tune wind strength and lerp"*, or *"audit this scene for seams and DoF issues"*).

---

## <img src="assets/icons/book-open.svg" width="20" height="20" align="absmiddle" alt="" /> Technical Documentation

Explore deep-dive references in [`skills/interactive-2-5d-parallax/references/`](skills/interactive-2-5d-parallax/references/):
- [Layer Classification & Forensic Heuristics Guide](skills/interactive-2-5d-parallax/references/layer-heuristics.md)
- [GPU Shader Recipes](skills/interactive-2-5d-parallax/references/shader-recipes.md)
- [Physics & Mathematical Formulations](skills/interactive-2-5d-parallax/references/physics-and-math.md)
- [Cinematic Post-Processing Guide](skills/interactive-2-5d-parallax/references/cinematic-postprocessing.md)
- [The Unwaivable Quality Floor](skills/interactive-2-5d-parallax/references/performance-and-quality.md)

---

## <img src="assets/icons/scale.svg" width="20" height="20" align="absmiddle" alt="" /> License

MIT © 2026 Harshal-Patel-In. Free for commercial and personal use.
