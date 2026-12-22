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
import { CharacterEquipment } from "./characters/CharacterEquipment.js";
import { CharacterFactory } from "./characters/CharacterFactory.js";
import {
  type CharacterLodDecision,
  CharacterLodManager,
  DEFAULT_LOD_THRESHOLDS,
  type LodThresholds,
} from "./characters/CharacterLOD.js";
import { CharacterMaterials } from "./characters/CharacterMaterials.js";
import {
  type CharacterAppearanceConfig,
  type CharacterPoseInput,
  type EquipmentItemConfig,
  type EquipmentSlot,
  type ICharacterRig,
  type LodTier,
  REQUIRED_HUMANOID_BONES,
  SKELETON_VERSION,
  type SkeletonValidationResult,
  WEAPON_MOUNT_SOCKETS,
  validateSkeleton,
} from "./characters/CharacterTypes.js";
import { FpsArmRig } from "./characters/FpsArmRig.js";
import {
  type AircraftFlightOptions,
  TransportAircraftController,
} from "./aircraft/TransportAircraftController.js";
import { TerrainChunkRenderer } from "./environment/TerrainChunkRenderer.js";
import { ParachuteController, type ParachuteVisualState } from "./parachute/ParachuteController.js";
import {
  createAtmosphericSkyDome,
  createOceanWaterMaterial,
  createWeatheredMaterials,
} from "./materials.js";
import { type RealismPipelineHandle, createRealismPostProcessing } from "./postprocessing.js";
import {
  type DetailedHumanoidRig,
  buildDetailedWeaponMesh,
  createDetailedOperatorRig,
} from "./soldier.js";

export {
  AssetManager,
  CharacterEquipment,
  CharacterFactory,
  CharacterLodManager,
  CharacterMaterials,
  DEFAULT_LOD_THRESHOLDS,
  EMPTY_ASSET_MANIFEST,
  FpsArmRig,
  REQUIRED_HUMANOID_BONES,
  SKELETON_VERSION,
  TerrainChunkRenderer,
  TransportAircraftController,
  ParachuteController,
  WEAPON_MOUNT_SOCKETS,
  collectManifestUrls,
  fetchAssetManifest,
  validateSkeleton,
  type AircraftFlightOptions,
  type ParachuteVisualState,
  type AssetLoadProgress,
  type AudioAssetManifest,
  type CharacterAppearanceConfig,
  type CharacterLodDecision,
  type CharacterPoseInput,
  type EquipmentItemConfig,
  type EquipmentSlot,
  type GameAssetManifest,
  type ICharacterRig,
  type LodThresholds,
  type LodTier,
  type SkeletonValidationResult,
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

interface BotVisual {
  readonly rig: DetailedHumanoidRig;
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

interface BallisticParticle {
  readonly mesh: Mesh;
  readonly vx: number;
  vy: number;
  readonly vz: number;
  readonly spin: number;
  remainingSeconds: number;
}

export class TacticalArenaRenderer {
  readonly scene: Scene;
  readonly playerBodyRoot: TransformNode;
  readonly viewModelRoot: TransformNode;
  private readonly playerRig: DetailedHumanoidRig;
  private readonly shadowGenerator: ShadowGenerator | null;
  private readonly sunLight: DirectionalLight;
  private readonly botVisuals = new Map<string, BotVisual>();
  private readonly lootVisuals = new Map<string, Mesh>();
  private readonly vehicleVisuals = new Map<string, { node: TransformNode; kind: VehicleKind }>();
  private readonly arenaBlockVisuals: { block: ArenaBlock; mesh: Mesh }[] = [];
  private readonly assetManager: AssetManager;
  private readonly characterMaterials: CharacterMaterials;
  private readonly characterFactory: CharacterFactory;
  private readonly lodManager: CharacterLodManager;
  private readonly fpsArmRig: FpsArmRig;
  private playerCharacter: ICharacterRig;
  private loadedManifest: GameAssetManifest | null = null;
  private readonly tracers: TracerEntry[] = [];
  private readonly areaEffects: EffectEntry[] = [];
  private readonly ballisticParticles: BallisticParticle[] = [];
  private readonly sparkMat: StandardMaterial;
  private readonly brassMat: StandardMaterial;
  private readonly muzzleFlashMesh: Mesh;
  private readonly muzzleLight: PointLight;
  private readonly weaponParts = new Map<WeaponCategory, TransformNode>();
  private readonly safeZoneWall: Mesh;
  private readonly aircraftController: TransportAircraftController;
  private readonly parachuteRoot: TransformNode;
  private readonly parachuteController: ParachuteController;
  private oceanBumpTexture: DynamicTexture | null = null;
  private terrainChunkRenderer: TerrainChunkRenderer | null = null;
  private glbPlayerAnim: CharacterAnimationController | null = null;
  private glbPlayerRoot: TransformNode | null = null;
  private glbWeaponSocket: TransformNode | null = null;
  private readonly realismPipeline: RealismPipelineHandle;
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
    this.characterMaterials = new CharacterMaterials(this.scene);
    this.lodManager = new CharacterLodManager();

    // ACES Filmic tone mapping for cinematic outdoor contrast
    this.scene.imageProcessingConfiguration.toneMappingEnabled = true;
    this.scene.imageProcessingConfiguration.toneMappingType =
      ImageProcessingConfiguration.TONEMAPPING_ACES;
    this.scene.imageProcessingConfiguration.exposure = 1.06;
    this.scene.imageProcessingConfiguration.contrast = 1.16;

    this.scene.clearColor = new Color4(0.56, 0.68, 0.78, 1);
    this.scene.fogMode = Scene.FOGMODE_EXP2;
    this.scene.fogColor = new Color3(0.68, 0.74, 0.78);
    this.scene.fogDensity = terrain ? 0.00095 : 0.0065;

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
      this.shadowGenerator.filteringQuality = ShadowGenerator.QUALITY_HIGH;
      this.shadowGenerator.bias = 0.0005;
      this.shadowGenerator.normalBias = 0.02;
    }

    if (terrain) {
      this.buildIslandTerrain(terrain);
      this.buildIslandRoads(terrain);
      this.buildIslandFoliageAndRocks(terrain, arena);
    } else {
      this.buildGround(arena);
    }
    this.buildArenaBlocks(arena);
    this.characterFactory = new CharacterFactory(this.scene, this.shadowGenerator);
    this.playerRig = createDetailedOperatorRig(
      this.scene,
      "local-player",
      new Color3(0.32, 0.36, 0.28),
      false,
      this.shadowGenerator,
    );
    this.playerCharacter = this.characterFactory.createCharacter("local-player-lod", {
      isEnemy: false,
      castShadows: false,
    });
    this.playerCharacter.setVisible(false);
    this.playerBodyRoot = this.playerRig.root;
    this.viewModelRoot = new TransformNode("viewmodel-root", this.scene);
    this.fpsArmRig = new FpsArmRig(this.scene, this.viewModelRoot, this.characterMaterials);

    const { flashMesh, light } = this.buildWeaponViewModels();
    this.muzzleFlashMesh = flashMesh;
    this.muzzleLight = light;

    this.sparkMat = new StandardMaterial("impact-spark-mat", this.scene);
    this.sparkMat.emissiveColor = new Color3(1.0, 0.72, 0.25);
    this.sparkMat.diffuseColor = new Color3(1.0, 0.85, 0.45);
    this.sparkMat.disableLighting = true;

    this.brassMat = new StandardMaterial("shell-brass-mat", this.scene);
    this.brassMat.diffuseColor = new Color3(0.86, 0.68, 0.22);
    this.brassMat.emissiveColor = new Color3(0.32, 0.22, 0.05);

    this.setActiveWeaponVisual("assault_rifle");

    this.safeZoneWall = this.buildSafeZoneWall();
    this.aircraftController = new TransportAircraftController(this.scene);
    this.parachuteRoot = this.buildParachuteCanopy();
    this.parachuteController = new ParachuteController(this.parachuteRoot);
    this.realismPipeline = createRealismPostProcessing(this.scene, quality);
  }

  applyQualityPreset(quality: GraphicsQualityPreset): void {
    this.currentQuality = quality;
    const preset = QUALITY_PRESETS[quality];
    this.scene.getEngine().setHardwareScalingLevel(preset.hardwareScaling);
    this.sunLight.shadowEnabled = preset.shadowsEnabled;
    this.realismPipeline.applyQuality(quality);
  }

  getQualityPreset(): GraphicsQualityPreset {
    return this.currentQuality;
  }

  private buildIslandTerrain(terrain: IslandTerrain): void {
    const size = terrain.config.halfExtent * 2;
    this.terrainChunkRenderer = new TerrainChunkRenderer(this.scene, terrain);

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

  private buildParachuteCanopy(): TransformNode {
    const root = new TransformNode("parachute-root", this.scene);
    root.parent = this.playerBodyRoot;
    root.position.set(0, 1.45, 0);

    const makeCanopyMat = (
      name: string,
      r: number,
      g: number,
      b: number,
    ): PBRMetallicRoughnessMaterial => {
      const m = new PBRMetallicRoughnessMaterial(name, this.scene);
      m.baseColor = new Color3(r, g, b);
      m.roughness = 0.78;
      m.metallic = 0.04;
      m.backFaceCulling = false;
      return m;
    };

    // 7-cell steerable tactical ram-air parachute (Indian military tricolor + olive accents)
    const saffronMat = makeCanopyMat("chute-saffron", 0.96, 0.48, 0.08);
    const whiteMat = makeCanopyMat("chute-white", 0.92, 0.93, 0.91);
    const greenMat = makeCanopyMat("chute-green", 0.1, 0.44, 0.16);
    const intakeMat = makeCanopyMat("chute-intake", 0.08, 0.09, 0.1);
    const riserMat = makeCanopyMat("chute-riser", 0.18, 0.2, 0.16);

    const cellMats = [greenMat, saffronMat, whiteMat, whiteMat, whiteMat, saffronMat, greenMat];
    const numCells = 7;
    const cellWidth = 0.74;
    const chord = 2.05;
    const canopyY = 3.55;
    const lineColor = new Color3(0.22, 0.23, 0.21);

    for (let i = 0; i < numCells; i += 1) {
      const t = i - (numCells - 1) / 2; // -3..+3
      const cx = t * cellWidth;
      const archDrop = t * t * 0.075;
      const bankAngle = -t * 0.11;
      const cy = canopyY - archDrop;

      // Inflated airfoil ram-air cell
      const cell = MeshBuilder.CreateCylinder(
        `chute-cell-${i}`,
        { diameter: cellWidth * 1.02, height: chord, tessellation: 10 },
        this.scene,
      );
      cell.rotation.set(Math.PI / 2, 0, bankAngle);
      cell.scaling.set(1.0, 1.0, 0.52);
      cell.position.set(cx, cy, -0.05);
      cell.material = cellMats[i] ?? whiteMat;
      cell.parent = root;

      // Dark leading-edge air intake mouth
      const mouth = MeshBuilder.CreateBox(
        `chute-intake-${i}`,
        { width: cellWidth * 0.82, height: 0.24, depth: 0.06 },
        this.scene,
      );
      mouth.position.set(cx, cy - 0.03, chord * 0.49);
      mouth.rotation.z = bankAngle;
      mouth.material = intakeMat;
      mouth.parent = root;

      // Front & rear suspension lines fanning down to left/right risers
      const riserX = t < 0 ? -0.26 : 0.26;
      for (const lz of [0.65, -0.65]) {
        const cord = MeshBuilder.CreateLines(
          `chute-line-${i}-${lz > 0 ? "f" : "r"}`,
          {
            points: [new Vector3(cx, cy - 0.16, lz), new Vector3(riserX, 0.45, 0)],
          },
          this.scene,
        );
        cord.color = lineColor;
        cord.parent = root;
      }
    }

    // Left & right fabric wingtip stabilizers
    for (const side of [-1, 1]) {
      const tip = MeshBuilder.CreateBox(
        `chute-tip-${side > 0 ? "r" : "l"}`,
        { width: 0.05, height: 0.68, depth: chord * 0.92 },
        this.scene,
      );
      tip.position.set(side * (numCells * cellWidth * 0.5 + 0.04), canopyY - 0.92, -0.05);
      tip.rotation.z = -side * 0.14;
      tip.material = greenMat;
      tip.parent = root;

      // Nylon riser straps + steering brake toggles
      const riser = MeshBuilder.CreateBox(
        `chute-riser-${side > 0 ? "r" : "l"}`,
        { width: 0.06, height: 0.55, depth: 0.04 },
        this.scene,
      );
      riser.position.set(side * 0.24, 0.2, 0);
      riser.rotation.z = -side * 0.15;
      riser.material = riserMat;
      riser.parent = root;

      const toggle = MeshBuilder.CreateBox(
        `chute-toggle-${side > 0 ? "r" : "l"}`,
        { width: 0.12, height: 0.05, depth: 0.05 },
        this.scene,
      );
      toggle.position.set(side * 0.3, 0.34, 0.08);
      toggle.material = saffronMat;
      toggle.parent = root;
    }

    root.setEnabled(false);
    return root;
  }

  syncSafeZone(centerX: number, centerZ: number, radius: number, visible = true): void {
    this.safeZoneWall.setEnabled(visible && radius > 0.5);
    this.safeZoneWall.position.set(centerX, 40, centerZ);
    this.safeZoneWall.scaling.set(radius, 1, radius);
  }

  syncAircraft(
    position: Vec3Like,
    yaw: number,
    visible: boolean,
    dtSeconds = 0.016,
    options?: AircraftFlightOptions,
  ): void {
    this.aircraftController.sync(position, yaw, visible, dtSeconds, options);
  }

  syncParachute(visible: boolean, visualState?: ParachuteVisualState): void {
    if (visualState) {
      this.parachuteController.update(visualState);
      return;
    }
    this.parachuteRoot.setEnabled(visible);
    if (visible) {
      const t = performance.now() * 0.0022;
      this.parachuteRoot.rotation.z = Math.sin(t) * 0.045;
      this.parachuteRoot.rotation.x = Math.cos(t * 0.8) * 0.025;
    }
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

  private buildWeaponViewModels(): { flashMesh: Mesh; light: PointLight } {
    const gunMetal = new PBRMetallicRoughnessMaterial("gun-metal", this.scene);
    gunMetal.baseColor = new Color3(0.15, 0.17, 0.19);
    gunMetal.metallic = 0.82;
    gunMetal.roughness = 0.34;

    const gunAccent = new PBRMetallicRoughnessMaterial("gun-accent", this.scene);
    gunAccent.baseColor = new Color3(0.24, 0.26, 0.22);
    gunAccent.metallic = 0.2;
    gunAccent.roughness = 0.72;

    for (const cat of ["assault_rifle", "pistol", "sniper_rifle"] as const) {
      this.weaponParts.set(
        cat,
        buildDetailedWeaponMesh(this.scene, "vm", cat, this.viewModelRoot, gunMetal, gunAccent),
      );
    }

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
    flashMesh.position.set(0, 0.02, 0.68);
    flashMesh.setEnabled(false);

    const light = new PointLight("muzzle-light", new Vector3(0, 0.02, 0.7), this.scene);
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

    // 1b. Military Transport Aircraft GLB
    const aircraftUrl = manifest.aircraft?.transport;
    if (aircraftUrl) {
      const acInst = this.assetManager.instantiate(
        aircraftUrl,
        "glb-military-transport",
        this.aircraftController.root,
      );
      if (acInst) {
        this.aircraftController.attachGlb(acInst, this.shadowGenerator);
      }
    }

    // 1c. Realistic 9-Cell Ram-Air Parachute GLB
    const parachuteUrl = manifest.equipment?.parachute;
    if (parachuteUrl) {
      const chuteInst = this.assetManager.instantiate(
        parachuteUrl,
        "glb-parachute",
        this.parachuteRoot,
      );
      if (chuteInst) {
        this.parachuteController.bindGlbHierarchy(chuteInst);
        for (const child of this.parachuteRoot.getChildMeshes(true)) {
          if (!child.name.startsWith("glb-parachute")) {
            child.setEnabled(false);
          }
        }
        for (const m of chuteInst.getChildMeshes()) {
          m.receiveShadows = true;
          this.shadowGenerator?.addShadowCaster(m);
        }
      }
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
        if (cat === "assault_rifle") {
          this.playerRig.muzzleFlash.position.set(0, 0.096, 0.67);
        } else if (cat === "pistol") {
          this.playerRig.muzzleFlash.position.set(0, 0.083, 0.21);
        } else {
          this.playerRig.muzzleFlash.position.set(0, 0.1, 0.91);
        }
      }
    }

    // 3. Vehicles (hot-swap any already-spawned vehicles)
    for (const [id, entry] of this.vehicleVisuals.entries()) {
      const url = manifest.vehicles[entry.kind];
      if (!url) continue;
      for (const child of entry.node.getChildMeshes()) {
        child.setEnabled(false);
      }
      const vehInst = this.assetManager.instantiate(url, `veh-glb-${id}`, entry.node);
      if (vehInst) {
        for (const m of vehInst.getChildMeshes()) {
          m.receiveShadows = true;
          this.shadowGenerator?.addShadowCaster(m);
        }
      }
    }

    // 4. Buildings / Props (unit 1x1x1m GLBs scaled precisely to match AABB colliders)
    for (const { block, mesh } of this.arenaBlockVisuals) {
      const url = manifest.buildings[block.material];
      if (!url) continue;
      const anchor = new TransformNode(`bldg-anchor-${block.id}`, this.scene);
      anchor.position.set(block.center.x, block.center.y - block.size.y * 0.5, block.center.z);
      anchor.scaling.set(block.size.x, block.size.y, block.size.z);
      const inst = this.assetManager.instantiate(url, `bldg-glb-${block.id}`, anchor);
      if (inst) {
        for (const m of inst.getChildMeshes()) {
          m.receiveShadows = true;
          this.shadowGenerator?.addShadowCaster(m);
        }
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
    const container = url.endsWith(".json")
      ? await tryLoadCharacterContainer(this.scene, url)
      : ((await this.assetManager.loadContainer(url)) ??
        (await tryLoadCharacterContainer(this.scene, url)));
    if (!container) return false;

    const instantiated = container.instantiateModelsToScene(undefined, false, {
      doNotInstantiate: false,
    });
    const rootNode = new TransformNode("glb-player-root", this.scene);
    rootNode.parent = this.playerRig.root;
    for (const node of instantiated.rootNodes) {
      node.parent = rootNode;
    }

    const socketNeedles = ["socket_weapon_primary", "socket_weapon_right", "socket_right_hand"];
    const socketNode =
      rootNode
        .getChildTransformNodes(false)
        .find((n) => socketNeedles.some((s) => n.name.toLowerCase().includes(s))) ?? null;
    this.glbWeaponSocket = socketNode;

    // Keep weaponHolder parented to clean left-handed playerRig.root (avoiding double glTF -Z
    // handedness inversion when attaching a glTF weapon under a glTF character node) and copy
    // the animated right-hand socket world position into root space each frame.
    if (socketNode) {
      this.playerRig.weaponHolder.parent = this.playerRig.root;
      this.playerRig.weaponHolder.rotationQuaternion = null;
      this.playerRig.weaponHolder.scaling.set(1, 1, 1);
      this.playerRig.weaponHolder.position.set(0.118, 1.325, 0.375);
      this.playerRig.weaponHolder.rotation.set(0, 0, 0);
    } else {
      const skeleton = instantiated.skeletons[0];
      if (skeleton) {
        const handBone = findRightHandBone(skeleton);
        const firstMesh = instantiated.rootNodes[0] as Mesh | undefined;
        if (handBone && firstMesh) {
          this.playerRig.weaponHolder.attachToBone(handBone, firstMesh);
          this.playerRig.weaponHolder.position.set(0, 0, 0);
        }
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
    airbornePosture?: {
      readonly mode: "freefall" | "parachuting";
      readonly bankRad: number;
      readonly diving: boolean;
    },
  ): void {
    this.playerRig.root.position.set(position.x, position.y, position.z);
    this.playerRig.root.rotation.y = yaw;
    this.terrainChunkRenderer?.update(position.x, position.z);

    if (this.glbPlayerAnim && this.glbPlayerRoot && animState) {
      this.glbPlayerAnim.setState(animState);
      if (airbornePosture?.mode === "freefall") {
        // Belly-to-earth or head-down skydiving posture with aerodynamic banking
        this.glbPlayerRoot.rotation.set(
          airbornePosture.diving ? 1.48 : 1.18,
          0,
          airbornePosture.bankRad,
        );
      } else if (airbornePosture?.mode === "parachuting") {
        this.glbPlayerRoot.rotation.set(0.12, 0, airbornePosture.bankRad * 0.45);
      } else {
        this.glbPlayerRoot.rotation.set(0, 0, 0);
      }
      if (this.glbWeaponSocket) {
        const rootWorld = this.playerRig.root.computeWorldMatrix(true);
        const invRoot = rootWorld.clone().invert();
        this.glbWeaponSocket.computeWorldMatrix(true);
        const gripWorld = this.glbWeaponSocket.getAbsolutePosition();
        const gripLocal = Vector3.TransformCoordinates(gripWorld, invRoot);
        this.playerRig.weaponHolder.position.copyFrom(gripLocal);
        this.playerRig.weaponHolder.rotationQuaternion = null;
        if (animState === "sprint") {
          // Tactical two-handed low-ready carry angled across the chest
          this.playerRig.weaponHolder.rotation.set(0.28, -0.62, 0);
        } else if (prone) {
          this.playerRig.weaponHolder.rotation.set(Math.max(-0.35, Math.min(0.25, -pitch)), 0, 0);
        } else if (animState === "dead") {
          this.playerRig.weaponHolder.rotation.set(0, 0, Math.PI * 0.5);
        } else {
          // Aim dead straight forward toward crosshair with smooth vertical pitch tracking
          this.playerRig.weaponHolder.rotation.set(-pitch, 0, 0);
        }
      }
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
    const camPos = this.scene.activeCamera?.position;
    const lodMap = new Map<string, LodTier>();
    const culledSet = new Set<string>();
    if (camPos) {
      const decisions = this.lodManager.evaluateBatch(
        { x: camPos.x, y: camPos.y, z: camPos.z },
        bots,
      );
      for (const d of decisions) {
        lodMap.set(d.id, d.lodTier);
        if (d.culled) culledSet.add(d.id);
      }
    }

    for (const bot of bots) {
      let visual = this.botVisuals.get(bot.id);
      if (!visual) {
        const baseBody = new Color3(0.88, 0.88, 0.86);
        const baseHead = new Color3(0.55, 0.22, 0.2);
        const rig = createDetailedOperatorRig(
          this.scene,
          `bot-${bot.id}`,
          baseHead,
          true,
          this.shadowGenerator,
        );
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

      const visible = bot.alive && !culledSet.has(bot.id);
      visual.rig.root.setEnabled(visible);
      if (!visible) {
        continue;
      }

      const tier = lodMap.get(bot.id) ?? 0;
      visual.rig.weaponHolder.setEnabled(tier <= 2);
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

    // Impact sparks burst at bullet endpoint + brass casing ejection near shooter
    this.spawnImpactBurst(end);
    if (!isEnemy) {
      const dirX = end.x - start.x;
      const dirZ = end.z - start.z;
      this.spawnShellCasing(start, Math.atan2(dirX, dirZ));
    }
  }

  spawnImpactBurst(position: Vec3Like): void {
    if (this.ballisticParticles.length > 64) return;
    const count = 4;
    for (let i = 0; i < count; i += 1) {
      const angle = (Math.PI * 2 * i) / count + Math.random() * 0.8;
      const speed = 1.6 + Math.random() * 2.8;
      const spark = MeshBuilder.CreateBox(
        `spark-${Date.now()}-${i}-${Math.random()}`,
        { size: 0.055 },
        this.scene,
      );
      spark.position.set(position.x, position.y, position.z);
      spark.material = this.sparkMat;
      this.ballisticParticles.push({
        mesh: spark,
        vx: Math.cos(angle) * speed,
        vy: 1.4 + Math.random() * 2.6,
        vz: Math.sin(angle) * speed,
        spin: 8 + Math.random() * 10,
        remainingSeconds: 0.24 + Math.random() * 0.12,
      });
    }
  }

  spawnShellCasing(origin: Vec3Like, yaw: number): void {
    if (this.ballisticParticles.length > 64) return;
    const rightX = Math.cos(yaw);
    const rightZ = -Math.sin(yaw);
    const shell = MeshBuilder.CreateCylinder(
      `shell-${Date.now()}-${Math.random()}`,
      { diameter: 0.018, height: 0.052, tessellation: 6 },
      this.scene,
    );
    shell.position.set(origin.x + rightX * 0.26, origin.y - 0.06, origin.z + rightZ * 0.26);
    shell.material = this.brassMat;
    this.ballisticParticles.push({
      mesh: shell,
      vx: rightX * (1.8 + Math.random() * 0.8),
      vy: 1.6 + Math.random() * 0.6,
      vz: rightZ * (1.8 + Math.random() * 0.8),
      spin: 18,
      remainingSeconds: 0.65,
    });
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

    for (let i = this.ballisticParticles.length - 1; i >= 0; i -= 1) {
      const p = this.ballisticParticles[i];
      if (!p) continue;
      p.remainingSeconds -= dtSeconds;
      if (p.remainingSeconds <= 0) {
        p.mesh.dispose();
        this.ballisticParticles.splice(i, 1);
      } else {
        p.vy -= 12.5 * dtSeconds;
        p.mesh.position.x += p.vx * dtSeconds;
        p.mesh.position.y += p.vy * dtSeconds;
        p.mesh.position.z += p.vz * dtSeconds;
        p.mesh.rotation.x += p.spin * dtSeconds;
        p.mesh.rotation.z += p.spin * 0.7 * dtSeconds;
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
    this.realismPipeline.dispose();
    this.aircraftController.dispose();
    this.terrainChunkRenderer?.dispose();
    this.terrainChunkRenderer = null;
    this.glbPlayerAnim?.dispose();
    this.glbPlayerAnim = null;
    this.playerCharacter.dispose();
    this.fpsArmRig.dispose();
    this.characterMaterials.dispose();
    this.assetManager.dispose();
    for (const t of this.tracers) {
      t.mesh.dispose();
    }
    this.tracers.length = 0;
    for (const fx of this.areaEffects) {
      fx.mesh.dispose();
    }
    this.areaEffects.length = 0;
    for (const p of this.ballisticParticles) {
      p.mesh.dispose();
    }
    this.ballisticParticles.length = 0;
    this.scene.dispose();
  }
}
