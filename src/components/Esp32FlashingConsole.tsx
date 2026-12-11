import React, { useState, useMemo } from 'react';
import {
  Cpu,
  FolderCode,
  Download,
  CheckCircle2,
  Copy,
  Radio,
  Server,
  Repeat,
  Battery,
  Globe,
  Lock,
  Wifi,
  Sparkles,
  Layers,
} from 'lucide-react';
import { FIRMWARE_FILES } from '../lib/firmwareData';

interface Esp32FlashingConsoleProps {
  onChangeTab?: (tab: string) => void;
}

export const Esp32FlashingConsole: React.FC<Esp32FlashingConsoleProps> = () => {
  const [activeFile, setActiveFile] = useState<string>('GLOBAL_STATE.h');
  const [copiedFile, setCopiedFile] = useState<string | null>(null);

  // 3-Role Configurator State
  const [role, setRole] = useState<'hub' | 'node' | 'repeater'>('hub');
  const [hubChannel, setHubChannel] = useState<number>(1);
  const [nodeId, setNodeId] = useState<number>(1);
  const [nodeName, setNodeName] = useState<string>('Акумулятор 1');
  const [tunnelDomain, setTunnelDomain] = useState<string>('your-domain.com');
  const [tunnelDevice, setTunnelDevice] = useState<string>('home-bms-hub');
  const [tunnelSecret, setTunnelSecret] = useState<string>('jbd_hub_secret_123');
  const [tunnelEnabled, setTunnelEnabled] = useState<boolean>(true);
  const [wifiSsid, setWifiSsid] = useState<string>('Home_WiFi');
  const [wifiPass, setWifiPass] = useState<string>('Password123');

  // Dynamic code generation for GLOBAL_STATE.h
  const customizedGlobalStateH = useMemo(() => {
    let raw = FIRMWARE_FILES['GLOBAL_STATE.h'] || '';

    const roleConstant =
      role === 'hub' ? 'ROLE_WIFI_HUB' : role === 'node' ? 'ROLE_BMS_NODE' : 'ROLE_REPEATER';

    // Replace DEFAULT_DEVICE_ROLE
    raw = raw.replace(
      /#define DEFAULT_DEVICE_ROLE .*/,
      `#define DEFAULT_DEVICE_ROLE ${roleConstant}`
    );

    // Replace nodeId
    raw = raw.replace(
      /inline uint8_t nodeId = \d+;/,
      `inline uint8_t nodeId = ${nodeId};`
    );

    // Replace nodeName
    raw = raw.replace(
      /inline String nodeName = "[^"]*";/,
      `inline String nodeName = "${nodeName}";`
    );

    // Replace hubChannel
    raw = raw.replace(
      /inline uint8_t hubChannel = [^;]+;/,
      `inline uint8_t hubChannel = ${hubChannel};`
    );

    // Replace tunnelDomain
    raw = raw.replace(
      /inline String tunnelDomain = "[^"]*";/,
      `inline String tunnelDomain = "${tunnelDomain}";`
    );

    // Replace tunnelDevice
    raw = raw.replace(
      /inline String tunnelDevice = "[^"]*";/,
      `inline String tunnelDevice = "${tunnelDevice}";`
    );

    // Replace tunnelSecret
    raw = raw.replace(
      /inline String tunnelSecret = "[^"]*";/,
      `inline String tunnelSecret = "${tunnelSecret}";`
    );

    // Replace tunnelEnabled
    raw = raw.replace(
      /inline bool tunnelEnabled = [^;]+;/,
      `inline bool tunnelEnabled = ${tunnelEnabled ? 'true' : 'false'};`
    );

    // Replace default Wi-Fi SSID / Password
    raw = raw.replace(
      /inline String wifiSSID = "[^"]*";/,
      `inline String wifiSSID = "${wifiSsid}";`
    );
    raw = raw.replace(
      /inline String wifiPassword = "[^"]*";/,
      `inline String wifiPassword = "${wifiPass}";`
    );

    return raw;
  }, [
    role,
    hubChannel,
    nodeId,
    nodeName,
    tunnelDomain,
    tunnelDevice,
    tunnelSecret,
    tunnelEnabled,
    wifiSsid,
    wifiPass,
  ]);

  const activeCode =
    activeFile === 'GLOBAL_STATE.h' ? customizedGlobalStateH : FIRMWARE_FILES[activeFile] || '';

  const handleCopyCode = (code: string, fileName: string) => {
    navigator.clipboard.writeText(code);
    setCopiedFile(fileName);
    setTimeout(() => setCopiedFile(null), 2500);
  };

  const handleDownloadFile = (code: string, fileName: string) => {
    const blob = new Blob([code], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleDownloadAll = () => {
    Object.keys(FIRMWARE_FILES).forEach((fName) => {
      const code = fName === 'GLOBAL_STATE.h' ? customizedGlobalStateH : FIRMWARE_FILES[fName];
      handleDownloadFile(code, fName);
    });
  };

  return (
    <div className="space-y-6 max-w-6xl mx-auto py-6">
      <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-6 sm:p-8 shadow-2xl space-y-6">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-center justify-between pb-6 border-b border-slate-800 gap-4">
          <div className="flex items-center space-x-3">
            <div className="p-3 bg-cyan-950/80 border border-cyan-800/50 rounded-xl text-cyan-400">
              <Cpu className="w-8 h-8" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-white">
                Генератор Прошивки ESP32-S3 (Мережа 10 Батарей)
              </h2>
              <p className="text-sm text-slate-400 mt-1">
                Конфігуратор 3 ролей для розподіленої бездротової системи ESP-NOW + Репітер + Wi-Fi Хаб з ESPTunnel
              </p>
            </div>
          </div>

          <div className="flex items-center space-x-2">
            <span className="px-3 py-1.5 bg-cyan-950/80 text-cyan-300 border border-cyan-800/60 rounded-xl text-xs font-mono font-bold">
              Папка проекту: /firmware
            </span>
          </div>
        </div>

        {/* 3-Role Selector */}
        <div className="space-y-3">
          <label className="text-xs font-bold text-slate-300 uppercase tracking-wider block">
            Оберіть роль цього ESP32 у системі:
          </label>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {/* Role 1: Hub */}
            <button
              type="button"
              onClick={() => setRole('hub')}
              className={`p-4 rounded-2xl border text-left transition-all cursor-pointer flex flex-col justify-between ${
                role === 'hub'
                  ? 'bg-cyan-950/40 border-cyan-500 shadow-lg shadow-cyan-950/50 ring-1 ring-cyan-500/50'
                  : 'bg-slate-950/80 border-slate-800 hover:border-slate-700 text-slate-400'
              }`}
            >
              <div className="flex items-center justify-between">
                <div className="p-2.5 rounded-xl bg-cyan-500/10 text-cyan-400 border border-cyan-500/20">
                  <Server className="w-5 h-5" />
                </div>
                <span
                  className={`text-[10px] font-mono px-2 py-0.5 rounded-full border ${
                    role === 'hub'
                      ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/30 font-bold'
                      : 'bg-slate-800 text-slate-400 border-slate-700'
                  }`}
                >
                  ROLE_WIFI_HUB = 3
                </span>
              </div>
              <div className="mt-3">
                <h4 className="text-sm font-bold text-white">Wi-Fi Хаб (Центральний шлюз)</h4>
                <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                  ESP32-S3 з PSRAM. Збирає дані з 10 батарей по ESP-NOW, підключається до домашнього Wi-Fi, запускає тунель ESPTunnel та буферизує 30-сек історію в PSRAM.
                </p>
              </div>
            </button>

            {/* Role 2: Node */}
            <button
              type="button"
              onClick={() => setRole('node')}
              className={`p-4 rounded-2xl border text-left transition-all cursor-pointer flex flex-col justify-between ${
                role === 'node'
                  ? 'bg-emerald-950/40 border-emerald-500 shadow-lg shadow-emerald-950/50 ring-1 ring-emerald-500/50'
                  : 'bg-slate-950/80 border-slate-800 hover:border-slate-700 text-slate-400'
              }`}
            >
              <div className="flex items-center justify-between">
                <div className="p-2.5 rounded-xl bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                  <Battery className="w-5 h-5" />
                </div>
                <span
                  className={`text-[10px] font-mono px-2 py-0.5 rounded-full border ${
                    role === 'node'
                      ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30 font-bold'
                      : 'bg-slate-800 text-slate-400 border-slate-700'
                  }`}
                >
                  ROLE_BMS_NODE = 1
                </span>
              </div>
              <div className="mt-3">
                <h4 className="text-sm font-bold text-white">Вузол біля батареї (BMS Node)</h4>
                <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                  Встановлюється біля кожного акумулятора. Читає JBD BMS через BLE, транслює телеметрію у ESP-NOW mesh і підтримує гібридний веб-сервер.
                </p>
              </div>
            </button>

            {/* Role 3: Repeater */}
            <button
              type="button"
              onClick={() => setRole('repeater')}
              className={`p-4 rounded-2xl border text-left transition-all cursor-pointer flex flex-col justify-between ${
                role === 'repeater'
                  ? 'bg-purple-950/40 border-purple-500 shadow-lg shadow-purple-950/50 ring-1 ring-purple-500/50'
                  : 'bg-slate-950/80 border-slate-800 hover:border-slate-700 text-slate-400'
              }`}
            >
              <div className="flex items-center justify-between">
                <div className="p-2.5 rounded-xl bg-purple-500/10 text-purple-400 border border-purple-500/20">
                  <Repeat className="w-5 h-5" />
                </div>
                <span
                  className={`text-[10px] font-mono px-2 py-0.5 rounded-full border ${
                    role === 'repeater'
                      ? 'bg-purple-500/20 text-purple-300 border-purple-500/30 font-bold'
                      : 'bg-slate-800 text-slate-400 border-slate-700'
                  }`}
                >
                  ROLE_REPEATER = 2
                </span>
              </div>
              <div className="mt-3">
                <h4 className="text-sm font-bold text-white">Репітер мережі (Mesh Repeater)</h4>
                <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                  Проміжний ретранслятор ESP-NOW. Ретранслює пакети між віддаленими батареями та хабом, фільтрує дублікати (48 записів) і засинає при бездіяльності.
                </p>
              </div>
            </button>
          </div>
        </div>

        {/* Dynamic Parameter Settings Form */}
        <div className="bg-slate-950/80 border border-slate-800 rounded-2xl p-5 space-y-4">
          <div className="flex items-center space-x-2 text-cyan-400 text-sm font-bold">
            <Radio className="w-4 h-4" />
            <span>Параметри конфігурації для обраної ролі:</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {/* Common Wi-Fi Channel for ESP-NOW */}
            <div>
              <label className="text-xs text-slate-400 font-medium block mb-1">
                Канал Wi-Fi (ESP-NOW Channel 1..13):
              </label>
              <input
                type="number"
                min="1"
                max="13"
                value={hubChannel}
                onChange={(e) => setHubChannel(parseInt(e.target.value, 10) || 1)}
                className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-cyan-500"
              />
              <span className="text-[10px] text-slate-500 mt-0.5 block">
                Усі 10 батарей, репітери та хаб повинні мати однаковий канал
              </span>
            </div>

            {/* If ROLE_BMS_NODE */}
            {role === 'node' && (
              <>
                <div>
                  <label className="text-xs text-slate-400 font-medium block mb-1">
                    ID Батареї (Node ID 1..10):
                  </label>
                  <select
                    value={nodeId}
                    onChange={(e) => {
                      const id = parseInt(e.target.value, 10);
                      setNodeId(id);
                      setNodeName(`Акумулятор ${id}`);
                    }}
                    className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-cyan-500"
                  >
                    {Array.from({ length: 10 }, (_, i) => i + 1).map((id) => (
                      <option key={id} value={id}>
                        Нода #{id} (Батарея {id})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-xs text-slate-400 font-medium block mb-1">
                    Назва вузла:
                  </label>
                  <input
                    type="text"
                    value={nodeName}
                    onChange={(e) => setNodeName(e.target.value)}
                    placeholder="Акумулятор 1 (Стійка А)"
                    className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-cyan-500"
                  />
                </div>
              </>
            )}

            {/* If ROLE_WIFI_HUB */}
            {role === 'hub' && (
              <>
                <div>
                  <label className="text-xs text-slate-400 font-medium block mb-1">
                    Домашній Wi-Fi SSID:
                  </label>
                  <input
                    type="text"
                    value={wifiSsid}
                    onChange={(e) => setWifiSsid(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-cyan-500"
                  />
                </div>

                <div>
                  <label className="text-xs text-slate-400 font-medium block mb-1">
                    Пароль Wi-Fi:
                  </label>
                  <input
                    type="password"
                    value={wifiPass}
                    onChange={(e) => setWifiPass(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-cyan-500"
                  />
                </div>

                <div>
                  <label className="text-xs text-slate-400 font-medium block mb-1">
                    ESPTunnel Домен або IP сервера:
                  </label>
                  <input
                    type="text"
                    value={tunnelDomain}
                    onChange={(e) => setTunnelDomain(e.target.value)}
                    placeholder="your-domain.com"
                    className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-cyan-500"
                  />
                </div>

                <div>
                  <label className="text-xs text-slate-400 font-medium block mb-1">
                    Ідентифікатор пристрою у тунелі:
                  </label>
                  <input
                    type="text"
                    value={tunnelDevice}
                    onChange={(e) => setTunnelDevice(e.target.value)}
                    placeholder="home-bms-hub"
                    className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-cyan-500"
                  />
                </div>

                <div>
                  <label className="text-xs text-slate-400 font-medium block mb-1">
                    Секретний токен тунелю (X-Hub-Secret):
                  </label>
                  <input
                    type="text"
                    value={tunnelSecret}
                    onChange={(e) => setTunnelSecret(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-cyan-500"
                  />
                </div>
              </>
            )}
          </div>
        </div>

        {/* Board & Display Specs summary */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-slate-950/80 p-4 rounded-xl border border-slate-800 space-y-1">
            <span className="text-xs text-slate-400 block">Плата</span>
            <strong className="text-white text-sm font-mono">ESP32-S3 Super Mini FH4R2</strong>
          </div>
          <div className="bg-slate-950/80 p-4 rounded-xl border border-slate-800 space-y-1">
            <span className="text-xs text-slate-400 block">Дисплей & Графіка</span>
            <strong className="text-white text-sm font-mono">LovyanGFX • ST7789 240×320</strong>
          </div>
          <div className="bg-slate-950/80 p-4 rounded-xl border border-slate-800 space-y-1 sm:col-span-2">
            <span className="text-xs text-slate-400 block">Піни дисплея та Рендеринг</span>
            <div className="text-cyan-300 text-xs font-mono mt-1">
              SCLK=13, MOSI=12, DC=10, CS=9, RST=11 • 80px DMA Sprite (Flicker-Free)
            </div>
          </div>
        </div>

        {/* Firmware Code Viewer & File Tabs */}
        <div className="bg-slate-950 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
          <div className="bg-slate-900 border-b border-slate-800 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center space-x-2 overflow-x-auto py-1">
              <FolderCode className="w-4 h-4 text-cyan-400 shrink-0" />
              <span className="text-xs font-bold text-slate-300 mr-2">Файли /firmware:</span>
              {Object.keys(FIRMWARE_FILES).map((fileName) => (
                <button
                  key={fileName}
                  onClick={() => setActiveFile(fileName)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-mono transition-all cursor-pointer ${
                    activeFile === fileName
                      ? 'bg-cyan-600 text-white font-bold shadow'
                      : 'bg-slate-800/80 text-slate-400 hover:bg-slate-800 hover:text-slate-200'
                  }`}
                >
                  {fileName}
                  {fileName === 'GLOBAL_STATE.h' && ' ★'}
                </button>
              ))}
            </div>

            <div className="flex items-center space-x-2">
              <button
                onClick={() => handleCopyCode(activeCode, activeFile)}
                className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-cyan-400 border border-slate-700 text-xs font-medium flex items-center space-x-1.5 transition-all cursor-pointer"
              >
                {copiedFile === activeFile ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                    <span className="text-emerald-400 font-bold">Скопійовано!</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Копіювати код</span>
                  </>
                )}
              </button>

              <button
                onClick={() => handleDownloadFile(activeCode, activeFile)}
                className="px-3 py-1.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-bold flex items-center space-x-1.5 transition-all cursor-pointer shadow"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Завантажити {activeFile}</span>
              </button>

              <button
                onClick={handleDownloadAll}
                className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center space-x-1.5 transition-all cursor-pointer shadow"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Завантажити всі</span>
              </button>
            </div>
          </div>

          {/* Active File Banner Notice if GLOBAL_STATE.h */}
          {activeFile === 'GLOBAL_STATE.h' && (
            <div className="bg-cyan-950/40 border-b border-cyan-800/40 px-4 py-2 flex items-center justify-between text-xs text-cyan-300">
              <span>
                ★ Код <code>GLOBAL_STATE.h</code> згенеровано автоматично під роль:{' '}
                <strong>
                  {role === 'hub'
                    ? 'Wi-Fi Хаб (ROLE_WIFI_HUB)'
                    : role === 'node'
                    ? `Вузол #${nodeId} (ROLE_BMS_NODE)`
                    : 'Репітер (ROLE_REPEATER)'}
                </strong>
                , канал Wi-Fi: {hubChannel}
              </span>
              <span className="text-[10px] bg-cyan-500/20 px-2 py-0.5 rounded-md font-mono">
                Live Generated
              </span>
            </div>
          )}

          {/* Code Body */}
          <pre className="p-4 text-xs font-mono text-emerald-300 overflow-x-auto max-h-[500px] scrollbar-thin bg-slate-950 leading-relaxed select-all">
            {activeCode}
          </pre>
        </div>
      </div>
    </div>
  );
};
