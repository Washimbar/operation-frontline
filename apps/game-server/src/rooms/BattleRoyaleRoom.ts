import { type Client, Room } from "@colyseus/core";
import {
  HITBOX_DAMAGE_MULTIPLIERS,
  type HitboxRegion,
  applyDamageWithArmor,
  buildCharacterHitboxes,
} from "@frontline/game-combat";
import {
  DEFAULT_MOVEMENT_CONFIG,
  DEFAULT_SIMULATION_CONFIG,
  DEFAULT_WEAPONS,
} from "@frontline/game-config";
import { SeededRng, vec3Add, vec3Distance, vec3Normalize, vec3Scale } from "@frontline/game-core";
import { type ArenaDefinition, createSolsticeIslandArena } from "@frontline/game-entities";
import {
  type PlayerInventoryState,
  createInitialInventory,
  getVestMaxArmor,
  stepBoostDecayAndHeal,
  tryAddEnergyDrink,
  tryAddMedkit,
  tryUseEnergyDrink,
  tryUseMedkit,
} from "@frontline/game-inventory";
import {
  type WorldLootItem,
  findNearestLoot,
  spawnWorldLoot,
  tryCollectLoot,
} from "@frontline/game-loot";
import { raycastAabb, raycastWorld } from "@frontline/game-physics";
import {
  DEFAULT_SOLSTICE_AIRCRAFT_ROUTE,
  type PlayerInputCommand,
  type PlayerState,
  createPlayerState,
  evaluateAircraftRoute,
  getLookDirection,
  getPlayerEyePosition,
  getRearRampExitPosition,
  stepPlayerMovement,
} from "@frontline/game-player";
import {
  AircraftNetState,
  CLIENT_MSG,
  ClientDeployMessageSchema,
  ClientHealMessageSchema,
  type ClientInputMessage,
  ClientInputMessageSchema,
  ClientPingMessageSchema,
  type ClientShootMessage,
  ClientShootMessageSchema,
  ClientWeaponSwitchMessageSchema,
  type DamageTakenEvent,
  type KillEvent,
  LootNetState,
  type MatchEvent,
  MatchRoomState,
  PlayerNetState,
  RoomJoinOptionsSchema,
  SERVER_MSG,
  SafeZoneNetState,
  type ShotResultEvent,
} from "@frontline/game-protocol";
import { SafeZoneController } from "@frontline/game-safe-zone";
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
import { type TeamId, type Vec3Like, asPlayerId } from "@frontline/shared-types";
import { jwtVerify } from "jose";

interface AuthoritativeContestant {
  readonly id: string;
  readonly name: string;
  readonly teamId: string;
  readonly isBot: boolean;
  readonly player: PlayerState;
  readonly loadout: LoadoutState;
  readonly inventory: PlayerInventoryState;
  latestInput: PlayerInputCommand;
  aiming: boolean;
  lastProcessedSeq: number;
  kills: number;
  deaths: number;
  placement: number;
  hitFlashTimer: number;
  botPatrolPhase: number;
  botFireCooldown: number;
  botHome: Vec3Like;
}

interface HistoricalPose {
  readonly position: Vec3Like;
  readonly stance: "standing" | "crouching" | "prone";
}

interface PositionSnapshotFrame {
  readonly timeMs: number;
  readonly poses: ReadonlyMap<string, HistoricalPose>;
}

const BOT_CALLSIGNS = [
  "Specter-01",
  "Vanguard-02",
  "Kestrel-03",
  "Nomad-04",
  "Warden-05",
  "Raptor-06",
  "Jackal-07",
  "Talon-08",
  "Viper-09",
  "Reaper-10",
  "Falcon-11",
] as const;

export interface BattleRoyaleRoomCreateOptions {
  readonly jwtSecret?: string;
  readonly fillBots?: number;
  readonly mode?: "battle_royale" | "tdm";
  readonly maxClients?: number;
}

export class BattleRoyaleRoom extends Room<{ state: MatchRoomState }> {
  private readonly terrain = new IslandTerrain();
  private readonly arena: ArenaDefinition;
  private readonly rng = new SeededRng(20260409);
  private safeZone: SafeZoneController;
  private readonly contestants = new Map<string, AuthoritativeContestant>();
  private readonly worldLoot: WorldLootItem[];
  private readonly positionHistory: PositionSnapshotFrame[] = [];
  private jwtSecret = "operation-frontline-dev-jwt-secret-change-in-prod";
  private desiredBots = 6;
  private matchResetCountdown = -1;
  private spawnCounter = 0;

  constructor() {
    super();
    this.arena = createSolsticeIslandArena(this.terrain);
    this.safeZone = new SafeZoneController(this.terrain.config.halfExtent, this.rng);
    this.worldLoot = spawnWorldLoot(
      this.rng,
      (x, z) => this.terrain.getHeightAt(x, z),
      (x, z) => this.terrain.isWater(x, z),
    );
  }

  override onCreate(options: BattleRoyaleRoomCreateOptions = {}): void {
    this.maxClients = options.maxClients ?? 32;
    if (options.jwtSecret) {
      this.jwtSecret = options.jwtSecret;
    }
    if (typeof options.fillBots === "number") {
      this.desiredBots = Math.max(0, Math.min(24, Math.floor(options.fillBots)));
    }

    const roomState = new MatchRoomState();
    roomState.matchId = this.roomId;
    roomState.mode = options.mode ?? "battle_royale";
    roomState.mapName = this.arena.name;
    roomState.mapHalfExtent = this.arena.halfExtent;
    roomState.phase = "playing";
    roomState.aircraft = new AircraftNetState();
    roomState.aircraft.active = true;
    roomState.aircraft.x = -460;
    roomState.aircraft.y = 145;
    roomState.aircraft.z = -460;
    roomState.aircraft.yaw = Math.PI * 0.25;
    roomState.safeZone = new SafeZoneNetState();
    this.state = roomState;

    for (const item of this.worldLoot) {
      const net = new LootNetState();
      net.id = item.id;
      net.kind = item.kind;
      net.label = item.label;
      net.x = item.position.x;
      net.y = item.position.y;
      net.z = item.position.z;
      net.collected = item.collected;
      this.state.loot.set(item.id, net);
    }

    this.registerMessageHandlers();
    this.spawnInitialBots();
    this.syncSafeZoneToState();
    this.recomputeCounts();

    const tickIntervalMs = 1000 / DEFAULT_SIMULATION_CONFIG.tickRateHz;
    this.setTimestep((deltaTimeMs) => {
      this.stepSimulation(Math.min(0.1, deltaTimeMs / 1000));
    }, tickIntervalMs);
  }

  override async onAuth(
    _client: Client,
    rawOptions: unknown,
  ): Promise<{ name: string; userId?: string; mode: "battle_royale" | "tdm"; fillBots: number }> {
    const parsed = RoomJoinOptionsSchema.safeParse(rawOptions ?? {});
    const opts = parsed.success
      ? parsed.data
      : { name: "Operator", mode: "battle_royale" as const, fillBots: this.desiredBots };

    if (opts.token) {
      try {
        const secretKey = new TextEncoder().encode(this.jwtSecret);
        const { payload } = await jwtVerify(opts.token, secretKey);
        const sub = typeof payload.sub === "string" ? payload.sub : undefined;
        const username =
          typeof payload.username === "string" && payload.username.length > 0
            ? payload.username
            : opts.name;
        return {
          name: username,
          ...(sub !== undefined ? { userId: sub } : {}),
          mode: opts.mode,
          fillBots: opts.fillBots,
        };
      } catch {
        // Fallback to guest name if token expired/invalid instead of hard-blocking casual play
      }
    }

    return { name: opts.name, mode: opts.mode, fillBots: opts.fillBots };
  }

  override onJoin(
    client: Client,
    _options?: unknown,
    auth?: { name?: string; userId?: string },
  ): void {
    const spawnPos = this.pickGroundSpawn();
    const teamId: TeamId = this.spawnCounter % 2 === 0 ? "alpha" : "bravo";
    const player = createPlayerState(asPlayerId(client.sessionId), teamId, spawnPos);
    player.deploymentState = "ground";
    player.armor = 50;

    const loadout = createLoadoutState(DEFAULT_WEAPONS);
    const inventory = createInitialInventory();
    const trimmedName = auth?.name?.trim();
    const name =
      trimmedName && trimmedName.length > 0
        ? trimmedName
        : `Operator-${client.sessionId.slice(0, 4)}`;

    const contestant: AuthoritativeContestant = {
      id: client.sessionId,
      name,
      teamId,
      isBot: false,
      player,
      loadout,
      inventory,
      latestInput: {
        seq: 0,
        moveX: 0,
        moveZ: 0,
        yaw: 0,
        pitch: 0,
        jump: false,
        sprint: false,
        crouch: false,
        prone: false,
        fire: false,
        aim: false,
        reload: false,
      },
      aiming: false,
      lastProcessedSeq: 0,
      kills: 0,
      deaths: 0,
      placement: 0,
      hitFlashTimer: 0,
      botPatrolPhase: 0,
      botFireCooldown: 0,
      botHome: { ...spawnPos },
    };

    this.contestants.set(client.sessionId, contestant);
    const net = new PlayerNetState();
    this.writeContestantToNet(contestant, net);
    this.state.players.set(client.sessionId, net);
    this.recomputeCounts();
  }

  override onLeave(client: Client): void {
    this.contestants.delete(client.sessionId);
    this.state.players.delete(client.sessionId);
    this.recomputeCounts();
  }

  private registerMessageHandlers(): void {
    this.onMessage(CLIENT_MSG.INPUT, (client, raw) => {
      const parsed = ClientInputMessageSchema.safeParse(raw);
      if (!parsed.success) return;
      this.handleInput(client.sessionId, parsed.data);
    });

    this.onMessage(CLIENT_MSG.SHOOT, (client, raw) => {
      const parsed = ClientShootMessageSchema.safeParse(raw);
      if (!parsed.success) return;
      this.handleShoot(client.sessionId, parsed.data);
    });

    this.onMessage(CLIENT_MSG.RELOAD, (client) => {
      const c = this.contestants.get(client.sessionId);
      if (!c?.player.alive) return;
      startReload(c.loadout);
    });

    this.onMessage(CLIENT_MSG.WEAPON_SWITCH, (client, raw) => {
      const parsed = ClientWeaponSwitchMessageSchema.safeParse(raw);
      if (!parsed.success) return;
      const c = this.contestants.get(client.sessionId);
      if (!c?.player.alive) return;
      switchWeapon(c.loadout, parsed.data.slotIndex);
    });

    this.onMessage(CLIENT_MSG.INTERACT, (client) => {
      this.handleInteract(client.sessionId);
    });

    this.onMessage(CLIENT_MSG.HEAL, (client, raw) => {
      const parsed = ClientHealMessageSchema.safeParse(raw);
      if (!parsed.success) return;
      const c = this.contestants.get(client.sessionId);
      if (!c?.player.alive) return;
      if (parsed.data.item === "medkit") {
        tryUseMedkit(c.inventory, c.player);
      } else {
        tryUseEnergyDrink(c.inventory);
      }
    });

    this.onMessage(CLIENT_MSG.DEPLOY, (client, raw) => {
      const parsed = ClientDeployMessageSchema.safeParse(raw);
      if (!parsed.success) return;
      const c = this.contestants.get(client.sessionId);
      if (!c?.player.alive) return;
      if (parsed.data.action === "instant_deploy") {
        const groundY = this.terrain.getHeightAt(c.player.position.x, c.player.position.z);
        c.player.position = { x: c.player.position.x, y: groundY, z: c.player.position.z };
        c.player.velocity = { x: 0, y: 0, z: 0 };
        c.player.grounded = true;
        c.player.deploymentState = "ground";
      } else if (
        parsed.data.action === "open_parachute" &&
        c.player.deploymentState === "freefall"
      ) {
        c.player.deploymentState = "parachuting";
      } else if (
        parsed.data.action === "jump_aircraft" &&
        c.player.deploymentState === "aircraft"
      ) {
        const pose = evaluateAircraftRoute(
          DEFAULT_SOLSTICE_AIRCRAFT_ROUTE,
          this.state.aircraft.progress,
        );
        c.player.position = getRearRampExitPosition(pose.position, pose.yaw);
        c.player.deploymentState = "freefall";
        c.player.parachute.phase = "FREEFALL";
        c.player.grounded = false;
      }
    });

    this.onMessage(CLIENT_MSG.PING, (client, raw) => {
      const parsed = ClientPingMessageSchema.safeParse(raw);
      if (!parsed.success) return;
      client.send(SERVER_MSG.PONG, {
        clientTimeMs: parsed.data.clientTimeMs,
        serverTimeMs: Date.now(),
      });
    });
  }

  private handleInput(sessionId: string, msg: ClientInputMessage): void {
    const c = this.contestants.get(sessionId);
    if (!c || msg.seq <= c.lastProcessedSeq) return;
    c.latestInput = {
      seq: msg.seq,
      moveX: msg.moveRight,
      moveZ: msg.moveForward,
      yaw: msg.yaw,
      pitch: msg.pitch,
      jump: msg.jump,
      sprint: msg.sprint,
      crouch: msg.crouch,
      prone: msg.prone,
      fire: false,
      aim: msg.aim,
      reload: false,
    };
    c.aiming = msg.aim;
    c.lastProcessedSeq = msg.seq;
  }

  private handleShoot(sessionId: string, msg: ClientShootMessage): void {
    const shooter = this.contestants.get(sessionId);
    if (!shooter?.player.alive || this.state.phase !== "playing") return;

    shooter.player.yaw = msg.yaw;
    shooter.player.pitch = msg.pitch;

    const moving = Math.hypot(shooter.player.velocity.x, shooter.player.velocity.z) > 0.3;
    shooter.loadout.triggerHeld = false;
    const shot = tryFireWeapon(shooter.loadout, true, shooter.aiming, moving, this.rng);
    if (!shot.fired) return;

    const slot = getActiveWeaponSlot(shooter.loadout);
    const origin = getPlayerEyePosition(shooter.player, DEFAULT_MOVEMENT_CONFIG);
    const direction = vec3Normalize(
      getLookDirection(msg.yaw + shot.spreadYawRad, msg.pitch + shot.spreadPitchRad),
    );
    const ray = { origin, direction };

    const worldHit = raycastWorld(ray, this.arena.colliders, slot.config.range);
    let maxDist = worldHit ? worldHit.distance : slot.config.range;
    let endPoint: Vec3Like = worldHit
      ? worldHit.point
      : vec3Add(origin, vec3Scale(direction, slot.config.range));

    // Bounded lag-compensation rewind (up to 250 ms) using authoritative position history
    const rewindMap = this.getLagCompensatedPoses(msg.clientTimeMs);

    let hitVictim: AuthoritativeContestant | null = null;
    let hitRegion: HitboxRegion | null = null;

    for (const candidate of this.contestants.values()) {
      if (candidate.id === shooter.id || !candidate.player.alive) continue;
      const hist = rewindMap?.get(candidate.id);
      const pos = hist?.position ?? candidate.player.position;
      const stance =
        hist?.stance ??
        (candidate.player.prone ? "prone" : candidate.player.crouching ? "crouching" : "standing");

      const hitboxes = buildCharacterHitboxes(candidate.id, pos, stance);
      for (const hb of hitboxes) {
        const hit = raycastAabb(ray, hb.box, maxDist);
        if (hit && hit.distance < maxDist) {
          maxDist = hit.distance;
          endPoint = hit.point;
          hitVictim = candidate;
          hitRegion = hb.region;
        }
      }
    }

    let damageDealt = 0;
    let headshot = false;
    let killed = false;

    if (hitVictim && hitRegion) {
      headshot = hitRegion === "head";
      const rawDamage = Math.round(slot.config.damage * HITBOX_DAMAGE_MULTIPLIERS[hitRegion]);
      const dmg = applyDamageWithArmor(hitVictim.player, rawDamage);
      damageDealt = dmg.healthDamage + dmg.armorDamage;
      killed = dmg.killed;
      hitVictim.hitFlashTimer = 0.16;

      const dmgEvent: DamageTakenEvent = {
        victimId: hitVictim.id,
        attackerId: shooter.id,
        healthDamage: dmg.healthDamage,
        armorDamage: dmg.armorDamage,
        remainingHealth: hitVictim.player.health,
        remainingArmor: hitVictim.player.armor,
      };
      this.broadcast(SERVER_MSG.DAMAGE_TAKEN, dmgEvent);

      if (killed) {
        this.recordElimination(shooter, hitVictim, slot.config.name, headshot);
      }
    }

    const shotEvent: ShotResultEvent = {
      shooterId: shooter.id,
      weaponCategory: slot.config.category,
      origin,
      endPoint,
      hitTargetId: hitVictim?.id ?? null,
      headshot,
      damageDealt,
      killed,
    };
    this.broadcast(SERVER_MSG.SHOT_RESULT, shotEvent);
  }

  private handleInteract(sessionId: string): void {
    const c = this.contestants.get(sessionId);
    if (!c?.player.alive) return;
    const nearest = findNearestLoot(c.player.position, this.worldLoot, 3.5);
    if (!nearest) return;
    const picked = tryCollectLoot(c.player.position, nearest.id, this.worldLoot, 3.5);
    if (!picked) return;

    const netLoot = this.state.loot.get(picked.id);
    if (netLoot) {
      netLoot.collected = true;
    }

    if (picked.kind === "medkit") {
      tryAddMedkit(c.inventory, 1);
    } else if (picked.kind === "energy_drink") {
      tryAddEnergyDrink(c.inventory, 1);
    } else if (picked.kind === "armor") {
      c.inventory.vestTier = Math.max(c.inventory.vestTier, picked.tier) as 0 | 1 | 2 | 3;
      const cap = getVestMaxArmor(c.inventory.vestTier);
      c.player.maxArmor = Math.max(c.player.maxArmor, cap);
      c.player.armor = Math.min(c.player.maxArmor, c.player.armor + picked.amount);
    } else if (picked.kind === "ammo") {
      const slot = getActiveWeaponSlot(c.loadout);
      slot.reserveAmmo += picked.amount;
    }
  }

  private spawnInitialBots(): void {
    const spawns = this.arena.botSpawns;
    for (let i = 0; i < this.desiredBots; i += 1) {
      const botId = `bot-${i + 1}`;
      const base = spawns[i % spawns.length] ?? { x: (i - 3) * 18, y: 0, z: -24 };
      const y = this.terrain.getHeightAt(base.x, base.z);
      const spawnPos = { x: base.x, y, z: base.z };
      const botTeam: TeamId = i % 2 === 0 ? "bravo" : "alpha";
      const player = createPlayerState(asPlayerId(botId), botTeam, spawnPos);
      player.deploymentState = "ground";
      player.armor = 35;

      const contestant: AuthoritativeContestant = {
        id: botId,
        name: BOT_CALLSIGNS[i % BOT_CALLSIGNS.length] ?? `Bot-${i + 1}`,
        teamId: botTeam,
        isBot: true,
        player,
        loadout: createLoadoutState(DEFAULT_WEAPONS),
        inventory: createInitialInventory(),
        latestInput: {
          seq: 0,
          moveX: 0,
          moveZ: 0,
          yaw: 0,
          pitch: 0,
          jump: false,
          sprint: false,
          crouch: false,
          prone: false,
          fire: false,
          aim: false,
          reload: false,
        },
        aiming: false,
        lastProcessedSeq: 0,
        kills: 0,
        deaths: 0,
        placement: 0,
        hitFlashTimer: 0,
        botPatrolPhase: i * 1.15,
        botFireCooldown: 2.0 + (i % 3) * 0.5,
        botHome: { ...spawnPos },
      };

      this.contestants.set(botId, contestant);
      const net = new PlayerNetState();
      this.writeContestantToNet(contestant, net);
      this.state.players.set(botId, net);
    }
  }

  private pickGroundSpawn(): Vec3Like {
    const idx = this.spawnCounter++;
    const angle = idx * 2.3999632; // Golden angle spread across central safe ring
    const radius = 14 + (idx % 5) * 9;
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;
    const y = this.terrain.getHeightAt(x, z);
    return { x, y, z };
  }

  private stepSimulation(dtSeconds: number): void {
    this.state.tick += 1;
    this.state.elapsedSeconds += dtSeconds;

    if (this.matchResetCountdown > 0) {
      this.matchResetCountdown -= dtSeconds;
      if (this.matchResetCountdown <= 0) {
        this.resetRound();
      }
      return;
    }

    this.safeZone.step(dtSeconds);
    const szSnap = this.safeZone.getSnapshot();
    this.syncSafeZoneToState();

    // Advance authoritative C-130 aircraft route deterministically for all clients
    if (this.state.aircraft.active) {
      const nextProgress = Math.min(
        1,
        this.state.aircraft.progress + dtSeconds / DEFAULT_SOLSTICE_AIRCRAFT_ROUTE.durationSeconds,
      );
      const pose = evaluateAircraftRoute(DEFAULT_SOLSTICE_AIRCRAFT_ROUTE, nextProgress);
      this.state.aircraft.progress = pose.progress;
      this.state.aircraft.active = pose.active;
      this.state.aircraft.x = pose.position.x;
      this.state.aircraft.y = pose.position.y;
      this.state.aircraft.z = pose.position.z;
      this.state.aircraft.yaw = pose.yaw;
      this.state.aircraft.rampOpen = pose.rampOpen;

      let passengers = 0;
      for (const c of this.contestants.values()) {
        if (c.player.alive && c.player.deploymentState === "aircraft") {
          passengers += 1;
          c.player.position = { x: pose.position.x, y: pose.position.y - 2, z: pose.position.z };
          if (pose.forceEject) {
            c.player.position = getRearRampExitPosition(pose.position, pose.yaw);
            c.player.deploymentState = "freefall";
            c.player.parachute.phase = "FREEFALL";
            c.player.grounded = false;
          }
        }
      }
      this.state.aircraft.passengersRemaining = passengers;
    }

    const getGroundHeight = (x: number, z: number): number => this.terrain.getHeightAt(x, z);

    for (const c of this.contestants.values()) {
      if (c.hitFlashTimer > 0) {
        c.hitFlashTimer = Math.max(0, c.hitFlashTimer - dtSeconds);
      }
      if (!c.player.alive) {
        const net = this.state.players.get(c.id);
        if (net) this.writeContestantToNet(c, net);
        continue;
      }

      stepWeaponTimers(c.loadout, dtSeconds);
      stepBoostDecayAndHeal(c.inventory, c.player, dtSeconds);

      if (c.isBot) {
        this.stepBot(c, dtSeconds, getGroundHeight);
      } else {
        stepPlayerMovement(
          c.player,
          c.latestInput,
          dtSeconds,
          DEFAULT_MOVEMENT_CONFIG,
          this.arena.colliders,
          getGroundHeight,
        );
      }

      // Blue-zone damage
      if (!this.safeZone.isInside(c.player.position) && szSnap.damagePerSecond > 0) {
        c.player.health = Math.max(0, c.player.health - szSnap.damagePerSecond * dtSeconds);
        if (c.player.health <= 0) {
          c.player.alive = false;
          this.recordElimination(null, c, "Safe Zone", false);
        }
      }

      const net = this.state.players.get(c.id);
      if (net) {
        this.writeContestantToNet(c, net);
      }
    }

    this.recordPositionSnapshot();
    this.recomputeCounts();
  }

  private stepBot(
    bot: AuthoritativeContestant,
    dtSeconds: number,
    getGroundHeight: (x: number, z: number) => number,
  ): void {
    bot.botPatrolPhase += dtSeconds * 0.55;
    // Steer gently back toward safe zone center if outside
    const sz = this.safeZone.getSnapshot();
    const distFromZone = Math.hypot(
      bot.player.position.x - sz.currentCenterX,
      bot.player.position.z - sz.currentCenterZ,
    );

    let targetX = bot.botHome.x + Math.cos(bot.botPatrolPhase) * 14;
    let targetZ = bot.botHome.z + Math.sin(bot.botPatrolPhase * 0.8) * 14;
    if (distFromZone > sz.currentRadius * 0.85) {
      targetX = sz.currentCenterX;
      targetZ = sz.currentCenterZ;
    }

    const dx = targetX - bot.player.position.x;
    const dz = targetZ - bot.player.position.z;
    const desiredYaw = Math.atan2(dx, dz);

    // Look for nearest rival within 36 m
    let nearestEnemy: AuthoritativeContestant | null = null;
    let nearestDist = 36;
    for (const other of this.contestants.values()) {
      if (other.id === bot.id || !other.player.alive) continue;
      const d = vec3Distance(bot.player.position, other.player.position);
      if (d < nearestDist) {
        nearestDist = d;
        nearestEnemy = other;
      }
    }

    const yaw = nearestEnemy
      ? Math.atan2(
          nearestEnemy.player.position.x - bot.player.position.x,
          nearestEnemy.player.position.z - bot.player.position.z,
        )
      : desiredYaw;

    stepPlayerMovement(
      bot.player,
      {
        seq: this.state.tick,
        moveX: nearestEnemy ? Math.sin(bot.botPatrolPhase * 2.1) * 0.45 : 0,
        moveZ: nearestEnemy && nearestDist < 12 ? 0 : 0.75,
        yaw,
        pitch: 0,
        jump: false,
        sprint: distFromZone > sz.currentRadius * 0.85,
        crouch: false,
        prone: false,
        fire: false,
        aim: Boolean(nearestEnemy),
        reload: false,
      },
      dtSeconds,
      DEFAULT_MOVEMENT_CONFIG,
      this.arena.colliders,
      getGroundHeight,
    );

    bot.botFireCooldown -= dtSeconds;
    if (nearestEnemy && bot.botFireCooldown <= 0) {
      bot.botFireCooldown = 1.15 + this.rng.nextFloat() * 0.6;
      const origin = getPlayerEyePosition(bot.player, DEFAULT_MOVEMENT_CONFIG);
      const targetPos = getPlayerEyePosition(nearestEnemy.player, DEFAULT_MOVEMENT_CONFIG);
      const toTarget = {
        x: targetPos.x - origin.x + (this.rng.nextFloat() - 0.5) * 0.9,
        y: targetPos.y - origin.y + (this.rng.nextFloat() - 0.5) * 0.5,
        z: targetPos.z - origin.z + (this.rng.nextFloat() - 0.5) * 0.9,
      };
      const horiz = Math.hypot(toTarget.x, toTarget.z);
      const aimPitch = Math.atan2(toTarget.y, Math.max(0.01, horiz));
      const aimYaw = Math.atan2(toTarget.x, toTarget.z);
      this.handleShoot(bot.id, { seq: this.state.tick, yaw: aimYaw, pitch: aimPitch });
    }
  }

  private recordElimination(
    killer: AuthoritativeContestant | null,
    victim: AuthoritativeContestant,
    weaponName: string,
    headshot: boolean,
  ): void {
    const aliveNow = [...this.contestants.values()].filter((c) => c.player.alive).length;
    victim.deaths += 1;
    victim.placement = aliveNow + 1;
    if (killer && killer.id !== victim.id) {
      killer.kills += 1;
    }

    const killEvent: KillEvent = {
      killerId: killer?.id ?? "zone",
      killerName: killer?.name ?? "Blue Zone",
      victimId: victim.id,
      victimName: victim.name,
      weaponName,
      headshot,
    };
    this.broadcast(SERVER_MSG.KILL_EVENT, killEvent);

    const remaining = [...this.contestants.values()].filter((c) => c.player.alive);
    if (this.contestants.size >= 2 && remaining.length <= 1 && this.state.phase === "playing") {
      const winner = remaining[0];
      this.state.phase = "ended";
      this.state.winnerId = winner?.id ?? "";
      this.state.winnerName = winner?.name ?? "Draw";
      if (winner) {
        winner.placement = 1;
      }
      const matchEvent: MatchEvent = {
        type: "winner",
        winnerId: this.state.winnerId,
        winnerName: this.state.winnerName,
        message: winner ? `${winner.name} wins Solstice Island!` : "Match ended.",
      };
      this.broadcast(SERVER_MSG.MATCH_EVENT, matchEvent);
      this.matchResetCountdown = 8.0;
    }
  }

  private resetRound(): void {
    this.matchResetCountdown = -1;
    this.state.phase = "playing";
    this.state.winnerId = "";
    this.state.winnerName = "";
    this.safeZone = new SafeZoneController(this.terrain.config.halfExtent, this.rng);
    this.syncSafeZoneToState();

    for (const item of this.worldLoot) {
      item.collected = false;
      const net = this.state.loot.get(item.id);
      if (net) net.collected = false;
    }

    for (const c of this.contestants.values()) {
      const pos = this.pickGroundSpawn();
      c.player.position = { ...pos };
      c.player.velocity = { x: 0, y: 0, z: 0 };
      c.player.health = c.player.maxHealth;
      c.player.armor = c.isBot ? 35 : 50;
      c.player.alive = true;
      c.player.crouching = false;
      c.player.prone = false;
      c.player.deploymentState = "ground";
      c.placement = 0;
      c.hitFlashTimer = 0;
      const freshLoadout = createLoadoutState(DEFAULT_WEAPONS);
      c.loadout.slots.splice(0, c.loadout.slots.length, ...freshLoadout.slots);
      c.loadout.activeIndex = 0;
      const net = this.state.players.get(c.id);
      if (net) this.writeContestantToNet(c, net);
    }

    this.recomputeCounts();
    const evt: MatchEvent = {
      type: "reset",
      message: "New Solstice Island match started!",
    };
    this.broadcast(SERVER_MSG.MATCH_EVENT, evt);
  }

  private recordPositionSnapshot(): void {
    const poses = new Map<string, HistoricalPose>();
    for (const c of this.contestants.values()) {
      poses.set(c.id, {
        position: { ...c.player.position },
        stance: c.player.prone ? "prone" : c.player.crouching ? "crouching" : "standing",
      });
    }
    this.positionHistory.push({ timeMs: Date.now(), poses });
    if (this.positionHistory.length > 20) {
      this.positionHistory.shift();
    }
  }

  private getLagCompensatedPoses(
    clientTimeMs?: number,
  ): ReadonlyMap<string, HistoricalPose> | null {
    if (clientTimeMs === undefined || this.positionHistory.length === 0) return null;
    const now = Date.now();
    const targetTime = Math.max(now - 250, Math.min(now, clientTimeMs));
    let best = this.positionHistory[this.positionHistory.length - 1];
    let bestDiff = Number.POSITIVE_INFINITY;
    for (const frame of this.positionHistory) {
      const diff = Math.abs(frame.timeMs - targetTime);
      if (diff < bestDiff) {
        bestDiff = diff;
        best = frame;
      }
    }
    return best?.poses ?? null;
  }

  private syncSafeZoneToState(): void {
    const snap = this.safeZone.getSnapshot();
    const sz = this.state.safeZone;
    sz.phaseIndex = snap.phaseIndex;
    sz.totalPhases = snap.totalPhases;
    sz.stage = snap.stage;
    sz.timerSeconds = snap.timerSeconds;
    sz.currentCenterX = snap.currentCenterX;
    sz.currentCenterZ = snap.currentCenterZ;
    sz.currentRadius = snap.currentRadius;
    sz.targetCenterX = snap.targetCenterX;
    sz.targetCenterZ = snap.targetCenterZ;
    sz.targetRadius = snap.targetRadius;
    sz.damagePerSecond = snap.damagePerSecond;
  }

  private recomputeCounts(): void {
    let alive = 0;
    for (const c of this.contestants.values()) {
      if (c.player.alive) alive += 1;
    }
    this.state.aliveCount = alive;
    this.state.totalPlayers = this.contestants.size;
  }

  private writeContestantToNet(c: AuthoritativeContestant, net: PlayerNetState): void {
    const slot = getActiveWeaponSlot(c.loadout);
    net.id = c.id;
    net.name = c.name;
    net.teamId = c.teamId;
    net.isBot = c.isBot;
    net.x = c.player.position.x;
    net.y = c.player.position.y;
    net.z = c.player.position.z;
    net.vx = c.player.velocity.x;
    net.vy = c.player.velocity.y;
    net.vz = c.player.velocity.z;
    net.yaw = c.player.yaw;
    net.pitch = c.player.pitch;
    net.health = c.player.health;
    net.maxHealth = c.player.maxHealth;
    net.armor = c.player.armor;
    net.maxArmor = c.player.maxArmor;
    net.alive = c.player.alive;
    net.grounded = c.player.grounded;
    net.crouching = c.player.crouching;
    net.prone = c.player.prone;
    net.sprinting = c.player.sprinting;
    net.aiming = c.aiming;
    net.reloading = c.loadout.reloading;
    net.weaponIndex = c.loadout.activeIndex;
    net.weaponCategory = slot.config.category;
    net.ammoInMag = slot.ammoInMag;
    net.reserveAmmo = slot.reserveAmmo;
    net.kills = c.kills;
    net.deaths = c.deaths;
    net.placement = c.placement;
    net.lastProcessedSeq = c.lastProcessedSeq;
    net.deploymentState = c.player.deploymentState;
    net.hitFlash = c.hitFlashTimer;
    net.medkits = c.inventory.medkits;
    net.energyDrinks = c.inventory.energyDrinks;
    net.boostLevel = c.inventory.boostLevel;
  }
}
