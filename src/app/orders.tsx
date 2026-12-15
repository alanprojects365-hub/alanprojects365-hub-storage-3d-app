import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import {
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

type ItemMetaSnapshot = {
  sku: string;
  name: string;
  unitId: string;
  shelfLevel: number;
  palletSlot?: number;
};

export default function OrdersScreen() {
  const router = useRouter();
  const scheme = useColorScheme();
  const isDark = scheme === 'dark';
  const colors = Colors[isDark ? 'dark' : 'light'];

  const room = useStorageStore((state) => state.room);
  const units = useStorageStore((state) => state.units);
  const inventory = useStorageStore((state) => state.inventory);
  const orders = useStorageStore((state) => state.orders);
  const activePickOrderId = useStorageStore((state) => state.activePickOrderId);
  const lastError = useStorageStore((state) => state.lastError);
  const createOrder = useStorageStore((state) => state.createOrder);
  const setActivePickOrder = useStorageStore((state) => state.setActivePickOrder);
  const completeOrder = useStorageStore((state) => state.completeOrder);
  const clearError = useStorageStore((state) => state.clearError);

  const [reference, setReference] = useState('');
  const [pickQuantities, setPickQuantities] = useState<Record<string, number>>({});
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);
  const [itemSnapshots, setItemSnapshots] = useState<Record<string, ItemMetaSnapshot>>({});

  const captureInventorySnapshots = () => {
    setItemSnapshots((prev) => {
      const next = { ...prev };
      for (const item of inventory) {
        next[item.id] = {
          sku: item.sku,
          name: item.name,
          unitId: item.unitId,
          shelfLevel: item.shelfLevel,
          palletSlot: item.palletSlot ?? 1,
        };
      }
      return next;
    });
  };

  const unitById = useMemo(() => {
    return new Map(units.map((unit) => [unit.id, unit]));
  }, [units]);

  const inventoryById = useMemo(() => {
    const map = new Map(inventory.map((item) => [item.id, item]));
    return map;
  }, [inventory]);

  const availableInventory = useMemo(
    () => inventory.filter((item) => item.quantity > 0),
    [inventory]
  );

  const activeOrders = useMemo(
    () => orders.filter((order) => order.status !== 'completed' && order.status !== 'cancelled'),
    [orders]
  );

  const completedOrders = useMemo(
    () => orders.filter((order) => order.status === 'completed'),
    [orders]
  );

  const selectedLineCount = useMemo(
    () =>
      availableInventory.reduce((count, item) => {
        const qty = Math.min(pickQuantities[item.id] ?? 0, item.quantity);
        return qty > 0 ? count + 1 : count;
      }, 0),
    [availableInventory, pickQuantities]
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
  const amberBg = isDark ? '#3B2B10' : '#FEF3C7';
  const amberText = isDark ? '#FCD34D' : '#92400E';

  const updatePickQty = (itemId: string, delta: number, maxQty: number) => {
    if (lastError) {
      clearError();
    }
    setPickQuantities((prev) => {
      const current = prev[itemId] ?? 0;
      const next = Math.min(maxQty, Math.max(0, current + delta));
      if (next === 0) {
        const { [itemId]: _removed, ...rest } = prev;
        return rest;
      }
      return { ...prev, [itemId]: next };
    });
  };

  const handleCreateOrder = () => {
    setFeedbackMessage(null);
    captureInventorySnapshots();
    const lines = availableInventory
      .map((item) => ({
        itemId: item.id,
        quantityRequested: Math.min(pickQuantities[item.id] ?? 0, item.quantity),
      }))
      .filter((line) => line.quantityRequested > 0);

    const created = createOrder(lines, reference.trim() || undefined);
    if (created) {
      setPickQuantities({});
      setReference('');
      setFeedbackMessage(`Created order ${created.reference} (${created.lines.length} line items).`);
    }
  };

  const handleLocateIn3D = (orderId: string) => {
    setActivePickOrder(orderId);
    router.push('/');
  };

  const handleConfirmPick = (orderId: string, orderRef: string) => {
    setFeedbackMessage(null);
    captureInventorySnapshots();
    const ok = completeOrder(orderId);
    if (ok) {
      setPickQuantities({});
      setFeedbackMessage(`Completed pick for ${orderRef} and updated inventory.`);
    }
  };

  const resolveLineDisplay = (itemId: string) => {
    const liveItem = inventoryById.get(itemId);
    const meta = liveItem ?? itemSnapshots[itemId];
    if (!meta) {
      return {
        name: `Item ${itemId}`,
        sku: itemId,
        location: 'Location unavailable',
      };
    }
    const unit = unitById.get(meta.unitId);
    return {
      name: meta.name,
      sku: meta.sku,
      location: formatSlotAddress(unit, meta.shelfLevel, meta.palletSlot ?? 1),
    };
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
              <Text style={[styles.title, { color: colors.text }]}>Order-Out &amp; Pick List</Text>
              <View
                testID="orders-active-room"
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
              Create outbound pick orders, highlight shelves in 3D, and confirm picks.
            </Text>
          </View>

          {lastError ? (
            <View
              testID="orders-error-banner"
              style={[styles.banner, { backgroundColor: errorBg, borderColor: errorBorder }]}
            >
              <Text style={[styles.bannerText, { color: errorText }]}>{lastError}</Text>
              <Pressable onPress={clearError} hitSlop={8}>
                <Text style={[styles.bannerDismiss, { color: errorText }]}>Dismiss</Text>
              </Pressable>
            </View>
          ) : null}

          {feedbackMessage ? (
            <View
              testID="orders-feedback-banner"
              style={[styles.banner, { backgroundColor: successBg, borderColor: successBorder }]}
            >
              <Text style={[styles.bannerText, { color: successText }]}>{feedbackMessage}</Text>
            </View>
          ) : null}

          {/* Create Order-Out Card */}
          <View
            style={[
              styles.card,
              { backgroundColor: colors.backgroundElement, borderColor },
            ]}
          >
            <View style={styles.cardHeaderRow}>
              <Text style={[styles.cardTitle, { color: colors.text }]}>Create Order-Out</Text>
              <Text style={[styles.metaText, { color: colors.textSecondary }]}>
                {selectedLineCount} selected
              </Text>
            </View>

            <View style={styles.fieldGroup}>
              <Text style={[styles.label, { color: colors.text }]}>
                Order Reference (optional)
              </Text>
              <TextInput
                testID="order-ref-input"
                value={reference}
                onChangeText={(value) => {
                  setReference(value);
                  if (lastError) clearError();
                }}
                placeholder="Auto (e.g. OUT-001)"
                placeholderTextColor={colors.textSecondary}
                autoCapitalize="characters"
                autoCorrect={false}
                style={[styles.input, { backgroundColor: inputBg, borderColor, color: colors.text }]}
              />
            </View>

            <View style={styles.fieldGroup}>
              <Text style={[styles.label, { color: colors.text }]}>Select Items to Pick</Text>
              {availableInventory.length === 0 ? (
                <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
                  No inventory available to pick. Check in items first.
                </Text>
              ) : (
                <View style={styles.list}>
                  {availableInventory.map((item) => {
                    const selectedQty = Math.min(pickQuantities[item.id] ?? 0, item.quantity);
                    const unit = unitById.get(item.unitId);
                    const location = formatSlotAddress(unit, item.shelfLevel, item.palletSlot ?? 1);
                    return (
                      <View
                        key={item.id}
                        style={[
                          styles.pickRow,
                          { backgroundColor: inputBg, borderColor },
                        ]}
                      >
                        <View style={styles.pickInfo}>
                          <Text style={[styles.itemName, { color: colors.text }]}>{item.name}</Text>
                          <Text style={[styles.itemMeta, { color: colors.textSecondary }]}>
                            {item.sku} · {item.quantity} in stock · {location}
                          </Text>
                        </View>

                        <View style={styles.stepperGroup}>
                          <Pressable
                            testID={`pick-dec-${item.id}`}
                            disabled={selectedQty <= 0}
                            onPress={() => updatePickQty(item.id, -1, item.quantity)}
                            style={({ pressed }) => [
                              styles.stepperBtn,
                              {
                                borderColor,
                                backgroundColor: colors.backgroundElement,
                                opacity: selectedQty <= 0 ? 0.4 : pressed ? 0.75 : 1,
                              },
                            ]}
                          >
                            <Text style={[styles.stepperText, { color: colors.text }]}>−</Text>
                          </Pressable>

                          <Text
                            testID={`pick-qty-${item.id}`}
                            style={[styles.stepperValue, { color: colors.text }]}
                          >
                            {selectedQty}
                          </Text>

                          <Pressable
                            testID={`pick-inc-${item.id}`}
                            disabled={selectedQty >= item.quantity}
                            onPress={() => updatePickQty(item.id, 1, item.quantity)}
                            style={({ pressed }) => [
                              styles.stepperBtn,
                              {
                                borderColor,
                                backgroundColor: colors.backgroundElement,
                                opacity: selectedQty >= item.quantity ? 0.4 : pressed ? 0.75 : 1,
                              },
                            ]}
                          >
                            <Text style={[styles.stepperText, { color: colors.text }]}>+</Text>
                          </Pressable>
                        </View>
                      </View>
                    );
                  })}
                </View>
              )}
            </View>

            <Pressable
              testID="create-order-btn"
              onPress={handleCreateOrder}
              style={({ pressed }) => [
                styles.primaryBtn,
                { backgroundColor: accentColor, opacity: pressed ? 0.88 : 1 },
              ]}
            >
              <Text style={styles.primaryBtnText}>Create Order-Out</Text>
            </Pressable>
          </View>

          {/* Active Pick Orders Section */}
          <View
            style={[
              styles.card,
              { backgroundColor: colors.backgroundElement, borderColor },
            ]}
          >
            <View style={styles.cardHeaderRow}>
              <Text style={[styles.cardTitle, { color: colors.text }]}>Active Pick Orders</Text>
              <Text style={[styles.metaText, { color: colors.textSecondary }]}>
                {activeOrders.length} active
              </Text>
            </View>

            {activeOrders.length === 0 ? (
              <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
                No active pick orders. Create an order above to begin picking.
              </Text>
            ) : (
              <View style={styles.list}>
                {activeOrders.map((order) => {
                  const isActiveIn3D = activePickOrderId === order.id;
                  return (
                    <View
                      key={order.id}
                      testID={`order-card-${order.reference}`}
                      style={[
                        styles.orderCard,
                        {
                          backgroundColor: inputBg,
                          borderColor: isActiveIn3D ? accentColor : borderColor,
                        },
                      ]}
                    >
                      <View style={styles.cardHeaderRow}>
                        <Text style={[styles.orderRef, { color: colors.text }]}>
                          {order.reference}
                        </Text>
                        <View style={styles.badgeRow}>
                          {isActiveIn3D ? (
                            <View
                              style={[
                                styles.statusBadge,
                                { backgroundColor: isDark ? '#1E3A8A' : '#DBEAFE' },
                              ]}
                            >
                              <Text style={[styles.statusText, { color: accentColor }]}>
                                Active in 3D
                              </Text>
                            </View>
                          ) : null}
                          <View style={[styles.statusBadge, { backgroundColor: amberBg }]}>
                            <Text style={[styles.statusText, { color: amberText }]}>
                              {order.status}
                            </Text>
                          </View>
                        </View>
                      </View>

                      <View style={styles.orderLines}>
                        {order.lines.map((line) => {
                          const info = resolveLineDisplay(line.itemId);
                          return (
                            <View
                              key={line.itemId}
                              style={[styles.orderLineRow, { borderColor }]}
                            >
                              <View style={styles.orderLineMain}>
                                <Text style={[styles.lineTitle, { color: colors.text }]}>
                                  {info.name}{' '}
                                  <Text style={{ color: colors.textSecondary }}>
                                    ({info.sku})
                                  </Text>
                                </Text>
                                <Text style={[styles.locationHint, { color: accentColor }]}>
                                  {info.location}
                                </Text>
                              </View>
                              <Text style={[styles.lineQty, { color: colors.text }]}>
                                ×{line.quantityRequested}
                              </Text>
                            </View>
                          );
                        })}
                      </View>

                      <View style={styles.orderActions}>
                        <Pressable
                          testID={`locate-3d-${order.reference}`}
                          onPress={() => handleLocateIn3D(order.id)}
                          style={({ pressed }) => [
                            styles.actionBtn,
                            styles.locateBtn,
                            {
                              borderColor: accentColor,
                              opacity: pressed ? 0.8 : 1,
                            },
                          ]}
                        >
                          <Text style={[styles.locateBtnText, { color: accentColor }]}>
                            Locate in 3D
                          </Text>
                        </Pressable>

                        <Pressable
                          testID={`confirm-pick-${order.reference}`}
                          onPress={() => handleConfirmPick(order.id, order.reference)}
                          style={({ pressed }) => [
                            styles.actionBtn,
                            {
                              backgroundColor: '#16A34A',
                              borderColor: '#16A34A',
                              opacity: pressed ? 0.85 : 1,
                            },
                          ]}
                        >
                          <Text style={styles.confirmBtnText}>Confirm Pick</Text>
                        </Pressable>
                      </View>
                    </View>
                  );
                })}
              </View>
            )}
          </View>

          {/* Completed Orders History Section */}
          <View
            style={[
              styles.card,
              { backgroundColor: colors.backgroundElement, borderColor },
            ]}
          >
            <View style={styles.cardHeaderRow}>
              <Text style={[styles.cardTitle, { color: colors.text }]}>
                Completed Orders History
              </Text>
              <Text style={[styles.metaText, { color: colors.textSecondary }]}>
                {completedOrders.length} completed
              </Text>
            </View>

            {completedOrders.length === 0 ? (
              <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
                No completed orders yet.
              </Text>
            ) : (
              <View style={styles.list}>
                {completedOrders.map((order) => (
                  <View
                    key={order.id}
                    testID={`completed-order-${order.reference}`}
                    style={[styles.orderCard, { backgroundColor: inputBg, borderColor }]}
                  >
                    <View style={styles.cardHeaderRow}>
                      <Text style={[styles.orderRef, { color: colors.text }]}>
                        {order.reference}
                      </Text>
                      <View style={[styles.statusBadge, { backgroundColor: successBg }]}>
                        <Text style={[styles.statusText, { color: successText }]}>
                          {order.status}
                        </Text>
                      </View>
                    </View>

                    <View style={styles.orderLines}>
                      {order.lines.map((line) => {
                        const info = resolveLineDisplay(line.itemId);
                        return (
                          <View
                            key={line.itemId}
                            style={[styles.orderLineRow, { borderColor }]}
                          >
                            <View style={styles.orderLineMain}>
                              <Text style={[styles.lineTitle, { color: colors.text }]}>
                                {info.name}{' '}
                                <Text style={{ color: colors.textSecondary }}>({info.sku})</Text>
                              </Text>
                              <Text style={[styles.locationHint, { color: accentColor }]}>
                                {info.location}
                              </Text>
                            </View>
                            <Text style={[styles.lineQty, { color: successText }]}>
                              Picked ×{line.quantityPicked}
                            </Text>
                          </View>
                        );
                      })}
                    </View>
                  </View>
                ))}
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
    gap: 8,
  },
  cardTitle: {
    fontSize: 18,
    fontWeight: '700',
  },
  metaText: {
    fontSize: 13,
    fontWeight: '600',
  },
  fieldGroup: {
    gap: 8,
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
  emptyText: {
    fontSize: 14,
    paddingVertical: 6,
  },
  list: {
    gap: 10,
  },
  pickRow: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  pickInfo: {
    flex: 1,
    gap: 4,
  },
  itemName: {
    fontSize: 15,
    fontWeight: '700',
  },
  itemMeta: {
    fontSize: 13,
  },
  stepperGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  stepperBtn: {
    width: 36,
    height: 36,
    borderWidth: 1,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperText: {
    fontSize: 18,
    fontWeight: '700',
  },
  stepperValue: {
    minWidth: 24,
    textAlign: 'center',
    fontSize: 15,
    fontWeight: '700',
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
  orderCard: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 14,
    gap: 12,
  },
  orderRef: {
    fontSize: 16,
    fontWeight: '700',
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  statusBadge: {
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  statusText: {
    fontSize: 12,
    fontWeight: '700',
    textTransform: 'capitalize',
  },
  orderLines: {
    gap: 8,
  },
  orderLineRow: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  orderLineMain: {
    flex: 1,
    gap: 2,
  },
  lineTitle: {
    fontSize: 14,
    fontWeight: '600',
  },
  locationHint: {
    fontSize: 12,
    fontWeight: '600',
  },
  lineQty: {
    fontSize: 14,
    fontWeight: '700',
  },
  orderActions: {
    flexDirection: 'row',
    gap: 10,
  },
  actionBtn: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  locateBtn: {
    backgroundColor: 'transparent',
  },
  locateBtnText: {
    fontSize: 14,
    fontWeight: '700',
  },
  confirmBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
});
