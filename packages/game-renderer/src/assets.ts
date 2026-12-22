import {
  type AssetContainer,
  LoadAssetContainerAsync,
  type Scene,
  TransformNode,
} from "@babylonjs/core";
import "@babylonjs/loaders/glTF/index.js";
import type { ArenaBlock } from "@frontline/game-entities";
import type { VehicleKind } from "@frontline/game-vehicles";
import type { WeaponCategory } from "@frontline/shared-types";

export interface AudioAssetManifest {
  readonly assault_rifle?: string | null;
  readonly pistol?: string | null;
  readonly sniper_rifle?: string | null;
  readonly reload?: string | null;
  readonly hit?: string | null;
}

export interface GameAssetManifest {
  readonly version: string;
  readonly characters: {
    readonly soldier?: string | null;
  };
  readonly aircraft?: {
    readonly transport?: string | null;
    readonly lod1?: string | null;
    readonly lod2?: string | null;
  };
  readonly equipment?: {
    readonly parachute?: string | null;
  };
  readonly weapons: Partial<Record<WeaponCategory, string | null>>;
  readonly vehicles: Partial<Record<VehicleKind, string | null>>;
  readonly buildings: Partial<Record<ArenaBlock["material"], string | null>>;
  readonly audio: AudioAssetManifest;
}

export interface AssetLoadProgress {
  readonly loaded: number;
  readonly total: number;
}

export const EMPTY_ASSET_MANIFEST: GameAssetManifest = {
  version: "0.1.0",
  characters: { soldier: null },
  aircraft: { transport: null, lod1: null, lod2: null },
  equipment: { parachute: null },
  weapons: { assault_rifle: null, pistol: null, sniper_rifle: null },
  vehicles: { jeep: null, buggy: null },
  buildings: { concrete: null, steel: null, crate: null, sandbag: null },
  audio: { assault_rifle: null, pistol: null, sniper_rifle: null, reload: null, hit: null },
};

export function collectManifestUrls(manifest: GameAssetManifest): string[] {
  const urls = new Set<string>();
  const add = (val: string | null | undefined): void => {
    if (typeof val === "string" && val.trim().length > 0) {
      urls.add(val.trim());
    }
  };
  add(manifest.characters.soldier);
  add(manifest.aircraft?.transport);
  add(manifest.equipment?.parachute);
  for (const v of Object.values(manifest.weapons)) add(v);
  for (const v of Object.values(manifest.vehicles)) add(v);
  for (const v of Object.values(manifest.buildings)) add(v);
  return [...urls];
}

export async function fetchAssetManifest(url: string): Promise<GameAssetManifest | null> {
  if (typeof fetch === "undefined") return null;
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const raw = (await res.json()) as Partial<GameAssetManifest>;
    return {
      version: raw.version ?? "0.1.0",
      characters: { ...EMPTY_ASSET_MANIFEST.characters, ...raw.characters },
      aircraft: { ...EMPTY_ASSET_MANIFEST.aircraft, ...raw.aircraft },
      equipment: { ...EMPTY_ASSET_MANIFEST.equipment, ...raw.equipment },
      weapons: { ...EMPTY_ASSET_MANIFEST.weapons, ...raw.weapons },
      vehicles: { ...EMPTY_ASSET_MANIFEST.vehicles, ...raw.vehicles },
      buildings: { ...EMPTY_ASSET_MANIFEST.buildings, ...raw.buildings },
      audio: { ...EMPTY_ASSET_MANIFEST.audio, ...raw.audio },
    };
  } catch {
    return null;
  }
}

export class AssetManager {
  private readonly scene: Scene;
  private readonly cache = new Map<string, AssetContainer>();

  constructor(scene: Scene) {
    this.scene = scene;
  }

  getCachedCount(): number {
    return this.cache.size;
  }

  async loadContainer(url: string): Promise<AssetContainer | null> {
    const existing = this.cache.get(url);
    if (existing) return existing;

    try {
      const container = await LoadAssetContainerAsync(url, this.scene);
      this.cache.set(url, container);
      return container;
    } catch {
      return null;
    }
  }

  async preloadManifest(
    manifest: GameAssetManifest,
    onProgress?: (progress: AssetLoadProgress) => void,
  ): Promise<void> {
    const urls = collectManifestUrls(manifest);
    const total = urls.length;
    if (total === 0) {
      onProgress?.({ loaded: 0, total: 0 });
      return;
    }

    let loaded = 0;
    for (const url of urls) {
      await this.loadContainer(url);
      loaded += 1;
      onProgress?.({ loaded, total });
    }
  }

  instantiate(url: string, name: string, parent: TransformNode): TransformNode | null {
    const container = this.cache.get(url);
    if (!container) return null;

    const result = container.instantiateModelsToScene(
      (sourceName) => `${name}-${sourceName}`,
      false,
      {
        doNotInstantiate: false,
      },
    );
    const wrapper = new TransformNode(name, this.scene);
    wrapper.parent = parent;
    for (const node of result.rootNodes) {
      node.parent = wrapper;
    }
    return wrapper;
  }

  dispose(): void {
    for (const container of this.cache.values()) {
      container.dispose();
    }
    this.cache.clear();
  }
}
