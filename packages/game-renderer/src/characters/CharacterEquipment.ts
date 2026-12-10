import type { EquipmentItemConfig, EquipmentSlot } from "./CharacterTypes.js";

/**
 * Modular equipment manager enforcing slot uniqueness and compatibility rules
 * (e.g. equipping a full-face mask automatically detaches incompatible face slots).
 */
export class CharacterEquipment {
  private readonly equipped = new Map<EquipmentSlot, EquipmentItemConfig>();

  equip(item: EquipmentItemConfig): readonly EquipmentSlot[] {
    const detached: EquipmentSlot[] = [];
    if (item.incompatibleSlots) {
      for (const conflict of item.incompatibleSlots) {
        if (this.equipped.delete(conflict)) {
          detached.push(conflict);
        }
      }
    }
    this.equipped.set(item.slot, item);
    return detached;
  }

  detach(slot: EquipmentSlot): boolean {
    return this.equipped.delete(slot);
  }

  get(slot: EquipmentSlot): EquipmentItemConfig | undefined {
    return this.equipped.get(slot);
  }

  getAll(): readonly EquipmentItemConfig[] {
    return [...this.equipped.values()];
  }

  clear(): void {
    this.equipped.clear();
  }
}
