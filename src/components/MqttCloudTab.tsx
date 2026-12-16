import React, { useState, useEffect } from 'react';
import {
  Cloud,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  ExternalLink,
  Trash2,
  Eye,
  EyeOff,
  BookOpen,
  HelpCircle,
  Power,
} from 'lucide-react';
import {
  DEFAULT_MQTT_HOST,
  DEFAULT_MQTT_PREFIX,
  DEFAULT_MQTT_READONLY_USER,
  DEFAULT_MQTT_WS_PORT,
  mqttCloudService,
  sanitizeMqttHost,
  sanitizeMqttPrefix,
} from '../lib/mqttCloudService';
import { langManager } from '../lib/i18n';
import { MqttCloudControlPanel } from './MqttCloudControlPanel';

interface MqttCloudTabProps {
  boardIp: string;
  isDark: boolean;
}

function encodeBase64Utf8(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function extractBoardHttpBase(addr: string): string {
  const trimmed = addr.trim();
  if (!trimmed) return 'http://192.168.4.1';
  if (/^https?:\/\//i.test(trimmed)) return trimmed.replace(/\/+$/, '');
  return `http://${trimmed.replace(/\/+$/, '')}`;
}

export const MqttCloudTab: React.FC<MqttCloudTabProps> = ({ boardIp, isDark }) => {
  const [, setTick] = useState(0);
  const [host, setHost] = useState(mqttCloudService.config.host || DEFAULT_MQTT_HOST);
  const [wsPort, setWsPort] = useState(String(mqttCloudService.config.wsPort || DEFAULT_MQTT_WS_PORT));
  const [username, setUsername] = useState(mqttCloudService.config.username || DEFAULT_MQTT_READONLY_USER);
  const [password, setPassword] = useState(mqttCloudService.config.password);
  const [prefix, setPrefix] = useState(mqttCloudService.config.prefix || DEFAULT_MQTT_PREFIX);
  const [showPass, setShowPass] = useState(false);

  const [testState, setTestState] = useState<'idle' | 'checking' | 'ok' | 'offline' | 'fail'>('idle');
  const [testDetail, setTestDetail] = useState<string>('');

  useEffect(() => {
    const unsubMqtt = mqttCloudService.subscribe(() => setTick((t) => t + 1));
    const unsubLang = langManager.subscribe(() => setTick((t) => t + 1));
    return () => {
      unsubMqtt();
      unsubLang();
    };
  }, []);

  const lang = langManager.lang;
  const uk = lang === 'uk';

  const cardClass = isDark
    ? 'bg-slate-900/80 border-slate-800 text-slate-100'
    : 'bg-white border-slate-200 text-slate-900 shadow-sm';
  const subtleCardClass = isDark
    ? 'bg-slate-950/60 border-slate-800 text-slate-200'
    : 'bg-slate-50 border-slate-200 text-slate-800';
  const inputClass = isDark
    ? 'bg-slate-950 border-slate-700 text-slate-100 placeholder-slate-500 focus:border-cyan-500'
    : 'bg-white border-slate-300 text-slate-900 placeholder-slate-400 focus:border-cyan-600';

  const cleanHost = sanitizeMqttHost(host);
  const cleanPrefix = sanitizeMqttPrefix(prefix);
  const portNum = Math.min(65535, Math.max(1, Number(wsPort) || DEFAULT_MQTT_WS_PORT));

  const persistCurrent = () => {
    mqttCloudService.saveConfig({
      host: cleanHost,
      wsPort: portNum,
      username: username.trim(),
      password,
      prefix: cleanPrefix,
    });
  };

  const handleSaveAndConnect = () => {
    persistCurrent();
    mqttCloudService.connect({
      host: cleanHost,
      wsPort: portNum,
      username: username.trim(),
      password,
      prefix: cleanPrefix,
    });
  };

  const handleTest = async () => {
    persistCurrent();
    setTestState('checking');
    setTestDetail('');
    const res = await mqttCloudService.testConnection({
      host: cleanHost,
      wsPort: portNum,
      username: username.trim(),
      password,
      prefix: cleanPrefix,
    });
    if (res.ok) {
      setTestState('ok');
    } else if (res.status === 'offline') {
      setTestState('offline');
    } else {
      setTestState('fail');
      setTestDetail(res.error || res.status);
    }
  };

  const handleClear = () => {
    mqttCloudService.clearSavedConfig();
    setHost(DEFAULT_MQTT_HOST);
    setWsPort(String(DEFAULT_MQTT_WS_PORT));
    setUsername(DEFAULT_MQTT_READONLY_USER);
    setPassword('');
    setPrefix(DEFAULT_MQTT_PREFIX);
    setTestState('idle');
    setTestDetail('');
  };

  const handleOpenBoardWithMqtt = () => {
    // Pass ONLY host, port (8883 TLS for ESP32), and prefix — NEVER login or password!
    const payload = JSON.stringify({
      host: cleanHost,
      port: 8883,
      prefix: cleanPrefix || DEFAULT_MQTT_PREFIX,
    });
    const encoded = encodeURIComponent(encodeBase64Utf8(payload));
    const url = `${extractBoardHttpBase(boardIp)}/#mqtt=${encoded}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const isConn = mqttCloudService.connectionState === 'connected';
  const isHubOnline = mqttCloudService.isHubOnline;

  return (
    <div className="space-y-4">
      {/* Live Cloud Status */}
      <div className={`rounded-2xl border p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${cardClass}`}>
        <div className="space-y-1">
          <h2 className="text-base font-bold flex items-center gap-2">
            <Cloud className={`w-5 h-5 ${isHubOnline ? 'text-emerald-400' : 'text-cyan-400'}`} />
            <span>{uk ? 'Хмара (MQTT over WSS)' : 'Cloud (MQTT over WSS)'}</span>
          </h2>
          <p className="text-xs opacity-75">
            {isConn
              ? (isHubOnline
                  ? (uk ? 'Хмара: підключено (хаб онлайн)' : 'Cloud: connected (hub online)')
                  : (uk ? 'Хмара: брокер підключено, хаб офлайн або дані старші 30 с' : 'Cloud: broker connected, hub offline or stale (>30s)'))
              : (uk ? 'Хмара: не підключено' : 'Cloud: disconnected')}
            {mqttCloudService.lastUpdateMs > 0 && (
              <> · {new Date(mqttCloudService.lastUpdateMs).toLocaleTimeString('uk-UA')}</>
            )}
            {mqttCloudService.fwVersion && (
              <> · FW: {mqttCloudService.fwVersion}</>
            )}
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {isConn ? (
            <button
              type="button"
              onClick={() => mqttCloudService.disconnect()}
              className="px-3.5 py-2 rounded-xl border border-rose-500/40 text-rose-400 hover:bg-rose-500/10 text-xs font-bold cursor-pointer"
            >
              {uk ? 'Відключити' : 'Disconnect'}
            </button>
          ) : (
            <button
              type="button"
              onClick={handleSaveAndConnect}
              disabled={!cleanHost || !cleanPrefix}
              className="px-3.5 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-40 text-white text-xs font-bold cursor-pointer"
            >
              {uk ? 'Підключитися' : 'Connect'}
            </button>
          )}
        </div>
      </div>

      {/* Form */}
      <div className={`rounded-2xl border p-5 space-y-4 ${cardClass}`}>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold opacity-80 mb-1">
              {uk ? 'Host брокера (EMQX Cloud)' : 'Broker Host (EMQX Cloud)'}
            </label>
            <input
              type="text"
              value={host}
              onChange={(e) => setHost(e.target.value)}
              placeholder={DEFAULT_MQTT_HOST}
              className={`w-full px-3 py-2 rounded-xl border text-sm font-mono outline-none ${inputClass}`}
            />
          </div>
          <div>
            <label className="block text-xs font-semibold opacity-80 mb-1">
              {uk ? 'Порт WebSocket (WSS)' : 'WebSocket Port (WSS)'}
            </label>
            <input
              type="number"
              min={1}
              max={65535}
              value={wsPort}
              onChange={(e) => setWsPort(e.target.value)}
              placeholder={String(DEFAULT_MQTT_WS_PORT)}
              className={`w-full px-3 py-2 rounded-xl border text-sm font-mono outline-none ${inputClass}`}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold opacity-80 mb-1">
              {uk ? 'Логін додатка (лише читання)' : 'App username (subscribe-only)'}
            </label>
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder={DEFAULT_MQTT_READONLY_USER}
              className={`w-full px-3 py-2 rounded-xl border text-sm font-mono outline-none ${inputClass}`}
            />
          </div>
          <div>
            <label className="block text-xs font-semibold opacity-80 mb-1">
              {uk ? 'Пароль додатка' : 'App password'}
            </label>
            <div className="relative">
              <input
                type={showPass ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••"
                className={`w-full px-3 py-2 pr-10 rounded-xl border text-sm font-mono outline-none ${inputClass}`}
              />
              <button
                type="button"
                onClick={() => setShowPass((v) => !v)}
                className="absolute right-2.5 top-2.5 opacity-60 hover:opacity-100 cursor-pointer"
                aria-label={uk ? 'Показати пароль' : 'Toggle password'}
              >
                {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold opacity-80 mb-1">
            {uk ? 'Префікс теми' : 'Topic prefix'}
          </label>
          <input
            type="text"
            value={prefix}
            onChange={(e) => setPrefix(e.target.value)}
            placeholder={DEFAULT_MQTT_PREFIX}
            className={`w-full px-3 py-2 rounded-xl border text-sm font-mono outline-none ${inputClass}`}
          />
        </div>

        <p className="text-xs opacity-70">
          {uk
            ? 'Пароль зберігається лише в цьому браузері (localStorage).'
            : 'Password is stored only in this browser (localStorage).'}
        </p>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            onClick={handleTest}
            disabled={!cleanHost || !cleanPrefix || testState === 'checking'}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-40 text-white text-xs font-bold cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${testState === 'checking' ? 'animate-spin' : ''}`} />
            <span>
              {testState === 'checking'
                ? (uk ? 'Перевірка...' : 'Checking...')
                : (uk ? 'Перевірити підключення' : 'Test connection')}
            </span>
          </button>

          <button
            type="button"
            onClick={handleOpenBoardWithMqtt}
            disabled={!cleanHost}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-bold cursor-pointer"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>{uk ? 'Відкрити плату з налаштуваннями' : 'Open board with settings'}</span>
          </button>

          <button
            type="button"
            onClick={handleClear}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-500/30 hover:bg-slate-500/10 text-xs font-semibold cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>{uk ? 'Очистити збережене' : 'Clear saved'}</span>
          </button>
        </div>

        <p className="text-[11px] opacity-65">
          {uk
            ? `У плату передаються лише host, порт (8883) і префікс — БЕЗ логіна та пароля (адреса: ${extractBoardHttpBase(boardIp)}).`
            : `Only host, port (8883), and prefix are passed to the board — NO login or password (address: ${extractBoardHttpBase(boardIp)}).`}
        </p>

        {testState === 'ok' && (
          <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 text-emerald-400 p-3 text-xs flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{uk ? 'Брокер відповів: хаб online.' : 'Broker responded: hub is online.'}</span>
          </div>
        )}
        {testState === 'offline' && (
          <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 text-amber-300 p-3 text-xs flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{uk ? 'Брокер доступний, але статус хаба offline.' : 'Broker reachable, but hub status is offline.'}</span>
          </div>
        )}
        {testState === 'fail' && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 text-rose-400 p-3 text-xs flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>
              {uk ? 'Помилка перевірки або немає відповіді за 8 с.' : 'Connection failed or timed out after 8s.'}{' '}
              {testDetail && <code className="opacity-80">({testDetail})</code>}
            </span>
          </div>
        )}
      </div>

      {/* Remote Hub Control Summary */}
      {isConn && (
        <div className={`rounded-2xl border p-5 space-y-3 ${subtleCardClass}`}>
          <h3 className="text-sm font-bold flex items-center gap-2">
            <Power className="w-4 h-4 text-amber-400" />
            <span>{uk ? 'Віддалене керування хабом' : 'Remote Hub Control'}</span>
          </h3>
          <div className="text-xs space-y-1 opacity-85">
            <div>{uk ? 'Версія прошивки:' : 'Firmware version:'} <b className="font-mono">{mqttCloudService.fwVersion || '—'}</b></div>
            <div>{uk ? 'Стан OTA:' : 'OTA state:'} <b className="font-mono">{mqttCloudService.otaState}</b> {mqttCloudService.otaMessage && `— ${mqttCloudService.otaMessage}`}</div>
            <div>{uk ? 'Дозвіл MOSFET:' : 'MOSFET allowed:'} <b>{mqttCloudService.allowMosfet ? (uk ? 'так' : 'yes') : (uk ? 'ні (вимкнено на платі)' : 'no (disabled on board)')}</b></div>
            <div>{uk ? 'Дозвіл OTA:' : 'OTA allowed:'} <b>{mqttCloudService.allowOta ? (uk ? 'так' : 'yes') : (uk ? 'ні (вимкнено на платі)' : 'no (disabled on board)')}</b></div>
          </div>
          <button
            type="button"
            disabled={!mqttCloudService.allowOta}
            onClick={() => {
              if (!mqttCloudService.allowOta) return;
              if (window.confirm(uk ? 'Оновити прошивку хаба? Хаб перезавантажиться.' : 'Update hub firmware? The hub will reboot.')) {
                mqttCloudService.publishOtaUpdate();
              }
            }}
            className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-bold cursor-pointer"
          >
            {uk ? 'Оновити прошивку хаба' : 'Update hub firmware'}
          </button>
        </div>
      )}

      {/* Remote Control Panel (separate in-memory credentials, MOSFET & EEPROM) */}
      <MqttCloudControlPanel isDark={isDark} />

      {/* Setup Guide */}
      <div className={`rounded-2xl border p-5 space-y-3 ${cardClass}`}>
        <h3 className="text-sm font-bold flex items-center gap-2">
          <BookOpen className="w-4 h-4 text-cyan-500" />
          <span>{uk ? 'Як налаштувати' : 'Setup guide'}</span>
        </h3>
        <ol className="list-decimal pl-5 space-y-2 text-xs sm:text-sm leading-relaxed opacity-90">
          <li>{uk ? 'Створіть безкоштовний кластер на EMQX Cloud (serverless).' : 'Create a free cluster on EMQX Cloud (serverless).'}</li>
          <li>
            {uk
              ? 'Створіть облікові записи брокера: для плати (BMS-HUB — публікація та підписка на cmd) і для додатка (JBD-Viver — лише читання).'
              : 'Create broker credentials: one for the board (BMS-HUB — publish + subscribe to cmd) and one for the app (JBD-Viver — read-only).'}
          </li>
          <li>
            {uk
              ? 'Для віддаленого керування MOSFET / EEPROM створіть третій обліковий запис «керування» (JBD-ADMIN) з правом публікації ЛИШЕ в <префікс>/cmd. Акаунти плати та додатка (лише читання) залиште без змін.'
              : 'For remote MOSFET / EEPROM control, create a third "control" credential (JBD-ADMIN) with publish-only permission on <prefix>/cmd. Keep the board and app (read-only) accounts unchanged.'}
          </li>
          <li>{uk ? 'Впишіть host, порт (8883) і облікові дані плати на сторінці плати (192.168.4.1 → «Мережа та Хмара»), увімкніть MQTT, за потреби окремі дозволи MOSFET, OTA та EEPROM.' : 'Enter host, port (8883), and board credentials on the board page (192.168.4.1 → "Мережа та Хмара"), enable MQTT, and optionally toggle separate MOSFET, OTA, and EEPROM permissions.'}</li>
          <li>{uk ? 'Впишіть host, порт WebSocket (зазвичай 8084 для EMQX Cloud) і облікові дані додатка у цій вкладці, а дані акаунта «керування» вводьте вручну в блоці «Керування» (вони не зберігаються в localStorage).' : 'Enter host, WebSocket port (8084 on EMQX Cloud), and app credentials in this tab. Enter the "control" account manually inside the Control section (never saved to localStorage).'}</li>
          <li>{uk ? 'Натисніть «Перевірити підключення» — має з’явитися статус online. Перед від’їздом перевірте оновлення прошивки на столі та автоматичний перезапуск після зникнення живлення.' : 'Click "Test connection" — hub status should show online. Before deploying remotely, verify bench OTA updates and auto-reboot after power loss.'}</li>
        </ol>
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 text-rose-400 p-3 text-xs leading-relaxed">
          <b>{uk ? 'Застереження щодо EEPROM:' : 'EEPROM warning:'}</b>{' '}
          {uk
            ? 'Помилкові пороги COVP/CUVP або струму захисту можуть пошкодити акумулятор або вивести BMS із ладу. Завжди перевіряйте список змін «було → стало» перед підтвердженням запису та тримайте перемикач EEPROM вимкненим, коли він не потрібен.'
            : 'Incorrect COVP/CUVP or over-current thresholds can damage the battery or brick the BMS. Always review the "old → new" diff before confirming writes and leave remote EEPROM disabled when not needed.'}
        </div>
      </div>

      {/* Troubleshooting */}
      <div className={`rounded-2xl border p-5 space-y-2.5 ${subtleCardClass}`}>
        <h3 className="text-sm font-bold flex items-center gap-2">
          <HelpCircle className="w-4 h-4 text-amber-400" />
          <span>{uk ? 'Часті проблеми' : 'Troubleshooting'}</span>
        </h3>
        <ul className="list-disc pl-5 space-y-1.5 text-xs sm:text-sm opacity-90">
          <li><b>{uk ? 'Не підключається до брокера:' : 'Cannot connect to broker:'}</b> {uk ? 'перевірте host без https://, логін/пароль і права (ACL) для плати.' : 'verify host without https://, credentials, and ACL permissions for the board.'}</li>
          <li><b>{uk ? 'Годинник / сертифікат TLS:' : 'Clock / TLS certificate:'}</b> {uk ? 'ESP32 перевіряє дійсність сертифіката по NTP — потрібен доступ Wi-Fi роутера в інтернет (UDP 123).' : 'ESP32 validates TLS certs via NTP — router must allow internet time sync (UDP 123).'}</li>
          <li><b>{uk ? 'Помилка порту WebSocket:' : 'WebSocket port error:'}</b> {uk ? 'додаток працює в браузері по wss:// (для EMQX Cloud це порт 8084, а не 8883).' : 'the browser app uses wss:// (8084 on EMQX Cloud, not TCP 8883).'}</li>
          <li><b>{uk ? 'Плата офлайн:' : 'Board offline:'}</b> {uk ? 'якщо Last Will = offline або дані старші 30 с — перевірте живлення хаба, домашній Wi-Fi та статус на екрані ST7789.' : 'if Last Will is offline or data is older than 30s, check hub power, home Wi-Fi, and ST7789 status.'}</li>
        </ul>
      </div>
    </div>
  );
};
