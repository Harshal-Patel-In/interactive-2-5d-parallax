import { useRef, useMemo } from 'react';
import { extend, useFrame } from '@react-three/fiber';
import { Points as ThreePoints, BufferGeometry, BufferAttribute } from 'three';
import { Points, PointMaterial } from '@react-three/drei';

// Register core Three.js primitives into R3F JSX catalog
extend({ ThreePoints, BufferGeometry, BufferAttribute });

/**
 * Ambient Stardust & Floating Dust Motes
 * Adapts world bounds cleanly to both Perspective (camera z=5) and Orthographic (camera z=200) modes.
 */
export default function AmbientDust({
  count = 150,
  color = '#ffffff',
  size = 2.0,
  cameraType = 'perspective',
  areaWidth,
  areaHeight,
  areaDepth,
}) {
  const pointsRef = useRef();
  const isOrtho = cameraType === 'orthographic';
  const w = areaWidth ?? (isOrtho ? 250 : 11);
  const h = areaHeight ?? (isOrtho ? 150 : 6.5);
  const d = areaDepth ?? (isOrtho ? 80 : 4.0);
  const zMin = isOrtho ? 0 : -2.6;
  const bobAmp = isOrtho ? 2.0 : 0.12;

  const [positions] = useMemo(() => {
    const pos = new Float32Array(count * 3);

    for (let i = 0; i < count; i++) {
      pos[i * 3 + 0] = (Math.random() - 0.5) * w;
      pos[i * 3 + 1] = (Math.random() - 0.5) * h;
      pos[i * 3 + 2] = zMin + Math.random() * d;
    }

    return [pos];
  }, [count, w, h, d, zMin]);

  useFrame(({ clock }) => {
    if (!pointsRef.current) return;
    const t = clock.getElapsedTime();
    pointsRef.current.rotation.y = Math.sin(t * 0.05) * 0.03;
    pointsRef.current.position.y = Math.cos(t * 0.1) * bobAmp;
  });

  return (
    <Points ref={pointsRef} positions={positions} stride={3}>
      <PointMaterial
        transparent
        color={color}
        size={size}
        sizeAttenuation={false}
        depthWrite={false}
        opacity={0.6}
      />
    </Points>
  );
}
