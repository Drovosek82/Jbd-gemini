import React, { useEffect, useState } from 'react';
import { Loader2, CheckCircle2, XCircle, X, Clock } from 'lucide-react';
import { mqttCloudService, MqttNodeOtaStatus } from '../lib/mqttCloudService';
import { esp32WifiService } from '../lib/esp32WifiService';
import { langManager } from '../lib/i18n';
import { getFriendlyError } from '../lib/friendlyErrors';

export function formatOtaError(err: string | undefined, lang: 'uk' | 'en'): string {
  const code = (err || '').trim();
  if (!code) return lang === 'uk' ? 'Невідома помилка' : 'Unknown error';
  const uk = lang === 'uk';

  const map: Record<string, string> = {
    already_latest: uk ? 'Вузол уже має найновішу версію прошивки' : 'Node is already on the latest version',
    disabled: uk ? 'Віддалене OTA вимкнено на хабі (увімкніть allowOta)' : 'Remote OTA is disabled on Hub (enable allowOta)',
    ota_in_progress: uk ? 'Інше оновлення OTA вже виконується на хабі' : 'Another OTA update is already in progress on Hub',
    hub_offline: uk ? 'Хаб не підключений до Wi-Fi або MQTT' : 'Hub is offline from Wi-Fi or MQTT',
    invalid_node: uk ? 'Невірний номер вузла' : 'Invalid node ID',
    hub_battery_update_with_hub: uk
      ? 'Це батарея хаба, оновлюється разом із хабом'
      : 'This is the Hub battery; it updates together with the Hub',
    node_offline: uk ? 'Вузол зараз офлайн' : 'Target node is offline',
    unknown_image_key: uk ? 'Невідомий тип прошивки вузла (оновіть вузол вручну)' : 'Unknown node firmware imageKey (update manually once)',
    manifest_https_begin_failed: uk ? 'Хаб не зміг відкрити запит до manifest.json' : 'Hub failed to start HTTPS request for manifest.json',
    manifest_json_error: uk ? 'Помилка розбору manifest.json' : 'Failed to parse manifest.json',
    firmware_https_begin_failed: uk ? 'Хаб не зміг відкрити завантаження .bin прошивки' : 'Hub failed to start firmware HTTPS download',
    invalid_firmware_size: uk ? 'Некоректний розмір файлу прошивки' : 'Invalid firmware file size',
    size_mismatch: uk ? 'Розмір завантаженого файлу не збігається з manifest.json' : 'Downloaded firmware size mismatch',
    out_of_psram: uk ? 'Недостатньо вільної PSRAM на хабі для буфера прошивки' : 'Not enough free PSRAM on Hub for firmware buffer',
    download_truncated: uk ? 'Завантаження прошивки на хаб обірвалося' : 'Firmware download to Hub was truncated',
    md5_mismatch: uk ? 'Контрольна сума MD5 не збігається' : 'Firmware MD5 checksum mismatch',
    node_timeout: uk ? 'Вузол не відповів на запит OTA за 20 с (перевірте дальність до хаба)' : 'Node did not respond to OTA request within 20s',
    progress_timeout: uk ? 'Немає прогресу від вузла понад 60 с' : 'No OTA progress from node for 60s',
    reboot_timeout: uk ? 'Вузол не повернувся в мережу з новою версією за 3 хв' : 'Node did not reconnect with new version within 3 min',
    total_timeout: uk ? 'Перевищено загальний ліміт часу OTA (10 хв)' : 'Total OTA timeout exceeded (10 min)',
  };

  if (/це батарея хаба|hub battery/i.test(code)) {
    return map.hub_battery_update_with_hub;
  }
  if (map[code]) return `${map[code]} (${code})`;
  if (code.startsWith('manifest_http_')) {
    const c = code.replace('manifest_http_', '');
    return uk ? `Помилка HTTP ${c} при читанні manifest.json` : `HTTP ${c} while fetching manifest.json`;
  }
  if (code.startsWith('firmware_http_')) {
    const c = code.replace('firmware_http_', '');
    return uk ? `Помилка HTTP ${c} при завантаженні прошивки` : `HTTP ${c} while downloading firmware`;
  }
  return code;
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
      return uk ? 'Вузол підключається до тимчасової Wi-Fi точки Хаба...' : 'Node is connecting to Hub temporary Wi-Fi AP...';
    case 'downloading':
      return uk
        ? `Завантаження прошивки у вузол (${status.percent || 0}%)`
        : `Uploading firmware to Node (${status.percent || 0}%)`;
    case 'verifying':
      return uk ? 'Перевірка цілісності MD5 та флеш-пам’яті...' : 'Verifying MD5 and flash partition integrity...';
    case 'rebooting':
      return uk ? 'Перезавантаження вузла з новою прошивкою...' : 'Node is rebooting with new firmware...';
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

interface HubOtaStatusBannerProps {
  /** Only show banner when active (or recently finished and not dismissed). */
  filterNodeId?: number;
  className?: string;
}

export const HubOtaStatusBanner: React.FC<HubOtaStatusBannerProps> = ({
  filterNodeId,
  className = '',
}) => {
  const [, setTick] = useState(0);

  useEffect(() => {
    const bump = () => setTick((v) => v + 1);
    const u1 = mqttCloudService.subscribe(bump);
    const u2 = esp32WifiService.subscribe(bump);
    const u3 = langManager.subscribe(bump);
    return () => {
      u1();
      u2();
      u3();
    };
  }, []);

  const lang = langManager.lang;
  const uk = lang === 'uk';

  // Prefer MQTT nodeOtaStatus if fresher, else local Wi-Fi Hub nodeOtaStatus
  const mqttNode = mqttCloudService.nodeOtaStatus;
  const wifiNode = esp32WifiService.nodeOtaStatus;
  const nodeOta: MqttNodeOtaStatus | null =
    mqttNode && (!wifiNode || mqttNode.updatedAt >= wifiNode.updatedAt) ? mqttNode : wifiNode;

  const isNodeVisible =
    nodeOta !== null &&
    nodeOta.node > 0 &&
    nodeOta.state !== 'idle' &&
    (!filterNodeId || nodeOta.node === filterNodeId);

  const nodeFinished = isNodeVisible && (nodeOta.state === 'ok' || nodeOta.state === 'error');
  const nodeSig = isNodeVisible
    ? `node:${nodeOta.node}:${nodeOta.state}:${nodeOta.error || ''}:${nodeOta.version || ''}`
    : '';
  const showNode =
    isNodeVisible &&
    !(nodeFinished && nodeSig === mqttCloudService.dismissedNodeOtaSig) &&
    (nodeOta.active !== false || nodeFinished) &&
    Date.now() - nodeOta.updatedAt < 660000;

  // Hub self-OTA
  const useMqttHub = mqttCloudService.connectionState === 'connected';
  const hubState = useMqttHub ? mqttCloudService.otaState : esp32WifiService.hubOtaState;
  const hubMsg = useMqttHub ? mqttCloudService.otaMessage : esp32WifiService.hubOtaMessage;
  const hubPct = useMqttHub ? mqttCloudService.otaPercent : esp32WifiService.hubOtaPercent;
  const hubVisible = hubState === 'downloading' || hubState === 'error' || hubState === 'success';
  const hubFinished = hubState === 'error' || hubState === 'success';
  const hubSig = `hub:${hubState}:${hubMsg}`;
  const showHub =
    !filterNodeId &&
    hubVisible &&
    !(hubFinished && hubSig === mqttCloudService.dismissedHubOtaSig);

  if (!showNode && !showHub) return null;

  const steps = uk
    ? ['1. Хаб (GitHub)', '2. Wi-Fi з’єднання', '3. Запис у вузол', '4. Перезапуск']
    : ['1. Hub (GitHub)', '2. Wi-Fi link', '3. Node flash', '4. Reboot'];

  if (showNode && nodeOta) {
    const isErr = nodeOta.state === 'error';
    const isOk = nodeOta.state === 'ok';
    const stepIdx = getNodeOtaStepIndex(nodeOta.state);
    const pct =
      nodeOta.state === 'verifying' || nodeOta.state === 'rebooting' || isOk
        ? 100
        : Math.max(0, Math.min(100, nodeOta.percent || 0));

    return (
      <div
        role="status"
        className={`rounded-2xl border p-3.5 sm:p-4 space-y-2.5 ${className}`}
        style={{
          backgroundColor: isErr
            ? 'rgba(244, 63, 94, 0.10)'
            : isOk
            ? 'rgba(52, 211, 153, 0.10)'
            : 'rgba(34, 211, 238, 0.10)',
          borderColor: isErr
            ? 'rgba(244, 63, 94, 0.45)'
            : isOk
            ? 'rgba(52, 211, 153, 0.45)'
            : 'rgba(34, 211, 238, 0.45)',
        }}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0 flex-wrap">
            {isErr ? (
              <XCircle className="w-4 h-4 text-rose-400 shrink-0" />
            ) : isOk ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <Loader2 className="w-4 h-4 text-cyan-400 animate-spin shrink-0" />
            )}
            <span
              className="text-xs sm:text-sm font-bold"
              style={{
                color: isErr ? '#fb7185' : isOk ? 'var(--accent-emerald)' : 'var(--accent-cyan)',
              }}
            >
              {uk ? `OTA через хаб · Вузол #${nodeOta.node}` : `Hub OTA · Node #${nodeOta.node}`}
            </span>
            {nodeOta.version && (
              <span className="text-[11px] font-mono px-1.5 py-0.5 rounded border border-cyan-500/30 bg-cyan-500/15 text-cyan-300">
                v{nodeOta.version}
              </span>
            )}
            {typeof nodeOta.elapsedSec === 'number' && nodeOta.elapsedSec > 0 && (
              <span className="inline-flex items-center gap-1 text-[11px] font-mono text-slate-400">
                <Clock className="w-3 h-3" />
                {nodeOta.elapsedSec}{uk ? ' с' : 's'}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {!nodeFinished && (
              <span className="text-xs font-mono font-bold text-cyan-300">{pct}%</span>
            )}
            {nodeFinished && (
              <button
                type="button"
                aria-label={uk ? 'Закрити' : 'Dismiss'}
                onClick={() => {
                  mqttCloudService.dismissedNodeOtaSig = nodeSig;
                  setTick((v) => v + 1);
                }}
                className="p-1 rounded-lg hover:bg-white/10 text-slate-400 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        <p className="text-xs sm:text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
          {formatNodeOtaStage(nodeOta, lang)}
        </p>

        {isErr && (() => {
          const hint = getFriendlyError({
            domain: 'ota',
            errorCode: nodeOta.error,
            rawError: nodeOta.error,
            lang,
          });
          return (
            <p className="text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
              <strong style={{ color: 'var(--text-primary)' }}>{uk ? 'Що робити: ' : 'What to do: '}</strong>
              {hint.whatToDo}
            </p>
          );
        })()}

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
                        ? '#22d3ee'
                        : 'rgba(148, 163, 184, 0.25)',
                    }}
                  />
                  <div
                    className="text-[10px] truncate"
                    style={{
                      color: done
                        ? 'var(--accent-emerald)'
                        : current
                        ? 'var(--accent-cyan)'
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

        {!nodeFinished && (
          <div className="w-full h-2 rounded-full bg-slate-800/70 overflow-hidden">
            <div
              className="h-2 rounded-full bg-cyan-400 transition-all duration-300"
              style={{ width: `${Math.max(5, pct)}%` }}
            />
          </div>
        )}
      </div>
    );
  }

  // Render Hub self-OTA status
  const isErr = hubState === 'error';
  const isOk = hubState === 'success';
  const pct = isOk ? 100 : Math.max(0, Math.min(100, hubPct || 0));

  return (
    <div
      role="status"
      className={`rounded-2xl border p-3.5 sm:p-4 space-y-2 ${className}`}
      style={{
        backgroundColor: isErr
          ? 'rgba(244, 63, 94, 0.10)'
          : isOk
          ? 'rgba(52, 211, 153, 0.10)'
          : 'rgba(251, 191, 36, 0.10)',
        borderColor: isErr
          ? 'rgba(244, 63, 94, 0.45)'
          : isOk
          ? 'rgba(52, 211, 153, 0.45)'
          : 'rgba(251, 191, 36, 0.45)',
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {isErr ? (
            <XCircle className="w-4 h-4 text-rose-400 shrink-0" />
          ) : isOk ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          ) : (
            <Loader2 className="w-4 h-4 text-amber-400 animate-spin shrink-0" />
          )}
          <span
            className="text-xs sm:text-sm font-bold"
            style={{
              color: isErr ? '#fb7185' : isOk ? 'var(--accent-emerald)' : 'var(--accent-amber)',
            }}
          >
            {uk ? 'OTA самого хаба' : 'Hub Firmware OTA'} · {formatHubOtaStateLabel(hubState, lang)}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {!hubFinished && pct > 0 && (
            <span className="text-xs font-mono font-bold text-amber-300">{pct}%</span>
          )}
          {hubFinished && (
            <button
              type="button"
              aria-label={uk ? 'Закрити' : 'Dismiss'}
              onClick={() => {
                mqttCloudService.dismissedHubOtaSig = hubSig;
                setTick((v) => v + 1);
              }}
              className="p-1 rounded-lg hover:bg-white/10 text-slate-400 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {hubMsg && (
        <p className="text-xs sm:text-sm" style={{ color: 'var(--text-primary)' }}>
          {hubMsg}
        </p>
      )}

      {isErr && (() => {
        const hint = getFriendlyError({
          domain: 'ota',
          rawError: hubMsg,
          lang,
        });
        return (
          <p className="text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
            <strong style={{ color: 'var(--text-primary)' }}>{uk ? 'Що робити: ' : 'What to do: '}</strong>
            {hint.whatToDo}
          </p>
        );
      })()}

      {!hubFinished && (
        <div className="w-full h-2 rounded-full bg-slate-800/70 overflow-hidden">
          <div
            className="h-2 rounded-full bg-amber-400 transition-all duration-300"
            style={{ width: `${Math.max(5, pct)}%` }}
          />
        </div>
      )}
    </div>
  );
};
