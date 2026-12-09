export type GearTier = 0 | 1 | 2 | 3;

export interface PlayerInventoryState {
  helmetTier: GearTier;
  vestTier: GearTier;
  medkits: number;
  readonly maxMedkits: number;
}

export function createInitialInventory(): PlayerInventoryState {
  return {
    helmetTier: 1,
    vestTier: 1,
    medkits: 1,
    maxMedkits: 5,
  };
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

