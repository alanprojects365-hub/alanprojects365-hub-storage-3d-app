/* eslint-disable react/no-unknown-property */
import { Canvas } from '@react-three/fiber';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';

import {
  type InventoryItem,
  type StorageRoom,
  type StorageUnit,
  placeUnitAtPosition,
  snapToGrid,
} from '@/domain/storage';
import { OrbitCameraRig } from './OrbitCameraRig';
import { RoomEnvironment } from './RoomEnvironment';
import { type SlotHighlight, StorageUnitMesh } from './StorageUnitMesh';

export type StorageCanvasProps = {
  room: StorageRoom;
  units: StorageUnit[];
  inventory: InventoryItem[];
  selectedUnitId: string | null;
  highlightedSlots: { unitId: string; shelfLevel: number; palletSlot?: number }[];
  onSelectUnit: (unitId: string | null) => void;
  onMoveUnit?: (unitId: string, targetX: number, targetZ: number) => boolean;
};

type InteractionMode = 'orbit' | 'drag';

type DragPreview = {
  unitId: string;
  snappedX: number;
  snappedZ: number;
  valid: boolean;
  reason?: 'out_of_bounds' | 'collision';
};

type CameraState = {
  azimuth: number;
  polar: number;
  radius: number;
};

const MIN_POLAR = 0.25;
const MAX_POLAR = 1.45;
const MIN_RADIUS = 2.5;
const EMPTY_ITEMS: InventoryItem[] = [];
const EMPTY_HIGHLIGHTS: SlotHighlight[] = [];
const NOOP_RAYCAST = () => {};

function useIsClientMounted(): boolean {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setMounted(true));
    return () => cancelAnimationFrame(frame);
  }, []);
  return mounted;
}

function clampPolar(polar: number): number {
  return Math.max(MIN_POLAR, Math.min(MAX_POLAR, polar));
}

function getDefaultCamera(room: StorageRoom): CameraState {
  return {
    azimuth: 0.72,
    polar: 1.05,
    radius: Math.max(room.widthMeters, room.depthMeters) * 1.35,
  };
}

function createOrbitPanResponder(
  onOrbitDelta: (deltaX: number, deltaY: number) => void
) {
  let lastDx = 0;
  let lastDy = 0;
  let orbitEnabled = true;

  const responder = PanResponder.create({
    onStartShouldSetPanResponder: () => false,
    onMoveShouldSetPanResponder: (_evt, gestureState) =>
      orbitEnabled && (Math.abs(gestureState.dx) > 4 || Math.abs(gestureState.dy) > 4),
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: () => {
      lastDx = 0;
      lastDy = 0;
    },
    onPanResponderMove: (_evt, gestureState) => {
      if (!orbitEnabled) {
        return;
      }
      const deltaX = gestureState.dx - lastDx;
      const deltaY = gestureState.dy - lastDy;
      lastDx = gestureState.dx;
      lastDy = gestureState.dy;
      onOrbitDelta(deltaX, deltaY);
    },
  });

  return {
    panHandlers: responder.panHandlers,
    setOrbitEnabled: (enabled: boolean) => {
      orbitEnabled = enabled;
    },
  };
}

/**
 * Cross-platform 3D Storage Builder viewport with SSR-safe client mount guard,
 * Orbit / Drag Unit interaction modes, GLB / Simple rendering toggle,
 * touch/mouse orbit PanResponder, and camera preset overlay controls.
 */
export function StorageCanvas({
  room,
  units,
  inventory,
  selectedUnitId,
  highlightedSlots,
  onSelectUnit,
  onMoveUnit,
}: StorageCanvasProps) {
  const mounted = useIsClientMounted();
  const [camera, setCamera] = useState<CameraState>(() => getDefaultCamera(room));
  const [interactionMode, setInteractionMode] = useState<InteractionMode>('orbit');
  const [useGlbModels, setUseGlbModels] = useState(true);
  const [dragPreview, setDragPreview] = useState<DragPreview | null>(null);

  const interactionModeRef = useRef<InteractionMode>(interactionMode);
  const dragPreviewRef = useRef<DragPreview | null>(dragPreview);

  const panResponder = useMemo(
    () =>
      createOrbitPanResponder((deltaX, deltaY) => {
        setCamera((prev) => ({
          ...prev,
          azimuth: prev.azimuth - deltaX * 0.008,
          polar: clampPolar(prev.polar - deltaY * 0.006),
        }));
      }),
    []
  );

  useEffect(() => {
    interactionModeRef.current = interactionMode;
    panResponder.setOrbitEnabled(interactionMode === 'orbit');
  }, [interactionMode, panResponder]);

  useEffect(() => {
    dragPreviewRef.current = dragPreview;
  }, [dragPreview]);

  const updateDragPreview = useCallback((next: DragPreview | null) => {
    dragPreviewRef.current = next;
    setDragPreview(next);
  }, []);

  const maxRadius = Math.max(room.widthMeters, room.depthMeters) * 3.5;
  const defaultRadius = Math.max(room.widthMeters, room.depthMeters) * 1.35;
  const targetY = Math.max(0.6, room.heightMeters * 0.35);

  const itemsByUnitId = useMemo(() => {
    const map = new Map<string, InventoryItem[]>();
    for (const item of inventory) {
      const list = map.get(item.unitId);
      if (list) {
        list.push(item);
      } else {
        map.set(item.unitId, [item]);
      }
    }
    return map;
  }, [inventory]);

  const highlightedByUnitId = useMemo(() => {
    const map = new Map<string, SlotHighlight[]>();
    for (const slot of highlightedSlots) {
      const palletSlot = slot.palletSlot ?? 1;
      const list = map.get(slot.unitId);
      if (list) {
        if (
          !list.some(
            (entry) => entry.shelfLevel === slot.shelfLevel && entry.palletSlot === palletSlot
          )
        ) {
          list.push({ shelfLevel: slot.shelfLevel, palletSlot });
        }
      } else {
        map.set(slot.unitId, [{ shelfLevel: slot.shelfLevel, palletSlot }]);
      }
    }
    return map;
  }, [highlightedSlots]);

  const draggedUnit = useMemo(() => {
    if (!dragPreview) return null;
    return units.find((u) => u.id === dragPreview.unitId) ?? null;
  }, [dragPreview, units]);

  const handleSelectMode = (nextMode: InteractionMode) => {
    interactionModeRef.current = nextMode;
    panResponder.setOrbitEnabled(nextMode === 'orbit');
    setInteractionMode(nextMode);
    if (nextMode !== 'drag') {
      updateDragPreview(null);
    }
  };

  const handlePointerDownUnit = useCallback(
    (unitId: string) => {
      if (interactionModeRef.current !== 'drag') {
        return;
      }
      const targetUnit = units.find((u) => u.id === unitId);
      if (!targetUnit) {
        return;
      }
      onSelectUnit(unitId);
      updateDragPreview({
        unitId,
        snappedX: snapToGrid(targetUnit.position.x, room.gridStepMeters),
        snappedZ: snapToGrid(targetUnit.position.z, room.gridStepMeters),
        valid: true,
      });
    },
    [units, room.gridStepMeters, onSelectUnit, updateDragPreview]
  );

  const commitDrag = useCallback(() => {
    const current = dragPreviewRef.current;
    if (!current) {
      return;
    }
    if (current.valid && onMoveUnit) {
      onMoveUnit(current.unitId, current.snappedX, current.snappedZ);
    }
    updateDragPreview(null);
  }, [onMoveUnit, updateDragPreview]);

  const setIsoPreset = () => {
    setCamera({ azimuth: 0.72, polar: 1.05, radius: defaultRadius });
  };

  const setFrontPreset = () => {
    setCamera({ azimuth: 0, polar: 1.25, radius: defaultRadius });
  };

  const setTopPreset = () => {
    setCamera({ azimuth: 0, polar: MIN_POLAR, radius: defaultRadius * 1.1 });
  };

  const zoomIn = () => {
    setCamera((prev) => ({
      ...prev,
      radius: Math.max(MIN_RADIUS, prev.radius * 0.82),
    }));
  };

  const zoomOut = () => {
    setCamera((prev) => ({
      ...prev,
      radius: Math.min(maxRadius, prev.radius * 1.22),
    }));
  };

  const ghostColor = dragPreview?.valid ? '#22C55E' : '#EF4444';
  const ghostBorderThickness = 0.04;

  const dragStatusText = useMemo(() => {
    if (!dragPreview) {
      return 'Drag any unit across the floor';
    }
    if (dragPreview.valid) {
      return `Drop at (${dragPreview.snappedX.toFixed(1)}, ${dragPreview.snappedZ.toFixed(1)}) — Valid`;
    }
    return dragPreview.reason === 'out_of_bounds'
      ? 'Blocked: out of bounds'
      : 'Blocked: collision';
  }, [dragPreview]);

  return (
    <View style={styles.container} {...panResponder.panHandlers}>
      {mounted ? (
        <View style={styles.canvasFill}>
          <Canvas
            style={styles.canvasElement}
            camera={{ fov: 45, near: 0.1, far: 150, position: [8, 7.5, 9] }}
            dpr={[1, 2]}
            onPointerMissed={() => {
              if (!dragPreviewRef.current) {
                onSelectUnit(null);
              }
            }}
          >
            <color attach="background" args={['#0F172A']} />
            <OrbitCameraRig
              azimuth={camera.azimuth}
              polar={camera.polar}
              radius={camera.radius}
              targetY={targetY}
            />
            <RoomEnvironment room={room} />
            {units.map((unit) => (
              <StorageUnitMesh
                key={unit.id}
                unit={unit}
                items={itemsByUnitId.get(unit.id) ?? EMPTY_ITEMS}
                selected={unit.id === selectedUnitId}
                highlightedSlots={highlightedByUnitId.get(unit.id) ?? EMPTY_HIGHLIGHTS}
                onSelect={onSelectUnit}
                useGlbModels={useGlbModels}
                isDragging={dragPreview?.unitId === unit.id}
                onPointerDownUnit={interactionMode === 'drag' ? handlePointerDownUnit : undefined}
              />
            ))}

            {dragPreview && draggedUnit && (
              <>
                <mesh
                  position={[0, 0.005, 0]}
                  rotation={[-Math.PI / 2, 0, 0]}
                  onPointerMove={(e) => {
                    e.stopPropagation();
                    const res = placeUnitAtPosition(
                      draggedUnit,
                      e.point.x,
                      e.point.z,
                      units,
                      room
                    );
                    updateDragPreview({
                      unitId: draggedUnit.id,
                      snappedX: res.ok ? res.unit.position.x : res.snappedPosition.x,
                      snappedZ: res.ok ? res.unit.position.z : res.snappedPosition.z,
                      valid: res.ok,
                      reason: res.ok ? undefined : res.reason,
                    });
                  }}
                  onPointerUp={(e) => {
                    e.stopPropagation();
                    commitDrag();
                  }}
                  onPointerOut={() => commitDrag()}
                >
                  <planeGeometry args={[room.widthMeters * 4, room.depthMeters * 4]} />
                  <meshBasicMaterial transparent opacity={0} depthWrite={false} />
                </mesh>

                <group
                  position={[dragPreview.snappedX, 0, dragPreview.snappedZ]}
                  rotation={[0, (draggedUnit.rotationDeg * Math.PI) / 180, 0]}
                >
                  <mesh
                    position={[0, draggedUnit.dimensions.y / 2, 0]}
                    raycast={NOOP_RAYCAST}
                  >
                    <boxGeometry
                      args={[
                        draggedUnit.dimensions.x,
                        draggedUnit.dimensions.y,
                        draggedUnit.dimensions.z,
                      ]}
                    />
                    <meshStandardMaterial
                      color={ghostColor}
                      emissive={ghostColor}
                      emissiveIntensity={0.35}
                      transparent
                      opacity={0.38}
                      depthWrite={false}
                    />
                  </mesh>

                  <group position={[0, 0.018, 0]}>
                    <mesh raycast={NOOP_RAYCAST}>
                      <boxGeometry
                        args={[
                          draggedUnit.dimensions.x + 0.06,
                          0.006,
                          draggedUnit.dimensions.z + 0.06,
                        ]}
                      />
                      <meshStandardMaterial
                        color={ghostColor}
                        emissive={ghostColor}
                        emissiveIntensity={0.45}
                        transparent
                        opacity={0.3}
                        depthWrite={false}
                      />
                    </mesh>
                    <mesh
                      position={[0, 0.004, -(draggedUnit.dimensions.z + 0.06) / 2]}
                      raycast={NOOP_RAYCAST}
                    >
                      <boxGeometry
                        args={[
                          draggedUnit.dimensions.x + 0.06 + ghostBorderThickness,
                          0.01,
                          ghostBorderThickness,
                        ]}
                      />
                      <meshStandardMaterial
                        color={ghostColor}
                        emissive={ghostColor}
                        emissiveIntensity={0.55}
                      />
                    </mesh>
                    <mesh
                      position={[0, 0.004, (draggedUnit.dimensions.z + 0.06) / 2]}
                      raycast={NOOP_RAYCAST}
                    >
                      <boxGeometry
                        args={[
                          draggedUnit.dimensions.x + 0.06 + ghostBorderThickness,
                          0.01,
                          ghostBorderThickness,
                        ]}
                      />
                      <meshStandardMaterial
                        color={ghostColor}
                        emissive={ghostColor}
                        emissiveIntensity={0.55}
                      />
                    </mesh>
                    <mesh
                      position={[-(draggedUnit.dimensions.x + 0.06) / 2, 0.004, 0]}
                      raycast={NOOP_RAYCAST}
                    >
                      <boxGeometry
                        args={[
                          ghostBorderThickness,
                          0.01,
                          draggedUnit.dimensions.z + 0.06 + ghostBorderThickness,
                        ]}
                      />
                      <meshStandardMaterial
                        color={ghostColor}
                        emissive={ghostColor}
                        emissiveIntensity={0.55}
                      />
                    </mesh>
                    <mesh
                      position={[(draggedUnit.dimensions.x + 0.06) / 2, 0.004, 0]}
                      raycast={NOOP_RAYCAST}
                    >
                      <boxGeometry
                        args={[
                          ghostBorderThickness,
                          0.01,
                          draggedUnit.dimensions.z + 0.06 + ghostBorderThickness,
                        ]}
                      />
                      <meshStandardMaterial
                        color={ghostColor}
                        emissive={ghostColor}
                        emissiveIntensity={0.55}
                      />
                    </mesh>
                  </group>
                </group>
              </>
            )}
          </Canvas>
        </View>
      ) : (
        <View style={styles.placeholder} testID="storage-canvas-placeholder" />
      )}

      <View style={styles.topLeftOverlay} pointerEvents="box-none">
        <View style={styles.modePillGroup}>
          <Pressable
            style={({ pressed }) => [
              styles.pillButton,
              interactionMode === 'orbit' && styles.pillButtonActive,
              pressed && styles.controlButtonPressed,
            ]}
            onPress={() => handleSelectMode('orbit')}
            accessibilityRole="button"
            accessibilityLabel="Orbit camera mode"
            testID="mode-orbit-btn"
          >
            <Text style={styles.controlText}>Orbit</Text>
          </Pressable>
          <Pressable
            style={({ pressed }) => [
              styles.pillButton,
              interactionMode === 'drag' && styles.pillButtonActive,
              pressed && styles.controlButtonPressed,
            ]}
            onPress={() => handleSelectMode('drag')}
            accessibilityRole="button"
            accessibilityLabel="Drag unit mode"
            testID="mode-drag-btn"
          >
            <Text style={styles.controlText}>Drag Unit</Text>
          </Pressable>
        </View>

        <Pressable
          style={({ pressed }) => [
            styles.controlButton,
            useGlbModels && styles.glbToggleActive,
            pressed && styles.controlButtonPressed,
          ]}
          onPress={() => setUseGlbModels((prev) => !prev)}
          accessibilityRole="button"
          accessibilityLabel={useGlbModels ? 'Switch to simple geometry' : 'Switch to GLB models'}
          testID="toggle-glb-btn"
        >
          <Text style={styles.controlText}>{useGlbModels ? 'GLB' : 'Simple'}</Text>
        </Pressable>
      </View>

      <View style={styles.controlsOverlay} pointerEvents="box-none">
        <Pressable
          style={({ pressed }) => [styles.controlButton, pressed && styles.controlButtonPressed]}
          onPress={setIsoPreset}
          accessibilityRole="button"
          accessibilityLabel="Isometric camera view"
          testID="camera-preset-iso"
        >
          <Text style={styles.controlText}>Iso</Text>
        </Pressable>
        <Pressable
          style={({ pressed }) => [styles.controlButton, pressed && styles.controlButtonPressed]}
          onPress={setFrontPreset}
          accessibilityRole="button"
          accessibilityLabel="Front camera view"
          testID="camera-preset-front"
        >
          <Text style={styles.controlText}>Front</Text>
        </Pressable>
        <Pressable
          style={({ pressed }) => [styles.controlButton, pressed && styles.controlButtonPressed]}
          onPress={setTopPreset}
          accessibilityRole="button"
          accessibilityLabel="Top camera view"
          testID="camera-preset-top"
        >
          <Text style={styles.controlText}>Top</Text>
        </Pressable>
        <Pressable
          style={({ pressed }) => [styles.controlButton, pressed && styles.controlButtonPressed]}
          onPress={zoomIn}
          accessibilityRole="button"
          accessibilityLabel="Zoom in"
          testID="camera-zoom-in"
        >
          <Text style={styles.controlText}>+</Text>
        </Pressable>
        <Pressable
          style={({ pressed }) => [styles.controlButton, pressed && styles.controlButtonPressed]}
          onPress={zoomOut}
          accessibilityRole="button"
          accessibilityLabel="Zoom out"
          testID="camera-zoom-out"
        >
          <Text style={styles.controlText}>-</Text>
        </Pressable>
      </View>

      {interactionMode === 'drag' && (
        <View
          style={[
            styles.statusPill,
            dragPreview && (dragPreview.valid ? styles.statusPillValid : styles.statusPillInvalid),
          ]}
          pointerEvents="none"
          testID="drag-status-pill"
        >
          <Text
            style={[
              styles.statusPillText,
              dragPreview &&
                (dragPreview.valid ? styles.statusTextValid : styles.statusTextInvalid),
            ]}
          >
            {dragStatusText}
          </Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    width: '100%',
    height: '100%',
    minHeight: 320,
    position: 'relative',
    backgroundColor: '#0F172A',
    overflow: 'hidden',
  },
  canvasFill: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  canvasElement: {
    width: '100%',
    height: '100%',
  },
  placeholder: {
    flex: 1,
    backgroundColor: '#0F172A',
  },
  topLeftOverlay: {
    position: 'absolute',
    top: 12,
    left: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  modePillGroup: {
    flexDirection: 'row',
    backgroundColor: 'rgba(15, 23, 42, 0.85)',
    borderWidth: 1,
    borderColor: '#334155',
    borderRadius: 8,
    padding: 2,
    gap: 2,
  },
  pillButton: {
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillButtonActive: {
    backgroundColor: '#2563EB',
  },
  glbToggleActive: {
    borderColor: '#38BDF8',
  },
  controlsOverlay: {
    position: 'absolute',
    top: 12,
    right: 12,
    flexDirection: 'row',
    gap: 6,
  },
  controlButton: {
    backgroundColor: 'rgba(15, 23, 42, 0.85)',
    borderWidth: 1,
    borderColor: '#334155',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    minWidth: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  controlButtonPressed: {
    backgroundColor: '#1E293B',
    borderColor: '#38BDF8',
  },
  controlText: {
    color: '#F8FAFC',
    fontSize: 12,
    fontWeight: '600',
  },
  statusPill: {
    position: 'absolute',
    bottom: 12,
    left: 12,
    backgroundColor: 'rgba(15, 23, 42, 0.88)',
    borderWidth: 1,
    borderColor: '#334155',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  statusPillValid: {
    borderColor: '#22C55E',
  },
  statusPillInvalid: {
    borderColor: '#EF4444',
  },
  statusPillText: {
    color: '#CBD5E1',
    fontSize: 12,
    fontWeight: '600',
  },
  statusTextValid: {
    color: '#4ADE80',
  },
  statusTextInvalid: {
    color: '#FCA5A5',
  },
});
