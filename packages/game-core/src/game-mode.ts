import type { GameModeId, PlayerId, TeamId, Vec3Like } from "@frontline/shared-types";

export interface MatchEndResult {
  readonly winningTeam: TeamId | null;
  readonly reason: "score_limit" | "time_limit" | "forfeit";
}

export interface KillEvent {
  readonly killerId: PlayerId;
  readonly victimId: PlayerId;
  readonly weaponId: string;
  readonly tick: number;
}

export interface GameMode {
  readonly id: GameModeId;
  assignTeam(playerId: PlayerId, currentCounts: Readonly<Record<TeamId, number>>): TeamId;
  getSpawnPoint(teamId: TeamId, spawnPoints: readonly Vec3Like[]): Vec3Like;
  onPlayerJoin(playerId: PlayerId, teamId: TeamId): void;
  onPlayerLeave(playerId: PlayerId): void;
  onKill(event: KillEvent): void;
  onTick(dtSeconds: number): void;
  checkEndCondition(): MatchEndResult | null;
}
