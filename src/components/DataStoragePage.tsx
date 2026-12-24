import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  Cloud,
  Cpu,
  Database,
  FileJson,
  HardDrive,
  LineChart,
  RotateCcw,
  Settings,
  Sliders,
  Trash2,
  AlertTriangle,
} from 'lucide-react';
import {
  clearAllExceptCloud,
  clearStorageCategory,
  formatStorageKb,
  getStorageBreakdown,
  resetAllStorage,
  StorageCategoryId,
  subscribeStorageChanges,
} from '../lib/storageManager';
import { langManager } from '../lib/i18n';
import { themeManager } from '../lib/themeManager';

interface DataStoragePageProps {
  onBack?: () => void;
}

type ConfirmAction =
  | { type: 'category'; category: StorageCategoryId; label: string }
  | { type: 'except_cloud' }
  | { type: 'reset_all' };

export const DataStoragePage: React.FC<DataStoragePageProps> = ({ onBack }) => {
  const [, setTick] = useState(0);
  const [confirmAction, setConfirmAction] = useState<ConfirmAction | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    const u1 = subscribeStorageChanges(() => setTick((v) => v + 1));
    const u2 = langManager.subscribe(() => setTick((v) => v + 1));
    const u3 = themeManager.subscribe(() => setTick((v) => v + 1));
    const timer = window.setInterval(() => setTick((v) => v + 1), 3000);
    return () => {
      u1();
      u2();
      u3();
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    if (!feedback) return;
    const t = window.setTimeout(() => setFeedback(null), 4000);
    return () => window.clearTimeout(t);
  }, [feedback]);

  const uk = langManager.lang === 'uk';
  const isDark = themeManager.theme === 'dark';
  const breakdown = getStorageBreakdown();

  const categories: Array<{
    id: StorageCategoryId;
    icon: React.FC<{ className?: string }>;
    color: string;
    title: string;
    desc: string;
  }> = [
    {
      id: 'history',
      icon: LineChart,
      color: 'text-cyan-500',
      title: uk ? 'Історія графіків' : 'Chart history',
      desc: uk
        ? 'Точки телеметрії для графіків (до 7 днів, макс. 5000 точок)'
        : 'Telemetry points for charts (up to 7 days, max 5000 points)',
    },
    {
      id: 'notifications',
      icon: Bell,
      color: 'text-amber-500',
      title: uk ? 'Історія сповіщень' : 'Notification history',
      desc: uk
        ? 'Журнал попереджень та подій (до 30 днів, макс. 200 записів)'
        : 'Alerts and events log (up to 30 days, max 200 entries)',
    },
    {
      id: 'saved_devices',
      icon: Cpu,
      color: 'text-emerald-500',
      title: uk ? 'Збережені пристрої' : 'Saved devices',
      desc: uk
        ? 'Відомі плати для перевірки оновлень (видаляються через 30 днів офлайн)'
        : 'Known boards for update checks (auto-removed after 30 days offline)',
    },
    {
      id: 'manifest_cache',
      icon: FileJson,
      color: 'text-sky-500',
      title: uk ? 'Кеш маніфесту' : 'Manifest cache',
      desc: uk
        ? 'Останній завантажений manifest.json прошивок (термін дії 24 год)'
        : 'Last downloaded firmware manifest.json (24h TTL)',
    },
    {
      id: 'thresholds',
      icon: Sliders,
      color: 'text-violet-500',
      title: uk ? 'Пороги' : 'Thresholds',
      desc: uk
        ? 'Налаштовані межі напруги, струму, температури та заряду'
        : 'Configured voltage, current, temperature, and charge alert limits',
    },
    {
      id: 'settings',
      icon: Settings,
      color: 'text-slate-400',
      title: uk ? 'Налаштування' : 'Settings',
      desc: uk
        ? 'Мова, тема, розмір шрифту, параметри підключення, історія спроб OTA'
        : 'Language, theme, text size, connection options, OTA attempt history',
    },
  ];

  const executeConfirmed = () => {
    if (!confirmAction) return;
    if (confirmAction.type === 'category') {
      clearStorageCategory(confirmAction.category);
      setFeedback(
        uk
          ? `Очищено: ${confirmAction.label}`
          : `Cleared: ${confirmAction.label}`
      );
    } else if (confirmAction.type === 'except_cloud') {
      clearAllExceptCloud();
      setFeedback(
        uk
          ? 'Локальні дані очищено. Вхід до хмари збережено.'
          : 'Local data cleared. Cloud login preserved.'
      );
    } else if (confirmAction.type === 'reset_all') {
      resetAllStorage();
      setFeedback(
        uk
          ? 'Усі локальні дані та параметри входу скинуто.'
          : 'All local data and cloud login settings have been reset.'
      );
    }
    setConfirmAction(null);
    setTick((v) => v + 1);
  };

  return (
    <div className="space-y-5 max-w-4xl mx-auto">
      {/* Header Card */}
      <div className="jbd-card rounded-2xl p-5 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start sm:items-center gap-3">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              aria-label={uk ? 'Назад' : 'Back'}
              className="min-h-[44px] min-w-[44px] rounded-xl border inline-flex items-center justify-center cursor-pointer transition-colors hover:bg-slate-500/10 shrink-0"
              style={{
                backgroundColor: 'var(--bg-card-alt)',
                borderColor: 'var(--border-card)',
                color: 'var(--text-primary)',
              }}
            >
              <ArrowLeft className="w-5 h-5" aria-hidden="true" />
            </button>
          )}
          <div>
            <h2 className="text-lg font-extrabold flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>
              <HardDrive className="w-5 h-5 text-cyan-500 shrink-0" aria-hidden="true" />
              <span>{uk ? 'Дані та пам’ять' : 'Data & storage'}</span>
            </h2>
            <p className="text-xs sm:text-sm mt-0.5" style={{ color: 'var(--text-muted)' }}>
              {uk
                ? 'Керування даними додатка, що зберігаються у цьому браузері.'
                : 'Manage application data stored locally in this browser.'}
            </p>
          </div>
        </div>

        <div
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border text-xs sm:text-sm font-bold shrink-0 self-start sm:self-center"
          style={{
            backgroundColor: 'var(--bg-card-alt)',
            borderColor: 'var(--border-card)',
            color: 'var(--text-primary)',
          }}
        >
          <Database className="w-4 h-4 text-cyan-500 shrink-0" aria-hidden="true" />
          <span>
            {uk ? 'Усього:' : 'Total:'} {formatStorageKb(breakdown.totalBytes, uk)}
          </span>
        </div>
      </div>

      {feedback && (
        <div
          role="status"
          className={`rounded-xl border px-4 py-2.5 text-xs sm:text-sm font-semibold ${
            isDark
              ? 'bg-emerald-950/40 border-emerald-700/60 text-emerald-200'
              : 'bg-emerald-50 border-emerald-300 text-emerald-900'
          }`}
        >
          {feedback}
        </div>
      )}

      {/* Categories List */}
      <div
        className="jbd-card rounded-2xl overflow-hidden divide-y shadow-sm"
        style={{ borderColor: 'var(--border-card)' }}
      >
        {categories.map((cat) => {
          const Icon = cat.icon;
          const bytes = breakdown.categories[cat.id]?.bytes || 0;
          const sizeStr = formatStorageKb(bytes, uk);
          return (
            <div
              key={cat.id}
              className="px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="flex items-start gap-3.5 min-w-0">
                <div
                  className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border mt-0.5 sm:mt-0"
                  style={{ backgroundColor: 'var(--bg-card-alt)', borderColor: 'var(--border-card)' }}
                >
                  <Icon className={`w-5 h-5 ${cat.color}`} aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>
                      {cat.title}
                    </span>
                    <span
                      className="text-xs font-mono px-2 py-0.5 rounded-md border"
                      style={{
                        backgroundColor: 'var(--bg-card-alt)',
                        borderColor: 'var(--border-card)',
                        color: 'var(--text-muted)',
                      }}
                    >
                      {sizeStr}
                    </span>
                  </div>
                  <p className="text-xs leading-snug mt-0.5" style={{ color: 'var(--text-muted)' }}>
                    {cat.desc}
                  </p>
                </div>
              </div>

              <button
                type="button"
                disabled={bytes === 0}
                onClick={() =>
                  setConfirmAction({
                    type: 'category',
                    category: cat.id,
                    label: cat.title,
                  })
                }
                className={`min-h-[44px] px-4 py-2 rounded-xl border text-xs font-bold inline-flex items-center justify-center gap-1.5 shrink-0 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                  isDark
                    ? 'border-slate-700 hover:bg-slate-800 text-slate-200'
                    : 'border-slate-300 hover:bg-slate-100 text-slate-800'
                }`}
              >
                <Trash2 className="w-3.5 h-3.5 text-rose-500 shrink-0" aria-hidden="true" />
                <span>{uk ? 'Очистити' : 'Clear'}</span>
              </button>
            </div>
          );
        })}

        {/* Cloud Login summary row (preserved by partial clear) */}
        <div className="px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 opacity-85">
          <div className="flex items-start gap-3.5 min-w-0">
            <div
              className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border"
              style={{ backgroundColor: 'var(--bg-card-alt)', borderColor: 'var(--border-card)' }}
            >
              <Cloud className="w-5 h-5 text-cyan-500" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>
                  {uk ? 'Вхід до хмари (MQTT)' : 'Cloud login (MQTT)'}
                </span>
                <span
                  className="text-xs font-mono px-2 py-0.5 rounded-md border"
                  style={{
                    backgroundColor: 'var(--bg-card-alt)',
                    borderColor: 'var(--border-card)',
                    color: 'var(--text-muted)',
                  }}
                >
                  {formatStorageKb(breakdown.cloudBytes, uk)}
                </span>
              </div>
              <p className="text-xs leading-snug mt-0.5" style={{ color: 'var(--text-muted)' }}>
                {uk
                  ? 'Адреса брокера, порт, логін та префікс. Очищається лише при повному скиданні.'
                  : 'Broker host, port, username, and prefix. Only removed on full reset.'}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Bulk Actions */}
      <div className="jbd-card rounded-2xl p-5 shadow-sm flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => setConfirmAction({ type: 'except_cloud' })}
          className="min-h-[44px] px-4 py-2.5 rounded-xl border text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors hover:bg-amber-500/10 border-amber-500/40 text-amber-600 dark:text-amber-300"
        >
          <Trash2 className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{uk ? 'Очистити все, крім входу до хмари' : 'Clear all except cloud login'}</span>
        </button>

        <button
          type="button"
          onClick={() => setConfirmAction({ type: 'reset_all' })}
          className="min-h-[44px] px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors shadow-sm"
        >
          <RotateCcw className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{uk ? 'Скинути все' : 'Reset all'}</span>
        </button>
      </div>

      {/* Confirmation Modal */}
      {confirmAction && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
        >
          <div className="jbd-card w-full max-w-md rounded-2xl border p-6 space-y-4 shadow-2xl">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-500/15 text-rose-500 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-6 h-6" aria-hidden="true" />
              </div>
              <div>
                <h3 className="text-base font-bold" style={{ color: 'var(--text-primary)' }}>
                  {confirmAction.type === 'category'
                    ? uk
                      ? `Очистити «${confirmAction.label}»?`
                      : `Clear "${confirmAction.label}"?`
                    : confirmAction.type === 'except_cloud'
                    ? uk
                      ? 'Очистити все, крім входу до хмари?'
                      : 'Clear all except cloud login?'
                    : uk
                    ? 'Скинути всі локальні дані?'
                    : 'Reset all local data?'}
                </h3>
              </div>
            </div>

            <p className="text-xs sm:text-sm leading-relaxed" style={{ color: 'var(--text-muted)' }}>
              {confirmAction.type === 'category'
                ? uk
                  ? 'Ці збережені дані буде видалено з пам’яті браузера без можливості відновлення.'
                  : 'This saved data will be permanently deleted from browser storage.'
                : confirmAction.type === 'except_cloud'
                ? uk
                  ? 'Буде видалено історію графіків, сповіщення, збережені пристрої, кеш маніфесту, пороги та налаштування. Дані входу до хмари (MQTT) залишаться.'
                  : 'Chart history, notifications, saved devices, manifest cache, thresholds, and settings will be deleted. Cloud (MQTT) login details will be kept.'
                : uk
                ? 'Буде видалено всі локальні дані браузера, включно з адресою брокера, логіном і паролем хмари (MQTT).'
                : 'All browser storage will be wiped, including MQTT cloud broker address, username, and password.'}
            </p>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="min-h-[44px] px-4 py-2 rounded-xl border text-xs sm:text-sm font-semibold cursor-pointer hover:bg-slate-500/10"
                style={{ borderColor: 'var(--border-card)', color: 'var(--text-primary)' }}
              >
                {uk ? 'Скасувати' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={executeConfirmed}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs sm:text-sm font-bold cursor-pointer"
              >
                {uk ? 'Підтвердити' : 'Confirm'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
