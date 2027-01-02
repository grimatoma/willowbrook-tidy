import type { ActiveMission, MissionSpec } from "../data/types";

export class MissionManager {
  /** Fixed positional mission slots (null = slot finished at end of level). */
  slots: Array<ActiveMission | null> = [];
  totalItemsTarget = 0;
  totalItemsCollected = 0;

  private pendingQueue: ActiveMission[] = [];
  private slotCount = 2;

  /** Non-null active missions (helper for checks/tests). */
  get activeMissions(): ActiveMission[] {
    return this.slots.filter((m): m is ActiveMission => m !== null);
  }

  setup(missionQueue: MissionSpec[], initialSlots: number, maxSlots: number): void {
    // Keep a steady, predictable slot count for the entire chapter (never pops a 3rd box in/out)
    this.slotCount = Math.max(1, Math.min(initialSlots, maxSlots));
    this.slots = new Array<ActiveMission | null>(this.slotCount).fill(null);
    this.pendingQueue = [];
    this.totalItemsTarget = 0;
    this.totalItemsCollected = 0;

    missionQueue.forEach((m, i) => {
      this.totalItemsTarget += m.target;
      this.pendingQueue.push({
        uid: i + 1,
        categoryId: m.categoryId,
        target: m.target,
        collected: 0,
      });
    });

    this.refillSlots();
  }

  findActiveMissionIndex(categoryId: string): number {
    for (let i = 0; i < this.slots.length; i++) {
      const m = this.slots[i];
      if (m && m.categoryId === categoryId && m.collected < m.target) {
        return i;
      }
    }
    return -1;
  }

  recordDelivery(slotIndex: number): { boxCompleted: boolean; allCompleted: boolean } {
    if (slotIndex < 0 || slotIndex >= this.slots.length) {
      return { boxCompleted: false, allCompleted: false };
    }
    const m = this.slots[slotIndex];
    if (!m) {
      return { boxCompleted: false, allCompleted: false };
    }

    m.collected++;
    this.totalItemsCollected++;

    if (m.collected >= m.target) {
      const finishedCategoryId = m.categoryId;
      // Clear ONLY this slot in-place so sibling quests never shift position!
      this.slots[slotIndex] = null;
      this.refillSlots(slotIndex, finishedCategoryId);
      const allCompleted =
        this.slots.every((s) => s === null) && this.pendingQueue.length === 0;
      return { boxCompleted: true, allCompleted };
    }
    return { boxCompleted: false, allCompleted: false };
  }

  /**
   * Previews the next non-duplicate quest waiting in the queue so the player can
   * strategically pre-stage blockers in the Golf-Par Bank.
   */
  peekNextMission(): ActiveMission | null {
    if (this.pendingQueue.length === 0) return null;
    const activeCats = new Set<string>();
    for (const s of this.slots) {
      if (s !== null) activeCats.add(s.categoryId);
    }
    const nextIdx = this.pendingQueue.findIndex((m) => !activeCats.has(m.categoryId));
    return nextIdx !== -1 ? this.pendingQueue[nextIdx] : this.pendingQueue[0];
  }

  /**
   * Fills any empty positional slots in-place without shifting existing quests,
   * strictly preventing duplicate categories from appearing simultaneously.
   */
  private refillSlots(preferredSlot?: number, avoidCategoryId?: string): void {
    const order: number[] = [];
    if (preferredSlot !== undefined && preferredSlot >= 0 && preferredSlot < this.slotCount) {
      order.push(preferredSlot);
    }
    for (let i = 0; i < this.slotCount; i++) {
      if (i !== preferredSlot) order.push(i);
    }

    for (const slotIdx of order) {
      if (this.slots[slotIdx] !== null) continue;
      if (this.pendingQueue.length === 0) break;

      const activeCats = new Set<string>();
      for (const s of this.slots) {
        if (s !== null) activeCats.add(s.categoryId);
      }

      // First prefer a non-duplicate category different from the one that just completed
      let nextIdx = -1;
      if (avoidCategoryId && slotIdx === preferredSlot) {
        nextIdx = this.pendingQueue.findIndex(
          (m) => !activeCats.has(m.categoryId) && m.categoryId !== avoidCategoryId
        );
      }
      if (nextIdx === -1) {
        nextIdx = this.pendingQueue.findIndex((m) => !activeCats.has(m.categoryId));
      }
      if (nextIdx === -1) {
        // Wait until the active wave of that category finishes so we never show duplicates
        continue;
      }

      const [picked] = this.pendingQueue.splice(nextIdx, 1);
      this.slots[slotIdx] = picked;
    }
  }
}
