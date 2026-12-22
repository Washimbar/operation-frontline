import { Client } from "@colyseus/sdk";
import {
  CLIENT_MSG,
  type MatchRoomState,
  SERVER_MSG,
  type ShotResultEvent,
} from "@frontline/game-protocol";
import { GameServerEnvSchema, validateEnv } from "@frontline/shared-validation";
import { afterEach, describe, expect, it } from "vitest";

import { type GameServerInstance, createGameServer } from "./server.js";

describe("BattleRoyaleRoom live multiplayer", () => {
  let server: GameServerInstance | null = null;

  afterEach(async () => {
    if (server) {
      await server.stop();
      server = null;
    }
  });

  it("syncs 2 live WebSocket players, validates movement, and resolves authoritative shots", async () => {
    const env = validateEnv(GameServerEnvSchema, {
      NODE_ENV: "test",
      LOG_LEVEL: "silent",
      GAME_HOST: "127.0.0.1",
      GAME_PORT: "0",
    });

    server = createGameServer(env);
    const { host, port } = await server.start();
    const wsUrl = `ws://${host}:${port}`;

    const clientA = new Client(wsUrl);
    const clientB = new Client(wsUrl);

    const roomA = await clientA.joinOrCreate<MatchRoomState>("battle_royale", {
      name: "Alpha",
      fillBots: 0,
    });
    const roomB = await clientB.joinById<MatchRoomState>(roomA.roomId, {
      name: "Bravo",
      fillBots: 0,
    });

    const shotsSeenByB: ShotResultEvent[] = [];
    roomB.onMessage<ShotResultEvent>(SERVER_MSG.SHOT_RESULT, (evt) => {
      shotsSeenByB.push(evt);
    });

    // Wait briefly for initial state patches to reach both clients
    await new Promise((r) => setTimeout(r, 150));
    expect(roomA.state.players.size).toBe(2);
    expect(roomB.state.players.size).toBe(2);

    const startZ = roomA.state.players.get(roomA.sessionId)?.z ?? 0;

    // Client A sends sequenced movement inputs forward (+Z when yaw=0)
    for (let seq = 1; seq <= 8; seq += 1) {
      roomA.send(CLIENT_MSG.INPUT, {
        seq,
        moveForward: 1,
        moveRight: 0,
        yaw: 0,
        pitch: 0,
        jump: false,
        sprint: true,
        crouch: false,
        prone: false,
        aim: false,
      });
      await new Promise((r) => setTimeout(r, 35));
    }
    await new Promise((r) => setTimeout(r, 120));

    const afterA = roomA.state.players.get(roomA.sessionId);
    expect(afterA?.lastProcessedSeq).toBe(8);
    expect(afterA?.z ?? 0).toBeGreaterThan(startZ + 0.4);

    // Client A fires an authoritative shot
    const ammoBefore = afterA?.ammoInMag ?? 30;
    roomA.send(CLIENT_MSG.SHOOT, { seq: 9, yaw: 0, pitch: 0 });
    await new Promise((r) => setTimeout(r, 120));

    expect(roomA.state.players.get(roomA.sessionId)?.ammoInMag).toBe(ammoBefore - 1);
    expect(shotsSeenByB.length).toBeGreaterThanOrEqual(1);
    expect(shotsSeenByB[0]?.shooterId).toBe(roomA.sessionId);

    await roomA.leave(true);
    await roomB.leave(true);
  });
});
