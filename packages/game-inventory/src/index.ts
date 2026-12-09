export type GearTier = 0 | 1 | 2 | 3;
export type ScopeType = "iron" | "red_dot" | "4x" | "8x";

export interface PlayerInventoryState {
  helmetTier: GearTier;
  vestTier: GearTier;
  equippedScope: ScopeType;
  medkits: number;
  readonly maxMedkits: number;
  energyDrinks: number;
  readonly maxEnergyDrinks: number;
  fragGrenades: number;
  smokeGrenades: number;
  boostLevel: number; // 0..100
}

export function createInitialInventory(): PlayerInventoryState {
  return {
    helmetTier: 1,
    vestTier: 1,
    equippedScope: "red_dot",
    medkits: 1,
    maxMedkits: 5,
    energyDrinks: 2,
    maxEnergyDrinks: 6,
    fragGrenades: 2,
    smokeGrenades: 2,
    boostLevel: 0,
  };
}

export function getScopeAdsFovDegrees(scope: ScopeType): number {
  switch (scope) {
    case "8x":
      return 20;
    case "4x":
      return 34;
    case "red_dot":
      return 54;
    default:
      return 62;
  }
}

export function getHelmetHeadshotReduction(tier: GearTier): number {
  switch (tier) {
    case 1:
      return 0.25;
    case 2:
      return 0.4;
    case 3:
      return 0.55;
    default:
      return 0;
  }
}

export function getVestMaxArmor(tier: GearTier): number {
  switch (tier) {
    case 1:
      return 50;
    case 2:
      return 75;
    case 3:
      return 100;
    default:
      return 0;
  }
}

export function tryAddMedkit(inventory: PlayerInventoryState, count = 1): boolean {
  if (count <= 0 || inventory.medkits >= inventory.maxMedkits) {
    return false;
  }
  inventory.medkits = Math.min(inventory.maxMedkits, inventory.medkits + count);
  return true;
}

export function tryUseMedkit(
  inventory: PlayerInventoryState,
  target: { health: number; readonly maxHealth: number; alive: boolean },
): boolean {
  if (!target.alive || inventory.medkits <= 0 || target.health >= target.maxHealth) {
    return false;
  }
  inventory.medkits -= 1;
  target.health = Math.min(target.maxHealth, target.health + 65);
  return true;
}

export function tryAddEnergyDrink(inventory: PlayerInventoryState, count = 1): boolean {
  if (count <= 0 || inventory.energyDrinks >= inventory.maxEnergyDrinks) {
    return false;
  }
  inventory.energyDrinks = Math.min(inventory.maxEnergyDrinks, inventory.energyDrinks + count);
  return true;
}

export function tryUseEnergyDrink(inventory: PlayerInventoryState): boolean {
  if (inventory.energyDrinks <= 0 || inventory.boostLevel >= 100) {
    return false;
  }
  inventory.energyDrinks -= 1;
  inventory.boostLevel = Math.min(100, inventory.boostLevel + 40);
  return true;
}

export function stepBoostDecayAndHeal(
  inventory: PlayerInventoryState,
  target: { health: number; readonly maxHealth: number; alive: boolean },
  dtSeconds: number,
): number {
  if (!target.alive || inventory.boostLevel <= 0) {
    return 1.0;
  }
  inventory.boostLevel = Math.max(0, inventory.boostLevel - dtSeconds * 2.2);
  if (target.health < target.maxHealth) {
    target.health = Math.min(target.maxHealth, target.health + dtSeconds * 2.5);
  }
  // Speed bonus above 60% boost (classic PUBG Mobile boost tier)
  return inventory.boostLevel >= 60 ? 1.08 : 1.0;
}
