import React, { useState, useEffect } from 'react';
import {
  Plug,
  Bell,
  Sliders,
  ArrowUpCircle,
  Stethoscope,
  Palette,
  Info,
  ShieldAlert,
  ChevronRight,
  Sun,
  Moon,
  Globe,
  Type,
  PlusCircle,
  Network,
  HardDrive,
  Cloud,
} from 'lucide-react';
import { appSettings, FontScale } from '../lib/appSettings';
import { firmwareUpdates } from '../lib/firmwareUpdates';
import { esp32WifiService } from '../lib/esp32WifiService';
import { mqttCloudService } from '../lib/mqttCloudService';
import { langManager } from '../lib/i18n';
import { themeManager } from '../lib/themeManager';
import { InfoTip } from './InfoTip';

interface MorePageProps {
  onNavigate: (tabId: string) => void;
}

export const MorePage: React.FC<MorePageProps> = ({ onNavigate }) => {
  const [, setTick] = useState(0);
  const [riskAccepted, setRiskAccepted] = useState(appSettings.expertMode);

  useEffect(() => {
    const u1 = appSettings.subscribe(() => setTick((v) => v + 1));
    const u2 = firmwareUpdates.subscribe(() => setTick((v) => v + 1));
    const u3 = langManager.subscribe(() => setTick((v) => v + 1));
    const u4 = themeManager.subscribe(() => setTick((v) => v + 1));
    const u5 = esp32WifiService.subscribe(() => setTick((v) => v + 1));
    const u6 = mqttCloudService.subscribe(() => setTick((v) => v + 1));
    const freshTimer = window.setInterval(() => setTick((v) => v + 1), 5000);
    return () => {
      u1();
      u2();
      u3();
      u4();
      u5();
      u6();
      window.clearInterval(freshTimer);
    };
  }, []);

  const uk = langManager.lang === 'uk';
  const isDark = themeManager.theme === 'dark';
  const fwUpdateCount = firmwareUpdates.getUpdateCount();
  const expert = appSettings.expertMode;
  const fontScale = appSettings.fontScale;

  const menuRows = [
    {
      id: 'connection',
      icon: Plug,
      title: uk ? 'Підключення' : 'Connection',
      desc: uk
        ? 'Bluetooth, Wi-Fi, Хмара (MQTT), демо та майстер «Додати пристрій»'
        : 'Bluetooth, Wi-Fi, Cloud (MQTT), demo and "Add device" wizard',
      color: 'text-cyan-500',
    },
    {
      id: 'add_device',
      icon: PlusCircle,
      title: uk ? 'Додати пристрій' : 'Add device',
      desc: uk
        ? 'Покрокове налаштування хаба, вузла або репітера'
        : 'Step-by-step setup for Hub, Node, or Repeater',
      color: 'text-emerald-500',
    },
    {
      id: 'devices',
      icon: Network,
      title: uk ? 'Пристрої ESP32' : 'ESP32 Devices',
      desc: uk
        ? 'Усі плати у мережі (хаб, вузли, репітери) та їхній веб-інтерфейс'
        : 'All boards on the network (Hub, Nodes, Repeaters) and their web UIs',
      color: 'text-cyan-500',
      badge: esp32WifiService.devicesRegistry.total > 0 ? String(esp32WifiService.devicesRegistry.total) : undefined,
    },
    {
      id: 'cloud',
      icon: Cloud,
      title: uk ? 'Хмара (MQTT)' : 'Cloud (MQTT)',
      desc: uk
        ? 'Налаштування брокера, ACL, віддаленого керування та інструкція EMQX'
        : 'Broker setup, ACL rules, remote control, and EMQX guide',
      color: 'text-emerald-500',
    },
    {
      id: 'thresholds',
      icon: Bell,
      title: uk ? 'Сповіщення та пороги' : 'Alerts & thresholds',
      desc: uk
        ? 'Прості повзунки температури, заряду та звукових сигналів'
        : 'Simple sliders for temperature, charge level, and sound alerts',
      color: 'text-amber-500',
    },
    ...(expert
      ? [
          {
            id: 'parameters',
            icon: Sliders,
            title: uk ? 'Налаштування BMS' : 'BMS settings',
            desc: uk
              ? 'Запис параметрів і захистів у пам’ять батареї (EEPROM)'
              : 'Write parameters and protection limits into battery memory (EEPROM)',
            color: 'text-rose-500',
          },
        ]
      : []),
    {
      id: 'flasher',
      icon: ArrowUpCircle,
      title: uk ? 'Оновлення пристроїв' : 'Device Updates',
      desc: uk
        ? 'Перевірка версій та оновлення хаба і вузлів'
        : 'Check versions and update Hub and Nodes',
      color: 'text-sky-500',
      badge: fwUpdateCount > 0 ? (uk ? 'є оновлення' : 'update available') : undefined,
    },
    {
      id: 'logs',
      icon: Stethoscope,
      title: uk ? 'Діагностика' : 'Diagnostics',
      desc: uk
        ? 'Технічна інформація про з’єднання та журнал обміну'
        : 'Connection diagnostics and communication log',
      color: 'text-violet-500',
    },
    {
      id: 'data_storage',
      icon: HardDrive,
      title: uk ? 'Дані та пам’ять' : 'Data & storage',
      desc: uk
        ? 'Обсяг збережених даних у браузері та очищення історії, кешу й налаштувань'
        : 'Local browser storage breakdown and clearing history, cache, and settings',
      color: 'text-cyan-500',
    },
    {
      id: 'about',
      icon: Info,
      title: uk ? 'Про додаток' : 'About app',
      desc: uk
        ? 'Можливості, сумісні плати та швидкий старт'
        : 'Features, compatible boards, and quick start',
      color: 'text-slate-500',
    },
  ];

  const handleToggleExpert = () => {
    if (expert) {
      appSettings.setExpertMode(false);
      setRiskAccepted(false);
    } else if (riskAccepted) {
      appSettings.setExpertMode(true);
    }
  };

  return (
    <div className="space-y-5 max-w-4xl mx-auto">
      <div className="jbd-card rounded-2xl p-5 shadow-sm">
        <h2 className="text-lg font-extrabold" style={{ color: 'var(--text-primary)' }}>
          {uk ? 'Ще' : 'More'}
        </h2>
        <p className="text-xs sm:text-sm mt-0.5" style={{ color: 'var(--text-muted)' }}>
          {uk
            ? 'Підключення, налаштування, оновлення пристроїв та вигляд додатка.'
            : 'Connections, settings, device updates, and display preferences.'}
        </p>
      </div>

      {/* Main Navigation List */}
      <div className="jbd-card rounded-2xl overflow-hidden divide-y" style={{ borderColor: 'var(--border-card)' }}>
        {menuRows.map((row) => {
          const Icon = row.icon;
          return (
            <button
              key={row.id}
              type="button"
              onClick={() => onNavigate(row.id)}
              className={`w-full min-h-[64px] px-4 sm:px-5 py-3.5 text-left flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                isDark ? 'hover:bg-slate-800/50' : 'hover:bg-slate-50'
              }`}
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <div
                  className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border"
                  style={{ backgroundColor: 'var(--bg-card-alt)', borderColor: 'var(--border-card)' }}
                >
                  <Icon className={`w-5 h-5 ${row.color}`} aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>
                      {row.title}
                    </span>
                    {row.badge && (
                      <span className="px-2 py-0.5 rounded-full bg-rose-600 text-white text-[11px] font-bold">
                        {row.badge}
                      </span>
                    )}
                  </div>
                  <p className="text-xs leading-snug mt-0.5" style={{ color: 'var(--text-muted)' }}>
                    {row.desc}
                  </p>
                </div>
              </div>
              <ChevronRight className="w-5 h-5 shrink-0" style={{ color: 'var(--text-muted)' }} aria-hidden="true" />
            </button>
          );
        })}
      </div>

      {/* Language & Appearance Section */}
      <section className="jbd-card rounded-2xl p-5 space-y-4 shadow-sm">
        <div className="flex items-center gap-2">
          <Palette className="w-5 h-5 text-cyan-500" aria-hidden="true" />
          <h3 className="text-base font-bold" style={{ color: 'var(--text-primary)' }}>
            {uk ? 'Мова та вигляд' : 'Language & display'}
          </h3>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {/* Language */}
          <div className="space-y-2">
            <div className="text-xs font-bold flex items-center gap-1.5" style={{ color: 'var(--text-muted)' }}>
              <Globe className="w-4 h-4" aria-hidden="true" />
              <span>{uk ? 'Мова' : 'Language'}</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {(['uk', 'en'] as const).map((code) => {
                const active = langManager.lang === code;
                return (
                  <button
                    key={code}
                    type="button"
                    onClick={() => langManager.setLanguage(code)}
                    className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs font-bold cursor-pointer transition-colors ${
                      active
                        ? 'bg-cyan-600 text-white border-cyan-500'
                        : ''
                    }`}
                    style={!active ? { backgroundColor: 'var(--bg-card-alt)', borderColor: 'var(--border-card)', color: 'var(--text-primary)' } : undefined}
                  >
                    {code === 'uk' ? 'Українська' : 'English'}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Theme */}
          <div className="space-y-2">
            <div className="text-xs font-bold flex items-center gap-1.5" style={{ color: 'var(--text-muted)' }}>
              {isDark ? <Moon className="w-4 h-4" aria-hidden="true" /> : <Sun className="w-4 h-4" aria-hidden="true" />}
              <span>{uk ? 'Тема' : 'Theme'}</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {[
                { id: 'light' as const, label: uk ? 'Світла' : 'Light', icon: Sun },
                { id: 'dark' as const, label: uk ? 'Темна' : 'Dark', icon: Moon },
              ].map((opt) => {
                const active = themeManager.theme === opt.id;
                const Icon = opt.icon;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => themeManager.setTheme(opt.id)}
                    className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                      active ? 'bg-cyan-600 text-white border-cyan-500' : ''
                    }`}
                    style={!active ? { backgroundColor: 'var(--bg-card-alt)', borderColor: 'var(--border-card)', color: 'var(--text-primary)' } : undefined}
                  >
                    <Icon className="w-4 h-4" aria-hidden="true" />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Font size S / M / L */}
          <div className="space-y-2">
            <div className="text-xs font-bold flex items-center gap-1.5" style={{ color: 'var(--text-muted)' }}>
              <Type className="w-4 h-4" aria-hidden="true" />
              <span>{uk ? 'Розмір шрифту' : 'Text size'}</span>
            </div>
            <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label={uk ? 'Розмір шрифту' : 'Text size'}>
              {(['s', 'm', 'l'] as FontScale[]).map((sz) => {
                const active = fontScale === sz;
                return (
                  <button
                    key={sz}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => appSettings.setFontScale(sz)}
                    className={`min-h-[44px] px-3 py-2 rounded-xl border text-sm font-bold uppercase cursor-pointer transition-colors ${
                      active ? 'bg-cyan-600 text-white border-cyan-500' : ''
                    }`}
                    style={!active ? { backgroundColor: 'var(--bg-card-alt)', borderColor: 'var(--border-card)', color: 'var(--text-primary)' } : undefined}
                  >
                    {sz.toUpperCase()}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* Advanced / Expert Mode Section */}
      <section className="jbd-card rounded-2xl p-5 space-y-3 shadow-sm">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <ShieldAlert className="w-5 h-5 text-amber-500 shrink-0" aria-hidden="true" />
              <h3 className="text-base font-bold" style={{ color: 'var(--text-primary)' }}>
                {uk ? 'Додатково · Режим «Експерт»' : 'Advanced · Expert mode'}
              </h3>
              <InfoTip term="eeprom" />
            </div>
            <p className="text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
              {uk
                ? 'Відкриває «Налаштування BMS» (запис захистів у пам’ять батареї EEPROM) та розширене віддалене керування. За замовчуванням вимкнено для безпеки.'
                : 'Unlocks "BMS settings" (writing protection limits to EEPROM memory) and advanced remote controls. Off by default for safety.'}
            </p>
            <p className="text-xs font-medium text-amber-600 dark:text-amber-300 leading-snug pt-0.5">
              {uk
                ? 'Експерт відкриває небезпечні функції; для віддалених команд потрібен також вхід акаунта керування'
                : 'Expert mode unlocks dangerous features; remote commands also require signing in with the control account'}
            </p>
          </div>
          <span
            className={`px-2.5 py-1 rounded-lg text-xs font-bold border shrink-0 ${
              expert
                ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/40'
                : 'border-slate-300 dark:border-slate-700'
            }`}
            style={!expert ? { color: 'var(--text-muted)' } : undefined}
          >
            {expert ? (uk ? 'Увімкнено' : 'On') : (uk ? 'Вимкнено' : 'Off')}
          </span>
        </div>

        {!expert && (
          <label
            className="flex items-start gap-3 min-h-[44px] p-3 rounded-xl border cursor-pointer"
            style={{ backgroundColor: 'var(--bg-card-alt)', borderColor: 'var(--border-card)' }}
          >
            <input
              type="checkbox"
              checked={riskAccepted}
              onChange={(e) => setRiskAccepted(e.target.checked)}
              className="w-5 h-5 mt-0.5 accent-amber-500 shrink-0"
            />
            <span className="text-xs sm:text-sm font-medium leading-snug" style={{ color: 'var(--text-primary)' }}>
              {uk
                ? 'Я розумію ризики: неправильні пороги можуть вимкнути або пошкодити батарею.'
                : 'I understand the risks: wrong limits can shut down or damage the battery.'}
            </span>
          </label>
        )}

        <div>
          <button
            type="button"
            disabled={!expert && !riskAccepted}
            onClick={handleToggleExpert}
            className={`min-h-[44px] px-5 py-2.5 rounded-xl text-sm font-bold transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
              expert
                ? 'bg-slate-700 hover:bg-slate-600 text-white'
                : 'bg-amber-600 hover:bg-amber-500 text-white'
            }`}
          >
            {expert
              ? uk ? 'Вимкнути режим «Експерт»' : 'Turn off Expert mode'
              : uk ? 'Увімкнути режим «Експерт»' : 'Turn on Expert mode'}
          </button>
        </div>
      </section>
    </div>
  );
};
