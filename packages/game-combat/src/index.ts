import type { WeaponConfig } from "@frontline/game-config";
import { vec3Add, vec3Normalize, vec3Scale } from "@frontline/game-core";
import type { TargetBotState } from "@frontline/game-entities";
import { type Aabb, createBoxAabb, raycastAabb, raycastWorld } from "@frontline/game-physics";
import type { PlayerId, Vec3Like } from "@frontline/shared-types";

export type HitboxRegion =
  "head" | "upper_torso" | "lower_torso" | "left_arm" | "right_arm" | "left_leg" | "right_leg";

export const HITBOX_DAMAGE_MULTIPLIERS: Readonly<Record<HitboxRegion, number>> = {
  head: 1.85,
  upper_torso: 1.0,
  lower_torso: 0.9,
  left_arm: 0.7,
  right_arm: 0.7,
  left_leg: 0.65,
  right_leg: 0.65,
};

export interface CharacterHitbox {
  readonly region: HitboxRegion;
  readonly box: Aabb;
}

/**
 * Generates 7 simplified gameplay hitboxes decoupled from visual meshes.
 * Dimensions stay constant across cosmetic equipment variations.
 */
export function buildCharacterHitboxes(
  id: string,
  position: Vec3Like,
  stance: "standing" | "crouching" | "prone" = "standing",
): readonly CharacterHitbox[] {
  const yScale = stance === "prone" ? 0.35 : stance === "crouching" ? 0.72 : 1.0;
  const x = position.x;
  const y = position.y;
  const z = position.z;

  return [
    {
      region: "head",
      box: createBoxAabb(
        `${id}-head`,
        { x, y: y + 1.56 * yScale, z },
        { x: 0.36, y: 0.36, z: 0.36 },
      ),
    },
    {
      region: "upper_torso",
      box: createBoxAabb(
        `${id}-upper`,
        { x, y: y + 1.18 * yScale, z },
        { x: 0.5, y: 0.44 * yScale, z: 0.36 },
      ),
    },
    {
      region: "lower_torso",
      box: createBoxAabb(
        `${id}-lower`,
        { x, y: y + 0.84 * yScale, z },
        { x: 0.44, y: 0.32 * yScale, z: 0.32 },
      ),
    },
    {
      region: "left_arm",
      box: createBoxAabb(
        `${id}-arm-l`,
        { x: x - 0.34, y: y + 1.12 * yScale, z },
        { x: 0.18, y: 0.56 * yScale, z: 0.22 },
      ),
    },
    {
      region: "right_arm",
      box: createBoxAabb(
        `${id}-arm-r`,
        { x: x + 0.34, y: y + 1.12 * yScale, z },
        { x: 0.18, y: 0.56 * yScale, z: 0.22 },
      ),
    },
    {
      region: "left_leg",
      box: createBoxAabb(
        `${id}-leg-l`,
        { x: x - 0.14, y: y + 0.36 * yScale, z },
        { x: 0.22, y: 0.72 * yScale, z: 0.26 },
      ),
    },
    {
      region: "right_leg",
      box: createBoxAabb(
        `${id}-leg-r`,
        { x: x + 0.14, y: y + 0.36 * yScale, z },
        { x: 0.22, y: 0.72 * yScale, z: 0.26 },
      ),
    },
  ];
}

export interface DamageResult {
  readonly healthDamage: number;
  readonly armorDamage: number;
  readonly killed: boolean;
}

export interface HitscanShotOutcome {
  readonly endPoint: Vec3Like;
  readonly hitWorld: boolean;
  readonly hitTargetId: PlayerId | null;
  readonly hitTargetName: string | null;
  readonly hitRegion: HitboxRegion | null;
  readonly headshot: boolean;
  readonly damageDealt: number;
  readonly killed: boolean;
}

export function applyDamageWithArmor(
  target: { health: number; armor: number; alive: boolean },
  rawDamage: number,
): DamageResult {
  if (!target.alive || rawDamage <= 0) {
    return { healthDamage: 0, armorDamage: 0, killed: false };
  }

  let armorDamage = 0;
  let healthDamage = rawDamage;

  if (target.armor > 0) {
    // Armor absorbs 50% of incoming damage until depleted
    armorDamage = Math.min(target.armor, Math.ceil(rawDamage * 0.5));
    target.armor = Math.max(0, target.armor - armorDamage);
    healthDamage = rawDamage - armorDamage;
  }

  target.health = Math.max(0, target.health - healthDamage);
  const killed = target.health <= 0;
  if (killed) {
    target.alive = false;
  }

  return { healthDamage, armorDamage, killed };
}

export function resolveHitscanShot(
  origin: Vec3Like,
  direction: Vec3Like,
  weapon: WeaponConfig,
  worldColliders: readonly Aabb[],
  bots: readonly TargetBotState[],
): HitscanShotOutcome {
  const dir = vec3Normalize(direction);
  const ray = { origin, direction: dir };

  const worldHit = raycastWorld(ray, worldColliders, weapon.range);
  let maxDist = worldHit ? worldHit.distance : weapon.range;

  let hitBot: TargetBotState | null = null;
  let hitRegion: HitboxRegion | null = null;
  let hitPoint: Vec3Like = worldHit
    ? worldHit.point
    : vec3Add(origin, vec3Scale(dir, weapon.range));

  for (const bot of bots) {
    if (!bot.alive) {
      continue;
    }

    const hitboxes = buildCharacterHitboxes(bot.id, bot.position, "standing");
    for (const hb of hitboxes) {
      const hit = raycastAabb(ray, hb.box, maxDist);
      if (hit && hit.distance < maxDist) {
        maxDist = hit.distance;
        hitBot = bot;
        hitRegion = hb.region;
        hitPoint = hit.point;
      }
    }
  }

  if (!hitBot || !hitRegion) {
    return {
      endPoint: hitPoint,
      hitWorld: Boolean(worldHit),
      hitTargetId: null,
      hitTargetName: null,
      hitRegion: null,
      headshot: false,
      damageDealt: 0,
      killed: false,
    };
  }

  const multiplier = HITBOX_DAMAGE_MULTIPLIERS[hitRegion];
  const rawDamage = Math.round(weapon.damage * multiplier);
  const dmg = applyDamageWithArmor(hitBot, rawDamage);
  hitBot.hitFlashTimer = 0.14;
  if (dmg.killed) {
    hitBot.respawnTimer = 4.0;
  }

  return {
    endPoint: hitPoint,
    hitWorld: false,
    hitTargetId: hitBot.id,
    hitTargetName: hitBot.name,
    hitRegion,
    headshot: hitRegion === "head",
    damageDealt: rawDamage,
    killed: dmg.killed,
  };
}
