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
  });
});
