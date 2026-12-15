import { Asset } from 'expo-asset';
import { useEffect, useMemo, useState } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

export type StorageModelKey = 'rack' | 'floor-bay' | 'pallet' | 'shelf' | 'bin' | 'tote';

/* eslint-disable @typescript-eslint/no-require-imports */
const MODEL_MODULES: Record<StorageModelKey, unknown> = {
  rack: require('@/assets/models/rack.glb'),
  'floor-bay': require('@/assets/models/floor-bay.glb'),
  shelf: require('@/assets/models/shelf.glb'),
  pallet: require('@/assets/models/pallet.glb'),
  bin: require('@/assets/models/bin.glb'),
  tote: require('@/assets/models/tote.glb'),
};
/* eslint-enable @typescript-eslint/no-require-imports */

const modelTemplateCache = new Map<StorageModelKey, THREE.Group>();
const modelLoadPromises = new Map<StorageModelKey, Promise<THREE.Group | null>>();
let sharedLoader: GLTFLoader | null = null;

function getGltfLoader(): GLTFLoader {
  if (!sharedLoader) {
    sharedLoader = new GLTFLoader();
  }
  return sharedLoader;
}

async function resolveModelUri(mod: unknown): Promise<string | null> {
  if (typeof mod === 'string') {
    return mod;
  }

  if (typeof mod === 'object' && mod !== null && 'uri' in mod) {
    const uri = (mod as { uri: unknown }).uri;
    if (typeof uri === 'string' && uri.length > 0) {
      return uri;
    }
  }

  if (typeof mod === 'number') {
    const asset = Asset.fromModule(mod);
    await asset.downloadAsync();
    return asset.localUri ?? asset.uri;
  }

  return null;
}

/**
 * Loads and caches a GLB model template once per key, returning null if loading fails
 * so scene components can fall back to procedural meshes without throwing.
 */
export function loadStorageModelTemplate(modelKey: StorageModelKey): Promise<THREE.Group | null> {
  const cached = modelTemplateCache.get(modelKey);
  if (cached) {
    return Promise.resolve(cached);
  }

  const inflight = modelLoadPromises.get(modelKey);
  if (inflight) {
    return inflight;
  }

  const promise = (async (): Promise<THREE.Group | null> => {
    try {
      const uri = await resolveModelUri(MODEL_MODULES[modelKey]);
      if (!uri) {
        return null;
      }

      const gltf = await getGltfLoader().loadAsync(uri);
      const root = gltf.scene;
      root.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.castShadow = true;
          obj.receiveShadow = true;
        }
      });

      modelTemplateCache.set(modelKey, root);
      return root;
    } catch {
      return null;
    } finally {
      modelLoadPromises.delete(modelKey);
    }
  })();

  modelLoadPromises.set(modelKey, promise);
  return promise;
}

type LoadedTemplateState = {
  modelKey: StorageModelKey;
  template: THREE.Group | null;
};

/**
 * Returns a fresh cloned THREE.Group instance sharing geometry/material buffers
 * from the cached GLB template, or null while loading / on failure.
 */
export function useStorageModelClone(
  modelKey: StorageModelKey,
  enabled = true
): THREE.Group | null {
  const [loadedState, setLoadedState] = useState<LoadedTemplateState | null>(null);
  const cachedTemplate = enabled ? (modelTemplateCache.get(modelKey) ?? null) : null;

  useEffect(() => {
    if (!enabled || cachedTemplate) {
      return;
    }

    let cancelled = false;
    void loadStorageModelTemplate(modelKey).then((loaded) => {
      if (!cancelled) {
        setLoadedState({ modelKey, template: loaded });
      }
    });

    return () => {
      cancelled = true;
    };
  }, [modelKey, enabled, cachedTemplate]);

  const activeTemplate = useMemo(() => {
    if (!enabled) {
      return null;
    }
    if (cachedTemplate) {
      return cachedTemplate;
    }
    if (loadedState && loadedState.modelKey === modelKey) {
      return loadedState.template;
    }
    return null;
  }, [enabled, cachedTemplate, loadedState, modelKey]);

  return useMemo(() => {
    if (!activeTemplate) {
      return null;
    }
    return activeTemplate.clone(true);
  }, [activeTemplate]);
}
