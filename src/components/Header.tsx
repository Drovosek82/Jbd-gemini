import React, { useState, useEffect } from 'react';
import { bleManager } from '../lib/bleManager';
import { esp32WifiService } from '../lib/esp32WifiService';
import { mqttCloudService } from '../lib/mqttCloudService';
import { firmwareUpdates } from '../lib/firmwareUpdates';
import { langManager, translations } from '../lib/i18n';
import { themeManager } from '../lib/themeManager';
import { appSettings } from '../lib/appSettings';
import {
  Bluetooth,
  BluetoothConnected,
  Cpu,
  RefreshCw,
  AlertTriangle,
  ShieldCheck,
  Sun,
  Moon,
  Globe,
  Sparkles,
  Cloud,
  Trash2,
  Check,
  X,
} from 'lucide-react';

interface HeaderProps {
  onOpenConnectModal: () => void;
  activeTab: string;
  setActiveTab: (tab: string) => void;
}

export const Header: React.FC<HeaderProps> = ({ onOpenConnectModal, activeTab, setActiveTab }) => {
  const [, setTick] = useState(0);
  const [confirmDeleteHub, setConfirmDeleteHub] = useState(false);

  useEffect(() => {
    const unsubBle = bleManager.subscribe(() => setTick((t) => t + 1));
    const unsubWifi = esp32WifiService.subscribe(() => setTick((t) => t + 1));
    const unsubMqtt = mqttCloudService.subscribe(() => setTick((t) => t + 1));
    const unsubLang = langManager.subscribe(() => setTick((t) => t + 1));
    const unsubTheme = themeManager.subscribe(() => setTick((t) => t + 1));
    const unsubFw = firmwareUpdates.subscribe(() => setTick((t) => t + 1));
    const unsubApp = appSettings.subscribe(() => setTick((t) => t + 1));
    const freshTimer = window.setInterval(() => setTick((t) => t + 1), 5000);
    return () => {
      unsubBle();
      unsubWifi();
      unsubMqtt();
      unsubLang();
      unsubTheme();
      unsubFw();
      unsubApp();
      window.clearInterval(freshTimer);
    };
  }, []);

  const connState = bleManager.connectionState;
  const isSim = bleManager.isSimulationMode;
  const bms = bleManager.bmsData;
  const lang = langManager.lang;
  const uk = lang === 'uk';
  const t = translations[lang];
  const isDark = themeManager.theme === 'dark';

  const activeAlarms = Object.values(bms.protection || {}).filter(Boolean).length;
  // ONLY unread critical (danger) and warning alerts from live data count in badge
  const unreadCritWarn = bleManager.getUnreadLiveAlertCount();
  const fwUpdateCount = firmwareUpdates.getUpdateCount();
  const cloudStatus = mqttCloudService.getStatusSummary(uk);
  const discoveredHubs = mqttCloudService.getHubList();
  const selectedHubId = mqttCloudService.selectedHubId;
  const selectedHub = discoveredHubs.find((h) => h.hubId === selectedHubId) || null;

  useEffect(() => {
    setConfirmDeleteHub(false);
  }, [selectedHubId]);

  // 5 primary navigation items matching mobile bottom bar
  const navItems = [
    { id: 'home', label: uk ? 'Головна' : 'Home', badge: 0 },
    { id: 'batteries', label: uk ? 'Батареї' : 'Batteries', badge: 0 },
    { id: 'charts', label: uk ? 'Графіки' : 'Charts', badge: 0 },
    { id: 'alerts', label: uk ? 'Сповіщення' : 'Alerts', badge: unreadCritWarn },
    { id: 'more', label: uk ? 'Ще' : 'More', badge: fwUpdateCount > 0 ? 0 : 0, dotLabel: fwUpdateCount > 0 ? (uk ? '!' : '!') : '' },
  ];

  const isMoreActive = ['more', 'connection', 'cloud', 'devices', 'add_device', 'thresholds', 'parameters', 'flasher', 'logs', 'data_storage', 'about'].includes(activeTab);

  return (
    <header
      className="sticky top-0 z-40 backdrop-blur border-b transition-colors"
      style={{
        backgroundColor: isDark ? 'rgba(13, 24, 48, 0.94)' : 'rgba(255, 255, 255, 0.94)',
        borderColor: 'var(--border-card)',
        color: 'var(--text-primary)',
      }}
    >
      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between min-h-[60px] gap-2">
          {/* Logo & Brand */}
          <button
            type="button"
            onClick={() => setActiveTab('home')}
            className="flex items-center gap-2.5 min-w-0 min-h-[44px] text-left cursor-pointer"
          >
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-cyan-500 to-blue-600 flex items-center justify-center text-white shadow-sm shrink-0">
              <Cpu className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="font-bold text-sm sm:text-base leading-tight tracking-tight truncate" style={{ color: 'var(--text-primary)' }}>
                {t.appName}
              </div>
              <div className="text-[11px] leading-tight truncate hidden sm:block" style={{ color: 'var(--text-muted)' }}>
                {t.appSub}
              </div>
            </div>
          </button>

          {/* Desktop 5-item navigation */}
          <nav
            aria-label={uk ? 'Головна навігація' : 'Main navigation'}
            className="hidden md:flex items-center gap-1"
          >
            {navItems.map((tab) => {
              const active = tab.id === 'more' ? isMoreActive : activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  id={`tab-${tab.id}`}
                  onClick={() => setActiveTab(tab.id)}
                  className={`min-h-[44px] px-3.5 py-2 text-sm font-semibold rounded-xl transition-colors whitespace-nowrap inline-flex items-center gap-1.5 cursor-pointer ${
                    active
                      ? isDark
                        ? 'bg-cyan-600/20 text-cyan-300 border border-cyan-500/35'
                        : 'bg-cyan-50 text-cyan-800 border border-cyan-300'
                      : 'border border-transparent hover:bg-slate-500/10'
                  }`}
                  style={!active ? { color: 'var(--text-muted)' } : undefined}
                >
                  <span>{tab.label}</span>
                  {tab.badge > 0 && (
                    <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-rose-600 text-white text-[11px] font-bold inline-flex items-center justify-center">
                      {tab.badge}
                    </span>
                  )}
                  {tab.id === 'more' && fwUpdateCount > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-bold leading-none">
                      {uk ? 'є оновлення' : 'update'}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Right Quick Actions (>=44x44 touch targets) */}
          <div className="flex items-center gap-1.5 shrink-0">
            {activeAlarms > 0 && (
              <button
                type="button"
                onClick={() => setActiveTab('alerts')}
                aria-label={`${t.protectionActive}: ${activeAlarms}`}
                className="min-h-[44px] px-2.5 rounded-xl bg-rose-600/15 text-rose-600 dark:text-rose-300 border border-rose-500/40 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
              >
                <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{activeAlarms}</span>
              </button>
            )}

            {activeAlarms === 0 && (connState === 'connected' || esp32WifiService.isConnected()) && (
              <span className="hidden lg:inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded-lg text-emerald-700 dark:text-emerald-400">
                <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                <span>{uk ? 'Норма' : 'OK'}</span>
              </span>
            )}

            {discoveredHubs.length > 0 && (
              <div
                className={`min-h-[36px] px-2 rounded-xl border inline-flex items-center gap-1 max-w-[235px] sm:max-w-[300px] ${
                  isDark
                    ? 'bg-slate-800/70 border-slate-700 text-slate-200'
                    : 'bg-slate-100 border-slate-200 text-slate-700'
                }`}
                title={
                  selectedHub
                    ? `${selectedHub.hubId} — ${selectedHub.online ? (uk ? 'онлайн' : 'online') : (uk ? 'офлайн' : 'offline')}${selectedHub.ip ? ` (${selectedHub.ip})` : ''}`
                    : uk
                    ? 'Вибір хаба'
                    : 'Select Hub'
                }
              >
                <span
                  aria-hidden="true"
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    selectedHub?.online ? 'bg-emerald-500' : 'bg-slate-400'
                  }`}
                />
                <select
                  aria-label={uk ? 'Вибір хаба' : 'Select Hub'}
                  value={selectedHubId}
                  onChange={(e) => mqttCloudService.selectHub(e.target.value)}
                  className="bg-transparent text-[11px] font-semibold outline-none cursor-pointer truncate max-w-[140px] sm:max-w-[205px]"
                  style={{ color: 'inherit' }}
                >
                  {!discoveredHubs.some((h) => h.hubId === selectedHubId) && selectedHubId && (
                    <option value={selectedHubId} className="text-slate-900">
                      ○ {selectedHubId}
                    </option>
                  )}
                  {discoveredHubs.map((h) => (
                    <option key={h.hubId} value={h.hubId} className="text-slate-900">
                      {h.online ? '●' : '○'} {h.hubId}
                      {h.ip ? ` (${h.ip})` : ''}
                    </option>
                  ))}
                </select>
                {selectedHubId && (
                  confirmDeleteHub ? (
                    <div className="inline-flex items-center gap-0.5 pl-1 border-l border-slate-500/30 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          mqttCloudService.deleteHub(selectedHubId);
                          setConfirmDeleteHub(false);
                        }}
                        aria-label={uk ? 'Підтвердити видалення хаба' : 'Confirm delete Hub'}
                        title={uk ? 'Підтвердити видалення' : 'Confirm delete'}
                        className="p-1 rounded-md bg-rose-600 hover:bg-rose-500 text-white cursor-pointer"
                      >
                        <Check className="w-3 h-3" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteHub(false)}
                        aria-label={uk ? 'Скасувати видалення хаба' : 'Cancel delete Hub'}
                        title={uk ? 'Скасувати' : 'Cancel'}
                        className="p-1 rounded-md hover:bg-slate-500/20 cursor-pointer"
                      >
                        <X className="w-3 h-3" aria-hidden="true" />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteHub(true)}
                      aria-label={uk ? 'Видалити вибраний хаб' : 'Delete selected Hub'}
                      title={uk ? 'Видалити вибраний хаб' : 'Delete selected Hub'}
                      className="p-1 rounded-md text-rose-500/80 hover:text-rose-500 hover:bg-rose-500/15 cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  )
                )}
              </div>
            )}

            {cloudStatus.kind !== 'incomplete' && cloudStatus.kind !== 'idle' && (
              <span
                role="status"
                title={cloudStatus.label}
                aria-label={cloudStatus.label}
                className={`min-h-[36px] px-2.5 rounded-xl border text-[11px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap ${
                  cloudStatus.kind === 'connected'
                    ? isDark
                      ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                      : 'bg-emerald-50 border-emerald-200 text-emerald-700'
                    : cloudStatus.kind === 'connecting' || cloudStatus.kind === 'retrying'
                    ? isDark
                      ? 'bg-amber-500/10 border-amber-500/30 text-amber-300'
                      : 'bg-amber-50 border-amber-200 text-amber-700'
                    : cloudStatus.kind === 'auth_error'
                    ? isDark
                      ? 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                      : 'bg-rose-50 border-rose-200 text-rose-700'
                    : isDark
                    ? 'bg-slate-800/70 border-slate-700 text-slate-300'
                    : 'bg-slate-100 border-slate-200 text-slate-600'
                }`}
              >
                {cloudStatus.kind === 'auth_error' ? (
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                ) : cloudStatus.kind === 'connecting' ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />
                ) : (
                  <Cloud className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                )}
                <span className="hidden xl:inline">{cloudStatus.label}</span>
              </span>
            )}

            <button
              type="button"
              onClick={() => langManager.toggleLanguage()}
              aria-label={uk ? 'Змінити мову (зараз українська)' : 'Switch language (currently English)'}
              className="min-h-[44px] min-w-[44px] px-2.5 rounded-xl border inline-flex items-center justify-center gap-1 text-xs font-bold cursor-pointer transition-colors"
              style={{
                backgroundColor: 'var(--bg-card-alt)',
                borderColor: 'var(--border-card)',
                color: 'var(--text-primary)',
              }}
            >
              <Globe className="w-4 h-4 text-cyan-500 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">{lang === 'uk' ? 'UA' : 'EN'}</span>
            </button>

            <button
              type="button"
              onClick={() => themeManager.toggleTheme()}
              aria-label={isDark ? (uk ? 'Увімкнути світлу тему' : 'Switch to light theme') : (uk ? 'Увімкнути темну тему' : 'Switch to dark theme')}
              className="min-h-[44px] min-w-[44px] rounded-xl border inline-flex items-center justify-center cursor-pointer transition-colors"
              style={{
                backgroundColor: 'var(--bg-card-alt)',
                borderColor: 'var(--border-card)',
                color: isDark ? '#fbbf24' : 'var(--accent-cyan)',
              }}
            >
              {isDark ? <Sun className="w-4 h-4" aria-hidden="true" /> : <Moon className="w-4 h-4" aria-hidden="true" />}
            </button>

            <button
              id="btn-ble-connect"
              type="button"
              onClick={onOpenConnectModal}
              aria-label={uk ? 'Підключення до пристрою' : 'Connect to device'}
              className={`min-h-[44px] px-3 rounded-xl font-bold text-xs inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                isSim
                  ? 'bg-amber-600 hover:bg-amber-500 text-white'
                  : connState === 'connected' || esp32WifiService.isConnected()
                  ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                  : 'bg-cyan-600 hover:bg-cyan-500 text-white'
              }`}
            >
              {isSim ? (
                <>
                  <Sparkles className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span className="hidden sm:inline">{t.demo.badge}</span>
                </>
              ) : connState === 'connected' || esp32WifiService.isConnected() ? (
                <>
                  <BluetoothConnected className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span className="hidden sm:inline">{uk ? 'Підключено' : 'Connected'}</span>
                </>
              ) : connState === 'connecting' || connState === 'reconnecting' || esp32WifiService.status.state === 'connecting' ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
                  <span className="hidden sm:inline">{uk ? 'Пошук…' : 'Connecting…'}</span>
                </>
              ) : (
                <>
                  <Bluetooth className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span className="hidden sm:inline">{uk ? 'Підключити' : 'Connect'}</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </header>
  );
};
