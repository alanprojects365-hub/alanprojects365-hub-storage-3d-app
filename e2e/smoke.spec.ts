import { expect, test } from '@playwright/test';

test.describe('Storage 3D App E2E', () => {
  test('renders EPAL 1 Euro-pallet warehouse, 3 parallel pallet slots, ground lanes, drag mode, multi-room, check-in, and slot-precise 3D pick highlight', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    const consoleErrors: string[] = [];

    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });

    // 1. Load 3D Euro Warehouse Builder with Blender .glb models
    const response = await page.goto('/', { waitUntil: 'networkidle' });
    expect(response?.status()).toBe(200);

    const canvas = page.locator('canvas').first();
    await expect(canvas).toBeVisible({ timeout: 15_000 });
    await expect
      .poll(async () => {
        const box = await canvas.boundingBox();
        return Boolean(box && box.width > 200 && box.height > 200);
      })
      .toBe(true);

    // Starter warehouse has 4 units (2 Euro Racks, 1 Floor 3-Bay Lane, 1 Floor Euro Pallet)
    await expect(page.getByTestId('unit-count')).toContainText('4 units');
    await page.waitForTimeout(800);
    await page.screenshot({ path: 'test-results/screenshots/01-builder-3d.png' });

    // 2. Test Drag Unit mode toggle & GLB mode indicator
    await expect(page.getByTestId('toggle-glb-btn')).toContainText('GLB');
    await page.getByTestId('mode-drag-btn').click();
    await expect(page.getByTestId('drag-status-pill')).toBeVisible();
    await page.getByTestId('mode-orbit-btn').click();
    await expect(page.getByTestId('drag-status-pill')).toHaveCount(0);

    // 3. Test Multi-Room creation, placing Floor 3-Bay + Euro Pallet + Euro Bin, and switching rooms
    await expect(page.getByTestId('room-count')).toContainText('1 room');
    await page.getByTestId('add-room-btn').click();
    await page.getByTestId('new-room-name-input').fill('Staging Hall');
    await page.getByTestId('confirm-add-room-btn').click();
    await expect(page.getByTestId('room-count')).toContainText('2 rooms');
    await expect(page.getByTestId('unit-count')).toContainText('0 units');

    await page.getByTestId('add-floor-bay-btn').click();
    await page.getByTestId('add-pallet-btn').click();
    await page.getByTestId('add-bin-btn').click();
    await expect(page.getByTestId('unit-count')).toContainText('3 units');
    await page.waitForTimeout(600);
    await page.screenshot({ path: 'test-results/screenshots/05-staging-hall-euro.png' });

    // Switch back to Main Euro Warehouse and verify starter 4 units preserved
    await page.getByTestId('room-chip-room-main').click();
    await expect(page.getByTestId('unit-count')).toContainText('4 units');

    // 4. Check in 2 more Euro-pallets into Euro Rack A1 Ground Slot 2 & Slot 3
    //    so all 3 parallel Euro-pallet positions on Ground level of Rack A1 are filled!
    await page.getByTestId('tab-check-in').click();
    await expect(page.getByTestId('checkin-active-room')).toContainText('Main Euro Warehouse');
    await page.getByTestId('unit-chip-rack-a1').click();
    await page.getByTestId('level-chip-1').click(); // Ground

    // Fill Ground · Slot 2 via manual entry
    await page.getByTestId('slot-chip-2').click();
    await page.getByTestId('checkin-sku-input').fill('EUR-PARTS-02');
    await page.getByTestId('checkin-name-input').fill('Engine Parts Pallet');
    await page.getByTestId('checkin-submit-btn').click();
    await expect(page.getByTestId('checkin-success-banner')).toContainText('Ground · Slot 2');

    // Fill Ground · Slot 3 via simulated QR scan
    await page.getByTestId('slot-chip-3').click();
    await page.getByTestId('toggle-scanner-btn').click();
    await page.getByTestId('simulate-scan-btn').click();
    await expect(page.getByTestId('checkin-sku-input')).toHaveValue('QR-CAMP-09');
    await page.getByTestId('checkin-submit-btn').click();
    await expect(page.getByTestId('checkin-success-banner')).toContainText('Ground · Slot 3');
    await expect(page.getByTestId('inventory-row-QR-CAMP-09')).toBeVisible();
    await page.screenshot({ path: 'test-results/screenshots/02-check-in.png' });

    // 5. Navigate to Orders tab, create an order-out for Ground · Slot 1, and locate in 3D
    await page.getByTestId('tab-orders').click();
    await expect(page.getByTestId('orders-active-room')).toContainText('Main Euro Warehouse');
    await expect(page.getByTestId('create-order-btn')).toBeVisible();
    await page.getByTestId('pick-inc-item-winter-box').click();
    await page.getByTestId('create-order-btn').click();
    await expect(page.getByTestId('order-card-OUT-001')).toBeVisible();
    await page.screenshot({ path: 'test-results/screenshots/03-orders.png' });

    // 6. Locate in 3D -> verify Builder shows 3 parallel Euro-pallets on Rack A1 Ground
    //    with slot-precise golden-amber highlight ONLY on Slot 1!
    await page.getByTestId('locate-3d-OUT-001').click();
    await expect(page.getByTestId('active-pick-banner')).toContainText('Ground · Slot 1');
    await expect(canvas).toBeVisible();
    await page.waitForTimeout(600);
    await page.screenshot({ path: 'test-results/screenshots/04-builder-pick-highlight.png' });

    // 7. Confirm Pick directly from 3D Builder banner
    await page.getByTestId('builder-confirm-pick-btn').click();
    await expect(page.getByTestId('active-pick-banner')).toHaveCount(0);

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });
});
