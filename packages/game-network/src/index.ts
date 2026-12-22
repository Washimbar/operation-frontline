import { Client, type Room } from "@colyseus/sdk";
import { DEFAULT_MOVEMENT_CONFIG, type MovementConfig } from "@frontline/game-config";
import type { Aabb } from "@frontline/game-physics";
import {
  type PlayerInputCommand,
  type PlayerState,
  stepPlayerMovement,
} from "@frontline/game-player";
import {
  CLIENT_MSG,
  type ClientDeployMessage,
  type ClientHealMessage,
  type ClientInputMessage,
  type ClientShootMessage,
  type ClientWeaponSwitchMessage,
  type DamageTakenEvent,
  type KillEvent,
  type MatchEvent,
  type MatchRoomState,
  type PlayerNetState,
  type PlayerSnapshot,
  type PongEvent,
  type RoomJoinOptions,
  SERVER_MSG,
  type ShotResultEvent,
} from "@frontline/game-protocol";
import type { Vec3Like, WeaponCategory } from "@frontline/shared-types";

export interface TimedRemoteSample {
  readonly timeMs: number;
  readonly snapshot: PlayerSnapshot;
}

export interface InterpolatedRemotePlayer {
  readonly id: string;
  readonly name: string;
  readonly teamId: string;
  readonly isBot: boolean;
  readonly position: Vec3Like;
  readonly yaw: number;
  readonly pitch: number;
  readonly health: number;
  readonly maxHealth: number;
  readonly armor: number;
  readonly maxArmor: number;
  readonly alive: boolean;
  readonly crouching: boolean;
  readonly prone: boolean;
  readonly sprinting: boolean;
  readonly weaponCategory: WeaponCategory;
  readonly hitFlash: number;
  readonly speed: number;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpAngle(a: number, b: number, t: number): number {
  const diff = Math.atan2(Math.sin(b - a), Math.cos(b - a));
  return a + diff * t;
}

/**
 * Buffers timestamped authoritative remote player states and smoothly interpolates
 * positions and headings with a configurable render delay (default 100 ms).
 */
export class RemotePlayerInterpolator {
  private readonly buffers = new Map<string, TimedRemoteSample[]>();
  private readonly renderDelayMs: number;
  private readonly maxBufferLength = 24;

  constructor(renderDelayMs = 100) {
    this.renderDelayMs = renderDelayMs;
  }

  pushSnapshot(snapshot: PlayerSnapshot, receivedAtMs: number): void {
    let list = this.buffers.get(snapshot.id);
    if (!list) {
      list = [];
      this.buffers.set(snapshot.id, list);
    }
    const last = list[list.length - 1];
    if (last && receivedAtMs <= last.timeMs) {
      list[list.length - 1] = { timeMs: last.timeMs, snapshot };
    } else {
      list.push({ timeMs: receivedAtMs, snapshot });
      if (list.length > this.maxBufferLength) {
        list.shift();
      }
    }
  }

  removePlayer(id: string): void {
    this.buffers.delete(id);
  }

  pruneExcept(activeIds: ReadonlySet<string>): void {
    for (const id of this.buffers.keys()) {
      if (!activeIds.has(id)) {
        this.buffers.delete(id);
      }
    }
  }

  clear(): void {
    this.buffers.clear();
  }

  sampleAll(nowMs: number): InterpolatedRemotePlayer[] {
    const renderTime = nowMs - this.renderDelayMs;
    const result: InterpolatedRemotePlayer[] = [];

    for (const list of this.buffers.values()) {
      if (list.length === 0) continue;
      const latest = list[list.length - 1];
      if (!latest) continue;

      let prev = list[0];
      let next = latest;
      for (let i = 0; i < list.length - 1; i += 1) {
        const a = list[i];
        const b = list[i + 1];
        if (a && b && a.timeMs <= renderTime && renderTime <= b.timeMs) {
          prev = a;
          next = b;
          break;
        }
      }

      let x = latest.snapshot.x;
      let y = latest.snapshot.y;
      let z = latest.snapshot.z;
      let yaw = latest.snapshot.yaw;
      let pitch = latest.snapshot.pitch;
      const ref = latest.snapshot;

      if (prev && prev !== next && next.timeMs > prev.timeMs && renderTime <= next.timeMs) {
        const t = Math.max(
          0,
          Math.min(1, (renderTime - prev.timeMs) / (next.timeMs - prev.timeMs)),
        );
        x = lerp(prev.snapshot.x, next.snapshot.x, t);
        y = lerp(prev.snapshot.y, next.snapshot.y, t);
        z = lerp(prev.snapshot.z, next.snapshot.z, t);
        yaw = lerpAngle(prev.snapshot.yaw, next.snapshot.yaw, t);
        pitch = lerp(prev.snapshot.pitch, next.snapshot.pitch, t);
      } else if (renderTime > latest.timeMs) {
        // Short bounded extrapolation up to 150 ms to mask minor packet jitter
        const extraSec = Math.min(0.15, (renderTime - latest.timeMs) / 1000);
        x += ref.vx * extraSec;
        y += ref.vy * extraSec;
        z += ref.vz * extraSec;
      }

      const speed = Math.hypot(ref.vx, ref.vz);
      result.push({
        id: ref.id,
        name: ref.name,
        teamId: ref.teamId,
        isBot: ref.isBot,
        position: { x, y, z },
        yaw,
        pitch,
        health: ref.health,
        maxHealth: ref.maxHealth,
        armor: ref.armor,
        maxArmor: ref.maxArmor,
        alive: ref.alive,
        crouching: ref.crouching,
        prone: ref.prone,
        sprinting: ref.sprinting,
        weaponCategory: ref.weaponCategory,
        hitFlash: ref.hitFlash,
        speed,
      });
    }

    return result;
  }
}

export interface PendingInputEntry {
  readonly seq: number;
  readonly command: PlayerInputCommand;
  readonly dtSeconds: number;
}

export interface ReconciliationStats {
  readonly pendingCount: number;
  readonly correctionsApplied: number;
  readonly lastErrorMeters: number;
}

/**
 * Manages sequenced client-side movement prediction and deterministic server reconciliation.
 */
export class ClientPredictor {
  private nextSeq = 1;
  private readonly pending: PendingInputEntry[] = [];
  private correctionsApplied = 0;
  private lastErrorMeters = 0;
  private readonly maxPending = 90;

  recordInput(command: PlayerInputCommand, dtSeconds: number): number {
    const seq = this.nextSeq++;
    this.pending.push({ seq, command, dtSeconds });
    if (this.pending.length > this.maxPending) {
      this.pending.shift();
    }
    return seq;
  }

  reconcile(
    localPlayer: PlayerState,
    authPos: Vec3Like,
    authVel: Vec3Like,
    authGrounded: boolean,
    lastProcessedSeq: number,
    colliders: readonly Aabb[],
    getGroundHeight?: (x: number, z: number) => number,
    movementConfig: MovementConfig = DEFAULT_MOVEMENT_CONFIG,
  ): void {
    while (this.pending.length > 0 && (this.pending[0]?.seq ?? 0) <= lastProcessedSeq) {
      this.pending.shift();
    }

    const replayState: PlayerState = {
      ...localPlayer,
      position: { ...authPos },
      velocity: { ...authVel },
      grounded: authGrounded,
    };

    for (const entry of this.pending) {
      stepPlayerMovement(
        replayState,
        entry.command,
        entry.dtSeconds,
        movementConfig,
        colliders,
        getGroundHeight,
      );
    }

    const dx = replayState.position.x - localPlayer.position.x;
    const dy = replayState.position.y - localPlayer.position.y;
    const dz = replayState.position.z - localPlayer.position.z;
    const error = Math.hypot(dx, dy, dz);
    this.lastErrorMeters = error;

    if (error < 0.04) {
      return;
    }

    this.correctionsApplied += 1;
    if (error > 2.2) {
      // Hard snap on large divergence (teleport, spawn, vehicle exit)
      localPlayer.position = { ...replayState.position };
      localPlayer.velocity = { ...replayState.velocity };
      localPlayer.grounded = replayState.grounded;
    } else {
      // Smooth exponential pull toward authoritative state to avoid visual jitter
      const blend = 0.35;
      localPlayer.position = {
        x: localPlayer.position.x + dx * blend,
        y: localPlayer.position.y + dy * blend,
        z: localPlayer.position.z + dz * blend,
      };
      localPlayer.velocity = { ...replayState.velocity };
      localPlayer.grounded = replayState.grounded;
    }
  }

  reset(): void {
    this.pending.length = 0;
    this.nextSeq = 1;
    this.lastErrorMeters = 0;
  }

  getStats(): ReconciliationStats {
    return {
      pendingCount: this.pending.length,
      correctionsApplied: this.correctionsApplied,
      lastErrorMeters: this.lastErrorMeters,
    };
  }
}

export function extractPlayerSnapshot(p: PlayerNetState): PlayerSnapshot {
  const cat =
    p.weaponCategory === "pistol" || p.weaponCategory === "sniper_rifle"
      ? p.weaponCategory
      : "assault_rifle";
  return {
    id: p.id,
    name: p.name,
    teamId: p.teamId,
    isBot: p.isBot,
    x: p.x,
    y: p.y,
    z: p.z,
    vx: p.vx,
    vy: p.vy,
    vz: p.vz,
    yaw: p.yaw,
    pitch: p.pitch,
    health: p.health,
    maxHealth: p.maxHealth,
    armor: p.armor,
    maxArmor: p.maxArmor,
    alive: p.alive,
    grounded: p.grounded,
    crouching: p.crouching,
    prone: p.prone,
    sprinting: p.sprinting,
    aiming: p.aiming,
    reloading: p.reloading,
    weaponIndex: p.weaponIndex,
    weaponCategory: cat,
    ammoInMag: p.ammoInMag,
    reserveAmmo: p.reserveAmmo,
    kills: p.kills,
    deaths: p.deaths,
    placement: p.placement,
    lastProcessedSeq: p.lastProcessedSeq,
    deploymentState: p.deploymentState,
    hitFlash: p.hitFlash,
    medkits: p.medkits,
    energyDrinks: p.energyDrinks,
    boostLevel: p.boostLevel,
  };
}

export interface RoomStateView {
  readonly matchId: string;
  readonly mode: string;
  readonly mapName: string;
  readonly mapHalfExtent: number;
  readonly phase: string;
  readonly tick: number;
  readonly elapsedSeconds: number;
  readonly aliveCount: number;
  readonly totalPlayers: number;
  readonly winnerId: string;
  readonly winnerName: string;
  readonly safeZone: {
    readonly phaseIndex: number;
    readonly totalPhases: number;
    readonly stage: "waiting" | "shrinking" | "closed";
    readonly timerSeconds: number;
    readonly currentCenterX: number;
    readonly currentCenterZ: number;
    readonly currentRadius: number;
    readonly targetCenterX: number;
    readonly targetCenterZ: number;
    readonly targetRadius: number;
    readonly damagePerSecond: number;
  };
  readonly players: readonly PlayerSnapshot[];
  readonly loot: readonly {
    readonly id: string;
    readonly kind: string;
    readonly label: string;
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly collected: boolean;
  }[];
}

export interface MultiplayerClientHandlers {
  onStateChange?(state: RoomStateView): void;
  onShotResult?(event: ShotResultEvent): void;
  onKillEvent?(event: KillEvent): void;
  onDamageTaken?(event: DamageTakenEvent): void;
  onMatchEvent?(event: MatchEvent): void;
  onDisconnected?(code: number): void;
}

export class MultiplayerClient {
  private room: Room<MatchRoomState> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private rttMs = 0;

  get sessionId(): string | null {
    return this.room?.sessionId ?? null;
  }

  get connected(): boolean {
    return this.room !== null;
  }

  get pingMs(): number {
    return this.rttMs;
  }

  async connect(
    endpoint: string,
    options: Partial<RoomJoinOptions>,
    handlers: MultiplayerClientHandlers,
    roomName = "battle_royale",
  ): Promise<string> {
    await this.disconnect();

    const client = new Client(endpoint);
    const room = await client.joinOrCreate<MatchRoomState>(roomName, options);
    this.room = room;

    room.onStateChange((rawState) => {
      const players: PlayerSnapshot[] = [];
      rawState.players.forEach((p) => {
        players.push(extractPlayerSnapshot(p));
      });
      const loot: RoomStateView["loot"][number][] = [];
      rawState.loot.forEach((item) => {
        loot.push({
          id: item.id,
          kind: item.kind,
          label: item.label,
          x: item.x,
          y: item.y,
          z: item.z,
          collected: item.collected,
        });
      });

      const sz = rawState.safeZone;
      const stage = sz.stage === "shrinking" || sz.stage === "closed" ? sz.stage : "waiting";

      handlers.onStateChange?.({
        matchId: rawState.matchId,
        mode: rawState.mode,
        mapName: rawState.mapName,
        mapHalfExtent: rawState.mapHalfExtent,
        phase: rawState.phase,
        tick: rawState.tick,
        elapsedSeconds: rawState.elapsedSeconds,
        aliveCount: rawState.aliveCount,
        totalPlayers: rawState.totalPlayers,
        winnerId: rawState.winnerId,
        winnerName: rawState.winnerName,
        safeZone: {
          phaseIndex: sz.phaseIndex,
          totalPhases: sz.totalPhases,
          stage,
          timerSeconds: sz.timerSeconds,
          currentCenterX: sz.currentCenterX,
          currentCenterZ: sz.currentCenterZ,
          currentRadius: sz.currentRadius,
          targetCenterX: sz.targetCenterX,
          targetCenterZ: sz.targetCenterZ,
          targetRadius: sz.targetRadius,
          damagePerSecond: sz.damagePerSecond,
        },
        players,
        loot,
      });
    });

    room.onMessage<ShotResultEvent>(SERVER_MSG.SHOT_RESULT, (msg) => {
      handlers.onShotResult?.(msg);
    });
    room.onMessage<KillEvent>(SERVER_MSG.KILL_EVENT, (msg) => {
      handlers.onKillEvent?.(msg);
    });
    room.onMessage<DamageTakenEvent>(SERVER_MSG.DAMAGE_TAKEN, (msg) => {
      handlers.onDamageTaken?.(msg);
    });
    room.onMessage<MatchEvent>(SERVER_MSG.MATCH_EVENT, (msg) => {
      handlers.onMatchEvent?.(msg);
    });
    room.onMessage<PongEvent>(SERVER_MSG.PONG, (msg) => {
      this.rttMs = Math.max(1, Math.round(Date.now() - msg.clientTimeMs));
    });
    room.onLeave((code) => {
      this.clearPingTimer();
      this.room = null;
      handlers.onDisconnected?.(code);
    });

    this.pingTimer = setInterval(() => {
      if (this.room) {
        this.room.send(CLIENT_MSG.PING, { clientTimeMs: Date.now() });
      }
    }, 2000);
    room.send(CLIENT_MSG.PING, { clientTimeMs: Date.now() });

    return room.sessionId;
  }

  sendInput(input: ClientInputMessage): void {
    this.room?.send(CLIENT_MSG.INPUT, input);
  }

  sendShoot(shoot: ClientShootMessage): void {
    this.room?.send(CLIENT_MSG.SHOOT, shoot);
  }

  sendReload(): void {
    this.room?.send(CLIENT_MSG.RELOAD, {});
  }

  sendWeaponSwitch(msg: ClientWeaponSwitchMessage): void {
    this.room?.send(CLIENT_MSG.WEAPON_SWITCH, msg);
  }

  sendInteract(): void {
    this.room?.send(CLIENT_MSG.INTERACT, {});
  }

  sendHeal(msg: ClientHealMessage): void {
    this.room?.send(CLIENT_MSG.HEAL, msg);
  }

  sendDeploy(msg: ClientDeployMessage): void {
    this.room?.send(CLIENT_MSG.DEPLOY, msg);
  }

  async disconnect(): Promise<void> {
    this.clearPingTimer();
    const active = this.room;
    this.room = null;
    if (active) {
      try {
        await active.leave(true);
      } catch {
        // Ignore already-closed room teardown errors
      }
    }
  }

  private clearPingTimer(): void {
    if (this.pingTimer !== null) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }
}
