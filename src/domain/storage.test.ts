import { describe, expect, it } from 'vitest';
import {
  canPlaceUnit,
  checkInItem,
  createDefaultRoom,
  createOrderOut,
  createRoomWorkspace,
  createStarterState,
  findFirstValidPlacement,
  fulfillOrderOut,
  getEffectiveFootprint,
  getHighlightedSlotsForOrder,
  isUnitWithinRoom,
  moveUnitByDelta,
  placeUnitAtPosition,
  rotateUnit90,
  snapToGrid,
  UNIT_PRESETS,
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

describe('extended storage presets, placement helpers, and order-out helpers', () => {
  it('provides expected presets, default room, and valid starter state', () => {
    expect(UNIT_PRESETS.rack).toEqual({
      labelPrefix: 'Rack',
      dimensions: { x: 2, y: 2.2, z: 0.8 },
      shelfLevels: 4,
      color: '#3B82F6',
    });
    expect(UNIT_PRESETS.shelf.shelfLevels).toBe(3);
    expect(UNIT_PRESETS.pallet.color).toBe('#D97706');
    expect(UNIT_PRESETS.bin.color).toBe('#8B5CF6');

    const defaultRoom = createDefaultRoom();
    expect(defaultRoom).toEqual({
      id: 'room-main',
      name: 'Main Storage Room',
      widthMeters: 6,
      depthMeters: 4,
      heightMeters: 3,
      gridStepMeters: 0.5,
    });

    const starter = createStarterState();
    expect(starter.units).toHaveLength(2);
    expect(starter.units[0].label).toBe('Rack A1');
    expect(starter.units[0].position).toEqual({ x: -1.5, y: 0, z: -1 });
    expect(starter.units[1].label).toBe('Rack B1');
    expect(starter.units[1].position).toEqual({ x: 1.5, y: 0, z: -1 });
    for (const unit of starter.units) {
      expect(canPlaceUnit(unit, starter.units, starter.room)).toEqual({ ok: true });
    }
    expect(starter.inventory).toHaveLength(2);
    expect(starter.inventory[0]).toMatchObject({
      sku: 'BOX-WINTER',
      quantity: 3,
      unitId: 'rack-a1',
      shelfLevel: 1,
    });
    expect(starter.inventory[1]).toMatchObject({
      sku: 'TOOL-DRILL',
      quantity: 2,
      unitId: 'rack-b1',
      shelfLevel: 2,
    });
    expect(starter.orders).toEqual([]);
  });

  it('rotates a unit in 90-degree increments and rejects out-of-bounds or colliding rotations', () => {
    const centerRack: StorageUnit = {
      ...rackA,
      position: { x: 0, y: 0, z: 0 },
    };
    const r1 = rotateUnit90(centerRack, [centerRack], sampleRoom);
    expect(r1.ok).toBe(true);
    if (!r1.ok) return;
    expect(r1.unit.rotationDeg).toBe(90);

    const r2 = rotateUnit90(r1.unit, [r1.unit], sampleRoom);
    expect(r2.ok).toBe(true);
    if (!r2.ok) return;
    expect(r2.unit.rotationDeg).toBe(180);

    const wallRack: StorageUnit = {
      ...rackA,
      id: 'rack-wall',
      position: { x: 0, y: 0, z: 1.5 },
      rotationDeg: 0,
    };
    expect(rotateUnit90(wallRack, [wallRack], sampleRoom)).toEqual({
      ok: false,
      reason: 'out_of_bounds',
    });

    const blocker: StorageUnit = {
      ...rackA,
      id: 'rack-blocker',
      position: { x: 0, y: 0, z: 1 },
      rotationDeg: 0,
    };
    expect(rotateUnit90(centerRack, [centerRack, blocker], sampleRoom)).toEqual({
      ok: false,
      reason: 'collision',
      collidingUnitId: 'rack-blocker',
    });
  });

  it('moves a unit by delta snapped to grid and detects bounds/collisions', () => {
    const moved = moveUnitByDelta(rackA, 0.4, 0.6, [rackA], sampleRoom);
    expect(moved.ok).toBe(true);
    if (!moved.ok) return;
    expect(moved.unit.position).toEqual({ x: -0.5, y: 0, z: 0.5 });

    const outOfBounds = moveUnitByDelta(rackA, -2, 0, [rackA], sampleRoom);
    expect(outOfBounds).toEqual({ ok: false, reason: 'out_of_bounds' });

    const neighbor: StorageUnit = {
      ...rackA,
      id: 'rack-neighbor',
      position: { x: 1.5, y: 0, z: 0 },
    };
    const collided = moveUnitByDelta(rackA, 1.5, 0, [rackA, neighbor], sampleRoom);
    expect(collided).toEqual({
      ok: false,
      reason: 'collision',
      collidingUnitId: 'rack-neighbor',
    });
  });

  it('finds first valid placement using 0 deg then 90 deg and returns null when room is full', () => {
    const starter = createStarterState();
    const placed = findFirstValidPlacement('rack', starter.units, starter.room, 'rack-3', 'Rack 3');
    expect(placed).not.toBeNull();
    expect(placed?.rotationDeg).toBe(0);
    expect(canPlaceUnit(placed!, starter.units, starter.room)).toEqual({ ok: true });

    // Narrow room (1m x 2.5m): rack (2m x 0.8m) only fits rotated 90 degrees
    const narrowRoom: StorageRoom = {
      id: 'narrow',
      name: 'Narrow',
      widthMeters: 1,
      depthMeters: 2.5,
      heightMeters: 3,
      gridStepMeters: 0.5,
    };
    const rotatedPlaced = findFirstValidPlacement('rack', [], narrowRoom, 'rack-n', 'Rack N');
    expect(rotatedPlaced).not.toBeNull();
    expect(rotatedPlaced?.rotationDeg).toBe(90);

    // Tiny room (0.5m x 0.5m): even smallest bin (0.8m x 0.8m) cannot fit
    const tinyRoom: StorageRoom = {
      id: 'tiny',
      name: 'Tiny',
      widthMeters: 0.5,
      depthMeters: 0.5,
      heightMeters: 3,
      gridStepMeters: 0.5,
    };
    expect(findFirstValidPlacement('bin', [], tinyRoom, 'bin-1', 'Bin 1')).toBeNull();
  });

  it('creates validated order-out records and computes unique highlighted shelf slots', () => {
    const inventory: InventoryItem[] = [
      {
        id: 'item-1',
        sku: 'BOX-WINTER',
        name: 'Winter Gear Tote',
        quantity: 3,
        unitId: 'rack-a1',
        shelfLevel: 1,
        checkedInAtIso: '2026-12-14T10:00:00Z',
      },
      {
        id: 'item-2',
        sku: 'BOX-SUMMER',
        name: 'Summer Gear Tote',
        quantity: 2,
        unitId: 'rack-a1',
        shelfLevel: 1,
        checkedInAtIso: '2026-12-14T10:00:00Z',
      },
      {
        id: 'item-3',
        sku: 'TOOL-DRILL',
        name: 'Cordless Drill Kit',
        quantity: 2,
        unitId: 'rack-b1',
        shelfLevel: 2,
        checkedInAtIso: '2026-12-14T10:00:00Z',
      },
    ];

    const order = createOrderOut({
      id: 'ord-1',
      reference: 'OUT-001',
      lines: [
        { itemId: 'item-1', quantityRequested: 2 },
        { itemId: 'item-2', quantityRequested: 1 },
        { itemId: 'item-3', quantityRequested: 1 },
      ],
      inventory,
      createdAtIso: '2026-12-14T12:00:00Z',
    });

    expect(order).toEqual({
      id: 'ord-1',
      reference: 'OUT-001',
      status: 'pending',
      lines: [
        { itemId: 'item-1', quantityRequested: 2, quantityPicked: 0 },
        { itemId: 'item-2', quantityRequested: 1, quantityPicked: 0 },
        { itemId: 'item-3', quantityRequested: 1, quantityPicked: 0 },
      ],
      createdAtIso: '2026-12-14T12:00:00Z',
    });

    expect(getHighlightedSlotsForOrder(undefined, inventory)).toEqual([]);
    expect(getHighlightedSlotsForOrder(order, inventory)).toEqual([
      { unitId: 'rack-a1', shelfLevel: 1 },
      { unitId: 'rack-b1', shelfLevel: 2 },
    ]);

    expect(() =>
      createOrderOut({ id: 'bad-1', reference: 'OUT-BAD', lines: [], inventory })
    ).toThrow(/at least one line/i);

    expect(() =>
      createOrderOut({
        id: 'bad-2',
        reference: 'OUT-BAD',
        lines: [{ itemId: 'item-1', quantityRequested: 0 }],
        inventory,
      })
    ).toThrow(/invalid requested quantity/i);

    expect(() =>
      createOrderOut({
        id: 'bad-3',
        reference: 'OUT-BAD',
        lines: [{ itemId: 'item-1', quantityRequested: 4 }],
        inventory,
      })
    ).toThrow(/insufficient stock/i);

    expect(() =>
      createOrderOut({
        id: 'bad-4',
        reference: 'OUT-BAD',
        lines: [
          { itemId: 'item-1', quantityRequested: 2 },
          { itemId: 'item-1', quantityRequested: 2 },
        ],
        inventory,
      })
    ).toThrow(/insufficient stock/i);
  });

  it('places a unit at snapped floor coordinates and returns snappedPosition on collision or out-of-bounds', () => {
    const valid = placeUnitAtPosition(rackA, 1.24, 0.76, [rackA], sampleRoom);
    expect(valid.ok).toBe(true);
    if (!valid.ok) return;
    expect(valid.unit.position).toEqual({ x: 1, y: 0, z: 1 });

    const neighbor: StorageUnit = {
      ...rackA,
      id: 'rack-neighbor',
      position: { x: 1.5, y: 0, z: 0 },
    };
    const collided = placeUnitAtPosition(rackA, 1.1, 0.2, [rackA, neighbor], sampleRoom);
    expect(collided).toEqual({
      ok: false,
      reason: 'collision',
      collidingUnitId: 'rack-neighbor',
      snappedPosition: { x: 1, y: 0, z: 0 },
    });

    const outOfBounds = placeUnitAtPosition(rackA, 2.74, -1.8, [rackA], sampleRoom);
    expect(outOfBounds).toEqual({
      ok: false,
      reason: 'out_of_bounds',
      snappedPosition: { x: 2.5, y: 0, z: -2 },
    });
  });

  it('creates an empty room workspace with defaults and custom dimensions', () => {
    const defaultWs = createRoomWorkspace({ id: 'room-2', name: 'Overflow Bay' });
    expect(defaultWs).toEqual({
      room: {
        id: 'room-2',
        name: 'Overflow Bay',
        widthMeters: 6,
        depthMeters: 4,
        heightMeters: 3,
        gridStepMeters: 0.5,
      },
      units: [],
      inventory: [],
      orders: [],
    });

    const customWs = createRoomWorkspace({
      id: 'room-3',
      name: 'Cold Room',
      widthMeters: 8,
      depthMeters: 5,
      heightMeters: 3.5,
      gridStepMeters: 0.25,
    });
    expect(customWs.room).toEqual({
      id: 'room-3',
      name: 'Cold Room',
      widthMeters: 8,
      depthMeters: 5,
      heightMeters: 3.5,
      gridStepMeters: 0.25,
    });
    expect(customWs.units).toEqual([]);
    expect(customWs.inventory).toEqual([]);
    expect(customWs.orders).toEqual([]);
  });
});
