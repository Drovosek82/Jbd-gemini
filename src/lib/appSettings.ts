// Persisted UI accessibility & safety preferences (Expert Mode & Font Scale)

export type FontScale = 's' | 'm' | 'l';

const LS_EXPERT_MODE = 'jbd_expert_mode_v1';
const LS_FONT_SCALE = 'jbd_font_scale_v1';

type Listener = () => void;

class AppSettingsManager {
  private _expertMode: boolean = false;
  private _fontScale: FontScale = 'm';
  private listeners: Set<Listener> = new Set();

  constructor() {
    try {
      this._expertMode = localStorage.getItem(LS_EXPERT_MODE) === 'true';
    } catch {
      this._expertMode = false;
    }
    try {
      const fs = localStorage.getItem(LS_FONT_SCALE) as FontScale | null;
      if (fs === 's' || fs === 'm' || fs === 'l') {
        this._fontScale = fs;
      }
    } catch {
      this._fontScale = 'm';
    }
    this.applyFontScale();
  }

  public get expertMode(): boolean {
    return this._expertMode;
  }

  public setExpertMode(enabled: boolean) {
    this._expertMode = enabled;
    try {
      localStorage.setItem(LS_EXPERT_MODE, enabled ? 'true' : 'false');
    } catch {
      // ignore storage errors
    }
    this.notify();
  }

  public get fontScale(): FontScale {
    return this._fontScale;
  }

  public setFontScale(scale: FontScale) {
    if (this._fontScale === scale) return;
    this._fontScale = scale;
    try {
      localStorage.setItem(LS_FONT_SCALE, scale);
    } catch {
      // ignore storage errors
    }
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
