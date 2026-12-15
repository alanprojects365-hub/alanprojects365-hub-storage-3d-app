import { expect, test } from '@playwright/test';

test.describe('Storage 3D App E2E', () => {
  test('renders Blender GLB 3D builder, supports drag mode, multi-room, check-in, order-out, and 3D pick highlight', async ({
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

    // 1. Load 3D Storage Builder with Blender .glb models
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

    // Wait for GLB models + initial Three.js render
    await page.waitForTimeout(800);
    await page.screenshot({ path: 'test-results/screenshots/01-builder-3d.png' });

    // 2. Test Drag Unit mode toggle & GLB/Simple toggle
    await expect(page.getByTestId('toggle-glb-btn')).toContainText('GLB');
    await page.getByTestId('mode-drag-btn').click();
    await expect(page.getByTestId('drag-status-pill')).toBeVisible();
    await page.getByTestId('mode-orbit-btn').click();
    await expect(page.getByTestId('drag-status-pill')).toHaveCount(0);

    // 3. Test Multi-Room creation, placing Pallet & Bin GLB models, and switching rooms
    await expect(page.getByTestId('room-count')).toContainText('1 room');
    await page.getByTestId('add-room-btn').click();
    await page.getByTestId('new-room-name-input').fill('Workshop');
    await page.getByTestId('confirm-add-room-btn').click();
    await expect(page.getByTestId('room-count')).toContainText('2 rooms');
    await expect(page.getByTestId('unit-count')).toContainText('0 units');

    await page.getByTestId('add-pallet-btn').click();
    await page.getByTestId('add-bin-btn').click();
    await expect(page.getByTestId('unit-count')).toContainText('2 units');
    await page.waitForTimeout(600);
    await page.screenshot({ path: 'test-results/screenshots/05-workshop-pallet-bin-glb.png' });

    // Switch back to Main Storage Room and verify starter units persisted independently
    await page.getByTestId('room-chip-room-main').click();
    await expect(page.getByTestId('unit-count')).toContainText('2 units');

    // 4. Add a new Shelf unit and rotate it
    await page.getByTestId('add-shelf-btn').click();
    await expect(page.getByTestId('unit-count')).toContainText('3');
    await page.getByTestId('rotate-unit-btn').click();

    // 5. Navigate to Check-In tab, simulate QR scan, and check in item
    await page.getByTestId('tab-check-in').click();
    await expect(page.getByTestId('checkin-active-room')).toContainText('Main Storage Room');
    await expect(page.getByTestId('checkin-sku-input')).toBeVisible();
    await page.getByTestId('toggle-scanner-btn').click();
    await page.getByTestId('simulate-scan-btn').click();
    await expect(page.getByTestId('checkin-sku-input')).toHaveValue('QR-CAMP-09');
    await page.getByTestId('checkin-submit-btn').click();
    await expect(page.getByTestId('checkin-success-banner')).toBeVisible();
    await expect(page.getByTestId('inventory-row-QR-CAMP-09')).toBeVisible();
    await page.screenshot({ path: 'test-results/screenshots/02-check-in.png' });

    // 6. Navigate to Orders tab, create an order-out, and locate in 3D
    await page.getByTestId('tab-orders').click();
    await expect(page.getByTestId('orders-active-room')).toContainText('Main Storage Room');
    await expect(page.getByTestId('create-order-btn')).toBeVisible();
    await page.getByTestId('pick-inc-item-winter-box').click();
    await page.getByTestId('create-order-btn').click();
    await expect(page.getByTestId('order-card-OUT-001')).toBeVisible();
    await page.screenshot({ path: 'test-results/screenshots/03-orders.png' });

    // 7. Locate in 3D -> verify Builder shows Active Pick Banner + pulsing 3D canvas
    await page.getByTestId('locate-3d-OUT-001').click();
    await expect(page.getByTestId('active-pick-banner')).toBeVisible();
    await expect(canvas).toBeVisible();
    await page.waitForTimeout(500);
    await page.screenshot({ path: 'test-results/screenshots/04-builder-pick-highlight.png' });

    // 8. Confirm Pick directly from 3D Builder banner
    await page.getByTestId('builder-confirm-pick-btn').click();
    await expect(page.getByTestId('active-pick-banner')).toHaveCount(0);

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });
});
