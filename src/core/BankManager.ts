import type { ItemDef } from "../data/types";
import { PAR_BANK_SLOTS } from "../data/catalog";

export interface BankEntry {
  itemDef: ItemDef;
  categoryId: string;
}

/**
 * Infinitely expandable holding Bank with Peak Concurrent Golf-Par scoring (Par = 5).
 * Starts at -5 (0 concurrent) and rises monotonically when a new concurrent peak is set.
 */
export class BankManager {
  items: BankEntry[] = [];
  peakConcurrent = 0;
  totalOverflowTaps = 0;

  reset(): void {
    this.items = [];
    this.peakConcurrent = 0;
    this.totalOverflowTaps = 0;
  }

  getParScore(): number {
    return this.peakConcurrent - PAR_BANK_SLOTS;
  }

  getVisibleSlotCount(): number {
    return Math.max(PAR_BANK_SLOTS, this.items.length);
  }

  addItem(itemDef: ItemDef): { slotIndex: number; overflowExpanded: boolean } {
    const slotIndex = this.items.length;
    this.items.push({ itemDef, categoryId: itemDef.categoryId });
    const prevPeak = this.peakConcurrent;
    if (this.items.length > this.peakConcurrent) {
      this.peakConcurrent = this.items.length;
    }
    let overflowExpanded = false;
    if (this.items.length > PAR_BANK_SLOTS) {
      this.totalOverflowTaps++;
      if (this.peakConcurrent > prevPeak) {
        overflowExpanded = true;
      }
    }
    return { slotIndex, overflowExpanded };
  }

  popMatchingOne(categoryId: string): { index: number; itemDef: ItemDef } | null {
    for (let i = 0; i < this.items.length; i++) {
      if (this.items[i].categoryId === categoryId) {
        const [entry] = this.items.splice(i, 1);
        return { index: i, itemDef: entry.itemDef };
      }
    }
    return null;
  }
}
