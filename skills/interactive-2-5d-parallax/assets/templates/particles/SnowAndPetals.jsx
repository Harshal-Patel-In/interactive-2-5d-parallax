import { useRef, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import { Object3D, Color } from 'three';

/**
 * High-performance Instanced Particle System
 * For falling leaves, flower petals, snow, or embers (Single Draw Call).
 * Adapts world bounds and quad sizes cleanly to Perspective (z=5) vs Orthographic (z=200) modes.
 */
export default function SnowAndPetals({
  count = 60,
  color = '#ffffff',
  cameraType = 'perspective',
  fallSpeed,
  swaySpeed = 2.0,
  swayAmplitude,
  areaWidth,
  areaHeight,
  areaDepth,
}) {
  const meshRef = useRef();
  const dummy = useMemo(() => new Object3D(), []);
  const isOrtho = cameraType === 'orthographic';

  const w = areaWidth ?? (isOrtho ? 200 : 11);
  const h = areaHeight ?? (isOrtho ? 150 : 6.8);
  const d = areaDepth ?? (isOrtho ? 60 : 4.0);
  const zMin = isOrtho ? 0 : -2.6;
  const fSpeed = fallSpeed ?? (isOrtho ? 15.0 : 0.65);
  const sAmp = swayAmplitude ?? (isOrtho ? 8.0 : 0.35);
  const scaleUnit = isOrtho ? 1.0 : 0.045;

  const particles = useMemo(() => {
    return new Array(count).fill(null).map(() => ({
      x: (Math.random() - 0.5) * w,
      y: (Math.random() - 0.5) * h,
      z: zMin + Math.random() * d,
      rotX: Math.random() * Math.PI,
      rotY: Math.random() * Math.PI,
      rotZ: Math.random() * Math.PI,
      scale: (0.4 + Math.random() * 0.6) * scaleUnit,
      speedMultiplier: 0.8 + Math.random() * 0.4,
      phase: Math.random() * Math.PI * 2,
    }));
  }, [count, w, h, d, zMin, scaleUnit]);

  useFrame(({ clock }, delta) => {
    if (!meshRef.current) return;

    const dt = Math.min(delta, 0.1);
    const t = clock.getElapsedTime();
    const halfH = h / 2;

    particles.forEach((p, i) => {
      p.y -= fSpeed * p.speedMultiplier * dt;

      if (p.y < -halfH) {
        p.y = halfH;
        p.x = (Math.random() - 0.5) * w;
      }

      const currentX = p.x + Math.sin(p.phase + t * swaySpeed + p.y * (isOrtho ? 0.05 : 0.9)) * sAmp;
      p.rotX += 0.5 * dt;
      p.rotZ += 0.3 * dt;

      dummy.position.set(currentX, p.y, p.z);
      dummy.rotation.set(p.rotX, p.rotY, p.rotZ);
      dummy.scale.setScalar(p.scale);
      dummy.updateMatrix();

      meshRef.current.setMatrixAt(i, dummy.matrix);
    });

    meshRef.current.instanceMatrix.needsUpdate = true;
  });

  return (
    <instancedMesh ref={meshRef} args={[null, null, count]}>
      <planeGeometry args={[1.5, 1.5]} />
      <meshBasicMaterial
        color={new Color(color)}
        transparent
        opacity={0.8}
        depthWrite={false}
      />
    </instancedMesh>
  );
}
