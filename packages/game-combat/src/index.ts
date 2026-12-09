import type { WeaponConfig } from "@frontline/game-config";
import { vec3Add, vec3Normalize, vec3Scale } from "@frontline/game-core";
import type { TargetBotState } from "@frontline/game-entities";
import { type Aabb, createBoxAabb, raycastAabb, raycastWorld } from "@frontline/game-physics";
import type { PlayerId, Vec3Like } from "@frontline/shared-types";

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
  let hitHead = false;
  let hitPoint: Vec3Like = worldHit
    ? worldHit.point
    : vec3Add(origin, vec3Scale(dir, weapon.range));

  for (const bot of bots) {
    if (!bot.alive) {
      continue;
    }

    const headBox = createBoxAabb(
      `${bot.id}-head`,
      { x: bot.position.x, y: bot.position.y + 1.56, z: bot.position.z },
      { x: 0.42, y: 0.42, z: 0.42 },
    );
    const bodyBox = createBoxAabb(
      `${bot.id}-body`,
      { x: bot.position.x, y: bot.position.y + 0.72, z: bot.position.z },
      { x: 0.72, y: 1.32, z: 0.55 },
    );

    const headHit = raycastAabb(ray, headBox, maxDist);
    if (headHit && headHit.distance < maxDist) {
      maxDist = headHit.distance;
      hitBot = bot;
      hitHead = true;
      hitPoint = headHit.point;
    }

    const bodyHit = raycastAabb(ray, bodyBox, maxDist);
    if (bodyHit && bodyHit.distance < maxDist) {
      maxDist = bodyHit.distance;
      hitBot = bot;
      hitHead = false;
      hitPoint = bodyHit.point;
    }
  }

  if (!hitBot) {
    return {
      endPoint: hitPoint,
      hitWorld: Boolean(worldHit),
      hitTargetId: null,
      hitTargetName: null,
      headshot: false,
      damageDealt: 0,
      killed: false,
    };
  }

  const rawDamage = Math.round(weapon.damage * (hitHead ? 1.85 : 1.0));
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
    headshot: hitHead,
    damageDealt: rawDamage,
    killed: dmg.killed,
  };
}
