import React, { useEffect, useState } from 'react';
import {
  Loader2,
  CheckCircle2,
  XCircle,
  X,
  Clock,
  AlertTriangle,
  Copy,
  Check,
  RefreshCw,
  RotateCcw,
} from 'lucide-react';
import {
  mqttCloudService,
  MqttNodeOtaStatus,
  UnifiedOtaStatus,
  isUnifiedOtaActivePhase,
  normalizeUnifiedOtaPhase,
  sanitizeMqttPrefix,
} from '../lib/mqttCloudService';
import { esp32WifiService, getBatteryDisplayName } from '../lib/esp32WifiService';
import { langManager } from '../lib/i18n';
import { getFriendlyError } from '../lib/friendlyErrors';
import { otaAttemptHistory } from '../lib/otaAttemptHistory';

export function formatOtaBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

export function formatOtaError(
  err: string | undefined,
  lang: 'uk' | 'en',
  cmdTopic?: string | null
): string {
  const code = (err || '').trim();
  if (!code) return lang === 'uk' ? 'Невідома помилка' : 'Unknown error';
  const info = getFriendlyError({
    domain: 'ota',
    errorCode: code,
    rawError: code,
    cmdTopic,
    lang,
  });
  return `${info.title} (${code})`;
}

export function formatNodeOtaStage(status: MqttNodeOtaStatus, lang: 'uk' | 'en'): string {
  const uk = lang === 'uk';
  switch (status.state) {
    case 'downloading_hub':
      return uk
        ? `Хаб завантажує прошивку з GitHub у PSRAM (${status.percent || 0}%)`
        : `Hub is downloading firmware from GitHub (${status.percent || 0}%)`;
    case 'accepted':
      return uk ? 'Вузол підтвердив готовність до OTA' : 'Node accepted OTA request';
    case 'connecting':
      return uk
        ? 'Вузол підключається до тимчасової Wi-Fi точки Хаба...'
        : 'Node is connecting to Hub temporary Wi-Fi AP...';
    case 'downloading':
      return uk
        ? `Завантаження прошивки у вузол (${status.percent || 0}%)`
        : `Uploading firmware to Node (${status.percent || 0}%)`;
    case 'verifying':
      return uk
        ? 'Перевірка цілісності MD5 та флеш-пам’яті...'
        : 'Verifying MD5 and flash partition integrity...';
    case 'rebooting':
      return uk
        ? 'Перезавантаження вузла з новою прошивкою...'
        : 'Node is rebooting with new firmware...';
    case 'ok':
      return uk
        ? 'Оновлення завершено успішно! Вузол повернувся в мережу.'
        : 'Update completed! Node returned online with the new version.';
    case 'error':
      return uk
        ? `Помилка: ${formatOtaError(status.error, lang)}`
        : `Error: ${formatOtaError(status.error, lang)}`;
    default:
      return status.state;
  }
}

export function getNodeOtaStepIndex(state: string): number {
  switch (state) {
    case 'downloading_hub':
      return 0;
    case 'accepted':
    case 'connecting':
      return 1;
    case 'downloading':
    case 'verifying':
      return 2;
    case 'rebooting':
    case 'ok':
      return 3;
    default:
      return -1;
  }
}

export function formatHubOtaStateLabel(state: string, lang: 'uk' | 'en'): string {
  const uk = lang === 'uk';
  switch (state) {
    case 'idle':
      return uk ? 'Очікування' : 'Idle';
    case 'downloading':
      return uk ? 'Завантаження прошивки...' : 'Downloading firmware...';
    case 'success':
      return uk ? 'Успішно, перезапуск хаба...' : 'Success, hub rebooting...';
    case 'error':
      return uk ? 'Помилка оновлення' : 'Update error';
    default:
      return state;
  }
}

export function formatUnifiedPhaseLabel(
  status: UnifiedOtaStatus,
  lang: 'uk' | 'en'
): string {
  const uk = lang === 'uk';
  switch (status.phase) {
    case 'manifest':
      return uk
        ? 'Перевірка manifest.json на GitHub...'
        : 'Fetching manifest.json from GitHub...';
    case 'downloading':
      return status.target === 'node'
        ? uk
          ? 'Хаб завантажує прошивку вузла з GitHub у PSRAM...'
          : 'Hub is downloading node firmware from GitHub to PSRAM...'
        : uk
        ? 'Завантаження прошивки з GitHub...'
        : 'Downloading firmware from GitHub...';
    case 'flashing':
      return uk
        ? 'Запис прошивки у флеш-пам’ять...'
        : 'Writing firmware to flash memory...';
    case 'ap_transfer':
      return uk
        ? 'Передача прошивки на вузол через тимчасову Wi-Fi точку Хаба...'
        : 'Transferring firmware to node over Hub temporary Wi-Fi AP...';
    case 'node_flashing':
      return uk
        ? 'Вузол записує прошивку та перевіряє MD5...'
        : 'Node is writing firmware and verifying MD5...';
    case 'rebooting':
      return uk
        ? 'Перезавантаження плати та очікування виходу онлайн...'
        : 'Rebooting board and waiting for it to come back online...';
    case 'done':
      return uk
        ? 'Оновлення завершено! Плата повернулася в мережу з новою версією.'
        : 'Update completed! Board returned online with the new version.';
    case 'error':
      return uk ? 'Помилка під час оновлення' : 'Update failed';
    default:
      return uk ? 'Очікування' : 'Idle';
  }
}

function getUnifiedStepIndex(status: UnifiedOtaStatus): number {
  if (status.target === 'node') {
    switch (status.phase) {
      case 'manifest':
      case 'downloading':
        return 0;
      case 'ap_transfer':
        return 1;
      case 'node_flashing':
      case 'flashing':
        return 2;
      case 'rebooting':
      case 'done':
        return 3;
      default:
        return -1;
    }
  }
  switch (status.phase) {
    case 'manifest':
      return 0;
    case 'downloading':
      return 1;
    case 'flashing':
      return 2;
    case 'rebooting':
    case 'done':
      return 3;
    default:
      return -1;
  }
}

const ACTIVE_OTA_FRESH_MS = 180_000; // 3 minutes
const FINISHED_OTA_FRESH_MS = 120_000; // 2 minutes

function isCandidateFresh(candidate: UnifiedOtaStatus, nowMs: number): boolean {
  if (candidate.phase === 'idle') return false;
  const active = isUnifiedOtaActivePhase(candidate.phase);
  const maxAgeMs = active ? ACTIVE_OTA_FRESH_MS : FINISHED_OTA_FRESH_MS;

  if (!active && !candidate.startedInSession) {
    return false;
  }
  if (nowMs - candidate.updatedAt > maxAgeMs) {
    return false;
  }
  if (candidate.hasValidTs && candidate.ts > 1700000000) {
    const serverAgeMs = Math.max(0, nowMs - candidate.ts * 1000);
    if (serverAgeMs > maxAgeMs) {
      return false;
    }
  }
  return true;
}

function resolveDisplayedUnifiedOta(filterNodeId?: number): UnifiedOtaStatus | null {
  const nowMs = Date.now();
  const mqttUni = mqttCloudService.unifiedOtaStatus;
  const wifiUni = esp32WifiService.wifiOtaStatus;

  let candidate: UnifiedOtaStatus | null = null;
  if (mqttUni && wifiUni) {
    const mqttActive = isUnifiedOtaActivePhase(mqttUni.phase);
    const wifiActive = isUnifiedOtaActivePhase(wifiUni.phase);
    if (mqttActive !== wifiActive) {
      candidate = mqttActive ? mqttUni : wifiUni;
    } else {
      candidate = mqttUni.updatedAt >= wifiUni.updatedAt ? mqttUni : wifiUni;
    }
  } else {
    candidate = mqttUni || wifiUni;
  }

  // Backward-compatible fallback ONLY for active transfers on older firmware
  // (never resurrect finished 'done'/'error' banners from legacy /state payloads)
  if (!candidate) {
    const mqttNode = mqttCloudService.nodeOtaStatus;
    const wifiNode = esp32WifiService.nodeOtaStatus;
    const legacyNode =
      mqttNode && (!wifiNode || mqttNode.updatedAt >= wifiNode.updatedAt)
        ? mqttNode
        : wifiNode;
    if (
      legacyNode &&
      legacyNode.node > 0 &&
      legacyNode.state !== 'idle' &&
      legacyNode.state !== 'ok' &&
      legacyNode.state !== 'error' &&
      !legacyNode.error &&
      nowMs - legacyNode.updatedAt <= ACTIVE_OTA_FRESH_MS
    ) {
      const phase = normalizeUnifiedOtaPhase(undefined, legacyNode.state);
      if (isUnifiedOtaActivePhase(phase)) {
        candidate = {
          target: 'node',
          nodeId: legacyNode.node,
          phase,
          progress: Math.max(0, Math.min(100, legacyNode.percent || 0)),
          bytesDone: 0,
          bytesTotal: 0,
          version: legacyNode.version,
          ts: Math.floor(legacyNode.updatedAt / 1000),
          hasValidTs: false,
          startedInSession: true,
          updatedAt: legacyNode.updatedAt,
          rebootStartedAt: phase === 'rebooting' ? legacyNode.updatedAt : undefined,
          source: mqttNode === legacyNode ? 'mqtt' : 'wifi',
        };
      }
    }
  }

  if (!candidate) {
    const useMqttHub = mqttCloudService.connectionState === 'connected';
    const hubState = useMqttHub ? mqttCloudService.otaState : esp32WifiService.hubOtaState;
    const hubPct = useMqttHub ? mqttCloudService.otaPercent : esp32WifiService.hubOtaPercent;
    const hubUpdatedAt = useMqttHub ? mqttCloudService.lastUpdateMs : esp32WifiService.status.state === 'connected' ? nowMs : 0;
    if (hubState === 'downloading' && hubUpdatedAt > 0 && nowMs - hubUpdatedAt <= ACTIVE_OTA_FRESH_MS) {
      candidate = {
        target: 'hub',
        nodeId: 1,
        phase: 'downloading',
        progress: Math.max(0, Math.min(100, hubPct || 0)),
        bytesDone: 0,
        bytesTotal: 0,
        version: useMqttHub ? mqttCloudService.fwVersion : esp32WifiService.hubVersion,
        ts: Math.floor(hubUpdatedAt / 1000),
        hasValidTs: false,
        startedInSession: true,
        updatedAt: hubUpdatedAt,
        source: useMqttHub ? 'mqtt' : 'wifi',
      };
    }
  }

  if (!candidate) return null;

  const OPTIMISTIC_OTA_TIMEOUT_MS = 15_000;
  if (
    candidate.source === 'optimistic' &&
    isUnifiedOtaActivePhase(candidate.phase) &&
    nowMs - candidate.updatedAt >= OPTIMISTIC_OTA_TIMEOUT_MS
  ) {
    candidate = {
      ...candidate,
      phase: 'error',
      progress: 0,
      error: 'hub_no_response',
      startedInSession: true,
    };
  }

  if (!isCandidateFresh(candidate, nowMs)) return null;
  if (filterNodeId && (candidate.target !== 'node' || candidate.nodeId !== filterNodeId)) {
    return null;
  }

  const sig = `${candidate.target}:${candidate.nodeId}:${candidate.phase}:${candidate.error || ''}:${candidate.version || ''}`;
  if (
    (candidate.phase === 'done' || candidate.phase === 'error') &&
    (sig === mqttCloudService.dismissedUnifiedOtaSig ||
      sig === esp32WifiService.dismissedWifiOtaSig ||
      otaAttemptHistory.isBannerDismissed(sig, candidate.ts || 0))
  ) {
    return null;
  }

  return candidate;
}

interface HubOtaStatusBannerProps {
  filterNodeId?: number;
  queueRemaining?: number;
  onStopQueue?: () => void;
  className?: string;
}

export const HubOtaStatusBanner: React.FC<HubOtaStatusBannerProps> = ({
  filterNodeId,
  queueRemaining = 0,
  onStopQueue,
  className = '',
}) => {
  const [, setTick] = useState(0);
  const [traceCopied, setTraceCopied] = useState(false);
  const [traceRefreshing, setTraceRefreshing] = useState(false);
  const [traceRefreshErr, setTraceRefreshErr] = useState<string | null>(null);
  const [confirmReboot, setConfirmReboot] = useState(false);
  const [rebootSending, setRebootSending] = useState(false);
  const [rebootMsg, setRebootMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    const bump = () => setTick((v) => v + 1);
    const u1 = mqttCloudService.subscribe(bump);
    const u2 = esp32WifiService.subscribe(bump);
    const u3 = langManager.subscribe(bump);
    const u4 = otaAttemptHistory.subscribe(bump);
    return () => {
      u1();
      u2();
      u3();
      u4();
    };
  }, []);

  const status = resolveDisplayedUnifiedOta(filterNodeId);
  const hasBanner = Boolean(status);

  // 1s ticker while any banner is displayed (drives reboot wait timer and 2-min/3-min auto-expiry)
  useEffect(() => {
    if (!hasBanner) return;
    const id = window.setInterval(() => setTick((v) => v + 1), 1000);
    return () => window.clearInterval(id);
  }, [hasBanner]);

  if (!status) return null;

  const lang = langManager.lang;
  const uk = lang === 'uk';

  const isErr = status.phase === 'error';
  const isOk = status.phase === 'done';
  const isRebooting = status.phase === 'rebooting';
  const isFinished = isErr || isOk;

  const rebootElapsedSec =
    isRebooting && status.rebootStartedAt
      ? Math.max(0, Math.floor((Date.now() - status.rebootStartedAt) / 1000))
      : 0;
  const rebootTimedOut = isRebooting && rebootElapsedSec >= 90;

  const pct =
    isRebooting || isOk || status.phase === 'node_flashing'
      ? Math.max(0, Math.min(100, status.progress || 100))
      : Math.max(0, Math.min(100, status.progress || 0));

  const resolvedTargetTitle = (() => {
    if (status.target === 'hub') {
      return uk ? 'Оновлення Хаба (батарея №1)' : 'Hub Update (Battery #1)';
    }
    const found = esp32WifiService.nodesList.find((n) => n.id === status.nodeId);
    const name =
      status.nodeName ||
      (found ? getBatteryDisplayName(status.nodeId, found.name, found.bmsName, uk) : '');
    const suffix = name && !name.includes(`#${status.nodeId}`) ? ` · ${name}` : '';
    return uk
      ? `Оновлення Вузла #${status.nodeId}${suffix}`
      : `Node #${status.nodeId} Update${suffix}`;
  })();

  const steps =
    status.target === 'node'
      ? uk
        ? ['1. На Хаб (GitHub)', '2. Wi-Fi передача', '3. Запис у вузол', '4. Перезапуск']
        : ['1. To Hub (GitHub)', '2. Wi-Fi transfer', '3. Node flash', '4. Reboot']
      : uk
      ? ['1. Manifest', '2. Завантаження', '3. Прошивка', '4. Перезапуск']
      : ['1. Manifest', '2. Download', '3. Flashing', '4. Reboot'];

  const stepIdx = getUnifiedStepIndex(status);
  const accentColor = isErr
    ? '#fb7185'
    : isOk
    ? 'var(--accent-emerald)'
    : rebootTimedOut
    ? '#fbbf24'
    : 'var(--accent-cyan)';

  const handleDismiss = () => {
    mqttCloudService.dismissUnifiedOta();
    setTick((v) => v + 1);
  };

  const handleResetError = () => {
    mqttCloudService.dismissUnifiedOta({ clearRemote: true, clearAttempt: true });
    if (status.source === 'wifi' && esp32WifiService.isConnected()) {
      void fetch(`${esp32WifiService.getBaseUrl()}/api/ota/clear`, {
        method: 'POST',
        headers: esp32WifiService.getHeaders(),
      }).catch(() => {});
    }
    setTick((v) => v + 1);
  };

  return (
    <div
      role="status"
      className={`rounded-2xl border p-4 sm:p-5 space-y-3 transition-all ${className}`}
      style={{
        backgroundColor: isErr
          ? 'rgba(244, 63, 94, 0.10)'
          : isOk
          ? 'rgba(52, 211, 153, 0.10)'
          : rebootTimedOut
          ? 'rgba(245, 158, 11, 0.10)'
          : 'rgba(34, 211, 238, 0.10)',
        borderColor: isErr
          ? 'rgba(244, 63, 94, 0.45)'
          : isOk
          ? 'rgba(52, 211, 153, 0.45)'
          : rebootTimedOut
          ? 'rgba(245, 158, 11, 0.50)'
          : 'rgba(34, 211, 238, 0.45)',
      }}
    >
      {/* Header Row */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0 flex-wrap">
          {isErr ? (
            <XCircle className="w-5 h-5 text-rose-400 shrink-0" />
          ) : isOk ? (
            <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
          ) : rebootTimedOut ? (
            <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0" />
          ) : (
            <Loader2 className="w-5 h-5 text-cyan-400 animate-spin shrink-0" />
          )}

          <span className="text-xs sm:text-sm font-bold" style={{ color: accentColor }}>
            {resolvedTargetTitle}
          </span>

          {(status.version || status.expectedVersion) && (
            <span className="text-[11px] font-mono px-1.5 py-0.5 rounded border border-cyan-500/30 bg-cyan-500/15 text-cyan-300">
              v{status.version || status.expectedVersion}
            </span>
          )}

          {isRebooting && (
            <span
              className={`inline-flex items-center gap-1 text-[11px] font-mono px-1.5 py-0.5 rounded ${
                rebootTimedOut
                  ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                  : 'text-slate-400'
              }`}
            >
              <Clock className="w-3 h-3" />
              {rebootElapsedSec}
              {uk ? ' с / 90 с' : 's / 90s'}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          {!isFinished && (
            <span className="text-xs font-mono font-bold text-cyan-300">
              {status.phase === 'manifest' && pct === 0 ? '...' : `${pct}%`}
              {status.bytesTotal > 0
                ? ` · ${formatOtaBytes(status.bytesDone)} / ${formatOtaBytes(status.bytesTotal)}`
                : status.bytesDone > 0
                ? ` · ${formatOtaBytes(status.bytesDone)}`
                : ''}
            </span>
          )}

          {queueRemaining > 0 && onStopQueue && (
            <>
              <span className="text-xs opacity-75">
                {uk ? 'Черга:' : 'Queue:'} {queueRemaining}{' '}
                {uk ? 'залишилось' : 'left'}
              </span>
              <button
                type="button"
                onClick={onStopQueue}
                className="px-2 py-0.5 rounded text-xs bg-rose-600/30 hover:bg-rose-600/50 text-rose-300 font-semibold cursor-pointer"
              >
                {uk ? 'Зупинити' : 'Stop'}
              </button>
            </>
          )}

          {(isFinished || rebootTimedOut) && (
            <button
              type="button"
              onClick={handleDismiss}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold cursor-pointer"
              style={{ color: 'var(--text-primary)' }}
            >
              <X className="w-3.5 h-3.5" />
              <span>{uk ? 'Закрити' : 'Close'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Stage Description */}
      <p className="text-xs sm:text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
        {formatUnifiedPhaseLabel(status, lang)}
      </p>

      {/* Prominent Error Box with Exact Code & Hint */}
      {isErr && (() => {
        const mqttPrefixLabel = sanitizeMqttPrefix(mqttCloudService.config.prefix) || '<prefix>';
        const selectedCmdTopic = mqttCloudService.getSelectedCmdTopic(mqttPrefixLabel);
        const cmdTopicLabel =
          selectedCmdTopic || `${mqttPrefixLabel}/hubs/${mqttCloudService.selectedHubId || '<hubId>'}/cmd`;
        const hint = getFriendlyError({
          domain: 'ota',
          errorCode: status.error,
          rawError: status.error,
          cmdTopic: cmdTopicLabel,
          lang,
        });
        const traceLines =
          status.trace && status.trace.length > 0
            ? status.trace
            : status.target === 'node' && mqttCloudService.otaTrace.length > 0
            ? mqttCloudService.otaTrace
            : [];
        const traceText = traceLines.join('\n');

        const handleCopyTrace = async () => {
          if (!traceText) return;
          try {
            await navigator.clipboard.writeText(traceText);
            setTraceCopied(true);
            window.setTimeout(() => setTraceCopied(false), 1800);
          } catch {
            // clipboard unavailable in restricted contexts
          }
        };

        const cmdSubBlocked = mqttCloudService.isCmdSubBlocked;
        const cmdSubBlockMsg = cmdSubBlocked ? mqttCloudService.getCmdSubFailedMessage(uk) : undefined;

        const handleRefreshTrace = async () => {
          setTraceRefreshing(true);
          setTraceRefreshErr(null);
          try {
            const res = await mqttCloudService.sendGetOtaTraceCommand(status.nodeId || 0);
            if (!res.ok) {
              setTraceRefreshErr(
                res.error === 'control_not_connected'
                  ? uk
                    ? 'Підключіть акаунт керування MQTT'
                    : 'Connect MQTT control account'
                  : res.error === 'cmd_not_subscribed'
                  ? mqttCloudService.getCmdSubFailedMessage(uk)
                  : res.error || (uk ? 'Помилка запиту лога' : 'Failed to refresh log')
              );
            }
          } finally {
            setTraceRefreshing(false);
          }
        };

        const handleRebootNode = async () => {
          setRebootSending(true);
          setRebootMsg(null);
          try {
            const res = await mqttCloudService.sendRebootNodeCommand(status.nodeId);
            if (res.ok) {
              setConfirmReboot(false);
              setRebootMsg({
                ok: true,
                text: uk ? 'Команду перезавантаження надіслано' : 'Reboot command sent',
              });
            } else {
              setRebootMsg({
                ok: false,
                text:
                  res.error === 'control_not_connected'
                    ? uk
                      ? 'Підключіть акаунт керування MQTT'
                      : 'Connect MQTT control account'
                    : res.error === 'cmd_not_subscribed'
                    ? mqttCloudService.getCmdSubFailedMessage(uk)
                    : res.error || (uk ? 'Помилка команди' : 'Command failed'),
              });
            }
          } finally {
            setRebootSending(false);
          }
        };

        const isNoResponseErr = status.error === 'hub_no_response';
        const noResponseText = uk
          ? `Хаб не відповів на команду оновлення. Перевірте: дозвіл віддаленого оновлення на сторінці хаба, права акаунта керування (публікація в ${cmdTopicLabel}), що хаб онлайн.`
          : `The Hub did not respond to the update command. Check: remote update permission on the Hub page, control account permissions (publish to ${cmdTopicLabel}), and that the Hub is online.`;

        const handleRetryOta = () => {
          const expectedVer = status.expectedVersion || status.version;
          const label = status.target === 'hub'
            ? (uk ? 'Оновлення прошивки хаба' : 'Hub firmware update')
            : (uk ? `Оновлення вузла #${status.nodeId}` : `Node #${status.nodeId} update`);
          const targetBlock = mqttCloudService.getCommandTargetBlockError(uk);
          if (targetBlock) {
            mqttCloudService.setUnifiedOtaError(
              status.target,
              status.nodeId,
              targetBlock.code,
              status.nodeName
            );
            return;
          }
          const doRetry = () => {
            mqttCloudService.startOptimisticOta(status.target, status.nodeId, expectedVer, status.nodeName);
            if (status.target === 'hub') {
              const sent = mqttCloudService.publishOtaUpdate();
              if (!sent) {
                if (mqttCloudService.ctrlState !== 'connected') {
                  mqttCloudService.openControlAuthModal(doRetry, label);
                  return;
                }
                const block = mqttCloudService.getCommandTargetBlockError(uk);
                mqttCloudService.setUnifiedOtaError(
                  'hub',
                  1,
                  block?.code || (mqttCloudService.allowOta ? 'hub_offline' : 'disabled'),
                  status.nodeName
                );
              }
            } else {
              mqttCloudService.sendNodeOtaCommand(status.nodeId).then((res) => {
                if (!res.ok) {
                  if (res.error === 'control_not_connected') {
                    mqttCloudService.openControlAuthModal(doRetry, label);
                    return;
                  }
                  mqttCloudService.setUnifiedOtaError(
                    'node',
                    status.nodeId,
                    res.error || 'node_ota_failed',
                    status.nodeName
                  );
                }
              }).catch((err: any) => {
                mqttCloudService.setUnifiedOtaError(
                  'node',
                  status.nodeId,
                  err?.message || String(err),
                  status.nodeName
                );
              });
            }
          };
          if (mqttCloudService.ctrlState !== 'connected') {
            mqttCloudService.openControlAuthModal(doRetry, label);
          } else {
            doRetry();
          }
        };

        return (
          <div className="rounded-xl border border-rose-500/40 bg-rose-950/30 p-3 space-y-2 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold text-rose-300">{hint.title}</span>
              {status.error && (
                <code className="px-2 py-0.5 rounded bg-rose-500/20 border border-rose-500/35 font-mono text-[11px] text-rose-200">
                  {status.error}
                </code>
              )}
            </div>
            {isNoResponseErr ? (
              <p className="text-rose-100/95 leading-relaxed">{noResponseText}</p>
            ) : (
              <>
                <p className="text-rose-100/90 leading-relaxed">{hint.whatHappened}</p>
                <p className="text-rose-200/90 leading-relaxed">
                  <strong>{uk ? 'Що робити: ' : 'What to do: '}</strong>
                  {hint.whatToDo}
                </p>
              </>
            )}
            {status.message && status.message !== status.error && (
              <div className="rounded-lg bg-black/25 border border-rose-500/25 px-2.5 py-1.5 font-mono text-[11px] text-rose-100/85 break-all">
                {status.message}
              </div>
            )}

            <div className="pt-1 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                {isNoResponseErr && (
                  <button
                    type="button"
                    onClick={handleRetryOta}
                    disabled={cmdSubBlocked}
                    title={cmdSubBlockMsg}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-500/25 hover:bg-rose-500/40 border border-rose-400/45 text-[11px] font-bold text-rose-100 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>{uk ? 'Спробувати ще раз' : 'Try again'}</span>
                  </button>
                )}
                {status.source === 'mqtt' && (
                  <button
                    type="button"
                    onClick={handleRefreshTrace}
                    disabled={traceRefreshing || cmdSubBlocked}
                    title={cmdSubBlockMsg}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-semibold text-rose-100 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                  >
                    <RefreshCw className={`w-3 h-3 ${traceRefreshing ? 'animate-spin' : ''}`} />
                    <span>{uk ? 'Оновити лог' : 'Refresh log'}</span>
                  </button>
                )}
                {status.source === 'mqtt' && status.target === 'node' && status.nodeId >= 2 && status.nodeId <= 10 && (
                  !confirmReboot ? (
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmReboot(true);
                        setRebootMsg(null);
                      }}
                      disabled={rebootSending || cmdSubBlocked}
                      title={cmdSubBlockMsg}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/35 border border-amber-500/40 text-[11px] font-semibold text-amber-200 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>{uk ? 'Перезавантажити вузол' : 'Reboot node'}</span>
                    </button>
                  ) : (
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={handleRebootNode}
                        disabled={rebootSending || cmdSubBlocked}
                        title={cmdSubBlockMsg}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-600 hover:bg-amber-500 text-[11px] font-bold text-white disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                      >
                        <RotateCcw className={`w-3 h-3 ${rebootSending ? 'animate-spin' : ''}`} />
                        <span>{uk ? 'Підтвердити' : 'Confirm'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmReboot(false)}
                        disabled={rebootSending}
                        className="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-semibold text-rose-100 cursor-pointer"
                      >
                        {uk ? 'Скасувати' : 'Cancel'}
                      </button>
                    </div>
                  )
                )}
                <button
                  type="button"
                  onClick={handleResetError}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 border border-white/20 text-[11px] font-semibold text-rose-100 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                  <span>{uk ? 'Скинути / Закрити' : 'Reset / Dismiss'}</span>
                </button>
                {traceRefreshErr && (
                  <span className="text-[11px] text-amber-300">{traceRefreshErr}</span>
                )}
                {rebootMsg && (
                  <span className={`text-[11px] font-medium ${rebootMsg.ok ? 'text-emerald-300' : 'text-amber-300'}`}>
                    {rebootMsg.text}
                  </span>
                )}
              </div>

              {traceLines.length > 0 && (
                <details className="rounded-lg bg-black/30 border border-rose-500/30 p-2">
                  <summary className="cursor-pointer select-none font-semibold text-rose-200 text-[11px]">
                    {uk ? 'Деталі діагностики (Hub OTA log)' : 'Diagnostics details (Hub OTA log)'}
                    <span className="ml-1.5 font-mono opacity-75">({traceLines.length})</span>
                  </summary>
                  <div className="mt-2 space-y-2">
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={handleCopyTrace}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded bg-white/10 hover:bg-white/20 text-[11px] font-semibold text-rose-100 cursor-pointer"
                      >
                        {traceCopied ? <Check className="w-3 h-3 text-emerald-300" /> : <Copy className="w-3 h-3" />}
                        <span>
                          {traceCopied
                            ? uk
                              ? 'Скопійовано'
                              : 'Copied'
                            : uk
                            ? 'Копіювати лог'
                            : 'Copy log'}
                        </span>
                      </button>
                    </div>
                    <pre className="max-h-56 overflow-auto rounded bg-black/40 border border-white/10 p-2 font-mono text-[11px] leading-snug text-rose-100/90 whitespace-pre-wrap break-all">
                      {traceText}
                    </pre>
                  </div>
                </details>
              )}
            </div>
          </div>
        );
      })()}

      {/* Reboot Wait Timeout Warning (>90s) */}
      {rebootTimedOut && (
        <div className="rounded-xl border border-amber-500/45 bg-amber-950/35 p-3 flex items-start gap-2 text-xs text-amber-200 leading-relaxed">
          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <span>
            {uk
              ? 'Плата не вийшла на зв’язок протягом 90 с після перезапуску. Перевірте живлення та Wi-Fi, або закрийте це повідомлення після перевірки статусу.'
              : 'Device did not reconnect within 90 seconds after rebooting. Check power and Wi-Fi, or close this notice once verified.'}
          </span>
        </div>
      )}

      {/* 4-Step Pipeline Indicator */}
      {!isErr && (
        <div className="grid grid-cols-4 gap-1.5 pt-0.5">
          {steps.map((label, i) => {
            const done = isOk || i < stepIdx;
            const current = !isOk && i === stepIdx;
            return (
              <div key={label} className="space-y-1">
                <div
                  className="h-1.5 rounded-full transition-all"
                  style={{
                    backgroundColor: done
                      ? '#34d399'
                      : current
                      ? rebootTimedOut
                        ? '#fbbf24'
                        : '#22d3ee'
                      : 'rgba(148, 163, 184, 0.25)',
                  }}
                />
                <div
                  className="text-[10px] truncate"
                  style={{
                    color: done
                      ? 'var(--accent-emerald)'
                      : current
                      ? rebootTimedOut
                        ? '#fbbf24'
                        : 'var(--accent-cyan)'
                      : 'var(--text-muted)',
                    fontWeight: current ? 700 : 500,
                  }}
                >
                  {label}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Progress Bar */}
      {!isFinished && (
        <div className="w-full h-2.5 rounded-full bg-slate-800/70 overflow-hidden">
          <div
            className={`h-2.5 rounded-full transition-all duration-300 ${
              status.phase === 'manifest' && pct === 0
                ? 'bg-cyan-400/80 animate-pulse'
                : rebootTimedOut
                ? 'bg-amber-400'
                : 'bg-cyan-400'
            }`}
            style={{
              width: `${
                status.phase === 'manifest' && pct === 0 ? 15 : Math.max(4, pct)
              }%`,
            }}
          />
        </div>
      )}
    </div>
  );
};
