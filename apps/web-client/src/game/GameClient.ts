import { resolveAnimationState } from "@frontline/game-animation";
import { TacticalAudioEngine } from "@frontline/game-audio";
import { CameraManager, type CameraMode } from "@frontline/game-camera";
import { applyDamageWithArmor, resolveHitscanShot } from "@frontline/game-combat";
import { DEFAULT_SIMULATION_CONFIG, DEFAULT_WEAPONS } from "@frontline/game-config";
import { FixedTimestepLoop, SeededRng, vec3Distance, vec3Normalize } from "@frontline/game-core";
import {
  type ArenaDefinition,
  type TargetBotState,
  createSolsticeIslandArena,
} from "@frontline/game-entities";
import {
  type GearTier,
  type PlayerInventoryState,
  createInitialInventory,
  getVestMaxArmor,
  tryAddMedkit,
  tryUseMedkit,
} from "@frontline/game-inventory";
import {
  type WorldLootItem,
  findNearestLoot,
  spawnWorldLoot,
  tryCollectLoot,
} from "@frontline/game-loot";
import { raycastWorld } from "@frontline/game-physics";
import {
  type DeploymentState,
  type PlayerInputCommand,
  type PlayerState,
  createPlayerState,
  getLookDirection,
  getPlayerEyePosition,
  stepPlayerMovement,
} from "@frontline/game-player";
import {
  type GraphicsQualityPreset,
  PerformanceMonitor,
  TacticalArenaRenderer,
  createBabylonEngine,
} from "@frontline/game-renderer";
import { SafeZoneController, type SafeZoneSnapshot } from "@frontline/game-safe-zone";
import { IslandTerrain } from "@frontline/game-terrain";
import {
  type LoadoutState,
  createLoadoutState,
  getActiveWeaponSlot,
  startReload,
  stepWeaponTimers,
  switchWeapon,
  tryFireWeapon,
} from "@frontline/game-weapons";
import { type WeaponCategory, asPlayerId } from "@frontline/shared-types";

export interface KillFeedItem {
  readonly id: number;
  readonly killer: string;
  readonly victim: string;
  readonly weapon: string;
  readonly headshot: boolean;
}

export interface WeaponHudSlot {
  readonly index: number;
  readonly name: string;
  readonly category: WeaponCategory;
  readonly ammoInMag: number;
  readonly reserveAmmo: number;
  readonly active: boolean;
}

export interface HudSnapshot {
  readonly phase: "menu" | "playing" | "paused" | "victory" | "eliminated";
  readonly mapName: string;
  readonly mapHalfExtent: number;
  readonly health: number;
  readonly maxHealth: number;
  readonly armor: number;
  readonly maxArmor: number;
  readonly helmetTier: GearTier;
  readonly vestTier: GearTier;
  readonly medkits: number;
  readonly alive: boolean;
  readonly deploymentState: DeploymentState;
  readonly altitudeMeters: number;
  readonly crouching: boolean;
  readonly prone: boolean;
  readonly sprinting: boolean;
  readonly aiming: boolean;
  readonly cameraMode: CameraMode;
  readonly quality: GraphicsQualityPreset;
  readonly sensitivity: number;
  readonly muted: boolean;
  readonly activeWeaponName: string;
  readonly activeWeaponCategory: WeaponCategory;
  readonly ammoInMag: number;
  readonly magazineSize: number;
  readonly reserveAmmo: number;
  readonly reloading: boolean;
  readonly reloadProgress: number;
  readonly weaponSlots: readonly WeaponHudSlot[];
  readonly kills: number;
  readonly shotsFired: number;
  readonly shotsHit: number;
  readonly aliveCount: number;
  readonly totalContestants: number;
  readonly placement: number;
  readonly outsideSafeZone: boolean;
  readonly safeZone: SafeZoneSnapshot;
  readonly nearbyLootLabel: string | null;
  readonly playerX: number;
  readonly playerZ: number;
  readonly playerYaw: number;
  readonly hitMarker: "none" | "hit" | "kill";
  readonly damageFlash: number;
  readonly fps: number;
  readonly killFeed: readonly KillFeedItem[];
}

const RIVAL_NAMES = [
  "Specter-01",
  "Vanguard-02",
  "Nomad-03",
  "Cipher-04",
  "Reaper-05",
  "Striker-06",
  "Kestrel-07",
  "Raptor-08",
  "Warden-09",
  "Falcon-10",
  "Sentinel-11",
] as const;

export class GameClient {
  private readonly canvas: HTMLCanvasElement;
  private readonly terrain: IslandTerrain;
  private readonly arena: ArenaDefinition;
  private readonly renderer: TacticalArenaRenderer;
  private readonly engineDispose: () => void;
  private readonly cameraManager: CameraManager;
  private readonly audio = new TacticalAudioEngine();
  private readonly perf = new PerformanceMonitor();
  private readonly rng = new SeededRng(20261210);
  private readonly simLoop = new FixedTimestepLoop({
    tickRateHz: DEFAULT_SIMULATION_CONFIG.tickRateHz,
    maxFrameDeltaSeconds: DEFAULT_SIMULATION_CONFIG.maxFrameDeltaSeconds,
  });

  private player: PlayerState;
  private inventory: PlayerInventoryState;
  private loadout: LoadoutState;
  private bots: TargetBotState[] = [];
  private lootItems: WorldLootItem[] = [];
  private safeZone: SafeZoneController;

  private phase: HudSnapshot["phase"] = "menu";
  private seq = 0;
  private yaw = 0;
  private pitch = -0.25;
  private crouchToggle = false;
  private proneToggle = false;
  private elapsedSeconds = 0;
  private aircraftProgress = 0;
  private zoneDamageAccum = 0;

  private readonly keys = new Set<string>();
  private firePressed = false;
  private aimPressed = false;

  private kills = 0;
  private shotsFired = 0;
  private shotsHit = 0;
  private placement = 12;
  private hitMarkerTimer = 0;
  private hitMarkerKind: "none" | "hit" | "kill" = "none";
  private damageFlash = 0;
  private nextKillFeedId = 1;
  private killFeed: KillFeedItem[] = [];

  private rafId: number | null = null;
  private lastFrameMs = 0;
  private uiAccumSeconds = 0;
  private snapshot: HudSnapshot;
  private readonly listeners = new Set<() => void>();

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.terrain = new IslandTerrain();
    this.arena = createSolsticeIslandArena(this.terrain);
    const { engine } = createBabylonEngine(canvas, "high");
    this.engineDispose = () => {
      engine.dispose();
    };
    this.renderer = new TacticalArenaRenderer(engine, this.arena, "high", this.terrain);

    this.player = createPlayerState(asPlayerId("local-player"), "alpha", { x: -95, y: 66, z: -95 });
    this.player.deploymentState = "aircraft";
    this.inventory = createInitialInventory();
    this.loadout = createLoadoutState(DEFAULT_WEAPONS);
    this.bots = this.spawnInitialBots();
    this.lootItems = spawnWorldLoot(
      this.rng,
      (x, z) => this.terrain.getWalkableGroundY(x, z),
      (x, z) => this.terrain.isWater(x, z),
      32,
      105,
    );
    this.safeZone = new SafeZoneController(135, this.rng);

    this.cameraManager = new CameraManager({
      scene: this.renderer.scene,
      getPlayer: () => this.player,
      getMovementConfig: () => DEFAULT_SIMULATION_CONFIG.movement,
      getWorldColliders: () => this.arena.colliders,
      getRecoilPitchRad: () => this.loadout.recoilPitchRad,
      getAdsFovRad: () => {
        const cat = getActiveWeaponSlot(this.loadout).config.category;
        return cat === "sniper_rifle" ? (26 * Math.PI) / 180 : (52 * Math.PI) / 180;
      },
    });
    // Start in TPS for Battle Royale drop & over-the-shoulder perspective (switchable to FPS with V)
    this.cameraManager.setMode("tps");
    this.renderer.setPlayerBodyVisible(true);
    void this.renderer.tryLoadExternalCharacterModel("/assets/characters/manifest.json");
    this.renderer.syncBots(this.bots);
    this.renderer.syncLoot(this.lootItems, 0);

    this.snapshot = this.buildSnapshot();
    this.bindEvents();
    this.startLoop();
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): HudSnapshot => this.snapshot;

  deploy(): void {
    this.audio.unlock();
    if (this.phase === "victory" || this.phase === "eliminated") {
      this.resetMatch();
    }
    this.phase = "playing";
    this.requestPointerLockSafe();
    this.emitSnapshot();
  }

  deployOnGround(): void {
    this.audio.unlock();
    if (this.phase === "victory" || this.phase === "eliminated") {
      this.resetMatch();
    }
    this.player.position = { ...this.arena.playerSpawn };
    this.player.deploymentState = "ground";
    this.player.grounded = true;
    this.yaw = 0;
    this.pitch = 0;
    this.aircraftProgress = 1;
    this.phase = "playing";
    this.requestPointerLockSafe();
    this.emitSnapshot();
  }

  pause(): void {
    if (this.phase !== "playing") return;
    this.phase = "paused";
    this.firePressed = false;
    this.aimPressed = false;
    this.keys.clear();
    if (document.pointerLockElement === this.canvas) {
      document.exitPointerLock();
    }
    this.emitSnapshot();
  }

  toggleCameraMode(): void {
    const mode = this.cameraManager.toggleMode();
    this.renderer.setPlayerBodyVisible(mode === "tps");
    this.emitSnapshot();
  }

  setQuality(quality: GraphicsQualityPreset): void {
    this.renderer.applyQualityPreset(quality);
    this.emitSnapshot();
  }

  setSensitivity(value: number): void {
    this.cameraManager.setSensitivity(value);
    this.emitSnapshot();
  }

  setMuted(muted: boolean): void {
    this.audio.setMuted(muted);
    this.emitSnapshot();
  }

  resetMatch(): void {
    this.player = createPlayerState(asPlayerId("local-player"), "alpha", { x: -95, y: 66, z: -95 });
    this.player.deploymentState = "aircraft";
    this.inventory = createInitialInventory();
    this.loadout = createLoadoutState(DEFAULT_WEAPONS);
    this.renderer.setActiveWeaponVisual(getActiveWeaponSlot(this.loadout).config.category);
    this.bots = this.spawnInitialBots();
    this.lootItems = spawnWorldLoot(
      this.rng,
      (x, z) => this.terrain.getWalkableGroundY(x, z),
      (x, z) => this.terrain.isWater(x, z),
      32,
      105,
    );
    this.safeZone = new SafeZoneController(135, this.rng);
    this.aircraftProgress = 0;
    this.zoneDamageAccum = 0;
    this.crouchToggle = false;
    this.proneToggle = false;
    this.yaw = Math.PI * 0.25;
    this.pitch = -0.25;
    this.kills = 0;
    this.shotsFired = 0;
    this.shotsHit = 0;
    this.placement = this.bots.length + 1;
    this.killFeed = [];
    this.damageFlash = 0;
    this.hitMarkerTimer = 0;
    this.hitMarkerKind = "none";
    this.emitSnapshot();
  }

  dispose(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.unbindEvents();
    this.audio.dispose();
    this.renderer.dispose();
    this.engineDispose();
    this.listeners.clear();
  }

  private spawnInitialBots(): TargetBotState[] {
    return this.arena.botSpawns.map((spawn, idx) => ({
      id: asPlayerId(`rival-${idx + 1}`),
      name: RIVAL_NAMES[idx] ?? `Rival-${idx + 1}`,
      teamId: "bravo",
      position: { ...spawn },
      homePosition: { ...spawn },
      patrolPhase: idx * 0.9,
      patrolSpeed: 0.7 + (idx % 3) * 0.22,
      patrolRadius: 4.5,
      yaw: 0,
      health: 100,
      maxHealth: 100,
      armor: 50,
      maxArmor: 50,
      alive: true,
      respawnTimer: 0,
      hitFlashTimer: 0,
      fireCooldown: 2.0 + idx * 0.35,
    }));
  }

  private requestPointerLockSafe(): void {
    try {
      const result: unknown = this.canvas.requestPointerLock();
      if (result && typeof (result as Promise<unknown>).catch === "function") {
        void (result as Promise<unknown>).catch(() => undefined);
      }
    } catch {
      // Headless or browser gesture restriction
    }
  }

  private readonly onResize = (): void => {
    this.renderer.scene.getEngine().resize();
  };

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    this.keys.add(e.code);

    if (e.code === "Escape") {
      if (this.phase === "playing") {
        this.pause();
      } else if (this.phase === "paused") {
        this.deploy();
      }
      return;
    }

    if (this.phase !== "playing") return;

    if (e.code === "Space" && this.player.deploymentState === "aircraft") {
      this.player.deploymentState = "freefall";
      this.emitSnapshot();
      return;
    }

    if (e.code === "KeyV") {
      this.toggleCameraMode();
    } else if (e.code === "KeyC" && this.player.deploymentState === "ground") {
      this.crouchToggle = !this.crouchToggle;
      if (this.crouchToggle) {
        this.proneToggle = false;
      }
      this.emitSnapshot();
    } else if (
      (e.code === "KeyZ" || e.code === "KeyX") &&
      this.player.deploymentState === "ground"
    ) {
      this.proneToggle = !this.proneToggle;
      if (this.proneToggle) {
        this.crouchToggle = false;
      }
      this.emitSnapshot();
    } else if (e.code === "KeyF" && this.player.deploymentState === "ground") {
      this.tryPickupNearbyLoot();
    } else if (
      (e.code === "KeyH" || e.code === "Digit4") &&
      this.player.deploymentState === "ground"
    ) {
      if (tryUseMedkit(this.inventory, this.player)) {
        this.audio.playReload();
        this.emitSnapshot();
      }
    } else if (e.code === "KeyR" && this.player.deploymentState === "ground") {
      if (startReload(this.loadout)) {
        this.audio.playReload();
        this.emitSnapshot();
      }
    } else if (e.code === "Digit1") {
      this.selectWeapon(0);
    } else if (e.code === "Digit2") {
      this.selectWeapon(1);
    } else if (e.code === "Digit3") {
      this.selectWeapon(2);
    }
  };

  private readonly onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private readonly onMouseMove = (e: MouseEvent): void => {
    if (this.phase !== "playing") return;
    if (document.pointerLockElement !== this.canvas) return;
    const sens = this.cameraManager.getSensitivity();
    this.yaw += e.movementX * sens;
    this.pitch = Math.max(
      (-82 * Math.PI) / 180,
      Math.min((82 * Math.PI) / 180, this.pitch - e.movementY * sens),
    );
  };

  private readonly onMouseDown = (e: MouseEvent): void => {
    if (this.phase !== "playing") return;
    this.audio.unlock();
    if (document.pointerLockElement !== this.canvas) {
      this.requestPointerLockSafe();
    }
    if (e.button === 0) {
      this.firePressed = true;
    } else if (e.button === 2) {
      this.aimPressed = true;
    }
  };

  private readonly onMouseUp = (e: MouseEvent): void => {
    if (e.button === 0) {
      this.firePressed = false;
    } else if (e.button === 2) {
      this.aimPressed = false;
    }
  };

  private readonly onWheel = (e: WheelEvent): void => {
    if (this.phase !== "playing") return;
    const delta = e.deltaY > 0 ? 1 : -1;
    const next =
      (this.loadout.activeIndex + delta + this.loadout.slots.length) % this.loadout.slots.length;
    this.selectWeapon(next);
  };

  private readonly onContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
  };

  private readonly onPointerLockChange = (): void => {
    if (this.phase === "playing" && document.pointerLockElement !== this.canvas) {
      this.pause();
    }
  };

  private selectWeapon(index: number): void {
    if (switchWeapon(this.loadout, index)) {
      this.renderer.setActiveWeaponVisual(getActiveWeaponSlot(this.loadout).config.category);
      this.audio.playReload();
      this.emitSnapshot();
    }
  }

  private tryPickupNearbyLoot(): void {
    const nearest = findNearestLoot(this.player.position, this.lootItems);
    if (!nearest) return;
    const item = tryCollectLoot(this.player.position, nearest.id, this.lootItems);
    if (!item) return;

    if (item.kind === "medkit") {
      tryAddMedkit(this.inventory, item.amount);
    } else if (item.kind === "ammo") {
      getActiveWeaponSlot(this.loadout).reserveAmmo += item.amount;
    } else if (item.kind === "armor") {
      if (item.tier >= this.inventory.vestTier) {
        this.inventory.vestTier = item.tier;
        this.player.maxArmor = getVestMaxArmor(item.tier);
        this.player.armor = this.player.maxArmor;
      }
    } else {
      if (item.tier > this.inventory.helmetTier) {
        this.inventory.helmetTier = item.tier;
      }
    }
    this.audio.playReload();
    this.emitSnapshot();
  }

  private bindEvents(): void {
    window.addEventListener("resize", this.onResize);
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("mousemove", this.onMouseMove);
    this.canvas.addEventListener("mousedown", this.onMouseDown);
    window.addEventListener("mouseup", this.onMouseUp);
    this.canvas.addEventListener("wheel", this.onWheel, { passive: true });
    this.canvas.addEventListener("contextmenu", this.onContextMenu);
    document.addEventListener("pointerlockchange", this.onPointerLockChange);
  }

  private unbindEvents(): void {
    window.removeEventListener("resize", this.onResize);
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("mousemove", this.onMouseMove);
    this.canvas.removeEventListener("mousedown", this.onMouseDown);
    window.removeEventListener("mouseup", this.onMouseUp);
    this.canvas.removeEventListener("wheel", this.onWheel);
    this.canvas.removeEventListener("contextmenu", this.onContextMenu);
    document.removeEventListener("pointerlockchange", this.onPointerLockChange);
  }

  private startLoop(): void {
    this.lastFrameMs = performance.now();
    const tick = (nowMs: number): void => {
      const deltaMs = Math.max(0.1, nowMs - this.lastFrameMs);
      this.lastFrameMs = nowMs;
      const dtSeconds = Math.min(0.1, deltaMs / 1000);
      this.elapsedSeconds += dtSeconds;
      this.perf.recordFrame(deltaMs);

      if (this.phase === "playing") {
        this.simLoop.advance(dtSeconds, (fixedDt) => {
          this.stepSimulation(fixedDt);
        });
      }

      const zone = this.safeZone.getSnapshot();
      this.renderer.syncSafeZone(
        zone.currentCenterX,
        zone.currentCenterZ,
        zone.currentRadius,
        true,
      );
      this.renderer.syncLoot(this.lootItems, this.elapsedSeconds);
      this.renderer.syncParachute(this.player.deploymentState === "parachuting");
      this.renderer.stepEffects(dtSeconds);
      this.cameraManager.update(dtSeconds);

      const eye = getPlayerEyePosition(this.player, DEFAULT_SIMULATION_CONFIG.movement);
      const horizSpeed = Math.hypot(this.player.velocity.x, this.player.velocity.z);
      const animState = resolveAnimationState({
        alive: this.player.alive,
        deploymentState: this.player.deploymentState,
        grounded: this.player.grounded,
        crouching: this.player.crouching,
        prone: this.player.prone,
        sprinting: this.player.sprinting,
        horizontalSpeed: horizSpeed,
      });
      this.renderer.syncPlayerBody(
        this.player.position,
        this.player.yaw,
        this.player.crouching,
        this.player.prone,
        this.player.pitch,
        horizSpeed,
        this.elapsedSeconds,
        this.loadout.muzzleFlashTimer > 0,
        animState,
      );
      this.renderer.syncViewModel(
        eye,
        this.player.yaw,
        this.player.pitch,
        this.player.aiming,
        this.loadout.recoilPitchRad,
        this.loadout.reloading,
        this.loadout.muzzleFlashTimer > 0,
      );
      this.renderer.syncBots(this.bots);
      this.renderer.render();

      this.uiAccumSeconds += dtSeconds;
      if (this.uiAccumSeconds >= 0.066) {
        this.uiAccumSeconds = 0;
        this.emitSnapshot();
      }

      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private stepSimulation(dtSeconds: number): void {
    if (this.hitMarkerTimer > 0) {
      this.hitMarkerTimer = Math.max(0, this.hitMarkerTimer - dtSeconds);
      if (this.hitMarkerTimer === 0) {
        this.hitMarkerKind = "none";
      }
    }
    if (this.damageFlash > 0) {
      this.damageFlash = Math.max(0, this.damageFlash - dtSeconds * 2.4);
    }

    // Aircraft flight across Solstice Island (-95,-95) -> (+95,+95)
    if (this.aircraftProgress < 1) {
      this.aircraftProgress = Math.min(1, this.aircraftProgress + dtSeconds / 16);
      const ax = -95 + this.aircraftProgress * 190;
      const az = -95 + this.aircraftProgress * 190;
      const aircraftPos = { x: ax, y: 68, z: az };
      this.renderer.syncAircraft(aircraftPos, Math.PI * 0.25, true);

      if (this.player.deploymentState === "aircraft") {
        this.player.position = { x: ax, y: 65, z: az };
        if (this.aircraftProgress >= 0.88) {
          this.player.deploymentState = "freefall";
        }
      }
    } else {
      this.renderer.syncAircraft({ x: 120, y: 68, z: 120 }, Math.PI * 0.25, false);
    }

    // Safe Zone progression & blue-zone damage
    this.safeZone.step(dtSeconds);
    if (
      this.player.alive &&
      this.player.deploymentState === "ground" &&
      !this.safeZone.isInside(this.player.position)
    ) {
      this.zoneDamageAccum += this.safeZone.getDamagePerSecond() * dtSeconds;
      if (this.zoneDamageAccum >= 1) {
        const tickDmg = Math.floor(this.zoneDamageAccum);
        this.zoneDamageAccum -= tickDmg;
        this.player.health = Math.max(0, this.player.health - tickDmg);
        this.damageFlash = Math.max(this.damageFlash, 0.35);
        if (this.player.health <= 0) {
          this.handlePlayerEliminated("Blue Zone", "Safe Zone");
          return;
        }
      }
    }

    // Player movement & combat
    const moveZ =
      (this.keys.has("KeyW") || this.keys.has("ArrowUp") ? 1 : 0) -
      (this.keys.has("KeyS") || this.keys.has("ArrowDown") ? 1 : 0);
    const moveX =
      (this.keys.has("KeyD") || this.keys.has("ArrowRight") ? 1 : 0) -
      (this.keys.has("KeyA") || this.keys.has("ArrowLeft") ? 1 : 0);

    if (this.keys.has("Space") && (this.proneToggle || this.crouchToggle)) {
      this.proneToggle = false;
      this.crouchToggle = false;
    }

    const sprintingKey = this.keys.has("ShiftLeft") || this.keys.has("ShiftRight");
    if (sprintingKey && moveZ > 0.1 && (this.crouchToggle || this.proneToggle)) {
      this.crouchToggle = false;
      this.proneToggle = false;
    }

    this.seq += 1;
    const input: PlayerInputCommand = {
      seq: this.seq,
      moveX,
      moveZ,
      yaw: this.yaw,
      pitch: this.pitch,
      jump: this.keys.has("Space") && !this.crouchToggle && !this.proneToggle,
      sprint: sprintingKey,
      crouch: this.crouchToggle || this.keys.has("ControlLeft"),
      prone: this.proneToggle,
      fire: this.firePressed,
      aim: this.aimPressed,
      reload: false,
    };

    stepPlayerMovement(
      this.player,
      input,
      dtSeconds,
      DEFAULT_SIMULATION_CONFIG.movement,
      this.arena.colliders,
      (x, z) => this.terrain.getWalkableGroundY(x, z),
    );

    stepWeaponTimers(this.loadout, dtSeconds);

    if (this.player.deploymentState === "ground") {
      const moving = Math.hypot(moveX, moveZ) > 0.1;
      const shot = tryFireWeapon(
        this.loadout,
        this.firePressed,
        this.player.aiming,
        moving,
        this.rng,
      );
      if (shot.emptyClick) {
        this.audio.playEmptyClick();
        if (startReload(this.loadout)) {
          this.audio.playReload();
        }
      } else if (shot.fired) {
        this.shotsFired += 1;
        this.audio.playShot(shot.weapon.category);
        const eye = getPlayerEyePosition(this.player, DEFAULT_SIMULATION_CONFIG.movement);
        const dir = getLookDirection(
          this.player.yaw + shot.spreadYawRad,
          this.player.pitch + this.loadout.recoilPitchRad * 0.35 + shot.spreadPitchRad,
        );
        const outcome = resolveHitscanShot(eye, dir, shot.weapon, this.arena.colliders, this.bots);
        this.renderer.spawnTracer({ x: eye.x, y: eye.y - 0.1, z: eye.z }, outcome.endPoint, false);

        if (outcome.hitTargetId) {
          this.shotsHit += 1;
          this.hitMarkerKind = outcome.killed ? "kill" : "hit";
          this.hitMarkerTimer = outcome.killed ? 0.25 : 0.14;
          this.audio.playHitMarker(outcome.killed, outcome.headshot);

          if (outcome.killed) {
            this.kills += 1;
            this.pushKillFeed(
              "You",
              outcome.hitTargetName ?? "Rival",
              shot.weapon.name,
              outcome.headshot,
            );
            if (this.getAliveBotsCount() === 0) {
              this.placement = 1;
              this.phase = "victory";
              if (document.pointerLockElement === this.canvas) {
                document.exitPointerLock();
              }
            }
          }
          this.emitSnapshot();
        }
      }
    }

    this.stepBots(dtSeconds);
  }

  private getAliveBotsCount(): number {
    let count = 0;
    for (const bot of this.bots) {
      if (bot.alive) count += 1;
    }
    return count;
  }

  private handlePlayerEliminated(killer: string, weapon: string): void {
    this.player.alive = false;
    this.placement = this.getAliveBotsCount() + 1;
    this.phase = "eliminated";
    this.pushKillFeed(killer, "You", weapon, false);
    if (document.pointerLockElement === this.canvas) {
      document.exitPointerLock();
    }
    this.emitSnapshot();
  }

  private stepBots(dtSeconds: number): void {
    const playerEye = getPlayerEyePosition(this.player, DEFAULT_SIMULATION_CONFIG.movement);
    const zone = this.safeZone.getSnapshot();

    for (const bot of this.bots) {
      if (bot.hitFlashTimer > 0) {
        bot.hitFlashTimer = Math.max(0, bot.hitFlashTimer - dtSeconds);
      }
      if (!bot.alive) continue;

      // Move toward safe zone if outside, otherwise patrol around home position
      if (!this.safeZone.isInside(bot.position)) {
        const toCenterX = zone.currentCenterX - bot.position.x;
        const toCenterZ = zone.currentCenterZ - bot.position.z;
        const dist = Math.max(0.01, Math.hypot(toCenterX, toCenterZ));
        const nx = bot.position.x + (toCenterX / dist) * 3.8 * dtSeconds;
        const nz = bot.position.z + (toCenterZ / dist) * 3.8 * dtSeconds;
        bot.position = { x: nx, y: this.terrain.getWalkableGroundY(nx, nz), z: nz };
      } else {
        bot.patrolPhase += dtSeconds * bot.patrolSpeed;
        const nx = bot.homePosition.x + Math.sin(bot.patrolPhase) * bot.patrolRadius;
        const nz = bot.homePosition.z + Math.cos(bot.patrolPhase * 0.7) * (bot.patrolRadius * 0.6);
        bot.position = { x: nx, y: this.terrain.getWalkableGroundY(nx, nz), z: nz };
      }

      const dx = this.player.position.x - bot.position.x;
      const dz = this.player.position.z - bot.position.z;
      bot.yaw = Math.atan2(dx, dz);

      if (!this.player.alive || this.player.deploymentState !== "ground") continue;
      bot.fireCooldown -= dtSeconds;
      if (bot.fireCooldown <= 0) {
        bot.fireCooldown = 1.6 + this.rng.nextFloat() * 1.4;
        const botEye = { x: bot.position.x, y: bot.position.y + 1.48, z: bot.position.z };
        const dist = vec3Distance(botEye, playerEye);
        if (dist > 52) continue;

        const dir = vec3Normalize({
          x: playerEye.x - botEye.x,
          y: playerEye.y - botEye.y,
          z: playerEye.z - botEye.z,
        });
        const blocked = raycastWorld(
          { origin: botEye, direction: dir },
          this.arena.colliders,
          dist - 0.5,
        );
        if (blocked) continue;

        const hitsPlayer = this.rng.nextFloat() < 0.28;
        this.renderer.spawnTracer(
          botEye,
          hitsPlayer
            ? playerEye
            : {
                x: playerEye.x + (this.rng.nextFloat() - 0.5) * 2.0,
                y: playerEye.y + (this.rng.nextFloat() - 0.5) * 1.4,
                z: playerEye.z,
              },
          true,
        );

        if (hitsPlayer) {
          const dmg = applyDamageWithArmor(this.player, 11);
          this.damageFlash = 0.85;
          if (dmg.killed) {
            this.handlePlayerEliminated(bot.name, "Carbine");
            return;
          }
          this.emitSnapshot();
        }
      }
    }
  }

  private pushKillFeed(killer: string, victim: string, weapon: string, headshot: boolean): void {
    this.killFeed = [
      { id: this.nextKillFeedId++, killer, victim, weapon, headshot },
      ...this.killFeed.slice(0, 3),
    ];
  }

  private buildSnapshot(): HudSnapshot {
    const slot = getActiveWeaponSlot(this.loadout);
    const reloadProgress = this.loadout.reloading
      ? Math.max(0, Math.min(1, 1 - this.loadout.reloadTimerSeconds / slot.config.reloadDuration))
      : 0;
    const aliveBots = this.getAliveBotsCount();
    const groundY = this.terrain.getWalkableGroundY(this.player.position.x, this.player.position.z);
    const nearbyLoot =
      this.player.deploymentState === "ground"
        ? findNearestLoot(this.player.position, this.lootItems)
        : null;

    return {
      phase: this.phase,
      mapName: this.arena.name,
      mapHalfExtent: this.arena.halfExtent,
      health: this.player.health,
      maxHealth: this.player.maxHealth,
      armor: this.player.armor,
      maxArmor: this.player.maxArmor,
      helmetTier: this.inventory.helmetTier,
      vestTier: this.inventory.vestTier,
      medkits: this.inventory.medkits,
      alive: this.player.alive,
      deploymentState: this.player.deploymentState,
      altitudeMeters: Math.max(0, Math.round(this.player.position.y - groundY)),
      crouching: this.player.crouching,
      prone: this.player.prone,
      sprinting: this.player.sprinting,
      aiming: this.player.aiming,
      cameraMode: this.cameraManager.getMode(),
      quality: this.renderer.getQualityPreset(),
      sensitivity: this.cameraManager.getSensitivity(),
      muted: this.audio.isMuted(),
      activeWeaponName: slot.config.name,
      activeWeaponCategory: slot.config.category,
      ammoInMag: slot.ammoInMag,
      magazineSize: slot.config.magazineSize,
      reserveAmmo: slot.reserveAmmo,
      reloading: this.loadout.reloading,
      reloadProgress,
      weaponSlots: this.loadout.slots.map((s, index) => ({
        index,
        name: s.config.name,
        category: s.config.category,
        ammoInMag: s.ammoInMag,
        reserveAmmo: s.reserveAmmo,
        active: index === this.loadout.activeIndex,
      })),
      kills: this.kills,
      shotsFired: this.shotsFired,
      shotsHit: this.shotsHit,
      aliveCount: aliveBots + (this.player.alive ? 1 : 0),
      totalContestants: this.bots.length + 1,
      placement: this.placement,
      outsideSafeZone:
        this.player.deploymentState === "ground" && !this.safeZone.isInside(this.player.position),
      safeZone: this.safeZone.getSnapshot(),
      nearbyLootLabel: nearbyLoot?.label ?? null,
      playerX: this.player.position.x,
      playerZ: this.player.position.z,
      playerYaw: this.player.yaw,
      hitMarker: this.hitMarkerKind,
      damageFlash: this.damageFlash,
      fps: this.perf.getSnapshot().fps,
      killFeed: this.killFeed,
    };
  }

  private emitSnapshot(): void {
    this.snapshot = this.buildSnapshot();
    for (const listener of this.listeners) {
      listener();
    }
  }
}
