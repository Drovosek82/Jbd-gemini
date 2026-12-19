import React, { useState, useEffect } from 'react';
import { bleManager } from '../lib/bleManager';
import { langManager, translations } from '../lib/i18n';
import { NotificationThresholds } from '../types/bms';
import { playWarningBeep, playDangerAlarm } from '../lib/soundAlerts';
import { InfoTip } from './InfoTip';
import {
  Bell,
  Volume2,
  ShieldAlert,
  Battery,
  Thermometer,
  Zap,
  Activity,
  Save,
  CheckCircle,
  RotateCcw,
} from 'lucide-react';

export const NotificationSettings: React.FC = () => {
  const [, setTick] = useState(0);
  const [formState, setFormState] = useState<NotificationThresholds>({ ...bleManager.thresholds });
  const [saveSuccess, setSaveSuccess] = useState(false);

  useEffect(() => {
    const unsubBle = bleManager.subscribe(() => setTick((t) => t + 1));
    const unsubLang = langManager.subscribe(() => setTick((t) => t + 1));
    return () => {
      unsubBle();
      unsubLang();
    };
  }, []);

  const lang = langManager.lang;
  const uk = lang === 'uk';
  const t = translations[lang].notificationsPage;

  useEffect(() => {
    setFormState({ ...bleManager.thresholds });
  }, [bleManager.thresholds]);

  const handleChange = (key: keyof NotificationThresholds, value: number | boolean) => {
    setFormState((prev) => ({
      ...prev,
      [key]: value,
    }));
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    bleManager.saveThresholds(formState);
    setSaveSuccess(true);
    setTimeout(() => setSaveSuccess(false), 2500);
  };

  const handleResetDefault = () => {
    const defaultVals: NotificationThresholds = {
      socLow: 20,
      socCriticalLow: 10,
      socHigh: 95,
      socEnabled: true,
      tempHigh: 45,
      tempCriticalHigh: 55,
      tempLow: 0,
      tempEnabled: true,
      voltageLow: 44.0,
      voltageHigh: 58.4,
      voltageEnabled: true,
      currentDischargeMax: 100,
      currentChargeMax: 50,
      currentEnabled: true,
      deltaVoltageMax: 40,
      deltaEnabled: true,
      soundEnabled: true,
      browserNotificationsEnabled: bleManager.thresholds.browserNotificationsEnabled,
    };
    setFormState(defaultVals);
    bleManager.saveThresholds(defaultVals);
  };

  const inputCls =
    'w-full rounded-xl px-3 py-2.5 text-sm font-mono border focus:border-cyan-500 focus:outline-none min-h-[44px]';

  const renderToggle = (checked: boolean, onChange: (v: boolean) => void, ariaLabel: string, colorClass: string) => (
    <label className="relative inline-flex items-center cursor-pointer min-w-[44px] min-h-[44px] justify-end">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        aria-label={ariaLabel}
        className="sr-only peer"
      />
      <div
        className={`w-11 h-6 bg-slate-500/40 rounded-full peer peer-checked:after:translate-x-5 after:content-[''] after:absolute after:top-[12px] after:right-[22px] after:bg-white after:rounded-full after:h-5 after:w-5 after:transition-all ${colorClass}`}
      />
    </label>
  );

  return (
    <div className="space-y-5">
      {/* Header Info */}
      <div className="jbd-card rounded-2xl p-5 sm:p-6 shadow-lg flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>
            <Bell className="w-5 h-5 text-cyan-600 dark:text-cyan-400" aria-hidden="true" />
            <span>{uk ? 'Сповіщення та пороги' : 'Alerts & Thresholds'}</span>
          </h2>
          <p className="text-xs mt-1 leading-relaxed" style={{ color: 'var(--text-muted)' }}>
            {uk
              ? 'Виберіть, при яких значеннях додаток має попереджати вас. Усі спрацьовані повідомлення з’являються у вкладці «Сповіщення».'
              : 'Choose when the app should warn you. All triggered alerts appear in the "Alerts" tab.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => playWarningBeep()}
            className="min-h-[44px] px-3.5 py-2 rounded-xl border jbd-card-alt text-xs font-semibold flex items-center gap-1.5 transition-opacity hover:opacity-85 cursor-pointer"
            style={{ color: 'var(--text-primary)' }}
          >
            <Volume2 className="w-4 h-4 text-amber-600 dark:text-amber-400" aria-hidden="true" />
            <span>{t.testWarning}</span>
          </button>
          <button
            type="button"
            onClick={() => playDangerAlarm()}
            className="min-h-[44px] px-3.5 py-2 rounded-xl border jbd-card-alt text-xs font-semibold flex items-center gap-1.5 transition-opacity hover:opacity-85 cursor-pointer"
            style={{ color: 'var(--text-primary)' }}
          >
            <ShieldAlert className="w-4 h-4 text-rose-600 dark:text-rose-400" aria-hidden="true" />
            <span>{t.testAlarm}</span>
          </button>
        </div>
      </div>

      <form onSubmit={handleSave} className="space-y-5">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {/* 1. Charge Level Thresholds (SOC %) */}
          <div className="jbd-card rounded-2xl p-5 sm:p-6 shadow-lg space-y-4">
            <div className="flex items-center justify-between border-b pb-3" style={{ borderColor: 'var(--border-card)' }}>
              <div className="flex items-center gap-2">
                <Battery className="w-5 h-5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                <h3 className="text-sm font-bold inline-flex items-center gap-1.5" style={{ color: 'var(--text-primary)' }}>
                  <span>{t.socTitle}</span>
                  <InfoTip term="soc" />
                </h3>
              </div>
              {renderToggle(
                formState.socEnabled,
                (v) => handleChange('socEnabled', v),
                t.socTitle,
                'peer-checked:bg-emerald-600'
              )}
            </div>

            <div className="space-y-5">
              <div>
                <label className="text-xs font-semibold mb-1.5 flex justify-between" style={{ color: 'var(--text-primary)' }}>
                  <span>{t.socLow}</span>
                  <span className="text-amber-700 dark:text-amber-400 font-mono font-bold">≤ {formState.socLow}%</span>
                </label>
                <input
                  type="range"
                  min="15"
                  max="40"
                  aria-label={t.socLow}
                  value={formState.socLow}
                  onChange={(e) => handleChange('socLow', Number(e.target.value))}
                  className="w-full h-3 accent-amber-500 cursor-pointer"
                />
              </div>

              <div>
                <label className="text-xs font-semibold mb-1.5 flex justify-between" style={{ color: 'var(--text-primary)' }}>
                  <span>{t.socCrit}</span>
                  <span className="text-rose-700 dark:text-rose-400 font-mono font-bold">≤ {formState.socCriticalLow}%</span>
                </label>
                <input
                  type="range"
                  min="5"
                  max="20"
                  aria-label={t.socCrit}
                  value={formState.socCriticalLow}
                  onChange={(e) => handleChange('socCriticalLow', Number(e.target.value))}
                  className="w-full h-3 accent-rose-500 cursor-pointer"
                />
              </div>

              <div>
                <label className="text-xs font-semibold mb-1.5 flex justify-between" style={{ color: 'var(--text-primary)' }}>
                  <span>{t.socFull}</span>
                  <span className="text-emerald-700 dark:text-emerald-400 font-mono font-bold">≥ {formState.socHigh}%</span>
                </label>
                <input
                  type="range"
                  min="85"
                  max="100"
                  aria-label={t.socFull}
                  value={formState.socHigh}
                  onChange={(e) => handleChange('socHigh', Number(e.target.value))}
                  className="w-full h-3 accent-emerald-500 cursor-pointer"
                />
              </div>
            </div>
          </div>

          {/* 2. Temperature Thresholds (°C) */}
          <div className="jbd-card rounded-2xl p-5 sm:p-6 shadow-lg space-y-4">
            <div className="flex items-center justify-between border-b pb-3" style={{ borderColor: 'var(--border-card)' }}>
              <div className="flex items-center gap-2">
                <Thermometer className="w-5 h-5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                <h3 className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>{t.tempTitle}</h3>
              </div>
              {renderToggle(
                formState.tempEnabled,
                (v) => handleChange('tempEnabled', v),
                t.tempTitle,
                'peer-checked:bg-amber-600'
              )}
            </div>

            <div className="space-y-5">
              <div>
                <label className="text-xs font-semibold mb-1.5 flex justify-between" style={{ color: 'var(--text-primary)' }}>
                  <span>{t.tempHigh}</span>
                  <span className="text-amber-700 dark:text-amber-400 font-mono font-bold">≥ {formState.tempHigh} °C</span>
                </label>
                <input
                  type="range"
                  min="35"
                  max="60"
                  aria-label={t.tempHigh}
                  value={formState.tempHigh}
                  onChange={(e) => handleChange('tempHigh', Number(e.target.value))}
                  className="w-full h-3 accent-amber-500 cursor-pointer"
                />
              </div>

              <div>
                <label className="text-xs font-semibold mb-1.5 flex justify-between" style={{ color: 'var(--text-primary)' }}>
                  <span>{t.tempCrit}</span>
                  <span className="text-rose-700 dark:text-rose-400 font-mono font-bold">≥ {formState.tempCriticalHigh} °C</span>
                </label>
                <input
                  type="range"
                  min="50"
                  max="75"
                  aria-label={t.tempCrit}
                  value={formState.tempCriticalHigh}
                  onChange={(e) => handleChange('tempCriticalHigh', Number(e.target.value))}
                  className="w-full h-3 accent-rose-500 cursor-pointer"
                />
              </div>

              <div>
                <label className="text-xs font-semibold mb-1.5 flex justify-between" style={{ color: 'var(--text-primary)' }}>
                  <span>{t.tempLow}</span>
                  <span className="text-cyan-700 dark:text-cyan-400 font-mono font-bold">≤ {formState.tempLow} °C</span>
                </label>
                <input
                  type="range"
                  min="-10"
                  max="15"
                  aria-label={t.tempLow}
                  value={formState.tempLow}
                  onChange={(e) => handleChange('tempLow', Number(e.target.value))}
                  className="w-full h-3 accent-cyan-500 cursor-pointer"
                />
              </div>
            </div>
          </div>

          {/* 3. Voltage Thresholds (V) */}
          <div className="jbd-card rounded-2xl p-5 sm:p-6 shadow-lg space-y-4">
            <div className="flex items-center justify-between border-b pb-3" style={{ borderColor: 'var(--border-card)' }}>
              <div className="flex items-center gap-2">
                <Zap className="w-5 h-5 text-cyan-600 dark:text-cyan-400" aria-hidden="true" />
                <h3 className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>{t.voltageTitle}</h3>
              </div>
              {renderToggle(
                formState.voltageEnabled,
                (v) => handleChange('voltageEnabled', v),
                t.voltageTitle,
                'peer-checked:bg-cyan-600'
              )}
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold mb-1" style={{ color: 'var(--text-primary)' }}>
                  {t.minVoltage}
                </label>
                <input
                  type="number"
                  step="0.1"
                  aria-label={t.minVoltage}
                  value={formState.voltageLow}
                  onChange={(e) => handleChange('voltageLow', Number(e.target.value))}
                  className={inputCls}
                  style={{
                    backgroundColor: 'var(--bg-card-alt)',
                    borderColor: 'var(--border-card)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1" style={{ color: 'var(--text-primary)' }}>
                  {t.maxVoltage}
                </label>
                <input
                  type="number"
                  step="0.1"
                  aria-label={t.maxVoltage}
                  value={formState.voltageHigh}
                  onChange={(e) => handleChange('voltageHigh', Number(e.target.value))}
                  className={inputCls}
                  style={{
                    backgroundColor: 'var(--bg-card-alt)',
                    borderColor: 'var(--border-card)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>
            </div>
          </div>

          {/* 4. Current & Imbalance Thresholds */}
          <div className="jbd-card rounded-2xl p-5 sm:p-6 shadow-lg space-y-4">
            <div className="flex items-center justify-between border-b pb-3" style={{ borderColor: 'var(--border-card)' }}>
              <div className="flex items-center gap-2">
                <Activity className="w-5 h-5 text-purple-600 dark:text-purple-400" aria-hidden="true" />
                <h3 className="text-sm font-bold inline-flex items-center gap-1.5" style={{ color: 'var(--text-primary)' }}>
                  <span>{t.currentDeltaTitle}</span>
                  <InfoTip term="deltaV" />
                </h3>
              </div>
              {renderToggle(
                formState.currentEnabled,
                (v) => handleChange('currentEnabled', v),
                t.currentDeltaTitle,
                'peer-checked:bg-purple-600'
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold mb-1" style={{ color: 'var(--text-primary)' }}>
                  {t.maxDischarge}
                </label>
                <input
                  type="number"
                  aria-label={t.maxDischarge}
                  value={formState.currentDischargeMax}
                  onChange={(e) => handleChange('currentDischargeMax', Number(e.target.value))}
                  className={inputCls}
                  style={{
                    backgroundColor: 'var(--bg-card-alt)',
                    borderColor: 'var(--border-card)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1" style={{ color: 'var(--text-primary)' }}>
                  {t.maxCharge}
                </label>
                <input
                  type="number"
                  aria-label={t.maxCharge}
                  value={formState.currentChargeMax}
                  onChange={(e) => handleChange('currentChargeMax', Number(e.target.value))}
                  className={inputCls}
                  style={{
                    backgroundColor: 'var(--bg-card-alt)',
                    borderColor: 'var(--border-card)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1" style={{ color: 'var(--text-primary)' }}>
                  {t.maxDelta}
                </label>
                <input
                  type="number"
                  aria-label={t.maxDelta}
                  value={formState.deltaVoltageMax}
                  onChange={(e) => handleChange('deltaVoltageMax', Number(e.target.value))}
                  className={inputCls}
                  style={{
                    backgroundColor: 'var(--bg-card-alt)',
                    borderColor: 'var(--border-card)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>
            </div>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="jbd-card rounded-2xl p-4 shadow-lg flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          <button
            type="button"
            onClick={handleResetDefault}
            className="min-h-[44px] px-4 py-2.5 rounded-xl border jbd-card-alt text-xs font-semibold flex items-center justify-center gap-2 transition-opacity hover:opacity-85 cursor-pointer"
            style={{ color: 'var(--text-primary)' }}
          >
            <RotateCcw className="w-4 h-4" aria-hidden="true" />
            <span>{uk ? 'Повернути заводські значення' : 'Restore defaults'}</span>
          </button>

          <div className="flex flex-col sm:flex-row items-center gap-3">
            {saveSuccess && (
              <span className="text-xs text-emerald-700 dark:text-emerald-400 font-semibold flex items-center gap-1">
                <CheckCircle className="w-4 h-4" aria-hidden="true" /> {t.savedSuccess}
              </span>
            )}
            <button
              type="submit"
              className="w-full sm:w-auto min-h-[44px] px-6 py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-bold text-xs flex items-center justify-center gap-2 shadow cursor-pointer"
            >
              <Save className="w-4 h-4" aria-hidden="true" />
              <span>{t.saveBtn}</span>
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};
