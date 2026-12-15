/* eslint-disable react/no-unknown-property */
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';

import type { StorageRoom } from '@/domain/storage';

export type RoomEnvironmentProps = {
  room: StorageRoom;
};

const BORDER_THICKNESS = 0.03;
const BORDER_HEIGHT = 0.006;
const WALL_THICKNESS = 0.02;

/**
 * Renders workshop lighting, floor slab, metric grid lines, perimeter bounds,
 * and semi-transparent back/left reference walls matching the room dimensions.
 */
export function RoomEnvironment({ room }: RoomEnvironmentProps) {
  const { widthMeters, depthMeters, heightMeters, gridStepMeters } = room;
  const halfW = widthMeters / 2;
  const halfD = depthMeters / 2;

  const gridGeometry = useMemo(() => {
    const step = gridStepMeters > 0 ? gridStepMeters : 0.5;
    const vertices: number[] = [];
    const y = 0.002;

    const xCount = Math.floor(widthMeters / step + 1e-6);
    for (let i = 0; i <= xCount; i += 1) {
      const x = -halfW + i * step;
      if (x > halfW + 1e-5) break;
      vertices.push(x, y, -halfD, x, y, halfD);
    }

    const zCount = Math.floor(depthMeters / step + 1e-6);
    for (let j = 0; j <= zCount; j += 1) {
      const z = -halfD + j * step;
      if (z > halfD + 1e-5) break;
      vertices.push(-halfW, y, z, halfW, y, z);
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    return geometry;
  }, [widthMeters, depthMeters, gridStepMeters, halfW, halfD]);

  useEffect(() => {
    return () => {
      gridGeometry.dispose();
    };
  }, [gridGeometry]);

  return (
    <group>
      <ambientLight intensity={0.7} />
      <hemisphereLight args={['#E2E8F0', '#0F172A', 0.5]} />
      <directionalLight position={[8, 12, 8]} intensity={1.1} />
      <directionalLight position={[-8, 6, -6]} intensity={0.45} />

      {/* Workshop floor */}
      <mesh position={[0, -0.02, 0]} receiveShadow>
        <boxGeometry args={[widthMeters, 0.04, depthMeters]} />
        <meshStandardMaterial color="#1E293B" roughness={0.88} metalness={0.08} />
      </mesh>

      {/* Metric grid lines */}
      <lineSegments geometry={gridGeometry}>
        <lineBasicMaterial color="#334155" />
      </lineSegments>

      {/* Crisp floor perimeter border */}
      <mesh position={[0, BORDER_HEIGHT / 2, -halfD]}>
        <boxGeometry args={[widthMeters + BORDER_THICKNESS, BORDER_HEIGHT, BORDER_THICKNESS]} />
        <meshStandardMaterial color="#38BDF8" roughness={0.4} metalness={0.2} />
      </mesh>
      <mesh position={[0, BORDER_HEIGHT / 2, halfD]}>
        <boxGeometry args={[widthMeters + BORDER_THICKNESS, BORDER_HEIGHT, BORDER_THICKNESS]} />
        <meshStandardMaterial color="#38BDF8" roughness={0.4} metalness={0.2} />
      </mesh>
      <mesh position={[-halfW, BORDER_HEIGHT / 2, 0]}>
        <boxGeometry args={[BORDER_THICKNESS, BORDER_HEIGHT, depthMeters + BORDER_THICKNESS]} />
        <meshStandardMaterial color="#38BDF8" roughness={0.4} metalness={0.2} />
      </mesh>
      <mesh position={[halfW, BORDER_HEIGHT / 2, 0]}>
        <boxGeometry args={[BORDER_THICKNESS, BORDER_HEIGHT, depthMeters + BORDER_THICKNESS]} />
        <meshStandardMaterial color="#38BDF8" roughness={0.4} metalness={0.2} />
      </mesh>

      {/* Back reference wall */}
      <mesh position={[0, heightMeters / 2, -halfD]}>
        <boxGeometry args={[widthMeters, heightMeters, WALL_THICKNESS]} />
        <meshStandardMaterial
          color="#94A3B8"
          transparent
          opacity={0.14}
          depthWrite={false}
          roughness={0.9}
        />
      </mesh>

      {/* Left reference wall */}
      <mesh position={[-halfW, heightMeters / 2, 0]}>
        <boxGeometry args={[WALL_THICKNESS, heightMeters, depthMeters]} />
        <meshStandardMaterial
          color="#94A3B8"
          transparent
          opacity={0.14}
          depthWrite={false}
          roughness={0.9}
        />
      </mesh>
    </group>
  );
}
