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
  type ScopeType,
  createInitialInventory,
  getScopeAdsFovDegrees,
  getVestMaxArmor,
  stepBoostDecayAndHeal,
  tryAddEnergyDrink,
  tryAddMedkit,
  tryUseEnergyDrink,
  tryUseMedkit,
} from "@frontline/game-inventory";
import {
  type LootKind,
  type WorldLootItem,
  findNearestLoot,
  spawnWorldLoot,
  tryCollectLoot,
} from "@frontline/game-loot";
import {
  ClientPredictor,
  MultiplayerClient,
  RemotePlayerInterpolator,
  type RoomStateView,
} from "@frontline/game-network";
import { raycastWorld } from "@frontline/game-physics";
import {
  type AirdropStage,
  DEFAULT_SOLSTICE_AIRCRAFT_ROUTE,
  type DeploymentState,
  type PlayerInputCommand,
  type PlayerState,
  createPlayerState,
  evaluateAircraftRoute,
  getLookDirection,
  getPlayerEyePosition,
  getRearRampExitPosition,
  resolveAirdropStage,
  stepPlayerMovement,
} from "@frontline/game-player";
import {
  type GraphicsQualityPreset,
  PerformanceMonitor,
  TacticalArenaRenderer,
  createBabylonEngine,
  fetchAssetManifest,
} from "@frontline/game-renderer";
import { SafeZoneController, type SafeZoneSnapshot } from "@frontline/game-safe-zone";
import { IslandTerrain } from "@frontline/game-terrain";
import {
  type VehicleState,
  findNearestVehicle,
  spawnIslandVehicles,
  stepVehiclePhysics,
} from "@frontline/game-vehicles";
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

export type TouchAction =
  | "jump"
  | "crouch"
  | "prone"
  | "reload"
  | "interact"
  | "medkit"
  | "boost"
  | "frag"
  | "smoke"
  | "camera"
  | "backpack";

export interface HudSnapshot {
  readonly phase: "menu" | "playing" | "paused" | "victory" | "eliminated";
  readonly backpackOpen: boolean;
  readonly touchControlsEnabled: boolean;
  readonly mapName: string;
  readonly mapHalfExtent: number;
  readonly health: number;
  readonly maxHealth: number;
  readonly armor: number;
  readonly maxArmor: number;
  readonly boostLevel: number;
  readonly helmetTier: GearTier;
  readonly vestTier: GearTier;
  readonly equippedScope: ScopeType;
  readonly medkits: number;
  readonly energyDrinks: number;
  readonly fragGrenades: number;
  readonly smokeGrenades: number;
  readonly alive: boolean;
  readonly deploymentState: DeploymentState;
  readonly airdropStage: AirdropStage;
  readonly altitudeMeters: number;
  readonly verticalSpeedMps: number;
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
  readonly nearbyVehicleLabel: string | null;
  readonly inVehicle: boolean;
  readonly vehicleLabel: string | null;
  readonly vehicleSpeedKmh: number;
  readonly vehicleFuel: number;
  readonly playerX: number;
  readonly playerZ: number;
  readonly playerYaw: number;
  readonly headingDegrees: number;
  readonly hitMarker: "none" | "hit" | "kill";
  readonly damageFlash: number;
  readonly fps: number;
  readonly killFeed: readonly KillFeedItem[];
  readonly onlineMode: boolean;
  readonly onlineStatus: "offline" | "connecting" | "connected" | "error";
  readonly onlineError: string | null;
  readonly onlineRoomId: string | null;
  readonly onlinePlayerName: string;
  readonly onlineWinnerName: string | null;
  readonly pingMs: number;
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
  private vehicles: VehicleState[] = [];
  private activeVehicle: VehicleState | null = null;
  private safeZone: SafeZoneController;

  private phase: HudSnapshot["phase"] = "menu";
  private backpackOpen = false;
  private touchControlsEnabled: boolean;
  private seq = 0;
  private yaw = 0;
  private pitch = -0.25;
  private freeLookYawOffset = 0;
  private crouchToggle = false;
  private proneToggle = false;
  private elapsedSeconds = 0;
  private aircraftProgress = 0;
  private jumpExitTimer = 0;
  private zoneDamageAccum = 0;

  private readonly keys = new Set<string>();
  private firePressed = false;
  private aimPressed = false;
  private virtualMoveX = 0;
  private virtualMoveZ = 0;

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

  private readonly networkClient = new MultiplayerClient();
  private readonly predictor = new ClientPredictor();
  private readonly interpolator = new RemotePlayerInterpolator(100);
  private onlineMode = false;
  private onlineStatus: HudSnapshot["onlineStatus"] = "offline";
  private onlineError: string | null = null;
  private onlineRoomId: string | null = null;
  private onlineSessionId: string | null = null;
  private onlinePlayerName = "Operator";
  private onlineWinnerName: string | null = null;
  private onlineSafeZone: SafeZoneSnapshot | null = null;
  private onlineAliveCount = 0;
  private onlineTotalCount = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.touchControlsEnabled =
      typeof window !== "undefined" && ("ontouchstart" in window || navigator.maxTouchPoints > 0);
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
    this.vehicles = spawnIslandVehicles((x, z) => this.terrain.getWalkableGroundY(x, z));
    this.lootItems = spawnWorldLoot(
      this.rng,
      (x, z) => this.terrain.getWalkableGroundY(x, z),
      (x, z) => this.terrain.isWater(x, z),
      48,
      Math.round(this.terrain.config.halfExtent * 0.72),
    );
    this.safeZone = new SafeZoneController(
      Math.round(this.terrain.config.halfExtent * 0.92),
      this.rng,
    );

    this.cameraManager = new CameraManager({
      scene: this.renderer.scene,
      getPlayer: () => this.player,
      getMovementConfig: () => DEFAULT_SIMULATION_CONFIG.movement,
      getWorldColliders: () => this.arena.colliders,
      getRecoilPitchRad: () => this.loadout.recoilPitchRad,
      getAdsFovRad: () => {
        const cat = getActiveWeaponSlot(this.loadout).config.category;
        const scopeDeg = getScopeAdsFovDegrees(this.inventory.equippedScope);
        const deg = cat === "sniper_rifle" ? Math.min(24, scopeDeg) : scopeDeg;
        return (deg * Math.PI) / 180;
      },
      getFreeLookYawOffset: () => this.freeLookYawOffset,
      isInVehicle: () => this.activeVehicle !== null,
    });

    this.cameraManager.setMode("tps");
    this.renderer.setPlayerBodyVisible(true);
    this.renderer.syncBots(this.bots);
    this.renderer.syncLoot(this.lootItems, 0);
    this.renderer.syncVehicles(this.vehicles);
    void this.loadUnifiedAssets();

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

  private async loadUnifiedAssets(): Promise<void> {
    const manifest = await fetchAssetManifest("/assets/manifest.json");
    if (!manifest) return;
    this.audio.loadExternalAudio(manifest.audio);
    await this.renderer.applyAssetManifest(manifest);
  }

  getSnapshot = (): HudSnapshot => this.snapshot;

  async connectOnline(
    serverUrl: string,
    playerName: string,
    options?: {
      readonly token?: string;
      readonly mode?: "battle_royale" | "tdm";
      readonly fillBots?: number;
      readonly roomName?: string;
    },
  ): Promise<boolean> {
    this.audio.unlock();
    this.onlinePlayerName = playerName.trim() || "Operator";
    this.onlineStatus = "connecting";
    this.onlineError = null;
    this.onlineWinnerName = null;
    this.emitSnapshot();

    try {
      const joinOpts = {
        name: this.onlinePlayerName,
        mode: options?.mode ?? "battle_royale",
        fillBots: options?.fillBots ?? 6,
        ...(options?.token ? { token: options.token } : {}),
      };

      const sessionId = await this.networkClient.connect(
        serverUrl,
        joinOpts,
        {
          onStateChange: (state) => {
            this.handleOnlineState(state);
          },
          onShotResult: (evt) => {
            this.renderer.spawnTracer(
              evt.origin,
              evt.endPoint,
              evt.shooterId !== this.onlineSessionId,
            );
            if (evt.shooterId !== this.onlineSessionId) {
              const dist = vec3Distance(this.player.position, evt.origin);
              if (dist < 75) {
                this.audio.playShot(evt.weaponCategory);
              }
            }
            if (evt.shooterId === this.onlineSessionId && evt.hitTargetId) {
              this.shotsHit += 1;
              this.hitMarkerKind = evt.killed ? "kill" : "hit";
              this.hitMarkerTimer = evt.killed ? 0.25 : 0.14;
              this.audio.playHitMarker(evt.killed, evt.headshot);
              this.emitSnapshot();
            }
          },
          onDamageTaken: (evt) => {
            if (evt.victimId === this.onlineSessionId) {
              this.damageFlash = Math.min(1, Math.max(this.damageFlash, 0.78));
              this.emitSnapshot();
            }
          },
          onKillEvent: (evt) => {
            const killer = evt.killerId === this.onlineSessionId ? "You" : evt.killerName;
            const victim = evt.victimId === this.onlineSessionId ? "You" : evt.victimName;
            this.pushKillFeed(killer, victim, evt.weaponName, evt.headshot);
            this.emitSnapshot();
          },
          onMatchEvent: (evt) => {
            if (evt.type === "reset") {
              this.onlineWinnerName = null;
              this.predictor.reset();
              this.emitSnapshot();
            }
          },
          onDisconnected: () => {
            if (!this.onlineMode) return;
            this.onlineMode = false;
            this.onlineStatus = "offline";
            this.onlineRoomId = null;
            this.onlineSessionId = null;
            this.onlineSafeZone = null;
            this.interpolator.clear();
            this.predictor.reset();
            this.phase = "menu";
            if (document.pointerLockElement === this.canvas) {
              document.exitPointerLock();
            }
            this.emitSnapshot();
          },
        },
        options?.roomName ?? "battle_royale",
      );

      this.onlineMode = true;
      this.onlineStatus = "connected";
      this.onlineSessionId = sessionId;
      this.activeVehicle = null;
      this.predictor.reset();
      this.interpolator.clear();
      this.crouchToggle = false;
      this.proneToggle = false;
      this.backpackOpen = false;
      this.player.deploymentState = "ground";
      this.player.alive = true;
      this.aircraftProgress = 1;
      this.kills = 0;
      this.shotsFired = 0;
      this.shotsHit = 0;
      this.killFeed = [];
      this.phase = "playing";
      this.renderer.setPlayerBodyVisible(this.cameraManager.getMode() === "tps");
      if (!this.touchControlsEnabled) {
        this.requestPointerLockSafe();
      }
      this.emitSnapshot();
      return true;
    } catch (err: unknown) {
      this.onlineMode = false;
      this.onlineStatus = "error";
      this.onlineError = err instanceof Error ? err.message : "Failed to connect to game server";
      this.emitSnapshot();
      return false;
    }
  }

  async disconnectOnline(): Promise<void> {
    this.onlineMode = false;
    this.onlineStatus = "offline";
    this.onlineError = null;
    this.onlineRoomId = null;
    this.onlineSessionId = null;
    this.onlineSafeZone = null;
    this.onlineWinnerName = null;
    this.interpolator.clear();
    this.predictor.reset();
    await this.networkClient.disconnect();
    this.resetMatch();
    this.phase = "menu";
    this.emitSnapshot();
  }

  private handleOnlineState(state: RoomStateView): void {
    const nowMs = performance.now();
    this.onlineRoomId = state.matchId || this.onlineRoomId;
    this.onlineAliveCount = state.aliveCount;
    this.onlineTotalCount = state.totalPlayers;
    this.onlineSafeZone = state.safeZone;

    // Sync world loot markers from authoritative server
    const validKinds = new Set<LootKind>([
      "medkit",
      "armor",
      "helmet",
      "ammo",
      "energy_drink",
      "grenade",
      "scope",
    ]);
    this.lootItems = state.loot.map((item) => ({
      id: item.id,
      kind: validKinds.has(item.kind as LootKind) ? (item.kind as LootKind) : "ammo",
      label: item.label,
      tier: 1,
      amount: 1,
      position: { x: item.x, y: item.y, z: item.z },
      collected: item.collected,
    }));

    const activeRemoteIds = new Set<string>();
    for (const p of state.players) {
      if (p.id === this.onlineSessionId) {
        this.predictor.reconcile(
          this.player,
          { x: p.x, y: p.y, z: p.z },
          { x: p.vx, y: p.vy, z: p.vz },
          p.grounded,
          p.lastProcessedSeq,
          this.arena.colliders,
          (x, z) => this.terrain.getWalkableGroundY(x, z),
          DEFAULT_SIMULATION_CONFIG.movement,
        );
        this.player.health = p.health;
        this.player.armor = p.armor;
        this.player.maxArmor = p.maxArmor;
        this.player.alive = p.alive;
        this.kills = p.kills;
        this.placement = p.placement > 0 ? p.placement : Math.max(1, state.aliveCount);
        this.inventory.medkits = p.medkits;
        this.inventory.energyDrinks = p.energyDrinks;
        this.inventory.boostLevel = p.boostLevel;

        if (p.weaponIndex !== this.loadout.activeIndex) {
          switchWeapon(this.loadout, p.weaponIndex);
          this.renderer.setActiveWeaponVisual(p.weaponCategory);
        }
        const activeSlot = getActiveWeaponSlot(this.loadout);
        activeSlot.ammoInMag = p.ammoInMag;
        activeSlot.reserveAmmo = p.reserveAmmo;
        this.loadout.reloading = p.reloading;

        if (state.phase === "ended") {
          this.onlineWinnerName = state.winnerName || null;
          if (state.winnerId === this.onlineSessionId) {
            this.phase = "victory";
          } else if (this.phase === "playing") {
            this.phase = "eliminated";
          }
          if (document.pointerLockElement === this.canvas) {
            document.exitPointerLock();
          }
        } else if (!p.alive && this.phase === "playing") {
          this.phase = "eliminated";
          if (document.pointerLockElement === this.canvas) {
            document.exitPointerLock();
          }
        } else if (
          p.alive &&
          state.phase === "playing" &&
          (this.phase === "victory" || this.phase === "eliminated")
        ) {
          this.onlineWinnerName = null;
          this.predictor.reset();
          this.phase = "playing";
        }
      } else {
        activeRemoteIds.add(p.id);
        this.interpolator.pushSnapshot(p, nowMs);
      }
    }
    this.interpolator.pruneExcept(activeRemoteIds);
  }

  deploy(): void {
    this.audio.unlock();
    if (this.onlineMode) {
      if (this.phase === "paused") {
        this.backpackOpen = false;
        this.phase = "playing";
        if (!this.touchControlsEnabled) {
          this.requestPointerLockSafe();
        }
        this.emitSnapshot();
        return;
      }
      void this.disconnectOnline();
    }
    if (this.phase === "victory" || this.phase === "eliminated") {
      this.resetMatch();
    }
    this.backpackOpen = false;
    this.phase = "playing";
    if (!this.touchControlsEnabled) {
      this.requestPointerLockSafe();
    }
    this.emitSnapshot();
  }

  deployOnGround(): void {
    this.audio.unlock();
    if (this.onlineMode) {
      void this.disconnectOnline();
    }
    if (this.phase === "victory" || this.phase === "eliminated") {
      this.resetMatch();
    }
    this.player.position = { ...this.arena.playerSpawn };
    this.player.deploymentState = "ground";
    this.player.grounded = true;
    this.yaw = 0;
    this.pitch = 0;
    this.aircraftProgress = 1;
    this.backpackOpen = false;
    this.phase = "playing";
    if (!this.touchControlsEnabled) {
      this.requestPointerLockSafe();
    }
    this.emitSnapshot();
  }

  pause(): void {
    if (this.phase !== "playing") return;
    this.phase = "paused";
    this.backpackOpen = false;
    this.firePressed = false;
    this.aimPressed = false;
    this.virtualMoveX = 0;
    this.virtualMoveZ = 0;
    this.keys.clear();
    if (document.pointerLockElement === this.canvas) {
      document.exitPointerLock();
    }
    this.emitSnapshot();
  }

  toggleBackpack(): void {
    if (this.phase !== "playing") return;
    this.backpackOpen = !this.backpackOpen;
    if (this.backpackOpen && document.pointerLockElement === this.canvas) {
      document.exitPointerLock();
    } else if (!this.backpackOpen && !this.touchControlsEnabled) {
      this.requestPointerLockSafe();
    }
    this.emitSnapshot();
  }

  setTouchControlsEnabled(enabled: boolean): void {
    this.touchControlsEnabled = enabled;
    this.emitSnapshot();
  }

  setVirtualMove(x: number, z: number): void {
    this.virtualMoveX = Math.max(-1, Math.min(1, x));
    this.virtualMoveZ = Math.max(-1, Math.min(1, z));
  }

  addVirtualLook(dx: number, dy: number): void {
    if (this.phase !== "playing") return;
    const sens = this.cameraManager.getSensitivity() * 1.45;
    this.yaw += dx * sens;
    this.pitch = Math.max(
      (-82 * Math.PI) / 180,
      Math.min((82 * Math.PI) / 180, this.pitch - dy * sens),
    );
  }

  setVirtualFire(down: boolean): void {
    this.audio.unlock();
    this.firePressed = down;
  }

  setVirtualAim(down: boolean): void {
    this.aimPressed = down;
  }

  triggerAction(action: TouchAction): void {
    if (this.phase !== "playing") return;
    this.audio.unlock();
    switch (action) {
      case "jump":
        if (this.player.deploymentState === "aircraft") {
          this.exitAircraftRearRamp();
        } else if (this.crouchToggle || this.proneToggle) {
          this.crouchToggle = false;
          this.proneToggle = false;
        } else if (this.player.grounded) {
          this.player.velocity = {
            ...this.player.velocity,
            y: DEFAULT_SIMULATION_CONFIG.movement.jumpVelocity,
          };
          this.player.grounded = false;
        }
        break;
      case "crouch":
        if (this.player.deploymentState === "ground" && !this.activeVehicle) {
          this.crouchToggle = !this.crouchToggle;
          if (this.crouchToggle) this.proneToggle = false;
        }
        break;
      case "prone":
        if (this.player.deploymentState === "ground" && !this.activeVehicle) {
          this.proneToggle = !this.proneToggle;
          if (this.proneToggle) this.crouchToggle = false;
        }
        break;
      case "reload":
        if (this.onlineMode) {
          this.networkClient.sendReload();
          this.audio.playReload();
        } else if (startReload(this.loadout)) {
          this.audio.playReload();
        }
        break;
      case "interact":
        this.handleInteract();
        break;
      case "medkit":
        if (this.onlineMode) {
          this.networkClient.sendHeal({ item: "medkit" });
          this.audio.playReload();
        } else if (tryUseMedkit(this.inventory, this.player)) {
          this.audio.playReload();
        }
        break;
      case "boost":
        if (this.onlineMode) {
          this.networkClient.sendHeal({ item: "energy_drink" });
          this.audio.playReload();
        } else if (tryUseEnergyDrink(this.inventory)) {
          this.audio.playReload();
        }
        break;
      case "frag":
        this.throwGrenade("frag");
        break;
      case "smoke":
        this.throwGrenade("smoke");
        break;
      case "camera":
        this.toggleCameraMode();
        break;
      case "backpack":
        this.toggleBackpack();
        break;
    }
    this.emitSnapshot();
  }

  toggleCameraMode(): void {
    const mode = this.cameraManager.toggleMode();
    this.renderer.setPlayerBodyVisible(mode === "tps" && this.activeVehicle === null);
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

  selectWeaponSlot(index: number): void {
    this.selectWeapon(index);
  }

  resetMatch(): void {
    this.activeVehicle = null;
    this.player = createPlayerState(asPlayerId("local-player"), "alpha", { x: -95, y: 66, z: -95 });
    this.player.deploymentState = "aircraft";
    this.inventory = createInitialInventory();
    this.loadout = createLoadoutState(DEFAULT_WEAPONS);
    this.renderer.setActiveWeaponVisual(getActiveWeaponSlot(this.loadout).config.category);
    this.bots = this.spawnInitialBots();
    this.vehicles = spawnIslandVehicles((x, z) => this.terrain.getWalkableGroundY(x, z));
    this.lootItems = spawnWorldLoot(
      this.rng,
      (x, z) => this.terrain.getWalkableGroundY(x, z),
      (x, z) => this.terrain.isWater(x, z),
      48,
      Math.round(this.terrain.config.halfExtent * 0.72),
    );
    this.safeZone = new SafeZoneController(
      Math.round(this.terrain.config.halfExtent * 0.92),
      this.rng,
    );
    this.aircraftProgress = 0;
    this.zoneDamageAccum = 0;
    this.crouchToggle = false;
    this.proneToggle = false;
    this.freeLookYawOffset = 0;
    this.backpackOpen = false;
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
    this.renderer.setPlayerBodyVisible(this.cameraManager.getMode() === "tps");
    this.emitSnapshot();
  }

  dispose(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    void this.networkClient.disconnect();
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
    if (e.code === "Tab") {
      e.preventDefault();
    }
    this.keys.add(e.code);

    if (e.code === "Escape") {
      if (this.backpackOpen) {
        this.toggleBackpack();
      } else if (this.phase === "playing") {
        this.pause();
      } else if (this.phase === "paused") {
        this.deploy();
      }
      return;
    }

    if (this.phase !== "playing") return;

    if (e.code === "Tab" || e.code === "KeyI") {
      this.toggleBackpack();
      return;
    }
    if (this.backpackOpen) return;

    if (e.code === "Space" && this.player.deploymentState === "aircraft") {
      this.exitAircraftRearRamp();
      this.emitSnapshot();
      return;
    }

    if (e.code === "KeyV") {
      this.toggleCameraMode();
    } else if (
      e.code === "KeyC" &&
      this.player.deploymentState === "ground" &&
      !this.activeVehicle
    ) {
      this.crouchToggle = !this.crouchToggle;
      if (this.crouchToggle) this.proneToggle = false;
      this.emitSnapshot();
    } else if (
      (e.code === "KeyZ" || e.code === "KeyX") &&
      this.player.deploymentState === "ground" &&
      !this.activeVehicle
    ) {
      this.proneToggle = !this.proneToggle;
      if (this.proneToggle) this.crouchToggle = false;
      this.emitSnapshot();
    } else if (e.code === "KeyF" && this.player.deploymentState === "ground") {
      this.handleInteract();
    } else if (
      (e.code === "KeyH" || e.code === "Digit4") &&
      this.player.deploymentState === "ground"
    ) {
      if (this.onlineMode) {
        this.networkClient.sendHeal({ item: "medkit" });
        this.audio.playReload();
      } else if (tryUseMedkit(this.inventory, this.player)) {
        this.audio.playReload();
        this.emitSnapshot();
      }
    } else if (
      (e.code === "KeyB" || e.code === "Digit5") &&
      this.player.deploymentState === "ground"
    ) {
      if (this.onlineMode) {
        this.networkClient.sendHeal({ item: "energy_drink" });
        this.audio.playReload();
      } else if (tryUseEnergyDrink(this.inventory)) {
        this.audio.playReload();
        this.emitSnapshot();
      }
    } else if (
      e.code === "KeyG" &&
      this.player.deploymentState === "ground" &&
      !this.activeVehicle
    ) {
      this.throwGrenade("frag");
    } else if (
      e.code === "KeyT" &&
      this.player.deploymentState === "ground" &&
      !this.activeVehicle
    ) {
      this.throwGrenade("smoke");
    } else if (
      e.code === "KeyR" &&
      this.player.deploymentState === "ground" &&
      !this.activeVehicle
    ) {
      if (this.onlineMode) {
        this.networkClient.sendReload();
        this.audio.playReload();
      } else if (startReload(this.loadout)) {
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
    if (this.phase !== "playing" || this.backpackOpen) return;
    if (document.pointerLockElement !== this.canvas) return;
    const sens = this.cameraManager.getSensitivity();
    const freeLook = this.keys.has("AltLeft") || this.keys.has("AltRight");
    if (freeLook) {
      this.freeLookYawOffset += e.movementX * sens;
    } else {
      this.yaw += e.movementX * sens;
    }
    this.pitch = Math.max(
      (-82 * Math.PI) / 180,
      Math.min((82 * Math.PI) / 180, this.pitch - e.movementY * sens),
    );
  };

  private readonly onMouseDown = (e: MouseEvent): void => {
    if (this.phase !== "playing" || this.backpackOpen) return;
    this.audio.unlock();
    if (!this.touchControlsEnabled && document.pointerLockElement !== this.canvas) {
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
    if (this.phase !== "playing" || this.backpackOpen) return;
    const delta = e.deltaY > 0 ? 1 : -1;
    const next =
      (this.loadout.activeIndex + delta + this.loadout.slots.length) % this.loadout.slots.length;
    this.selectWeapon(next);
  };

  private readonly onContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
  };

  private readonly onPointerLockChange = (): void => {
    if (
      this.phase === "playing" &&
      !this.backpackOpen &&
      !this.touchControlsEnabled &&
      document.pointerLockElement !== this.canvas
    ) {
      this.pause();
    }
  };

  private selectWeapon(index: number): void {
    if (switchWeapon(this.loadout, index)) {
      this.renderer.setActiveWeaponVisual(getActiveWeaponSlot(this.loadout).config.category);
      if (this.onlineMode) {
        this.networkClient.sendWeaponSwitch({ slotIndex: index });
      }
      this.audio.playReload();
      this.emitSnapshot();
    }
  }

  private handleInteract(): void {
    if (this.onlineMode) {
      this.networkClient.sendInteract();
      this.audio.playReload();
      return;
    }
    if (this.activeVehicle) {
      // Exit vehicle to the left side
      const v = this.activeVehicle;
      v.driverId = null;
      this.activeVehicle = null;
      const exitX = v.position.x - Math.cos(v.yaw) * 2.3;
      const exitZ = v.position.z + Math.sin(v.yaw) * 2.3;
      this.player.position = {
        x: exitX,
        y: this.terrain.getWalkableGroundY(exitX, exitZ),
        z: exitZ,
      };
      this.renderer.setPlayerBodyVisible(this.cameraManager.getMode() === "tps");
      this.emitSnapshot();
      return;
    }

    // Priority 1: Enter nearby vehicle
    const nearestVeh = findNearestVehicle(this.player.position, this.vehicles);
    if (nearestVeh && !nearestVeh.driverId) {
      nearestVeh.driverId = this.player.id;
      this.activeVehicle = nearestVeh;
      this.crouchToggle = false;
      this.proneToggle = false;
      this.cameraManager.setMode("tps");
      this.renderer.setPlayerBodyVisible(false);
      this.emitSnapshot();
      return;
    }

    // Priority 2: Pick up nearby loot
    this.tryPickupNearbyLoot();
  }

  private throwGrenade(kind: "frag" | "smoke"): void {
    if (kind === "frag") {
      if (this.inventory.fragGrenades <= 0) return;
      this.inventory.fragGrenades -= 1;
    } else {
      if (this.inventory.smokeGrenades <= 0) return;
      this.inventory.smokeGrenades -= 1;
    }

    const dir = getLookDirection(this.yaw, Math.max(-0.1, this.pitch + 0.12));
    const throwDist = 17;
    const landX = this.player.position.x + dir.x * throwDist;
    const landZ = this.player.position.z + dir.z * throwDist;
    const landPos = { x: landX, y: this.terrain.getWalkableGroundY(landX, landZ), z: landZ };

    if (kind === "smoke") {
      this.renderer.spawnSmokeCloud(landPos);
      this.audio.playReload();
    } else {
      this.renderer.spawnExplosion(landPos);
      this.audio.playShot("sniper_rifle");
      for (const bot of this.bots) {
        if (!bot.alive) continue;
        const dist = vec3Distance(bot.position, landPos);
        if (dist <= 9.5) {
          const blastDmg = Math.round(95 * (1 - dist / 10.5));
          const res = applyDamageWithArmor(bot, blastDmg);
          bot.hitFlashTimer = 0.2;
          if (res.killed) {
            this.kills += 1;
            this.hitMarkerKind = "kill";
            this.hitMarkerTimer = 0.3;
            this.pushKillFeed("You", bot.name, "Frag Grenade", false);
            if (this.getAliveBotsCount() === 0) {
              this.placement = 1;
              this.phase = "victory";
              if (document.pointerLockElement === this.canvas) {
                document.exitPointerLock();
              }
            }
          }
        }
      }
    }
    this.emitSnapshot();
  }

  private tryPickupNearbyLoot(): void {
    const nearest = findNearestLoot(this.player.position, this.lootItems);
    if (!nearest) return;
    const item = tryCollectLoot(this.player.position, nearest.id, this.lootItems);
    if (!item) return;

    if (item.kind === "medkit") {
      tryAddMedkit(this.inventory, item.amount);
    } else if (item.kind === "energy_drink") {
      tryAddEnergyDrink(this.inventory, item.amount);
    } else if (item.kind === "ammo") {
      getActiveWeaponSlot(this.loadout).reserveAmmo += item.amount;
    } else if (item.kind === "grenade") {
      this.inventory.fragGrenades += 1;
      this.inventory.smokeGrenades += 1;
    } else if (item.kind === "scope" && item.scope) {
      this.inventory.equippedScope = item.scope;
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

      // Smoothly return free-look offset to 0 when Alt is released
      const freeLookHeld = this.keys.has("AltLeft") || this.keys.has("AltRight");
      if (!freeLookHeld && Math.abs(this.freeLookYawOffset) > 0.001) {
        this.freeLookYawOffset *= Math.max(0, 1 - dtSeconds * 12);
        if (Math.abs(this.freeLookYawOffset) < 0.002) this.freeLookYawOffset = 0;
      }

      if (this.phase === "playing") {
        this.simLoop.advance(dtSeconds, (fixedDt) => {
          this.stepSimulation(fixedDt);
        });
      }

      const zone =
        this.onlineMode && this.onlineSafeZone ? this.onlineSafeZone : this.safeZone.getSnapshot();
      this.renderer.syncSafeZone(
        zone.currentCenterX,
        zone.currentCenterZ,
        zone.currentRadius,
        true,
      );
      this.renderer.syncLoot(this.lootItems, this.elapsedSeconds);
      this.renderer.syncVehicles(this.vehicles);
      this.renderer.syncParachute(this.player.deploymentState === "parachuting", {
        phase: this.player.parachute.phase,
        inflation: this.player.parachute.inflation,
        bankRad: this.player.parachute.bankRad,
        pitchRad: this.player.parachute.pitchRad,
        timeSeconds: this.elapsedSeconds,
      });
      const acPose = evaluateAircraftRoute(DEFAULT_SOLSTICE_AIRCRAFT_ROUTE, this.aircraftProgress);
      const distToAircraft = vec3Distance(this.player.position, acPose.position);
      const airdropStage = resolveAirdropStage(
        this.player.deploymentState,
        this.player.parachute.phase,
        this.aircraftProgress,
        DEFAULT_SOLSTICE_AIRCRAFT_ROUTE,
        this.jumpExitTimer,
      );
      this.audio.syncAirdropAudio(
        airdropStage,
        this.player.parachute.phase,
        distToAircraft,
        acPose.active,
      );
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
      const airbornePosture =
        this.player.deploymentState === "freefall" || this.player.deploymentState === "parachuting"
          ? {
              mode: this.player.deploymentState,
              bankRad: this.player.parachute.bankRad,
              diving: this.keys.has("ShiftLeft") || this.keys.has("ShiftRight"),
            }
          : undefined;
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
        airbornePosture,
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
      if (this.onlineMode) {
        const remotes = this.interpolator.sampleAll(nowMs);
        const mapped: TargetBotState[] = remotes.map((r) => ({
          id: asPlayerId(r.id),
          name: r.name,
          teamId: r.teamId === "alpha" ? "alpha" : "bravo",
          position: r.position,
          homePosition: r.position,
          patrolPhase: 0,
          patrolSpeed: r.speed,
          patrolRadius: 0,
          yaw: r.yaw,
          health: r.health,
          maxHealth: r.maxHealth,
          armor: r.armor,
          maxArmor: r.maxArmor,
          alive: r.alive,
          respawnTimer: 0,
          hitFlashTimer: r.hitFlash,
          fireCooldown: 0,
        }));
        this.renderer.syncBots(mapped);
      } else {
        this.renderer.syncBots(this.bots);
      }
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
    if (this.jumpExitTimer > 0) {
      this.jumpExitTimer = Math.max(0, this.jumpExitTimer - dtSeconds);
    }

    if (this.onlineMode) {
      this.stepOnlineSimulation(dtSeconds);
      return;
    }

    // Boost passive health regen & sprint multiplier
    stepBoostDecayAndHeal(this.inventory, this.player, dtSeconds);

    // Aircraft flight across 1.28 km Solstice Island using deterministic route
    if (this.aircraftProgress < 1) {
      this.aircraftProgress = Math.min(
        1,
        this.aircraftProgress + dtSeconds / DEFAULT_SOLSTICE_AIRCRAFT_ROUTE.durationSeconds,
      );
      const pose = evaluateAircraftRoute(DEFAULT_SOLSTICE_AIRCRAFT_ROUTE, this.aircraftProgress);
      this.renderer.syncAircraft(pose.position, pose.yaw, pose.active, dtSeconds, {
        rampOpen: pose.rampOpen,
        gearRetracted: true,
      });

      if (this.player.deploymentState === "aircraft") {
        this.player.position = {
          x: pose.position.x,
          y: pose.position.y - 2,
          z: pose.position.z,
        };
        if (pose.forceEject) {
          this.exitAircraftRearRamp();
        }
      }
    } else {
      this.renderer.syncAircraft({ x: 640, y: 145, z: 640 }, Math.PI * 0.25, false, dtSeconds);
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

    const kbZ =
      (this.keys.has("KeyW") || this.keys.has("ArrowUp") ? 1 : 0) -
      (this.keys.has("KeyS") || this.keys.has("ArrowDown") ? 1 : 0);
    const kbX =
      (this.keys.has("KeyD") || this.keys.has("ArrowRight") ? 1 : 0) -
      (this.keys.has("KeyA") || this.keys.has("ArrowLeft") ? 1 : 0);
    const moveZ = Math.max(-1, Math.min(1, kbZ + this.virtualMoveZ));
    const moveX = Math.max(-1, Math.min(1, kbX + this.virtualMoveX));

    if (this.activeVehicle) {
      stepVehiclePhysics(
        this.activeVehicle,
        { throttle: moveZ, steer: moveX, brake: this.keys.has("Space") },
        dtSeconds,
        this.arena.colliders,
        (x, z) => this.terrain.getWalkableGroundY(x, z),
      );
      this.player.position = { ...this.activeVehicle.position };
      this.player.yaw = this.activeVehicle.yaw;
      this.yaw = this.activeVehicle.yaw;
    } else {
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

      if (this.player.deploymentState === "ground" && !this.backpackOpen) {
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
          const outcome = resolveHitscanShot(
            eye,
            dir,
            shot.weapon,
            this.arena.colliders,
            this.bots,
          );
          this.renderer.spawnTracer(
            { x: eye.x, y: eye.y - 0.1, z: eye.z },
            outcome.endPoint,
            false,
          );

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
    }

    this.stepBots(dtSeconds);
  }

  private stepOnlineSimulation(dtSeconds: number): void {
    this.renderer.syncAircraft({ x: 120, y: 68, z: 120 }, Math.PI * 0.25, false);

    const kbZ =
      (this.keys.has("KeyW") || this.keys.has("ArrowUp") ? 1 : 0) -
      (this.keys.has("KeyS") || this.keys.has("ArrowDown") ? 1 : 0);
    const kbX =
      (this.keys.has("KeyD") || this.keys.has("ArrowRight") ? 1 : 0) -
      (this.keys.has("KeyA") || this.keys.has("ArrowLeft") ? 1 : 0);
    const moveZ = Math.max(-1, Math.min(1, kbZ + this.virtualMoveZ));
    const moveX = Math.max(-1, Math.min(1, kbX + this.virtualMoveX));

    if (this.keys.has("Space") && (this.proneToggle || this.crouchToggle)) {
      this.proneToggle = false;
      this.crouchToggle = false;
    }
    const sprintingKey = this.keys.has("ShiftLeft") || this.keys.has("ShiftRight");
    if (sprintingKey && moveZ > 0.1 && (this.crouchToggle || this.proneToggle)) {
      this.crouchToggle = false;
      this.proneToggle = false;
    }

    const input: PlayerInputCommand = {
      seq: 0,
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
    const seq = this.predictor.recordInput(input, dtSeconds);
    const sequencedInput: PlayerInputCommand = { ...input, seq };

    // Client-side prediction for zero-lag local movement
    stepPlayerMovement(
      this.player,
      sequencedInput,
      dtSeconds,
      DEFAULT_SIMULATION_CONFIG.movement,
      this.arena.colliders,
      (x, z) => this.terrain.getWalkableGroundY(x, z),
    );
    stepWeaponTimers(this.loadout, dtSeconds);

    // Send input command to authoritative game server
    this.networkClient.sendInput({
      seq,
      moveForward: moveZ,
      moveRight: moveX,
      yaw: this.yaw,
      pitch: this.pitch,
      jump: sequencedInput.jump,
      sprint: sequencedInput.sprint,
      crouch: sequencedInput.crouch,
      prone: sequencedInput.prone ?? false,
      aim: sequencedInput.aim,
      dtSeconds,
    });

    // Server-validated shooting: predict muzzle/recoil locally, server owns ammo/hit/damage
    if (this.player.alive && this.player.deploymentState === "ground" && !this.backpackOpen) {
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
        this.networkClient.sendReload();
      } else if (shot.fired) {
        this.shotsFired += 1;
        this.audio.playShot(shot.weapon.category);
        this.networkClient.sendShoot({
          seq,
          yaw: this.player.yaw,
          pitch: this.player.pitch,
          clientTimeMs: Date.now(),
        });
      }
    }
  }

  private exitAircraftRearRamp(): void {
    const pose = evaluateAircraftRoute(DEFAULT_SOLSTICE_AIRCRAFT_ROUTE, this.aircraftProgress);
    this.player.position = getRearRampExitPosition(pose.position, pose.yaw);
    this.player.velocity = {
      x: Math.sin(pose.yaw) * 8,
      y: -6,
      z: Math.cos(pose.yaw) * 8,
    };
    this.player.deploymentState = "freefall";
    this.player.parachute.phase = "FREEFALL";
    this.player.grounded = false;
    this.jumpExitTimer = 0.45;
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
      this.player.deploymentState === "ground" && !this.activeVehicle
        ? findNearestLoot(this.player.position, this.lootItems)
        : null;
    const nearbyVeh =
      this.player.deploymentState === "ground" && !this.activeVehicle
        ? findNearestVehicle(this.player.position, this.vehicles)
        : null;

    const rawDeg = (((this.yaw + this.freeLookYawOffset) * 180) / Math.PI) % 360;
    const headingDegrees = Math.round((rawDeg + 360) % 360);

    return {
      phase: this.phase,
      backpackOpen: this.backpackOpen,
      touchControlsEnabled: this.touchControlsEnabled,
      mapName: this.arena.name,
      mapHalfExtent: this.arena.halfExtent,
      health: Math.round(this.player.health),
      maxHealth: this.player.maxHealth,
      armor: this.player.armor,
      maxArmor: this.player.maxArmor,
      boostLevel: Math.round(this.inventory.boostLevel),
      helmetTier: this.inventory.helmetTier,
      vestTier: this.inventory.vestTier,
      equippedScope: this.inventory.equippedScope,
      medkits: this.inventory.medkits,
      energyDrinks: this.inventory.energyDrinks,
      fragGrenades: this.inventory.fragGrenades,
      smokeGrenades: this.inventory.smokeGrenades,
      alive: this.player.alive,
      deploymentState: this.player.deploymentState,
      airdropStage: resolveAirdropStage(
        this.player.deploymentState,
        this.player.parachute.phase,
        this.aircraftProgress,
        DEFAULT_SOLSTICE_AIRCRAFT_ROUTE,
        this.jumpExitTimer,
      ),
      altitudeMeters: Math.max(0, Math.round(this.player.position.y - groundY)),
      verticalSpeedMps: Math.round(Math.abs(this.player.velocity.y)),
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
      aliveCount: this.onlineMode ? this.onlineAliveCount : aliveBots + (this.player.alive ? 1 : 0),
      totalContestants: this.onlineMode ? this.onlineTotalCount : this.bots.length + 1,
      placement: this.placement,
      outsideSafeZone:
        this.player.deploymentState === "ground" &&
        (this.onlineMode && this.onlineSafeZone
          ? Math.hypot(
              this.player.position.x - this.onlineSafeZone.currentCenterX,
              this.player.position.z - this.onlineSafeZone.currentCenterZ,
            ) > this.onlineSafeZone.currentRadius
          : !this.safeZone.isInside(this.player.position)),
      safeZone:
        this.onlineMode && this.onlineSafeZone ? this.onlineSafeZone : this.safeZone.getSnapshot(),
      nearbyLootLabel: nearbyLoot?.label ?? null,
      nearbyVehicleLabel: nearbyVeh?.label ?? null,
      inVehicle: this.activeVehicle !== null,
      vehicleLabel: this.activeVehicle?.label ?? null,
      vehicleSpeedKmh: this.activeVehicle
        ? Math.round(Math.abs(this.activeVehicle.speed) * 3.6)
        : 0,
      vehicleFuel: this.activeVehicle ? Math.round(this.activeVehicle.fuel) : 0,
      playerX: this.player.position.x,
      playerZ: this.player.position.z,
      playerYaw: this.player.yaw,
      headingDegrees,
      hitMarker: this.hitMarkerKind,
      damageFlash: this.damageFlash,
      fps: this.perf.getSnapshot().fps,
      killFeed: this.killFeed,
      onlineMode: this.onlineMode,
      onlineStatus: this.onlineStatus,
      onlineError: this.onlineError,
      onlineRoomId: this.onlineRoomId,
      onlinePlayerName: this.onlinePlayerName,
      onlineWinnerName: this.onlineWinnerName,
      pingMs: this.onlineMode ? this.networkClient.pingMs : 0,
    };
  }

  private emitSnapshot(): void {
    this.snapshot = this.buildSnapshot();
    for (const listener of this.listeners) {
      listener();
    }
  }
}
