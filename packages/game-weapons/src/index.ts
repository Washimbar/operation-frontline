import { DEFAULT_WEAPONS, type WeaponConfig } from "@frontline/game-config";
import type { SeededRng } from "@frontline/game-core";

export interface WeaponSlotState {
  readonly config: WeaponConfig;
  ammoInMag: number;
  reserveAmmo: number;
}

export interface LoadoutState {
  readonly slots: WeaponSlotState[];
  activeIndex: number;
  fireCooldownSeconds: number;
  reloading: boolean;
  reloadTimerSeconds: number;
  triggerHeld: boolean;
  recoilPitchRad: number;
  muzzleFlashTimer: number;
}

export interface ShotResult {
  readonly fired: boolean;
  readonly emptyClick: boolean;
  readonly weapon: WeaponConfig;
  readonly spreadYawRad: number;
  readonly spreadPitchRad: number;
  readonly recoilKickRad: number;
}

export function createLoadoutState(
  weapons: readonly WeaponConfig[] = DEFAULT_WEAPONS,
): LoadoutState {
  if (weapons.length === 0) {
    throw new Error("Loadout requires at least one weapon");
  }
  return {
    slots: weapons.map((config) => ({
      config,
      ammoInMag: config.magazineSize,
      reserveAmmo: config.reserveAmmo,
    })),
    activeIndex: 0,
    fireCooldownSeconds: 0,
    reloading: false,
    reloadTimerSeconds: 0,
    triggerHeld: false,
    recoilPitchRad: 0,
    muzzleFlashTimer: 0,
  };
}

export function getActiveWeaponSlot(loadout: LoadoutState): WeaponSlotState {
  const slot = loadout.slots[loadout.activeIndex];
  if (!slot) {
    throw new Error(`Invalid active weapon index: ${loadout.activeIndex}`);
  }
  return slot;
}

export function switchWeapon(loadout: LoadoutState, slotIndex: number): boolean {
  if (slotIndex < 0 || slotIndex >= loadout.slots.length || slotIndex === loadout.activeIndex) {
    return false;
  }
  loadout.activeIndex = slotIndex;
  loadout.reloading = false;
  loadout.reloadTimerSeconds = 0;
  loadout.fireCooldownSeconds = 0.2;
  loadout.triggerHeld = false;
  return true;
}

export function startReload(loadout: LoadoutState): boolean {
  const slot = getActiveWeaponSlot(loadout);
  if (loadout.reloading || slot.ammoInMag >= slot.config.magazineSize || slot.reserveAmmo <= 0) {
    return false;
  }
  loadout.reloading = true;
  loadout.reloadTimerSeconds = slot.config.reloadDuration;
  return true;
}

export function stepWeaponTimers(loadout: LoadoutState, dtSeconds: number): boolean {
  let reloadCompleted = false;

  if (loadout.fireCooldownSeconds > 0) {
    loadout.fireCooldownSeconds = Math.max(0, loadout.fireCooldownSeconds - dtSeconds);
  }
  if (loadout.muzzleFlashTimer > 0) {
    loadout.muzzleFlashTimer = Math.max(0, loadout.muzzleFlashTimer - dtSeconds);
  }
  // Smooth recoil recovery
  if (loadout.recoilPitchRad > 0) {
    loadout.recoilPitchRad = Math.max(0, loadout.recoilPitchRad - dtSeconds * 0.22);
  }

  if (loadout.reloading) {
    loadout.reloadTimerSeconds -= dtSeconds;
    if (loadout.reloadTimerSeconds <= 0) {
      const slot = getActiveWeaponSlot(loadout);
      const needed = slot.config.magazineSize - slot.ammoInMag;
      const loaded = Math.min(needed, slot.reserveAmmo);
      slot.ammoInMag += loaded;
      slot.reserveAmmo -= loaded;
      loadout.reloading = false;
      loadout.reloadTimerSeconds = 0;
      reloadCompleted = true;
    }
  }

  return reloadCompleted;
}

export function tryFireWeapon(
  loadout: LoadoutState,
  triggerPressed: boolean,
  aiming: boolean,
  moving: boolean,
  rng: SeededRng,
): ShotResult {
  const slot = getActiveWeaponSlot(loadout);
  const wasHeld = loadout.triggerHeld;
  loadout.triggerHeld = triggerPressed;

  const none: ShotResult = {
    fired: false,
    emptyClick: false,
    weapon: slot.config,
    spreadYawRad: 0,
    spreadPitchRad: 0,
    recoilKickRad: 0,
  };

  if (!triggerPressed || loadout.reloading || loadout.fireCooldownSeconds > 0) {
    return none;
  }

  if (slot.config.fireMode === "single" && wasHeld) {
    return none;
  }

  if (slot.ammoInMag <= 0) {
    return { ...none, emptyClick: !wasHeld };
  }

  slot.ammoInMag -= 1;
  loadout.fireCooldownSeconds = 60 / slot.config.fireRate;
  loadout.muzzleFlashTimer = 0.055;

  const spreadDeg = slot.config.spread * (aiming ? 0.25 : 1.0) * (moving ? 1.45 : 1.0);
  const spreadRad = (spreadDeg * Math.PI) / 180;
  const spreadYawRad = (rng.nextFloat() * 2 - 1) * spreadRad;
  const spreadPitchRad = (rng.nextFloat() * 2 - 1) * spreadRad;

  const recoilKickRad = (slot.config.recoil * (aiming ? 0.7 : 1.0) * Math.PI) / 180;
  loadout.recoilPitchRad = Math.min(0.28, loadout.recoilPitchRad + recoilKickRad);

  return {
    fired: true,
    emptyClick: false,
    weapon: slot.config,
    spreadYawRad,
    spreadPitchRad,
    recoilKickRad,
  };
}
