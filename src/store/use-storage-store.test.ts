import { beforeEach, describe, expect, it } from 'vitest';
import { getHighlightedSlotsForOrder } from '@/domain/storage';
import { ssrSafeStorage, useStorageStore } from '@/store/use-storage-store';

describe('useStorageStore', () => {
  beforeEach(() => {
    useStorageStore.getState().resetDemoData();
  });

  it('persists cleanly using SSR/Node-safe in-memory storage adapter', async () => {
    await ssrSafeStorage.setItem('test-key', '{"ok":true}');
    expect(await ssrSafeStorage.getItem('test-key')).toBe('{"ok":true}');
    await ssrSafeStorage.removeItem('test-key');
    expect(await ssrSafeStorage.getItem('test-key')).toBeNull();
  });

  it('initializes with starter room, racks, inventory, and empty orders', () => {
    const state = useStorageStore.getState();
    expect(state.room.widthMeters).toBe(10);
    expect(state.room.depthMeters).toBe(8);
    expect(state.room.heightMeters).toBe(4.5);
    expect(state.room.gridStepMeters).toBe(0.2);
    expect(state.units).toHaveLength(4);
    expect(state.inventory).toHaveLength(3);
    expect(state.orders).toEqual([]);
    expect(state.selectedUnitId).toBeNull();
    expect(state.activePickOrderId).toBeNull();
    expect(state.lastError).toBeNull();
  });

  it('updates room dimensions, clamps minimum 2m, and blocks shrinking past existing units', () => {
    const store = useStorageStore.getState();
    expect(store.updateRoomDimensions({ name: 'Warehouse A', widthMeters: 12 })).toBe(true);
    expect(useStorageStore.getState().room.name).toBe('Warehouse A');
    expect(useStorageStore.getState().room.widthMeters).toBe(12);

    // Existing Rack A1 & B1 span x in [-3.4, 3.4], so shrinking width to 6 fails
    expect(store.updateRoomDimensions({ widthMeters: 6 })).toBe(false);
    expect(useStorageStore.getState().room.widthMeters).toBe(12);
    expect(useStorageStore.getState().lastError).toMatch(/rack/i);

    useStorageStore.getState().clearError();
    expect(useStorageStore.getState().lastError).toBeNull();

    // Clear room, then verify clamping to >= 2m
    useStorageStore.getState().clearRoom();
    expect(
      useStorageStore.getState().updateRoomDimensions({
        widthMeters: 1,
        depthMeters: 0.5,
        heightMeters: 1.2,
      })
    ).toBe(true);
    expect(useStorageStore.getState().room).toMatchObject({
      widthMeters: 2,
      depthMeters: 2,
      heightMeters: 2,
    });
  });

  it('adds units with unique labels, selects them, and sets lastError when room is full', () => {
    const added = useStorageStore.getState().addUnit('rack');
    expect(added).not.toBeNull();
    expect(added?.label).toBe('Euro Rack 3');
    expect(added?.slotsPerLevel).toBe(3);
    expect(added?.hasGroundLevel).toBe(true);
    expect(useStorageStore.getState().selectedUnitId).toBe(added?.id);
    expect(useStorageStore.getState().units).toHaveLength(5);

    // Shrink into an empty 2.8m x 2.4m room where a 2.8m x 1.2m Euro rack fills width and test saturation
    useStorageStore.getState().clearRoom();
    useStorageStore.getState().updateRoomDimensions({ widthMeters: 2.8, depthMeters: 2.4, heightMeters: 4 });

    const first = useStorageStore.getState().addUnit('rack');
    const second = useStorageStore.getState().addUnit('rack');
    const third = useStorageStore.getState().addUnit('rack');

    expect(first).not.toBeNull();
    expect(second).not.toBeNull();
    expect(third).toBeNull();
    expect(useStorageStore.getState().lastError).toMatch(/no available space/i);
  });

  it('moves and rotates the selected unit while enforcing bounds and collisions', () => {
    expect(useStorageStore.getState().moveSelectedUnit(0.2, 0)).toBe(false);
    expect(useStorageStore.getState().lastError).toMatch(/no storage unit selected/i);

    useStorageStore.getState().selectUnit('rack-a1');
    expect(useStorageStore.getState().moveSelectedUnit(0, 1.0)).toBe(true);
    const moved = useStorageStore.getState().units.find((u) => u.id === 'rack-a1');
    expect(moved?.position).toEqual({ x: -2.0, y: 0, z: -1.6 });
    expect(useStorageStore.getState().lastError).toBeNull();

    // Moving far left out of bounds fails
    expect(useStorageStore.getState().moveSelectedUnit(-2, 0)).toBe(false);
    expect(useStorageStore.getState().lastError).toMatch(/out.*bounds/i);

    // Rotating in open space succeeds
    expect(useStorageStore.getState().rotateSelectedUnit()).toBe(true);
    const rotated = useStorageStore.getState().units.find((u) => u.id === 'rack-a1');
    expect(rotated?.rotationDeg).toBe(90);

    // Moving Rack B1 into rotated Rack A1 triggers collision error
    useStorageStore.getState().selectUnit('rack-b1');
    expect(useStorageStore.getState().moveSelectedUnit(0, 1.0)).toBe(true);
    expect(useStorageStore.getState().moveSelectedUnit(-3.2, 0)).toBe(false);
    expect(useStorageStore.getState().lastError).toMatch(/collides/i);
  });

  it('blocks removing units with inventory and removes empty units cleanly', () => {
    expect(useStorageStore.getState().removeUnit('rack-a1')).toBe(false);
    expect(useStorageStore.getState().lastError).toMatch(/inventory/i);

    const shelf = useStorageStore.getState().addUnit('shelf');
    expect(shelf).not.toBeNull();
    expect(useStorageStore.getState().selectedUnitId).toBe(shelf!.id);

    expect(useStorageStore.getState().removeUnit(shelf!.id)).toBe(true);
    expect(useStorageStore.getState().selectedUnitId).toBeNull();
    expect(useStorageStore.getState().units.find((u) => u.id === shelf!.id)).toBeUndefined();
  });

  it('validates check-ins against unit existence, shelf bounds, pallet slot bounds, and quantity', () => {
    expect(
      useStorageStore.getState().checkIn({
        sku: 'NEW-SKU',
        name: 'New Item',
        quantity: 2,
        unitId: 'missing-unit',
        shelfLevel: 1,
      })
    ).toBe(false);
    expect(useStorageStore.getState().lastError).toMatch(/does not exist/i);

    expect(
      useStorageStore.getState().checkIn({
        sku: 'NEW-SKU',
        name: 'New Item',
        quantity: 2,
        unitId: 'rack-a1',
        shelfLevel: 5,
      })
    ).toBe(false);
    expect(useStorageStore.getState().lastError).toMatch(/shelf level/i);

    // Out-of-range palletSlot rejected for multi-slot rack and single-slot pallet
    expect(
      useStorageStore.getState().checkIn({
        sku: 'NEW-SKU',
        name: 'New Item',
        quantity: 2,
        unitId: 'rack-a1',
        shelfLevel: 1,
        palletSlot: 4,
      })
    ).toBe(false);
    expect(useStorageStore.getState().lastError).toMatch(/pallet slot/i);

    expect(
      useStorageStore.getState().checkIn({
        sku: 'NEW-SKU',
        name: 'New Item',
        quantity: 2,
        unitId: 'pallet-p1',
        shelfLevel: 1,
        palletSlot: 2,
      })
    ).toBe(false);
    expect(useStorageStore.getState().lastError).toMatch(/pallet slot/i);

    expect(
      useStorageStore.getState().checkIn({
        sku: 'BOX-WINTER',
        name: 'Winter Gear Pallets',
        quantity: 0,
        unitId: 'rack-a1',
        shelfLevel: 1,
      })
    ).toBe(false);
    expect(useStorageStore.getState().lastError).toMatch(/greater than zero/i);

    // Merging into existing slot (omitted palletSlot defaults to 1)
    expect(
      useStorageStore.getState().checkIn({
        sku: 'BOX-WINTER',
        name: 'Winter Gear Pallets',
        quantity: 2,
        unitId: 'rack-a1',
        shelfLevel: 1,
      })
    ).toBe(true);
    const winterSlot1 = useStorageStore
      .getState()
      .inventory.find((i) => i.sku === 'BOX-WINTER' && i.palletSlot === 1);
    expect(winterSlot1?.quantity).toBe(5);

    // Checking in same SKU on palletSlot 2 creates a distinct inventory entry
    expect(
      useStorageStore.getState().checkIn({
        sku: 'BOX-WINTER',
        name: 'Winter Gear Pallets',
        quantity: 4,
        unitId: 'rack-a1',
        shelfLevel: 1,
        palletSlot: 2,
      })
    ).toBe(true);
    const winterSlot2 = useStorageStore
      .getState()
      .inventory.find((i) => i.sku === 'BOX-WINTER' && i.palletSlot === 2);
    expect(winterSlot2?.quantity).toBe(4);
    expect(winterSlot2?.palletSlot).toBe(2);
  });

  it('creates orders with auto references, tracks active pick order, and completes orders atomically', () => {
    const winterItem = useStorageStore.getState().inventory.find((i) => i.sku === 'BOX-WINTER')!;
    const drillItem = useStorageStore.getState().inventory.find((i) => i.sku === 'TOOL-DRILL')!;

    // Excessive quantity fails
    const badOrder = useStorageStore
      .getState()
      .createOrder([{ itemId: winterItem.id, quantityRequested: 99 }]);
    expect(badOrder).toBeNull();
    expect(useStorageStore.getState().lastError).toMatch(/insufficient stock/i);

    const order1 = useStorageStore.getState().createOrder([
      { itemId: winterItem.id, quantityRequested: 3 },
      { itemId: drillItem.id, quantityRequested: 1 },
    ]);
    expect(order1).not.toBeNull();
    expect(order1?.reference).toBe('OUT-001');
    expect(order1?.status).toBe('pending');

    useStorageStore.getState().setActivePickOrder(order1!.id);
    expect(useStorageStore.getState().activePickOrderId).toBe(order1!.id);

    const highlighted = getHighlightedSlotsForOrder(
      order1!,
      useStorageStore.getState().inventory
    );
    expect(highlighted).toEqual([
      { unitId: 'rack-a1', shelfLevel: 1, palletSlot: 1 },
      { unitId: 'rack-a1', shelfLevel: 2, palletSlot: 2 },
    ]);

    expect(useStorageStore.getState().completeOrder(order1!.id)).toBe(true);
    const after = useStorageStore.getState();
    expect(after.activePickOrderId).toBeNull();
    expect(after.orders[0].status).toBe('completed');
    // BOX-WINTER (qty 3 - 3 = 0) removed; TOOL-DRILL (qty 2 - 1 = 1) & EUR-STAGE-01 (qty 4) remain
    expect(after.inventory).toHaveLength(2);
    expect(after.inventory.find((i) => i.sku === 'TOOL-DRILL')?.quantity).toBe(1);
    expect(after.inventory.find((i) => i.sku === 'EUR-STAGE-01')?.quantity).toBe(4);
  });

  it('clears room while preserving room dimensions and resets demo data cleanly', () => {
    useStorageStore.getState().updateRoomDimensions({ widthMeters: 12, depthMeters: 10 });
    useStorageStore.getState().selectUnit('rack-a1');
    useStorageStore.getState().clearRoom();

    let state = useStorageStore.getState();
    expect(state.room.widthMeters).toBe(12);
    expect(state.room.depthMeters).toBe(10);
    expect(state.units).toEqual([]);
    expect(state.inventory).toEqual([]);
    expect(state.orders).toEqual([]);
    expect(state.selectedUnitId).toBeNull();
    expect(state.activePickOrderId).toBeNull();

    state.resetDemoData();
    state = useStorageStore.getState();
    expect(state.room.widthMeters).toBe(10);
    expect(state.units).toHaveLength(4);
    expect(state.inventory).toHaveLength(3);
    expect(state.rooms).toHaveLength(1);
    expect(state.activeRoomId).toBe('room-main');
  });

  it('creates, switches, renames, and deletes rooms while isolating units and inventory', () => {
    const store = useStorageStore.getState();
    expect(store.rooms).toHaveLength(1);
    expect(store.activeRoomId).toBe('room-main');

    // Empty name is rejected
    expect(store.createRoom('   ')).toBeNull();
    expect(useStorageStore.getState().lastError).toMatch(/room name/i);

    // Create second room with dimension clamping (>= 2m)
    const bay2 = useStorageStore
      .getState()
      .createRoom('  Overflow Bay  ', { widthMeters: 1.5, depthMeters: 8, heightMeters: 4 });
    expect(bay2).not.toBeNull();
    expect(bay2?.room.name).toBe('Overflow Bay');
    expect(bay2?.room.widthMeters).toBe(2);
    expect(bay2?.room.depthMeters).toBe(8);
    expect(bay2?.room.heightMeters).toBe(4);

    let state = useStorageStore.getState();
    expect(state.rooms).toHaveLength(2);
    expect(state.activeRoomId).toBe(bay2!.room.id);
    expect(state.units).toEqual([]);
    expect(state.inventory).toEqual([]);

    // Populate second room independently
    const bin = useStorageStore.getState().addUnit('bin');
    expect(bin).not.toBeNull();
    expect(
      useStorageStore.getState().checkIn({
        sku: 'BAY2-SKU',
        name: 'Overflow Tote',
        quantity: 4,
        unitId: bin!.id,
        shelfLevel: 1,
      })
    ).toBe(true);
    expect(useStorageStore.getState().units).toHaveLength(1);
    expect(useStorageStore.getState().inventory).toHaveLength(1);

    // Switch back to main room and verify original state is preserved
    expect(useStorageStore.getState().switchRoom('room-main')).toBe(true);
    state = useStorageStore.getState();
    expect(state.activeRoomId).toBe('room-main');
    expect(state.units).toHaveLength(4);
    expect(state.inventory).toHaveLength(3);
    expect(state.selectedUnitId).toBeNull();

    // Switching to unknown room fails
    expect(useStorageStore.getState().switchRoom('missing-room')).toBe(false);
    expect(useStorageStore.getState().lastError).toMatch(/not found/i);

    // Rename both active and inactive rooms
    expect(useStorageStore.getState().renameRoom('room-main', '  Primary Warehouse  ')).toBe(true);
    expect(useStorageStore.getState().room.name).toBe('Primary Warehouse');
    expect(useStorageStore.getState().renameRoom(bay2!.room.id, 'Cold Bay')).toBe(true);
    expect(
      useStorageStore.getState().rooms.find((r) => r.room.id === bay2!.room.id)?.room.name
    ).toBe('Cold Bay');
    expect(useStorageStore.getState().renameRoom('room-main', '   ')).toBe(false);

    // Switch to bay2 and delete it; active room switches cleanly back to remaining room
    expect(useStorageStore.getState().switchRoom(bay2!.room.id)).toBe(true);
    expect(useStorageStore.getState().units).toHaveLength(1);
    expect(useStorageStore.getState().deleteRoom(bay2!.room.id)).toBe(true);

    state = useStorageStore.getState();
    expect(state.rooms).toHaveLength(1);
    expect(state.activeRoomId).toBe('room-main');
    expect(state.room.name).toBe('Primary Warehouse');
    expect(state.units).toHaveLength(4);

    // Deleting the last remaining room is blocked
    expect(useStorageStore.getState().deleteRoom('room-main')).toBe(false);
    expect(useStorageStore.getState().lastError).toMatch(/last remaining/i);
  });

  it('moves a unit directly to snapped floor coordinates and rejects bounds or collisions', () => {
    expect(useStorageStore.getState().moveUnitToPosition('missing-unit', 0, 0)).toBe(false);
    expect(useStorageStore.getState().lastError).toMatch(/not found/i);

    // Move rack-a1 from (-2.0, -2.6) to snapped (0.2, -0.2)
    expect(useStorageStore.getState().moveUnitToPosition('rack-a1', 0.12, -0.18)).toBe(true);
    const moved = useStorageStore.getState().units.find((u) => u.id === 'rack-a1');
    expect(moved?.position).toEqual({ x: 0.2, y: 0, z: -0.2 });
    expect(useStorageStore.getState().lastError).toBeNull();

    // Synced inside rooms array as well
    const activeInRooms = useStorageStore
      .getState()
      .rooms.find((r) => r.room.id === useStorageStore.getState().activeRoomId);
    expect(activeInRooms?.units.find((u) => u.id === 'rack-a1')?.position).toEqual({
      x: 0.2,
      y: 0,
      z: -0.2,
    });

    // Collision with rack-b1 at (2.0, -2.6)
    expect(useStorageStore.getState().moveUnitToPosition('rack-a1', 1.4, -2.5)).toBe(false);
    expect(useStorageStore.getState().lastError).toMatch(/collides/i);

    // Out of bounds (x=4.0 -> spans [2.6, 5.4] outside [-5, 5])
    expect(useStorageStore.getState().moveUnitToPosition('rack-a1', 4.0, 0)).toBe(false);
    expect(useStorageStore.getState().lastError).toMatch(/outside room bounds/i);
  });

  it('clears only the active room while preserving other rooms', () => {
    const second = useStorageStore.getState().createRoom('Bay 2');
    expect(second).not.toBeNull();
    const shelf = useStorageStore.getState().addUnit('shelf');
    expect(shelf).not.toBeNull();

    expect(useStorageStore.getState().switchRoom('room-main')).toBe(true);
    useStorageStore.getState().clearRoom();

    expect(useStorageStore.getState().units).toEqual([]);
    expect(useStorageStore.getState().inventory).toEqual([]);
    expect(useStorageStore.getState().orders).toEqual([]);

    expect(useStorageStore.getState().switchRoom(second!.room.id)).toBe(true);
    expect(useStorageStore.getState().units).toHaveLength(1);
    expect(useStorageStore.getState().units[0].id).toBe(shelf!.id);
  });

  it('migrates v0/v1 and v2 persisted state cleanly into v3 Euro-pallet format', () => {
    const migrate = useStorageStore.persist.getOptions().migrate;
    expect(migrate).toBeDefined();

    const legacyV1 = {
      room: {
        id: 'room-legacy',
        name: 'Legacy Garage',
        widthMeters: 7,
        depthMeters: 5,
        heightMeters: 3,
        gridStepMeters: 0.5,
      },
      units: [
        {
          id: 'rack-old',
          label: 'Rack Old',
          kind: 'rack',
          position: { x: 0, y: 0, z: 0 },
          dimensions: { x: 2, y: 2.2, z: 0.8 },
          rotationDeg: 0,
          shelfLevels: 4,
        },
      ],
      inventory: [
        {
          id: 'item-old',
          sku: 'OLD-1',
          name: 'Legacy Box',
          quantity: 2,
          unitId: 'rack-old',
          shelfLevel: 1,
          checkedInAtIso: '2026-12-14T10:00:00Z',
        },
      ],
      orders: [],
    };

    const migratedV1 = migrate!(legacyV1, 1) as {
      rooms: {
        room: { id: string; name: string };
        units: { slotsPerLevel: number; hasGroundLevel?: boolean }[];
        inventory: { palletSlot?: number }[];
      }[];
      activeRoomId: string;
      room: { id: string; name: string };
      units: { slotsPerLevel: number; hasGroundLevel?: boolean }[];
      inventory: { palletSlot?: number }[];
      orders: unknown[];
    };

    expect(migratedV1.activeRoomId).toBe('room-legacy');
    expect(migratedV1.room.name).toBe('Legacy Garage');
    expect(migratedV1.rooms).toHaveLength(1);
    expect(migratedV1.rooms[0].room.id).toBe('room-legacy');
    expect(migratedV1.units[0].slotsPerLevel).toBe(3);
    expect(migratedV1.units[0].hasGroundLevel).toBe(true);
    expect(migratedV1.inventory[0].palletSlot).toBe(1);

    const legacyV2 = {
      activeRoomId: 'room-v2',
      rooms: [
        {
          room: {
            id: 'room-v2',
            name: 'V2 Warehouse',
            widthMeters: 8,
            depthMeters: 6,
            heightMeters: 3.5,
            gridStepMeters: 0.5,
          },
          units: [
            {
              id: 'shelf-v2',
              label: 'Shelf 1',
              kind: 'shelf',
              position: { x: 0, y: 0, z: 0 },
              dimensions: { x: 1.4, y: 1.8, z: 0.6 },
              rotationDeg: 0,
              shelfLevels: 3,
            },
            {
              id: 'pallet-v2',
              label: 'Pallet 1',
              kind: 'pallet',
              position: { x: 2, y: 0, z: 0 },
              dimensions: { x: 1.2, y: 0.4, z: 1.0 },
              rotationDeg: 0,
              shelfLevels: 1,
            },
          ],
          inventory: [
            {
              id: 'item-v2-a',
              sku: 'SKU-A',
              name: 'Item A',
              quantity: 5,
              unitId: 'shelf-v2',
              shelfLevel: 1,
              checkedInAtIso: '2026-12-14T10:00:00Z',
            },
            {
              id: 'item-v2-b',
              sku: 'SKU-B',
              name: 'Item B',
              quantity: 1,
              unitId: 'pallet-v2',
              shelfLevel: 1,
              palletSlot: 1,
              checkedInAtIso: '2026-12-14T10:00:00Z',
            },
          ],
          orders: [],
        },
      ],
    };

    const migratedV2 = migrate!(legacyV2, 2) as typeof migratedV1;
    expect(migratedV2.activeRoomId).toBe('room-v2');
    expect(migratedV2.units[0]).toMatchObject({ slotsPerLevel: 2, hasGroundLevel: false });
    expect(migratedV2.units[1]).toMatchObject({ slotsPerLevel: 1, hasGroundLevel: true });
    expect(migratedV2.inventory[0].palletSlot).toBe(1);
    expect(migratedV2.inventory[1].palletSlot).toBe(1);
  });
});
