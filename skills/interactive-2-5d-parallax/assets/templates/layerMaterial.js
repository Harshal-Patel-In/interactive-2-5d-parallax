import { shaderMaterial } from '@react-three/drei';
import { extend } from '@react-three/fiber';
import { Color } from 'three';

/**
 * Universal Multiplane 2.5D Layer Material v4.5
 *
 * Capabilities:
 * - Pixel-exact `windMask` exclusion (eliminates diagonal katana-handle & flagpole wobble bleed).
 * - Hybrid vertex sway (`swayPivot` bottom/top) + fragment-space cloth UV flutter (`windUvFlutter`).
 * - Opt-in pre-baked `depthMap` internal relief parallax & normal-aware lighting slope.
 * - Opt-in light-emitter radial halo + warm/cool directional rim (`emitterPos`, `emitterColor`, `emitterStrength`).
 * - Strict UV bounds discard for non-tiled plates + 8-tap soft Poisson shadows + Linear-safe sRGB output.
 */
export const LayerMaterial = shaderMaterial(
  {
    textr: null,
    movement: [0, 0, 0],
    scale: 1.0,
    factor: 0.0,
    wiggle: 0.0,
    windUvFlutter: 0.0,
    windMask: null,
    hasWindMask: 0.0,
    swayPivot: 0.0, // 0.0 = anchored at bottom (trees), 1.0 = anchored at top (hanging branches/stars)
    ripple: 0.0,
    breath: 0.0,
    driftSpeed: 0.0,
    time: 0.0,
    alphaDiscard: 0.0,
    isTiled: 0.0,
    repeatX: 1.0,
    dynamicShadow: 0.0,
    hazeColor: new Color('#f0ece3'),
    hazeAmount: 0.0,
    moodTint: new Color('#ffffff'),
    moodTintAmount: 0.0,
    hoverGlow: 0.0,
    rigidBox: [0.0, 0.0, 0.0, 0.0],
    rigidMargin: 0.06,
    depthMap: null,
    hasDepthMap: 0.0,
    depthScale: 0.0,
    depthTexel: [1.0 / 1024.0, 1.0 / 1024.0],
    emitterPos: [0.5, 0.5, 0.45],
    emitterColor: new Color('#ffb86b'),
    emitterStrength: 0.0,
    containFade: 0.0,
    layerOpacity: 1.0,
    inComposer: 0.0,
    depthDebug: 0.0,
  },
  /* glsl Vertex Shader */
  `
  uniform float time;
  uniform float wiggle;
  uniform float swayPivot;
  uniform float ripple;
  uniform float breath;
  uniform vec4 rigidBox;
  uniform float rigidMargin;
  uniform sampler2D windMask;
  uniform float hasWindMask;

  varying vec2 vUv;

  void main() {
    vUv = uv;
    vec3 transformed = vec3(position);

    // 1. Structural Rigidity Calculation (UV box + pixel-exact windMask texture)
    float compliance = 1.0;
    if (rigidBox.z > rigidBox.x && rigidBox.w > rigidBox.y) {
      vec2 d = max(abs(uv - (rigidBox.xy + rigidBox.zw) * 0.5) - (rigidBox.zw - rigidBox.xy) * 0.5, 0.0);
      float distToRigid = length(d);
      compliance = smoothstep(0.0, rigidMargin, distToRigid);
    }
    if (hasWindMask > 0.5) {
      // Sample slight neighborhood minimum so coarse mesh vertices right next to rigid handles/poles stay anchored
      float mC = texture2D(windMask, uv).r;
      float mL = texture2D(windMask, clamp(uv - vec2(0.018, 0.0), 0.0, 1.0)).r;
      float mR = texture2D(windMask, clamp(uv + vec2(0.018, 0.0), 0.0, 1.0)).r;
      float mD = texture2D(windMask, clamp(uv - vec2(0.0, 0.018), 0.0, 1.0)).r;
      float mU = texture2D(windMask, clamp(uv + vec2(0.0, 0.018), 0.0, 1.0)).r;
      compliance *= min(mC, min(min(mL, mR), min(mD, mU)));
    }

    // 2. Pivot-Aware Pendulum Wind Sway (Bottom-Rooted OR Top-Hanging)
    if (wiggle > 0.0) {
      float uvY = clamp(uv.y, 0.0, 1.0);
      float pivotNorm = clamp(swayPivot, 0.0, 1.0);
      float distFromAnchor = mix(uvY, 1.0 - uvY, pivotNorm);
      float heightWeight = hasWindMask > 0.5 ? mix(0.65, 1.0, distFromAnchor) : pow(distFromAnchor, 1.35);
      float sway = sin(time * 2.2 + position.x * 2.8 + position.y * 1.6) * (0.04 * wiggle) * heightWeight * compliance;
      transformed.x += sway;
      transformed.y -= mix(1.0, -1.0, pivotNorm) * abs(sway) * 0.14;
    }

    // 3. Liquid / Water Surface Ripple
    if (ripple > 0.0) {
      float waveX = sin(position.x * 3.5 + time * 2.2);
      float waveY = cos(position.y * 2.8 + time * 1.6);
      transformed.z += (waveX + waveY) * (0.035 * ripple);
    }

    // 4. Organic Breathing Pulse
    if (breath > 0.0) {
      float scaleFactor = 1.0 + sin(time * 1.8) * (0.014 * breath);
      transformed.xy *= scaleFactor;
    }

    gl_Position = projectionMatrix * modelViewMatrix * vec4(transformed, 1.0);
  }
  `,
  /* glsl Fragment Shader */
  `
  uniform sampler2D textr;
  uniform sampler2D windMask;
  uniform float hasWindMask;
  uniform float windUvFlutter;
  uniform sampler2D depthMap;
  uniform float hasDepthMap;
  uniform float depthScale;
  uniform vec2 depthTexel;
  uniform vec3 emitterPos;
  uniform vec3 emitterColor;
  uniform float emitterStrength;
  uniform vec3 movement;
  uniform float factor;
  uniform float scale;
  uniform float time;
  uniform float driftSpeed;
  uniform float alphaDiscard;
  uniform float isTiled;
  uniform float repeatX;
  uniform float dynamicShadow;
  uniform vec3 hazeColor;
  uniform float hazeAmount;
  uniform vec3 moodTint;
  uniform float moodTintAmount;
  uniform float hoverGlow;
  uniform float containFade;
  uniform float layerOpacity;
  uniform float inComposer;
  uniform float depthDebug;

  varying vec2 vUv;

  void main() {
    vec2 shift = movement.xy * factor;
    vec2 uv;

    if (isTiled > 0.5) {
      float rep = max(1.0, repeatX);
      vec2 baseUv = vec2(((vUv.x - 0.5) / scale + 0.5) * rep, (vUv.y - 0.5) / scale + 0.5);
      uv = baseUv + shift;
      if (driftSpeed > 0.0) {
        uv.x -= time * driftSpeed * 0.015;
      }
    } else {
      float safeZoom = abs(factor) > 0.001 ? max(scale, 1.0 + abs(factor) * 1.4) : max(scale, 1.0);
      uv = (vUv - 0.5) / safeZoom + 0.5 + shift;
      if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
        discard;
      }
    }

    // Optional Pre-Baked Internal Depth Map Relief Parallax & Normal Gradient
    vec2 depthSlope = vec2(0.0);
    float sampledDepth = 0.5;
    if (hasDepthMap > 0.5) {
      vec2 clampedUv = clamp(uv, 0.0, 1.0);
      sampledDepth = texture2D(depthMap, clampedUv).r;
      if (depthScale > 0.001) {
        uv += movement.xy * (sampledDepth - 0.5) * clamp(depthScale, 0.0, 0.14);
        if (isTiled <= 0.5 && (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0)) {
          discard;
        }
      }
      if (emitterStrength > 0.005 || depthDebug > 0.5) {
        float dR = texture2D(depthMap, clamp(clampedUv + vec2(depthTexel.x * 2.0, 0.0), 0.0, 1.0)).r;
        float dL = texture2D(depthMap, clamp(clampedUv - vec2(depthTexel.x * 2.0, 0.0), 0.0, 1.0)).r;
        float dU = texture2D(depthMap, clamp(clampedUv + vec2(0.0, depthTexel.y * 2.0), 0.0, 1.0)).r;
        float dD = texture2D(depthMap, clamp(clampedUv - vec2(0.0, depthTexel.y * 2.0), 0.0, 1.0)).r;
        depthSlope = vec2(dL - dR, dD - dU);
      }
    }

    // Pixel-Exact Fragment Cloth UV Flutter (strict 0.000 shift on rigid props inside windMask)
    if (windUvFlutter > 0.001 && hasWindMask > 0.5) {
      float wMask = texture2D(windMask, clamp(uv, 0.0, 1.0)).r;
      if (wMask > 0.01) {
        vec2 fWave = vec2(
          sin(uv.x * 24.0 - time * 5.0 + uv.y * 8.0),
          cos(uv.x * 16.0 - time * 4.2 + uv.y * 5.0)
        );
        uv += fWave * (0.0038 * windUvFlutter * wMask);
        if (isTiled <= 0.5 && (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0)) {
          discard;
        }
      }
    }

    vec4 color = texture2D(textr, uv);

    // 8-Tap Soft Poisson-Disk Penumbra Cast Shadow (auto-disabled when PNGs have baked shadows)
    if (dynamicShadow > 0.01 && color.a < 0.05) {
      vec2 shadowOffset = vec2(-movement.x * 0.010, -movement.y * 0.006 + 0.009);
      vec2 sCenter = uv + shadowOffset;
      float sAcc = 0.0;
      float r = 0.012;

      vec2 taps[8];
      taps[0] = vec2(-0.707, -0.707); taps[1] = vec2( 0.707, -0.707);
      taps[2] = vec2(-0.707,  0.707); taps[3] = vec2( 0.707,  0.707);
      taps[4] = vec2( 1.000,  0.000); taps[5] = vec2(-1.000,  0.000);
      taps[6] = vec2( 0.000,  1.000); taps[7] = vec2( 0.000, -1.000);

      for (int k = 0; k < 8; k++) {
        vec2 tUv = sCenter + taps[k] * r;
        if (tUv.x >= 0.0 && tUv.x <= 1.0 && tUv.y >= 0.0 && tUv.y <= 1.0) {
          sAcc += texture2D(textr, tUv).a;
        }
      }
      if (sCenter.x >= 0.0 && sCenter.x <= 1.0 && sCenter.y >= 0.0 && sCenter.y <= 1.0) {
        sAcc += texture2D(textr, sCenter).a * 1.5;
      }

      float softShadow = smoothstep(0.08, 0.92, sAcc / 9.5);
      if (containFade > 0.5 && containFade < 1.5) {
        softShadow *= smoothstep(0.0, 0.022, clamp(sCenter.y, 0.0, 1.0)) * smoothstep(1.0, 0.978, clamp(sCenter.y, 0.0, 1.0));
      } else if (containFade >= 1.5) {
        softShadow *= smoothstep(0.0, 0.085, clamp(sCenter.x, 0.0, 1.0)) * smoothstep(1.0, 0.915, clamp(sCenter.x, 0.0, 1.0))
          * smoothstep(0.0, 0.03, clamp(sCenter.y, 0.0, 1.0)) * smoothstep(1.0, 0.97, clamp(sCenter.y, 0.0, 1.0));
      }
      if (softShadow > 0.005) {
        gl_FragColor = vec4(0.002, 0.002, 0.003, pow(softShadow, 1.35) * 0.24 * dynamicShadow * clamp(layerOpacity, 0.0, 1.0));
        if (inComposer < 0.5) {
          #include <colorspace_fragment>
        }
        return;
      }
    }

    float outAlpha = color.a * clamp(layerOpacity, 0.0, 1.0);
    if (containFade > 0.5 && containFade < 1.5) {
      vec2 cUv = clamp(uv, 0.0, 1.0);
      outAlpha *= smoothstep(0.0, 0.022, cUv.y) * smoothstep(1.0, 0.978, cUv.y);
    } else if (containFade >= 1.5) {
      vec2 cUv = clamp(uv, 0.0, 1.0);
      outAlpha *= smoothstep(0.0, 0.085, cUv.x) * smoothstep(1.0, 0.915, cUv.x)
        * smoothstep(0.0, 0.03, cUv.y) * smoothstep(1.0, 0.97, cUv.y);
    }

    if (alphaDiscard > 0.0 && outAlpha < alphaDiscard) discard;
    if (outAlpha <= 0.002) discard;

    vec3 finalRgb = mix(color.rgb, hazeColor, clamp(hazeAmount, 0.0, 0.6));
    if (moodTintAmount > 0.001) {
      finalRgb = mix(finalRgb, finalRgb * moodTint, clamp(moodTintAmount, 0.0, 1.0));
    }

    // Opt-In Emissive Point-Light Atmospheric Glow & Tilt-Responsive Rim
    if (emitterStrength > 0.005) {
      vec2 toPixel = uv - (emitterPos.xy + movement.xy * 0.025);
      float distToEmit = length(toPixel);
      float radius = max(0.08, emitterPos.z);
      float radial = 1.0 - smoothstep(0.0, radius, distToEmit);
      float facing = 1.0;
      if (hasDepthMap > 0.5 && distToEmit > 0.001) {
        facing = clamp(0.65 + dot(normalize(vec3(depthSlope * 6.0, 1.0)), normalize(vec3(-toPixel, 0.35))) * 0.5, 0.3, 1.35);
      }
      float glow = pow(radial, 1.6) * emitterStrength * facing;
      finalRgb += finalRgb * emitterColor * glow * 0.65 + emitterColor * glow * 0.14;
    }

    // Gentle multiplicative warmth (max +6%) only when alpha-verified Hero hover is active
    finalRgb *= (1.0 + clamp(hoverGlow, 0.0, 1.0) * 0.06);

    // Visual Confirmation Mode: Depth Map Heatmap / Split Wipe Inspection
    if (hasDepthMap > 0.5 && depthDebug > 0.5) {
      float showHeatmap = depthDebug > 1.5 ? 1.0 : step(0.5, uv.x);
      if (showHeatmap > 0.5) {
        vec3 nearCol = vec3(1.0, 0.32, 0.14);
        vec3 midCol = vec3(0.95, 0.82, 0.22);
        vec3 farCol = vec3(0.10, 0.28, 0.72);
        vec3 heat = sampledDepth < 0.5
          ? mix(farCol, midCol, sampledDepth * 2.0)
          : mix(midCol, nearCol, (sampledDepth - 0.5) * 2.0);
        float contour = smoothstep(0.03, 0.0, abs(fract(sampledDepth * 12.0) - 0.5));
        heat = mix(heat, vec3(1.0), contour * 0.28);
        finalRgb = mix(finalRgb, heat, 0.82);
      }
      if (depthDebug > 0.5 && depthDebug < 1.5 && abs(uv.x - 0.5) < 0.004) {
        finalRgb = vec3(1.0, 0.95, 0.82);
      }
    }

    gl_FragColor = vec4(finalRgb, outAlpha);
    if (inComposer < 0.5) {
      #include <colorspace_fragment>
    }
  }
  `
);

extend({ LayerMaterial });
