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
    expect(state.room.widthMeters).toBe(6);
    expect(state.room.depthMeters).toBe(4);
    expect(state.room.heightMeters).toBe(3);
    expect(state.units).toHaveLength(2);
    expect(state.inventory).toHaveLength(2);
    expect(state.orders).toEqual([]);
    expect(state.selectedUnitId).toBeNull();
    expect(state.activePickOrderId).toBeNull();
    expect(state.lastError).toBeNull();
  });

  it('updates room dimensions, clamps minimum 2m, and blocks shrinking past existing units', () => {
    const store = useStorageStore.getState();
    expect(store.updateRoomDimensions({ name: 'Warehouse A', widthMeters: 8 })).toBe(true);
    expect(useStorageStore.getState().room.name).toBe('Warehouse A');
    expect(useStorageStore.getState().room.widthMeters).toBe(8);

    // Existing Rack A1 & B1 span x in [-2.5, 2.5], so shrinking width to 4 fails
    expect(store.updateRoomDimensions({ widthMeters: 4 })).toBe(false);
    expect(useStorageStore.getState().room.widthMeters).toBe(8);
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
    expect(added?.label).toBe('Rack 3');
    expect(useStorageStore.getState().selectedUnitId).toBe(added?.id);
    expect(useStorageStore.getState().units).toHaveLength(3);

    // Shrink into an empty 2m x 2m room where a 2m x 0.8m rack fills width and test saturation
    useStorageStore.getState().clearRoom();
    useStorageStore.getState().updateRoomDimensions({ widthMeters: 2, depthMeters: 2, heightMeters: 3 });

    const first = useStorageStore.getState().addUnit('rack');
    const second = useStorageStore.getState().addUnit('rack');
    const third = useStorageStore.getState().addUnit('rack');

    expect(first).not.toBeNull();
    expect(second).not.toBeNull();
    expect(third).toBeNull();
    expect(useStorageStore.getState().lastError).toMatch(/no available space/i);
  });

  it('moves and rotates the selected unit while enforcing bounds and collisions', () => {
    expect(useStorageStore.getState().moveSelectedUnit(0.5, 0)).toBe(false);
    expect(useStorageStore.getState().lastError).toMatch(/no storage unit selected/i);

    useStorageStore.getState().selectUnit('rack-a1');
    expect(useStorageStore.getState().moveSelectedUnit(0, 1)).toBe(true);
    const moved = useStorageStore.getState().units.find((u) => u.id === 'rack-a1');
    expect(moved?.position).toEqual({ x: -1.5, y: 0, z: 0 });
    expect(useStorageStore.getState().lastError).toBeNull();

    // Moving far left out of bounds fails
    expect(useStorageStore.getState().moveSelectedUnit(-2, 0)).toBe(false);
    expect(useStorageStore.getState().lastError).toMatch(/out.*bounds/i);

    // Rotating in open space succeeds
    expect(useStorageStore.getState().rotateSelectedUnit()).toBe(true);
    const rotated = useStorageStore.getState().units.find((u) => u.id === 'rack-a1');
    expect(rotated?.rotationDeg).toBe(90);

    // Moving into Rack B1 triggers collision error
    useStorageStore.getState().selectUnit('rack-b1');
    expect(useStorageStore.getState().moveSelectedUnit(0, 1)).toBe(true);
    expect(useStorageStore.getState().moveSelectedUnit(-2, 0)).toBe(false);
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

  it('validates check-ins against unit existence, shelf bounds, and quantity', () => {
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

    expect(
      useStorageStore.getState().checkIn({
        sku: 'BOX-WINTER',
        name: 'Winter Gear Tote',
        quantity: 0,
        unitId: 'rack-a1',
        shelfLevel: 1,
      })
    ).toBe(false);
    expect(useStorageStore.getState().lastError).toMatch(/greater than zero/i);

    // Merging into existing slot
    expect(
      useStorageStore.getState().checkIn({
        sku: 'BOX-WINTER',
        name: 'Winter Gear Tote',
        quantity: 2,
        unitId: 'rack-a1',
        shelfLevel: 1,
      })
    ).toBe(true);
    const winter = useStorageStore.getState().inventory.find((i) => i.sku === 'BOX-WINTER');
    expect(winter?.quantity).toBe(5);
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
      { unitId: 'rack-a1', shelfLevel: 1 },
      { unitId: 'rack-b1', shelfLevel: 2 },
    ]);

    expect(useStorageStore.getState().completeOrder(order1!.id)).toBe(true);
    const after = useStorageStore.getState();
    expect(after.activePickOrderId).toBeNull();
    expect(after.orders[0].status).toBe('completed');
    // BOX-WINTER (qty 3 - 3 = 0) removed, TOOL-DRILL (qty 2 - 1 = 1) remains
    expect(after.inventory).toHaveLength(1);
    expect(after.inventory[0].sku).toBe('TOOL-DRILL');
    expect(after.inventory[0].quantity).toBe(1);
  });

  it('clears room while preserving room dimensions and resets demo data cleanly', () => {
    useStorageStore.getState().updateRoomDimensions({ widthMeters: 10, depthMeters: 8 });
    useStorageStore.getState().selectUnit('rack-a1');
    useStorageStore.getState().clearRoom();

    let state = useStorageStore.getState();
    expect(state.room.widthMeters).toBe(10);
    expect(state.room.depthMeters).toBe(8);
    expect(state.units).toEqual([]);
    expect(state.inventory).toEqual([]);
    expect(state.orders).toEqual([]);
    expect(state.selectedUnitId).toBeNull();
    expect(state.activePickOrderId).toBeNull();

    state.resetDemoData();
    state = useStorageStore.getState();
    expect(state.room.widthMeters).toBe(6);
    expect(state.units).toHaveLength(2);
    expect(state.inventory).toHaveLength(2);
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
    expect(state.units).toHaveLength(2);
    expect(state.inventory).toHaveLength(2);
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
    expect(state.units).toHaveLength(2);

    // Deleting the last remaining room is blocked
    expect(useStorageStore.getState().deleteRoom('room-main')).toBe(false);
    expect(useStorageStore.getState().lastError).toMatch(/last remaining/i);
  });

  it('moves a unit directly to snapped floor coordinates and rejects bounds or collisions', () => {
    expect(useStorageStore.getState().moveUnitToPosition('missing-unit', 0, 0)).toBe(false);
    expect(useStorageStore.getState().lastError).toMatch(/not found/i);

    // Move rack-a1 from (-1.5, -1) to snapped (0, 1)
    expect(useStorageStore.getState().moveUnitToPosition('rack-a1', 0.12, 0.88)).toBe(true);
    const moved = useStorageStore.getState().units.find((u) => u.id === 'rack-a1');
    expect(moved?.position).toEqual({ x: 0, y: 0, z: 1 });
    expect(useStorageStore.getState().lastError).toBeNull();

    // Synced inside rooms array as well
    const activeInRooms = useStorageStore
      .getState()
      .rooms.find((r) => r.room.id === useStorageStore.getState().activeRoomId);
    expect(activeInRooms?.units.find((u) => u.id === 'rack-a1')?.position).toEqual({
      x: 0,
      y: 0,
      z: 1,
    });

    // Collision with rack-b1 at (1.5, -1)
    expect(useStorageStore.getState().moveUnitToPosition('rack-a1', 1.4, -0.9)).toBe(false);
    expect(useStorageStore.getState().lastError).toMatch(/collides/i);

    // Out of bounds
    expect(useStorageStore.getState().moveUnitToPosition('rack-a1', 2.8, 0)).toBe(false);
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

  it('migrates v0/v1 persisted state cleanly into v2 multi-room format', () => {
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
      units: [],
      inventory: [],
      orders: [],
    };

    const migrated = migrate!(legacyV1, 1) as {
      rooms: { room: { id: string; name: string } }[];
      activeRoomId: string;
      room: { id: string; name: string };
      units: unknown[];
      inventory: unknown[];
      orders: unknown[];
    };

    expect(migrated.activeRoomId).toBe('room-legacy');
    expect(migrated.room.name).toBe('Legacy Garage');
    expect(migrated.rooms).toHaveLength(1);
    expect(migrated.rooms[0].room.id).toBe('room-legacy');
  });
});
