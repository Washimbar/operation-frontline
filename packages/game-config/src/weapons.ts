import {
  type FireMode,
  type WeaponCategory,
  type WeaponId,
  asWeaponId,
} from "@frontline/shared-types";

export interface WeaponConfig {
  readonly id: WeaponId;
  readonly name: string;
  readonly category: WeaponCategory;
  readonly magazineSize: number;
  readonly reserveAmmo: number;
  /** Rounds per minute. */
  readonly fireRate: number;
  /** Reload duration in seconds. */
  readonly reloadDuration: number;
  readonly damage: number;
  /** Effective maximum range in meters. */
  readonly range: number;
  /** Vertical recoil impulse per shot (degrees). */
  readonly recoil: number;
  /** Base hip-fire spread (degrees). */
  readonly spread: number;
  readonly fireMode: FireMode;
}

export const DEFAULT_WEAPONS: readonly WeaponConfig[] = [
  {
    id: asWeaponId("ar-m41"),
    name: "M41 Tactical Carbine",
    category: "assault_rifle",
    magazineSize: 30,
    reserveAmmo: 120,
    fireRate: 650,
    reloadDuration: 2.2,
    damage: 28,
    range: 120,
    recoil: 1.35,
    spread: 1.8,
    fireMode: "automatic",
  },
  {
    id: asWeaponId("pistol-p9"),
    name: "P9 Service Sidearm",
    category: "pistol",
    magazineSize: 15,
    reserveAmmo: 60,
    fireRate: 360,
    reloadDuration: 1.5,
    damage: 22,
    range: 60,
    recoil: 0.9,
    spread: 1.2,
    fireMode: "single",
  },
  {
    id: asWeaponId("sniper-sr7"),
    name: "SR-7 Precision Rifle",
    category: "sniper_rifle",
    magazineSize: 5,
    reserveAmmo: 25,
    fireRate: 48,
    reloadDuration: 3.1,
    damage: 95,
    range: 300,
    recoil: 3.4,
    spread: 0.2,
    fireMode: "single",
  },
];

export function findWeaponConfig(id: WeaponId): WeaponConfig | undefined {
  return DEFAULT_WEAPONS.find((weapon) => weapon.id === id);
}
