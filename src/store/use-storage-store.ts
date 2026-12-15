import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware';
import {
  checkInItem,
  createOrderOut,
  createStarterState,
  fulfillOrderOut,
  findFirstValidPlacement,
  isUnitWithinRoom,
  moveUnitByDelta,
  rotateUnit90,
  UNIT_PRESETS,
  type InventoryItem,
  type StorageOrder,
  type StorageRoom,
  type StorageUnit,
  type StorageUnitKind,
} from '@/domain/storage';

const memoryStorage = new Map<string, string>();

function hasClientStorage(): boolean {
  return (
    typeof window !== 'undefined' ||
    (typeof navigator !== 'undefined' && navigator.product === 'ReactNative')
  );
}

export const ssrSafeStorage: StateStorage = {
  getItem: async (name: string) => {
    if (hasClientStorage()) {
      return AsyncStorage.getItem(name);
    }
    return memoryStorage.get(name) ?? null;
  },
  setItem: async (name: string, value: string) => {
    if (hasClientStorage()) {
      await AsyncStorage.setItem(name, value);
      return;
    }
    memoryStorage.set(name, value);
  },
  removeItem: async (name: string) => {
    if (hasClientStorage()) {
      await AsyncStorage.removeItem(name);
      return;
    }
    memoryStorage.delete(name);
  },
};

export type CheckInInput = {
  sku: string;
  name: string;
  quantity: number;
  unitId: string;
  shelfLevel: number;
};

export type RoomDimensionsPatch = Partial<
  Pick<StorageRoom, 'name' | 'widthMeters' | 'depthMeters' | 'heightMeters'>
>;

export type StorageStoreState = {
  room: StorageRoom;
  units: StorageUnit[];
  inventory: InventoryItem[];
  orders: StorageOrder[];
  selectedUnitId: string | null;
  activePickOrderId: string | null;
  lastError: string | null;
  clearError: () => void;
  selectUnit: (unitId: string | null) => void;
  updateRoomDimensions: (patch: RoomDimensionsPatch) => boolean;
  addUnit: (kind: StorageUnitKind) => StorageUnit | null;
  moveSelectedUnit: (dx: number, dz: number) => boolean;
  rotateSelectedUnit: () => boolean;
  removeUnit: (unitId: string) => boolean;
  checkIn: (input: CheckInInput) => boolean;
  createOrder: (
    lines: { itemId: string; quantityRequested: number }[],
    reference?: string
  ) => StorageOrder | null;
  setActivePickOrder: (orderId: string | null) => void;
  completeOrder: (orderId: string) => boolean;
  resetDemoData: () => void;
  clearRoom: () => void;
};

function generateUniqueUnitMeta(
  kind: StorageUnitKind,
  units: StorageUnit[]
): { id: string; label: string } {
  const preset = UNIT_PRESETS[kind];
  const existingIds = new Set(units.map((unit) => unit.id));
  const existingLabels = new Set(units.map((unit) => unit.label));
  let counter = units.filter((unit) => unit.kind === kind).length + 1;
  let id = `${kind}-${counter}`;
  let label = `${preset.labelPrefix} ${counter}`;

  while (existingIds.has(id) || existingLabels.has(label)) {
    counter += 1;
    id = `${kind}-${counter}`;
    label = `${preset.labelPrefix} ${counter}`;
  }

  return { id, label };
}

function generateUniqueItemId(inventory: InventoryItem[]): string {
  const existingIds = new Set(inventory.map((item) => item.id));
  let counter = inventory.length + 1;
  while (existingIds.has(`item-${counter}`)) {
    counter += 1;
  }
  return `item-${counter}`;
}

function formatTransformError(
  action: 'move' | 'rotate',
  reason: 'out_of_bounds' | 'collision'
): string {
  if (reason === 'out_of_bounds') {
    return action === 'move'
      ? 'Cannot move unit outside room bounds.'
      : 'Cannot rotate unit: would go out of room bounds.';
  }
  return action === 'move'
    ? 'Cannot move unit: collides with another storage unit.'
    : 'Cannot rotate unit: collides with another storage unit.';
}

function getErrorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

const starter = createStarterState();

export const useStorageStore = create<StorageStoreState>()(
  persist(
    (set, get) => {
      const applySelectedTransform = (
        action: 'move' | 'rotate',
        transform: (
          unit: StorageUnit,
          units: StorageUnit[],
          room: StorageRoom
        ) =>
          | { ok: true; unit: StorageUnit }
          | { ok: false; reason: 'out_of_bounds' | 'collision'; collidingUnitId?: string }
      ): boolean => {
        const state = get();
        const selected = state.units.find((unit) => unit.id === state.selectedUnitId);
        if (!selected) {
          set({ lastError: 'No storage unit selected.' });
          return false;
        }

        const result = transform(selected, state.units, state.room);
        if (!result.ok) {
          set({ lastError: formatTransformError(action, result.reason) });
          return false;
        }

        set({
          units: state.units.map((unit) => (unit.id === selected.id ? result.unit : unit)),
          lastError: null,
        });
        return true;
      };

      return {
        room: starter.room,
        units: starter.units,
        inventory: starter.inventory,
        orders: starter.orders,
        selectedUnitId: null,
        activePickOrderId: null,
        lastError: null,

        clearError: () => set({ lastError: null }),

        selectUnit: (unitId) => set({ selectedUnitId: unitId }),

        updateRoomDimensions: (patch) => {
          const state = get();
          const widthMeters =
            patch.widthMeters !== undefined ? Math.max(2, patch.widthMeters) : state.room.widthMeters;
          const depthMeters =
            patch.depthMeters !== undefined ? Math.max(2, patch.depthMeters) : state.room.depthMeters;
          const heightMeters =
            patch.heightMeters !== undefined
              ? Math.max(2, patch.heightMeters)
              : state.room.heightMeters;

          if (
            !Number.isFinite(widthMeters) ||
            !Number.isFinite(depthMeters) ||
            !Number.isFinite(heightMeters)
          ) {
            set({ lastError: 'Room dimensions must be valid numbers.' });
            return false;
          }

          const nextRoom: StorageRoom = {
            ...state.room,
            ...(patch.name !== undefined ? { name: patch.name } : {}),
            widthMeters,
            depthMeters,
            heightMeters,
          };

          const invalidUnit = state.units.find((unit) => !isUnitWithinRoom(unit, nextRoom));
          if (invalidUnit) {
            set({
              lastError: `Cannot resize room: "${invalidUnit.label}" would not fit inside.`,
            });
            return false;
          }

          set({ room: nextRoom, lastError: null });
          return true;
        },

        addUnit: (kind) => {
          const state = get();
          const { id, label } = generateUniqueUnitMeta(kind, state.units);
          const placed = findFirstValidPlacement(kind, state.units, state.room, id, label);
          if (!placed) {
            set({
              lastError: `No available space in the room for a new ${UNIT_PRESETS[kind].labelPrefix.toLowerCase()}.`,
            });
            return null;
          }

          set({
            units: [...state.units, placed],
            selectedUnitId: placed.id,
            lastError: null,
          });
          return placed;
        },

        moveSelectedUnit: (dx, dz) =>
          applySelectedTransform('move', (unit, units, room) =>
            moveUnitByDelta(unit, dx, dz, units, room)
          ),

        rotateSelectedUnit: () =>
          applySelectedTransform('rotate', (unit, units, room) =>
            rotateUnit90(unit, units, room)
          ),

        removeUnit: (unitId) => {
          const state = get();
          const target = state.units.find((unit) => unit.id === unitId);
          if (!target) {
            set({ lastError: 'Storage unit not found.' });
            return false;
          }

          const hasItems = state.inventory.some(
            (item) => item.unitId === unitId && item.quantity > 0
          );
          if (hasItems) {
            set({
              lastError: `Cannot remove "${target.label}" because it still holds inventory items.`,
            });
            return false;
          }

          set({
            units: state.units.filter((unit) => unit.id !== unitId),
            selectedUnitId: state.selectedUnitId === unitId ? null : state.selectedUnitId,
            lastError: null,
          });
          return true;
        },

        checkIn: (input) => {
          const state = get();
          const targetUnit = state.units.find((unit) => unit.id === input.unitId);
          if (!targetUnit) {
            set({ lastError: 'Target storage unit does not exist.' });
            return false;
          }

          if (
            !Number.isInteger(input.shelfLevel) ||
            input.shelfLevel < 1 ||
            input.shelfLevel > targetUnit.shelfLevels
          ) {
            set({
              lastError: `Shelf level must be between 1 and ${targetUnit.shelfLevels} for "${targetUnit.label}".`,
            });
            return false;
          }

          const sku = input.sku.trim();
          const name = input.name.trim();
          if (!sku || !name) {
            set({ lastError: 'SKU and item name are required.' });
            return false;
          }

          try {
            const nextInventory = checkInItem(state.inventory, {
              id: generateUniqueItemId(state.inventory),
              sku,
              name,
              quantity: input.quantity,
              unitId: input.unitId,
              shelfLevel: input.shelfLevel,
            });
            set({ inventory: nextInventory, lastError: null });
            return true;
          } catch (error) {
            set({ lastError: getErrorMessage(error, 'Failed to check in item.') });
            return false;
          }
        },

        createOrder: (lines, reference) => {
          const state = get();
          const existingIds = new Set(state.orders.map((order) => order.id));
          const existingRefs = new Set(state.orders.map((order) => order.reference));
          let counter = state.orders.length + 1;
          let id = `order-${counter}`;
          let autoRef = `OUT-${String(counter).padStart(3, '0')}`;

          while (existingIds.has(id) || (!reference?.trim() && existingRefs.has(autoRef))) {
            counter += 1;
            id = `order-${counter}`;
            autoRef = `OUT-${String(counter).padStart(3, '0')}`;
          }

          const resolvedReference = reference?.trim() ? reference.trim() : autoRef;

          try {
            const order = createOrderOut({
              id,
              reference: resolvedReference,
              lines,
              inventory: state.inventory,
            });
            set({
              orders: [...state.orders, order],
              lastError: null,
            });
            return order;
          } catch (error) {
            set({ lastError: getErrorMessage(error, 'Failed to create order.') });
            return null;
          }
        },

        setActivePickOrder: (orderId) => set({ activePickOrderId: orderId }),

        completeOrder: (orderId) => {
          const state = get();
          const targetOrder = state.orders.find((order) => order.id === orderId);
          if (!targetOrder) {
            set({ lastError: 'Order not found.' });
            return false;
          }

          try {
            const result = fulfillOrderOut(state.inventory, targetOrder);
            set({
              inventory: result.inventory,
              orders: state.orders.map((order) => (order.id === orderId ? result.order : order)),
              activePickOrderId:
                state.activePickOrderId === orderId ? null : state.activePickOrderId,
              lastError: null,
            });
            return true;
          } catch (error) {
            set({ lastError: getErrorMessage(error, 'Failed to complete order.') });
            return false;
          }
        },

        resetDemoData: () => {
          const fresh = createStarterState();
          set({
            room: fresh.room,
            units: fresh.units,
            inventory: fresh.inventory,
            orders: fresh.orders,
            selectedUnitId: null,
            activePickOrderId: null,
            lastError: null,
          });
        },

        clearRoom: () =>
          set({
            units: [],
            inventory: [],
            orders: [],
            selectedUnitId: null,
            activePickOrderId: null,
            lastError: null,
          }),
      };
    },
    {
      name: 'storage-3d-app-state',
      storage: createJSONStorage(() => ssrSafeStorage),
      partialize: (state) => ({
        room: state.room,
        units: state.units,
        inventory: state.inventory,
        orders: state.orders,
      }),
    }
  )
);
