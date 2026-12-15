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

export function snapToGrid(value: number, stepMeters: number): number {
  if (stepMeters <= 0) {
    return value;
  }
  return Math.round(value / stepMeters) * stepMeters;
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
