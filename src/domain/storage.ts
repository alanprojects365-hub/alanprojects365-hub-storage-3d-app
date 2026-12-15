export type Vec3 = {
  x: number;
  y: number;
  z: number;
};

export type StorageUnitKind = 'rack' | 'shelf' | 'pallet' | 'bin';

export type StorageRoom = {
  id: string;
  name: string;
  widthMeters: number;
  depthMeters: number;
  heightMeters: number;
  gridStepMeters: number;
};

export type StorageUnit = {
  id: string;
  label: string;
  kind: StorageUnitKind;
  /** Center position on the floor (y is typically 0) in meters. */
  position: Vec3;
  /** Width (X), Height (Y), Depth (Z) in meters. */
  dimensions: Vec3;
  /** Rotation around the Y axis in 90-degree increments (0, 90, 180, 270). */
  rotationDeg: 0 | 90 | 180 | 270;
  shelfLevels: number;
};

export type InventoryItem = {
  id: string;
  sku: string;
  name: string;
  quantity: number;
  unitId: string;
  shelfLevel: number;
  checkedInAtIso: string;
};

export type OrderStatus = 'draft' | 'pending' | 'picking' | 'completed' | 'cancelled';

export type OrderLine = {
  itemId: string;
  quantityRequested: number;
  quantityPicked: number;
};

export type StorageOrder = {
  id: string;
  reference: string;
  status: OrderStatus;
  lines: OrderLine[];
  createdAtIso: string;
};

export type HighlightedSlot = {
  unitId: string;
  shelfLevel: number;
};

export type RoomWorkspace = {
  room: StorageRoom;
  units: StorageUnit[];
  inventory: InventoryItem[];
  orders: StorageOrder[];
};

export type PlaceAtResult =
  | { ok: true; unit: StorageUnit }
  | {
      ok: false;
      reason: 'out_of_bounds' | 'collision';
      collidingUnitId?: string;
      snappedPosition: Vec3;
    };

export const UNIT_PRESETS: Record<
  StorageUnitKind,
  { labelPrefix: string; dimensions: Vec3; shelfLevels: number; color: string }
> = {
  rack: { labelPrefix: 'Rack', dimensions: { x: 2, y: 2.2, z: 0.8 }, shelfLevels: 4, color: '#3B82F6' },
  shelf: { labelPrefix: 'Shelf', dimensions: { x: 1.4, y: 1.8, z: 0.6 }, shelfLevels: 3, color: '#10B981' },
  pallet: { labelPrefix: 'Pallet', dimensions: { x: 1.2, y: 0.4, z: 1.0 }, shelfLevels: 1, color: '#D97706' },
  bin: { labelPrefix: 'Bin', dimensions: { x: 0.8, y: 0.7, z: 0.8 }, shelfLevels: 1, color: '#8B5CF6' },
};

export function createDefaultRoom(): StorageRoom {
  return {
    id: 'room-main',
    name: 'Main Storage Room',
    widthMeters: 6,
    depthMeters: 4,
    heightMeters: 3,
    gridStepMeters: 0.5,
  };
}

export function createRoomWorkspace(params: {
  id: string;
  name: string;
  widthMeters?: number;
  depthMeters?: number;
  heightMeters?: number;
  gridStepMeters?: number;
}): RoomWorkspace {
  return {
    room: {
      id: params.id,
      name: params.name,
      widthMeters: params.widthMeters ?? 6,
      depthMeters: params.depthMeters ?? 4,
      heightMeters: params.heightMeters ?? 3,
      gridStepMeters: params.gridStepMeters ?? 0.5,
    },
    units: [],
    inventory: [],
    orders: [],
  };
}

export function createStarterState(): RoomWorkspace {
  const room = createDefaultRoom();
  const rackPreset = UNIT_PRESETS.rack;

  const units: StorageUnit[] = [
    {
      id: 'rack-a1',
      label: 'Rack A1',
      kind: 'rack',
      position: { x: -1.5, y: 0, z: -1 },
      dimensions: { ...rackPreset.dimensions },
      rotationDeg: 0,
      shelfLevels: rackPreset.shelfLevels,
    },
    {
      id: 'rack-b1',
      label: 'Rack B1',
      kind: 'rack',
      position: { x: 1.5, y: 0, z: -1 },
      dimensions: { ...rackPreset.dimensions },
      rotationDeg: 0,
      shelfLevels: rackPreset.shelfLevels,
    },
  ];

  const inventory: InventoryItem[] = [
    {
      id: 'item-winter-box',
      sku: 'BOX-WINTER',
      name: 'Winter Gear Tote',
      quantity: 3,
      unitId: 'rack-a1',
      shelfLevel: 1,
      checkedInAtIso: '2026-12-14T10:00:00Z',
    },
    {
      id: 'item-cordless-drill',
      sku: 'TOOL-DRILL',
      name: 'Cordless Drill Kit',
      quantity: 2,
      unitId: 'rack-b1',
      shelfLevel: 2,
      checkedInAtIso: '2026-12-14T10:05:00Z',
    },
  ];

  return {
    room,
    units,
    inventory,
    orders: [],
  };
}

export function snapToGrid(value: number, stepMeters: number): number {
  if (stepMeters <= 0) {
    return value;
  }
  const snapped = Math.round(value / stepMeters) * stepMeters;
  return snapped === 0 ? 0 : snapped;
}

export function getEffectiveFootprint(unit: Pick<StorageUnit, 'dimensions' | 'rotationDeg'>): {
  width: number;
  depth: number;
} {
  const rotated = unit.rotationDeg === 90 || unit.rotationDeg === 270;
  return {
    width: rotated ? unit.dimensions.z : unit.dimensions.x,
    depth: rotated ? unit.dimensions.x : unit.dimensions.z,
  };
}

export function isUnitWithinRoom(unit: StorageUnit, room: StorageRoom): boolean {
  const { width, depth } = getEffectiveFootprint(unit);
  const halfW = width / 2;
  const halfD = depth / 2;
  const maxHalfRoomW = room.widthMeters / 2;
  const maxHalfRoomD = room.depthMeters / 2;

  return (
    unit.position.x - halfW >= -maxHalfRoomW - 1e-6 &&
    unit.position.x + halfW <= maxHalfRoomW + 1e-6 &&
    unit.position.z - halfD >= -maxHalfRoomD - 1e-6 &&
    unit.position.z + halfD <= maxHalfRoomD + 1e-6 &&
    unit.dimensions.y <= room.heightMeters + 1e-6
  );
}

export function unitsOverlap(a: StorageUnit, b: StorageUnit): boolean {
  const fpA = getEffectiveFootprint(a);
  const fpB = getEffectiveFootprint(b);

  const overlapX = Math.abs(a.position.x - b.position.x) < (fpA.width + fpB.width) / 2 - 1e-6;
  const overlapZ = Math.abs(a.position.z - b.position.z) < (fpA.depth + fpB.depth) / 2 - 1e-6;

  return overlapX && overlapZ;
}

export function canPlaceUnit(
  candidate: StorageUnit,
  existingUnits: StorageUnit[],
  room: StorageRoom
): { ok: true } | { ok: false; reason: 'out_of_bounds' | 'collision'; collidingUnitId?: string } {
  if (!isUnitWithinRoom(candidate, room)) {
    return { ok: false, reason: 'out_of_bounds' };
  }

  for (const unit of existingUnits) {
    if (unit.id === candidate.id) continue;
    if (unitsOverlap(candidate, unit)) {
      return { ok: false, reason: 'collision', collidingUnitId: unit.id };
    }
  }

  return { ok: true };
}

type UnitTransformResult =
  | { ok: true; unit: StorageUnit }
  | { ok: false; reason: 'out_of_bounds' | 'collision'; collidingUnitId?: string };

function validateUnitTransform(
  candidate: StorageUnit,
  existingUnits: StorageUnit[],
  room: StorageRoom
): UnitTransformResult {
  const placement = canPlaceUnit(candidate, existingUnits, room);
  if (!placement.ok) {
    return placement;
  }
  return { ok: true, unit: candidate };
}

export function rotateUnit90(
  unit: StorageUnit,
  existingUnits: StorageUnit[],
  room: StorageRoom
): UnitTransformResult {
  const nextRotation = ((unit.rotationDeg + 90) % 360) as StorageUnit['rotationDeg'];
  return validateUnitTransform({ ...unit, rotationDeg: nextRotation }, existingUnits, room);
}

export function placeUnitAtPosition(
  unit: StorageUnit,
  targetX: number,
  targetZ: number,
  existingUnits: StorageUnit[],
  room: StorageRoom
): PlaceAtResult {
  const snappedPosition: Vec3 = {
    x: snapToGrid(targetX, room.gridStepMeters),
    y: unit.position.y,
    z: snapToGrid(targetZ, room.gridStepMeters),
  };
  const candidate: StorageUnit = {
    ...unit,
    position: snappedPosition,
  };

  const placement = canPlaceUnit(candidate, existingUnits, room);
  if (!placement.ok) {
    return {
      ...placement,
      snappedPosition,
    };
  }

  return { ok: true, unit: candidate };
}

export function moveUnitByDelta(
  unit: StorageUnit,
  dx: number,
  dz: number,
  existingUnits: StorageUnit[],
  room: StorageRoom
): UnitTransformResult {
  const candidate: StorageUnit = {
    ...unit,
    position: {
      ...unit.position,
      x: snapToGrid(unit.position.x + dx, room.gridStepMeters),
      z: snapToGrid(unit.position.z + dz, room.gridStepMeters),
    },
  };
  return validateUnitTransform(candidate, existingUnits, room);
}

export function findFirstValidPlacement(
  kind: StorageUnitKind,
  existingUnits: StorageUnit[],
  room: StorageRoom,
  id: string,
  label: string
): StorageUnit | null {
  const preset = UNIT_PRESETS[kind];
  const step = room.gridStepMeters > 0 ? room.gridStepMeters : 0.5;
  const maxHalfX = room.widthMeters / 2;
  const maxHalfZ = room.depthMeters / 2;
  const minIx = Math.ceil(-maxHalfX / step);
  const maxIx = Math.floor(maxHalfX / step);
  const minIz = Math.ceil(-maxHalfZ / step);
  const maxIz = Math.floor(maxHalfZ / step);

  for (const rotationDeg of [0, 90] as const) {
    for (let iz = minIz; iz <= maxIz; iz++) {
      const z = snapToGrid(iz * step, step);
      for (let ix = minIx; ix <= maxIx; ix++) {
        const x = snapToGrid(ix * step, step);
        const candidate: StorageUnit = {
          id,
          label,
          kind,
          position: { x, y: 0, z },
          dimensions: { ...preset.dimensions },
          rotationDeg,
          shelfLevels: preset.shelfLevels,
        };
        if (canPlaceUnit(candidate, existingUnits, room).ok) {
          return candidate;
        }
      }
    }
  }

  return null;
}

export function checkInItem(
  inventory: InventoryItem[],
  incoming: Omit<InventoryItem, 'checkedInAtIso'> & { checkedInAtIso?: string }
): InventoryItem[] {
  if (incoming.quantity <= 0) {
    throw new Error('Check-in quantity must be greater than zero.');
  }

  const timestamp = incoming.checkedInAtIso ?? new Date().toISOString();
  const existingIdx = inventory.findIndex(
    (item) =>
      item.sku === incoming.sku &&
      item.unitId === incoming.unitId &&
      item.shelfLevel === incoming.shelfLevel
  );

  if (existingIdx >= 0) {
    return inventory.map((item, idx) =>
      idx === existingIdx
        ? { ...item, quantity: item.quantity + incoming.quantity, checkedInAtIso: timestamp }
        : item
    );
  }

  return [...inventory, { ...incoming, checkedInAtIso: timestamp }];
}

export function fulfillOrderOut(
  inventory: InventoryItem[],
  order: StorageOrder
): { inventory: InventoryItem[]; order: StorageOrder } {
  if (order.status === 'completed' || order.status === 'cancelled') {
    throw new Error(`Cannot fulfill order in status "${order.status}".`);
  }

  const nextInventory = inventory.map((item) => ({ ...item }));

  for (const line of order.lines) {
    if (line.quantityRequested <= 0) {
      throw new Error(`Invalid requested quantity for item ${line.itemId}.`);
    }
    const target = nextInventory.find((item) => item.id === line.itemId);
    if (!target || target.quantity < line.quantityRequested) {
      throw new Error(`Insufficient stock for item ${line.itemId}.`);
    }
    target.quantity -= line.quantityRequested;
  }

  const completedOrder: StorageOrder = {
    ...order,
    status: 'completed',
    lines: order.lines.map((line) => ({
      ...line,
      quantityPicked: line.quantityRequested,
    })),
  };

  return {
    inventory: nextInventory.filter((item) => item.quantity > 0),
    order: completedOrder,
  };
}

export function createOrderOut(params: {
  id: string;
  reference: string;
  lines: { itemId: string; quantityRequested: number }[];
  inventory: InventoryItem[];
  createdAtIso?: string;
}): StorageOrder {
  if (params.lines.length === 0) {
    throw new Error('Order must include at least one line.');
  }

  const requestedTotals = new Map<string, number>();
  for (const line of params.lines) {
    if (!Number.isFinite(line.quantityRequested) || line.quantityRequested <= 0) {
      throw new Error(`Invalid requested quantity for item ${line.itemId}.`);
    }
    requestedTotals.set(
      line.itemId,
      (requestedTotals.get(line.itemId) ?? 0) + line.quantityRequested
    );
  }

  for (const [itemId, totalRequested] of requestedTotals.entries()) {
    const stockItem = params.inventory.find((item) => item.id === itemId);
    if (!stockItem || stockItem.quantity < totalRequested) {
      throw new Error(`Insufficient stock for item ${itemId}.`);
    }
  }

  return {
    id: params.id,
    reference: params.reference,
    status: 'pending',
    lines: params.lines.map((line) => ({
      itemId: line.itemId,
      quantityRequested: line.quantityRequested,
      quantityPicked: 0,
    })),
    createdAtIso: params.createdAtIso ?? new Date().toISOString(),
  };
}

export function getHighlightedSlotsForOrder(
  order: StorageOrder | undefined,
  inventory: InventoryItem[]
): HighlightedSlot[] {
  if (!order) {
    return [];
  }

  const seen = new Set<string>();
  const slots: HighlightedSlot[] = [];

  for (const line of order.lines) {
    const item = inventory.find((entry) => entry.id === line.itemId);
    if (!item) continue;
    const key = `${item.unitId}:${item.shelfLevel}`;
    if (seen.has(key)) continue;
    seen.add(key);
    slots.push({ unitId: item.unitId, shelfLevel: item.shelfLevel });
  }

  return slots;
}
