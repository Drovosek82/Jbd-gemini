import { useState, useEffect } from 'react';
import { Header } from './components/Header';
import { Dashboard } from './components/Dashboard';
import { FleetDashboard } from './components/FleetDashboard';
import { CellVoltages } from './components/CellVoltages';
import { LiveCharts } from './components/LiveCharts';
import { NotificationSettings } from './components/NotificationSettings';
import { ParameterSettings } from './components/ParameterSettings';
import { BmsInfoConsole } from './components/BmsInfoConsole';
import { Esp32FlashingConsole } from './components/Esp32FlashingConsole';
import { AboutAppPage } from './components/AboutAppPage';
import { BleConnectModal } from './components/BleConnectModal';
import { AlertToast } from './components/AlertToast';
import { bleManager } from './lib/bleManager';
import { esp32WifiService } from './lib/esp32WifiService';
import { firmwareUpdates } from './lib/firmwareUpdates';
import { langManager, translations } from './lib/i18n';
import { themeManager } from './lib/themeManager';
import {
  Sparkles,
  X,
  Home,
  Cpu,
  Grid3X3,
  Zap,
  Menu,
} from 'lucide-react';

export default function App() {
  const [activeTab, setActiveTab] = useState('fleet');
  const [flasherSubTabReq, setFlasherSubTabReq] = useState<{ tab: 'usb' | 'wifi' | 'nodes' | 'cloud'; seq: number } | null>(null);
  const [isConnectModalOpen, setIsConnectModalOpen] = useState(false);
  const [, setTick] = useState(0);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [activeTab]);

  useEffect(() => {
    const unsubBle = bleManager.subscribe(() => setTick((t) => t + 1));
    const unsubLang = langManager.subscribe(() => setTick((t) => t + 1));
    const unsubTheme = themeManager.subscribe(() => setTick((t) => t + 1));
    const unsubFw = firmwareUpdates.subscribe(() => setTick((t) => t + 1));
    return () => {
      unsubBle();
      unsubLang();
      unsubTheme();
      unsubFw();
    };
  }, []);

  const fwUpdateCount = firmwareUpdates.getUpdateCount();

  const bms = bleManager.bmsData;
  const isSim = bleManager.isSimulationMode;
  const connState = bleManager.connectionState;
  const lang = langManager.lang;
  const tTabs = translations[lang].tabs;
  const tMobile = translations[lang].mobileTabs;
  const tFooter = translations[lang].footer;
  const tDemo = translations[lang].demo;
  const tHeader = translations[lang].header;
  const isDark = themeManager.theme === 'dark';

  const moreTabIds = ['charts', 'notifications', 'parameters', 'logs', 'about'] as const;

  return (
    <div className="jbd-canvas min-h-screen font-sans antialiased flex flex-col selection:bg-cyan-500 selection:text-white relative transition-colors duration-200 pb-16 md:pb-0">
      {/* Sticky Header */}
      <Header
        onOpenConnectModal={() => setIsConnectModalOpen(true)}
        activeTab={activeTab}
        setActiveTab={setActiveTab}
      />

      {/* Persistent Demo Mode Banner */}
      {isSim && (
        <div
          className={`border-b ${
            isDark
              ? 'bg-amber-950/60 border-amber-500/40 text-amber-200'
              : 'bg-amber-50 border-amber-300 text-amber-900'
          }`}
        >
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-2.5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 text-xs">
            <div className="flex items-start sm:items-center gap-2">
              <Sparkles className="w-4 h-4 text-amber-400 shrink-0 mt-0.5 sm:mt-0" />
              <div>
                <span className="font-extrabold tracking-wide uppercase mr-2">{tDemo.bannerTitle}</span>
                <span className="opacity-90">{tDemo.bannerDesc}</span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                bleManager.toggleSimulationMode(false);
                esp32WifiService.stopDemoFleet();
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-bold transition-colors shrink-0 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span>{tDemo.exitBtn}</span>
            </button>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 lg:px-8 py-4 sm:py-6">
        {activeTab === 'fleet' && (
          <FleetDashboard
            onSelectBms={() => {
              setActiveTab('dashboard');
            }}
            onOpenConnectModal={() => setIsConnectModalOpen(true)}
            onOpenFirmwareUpdates={() => {
              setFlasherSubTabReq((prev) => ({ tab: 'wifi', seq: (prev?.seq || 0) + 1 }));
              setActiveTab('flasher');
            }}
          />
        )}
        {activeTab === 'dashboard' && <Dashboard />}
        {activeTab === 'cells' && <CellVoltages />}
        {activeTab === 'charts' && <LiveCharts />}
        {activeTab === 'notifications' && <NotificationSettings />}
        {activeTab === 'parameters' && <ParameterSettings />}
        {activeTab === 'flasher' && (
          <Esp32FlashingConsole
            onChangeTab={setActiveTab}
            requestedSubTab={flasherSubTabReq}
          />
        )}
        {activeTab === 'logs' && <BmsInfoConsole />}
        {activeTab === 'about' && <AboutAppPage />}
      </main>

      {/* Footer */}
      <footer
        className="border-t py-4 text-xs mt-auto transition-colors"
        style={{
          backgroundColor: 'var(--bg-card)',
          borderColor: 'var(--border-card)',
          color: 'var(--text-muted)',
        }}
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-2">
          <div className="flex items-center space-x-2">
            <span>{tFooter.version}</span>
            <span>•</span>
            <span
              className={`font-mono font-semibold ${
                isSim
                  ? 'px-2 py-0.5 rounded bg-amber-500/20 text-amber-400 border border-amber-500/30'
                  : 'text-cyan-500'
              }`}
            >
              {isSim ? tFooter.demo : connState === 'connected' ? tFooter.bleConnected : tFooter.disconnected}
            </span>
          </div>

          <div className="flex items-center space-x-4 tabular-nums">
            <span>
              {tFooter.voltage}:{' '}
              <strong style={{ color: 'var(--text-primary)' }}>
                {bms.totalVoltage.toFixed(2)}V
              </strong>
            </span>
            <span>
              {tFooter.current}:{' '}
              <strong style={{ color: 'var(--text-primary)' }}>
                {bms.current.toFixed(1)}A
              </strong>
            </span>
            <span>
              {tFooter.delta}:{' '}
              <strong style={{ color: 'var(--text-primary)' }}>
                {bms.deltaVoltage}mV
              </strong>
            </span>
          </div>
        </div>
      </footer>

      {/* 8. Mobile Bottom Tab Bar (<768px) */}
      <nav
        aria-label={lang === 'uk' ? 'Мобільна навігація' : 'Mobile navigation'}
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 border-t backdrop-blur-md"
        style={{
          backgroundColor: isDark ? 'rgba(13, 24, 48, 0.96)' : 'rgba(255, 255, 255, 0.96)',
          borderColor: 'var(--border-card)',
        }}
      >
        <div className="grid grid-cols-5 h-14">
          {[
            { id: 'fleet', label: tMobile.fleet, icon: Home },
            { id: 'dashboard', label: tMobile.dashboard, icon: Cpu },
            { id: 'cells', label: tMobile.cells, icon: Grid3X3 },
            { id: 'flasher', label: tMobile.flasher, icon: Zap, badge: fwUpdateCount },
          ].map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className="flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold cursor-pointer transition-colors"
                style={{
                  color: active ? 'var(--accent-cyan)' : 'var(--text-muted)',
                }}
              >
                <span className="relative inline-flex">
                  <Icon className="w-4 h-4" />
                  {item.badge ? (
                    <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-rose-500 text-white text-[9px] font-bold flex items-center justify-center leading-none shadow-sm">
                      {item.badge}
                    </span>
                  ) : null}
                </span>
                <span className="truncate max-w-full px-1">{item.label}</span>
              </button>
            );
          })}

          {/* More menu selector for remaining tabs */}
          <div className="relative flex flex-col items-center justify-center">
            <div
              className="flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold pointer-events-none"
              style={{
                color: moreTabIds.includes(activeTab as (typeof moreTabIds)[number])
                  ? 'var(--accent-cyan)'
                  : 'var(--text-muted)',
              }}
            >
              <Menu className="w-4 h-4" />
              <span className="truncate max-w-full px-1">{tHeader.moreLabel}</span>
            </div>
            <select
              aria-label={tHeader.moreLabel}
              value={moreTabIds.includes(activeTab as (typeof moreTabIds)[number]) ? activeTab : ''}
              onChange={(e) => {
                if (e.target.value) setActiveTab(e.target.value);
              }}
              className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
            >
              <option value="" disabled>
                {tHeader.moreLabel}
              </option>
              {moreTabIds.map((id) => (
                <option key={id} value={id}>
                  {tTabs[id]}
                </option>
              ))}
            </select>
          </div>
        </div>
      </nav>

      {/* BLE Connect Modal */}
      <BleConnectModal
        isOpen={isConnectModalOpen}
        onClose={() => setIsConnectModalOpen(false)}
      />

      {/* Global Alert Toast Popups */}
      <AlertToast />
    </div>
  );
}

