/* eslint-disable react/no-unknown-property */
import { type ThreeEvent, useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';

import type { InventoryItem, StorageUnit, StorageUnitKind } from '@/domain/storage';

export type StorageUnitMeshProps = {
  unit: StorageUnit;
  items: InventoryItem[];
  selected: boolean;
  highlightedShelfLevels: number[];
  onSelect: (unitId: string) => void;
};

type CargoBoxSpec = {
  key: string;
  position: [number, number, number];
  size: [number, number, number];
  color: string;
  highlighted: boolean;
};

type PulsingStandardMaterialProps = {
  color: string;
  emissiveColor: string;
  baseIntensity: number;
  roughness: number;
  metalness: number;
};

const CARGO_PALETTE = ['#D97706', '#EAB308', '#CA8A04', '#F59E0B'] as const;

function PulsingStandardMaterial({
  color,
  emissiveColor,
  baseIntensity,
  roughness,
  metalness,
}: PulsingStandardMaterialProps) {
  const materialRef = useRef<THREE.MeshStandardMaterial>(null);

  useFrame(({ clock }) => {
    if (!materialRef.current) return;
    materialRef.current.emissiveIntensity =
      baseIntensity * (0.65 + 0.55 * Math.sin(clock.elapsedTime * 5));
  });

  return (
    <meshStandardMaterial
      ref={materialRef}
      color={color}
      emissive={emissiveColor}
      emissiveIntensity={baseIntensity}
      roughness={roughness}
      metalness={metalness}
    />
  );
}

function getShelfLevelY(levelIndex0: number, levels: number, height: number, kind: StorageUnitKind): number {
  if (kind === 'pallet') {
    return Math.max(0.04, height - 0.02);
  }
  if (kind === 'bin') {
    if (levels <= 1) {
      return Math.min(0.06, height * 0.15);
    }
    const minY = Math.min(0.06, height * 0.12);
    const maxY = Math.max(minY + 0.05, height * 0.72);
    return minY + ((maxY - minY) * levelIndex0) / (levels - 1);
  }
  if (levels <= 1) {
    return Math.min(0.16, height * 0.25);
  }
  const minY = Math.min(0.16, height * 0.12);
  const maxY = Math.max(minY + 0.1, height * 0.78);
  return minY + ((maxY - minY) * levelIndex0) / (levels - 1);
}

function buildCargoBoxes(
  unit: StorageUnit,
  items: InventoryItem[],
  shelfYs: number[],
  highlightedSet: Set<number>
): CargoBoxSpec[] {
  const levels = shelfYs.length;
  const { x: w, y: h, z: d } = unit.dimensions;
  const usableW = Math.max(0.12, w - 0.12);
  const usableD = Math.max(0.12, d - 0.12);
  const levelGap = levels > 1 ? Math.max(0.18, (shelfYs[levels - 1] - shelfYs[0]) / (levels - 1)) : h * 0.75;

  const grouped = new Map<number, InventoryItem[]>();
  for (const item of items) {
    const clampedLevel = Math.max(1, Math.min(levels, Math.round(item.shelfLevel)));
    const bucket = grouped.get(clampedLevel);
    if (bucket) {
      bucket.push(item);
    } else {
      grouped.set(clampedLevel, [item]);
    }
  }

  const boxes: CargoBoxSpec[] = [];
  for (const [level, levelItems] of grouped.entries()) {
    const shelfY = shelfYs[level - 1];
    const isHighlighted = highlightedSet.has(level);
    const totalCount = levelItems.reduce((sum, item) => sum + Math.max(1, Math.min(3, item.quantity)), 0);
    const boxCount = Math.min(6, Math.max(1, totalCount));
    const cols = Math.min(3, boxCount);
    const rows = Math.ceil(boxCount / cols);

    const boxW = Math.min(0.32, (usableW / cols) * 0.82);
    const boxD = Math.min(0.32, (usableD / rows) * 0.82);
    const boxH = Math.min(0.28, levelGap * 0.58, h * 0.42);
    const deckTopY = shelfY + 0.015;

    for (let idx = 0; idx < boxCount; idx += 1) {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const offsetX = cols === 1 ? 0 : ((col / (cols - 1)) - 0.5) * (usableW - boxW);
      const offsetZ = rows === 1 ? 0 : ((row / (rows - 1)) - 0.5) * (usableD - boxD);

      boxes.push({
        key: `cargo-${level}-${idx}`,
        position: [offsetX, deckTopY + boxH / 2, offsetZ],
        size: [boxW, boxH, boxD],
        color: CARGO_PALETTE[idx % CARGO_PALETTE.length],
        highlighted: isHighlighted,
      });
    }
  }

  return boxes;
}

/**
 * Renders a low-poly procedural 3D storage unit (rack, shelf, pallet, or bin),
 * its checked-in cargo boxes, selection footprint, and pulsing pick highlights.
 */
export function StorageUnitMesh({
  unit,
  items,
  selected,
  highlightedShelfLevels,
  onSelect,
}: StorageUnitMeshProps) {
  const { x: w, y: h, z: d } = unit.dimensions;
  const levels = Math.max(1, unit.shelfLevels);
  const rotationY = (unit.rotationDeg * Math.PI) / 180;

  const highlightedSet = useMemo(
    () => new Set(highlightedShelfLevels),
    [highlightedShelfLevels]
  );

  const shelfYs = useMemo(
    () => Array.from({ length: levels }, (_, idx) => getShelfLevelY(idx, levels, h, unit.kind)),
    [levels, h, unit.kind]
  );

  const cargoBoxes = useMemo(
    () => buildCargoBoxes(unit, items, shelfYs, highlightedSet),
    [unit, items, shelfYs, highlightedSet]
  );

  const handleClick = (event: ThreeEvent<MouseEvent>) => {
    event.stopPropagation();
    onSelect(unit.id);
  };

  const renderSurfaceMaterial = (
    baseColor: string,
    isHighlighted: boolean,
    roughness: number,
    metalness: number
  ) => {
    if (isHighlighted) {
      return (
        <PulsingStandardMaterial
          color="#F59E0B"
          emissiveColor="#F59E0B"
          baseIntensity={0.65}
          roughness={roughness}
          metalness={metalness}
        />
      );
    }
    return <meshStandardMaterial color={baseColor} roughness={roughness} metalness={metalness} />;
  };

  const renderStructure = () => {
    if (unit.kind === 'rack') {
      const postW = Math.min(0.06, w * 0.1, d * 0.1);
      const postOffsetX = w / 2 - postW / 2;
      const postOffsetZ = d / 2 - postW / 2;
      const deckW = Math.max(0.05, w - postW * 0.4);
      const deckD = Math.max(0.05, d - postW * 0.4);

      return (
        <>
          {[
            [-postOffsetX, -postOffsetZ],
            [postOffsetX, -postOffsetZ],
            [-postOffsetX, postOffsetZ],
            [postOffsetX, postOffsetZ],
          ].map(([px, pz], idx) => (
            <mesh key={`post-${idx}`} position={[px, h / 2, pz]}>
              <boxGeometry args={[postW, h, postW]} />
              <meshStandardMaterial color="#475569" roughness={0.45} metalness={0.55} />
            </mesh>
          ))}

          {shelfYs.map((sy, idx) => {
            const level = idx + 1;
            const isHighlighted = highlightedSet.has(level);
            return (
              <mesh key={`deck-${level}`} position={[0, sy, 0]}>
                <boxGeometry args={[deckW, 0.03, deckD]} />
                {renderSurfaceMaterial('#3B82F6', isHighlighted, 0.5, 0.2)}
              </mesh>
            );
          })}
        </>
      );
    }

    if (unit.kind === 'shelf') {
      const panelT = Math.min(0.04, w * 0.08, d * 0.08);
      const innerW = Math.max(0.05, w - panelT * 2);
      const innerD = Math.max(0.05, d - panelT);

      return (
        <>
          <mesh position={[-(w / 2 - panelT / 2), h / 2, 0]}>
            <boxGeometry args={[panelT, h, d]} />
            <meshStandardMaterial color="#059669" roughness={0.65} metalness={0.1} />
          </mesh>
          <mesh position={[w / 2 - panelT / 2, h / 2, 0]}>
            <boxGeometry args={[panelT, h, d]} />
            <meshStandardMaterial color="#059669" roughness={0.65} metalness={0.1} />
          </mesh>
          <mesh position={[0, h / 2, -(d / 2 - panelT / 2)]}>
            <boxGeometry args={[innerW, h, panelT]} />
            <meshStandardMaterial color="#047857" roughness={0.7} metalness={0.1} />
          </mesh>

          {shelfYs.map((sy, idx) => {
            const level = idx + 1;
            const isHighlighted = highlightedSet.has(level);
            return (
              <mesh key={`shelf-${level}`} position={[0, sy, panelT / 2]}>
                <boxGeometry args={[innerW, 0.03, innerD]} />
                {renderSurfaceMaterial('#10B981', isHighlighted, 0.55, 0.15)}
              </mesh>
            );
          })}
        </>
      );
    }

    if (unit.kind === 'pallet') {
      const isHighlighted = highlightedSet.has(1);
      const runnerH = Math.max(0.03, h * 0.65);
      const slatH = Math.max(0.02, h - runnerH);
      const runnerW = Math.min(0.1, w * 0.14);
      const runnerOffsetX = w / 2 - runnerW / 2;
      const slatCount = 4;
      const slatD = (d / slatCount) * 0.72;

      return (
        <>
          {[-runnerOffsetX, 0, runnerOffsetX].map((rx, idx) => (
            <mesh key={`runner-${idx}`} position={[rx, runnerH / 2, 0]}>
              <boxGeometry args={[runnerW, runnerH, d]} />
              <meshStandardMaterial color="#92400E" roughness={0.85} metalness={0.05} />
            </mesh>
          ))}

          {Array.from({ length: slatCount }, (_, idx) => {
            const sz = ((idx / (slatCount - 1)) - 0.5) * (d - slatD);
            return (
              <mesh key={`slat-${idx}`} position={[0, runnerH + slatH / 2, sz]}>
                <boxGeometry args={[w, slatH, slatD]} />
                {renderSurfaceMaterial('#B45309', isHighlighted, 0.8, 0.05)}
              </mesh>
            );
          })}
        </>
      );
    }

    // 'bin': open-top container box with distinct upper rim
    const wallT = Math.min(0.04, w * 0.09, d * 0.09);
    const wallH = Math.max(0.06, h - wallT);
    const rimH = Math.min(0.05, h * 0.14);
    const rimT = wallT * 1.35;
    const isHighlighted = highlightedSet.has(1);

    return (
      <>
        <mesh position={[0, wallT / 2, 0]}>
          <boxGeometry args={[w, wallT, d]} />
          {renderSurfaceMaterial('#6D28D9', isHighlighted, 0.55, 0.1)}
        </mesh>
        <mesh position={[-(w / 2 - wallT / 2), wallT + wallH / 2, 0]}>
          <boxGeometry args={[wallT, wallH, d]} />
          <meshStandardMaterial color="#7C3AED" roughness={0.5} metalness={0.1} />
        </mesh>
        <mesh position={[w / 2 - wallT / 2, wallT + wallH / 2, 0]}>
          <boxGeometry args={[wallT, wallH, d]} />
          <meshStandardMaterial color="#7C3AED" roughness={0.5} metalness={0.1} />
        </mesh>
        <mesh position={[0, wallT + wallH / 2, -(d / 2 - wallT / 2)]}>
          <boxGeometry args={[w - wallT * 2, wallH, wallT]} />
          <meshStandardMaterial color="#7C3AED" roughness={0.5} metalness={0.1} />
        </mesh>
        <mesh position={[0, wallT + wallH / 2, d / 2 - wallT / 2]}>
          <boxGeometry args={[w - wallT * 2, wallH, wallT]} />
          <meshStandardMaterial color="#7C3AED" roughness={0.5} metalness={0.1} />
        </mesh>
        <mesh position={[0, h - rimH / 2, -(d / 2)]}>
          <boxGeometry args={[w + rimT, rimH, rimT]} />
          <meshStandardMaterial color={isHighlighted ? '#FBBF24' : '#A78BFA'} roughness={0.35} metalness={0.2} />
        </mesh>
        <mesh position={[0, h - rimH / 2, d / 2]}>
          <boxGeometry args={[w + rimT, rimH, rimT]} />
          <meshStandardMaterial color={isHighlighted ? '#FBBF24' : '#A78BFA'} roughness={0.35} metalness={0.2} />
        </mesh>
        <mesh position={[-(w / 2), h - rimH / 2, 0]}>
          <boxGeometry args={[rimT, rimH, d + rimT]} />
          <meshStandardMaterial color={isHighlighted ? '#FBBF24' : '#A78BFA'} roughness={0.35} metalness={0.2} />
        </mesh>
        <mesh position={[w / 2, h - rimH / 2, 0]}>
          <boxGeometry args={[rimT, rimH, d + rimT]} />
          <meshStandardMaterial color={isHighlighted ? '#FBBF24' : '#A78BFA'} roughness={0.35} metalness={0.2} />
        </mesh>
      </>
    );
  };

  const ringBorder = 0.035;
  const ringW = w + 0.14;
  const ringD = d + 0.14;

  return (
    <group
      position={[unit.position.x, 0, unit.position.z]}
      rotation={[0, rotationY, 0]}
      onClick={handleClick}
    >
      {renderStructure()}

      {cargoBoxes.map((box) => (
        <mesh key={box.key} position={box.position}>
          <boxGeometry args={box.size} />
          {box.highlighted ? (
            <PulsingStandardMaterial
              color="#FBBF24"
              emissiveColor="#FBBF24"
              baseIntensity={0.75}
              roughness={0.65}
              metalness={0.08}
            />
          ) : (
            <meshStandardMaterial color={box.color} roughness={0.65} metalness={0.08} />
          )}
        </mesh>
      ))}

      {selected && (
        <group position={[0, 0.012, 0]}>
          <mesh>
            <boxGeometry args={[ringW, 0.006, ringD]} />
            <meshStandardMaterial
              color="#38BDF8"
              emissive="#38BDF8"
              emissiveIntensity={0.35}
              transparent
              opacity={0.26}
              depthWrite={false}
            />
          </mesh>
          <mesh position={[0, 0.004, -ringD / 2]}>
            <boxGeometry args={[ringW + ringBorder, 0.01, ringBorder]} />
            <meshStandardMaterial color="#38BDF8" emissive="#38BDF8" emissiveIntensity={0.5} />
          </mesh>
          <mesh position={[0, 0.004, ringD / 2]}>
            <boxGeometry args={[ringW + ringBorder, 0.01, ringBorder]} />
            <meshStandardMaterial color="#38BDF8" emissive="#38BDF8" emissiveIntensity={0.5} />
          </mesh>
          <mesh position={[-ringW / 2, 0.004, 0]}>
            <boxGeometry args={[ringBorder, 0.01, ringD + ringBorder]} />
            <meshStandardMaterial color="#38BDF8" emissive="#38BDF8" emissiveIntensity={0.5} />
          </mesh>
          <mesh position={[ringW / 2, 0.004, 0]}>
            <boxGeometry args={[ringBorder, 0.01, ringD + ringBorder]} />
            <meshStandardMaterial color="#38BDF8" emissive="#38BDF8" emissiveIntensity={0.5} />
          </mesh>
        </group>
      )}
    </group>
  );
}
