import { TacticalAudioEngine } from "@frontline/game-audio";
import { CameraManager, type CameraMode } from "@frontline/game-camera";
import { applyDamageWithArmor, resolveHitscanShot } from "@frontline/game-combat";
import { DEFAULT_SIMULATION_CONFIG, DEFAULT_WEAPONS } from "@frontline/game-config";
import { FixedTimestepLoop, SeededRng, vec3Distance, vec3Normalize } from "@frontline/game-core";
import {
  type ArenaDefinition,
  type TargetBotState,
  createOutpostArena,
} from "@frontline/game-entities";
import { raycastWorld } from "@frontline/game-physics";
import {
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
  readonly phase: "menu" | "playing" | "paused";
  readonly mapName: string;
  readonly health: number;
  readonly maxHealth: number;
  readonly armor: number;
  readonly maxArmor: number;
  readonly alive: boolean;
  readonly respawnSeconds: number;
  readonly crouching: boolean;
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
  readonly deaths: number;
  readonly shotsFired: number;
  readonly shotsHit: number;
  readonly alphaScore: number;
  readonly bravoScore: number;
  readonly hitMarker: "none" | "hit" | "kill";
  readonly damageFlash: number;
  readonly fps: number;
  readonly killFeed: readonly KillFeedItem[];
}

const BOT_NAMES = [
  "Bravo-Vanguard",
  "Bravo-Specter",
  "Bravo-Reaper",
  "Bravo-Nomad",
  "Bravo-Cipher",
  "Bravo-Striker",
] as const;

export class GameClient {
  private readonly canvas: HTMLCanvasElement;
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
  private loadout: LoadoutState;
  private bots: TargetBotState[] = [];
  private phase: "menu" | "playing" | "paused" = "menu";
  private seq = 0;
  private yaw = 0;
  private pitch = 0;

  private readonly keys = new Set<string>();
  private firePressed = false;
  private aimPressed = false;

  private kills = 0;
  private deaths = 0;
  private shotsFired = 0;
  private shotsHit = 0;
  private alphaScore = 0;
  private bravoScore = 0;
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
    this.arena = createOutpostArena();
    const { engine } = createBabylonEngine(canvas, "high");
    this.engineDispose = () => {
      engine.dispose();
    };
    this.renderer = new TacticalArenaRenderer(engine, this.arena, "high");

    this.player = createPlayerState(asPlayerId("local-player"), "alpha", this.arena.playerSpawn);
    this.loadout = createLoadoutState(DEFAULT_WEAPONS);
    this.bots = this.spawnInitialBots();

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
    this.renderer.setPlayerBodyVisible(false);
    this.renderer.syncBots(this.bots);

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

  setCameraMode(mode: CameraMode): void {
    this.cameraManager.setMode(mode);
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
    this.player = createPlayerState(asPlayerId("local-player"), "alpha", this.arena.playerSpawn);
    this.loadout = createLoadoutState(DEFAULT_WEAPONS);
    this.renderer.setActiveWeaponVisual(getActiveWeaponSlot(this.loadout).config.category);
    this.bots = this.spawnInitialBots();
    this.yaw = 0;
    this.pitch = 0;
    this.kills = 0;
    this.deaths = 0;
    this.shotsFired = 0;
    this.shotsHit = 0;
    this.alphaScore = 0;
    this.bravoScore = 0;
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
      id: asPlayerId(`bot-${idx + 1}`),
      name: BOT_NAMES[idx] ?? `Bravo-${idx + 1}`,
      teamId: "bravo",
      position: { ...spawn },
      homePosition: { ...spawn },
      patrolPhase: idx * 1.1,
      patrolSpeed: 0.9 + (idx % 3) * 0.25,
      patrolRadius: idx === 2 ? 1.8 : 3.2,
      yaw: Math.PI,
      health: 100,
      maxHealth: 100,
      armor: 50,
      maxArmor: 50,
      alive: true,
      respawnTimer: 0,
      hitFlashTimer: 0,
      fireCooldown: 1.5 + idx * 0.4,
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

    if (e.code === "KeyV") {
      this.toggleCameraMode();
    } else if (e.code === "KeyR") {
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
      this.perf.recordFrame(deltaMs);

      if (this.phase === "playing") {
        this.simLoop.advance(dtSeconds, (fixedDt) => {
          this.stepSimulation(fixedDt);
        });
      }

      this.renderer.stepEffects(dtSeconds);
      this.cameraManager.update(dtSeconds);

      const eye = getPlayerEyePosition(this.player, DEFAULT_SIMULATION_CONFIG.movement);
      this.renderer.syncPlayerBody(this.player.position, this.player.yaw, this.player.crouching);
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

    // Player respawn
    if (!this.player.alive) {
      this.player.respawnTimer -= dtSeconds;
      if (this.player.respawnTimer <= 0) {
        this.player = createPlayerState(
          asPlayerId("local-player"),
          "alpha",
          this.arena.playerSpawn,
        );
        this.loadout = createLoadoutState(DEFAULT_WEAPONS);
        this.renderer.setActiveWeaponVisual(getActiveWeaponSlot(this.loadout).config.category);
        this.yaw = 0;
        this.pitch = 0;
      }
    } else {
      const moveZ =
        (this.keys.has("KeyW") || this.keys.has("ArrowUp") ? 1 : 0) -
        (this.keys.has("KeyS") || this.keys.has("ArrowDown") ? 1 : 0);
      const moveX =
        (this.keys.has("KeyD") || this.keys.has("ArrowRight") ? 1 : 0) -
        (this.keys.has("KeyA") || this.keys.has("ArrowLeft") ? 1 : 0);

      this.seq += 1;
      const input: PlayerInputCommand = {
        seq: this.seq,
        moveX,
        moveZ,
        yaw: this.yaw,
        pitch: this.pitch,
        jump: this.keys.has("Space"),
        sprint: this.keys.has("ShiftLeft") || this.keys.has("ShiftRight"),
        crouch: this.keys.has("KeyC") || this.keys.has("ControlLeft"),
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
      );

      stepWeaponTimers(this.loadout, dtSeconds);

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
            this.alphaScore += 1;
            this.pushKillFeed(
              "You",
              outcome.hitTargetName ?? "Target",
              shot.weapon.name,
              outcome.headshot,
            );
          }
          this.emitSnapshot();
        }
      }
    }

    this.stepBots(dtSeconds);
  }

  private stepBots(dtSeconds: number): void {
    const playerEye = getPlayerEyePosition(this.player, DEFAULT_SIMULATION_CONFIG.movement);

    for (const bot of this.bots) {
      if (bot.hitFlashTimer > 0) {
        bot.hitFlashTimer = Math.max(0, bot.hitFlashTimer - dtSeconds);
      }

      if (!bot.alive) {
        bot.respawnTimer -= dtSeconds;
        if (bot.respawnTimer <= 0) {
          bot.alive = true;
          bot.health = bot.maxHealth;
          bot.armor = bot.maxArmor;
          bot.position = { ...bot.homePosition };
          bot.fireCooldown = 1.6;
        }
        continue;
      }

      // Strafe patrol around home position
      bot.patrolPhase += dtSeconds * bot.patrolSpeed;
      bot.position = {
        x: bot.homePosition.x + Math.sin(bot.patrolPhase) * bot.patrolRadius,
        y: bot.homePosition.y,
        z: bot.homePosition.z,
      };

      // Face player
      const dx = this.player.position.x - bot.position.x;
      const dz = this.player.position.z - bot.position.z;
      bot.yaw = Math.atan2(dx, dz);

      // Tactical return fire when player is alive and in line of sight
      if (!this.player.alive) continue;
      bot.fireCooldown -= dtSeconds;
      if (bot.fireCooldown <= 0) {
        bot.fireCooldown = 1.35 + this.rng.nextFloat() * 1.1;
        const botEye = { x: bot.position.x, y: bot.position.y + 1.48, z: bot.position.z };
        const dist = vec3Distance(botEye, playerEye);
        if (dist > 40) continue;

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

        // 32% accuracy so combat is engaging without feeling unfair
        const hitsPlayer = this.rng.nextFloat() < 0.32;
        this.renderer.spawnTracer(
          botEye,
          hitsPlayer
            ? playerEye
            : {
                x: playerEye.x + (this.rng.nextFloat() - 0.5) * 1.8,
                y: playerEye.y + (this.rng.nextFloat() - 0.5) * 1.2,
                z: playerEye.z,
              },
          true,
        );

        if (hitsPlayer) {
          const dmg = applyDamageWithArmor(this.player, 12);
          this.damageFlash = 0.85;
          if (dmg.killed) {
            this.deaths += 1;
            this.bravoScore += 1;
            this.player.respawnTimer = 3.0;
            this.pushKillFeed(bot.name, "You", "Carbine", false);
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

    return {
      phase: this.phase,
      mapName: this.arena.name,
      health: this.player.health,
      maxHealth: this.player.maxHealth,
      armor: this.player.armor,
      maxArmor: this.player.maxArmor,
      alive: this.player.alive,
      respawnSeconds: Math.max(0, Math.ceil(this.player.respawnTimer)),
      crouching: this.player.crouching,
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
      deaths: this.deaths,
      shotsFired: this.shotsFired,
      shotsHit: this.shotsHit,
      alphaScore: this.alphaScore,
      bravoScore: this.bravoScore,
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
