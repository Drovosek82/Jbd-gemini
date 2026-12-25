import { useState, useEffect } from 'react';
import { Header } from './components/Header';
import { FleetDashboard } from './components/FleetDashboard';
import { BatteriesPage, BatteriesSubTab } from './components/BatteriesPage';
import { LiveCharts } from './components/LiveCharts';
import { AlertsPage } from './components/AlertsPage';
import { NotificationSettings } from './components/NotificationSettings';
import { ParameterSettings } from './components/ParameterSettings';
import { BmsInfoConsole } from './components/BmsInfoConsole';
import { Esp32FlashingConsole } from './components/Esp32FlashingConsole';
import { AboutAppPage } from './components/AboutAppPage';
import { MorePage } from './components/MorePage';
import { ConnectionPage } from './components/ConnectionPage';
import { DevicesPage } from './components/DevicesPage';
import { AddDeviceWizard } from './components/AddDeviceWizard';
import { DataStoragePage } from './components/DataStoragePage';
import { BleConnectModal } from './components/BleConnectModal';
import { ControlLoginModal } from './components/ControlLoginModal';
import { AlertToast } from './components/AlertToast';
import { MqttCloudTab } from './components/MqttCloudTab';
import { bleManager } from './lib/bleManager';
import { esp32WifiService } from './lib/esp32WifiService';
import { mqttCloudService } from './lib/mqttCloudService';
import { firmwareUpdates } from './lib/firmwareUpdates';
import { langManager, translations } from './lib/i18n';
import { themeManager } from './lib/themeManager';
import { appSettings } from './lib/appSettings';
import { currentLimits } from './lib/currentLimits';
import { runCurrentLimitCheck } from './lib/currentLimitMonitor';
import { FirmwareRole } from './lib/espWebFlasher';
import { LS_KEYS, safeGetItem } from './lib/storageManager';
import {
  Sparkles,
  X,
  Home,
  BatteryCharging,
  LineChart,
  Bell,
  Menu,
  Lock,
  ArrowLeft,
} from 'lucide-react';

// Map legacy route names into the new 5-tab structure
function normalizeTab(raw: string): { tab: string; batSub?: BatteriesSubTab } {
  if (raw === 'fleet') return { tab: 'home' };
  if (raw === 'dashboard') return { tab: 'batteries', batSub: 'overview' };
  if (raw === 'cells') return { tab: 'batteries', batSub: 'cells' };
  if (raw === 'notifications') return { tab: 'alerts' };
  return { tab: raw };
}

export default function App() {
  const [activeTab, setActiveTabRaw] = useState('home');
  const [batSubReq, setBatSubReq] = useState<{ sub: BatteriesSubTab; seq: number }>({ sub: 'overview', seq: 0 });
  const [flasherSubTabReq, setFlasherSubTabReq] = useState<{
    tab: 'usb' | 'wifi' | 'nodes';
    focusDeviceId?: string;
    scrollToUpdate?: boolean;
    seq: number;
  } | null>(null);
  const [isConnectModalOpen, setIsConnectModalOpen] = useState(false);
  const [connectModalInitialTab, setConnectModalInitialTab] = useState<'ble' | 'wifi' | 'cloud' | 'demo'>('ble');
  const [connectModalNotice, setConnectModalNotice] = useState<string | null>(null);
  const [connectModalHighlightMissing, setConnectModalHighlightMissing] = useState(false);
  const [connectModalIsHashPrefill, setConnectModalIsHashPrefill] = useState(false);
  const [, setTick] = useState(0);

  const openFirmwareUpdateTarget = (focusDeviceId?: string) => {
    const updatable = firmwareUpdates.getUpdatableDevices();
    const focus = focusDeviceId
      ? updatable.find((d) => d.id === focusDeviceId)
      : updatable[0];
    const targetTab: 'wifi' | 'nodes' =
      focus && focus.nodeId !== undefined ? 'nodes' : 'wifi';
    setFlasherSubTabReq((prev) => ({
      tab: targetTab,
      focusDeviceId: focus?.id || focusDeviceId,
      scrollToUpdate: updatable.length > 0,
      seq: (prev?.seq || 0) + 1,
    }));
    setActiveTabRaw('flasher');
  };

  const setActiveTab = (raw: string) => {
    const mapped = normalizeTab(raw);
    if (mapped.tab === 'more' && firmwareUpdates.getUpdateCount() > 0 && activeTab !== 'flasher') {
      openFirmwareUpdateTarget();
      return;
    }
    if (mapped.tab === 'flasher') {
      openFirmwareUpdateTarget();
      return;
    }
    if (mapped.batSub) {
      setBatSubReq((prev) => ({ sub: mapped.batSub!, seq: prev.seq + 1 }));
    }
    setActiveTabRaw(mapped.tab);
  };

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [activeTab]);

  useEffect(() => {
    const unsubBle = bleManager.subscribe(() => setTick((t) => t + 1));
    const unsubWifi = esp32WifiService.subscribe(() => setTick((t) => t + 1));
    const unsubMqtt = mqttCloudService.subscribe(() => setTick((t) => t + 1));
    const unsubLang = langManager.subscribe(() => setTick((t) => t + 1));
    const unsubTheme = themeManager.subscribe(() => setTick((t) => t + 1));
    const unsubFw = firmwareUpdates.subscribe(() => setTick((t) => t + 1));
    const unsubApp = appSettings.subscribe(() => setTick((t) => t + 1));
    const unsubLim = currentLimits.subscribe(() => setTick((t) => t + 1));
    const freshTimer = window.setInterval(() => setTick((t) => t + 1), 5000);
    const limitTimer = window.setInterval(() => runCurrentLimitCheck(Date.now()), 1000);
    return () => {
      unsubBle();
      unsubWifi();
      unsubMqtt();
      unsubLang();
      unsubTheme();
      unsubFw();
      unsubApp();
      unsubLim();
      window.clearInterval(freshTimer);
      window.clearInterval(limitTimer);
    };
  }, []);

  const fwUpdateCount = firmwareUpdates.getUpdateCount();
  // Bottom bar badge ONLY counts unread critical & warning alerts from live data
  const unreadCritWarn = bleManager.getUnreadLiveAlertCount();

  const isSim = bleManager.isSimulationMode;
  const lang = langManager.lang;
  const uk = lang === 'uk';
  const tDemo = translations[lang].demo;
  const isDark = themeManager.theme === 'dark';
  const expert = appSettings.expertMode;

  useEffect(() => {
    const prefill = mqttCloudService.consumeHashPrefill();
    if (prefill) {
      const isUk = langManager.lang === 'uk';
      setConnectModalInitialTab('cloud');
      setConnectModalIsHashPrefill(true);
      setConnectModalHighlightMissing(false);
      setConnectModalNotice(
        isUk
          ? `Підставлено host, порт (${prefill.wsPort}) і префікс із посилання. Введіть лише логін і пароль додатка.`
          : `Prefilled host, port (${prefill.wsPort}), and prefix from link. Enter only your app username and password.`
      );
      setIsConnectModalOpen(true);
    }
  }, []);

  const openConnectModalWithTab = (
    tab: 'ble' | 'wifi' | 'cloud' | 'demo' = 'ble',
    opts?: { notice?: string; highlightMissing?: boolean; isHashPrefill?: boolean }
  ) => {
    setConnectModalInitialTab(tab);
    setConnectModalNotice(opts?.notice ?? null);
    setConnectModalHighlightMissing(Boolean(opts?.highlightMissing));
    setConnectModalIsHashPrefill(Boolean(opts?.isHashPrefill));
    setIsConnectModalOpen(true);
  };

  const moreSubIds = ['more', 'connection', 'cloud', 'devices', 'add_device', 'thresholds', 'parameters', 'flasher', 'logs', 'data_storage', 'about'];

  const bottomItems = [
    { id: 'home', label: uk ? 'Головна' : 'Home', icon: Home, badge: 0 },
    { id: 'batteries', label: uk ? 'Батареї' : 'Batteries', icon: BatteryCharging, badge: 0 },
    { id: 'charts', label: uk ? 'Графіки' : 'Charts', icon: LineChart, badge: 0 },
    { id: 'alerts', label: uk ? 'Сповіщення' : 'Alerts', icon: Bell, badge: unreadCritWarn },
    { id: 'more', label: uk ? 'Ще' : 'More', icon: Menu, badge: 0, hasUpdate: fwUpdateCount > 0 },
  ];

  return (
    <div className="jbd-canvas min-h-screen font-sans antialiased flex flex-col selection:bg-cyan-500 selection:text-white relative transition-colors duration-200 pb-20 md:pb-0">
      <Header
        onOpenConnectModal={() => openConnectModalWithTab('ble')}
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
              <Sparkles className="w-4 h-4 text-amber-500 shrink-0 mt-0.5 sm:mt-0" aria-hidden="true" />
              <div>
                <span className="font-extrabold tracking-wide uppercase mr-2">{tDemo.bannerTitle}</span>
                <span>{tDemo.bannerDesc}</span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                bleManager.toggleSimulationMode(false);
                esp32WifiService.stopDemoFleet();
              }}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-bold transition-colors shrink-0 cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
              <span>{tDemo.exitBtn}</span>
            </button>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 lg:px-8 py-4 sm:py-6">
        {activeTab === 'home' && (
          <FleetDashboard
            onSelectBms={() => {
              setActiveTab('dashboard');
            }}
            onOpenConnectModal={() => openConnectModalWithTab('ble')}
            onOpenConnectWithTab={(tab, opts) => openConnectModalWithTab(tab, opts)}
            onOpenFirmwareUpdates={(focusDeviceId) => {
              openFirmwareUpdateTarget(focusDeviceId);
            }}
            onOpenAlerts={() => setActiveTab('alerts')}
            onOpenDevices={() => setActiveTab('devices')}
          />
        )}

        {activeTab === 'batteries' && (
          <BatteriesPage initialSubTab={batSubReq.sub} subTabSeq={batSubReq.seq} />
        )}

        {activeTab === 'charts' && <LiveCharts />}

        {activeTab === 'alerts' && (
          <AlertsPage onOpenThresholds={() => setActiveTab('thresholds')} />
        )}

        {activeTab === 'more' && <MorePage onNavigate={setActiveTab} />}

        {activeTab === 'connection' && (
          <ConnectionPage
            onOpenConnectModal={() => openConnectModalWithTab('wifi')}
            onStartAddDevice={() => setActiveTab('add_device')}
            onOpenMqttSetup={() => openConnectModalWithTab('cloud')}
            onOpenDevices={() => setActiveTab('devices')}
          />
        )}

        {activeTab === 'devices' && (
          <DevicesPage onBack={() => setActiveTab('connection')} />
        )}

        {activeTab === 'cloud' && (
          <div className="max-w-3xl mx-auto pb-10 space-y-4">
            <button
              type="button"
              onClick={() => setActiveTabRaw('more')}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold cursor-pointer hover:bg-slate-500/10"
              style={{ borderColor: 'var(--border-card)', color: 'var(--text-primary)' }}
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              <span>{uk ? 'Назад до «Ще»' : 'Back to More'}</span>
            </button>
            <MqttCloudTab
              boardIp={safeGetItem(LS_KEYS.FLASHER_BOARD_ADDRESS) || '192.168.4.1'}
              isDark={isDark}
            />
          </div>
        )}

        {activeTab === 'add_device' && (
          <AddDeviceWizard
            onBack={() => setActiveTab('connection')}
            onOpenConnectModal={() => openConnectModalWithTab('wifi')}
            onOpenUsbFlasher={(_role: FirmwareRole) => {
              setFlasherSubTabReq((prev) => ({ tab: 'usb', seq: (prev?.seq || 0) + 1 }));
              setActiveTabRaw('flasher');
            }}
          />
        )}

        {activeTab === 'thresholds' && <NotificationSettings />}

        {activeTab === 'parameters' && (
          expert ? (
            <ParameterSettings />
          ) : (
            <div className="jbd-card rounded-2xl p-6 max-w-xl mx-auto text-center space-y-3">
              <Lock className="w-8 h-8 mx-auto text-amber-500" aria-hidden="true" />
              <h2 className="text-base font-bold" style={{ color: 'var(--text-primary)' }}>
                {uk ? 'Потрібен режим «Експерт»' : 'Expert mode required'}
              </h2>
              <p className="text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                {uk
                  ? 'Налаштування BMS (запис параметрів у пам’ять батареї) приховані для безпеки. Їх можна ввімкнути у розділі «Ще → Додатково».'
                  : 'BMS settings (writing limits to battery memory) are hidden for safety. You can enable them under "More → Advanced".'}
              </p>
              <button
                type="button"
                onClick={() => setActiveTab('more')}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-sm font-bold cursor-pointer"
              >
                {uk ? 'Відкрити «Ще»' : 'Open More'}
              </button>
            </div>
          )
        )}

        {activeTab === 'flasher' && (
          <Esp32FlashingConsole
            onChangeTab={setActiveTab}
            requestedSubTab={flasherSubTabReq}
          />
        )}

        {activeTab === 'logs' && <BmsInfoConsole />}
        {activeTab === 'data_storage' && <DataStoragePage onBack={() => setActiveTab('more')} />}
        {activeTab === 'about' && <AboutAppPage />}
      </main>

      {/* Mobile Bottom Navigation Bar (5 items, >=44px touch targets) */}
      <nav
        aria-label={uk ? 'Мобільна навігація' : 'Mobile navigation'}
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 border-t backdrop-blur-md"
        style={{
          backgroundColor: isDark ? 'rgba(13, 24, 48, 0.96)' : 'rgba(255, 255, 255, 0.96)',
          borderColor: 'var(--border-card)',
        }}
      >
        <div className="grid grid-cols-5 h-16">
          {bottomItems.map((item) => {
            const Icon = item.icon;
            const active = item.id === 'more' ? moreSubIds.includes(activeTab) : activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => setActiveTab(item.id)}
                className="min-h-[44px] min-w-[44px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold cursor-pointer transition-colors"
                style={{
                  color: active ? 'var(--accent-cyan)' : 'var(--text-muted)',
                }}
              >
                <span className="relative inline-flex">
                  <Icon className="w-5 h-5" aria-hidden="true" />
                  {item.badge > 0 && (
                    <span className="absolute -top-1.5 -right-2.5 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center leading-none">
                      {item.badge}
                    </span>
                  )}
                  {item.hasUpdate && item.badge === 0 && (
                    <span
                      className="absolute -top-1 -right-2 px-1 rounded-full bg-rose-600 text-white text-[9px] font-bold leading-tight"
                      aria-label={uk ? 'є оновлення' : 'update available'}
                    >
                      !
                    </span>
                  )}
                </span>
                <span className="truncate max-w-full px-0.5">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* BLE / Wi-Fi / MQTT Connect Modal */}
      <BleConnectModal
        isOpen={isConnectModalOpen}
        initialTab={connectModalInitialTab}
        initialNotice={connectModalNotice}
        initialHighlightMissing={connectModalHighlightMissing}
        isHashPrefill={connectModalIsHashPrefill}
        onClose={() => {
          setIsConnectModalOpen(false);
          setConnectModalNotice(null);
          setConnectModalHighlightMissing(false);
          setConnectModalIsHashPrefill(false);
        }}
      />

      {/* Shared MQTT Control Account Sign-In Modal */}
      <ControlLoginModal />

      {/* Global Alert Toast Popups */}
      <AlertToast />
    </div>
  );
}
