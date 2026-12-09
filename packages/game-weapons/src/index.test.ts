import { SeededRng } from "@frontline/game-core";
import { describe, expect, it } from "vitest";

import {
  createLoadoutState,
  getActiveWeaponSlot,
  startReload,
  stepWeaponTimers,
  switchWeapon,
  tryFireWeapon,
} from "./index.js";

describe("game-weapons", () => {
  it("fires, consumes ammo, enforces fire-rate cooldown, and reloads", () => {
    const loadout = createLoadoutState();
    const rng = new SeededRng(42);
    const initialMag = getActiveWeaponSlot(loadout).ammoInMag;

    const shot1 = tryFireWeapon(loadout, true, false, false, rng);
    expect(shot1.fired).toBe(true);
    expect(getActiveWeaponSlot(loadout).ammoInMag).toBe(initialMag - 1);

    // Blocked by cooldown immediately after firing
    const shot2 = tryFireWeapon(loadout, true, false, false, rng);
    expect(shot2.fired).toBe(false);

    // Reload restores magazine from reserve
    expect(startReload(loadout)).toBe(true);
    const duration = getActiveWeaponSlot(loadout).config.reloadDuration;
    expect(stepWeaponTimers(loadout, duration + 0.05)).toBe(true);
    expect(getActiveWeaponSlot(loadout).ammoInMag).toBe(initialMag);
  });

  it("switches between Assault Rifle, Pistol, and Sniper Rifle and enforces single-fire", () => {
    const loadout = createLoadoutState();
    const rng = new SeededRng(7);
    expect(switchWeapon(loadout, 1)).toBe(true);
    stepWeaponTimers(loadout, 0.3);

    const first = tryFireWeapon(loadout, true, true, false, rng);
    expect(first.fired).toBe(true);
    stepWeaponTimers(loadout, 1.0);
    // Holding trigger on single-fire pistol must not fire again until released
    const held = tryFireWeapon(loadout, true, true, false, rng);
    expect(held.fired).toBe(false);
  });
});
