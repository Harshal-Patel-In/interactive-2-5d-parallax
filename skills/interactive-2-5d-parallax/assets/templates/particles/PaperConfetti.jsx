import React, { useRef, useMemo, useEffect } from 'react';
import { extend, useFrame } from '@react-three/fiber';
import { Points as ThreePoints, BufferGeometry, BufferAttribute, Color } from 'three';
import { Points, PointMaterial } from '@react-three/drei';

extend({ ThreePoints, BufferGeometry, BufferAttribute });

/**
 * Floating Hole-Punch Confetti & Paper Flakes
 * Adapts world bounds cleanly to both Perspective (camera z=5) and Orthographic (camera z=200) modes.
 * Reacts to interactive layer click bursts (`burstSignal`) with a temporary confetti swirl!
 */
export default function PaperConfetti({
  count = 65,
  size = 4.5,
  cameraType = 'perspective',
  areaWidth,
  areaHeight,
  areaDepth,
  burstSignal = 0,
}) {
  const pointsRef = useRef();
  const burstBoostRef = useRef(0);
  const isOrtho = cameraType === 'orthographic';
  const w = areaWidth ?? (isOrtho ? 280 : 11.5);
  const h = areaHeight ?? (isOrtho ? 170 : 6.8);
  const d = areaDepth ?? (isOrtho ? 55 : 4.0);
  const zMin = isOrtho ? 0 : -2.6;
  const velScale = isOrtho ? 1.0 : 0.045;

  useEffect(() => {
    if (burstSignal > 0) {
      burstBoostRef.current = 1.0;
    }
  }, [burstSignal]);

  const [positions, colors, velocities] = useMemo(() => {
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const vel = new Float32Array(count * 3);

    const palette = [
      new Color('#FFE082'),
      new Color('#EF9A9A'),
      new Color('#80CBC4'),
      new Color('#B0BEC5'),
      new Color('#CE93D8'),
      new Color('#FFCC80'),
      new Color('#FFF9C4'),
    ];

    for (let i = 0; i < count; i++) {
      pos[i * 3 + 0] = (Math.random() - 0.5) * w;
      pos[i * 3 + 1] = (Math.random() - 0.5) * h;
      pos[i * 3 + 2] = zMin + Math.random() * d;

      const c = palette[Math.floor(Math.random() * palette.length)];
      col[i * 3 + 0] = c.r;
      col[i * 3 + 1] = c.g;
      col[i * 3 + 2] = c.b;

      vel[i * 3 + 0] = (Math.random() - 0.5) * 0.15 * velScale;
      vel[i * 3 + 1] = -(0.1 + Math.random() * 0.2) * velScale;
      vel[i * 3 + 2] = (Math.random() - 0.5) * 0.05 * velScale;
    }

    return [pos, col, vel];
  }, [count, w, h, d, zMin, velScale]);

  useFrame(({ clock }, delta) => {
    if (!pointsRef.current) return;
    const geom = pointsRef.current.geometry;
    const posAttr = geom.attributes.position;
    const t = clock.getElapsedTime();

    burstBoostRef.current = Math.max(0, burstBoostRef.current - Math.min(delta, 0.1) * 0.85);
    const mult = 1.0 + burstBoostRef.current * 4.5;

    for (let i = 0; i < count; i++) {
      let y = posAttr.getY(i) + velocities[i * 3 + 1] * mult;
      let x = posAttr.getX(i) + Math.sin(t * (1.5 + burstBoostRef.current * 3.0) + i) * (0.18 * velScale * mult);

      if (y < -h / 2) y = h / 2;
      if (x > w / 2) x = -w / 2;
      if (x < -w / 2) x = w / 2;

      posAttr.setXY(i, x, y);
    }
    posAttr.needsUpdate = true;
  });

  return (
    <Points ref={pointsRef} positions={positions} colors={colors} stride={3}>
      <PointMaterial
        transparent
        vertexColors
        size={size}
        sizeAttenuation={false}
        depthWrite={false}
        opacity={0.85}
      />
    </Points>
  );
}
