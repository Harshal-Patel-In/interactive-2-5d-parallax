import { Vector3, CatmullRomCurve3 } from 'three';
import { useRef, useMemo } from 'react';
import { extend, useFrame } from '@react-three/fiber';
import * as meshline from 'meshline';

extend(meshline);

const randomSpread = () => Math.max(0.2, Math.random());

function Fatline({ curve, color, speed = 1.0, lineWidth = 0.01 }) {
  const material = useRef();

  useFrame((_, delta) => {
    if (material.current?.uniforms?.dashOffset) {
      material.current.uniforms.dashOffset.value -= (delta / 100) * speed;
    }
  });

  return (
    <mesh>
      <meshLineGeometry points={curve} />
      <meshLineMaterial
        ref={material}
        transparent
        lineWidth={lineWidth}
        color={color}
        dashArray={0.1}
        dashRatio={0.99}
      />
    </mesh>
  );
}

/**
 * Procedural Curved Firefly Trails
 * Adapts world bounds cleanly to both Perspective (camera z=5) and Orthographic (camera z=200) modes.
 */
export default function Fireflies({
  count = 20,
  colors = ['#ffaa44', '#ffdd66'],
  cameraType = 'perspective',
  radius,
  lineWidth,
  speed = 1.0,
}) {
  const isOrtho = cameraType === 'orthographic';
  const r = radius ?? (isOrtho ? 80 : 3.2);
  const lw = lineWidth ?? (isOrtho ? 0.012 : 0.008);
  const centerZ = isOrtho ? 25 : -0.6;
  const depthSpread = isOrtho ? 20 : 2.2;

  const lines = useMemo(() => {
    return new Array(count).fill(null).map(() => {
      let curX = (Math.random() - 0.5) * r * 1.4;
      let curY = (Math.random() - 0.5) * r * 0.9;
      let curZ = (Math.random() - 0.5) * depthSpread;

      const points = new Array(24).fill(null).map((_, index) => {
        const angle = (index / 24) * Math.PI * 2;
        const step = r * 0.14 * randomSpread();
        curX += Math.cos(angle) * step;
        curY += Math.sin(angle) * step;
        curZ += (Math.random() - 0.5) * (depthSpread * 0.08);
        return new Vector3(curX, curY, curZ);
      });

      const curve = new CatmullRomCurve3(points).getPoints(100);
      return {
        color: colors[Math.floor(Math.random() * colors.length)],
        curve,
        speed: speed * (0.8 + Math.random() * 0.4),
        lineWidth: lw,
      };
    });
  }, [count, r, lw, depthSpread, colors, speed]);

  return (
    <group position={[0, 0, centerZ]}>
      {lines.map((props, index) => (
        <Fatline key={index} {...props} />
      ))}
    </group>
  );
}
