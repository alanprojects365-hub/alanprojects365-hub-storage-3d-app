---
name: blender-to-expo-3d
description: >-
  Workflow for creating, optimizing, and exporting 3D storage assets (shelves,
  racks, pallets, storage bins, totes) from local Blender into Expo + React
  Three Fiber as lightweight GLB files. Use when adding or updating 3D models.
---

# Blender to Expo 3D Asset Pipeline

Blender is installed locally on this PC (`C:\Program Files\Blender Foundation\`).

## Modeling & Scale Standards
- **Units**: Metric, `1 Blender unit = 1 meter`.
- **Origin / Pivot**: Set the object origin at the **bottom-center** (`z = 0` in Blender, which exports as `y = 0` in glTF/Three.js) so units sit flush on the storage floor without manual Y-offset hacks.
- **Poly Budget**: Target `< 2,000` triangles per storage rack and `< 300` triangles per storage box/tote for smooth 60 FPS mobile rendering.
- **Materials**: Prefer simple PBR metallic/roughness materials (`MeshStandardMaterial`) with small textures (`<= 512x512`) or solid colors.

## Export Settings (`.glb`)
1. File -> Export -> glTF 2.0 (`.glb`).
2. Format: **glTF Binary (`.glb`)**.
3. Transform: **+Y Up** checked.
4. Geometry: Apply Modifiers checked; Normals checked; enable **Compression (Draco)** only if decoder is configured, otherwise keep uncompressed lightweight meshes.
5. Save output into `assets/models/<asset-name>.glb`.

## Verification
After adding a `.glb` asset:
1. Ensure `metro.config.js` includes `'glb'` and `'gltf'` in `resolver.assetExts`.
2. Render the model in the 3D preview scene and verify scale against a `1m x 1m` grid helper using the `verify-3d-app` skill.
