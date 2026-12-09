export const GAME_CONFIG_VERSION = "0.1.0";

export interface MovementConfig {
  readonly walkSpeed: number;
  readonly sprintSpeed: number;
  readonly crouchSpeed: number;
  readonly jumpVelocity: number;
  readonly gravity: number;
  readonly standingHeight: number;
  readonly crouchHeight: number;
  readonly capsuleRadius: number;
}

export interface SimulationConfig {
  readonly version: string;
  readonly tickRateHz: number;
  readonly patchRateHz: number;
  readonly maxFrameDeltaSeconds: number;
  readonly movement: MovementConfig;
}

export const DEFAULT_MOVEMENT_CONFIG: MovementConfig = {
  walkSpeed: 4.8,
  sprintSpeed: 7.2,
  crouchSpeed: 2.5,
  jumpVelocity: 5.5,
  gravity: 16.0,
  standingHeight: 1.8,
  crouchHeight: 1.15,
  capsuleRadius: 0.35,
};

export const DEFAULT_SIMULATION_CONFIG: SimulationConfig = {
  version: GAME_CONFIG_VERSION,
  tickRateHz: 30,
  patchRateHz: 20,
  maxFrameDeltaSeconds: 0.1,
  movement: DEFAULT_MOVEMENT_CONFIG,
};
