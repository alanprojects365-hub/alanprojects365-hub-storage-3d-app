import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera';
import { useMemo, useRef, useState } from 'react';
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useColorScheme,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BottomTabInset, Colors, Spacing } from '@/constants/theme';
import { formatSlotAddress } from '@/domain/storage';
import { useStorageStore } from '@/store/use-storage-store';

const SIMULATED_QR_PAYLOAD = 'QR-CAMP-09|Camping Tent Bag';

function parseBarcodePayload(raw: string): { sku: string; name?: string } {
  const trimmed = raw.trim();
  const separatorIndex = trimmed.indexOf('|');
  if (separatorIndex === -1) {
    return { sku: trimmed };
  }
  const sku = trimmed.slice(0, separatorIndex).trim();
  const name = trimmed.slice(separatorIndex + 1).trim();
  return name ? { sku, name } : { sku };
}

export default function CheckInScreen() {
  const scheme = useColorScheme();
  const isDark = scheme === 'dark';
  const colors = Colors[isDark ? 'dark' : 'light'];

  const room = useStorageStore((state) => state.room);
  const units = useStorageStore((state) => state.units);
  const inventory = useStorageStore((state) => state.inventory);
  const selectedUnitId = useStorageStore((state) => state.selectedUnitId);
  const lastError = useStorageStore((state) => state.lastError);
  const checkIn = useStorageStore((state) => state.checkIn);
  const clearError = useStorageStore((state) => state.clearError);

  const [sku, setSku] = useState('');
  const [name, setName] = useState('');
  const [qtyText, setQtyText] = useState('1');
  const [unitOverride, setUnitOverride] = useState<{
    unitId: string;
    syncedSelectedId: string | null;
  } | null>(null);
  const [shelfLevel, setShelfLevel] = useState<number>(1);
  const [palletSlot, setPalletSlot] = useState<number>(1);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [scanNotice, setScanNotice] = useState<string | null>(null);

  const [cameraPermission, requestCameraPermission] = useCameraPermissions();
  const scanLockedRef = useRef(false);

  const targetUnit = useMemo(() => {
    if (unitOverride && unitOverride.syncedSelectedId === selectedUnitId) {
      const overrideMatch = units.find((unit) => unit.id === unitOverride.unitId);
      if (overrideMatch) {
        return overrideMatch;
      }
    }
    if (selectedUnitId) {
      const selectedMatch = units.find((unit) => unit.id === selectedUnitId);
      if (selectedMatch) {
        return selectedMatch;
      }
    }
    return units[0];
  }, [unitOverride, selectedUnitId, units]);

  const targetUnitId = targetUnit?.id ?? '';
  const maxShelfLevels = targetUnit?.shelfLevels ?? 1;
  const maxSlotsPerLevel = targetUnit?.slotsPerLevel ?? 1;
  const clampedShelfLevel = Math.min(Math.max(1, shelfLevel), maxShelfLevels);
  const clampedPalletSlot = Math.min(Math.max(1, palletSlot), maxSlotsPerLevel);

  const unitById = useMemo(() => {
    return new Map(units.map((unit) => [unit.id, unit]));
  }, [units]);

  const filteredInventory = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) {
      return inventory;
    }
    return inventory.filter(
      (item) =>
        item.sku.toLowerCase().includes(query) || item.name.toLowerCase().includes(query)
    );
  }, [inventory, searchQuery]);

  const totalUnitsCount = useMemo(
    () => filteredInventory.reduce((sum, item) => sum + item.quantity, 0),
    [filteredInventory]
  );

  const borderColor = isDark ? '#32353B' : '#DCDFE5';
  const inputBg = isDark ? '#16181B' : '#FFFFFF';
  const accentColor = '#2563EB';
  const successBg = isDark ? '#123524' : '#DCFCE7';
  const successBorder = isDark ? '#22C55E' : '#16A34A';
  const successText = isDark ? '#86EFAC' : '#166534';
  const errorBg = isDark ? '#3B1619' : '#FEE2E2';
  const errorBorder = isDark ? '#EF4444' : '#DC2626';
  const errorText = isDark ? '#FCA5A5' : '#991B1B';

  const handleSelectUnit = (unitId: string, nextLevels: number, nextSlots: number) => {
    setUnitOverride({ unitId, syncedSelectedId: selectedUnitId });
    setShelfLevel((prev) => Math.min(Math.max(1, prev), nextLevels));
    setPalletSlot((prev) => Math.min(Math.max(1, prev), nextSlots));
    if (lastError) {
      clearError();
    }
  };

  const applyScannedPayload = (rawPayload: string) => {
    const parsed = parseBarcodePayload(rawPayload);
    if (!parsed.sku) {
      return;
    }
    setSku(parsed.sku);
    if (parsed.name) {
      setName(parsed.name);
    }
    setScannerOpen(false);
    setSuccessMessage(null);
    setScanNotice(
      parsed.name
        ? `Scanned ${parsed.sku} (${parsed.name}).`
        : `Scanned SKU ${parsed.sku}.`
    );
    if (lastError) {
      clearError();
    }
  };

  const handleNativeBarcodeScanned = (result: BarcodeScanningResult) => {
    if (scanLockedRef.current) {
      return;
    }
    scanLockedRef.current = true;
    applyScannedPayload(result.data);
  };

  const handleToggleScanner = () => {
    setScannerOpen((prev) => {
      const next = !prev;
      if (next) {
        scanLockedRef.current = false;
      }
      return next;
    });
  };

  const handleAdjustQty = (delta: number) => {
    const current = Number.parseInt(qtyText, 10);
    const base = Number.isFinite(current) && current > 0 ? current : 1;
    const next = Math.max(1, base + delta);
    setQtyText(String(next));
  };

  const handleSubmit = () => {
    setSuccessMessage(null);
    setScanNotice(null);

    const trimmedQty = qtyText.trim();
    const parsedQty = /^\d+$/.test(trimmedQty) ? Number.parseInt(trimmedQty, 10) : 0;

    const submittedSku = sku.trim();
    const submittedName = name.trim();
    const ok = checkIn({
      sku: submittedSku,
      name: submittedName,
      quantity: parsedQty,
      unitId: targetUnitId,
      shelfLevel: clampedShelfLevel,
      palletSlot: clampedPalletSlot,
    });

    if (ok) {
      const slotAddress = formatSlotAddress(targetUnit, clampedShelfLevel, clampedPalletSlot);
      setSku('');
      setName('');
      setQtyText('1');
      setSuccessMessage(
        `Checked in ${parsedQty}× ${submittedName} (${submittedSku}) to ${slotAddress}.`
      );
    }
  };

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.background }]}>
      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: BottomTabInset + Spacing.four },
        ]}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.container}>
          <View style={styles.header}>
            <View style={styles.headerTopRow}>
              <Text style={[styles.title, { color: colors.text }]}>Check-In &amp; Inventory</Text>
              <View
                testID="checkin-active-room"
                style={[
                  styles.roomPill,
                  {
                    backgroundColor: isDark ? '#1E293B' : '#EFF6FF',
                    borderColor: accentColor,
                  },
                ]}
              >
                <Text style={[styles.roomPillText, { color: accentColor }]}>
                  Room: {room.name}
                </Text>
              </View>
            </View>
            <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
              Scan or enter items and assign them to an exact 3D storage shelf.
            </Text>
          </View>

          {lastError ? (
            <View
              testID="checkin-error-banner"
              style={[styles.banner, { backgroundColor: errorBg, borderColor: errorBorder }]}
            >
              <Text style={[styles.bannerText, { color: errorText }]}>{lastError}</Text>
              <Pressable onPress={clearError} hitSlop={8}>
                <Text style={[styles.bannerDismiss, { color: errorText }]}>Dismiss</Text>
              </Pressable>
            </View>
          ) : null}

          {successMessage ? (
            <View
              testID="checkin-success-banner"
              style={[styles.banner, { backgroundColor: successBg, borderColor: successBorder }]}
            >
              <Text style={[styles.bannerText, { color: successText }]}>{successMessage}</Text>
            </View>
          ) : null}

          {/* Check-In Form Card */}
          <View
            style={[
              styles.card,
              { backgroundColor: colors.backgroundElement, borderColor },
            ]}
          >
            <View style={styles.cardHeaderRow}>
              <Text style={[styles.cardTitle, { color: colors.text }]}>Check In Item</Text>
              <Pressable
                testID="toggle-scanner-btn"
                onPress={handleToggleScanner}
                style={({ pressed }) => [
                  styles.secondaryBtn,
                  {
                    borderColor: accentColor,
                    backgroundColor: scannerOpen ? accentColor : 'transparent',
                    opacity: pressed ? 0.8 : 1,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.secondaryBtnText,
                    { color: scannerOpen ? '#FFFFFF' : accentColor },
                  ]}
                >
                  {scannerOpen ? 'Close Scanner' : 'Scan QR / Barcode'}
                </Text>
              </Pressable>
            </View>

            {scanNotice ? (
              <Text style={[styles.noticeText, { color: accentColor }]}>{scanNotice}</Text>
            ) : null}

            {/* QR / Barcode Scanner Section */}
            {scannerOpen ? (
              <View
                testID="scanner-panel"
                style={[styles.scannerBox, { borderColor, backgroundColor: inputBg }]}
              >
                {Platform.OS !== 'web' ? (
                  cameraPermission?.granted ? (
                    <View style={styles.cameraWrapper}>
                      <CameraView
                        style={styles.cameraPreview}
                        facing="back"
                        barcodeScannerSettings={{
                          barcodeTypes: ['qr', 'ean13', 'ean8', 'code128', 'upc_a', 'upc_e'],
                        }}
                        onBarcodeScanned={handleNativeBarcodeScanned}
                      />
                      <Text style={[styles.helperText, { color: colors.textSecondary }]}>
                        Point the camera at a QR or barcode (supports SKU or SKU|Name).
                      </Text>
                    </View>
                  ) : (
                    <View style={styles.permissionBox}>
                      <Text style={[styles.helperText, { color: colors.textSecondary }]}>
                        {cameraPermission
                          ? 'Camera permission is needed to scan QR codes and barcodes.'
                          : 'Checking camera permissions...'}
                      </Text>
                      {cameraPermission && !cameraPermission.granted ? (
                        <Pressable
                          onPress={requestCameraPermission}
                          style={[styles.primaryBtn, { backgroundColor: accentColor }]}
                        >
                          <Text style={styles.primaryBtnText}>Grant Camera Permission</Text>
                        </Pressable>
                      ) : null}
                    </View>
                  )
                ) : (
                  <Text style={[styles.helperText, { color: colors.textSecondary }]}>
                    Web preview mode: simulate a QR/barcode payload (SKU|Name) without a webcam.
                  </Text>
                )}

                <Pressable
                  testID="simulate-scan-btn"
                  onPress={() => applyScannedPayload(SIMULATED_QR_PAYLOAD)}
                  style={({ pressed }) => [
                    styles.simulateBtn,
                    {
                      backgroundColor: isDark ? '#1E293B' : '#EFF6FF',
                      borderColor: accentColor,
                      opacity: pressed ? 0.85 : 1,
                    },
                  ]}
                >
                  <Text style={[styles.simulateBtnText, { color: accentColor }]}>
                    Simulate QR Scan ({SIMULATED_QR_PAYLOAD})
                  </Text>
                </Pressable>
              </View>
            ) : null}

            <View style={styles.fieldGroup}>
              <Text style={[styles.label, { color: colors.text }]}>SKU</Text>
              <TextInput
                testID="checkin-sku-input"
                value={sku}
                onChangeText={(value) => {
                  setSku(value);
                  if (lastError) clearError();
                }}
                placeholder="BOX-TOOLS-01"
                placeholderTextColor={colors.textSecondary}
                autoCapitalize="characters"
                autoCorrect={false}
                style={[styles.input, { backgroundColor: inputBg, borderColor, color: colors.text }]}
              />
            </View>

            <View style={styles.fieldGroup}>
              <Text style={[styles.label, { color: colors.text }]}>Item Name</Text>
              <TextInput
                testID="checkin-name-input"
                value={name}
                onChangeText={(value) => {
                  setName(value);
                  if (lastError) clearError();
                }}
                placeholder="Power Tool Crate"
                placeholderTextColor={colors.textSecondary}
                style={[styles.input, { backgroundColor: inputBg, borderColor, color: colors.text }]}
              />
            </View>

            <View style={styles.fieldGroup}>
              <Text style={[styles.label, { color: colors.text }]}>Quantity</Text>
              <View style={styles.qtyRow}>
                <Pressable
                  onPress={() => handleAdjustQty(-1)}
                  style={({ pressed }) => [
                    styles.stepperBtn,
                    { backgroundColor: inputBg, borderColor, opacity: pressed ? 0.7 : 1 },
                  ]}
                >
                  <Text style={[styles.stepperText, { color: colors.text }]}>−</Text>
                </Pressable>
                <TextInput
                  testID="checkin-qty-input"
                  value={qtyText}
                  onChangeText={(value) => {
                    setQtyText(value);
                    if (lastError) clearError();
                  }}
                  keyboardType="number-pad"
                  placeholder="1"
                  placeholderTextColor={colors.textSecondary}
                  style={[
                    styles.input,
                    styles.qtyInput,
                    { backgroundColor: inputBg, borderColor, color: colors.text },
                  ]}
                />
                <Pressable
                  onPress={() => handleAdjustQty(1)}
                  style={({ pressed }) => [
                    styles.stepperBtn,
                    { backgroundColor: inputBg, borderColor, opacity: pressed ? 0.7 : 1 },
                  ]}
                >
                  <Text style={[styles.stepperText, { color: colors.text }]}>+</Text>
                </Pressable>
              </View>
            </View>

            <View style={styles.fieldGroup}>
              <Text style={[styles.label, { color: colors.text }]}>Target Storage Unit</Text>
              {units.length === 0 ? (
                <Text style={[styles.helperText, { color: colors.textSecondary }]}>
                  No storage units in room yet. Add a rack, shelf, pallet, or bin in the 3D view
                  first.
                </Text>
              ) : (
                <View style={styles.chipWrap}>
                  {units.map((unit) => {
                    const selected = unit.id === targetUnitId;
                    return (
                      <Pressable
                        key={unit.id}
                        testID={`unit-chip-${unit.id}`}
                        onPress={() => handleSelectUnit(unit.id, unit.shelfLevels, unit.slotsPerLevel)}
                        style={({ pressed }) => [
                          styles.chip,
                          {
                            backgroundColor: selected ? accentColor : inputBg,
                            borderColor: selected ? accentColor : borderColor,
                            opacity: pressed ? 0.85 : 1,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.chipText,
                            { color: selected ? '#FFFFFF' : colors.text },
                          ]}
                        >
                          {unit.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              )}
            </View>

            {targetUnit ? (
              <View style={styles.fieldGroup}>
                <Text style={[styles.label, { color: colors.text }]}>
                  Target Shelf Level (1–{targetUnit.shelfLevels})
                </Text>
                <View style={styles.chipWrap}>
                  {Array.from({ length: targetUnit.shelfLevels }, (_, index) => index + 1).map(
                    (level) => {
                      const selected = level === clampedShelfLevel;
                      return (
                        <Pressable
                          key={level}
                          testID={`level-chip-${level}`}
                          onPress={() => setShelfLevel(level)}
                          style={({ pressed }) => [
                            styles.chip,
                            {
                              backgroundColor: selected ? accentColor : inputBg,
                              borderColor: selected ? accentColor : borderColor,
                              opacity: pressed ? 0.85 : 1,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.chipText,
                              { color: selected ? '#FFFFFF' : colors.text },
                            ]}
                          >
                            {level === 1 && targetUnit.hasGroundLevel ? 'Ground' : `L${level}`}
                          </Text>
                        </Pressable>
                      );
                    }
                  )}
                </View>
              </View>
            ) : null}

            {targetUnit && maxSlotsPerLevel > 1 ? (
              <View style={styles.fieldGroup}>
                <Text style={[styles.label, { color: colors.text }]}>
                  Parallel Pallet Slot (1–{maxSlotsPerLevel})
                </Text>
                <View style={styles.chipWrap}>
                  {Array.from({ length: maxSlotsPerLevel }, (_, index) => index + 1).map(
                    (slot) => {
                      const selected = slot === clampedPalletSlot;
                      return (
                        <Pressable
                          key={slot}
                          testID={`slot-chip-${slot}`}
                          onPress={() => setPalletSlot(slot)}
                          style={({ pressed }) => [
                            styles.chip,
                            {
                              backgroundColor: selected ? accentColor : inputBg,
                              borderColor: selected ? accentColor : borderColor,
                              opacity: pressed ? 0.85 : 1,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.chipText,
                              { color: selected ? '#FFFFFF' : colors.text },
                            ]}
                          >
                            Slot {slot}
                          </Text>
                        </Pressable>
                      );
                    }
                  )}
                </View>
              </View>
            ) : null}

            <Pressable
              testID="checkin-submit-btn"
              onPress={handleSubmit}
              style={({ pressed }) => [
                styles.primaryBtn,
                { backgroundColor: accentColor, opacity: pressed ? 0.88 : 1 },
              ]}
            >
              <Text style={styles.primaryBtnText}>Check In Item</Text>
            </Pressable>
          </View>

          {/* Current Inventory List Card */}
          <View
            style={[
              styles.card,
              { backgroundColor: colors.backgroundElement, borderColor },
            ]}
          >
            <View style={styles.cardHeaderRow}>
              <Text style={[styles.cardTitle, { color: colors.text }]}>Current Inventory</Text>
              <View
                testID="inventory-count"
                style={[
                  styles.countBadge,
                  { backgroundColor: colors.backgroundSelected, borderColor },
                ]}
              >
                <Text style={[styles.countBadgeText, { color: colors.text }]}>
                  {filteredInventory.length} items · {totalUnitsCount} units
                </Text>
              </View>
            </View>

            <TextInput
              testID="inventory-search-input"
              value={searchQuery}
              onChangeText={setSearchQuery}
              placeholder="Search by SKU or item name..."
              placeholderTextColor={colors.textSecondary}
              autoCapitalize="none"
              autoCorrect={false}
              style={[styles.input, { backgroundColor: inputBg, borderColor, color: colors.text }]}
            />

            {filteredInventory.length === 0 ? (
              <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
                {inventory.length === 0
                  ? 'Inventory is empty. Check in your first item above.'
                  : 'No inventory items match your search.'}
              </Text>
            ) : (
              <View style={styles.list}>
                {filteredInventory.map((item) => {
                  const unit = unitById.get(item.unitId);
                  const slotAddress = formatSlotAddress(unit, item.shelfLevel, item.palletSlot ?? 1);
                  return (
                    <View
                      key={item.id}
                      testID={`inventory-row-${item.sku}`}
                      style={[
                        styles.inventoryRow,
                        { backgroundColor: inputBg, borderColor },
                      ]}
                    >
                      <View style={styles.inventoryMain}>
                        <Text style={[styles.itemName, { color: colors.text }]}>{item.name}</Text>
                        <View style={styles.badgeRow}>
                          <View
                            style={[
                              styles.skuBadge,
                              { backgroundColor: colors.backgroundSelected },
                            ]}
                          >
                            <Text style={[styles.skuText, { color: colors.text }]}>
                              {item.sku}
                            </Text>
                          </View>
                          <View
                            style={[
                              styles.locationPill,
                              { backgroundColor: isDark ? '#1E293B' : '#EFF6FF' },
                            ]}
                          >
                            <Text style={[styles.locationText, { color: accentColor }]}>
                              {slotAddress}
                            </Text>
                          </View>
                        </View>
                      </View>
                      <View
                        style={[
                          styles.qtyPill,
                          { backgroundColor: isDark ? '#14532D' : '#DCFCE7' },
                        ]}
                      >
                        <Text style={[styles.qtyPillText, { color: successText }]}>
                          ×{item.quantity}
                        </Text>
                      </View>
                    </View>
                  );
                })}
              </View>
            )}
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.three,
  },
  container: {
    width: '100%',
    maxWidth: 960,
    alignSelf: 'center',
    gap: Spacing.three,
  },
  header: {
    gap: 4,
  },
  headerTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
  },
  roomPill: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  roomPillText: {
    fontSize: 12,
    fontWeight: '700',
  },
  title: {
    fontSize: 28,
    fontWeight: '700',
  },
  subtitle: {
    fontSize: 14,
  },
  banner: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  bannerText: {
    fontSize: 14,
    fontWeight: '600',
    flex: 1,
  },
  bannerDismiss: {
    fontSize: 13,
    fontWeight: '700',
  },
  card: {
    borderWidth: 1,
    borderRadius: 16,
    padding: Spacing.three,
    gap: Spacing.three,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 10,
  },
  cardTitle: {
    fontSize: 18,
    fontWeight: '700',
  },
  fieldGroup: {
    gap: 6,
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
  },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
  },
  qtyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  stepperBtn: {
    width: 44,
    height: 44,
    borderWidth: 1,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperText: {
    fontSize: 20,
    fontWeight: '600',
  },
  qtyInput: {
    flex: 1,
    textAlign: 'center',
    fontWeight: '600',
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  chipText: {
    fontSize: 13,
    fontWeight: '600',
  },
  primaryBtn: {
    borderRadius: 12,
    paddingVertical: 13,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  secondaryBtn: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  secondaryBtnText: {
    fontSize: 13,
    fontWeight: '700',
  },
  scannerBox: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    gap: 10,
  },
  cameraWrapper: {
    gap: 8,
  },
  cameraPreview: {
    width: '100%',
    height: 220,
    borderRadius: 10,
    overflow: 'hidden',
  },
  permissionBox: {
    gap: 10,
  },
  simulateBtn: {
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 12,
    alignItems: 'center',
  },
  simulateBtnText: {
    fontSize: 13,
    fontWeight: '700',
  },
  noticeText: {
    fontSize: 13,
    fontWeight: '600',
  },
  helperText: {
    fontSize: 13,
    lineHeight: 18,
  },
  countBadge: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  countBadgeText: {
    fontSize: 12,
    fontWeight: '600',
  },
  emptyText: {
    fontSize: 14,
    paddingVertical: 8,
  },
  list: {
    gap: 10,
  },
  inventoryRow: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  inventoryMain: {
    flex: 1,
    gap: 6,
  },
  itemName: {
    fontSize: 15,
    fontWeight: '700',
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  skuBadge: {
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  skuText: {
    fontSize: 12,
    fontWeight: '600',
  },
  locationPill: {
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  locationText: {
    fontSize: 12,
    fontWeight: '600',
  },
  qtyPill: {
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  qtyPillText: {
    fontSize: 14,
    fontWeight: '700',
  },
});
