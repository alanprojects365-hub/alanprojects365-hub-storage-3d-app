import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware';
import {
  checkInItem,
  createDefaultRoom,
  createOrderOut,
  createRoomWorkspace,
  createStarterState,
  fulfillOrderOut,
  findFirstValidPlacement,
  isUnitWithinRoom,
  moveUnitByDelta,
  placeUnitAtPosition,
  rotateUnit90,
  UNIT_PRESETS,
  type InventoryItem,
  type RoomWorkspace,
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
  palletSlot?: number;
};

export type RoomDimensionsPatch = Partial<
  Pick<StorageRoom, 'name' | 'widthMeters' | 'depthMeters' | 'heightMeters'>
>;

export type StorageStoreState = {
  rooms: RoomWorkspace[];
  activeRoomId: string;
  room: StorageRoom;
  units: StorageUnit[];
  inventory: InventoryItem[];
  orders: StorageOrder[];
  selectedUnitId: string | null;
  activePickOrderId: string | null;
  lastError: string | null;
  clearError: () => void;
  selectUnit: (unitId: string | null) => void;
  switchRoom: (roomId: string) => boolean;
  createRoom: (
    name: string,
    dimensions?: { widthMeters?: number; depthMeters?: number; heightMeters?: number }
  ) => RoomWorkspace | null;
  renameRoom: (roomId: string, name: string) => boolean;
  deleteRoom: (roomId: string) => boolean;
  updateRoomDimensions: (patch: RoomDimensionsPatch) => boolean;
  addUnit: (kind: StorageUnitKind) => StorageUnit | null;
  moveSelectedUnit: (dx: number, dz: number) => boolean;
  moveUnitToPosition: (unitId: string, targetX: number, targetZ: number) => boolean;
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

type PersistedStorageState = {
  rooms: RoomWorkspace[];
  activeRoomId: string;
  room: StorageRoom;
  units: StorageUnit[];
  inventory: InventoryItem[];
  orders: StorageOrder[];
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

function generateUniqueRoomId(rooms: RoomWorkspace[]): string {
  const existingIds = new Set(rooms.map((entry) => entry.room.id));
  let counter = rooms.length + 1;
  while (existingIds.has(`room-${counter}`)) {
    counter += 1;
  }
  return `room-${counter}`;
}

function syncActiveWorkspaceFields(workspace: RoomWorkspace): Pick<
  StorageStoreState,
  'room' | 'units' | 'inventory' | 'orders'
> {
  return {
    room: workspace.room,
    units: workspace.units,
    inventory: workspace.inventory,
    orders: workspace.orders,
  };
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

function normalizeWorkspaceForV3(
  workspace: Partial<RoomWorkspace>,
  fallbackRoom: StorageRoom
): RoomWorkspace {
  const rawUnits = Array.isArray(workspace.units) ? workspace.units : [];
  const rawInventory = Array.isArray(workspace.inventory) ? workspace.inventory : [];
  const rawOrders = Array.isArray(workspace.orders) ? workspace.orders : [];

  return {
    room: workspace.room ?? fallbackRoom,
    units: rawUnits.map((unit) => {
      const preset = UNIT_PRESETS[unit.kind] ?? UNIT_PRESETS.rack;
      return {
        ...unit,
        slotsPerLevel: unit.slotsPerLevel ?? preset.slotsPerLevel,
        hasGroundLevel: unit.hasGroundLevel ?? preset.hasGroundLevel,
      };
    }),
    inventory: rawInventory.map((item) => ({
      ...item,
      palletSlot: item.palletSlot ?? 1,
    })),
    orders: rawOrders,
  };
}

function migratePersistedStorageState(
  persistedState: unknown,
  version: number
): PersistedStorageState {
  const fallback = createStarterState();

  if (!persistedState || typeof persistedState !== 'object') {
    return {
      rooms: [fallback],
      activeRoomId: fallback.room.id,
      ...syncActiveWorkspaceFields(fallback),
    };
  }

  const candidate = persistedState as Partial<PersistedStorageState>;

  if (version >= 2 && Array.isArray(candidate.rooms) && candidate.rooms.length > 0) {
    const rooms =
      version < 3
        ? candidate.rooms.map((entry) => normalizeWorkspaceForV3(entry, fallback.room))
        : candidate.rooms;
    const active =
      rooms.find((entry) => entry.room.id === candidate.activeRoomId) ?? rooms[0];
    return {
      rooms,
      activeRoomId: active.room.id,
      ...syncActiveWorkspaceFields(active),
    };
  }

  const workspace = normalizeWorkspaceForV3(
    {
      room: candidate.room,
      units: Array.isArray(candidate.units) ? candidate.units : fallback.units,
      inventory: Array.isArray(candidate.inventory) ? candidate.inventory : fallback.inventory,
      orders: Array.isArray(candidate.orders) ? candidate.orders : fallback.orders,
    },
    fallback.room
  );

  return {
    rooms: [workspace],
    activeRoomId: workspace.room.id,
    ...syncActiveWorkspaceFields(workspace),
  };
}

const starter = createStarterState();

export const useStorageStore = create<StorageStoreState>()(
  persist(
    (set, get) => {
      const updateActiveWorkspace = (
        updater: (workspace: RoomWorkspace) => RoomWorkspace,
        extraState: Partial<StorageStoreState> = {}
      ) => {
        const state = get();
        const activeWorkspace: RoomWorkspace = state.rooms.find(
          (entry) => entry.room.id === state.activeRoomId
        ) ?? {
          room: state.room,
          units: state.units,
          inventory: state.inventory,
          orders: state.orders,
        };
        const nextWorkspace = updater(activeWorkspace);
        const nextRooms = state.rooms.some((entry) => entry.room.id === state.activeRoomId)
          ? state.rooms.map((entry) =>
              entry.room.id === state.activeRoomId ? nextWorkspace : entry
            )
          : [...state.rooms, nextWorkspace];

        set({
          rooms: nextRooms,
          activeRoomId: nextWorkspace.room.id,
          ...syncActiveWorkspaceFields(nextWorkspace),
          ...extraState,
        });
      };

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

        updateActiveWorkspace(
          (workspace) => ({
            ...workspace,
            units: workspace.units.map((unit) => (unit.id === selected.id ? result.unit : unit)),
          }),
          { lastError: null }
        );
        return true;
      };

      return {
        rooms: [starter],
        activeRoomId: starter.room.id,
        room: starter.room,
        units: starter.units,
        inventory: starter.inventory,
        orders: starter.orders,
        selectedUnitId: null,
        activePickOrderId: null,
        lastError: null,

        clearError: () => set({ lastError: null }),

        selectUnit: (unitId) => set({ selectedUnitId: unitId }),

        switchRoom: (roomId) => {
          const state = get();
          const target = state.rooms.find((entry) => entry.room.id === roomId);
          if (!target) {
            set({ lastError: 'Storage room not found.' });
            return false;
          }

          set({
            activeRoomId: target.room.id,
            ...syncActiveWorkspaceFields(target),
            selectedUnitId: null,
            activePickOrderId: null,
            lastError: null,
          });
          return true;
        },

        createRoom: (name, dimensions) => {
          const trimmedName = name.trim();
          if (!trimmedName) {
            set({ lastError: 'Room name is required.' });
            return null;
          }

          const defaultRoom = createDefaultRoom();
          const widthMeters =
            dimensions?.widthMeters !== undefined
              ? Math.max(2, dimensions.widthMeters)
              : defaultRoom.widthMeters;
          const depthMeters =
            dimensions?.depthMeters !== undefined
              ? Math.max(2, dimensions.depthMeters)
              : defaultRoom.depthMeters;
          const heightMeters =
            dimensions?.heightMeters !== undefined
              ? Math.max(2, dimensions.heightMeters)
              : defaultRoom.heightMeters;

          if (
            !Number.isFinite(widthMeters) ||
            !Number.isFinite(depthMeters) ||
            !Number.isFinite(heightMeters)
          ) {
            set({ lastError: 'Room dimensions must be valid numbers.' });
            return null;
          }

          const state = get();
          const workspace = createRoomWorkspace({
            id: generateUniqueRoomId(state.rooms),
            name: trimmedName,
            widthMeters,
            depthMeters,
            heightMeters,
          });

          set({
            rooms: [...state.rooms, workspace],
            activeRoomId: workspace.room.id,
            ...syncActiveWorkspaceFields(workspace),
            selectedUnitId: null,
            activePickOrderId: null,
            lastError: null,
          });
          return workspace;
        },

        renameRoom: (roomId, name) => {
          const trimmedName = name.trim();
          if (!trimmedName) {
            set({ lastError: 'Room name is required.' });
            return false;
          }

          const state = get();
          const target = state.rooms.find((entry) => entry.room.id === roomId);
          if (!target) {
            set({ lastError: 'Storage room not found.' });
            return false;
          }

          const updatedRoom: StorageRoom = {
            ...target.room,
            name: trimmedName,
          };
          const nextRooms = state.rooms.map((entry) =>
            entry.room.id === roomId ? { ...entry, room: updatedRoom } : entry
          );

          set({
            rooms: nextRooms,
            ...(roomId === state.activeRoomId ? { room: updatedRoom } : {}),
            lastError: null,
          });
          return true;
        },

        deleteRoom: (roomId) => {
          const state = get();
          if (state.rooms.length <= 1) {
            set({ lastError: 'Cannot delete the last remaining storage room.' });
            return false;
          }

          const target = state.rooms.find((entry) => entry.room.id === roomId);
          if (!target) {
            set({ lastError: 'Storage room not found.' });
            return false;
          }

          const nextRooms = state.rooms.filter((entry) => entry.room.id !== roomId);
          if (roomId === state.activeRoomId) {
            const nextActive = nextRooms[0];
            set({
              rooms: nextRooms,
              activeRoomId: nextActive.room.id,
              ...syncActiveWorkspaceFields(nextActive),
              selectedUnitId: null,
              activePickOrderId: null,
              lastError: null,
            });
          } else {
            set({
              rooms: nextRooms,
              lastError: null,
            });
          }
          return true;
        },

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

          updateActiveWorkspace((workspace) => ({ ...workspace, room: nextRoom }), {
            lastError: null,
          });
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

          updateActiveWorkspace(
            (workspace) => ({
              ...workspace,
              units: [...workspace.units, placed],
            }),
            {
              selectedUnitId: placed.id,
              lastError: null,
            }
          );
          return placed;
        },

        moveSelectedUnit: (dx, dz) =>
          applySelectedTransform('move', (unit, units, room) =>
            moveUnitByDelta(unit, dx, dz, units, room)
          ),

        moveUnitToPosition: (unitId, targetX, targetZ) => {
          if (!Number.isFinite(targetX) || !Number.isFinite(targetZ)) {
            set({ lastError: 'Target coordinates must be valid numbers.' });
            return false;
          }

          const state = get();
          const target = state.units.find((unit) => unit.id === unitId);
          if (!target) {
            set({ lastError: 'Storage unit not found.' });
            return false;
          }

          const result = placeUnitAtPosition(target, targetX, targetZ, state.units, state.room);
          if (!result.ok) {
            set({ lastError: formatTransformError('move', result.reason) });
            return false;
          }

          updateActiveWorkspace(
            (workspace) => ({
              ...workspace,
              units: workspace.units.map((unit) => (unit.id === unitId ? result.unit : unit)),
            }),
            { lastError: null }
          );
          return true;
        },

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

          updateActiveWorkspace(
            (workspace) => ({
              ...workspace,
              units: workspace.units.filter((unit) => unit.id !== unitId),
            }),
            {
              selectedUnitId: state.selectedUnitId === unitId ? null : state.selectedUnitId,
              lastError: null,
            }
          );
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

          const maxSlots =
            targetUnit.slotsPerLevel ?? UNIT_PRESETS[targetUnit.kind].slotsPerLevel;
          const palletSlot = input.palletSlot ?? 1;
          if (!Number.isInteger(palletSlot) || palletSlot < 1 || palletSlot > maxSlots) {
            set({
              lastError: `Pallet slot must be between 1 and ${maxSlots} for "${targetUnit.label}".`,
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
              palletSlot,
            });
            updateActiveWorkspace(
              (workspace) => ({
                ...workspace,
                inventory: nextInventory,
              }),
              { lastError: null }
            );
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
            updateActiveWorkspace(
              (workspace) => ({
                ...workspace,
                orders: [...workspace.orders, order],
              }),
              { lastError: null }
            );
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
            updateActiveWorkspace(
              (workspace) => ({
                ...workspace,
                inventory: result.inventory,
                orders: workspace.orders.map((order) =>
                  order.id === orderId ? result.order : order
                ),
              }),
              {
                activePickOrderId:
                  state.activePickOrderId === orderId ? null : state.activePickOrderId,
                lastError: null,
              }
            );
            return true;
          } catch (error) {
            set({ lastError: getErrorMessage(error, 'Failed to complete order.') });
            return false;
          }
        },

        resetDemoData: () => {
          const fresh = createStarterState();
          set({
            rooms: [fresh],
            activeRoomId: fresh.room.id,
            ...syncActiveWorkspaceFields(fresh),
            selectedUnitId: null,
            activePickOrderId: null,
            lastError: null,
          });
        },

        clearRoom: () => {
          updateActiveWorkspace(
            (workspace) => ({
              ...workspace,
              units: [],
              inventory: [],
              orders: [],
            }),
            {
              selectedUnitId: null,
              activePickOrderId: null,
              lastError: null,
            }
          );
        },
      };
    },
    {
      name: 'storage-3d-app-state',
      version: 3,
      storage: createJSONStorage(() => ssrSafeStorage),
      migrate: migratePersistedStorageState,
      partialize: (state): PersistedStorageState => ({
        rooms: state.rooms,
        activeRoomId: state.activeRoomId,
        room: state.room,
        units: state.units,
        inventory: state.inventory,
        orders: state.orders,
      }),
    }
  )
);
