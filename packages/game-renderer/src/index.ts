import {
  type AbstractEngine,
  Color3,
  Color4,
  DirectionalLight,
  DynamicTexture,
  Engine,
  HemisphericLight,
  type LinesMesh,
  type Mesh,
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
import type { ArenaDefinition, TargetBotState } from "@frontline/game-entities";
import type { Vec3Like, WeaponCategory } from "@frontline/shared-types";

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
  readonly root: TransformNode;
  readonly bodyMat: PBRMetallicRoughnessMaterial;
  readonly headMat: PBRMetallicRoughnessMaterial;
  readonly baseBodyColor: Color3;
  readonly baseHeadColor: Color3;
}

interface TracerEntry {
  readonly mesh: LinesMesh;
  remainingSeconds: number;
}

export class TacticalArenaRenderer {
  readonly scene: Scene;
  readonly playerBodyRoot: TransformNode;
  readonly viewModelRoot: TransformNode;
  private readonly shadowGenerator: ShadowGenerator | null;
  private readonly sunLight: DirectionalLight;
  private readonly botVisuals = new Map<string, BotVisual>();
  private readonly tracers: TracerEntry[] = [];
  private readonly muzzleFlashMesh: Mesh;
  private readonly muzzleLight: PointLight;
  private readonly weaponParts = new Map<WeaponCategory, TransformNode>();
  private currentQuality: GraphicsQualityPreset;

  constructor(
    engine: AbstractEngine,
    arena: ArenaDefinition,
    quality: GraphicsQualityPreset = "high",
  ) {
    this.currentQuality = quality;
    this.scene = new Scene(engine);
    this.scene.clearColor = new Color4(0.08, 0.11, 0.16, 1);
    this.scene.fogMode = Scene.FOGMODE_EXP2;
    this.scene.fogColor = new Color3(0.09, 0.12, 0.17);
    this.scene.fogDensity = 0.0085;

    // Lighting
    const hemi = new HemisphericLight("hemi-light", new Vector3(0, 1, 0), this.scene);
    hemi.intensity = 0.72;
    hemi.diffuse = new Color3(0.82, 0.88, 0.98);
    hemi.groundColor = new Color3(0.18, 0.2, 0.24);

    this.sunLight = new DirectionalLight(
      "sun-light",
      new Vector3(-0.45, -0.85, 0.35).normalize(),
      this.scene,
    );
    this.sunLight.position = new Vector3(25, 40, -20);
    this.sunLight.intensity = 1.65;
    this.sunLight.diffuse = new Color3(1.0, 0.94, 0.84);

    const preset = QUALITY_PRESETS[quality];
    this.shadowGenerator = preset.shadowsEnabled
      ? new ShadowGenerator(preset.shadowMapSize, this.sunLight)
      : null;
    if (this.shadowGenerator) {
      this.shadowGenerator.usePercentageCloserFiltering = true;
    }

    this.buildGround(arena);
    this.buildArenaBlocks(arena);
    this.playerBodyRoot = this.buildHumanoidRig("local-player", new Color3(0.22, 0.56, 0.88));
    this.viewModelRoot = new TransformNode("viewmodel-root", this.scene);

    const { flashMesh, light } = this.buildWeaponViewModels();
    this.muzzleFlashMesh = flashMesh;
    this.muzzleLight = light;
    this.setActiveWeaponVisual("assault_rifle");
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
    const palette: Record<
      ArenaDefinition["blocks"][number]["material"],
      { color: Color3; roughness: number; metallic: number }
    > = {
      concrete: { color: new Color3(0.45, 0.47, 0.5), roughness: 0.9, metallic: 0.05 },
      crate: { color: new Color3(0.54, 0.42, 0.28), roughness: 0.85, metallic: 0.08 },
      steel: { color: new Color3(0.24, 0.31, 0.38), roughness: 0.48, metallic: 0.65 },
      sandbag: { color: new Color3(0.58, 0.52, 0.4), roughness: 0.95, metallic: 0.02 },
      wall: { color: new Color3(0.28, 0.31, 0.35), roughness: 0.88, metallic: 0.1 },
    };

    const materials = new Map<string, PBRMetallicRoughnessMaterial>();
    for (const [key, cfg] of Object.entries(palette)) {
      const m = new PBRMetallicRoughnessMaterial(`mat-${key}`, this.scene);
      m.baseColor = cfg.color;
      m.roughness = cfg.roughness;
      m.metallic = cfg.metallic;
      materials.set(key, m);
    }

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
    }
  }

  private buildHumanoidRig(name: string, accentColor: Color3): TransformNode {
    const root = new TransformNode(name, this.scene);

    const bodyMat = new PBRMetallicRoughnessMaterial(`${name}-body-mat`, this.scene);
    bodyMat.baseColor = new Color3(0.22, 0.25, 0.29);
    bodyMat.roughness = 0.78;
    bodyMat.metallic = 0.15;

    const accentMat = new PBRMetallicRoughnessMaterial(`${name}-accent-mat`, this.scene);
    accentMat.baseColor = accentColor;
    accentMat.roughness = 0.5;
    accentMat.metallic = 0.25;

    const torso = MeshBuilder.CreateBox(
      `${name}-torso`,
      { width: 0.54, height: 0.72, depth: 0.32 },
      this.scene,
    );
    torso.position.y = 1.02;
    torso.parent = root;
    torso.material = bodyMat;

    const vest = MeshBuilder.CreateBox(
      `${name}-vest`,
      { width: 0.58, height: 0.42, depth: 0.36 },
      this.scene,
    );
    vest.position.y = 1.08;
    vest.parent = root;
    vest.material = accentMat;

    const head = MeshBuilder.CreateSphere(
      `${name}-head`,
      { diameter: 0.36, segments: 12 },
      this.scene,
    );
    head.position.y = 1.58;
    head.parent = root;
    head.material = accentMat;

    const legL = MeshBuilder.CreateBox(
      `${name}-legL`,
      { width: 0.19, height: 0.68, depth: 0.2 },
      this.scene,
    );
    legL.position.set(-0.14, 0.34, 0);
    legL.parent = root;
    legL.material = bodyMat;

    const legR = MeshBuilder.CreateBox(
      `${name}-legR`,
      { width: 0.19, height: 0.68, depth: 0.2 },
      this.scene,
    );
    legR.position.set(0.14, 0.34, 0);
    legR.parent = root;
    legR.material = bodyMat;

    for (const part of [torso, vest, head, legL, legR]) {
      part.receiveShadows = true;
      this.shadowGenerator?.addShadowCaster(part);
    }

    return root;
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
  }

  setPlayerBodyVisible(visible: boolean): void {
    this.playerBodyRoot.setEnabled(visible);
    this.viewModelRoot.setEnabled(!visible);
  }

  syncPlayerBody(position: Vec3Like, yaw: number, crouching: boolean): void {
    this.playerBodyRoot.position.set(position.x, position.y, position.z);
    this.playerBodyRoot.rotation.y = yaw;
    this.playerBodyRoot.scaling.y = crouching ? 0.68 : 1.0;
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
    this.viewModelRoot.position.set(cameraPosition.x, cameraPosition.y, cameraPosition.z);
    this.viewModelRoot.rotation.set(-pitch - recoilPitchRad + (reloading ? 0.45 : 0), yaw, 0);
    // Offset weapon relative to camera forward/right/down
    const rightOffset = aiming ? 0.0 : 0.22;
    const downOffset = aiming ? -0.14 : -0.22;
    const forwardOffset = aiming ? 0.42 : 0.52;
    const localOffset = new Vector3(rightOffset, downOffset, forwardOffset);
    const rotMat = this.viewModelRoot.computeWorldMatrix(true).getRotationMatrix();
    const worldOffset = Vector3.TransformCoordinates(localOffset, rotMat);
    this.viewModelRoot.position.addInPlace(worldOffset);

    this.muzzleFlashMesh.setEnabled(muzzleFlashActive);
    this.muzzleLight.intensity = muzzleFlashActive ? 5.0 : 0;
  }

  syncBots(bots: readonly TargetBotState[]): void {
    for (const bot of bots) {
      let visual = this.botVisuals.get(bot.id);
      if (!visual) {
        const baseBody = new Color3(0.24, 0.22, 0.24);
        const baseHead = new Color3(0.86, 0.24, 0.22);
        const root = this.buildHumanoidRig(`bot-${bot.id}`, baseHead);
        const bodyMat = this.scene.getMaterialByName(
          `bot-${bot.id}-body-mat`,
        ) as PBRMetallicRoughnessMaterial;
        const headMat = this.scene.getMaterialByName(
          `bot-${bot.id}-accent-mat`,
        ) as PBRMetallicRoughnessMaterial;
        visual = {
          root,
          bodyMat,
          headMat,
          baseBodyColor: baseBody,
          baseHeadColor: baseHead,
        };
        this.botVisuals.set(bot.id, visual);
      }

      visual.root.setEnabled(bot.alive);
      if (!bot.alive) {
        continue;
      }

      visual.root.position.set(bot.position.x, bot.position.y, bot.position.z);
      visual.root.rotation.y = bot.yaw;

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
    for (let i = this.tracers.length - 1; i >= 0; i -= 1) {
      const entry = this.tracers[i];
      if (!entry) continue;
      entry.remainingSeconds -= dtSeconds;
      if (entry.remainingSeconds <= 0) {
        entry.mesh.dispose();
        this.tracers.splice(i, 1);
      }
    }
  }

  render(): void {
    this.scene.render();
  }

  dispose(): void {
    for (const t of this.tracers) {
      t.mesh.dispose();
    }
    this.tracers.length = 0;
    this.scene.dispose();
  }
}
