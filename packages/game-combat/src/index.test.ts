import { DEFAULT_WEAPONS } from "@frontline/game-config";
import type { TargetBotState } from "@frontline/game-entities";
import { createBoxAabb } from "@frontline/game-physics";
import { asPlayerId } from "@frontline/shared-types";
import { describe, expect, it } from "vitest";

import { applyDamageWithArmor, resolveHitscanShot } from "./index.js";

function makeBot(z: number): TargetBotState {
  return {
    id: asPlayerId("bot-1"),
    name: "Vanguard-1",
    teamId: "bravo",
    position: { x: 0, y: 0, z },
    homePosition: { x: 0, y: 0, z },
    patrolPhase: 0,
    patrolSpeed: 1,
    patrolRadius: 2,
    yaw: Math.PI,
    health: 100,
    maxHealth: 100,
    armor: 50,
    maxArmor: 50,
    alive: true,
    respawnTimer: 0,
    hitFlashTimer: 0,
    fireCooldown: 2,
  };
}

describe("game-combat", () => {
  it("absorbs half damage into armor until armor breaks", () => {
    const target = { health: 100, armor: 20, alive: true };
    const result = applyDamageWithArmor(target, 60);
    expect(result.armorDamage).toBe(20);
    expect(result.healthDamage).toBe(40);
    expect(target.armor).toBe(0);
    expect(target.health).toBe(60);
    expect(result.killed).toBe(false);
  });

  it("blocks hitscan shots behind solid cover and registers headshots with clear LOS", () => {
    const sniper = DEFAULT_WEAPONS[2];
    expect(sniper).toBeDefined();
    if (!sniper) return;

    const bot = makeBot(15);
    const cover = createBoxAabb("cover", { x: 0, y: 1, z: 8 }, { x: 4, y: 3, z: 1 });

    const blocked = resolveHitscanShot(
      { x: 0, y: 1.56, z: 0 },
      { x: 0, y: 0, z: 1 },
      sniper,
      [cover],
      [bot],
    );
    expect(blocked.hitTargetId).toBeNull();
    expect(blocked.hitWorld).toBe(true);

    const headshot = resolveHitscanShot(
      { x: 0, y: 1.56, z: 0 },
      { x: 0, y: 0, z: 1 },
      sniper,
      [],
      [bot],
    );
    expect(headshot.hitTargetId).toBe(bot.id);
    expect(headshot.headshot).toBe(true);
    expect(headshot.killed).toBe(true);
  });
});
