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
import { langManager, translations } from './lib/i18n';
import { themeManager } from './lib/themeManager';
import { Sparkles, X } from 'lucide-react';

export default function App() {
  const [activeTab, setActiveTab] = useState('dashboard');
  const [isConnectModalOpen, setIsConnectModalOpen] = useState(false);
  const [, setTick] = useState(0);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [activeTab]);

  useEffect(() => {
    const unsubBle = bleManager.subscribe(() => setTick((t) => t + 1));
    const unsubLang = langManager.subscribe(() => setTick((t) => t + 1));
    const unsubTheme = themeManager.subscribe(() => setTick((t) => t + 1));
    return () => {
      unsubBle();
      unsubLang();
      unsubTheme();
    };
  }, []);

  const bms = bleManager.bmsData;
  const isSim = bleManager.isSimulationMode;
  const connState = bleManager.connectionState;
  const lang = langManager.lang;
  const tFooter = translations[lang].footer;
  const tDemo = translations[lang].demo;
  const isDark = themeManager.theme === 'dark';

  return (
    <div
      className={`min-h-screen font-sans antialiased flex flex-col selection:bg-cyan-500 selection:text-white relative transition-colors duration-200 ${
        isDark ? 'bg-slate-950 text-slate-100' : 'bg-slate-50 text-slate-900'
      }`}
    >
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
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6">
        {activeTab === 'dashboard' && <Dashboard />}
        {activeTab === 'fleet' && (
          <FleetDashboard
            onSelectBms={() => {
              setActiveTab('dashboard');
            }}
          />
        )}
        {activeTab === 'cells' && <CellVoltages />}
        {activeTab === 'charts' && <LiveCharts />}
        {activeTab === 'notifications' && <NotificationSettings />}
        {activeTab === 'parameters' && <ParameterSettings />}
        {activeTab === 'flasher' && <Esp32FlashingConsole onChangeTab={setActiveTab} />}
        {activeTab === 'logs' && <BmsInfoConsole />}
        {activeTab === 'about' && <AboutAppPage />}
      </main>

      {/* Footer */}
      <footer
        className={`border-t py-4 text-xs mt-auto transition-colors ${
          isDark
            ? 'bg-slate-900/60 border-slate-800 text-slate-500'
            : 'bg-white border-slate-200 text-slate-600 shadow-inner'
        }`}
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

          <div className="flex items-center space-x-4">
            <span>
              {tFooter.voltage}:{' '}
              <strong className={`font-mono ${isDark ? 'text-slate-300' : 'text-slate-800'}`}>
                {bms.totalVoltage.toFixed(2)}V
              </strong>
            </span>
            <span>
              {tFooter.current}:{' '}
              <strong className={`font-mono ${isDark ? 'text-slate-300' : 'text-slate-800'}`}>
                {bms.current.toFixed(1)}A
              </strong>
            </span>
            <span>
              {tFooter.delta}:{' '}
              <strong className={`font-mono ${isDark ? 'text-slate-300' : 'text-slate-800'}`}>
                {bms.deltaVoltage}mV
              </strong>
            </span>
          </div>
        </div>
      </footer>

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

