// Persisted UI accessibility & safety preferences (Expert Mode & Font Scale)
import { LS_KEYS, onStorageCategoryReset, safeGetItem, safeSetItem } from './storageManager';

export type FontScale = 's' | 'm' | 'l';

type Listener = () => void;

class AppSettingsManager {
  private _expertMode: boolean = false;
  private _fontScale: FontScale = 'm';
  private listeners: Set<Listener> = new Set();

  constructor() {
    this._expertMode = safeGetItem(LS_KEYS.EXPERT_MODE) === 'true';
    const fs = safeGetItem(LS_KEYS.FONT_SCALE) as FontScale | null;
    if (fs === 's' || fs === 'm' || fs === 'l') {
      this._fontScale = fs;
    }
    this.applyFontScale();
    onStorageCategoryReset('settings', () => {
      this._expertMode = false;
      this._fontScale = 'm';
      this.applyFontScale();
      this.notify();
    });
  }

  public get expertMode(): boolean {
    return this._expertMode;
  }

  public setExpertMode(enabled: boolean) {
    this._expertMode = enabled;
    safeSetItem(LS_KEYS.EXPERT_MODE, enabled ? 'true' : 'false');
    this.notify();
  }

  public get fontScale(): FontScale {
    return this._fontScale;
  }

  public setFontScale(scale: FontScale) {
    if (this._fontScale === scale) return;
    this._fontScale = scale;
    safeSetItem(LS_KEYS.FONT_SCALE, scale);
    this.applyFontScale();
    this.notify();
  }

  private applyFontScale() {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    root.classList.remove('font-scale-s', 'font-scale-m', 'font-scale-l');
    root.classList.add(`font-scale-${this._fontScale}`);
  }

  public subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify() {
    this.listeners.forEach((fn) => fn());
  }
}

export const appSettings = new AppSettingsManager();
