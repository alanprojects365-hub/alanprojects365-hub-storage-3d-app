import { useRouter } from 'expo-router';
import { useMemo, useState, useSyncExternalStore } from 'react';
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useColorScheme,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { StorageCanvas } from '@/components/scene/StorageCanvas';
import { BottomTabInset, Spacing } from '@/constants/theme';
import {
  formatSlotAddress,
  getHighlightedSlotsForOrder,
  UNIT_PRESETS,
  type StorageUnitKind,
} from '@/domain/storage';
import { useStorageStore } from '@/store/use-storage-store';

type RoomDimKey = 'widthMeters' | 'depthMeters' | 'heightMeters';

const UNIT_KIND_BUTTONS: {
  kind: StorageUnitKind;
  label: string;
  subtitle: string;
  testID: string;
  accent: string;
}[] = [
  {
    kind: 'rack',
    label: '+ Euro Rack',
    subtitle: '2.8×1.2m · 3×3',
    testID: 'add-rack-btn',
    accent: UNIT_PRESETS.rack.color,
  },
  {
    kind: 'floor-bay',
    label: '+ Floor 3-Bay',
    subtitle: '2.8×1.2m · Ground',
    testID: 'add-floor-bay-btn',
    accent: UNIT_PRESETS['floor-bay'].color,
  },
  {
    kind: 'pallet',
    label: '+ Euro Pallet',
    subtitle: '0.8×1.2m · Ground',
    testID: 'add-pallet-btn',
    accent: UNIT_PRESETS.pallet.color,
  },
  {
    kind: 'shelf',
    label: '+ Euro Shelf',
    subtitle: '1.6×0.8m',
    testID: 'add-shelf-btn',
    accent: UNIT_PRESETS.shelf.color,
  },
  {
    kind: 'bin',
    label: '+ Euro Bin',
    subtitle: '0.8×0.6m',
    testID: 'add-bin-btn',
    accent: UNIT_PRESETS.bin.color,
  },
];

const ROOM_DIMENSIONS: { key: RoomDimKey; label: string }[] = [
  { key: 'widthMeters', label: 'Width' },
  { key: 'depthMeters', label: 'Depth' },
  { key: 'heightMeters', label: 'Height' },
];

type Palette = {
  screenBg: string;
  panelBg: string;
  cardBg: string;
  subtleBg: string;
  border: string;
  text: string;
  textMuted: string;
  primaryBg: string;
  primaryText: string;
  dangerBg: string;
  dangerBorder: string;
  dangerText: string;
  pickBg: string;
  pickBorder: string;
  pickTitle: string;
  pickText: string;
  chipActiveBg: string;
  chipActiveBorder: string;
};

function getBuilderPalette(isDark: boolean): Palette {
  if (isDark) {
    return {
      screenBg: '#090D16',
      panelBg: '#0F172A',
      cardBg: '#162033',
      subtleBg: '#1E293B',
      border: '#293548',
      text: '#F8FAFC',
      textMuted: '#94A3B8',
      primaryBg: '#2563EB',
      primaryText: '#FFFFFF',
      dangerBg: 'rgba(239, 68, 68, 0.14)',
      dangerBorder: '#EF4444',
      dangerText: '#FCA5A5',
      pickBg: 'rgba(245, 158, 11, 0.14)',
      pickBorder: '#F59E0B',
      pickTitle: '#FCD34D',
      pickText: '#FEF3C7',
      chipActiveBg: 'rgba(59, 130, 246, 0.22)',
      chipActiveBorder: '#3B82F6',
    };
  }

  return {
    screenBg: '#F1F5F9',
    panelBg: '#F8FAFC',
    cardBg: '#FFFFFF',
    subtleBg: '#F1F5F9',
    border: '#CBD5E1',
    text: '#0F172A',
    textMuted: '#475569',
    primaryBg: '#2563EB',
    primaryText: '#FFFFFF',
    dangerBg: '#FEF2F2',
    dangerBorder: '#EF4444',
    dangerText: '#B91C1C',
    pickBg: '#FFFBEB',
    pickBorder: '#F59E0B',
    pickTitle: '#B45309',
    pickText: '#78350F',
    chipActiveBg: '#EFF6FF',
    chipActiveBorder: '#2563EB',
  };
}

function formatUnitCount(count: number): string {
  return `${count} ${count === 1 ? 'unit' : 'units'}`;
}

function formatRoomCount(count: number): string {
  return `${count} ${count === 1 ? 'room' : 'rooms'}`;
}

function subscribeWindowResize(onStoreChange: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener('resize', onStoreChange);
  return () => window.removeEventListener('resize', onStoreChange);
}

function getWebViewportWidth(): number {
  return typeof window !== 'undefined' ? window.innerWidth : 0;
}

function getServerViewportWidth(): number {
  return 0;
}

export default function StorageBuilderScreen() {
  const router = useRouter();
  const { width: nativeWidth } = useWindowDimensions();
  const webWidth = useSyncExternalStore(
    subscribeWindowResize,
    getWebViewportWidth,
    getServerViewportWidth
  );
  const isDark = useColorScheme() === 'dark';
  const palette = getBuilderPalette(isDark);
  const effectiveWidth = Platform.OS === 'web' ? webWidth : nativeWidth;
  const isWide = effectiveWidth >= 900;

  const rooms = useStorageStore((s) => s.rooms);
  const activeRoomId = useStorageStore((s) => s.activeRoomId);
  const room = useStorageStore((s) => s.room);
  const units = useStorageStore((s) => s.units);
  const inventory = useStorageStore((s) => s.inventory);
  const orders = useStorageStore((s) => s.orders);
  const selectedUnitId = useStorageStore((s) => s.selectedUnitId);
  const activePickOrderId = useStorageStore((s) => s.activePickOrderId);
  const lastError = useStorageStore((s) => s.lastError);

  const clearError = useStorageStore((s) => s.clearError);
  const selectUnit = useStorageStore((s) => s.selectUnit);
  const switchRoom = useStorageStore((s) => s.switchRoom);
  const createRoom = useStorageStore((s) => s.createRoom);
  const renameRoom = useStorageStore((s) => s.renameRoom);
  const deleteRoom = useStorageStore((s) => s.deleteRoom);
  const updateRoomDimensions = useStorageStore((s) => s.updateRoomDimensions);
  const addUnit = useStorageStore((s) => s.addUnit);
  const moveSelectedUnit = useStorageStore((s) => s.moveSelectedUnit);
  const moveUnitToPosition = useStorageStore((s) => s.moveUnitToPosition);
  const rotateSelectedUnit = useStorageStore((s) => s.rotateSelectedUnit);
  const removeUnit = useStorageStore((s) => s.removeUnit);
  const setActivePickOrder = useStorageStore((s) => s.setActivePickOrder);
  const completeOrder = useStorageStore((s) => s.completeOrder);
  const resetDemoData = useStorageStore((s) => s.resetDemoData);
  const clearRoom = useStorageStore((s) => s.clearRoom);

  const [isCreatingRoom, setIsCreatingRoom] = useState(false);
  const [newRoomName, setNewRoomName] = useState('');
  const [isRenamingRoom, setIsRenamingRoom] = useState(false);
  const [renameDraft, setRenameDraft] = useState('');

  const handleToggleCreateRoom = () => {
    setIsRenamingRoom(false);
    setIsCreatingRoom((prev) => {
      if (prev) {
        setNewRoomName('');
      }
      return !prev;
    });
  };

  const handleCreateRoom = () => {
    const created = createRoom(newRoomName);
    if (created) {
      setNewRoomName('');
      setIsCreatingRoom(false);
    }
  };

  const handleToggleRenameRoom = () => {
    setIsCreatingRoom(false);
    setIsRenamingRoom((prev) => {
      if (!prev) {
        setRenameDraft(room.name);
      }
      return !prev;
    });
  };

  const handleConfirmRenameRoom = () => {
    const ok = renameRoom(activeRoomId, renameDraft);
    if (ok) {
      setIsRenamingRoom(false);
    }
  };

  const handleSwitchRoom = (roomId: string) => {
    setIsRenamingRoom(false);
    switchRoom(roomId);
  };

  const handleDeleteActiveRoom = () => {
    setIsRenamingRoom(false);
    deleteRoom(activeRoomId);
  };

  const activePickOrder = useMemo(
    () => orders.find((o) => o.id === activePickOrderId && o.status !== 'completed'),
    [orders, activePickOrderId]
  );

  const highlightedSlots = useMemo(
    () => getHighlightedSlotsForOrder(activePickOrder, inventory),
    [activePickOrder, inventory]
  );

  const selectedUnit = useMemo(
    () => units.find((u) => u.id === selectedUnitId) ?? null,
    [units, selectedUnitId]
  );

  const selectedUnitItems = useMemo(() => {
    if (!selectedUnit) return [];
    return inventory.filter((item) => item.unitId === selectedUnit.id && item.quantity > 0);
  }, [inventory, selectedUnit]);

  const activePickTargets = useMemo(() => {
    if (!activePickOrder) return [];
    return activePickOrder.lines.map((line) => {
      const item = inventory.find((entry) => entry.id === line.itemId);
      const unit = item ? units.find((u) => u.id === item.unitId) : undefined;
      return {
        itemId: line.itemId,
        name: item?.name ?? line.itemId,
        quantity: line.quantityRequested,
        location: item
          ? formatSlotAddress(unit, item.shelfLevel, item.palletSlot ?? 1)
          : 'Unknown location',
      };
    });
  }, [activePickOrder, inventory, units]);

  const itemCountByUnitId = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of inventory) {
      if (item.quantity <= 0) continue;
      counts.set(item.unitId, (counts.get(item.unitId) ?? 0) + item.quantity);
    }
    return counts;
  }, [inventory]);

  const step = room.gridStepMeters;

  return (
    <SafeAreaView
      style={[styles.safeArea, { backgroundColor: palette.screenBg }]}
      edges={Platform.OS === 'web' ? [] : ['top']}>
      <View style={[styles.root, isWide ? styles.rootWide : styles.rootNarrow]}>
        <View style={isWide ? styles.canvasWide : styles.canvasNarrow}>
          <StorageCanvas
            room={room}
            units={units}
            inventory={inventory}
            selectedUnitId={selectedUnitId}
            highlightedSlots={highlightedSlots}
            onSelectUnit={selectUnit}
            onMoveUnit={moveUnitToPosition}
          />
        </View>

        <ScrollView
          style={[
            isWide ? styles.sidebarWide : styles.sidebarNarrow,
            { backgroundColor: palette.panelBg, borderColor: palette.border },
          ]}
          contentContainerStyle={[
            styles.sidebarContent,
            !isWide && { paddingBottom: BottomTabInset + Spacing.four },
          ]}>
          <View style={styles.headerBlock}>
            <Text style={[styles.screenTitle, { color: palette.text }]}>{room.name}</Text>
            <Text style={[styles.screenSubtitle, { color: palette.textMuted }]}>
              {room.widthMeters}m × {room.depthMeters}m × {room.heightMeters}m · Euro Grid {step}m
              {' '}(EPAL 0.8×1.2m)
            </Text>
          </View>

          <View
            style={[
              styles.card,
              { backgroundColor: palette.cardBg, borderColor: palette.border },
            ]}>
            <View style={styles.sectionHeader}>
              <View style={styles.roomsTitleGroup}>
                <Text style={[styles.sectionTitle, { color: palette.text }]}>Storage Rooms</Text>
                <View
                  style={[
                    styles.badge,
                    { backgroundColor: palette.subtleBg, borderColor: palette.border },
                  ]}>
                  <Text testID="room-count" style={[styles.badgeText, { color: palette.text }]}>
                    {formatRoomCount(rooms.length)}
                  </Text>
                </View>
              </View>

              <Pressable
                testID="add-room-btn"
                onPress={handleToggleCreateRoom}
                accessibilityRole="button"
                style={({ pressed }) => [
                  styles.secondarySmallBtn,
                  {
                    backgroundColor: isCreatingRoom ? palette.primaryBg : palette.subtleBg,
                    borderColor: isCreatingRoom ? palette.primaryBg : palette.border,
                  },
                  pressed && styles.pressed,
                ]}>
                <Text
                  style={[
                    styles.secondarySmallBtnText,
                    { color: isCreatingRoom ? palette.primaryText : palette.text },
                  ]}>
                  + New Room
                </Text>
              </Pressable>
            </View>

            <View style={styles.chipWrap}>
              {rooms.map((ws) => {
                const isActive = ws.room.id === activeRoomId;
                return (
                  <Pressable
                    key={ws.room.id}
                    testID={`room-chip-${ws.room.id}`}
                    onPress={() => handleSwitchRoom(ws.room.id)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: isActive }}
                    style={({ pressed }) => [
                      styles.roomChip,
                      {
                        backgroundColor: isActive ? palette.chipActiveBg : palette.subtleBg,
                        borderColor: isActive ? palette.chipActiveBorder : palette.border,
                      },
                      pressed && styles.pressed,
                    ]}>
                    <Text
                      style={[
                        styles.roomChipText,
                        { color: isActive ? palette.chipActiveBorder : palette.text },
                      ]}>
                      {ws.room.name} ({ws.units.length})
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {isCreatingRoom && (
              <View style={styles.inlineRoomForm}>
                <TextInput
                  testID="new-room-name-input"
                  value={newRoomName}
                  onChangeText={(value) => {
                    setNewRoomName(value);
                    if (lastError) clearError();
                  }}
                  placeholder="Workshop or Basement"
                  placeholderTextColor={palette.textMuted}
                  autoCapitalize="words"
                  style={[
                    styles.inlineInput,
                    {
                      backgroundColor: palette.subtleBg,
                      borderColor: palette.border,
                      color: palette.text,
                    },
                  ]}
                />
                <View style={styles.inlineFormActions}>
                  <Pressable
                    testID="confirm-add-room-btn"
                    onPress={handleCreateRoom}
                    accessibilityRole="button"
                    style={({ pressed }) => [
                      styles.inlinePrimaryBtn,
                      { backgroundColor: palette.primaryBg },
                      pressed && styles.pressed,
                    ]}>
                    <Text style={[styles.inlinePrimaryBtnText, { color: palette.primaryText }]}>
                      Create
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => {
                      setNewRoomName('');
                      setIsCreatingRoom(false);
                    }}
                    accessibilityRole="button"
                    style={({ pressed }) => [
                      styles.secondarySmallBtn,
                      { borderColor: palette.border },
                      pressed && styles.pressed,
                    ]}>
                    <Text style={[styles.secondarySmallBtnText, { color: palette.textMuted }]}>
                      Cancel
                    </Text>
                  </Pressable>
                </View>
              </View>
            )}

            <View style={styles.roomActionsRow}>
              <Pressable
                testID="rename-room-btn"
                onPress={handleToggleRenameRoom}
                accessibilityRole="button"
                style={({ pressed }) => [
                  styles.secondarySmallBtn,
                  {
                    backgroundColor: isRenamingRoom ? palette.chipActiveBg : 'transparent',
                    borderColor: isRenamingRoom ? palette.chipActiveBorder : palette.border,
                  },
                  pressed && styles.pressed,
                ]}>
                <Text
                  style={[
                    styles.secondarySmallBtnText,
                    { color: isRenamingRoom ? palette.chipActiveBorder : palette.textMuted },
                  ]}>
                  Rename
                </Text>
              </Pressable>

              {rooms.length > 1 && (
                <Pressable
                  testID="delete-room-btn"
                  onPress={handleDeleteActiveRoom}
                  accessibilityRole="button"
                  style={({ pressed }) => [
                    styles.secondarySmallBtn,
                    {
                      backgroundColor: palette.dangerBg,
                      borderColor: palette.dangerBorder,
                    },
                    pressed && styles.pressed,
                  ]}>
                  <Text style={[styles.secondarySmallBtnText, { color: palette.dangerText }]}>
                    Delete Room
                  </Text>
                </Pressable>
              )}
            </View>

            {isRenamingRoom && (
              <View style={styles.inlineRoomForm}>
                <TextInput
                  testID="rename-room-input"
                  value={renameDraft}
                  onChangeText={(value) => {
                    setRenameDraft(value);
                    if (lastError) clearError();
                  }}
                  placeholder="Room name"
                  placeholderTextColor={palette.textMuted}
                  autoCapitalize="words"
                  style={[
                    styles.inlineInput,
                    {
                      backgroundColor: palette.subtleBg,
                      borderColor: palette.border,
                      color: palette.text,
                    },
                  ]}
                />
                <View style={styles.inlineFormActions}>
                  <Pressable
                    testID="confirm-rename-room-btn"
                    onPress={handleConfirmRenameRoom}
                    accessibilityRole="button"
                    style={({ pressed }) => [
                      styles.inlinePrimaryBtn,
                      { backgroundColor: palette.primaryBg },
                      pressed && styles.pressed,
                    ]}>
                    <Text style={[styles.inlinePrimaryBtnText, { color: palette.primaryText }]}>
                      Save
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => setIsRenamingRoom(false)}
                    accessibilityRole="button"
                    style={({ pressed }) => [
                      styles.secondarySmallBtn,
                      { borderColor: palette.border },
                      pressed && styles.pressed,
                    ]}>
                    <Text style={[styles.secondarySmallBtnText, { color: palette.textMuted }]}>
                      Cancel
                    </Text>
                  </Pressable>
                </View>
              </View>
            )}
          </View>

          {activePickOrder && (
            <View
              testID="active-pick-banner"
              style={[
                styles.banner,
                { backgroundColor: palette.pickBg, borderColor: palette.pickBorder },
              ]}>
              <View style={styles.bannerHeader}>
                <Text style={[styles.bannerTitle, { color: palette.pickTitle }]}>
                  Picking {activePickOrder.reference}
                </Text>
                <Pressable
                  onPress={() => setActivePickOrder(null)}
                  accessibilityRole="button"
                  accessibilityLabel="Clear active pick"
                  style={({ pressed }) => [
                    styles.secondarySmallBtn,
                    { borderColor: palette.pickBorder },
                    pressed && styles.pressed,
                  ]}>
                  <Text style={[styles.secondarySmallBtnText, { color: palette.pickTitle }]}>
                    Clear
                  </Text>
                </Pressable>
              </View>

              <View style={styles.pickList}>
                {activePickTargets.map((target) => (
                  <Text key={target.itemId} style={[styles.pickLine, { color: palette.pickText }]}>
                    • {target.name} ×{target.quantity} ({target.location})
                  </Text>
                ))}
              </View>

              <Pressable
                testID="builder-confirm-pick-btn"
                onPress={() => completeOrder(activePickOrder.id)}
                accessibilityRole="button"
                style={({ pressed }) => [
                  styles.primaryBtn,
                  { backgroundColor: '#D97706' },
                  pressed && styles.pressed,
                ]}>
                <Text style={styles.primaryBtnText}>Confirm Pick</Text>
              </Pressable>
            </View>
          )}

          {lastError && (
            <View
              testID="builder-error-banner"
              style={[
                styles.banner,
                { backgroundColor: palette.dangerBg, borderColor: palette.dangerBorder },
              ]}>
              <View style={styles.errorRow}>
                <Text style={[styles.errorText, { color: palette.dangerText }]}>{lastError}</Text>
                <Pressable
                  onPress={clearError}
                  accessibilityRole="button"
                  accessibilityLabel="Dismiss error"
                  style={({ pressed }) => [
                    styles.secondarySmallBtn,
                    { borderColor: palette.dangerBorder },
                    pressed && styles.pressed,
                  ]}>
                  <Text style={[styles.secondarySmallBtnText, { color: palette.dangerText }]}>
                    Dismiss
                  </Text>
                </Pressable>
              </View>
            </View>
          )}

          <View
            style={[
              styles.card,
              { backgroundColor: palette.cardBg, borderColor: palette.border },
            ]}>
            <View style={styles.sectionHeader}>
              <Text style={[styles.sectionTitle, { color: palette.text }]}>Add Storage Unit</Text>
              <View
                style={[
                  styles.badge,
                  { backgroundColor: palette.subtleBg, borderColor: palette.border },
                ]}>
                <Text testID="unit-count" style={[styles.badgeText, { color: palette.text }]}>
                  {formatUnitCount(units.length)}
                </Text>
              </View>
            </View>

            <View style={styles.addGrid}>
              {UNIT_KIND_BUTTONS.map((btn) => (
                <Pressable
                  key={btn.kind}
                  testID={btn.testID}
                  onPress={() => addUnit(btn.kind)}
                  accessibilityRole="button"
                  style={({ pressed }) => [
                    styles.addUnitBtn,
                    { backgroundColor: palette.subtleBg, borderColor: palette.border },
                    pressed && styles.pressed,
                  ]}>
                  <View style={[styles.kindDot, { backgroundColor: btn.accent }]} />
                  <View style={styles.addUnitTextGroup}>
                    <Text style={[styles.addUnitText, { color: palette.text }]}>{btn.label}</Text>
                    <Text style={[styles.addUnitSubtext, { color: palette.textMuted }]}>
                      {btn.subtitle}
                    </Text>
                  </View>
                </Pressable>
              ))}
            </View>
          </View>

          <View
            style={[
              styles.card,
              { backgroundColor: palette.cardBg, borderColor: palette.border },
            ]}>
            {selectedUnit ? (
              <>
                <View style={styles.sectionHeader}>
                  <View style={styles.selectedTitleGroup}>
                    <Text
                      testID="selected-unit-label"
                      style={[styles.sectionTitle, { color: palette.text }]}>
                      {selectedUnit.label}
                    </Text>
                    <View
                      style={[
                        styles.kindPill,
                        {
                          backgroundColor: palette.subtleBg,
                          borderColor: UNIT_PRESETS[selectedUnit.kind].color,
                        },
                      ]}>
                      <Text style={[styles.kindPillText, { color: palette.text }]}>
                        {selectedUnit.kind}
                      </Text>
                    </View>
                  </View>

                  <Pressable
                    onPress={() => selectUnit(null)}
                    accessibilityRole="button"
                    style={({ pressed }) => [
                      styles.secondarySmallBtn,
                      { borderColor: palette.border },
                      pressed && styles.pressed,
                    ]}>
                    <Text style={[styles.secondarySmallBtnText, { color: palette.textMuted }]}>
                      Deselect
                    </Text>
                  </Pressable>
                </View>

                <View style={styles.metaRow}>
                  <View
                    style={[
                      styles.metaPill,
                      { backgroundColor: palette.subtleBg, borderColor: palette.border },
                    ]}>
                    <Text style={[styles.metaLabel, { color: palette.textMuted }]}>Position</Text>
                    <Text style={[styles.metaValue, { color: palette.text }]}>
                      ({selectedUnit.position.x}m, {selectedUnit.position.z}m)
                    </Text>
                  </View>
                  <View
                    style={[
                      styles.metaPill,
                      { backgroundColor: palette.subtleBg, borderColor: palette.border },
                    ]}>
                    <Text style={[styles.metaLabel, { color: palette.textMuted }]}>Rotation</Text>
                    <Text style={[styles.metaValue, { color: palette.text }]}>
                      {selectedUnit.rotationDeg}°
                    </Text>
                  </View>
                  <View
                    style={[
                      styles.metaPill,
                      { backgroundColor: palette.subtleBg, borderColor: palette.border },
                    ]}>
                    <Text style={[styles.metaLabel, { color: palette.textMuted }]}>Shelves</Text>
                    <Text style={[styles.metaValue, { color: palette.text }]}>
                      {selectedUnit.shelfLevels}
                    </Text>
                  </View>
                  <View
                    style={[
                      styles.metaPill,
                      { backgroundColor: palette.subtleBg, borderColor: palette.border },
                    ]}>
                    <Text style={[styles.metaLabel, { color: palette.textMuted }]}>Footprint</Text>
                    <Text style={[styles.metaValue, { color: palette.text }]}>
                      {selectedUnit.dimensions.x}×{selectedUnit.dimensions.z}m
                    </Text>
                  </View>
                  <View
                    style={[
                      styles.metaPill,
                      { backgroundColor: palette.subtleBg, borderColor: palette.border },
                    ]}>
                    <Text style={[styles.metaLabel, { color: palette.textMuted }]}>
                      Euro Capacity
                    </Text>
                    <Text style={[styles.metaValue, { color: palette.text }]}>
                      {selectedUnit.shelfLevels}×{selectedUnit.slotsPerLevel} (
                      {selectedUnit.shelfLevels * selectedUnit.slotsPerLevel} places)
                    </Text>
                  </View>
                </View>

                <View style={styles.dpadSection}>
                  <Text style={[styles.subLabel, { color: palette.textMuted }]}>
                    Nudge on Grid ({step}m)
                  </Text>
                  <View style={styles.dpad}>
                    <Pressable
                      testID="nudge-up-btn"
                      onPress={() => moveSelectedUnit(0, -step)}
                      accessibilityRole="button"
                      accessibilityLabel="Move unit up"
                      style={({ pressed }) => [
                        styles.dpadBtn,
                        { backgroundColor: palette.subtleBg, borderColor: palette.border },
                        pressed && styles.pressed,
                      ]}>
                      <Text style={[styles.dpadBtnText, { color: palette.text }]}>↑</Text>
                    </Pressable>

                    <View style={styles.dpadMiddleRow}>
                      <Pressable
                        testID="nudge-left-btn"
                        onPress={() => moveSelectedUnit(-step, 0)}
                        accessibilityRole="button"
                        accessibilityLabel="Move unit left"
                        style={({ pressed }) => [
                          styles.dpadBtn,
                          { backgroundColor: palette.subtleBg, borderColor: palette.border },
                          pressed && styles.pressed,
                        ]}>
                        <Text style={[styles.dpadBtnText, { color: palette.text }]}>←</Text>
                      </Pressable>

                      <View style={styles.dpadCenter}>
                        <Text style={[styles.dpadCenterText, { color: palette.textMuted }]}>
                          {step}m
                        </Text>
                      </View>

                      <Pressable
                        testID="nudge-right-btn"
                        onPress={() => moveSelectedUnit(step, 0)}
                        accessibilityRole="button"
                        accessibilityLabel="Move unit right"
                        style={({ pressed }) => [
                          styles.dpadBtn,
                          { backgroundColor: palette.subtleBg, borderColor: palette.border },
                          pressed && styles.pressed,
                        ]}>
                        <Text style={[styles.dpadBtnText, { color: palette.text }]}>→</Text>
                      </Pressable>
                    </View>

                    <Pressable
                      testID="nudge-down-btn"
                      onPress={() => moveSelectedUnit(0, step)}
                      accessibilityRole="button"
                      accessibilityLabel="Move unit down"
                      style={({ pressed }) => [
                        styles.dpadBtn,
                        { backgroundColor: palette.subtleBg, borderColor: palette.border },
                        pressed && styles.pressed,
                      ]}>
                      <Text style={[styles.dpadBtnText, { color: palette.text }]}>↓</Text>
                    </Pressable>
                  </View>
                </View>

                <View style={styles.unitActionsRow}>
                  <Pressable
                    testID="rotate-unit-btn"
                    onPress={rotateSelectedUnit}
                    accessibilityRole="button"
                    style={({ pressed }) => [
                      styles.actionBtn,
                      { backgroundColor: palette.subtleBg, borderColor: palette.border },
                      pressed && styles.pressed,
                    ]}>
                    <Text style={[styles.actionBtnText, { color: palette.text }]}>Rotate 90°</Text>
                  </Pressable>

                  <Pressable
                    testID="check-in-here-btn"
                    onPress={() => router.push('/check-in')}
                    accessibilityRole="button"
                    style={({ pressed }) => [
                      styles.actionBtn,
                      { backgroundColor: palette.primaryBg, borderColor: palette.primaryBg },
                      pressed && styles.pressed,
                    ]}>
                    <Text style={[styles.actionBtnText, { color: palette.primaryText }]}>
                      Check In Here
                    </Text>
                  </Pressable>

                  <Pressable
                    testID="delete-unit-btn"
                    onPress={() => removeUnit(selectedUnit.id)}
                    accessibilityRole="button"
                    style={({ pressed }) => [
                      styles.actionBtn,
                      { backgroundColor: palette.dangerBg, borderColor: palette.dangerBorder },
                      pressed && styles.pressed,
                    ]}>
                    <Text style={[styles.actionBtnText, { color: palette.dangerText }]}>Delete</Text>
                  </Pressable>
                </View>

                <View style={styles.storedItemsBlock}>
                  <Text style={[styles.subLabel, { color: palette.textMuted }]}>
                    Stored Items ({selectedUnitItems.length})
                  </Text>
                  {selectedUnitItems.length === 0 ? (
                    <Text style={[styles.emptyText, { color: palette.textMuted }]}>
                      No items stored on this unit.
                    </Text>
                  ) : (
                    selectedUnitItems.map((item) => (
                      <View
                        key={item.id}
                        style={[
                          styles.storedItemRow,
                          { backgroundColor: palette.subtleBg, borderColor: palette.border },
                        ]}>
                        <View style={styles.storedItemInfo}>
                          <Text style={[styles.storedItemName, { color: palette.text }]}>
                            {item.name}
                          </Text>
                          <Text style={[styles.storedItemMeta, { color: palette.textMuted }]}>
                            {item.sku} ·{' '}
                            {formatSlotAddress(selectedUnit, item.shelfLevel, item.palletSlot ?? 1)}
                          </Text>
                        </View>
                        <Text style={[styles.storedItemQty, { color: palette.text }]}>
                          ×{item.quantity}
                        </Text>
                      </View>
                    ))
                  )}
                </View>
              </>
            ) : (
              <>
                <View style={styles.sectionHeader}>
                  <Text style={[styles.sectionTitle, { color: palette.text }]}>Placed Units</Text>
                  <Text style={[styles.helperText, { color: palette.textMuted }]}>
                    Tap 3D mesh or chip
                  </Text>
                </View>
                {units.length === 0 ? (
                  <Text style={[styles.emptyText, { color: palette.textMuted }]}>
                    Room is empty. Add a Rack, Shelf, Pallet, or Bin above.
                  </Text>
                ) : (
                  <View style={styles.chipWrap}>
                    {units.map((unit) => {
                      const totalQty = itemCountByUnitId.get(unit.id) ?? 0;
                      return (
                        <Pressable
                          key={unit.id}
                          onPress={() => selectUnit(unit.id)}
                          accessibilityRole="button"
                          style={({ pressed }) => [
                            styles.unitChip,
                            { backgroundColor: palette.subtleBg, borderColor: palette.border },
                            pressed && styles.pressed,
                          ]}>
                          <View
                            style={[
                              styles.kindDot,
                              { backgroundColor: UNIT_PRESETS[unit.kind].color },
                            ]}
                          />
                          <Text style={[styles.unitChipText, { color: palette.text }]}>
                            {unit.label}
                          </Text>
                          {totalQty > 0 && (
                            <Text style={[styles.unitChipQty, { color: palette.textMuted }]}>
                              ({totalQty})
                            </Text>
                          )}
                        </Pressable>
                      );
                    })}
                  </View>
                )}
              </>
            )}
          </View>

          <View
            style={[
              styles.card,
              { backgroundColor: palette.cardBg, borderColor: palette.border },
            ]}>
            <Text style={[styles.sectionTitle, { color: palette.text }]}>
              Room Dimensions & Actions
            </Text>

            <View style={styles.dimensionsList}>
              {ROOM_DIMENSIONS.map(({ key, label }) => {
                const value = room[key];
                return (
                  <View
                    key={key}
                    style={[
                      styles.dimensionRow,
                      { backgroundColor: palette.subtleBg, borderColor: palette.border },
                    ]}>
                    <Text style={[styles.dimensionLabel, { color: palette.text }]}>{label}</Text>
                    <View style={styles.stepperGroup}>
                      <Pressable
                        onPress={() => updateRoomDimensions({ [key]: value - 1 })}
                        accessibilityRole="button"
                        accessibilityLabel={`Decrease ${label}`}
                        style={({ pressed }) => [
                          styles.stepperBtn,
                          { backgroundColor: palette.cardBg, borderColor: palette.border },
                          pressed && styles.pressed,
                        ]}>
                        <Text style={[styles.stepperBtnText, { color: palette.text }]}>-</Text>
                      </Pressable>

                      <Text style={[styles.dimensionValue, { color: palette.text }]}>{value}m</Text>

                      <Pressable
                        onPress={() => updateRoomDimensions({ [key]: value + 1 })}
                        accessibilityRole="button"
                        accessibilityLabel={`Increase ${label}`}
                        style={({ pressed }) => [
                          styles.stepperBtn,
                          { backgroundColor: palette.cardBg, borderColor: palette.border },
                          pressed && styles.pressed,
                        ]}>
                        <Text style={[styles.stepperBtnText, { color: palette.text }]}>+</Text>
                      </Pressable>
                    </View>
                  </View>
                );
              })}
            </View>

            <View style={styles.quickActionsRow}>
              <Pressable
                testID="reset-demo-btn"
                onPress={resetDemoData}
                accessibilityRole="button"
                style={({ pressed }) => [
                  styles.quickActionBtn,
                  { backgroundColor: palette.subtleBg, borderColor: palette.border },
                  pressed && styles.pressed,
                ]}>
                <Text style={[styles.quickActionText, { color: palette.text }]}>Reset Demo</Text>
              </Pressable>

              <Pressable
                testID="clear-room-btn"
                onPress={clearRoom}
                accessibilityRole="button"
                style={({ pressed }) => [
                  styles.quickActionBtn,
                  { backgroundColor: palette.dangerBg, borderColor: palette.dangerBorder },
                  pressed && styles.pressed,
                ]}>
                <Text style={[styles.quickActionText, { color: palette.dangerText }]}>
                  Clear Room
                </Text>
              </Pressable>
            </View>
          </View>
        </ScrollView>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  root: {
    flex: 1,
  },
  rootWide: {
    flexDirection: 'row',
  },
  rootNarrow: {
    flexDirection: 'column',
  },
  canvasWide: {
    flex: 1.6,
    height: '100%',
  },
  canvasNarrow: {
    height: 360,
    width: '100%',
  },
  sidebarWide: {
    width: 360,
    maxWidth: 360,
    flexGrow: 0,
    flexShrink: 0,
    borderLeftWidth: 1,
  },
  sidebarNarrow: {
    flex: 1,
    borderTopWidth: 1,
  },
  sidebarContent: {
    padding: Spacing.three,
    gap: Spacing.three,
  },
  headerBlock: {
    gap: 2,
  },
  screenTitle: {
    fontSize: 20,
    fontWeight: '700',
    letterSpacing: -0.3,
  },
  screenSubtitle: {
    fontSize: 13,
    fontWeight: '500',
  },
  banner: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    gap: 8,
  },
  bannerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  bannerTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  pickList: {
    gap: 4,
  },
  pickLine: {
    fontSize: 13,
    fontWeight: '500',
  },
  errorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  errorText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
  },
  card: {
    borderWidth: 1,
    borderRadius: 14,
    padding: 14,
    gap: 12,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  roomsTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 1,
  },
  roomChip: {
    minHeight: 32,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  roomChipText: {
    fontSize: 12,
    fontWeight: '700',
  },
  roomActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  inlineRoomForm: {
    gap: 8,
  },
  inlineInput: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 13,
  },
  inlineFormActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  inlinePrimaryBtn: {
    minHeight: 30,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inlinePrimaryBtnText: {
    fontSize: 12,
    fontWeight: '700',
  },
  helperText: {
    fontSize: 12,
    fontWeight: '500',
  },
  badge: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  badgeText: {
    fontSize: 12,
    fontWeight: '600',
  },
  addGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  addUnitBtn: {
    width: '48%',
    minHeight: 40,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  kindDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  addUnitTextGroup: {
    flex: 1,
    gap: 1,
  },
  addUnitText: {
    fontSize: 13,
    fontWeight: '600',
  },
  addUnitSubtext: {
    fontSize: 11,
    fontWeight: '500',
  },
  selectedTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 1,
  },
  kindPill: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  kindPillText: {
    fontSize: 11,
    fontWeight: '600',
    textTransform: 'capitalize',
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  metaPill: {
    minWidth: '30%',
    flexGrow: 1,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 6,
    gap: 2,
  },
  metaLabel: {
    fontSize: 11,
    fontWeight: '500',
  },
  metaValue: {
    fontSize: 12,
    fontWeight: '700',
  },
  dpadSection: {
    gap: 8,
    alignItems: 'center',
  },
  subLabel: {
    alignSelf: 'flex-start',
    fontSize: 12,
    fontWeight: '600',
  },
  dpad: {
    alignItems: 'center',
    gap: 6,
  },
  dpadMiddleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  dpadBtn: {
    width: 44,
    height: 40,
    borderWidth: 1,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dpadBtnText: {
    fontSize: 18,
    fontWeight: '700',
  },
  dpadCenter: {
    width: 44,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dpadCenterText: {
    fontSize: 12,
    fontWeight: '600',
  },
  unitActionsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  actionBtn: {
    flex: 1,
    minHeight: 38,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionBtnText: {
    fontSize: 12,
    fontWeight: '700',
    textAlign: 'center',
  },
  storedItemsBlock: {
    gap: 8,
  },
  emptyText: {
    fontSize: 13,
  },
  storedItemRow: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  storedItemInfo: {
    flex: 1,
    gap: 2,
  },
  storedItemName: {
    fontSize: 13,
    fontWeight: '600',
  },
  storedItemMeta: {
    fontSize: 12,
  },
  storedItemQty: {
    fontSize: 14,
    fontWeight: '700',
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  unitChip: {
    minHeight: 36,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  unitChipText: {
    fontSize: 13,
    fontWeight: '600',
  },
  unitChipQty: {
    fontSize: 12,
    fontWeight: '500',
  },
  dimensionsList: {
    gap: 8,
  },
  dimensionRow: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  dimensionLabel: {
    fontSize: 14,
    fontWeight: '600',
  },
  stepperGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  stepperBtn: {
    width: 34,
    height: 34,
    borderWidth: 1,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperBtnText: {
    fontSize: 16,
    fontWeight: '700',
  },
  dimensionValue: {
    minWidth: 36,
    textAlign: 'center',
    fontSize: 14,
    fontWeight: '700',
  },
  quickActionsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  quickActionBtn: {
    flex: 1,
    minHeight: 40,
    borderWidth: 1,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickActionText: {
    fontSize: 13,
    fontWeight: '700',
  },
  primaryBtn: {
    minHeight: 40,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  primaryBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  secondarySmallBtn: {
    minHeight: 30,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondarySmallBtnText: {
    fontSize: 12,
    fontWeight: '600',
  },
  pressed: {
    opacity: 0.75,
  },
});
