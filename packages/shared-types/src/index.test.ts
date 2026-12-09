import { describe, expect, it } from "vitest";

import {
  GAME_MODE_IDS,
  TEAM_IDS,
  asMapId,
  asMatchId,
  asPlayerId,
  asRoomId,
  asWeaponId,
} from "./index.js";

describe("shared-types", () => {
  it("preserves underlying string values for branded IDs", () => {
    expect(asPlayerId("p-1")).toBe("p-1");
    expect(asMatchId("m-1")).toBe("m-1");
    expect(asRoomId("r-1")).toBe("r-1");
    expect(asWeaponId("ar-01")).toBe("ar-01");
    expect(asMapId("map-outpost")).toBe("map-outpost");
  });

  it("defines the core team and game mode constants", () => {
    expect(TEAM_IDS).toEqual(["alpha", "bravo"]);
    expect(GAME_MODE_IDS).toContain("team_deathmatch");
  });
});
