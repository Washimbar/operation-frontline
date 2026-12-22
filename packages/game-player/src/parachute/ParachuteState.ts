export type ParachutePhase =
  "AIRCRAFT" | "FREEFALL" | "DEPLOYING" | "INFLATING" | "GLIDING" | "LANDING" | "LANDED";

export interface ParachuteFlightState {
  phase: ParachutePhase;
  stageTimer: number;
  inflation: number; // 0 = folded, 1 = fully inflated
  bankRad: number;
  pitchRad: number;
  flareActive: boolean;
}

export interface ParachuteWind {
  readonly x: number;
  readonly z: number;
}

export interface ParachutePhysicsConfig {
  readonly freefallGravity: number;
  readonly freefallTerminalSpeed: number;
  readonly freefallDiveSpeed: number;
  readonly autoDeployAltitude: number;
  readonly deployDurationSeconds: number;
  readonly inflateDurationSeconds: number;
  readonly glideDescentSpeed: number;
  readonly diveDescentSpeed: number;
  readonly brakeDescentSpeed: number;
  readonly glideForwardSpeed: number;
  readonly glideSteerSpeed: number;
  readonly flareAltitude: number;
  readonly wind: ParachuteWind;
}

export const DEFAULT_PARACHUTE_PHYSICS_CONFIG: ParachutePhysicsConfig = {
  freefallGravity: 18.5,
  freefallTerminalSpeed: 32,
  freefallDiveSpeed: 48,
  autoDeployAltitude: 38,
  deployDurationSeconds: 1.0, // 0.2s bag release + 0.5s unfold + 0.3s line tension
  inflateDurationSeconds: 1.2, // smooth aerodynamic deceleration
  glideDescentSpeed: 6.2,
  diveDescentSpeed: 10.5,
  brakeDescentSpeed: 3.4,
  glideForwardSpeed: 14.5,
  glideSteerSpeed: 11.0,
  flareAltitude: 7.5,
  wind: { x: 1.2, z: 0.6 },
};

export function createInitialParachuteState(): ParachuteFlightState {
  return {
    phase: "AIRCRAFT",
    stageTimer: 0,
    inflation: 0,
    bankRad: 0,
    pitchRad: 0,
    flareActive: false,
  };
}
