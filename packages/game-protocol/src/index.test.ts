import { describe, expect, it } from "vitest";

import {
  ClientInputMessageSchema,
  ClientShootMessageSchema,
  ClientWeaponSwitchMessageSchema,
  MatchRoomState,
  PlayerNetState,
  RoomJoinOptionsSchema,
  SafeZoneNetState,
} from "./index.js";

describe("game-protocol", () => {
  it("constructs Colyseus v5 MatchRoomState with players and safe zone", () => {
    const state = new MatchRoomState();
    state.matchId = "match-001";
    state.safeZone = new SafeZoneNetState();

    const player = new PlayerNetState();
    player.id = "sess-1";
    player.name = "Alpha";
    player.x = 12.5;
    player.y = 4.2;
    player.z = -8.0;
    state.players.set("sess-1", player);

    expect(state.players.get("sess-1")?.name).toBe("Alpha");
    expect(state.safeZone.currentRadius).toBe(145);
  });

  it("validates untrusted client input and rejects out-of-range axes or NaN", () => {
    const ok = ClientInputMessageSchema.safeParse({
      seq: 42,
      moveForward: 1,
      moveRight: -0.5,
      yaw: 1.2,
      pitch: 0.1,
      jump: false,
      sprint: true,
      crouch: false,
      prone: false,
      aim: false,
    });
    expect(ok.success).toBe(true);

    const speedHack = ClientInputMessageSchema.safeParse({
      seq: 43,
      moveForward: 99,
      moveRight: 0,
      yaw: 0,
      pitch: 0,
      jump: false,
      sprint: false,
      crouch: false,
      prone: false,
      aim: false,
    });
    expect(speedHack.success).toBe(false);

    const badPitch = ClientShootMessageSchema.safeParse({
      seq: 5,
      yaw: 0,
      pitch: Number.NaN,
    });
    expect(badPitch.success).toBe(false);

    expect(ClientWeaponSwitchMessageSchema.safeParse({ slotIndex: 10 }).success).toBe(false);
    expect(RoomJoinOptionsSchema.parse({ name: "  Ghost  " }).name).toBe("Ghost");
  });
});
