import { ApiServerEnvSchema, validateEnv } from "@frontline/shared-validation";
import { describe, expect, it } from "vitest";

import { buildApiServer } from "./app.js";

describe("api-server v1 endpoints", () => {
  it("supports register, login, profile/inventory updates, matchmaking, matches, rankings, and reports", async () => {
    const env = validateEnv(ApiServerEnvSchema, {
      NODE_ENV: "test",
      LOG_LEVEL: "silent",
      API_PORT: "0",
      GAME_WS_URL: "ws://localhost:2567",
    });
    const app = await buildApiServer(env);

    try {
      // 1. Register
      const regRes = await app.inject({
        method: "POST",
        url: "/api/v1/auth/register",
        payload: {
          username: "GhostAlpha",
          email: "ghost@frontline.test",
          password: "SecurePassword123!",
          callsign: "Ghost-01",
        },
      });
      expect(regRes.statusCode).toBe(201);
      const reg = regRes.json<{
        user: { userId: string; username: string };
        profile: { callsign: string };
        accessToken: string;
        refreshToken: string;
      }>();
      expect(reg.user.username).toBe("GhostAlpha");
      expect(reg.profile.callsign).toBe("Ghost-01");
      expect(reg.accessToken.length).toBeGreaterThan(20);

      // Duplicate username -> 409
      const dupRes = await app.inject({
        method: "POST",
        url: "/api/v1/auth/register",
        payload: {
          username: "ghostalpha",
          email: "other@frontline.test",
          password: "SecurePassword123!",
        },
      });
      expect(dupRes.statusCode).toBe(409);

      // 2. Login
      const loginRes = await app.inject({
        method: "POST",
        url: "/api/v1/auth/login",
        payload: {
          usernameOrEmail: "ghost@frontline.test",
          password: "SecurePassword123!",
        },
      });
      expect(loginRes.statusCode).toBe(200);
      const { accessToken } = loginRes.json<{ accessToken: string }>();

      // Invalid token -> 401
      const badMe = await app.inject({
        method: "GET",
        url: "/api/v1/auth/me",
        headers: { authorization: "Bearer invalid.jwt.token" },
      });
      expect(badMe.statusCode).toBe(401);

      // 3. Profile & Inventory updates
      const authHeaders = { authorization: `Bearer ${accessToken}` };
      const patchProfile = await app.inject({
        method: "PATCH",
        url: "/api/v1/profiles/me",
        headers: authHeaders,
        payload: { callsign: "Shadow-Actual", preferredCamera: "fps", region: "asia" },
      });
      expect(patchProfile.statusCode).toBe(200);
      expect(patchProfile.json<{ profile: { callsign: string } }>().profile.callsign).toBe(
        "Shadow-Actual",
      );

      const patchInv = await app.inject({
        method: "PATCH",
        url: "/api/v1/inventory/me",
        headers: authHeaders,
        payload: { equippedCamo: "desert-marpat", equippedHelmet: "mich-combat-helmet" },
      });
      expect(patchInv.statusCode).toBe(200);
      expect(patchInv.json<{ inventory: { equippedCamo: string } }>().inventory.equippedCamo).toBe(
        "desert-marpat",
      );

      // 4. Matchmaking queue
      const mmJoin = await app.inject({
        method: "POST",
        url: "/api/v1/matchmaking/join",
        headers: authHeaders,
        payload: { mode: "battle_royale", region: "asia" },
      });
      expect(mmJoin.statusCode).toBe(200);
      const { ticket } = mmJoin.json<{
        ticket: { status: string; roomName: string; wsUrl: string };
      }>();
      expect(ticket.status).toBe("matched");
      expect(ticket.roomName).toBe("battle_royale");
      expect(ticket.wsUrl).toBe("ws://localhost:2567");

      // 5. Record match & verify stats + rankings update
      const matchRes = await app.inject({
        method: "POST",
        url: "/api/v1/matches",
        headers: authHeaders,
        payload: {
          mode: "battle_royale",
          mapId: "solstice-island",
          winnerId: reg.user.userId,
          winnerName: "Shadow-Actual",
          durationSeconds: 312,
          playerCount: 12,
          participants: [
            {
              playerId: reg.user.userId,
              callsign: "Shadow-Actual",
              placement: 1,
              kills: 5,
              deaths: 0,
              headshots: 2,
              damageDealt: 640,
              survivedSeconds: 312,
            },
          ],
        },
      });
      expect(matchRes.statusCode).toBe(201);
      const matchJson = matchRes.json<{ stats: { wins: number; kills: number; rating: number } }>();
      expect(matchJson.stats.wins).toBe(1);
      expect(matchJson.stats.kills).toBe(5);
      expect(matchJson.stats.rating).toBeGreaterThan(1200);

      const rankRes = await app.inject({ method: "GET", url: "/api/v1/rankings?limit=10" });
      expect(rankRes.statusCode).toBe(200);
      const rankJson = rankRes.json<{ rankings: { callsign: string; rank: number }[] }>();
      expect(rankJson.rankings[0]?.rank).toBe(1);
      expect(rankJson.rankings[0]?.callsign).toBe("Shadow-Actual");

      // 6. Abuse report & public config
      const repRes = await app.inject({
        method: "POST",
        url: "/api/v1/reports",
        headers: authHeaders,
        payload: {
          targetPlayerId: "suspect-99",
          reason: "cheating",
          details: "Suspicious snap aiming across compound",
        },
      });
      expect(repRes.statusCode).toBe(201);

      const cfgRes = await app.inject({ method: "GET", url: "/api/v1/config" });
      expect(cfgRes.statusCode).toBe(200);
      expect(cfgRes.json<{ weapons: unknown[] }>().weapons.length).toBeGreaterThanOrEqual(3);
    } finally {
      await app.close();
    }
  });
});

