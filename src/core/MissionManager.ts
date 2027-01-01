import type { ActiveMission, MissionSpec } from "../data/types";

export class MissionManager {
  activeMissions: ActiveMission[] = [];
  totalItemsTarget = 0;
  totalItemsCollected = 0;

  private pendingQueue: ActiveMission[] = [];
  private initialSlots = 2;
  private maxSlots = 3;
  private completedCount = 0;

  setup(missionQueue: MissionSpec[], initialSlots: number, maxSlots: number): void {
    this.activeMissions = [];
    this.pendingQueue = [];
    this.initialSlots = initialSlots;
    this.maxSlots = maxSlots;
    this.completedCount = 0;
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
    for (let i = 0; i < this.activeMissions.length; i++) {
      const m = this.activeMissions[i];
      if (m.categoryId === categoryId && m.collected < m.target) {
        return i;
      }
    }
    return -1;
  }

  recordDelivery(slotIndex: number): { boxCompleted: boolean; allCompleted: boolean } {
    if (slotIndex < 0 || slotIndex >= this.activeMissions.length) {
      return { boxCompleted: false, allCompleted: false };
    }
    const m = this.activeMissions[slotIndex];
    m.collected++;
    this.totalItemsCollected++;
    if (m.collected >= m.target) {
      this.activeMissions.splice(slotIndex, 1);
      this.completedCount++;
      this.refillSlots();
      const allCompleted = this.activeMissions.length === 0 && this.pendingQueue.length === 0;
      return { boxCompleted: true, allCompleted };
    }
    return { boxCompleted: false, allCompleted: false };
  }

  /**
   * Refills empty active mission slots while strictly preventing duplicate categories
   * from appearing simultaneously.
   */
  private refillSlots(): void {
    const cap = this.completedCount >= 1 ? this.maxSlots : this.initialSlots;
    while (this.activeMissions.length < cap && this.pendingQueue.length > 0) {
      const activeCats = new Set(this.activeMissions.map((m) => m.categoryId));
      const nextIdx = this.pendingQueue.findIndex((m) => !activeCats.has(m.categoryId));
      if (nextIdx === -1) {
        // Wait until the currently active wave of that category finishes so we never show duplicates!
        break;
      }
      const [picked] = this.pendingQueue.splice(nextIdx, 1);
      this.activeMissions.push(picked);
    }
  }
}
