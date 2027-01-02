import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Cpu,
  RefreshCw,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ArrowUpCircle,
  Radio,
  Clock,
  Loader2,
  ShieldAlert,
  X,
  Lock,
  Unlock,
  RotateCcw,
  Wifi,
  Usb,
} from 'lucide-react';
import {
  mqttCloudService,
  MqttNodeOtaStatus,
  isUnifiedOtaActivePhase,
} from '../lib/mqttCloudService';
import {
  esp32WifiService,
  getBatteryDisplayName,
  getBatterySubtitle,
} from '../lib/esp32WifiService';
import { bleManager } from '../lib/bleManager';
import {
  firmwareUpdates,
  resolveBoundNodeLiveState,
  resolveLocalizedNotes,
} from '../lib/firmwareUpdates';
import { langManager, translations } from '../lib/i18n';
import { FirmwareManifest } from '../lib/espWebFlasher';
import { HubOtaStatusBanner } from './HubOtaStatusBanner';
import { LegacyMqttBanner } from './LegacyMqttBanner';
import { otaAttemptHistory, OtaAttemptRecord } from '../lib/otaAttemptHistory';
import { formatOtaErrorWithCode } from '../lib/friendlyErrors';
import type { MqttLastTargetOtaStatus } from '../lib/mqttCloudService';

function formatLastOtaStatusTime(st: MqttLastTargetOtaStatus, lang: 'uk' | 'en'): string {
  const ms = st.ts && st.ts > 1700000000 ? st.ts * 1000 : st.updatedAt;
  if (!ms) return '';
  return new Date(ms).toLocaleTimeString(lang === 'uk' ? 'uk-UA' : 'en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function renderLastOtaStatusChip(
  st: MqttLastTargetOtaStatus | null,
  lang: 'uk' | 'en',
  isDark: boolean
): React.ReactNode {
  if (!st) return null;
  if (st.phase === 'idle' && !st.error) return null;
  const uk = lang === 'uk';
  const timeStr = formatLastOtaStatusTime(st, lang);
  const timeSuffix = timeStr ? ` · ${timeStr}` : '';
  if (st.phase === 'error' || st.error) {
    const label = formatOtaErrorWithCode(st.error || st.message || 'error', uk);
    return (
      <div
        className={`mt-1 inline-flex items-start gap-1.5 px-2 py-1 rounded-lg border text-[11px] font-semibold leading-snug max-w-full ${
          isDark
            ? 'bg-rose-950/35 border-rose-700/50 text-rose-200'
            : 'bg-rose-50 border-rose-200 text-rose-800'
        }`}
      >
        <AlertTriangle className="w-3.5 h-3.5 text-rose-500 shrink-0 mt-0.5" aria-hidden="true" />
        <span className="break-words">
          {uk ? 'OTA статус' : 'OTA status'}: {label}
          {timeSuffix}
        </span>
      </div>
    );
  }
  if (st.phase === 'done' || st.state === 'ok') {
    return (
      <div
        className={`mt-1 inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg border text-[11px] font-semibold leading-snug ${
          isDark
            ? 'bg-emerald-950/35 border-emerald-700/45 text-emerald-200'
            : 'bg-emerald-50 border-emerald-200 text-emerald-800'
        }`}
      >
        <CheckCircle2 className="w-3 h-3 text-emerald-500 shrink-0" aria-hidden="true" />
        <span>
          {st.rollback
            ? uk ? 'Відкат завершено' : 'Rollback completed'
            : uk ? 'OTA завершено' : 'OTA completed'}
          {st.version ? ` (v${st.version.replace(/^v/i, '')})` : ''}
          {timeSuffix}
        </span>
      </div>
    );
  }
  return (
    <div
      className={`mt-1 inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg border text-[11px] font-semibold leading-snug ${
        isDark
          ? 'bg-cyan-950/35 border-cyan-700/45 text-cyan-200'
          : 'bg-cyan-50 border-cyan-200 text-cyan-800'
      }`}
    >
      <Loader2 className="w-3 h-3 animate-spin text-cyan-500 shrink-0" aria-hidden="true" />
      <span>
        OTA: {st.state || st.phase}
        {st.percent > 0 ? ` (${Math.round(st.percent)}%)` : ''}
        {timeSuffix}
      </span>
    </div>
  );
}

function formatLastAttempt(attempt: OtaAttemptRecord | null, lang: 'uk' | 'en'): string | null {
  if (!attempt) return null;
  const uk = lang === 'uk';
  const dateStr = new Date(attempt.timestamp).toLocaleString(
    uk ? 'uk-UA' : 'en-GB',
    { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }
  );
  if (attempt.status === 'success') {
    return uk ? `Остання спроба: успішно, ${dateStr}` : `Last attempt: succeeded, ${dateStr}`;
  }
  const errSuffix = attempt.error ? ` (${attempt.error})` : '';
  return uk
    ? `Остання спроба: помилка${errSuffix}, ${dateStr}`
    : `Last attempt: failed${errSuffix}, ${dateStr}`;
}

function isLegacyNoAirOtaVersion(ver?: string): boolean {
  const s = String(ver || '').trim().replace(/^v/i, '');
  const m = /^(\d+)\.(\d+)\.(\d+)/.exec(s);
  if (!m) return false;
  const maj = Number(m[1]);
  const minV = Number(m[2]);
  const pat = Number(m[3]);
  return maj < 1 || (maj === 1 && minV === 0 && pat < 89);
}

interface ResolvedOtaPaths {
  direct: boolean;
  mesh: boolean;
  directReason: string;
  meshReason: string;
}

function resolveNodeOtaPaths(node: NodeDisplayItem): ResolvedOtaPaths {
  if (node.isLegacyNoOta) {
    return {
      direct: false,
      mesh: false,
      directReason: 'legacy_fw',
      meshReason: 'legacy_fw',
    };
  }
  if (node.otaPaths) {
    return {
      direct: Boolean(node.otaPaths.direct),
      mesh: Boolean(node.otaPaths.mesh),
      directReason: node.otaDirectReason || (node.otaPaths.direct ? 'ok' : 'no_wifi'),
      meshReason: node.otaMeshReason || (node.otaPaths.mesh ? 'ok' : 'known_hub_missing'),
    };
  }
  const boardOnl = node.boardOnline || node.online;
  if (!boardOnl) {
    return {
      direct: false,
      mesh: false,
      directReason: 'node_offline',
      meshReason: 'node_offline',
    };
  }
  const directOk = Boolean(node.ip && node.ip.trim());
  const meshOk = node.nodeHubBound === true;
  return {
    direct: directOk,
    mesh: meshOk,
    directReason: directOk ? 'ok' : 'no_wifi',
    meshReason: meshOk ? 'ok' : 'known_hub_missing',
  };
}

interface NodesOtaTabProps {
  isDark: boolean;
  manifest: FirmwareManifest | null;
  onNavigateToMqtt?: () => void;
  onTriggerHubOta?: () => void;
  onNavigateToUsb?: () => void;
}

interface NodeDisplayItem {
  id: number;
  name: string;
  bmsSub?: string | null;
  online: boolean;
  boardOnline: boolean;
  bmsConnected: boolean;
  imageKey: string;
  version: string;
  chip: string;
  ip?: string;
  nodeHubBound?: boolean;
  otaPaths?: { direct: boolean; mesh: boolean };
  otaDirectReason?: string;
  otaMeshReason?: string;
  isLegacyNoOta: boolean;
  latestVer: string;
  buildDate: string;
  notes: string;
  notesUk?: string;
  notesEn?: string;
  notesLang?: 'uk' | 'en';
  hasUpdate: boolean;
  isUpToDate: boolean;
  isUnknownVersion: boolean;
  previousVersion?: string;
  isLatestKnownBad?: boolean;
  isCurrentKnownBad?: boolean;
}

export const NodesOtaTab: React.FC<NodesOtaTabProps> = ({
  isDark,
  manifest,
  onNavigateToMqtt,
  onTriggerHubOta,
  onNavigateToUsb,
}) => {
  const [tick, setTick] = useState(0);
  const [selectedNodeForOta, setSelectedNodeForOta] = useState<NodeDisplayItem | null>(null);
  const [selectedOtaPathByNode, setSelectedOtaPathByNode] = useState<Record<number, 'direct' | 'mesh'>>({});
  const [confirmHubOtaOpen, setConfirmHubOtaOpen] = useState(false);
  const [hubOtaNotice, setHubOtaNotice] = useState<string | null>(null);
  const [isUpdatingAll, setIsUpdatingAll] = useState(false);
  const [queueNodeIds, setQueueNodeIds] = useState<number[]>([]);
  const [confirmUpdateAllOpen, setConfirmUpdateAllOpen] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [expandedNotesIds, setExpandedNotesIds] = useState<Record<string, boolean>>({});
  const [confirmRebootNodeId, setConfirmRebootNodeId] = useState<number | null>(null);
  const [rebootingNodeId, setRebootingNodeId] = useState<number | null>(null);
  const [rebootNodeMsg, setRebootNodeMsg] = useState<Record<number, { ok: boolean; text: string }>>({});
  const [forcingDirectNodeId, setForcingDirectNodeId] = useState<number | null>(null);
  const [rollbackTarget, setRollbackTarget] = useState<{
    isHub: boolean;
    nodeId?: number;
    name: string;
    currentVersion: string;
    previousVersion: string;
  } | null>(null);
  const [isRollingBack, setIsRollingBack] = useState(false);

  const executeRollback = (target: {
    isHub: boolean;
    nodeId?: number;
    name: string;
    currentVersion: string;
    previousVersion: string;
  }) => {
    const uk = lang === 'uk';
    setLocalError(null);
    const targetBlock = mqttCloudService.getCommandTargetBlockError(uk);
    if (targetBlock) {
      mqttCloudService.setUnifiedOtaError(
        target.isHub ? 'hub' : 'node',
        target.isHub ? 1 : (target.nodeId || 0),
        targetBlock.code,
        target.name
      );
      setLocalError(targetBlock.message);
      return;
    }
    const doSend = async () => {
      setIsRollingBack(true);
      const tgtType = target.isHub ? 'hub' : 'node';
      const tgtId = target.isHub ? 1 : (target.nodeId || 0);
      mqttCloudService.startOptimisticOta(tgtType, tgtId, target.previousVersion, target.name);
      try {
        const res = await mqttCloudService.sendRollbackCommand(
          target.isHub ? undefined : target.nodeId
        );
        if (!res.ok) {
          if (res.error === 'control_not_connected') {
            mqttCloudService.openControlAuthModal(
              doSend,
              uk ? `Відкат прошивки (${target.name})` : `Rollback firmware (${target.name})`
            );
            return;
          }
          const code = res.error || 'rollback_failed';
          mqttCloudService.setUnifiedOtaError(tgtType, tgtId, code, target.name);
          setLocalError(formatOtaErrorWithCode(code, uk));
        } else {
          setHubOtaNotice(t.rollbackSentNotice);
        }
      } catch (err: any) {
        const code = err?.message || String(err);
        mqttCloudService.setUnifiedOtaError(tgtType, tgtId, code, target.name);
        setLocalError(formatOtaErrorWithCode(code, uk));
      } finally {
        setIsRollingBack(false);
      }
    };
    if (mqttCloudService.ctrlState !== 'connected') {
      mqttCloudService.openControlAuthModal(
        doSend,
        uk ? `Відкат прошивки (${target.name})` : `Rollback firmware (${target.name})`
      );
      return;
    }
    void doSend();
  };

  const handleForceDirectWifiOta = (nodeItem: NodeDisplayItem) => {
    setLocalError(null);
    const targetBlock = mqttCloudService.getCommandTargetBlockError(lang === 'uk');
    if (targetBlock) {
      mqttCloudService.setUnifiedOtaError('node', nodeItem.id, targetBlock.code, nodeItem.name);
      return;
    }
    const doForce = async () => {
      setForcingDirectNodeId(nodeItem.id);
      mqttCloudService.startOptimisticOta('node', nodeItem.id, nodeItem.latestVer, nodeItem.name);
      try {
        const res = await mqttCloudService.sendNodeDirectOtaCommand(nodeItem.id);
        if (!res.ok) {
          if (res.error === 'control_not_connected') {
            mqttCloudService.openControlAuthModal(
              doForce,
              lang === 'uk' ? `Пряме Wi-Fi OTA вузла #${nodeItem.id}` : `Direct Wi-Fi OTA for node #${nodeItem.id}`
            );
            return;
          }
          const code = res.error || 'direct_ota_failed';
          mqttCloudService.setUnifiedOtaError('node', nodeItem.id, code, nodeItem.name);
          setLocalError(formatOtaErrorWithCode(code, lang === 'uk'));
        }
      } catch (err: any) {
        const code = err?.message || String(err);
        mqttCloudService.setUnifiedOtaError('node', nodeItem.id, code, nodeItem.name);
        setLocalError(formatOtaErrorWithCode(code, lang === 'uk'));
      } finally {
        setForcingDirectNodeId(null);
      }
    };
    if (mqttCloudService.ctrlState !== 'connected') {
      mqttCloudService.openControlAuthModal(
        doForce,
        lang === 'uk' ? `Пряме Wi-Fi OTA вузла #${nodeItem.id}` : `Direct Wi-Fi OTA for node #${nodeItem.id}`
      );
      return;
    }
    void doForce();
  };

  const handleRebootNode = async (nodeId: number) => {
    setRebootingNodeId(nodeId);
    setRebootNodeMsg((prev) => {
      const next = { ...prev };
      delete next[nodeId];
      return next;
    });
    try {
      const res = await mqttCloudService.sendRebootNodeCommand(nodeId);
      if (res.ok) {
        setConfirmRebootNodeId(null);
        setRebootNodeMsg((prev) => ({
          ...prev,
          [nodeId]: {
            ok: true,
            text: lang === 'uk' ? 'Команду перезавантаження надіслано' : 'Reboot command sent',
          },
        }));
      } else {
        const targetBlock =
          res.error === 'legacy_mqtt_format' ||
          res.error === 'no_hub_selected' ||
          res.error === 'hub_version_unknown'
            ? mqttCloudService.getCommandTargetBlockError(lang === 'uk')?.message
            : null;
        setRebootNodeMsg((prev) => ({
          ...prev,
          [nodeId]: {
            ok: false,
            text:
              targetBlock ||
              (res.error === 'control_not_connected'
                ? lang === 'uk'
                  ? 'Підключіть акаунт керування MQTT'
                  : 'Connect MQTT control account'
                : res.error || (lang === 'uk' ? 'Помилка команди' : 'Command failed')),
          },
        }));
      }
    } finally {
      setRebootingNodeId(null);
    }
  };

  const updatingAllRef = useRef(isUpdatingAll);
  updatingAllRef.current = isUpdatingAll;

  useEffect(() => {
    const unsubMqtt = mqttCloudService.subscribe(() => setTick((t) => t + 1));
    const unsubWifi = esp32WifiService.subscribe(() => setTick((t) => t + 1));
    const unsubLang = langManager.subscribe(() => setTick((t) => t + 1));
    const unsubUpdates = firmwareUpdates.subscribe(() => setTick((t) => t + 1));
    const unsubAttempts = otaAttemptHistory.subscribe(() => setTick((t) => t + 1));
    const freshTimer = window.setInterval(() => setTick((t) => t + 1), 5000);
    return () => {
      unsubMqtt();
      unsubWifi();
      unsubLang();
      unsubUpdates();
      unsubAttempts();
      window.clearInterval(freshTimer);
    };
  }, []);

  useEffect(() => {
    if (!localError) return;
    const timer = window.setTimeout(() => setLocalError(null), 120_000);
    return () => window.clearTimeout(timer);
  }, [localError]);

  const lang = langManager.lang;
  const t = translations[lang].flasherPage;
  const tp = translations[lang].otaPaths;

  const formatPathReason = (code: string): string => {
    const r = tp.reasons as Record<string, string>;
    return r[code] || r.unknown;
  };

  const getEffectivePath = (nodeItem: NodeDisplayItem): 'direct' | 'mesh' => {
    const paths = resolveNodeOtaPaths(nodeItem);
    const chosen = selectedOtaPathByNode[nodeItem.id];
    if (chosen === 'direct' && paths.direct) return 'direct';
    if (chosen === 'mesh' && paths.mesh) return 'mesh';
    if (paths.direct) return 'direct';
    if (paths.mesh) return 'mesh';
    return chosen || 'direct';
  };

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
      previousVersion: ev.previousVersion?.version,
      isLatestKnownBad: ev.isLatestKnownBad,
      isCurrentKnownBad: ev.isCurrentKnownBad,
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

    const seenBoardKeys = new Set<string>();
    for (let id = 2; id <= 10; id++) {
      const mn = mqttLive ? mqttNodes.find((n: any) => n.id === id) : undefined;
      const wn = wifiLive ? wifiNodes.find((n) => n.id === id) : undefined;
      if (mn?.local || wn?.local) continue;

      const activeNode = wn || mn;
      if (!activeNode) continue;
      const boardKey = (activeNode.boundMac || activeNode.mac || mn?.boundMac || mn?.mac || wn?.boundMac || wn?.mac || `node_${id}`).trim().toUpperCase();
      if (seenBoardKeys.has(boardKey)) continue;
      seenBoardKeys.add(boardKey);
      const live = resolveBoundNodeLiveState(
        activeNode
          ? {
              ...activeNode,
              bound: Boolean(activeNode.bound ?? mn?.bound ?? wn?.bound),
              boundMac: activeNode.boundMac || mn?.boundMac || wn?.boundMac || '',
              mac: activeNode.mac || mn?.mac || wn?.mac || '',
              boardOnline: Boolean(activeNode.boardOnline || mn?.boardOnline || wn?.boardOnline),
              online: Boolean(mn ? mn.online : wn?.online),
              version:
                (mn?.version && mn.version !== 'unknown' ? mn.version : '') ||
                (wn?.version && wn.version !== 'unknown' ? wn.version : '') ||
                activeNode.version ||
                '',
              imageKey: mn?.imageKey || wn?.imageKey || '',
              name: mn?.name || wn?.name || '',
              chip: mn?.chip || wn?.chip || '',
            }
          : undefined
      );
      const resolvedVer =
        (mn?.version && mn.version !== 'unknown' ? mn.version : '') ||
        (wn?.version && wn.version !== 'unknown' ? wn.version : '') ||
        activeNode.version ||
        '';
      const isLegacyNoOta = isLegacyNoAirOtaVersion(resolvedVer);
      if (!live.online && !(isLegacyNoOta && (activeNode.bound || mn?.bound || wn?.bound || activeNode.known || mn?.known || wn?.known))) {
        continue;
      }

      const bmsConnected = Boolean(mn?.bmsConnected ?? wn?.bmsConnected);
      const rawName = live.name || '';
      const rawBmsName = (mn?.bmsName || wn?.bmsName || '').trim();
      const name = getBatteryDisplayName(id, rawName, rawBmsName, lang === 'uk');
      const bmsSub = getBatterySubtitle(id, rawName, rawBmsName, lang === 'uk');
      const imageKey = live.imageKey;
      const version = live.version || resolvedVer;
      const chip = live.chip || (imageKey.includes('c3') ? 'ESP32-C3' : imageKey.includes('s3') ? 'ESP32-S3' : '');
      const ip = (mn?.ip || wn?.ip || '').trim() || undefined;
      const nodeHubBound = typeof mn?.nodeHubBound === 'boolean' ? mn.nodeHubBound : wn?.nodeHubBound;
      const otaPaths = mn?.otaPaths || wn?.otaPaths;
      const otaDirectReason = mn?.otaDirectReason || wn?.otaDirectReason;
      const otaMeshReason = mn?.otaMeshReason || wn?.otaMeshReason;

      const ev = firmwareUpdates.evaluateVersion(imageKey, version);
      const latestVer = ev.latestVersion;
      const hasUpdate = ev.status === 'update';
      const isUpToDate = ev.status === 'uptodate';
      const isUnknownVersion = ev.status === 'unknown';

      result.push({
        id,
        name,
        bmsSub,
        online: live.online,
        boardOnline: Boolean(activeNode.boardOnline || mn?.boardOnline || wn?.boardOnline || live.online),
        bmsConnected,
        imageKey,
        version,
        chip,
        ip,
        nodeHubBound,
        otaPaths,
        otaDirectReason,
        otaMeshReason,
        isLegacyNoOta,
        latestVer,
        buildDate: ev.buildDate,
        notes: ev.notes,
        notesUk: ev.notesUk,
        notesEn: ev.notesEn,
        notesLang: ev.notesLang,
        hasUpdate,
        isUpToDate,
        isUnknownVersion,
        previousVersion: ev.previousVersion?.version,
        isLatestKnownBad: ev.isLatestKnownBad,
        isCurrentKnownBad: ev.isCurrentKnownBad,
      });
    }

    return result;
  }, [manifest, mqttCloudService.lastState, mqttCloudService.hubStatus, mqttCloudService.lastUpdateMs, esp32WifiService.nodesList, esp32WifiService.devicesRegistry.list, esp32WifiService.isDemoMode, esp32WifiService.status.state, esp32WifiService.lastNodesFetchMs, bleManager.isSimulationMode, lang, tick]);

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
    Date.now() - rawOtaStatus.updatedAt <= (otaFinished ? 120_000 : 180_000)
      ? rawOtaStatus
      : null;

  const unifiedOta =
    mqttCloudService.unifiedOtaStatus &&
    (!esp32WifiService.wifiOtaStatus ||
      mqttCloudService.unifiedOtaStatus.updatedAt >= esp32WifiService.wifiOtaStatus.updatedAt)
      ? mqttCloudService.unifiedOtaStatus
      : esp32WifiService.wifiOtaStatus;

  const isOtaInProgress =
    (otaStatus !== null &&
      otaStatus.state !== 'idle' &&
      otaStatus.state !== 'ok' &&
      otaStatus.state !== 'error') ||
    isUnifiedOtaActivePhase(unifiedOta?.phase);

  // Single node update execution respecting selected path (direct Wi-Fi or ESP-NOW mesh)
  const executeSingleNodeUpdate = async (nodeItem: NodeDisplayItem, path?: 'direct' | 'mesh') => {
    setSelectedNodeForOta(null);
    setLocalError(null);
    if (nodeItem.isLegacyNoOta) return;
    const targetBlock = mqttCloudService.getCommandTargetBlockError(lang === 'uk');
    if (targetBlock) {
      mqttCloudService.setUnifiedOtaError('node', nodeItem.id, targetBlock.code, nodeItem.name);
      setLocalError(targetBlock.message);
      return;
    }
    const chosenPath = path || getEffectivePath(nodeItem);
    const runSend = async () => {
      setIsSubmitting(true);
      mqttCloudService.startOptimisticOta('node', nodeItem.id, nodeItem.latestVer, nodeItem.name);
      try {
        const res =
          chosenPath === 'direct'
            ? await mqttCloudService.sendNodeDirectOtaCommand(nodeItem.id)
            : await mqttCloudService.sendNodeMeshOtaCommand(nodeItem.id);
        if (!res.ok) {
          if (res.error === 'control_not_connected') {
            mqttCloudService.openControlAuthModal(
              runSend,
              lang === 'uk'
                ? `Оновлення вузла #${nodeItem.id} (${nodeItem.name})`
                : `Update node #${nodeItem.id} (${nodeItem.name})`
            );
            return;
          }
          const err = res.error || (chosenPath === 'direct' ? 'direct_ota_failed' : 'node_ota_failed');
          mqttCloudService.setUnifiedOtaError('node', nodeItem.id, err, nodeItem.name);
          setLocalError(formatOtaErrorWithCode(err, lang === 'uk'));
        }
      } catch (err: any) {
        const errMsg = err?.message || String(err);
        mqttCloudService.setUnifiedOtaError('node', nodeItem.id, errMsg, nodeItem.name);
        setLocalError(formatOtaErrorWithCode(errMsg, lang === 'uk'));
      } finally {
        setIsSubmitting(false);
      }
    };
    if (mqttCloudService.ctrlState !== 'connected') {
      mqttCloudService.openControlAuthModal(
        runSend,
        lang === 'uk'
          ? `Оновлення вузла #${nodeItem.id} (${nodeItem.name})`
          : `Update node #${nodeItem.id} (${nodeItem.name})`
      );
      return;
    }
    await runSend();
  };

  // Queue runner for "Update All"
  useEffect(() => {
    if (!isUpdatingAll || queueNodeIds.length === 0) return;

    // If an OTA is currently running on the Hub, wait for it
    if (isOtaInProgress) return;

    // Check last finished status
    const finishedOk =
      (otaStatus && otaStatus.state === 'ok') ||
      (unifiedOta && unifiedOta.target === 'node' && unifiedOta.phase === 'done');
    const finishedErr =
      otaStatus && otaStatus.state === 'error'
        ? otaStatus.error || 'error'
        : unifiedOta && unifiedOta.target === 'node' && unifiedOta.phase === 'error'
        ? unifiedOta.error || 'error'
        : null;

    if (finishedOk) {
      // Completed current node, dequeue it
      setQueueNodeIds((prev) => prev.slice(1));
      return;
    }

    if (finishedErr) {
      // Failed on current node, stop update all queue
      setIsUpdatingAll(false);
      setLocalError(
        `#${queueNodeIds[0]}: ${formatOtaErrorWithCode(finishedErr, lang === 'uk')}`
      );
      return;
    }

    // Start next node in queue
    const nextNodeId = queueNodeIds[0];
    if (nextNodeId) {
      const nodeMeta = nodes.find((x) => x.id === nextNodeId);
      const targetBlock = mqttCloudService.getCommandTargetBlockError(lang === 'uk');
      if (targetBlock) {
        mqttCloudService.setUnifiedOtaError('node', nextNodeId, targetBlock.code, nodeMeta?.name);
        setLocalError(targetBlock.message);
        setIsUpdatingAll(false);
        return;
      }
      if (mqttCloudService.ctrlState !== 'connected') {
        setIsUpdatingAll(false);
        mqttCloudService.openControlAuthModal(
          () => {
            setLocalError(null);
            setIsUpdatingAll(true);
          },
          lang === 'uk' ? `Продовжити оновлення вузла #${nextNodeId}` : `Resume updating node #${nextNodeId}`
        );
        return;
      }
      mqttCloudService.startOptimisticOta('node', nextNodeId, nodeMeta?.latestVer, nodeMeta?.name);
      mqttCloudService.sendNodeOtaCommand(nextNodeId).then((res) => {
        if (!res.ok) {
          if (res.error === 'control_not_connected') {
            setIsUpdatingAll(false);
            mqttCloudService.openControlAuthModal(
              () => {
                setLocalError(null);
                setIsUpdatingAll(true);
              },
              lang === 'uk' ? `Продовжити оновлення вузла #${nextNodeId}` : `Resume updating node #${nextNodeId}`
            );
            return;
          }
          const err = res.error || 'node_ota_failed';
          mqttCloudService.setUnifiedOtaError('node', nextNodeId, err, nodeMeta?.name);
          setLocalError(`#${nextNodeId}: ${formatOtaErrorWithCode(err, lang === 'uk')}`);
          setIsUpdatingAll(false);
        }
      }).catch((err) => {
        const msg = err?.message || String(err);
        mqttCloudService.setUnifiedOtaError('node', nextNodeId, msg, nodeMeta?.name);
        setLocalError(`#${nextNodeId}: ${formatOtaErrorWithCode(msg, lang === 'uk')}`);
        setIsUpdatingAll(false);
      });
    }
  }, [isUpdatingAll, queueNodeIds, isOtaInProgress, otaStatus, unifiedOta]);

  const handleStartUpdateAll = () => {
    const updatable = nodes.filter((n) => n.hasUpdate && !n.isLegacyNoOta).map((n) => n.id);
    if (updatable.length === 0) return;
    setConfirmUpdateAllOpen(false);
    const startQueue = () => {
      setLocalError(null);
      setQueueNodeIds(updatable);
      setIsUpdatingAll(true);
    };
    if (mqttCloudService.ctrlState !== 'connected') {
      mqttCloudService.openControlAuthModal(
        startQueue,
        lang === 'uk' ? 'Оновити всі вузли' : 'Update all nodes'
      );
      return;
    }
    startQueue();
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

  const isLegacyMqtt = mqttCloudService.legacyOnlyDetected;
  const isCmdSubBlocked = !isLegacyMqtt && mqttCloudService.isCmdSubBlocked;
  const isCmdBlocked = isLegacyMqtt || isCmdSubBlocked;
  const cmdBlockMessage = isLegacyMqtt
    ? mqttCloudService.getLegacyMqttMessage(lang === 'uk')
    : isCmdSubBlocked
    ? mqttCloudService.getCmdSubFailedMessage(lang === 'uk')
    : '';
  const updatableCount = nodes.filter((n) => n.hasUpdate && !n.isLegacyNoOta).length;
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
            <span
              className={`px-2.5 py-1 rounded-full text-[11px] font-bold border inline-flex items-center gap-1 ${
                mqttCloudService.ctrlState === 'connected'
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400'
                  : 'border-slate-500/30 bg-slate-500/10 opacity-80'
              }`}
            >
              {mqttCloudService.ctrlState === 'connected' ? (
                <Unlock className="w-3 h-3" aria-hidden="true" />
              ) : (
                <Lock className="w-3 h-3" aria-hidden="true" />
              )}
              <span>{mqttCloudService.getControlStatusLabel(lang === 'uk')}</span>
            </span>

            <button
              type="button"
              onClick={() => mqttCloudService.openControlAuthModal()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold transition-colors cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{lang === 'uk' ? 'Вхід керування' : 'Control sign-in'}</span>
            </button>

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
              disabled={isCmdBlocked || updatableCount === 0 || isOtaInProgress || isUpdatingAll || (mqttCloudService.connectionState === 'connected' && !mqttCloudService.allowOta)}
              onClick={() => {
                if (isCmdBlocked) return;
                setConfirmUpdateAllOpen(true);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all cursor-pointer ${
                !isCmdBlocked && updatableCount > 0 && !isOtaInProgress && !isUpdatingAll && !(mqttCloudService.connectionState === 'connected' && !mqttCloudService.allowOta)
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
            <span>{t.allowOtaDisabledHint}</span>
          </div>
        )}
      </div>

      {/* Legacy MQTT Format Warning Banner */}
      <LegacyMqttBanner />

      {/* Unified Live OTA Progress & Error Banner (Hub + Nodes) */}
      <HubOtaStatusBanner
        queueRemaining={isUpdatingAll ? queueNodeIds.length : 0}
        onStopQueue={cancelUpdateAll}
      />

      {/* Last Hub/Node OTA Status from <prefix>/hubs/<hubId>/ota/status */}
      {(() => {
        const latestHub = mqttCloudService.getLastTargetOtaStatus('hub', 1);
        const latestEntries = Object.values(mqttCloudService.lastOtaStatusByTarget || {});
        const latestAny = latestEntries
          .filter((x) => x && (x.phase !== 'idle' || x.error))
          .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))[0] || latestHub;
        if (!latestAny || (latestAny.phase === 'idle' && !latestAny.error)) return null;
        const targetLabel =
          latestAny.target === 'hub'
            ? lang === 'uk' ? 'Хаб #1' : 'Hub #1'
            : lang === 'uk' ? `Вузол #${latestAny.nodeId}` : `Node #${latestAny.nodeId}`;
        return (
          <div
            className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs ${
              isDark ? 'bg-slate-900/60 border-slate-800 text-slate-200' : 'bg-slate-50 border-slate-200 text-slate-800'
            }`}
          >
            <span className="font-semibold opacity-80">
              {lang === 'uk' ? 'Останній статус ota/status' : 'Last ota/status'} · {targetLabel}
            </span>
            {renderLastOtaStatusChip(latestAny, lang, isDark)}
          </div>
        );
      })()}

      {/* Compact dismissible queue notice (auto-clears after 2 min) */}
      {localError && (
        <div
          className={`rounded-xl border px-3 py-2 flex items-center justify-between gap-2 text-xs ${
            isDark ? 'bg-slate-900/70 border-slate-700 text-slate-300' : 'bg-slate-100 border-slate-300 text-slate-700'
          }`}
        >
          <span>{localError}</span>
          <button
            type="button"
            onClick={() => setLocalError(null)}
            className="p-1 rounded hover:bg-white/10 cursor-pointer shrink-0"
            aria-label={lang === 'uk' ? 'Закрити' : 'Close'}
          >
            <X className="w-3.5 h-3.5" />
          </button>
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
                      <div className="flex items-start gap-2">
                        <span
                          className={`w-2 h-2 rounded-full shrink-0 mt-1.5 ${
                            hubRow.online ? 'bg-emerald-400' : 'bg-slate-500'
                          }`}
                        />
                        <div className="min-w-0">
                          <span className="font-bold">{hubRow.name}</span>
                          {(() => {
                            const lastAttemptText = formatLastAttempt(
                              otaAttemptHistory.getAttempt('hub'),
                              lang
                            );
                            if (!lastAttemptText) return null;
                            return (
                              <div className="text-[11px] text-slate-400 mt-0.5 leading-snug">
                                {lastAttemptText}
                              </div>
                            );
                          })()}
                        </div>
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
                          ) : hubRow.isCurrentKnownBad ? (
                            <span className="text-[10px] px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300 border border-rose-500/40 flex items-center gap-1 font-bold">
                              <ShieldAlert className="w-3 h-3 text-rose-400" />
                              <span>{t.knownBadCurrentBadge}</span>
                            </span>
                          ) : hubRow.isLatestKnownBad ? (
                            <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/40 font-semibold">
                              {t.knownBadLatestBadge}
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
                        {hubRow.previousVersion && (
                          <div className="text-[10px] font-mono text-amber-400/90">
                            {t.rollbackCurrentLabel}: v{hubRow.version.replace(/^v/i, '')} → {t.rollbackPreviousLabel}: v{hubRow.previousVersion.replace(/^v/i, '')}
                          </div>
                        )}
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
                        {renderLastOtaStatusChip(
                          mqttCloudService.getLastTargetOtaStatus('hub', 1),
                          lang,
                          isDark
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex flex-col items-end gap-1">
                        <button
                          type="button"
                          disabled={isCmdBlocked || !hubRow.online || hubRow.isUpToDate || isOtaInProgress}
                          onClick={() => {
                            if (isCmdBlocked) return;
                            if (
                              mqttCloudService.isConfigComplete() &&
                              (mqttCloudService.connectionState !== 'connected' || mqttCloudService.allowOta)
                            ) {
                              if (mqttCloudService.ctrlState !== 'connected') {
                                mqttCloudService.openControlAuthModal(
                                  () => setConfirmHubOtaOpen(true),
                                  lang === 'uk' ? 'Оновлення прошивки хаба' : 'Hub firmware update'
                                );
                              } else {
                                setConfirmHubOtaOpen(true);
                              }
                            } else if (onTriggerHubOta) {
                              onTriggerHubOta();
                            }
                          }}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                            !isCmdBlocked && hubRow.hasUpdate
                              ? 'bg-cyan-600 hover:bg-cyan-500 text-white shadow-sm'
                              : 'bg-slate-800 text-slate-400 opacity-50 cursor-not-allowed'
                          }`}
                        >
                          <ArrowUpCircle className="w-3.5 h-3.5" />
                          <span>{t.nodeUpdateBtn}</span>
                        </button>
                        {hubRow.previousVersion && hubRow.previousVersion !== hubRow.version.replace(/^v/i, '') && (
                          <button
                            type="button"
                            disabled={
                              isCmdBlocked ||
                              !hubRow.online ||
                              isOtaInProgress ||
                              isRollingBack ||
                              !mqttCloudService.isConfigComplete() ||
                              (mqttCloudService.connectionState === 'connected' && !mqttCloudService.allowOta)
                            }
                            onClick={() =>
                              setRollbackTarget({
                                isHub: true,
                                name: hubRow.name,
                                currentVersion: hubRow.version,
                                previousVersion: hubRow.previousVersion!,
                              })
                            }
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                              hubRow.isCurrentKnownBad
                                ? 'border-rose-500/60 bg-rose-500/20 hover:bg-rose-500/30 text-rose-300'
                                : 'border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 text-amber-400'
                            }`}
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>{t.rollbackBtn}</span>
                          </button>
                        )}
                        {isCmdBlocked ? (
                          <span className={`text-[11px] max-w-[260px] text-right leading-snug ${isCmdSubBlocked ? 'text-rose-400' : 'text-amber-400'}`}>
                            {cmdBlockMessage}
                          </span>
                        ) : !hubRow.online ? (
                          <span className="text-[11px] opacity-70 max-w-[230px] text-right leading-snug">
                            {lang === 'uk' ? 'Хаб офлайн' : 'Hub offline'}
                          </span>
                        ) : isOtaInProgress ? (
                          <span className="text-[11px] opacity-70 max-w-[230px] text-right leading-snug">
                            {lang === 'uk' ? 'Триває інше оновлення' : 'Another update in progress'}
                          </span>
                        ) : hubRow.hasUpdate &&
                          mqttCloudService.connectionState === 'connected' &&
                          !mqttCloudService.allowOta ? (
                          <span className="text-[11px] text-amber-400 max-w-[230px] text-right leading-snug">
                            {t.allowOtaDisabledHint}
                          </span>
                        ) : hubRow.hasUpdate && mqttCloudService.ctrlState !== 'connected' ? (
                          <span className="text-[11px] opacity-70 max-w-[230px] text-right leading-snug">
                            {mqttCloudService.getControlStatusLabel(lang === 'uk')}
                          </span>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                )}
                {nodes.map((node) => {
                  const isNodeUpdating =
                    isOtaInProgress && otaStatus?.node === node.id;
                  const isQueued = queueNodeIds.includes(node.id);
                  const paths = resolveNodeOtaPaths(node);
                  const activePath = getEffectivePath(node);
                  const activePathAvailable = activePath === 'direct' ? paths.direct : paths.mesh;
                  const verLabel = node.version && node.version !== 'unknown'
                    ? (node.version.startsWith('v') ? node.version : `v${node.version}`)
                    : 'v1.0.86';

                  return (
                    <React.Fragment key={node.id}>
                    <tr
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
                            {(() => {
                              const otaSource = mqttCloudService.getNodeOtaSource(node.id);
                              if (otaSource === 'direct') {
                                return (
                                  <div className="mt-1">
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                                      <Wifi className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                                      <span>{lang === 'uk' ? 'Оновлено через Wi-Fi (прямо)' : 'Updated via Wi-Fi (direct)'}</span>
                                    </span>
                                  </div>
                                );
                              }
                              if (otaSource === 'mesh') {
                                return (
                                  <div className="mt-1">
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-blue-500/15 text-blue-400 border border-blue-500/30">
                                      <Radio className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                                      <span>{lang === 'uk' ? 'Оновлено через Хаб (ESP-NOW)' : 'Updated via Hub (ESP-NOW)'}</span>
                                    </span>
                                  </div>
                                );
                              }
                              return (
                                <div className="mt-1">
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-500/15 text-slate-400 border border-slate-500/25">
                                    <span>{lang === 'uk' ? 'Не оновлювався' : 'Not updated yet'}</span>
                                  </span>
                                </div>
                              );
                            })()}
                            {renderLastOtaStatusChip(
                              mqttCloudService.getLastTargetOtaStatus('node', node.id),
                              lang,
                              isDark
                            )}
                            {(() => {
                              const lastAttemptText = formatLastAttempt(
                                otaAttemptHistory.getAttempt(`node_${node.id}`),
                                lang
                              );
                              if (!lastAttemptText) return null;
                              return (
                                <div className="text-[11px] text-slate-400 mt-0.5 leading-snug">
                                  {lastAttemptText}
                                </div>
                              );
                            })()}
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
                            {node.isLegacyNoOta ? (
                              <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-400 border border-amber-500/40 font-semibold">
                                USB ({verLabel})
                              </span>
                            ) : !node.online ? (
                              <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-700/50 text-slate-300">
                                {!paths.direct && !paths.mesh
                                  ? tp.noPathAvailable
                                  : node.version !== 'unknown'
                                  ? lang === 'uk'
                                    ? `Офлайн, остання відома версія v${node.version}`
                                    : `Offline, last known version v${node.version}`
                                  : t.nodeOffline}
                              </span>
                            ) : node.isCurrentKnownBad ? (
                              <span className="text-[10px] px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300 border border-rose-500/40 flex items-center gap-1 font-bold">
                                <ShieldAlert className="w-3 h-3 text-rose-400" />
                                <span>{t.knownBadCurrentBadge}</span>
                              </span>
                            ) : node.isLatestKnownBad ? (
                              <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/40 font-semibold">
                                {t.knownBadLatestBadge}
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
                          {node.previousVersion && !node.isLegacyNoOta && (
                            <div className="text-[10px] font-mono text-amber-400/90">
                              {t.rollbackCurrentLabel}: v{node.version.replace(/^v/i, '')} → {t.rollbackPreviousLabel}: v{node.previousVersion.replace(/^v/i, '')}
                            </div>
                          )}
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
                        <div className="inline-flex flex-col items-end gap-1">
                          {node.isLegacyNoOta ? (
                            <button
                              type="button"
                              onClick={() => onNavigateToUsb?.()}
                              disabled={!onNavigateToUsb}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-default"
                            >
                              <Usb className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                              <span>{tp.goToBoardsUsb}</span>
                            </button>
                          ) : (
                            <>
                              <button
                                type="button"
                                disabled={
                                  isCmdBlocked ||
                                  !node.imageKey ||
                                  node.isUpToDate ||
                                  !activePathAvailable ||
                                  isOtaInProgress ||
                                  isSubmitting ||
                                  !mqttCloudService.isConfigComplete() ||
                                  (mqttCloudService.connectionState === 'connected' && !mqttCloudService.allowOta)
                                }
                                onClick={() => {
                                  if (isCmdBlocked) return;
                                  setSelectedNodeForOta(node);
                                }}
                                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                                  isNodeUpdating || isQueued
                                    ? 'bg-cyan-600 text-white animate-pulse'
                                    : !isCmdBlocked &&
                                      node.hasUpdate &&
                                      activePathAvailable &&
                                      mqttCloudService.isConfigComplete() &&
                                      !(mqttCloudService.connectionState === 'connected' && !mqttCloudService.allowOta)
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
                              <button
                                type="button"
                                disabled={
                                  isCmdBlocked ||
                                  !paths.direct ||
                                  !node.imageKey ||
                                  isOtaInProgress ||
                                  isSubmitting ||
                                  forcingDirectNodeId === node.id ||
                                  !mqttCloudService.isConfigComplete() ||
                                  (mqttCloudService.connectionState === 'connected' && !mqttCloudService.allowOta)
                                }
                                onClick={() => handleForceDirectWifiOta(node)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-emerald-500/35 bg-emerald-500/10 hover:bg-emerald-500/20 text-[11px] font-semibold text-emerald-400 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                              >
                                {forcingDirectNodeId === node.id ? (
                                  <Loader2 className="w-3 h-3 animate-spin" />
                                ) : (
                                  <Wifi className="w-3 h-3" />
                                )}
                                <span>{lang === 'uk' ? 'Примусово оновити через Wi-Fi' : 'Force update via Wi-Fi'}</span>
                              </button>
                              {node.previousVersion && node.previousVersion !== node.version.replace(/^v/i, '') && (
                                <button
                                  type="button"
                                  disabled={
                                    isCmdBlocked ||
                                    !paths.mesh ||
                                    !node.imageKey ||
                                    isOtaInProgress ||
                                    isSubmitting ||
                                    isRollingBack ||
                                    !mqttCloudService.isConfigComplete() ||
                                    (mqttCloudService.connectionState === 'connected' && !mqttCloudService.allowOta)
                                  }
                                  onClick={() =>
                                    setRollbackTarget({
                                      isHub: false,
                                      nodeId: node.id,
                                      name: node.name,
                                      currentVersion: node.version,
                                      previousVersion: node.previousVersion!,
                                    })
                                  }
                                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                                    node.isCurrentKnownBad
                                      ? 'border-rose-500/60 bg-rose-500/20 hover:bg-rose-500/30 text-rose-300'
                                      : 'border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 text-amber-400'
                                  }`}
                                >
                                  <RotateCcw className="w-3 h-3" />
                                  <span>{t.rollbackBtn}</span>
                                </button>
                              )}
                            </>
                          )}
                          {isCmdBlocked ? (
                            <span className={`text-[11px] max-w-[260px] text-right leading-snug ${isCmdSubBlocked ? 'text-rose-400' : 'text-amber-400'}`}>
                              {cmdBlockMessage}
                            </span>
                          ) : node.isLegacyNoOta ? null : !paths.direct && !paths.mesh ? (
                            <span className="text-[11px] text-amber-400 max-w-[240px] text-right leading-snug">
                              {tp.noPathAvailable}
                            </span>
                          ) : !node.imageKey ? (
                            <span className="text-[11px] opacity-70 max-w-[230px] text-right leading-snug">
                              {lang === 'uk' ? 'Невідомий тип прошивки' : 'Unknown firmware key'}
                            </span>
                          ) : node.hasUpdate && !mqttCloudService.isConfigComplete() ? (
                            <span className="text-[11px] text-amber-400 max-w-[230px] text-right leading-snug">
                              {lang === 'uk' ? 'Налаштуйте хмару MQTT' : 'Configure MQTT Cloud'}
                            </span>
                          ) : node.hasUpdate &&
                            mqttCloudService.connectionState === 'connected' &&
                            !mqttCloudService.allowOta ? (
                            <span className="text-[11px] text-amber-400 max-w-[230px] text-right leading-snug">
                              {t.allowOtaDisabledHint}
                            </span>
                          ) : node.hasUpdate && isOtaInProgress ? (
                            <span className="text-[11px] opacity-70 max-w-[230px] text-right leading-snug">
                              {lang === 'uk' ? 'Триває інше оновлення' : 'Another update in progress'}
                            </span>
                          ) : node.hasUpdate && mqttCloudService.ctrlState !== 'connected' ? (
                            <span className="text-[11px] opacity-70 max-w-[230px] text-right leading-snug">
                              {mqttCloudService.getControlStatusLabel(lang === 'uk')}
                            </span>
                          ) : null}

                          {node.id >= 2 && node.id <= 10 && mqttCloudService.isConfigComplete() && (
                            <div className="pt-1 flex flex-col items-end gap-1">
                              {confirmRebootNodeId !== node.id ? (
                                <button
                                  type="button"
                                  disabled={isCmdBlocked || rebootingNodeId === node.id}
                                  onClick={() => {
                                    if (isCmdBlocked) return;
                                    setConfirmRebootNodeId(node.id);
                                  }}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-amber-500/35 bg-amber-500/10 hover:bg-amber-500/20 text-[11px] font-semibold text-amber-400 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                                >
                                  <RotateCcw className="w-3 h-3" />
                                  <span>{lang === 'uk' ? 'Перезавантажити вузол' : 'Reboot node'}</span>
                                </button>
                              ) : (
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    disabled={rebootingNodeId === node.id}
                                    onClick={() => handleRebootNode(node.id)}
                                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-600 hover:bg-amber-500 text-[11px] font-bold text-white disabled:opacity-50 cursor-pointer"
                                  >
                                    <RotateCcw className={`w-3 h-3 ${rebootingNodeId === node.id ? 'animate-spin' : ''}`} />
                                    <span>{lang === 'uk' ? 'Підтвердити' : 'Confirm'}</span>
                                  </button>
                                  <button
                                    type="button"
                                    disabled={rebootingNodeId === node.id}
                                    onClick={() => setConfirmRebootNodeId(null)}
                                    className="px-2 py-1 rounded-lg bg-slate-700/70 hover:bg-slate-600 text-[11px] font-semibold text-slate-200 cursor-pointer"
                                  >
                                    {lang === 'uk' ? 'Скасувати' : 'Cancel'}
                                  </button>
                                </div>
                              )}
                              {rebootNodeMsg[node.id] && (
                                <span
                                  className={`text-[11px] max-w-[230px] text-right leading-snug ${
                                    rebootNodeMsg[node.id].ok ? 'text-emerald-400' : 'text-amber-400'
                                  }`}
                                >
                                  {rebootNodeMsg[node.id].text}
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      </td>
                    </tr>
                    {/* Dedicated OTA Path Selection or Legacy USB Card */}
                    <tr
                      className={
                        isDark ? 'bg-slate-950/35 border-b border-slate-800/60' : 'bg-slate-50/70 border-b border-slate-200/80'
                      }
                    >
                      <td colSpan={6} className="px-4 py-3">
                        {node.isLegacyNoOta ? (
                          <div
                            className={`rounded-xl border p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                              isDark
                                ? 'bg-amber-950/35 border-amber-500/45 text-amber-100'
                                : 'bg-amber-50 border-amber-300 text-amber-950'
                            }`}
                          >
                            <div className="flex items-start gap-2.5 min-w-0">
                              <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" aria-hidden="true" />
                              <div className="space-y-0.5 text-xs leading-snug">
                                <div className="font-bold">
                                  {tp.legacyCardTitle.replace('{ver}', verLabel)}
                                </div>
                                <div className="opacity-90">
                                  {tp.legacyCardBody.replace('{ver}', verLabel)}
                                </div>
                              </div>
                            </div>
                            {onNavigateToUsb && (
                              <button
                                type="button"
                                onClick={onNavigateToUsb}
                                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                              >
                                <Usb className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                <span>{tp.goToBoardsUsb}</span>
                              </button>
                            )}
                          </div>
                        ) : (
                          <div className="space-y-2">
                            <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                              <button
                                type="button"
                                disabled={!paths.direct}
                                onClick={() =>
                                  setSelectedOtaPathByNode((prev) => ({
                                    ...prev,
                                    [node.id]: 'direct',
                                  }))
                                }
                                className={`flex-1 flex items-start sm:items-center justify-between gap-2 px-3 py-2 rounded-xl border text-left text-xs transition-colors ${
                                  activePath === 'direct' && paths.direct
                                    ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-700 dark:text-emerald-200 font-semibold cursor-pointer'
                                    : paths.direct
                                    ? isDark
                                      ? 'border-slate-700 bg-slate-900/60 text-slate-200 hover:bg-slate-800/80 cursor-pointer'
                                      : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50 cursor-pointer'
                                    : isDark
                                    ? 'border-amber-500/35 bg-amber-950/20 text-amber-300/90 opacity-80 cursor-not-allowed'
                                    : 'border-amber-300 bg-amber-50/70 text-amber-900 opacity-90 cursor-not-allowed'
                                }`}
                              >
                                <span className="inline-flex items-center gap-1.5 font-semibold">
                                  <Wifi className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                  <span>{tp.directOption}</span>
                                </span>
                                <span className="text-[11px] opacity-90 text-right">
                                  {formatPathReason(paths.directReason)}
                                </span>
                              </button>

                              <button
                                type="button"
                                disabled={!paths.mesh}
                                onClick={() =>
                                  setSelectedOtaPathByNode((prev) => ({
                                    ...prev,
                                    [node.id]: 'mesh',
                                  }))
                                }
                                className={`flex-1 flex items-start sm:items-center justify-between gap-2 px-3 py-2 rounded-xl border text-left text-xs transition-colors ${
                                  activePath === 'mesh' && paths.mesh
                                    ? 'border-cyan-500/60 bg-cyan-500/15 text-cyan-700 dark:text-cyan-200 font-semibold cursor-pointer'
                                    : paths.mesh
                                    ? isDark
                                      ? 'border-slate-700 bg-slate-900/60 text-slate-200 hover:bg-slate-800/80 cursor-pointer'
                                      : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50 cursor-pointer'
                                    : isDark
                                    ? 'border-amber-500/35 bg-amber-950/20 text-amber-300/90 opacity-80 cursor-not-allowed'
                                    : 'border-amber-300 bg-amber-50/70 text-amber-900 opacity-90 cursor-not-allowed'
                                }`}
                              >
                                <span className="inline-flex items-center gap-1.5 font-semibold">
                                  <Radio className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                  <span>{tp.meshOption}</span>
                                </span>
                                <span className="text-[11px] opacity-90 text-right">
                                  {formatPathReason(paths.meshReason)}
                                </span>
                              </button>
                            </div>
                            <div className="text-[11px] opacity-70">{tp.modeHint}</div>
                          </div>
                        )}
                      </td>
                    </tr>
                    </React.Fragment>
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

            <div className="flex flex-col gap-1.5 text-xs font-mono p-2 rounded-lg bg-slate-950/40">
              <div className="flex items-center justify-between">
                <span className="opacity-70">{selectedNodeForOta.imageKey}</span>
                <span className="font-bold text-cyan-400">
                  v{selectedNodeForOta.version} → v{selectedNodeForOta.latestVer}
                </span>
              </div>
              <div className="flex items-center justify-between font-sans text-[11px]">
                <span className="opacity-70">{tp.selectedPathLabel}</span>
                <span className="font-semibold text-emerald-400">
                  {getEffectivePath(selectedNodeForOta) === 'direct' ? tp.directOption : tp.meshOption}
                </span>
              </div>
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
                onClick={() => {
                  const target = selectedNodeForOta;
                  const chosenPath = getEffectivePath(target);
                  setSelectedNodeForOta(null);
                  if (mqttCloudService.ctrlState !== 'connected') {
                    mqttCloudService.openControlAuthModal(
                      () => executeSingleNodeUpdate(target, chosenPath),
                      lang === 'uk'
                        ? `Оновлення вузла #${target.id} (${target.name})`
                        : `Update node #${target.id} (${target.name})`
                    );
                  } else {
                    void executeSingleNodeUpdate(target, chosenPath);
                  }
                }}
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
                  const targetHub = hubRow;
                  const uk = lang === 'uk';
                  setConfirmHubOtaOpen(false);
                  const targetBlock = mqttCloudService.getCommandTargetBlockError(uk);
                  if (targetBlock) {
                    mqttCloudService.setUnifiedOtaError('hub', 1, targetBlock.code, targetHub.name);
                    setHubOtaNotice(targetBlock.message);
                    return;
                  }
                  const doHubOta = () => {
                    mqttCloudService.startOptimisticOta('hub', 1, targetHub.latestVer, targetHub.name);
                    const sent = mqttCloudService.publishOtaUpdate();
                    if (!sent) {
                      if (mqttCloudService.ctrlState !== 'connected') {
                        mqttCloudService.openControlAuthModal(
                          doHubOta,
                          uk ? 'Оновлення прошивки хаба' : 'Hub firmware update'
                        );
                        return;
                      }
                      const block = mqttCloudService.getCommandTargetBlockError(uk);
                      const errCode = block?.code || (mqttCloudService.allowOta ? 'hub_offline' : 'disabled');
                      mqttCloudService.setUnifiedOtaError('hub', 1, errCode, targetHub.name);
                      setHubOtaNotice(block?.message || formatOtaErrorWithCode(errCode, uk));
                      return;
                    }
                    setHubOtaNotice(
                      uk
                        ? 'Команду віддаленого OTA надіслано на Хаб по MQTT.'
                        : 'Remote OTA command sent to Hub via MQTT.'
                    );
                  };
                  if (mqttCloudService.ctrlState !== 'connected') {
                    mqttCloudService.openControlAuthModal(
                      doHubOta,
                      uk ? 'Оновлення прошивки хаба' : 'Hub firmware update'
                    );
                  } else {
                    doHubOta();
                  }
                }}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-cyan-600 hover:bg-cyan-500 text-white transition-colors cursor-pointer shadow-md"
              >
                {t.nodeOtaConfirmBtn}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modal for Firmware Rollback */}
      {rollbackTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-in fade-in duration-150">
          <div className={`w-full max-w-md rounded-2xl border p-6 space-y-4 shadow-2xl ${cardClass}`}>
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-500/20 text-amber-400 flex items-center justify-center shrink-0">
                <RotateCcw className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-base font-bold">{t.rollbackConfirmTitle}</h3>
                <p className="text-xs opacity-75">{rollbackTarget.name}</p>
              </div>
            </div>
            <p className="text-xs leading-relaxed opacity-85">
              {t.rollbackConfirmBody}
            </p>
            <div className="flex items-center justify-between text-xs font-mono p-2.5 rounded-lg bg-slate-950/40">
              <span className="opacity-75">{t.rollbackCurrentLabel}: v{rollbackTarget.currentVersion.replace(/^v/i, '')}</span>
              <span className="font-bold text-amber-400">
                → {t.rollbackPreviousLabel}: v{rollbackTarget.previousVersion.replace(/^v/i, '')}
              </span>
            </div>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setRollbackTarget(null)}
                className="px-4 py-2 rounded-xl text-xs font-semibold hover:bg-slate-800 transition-colors cursor-pointer"
              >
                {t.nodeOtaCancelBtn}
              </button>
              <button
                type="button"
                disabled={isRollingBack}
                onClick={() => {
                  const target = rollbackTarget;
                  setRollbackTarget(null);
                  executeRollback(target);
                }}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-amber-600 hover:bg-amber-500 text-white transition-colors cursor-pointer shadow-md disabled:opacity-60"
              >
                {t.rollbackConfirmBtn}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
