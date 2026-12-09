import { type SeededRng, vec3Distance } from "@frontline/game-core";
import type { GearTier, ScopeType } from "@frontline/game-inventory";
import type { Vec3Like } from "@frontline/shared-types";

export type LootKind =
  "medkit" | "armor" | "helmet" | "ammo" | "energy_drink" | "grenade" | "scope";

export interface WorldLootItem {
  readonly id: string;
  readonly kind: LootKind;
  readonly label: string;
  readonly tier: GearTier;
  readonly scope?: ScopeType;
  readonly amount: number;
  readonly position: Vec3Like;
  collected: boolean;
}

export const DEFAULT_PICKUP_RANGE = 3.2;

export function spawnWorldLoot(
  rng: SeededRng,
  getGroundY: (x: number, z: number) => number,
  isWater: (x: number, z: number) => boolean,
  count = 28,
  maxRadius = 115,
): WorldLootItem[] {
  const items: WorldLootItem[] = [];
  let attempts = 0;

  while (items.length < count && attempts < count * 8) {
    attempts += 1;
    const angle = rng.nextFloat() * Math.PI * 2;
    const radius = 8 + Math.sqrt(rng.nextFloat()) * maxRadius;
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;
    if (isWater(x, z)) continue;

    const y = getGroundY(x, z);
    const roll = rng.nextFloat();
    const idx = items.length + 1;

    if (roll < 0.22) {
      items.push({
        id: `loot-${idx}`,
        kind: "medkit",
        label: "Tactical Medkit",
        tier: 1,
        amount: 1,
        position: { x, y, z },
        collected: false,
      });
    } else if (roll < 0.38) {
      items.push({
        id: `loot-${idx}`,
        kind: "energy_drink",
        label: "Energy Drink (+40 Boost)",
        tier: 1,
        amount: 1,
        position: { x, y, z },
        collected: false,
      });
    } else if (roll < 0.56) {
      items.push({
        id: `loot-${idx}`,
        kind: "ammo",
        label: "Ammunition Pack (+45)",
        tier: 1,
        amount: 45,
        position: { x, y, z },
        collected: false,
      });
    } else if (roll < 0.7) {
      items.push({
        id: `loot-${idx}`,
        kind: "grenade",
        label: "Frag & Smoke Pack",
        tier: 1,
        amount: 1,
        position: { x, y, z },
        collected: false,
      });
    } else if (roll < 0.8) {
      const scope: ScopeType = rng.nextFloat() < 0.4 ? "8x" : "4x";
      items.push({
        id: `loot-${idx}`,
        kind: "scope",
        label: `${scope.toUpperCase()} Tactical Scope`,
        tier: scope === "8x" ? 3 : 2,
        scope,
        amount: 1,
        position: { x, y, z },
        collected: false,
      });
    } else if (roll < 0.91) {
      const tier: GearTier = rng.nextFloat() < 0.35 ? 3 : 2;
      items.push({
        id: `loot-${idx}`,
        kind: "armor",
        label: `Level ${tier} Ballistic Vest`,
        tier,
        amount: 1,
        position: { x, y, z },
        collected: false,
      });
    } else {
      const tier: GearTier = rng.nextFloat() < 0.35 ? 3 : 2;
      items.push({
        id: `loot-${idx}`,
        kind: "helmet",
        label: `Level ${tier} Tactical Helmet`,
        tier,
        amount: 1,
        position: { x, y, z },
        collected: false,
      });
    }
  }

  return items;
}

export function findNearestLoot(
  playerPosition: Vec3Like,
  items: readonly WorldLootItem[],
  maxRange = DEFAULT_PICKUP_RANGE,
): WorldLootItem | null {
  let best: WorldLootItem | null = null;
  let bestDist = maxRange;

  for (const item of items) {
    if (item.collected) continue;
    const dist = vec3Distance(playerPosition, item.position);
    if (dist <= bestDist) {
      bestDist = dist;
      best = item;
    }
  }

  return best;
}

export function tryCollectLoot(
  playerPosition: Vec3Like,
  itemId: string,
  items: readonly WorldLootItem[],
  maxRange = DEFAULT_PICKUP_RANGE,
): WorldLootItem | null {
  const item = items.find((entry) => entry.id === itemId);
  if (!item || item.collected) return null;
  if (vec3Distance(playerPosition, item.position) > maxRange) return null;
  item.collected = true;
  return item;
}
