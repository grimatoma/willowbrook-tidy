import type { SaveData, SaveSettings, SceneRecord } from "../data/types";

const STORAGE_KEY = "willowbrook_tidy_save_v1";

const DEFAULT_SETTINGS: SaveSettings = {
  occlusionThreshold: 0.3,
  tiltAngleDeg: 22,
  showTimer: true,
  sfxEnabled: true,
  debugOverlay: false,
};

export class SaveManager {
  data: SaveData = {
    scenes: {},
    settings: { ...DEFAULT_SETTINGS },
  };

  constructor() {
    this.load();
  }

  load(): void {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<SaveData>;
      if (parsed.scenes && typeof parsed.scenes === "object") {
        this.data.scenes = parsed.scenes;
      }
      if (parsed.settings && typeof parsed.settings === "object") {
        this.data.settings = { ...DEFAULT_SETTINGS, ...parsed.settings };
      }
    } catch {
      // Ignore storage failures in restricted contexts
    }
  }

  save(): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.data));
    } catch {
      // Ignore storage quota errors
    }
  }

  updateSetting<K extends keyof SaveSettings>(key: K, value: SaveSettings[K]): void {
    this.data.settings[key] = value;
    this.save();
  }

  isSceneCompleted(sceneId: string): boolean {
    return Boolean(this.data.scenes[sceneId]?.completed);
  }

  isSceneUnlocked(sceneIndex: number): boolean {
    if (sceneIndex <= 0) return true;
    return this.isSceneCompleted(`scene_${sceneIndex}`);
  }

  getSceneRecord(sceneId: string): SceneRecord | null {
    return this.data.scenes[sceneId] ?? null;
  }

  recordSceneClear(
    sceneId: string,
    parScore: number,
    peakBank: number,
    elapsedSec: number,
    parTimeSec: number
  ): void {
    const prev = this.data.scenes[sceneId];
    const next: SceneRecord = {
      completed: true,
      clears: (prev?.clears ?? 0) + 1,
      bestParScore: prev ? Math.min(prev.bestParScore, parScore) : parScore,
      bestPeakBank: prev ? Math.min(prev.bestPeakBank, peakBank) : peakBank,
      bestTimeSec: prev ? Math.min(prev.bestTimeSec, elapsedSec) : elapsedSec,
      earnedParStamp: Boolean(prev?.earnedParStamp) || parScore <= 0,
      earnedPaceStamp: Boolean(prev?.earnedPaceStamp) || elapsedSec <= parTimeSec,
    };
    this.data.scenes[sceneId] = next;
    this.save();
  }

  resetProgress(): void {
    this.data.scenes = {};
    this.save();
  }
}
