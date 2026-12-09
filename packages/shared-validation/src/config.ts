import { FIRE_MODES, WEAPON_CATEGORIES } from "@frontline/shared-types";
import { z } from "zod";

export const WeaponConfigSchema = z
  .object({
    id: z.string().min(1).max(64),
    name: z.string().min(1).max(128),
    category: z.enum(WEAPON_CATEGORIES),
    magazineSize: z.number().int().positive(),
    reserveAmmo: z.number().int().nonnegative(),
    fireRate: z.number().positive(),
    reloadDuration: z.number().positive(),
    damage: z.number().positive(),
    range: z.number().positive(),
    recoil: z.number().nonnegative(),
    spread: z.number().nonnegative(),
    fireMode: z.enum(FIRE_MODES),
  })
  .strict();

export const MovementConfigSchema = z
  .object({
    walkSpeed: z.number().positive(),
    sprintSpeed: z.number().positive(),
    crouchSpeed: z.number().positive(),
    jumpVelocity: z.number().positive(),
    gravity: z.number().positive(),
    standingHeight: z.number().positive(),
    crouchHeight: z.number().positive(),
    capsuleRadius: z.number().positive(),
  })
  .strict()
  .refine((cfg) => cfg.crouchHeight < cfg.standingHeight, {
    error: "crouchHeight must be less than standingHeight",
  })
  .refine((cfg) => cfg.crouchSpeed <= cfg.walkSpeed && cfg.walkSpeed <= cfg.sprintSpeed, {
    error: "speeds must satisfy crouchSpeed <= walkSpeed <= sprintSpeed",
  });

export const SimulationConfigSchema = z
  .object({
    version: z.string().min(1),
    tickRateHz: z.number().int().min(10).max(128),
    patchRateHz: z.number().int().min(5).max(64),
    maxFrameDeltaSeconds: z.number().positive().max(0.5),
    movement: MovementConfigSchema,
  })
  .strict()
  .refine((cfg) => cfg.patchRateHz <= cfg.tickRateHz, {
    error: "patchRateHz must not exceed tickRateHz",
  });
