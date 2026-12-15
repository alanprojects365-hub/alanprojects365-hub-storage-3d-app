/* eslint-disable react/no-unknown-property */
import { Canvas } from '@react-three/fiber';
import { useEffect, useMemo, useState } from 'react';
import { PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';

import type { InventoryItem, StorageRoom, StorageUnit } from '@/domain/storage';
import { OrbitCameraRig } from './OrbitCameraRig';
import { RoomEnvironment } from './RoomEnvironment';
import { StorageUnitMesh } from './StorageUnitMesh';

export type StorageCanvasProps = {
  room: StorageRoom;
  units: StorageUnit[];
  inventory: InventoryItem[];
  selectedUnitId: string | null;
  highlightedSlots: { unitId: string; shelfLevel: number }[];
  onSelectUnit: (unitId: string | null) => void;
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
const EMPTY_LEVELS: number[] = [];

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
    radius: Math.max(room.widthMeters, room.depthMeters) * 1.45,
  };
}

function createOrbitPanResponder(
  onOrbitDelta: (deltaX: number, deltaY: number) => void
) {
  let lastDx = 0;
  let lastDy = 0;

  return PanResponder.create({
    onStartShouldSetPanResponder: () => false,
    onMoveShouldSetPanResponder: (_evt, gestureState) =>
      Math.abs(gestureState.dx) > 4 || Math.abs(gestureState.dy) > 4,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: () => {
      lastDx = 0;
      lastDy = 0;
    },
    onPanResponderMove: (_evt, gestureState) => {
      const deltaX = gestureState.dx - lastDx;
      const deltaY = gestureState.dy - lastDy;
      lastDx = gestureState.dx;
      lastDy = gestureState.dy;
      onOrbitDelta(deltaX, deltaY);
    },
  });
}

/**
 * Cross-platform 3D Storage Builder viewport with SSR-safe client mount guard,
 * touch/mouse orbit PanResponder, and camera preset overlay controls.
 */
export function StorageCanvas({
  room,
  units,
  inventory,
  selectedUnitId,
  highlightedSlots,
  onSelectUnit,
}: StorageCanvasProps) {
  const mounted = useIsClientMounted();
  const [camera, setCamera] = useState<CameraState>(() => getDefaultCamera(room));

  const maxRadius = Math.max(room.widthMeters, room.depthMeters) * 3.5;
  const defaultRadius = Math.max(room.widthMeters, room.depthMeters) * 1.45;
  const targetY = Math.max(0.6, room.heightMeters * 0.35);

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
    const map = new Map<string, number[]>();
    for (const slot of highlightedSlots) {
      const list = map.get(slot.unitId);
      if (list) {
        if (!list.includes(slot.shelfLevel)) {
          list.push(slot.shelfLevel);
        }
      } else {
        map.set(slot.unitId, [slot.shelfLevel]);
      }
    }
    return map;
  }, [highlightedSlots]);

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

  return (
    <View style={styles.container} {...panResponder.panHandlers}>
      {mounted ? (
        <View style={styles.canvasFill}>
          <Canvas
            style={styles.canvasElement}
            camera={{ fov: 45, near: 0.1, far: 100, position: [5.5, 5.2, 6.2] }}
            dpr={[1, 2]}
            onPointerMissed={() => onSelectUnit(null)}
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
                highlightedShelfLevels={highlightedByUnitId.get(unit.id) ?? EMPTY_LEVELS}
                onSelect={onSelectUnit}
              />
            ))}
          </Canvas>
        </View>
      ) : (
        <View style={styles.placeholder} testID="storage-canvas-placeholder" />
      )}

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
});
