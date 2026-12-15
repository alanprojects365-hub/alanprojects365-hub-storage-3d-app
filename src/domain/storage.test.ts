import { describe, expect, it } from 'vitest';
import {
  canPlaceUnit,
  checkInItem,
  fulfillOrderOut,
  getEffectiveFootprint,
  isUnitWithinRoom,
  snapToGrid,
  unitsOverlap,
  type InventoryItem,
  type StorageOrder,
  type StorageRoom,
  type StorageUnit,
} from '@/domain/storage';

const sampleRoom: StorageRoom = {
  id: 'room-1',
  name: 'Main Garage Storage',
  widthMeters: 6,
  depthMeters: 4,
  heightMeters: 3,
  gridStepMeters: 0.5,
};

const rackA: StorageUnit = {
  id: 'rack-a',
  label: 'Rack A1',
  kind: 'rack',
  position: { x: -1, y: 0, z: 0 },
  dimensions: { x: 2, y: 2.2, z: 0.8 },
  rotationDeg: 0,
  shelfLevels: 4,
};

describe('3D storage placement domain', () => {
  it('snaps coordinates to the configured meter grid and ignores non-positive steps', () => {
    expect(snapToGrid(1.24, 0.5)).toBe(1);
    expect(snapToGrid(1.26, 0.5)).toBe(1.5);
    expect(snapToGrid(-0.74, 0.5)).toBe(-0.5);
    expect(snapToGrid(1.234, 0)).toBe(1.234);
    expect(snapToGrid(1.234, -0.5)).toBe(1.234);
  });

  it('computes effective footprint across 90-degree rotations', () => {
    expect(getEffectiveFootprint({ dimensions: { x: 2, y: 2, z: 0.8 }, rotationDeg: 0 })).toEqual({
      width: 2,
      depth: 0.8,
    });
    expect(getEffectiveFootprint({ dimensions: { x: 2, y: 2, z: 0.8 }, rotationDeg: 90 })).toEqual({
      width: 0.8,
      depth: 2,
    });
    expect(getEffectiveFootprint({ dimensions: { x: 2, y: 2, z: 0.8 }, rotationDeg: 180 })).toEqual({
      width: 2,
      depth: 0.8,
    });
    expect(getEffectiveFootprint({ dimensions: { x: 2, y: 2, z: 0.8 }, rotationDeg: 270 })).toEqual({
      width: 0.8,
      depth: 2,
    });
  });

  it('checks room height and rotated wall bounds accurately', () => {
    const tooTall: StorageUnit = {
      ...rackA,
      id: 'rack-tall',
      dimensions: { x: 1, y: 3.1, z: 0.8 },
    };
    expect(isUnitWithinRoom(tooTall, sampleRoom)).toBe(false);

    const rotatedNearWall: StorageUnit = {
      ...rackA,
      id: 'rack-rot',
      position: { x: 2.6, y: 0, z: 0 },
      rotationDeg: 90, // effective width becomes 0.8m -> x spans [2.2, 3.0] within [-3, 3]
    };
    expect(isUnitWithinRoom(rotatedNearWall, sampleRoom)).toBe(true);

    const rotatedOutOfDepth: StorageUnit = {
      ...rackA,
      id: 'rack-rot-out',
      position: { x: 0, y: 0, z: 1.5 },
      rotationDeg: 90, // effective depth becomes 2m -> z spans [0.5, 2.5], outside [-2, 2]
    };
    expect(isUnitWithinRoom(rotatedOutOfDepth, sampleRoom)).toBe(false);
  });

  it('allows valid or edge-adjacent placement and rejects collisions or out-of-bounds racks', () => {
    const validRack: StorageUnit = {
      ...rackA,
      id: 'rack-b',
      label: 'Rack B1',
      position: { x: 1.5, y: 0, z: 0 },
    };
    expect(canPlaceUnit(validRack, [rackA], sampleRoom)).toEqual({ ok: true });

    const edgeTouchingRack: StorageUnit = {
      ...rackA,
      id: 'rack-touch',
      position: { x: 1, y: 0, z: 0 }, // rackA ends at x=0, edgeTouchingRack starts at x=0
    };
    expect(unitsOverlap(rackA, edgeTouchingRack)).toBe(false);
    expect(canPlaceUnit(edgeTouchingRack, [rackA], sampleRoom)).toEqual({ ok: true });

    const collidingRack: StorageUnit = {
      ...rackA,
      id: 'rack-c',
      position: { x: -0.5, y: 0, z: 0 },
    };
    expect(canPlaceUnit(collidingRack, [rackA], sampleRoom)).toEqual({
      ok: false,
      reason: 'collision',
      collidingUnitId: 'rack-a',
    });

    const outOfBoundsRack: StorageUnit = {
      ...rackA,
      id: 'rack-d',
      position: { x: 2.6, y: 0, z: 0 },
    };
    expect(canPlaceUnit(outOfBoundsRack, [rackA], sampleRoom)).toEqual({
      ok: false,
      reason: 'out_of_bounds',
    });
  });

  it('allows moving an existing unit without colliding with its previous self', () => {
    const movedRackA: StorageUnit = {
      ...rackA,
      position: { x: -0.5, y: 0, z: 0 },
    };
    expect(canPlaceUnit(movedRackA, [rackA], sampleRoom)).toEqual({ ok: true });
  });
});

describe('inventory check-in and order-out domain', () => {
  it('merges duplicate SKU check-ins in the same shelf slot and separates different slots', () => {
    const initial: InventoryItem[] = [];
    const first = checkInItem(initial, {
      id: 'item-1',
      sku: 'BOX-WINTER',
      name: 'Winter Gear Tote',
      quantity: 2,
      unitId: 'rack-a',
      shelfLevel: 1,
      checkedInAtIso: '2026-12-14T10:00:00Z',
    });
    const merged = checkInItem(first, {
      id: 'item-2',
      sku: 'BOX-WINTER',
      name: 'Winter Gear Tote',
      quantity: 3,
      unitId: 'rack-a',
      shelfLevel: 1,
      checkedInAtIso: '2026-12-14T11:00:00Z',
    });
    const differentLevel = checkInItem(merged, {
      id: 'item-3',
      sku: 'BOX-WINTER',
      name: 'Winter Gear Tote',
      quantity: 1,
      unitId: 'rack-a',
      shelfLevel: 2,
      checkedInAtIso: '2026-12-14T12:00:00Z',
    });

    expect(merged).toHaveLength(1);
    expect(merged[0].quantity).toBe(5);
    expect(differentLevel).toHaveLength(2);
    expect(differentLevel[1].shelfLevel).toBe(2);
  });

  it('rejects non-positive check-in quantities', () => {
    expect(() =>
      checkInItem([], {
        id: 'item-bad',
        sku: 'SKU-0',
        name: 'Invalid Item',
        quantity: 0,
        unitId: 'rack-a',
        shelfLevel: 1,
      })
    ).toThrow(/greater than zero/i);
  });

  it('deducts inventory atomically when fulfilling an order-out and removes depleted stock', () => {
    const inventory: InventoryItem[] = [
      {
        id: 'item-1',
        sku: 'TOOL-DRILL',
        name: 'Cordless Drill Kit',
        quantity: 3,
        unitId: 'rack-a',
        shelfLevel: 2,
        checkedInAtIso: '2026-12-14T10:00:00Z',
      },
      {
        id: 'item-2',
        sku: 'TAPE-PACK',
        name: 'Packing Tape',
        quantity: 2,
        unitId: 'rack-a',
        shelfLevel: 1,
        checkedInAtIso: '2026-12-14T10:00:00Z',
      },
    ];
    const order: StorageOrder = {
      id: 'ord-1',
      reference: 'OUT-001',
      status: 'pending',
      lines: [
        { itemId: 'item-1', quantityRequested: 2, quantityPicked: 0 },
        { itemId: 'item-2', quantityRequested: 2, quantityPicked: 0 },
      ],
      createdAtIso: '2026-12-14T12:00:00Z',
    };

    const result = fulfillOrderOut(inventory, order);
    expect(result.order.status).toBe('completed');
    expect(result.order.lines[0].quantityPicked).toBe(2);
    expect(result.order.lines[1].quantityPicked).toBe(2);
    expect(result.inventory).toHaveLength(1);
    expect(result.inventory[0].id).toBe('item-1');
    expect(result.inventory[0].quantity).toBe(1);
    // Original inventory array remains unmodified
    expect(inventory[0].quantity).toBe(3);
  });

  it('rejects invalid orders or insufficient stock without mutating inventory', () => {
    const inventory: InventoryItem[] = [
      {
        id: 'item-1',
        sku: 'TOOL-DRILL',
        name: 'Cordless Drill Kit',
        quantity: 2,
        unitId: 'rack-a',
        shelfLevel: 2,
        checkedInAtIso: '2026-12-14T10:00:00Z',
      },
    ];

    const insufficientOrder: StorageOrder = {
      id: 'ord-2',
      reference: 'OUT-002',
      status: 'pending',
      lines: [{ itemId: 'item-1', quantityRequested: 5, quantityPicked: 0 }],
      createdAtIso: '2026-12-14T12:00:00Z',
    };
    expect(() => fulfillOrderOut(inventory, insufficientOrder)).toThrow(/insufficient stock/i);
    expect(inventory[0].quantity).toBe(2);

    const completedOrder: StorageOrder = {
      ...insufficientOrder,
      status: 'completed',
      lines: [{ itemId: 'item-1', quantityRequested: 1, quantityPicked: 1 }],
    };
    expect(() => fulfillOrderOut(inventory, completedOrder)).toThrow(/cannot fulfill order/i);

    const zeroQtyOrder: StorageOrder = {
      ...insufficientOrder,
      lines: [{ itemId: 'item-1', quantityRequested: 0, quantityPicked: 0 }],
    };
    expect(() => fulfillOrderOut(inventory, zeroQtyOrder)).toThrow(/invalid requested quantity/i);
  });
});
