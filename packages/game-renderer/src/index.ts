import {
  type AbstractEngine,
  Color3,
  Color4,
  DirectionalLight,
  DynamicTexture,
  Engine,
  HemisphericLight,
  ImageProcessingConfiguration,
  type LinesMesh,
  Mesh,
  MeshBuilder,
  NullEngine,
  PBRMetallicRoughnessMaterial,
  PointLight,
  Scene,
  ShadowGenerator,
  StandardMaterial,
  TransformNode,
  Vector3,
  VertexBuffer,
} from "@babylonjs/core";
import {
  CharacterAnimationController,
  type CharacterAnimState,
  findRightHandBone,
  tryLoadCharacterContainer,
} from "@frontline/game-animation";
import type { ArenaBlock, ArenaDefinition, TargetBotState } from "@frontline/game-entities";
import type { WorldLootItem } from "@frontline/game-loot";
import type { IslandTerrain } from "@frontline/game-terrain";
import type { VehicleKind, VehicleState } from "@frontline/game-vehicles";
import type { Vec3Like, WeaponCategory } from "@frontline/shared-types";

import {
  type AssetLoadProgress,
  AssetManager,
  type AudioAssetManifest,
  EMPTY_ASSET_MANIFEST,
  type GameAssetManifest,
  collectManifestUrls,
  fetchAssetManifest,
} from "./assets.js";
import {
  createAtmosphericSkyDome,
  createOceanWaterMaterial,
  createTerrainDetailTexture,
  createWeatheredMaterials,
} from "./materials.js";

export {
  AssetManager,
  EMPTY_ASSET_MANIFEST,
  collectManifestUrls,
  fetchAssetManifest,
  type AssetLoadProgress,
  type AudioAssetManifest,
  type GameAssetManifest,
};

export type GraphicsQualityPreset = "low" | "medium" | "high" | "ultra";

export interface QualitySettings {
  readonly hardwareScaling: number;
  readonly shadowMapSize: number;
  readonly shadowsEnabled: boolean;
}

export const QUALITY_PRESETS: Readonly<Record<GraphicsQualityPreset, QualitySettings>> = {
  low: { hardwareScaling: 1.5, shadowMapSize: 512, shadowsEnabled: false },
  medium: { hardwareScaling: 1.15, shadowMapSize: 1024, shadowsEnabled: true },
  high: { hardwareScaling: 1.0, shadowMapSize: 2048, shadowsEnabled: true },
  ultra: { hardwareScaling: 0.85, shadowMapSize: 2048, shadowsEnabled: true },
};

export interface PerformanceSample {
  readonly fps: number;
  readonly frameTimeMs: number;
}

export class PerformanceMonitor {
  private readonly samples: number[] = [];
  private readonly maxSamples = 30;

  recordFrame(deltaMs: number): void {
    if (!Number.isFinite(deltaMs) || deltaMs <= 0) {
      return;
    }
    this.samples.push(deltaMs);
    if (this.samples.length > this.maxSamples) {
      this.samples.shift();
    }
  }

  getSnapshot(): PerformanceSample {
    if (this.samples.length === 0) {
      return { fps: 60, frameTimeMs: 16.67 };
    }
    const avgMs = this.samples.reduce((sum, v) => sum + v, 0) / this.samples.length;
    return {
      fps: Math.round(1000 / Math.max(1, avgMs)),
      frameTimeMs: Math.round(avgMs * 10) / 10,
    };
  }
}

export interface EngineInitResult {
  readonly engine: AbstractEngine;
  readonly backend: "webgl2" | "null";
}

export function createBabylonEngine(
  canvas: HTMLCanvasElement | null,
  quality: GraphicsQualityPreset = "high",
): EngineInitResult {
  if (!canvas) {
    return {
      engine: new NullEngine(),
      backend: "null",
    };
  }

  const engine = new Engine(canvas, quality !== "low", {
    preserveDrawingBuffer: false,
    stencil: true,
    antialias: quality !== "low",
    powerPreference: "high-performance",
  });
  engine.setHardwareScalingLevel(QUALITY_PRESETS[quality].hardwareScaling);
  return { engine, backend: "webgl2" };
}

interface HumanoidRig {
  readonly root: TransformNode;
  readonly bodyPivot: TransformNode;
  readonly headPivot: TransformNode;
  readonly hipL: TransformNode;
  readonly hipR: TransformNode;
  readonly kneeL: TransformNode;
  readonly kneeR: TransformNode;
  readonly weaponHolder: TransformNode;
  readonly weaponMeshes: Map<WeaponCategory, TransformNode>;
  readonly muzzleFlash: Mesh;
}

interface BotVisual {
  readonly rig: HumanoidRig;
  readonly bodyMat: PBRMetallicRoughnessMaterial;
  readonly headMat: PBRMetallicRoughnessMaterial;
  readonly baseBodyColor: Color3;
  readonly baseHeadColor: Color3;
}

interface TracerEntry {
  readonly mesh: LinesMesh;
  remainingSeconds: number;
}

interface EffectEntry {
  readonly mesh: Mesh;
  remainingSeconds: number;
  readonly totalSeconds: number;
  readonly expandRate: number;
}

export class TacticalArenaRenderer {
  readonly scene: Scene;
  readonly playerBodyRoot: TransformNode;
  readonly viewModelRoot: TransformNode;
  private readonly playerRig: HumanoidRig;
  private readonly shadowGenerator: ShadowGenerator | null;
  private readonly sunLight: DirectionalLight;
  private readonly botVisuals = new Map<string, BotVisual>();
  private readonly lootVisuals = new Map<string, Mesh>();
  private readonly vehicleVisuals = new Map<string, { node: TransformNode; kind: VehicleKind }>();
  private readonly arenaBlockVisuals: { block: ArenaBlock; mesh: Mesh }[] = [];
  private readonly assetManager: AssetManager;
  private loadedManifest: GameAssetManifest | null = null;
  private readonly tracers: TracerEntry[] = [];
  private readonly areaEffects: EffectEntry[] = [];
  private readonly muzzleFlashMesh: Mesh;
  private readonly muzzleLight: PointLight;
  private readonly weaponParts = new Map<WeaponCategory, TransformNode>();
  private readonly safeZoneWall: Mesh;
  private readonly aircraftRoot: TransformNode;
  private readonly parachuteMesh: Mesh;
  private oceanBumpTexture: DynamicTexture | null = null;
  private glbPlayerAnim: CharacterAnimationController | null = null;
  private glbPlayerRoot: TransformNode | null = null;
  private currentQuality: GraphicsQualityPreset;

  constructor(
    engine: AbstractEngine,
    arena: ArenaDefinition,
    quality: GraphicsQualityPreset = "high",
    terrain?: IslandTerrain,
  ) {
    this.currentQuality = quality;
    this.scene = new Scene(engine);
    this.assetManager = new AssetManager(this.scene);

    // ACES Filmic tone mapping for cinematic outdoor contrast
    this.scene.imageProcessingConfiguration.toneMappingEnabled = true;
    this.scene.imageProcessingConfiguration.toneMappingType =
      ImageProcessingConfiguration.TONEMAPPING_ACES;
    this.scene.imageProcessingConfiguration.exposure = 1.06;
    this.scene.imageProcessingConfiguration.contrast = 1.16;

    this.scene.clearColor = new Color4(0.56, 0.68, 0.78, 1);
    this.scene.fogMode = Scene.FOGMODE_EXP2;
    this.scene.fogColor = new Color3(0.68, 0.74, 0.78);
    this.scene.fogDensity = terrain ? 0.0028 : 0.0065;

    createAtmosphericSkyDome(this.scene);

    // Warm golden-hour outdoor lighting
    const hemi = new HemisphericLight("hemi-light", new Vector3(0, 1, 0), this.scene);
    hemi.intensity = 0.74;
    hemi.diffuse = new Color3(0.86, 0.92, 1.0);
    hemi.groundColor = new Color3(0.28, 0.26, 0.21);

    this.sunLight = new DirectionalLight(
      "sun-light",
      new Vector3(-0.55, -0.78, 0.32).normalize(),
      this.scene,
    );
    this.sunLight.position = new Vector3(70, 95, -45);
    this.sunLight.intensity = 2.05;
    this.sunLight.diffuse = new Color3(1.0, 0.92, 0.78);

    const preset = QUALITY_PRESETS[quality];
    this.shadowGenerator = preset.shadowsEnabled
      ? new ShadowGenerator(preset.shadowMapSize, this.sunLight)
      : null;
    if (this.shadowGenerator) {
      this.shadowGenerator.usePercentageCloserFiltering = true;
    }

    if (terrain) {
      this.buildIslandTerrain(terrain);
      this.buildIslandRoads(terrain);
      this.buildIslandFoliageAndRocks(terrain, arena);
    } else {
      this.buildGround(arena);
    }
    this.buildArenaBlocks(arena);
    this.playerRig = this.buildHumanoidRig("local-player", new Color3(0.22, 0.56, 0.88));
    this.playerBodyRoot = this.playerRig.root;
    this.viewModelRoot = new TransformNode("viewmodel-root", this.scene);

    const { flashMesh, light } = this.buildWeaponViewModels();
    this.muzzleFlashMesh = flashMesh;
    this.muzzleLight = light;
    this.setActiveWeaponVisual("assault_rifle");

    this.safeZoneWall = this.buildSafeZoneWall();
    this.aircraftRoot = this.buildDropAircraft();
    this.parachuteMesh = this.buildParachuteCanopy();
  }

  applyQualityPreset(quality: GraphicsQualityPreset): void {
    this.currentQuality = quality;
    const preset = QUALITY_PRESETS[quality];
    this.scene.getEngine().setHardwareScalingLevel(preset.hardwareScaling);
    this.sunLight.shadowEnabled = preset.shadowsEnabled;
  }

  getQualityPreset(): GraphicsQualityPreset {
    return this.currentQuality;
  }

  private buildIslandTerrain(terrain: IslandTerrain): void {
    const size = terrain.config.halfExtent * 2;
    const subdivisions = 72;
    const mesh = MeshBuilder.CreateGround(
      "island-terrain",
      { width: size, height: size, subdivisions, updatable: true },
      this.scene,
    );

    const positions = mesh.getVerticesData(VertexBuffer.PositionKind);
    if (positions) {
      const colors: number[] = [];
      for (let i = 0; i < positions.length; i += 3) {
        const vx = positions[i] ?? 0;
        const vz = positions[i + 2] ?? 0;
        const vy = terrain.getHeightAt(vx, vz);
        positions[i + 1] = vy;

        const biome = terrain.getBiomeAt(vx, vz);
        if (biome === "water") {
          colors.push(0.14, 0.28, 0.32, 1);
        } else if (biome === "sand") {
          colors.push(0.76, 0.68, 0.5, 1);
        } else if (biome === "rock") {
          colors.push(0.46, 0.45, 0.43, 1);
        } else {
          const shade = 0.85 + Math.min(0.25, vy * 0.03);
          colors.push(0.26 * shade, 0.42 * shade, 0.22 * shade, 1);
        }
      }
      mesh.updateVerticesData(VertexBuffer.PositionKind, positions);
      mesh.setVerticesData(VertexBuffer.ColorKind, colors);
      mesh.createNormals(false);
    }

    const mat = new StandardMaterial("island-terrain-mat", this.scene);
    mat.specularColor = new Color3(0.05, 0.05, 0.05);
    const detailTex = createTerrainDetailTexture(this.scene);
    if (detailTex) {
      mat.diffuseTexture = detailTex;
    }
    mesh.material = mat;
    mesh.receiveShadows = true;

    // Surrounding ocean water plane with animated ripples
    const water = MeshBuilder.CreateGround(
      "island-ocean",
      { width: size * 2.6, height: size * 2.6 },
      this.scene,
    );
    water.position.y = terrain.config.waterLevel - 0.05;
    const { material: waterMat, bumpTexture } = createOceanWaterMaterial(this.scene);
    this.oceanBumpTexture = bumpTexture;
    water.material = waterMat;
  }

  private buildIslandRoads(terrain: IslandTerrain): void {
    const roadMat = new PBRMetallicRoughnessMaterial("island-road-mat", this.scene);
    roadMat.baseColor = new Color3(0.32, 0.3, 0.26);
    roadMat.roughness = 0.95;
    roadMat.metallic = 0.02;

    const routes: readonly (readonly [number, number, number, number])[] = [
      [0, 0, 38, 34],
      [0, 0, -42, 32],
      [0, 0, -44, -34],
      [0, 0, 40, -32],
    ];

    for (let r = 0; r < routes.length; r += 1) {
      const route = routes[r];
      if (!route) continue;
      const [x0, z0, x1, z1] = route;
      const segments = 14;
      const yaw = Math.atan2(x1 - x0, z1 - z0);
      const segLen = Math.hypot(x1 - x0, z1 - z0) / segments;

      for (let s = 1; s < segments; s += 1) {
        const t = (s + 0.5) / segments;
        const rx = x0 + (x1 - x0) * t;
        const rz = z0 + (z1 - z0) * t;
        const ry = terrain.getWalkableGroundY(rx, rz);
        const strip = MeshBuilder.CreateBox(
          `road-${r}-${s}`,
          { width: 3.4, height: 0.14, depth: segLen + 0.5 },
          this.scene,
        );
        strip.position.set(rx, ry + 0.02, rz);
        strip.rotation.y = yaw;
        strip.material = roadMat;
        strip.receiveShadows = true;
      }
    }
  }

  private buildIslandFoliageAndRocks(terrain: IslandTerrain, arena: ArenaDefinition): void {
    const trunkMat = new PBRMetallicRoughnessMaterial("tree-trunk-mat", this.scene);
    trunkMat.baseColor = new Color3(0.32, 0.22, 0.14);
    trunkMat.roughness = 0.92;
    trunkMat.metallic = 0.02;

    const leafMat = new PBRMetallicRoughnessMaterial("tree-leaf-mat", this.scene);
    leafMat.baseColor = new Color3(0.14, 0.3, 0.14);
    leafMat.roughness = 0.85;
    leafMat.metallic = 0.02;

    const rockMat = new PBRMetallicRoughnessMaterial("boulder-mat", this.scene);
    rockMat.baseColor = new Color3(0.42, 0.43, 0.41);
    rockMat.roughness = 0.9;
    rockMat.metallic = 0.05;

    // Deterministic scatter of 44 pine trees & 24 boulders across Solstice Island
    for (let i = 0; i < 68; i += 1) {
      const angle = i * 2.39996; // Golden angle
      const dist = 16 + Math.sqrt((i + 1) / 68) * 102;
      const x = Math.cos(angle) * dist;
      const z = Math.sin(angle) * dist;
      if (terrain.isWater(x, z)) continue;

      // Avoid placing directly inside compound blocks
      const tooClose = arena.blocks.some(
        (b) =>
          Math.abs(b.center.x - x) < b.size.x * 0.65 + 2.5 &&
          Math.abs(b.center.z - z) < b.size.z * 0.65 + 2.5,
      );
      if (tooClose) continue;

      const y = terrain.getHeightAt(x, z);
      if (i % 3 === 0) {
        // Tactical boulder
        const scale = 1.1 + (i % 4) * 0.45;
        const rock = MeshBuilder.CreatePolyhedron(
          `rock-${i}`,
          { type: 1, size: scale * 0.65 },
          this.scene,
        );
        rock.position.set(x, y + scale * 0.28, z);
        rock.scaling.set(1.2, 0.72, 1.0);
        rock.rotation.y = angle;
        rock.material = rockMat;
        rock.receiveShadows = true;
        this.shadowGenerator?.addShadowCaster(rock);
      } else {
        // Pine tree
        const treeRoot = new TransformNode(`tree-${i}`, this.scene);
        treeRoot.position.set(x, y, z);

        const trunk = MeshBuilder.CreateCylinder(
          `trunk-${i}`,
          { diameterTop: 0.24, diameterBottom: 0.42, height: 2.8, tessellation: 7 },
          this.scene,
        );
        trunk.position.y = 1.4;
        trunk.parent = treeRoot;
        trunk.material = trunkMat;

        const crown1 = MeshBuilder.CreateCylinder(
          `crown1-${i}`,
          { diameterTop: 0.1, diameterBottom: 2.9, height: 3.6, tessellation: 7 },
          this.scene,
        );
        crown1.position.y = 3.6;
        crown1.parent = treeRoot;
        crown1.material = leafMat;

        const crown2 = MeshBuilder.CreateCylinder(
          `crown2-${i}`,
          { diameterTop: 0.05, diameterBottom: 2.1, height: 2.8, tessellation: 7 },
          this.scene,
        );
        crown2.position.y = 5.3;
        crown2.parent = treeRoot;
        crown2.material = leafMat;

        this.shadowGenerator?.addShadowCaster(crown1);
      }
    }
  }

  syncVehicles(vehicles: readonly VehicleState[]): void {
    for (const v of vehicles) {
      let entry = this.vehicleVisuals.get(v.id);
      if (!entry) {
        const node = new TransformNode(`veh-${v.id}`, this.scene);
        const externalUrl = this.loadedManifest?.vehicles[v.kind];
        const instantiated = externalUrl
          ? this.assetManager.instantiate(externalUrl, `veh-glb-${v.id}`, node)
          : null;

        if (!instantiated) {
          const bodyMat = new PBRMetallicRoughnessMaterial(`veh-mat-${v.id}`, this.scene);
          bodyMat.baseColor =
            v.kind === "jeep" ? new Color3(0.24, 0.3, 0.2) : new Color3(0.55, 0.42, 0.2);
          bodyMat.roughness = 0.55;
          bodyMat.metallic = 0.35;

          const tireMat = new PBRMetallicRoughnessMaterial(`veh-tire-${v.id}`, this.scene);
          tireMat.baseColor = new Color3(0.1, 0.1, 0.11);
          tireMat.roughness = 0.9;

          const chassis = MeshBuilder.CreateBox(
            `veh-ch-${v.id}`,
            {
              width: v.kind === "jeep" ? 2.1 : 1.75,
              height: 0.8,
              depth: v.kind === "jeep" ? 4.2 : 3.5,
            },
            this.scene,
          );
          chassis.position.y = 0.72;
          chassis.parent = node;
          chassis.material = bodyMat;
          this.shadowGenerator?.addShadowCaster(chassis);

          const cabin = MeshBuilder.CreateBox(
            `veh-cab-${v.id}`,
            {
              width: v.kind === "jeep" ? 1.9 : 1.45,
              height: 0.75,
              depth: v.kind === "jeep" ? 2.1 : 1.5,
            },
            this.scene,
          );
          cabin.position.set(0, 1.42, -0.25);
          cabin.parent = node;
          cabin.material = bodyMat;
          this.shadowGenerator?.addShadowCaster(cabin);

          const wheelCoords: readonly (readonly [number, number])[] = [
            [-0.95, 1.35],
            [0.95, 1.35],
            [-0.95, -1.35],
            [0.95, -1.35],
          ];
          for (let wi = 0; wi < wheelCoords.length; wi += 1) {
            const coord = wheelCoords[wi];
            if (!coord) continue;
            const wheel = MeshBuilder.CreateCylinder(
              `veh-w-${v.id}-${wi}`,
              { diameter: 0.78, height: 0.34, tessellation: 12 },
              this.scene,
            );
            wheel.rotation.z = Math.PI / 2;
            wheel.position.set(coord[0], 0.39, coord[1]);
            wheel.parent = node;
            wheel.material = tireMat;
          }
        }

        entry = { node, kind: v.kind };
        this.vehicleVisuals.set(v.id, entry);
      }

      entry.node.setEnabled(v.health > 0);
      entry.node.position.set(v.position.x, v.position.y, v.position.z);
      entry.node.rotation.y = v.yaw;
    }
  }

  spawnExplosion(position: Vec3Like): void {
    const sphere = MeshBuilder.CreateSphere(
      `explosion-${Date.now()}-${Math.random()}`,
      { diameter: 1.8, segments: 10 },
      this.scene,
    );
    sphere.position.set(position.x, position.y + 0.8, position.z);
    const mat = new StandardMaterial(`exp-mat-${Date.now()}`, this.scene);
    mat.emissiveColor = new Color3(1.0, 0.45, 0.1);
    mat.diffuseColor = new Color3(1.0, 0.65, 0.15);
    mat.alpha = 0.85;
    sphere.material = mat;
    this.areaEffects.push({
      mesh: sphere,
      remainingSeconds: 0.45,
      totalSeconds: 0.45,
      expandRate: 14,
    });
  }

  spawnSmokeCloud(position: Vec3Like): void {
    const cloud = MeshBuilder.CreateSphere(
      `smoke-${Date.now()}-${Math.random()}`,
      { diameter: 2.6, segments: 12 },
      this.scene,
    );
    cloud.position.set(position.x, position.y + 1.6, position.z);
    const mat = new StandardMaterial(`smoke-mat-${Date.now()}`, this.scene);
    mat.diffuseColor = new Color3(0.82, 0.85, 0.88);
    mat.emissiveColor = new Color3(0.35, 0.38, 0.42);
    mat.alpha = 0.72;
    cloud.material = mat;
    this.areaEffects.push({
      mesh: cloud,
      remainingSeconds: 11.0,
      totalSeconds: 11.0,
      expandRate: 0.45,
    });
  }

  private buildSafeZoneWall(): Mesh {
    const cyl = MeshBuilder.CreateCylinder(
      "safe-zone-wall",
      { diameter: 2, height: 90, tessellation: 48, sideOrientation: Mesh.DOUBLESIDE },
      this.scene,
    );
    const mat = new StandardMaterial("safe-zone-mat", this.scene);
    mat.emissiveColor = new Color3(0.12, 0.55, 1.0);
    mat.diffuseColor = new Color3(0.08, 0.42, 0.95);
    mat.alpha = 0.22;
    mat.backFaceCulling = false;
    cyl.material = mat;
    cyl.position.y = 40;
    cyl.setEnabled(false);
    return cyl;
  }

  private buildDropAircraft(): TransformNode {
    const root = new TransformNode("drop-aircraft", this.scene);
    const mat = new PBRMetallicRoughnessMaterial("aircraft-mat", this.scene);
    mat.baseColor = new Color3(0.32, 0.36, 0.4);
    mat.metallic = 0.55;
    mat.roughness = 0.5;

    const fuselage = MeshBuilder.CreateBox(
      "ac-body",
      { width: 3.4, height: 2.8, depth: 16 },
      this.scene,
    );
    fuselage.material = mat;
    fuselage.parent = root;

    const wings = MeshBuilder.CreateBox(
      "ac-wings",
      { width: 22, height: 0.5, depth: 3.6 },
      this.scene,
    );
    wings.position.set(0, 0.8, 1);
    wings.material = mat;
    wings.parent = root;

    const tail = MeshBuilder.CreateBox(
      "ac-tail",
      { width: 7, height: 0.4, depth: 2.2 },
      this.scene,
    );
    tail.position.set(0, 1.2, -7);
    tail.material = mat;
    tail.parent = root;

    root.setEnabled(false);
    return root;
  }

  private buildParachuteCanopy(): Mesh {
    const canopy = MeshBuilder.CreateSphere(
      "parachute-canopy",
      { diameterX: 4.2, diameterY: 1.8, diameterZ: 2.6, slice: 0.5 },
      this.scene,
    );
    const mat = new StandardMaterial("parachute-mat", this.scene);
    mat.diffuseColor = new Color3(0.92, 0.52, 0.14);
    mat.backFaceCulling = false;
    canopy.material = mat;
    canopy.parent = this.playerBodyRoot;
    canopy.position.set(0, 3.6, 0);
    canopy.setEnabled(false);
    return canopy;
  }

  syncSafeZone(centerX: number, centerZ: number, radius: number, visible = true): void {
    this.safeZoneWall.setEnabled(visible && radius > 0.5);
    this.safeZoneWall.position.set(centerX, 40, centerZ);
    this.safeZoneWall.scaling.set(radius, 1, radius);
  }

  syncAircraft(position: Vec3Like, yaw: number, visible: boolean): void {
    this.aircraftRoot.setEnabled(visible);
    this.aircraftRoot.position.set(position.x, position.y, position.z);
    this.aircraftRoot.rotation.y = yaw;
  }

  syncParachute(visible: boolean): void {
    this.parachuteMesh.setEnabled(visible);
  }

  syncLoot(items: readonly WorldLootItem[], timeSeconds: number): void {
    const colorMap: Record<WorldLootItem["kind"], Color3> = {
      medkit: new Color3(0.2, 0.92, 0.45),
      energy_drink: new Color3(0.15, 0.85, 0.95),
      armor: new Color3(0.25, 0.62, 1.0),
      helmet: new Color3(0.98, 0.78, 0.2),
      ammo: new Color3(0.95, 0.45, 0.2),
      grenade: new Color3(0.92, 0.24, 0.35),
      scope: new Color3(0.75, 0.45, 1.0),
    };

    for (const item of items) {
      let mesh = this.lootVisuals.get(item.id);
      if (!mesh) {
        mesh = MeshBuilder.CreateBox(
          `loot-${item.id}`,
          { width: 0.55, height: 0.36, depth: 0.55 },
          this.scene,
        );
        const mat = new StandardMaterial(`loot-mat-${item.id}`, this.scene);
        mat.diffuseColor = colorMap[item.kind];
        mat.emissiveColor = colorMap[item.kind].scale(0.45);
        mesh.material = mat;
        this.lootVisuals.set(item.id, mesh);
      }

      mesh.setEnabled(!item.collected);
      if (!item.collected) {
        mesh.position.set(
          item.position.x,
          item.position.y + 0.32 + Math.sin(timeSeconds * 3 + item.position.x) * 0.08,
          item.position.z,
        );
        mesh.rotation.y = timeSeconds * 1.4;
      }
    }
  }

  private buildGround(arena: ArenaDefinition): void {
    const size = arena.halfExtent * 2 + 8;
    const ground = MeshBuilder.CreateGround(
      "arena-ground",
      { width: size, height: size },
      this.scene,
    );
    const mat = new PBRMetallicRoughnessMaterial("ground-mat", this.scene);
    mat.roughness = 0.92;
    mat.metallic = 0.05;

    if (typeof document !== "undefined") {
      const tex = new DynamicTexture("ground-grid", 512, this.scene, true);
      const ctx = tex.getContext();
      ctx.fillStyle = "#2b323b";
      ctx.fillRect(0, 0, 512, 512);
      ctx.strokeStyle = "#39434f";
      ctx.lineWidth = 3;
      for (let i = 0; i <= 512; i += 64) {
        ctx.beginPath();
        ctx.moveTo(i, 0);
        ctx.lineTo(i, 512);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(0, i);
        ctx.lineTo(512, i);
        ctx.stroke();
      }
      ctx.strokeStyle = "rgba(215, 165, 65, 0.35)";
      ctx.lineWidth = 4;
      ctx.strokeRect(4, 4, 504, 504);
      tex.update();
      tex.uScale = 14;
      tex.vScale = 14;
      mat.baseTexture = tex;
    } else {
      mat.baseColor = new Color3(0.18, 0.2, 0.24);
    }

    ground.material = mat;
    ground.receiveShadows = true;
  }

  private buildArenaBlocks(arena: ArenaDefinition): void {
    const materials = createWeatheredMaterials(this.scene);

    const roofMat = new PBRMetallicRoughnessMaterial("mat-roof-trim", this.scene);
    roofMat.baseColor = new Color3(0.24, 0.25, 0.26);
    roofMat.roughness = 0.85;
    roofMat.metallic = 0.15;

    const glassMat = new PBRMetallicRoughnessMaterial("mat-window-glass", this.scene);
    glassMat.baseColor = new Color3(0.08, 0.12, 0.16);
    glassMat.roughness = 0.18;
    glassMat.metallic = 0.85;

    for (const block of arena.blocks) {
      const mesh = MeshBuilder.CreateBox(
        block.id,
        { width: block.size.x, height: block.size.y, depth: block.size.z },
        this.scene,
      );
      mesh.position.set(block.center.x, block.center.y, block.center.z);
      const mat = materials.get(block.material);
      if (mat) {
        mesh.material = mat;
      }
      mesh.receiveShadows = true;
      this.shadowGenerator?.addShadowCaster(mesh);
      this.arenaBlockVisuals.push({ block, mesh });

      // Architectural trim (roof parapet, recessed windows, doorway) on larger buildings
      if ((block.material === "concrete" || block.material === "steel") && block.size.y >= 3.2) {
        const roof = MeshBuilder.CreateBox(
          `${block.id}-roof`,
          { width: block.size.x + 0.35, height: 0.28, depth: block.size.z + 0.35 },
          this.scene,
        );
        roof.position.y = block.size.y * 0.5 + 0.12;
        roof.parent = mesh;
        roof.material = roofMat;

        const door = MeshBuilder.CreateBox(
          `${block.id}-door`,
          { width: 1.35, height: 2.2, depth: 0.12 },
          this.scene,
        );
        door.position.set(0, -block.size.y * 0.5 + 1.1, block.size.z * 0.5 + 0.03);
        door.parent = mesh;
        door.material = roofMat;

        const winCount = Math.max(2, Math.floor(block.size.x / 3.2));
        for (let w = 0; w < winCount; w += 1) {
          const wx = ((w + 0.5) / winCount - 0.5) * (block.size.x - 1.4);
          for (const side of [-1, 1]) {
            const win = MeshBuilder.CreateBox(
              `${block.id}-win-${w}-${side}`,
              { width: 1.15, height: 0.95, depth: 0.08 },
              this.scene,
            );
            win.position.set(wx, 0.45, side * (block.size.z * 0.5 + 0.02));
            win.parent = mesh;
            win.material = glassMat;
          }
        }
      }
    }
  }

  private buildHumanoidRig(name: string, accentColor: Color3): HumanoidRig {
    const root = new TransformNode(name, this.scene);
    const bodyPivot = new TransformNode(`${name}-pivot`, this.scene);
    bodyPivot.parent = root;

    const uniformMat = new PBRMetallicRoughnessMaterial(`${name}-body-mat`, this.scene);
    uniformMat.baseColor = new Color3(0.24, 0.28, 0.23);
    uniformMat.roughness = 0.85;
    uniformMat.metallic = 0.05;

    const pantsMat = new PBRMetallicRoughnessMaterial(`${name}-pants-mat`, this.scene);
    pantsMat.baseColor = new Color3(0.2, 0.22, 0.19);
    pantsMat.roughness = 0.88;
    pantsMat.metallic = 0.04;

    const vestMat = new PBRMetallicRoughnessMaterial(`${name}-accent-mat`, this.scene);
    vestMat.baseColor = accentColor;
    vestMat.roughness = 0.65;
    vestMat.metallic = 0.12;

    const skinMat = new PBRMetallicRoughnessMaterial(`${name}-skin-mat`, this.scene);
    skinMat.baseColor = new Color3(0.76, 0.58, 0.45);
    skinMat.roughness = 0.72;
    skinMat.metallic = 0.02;

    const darkGearMat = new PBRMetallicRoughnessMaterial(`${name}-gear-mat`, this.scene);
    darkGearMat.baseColor = new Color3(0.11, 0.12, 0.14);
    darkGearMat.roughness = 0.55;
    darkGearMat.metallic = 0.35;

    const gunMetal = new PBRMetallicRoughnessMaterial(`${name}-gun-metal`, this.scene);
    gunMetal.baseColor = new Color3(0.12, 0.14, 0.17);
    gunMetal.metallic = 0.82;
    gunMetal.roughness = 0.35;

    const meshes: Mesh[] = [];

    // Pelvis / Waist belt
    const pelvis = MeshBuilder.CreateCylinder(
      `${name}-pelvis`,
      { diameterTop: 0.36, diameterBottom: 0.34, height: 0.18, tessellation: 12 },
      this.scene,
    );
    pelvis.position.y = 0.88;
    pelvis.scaling.set(1.1, 1, 0.78);
    pelvis.parent = bodyPivot;
    pelvis.material = darkGearMat;
    meshes.push(pelvis);

    // Tapered human torso + tactical plate carrier vest
    const torso = MeshBuilder.CreateCylinder(
      `${name}-torso`,
      { diameterTop: 0.42, diameterBottom: 0.34, height: 0.52, tessellation: 12 },
      this.scene,
    );
    torso.position.y = 1.2;
    torso.scaling.set(1.12, 1, 0.68);
    torso.parent = bodyPivot;
    torso.material = uniformMat;
    meshes.push(torso);

    const vest = MeshBuilder.CreateBox(
      `${name}-vest`,
      { width: 0.42, height: 0.4, depth: 0.31 },
      this.scene,
    );
    vest.position.y = 1.22;
    vest.parent = bodyPivot;
    vest.material = vestMat;
    meshes.push(vest);

    // Tactical field backpack
    const backpack = MeshBuilder.CreateBox(
      `${name}-pack`,
      { width: 0.32, height: 0.4, depth: 0.18 },
      this.scene,
    );
    backpack.position.set(0, 1.22, -0.22);
    backpack.parent = bodyPivot;
    backpack.material = darkGearMat;
    meshes.push(backpack);

    // Neck + Head + Ballistic Helmet + Combat Goggles
    const headPivot = new TransformNode(`${name}-head-pivot`, this.scene);
    headPivot.parent = bodyPivot;
    headPivot.position.set(0, 1.48, 0);

    const neck = MeshBuilder.CreateCylinder(
      `${name}-neck`,
      { diameter: 0.12, height: 0.1, tessellation: 10 },
      this.scene,
    );
    neck.position.y = 0.03;
    neck.parent = headPivot;
    neck.material = skinMat;
    meshes.push(neck);

    const head = MeshBuilder.CreateSphere(
      `${name}-head`,
      { diameterX: 0.22, diameterY: 0.26, diameterZ: 0.24, segments: 12 },
      this.scene,
    );
    head.position.y = 0.17;
    head.parent = headPivot;
    head.material = skinMat;
    meshes.push(head);

    const helmet = MeshBuilder.CreateSphere(
      `${name}-helmet`,
      { diameterX: 0.27, diameterY: 0.24, diameterZ: 0.28, slice: 0.62, segments: 12 },
      this.scene,
    );
    helmet.position.set(0, 0.2, -0.01);
    helmet.parent = headPivot;
    helmet.material = vestMat;
    meshes.push(helmet);

    const goggles = MeshBuilder.CreateBox(
      `${name}-goggles`,
      { width: 0.21, height: 0.065, depth: 0.07 },
      this.scene,
    );
    goggles.position.set(0, 0.2, 0.11);
    goggles.parent = headPivot;
    goggles.material = darkGearMat;
    meshes.push(goggles);

    // Jointed legs (Hip -> Thigh -> Knee -> Calf -> Combat Boot)
    const makeLeg = (
      side: "L" | "R",
      xOffset: number,
    ): { hip: TransformNode; knee: TransformNode } => {
      const hip = new TransformNode(`${name}-hip-${side}`, this.scene);
      hip.parent = bodyPivot;
      hip.position.set(xOffset, 0.84, 0);

      const thigh = MeshBuilder.CreateCapsule(
        `${name}-thigh-${side}`,
        { radius: 0.085, height: 0.44, tessellation: 10 },
        this.scene,
      );
      thigh.position.y = -0.2;
      thigh.parent = hip;
      thigh.material = pantsMat;
      meshes.push(thigh);

      const knee = new TransformNode(`${name}-knee-${side}`, this.scene);
      knee.parent = hip;
      knee.position.set(0, -0.4, 0);

      const kneePad = MeshBuilder.CreateSphere(
        `${name}-kneepad-${side}`,
        { diameter: 0.13, segments: 8 },
        this.scene,
      );
      kneePad.position.set(0, 0, 0.04);
      kneePad.parent = knee;
      kneePad.material = darkGearMat;
      meshes.push(kneePad);

      const calf = MeshBuilder.CreateCapsule(
        `${name}-calf-${side}`,
        { radius: 0.072, height: 0.42, tessellation: 10 },
        this.scene,
      );
      calf.position.y = -0.19;
      calf.parent = knee;
      calf.material = pantsMat;
      meshes.push(calf);

      const boot = MeshBuilder.CreateBox(
        `${name}-boot-${side}`,
        { width: 0.13, height: 0.12, depth: 0.26 },
        this.scene,
      );
      boot.position.set(0, -0.39, 0.05);
      boot.parent = knee;
      boot.material = darkGearMat;
      meshes.push(boot);

      return { hip, knee };
    };

    const leftLeg = makeLeg("L", -0.13);
    const rightLeg = makeLeg("R", 0.13);

    // Sculpted shoulders, upper arms, forearms & gloved hands gripping rifle
    const makeArm = (side: "L" | "R", shoulderX: number, handX: number, handZ: number): void => {
      const shoulder = MeshBuilder.CreateSphere(
        `${name}-shoulder-${side}`,
        { diameter: 0.15, segments: 8 },
        this.scene,
      );
      shoulder.position.set(shoulderX, 1.38, 0);
      shoulder.parent = bodyPivot;
      shoulder.material = uniformMat;
      meshes.push(shoulder);

      const upperArm = MeshBuilder.CreateCapsule(
        `${name}-uarm-${side}`,
        { radius: 0.06, height: 0.3, tessellation: 8 },
        this.scene,
      );
      upperArm.position.set((shoulderX + handX) * 0.5, 1.28, handZ * 0.35);
      upperArm.rotation.set(0.65, side === "L" ? 0.35 : -0.15, side === "L" ? -0.25 : 0.2);
      upperArm.parent = bodyPivot;
      upperArm.material = uniformMat;
      meshes.push(upperArm);

      const forearm = MeshBuilder.CreateCapsule(
        `${name}-farm-${side}`,
        { radius: 0.052, height: 0.28, tessellation: 8 },
        this.scene,
      );
      forearm.position.set(handX, 1.18, handZ * 0.78);
      forearm.rotation.set(1.32, side === "L" ? 0.55 : -0.05, 0);
      forearm.parent = bodyPivot;
      forearm.material = uniformMat;
      meshes.push(forearm);

      const glove = MeshBuilder.CreateSphere(
        `${name}-glove-${side}`,
        { diameter: 0.095, segments: 8 },
        this.scene,
      );
      glove.position.set(handX, 1.17, handZ);
      glove.parent = bodyPivot;
      glove.material = darkGearMat;
      meshes.push(glove);
    };

    makeArm("L", -0.27, 0.12, 0.56);
    makeArm("R", 0.27, 0.22, 0.36);

    // Third-person weapon mounted in right hand
    const weaponHolder = new TransformNode(`${name}-weapon-holder`, this.scene);
    weaponHolder.parent = bodyPivot;
    weaponHolder.position.set(0.21, 1.18, 0.46);

    const weaponMeshes = new Map<WeaponCategory, TransformNode>();
    const makeTpsGun = (
      category: WeaponCategory,
      bodyLen: number,
      barrelLen: number,
      hasScope: boolean,
    ): TransformNode => {
      const node = new TransformNode(`${name}-tps-${category}`, this.scene);
      node.parent = weaponHolder;

      const rec = MeshBuilder.CreateBox(
        `${name}-tps-${category}-rec`,
        { width: 0.075, height: 0.11, depth: bodyLen },
        this.scene,
      );
      rec.material = gunMetal;
      rec.parent = node;

      const barrel = MeshBuilder.CreateCylinder(
        `${name}-tps-${category}-bar`,
        { diameter: 0.03, height: barrelLen },
        this.scene,
      );
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(0, 0.02, bodyLen * 0.5 + barrelLen * 0.5 - 0.02);
      barrel.material = gunMetal;
      barrel.parent = node;

      if (hasScope) {
        const scope = MeshBuilder.CreateCylinder(
          `${name}-tps-${category}-scope`,
          { diameter: 0.046, height: 0.28 },
          this.scene,
        );
        scope.rotation.x = Math.PI / 2;
        scope.position.set(0, 0.095, 0.05);
        scope.material = gunMetal;
        scope.parent = node;
      }

      node.setEnabled(category === "assault_rifle");
      return node;
    };

    weaponMeshes.set("assault_rifle", makeTpsGun("assault_rifle", 0.54, 0.34, false));
    weaponMeshes.set("pistol", makeTpsGun("pistol", 0.24, 0.14, false));
    weaponMeshes.set("sniper_rifle", makeTpsGun("sniper_rifle", 0.64, 0.56, true));

    const flashMat = new StandardMaterial(`${name}-tps-flash-mat`, this.scene);
    flashMat.emissiveColor = new Color3(1.0, 0.8, 0.25);
    flashMat.disableLighting = true;
    const muzzleFlash = MeshBuilder.CreateSphere(
      `${name}-tps-flash`,
      { diameter: 0.22, segments: 6 },
      this.scene,
    );
    muzzleFlash.material = flashMat;
    muzzleFlash.parent = weaponHolder;
    muzzleFlash.position.set(0, 0.02, 0.72);
    muzzleFlash.setEnabled(false);

    for (const part of meshes) {
      part.receiveShadows = true;
      this.shadowGenerator?.addShadowCaster(part);
    }

    return {
      root,
      bodyPivot,
      headPivot,
      hipL: leftLeg.hip,
      hipR: rightLeg.hip,
      kneeL: leftLeg.knee,
      kneeR: rightLeg.knee,
      weaponHolder,
      weaponMeshes,
      muzzleFlash,
    };
  }

  private buildWeaponViewModels(): { flashMesh: Mesh; light: PointLight } {
    const gunMetal = new PBRMetallicRoughnessMaterial("gun-metal", this.scene);
    gunMetal.baseColor = new Color3(0.14, 0.16, 0.19);
    gunMetal.metallic = 0.8;
    gunMetal.roughness = 0.38;

    const gunAccent = new PBRMetallicRoughnessMaterial("gun-accent", this.scene);
    gunAccent.baseColor = new Color3(0.28, 0.31, 0.26);
    gunAccent.metallic = 0.25;
    gunAccent.roughness = 0.72;

    const makeGun = (
      category: WeaponCategory,
      bodyLen: number,
      barrelLen: number,
      hasScope: boolean,
    ): TransformNode => {
      const node = new TransformNode(`vm-${category}`, this.scene);
      node.parent = this.viewModelRoot;

      const receiver = MeshBuilder.CreateBox(
        `vm-${category}-rec`,
        { width: 0.08, height: 0.11, depth: bodyLen },
        this.scene,
      );
      receiver.material = gunAccent;
      receiver.parent = node;

      const barrel = MeshBuilder.CreateCylinder(
        `vm-${category}-barrel`,
        { diameter: 0.028, height: barrelLen },
        this.scene,
      );
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(0, 0.02, bodyLen * 0.5 + barrelLen * 0.5 - 0.02);
      barrel.material = gunMetal;
      barrel.parent = node;

      if (hasScope) {
        const scope = MeshBuilder.CreateCylinder(
          `vm-${category}-scope`,
          { diameter: 0.045, height: 0.26 },
          this.scene,
        );
        scope.rotation.x = Math.PI / 2;
        scope.position.set(0, 0.09, 0.04);
        scope.material = gunMetal;
        scope.parent = node;
      }

      return node;
    };

    this.weaponParts.set("assault_rifle", makeGun("assault_rifle", 0.44, 0.28, false));
    this.weaponParts.set("pistol", makeGun("pistol", 0.2, 0.12, false));
    this.weaponParts.set("sniper_rifle", makeGun("sniper_rifle", 0.52, 0.52, true));

    const flashMat = new StandardMaterial("muzzle-flash-mat", this.scene);
    flashMat.emissiveColor = new Color3(1.0, 0.78, 0.25);
    flashMat.disableLighting = true;

    const flashMesh = MeshBuilder.CreateSphere(
      "muzzle-flash",
      { diameter: 0.16, segments: 6 },
      this.scene,
    );
    flashMesh.material = flashMat;
    flashMesh.parent = this.viewModelRoot;
    flashMesh.position.set(0, 0.02, 0.65);
    flashMesh.setEnabled(false);

    const light = new PointLight("muzzle-light", new Vector3(0, 0.02, 0.68), this.scene);
    light.parent = this.viewModelRoot;
    light.diffuse = new Color3(1.0, 0.75, 0.35);
    light.range = 8;
    light.intensity = 0;

    return { flashMesh, light };
  }

  setActiveWeaponVisual(category: WeaponCategory): void {
    for (const [key, node] of this.weaponParts.entries()) {
      node.setEnabled(key === category);
    }
    for (const [key, node] of this.playerRig.weaponMeshes.entries()) {
      node.setEnabled(key === category);
    }
  }

  setPlayerBodyVisible(visible: boolean): void {
    this.playerBodyRoot.setEnabled(visible);
    this.viewModelRoot.setEnabled(!visible);
  }

  /**
   * Preloads all configured .glb models from a GameAssetManifest and hot-swaps
   * characters, weapons (FPS + TPS), vehicles, and buildings/props automatically.
   */
  async applyAssetManifest(
    manifest: GameAssetManifest,
    onProgress?: (progress: AssetLoadProgress) => void,
  ): Promise<void> {
    this.loadedManifest = manifest;
    await this.assetManager.preloadManifest(manifest, onProgress);

    // 1. Character model
    if (manifest.characters.soldier) {
      await this.tryLoadExternalCharacterModel(manifest.characters.soldier);
    }

    // 2. Weapons (both FPS viewmodel and TPS held weapon)
    const categories: readonly WeaponCategory[] = ["assault_rifle", "pistol", "sniper_rifle"];
    for (const cat of categories) {
      const url = manifest.weapons[cat];
      if (!url) continue;

      const fpsOld = this.weaponParts.get(cat);
      const fpsNew = this.assetManager.instantiate(url, `glb-fps-${cat}`, this.viewModelRoot);
      if (fpsNew) {
        const wasEnabled = fpsOld?.isEnabled() ?? false;
        fpsOld?.dispose();
        fpsNew.setEnabled(wasEnabled);
        this.weaponParts.set(cat, fpsNew);
      }

      const tpsOld = this.playerRig.weaponMeshes.get(cat);
      const tpsNew = this.assetManager.instantiate(
        url,
        `glb-tps-${cat}`,
        this.playerRig.weaponHolder,
      );
      if (tpsNew) {
        const wasEnabled = tpsOld?.isEnabled() ?? false;
        tpsOld?.dispose();
        tpsNew.setEnabled(wasEnabled);
        this.playerRig.weaponMeshes.set(cat, tpsNew);
      }
    }

    // 3. Vehicles (hot-swap any already-spawned vehicles)
    for (const [id, entry] of this.vehicleVisuals.entries()) {
      const url = manifest.vehicles[entry.kind];
      if (!url) continue;
      for (const child of entry.node.getChildMeshes()) {
        child.setEnabled(false);
      }
      this.assetManager.instantiate(url, `veh-glb-${id}`, entry.node);
    }

    // 4. Buildings / Props
    for (const { block, mesh } of this.arenaBlockVisuals) {
      const url = manifest.buildings[block.material];
      if (!url) continue;
      const anchor = new TransformNode(`bldg-anchor-${block.id}`, this.scene);
      anchor.position.set(block.center.x, block.center.y - block.size.y * 0.5, block.center.z);
      const inst = this.assetManager.instantiate(url, `bldg-glb-${block.id}`, anchor);
      if (inst) {
        mesh.setEnabled(false);
      }
    }
  }

  /**
   * Attempts to load a rigged glTF/GLB human soldier model (e.g. /assets/characters/soldier.glb).
   * If found, replaces the procedural body with the rigged skeletal mesh and attaches the weapon
   * to the right-hand bone. If absent, keeps the procedural soldier with zero errors.
   */
  async tryLoadExternalCharacterModel(url: string): Promise<boolean> {
    const container = await tryLoadCharacterContainer(this.scene, url);
    if (!container) return false;

    const instantiated = container.instantiateModelsToScene(undefined, false, {
      doNotInstantiate: false,
    });
    const rootNode = new TransformNode("glb-player-root", this.scene);
    rootNode.parent = this.playerRig.root;
    for (const node of instantiated.rootNodes) {
      node.parent = rootNode;
    }

    const skeleton = instantiated.skeletons[0];
    if (skeleton) {
      const handBone = findRightHandBone(skeleton);
      const firstMesh = instantiated.rootNodes[0] as Mesh | undefined;
      if (handBone && firstMesh) {
        this.playerRig.weaponHolder.attachToBone(handBone, firstMesh);
        this.playerRig.weaponHolder.position.set(0, 0, 0);
      }
    }

    this.playerRig.bodyPivot.setEnabled(false);
    this.glbPlayerRoot = rootNode;
    this.glbPlayerAnim = new CharacterAnimationController(instantiated.animationGroups);
    return true;
  }

  syncPlayerBody(
    position: Vec3Like,
    yaw: number,
    crouching: boolean,
    prone = false,
    pitch = 0,
    moveSpeed = 0,
    timeSeconds = 0,
    muzzleFlashActive = false,
    animState?: CharacterAnimState,
  ): void {
    this.playerRig.root.position.set(position.x, position.y, position.z);
    this.playerRig.root.rotation.y = yaw;

    if (this.glbPlayerAnim && this.glbPlayerRoot && animState) {
      this.glbPlayerAnim.setState(animState);
      this.playerRig.muzzleFlash.setEnabled(muzzleFlashActive);
      return;
    }

    const freq = moveSpeed > 5 ? 11.5 : 7.5;
    const stride = moveSpeed > 0.2 ? Math.sin(timeSeconds * freq) * 0.55 : 0;
    const kneeBend = moveSpeed > 0.2 ? Math.max(0, Math.cos(timeSeconds * freq)) * 0.55 : 0;

    if (prone) {
      // Lay flat horizontally on stomach with head raised & rifle aimed forward
      this.playerRig.bodyPivot.rotation.set(Math.PI / 2 - 0.1, 0, 0);
      this.playerRig.bodyPivot.position.set(0, 0.22, -0.78);
      this.playerRig.headPivot.rotation.x = -Math.PI / 2 + 0.22 - pitch * 0.5;
      this.playerRig.hipL.rotation.x = stride * 0.2;
      this.playerRig.hipR.rotation.x = -stride * 0.2;
      this.playerRig.kneeL.rotation.x = 0.25;
      this.playerRig.kneeR.rotation.x = 0.25;
      this.playerRig.weaponHolder.rotation.x = -Math.PI / 2 + 0.1 - pitch;
    } else if (crouching) {
      // Real kneeling/tactical crouch with bent hips & knees
      this.playerRig.bodyPivot.rotation.set(0.16, 0, 0);
      this.playerRig.bodyPivot.position.set(0, -0.34, 0);
      this.playerRig.headPivot.rotation.x = -0.14 - pitch * 0.6;
      this.playerRig.hipL.rotation.x = -0.85 + stride * 0.45;
      this.playerRig.kneeL.rotation.x = 1.25;
      this.playerRig.hipR.rotation.x = -0.55 - stride * 0.45;
      this.playerRig.kneeR.rotation.x = 1.05;
      this.playerRig.weaponHolder.rotation.x = -pitch - 0.16;
    } else {
      // Natural upright tactical stance with articulated hip/knee stride
      this.playerRig.bodyPivot.rotation.set(0, 0, 0);
      this.playerRig.bodyPivot.position.set(0, 0, 0);
      this.playerRig.headPivot.rotation.x = -pitch * 0.6;
      this.playerRig.hipL.rotation.x = stride;
      this.playerRig.kneeL.rotation.x = stride < 0 ? kneeBend : 0.08;
      this.playerRig.hipR.rotation.x = -stride;
      this.playerRig.kneeR.rotation.x = stride > 0 ? kneeBend : 0.08;
      this.playerRig.weaponHolder.rotation.x = -pitch;
    }

    this.playerRig.muzzleFlash.setEnabled(muzzleFlashActive);
  }

  syncViewModel(
    cameraPosition: Vec3Like,
    yaw: number,
    pitch: number,
    aiming: boolean,
    recoilPitchRad: number,
    reloading: boolean,
    muzzleFlashActive: boolean,
  ): void {
    // Exact camera basis vectors so FPS weapon is always cleanly positioned in front of eyes
    const cosP = Math.cos(pitch);
    const forward = new Vector3(Math.sin(yaw) * cosP, Math.sin(pitch), Math.cos(yaw) * cosP);
    const right = new Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    const up = Vector3.Cross(forward, right).normalize();

    const rightOffset = aiming ? 0.0 : 0.24;
    const downOffset = aiming ? -0.13 : -0.21;
    const forwardOffset = aiming ? 0.44 : 0.56;

    this.viewModelRoot.position.set(
      cameraPosition.x + forward.x * forwardOffset + right.x * rightOffset + up.x * downOffset,
      cameraPosition.y + forward.y * forwardOffset + right.y * rightOffset + up.y * downOffset,
      cameraPosition.z + forward.z * forwardOffset + right.z * rightOffset + up.z * downOffset,
    );
    this.viewModelRoot.rotation.set(-pitch - recoilPitchRad + (reloading ? 0.45 : 0), yaw, 0);

    this.muzzleFlashMesh.setEnabled(muzzleFlashActive);
    this.muzzleLight.intensity = muzzleFlashActive ? 5.0 : 0;
  }

  syncBots(bots: readonly TargetBotState[]): void {
    for (const bot of bots) {
      let visual = this.botVisuals.get(bot.id);
      if (!visual) {
        const baseBody = new Color3(0.24, 0.22, 0.24);
        const baseHead = new Color3(0.86, 0.24, 0.22);
        const rig = this.buildHumanoidRig(`bot-${bot.id}`, baseHead);
        const bodyMat = this.scene.getMaterialByName(
          `bot-${bot.id}-body-mat`,
        ) as PBRMetallicRoughnessMaterial;
        const headMat = this.scene.getMaterialByName(
          `bot-${bot.id}-accent-mat`,
        ) as PBRMetallicRoughnessMaterial;
        visual = {
          rig,
          bodyMat,
          headMat,
          baseBodyColor: baseBody,
          baseHeadColor: baseHead,
        };
        this.botVisuals.set(bot.id, visual);
      }

      visual.rig.root.setEnabled(bot.alive);
      if (!bot.alive) {
        continue;
      }

      visual.rig.root.position.set(bot.position.x, bot.position.y, bot.position.z);
      visual.rig.root.rotation.y = bot.yaw;

      const flash = bot.hitFlashTimer > 0;
      visual.headMat.baseColor = flash ? new Color3(1, 0.92, 0.4) : visual.baseHeadColor;
      visual.bodyMat.baseColor = flash ? new Color3(0.95, 0.45, 0.3) : visual.baseBodyColor;
    }
  }

  spawnTracer(start: Vec3Like, end: Vec3Like, isEnemy = false): void {
    const mesh = MeshBuilder.CreateLines(
      `tracer-${Date.now()}-${Math.random()}`,
      {
        points: [new Vector3(start.x, start.y, start.z), new Vector3(end.x, end.y, end.z)],
      },
      this.scene,
    );
    mesh.color = isEnemy ? new Color3(1, 0.35, 0.25) : new Color3(1, 0.9, 0.45);
    this.tracers.push({ mesh, remainingSeconds: 0.08 });
  }

  stepEffects(dtSeconds: number): void {
    if (this.oceanBumpTexture) {
      this.oceanBumpTexture.uOffset = (this.oceanBumpTexture.uOffset + dtSeconds * 0.04) % 1;
      this.oceanBumpTexture.vOffset = (this.oceanBumpTexture.vOffset + dtSeconds * 0.025) % 1;
    }

    for (let i = this.tracers.length - 1; i >= 0; i -= 1) {
      const entry = this.tracers[i];
      if (!entry) continue;
      entry.remainingSeconds -= dtSeconds;
      if (entry.remainingSeconds <= 0) {
        entry.mesh.dispose();
        this.tracers.splice(i, 1);
      }
    }

    for (let i = this.areaEffects.length - 1; i >= 0; i -= 1) {
      const fx = this.areaEffects[i];
      if (!fx) continue;
      fx.remainingSeconds -= dtSeconds;
      if (fx.remainingSeconds <= 0) {
        fx.mesh.dispose();
        this.areaEffects.splice(i, 1);
      } else {
        const s = fx.mesh.scaling.x + fx.expandRate * dtSeconds;
        fx.mesh.scaling.set(Math.min(4.8, s), Math.min(3.5, s * 0.85), Math.min(4.8, s));
        const mat = fx.mesh.material as StandardMaterial | null;
        if (mat) {
          mat.alpha = Math.max(0.05, (fx.remainingSeconds / fx.totalSeconds) * 0.75);
        }
      }
    }
  }

  render(): void {
    this.scene.render();
  }

  dispose(): void {
    this.glbPlayerAnim?.dispose();
    this.glbPlayerAnim = null;
    this.assetManager.dispose();
    for (const t of this.tracers) {
      t.mesh.dispose();
    }
    this.tracers.length = 0;
    for (const fx of this.areaEffects) {
      fx.mesh.dispose();
    }
    this.areaEffects.length = 0;
    this.scene.dispose();
  }
}
