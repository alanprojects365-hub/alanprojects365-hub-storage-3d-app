# Storage 3D App — Agentic Engineering Guide

## Project Goal
Cross-platform mobile app (**iOS, Android, and Web**) built with **Expo (React Native) + TypeScript + Three.js / React Three Fiber** where users:
1. **Build their own storage in 3D** (define room dimensions, place/snap/rotate racks, shelves, bins, and zones).
2. **Check in items** (manual or QR/barcode scan via `expo-camera`, assign items to exact 3D units & shelf slots).
3. **Order items out** (create pick/order-out lists, highlight target 3D locations in the room, confirm picks, and update stock atomically).

## Toolchain & Environment (Windows)
- **Node**: v22 LTS (`.node-version` managed via `fnm`). Always use `pnpm` (never `npm` or `yarn`).
- **Mobile**: Expo SDK + Android Studio / `adb` (`ANDROID_HOME` & `JAVA_HOME` JDK 17 configured).
- **3D Assets**: Local **Blender** -> export `.glb` (Y-up, 1 unit = 1 meter, mobile-friendly poly budget) into `assets/models/`.
- **MCP Integrations**: `playwright` (visual 3D WebGL verification), `context7` (up-to-date Expo/R3F/Three.js docs), `hermes` / `hermes-delegate` (optional delegation).

## Architecture Rules
1. **Pure Domain First (`src/domain/`)**:
   - Keep 3D grid snapping, AABB collision checks, slot addressing, check-in logic, and order-out state transitions in pure, framework-agnostic TypeScript modules under `src/domain/`.
   - Every domain rule MUST have fast unit tests in `*.test.ts` runnable via `pnpm test` (Vitest).
2. **State Management (`src/store/`)**:
   - Use **Zustand** for room layout, inventory, and active orders, delegating mutations and invariants to `src/domain/`.
3. **Cross-Platform 3D (`src/components/scene/`)**:
   - Keep Three.js / React Three Fiber scene components free of DOM-only APIs so the same 3D scene runs on **Web**, **Android**, and **iOS** (`expo-gl`).
   - Use instanced meshes or lightweight low-poly geometries for shelves/boxes to keep mobile frame rates smooth (60 FPS).
4. **Expo Router (`app/` or `src/app/`)**:
   - Keep route screens thin; compose domain hooks, Zustand store, and UI/3D components.

## Mandatory Verification Loop (Before Finishing Any Task)
Run these checks in order:
1. `pnpm typecheck` — zero TypeScript errors (`tsc --noEmit`).
2. `pnpm test` — all Vitest domain & state tests pass.
3. `pnpm lint` — clean ESLint / Expo lint check.
4. For any UI or 3D scene change, follow `.agents/skills/verify-3d-app/SKILL.md` to confirm zero runtime/WebGL console errors and inspect a live screenshot.
