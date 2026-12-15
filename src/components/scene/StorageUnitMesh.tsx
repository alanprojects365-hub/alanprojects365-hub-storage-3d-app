/* eslint-disable react/no-unknown-property */
import { type ThreeEvent, useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';

import {
  EURO_PALLET_DEPTH,
  EURO_PALLET_HEIGHT,
  EURO_PALLET_WIDTH,
  EURO_RACK_BEAM_HEIGHTS,
  EURO_RACK_SLOT_OFFSETS_X,
  type InventoryItem,
  type StorageUnit,
  UNIT_PRESETS,
} from '@/domain/storage';
import { useStorageModelClone } from './ModelAssets';

export type SlotHighlight = {
  shelfLevel: number;
  palletSlot: number;
};

export type StorageUnitMeshProps = {
  unit: StorageUnit;
  items: InventoryItem[];
  selected: boolean;
  highlightedSlots: SlotHighlight[];
  onSelect: (unitId: string) => void;
  useGlbModels?: boolean;
  isDragging?: boolean;
  onPointerDownUnit?: (unitId: string) => void;
};

type OccupiedSlotEntry = {
  key: string;
  shelfLevel: number;
  palletSlot: number;
  slotX: number;
  deckY: number;
};

type HighlightVolumeSpec = {
  key: string;
  slotX: number;
  deckY: number;
  plateW: number;
  plateD: number;
  volumeH: number;
  volumeBottomOffset: number;
};

type PulsingStandardMaterialProps = {
  color: string;
  emissiveColor: string;
  baseIntensity: number;
  roughness: number;
  metalness: number;
  transparent?: boolean;
  opacity?: number;
  depthWrite?: boolean;
};

const DRAG_DIM_OPACITY = 0.45;
const PALLET_COL_XS = [-0.35, 0, 0.35] as const;
const PALLET_ROW_ZS = [-0.5275, 0, 0.5275] as const;
const PALLET_DECK_XS = [-0.34, -0.17, 0, 0.17, 0.34] as const;
const CARGO_XS = [-0.188, 0.188] as const;
const CARGO_ZS = [-0.2815, 0.2815] as const;
const CARGO_YS = [0.17725, 0.53775] as const;

function cloneGroupWithOpacity(source: THREE.Group, opacity: number): THREE.Group {
  const clone = source.clone(true);
  clone.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    if (Array.isArray(obj.material)) {
      obj.material = obj.material.map((mat) => {
        const clonedMat = mat.clone();
        clonedMat.transparent = true;
        clonedMat.opacity = opacity;
        return clonedMat;
      });
    } else if (obj.material) {
      const clonedMat = obj.material.clone();
      clonedMat.transparent = true;
      clonedMat.opacity = opacity;
      obj.material = clonedMat;
    }
  });
  return clone;
}

function disposeClonedGroupMaterials(group: THREE.Group | null): void {
  if (!group) return;
  group.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    if (Array.isArray(obj.material)) {
      for (const mat of obj.material) {
        mat.dispose();
      }
    } else if (obj.material) {
      obj.material.dispose();
    }
  });
}

function PulsingStandardMaterial({
  color,
  emissiveColor,
  baseIntensity,
  roughness,
  metalness,
  transparent = false,
  opacity = 1,
  depthWrite = true,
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
      transparent={transparent}
      opacity={opacity}
      depthWrite={depthWrite}
    />
  );
}

/** Returns the top deck Y height (meters) for a 1-based storage level. */
function getLevelDeckY(unit: StorageUnit, level: number): number {
  if (unit.kind === 'rack') {
    return EURO_RACK_BEAM_HEIGHTS[level - 1] ?? (level - 1) * 1.25;
  }
  if (unit.kind === 'floor-bay' || unit.kind === 'pallet') {
    return 0;
  }
  if (unit.kind === 'bin') {
    return 0.06;
  }
  const levels = Math.max(1, unit.shelfLevels);
  const minY = Math.min(0.16, unit.dimensions.y * 0.12);
  if (levels <= 1) {
    return minY;
  }
  const maxY = Math.max(minY + 0.1, unit.dimensions.y * 0.78);
  return minY + ((maxY - minY) * (level - 1)) / (levels - 1);
}

/** Returns the local X offset (meters) for a 1-based parallel slot on a level. */
function getSlotOffsetX(unit: StorageUnit, palletSlot: number): number {
  if (unit.slotsPerLevel === 3) {
    return EURO_RACK_SLOT_OFFSETS_X[palletSlot - 1] ?? 0;
  }
  if (unit.slotsPerLevel === 2) {
    return palletSlot === 1 ? -unit.dimensions.x * 0.24 : unit.dimensions.x * 0.24;
  }
  return 0;
}

function FloorLineOutline({
  position = [0, 0.004, 0],
  width,
  depth,
  lineWidth = 0.032,
  lineHeight = 0.008,
  color = '#FACC15',
  isDragging = false,
}: {
  position?: [number, number, number];
  width: number;
  depth: number;
  lineWidth?: number;
  lineHeight?: number;
  color?: string;
  isDragging?: boolean;
}) {
  const opacity = isDragging ? DRAG_DIM_OPACITY : 1;
  const innerD = Math.max(0.02, depth - lineWidth * 2);

  return (
    <group position={position}>
      <mesh position={[0, 0, -(depth / 2 - lineWidth / 2)]}>
        <boxGeometry args={[width, lineHeight, lineWidth]} />
        <meshStandardMaterial
          color={color}
          roughness={0.45}
          metalness={0.05}
          transparent={isDragging}
          opacity={opacity}
        />
      </mesh>
      <mesh position={[0, 0, depth / 2 - lineWidth / 2]}>
        <boxGeometry args={[width, lineHeight, lineWidth]} />
        <meshStandardMaterial
          color={color}
          roughness={0.45}
          metalness={0.05}
          transparent={isDragging}
          opacity={opacity}
        />
      </mesh>
      <mesh position={[-(width / 2 - lineWidth / 2), 0, 0]}>
        <boxGeometry args={[lineWidth, lineHeight, innerD]} />
        <meshStandardMaterial
          color={color}
          roughness={0.45}
          metalness={0.05}
          transparent={isDragging}
          opacity={opacity}
        />
      </mesh>
      <mesh position={[width / 2 - lineWidth / 2, 0, 0]}>
        <boxGeometry args={[lineWidth, lineHeight, innerD]} />
        <meshStandardMaterial
          color={color}
          roughness={0.45}
          metalness={0.05}
          transparent={isDragging}
          opacity={opacity}
        />
      </mesh>
    </group>
  );
}

/** Procedural 0.80m x 0.144m x 1.20m EPAL 1 Euro-pallet sitting flush at y=0. */
function ProceduralEuroPallet({
  position = [0, 0, 0],
  isDragging = false,
}: {
  position?: [number, number, number];
  isDragging?: boolean;
}) {
  const opacity = isDragging ? DRAG_DIM_OPACITY : 1;
  const runnerH = 0.022;
  const blockH = 0.078;
  const stringerH = 0.022;
  const deckH = EURO_PALLET_HEIGHT - (runnerH + blockH + stringerH);

  return (
    <group position={position}>
      {PALLET_COL_XS.map((rx, idx) => (
        <mesh key={`runner-${idx}`} position={[rx, runnerH / 2, 0]}>
          <boxGeometry args={[0.1, runnerH, EURO_PALLET_DEPTH]} />
          <meshStandardMaterial
            color="#A87239"
            roughness={0.8}
            metalness={0.02}
            transparent={isDragging}
            opacity={opacity}
          />
        </mesh>
      ))}

      {PALLET_COL_XS.map((rx, xi) =>
        PALLET_ROW_ZS.map((rz, zi) => (
          <mesh key={`block-${xi}-${zi}`} position={[rx, runnerH + blockH / 2, rz]}>
            <boxGeometry args={[0.1, blockH, 0.145]} />
            <meshStandardMaterial
              color="#8C5A2B"
              roughness={0.82}
              metalness={0.02}
              transparent={isDragging}
              opacity={opacity}
            />
          </mesh>
        ))
      )}

      {PALLET_ROW_ZS.map((rz, idx) => (
        <mesh key={`stringer-${idx}`} position={[0, runnerH + blockH + stringerH / 2, rz]}>
          <boxGeometry args={[EURO_PALLET_WIDTH, stringerH, 0.145]} />
          <meshStandardMaterial
            color="#A87239"
            roughness={0.8}
            metalness={0.02}
            transparent={isDragging}
            opacity={opacity}
          />
        </mesh>
      ))}

      {PALLET_DECK_XS.map((dx, idx) => (
        <mesh
          key={`deck-${idx}`}
          position={[dx, runnerH + blockH + stringerH + deckH / 2, 0]}
        >
          <boxGeometry args={[0.12, deckH, EURO_PALLET_DEPTH]} />
          <meshStandardMaterial
            color={idx % 2 === 0 ? '#C28B4E' : '#A87239'}
            roughness={0.78}
            metalness={0.02}
            transparent={isDragging}
            opacity={opacity}
          />
        </mesh>
      ))}
    </group>
  );
}

/** Procedural 0.74m x 0.72m x 1.12m stacked carton cargo load sitting flush at y=0. */
function ProceduralCargoStack({
  position = [0, 0, 0],
  scale = [1, 1, 1],
  isDragging = false,
}: {
  position?: [number, number, number];
  scale?: [number, number, number];
  isDragging?: boolean;
}) {
  const opacity = isDragging ? DRAG_DIM_OPACITY : 1;

  return (
    <group position={position} scale={scale}>
      {CARGO_YS.map((cy, yi) =>
        CARGO_ZS.map((cz, zi) =>
          CARGO_XS.map((cx, xi) => (
            <mesh key={`carton-${yi}-${zi}-${xi}`} position={[cx, cy, cz]}>
              <boxGeometry args={[0.364, 0.3545, 0.547]} />
              <meshStandardMaterial
                color={(xi + yi + zi) % 2 === 0 ? '#D4954E' : '#C2833E'}
                roughness={0.76}
                metalness={0.02}
                transparent={isDragging}
                opacity={opacity}
              />
            </mesh>
          ))
        )
      )}

      {CARGO_XS.map((cx, idx) => (
        <group key={`strap-${idx}`}>
          <mesh position={[cx, 0.7175, 0]}>
            <boxGeometry args={[0.022, 0.005, 1.12]} />
            <meshStandardMaterial
              color="#0F172A"
              roughness={0.42}
              metalness={0.15}
              transparent={isDragging}
              opacity={opacity}
            />
          </mesh>
          {([-1, 1] as const).map((sz) => (
            <mesh key={`strap-v-${sz}`} position={[cx, 0.36, sz * 0.5575]}>
              <boxGeometry args={[0.022, 0.72, 0.005]} />
              <meshStandardMaterial
                color="#0F172A"
                roughness={0.42}
                metalness={0.15}
                transparent={isDragging}
                opacity={opacity}
              />
            </mesh>
          ))}
        </group>
      ))}
    </group>
  );
}

/**
 * Renders a 3D Euro-standard storage unit (GLB model when loaded, with seamless
 * procedural fallback), EPAL 1 Euro-pallets & stacked cargo per occupied slot,
 * selection footprint, and slot-precise pulsing pick highlights.
 */
export function StorageUnitMesh({
  unit,
  items,
  selected,
  highlightedSlots,
  onSelect,
  useGlbModels = true,
  isDragging = false,
  onPointerDownUnit,
}: StorageUnitMeshProps) {
  const { x: w, y: h, z: d } = unit.dimensions;
  const levels = Math.max(1, unit.shelfLevels);
  const maxSlot = Math.max(1, unit.slotsPerLevel);
  const rotationY = (unit.rotationDeg * Math.PI) / 180;

  const unitModel = useStorageModelClone(unit.kind, useGlbModels);
  const palletModel = useStorageModelClone('pallet', useGlbModels);
  const toteModel = useStorageModelClone('tote', useGlbModels);

  const dimmedUnitModel = useMemo(() => {
    if (!unitModel || !useGlbModels || !isDragging) {
      return null;
    }
    return cloneGroupWithOpacity(unitModel, DRAG_DIM_OPACITY);
  }, [unitModel, useGlbModels, isDragging]);

  useEffect(() => {
    return () => {
      disposeClonedGroupMaterials(dimmedUnitModel);
    };
  }, [dimmedUnitModel]);

  const activeUnitModel = useGlbModels ? (isDragging ? dimmedUnitModel : unitModel) : null;

  const occupiedSlots = useMemo<OccupiedSlotEntry[]>(() => {
    const entries: OccupiedSlotEntry[] = [];
    const seen = new Set<string>();

    for (const item of items) {
      if (item.quantity <= 0) continue;
      const shelfLevel = Math.max(1, Math.min(levels, Math.round(item.shelfLevel)));
      const palletSlot = Math.max(1, Math.min(maxSlot, Math.round(item.palletSlot ?? 1)));
      const key = `${shelfLevel}:${palletSlot}`;
      if (seen.has(key)) continue;
      seen.add(key);

      entries.push({
        key,
        shelfLevel,
        palletSlot,
        slotX: getSlotOffsetX(unit, palletSlot),
        deckY: getLevelDeckY(unit, shelfLevel),
      });
    }

    return entries;
  }, [items, levels, maxSlot, unit]);

  const isRackOrFloorBay = unit.kind === 'rack' || unit.kind === 'floor-bay';

  const palletClones = useMemo(() => {
    if (!palletModel || !useGlbModels || !isRackOrFloorBay || occupiedSlots.length === 0) {
      return null;
    }
    return occupiedSlots.map(() =>
      isDragging ? cloneGroupWithOpacity(palletModel, DRAG_DIM_OPACITY) : palletModel.clone(true)
    );
  }, [palletModel, useGlbModels, isRackOrFloorBay, occupiedSlots, isDragging]);

  useEffect(() => {
    if (!palletClones || !isDragging) {
      return;
    }
    return () => {
      for (const clone of palletClones) {
        disposeClonedGroupMaterials(clone);
      }
    };
  }, [palletClones, isDragging]);

  const toteClones = useMemo(() => {
    if (!toteModel || !useGlbModels || occupiedSlots.length === 0) {
      return null;
    }
    return occupiedSlots.map(() =>
      isDragging ? cloneGroupWithOpacity(toteModel, DRAG_DIM_OPACITY) : toteModel.clone(true)
    );
  }, [toteModel, useGlbModels, occupiedSlots, isDragging]);

  useEffect(() => {
    if (!toteClones || !isDragging) {
      return;
    }
    return () => {
      for (const clone of toteClones) {
        disposeClonedGroupMaterials(clone);
      }
    };
  }, [toteClones, isDragging]);

  const highlightSpecs = useMemo<HighlightVolumeSpec[]>(() => {
    if (highlightedSlots.length === 0) {
      return [];
    }

    const specs: HighlightVolumeSpec[] = [];
    const seen = new Set<string>();

    for (const rawHighlight of highlightedSlots) {
      const shelfLevel = Math.max(1, Math.min(levels, Math.round(rawHighlight.shelfLevel)));
      const palletSlot = Math.max(1, Math.min(maxSlot, Math.round(rawHighlight.palletSlot ?? 1)));
      const key = `${shelfLevel}:${palletSlot}`;
      if (seen.has(key)) continue;
      seen.add(key);

      const slotX = getSlotOffsetX(unit, palletSlot);
      const deckY = getLevelDeckY(unit, shelfLevel);

      if (unit.kind === 'rack' || unit.kind === 'floor-bay' || unit.kind === 'pallet') {
        specs.push({
          key,
          slotX,
          deckY,
          plateW: EURO_PALLET_WIDTH + 0.04,
          plateD: EURO_PALLET_DEPTH + 0.04,
          volumeH: 0.92,
          volumeBottomOffset: 0,
        });
      } else if (unit.kind === 'shelf') {
        specs.push({
          key,
          slotX,
          deckY,
          plateW: Math.max(0.24, w * 0.44),
          plateD: Math.max(0.24, d - 0.08),
          volumeH: 0.42,
          volumeBottomOffset: 0.02,
        });
      } else {
        specs.push({
          key,
          slotX,
          deckY,
          plateW: w + 0.04,
          plateD: d + 0.04,
          volumeH: h,
          volumeBottomOffset: 0,
        });
      }
    }

    return specs;
  }, [highlightedSlots, levels, maxSlot, unit, w, h, d]);

  const presetDims = UNIT_PRESETS[unit.kind].dimensions;
  const preserveFlatHeight = unit.kind === 'pallet' || unit.kind === 'floor-bay';
  const modelScale: [number, number, number] = preserveFlatHeight
    ? [w / presetDims.x, 1, d / presetDims.z]
    : [w / presetDims.x, h / presetDims.y, d / presetDims.z];

  const handleClick = (event: ThreeEvent<MouseEvent>) => {
    event.stopPropagation();
    onSelect(unit.id);
  };

  const handlePointerDown = (event: ThreeEvent<PointerEvent>) => {
    if (!onPointerDownUnit) {
      return;
    }
    event.stopPropagation();
    onPointerDownUnit(unit.id);
  };

  const opacity = isDragging ? DRAG_DIM_OPACITY : 1;

  const renderSolidMaterial = (color: string, roughness: number, metalness: number) => (
    <meshStandardMaterial
      color={color}
      roughness={roughness}
      metalness={metalness}
      transparent={isDragging}
      opacity={opacity}
    />
  );

  const renderStructure = () => {
    if (unit.kind === 'pallet') {
      return (
        <>
          <FloorLineOutline
            position={[0, 0.004, 0]}
            width={EURO_PALLET_WIDTH + 0.04}
            depth={EURO_PALLET_DEPTH + 0.04}
            lineWidth={0.032}
            lineHeight={0.008}
            color="#FACC15"
            isDragging={isDragging}
          />
          {activeUnitModel !== null ? (
            <primitive object={activeUnitModel} scale={modelScale} />
          ) : (
            <ProceduralEuroPallet isDragging={isDragging} />
          )}
        </>
      );
    }

    if (activeUnitModel !== null) {
      return <primitive object={activeUnitModel} scale={modelScale} />;
    }

    if (unit.kind === 'rack') {
      const postW = 0.08;
      const postD = 0.07;
      const frameD = Math.min(1.1, d);
      const uprightX = w / 2 - postW / 2;
      const postZ = frameD / 2 - postD / 2;
      const beamSpan = Math.max(0.2, w - postW * 2);
      const beamH = 0.11;
      const beamD = 0.06;
      const beamZ = Math.min(0.5, frameD / 2 - beamD / 2);

      return (
        <>
          {(
            [
              [-uprightX, -postZ],
              [uprightX, -postZ],
              [-uprightX, postZ],
              [uprightX, postZ],
            ] as const
          ).map(([px, pz], idx) => (
            <mesh key={`post-${idx}`} position={[px, h / 2, pz]}>
              <boxGeometry args={[postW, h, postD]} />
              {renderSolidMaterial('#1E3A8A', 0.38, 0.6)}
            </mesh>
          ))}

          {([-uprightX, uprightX] as const).map((px, sideIdx) =>
            [0.25, 1.3, 2.55, 3.65].map((sy, barIdx) => (
              <mesh key={`strut-${sideIdx}-${barIdx}`} position={[px, sy, 0]}>
                <boxGeometry args={[0.036, 0.036, Math.max(0.1, frameD - postD * 2)]} />
                {renderSolidMaterial('#94A3B8', 0.35, 0.75)}
              </mesh>
            ))
          )}

          {EURO_RACK_SLOT_OFFSETS_X.map((sx, idx) => (
            <FloorLineOutline
              key={`ground-slot-${idx}`}
              position={[sx, 0.004, 0]}
              width={EURO_PALLET_WIDTH}
              depth={EURO_PALLET_DEPTH}
              lineWidth={0.032}
              lineHeight={0.008}
              color="#FACC15"
              isDragging={isDragging}
            />
          ))}

          {Array.from({ length: levels }, (_, idx) => idx + 1)
            .filter((level) => level > 1)
            .map((level) => {
              const deckY = getLevelDeckY(unit, level);
              const beamCenterY = deckY - beamH / 2;
              return (
                <group key={`beam-level-${level}`}>
                  {([-beamZ, beamZ] as const).map((bz, sideIdx) => (
                    <mesh key={`beam-${sideIdx}`} position={[0, beamCenterY, bz]}>
                      <boxGeometry args={[beamSpan, beamH, beamD]} />
                      {renderSolidMaterial('#EA580C', 0.42, 0.35)}
                    </mesh>
                  ))}
                  {EURO_RACK_SLOT_OFFSETS_X.map((sx, barIdx) => (
                    <mesh key={`support-${barIdx}`} position={[sx, deckY - 0.02, 0]}>
                      <boxGeometry args={[0.09, 0.04, beamZ * 2]} />
                      {renderSolidMaterial('#334155', 0.4, 0.65)}
                    </mesh>
                  ))}
                </group>
              );
            })}
        </>
      );
    }

    if (unit.kind === 'floor-bay') {
      const borderW = 0.05;
      const dividerW = 0.04;
      const innerD = Math.max(0.1, d - borderW * 2);

      return (
        <>
          <mesh position={[0, 0.003, 0]}>
            <boxGeometry args={[Math.max(0.1, w - borderW * 2), 0.006, innerD]} />
            {renderSolidMaterial('#1E293B', 0.85, 0.05)}
          </mesh>
          <FloorLineOutline
            position={[0, 0.006, 0]}
            width={w}
            depth={d}
            lineWidth={borderW}
            lineHeight={0.012}
            color="#FACC15"
            isDragging={isDragging}
          />
          {([-0.44, 0.44] as const).map((dx, idx) => (
            <mesh key={`divider-${idx}`} position={[dx, 0.006, 0]}>
              <boxGeometry args={[dividerW, 0.012, innerD]} />
              {renderSolidMaterial('#FACC15', 0.45, 0.05)}
            </mesh>
          ))}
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
            {renderSolidMaterial('#059669', 0.65, 0.1)}
          </mesh>
          <mesh position={[w / 2 - panelT / 2, h / 2, 0]}>
            <boxGeometry args={[panelT, h, d]} />
            {renderSolidMaterial('#059669', 0.65, 0.1)}
          </mesh>
          <mesh position={[0, h / 2, -(d / 2 - panelT / 2)]}>
            <boxGeometry args={[innerW, h, panelT]} />
            {renderSolidMaterial('#047857', 0.7, 0.1)}
          </mesh>

          {Array.from({ length: levels }, (_, idx) => idx + 1).map((level) => (
            <mesh
              key={`shelf-${level}`}
              position={[0, getLevelDeckY(unit, level), panelT / 2]}
            >
              <boxGeometry args={[innerW, 0.03, innerD]} />
              {renderSolidMaterial('#10B981', 0.55, 0.15)}
            </mesh>
          ))}
        </>
      );
    }

    // 'bin': open-top container box with distinct upper rim
    const wallT = Math.min(0.04, w * 0.09, d * 0.09);
    const wallH = Math.max(0.06, h - wallT);
    const rimH = Math.min(0.05, h * 0.14);
    const rimT = wallT * 1.35;

    return (
      <>
        <mesh position={[0, wallT / 2, 0]}>
          <boxGeometry args={[w, wallT, d]} />
          {renderSolidMaterial('#6D28D9', 0.55, 0.1)}
        </mesh>
        <mesh position={[-(w / 2 - wallT / 2), wallT + wallH / 2, 0]}>
          <boxGeometry args={[wallT, wallH, d]} />
          {renderSolidMaterial('#7C3AED', 0.5, 0.1)}
        </mesh>
        <mesh position={[w / 2 - wallT / 2, wallT + wallH / 2, 0]}>
          <boxGeometry args={[wallT, wallH, d]} />
          {renderSolidMaterial('#7C3AED', 0.5, 0.1)}
        </mesh>
        <mesh position={[0, wallT + wallH / 2, -(d / 2 - wallT / 2)]}>
          <boxGeometry args={[w - wallT * 2, wallH, wallT]} />
          {renderSolidMaterial('#7C3AED', 0.5, 0.1)}
        </mesh>
        <mesh position={[0, wallT + wallH / 2, d / 2 - wallT / 2]}>
          <boxGeometry args={[w - wallT * 2, wallH, wallT]} />
          {renderSolidMaterial('#7C3AED', 0.5, 0.1)}
        </mesh>
        <mesh position={[0, h - rimH / 2, -(d / 2)]}>
          <boxGeometry args={[w + rimT, rimH, rimT]} />
          {renderSolidMaterial('#A78BFA', 0.35, 0.2)}
        </mesh>
        <mesh position={[0, h - rimH / 2, d / 2]}>
          <boxGeometry args={[w + rimT, rimH, rimT]} />
          {renderSolidMaterial('#A78BFA', 0.35, 0.2)}
        </mesh>
        <mesh position={[-(w / 2), h - rimH / 2, 0]}>
          <boxGeometry args={[rimT, rimH, d + rimT]} />
          {renderSolidMaterial('#A78BFA', 0.35, 0.2)}
        </mesh>
        <mesh position={[w / 2, h - rimH / 2, 0]}>
          <boxGeometry args={[rimT, rimH, d + rimT]} />
          {renderSolidMaterial('#A78BFA', 0.35, 0.2)}
        </mesh>
      </>
    );
  };

  const renderOccupiedCargo = () =>
    occupiedSlots.map((slot, idx) => {
      const palletClone = palletClones?.[idx] ?? null;
      const toteClone = toteClones?.[idx] ?? null;

      if (isRackOrFloorBay) {
        return (
          <group key={`occupied-${slot.key}`}>
            {palletClone ? (
              <primitive
                object={palletClone}
                position={[slot.slotX, slot.deckY, 0]}
                scale={[1, 1, 1]}
              />
            ) : (
              <ProceduralEuroPallet
                position={[slot.slotX, slot.deckY, 0]}
                isDragging={isDragging}
              />
            )}

            {toteClone ? (
              <primitive
                object={toteClone}
                position={[slot.slotX, slot.deckY + EURO_PALLET_HEIGHT, 0]}
                scale={[1, 1, 1]}
              />
            ) : (
              <ProceduralCargoStack
                position={[slot.slotX, slot.deckY + EURO_PALLET_HEIGHT, 0]}
                scale={[1, 1, 1]}
                isDragging={isDragging}
              />
            )}
          </group>
        );
      }

      if (unit.kind === 'pallet') {
        return toteClone ? (
          <primitive
            key={`occupied-${slot.key}`}
            object={toteClone}
            position={[0, EURO_PALLET_HEIGHT, 0]}
            scale={[1, 1, 1]}
          />
        ) : (
          <ProceduralCargoStack
            key={`occupied-${slot.key}`}
            position={[0, EURO_PALLET_HEIGHT, 0]}
            scale={[1, 1, 1]}
            isDragging={isDragging}
          />
        );
      }

      const cargoScale: [number, number, number] =
        unit.kind === 'shelf' ? [0.55, 0.45, 0.45] : [0.65, 0.55, 0.4];
      const cargoPos: [number, number, number] = [slot.slotX, slot.deckY + 0.02, 0];

      return toteClone ? (
        <primitive
          key={`occupied-${slot.key}`}
          object={toteClone}
          position={cargoPos}
          scale={cargoScale}
        />
      ) : (
        <ProceduralCargoStack
          key={`occupied-${slot.key}`}
          position={cargoPos}
          scale={cargoScale}
          isDragging={isDragging}
        />
      );
    });

  const renderSlotHighlights = () =>
    highlightSpecs.map((spec) => (
      <group key={`highlight-${spec.key}`}>
        <mesh position={[spec.slotX, spec.deckY + 0.012, 0]}>
          <boxGeometry args={[spec.plateW, 0.024, spec.plateD]} />
          <PulsingStandardMaterial
            color="#FBBF24"
            emissiveColor="#FBBF24"
            baseIntensity={0.85}
            roughness={0.3}
            metalness={0.15}
            transparent
            opacity={isDragging ? 0.42 : 0.85}
          />
        </mesh>
        <mesh
          position={[spec.slotX, spec.deckY + spec.volumeBottomOffset + spec.volumeH / 2, 0]}
        >
          <boxGeometry args={[spec.plateW, spec.volumeH, spec.plateD]} />
          <PulsingStandardMaterial
            color="#FBBF24"
            emissiveColor="#FBBF24"
            baseIntensity={0.75}
            roughness={0.35}
            metalness={0.1}
            transparent
            opacity={isDragging ? 0.16 : 0.28}
            depthWrite={false}
          />
        </mesh>
      </group>
    ));

  const ringBorder = 0.035;
  const ringW = w + 0.14;
  const ringD = d + 0.14;

  return (
    <group
      position={[unit.position.x, isDragging ? 0.08 : 0, unit.position.z]}
      rotation={[0, rotationY, 0]}
      onClick={handleClick}
      onPointerDown={handlePointerDown}
    >
      {renderStructure()}
      {renderOccupiedCargo()}
      {renderSlotHighlights()}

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
