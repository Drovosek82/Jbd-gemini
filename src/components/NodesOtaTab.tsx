import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Cpu,
  RefreshCw,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  XCircle,
  ArrowUpCircle,
  Radio,
  Clock,
  Loader2,
  ShieldAlert,
  X,
} from 'lucide-react';
import { mqttCloudService, MqttNodeOtaStatus } from '../lib/mqttCloudService';
import {
  esp32WifiService,
  getBatteryDisplayName,
  getBatterySubtitle,
} from '../lib/esp32WifiService';
import { bleManager } from '../lib/bleManager';
import { firmwareUpdates, resolveLocalizedNotes } from '../lib/firmwareUpdates';
import { langManager, translations } from '../lib/i18n';
import { FirmwareManifest } from '../lib/espWebFlasher';
import { formatNodeOtaStage, getNodeOtaStepIndex } from './HubOtaStatusBanner';

interface NodesOtaTabProps {
  isDark: boolean;
  manifest: FirmwareManifest | null;
  onNavigateToMqtt?: () => void;
  onTriggerHubOta?: () => void;
}

interface NodeDisplayItem {
  id: number;
  name: string;
  bmsSub?: string | null;
  online: boolean;
  bmsConnected: boolean;
  imageKey: string;
  version: string;
  chip: string;
  latestVer: string;
  buildDate: string;
  notes: string;
  notesUk?: string;
  notesEn?: string;
  notesLang?: 'uk' | 'en';
  hasUpdate: boolean;
  isUpToDate: boolean;
  isUnknownVersion: boolean;
}

export const NodesOtaTab: React.FC<NodesOtaTabProps> = ({
  isDark,
  manifest,
  onNavigateToMqtt,
  onTriggerHubOta,
}) => {
  const [tick, setTick] = useState(0);
  const [selectedNodeForOta, setSelectedNodeForOta] = useState<NodeDisplayItem | null>(null);
  const [confirmHubOtaOpen, setConfirmHubOtaOpen] = useState(false);
  const [hubOtaNotice, setHubOtaNotice] = useState<string | null>(null);
  const [isUpdatingAll, setIsUpdatingAll] = useState(false);
  const [queueNodeIds, setQueueNodeIds] = useState<number[]>([]);
  const [confirmUpdateAllOpen, setConfirmUpdateAllOpen] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [expandedNotesIds, setExpandedNotesIds] = useState<Record<string, boolean>>({});

  const updatingAllRef = useRef(isUpdatingAll);
  updatingAllRef.current = isUpdatingAll;

  useEffect(() => {
    const unsubMqtt = mqttCloudService.subscribe(() => setTick((t) => t + 1));
    const unsubWifi = esp32WifiService.subscribe(() => setTick((t) => t + 1));
    const unsubLang = langManager.subscribe(() => setTick((t) => t + 1));
    const unsubUpdates = firmwareUpdates.subscribe(() => setTick((t) => t + 1));
    const freshTimer = window.setInterval(() => setTick((t) => t + 1), 5000);
    return () => {
      unsubMqtt();
      unsubWifi();
      unsubLang();
      unsubUpdates();
      window.clearInterval(freshTimer);
    };
  }, []);

  const lang = langManager.lang;
  const t = translations[lang].flasherPage;

  // Hub (battery #1) row — strictly live online only
  const hubRow = useMemo(() => {
    const isDemo = esp32WifiService.isDemoMode || bleManager.isSimulationMode;
    if (isDemo) return null;
    const wifiLive =
      esp32WifiService.isConnected() &&
      (esp32WifiService.lastNodesFetchMs === 0 ||
        Date.now() - esp32WifiService.lastNodesFetchMs <= 30000);
    const mqttLive = mqttCloudService.isHubOnline;
    const online = wifiLive || mqttLive;
    if (!online) return null;

    const mqttNodes = mqttCloudService.lastState?.nodes || [];
    const wifiNodes = esp32WifiService.nodesList || [];
    const localSlot =
      mqttNodes.find((n: any) => n.id === 1 || n.local) ||
      wifiNodes.find((n) => n.id === 1 || n.local);

    const imageKey =
      (wifiLive ? esp32WifiService.hubImageKey : '') ||
      (mqttLive ? mqttCloudService.hubImageKey : '') ||
      localSlot?.imageKey ||
      '';
    const version =
      (wifiLive ? esp32WifiService.hubVersion : '') ||
      (mqttLive ? mqttCloudService.fwVersion : '') ||
      localSlot?.version ||
      'unknown';
    const chip =
      localSlot?.chip ||
      (imageKey.includes('c3') ? 'ESP32-C3' : imageKey.includes('s3') ? 'ESP32-S3' : 'ESP32-S3');
    const bmsConnected = Boolean(localSlot?.bmsConnected);

    const ev = firmwareUpdates.evaluateVersion(imageKey, version);
    return {
      name: lang === 'uk' ? 'Хаб (батарея №1)' : 'Hub (Battery #1)',
      online: true,
      bmsConnected,
      imageKey,
      version,
      chip,
      latestVer: ev.latestVersion,
      buildDate: ev.buildDate,
      notes: ev.notes,
      notesUk: ev.notesUk,
      notesEn: ev.notesEn,
      notesLang: ev.notesLang,
      hasUpdate: ev.status === 'update',
      isUpToDate: ev.status === 'uptodate',
      isUnknownVersion: ev.status === 'unknown',
    };
  }, [manifest, mqttCloudService.lastState, mqttCloudService.fwVersion, mqttCloudService.hubImageKey, mqttCloudService.hubStatus, mqttCloudService.lastUpdateMs, esp32WifiService.nodesList, esp32WifiService.hubVersion, esp32WifiService.hubImageKey, esp32WifiService.isDemoMode, esp32WifiService.status.state, esp32WifiService.lastNodesFetchMs, bleManager.isSimulationMode, lang, tick]);

  // Aggregate mesh nodes (#2..#10 only; #1 / local is Hub's own battery) — strictly live online only
  const nodes: NodeDisplayItem[] = useMemo(() => {
    const result: NodeDisplayItem[] = [];
    const isDemo = esp32WifiService.isDemoMode || bleManager.isSimulationMode;
    if (isDemo) return result;
    const wifiLive =
      esp32WifiService.isConnected() &&
      (esp32WifiService.lastNodesFetchMs === 0 ||
        Date.now() - esp32WifiService.lastNodesFetchMs <= 30000);
    const mqttLive = mqttCloudService.isHubOnline;
    const sourceLive = wifiLive || mqttLive;
    if (!sourceLive) return result;

    const mqttNodes = mqttCloudService.lastState?.nodes || [];
    const wifiNodes = esp32WifiService.nodesList || [];

    for (let id = 2; id <= 10; id++) {
      const mn = mqttLive ? mqttNodes.find((n: any) => n.id === id) : undefined;
      const wn = wifiLive ? wifiNodes.find((n) => n.id === id) : undefined;
      if (mn?.local || wn?.local) continue;

      const rawOnline = mn ? Boolean(mn.online) : wn ? Boolean(wn.online) : false;
      if (!rawOnline) continue;

      const activeNode = mn || wn;
      const bmsConnected = Boolean(activeNode?.bmsConnected);
      const rawName = activeNode?.name || '';
      const rawBmsName = (activeNode?.bmsName || '').trim();
      const name = getBatteryDisplayName(id, rawName, rawBmsName, lang === 'uk');
      const bmsSub = getBatterySubtitle(id, rawName, rawBmsName, lang === 'uk');
      const imageKey = activeNode?.imageKey || '';
      const version = activeNode?.version || 'unknown';
      const chip = activeNode?.chip || (imageKey.includes('c3') ? 'ESP32-C3' : imageKey.includes('s3') ? 'ESP32-S3' : '');

      const ev = firmwareUpdates.evaluateVersion(imageKey, version);
      const latestVer = ev.latestVersion;
      const hasUpdate = ev.status === 'update';
      const isUpToDate = ev.status === 'uptodate';
      const isUnknownVersion = ev.status === 'unknown';

      result.push({
        id,
        name,
        bmsSub,
        online: true,
        bmsConnected,
        imageKey,
        version,
        chip,
        latestVer,
        buildDate: ev.buildDate,
        notes: ev.notes,
        notesUk: ev.notesUk,
        notesEn: ev.notesEn,
        notesLang: ev.notesLang,
        hasUpdate,
        isUpToDate,
        isUnknownVersion,
      });
    }

    return result;
  }, [manifest, mqttCloudService.lastState, mqttCloudService.hubStatus, mqttCloudService.lastUpdateMs, esp32WifiService.nodesList, esp32WifiService.isDemoMode, esp32WifiService.status.state, esp32WifiService.lastNodesFetchMs, bleManager.isSimulationMode, lang, tick]);

  const mqttNodeOta = mqttCloudService.nodeOtaStatus;
  const wifiNodeOta = esp32WifiService.nodeOtaStatus;
  const rawOtaStatus: MqttNodeOtaStatus | null =
    mqttNodeOta && (!wifiNodeOta || mqttNodeOta.updatedAt >= wifiNodeOta.updatedAt)
      ? mqttNodeOta
      : wifiNodeOta;
  const otaSig = rawOtaStatus
    ? `node:${rawOtaStatus.node}:${rawOtaStatus.state}:${rawOtaStatus.error || ''}:${rawOtaStatus.version || ''}`
    : '';
  const otaFinished =
    rawOtaStatus !== null && (rawOtaStatus.state === 'ok' || rawOtaStatus.state === 'error');
  const otaStatus: MqttNodeOtaStatus | null =
    rawOtaStatus &&
    rawOtaStatus.state !== 'idle' &&
    !(otaFinished && otaSig === mqttCloudService.dismissedNodeOtaSig) &&
    Date.now() - rawOtaStatus.updatedAt < 660000
      ? rawOtaStatus
      : null;

  const isOtaInProgress =
    otaStatus !== null &&
    otaStatus.state !== 'idle' &&
    otaStatus.state !== 'ok' &&
    otaStatus.state !== 'error';

  // Single node update execution
  const executeSingleNodeUpdate = async (nodeItem: NodeDisplayItem) => {
    setSelectedNodeForOta(null);
    setLocalError(null);
    setIsSubmitting(true);
    try {
      const res = await mqttCloudService.sendNodeOtaCommand(nodeItem.id);
      if (!res.ok) {
        setLocalError(res.error || 'Failed to start node update');
      }
    } catch (err: any) {
      setLocalError(err?.message || String(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  // Queue runner for "Update All"
  useEffect(() => {
    if (!isUpdatingAll || queueNodeIds.length === 0) return;

    // If an OTA is currently running on the Hub, wait for it
    if (isOtaInProgress) return;

    // Check last finished status
    if (otaStatus && otaStatus.state === 'ok') {
      // Completed current node, dequeue it
      setQueueNodeIds((prev) => prev.slice(1));
      return;
    }

    if (otaStatus && otaStatus.state === 'error') {
      // Failed on current node, stop update all queue
      setIsUpdatingAll(false);
      setLocalError(`Update All halted: Node ${otaStatus.node} failed with ${otaStatus.error || 'error'}`);
      return;
    }

    // Start next node in queue
    const nextNodeId = queueNodeIds[0];
    if (nextNodeId) {
      mqttCloudService.sendNodeOtaCommand(nextNodeId).catch((err) => {
        setLocalError(`Node ${nextNodeId} start error: ${err?.message || String(err)}`);
        setIsUpdatingAll(false);
      });
    }
  }, [isUpdatingAll, queueNodeIds, isOtaInProgress, otaStatus]);

  const handleStartUpdateAll = () => {
    const updatable = nodes.filter((n) => n.hasUpdate).map((n) => n.id);
    if (updatable.length === 0) return;
    setConfirmUpdateAllOpen(false);
    setLocalError(null);
    setQueueNodeIds(updatable);
    setIsUpdatingAll(true);
  };

  const cancelUpdateAll = () => {
    setIsUpdatingAll(false);
    setQueueNodeIds([]);
  };

  const cardClass = isDark
    ? 'bg-slate-900/80 border-slate-800 text-slate-100'
    : 'bg-white border-slate-200 text-slate-900 shadow-sm';
  const subtleCardClass = isDark
    ? 'bg-slate-950/60 border-slate-800 text-slate-200'
    : 'bg-slate-50 border-slate-200 text-slate-800';

  const formatStage = (status: MqttNodeOtaStatus) => formatNodeOtaStage(status, lang);

  const updatableCount = nodes.filter((n) => n.hasUpdate).length;
  const lastCheckText = firmwareUpdates.lastCheckedAt
    ? new Date(firmwareUpdates.lastCheckedAt).toLocaleString(
        lang === 'uk' ? 'uk-UA' : 'en-GB',
        { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }
      )
    : t.neverChecked;

  return (
    <div className="space-y-5">
      {/* Header Info */}
      <div className={`rounded-2xl border p-5 space-y-2 ${cardClass}`}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base sm:text-lg font-bold flex items-center gap-2">
              <Cpu className="w-5 h-5 text-cyan-400 shrink-0" />
              <span>{t.nodesOtaTitle}</span>
            </h2>
            <p className="text-xs sm:text-sm opacity-75 mt-0.5">{t.nodesOtaSubtitle}</p>
            <div className="flex flex-wrap items-center gap-2 text-xs opacity-75 mt-1.5">
              <Clock className="w-3.5 h-3.5 shrink-0" />
              <span>
                {t.lastCheckLabel} {lastCheckText}
              </span>
              {firmwareUpdates.lastCheckFailed && (
                <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-400 border border-amber-500/30 text-[11px] font-semibold">
                  {t.checkFailedBadge}
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={firmwareUpdates.isChecking}
              onClick={() => firmwareUpdates.checkForUpdates()}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold transition-colors cursor-pointer ${
                firmwareUpdates.isChecking
                  ? 'opacity-60 cursor-not-allowed'
                  : isDark
                  ? 'border-slate-700 hover:bg-slate-800 text-slate-200'
                  : 'border-slate-300 hover:bg-slate-50 text-slate-700'
              }`}
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${firmwareUpdates.isChecking ? 'animate-spin' : ''}`}
              />
              <span>{firmwareUpdates.isChecking ? t.checkingNowBtn : t.checkNowBtn}</span>
            </button>

            <button
              type="button"
              disabled={updatableCount === 0 || isOtaInProgress || isUpdatingAll}
              onClick={() => setConfirmUpdateAllOpen(true)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all cursor-pointer ${
                updatableCount > 0 && !isOtaInProgress && !isUpdatingAll
                  ? 'bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-500 hover:to-blue-500 text-white shadow-md shadow-cyan-500/20'
                  : 'bg-slate-700/40 text-slate-400 opacity-60 cursor-not-allowed'
              }`}
            >
              <ArrowUpCircle className="w-4 h-4 shrink-0" />
              <span>
                {t.nodeUpdateAllBtn} {updatableCount > 0 ? `(${updatableCount})` : ''}
              </span>
            </button>
          </div>
        </div>

        {/* MQTT / Hub Status Banner */}
        {mqttCloudService.connectionState !== 'connected' && (
          <div
            className={`mt-3 rounded-xl border p-3 flex items-start sm:items-center justify-between gap-3 text-xs sm:text-sm ${
              isDark
                ? 'bg-amber-950/30 border-amber-800/50 text-amber-200'
                : 'bg-amber-50 border-amber-200 text-amber-900'
            }`}
          >
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
              <span>
                {lang === 'uk'
                  ? 'Для оновлення вузлів через Хаб підключіться до хмари MQTT.'
                  : 'Connect to MQTT Cloud to trigger OTA updates via the Hub.'}
              </span>
            </div>
            {onNavigateToMqtt && (
              <button
                type="button"
                onClick={onNavigateToMqtt}
                className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-semibold text-xs whitespace-nowrap cursor-pointer"
              >
                {lang === 'uk' ? 'Налаштувати MQTT' : 'Setup MQTT'}
              </button>
            )}
          </div>
        )}

        {mqttCloudService.connectionState === 'connected' && !mqttCloudService.allowOta && (
          <div
            className={`mt-3 rounded-xl border p-3 flex items-center gap-2.5 text-xs sm:text-sm ${
              isDark
                ? 'bg-rose-950/30 border-rose-800/50 text-rose-200'
                : 'bg-rose-50 border-rose-200 text-rose-900'
            }`}
          >
            <ShieldAlert className="w-4 h-4 text-rose-500 shrink-0" />
            <span>
              {lang === 'uk'
                ? 'Віддалене OTA вимкнено в налаштуваннях безпеки Хаба (allowOta=false). Увімкніть дозвіл у веб-інтерфейсі Хаба.'
                : 'Remote OTA is disabled in Hub security settings (allowOta=false). Enable it in Hub web interface.'}
            </span>
          </div>
        )}
      </div>

      {/* Active OTA Progress Card */}
      {otaStatus && otaStatus.state !== 'idle' && (
        <div
          className={`rounded-2xl border p-5 space-y-3 transition-all ${
            otaStatus.state === 'error'
              ? isDark
                ? 'bg-rose-950/20 border-rose-800/60 text-rose-200'
                : 'bg-rose-50 border-rose-200 text-rose-900'
              : otaStatus.state === 'ok'
              ? isDark
                ? 'bg-emerald-950/20 border-emerald-800/60 text-emerald-200'
                : 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : isDark
              ? 'bg-cyan-950/25 border-cyan-800/60 text-cyan-200'
              : 'bg-cyan-50 border-cyan-200 text-cyan-950'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {otaStatus.state === 'error' ? (
                <XCircle className="w-5 h-5 text-rose-500 shrink-0" />
              ) : otaStatus.state === 'ok' ? (
                <CheckCircle2 className="w-5 h-5 text-emerald-500 shrink-0" />
              ) : (
                <Loader2 className="w-5 h-5 text-cyan-500 animate-spin shrink-0" />
              )}
              <span className="font-bold text-sm sm:text-base">
                {t.nodeOtaProgressTitle} #{otaStatus.node}
              </span>
              {otaStatus.version && (
                <span className="text-xs px-2 py-0.5 rounded-full bg-cyan-600/20 border border-cyan-500/30 font-mono">
                  v{otaStatus.version}
                </span>
              )}
              {typeof otaStatus.elapsedSec === 'number' && otaStatus.elapsedSec > 0 && (
                <span className="inline-flex items-center gap-1 text-xs font-mono opacity-75">
                  <Clock className="w-3.5 h-3.5" />
                  {otaStatus.elapsedSec}{lang === 'uk' ? ' с' : 's'}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              {otaStatus.state !== 'error' && otaStatus.state !== 'ok' && (
                <span className="text-xs font-mono font-bold text-cyan-400">
                  {otaStatus.state === 'verifying' || otaStatus.state === 'rebooting'
                    ? '100%'
                    : `${Math.max(0, Math.min(100, otaStatus.percent || 0))}%`}
                </span>
              )}
              {isUpdatingAll && (
                <>
                  <span className="text-xs opacity-75">
                    {lang === 'uk' ? 'Черга "Оновити всі":' : 'Queue "Update All":'}{' '}
                    {queueNodeIds.length} {lang === 'uk' ? 'вузлів залишилось' : 'nodes left'}
                  </span>
                  <button
                    type="button"
                    onClick={cancelUpdateAll}
                    className="px-2 py-0.5 rounded text-xs bg-rose-600/30 hover:bg-rose-600/50 text-rose-300 font-semibold cursor-pointer"
                  >
                    {lang === 'uk' ? 'Зупинити' : 'Stop'}
                  </button>
                </>
              )}
              {(otaStatus.state === 'ok' || otaStatus.state === 'error') && !isUpdatingAll && (
                <button
                  type="button"
                  aria-label={lang === 'uk' ? 'Закрити' : 'Dismiss'}
                  onClick={() => {
                    mqttCloudService.dismissedNodeOtaSig = `node:${otaStatus.node}:${otaStatus.state}:${otaStatus.error || ''}:${otaStatus.version || ''}`;
                    mqttCloudService.nodeOtaStatus = null;
                    esp32WifiService.nodeOtaStatus = null;
                    setTick((v) => v + 1);
                  }}
                  className="p-1 rounded-lg hover:bg-white/10 opacity-75 hover:opacity-100 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          <p className="text-xs sm:text-sm font-medium">{formatStage(otaStatus)}</p>

          {/* 4-Step Pipeline Indicator */}
          {otaStatus.state !== 'error' && (
            <div className="grid grid-cols-4 gap-2 pt-0.5">
              {(lang === 'uk'
                ? ['1. Хаб (GitHub)', '2. Wi-Fi з’єднання', '3. Запис у вузол', '4. Перезапуск']
                : ['1. Hub (GitHub)', '2. Wi-Fi link', '3. Node flash', '4. Reboot']
              ).map((label, i) => {
                const stepIdx = getNodeOtaStepIndex(otaStatus.state);
                const done = otaStatus.state === 'ok' || i < stepIdx;
                const current = otaStatus.state !== 'ok' && i === stepIdx;
                return (
                  <div key={label} className="space-y-1">
                    <div
                      className={`h-1.5 rounded-full transition-all ${
                        done ? 'bg-emerald-400' : current ? 'bg-cyan-400' : 'bg-slate-600/30'
                      }`}
                    />
                    <div
                      className={`text-[10px] truncate ${
                        done
                          ? 'text-emerald-400'
                          : current
                          ? 'text-cyan-400 font-bold'
                          : 'opacity-60'
                      }`}
                    >
                      {label}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Progress Bar */}
          {otaStatus.state !== 'error' && otaStatus.state !== 'ok' && (
            <div className="w-full bg-slate-700/30 rounded-full h-2.5 overflow-hidden">
              <div
                className="bg-cyan-500 h-2.5 rounded-full transition-all duration-300 ease-out"
                style={{
                  width: `${Math.max(
                    5,
                    otaStatus.state === 'verifying' || otaStatus.state === 'rebooting'
                      ? 100
                      : otaStatus.percent || 5
                  )}%`,
                }}
              />
            </div>
          )}
        </div>
      )}

      {/* Local Error Banner */}
      {localError && (
        <div
          className={`rounded-xl border p-3 flex items-start gap-2 text-xs sm:text-sm ${
            isDark ? 'bg-rose-950/40 border-rose-800 text-rose-200' : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
          <span>{localError}</span>
        </div>
      )}

      {/* Hub OTA Notice */}
      {hubOtaNotice && (
        <div
          className={`rounded-xl border p-3 flex items-center justify-between gap-2 text-xs sm:text-sm ${
            isDark ? 'bg-cyan-950/35 border-cyan-800/60 text-cyan-200' : 'bg-cyan-50 border-cyan-200 text-cyan-900'
          }`}
        >
          <span>{hubOtaNotice}</span>
          <button
            type="button"
            onClick={() => setHubOtaNotice(null)}
            className="p-1 rounded hover:bg-white/10 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Nodes Table / Cards */}
      <div className={`rounded-2xl border overflow-hidden ${cardClass}`}>
        {!hubRow && nodes.length === 0 ? (
          <div className="p-8 text-center space-y-3">
            <Radio className="w-8 h-8 mx-auto text-slate-500 opacity-75" />
            <p className="text-sm font-semibold opacity-80">
              {t.updatesEmpty}
            </p>
            <div>
              <button
                type="button"
                disabled={firmwareUpdates.isChecking}
                onClick={() => {
                  firmwareUpdates.checkForUpdates();
                  if (esp32WifiService.isConnected()) {
                    esp32WifiService.fetchNodes();
                  }
                }}
                className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border text-xs font-bold transition-colors cursor-pointer ${
                  firmwareUpdates.isChecking
                    ? 'opacity-60 cursor-not-allowed'
                    : isDark
                    ? 'border-slate-700 hover:bg-slate-800 text-slate-200'
                    : 'border-slate-300 hover:bg-slate-50 text-slate-700'
                }`}
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${firmwareUpdates.isChecking ? 'animate-spin' : ''}`}
                />
                <span>{firmwareUpdates.isChecking ? t.checkingNowBtn : t.checkNowBtn}</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs sm:text-sm">
              <thead
                className={`border-b text-[11px] font-bold uppercase tracking-wider opacity-70 ${
                  isDark ? 'bg-slate-950/50 border-slate-800' : 'bg-slate-50 border-slate-200'
                }`}
              >
                <tr>
                  <th className="px-4 py-3">{t.nodeColName}</th>
                  <th className="px-4 py-3">{t.nodeColRole}</th>
                  <th className="px-4 py-3">{t.nodeColImageKey}</th>
                  <th className="px-4 py-3">{t.nodeColCurrentVer}</th>
                  <th className="px-4 py-3">{t.nodeColLatestVer}</th>
                  <th className="px-4 py-3 text-right">{lang === 'uk' ? 'Дія' : 'Action'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/40">
                {hubRow && (
                  <tr
                    key="hub-row"
                    className={`transition-colors ${
                      isDark ? 'bg-cyan-950/15 hover:bg-slate-800/40' : 'bg-cyan-50/40 hover:bg-slate-50'
                    }`}
                  >
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <span
                          className={`w-2 h-2 rounded-full shrink-0 ${
                            hubRow.online ? 'bg-emerald-400' : 'bg-slate-500'
                          }`}
                        />
                        <span className="font-bold">{hubRow.name}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1.5 font-medium">
                        <span>{hubRow.chip}</span>
                        {hubRow.bmsConnected && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                            BMS
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] opacity-80">
                      {hubRow.imageKey || '—'}
                    </td>
                    <td className="px-4 py-3">
                      <span className="font-mono text-xs">
                        {hubRow.version !== 'unknown' ? `v${hubRow.version}` : 'unknown'}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono text-xs">
                            {hubRow.latestVer !== '—' ? `v${hubRow.latestVer}` : '—'}
                          </span>
                          {!hubRow.online ? (
                            <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-700/50 text-slate-300">
                              {hubRow.version !== 'unknown'
                                ? lang === 'uk'
                                  ? `Офлайн, остання відома версія v${hubRow.version}`
                                  : `Offline, last known version v${hubRow.version}`
                                : t.nodeOffline}
                            </span>
                          ) : hubRow.isUpToDate ? (
                            <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 flex items-center gap-1 font-semibold">
                              <CheckCircle2 className="w-3 h-3" />
                              <span>{t.nodeUpToDate}</span>
                            </span>
                          ) : hubRow.hasUpdate ? (
                            <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/40 flex items-center gap-1 font-bold animate-pulse">
                              <ArrowUpCircle className="w-3 h-3 text-amber-400" />
                              <span>{t.nodeUpdateAvailable}</span>
                            </span>
                          ) : hubRow.isUnknownVersion ? (
                            <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-500/20 text-slate-300 border border-slate-500/30 font-semibold">
                              {t.statusUnknown}
                            </span>
                          ) : null}
                        </div>
                        {hubRow.buildDate && (
                          <div className="text-[10px] opacity-65 font-mono">
                            {t.buildDateLabel} {hubRow.buildDate}
                          </div>
                        )}
                        {(() => {
                          const localized = resolveLocalizedNotes(hubRow, lang);
                          if (!localized.text) return null;
                          const expKey = 'hub';
                          return (
                            <div>
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedNotesIds((prev) => ({
                                    ...prev,
                                    [expKey]: !prev[expKey],
                                  }))
                                }
                                className="inline-flex items-center gap-1 text-[11px] font-semibold text-cyan-500 hover:text-cyan-400 cursor-pointer"
                              >
                                {expandedNotesIds[expKey] ? (
                                  <ChevronDown className="w-3 h-3" />
                                ) : (
                                  <ChevronRight className="w-3 h-3" />
                                )}
                                <span>{t.whatsNewToggle}</span>
                              </button>
                              {expandedNotesIds[expKey] && (
                                <p className="mt-1 text-[11px] opacity-85 max-w-xs leading-snug">
                                  {localized.isFallbackLang && localized.originalLang && (
                                    <span className="mr-1 px-1 py-0.5 rounded bg-slate-500/20 text-[9px] font-mono uppercase opacity-80">
                                      {localized.originalLang}
                                    </span>
                                  )}
                                  {localized.text}
                                </p>
                              )}
                            </div>
                          );
                        })()}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        disabled={!hubRow.online || hubRow.isUpToDate || isOtaInProgress}
                        onClick={() => {
                          if (
                            mqttCloudService.connectionState === 'connected' &&
                            mqttCloudService.allowOta
                          ) {
                            setConfirmHubOtaOpen(true);
                          } else if (onTriggerHubOta) {
                            onTriggerHubOta();
                          }
                        }}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                          hubRow.hasUpdate
                            ? 'bg-cyan-600 hover:bg-cyan-500 text-white shadow-sm'
                            : 'bg-slate-800 text-slate-400 opacity-50 cursor-not-allowed'
                        }`}
                      >
                        <ArrowUpCircle className="w-3.5 h-3.5" />
                        <span>{t.nodeUpdateBtn}</span>
                      </button>
                    </td>
                  </tr>
                )}
                {nodes.map((node) => {
                  const isNodeUpdating =
                    isOtaInProgress && otaStatus?.node === node.id;
                  const isQueued = queueNodeIds.includes(node.id);

                  return (
                    <tr
                      key={node.id}
                      className={`transition-colors ${
                        isNodeUpdating
                          ? isDark
                            ? 'bg-cyan-950/20'
                            : 'bg-cyan-50/50'
                          : isDark
                          ? 'hover:bg-slate-800/40'
                          : 'hover:bg-slate-50'
                      }`}
                    >
                      {/* Name & ID */}
                      <td className="px-4 py-3">
                        <div className="flex items-start gap-2">
                          <span
                            className={`w-2 h-2 rounded-full shrink-0 mt-1.5 ${
                              node.online ? 'bg-emerald-400' : 'bg-slate-500'
                            }`}
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="font-bold truncate">{node.name}</span>
                              <span className="text-[11px] opacity-60 font-mono">#{node.id}</span>
                            </div>
                            {node.bmsSub && (
                              <div className="text-[10px] opacity-65 truncate">{node.bmsSub}</div>
                            )}
                          </div>
                        </div>
                      </td>

                      {/* Role & Chip */}
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1.5 font-medium">
                          <span>{node.chip || 'ESP32'}</span>
                          {node.bmsConnected && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                              BMS
                            </span>
                          )}
                        </div>
                      </td>

                      {/* ImageKey */}
                      <td className="px-4 py-3 font-mono text-[11px] opacity-80">
                        {node.imageKey || '—'}
                      </td>

                      {/* Current Version */}
                      <td className="px-4 py-3">
                        <span className="font-mono text-xs">
                          {node.version !== 'unknown' ? `v${node.version}` : 'unknown'}
                        </span>
                      </td>

                      {/* Latest (Manifest) & Status Badge */}
                      <td className="px-4 py-3">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-mono text-xs">
                              {node.latestVer !== '—' ? `v${node.latestVer}` : '—'}
                            </span>
                            {!node.online ? (
                              <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-700/50 text-slate-300">
                                {node.version !== 'unknown'
                                  ? lang === 'uk'
                                    ? `Офлайн, остання відома версія v${node.version}`
                                    : `Offline, last known version v${node.version}`
                                  : t.nodeOffline}
                              </span>
                            ) : node.isUpToDate ? (
                              <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 flex items-center gap-1 font-semibold">
                                <CheckCircle2 className="w-3 h-3" />
                                <span>{t.nodeUpToDate}</span>
                              </span>
                            ) : node.hasUpdate ? (
                              <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/40 flex items-center gap-1 font-bold animate-pulse">
                                <ArrowUpCircle className="w-3 h-3 text-amber-400" />
                                <span>{t.nodeUpdateAvailable}</span>
                              </span>
                            ) : node.isUnknownVersion ? (
                              <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-500/20 text-slate-300 border border-slate-500/30 font-semibold">
                                {t.statusUnknown}
                              </span>
                            ) : null}
                          </div>
                          {node.buildDate && (
                            <div className="text-[10px] opacity-65 font-mono">
                              {t.buildDateLabel} {node.buildDate}
                            </div>
                          )}
                          {(() => {
                            const localized = resolveLocalizedNotes(node, lang);
                            if (!localized.text) return null;
                            return (
                              <div>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedNotesIds((prev) => ({
                                      ...prev,
                                      [String(node.id)]: !prev[String(node.id)],
                                    }))
                                  }
                                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-cyan-500 hover:text-cyan-400 cursor-pointer"
                                >
                                  {expandedNotesIds[String(node.id)] ? (
                                    <ChevronDown className="w-3 h-3" />
                                  ) : (
                                    <ChevronRight className="w-3 h-3" />
                                  )}
                                  <span>{t.whatsNewToggle}</span>
                                </button>
                                {expandedNotesIds[String(node.id)] && (
                                  <p className="mt-1 text-[11px] opacity-85 max-w-xs leading-snug">
                                    {localized.isFallbackLang && localized.originalLang && (
                                      <span className="mr-1 px-1 py-0.5 rounded bg-slate-500/20 text-[9px] font-mono uppercase opacity-80">
                                        {localized.originalLang}
                                      </span>
                                    )}
                                    {localized.text}
                                  </p>
                                )}
                              </div>
                            );
                          })()}
                        </div>
                      </td>

                      {/* Actions */}
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          disabled={
                            !node.online ||
                            !node.imageKey ||
                            node.isUpToDate ||
                            isOtaInProgress ||
                            isSubmitting ||
                            mqttCloudService.connectionState !== 'connected' ||
                            !mqttCloudService.allowOta
                          }
                          onClick={() => setSelectedNodeForOta(node)}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                            isNodeUpdating || isQueued
                              ? 'bg-cyan-600 text-white animate-pulse'
                              : node.hasUpdate
                              ? 'bg-cyan-600 hover:bg-cyan-500 text-white shadow-sm'
                              : 'bg-slate-800 text-slate-400 opacity-50 cursor-not-allowed'
                          }`}
                        >
                          {isNodeUpdating ? (
                            <>
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              <span>OTA...</span>
                            </>
                          ) : (
                            <>
                              <ArrowUpCircle className="w-3.5 h-3.5" />
                              <span>{t.nodeUpdateBtn}</span>
                            </>
                          )}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Pre-update Warning Confirmation Modal for Single Node */}
      {selectedNodeForOta && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-in fade-in duration-150">
          <div
            className={`w-full max-w-md rounded-2xl border p-6 space-y-4 shadow-2xl ${cardClass}`}
          >
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-500/20 text-amber-400 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-base font-bold">{t.nodeOtaWarningTitle}</h3>
                <p className="text-xs opacity-75">
                  {selectedNodeForOta.name} (#{selectedNodeForOta.id})
                </p>
              </div>
            </div>

            <div className={`rounded-xl border p-3.5 space-y-2 text-xs leading-relaxed ${subtleCardClass}`}>
              <p className="font-semibold">{t.nodeOtaWarningDesc}</p>
              <ul className="list-disc list-inside space-y-1 opacity-85">
                <li>
                  {lang === 'uk'
                    ? 'Телеметрія зупиниться на час оновлення (BMS безпечно продовжує роботу)'
                    : 'Telemetry temporarily halts during OTA (BMS safely continues running)'}
                </li>
                <li>
                  {lang === 'uk'
                    ? 'Потрібен стабільний радіус Wi-Fi між Хабом і Вузлом'
                    : 'Stable Wi-Fi range between Hub and Node is required'}
                </li>
                <li>
                  {lang === 'uk'
                    ? 'Відкат прошивки неможливий без повторної прошивки'
                    : 'Rollback is not supported without re-flashing'}
                </li>
              </ul>
            </div>

            <div className="flex items-center justify-between text-xs font-mono p-2 rounded-lg bg-slate-950/40">
              <span className="opacity-70">{selectedNodeForOta.imageKey}</span>
              <span className="font-bold text-cyan-400">
                v{selectedNodeForOta.version} → v{selectedNodeForOta.latestVer}
              </span>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setSelectedNodeForOta(null)}
                className="px-4 py-2 rounded-xl text-xs font-semibold hover:bg-slate-800 transition-colors cursor-pointer"
              >
                {t.nodeOtaCancelBtn}
              </button>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => executeSingleNodeUpdate(selectedNodeForOta)}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-cyan-600 hover:bg-cyan-500 text-white transition-colors cursor-pointer shadow-md"
              >
                {isSubmitting ? '...' : t.nodeOtaConfirmBtn}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modal for "Update All" */}
      {confirmUpdateAllOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-in fade-in duration-150">
          <div
            className={`w-full max-w-md rounded-2xl border p-6 space-y-4 shadow-2xl ${cardClass}`}
          >
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-cyan-500/20 text-cyan-400 flex items-center justify-center shrink-0">
                <ArrowUpCircle className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-base font-bold">
                  {lang === 'uk' ? 'Оновити всі доступні вузли?' : 'Update all available nodes?'}
                </h3>
                <p className="text-xs opacity-75">
                  {updatableCount} {lang === 'uk' ? 'вузлів у черзі' : 'nodes queued'}
                </p>
              </div>
            </div>

            <p className="text-xs leading-relaxed opacity-85">
              {lang === 'uk'
                ? 'Хаб буде послідовно (по одному) завантажувати образи прошивок і оновлювати кожен вузол сітки. Не вимикайте живлення під час оновлення.'
                : 'The Hub will sequentially update each node in the mesh one by one. Do not power off devices during the update.'}
            </p>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setConfirmUpdateAllOpen(false)}
                className="px-4 py-2 rounded-xl text-xs font-semibold hover:bg-slate-800 transition-colors cursor-pointer"
              >
                {t.nodeOtaCancelBtn}
              </button>
              <button
                type="button"
                onClick={handleStartUpdateAll}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-cyan-600 hover:bg-cyan-500 text-white transition-colors cursor-pointer shadow-md"
              >
                {t.nodeOtaConfirmBtn}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Confirmation Modal for Hub self-OTA */}
      {confirmHubOtaOpen && hubRow && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-in fade-in duration-150">
          <div className={`w-full max-w-md rounded-2xl border p-6 space-y-4 shadow-2xl ${cardClass}`}>
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-500/20 text-amber-400 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-base font-bold">
                  {lang === 'uk' ? 'Оновити прошивку хаба?' : 'Update Hub firmware?'}
                </h3>
                <p className="text-xs opacity-75">{hubRow.name}</p>
              </div>
            </div>
            <p className="text-xs leading-relaxed opacity-85">
              {lang === 'uk'
                ? 'Хаб завантажить нову прошивку з GitHub та перезапуститься. Локальна батарея №1 оновлюється разом із хабом.'
                : 'The Hub will download the new firmware from GitHub and reboot. Local Battery #1 updates together with the Hub.'}
            </p>
            <div className="flex items-center justify-between text-xs font-mono p-2 rounded-lg bg-slate-950/40">
              <span className="opacity-70">{hubRow.imageKey}</span>
              <span className="font-bold text-cyan-400">
                v{hubRow.version} → v{hubRow.latestVer}
              </span>
            </div>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setConfirmHubOtaOpen(false)}
                className="px-4 py-2 rounded-xl text-xs font-semibold hover:bg-slate-800 transition-colors cursor-pointer"
              >
                {t.nodeOtaCancelBtn}
              </button>
              <button
                type="button"
                onClick={() => {
                  const sent = mqttCloudService.publishOtaUpdate();
                  setConfirmHubOtaOpen(false);
                  setHubOtaNotice(
                    sent
                      ? lang === 'uk'
                        ? 'Команду віддаленого OTA надіслано на Хаб по MQTT.'
                        : 'Remote OTA command sent to Hub via MQTT.'
                      : lang === 'uk'
                      ? 'Не вдалося надіслати команду OTA (перевірте allowOta та права керування).'
                      : 'Could not send OTA command (check allowOta and control permissions).'
                  );
                }}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-cyan-600 hover:bg-cyan-500 text-white transition-colors cursor-pointer shadow-md"
              >
                {t.nodeOtaConfirmBtn}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
