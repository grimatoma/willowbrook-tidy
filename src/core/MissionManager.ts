import type { ActiveMission, MissionSpec } from "../data/types";

export class MissionManager {
  activeMissions: ActiveMission[] = [];
  totalItemsTarget = 0;
  totalItemsCollected = 0;

  private queue: ActiveMission[] = [];
  private nextQueueIdx = 0;
  private initialSlots = 2;
  private maxSlots = 3;
  private completedCount = 0;

  setup(missionQueue: MissionSpec[], initialSlots: number, maxSlots: number): void {
    this.activeMissions = [];
    this.queue = [];
    this.nextQueueIdx = 0;
    this.initialSlots = initialSlots;
    this.maxSlots = maxSlots;
    this.completedCount = 0;
    this.totalItemsTarget = 0;
    this.totalItemsCollected = 0;

    missionQueue.forEach((m, i) => {
      this.totalItemsTarget += m.target;
      this.queue.push({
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
      const allCompleted = this.activeMissions.length === 0 && this.nextQueueIdx >= this.queue.length;
      return { boxCompleted: true, allCompleted };
    }
    return { boxCompleted: false, allCompleted: false };
  }

  private refillSlots(): void {
    const cap = this.completedCount >= 1 ? this.maxSlots : this.initialSlots;
    while (this.activeMissions.length < cap && this.nextQueueIdx < this.queue.length) {
      this.activeMissions.push(this.queue[this.nextQueueIdx++]);
    }
  }
}
