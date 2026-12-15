---
name: verify-3d-app
description: >-
  Verify the 3D Storage Expo app end-to-end with TypeScript checks, Vitest unit
  tests, and automated WebGL screenshot/console verification via Playwright. Use
  after changing 3D scenes, storage builder interactions, check-in flows, or
  order-out UI.
---

# Verify 3D Storage App

Follow this verification checklist after any feature or bugfix.

## 1. Fast Static & Domain Verification
Run in `storage-3d-app`:
```powershell
pnpm typecheck
pnpm test
pnpm lint
```
Fix all type, test, or lint failures before launching the runtime preview.

## 2. Visual & WebGL Runtime Verification (Playwright)
Because Expo supports WebGL in the browser, you can verify 3D rendering and UI flows on Windows without waiting for a native mobile build:

1. Start the Expo Web server on port `8081`:
   `pnpm run web -- --port 8081` (or export static web via `pnpm exec expo export -p web` and serve `dist/`).
2. Use Playwright (`playwright` MCP or `pnpm exec playwright test`) to:
   - Navigate to `http://localhost:8081`.
   - Assert zero uncaught page errors and zero WebGL context errors in the browser console.
   - Confirm a `<canvas>` element is mounted with non-zero bounding box when viewing the 3D builder.
   - Capture a screenshot of the 3D room/shelf view and inspect it visually for clipping, blank canvas, or broken layout.
3. Stop the temporary dev server once verification completes.

## 3. Native Android Verification (When Testing Camera/Native Modules)
When modifying `expo-camera` (QR/barcode check-in), `expo-gl` native bridges, or mobile gestures:
1. Verify an Android emulator or device is connected: `adb devices`
2. Run: `pnpm run android`
3. Check Metro and `adb logcat` for native exceptions.
