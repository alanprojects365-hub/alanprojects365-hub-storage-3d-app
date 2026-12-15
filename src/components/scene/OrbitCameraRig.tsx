import { useFrame } from '@react-three/fiber';
import { useRef } from 'react';
import * as THREE from 'three';

export type OrbitCameraRigProps = {
  azimuth: number;
  polar: number;
  radius: number;
  targetY: number;
};

/**
 * Smoothly positions and orients the active Three.js camera using spherical coordinates
 * without relying on DOM-only OrbitControls so it works identically on Web, iOS, and Android.
 */
export function OrbitCameraRig({ azimuth, polar, radius, targetY }: OrbitCameraRigProps) {
  const initializedRef = useRef(false);

  useFrame((state, delta) => {
    const { camera } = state;
    const sinPolar = Math.sin(polar);
    const desiredX = radius * sinPolar * Math.sin(azimuth);
    const desiredY = targetY + radius * Math.cos(polar);
    const desiredZ = radius * sinPolar * Math.cos(azimuth);

    if (!initializedRef.current) {
      camera.position.set(desiredX, desiredY, desiredZ);
      camera.lookAt(0, targetY, 0);
      initializedRef.current = true;
      return;
    }

    const damping = 1 - Math.exp(-10 * Math.min(delta, 0.1));
    camera.position.x = THREE.MathUtils.lerp(camera.position.x, desiredX, damping);
    camera.position.y = THREE.MathUtils.lerp(camera.position.y, desiredY, damping);
    camera.position.z = THREE.MathUtils.lerp(camera.position.z, desiredZ, damping);
    camera.lookAt(0, targetY, 0);
  });

  return null;
}
