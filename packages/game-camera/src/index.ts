import { FreeCamera, type Scene, Vector3 } from "@babylonjs/core";
import type { MovementConfig } from "@frontline/game-config";
import { vec3Normalize } from "@frontline/game-core";
import { type Aabb, raycastWorld } from "@frontline/game-physics";
import { type PlayerState, getLookDirection, getPlayerEyePosition } from "@frontline/game-player";
import type { Vec3Like } from "@frontline/shared-types";

export type CameraMode = "fps" | "tps";

export interface CameraController {
  activate(): void;
  deactivate(): void;
  update(deltaTime: number): void;
  setSensitivity(value: number): void;
}

export interface CameraContext {
  readonly scene: Scene;
  readonly getPlayer: () => PlayerState;
  readonly getMovementConfig: () => MovementConfig;
  readonly getWorldColliders: () => readonly Aabb[];
  readonly getRecoilPitchRad: () => number;
  readonly getAdsFovRad: () => number;
  readonly getFreeLookYawOffset?: () => number;
  readonly isInVehicle?: () => boolean;
}

const DEFAULT_FOV_RAD = (74 * Math.PI) / 180;

export class FirstPersonCameraController implements CameraController {
  readonly camera: FreeCamera;
  private readonly ctx: CameraContext;
  private sensitivity = 0.0022;
  private active = false;

  constructor(ctx: CameraContext) {
    this.ctx = ctx;
    this.camera = new FreeCamera("fps-camera", new Vector3(0, 1.65, 0), ctx.scene);
    this.camera.minZ = 0.08;
    this.camera.maxZ = 1650;
    this.camera.fov = DEFAULT_FOV_RAD;
  }

  activate(): void {
    this.active = true;
    this.ctx.scene.activeCamera = this.camera;
    this.update(0.016);
  }

  deactivate(): void {
    this.active = false;
  }

  setSensitivity(value: number): void {
    this.sensitivity = Math.max(0.0004, Math.min(0.01, value));
  }

  getSensitivity(): number {
    return this.sensitivity;
  }

  update(deltaTime: number): void {
    if (!this.active) return;
    const player = this.ctx.getPlayer();
    const eye = getPlayerEyePosition(player, this.ctx.getMovementConfig());
    const recoil = this.ctx.getRecoilPitchRad();
    const dir = getLookDirection(player.yaw, player.pitch + recoil);

    this.camera.position.set(eye.x, eye.y, eye.z);
    this.camera.setTarget(new Vector3(eye.x + dir.x * 10, eye.y + dir.y * 10, eye.z + dir.z * 10));

    const targetFov = player.aiming ? this.ctx.getAdsFovRad() : DEFAULT_FOV_RAD;
    const blend = Math.min(1, deltaTime * 14);
    this.camera.fov += (targetFov - this.camera.fov) * blend;
  }
}

export class ThirdPersonCameraController implements CameraController {
  readonly camera: FreeCamera;
  private readonly ctx: CameraContext;
  private sensitivity = 0.0022;
  private active = false;
  private currentPos: Vec3Like = { x: 0, y: 2.2, z: -3.5 };

  constructor(ctx: CameraContext) {
    this.ctx = ctx;
    this.camera = new FreeCamera("tps-camera", new Vector3(0, 2.2, -3.5), ctx.scene);
    this.camera.minZ = 0.1;
    this.camera.maxZ = 1650;
    this.camera.fov = DEFAULT_FOV_RAD;
  }

  activate(): void {
    this.active = true;
    this.ctx.scene.activeCamera = this.camera;
    const player = this.ctx.getPlayer();
    const eye = getPlayerEyePosition(player, this.ctx.getMovementConfig());
    this.currentPos = { x: eye.x, y: eye.y + 0.35, z: eye.z - 2.6 };
    this.update(1);
  }

  deactivate(): void {
    this.active = false;
  }

  setSensitivity(value: number): void {
    this.sensitivity = Math.max(0.0004, Math.min(0.01, value));
  }

  getSensitivity(): number {
    return this.sensitivity;
  }

  update(deltaTime: number): void {
    if (!this.active) return;
    const player = this.ctx.getPlayer();
    const eye = getPlayerEyePosition(player, this.ctx.getMovementConfig());
    const recoil = this.ctx.getRecoilPitchRad();
    const freeLookYaw = this.ctx.getFreeLookYawOffset?.() ?? 0;
    const viewYaw = player.yaw + freeLookYaw;
    const lookDir = getLookDirection(viewYaw, player.pitch + recoil);

    // Over-the-right-shoulder pivot (pulls back for vehicles, parachute canopy, and C-130 aircraft)
    const inAircraft = player.deploymentState === "aircraft";
    const inParachute = player.deploymentState === "parachuting";
    const inVehicle = this.ctx.isInVehicle?.() ?? false;
    const rightX = Math.cos(viewYaw);
    const rightZ = -Math.sin(viewYaw);
    const shoulderOffset =
      inAircraft || inParachute || inVehicle ? 0.0 : player.aiming ? 0.58 : 0.72;
    const followDistance = inAircraft
      ? 38.0
      : inParachute
        ? 7.4
        : inVehicle
          ? 6.8
          : player.aiming
            ? 1.85
            : 3.2;

    const pivot: Vec3Like = {
      x: eye.x + rightX * shoulderOffset,
      y: eye.y + (inAircraft ? 10.5 : inParachute ? 1.65 : inVehicle ? 1.15 : 0.15),
      z: eye.z + rightZ * shoulderOffset,
    };

    const desired: Vec3Like = {
      x: pivot.x - lookDir.x * followDistance,
      y: Math.max(0.35, pivot.y - lookDir.y * followDistance),
      z: pivot.z - lookDir.z * followDistance,
    };

    // Camera obstruction / collision pullback against world geometry
    const toCam = {
      x: desired.x - pivot.x,
      y: desired.y - pivot.y,
      z: desired.z - pivot.z,
    };
    const dist = Math.hypot(toCam.x, toCam.y, toCam.z);
    let safePos = desired;
    if (dist > 0.05) {
      const hit = raycastWorld(
        { origin: pivot, direction: vec3Normalize(toCam) },
        this.ctx.getWorldColliders(),
        dist,
      );
      if (hit) {
        const pull = Math.max(0.35, hit.distance - 0.22);
        const dir = vec3Normalize(toCam);
        safePos = {
          x: pivot.x + dir.x * pull,
          y: Math.max(0.35, pivot.y + dir.y * pull),
          z: pivot.z + dir.z * pull,
        };
      }
    }

    const smooth = Math.min(1, deltaTime * 16);
    this.currentPos = {
      x: this.currentPos.x + (safePos.x - this.currentPos.x) * smooth,
      y: this.currentPos.y + (safePos.y - this.currentPos.y) * smooth,
      z: this.currentPos.z + (safePos.z - this.currentPos.z) * smooth,
    };

    this.camera.position.set(this.currentPos.x, this.currentPos.y, this.currentPos.z);
    this.camera.setTarget(
      new Vector3(eye.x + lookDir.x * 24, eye.y + lookDir.y * 24, eye.z + lookDir.z * 24),
    );

    const targetFov = player.aiming ? this.ctx.getAdsFovRad() : DEFAULT_FOV_RAD;
    const fovBlend = Math.min(1, deltaTime * 14);
    this.camera.fov += (targetFov - this.camera.fov) * fovBlend;
  }
}

export class CameraManager {
  private readonly fps: FirstPersonCameraController;
  private readonly tps: ThirdPersonCameraController;
  private mode: CameraMode = "fps";

  constructor(ctx: CameraContext) {
    this.fps = new FirstPersonCameraController(ctx);
    this.tps = new ThirdPersonCameraController(ctx);
    this.fps.activate();
  }

  getMode(): CameraMode {
    return this.mode;
  }

  setMode(mode: CameraMode): void {
    if (mode === this.mode) return;
    this.getActiveController().deactivate();
    this.mode = mode;
    this.getActiveController().activate();
  }

  toggleMode(): CameraMode {
    this.setMode(this.mode === "fps" ? "tps" : "fps");
    return this.mode;
  }

  getActiveController(): CameraController {
    return this.mode === "fps" ? this.fps : this.tps;
  }

  setSensitivity(value: number): void {
    this.fps.setSensitivity(value);
    this.tps.setSensitivity(value);
  }

  getSensitivity(): number {
    return this.fps.getSensitivity();
  }

  update(deltaTime: number): void {
    this.getActiveController().update(deltaTime);
  }
}
