import React, { useState, useEffect } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  Info,
  ChevronDown,
  ChevronRight,
  CheckCheck,
  Trash2,
  Sliders,
} from 'lucide-react';
import { bleManager } from '../lib/bleManager';
import { mqttCloudService } from '../lib/mqttCloudService';
import { langManager } from '../lib/i18n';
import { themeManager } from '../lib/themeManager';
import { AlertNotificationItem, AlertSeverity } from '../types/bms';

interface AlertsPageProps {
  onOpenThresholds: () => void;
}

function getAlertExplanation(item: AlertNotificationItem, uk: boolean): { meaning: string; action: string } {
  if (item.isOfflineNotice) {
    return {
      meaning: uk
        ? 'Зараз немає активного з’єднання з жодним пристроєм або дані застаріли.'
        : 'There is currently no active connection to any device or data is stale.',
      action: uk
        ? 'Сповіщення про пороги призупинено. Підключіть Bluetooth, Wi-Fi або Хмару (MQTT), щоб бачити живий стан.'
        : 'Threshold alerts are paused. Connect Bluetooth, Wi-Fi, or Cloud (MQTT) to resume live monitoring.',
    };
  }
  const hay = `${item.title} ${item.message} ${item.paramKey}`.toLowerCase();

  if (hay.includes('short') || hay.includes('коротк')) {
    return {
      meaning: uk
        ? 'Виявлено коротке замикання на виході батареї — захист миттєво вимкнув живлення.'
        : 'A short circuit was detected on the battery output and protection cut power immediately.',
      action: uk
        ? 'Вимкніть навантаження та інвертор, перевірте кабелі на пошкодження перед повторним увімкненням.'
        : 'Disconnect loads and the inverter, then inspect all cables before turning power back on.',
    };
  }
  if (hay.includes('temp') || hay.includes('темп') || hay.includes('перегр')) {
    return {
      meaning: uk
        ? 'Батарея нагрілася або охолола за межі комфортної роботи.'
        : 'Battery temperature moved outside its comfortable operating range.',
      action: uk
        ? 'Зменште навантаження або струм заряду та перевірте вентиляцію поруч із батареєю.'
        : 'Reduce load or charging current and check ventilation around the battery.',
    };
  }
  if (hay.includes('delta') || hay.includes('різниц') || hay.includes('дисбал') || hay.includes('баланс')) {
    return {
      meaning: uk
        ? 'Окремі комірки мають різну напругу — одна заряджається швидше за інші.'
        : 'Individual cells have uneven voltage — one fills up faster than the others.',
      action: uk
        ? 'Дайте батареї спокійно постояти на повному заряді, щоб увімкнулося балансування комірок.'
        : 'Let the battery rest near full charge so cell balancing can equalize them.',
    };
  }
  if (hay.includes('soc') || hay.includes('заряд') || hay.includes('low') || hay.includes('низьк')) {
    return {
      meaning: uk
        ? 'Рівень заряду батареї наближається до нижньої межі.'
        : 'Battery charge level is approaching the low limit.',
      action: uk
        ? 'Підключіть заряджання або вимкніть другорядні прилади, щоб зберегти енергію.'
        : 'Start charging or turn off non-essential appliances to save power.',
    };
  }
  if (hay.includes('volt') || hay.includes('напруг')) {
    return {
      meaning: uk
        ? 'Напруга батареї або комірки вийшла за налаштовану межу.'
        : 'Battery or cell voltage moved outside the configured threshold.',
      action: uk
        ? 'Перевірте налаштування зарядного пристрою та відкрийте вкладку «Батареї → Комірки».'
        : 'Check charger settings and inspect the "Batteries → Cells" view.',
    };
  }
  if (hay.includes('curr') || hay.includes('струм')) {
    return {
      meaning: uk
        ? 'Через батарею проходить занадто великий струм заряду або розряду.'
        : 'Too much charging or discharging current is flowing through the battery.',
      action: uk
        ? 'Вимкніть частину потужних приладів або обмежте струм на інверторі.'
        : 'Turn off some heavy loads or lower the current limit on your inverter.',
    };
  }
  if (item.severity === 'danger') {
    return {
      meaning: uk
        ? 'Спрацювало критичне попередження, яке може зупинити живлення.'
        : 'A critical alert occurred that may interrupt power.',
      action: uk
        ? 'Перевірте стан батареї на вкладці «Батареї» та усуньте причину.'
        : 'Open "Batteries" to inspect live status and resolve the cause.',
    };
  }
  if (item.severity === 'warning') {
    return {
      meaning: uk
        ? 'Показник наблизився до порогу, варто звернути увагу.'
        : 'A reading is close to a warning limit and needs attention.',
      action: uk
        ? 'Спостерігайте за показником; якщо він зростає, зменште навантаження.'
        : 'Monitor the reading and reduce load if it continues moving away from normal.',
    };
  }
  return {
    meaning: uk
      ? 'Інформаційне повідомлення про стан системи.'
      : 'Informational event about system state.',
    action: uk
      ? 'Жодних термінових дій не потрібно.'
      : 'No urgent action needed.',
  };
}

export const AlertsPage: React.FC<AlertsPageProps> = ({ onOpenThresholds }) => {
  const [, setTick] = useState(0);
  const [openGroups, setOpenGroups] = useState<Record<AlertSeverity, boolean>>({
    danger: true,
    warning: true,
    info: false,
  });

  useEffect(() => {
    const u1 = bleManager.subscribe(() => setTick((v) => v + 1));
    const u2 = langManager.subscribe(() => setTick((v) => v + 1));
    const u3 = themeManager.subscribe(() => setTick((v) => v + 1));
    const u4 = mqttCloudService.subscribe(() => setTick((v) => v + 1));
    const freshTimer = window.setInterval(() => setTick((v) => v + 1), 5000);
    return () => {
      u1();
      u2();
      u3();
      u4();
      window.clearInterval(freshTimer);
    };
  }, []);

  const uk = langManager.lang === 'uk';
  const isDark = themeManager.theme === 'dark';
  const hasLiveSource = bleManager.hasAnyLiveSource();
  const allAlerts = bleManager.notifications;
  const unreadCritWarn = bleManager.getUnreadLiveAlertCount();

  const groups: {
    key: AlertSeverity;
    title: string;
    icon: React.FC<{ className?: string }>;
    badgeLabel: string;
    accent: string;
    cardTone: string;
  }[] = [
    {
      key: 'danger',
      title: uk ? 'Критичні' : 'Critical',
      icon: AlertOctagon,
      badgeLabel: uk ? 'Критично' : 'Critical',
      accent: isDark ? 'text-rose-400' : 'text-rose-700',
      cardTone: isDark
        ? 'bg-rose-950/30 border-rose-500/40'
        : 'bg-rose-50 border-rose-300',
    },
    {
      key: 'warning',
      title: uk ? 'Попередження' : 'Warnings',
      icon: AlertTriangle,
      badgeLabel: uk ? 'Увага' : 'Warning',
      accent: isDark ? 'text-amber-300' : 'text-amber-800',
      cardTone: isDark
        ? 'bg-amber-950/30 border-amber-500/40'
        : 'bg-amber-50 border-amber-300',
    },
    {
      key: 'info',
      title: uk ? 'Інформація' : 'Information',
      icon: Info,
      badgeLabel: uk ? 'Інфо' : 'Info',
      accent: isDark ? 'text-cyan-300' : 'text-cyan-800',
      cardTone: isDark
        ? 'bg-cyan-950/25 border-cyan-500/35'
        : 'bg-cyan-50 border-cyan-200',
    },
  ];

  return (
    <div className="space-y-4 sm:space-y-5 max-w-4xl mx-auto">
      {/* Header & Actions */}
      <section className="jbd-card rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm">
        <div>
          <h2 className="text-lg font-extrabold" style={{ color: 'var(--text-primary)' }}>
            {uk ? 'Сповіщення' : 'Alerts'}
          </h2>
          <p className="text-xs sm:text-sm mt-0.5" style={{ color: 'var(--text-muted)' }}>
            {unreadCritWarn > 0
              ? uk
                ? `Непрочитаних важливих: ${unreadCritWarn}`
                : `Unread important alerts: ${unreadCritWarn}`
              : uk
              ? 'Усі важливі сповіщення прочитано.'
              : 'All important alerts have been read.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={allAlerts.every((n) => n.isRead)}
            onClick={() => bleManager.markAllNotificationsAsRead()}
            className="min-h-[44px] px-3.5 py-2 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
            style={{
              backgroundColor: 'var(--bg-card-alt)',
              borderColor: 'var(--border-card)',
              color: 'var(--text-primary)',
            }}
          >
            <CheckCheck className="w-4 h-4 text-emerald-500" aria-hidden="true" />
            <span>{uk ? 'Позначити прочитаними' : 'Mark all read'}</span>
          </button>

          <button
            type="button"
            onClick={onOpenThresholds}
            className="min-h-[44px] px-3.5 py-2 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            style={{
              backgroundColor: 'var(--bg-card-alt)',
              borderColor: 'var(--border-card)',
              color: 'var(--text-primary)',
            }}
          >
            <Sliders className="w-4 h-4 text-cyan-500" aria-hidden="true" />
            <span>{uk ? 'Пороги' : 'Thresholds'}</span>
          </button>

          {allAlerts.length > 0 && (
            <button
              type="button"
              onClick={() => bleManager.clearNotifications()}
              aria-label={uk ? 'Очистити журнал' : 'Clear alerts'}
              className="min-h-[44px] min-w-[44px] px-3 py-2 rounded-xl border text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer text-rose-500"
              style={{
                backgroundColor: 'var(--bg-card-alt)',
                borderColor: 'var(--border-card)',
              }}
            >
              <Trash2 className="w-4 h-4" aria-hidden="true" />
              <span className="hidden sm:inline">{uk ? 'Очистити' : 'Clear'}</span>
            </button>
          )}
        </div>
      </section>

      {/* Single neutral notice when no device is connected */}
      {!hasLiveSource && (
        <div
          className="rounded-2xl border p-4 flex items-start gap-3"
          style={{
            backgroundColor: 'var(--bg-card-alt)',
            borderColor: 'var(--border-card)',
            color: 'var(--text-primary)',
          }}
        >
          <Info className="w-5 h-5 shrink-0 mt-0.5 text-slate-400" aria-hidden="true" />
          <div className="space-y-0.5 text-xs sm:text-sm">
            <p className="font-bold">
              {uk ? "Немає з'єднання з пристроєм" : 'No connection to device'}
            </p>
            <p style={{ color: 'var(--text-muted)' }}>
              {uk
                ? 'Сповіщення про пороги заряду, напруги, температури й комірок вимкнені, поки немає живих даних.'
                : 'Charge, voltage, temperature, and cell alerts are paused until live data is available.'}
            </p>
          </div>
        </div>
      )}

      {/* Collapsible Groups */}
      {allAlerts.length === 0 ? (
        <div className="jbd-card rounded-2xl p-8 text-center space-y-2">
          <Info className="w-8 h-8 mx-auto text-emerald-500" aria-hidden="true" />
          <p className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>
            {uk ? 'Сповіщень поки немає' : 'No alerts yet'}
          </p>
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
            {uk
              ? 'Коли батарея наблизиться до порогу температури, заряду або напруги, тут з’явиться підказка.'
              : 'Whenever a battery reaches a temperature, charge, or voltage limit, guidance will appear here.'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {groups.map((grp) => {
            const items = allAlerts.filter((n) => n.severity === grp.key);
            const unreadCount = hasLiveSource
              ? items.filter((n) => !n.isRead && !n.isStale && n.origin !== 'system').length
              : 0;
            const isOpen = openGroups[grp.key];
            const Icon = grp.icon;

            return (
              <section key={grp.key} className="jbd-card rounded-2xl overflow-hidden shadow-sm">
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => setOpenGroups((prev) => ({ ...prev, [grp.key]: !prev[grp.key] }))}
                  className="w-full min-h-[54px] px-4 sm:px-5 py-3 flex items-center justify-between gap-2 text-left cursor-pointer"
                >
                  <div className="flex items-center gap-2.5">
                    <Icon className={`w-5 h-5 shrink-0 ${grp.accent}`} />
                    <span className="text-sm sm:text-base font-bold" style={{ color: 'var(--text-primary)' }}>
                      {grp.title}
                    </span>
                    <span className="text-xs tabular-nums" style={{ color: 'var(--text-muted)' }}>
                      ({items.length})
                    </span>
                    {unreadCount > 0 && grp.key !== 'info' && (
                      <span className="px-2 py-0.5 rounded-full bg-rose-600 text-white text-[11px] font-bold">
                        {unreadCount} {uk ? 'нов.' : 'new'}
                      </span>
                    )}
                  </div>
                  {isOpen ? (
                    <ChevronDown className="w-5 h-5 shrink-0" style={{ color: 'var(--text-muted)' }} aria-hidden="true" />
                  ) : (
                    <ChevronRight className="w-5 h-5 shrink-0" style={{ color: 'var(--text-muted)' }} aria-hidden="true" />
                  )}
                </button>

                {isOpen && (
                  <div className="px-4 sm:px-5 pb-4 space-y-2.5 border-t pt-3" style={{ borderColor: 'var(--border-card)' }}>
                    {items.length === 0 ? (
                      <p className="text-xs py-2" style={{ color: 'var(--text-muted)' }}>
                        {uk ? 'У цій групі сповіщень немає.' : 'No alerts in this group.'}
                      </p>
                    ) : (
                      items.map((item) => {
                        const exp = getAlertExplanation(item, uk);
                        return (
                          <div
                            key={item.id}
                            onClick={() => bleManager.markNotificationAsRead(item.id)}
                            role="button"
                            tabIndex={0}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                bleManager.markNotificationAsRead(item.id);
                              }
                            }}
                            className={`p-3.5 rounded-xl border space-y-1.5 cursor-pointer transition-opacity ${grp.cardTone} ${
                              item.isRead ? 'opacity-75' : ''
                            }`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2 min-w-0">
                                <Icon className={`w-4 h-4 shrink-0 ${grp.accent}`} />
                                <span className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>
                                  {item.title}
                                </span>
                                {!item.isRead && (
                                  <span className="text-[11px] font-bold underline" style={{ color: 'var(--accent-cyan)' }}>
                                    {uk ? 'Нове' : 'New'}
                                  </span>
                                )}
                              </div>
                              <span className="text-xs tabular-nums" style={{ color: 'var(--text-muted)' }}>
                                {grp.badgeLabel} · {item.timestamp}
                              </span>
                            </div>

                            <p className="text-xs leading-relaxed" style={{ color: 'var(--text-primary)' }}>
                              <strong>{uk ? 'Що це означає: ' : 'What it means: '}</strong>
                              {exp.meaning}
                            </p>
                            <p className="text-xs leading-relaxed" style={{ color: 'var(--text-primary)' }}>
                              <strong>{uk ? 'Що робити: ' : 'What to do: '}</strong>
                              {exp.action}
                            </p>
                            {item.currentValue && (
                              <p className="text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                                {uk ? 'Поточне значення:' : 'Current value:'} {item.currentValue}
                                {item.thresholdValue ? ` · ${uk ? 'Поріг:' : 'Limit:'} ${item.thresholdValue}` : ''}
                              </p>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
};
