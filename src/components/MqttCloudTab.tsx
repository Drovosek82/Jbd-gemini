import React, { useState, useEffect, useRef } from 'react';
import {
  Cloud,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  ExternalLink,
  Trash2,
  Eye,
  EyeOff,
  HelpCircle,
  Power,
  Lock,
  Server,
  RotateCcw,
} from 'lucide-react';
import {
  DEFAULT_MQTT_ADMIN_USER,
  DEFAULT_MQTT_HOST,
  DEFAULT_MQTT_PREFIX,
  DEFAULT_MQTT_READONLY_USER,
  DEFAULT_MQTT_WS_PORT,
  MqttCloudMode,
  SUGGESTED_MQTT_WS_PORT,
  buildMqttWssUrl,
  getMissingMqttFieldsMessage,
  mqttCloudService,
  sanitizeMqttHost,
  sanitizeMqttPrefix,
  validateMqttHostInput,
  validateMqttPrefixInput,
  validateMqttWsPort,
} from '../lib/mqttCloudService';
import { langManager, translations } from '../lib/i18n';
import { HubOtaStatusBanner, formatHubOtaStateLabel } from './HubOtaStatusBanner';
import { LegacyMqttBanner } from './LegacyMqttBanner';
import { MqttCloudControlPanel } from './MqttCloudControlPanel';
import { EmqxSetupGuide } from './EmqxSetupGuide';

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
  const fallbackWsPort = DEFAULT_MQTT_WS_PORT || SUGGESTED_MQTT_WS_PORT;
  const [host, setHost] = useState(mqttCloudService.config.host || DEFAULT_MQTT_HOST);
  const [wsPort, setWsPort] = useState(
    mqttCloudService.config.wsPort
      ? String(mqttCloudService.config.wsPort)
      : (DEFAULT_MQTT_WS_PORT ? String(DEFAULT_MQTT_WS_PORT) : '')
  );
  const [username, setUsername] = useState(mqttCloudService.config.username || DEFAULT_MQTT_READONLY_USER);
  const [password, setPassword] = useState(mqttCloudService.config.password);
  const [prefix, setPrefix] = useState(mqttCloudService.config.prefix || DEFAULT_MQTT_PREFIX);
  const [showPass, setShowPass] = useState(false);

  const [cloudMode, setCloudMode] = useState<MqttCloudMode>(mqttCloudService.cloudMode);
  const [ctrlUsername, setCtrlUsername] = useState(
    () => mqttCloudService.getSavedControlUsername() || DEFAULT_MQTT_ADMIN_USER
  );
  // Control password is NEVER persisted — always starts empty on every page load
  const [ctrlPassword, setCtrlPassword] = useState('');
  const [showCtrlPass, setShowCtrlPass] = useState(false);
  const [ctrlConnecting, setCtrlConnecting] = useState(false);
  const [ctrlInlineError, setCtrlInlineError] = useState<string | null>(null);

  const [testState, setTestState] = useState<'idle' | 'checking' | 'ok' | 'offline' | 'fail'>('idle');
  const [testDetail, setTestDetail] = useState<string>('');
  const [highlightMissing, setHighlightMissing] = useState(false);
  const [formValidationMsg, setFormValidationMsg] = useState<string | null>(null);
  const [confirmHubOta, setConfirmHubOta] = useState(false);
  const [confirmDeleteHubId, setConfirmDeleteHubId] = useState<string | null>(null);
  const [directOtaSaving, setDirectOtaSaving] = useState(false);
  const [directOtaNotice, setDirectOtaNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const isInitialMountRef = useRef(true);
  const liveSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const unsubMqtt = mqttCloudService.subscribe(() => setTick((t) => t + 1));
    const unsubLang = langManager.subscribe(() => setTick((t) => t + 1));
    return () => {
      unsubMqtt();
      unsubLang();
      if (liveSaveTimerRef.current) clearTimeout(liveSaveTimerRef.current);
    };
  }, []);

  // Save and apply host/port/username/password/prefix changes immediately (debounced)
  useEffect(() => {
    if (isInitialMountRef.current) {
      isInitialMountRef.current = false;
      return;
    }
    if (liveSaveTimerRef.current) clearTimeout(liveSaveTimerRef.current);
    liveSaveTimerRef.current = setTimeout(() => {
      const parsedPort = wsPort.trim() === ''
        ? fallbackWsPort
        : (Number.isFinite(Number(wsPort)) ? Math.floor(Number(wsPort)) : 0);
      mqttCloudService.updateConfigLive({
        host,
        wsPort: parsedPort,
        username,
        password,
        prefix,
      });
    }, 450);
    return () => {
      if (liveSaveTimerRef.current) clearTimeout(liveSaveTimerRef.current);
    };
  }, [host, wsPort, username, password, prefix, fallbackWsPort]);

  const lang = langManager.lang;
  const uk = lang === 'uk';
  const tMode = translations[lang].cloudMode;

  const cardClass = isDark
    ? 'bg-slate-900/80 border-slate-800 text-slate-100'
    : 'bg-white border-slate-200 text-slate-900 shadow-sm';
  const subtleCardClass = isDark
    ? 'bg-slate-950/60 border-slate-800 text-slate-200'
    : 'bg-slate-50 border-slate-200 text-slate-800';
  const inputClass = isDark
    ? 'bg-slate-950 border-slate-700 text-slate-100 placeholder-slate-500 focus:border-cyan-500'
    : 'bg-white border-slate-300 text-slate-900 placeholder-slate-400 focus:border-cyan-600';

  const liveHostErr = host.trim() ? validateMqttHostInput(host, uk) : null;
  const livePrefixErr = prefix.trim() ? validateMqttPrefixInput(prefix, uk) : null;
  const cleanHost = !liveHostErr ? sanitizeMqttHost(host) : '';
  const cleanPrefix = !livePrefixErr ? sanitizeMqttPrefix(prefix) : '';
  const rawPortNum = Number(wsPort);
  const portNum = Number.isFinite(rawPortNum) && rawPortNum >= 1 && rawPortNum <= 65535
    ? Math.floor(rawPortNum)
    : fallbackWsPort;
  const wsPortError = validateMqttWsPort(wsPort.trim() === '' ? fallbackWsPort : rawPortNum, uk);
  const wssPreviewUrl = cleanHost && !wsPortError ? buildMqttWssUrl(cleanHost, portNum) : '';

  const hostInvalid = Boolean(liveHostErr) || (highlightMissing && !host.trim());
  const prefixInvalid = Boolean(livePrefixErr) || (highlightMissing && !prefix.trim());
  const userInvalid = highlightMissing && !username.trim();
  const invalidInputClass = 'border-rose-500 ring-2 ring-rose-500/25 focus:border-rose-500';
  const prefillInputClass = mqttCloudService.hashPrefillNoticeActive
    ? 'border-cyan-500/70 ring-2 ring-cyan-500/20'
    : '';

  const validateBeforeAction = (): boolean => {
    const missing = getMissingMqttFieldsMessage({ host, prefix, username }, uk);
    if (missing) {
      setHighlightMissing(true);
      setFormValidationMsg(missing.message);
      setTestState('idle');
      setTestDetail('');
      return false;
    }
    const hostErr = validateMqttHostInput(host, uk);
    if (hostErr) {
      setHighlightMissing(true);
      setFormValidationMsg(hostErr);
      setTestState('idle');
      setTestDetail('');
      return false;
    }
    const prefixErr = validateMqttPrefixInput(prefix, uk);
    if (prefixErr) {
      setHighlightMissing(true);
      setFormValidationMsg(prefixErr);
      setTestState('idle');
      setTestDetail('');
      return false;
    }
    if (wsPortError) {
      setHighlightMissing(true);
      setFormValidationMsg(wsPortError);
      setTestState('fail');
      setTestDetail(wsPortError);
      return false;
    }
    setHighlightMissing(false);
    setFormValidationMsg(null);
    return true;
  };

  const persistCurrent = () => {
    mqttCloudService.saveConfig({
      host: cleanHost,
      wsPort: portNum,
      username: username.trim(),
      password,
      prefix: cleanPrefix,
    });
  };

  const handleModeChange = (nextMode: MqttCloudMode) => {
    setCloudMode(nextMode);
    setCtrlInlineError(null);
    mqttCloudService.setCloudMode(
      nextMode,
      nextMode === 'view+control' ? ctrlUsername : undefined
    );
  };

  const handleSaveAndConnect = async () => {
    if (liveSaveTimerRef.current) clearTimeout(liveSaveTimerRef.current);
    setCtrlInlineError(null);
    mqttCloudService.clearHashPrefillNotice();

    if (cloudMode === 'view') {
      if (!validateBeforeAction()) return;
      persistCurrent();
      mqttCloudService.setCloudMode('view');
      mqttCloudService.connect({
        host: cleanHost,
        wsPort: portNum,
        username: username.trim(),
        password,
        prefix: cleanPrefix,
      }, { enableAutoConnect: true, forceReconnect: true });
      return;
    }

    const hostErr = validateMqttHostInput(host, uk);
    const prefixErr = validateMqttPrefixInput(prefix, uk);
    if (hostErr || prefixErr || wsPortError) {
      setHighlightMissing(true);
      setFormValidationMsg(hostErr || prefixErr || wsPortError);
      return;
    }
    setHighlightMissing(false);
    setFormValidationMsg(null);

    const cleanCtrlUser = ctrlUsername.trim();
    if (!cleanCtrlUser) {
      setCtrlInlineError(tMode.ctrlUserRequired);
      return;
    }
    if (!ctrlPassword) {
      setCtrlInlineError(tMode.ctrlPassHint);
      return;
    }

    persistCurrent();
    mqttCloudService.setCloudMode('view+control', cleanCtrlUser);
    mqttCloudService.manuallyDisconnected = false;
    mqttCloudService.autoConnectEnabled = true;
    const enteredCtrlPass = ctrlPassword;
    setCtrlConnecting(true);
    try {
      const res = await mqttCloudService.connectControl(cleanCtrlUser, enteredCtrlPass, {
        remember: false,
        ensureReader: true,
        trySingleSession: true,
      });
      if (!res.ok) {
        setCtrlInlineError(
          res.error || (uk ? 'Не вдалося підключити акаунт керування.' : 'Could not connect control account.')
        );
        return;
      }
      // Clear password from component memory after successful session connect
      setCtrlPassword('');
      if (res.readerError) {
        setCtrlInlineError(res.readerError);
      }
    } finally {
      setCtrlConnecting(false);
    }
  };

  const handleEnableAutoConnect = () => {
    if (liveSaveTimerRef.current) clearTimeout(liveSaveTimerRef.current);
    if (cloudMode === 'view+control' && ctrlPassword) {
      void handleSaveAndConnect();
      return;
    }
    if (!validateBeforeAction()) return;
    mqttCloudService.clearHashPrefillNotice();
    persistCurrent();
    mqttCloudService.setAutoConnectEnabled(true);
  };

  const handleTest = async () => {
    if (!validateBeforeAction()) return;
    mqttCloudService.clearHashPrefillNotice();
    // Isolated temporary client: never disconnects or disrupts the primary connection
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
    if (liveSaveTimerRef.current) clearTimeout(liveSaveTimerRef.current);
    mqttCloudService.clearSavedConfig();
    mqttCloudService.clearHashPrefillNotice();
    setHost(DEFAULT_MQTT_HOST);
    setWsPort(DEFAULT_MQTT_WS_PORT ? String(DEFAULT_MQTT_WS_PORT) : '');
    setUsername(DEFAULT_MQTT_READONLY_USER);
    setPassword('');
    setPrefix(DEFAULT_MQTT_PREFIX);
    setCloudMode('view');
    setCtrlUsername(DEFAULT_MQTT_ADMIN_USER);
    setCtrlPassword('');
    setCtrlInlineError(null);
    setTestState('idle');
    setTestDetail('');
    setHighlightMissing(false);
    setFormValidationMsg(null);
  };

  const handleOpenBoardWithMqtt = () => {
    // Pass ONLY host, port (8883 TLS for ESP32), and prefix — NEVER login or password!
    const payload = JSON.stringify({
      host: cleanHost,
      port: 8883,
      prefix: cleanPrefix,
    });
    const encoded = encodeURIComponent(encodeBase64Utf8(payload));
    const url = `${extractBoardHttpBase(boardIp)}/#mqtt=${encoded}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const isConn = mqttCloudService.connectionState === 'connected';
  const isHubOnline = mqttCloudService.isHubOnline;
  const cloudStatus = mqttCloudService.getStatusSummary(uk);
  const canDisconnect =
    isConn ||
    (mqttCloudService.autoConnectEnabled &&
      !mqttCloudService.manuallyDisconnected &&
      (cloudStatus.kind === 'connecting' || cloudStatus.kind === 'retrying'));

  const statusColorClass =
    cloudStatus.kind === 'connected'
      ? 'text-emerald-400'
      : cloudStatus.kind === 'connecting' || cloudStatus.kind === 'retrying'
      ? 'text-amber-400'
      : cloudStatus.kind === 'auth_error'
      ? 'text-rose-400'
      : 'opacity-75';

  const readBadgeClass =
    isConn
      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400'
      : cloudStatus.kind === 'connecting' || cloudStatus.kind === 'retrying'
      ? 'border-amber-500/40 bg-amber-500/10 text-amber-400'
      : cloudStatus.kind === 'auth_error' || mqttCloudService.connectionState === 'error'
      ? 'border-rose-500/40 bg-rose-500/10 text-rose-400'
      : 'border-slate-500/30 bg-slate-500/10 opacity-80';
  const readBadgeText = isConn
    ? tMode.statusConnected
    : cloudStatus.kind === 'connecting' || cloudStatus.kind === 'retrying'
    ? tMode.statusConnecting
    : cloudStatus.kind === 'auth_error' || mqttCloudService.connectionState === 'error'
    ? tMode.statusError
    : tMode.statusDisconnected;

  const isCtrlConn = mqttCloudService.ctrlState === 'connected';
  const ctrlBadgeClass = isCtrlConn
    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400'
    : mqttCloudService.ctrlState === 'connecting' || ctrlConnecting
    ? 'border-amber-500/40 bg-amber-500/10 text-amber-400'
    : mqttCloudService.ctrlState === 'error'
    ? 'border-rose-500/40 bg-rose-500/10 text-rose-400'
    : 'border-slate-500/30 bg-slate-500/10 opacity-80';
  const ctrlBadgeText = isCtrlConn
    ? tMode.statusConnected
    : mqttCloudService.ctrlState === 'connecting' || ctrlConnecting
    ? tMode.statusConnecting
    : mqttCloudService.ctrlState === 'error'
    ? tMode.statusError
    : tMode.statusDisconnected;

  const discoveredHubs = mqttCloudService.getHubList();
  const deletedHubIds = mqttCloudService.getDeletedHubIds();
  const selectedHubId = mqttCloudService.selectedHubId;

  return (
    <div className="space-y-4">
      {/* Live Cloud Status */}
      <LegacyMqttBanner />
      <div className={`rounded-2xl border p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${cardClass}`}>
        <div className="space-y-1">
          <h2 className="text-base font-bold flex items-center gap-2">
            <Cloud className={`w-5 h-5 ${isHubOnline ? 'text-emerald-400' : cloudStatus.kind === 'auth_error' ? 'text-rose-400' : cloudStatus.kind === 'retrying' || cloudStatus.kind === 'connecting' ? 'text-amber-400' : 'text-cyan-400'}`} />
            <span>{uk ? 'Хмара (MQTT over WSS)' : 'Cloud (MQTT over WSS)'}</span>
          </h2>
          <p className={`text-xs font-medium ${statusColorClass}`}>
            {cloudStatus.label}
            {isConn && (
              <span className="opacity-80 font-normal">
                {' '}· {isHubOnline
                  ? (uk ? 'хаб онлайн' : 'hub online')
                  : (uk ? 'хаб офлайн або дані старші 30 с' : 'hub offline or stale (>30s)')}
              </span>
            )}
            {mqttCloudService.lastUpdateMs > 0 && (
              <span className="opacity-75 font-normal">
                {' '}· {new Date(mqttCloudService.lastUpdateMs).toLocaleTimeString(uk ? 'uk-UA' : 'en-GB')}
              </span>
            )}
            {mqttCloudService.fwVersion && (
              <span className="opacity-75 font-normal"> · FW: {mqttCloudService.fwVersion}</span>
            )}
          </p>
          {isConn && (
            <p className="text-[11px] font-mono opacity-65 break-all">
              {uk ? 'Підписка' : 'Sub'}: {mqttCloudService.subscribedFilter || `${cleanPrefix}/#`}
              {' · '}
              {uk ? 'Повідомлень' : 'Msgs'}: {mqttCloudService.rxCount}
              {mqttCloudService.lastStatusRaw ? ` · status=${mqttCloudService.lastStatusRaw}` : ''}
              {mqttCloudService.lastStateRxMs > 0
                ? ` · state=${new Date(mqttCloudService.lastStateRxMs).toLocaleTimeString(uk ? 'uk-UA' : 'en-GB')}`
                : (uk ? ' · state=немає' : ' · state=none')}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${readBadgeClass}`}>
              {tMode.readLabel}: {readBadgeText}
            </span>
            <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${ctrlBadgeClass}`}>
              {tMode.controlLabel}: {ctrlBadgeText}
            </span>
            {mqttCloudService.singleSessionActive && isConn && isCtrlConn && (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold border border-cyan-500/40 bg-cyan-500/10 text-cyan-400">
                {tMode.singleSessionBadge}
              </span>
            )}
          </div>
          {mqttCloudService.lastError && cloudStatus.kind !== 'auth_error' && (
            <p className="text-xs text-rose-400 font-medium">{mqttCloudService.lastError}</p>
          )}
          {mqttCloudService.lastParseError && (
            <div className="text-xs text-amber-400 font-medium space-y-0.5">
              <div>
                {translations[lang].cloudData.hubDataError}
                {' — '}
                <span className="opacity-85 font-normal">
                  {translations[lang].cloudData.hubDataErrorHint}
                </span>
              </div>
              {mqttCloudService.lastParseErrorDetail && (
                <div className="text-[11px] font-mono opacity-75 break-all">
                  {mqttCloudService.lastParseErrorDetail}
                </div>
              )}
            </div>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {cloudStatus.kind === 'manual_off' ? (
            <button
              type="button"
              onClick={handleEnableAutoConnect}
              disabled={ctrlConnecting}
              className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
            >
              {uk ? 'Увімкнути' : 'Enable'}
            </button>
          ) : canDisconnect ? (
            <button
              type="button"
              onClick={() => mqttCloudService.disconnectManual()}
              className="px-3.5 py-2 rounded-xl border border-rose-500/40 text-rose-400 hover:bg-rose-500/10 text-xs font-bold cursor-pointer"
            >
              {uk ? 'Відключити' : 'Disconnect'}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void handleSaveAndConnect()}
              disabled={ctrlConnecting}
              className="px-3.5 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
            >
              {ctrlConnecting ? tMode.statusConnecting : (uk ? 'Підключитися' : 'Connect')}
            </button>
          )}
        </div>
      </div>

      {/* Discovered Cloud Hubs & Delete / Restore Management */}
      {(isConn || discoveredHubs.length > 0 || deletedHubIds.length > 0) && (
        <div className={`rounded-2xl border p-5 space-y-3 ${cardClass}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold flex items-center gap-2">
              <Server className="w-4 h-4 text-cyan-400" />
              <span>
                {uk ? 'Хаби у хмарі' : 'Cloud Hubs'} ({discoveredHubs.length})
              </span>
            </h3>
            {deletedHubIds.length > 1 && (
              <button
                type="button"
                onClick={() => mqttCloudService.restoreAllDeletedHubs()}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-500/35 hover:bg-slate-500/10 text-[11px] font-semibold cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>{uk ? `Відновити всі (${deletedHubIds.length})` : `Restore all (${deletedHubIds.length})`}</span>
              </button>
            )}
          </div>

          {discoveredHubs.length === 0 ? (
            <p className="text-xs opacity-70">
              {uk
                ? 'Немає активних хабів у списку. Нові хаби з’являться тут автоматично після отримання повідомлень від брокера.'
                : 'No hubs in the list yet. Hubs appear here automatically once broker messages arrive.'}
            </p>
          ) : (
            <div className="space-y-2">
              {discoveredHubs.map((hub) => {
                const isSelected = hub.hubId === selectedHubId;
                const isConfirming = confirmDeleteHubId === hub.hubId;
                return (
                  <div
                    key={hub.hubId}
                    className={`rounded-xl border p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${subtleCardClass} ${
                      isSelected ? 'border-cyan-500/50' : ''
                    }`}
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          aria-hidden="true"
                          className={`w-2 h-2 rounded-full shrink-0 ${
                            hub.online ? 'bg-emerald-500' : 'bg-slate-400'
                          }`}
                        />
                        <span className="text-xs sm:text-sm font-bold font-mono truncate">{hub.hubId}</span>
                        <span
                          className={`px-2 py-0.5 rounded-md border text-[10px] font-bold ${
                            hub.online
                              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-500'
                              : 'border-slate-500/35 bg-slate-500/10 opacity-75'
                          }`}
                        >
                          {hub.online ? (uk ? 'Онлайн' : 'Online') : (uk ? 'Офлайн' : 'Offline')}
                        </span>
                        {isSelected && (
                          <span className="px-2 py-0.5 rounded-md border border-cyan-500/40 bg-cyan-500/15 text-cyan-500 text-[10px] font-bold">
                            {uk ? 'Вибраний' : 'Selected'}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] opacity-75 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono">
                        {hub.fw && <span>FW {hub.fw}</span>}
                        {hub.ip && <span>· {hub.ip}</span>}
                        {typeof hub.onlineCount === 'number' && (
                          <span>· {uk ? `батарей онлайн: ${hub.onlineCount}` : `online batteries: ${hub.onlineCount}`}</span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      {!isSelected && (
                        <button
                          type="button"
                          onClick={() => mqttCloudService.selectHub(hub.hubId)}
                          className="px-2.5 py-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-500 text-xs font-bold cursor-pointer"
                        >
                          {uk ? 'Обрати' : 'Select'}
                        </button>
                      )}
                      {isConfirming ? (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              mqttCloudService.deleteHub(hub.hubId);
                              setConfirmDeleteHubId(null);
                            }}
                            className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold cursor-pointer"
                          >
                            {uk ? 'Підтвердити' : 'Confirm'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteHubId(null)}
                            className="px-2.5 py-1.5 rounded-lg border border-slate-500/35 hover:bg-slate-500/10 text-xs font-semibold cursor-pointer"
                          >
                            {uk ? 'Скасувати' : 'Cancel'}
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteHubId(hub.hubId)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 hover:bg-rose-500/20 text-rose-500 text-xs font-bold cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>{uk ? 'Видалити' : 'Delete'}</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {deletedHubIds.length > 0 && (
            <div className="pt-2 border-t border-slate-500/20 space-y-1.5">
              <div className="text-[11px] font-semibold opacity-75">
                {uk ? 'Приховані (видалені) хаби:' : 'Hidden (deleted) hubs:'}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {deletedHubIds.map((id) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => mqttCloudService.restoreHub(id)}
                    title={uk ? 'Повернути хаб у список' : 'Restore hub to list'}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-500/30 hover:bg-slate-500/10 text-[11px] font-mono cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3 opacity-75" />
                    <span>{id}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Form */}
      <div className={`rounded-2xl border p-5 space-y-4 ${cardClass}`}>
        <div className="space-y-1.5">
          <div className="text-xs font-semibold opacity-80">{tMode.label}</div>
          <div
            role="group"
            aria-label={tMode.label}
            className={`inline-flex w-full sm:w-auto rounded-xl border p-1 gap-1 ${
              isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-100 border-slate-200'
            }`}
          >
            <button
              type="button"
              aria-pressed={cloudMode === 'view'}
              onClick={() => handleModeChange('view')}
              className={`flex-1 sm:flex-none px-3.5 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                cloudMode === 'view'
                  ? 'bg-cyan-600 text-white shadow-sm'
                  : isDark
                  ? 'text-slate-300 hover:bg-slate-800'
                  : 'text-slate-700 hover:bg-white'
              }`}
            >
              {tMode.viewOnly}
            </button>
            <button
              type="button"
              aria-pressed={cloudMode === 'view+control'}
              onClick={() => handleModeChange('view+control')}
              className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                cloudMode === 'view+control'
                  ? 'bg-amber-600 text-white shadow-sm'
                  : isDark
                  ? 'text-slate-300 hover:bg-slate-800'
                  : 'text-slate-700 hover:bg-white'
              }`}
            >
              <Lock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{tMode.viewAndControl}</span>
            </button>
          </div>
        </div>
        {mqttCloudService.hashPrefillNoticeActive && (
          <div role="status" className="rounded-xl border border-cyan-500/40 bg-cyan-500/10 text-cyan-800 dark:text-cyan-200 p-3 text-xs flex items-start gap-2 font-medium">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-cyan-500" />
            <span>
              {uk
                ? `Налаштування брокера підставлено (host, порт ${portNum}, префікс). Введіть лише логін і пароль додатка.`
                : `Broker settings prefilled (host, port ${portNum}, prefix). Enter only your app username and password.`}
            </span>
          </div>
        )}
        {formValidationMsg && (
          <div role="alert" className="rounded-xl border border-rose-500/45 bg-rose-500/10 text-rose-700 dark:text-rose-200 p-3 text-xs flex items-start gap-2 font-semibold">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-500" />
            <span>{formValidationMsg}</span>
          </div>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold opacity-80 mb-1">
              {uk ? 'Host брокера (EMQX Cloud)' : 'Broker Host (EMQX Cloud)'}
            </label>
            <input
              type="text"
              value={host}
              aria-invalid={hostInvalid || undefined}
              onChange={(e) => {
                setHost(e.target.value);
                if (formValidationMsg) setFormValidationMsg(null);
              }}
              placeholder={DEFAULT_MQTT_HOST || 'your-broker.example.com'}
              className={`w-full px-3 py-2 rounded-xl border text-sm font-mono outline-none ${hostInvalid ? invalidInputClass : inputClass}`}
            />
            {liveHostErr && (
              <p className="text-[11px] text-rose-500 font-medium mt-1">{liveHostErr}</p>
            )}
            {!liveHostErr && highlightMissing && !host.trim() && (
              <p className="text-[11px] text-rose-500 font-medium mt-1">
                {uk ? 'Не вказано host брокера (потрібно ввести один раз)' : 'Broker host is not specified (needs to be entered once)'}
              </p>
            )}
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
              placeholder={String(fallbackWsPort)}
              className={`w-full px-3 py-2 rounded-xl border text-sm font-mono outline-none ${inputClass}`}
            />
          </div>
        </div>

        {wsPortError && (
          <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 text-amber-300 p-2.5 text-xs flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{wsPortError}</span>
          </div>
        )}
        {!wsPortError && wssPreviewUrl && (
          <p className="text-[11px] font-mono opacity-70">
            {uk ? 'URL підключення: ' : 'Connection URL: '}
            <span className="text-cyan-400">{wssPreviewUrl}</span>
          </p>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold opacity-80 mb-1">
              {uk ? 'Логін додатка (лише читання)' : 'App username (subscribe-only)'}
            </label>
            <input
              type="text"
              value={username}
              aria-invalid={userInvalid || undefined}
              onChange={(e) => {
                setUsername(e.target.value);
                if (formValidationMsg) setFormValidationMsg(null);
              }}
              placeholder={DEFAULT_MQTT_READONLY_USER || 'viewer_user'}
              className={`w-full px-3 py-2 rounded-xl border text-sm font-mono outline-none ${
                userInvalid ? invalidInputClass : `${inputClass} ${!username.trim() ? prefillInputClass : ''}`
              }`}
            />
            {userInvalid && (
              <p className="text-[11px] text-rose-500 font-medium mt-1">
                {uk ? 'Введіть логін додатка' : 'Enter app username'}
              </p>
            )}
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
                className={`w-full px-3 py-2 pr-10 rounded-xl border text-sm font-mono outline-none ${inputClass} ${
                  !password ? prefillInputClass : ''
                }`}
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

        {cloudMode === 'view+control' && (
          <div className={`rounded-xl border p-3.5 space-y-3 ${
            isDark ? 'border-amber-500/35 bg-amber-500/5' : 'border-amber-500/40 bg-amber-50'
          }`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold flex items-center gap-1.5 text-amber-500">
                <Lock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{tMode.viewAndControl}</span>
              </div>
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${ctrlBadgeClass}`}>
                {tMode.controlLabel}: {ctrlBadgeText}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold opacity-80 mb-1">
                  {tMode.ctrlUserLabel}
                </label>
                <input
                  type="text"
                  autoComplete="off"
                  value={ctrlUsername}
                  onChange={(e) => {
                    const val = e.target.value;
                    setCtrlUsername(val);
                    if (ctrlInlineError) setCtrlInlineError(null);
                    mqttCloudService.saveControlUsernameForMode(val);
                  }}
                  placeholder={DEFAULT_MQTT_ADMIN_USER || 'admin_user'}
                  className={`w-full px-3 py-2 rounded-xl border text-sm font-mono outline-none ${inputClass}`}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold opacity-80 mb-1">
                  {tMode.ctrlPassLabel}
                </label>
                <div className="relative">
                  <input
                    type={showCtrlPass ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={ctrlPassword}
                    onChange={(e) => {
                      setCtrlPassword(e.target.value);
                      if (ctrlInlineError) setCtrlInlineError(null);
                    }}
                    placeholder={tMode.ctrlPassPlaceholder}
                    className={`w-full px-3 py-2 pr-10 rounded-xl border text-sm font-mono outline-none ${inputClass}`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowCtrlPass((v) => !v)}
                    className="absolute right-2.5 top-2.5 opacity-60 hover:opacity-100 cursor-pointer"
                    aria-label={uk ? 'Показати пароль керування' : 'Toggle control password'}
                  >
                    {showCtrlPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                {!ctrlPassword && !isCtrlConn && (
                  <p className="text-[11px] text-amber-500 font-medium mt-1">
                    {tMode.ctrlPassHint}
                  </p>
                )}
              </div>
            </div>
            {ctrlInlineError && (
              <div role="alert" className="rounded-lg border border-rose-500/40 bg-rose-500/10 text-rose-400 px-3 py-2 text-xs flex items-start gap-2 font-medium">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>{ctrlInlineError}</span>
              </div>
            )}
            <p className="text-[11px] opacity-70">{tMode.ctrlNotStoredNote}</p>
          </div>
        )}

        <div>
          <label className="block text-xs font-semibold opacity-80 mb-1">
            {uk ? 'Префікс теми' : 'Topic prefix'}
          </label>
          <input
            type="text"
            value={prefix}
            aria-invalid={prefixInvalid || undefined}
            onChange={(e) => {
              setPrefix(e.target.value);
              if (formValidationMsg) setFormValidationMsg(null);
            }}
            placeholder={DEFAULT_MQTT_PREFIX || 'jbd/my-hub'}
            className={`w-full px-3 py-2 rounded-xl border text-sm font-mono outline-none ${prefixInvalid ? invalidInputClass : inputClass}`}
          />
          {livePrefixErr && (
            <p className="text-[11px] text-rose-500 font-medium mt-1">{livePrefixErr}</p>
          )}
          {!livePrefixErr && highlightMissing && !prefix.trim() && (
            <p className="text-[11px] text-rose-500 font-medium mt-1">
              {uk ? 'Не вказано префікс теми' : 'Topic prefix is not specified'}
            </p>
          )}
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1">
          <label className="inline-flex items-center gap-2.5 text-xs font-semibold cursor-pointer select-none">
            <input
              type="checkbox"
              checked={mqttCloudService.autoConnectEnabled}
              onChange={(e) => {
                const checked = e.target.checked;
                if (liveSaveTimerRef.current) clearTimeout(liveSaveTimerRef.current);
                if (checked) {
                  const parsedPort = wsPort.trim() === ''
                    ? fallbackWsPort
                    : (Number.isFinite(Number(wsPort)) ? Math.floor(Number(wsPort)) : 0);
                  mqttCloudService.saveConfig({
                    host,
                    wsPort: parsedPort,
                    username,
                    password,
                    prefix,
                  });
                }
                mqttCloudService.setAutoConnectEnabled(checked);
              }}
              className="w-4 h-4 rounded accent-cyan-600 cursor-pointer"
            />
            <span>{uk ? 'Підключатися до хмари автоматично' : 'Connect to cloud automatically'}</span>
          </label>
          <p className="text-xs opacity-70">
            {uk
              ? 'Пароль зберігається лише в цьому браузері (localStorage).'
              : 'Password is stored only in this browser (localStorage).'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            onClick={() => void handleSaveAndConnect()}
            disabled={ctrlConnecting}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl disabled:opacity-40 text-white text-xs font-bold cursor-pointer ${
              cloudMode === 'view+control'
                ? 'bg-amber-600 hover:bg-amber-500'
                : 'bg-cyan-600 hover:bg-cyan-500'
            }`}
          >
            {ctrlConnecting ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            ) : cloudMode === 'view+control' ? (
              <Lock className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <Cloud className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span>{ctrlConnecting ? tMode.statusConnecting : tMode.connectToCloud}</span>
          </button>

          <button
            type="button"
            onClick={handleTest}
            disabled={testState === 'checking'}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-cyan-500/45 bg-cyan-500/10 hover:bg-cyan-500/20 disabled:opacity-40 text-cyan-500 text-xs font-bold cursor-pointer"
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
              {testDetail && wsPortError && testDetail === wsPortError
                ? testDetail
                : (
                  <>
                    {uk ? 'Помилка перевірки або немає відповіді за 12 с.' : 'Connection failed or timed out after 12s.'}{' '}
                    {testDetail && <code className="opacity-80">({testDetail})</code>}
                  </>
                )}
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
            <div>
              {uk ? 'Стан OTA:' : 'OTA state:'}{' '}
              <b className="font-mono">
                {formatHubOtaStateLabel(mqttCloudService.otaState, langManager.lang)}
                {mqttCloudService.otaState === 'downloading' && mqttCloudService.otaPercent > 0
                  ? ` (${mqttCloudService.otaPercent}%)`
                  : ''}
              </b>{' '}
              {mqttCloudService.otaMessage && `— ${mqttCloudService.otaMessage}`}
            </div>
            <div>{uk ? 'Дозвіл MOSFET:' : 'MOSFET allowed:'} <b>{mqttCloudService.allowMosfet ? (uk ? 'так' : 'yes') : (uk ? 'ні (вимкнено на платі)' : 'no (disabled on board)')}</b></div>
            <div>{uk ? 'Дозвіл OTA:' : 'OTA allowed:'} <b>{mqttCloudService.allowOta ? (uk ? 'так' : 'yes') : (uk ? 'ні (вимкнено на платі)' : 'no (disabled on board)')}</b></div>
            <div className="pt-1.5">
              <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={mqttCloudService.allowNodeDirectOta}
                  disabled={directOtaSaving || mqttCloudService.legacyOnlyDetected || mqttCloudService.isCmdSubBlocked}
                  onChange={(e) => {
                    const nextVal = e.target.checked;
                    setDirectOtaNotice(null);
                    mqttCloudService.runWithControlAuth(async () => {
                      setDirectOtaSaving(true);
                      try {
                        const res = await mqttCloudService.sendSetNodeDirectOtaPolicy(nextVal);
                        if (res.ok) {
                          setDirectOtaNotice({
                            ok: true,
                            text: nextVal
                              ? (uk ? 'Пряме Wi-Fi OTA для вузлів увімкнено' : 'Direct Wi-Fi OTA for Nodes enabled')
                              : (uk ? 'Вимкнено: Хаб завантажуватиме й передаватиме прошивки через ESP-NOW' : 'Disabled: Hub will download and push firmware over ESP-NOW'),
                          });
                        } else {
                          setDirectOtaNotice({
                            ok: false,
                            text: res.error || (uk ? 'Не вдалося змінити налаштування' : 'Failed to update policy'),
                          });
                        }
                      } finally {
                        setDirectOtaSaving(false);
                      }
                    }, uk ? 'Політика прямого OTA вузлів' : 'Node direct OTA policy');
                  }}
                  className="w-4 h-4 rounded accent-cyan-600 cursor-pointer disabled:opacity-50"
                />
                <span className="font-semibold">
                  {uk ? 'Дозволити вузлам пряме OTA через Wi-Fi' : 'Allow direct Wi-Fi OTA for Nodes'}
                </span>
              </label>
              <p className="text-[11px] opacity-70 pl-6 mt-0.5">
                {uk
                  ? 'За замовчуванням увімкнено: вузли з Wi-Fi самі завантажують app.bin з GitHub. Коли вимкнено — Хаб працює по-старому через ESP-NOW.'
                  : 'Enabled by default: Nodes on Wi-Fi download app.bin directly from GitHub. When disabled, the Hub uses legacy ESP-NOW push.'}
              </p>
              {directOtaNotice && (
                <p className={`text-[11px] pl-6 mt-0.5 font-medium ${directOtaNotice.ok ? 'text-emerald-400' : 'text-rose-400'}`}>
                  {directOtaNotice.text}
                </p>
              )}
            </div>
          </div>
          <HubOtaStatusBanner />
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span
              className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                mqttCloudService.ctrlState === 'connected'
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400'
                  : 'border-slate-500/30 bg-slate-500/10 opacity-80'
              }`}
            >
              {mqttCloudService.getControlStatusLabel(uk)}
            </span>
            {mqttCloudService.ctrlState !== 'connected' && (
              <button
                type="button"
                onClick={() => mqttCloudService.openControlAuthModal()}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-[11px] font-bold cursor-pointer"
              >
                <Lock className="w-3 h-3" aria-hidden="true" />
                <span>{uk ? 'Вхід керування' : 'Control sign-in'}</span>
              </button>
            )}
          </div>
          {confirmHubOta ? (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <span className="text-xs font-semibold text-amber-300">
                {uk
                  ? 'Оновити прошивку хаба? Хаб перезавантажиться.'
                  : 'Update hub firmware? The hub will reboot.'}
              </span>
              <button
                type="button"
                onClick={() => {
                  setConfirmHubOta(false);
                  const targetBlock = mqttCloudService.getCommandTargetBlockError(uk);
                  if (targetBlock) {
                    mqttCloudService.setUnifiedOtaError('hub', 1, targetBlock.code);
                    return;
                  }
                  mqttCloudService.runWithControlAuth(() => {
                    mqttCloudService.startOptimisticOta('hub', 1);
                    const sent = mqttCloudService.publishOtaUpdate();
                    if (!sent) {
                      const block = mqttCloudService.getCommandTargetBlockError(uk);
                      mqttCloudService.setUnifiedOtaError(
                        'hub',
                        1,
                        block?.code || (mqttCloudService.allowOta ? 'control_not_connected' : 'disabled')
                      );
                    }
                  }, uk ? 'Оновлення прошивки хаба' : 'Hub firmware update');
                }}
                className="px-3.5 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold cursor-pointer"
              >
                {uk ? 'Підтвердити' : 'Confirm'}
              </button>
              <button
                type="button"
                onClick={() => setConfirmHubOta(false)}
                className="px-3 py-1.5 rounded-xl border border-slate-600 text-xs font-semibold cursor-pointer hover:bg-white/5"
              >
                {uk ? 'Скасувати' : 'Cancel'}
              </button>
            </div>
          ) : (
            <div className="space-y-1.5">
              <button
                type="button"
                disabled={mqttCloudService.legacyOnlyDetected || mqttCloudService.isCmdSubBlocked || !mqttCloudService.allowOta}
                onClick={() => {
                  if (mqttCloudService.legacyOnlyDetected || mqttCloudService.isCmdSubBlocked || !mqttCloudService.allowOta) return;
                  const targetBlock = mqttCloudService.getCommandTargetBlockError(uk);
                  if (targetBlock) {
                    mqttCloudService.setUnifiedOtaError('hub', 1, targetBlock.code);
                    return;
                  }
                  mqttCloudService.runWithControlAuth(
                    () => setConfirmHubOta(true),
                    uk ? 'Оновлення прошивки хаба' : 'Hub firmware update'
                  );
                }}
                className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-bold cursor-pointer"
              >
                {uk ? 'Оновити прошивку хаба' : 'Update hub firmware'}
              </button>
              {mqttCloudService.legacyOnlyDetected ? (
                <p className="text-[11px] text-amber-400">
                  {mqttCloudService.getLegacyMqttMessage(uk)}
                </p>
              ) : mqttCloudService.isCmdSubBlocked ? (
                <p className="text-[11px] text-rose-400">
                  {mqttCloudService.getCmdSubFailedMessage(uk)}
                </p>
              ) : !mqttCloudService.allowOta ? (
                <p className="text-[11px] text-amber-400">
                  {uk
                    ? 'Причина: вимкнено на платі. Увімкніть на веб-сторінці хаба: «Мережа та Хмара» → «Дозволити віддалене оновлення хаба».'
                    : 'Reason: disabled on board. Enable on the Hub web page: "Network & Cloud" → "Allow remote Hub OTA".'}
                </p>
              ) : mqttCloudService.ctrlState !== 'connected' ? (
                <p className="text-[11px] opacity-75">
                  {uk
                    ? 'Керування не підключено — натискання відкриє вікно входу.'
                    : 'Control disconnected — clicking opens the sign-in dialog.'}
                </p>
              ) : null}
            </div>
          )}
        </div>
      )}

      {/* Remote Control Panel (separate in-memory credentials, MOSFET & EEPROM) */}
      <MqttCloudControlPanel isDark={isDark} />

      {/* Setup Guide (shared component with Onboarding Wizard) */}
      <div className="space-y-3">
        <div className={`rounded-2xl border p-4 space-y-2 text-xs leading-relaxed ${subtleCardClass}`}>
          <h3 className="text-sm font-bold">
            {uk ? 'Правила доступу MQTT (Authorization / ACL)' : 'MQTT Access Rules (Authorization / ACL)'}
          </h3>
          <ul className="list-disc pl-5 space-y-1 opacity-90">
            <li><b>{uk ? 'Хаб' : 'Hub'}</b> (<code className="font-mono">hub_user</code>): Publish <code className="font-mono">jbd/#</code>, Subscribe <code className="font-mono">jbd/+/hubs/+/cmd</code></li>
            <li><b>{uk ? 'Читання' : 'Viewer'}</b> (<code className="font-mono">viewer_user</code>): Subscribe <code className="font-mono">jbd/#</code></li>
            <li><b>{uk ? 'Керування' : 'Control'}</b> (<code className="font-mono">admin_user</code>): Publish <code className="font-mono">jbd/+/hubs/+/cmd</code></li>
            <li><b>{uk ? 'Для всіх (нижче дозволів)' : 'All Users (below allow rules)'}</b>: All <code className="font-mono">#</code> → <span className="text-rose-400 font-semibold">Deny</span></li>
          </ul>
          <p className="opacity-75">
            {uk
              ? 'Якщо ви змінили префікс теми (перший сегмент перед «/»), замініть jbd у всіх правилах на свій префікс.'
              : 'If you changed the topic prefix (the first segment before "/"), replace jbd in all rules with your prefix.'}
          </p>
        </div>
        <EmqxSetupGuide isDark={isDark} />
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
          <li><b>{uk ? 'Не підключається до брокера:' : 'Cannot connect to broker:'}</b> {uk ? 'перевірте host без https://, логін/пароль і права (ACL) для плати (publish jbd/#, subscribe jbd/+/hubs/+/cmd).' : 'verify host without https://, credentials, and ACL permissions for the board (publish jbd/#, subscribe jbd/+/hubs/+/cmd).'}</li>
          <li><b>{uk ? 'Годинник / сертифікат TLS:' : 'Clock / TLS certificate:'}</b> {uk ? 'ESP32 перевіряє дійсність сертифіката по NTP — потрібен доступ Wi-Fi роутера в інтернет (UDP 123).' : 'ESP32 validates TLS certs via NTP — router must allow internet time sync (UDP 123).'}</li>
          <li><b>{uk ? 'Помилка порту WebSocket:' : 'WebSocket port error:'}</b> {uk ? 'додаток працює в браузері по wss://<host>:<port>/mqtt (типово 8084, 8884 або 9001, а не TCP 1883 / 8883).' : 'the browser app uses wss://<host>:<port>/mqtt (typically 8084, 8884, or 9001, not TCP 1883 / 8883).'}</li>
          <li><b>{uk ? 'Плата офлайн:' : 'Board offline:'}</b> {uk ? 'якщо Last Will = offline або дані старші 30 с — перевірте живлення хаба, домашній Wi-Fi та статус на екрані ST7789.' : 'if Last Will is offline or data is older than 30s, check hub power, home Wi-Fi, and ST7789 status.'}</li>
        </ul>
      </div>
    </div>
  );
};
