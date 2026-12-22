import { bleManager } from './bleManager';
import { esp32WifiService } from './esp32WifiService';
import { mqttCloudService } from './mqttCloudService';
import { currentLimits, isNodeTelemetryLiveValid } from './currentLimits';

const DEFAULT_MQTT_INTERVAL_MS = 10000;
const MQTT_MAX_AGE_MS = Math.round(DEFAULT_MQTT_INTERVAL_MS * 2.5); // 25s
const WIFI_BLE_MAX_AGE_MS = 15000; // 15s

/**
 * Evaluate current-limit overload notifications strictly from live, fresh, non-demo data.
 * Supports standalone BLE, Wi-Fi Hub/Node mesh, and MQTT Cloud Hub mesh.
 */
export function runCurrentLimitCheck(nowMs: number = Date.now()) {
  if (bleManager.isSimulationMode || esp32WifiService.isDemoMode) {
    currentLimits.resetMonitors();
    return;
  }

  const t = bleManager.thresholds;
  const cfg = {
    enabled: t.currentLimitEnabled !== false,
    warnPct: t.currentWarnPct ?? 80,
    warnDurationSec: t.currentWarnDurationSec ?? 10,
    critPct: t.currentCritPct ?? 95,
    critDurationSec: t.currentCritDurationSec ?? 3,
    hysteresisPct: t.currentHysteresisPct ?? 5,
    repeatMin: t.currentRepeatMin ?? 5,
  };

  if (!cfg.enabled) {
    currentLimits.resetMonitors();
    return;
  }

  const isMqttConnected = mqttCloudService.connectionState === 'connected';
  const isMqttFresh =
    isMqttConnected &&
    mqttCloudService.hubStatus === 'online' &&
    mqttCloudService.lastUpdateMs > 0 &&
    nowMs - mqttCloudService.lastUpdateMs <= MQTT_MAX_AGE_MS;

  const isWifiFresh =
    esp32WifiService.isConnected() &&
    esp32WifiService.lastNodesFetchMs > 0 &&
    nowMs - esp32WifiService.lastNodesFetchMs <= WIFI_BLE_MAX_AGE_MS;

  const isBleFresh =
    bleManager.connectionState === 'connected' && bleManager.hasLiveValidTelemetry();

  const samples: Array<{ id: number; name: string; bmsName?: string; current: number; limitA?: number }> = [];

  if (isMqttFresh || isWifiFresh) {
    for (const n of esp32WifiService.nodesList) {
      if (!isNodeTelemetryLiveValid(n)) continue;
      samples.push({
        id: n.id,
        name: n.name,
        bmsName: n.bmsName,
        current: n.current || 0,
        limitA: n.limitA,
      });
    }
  } else if (isBleFresh) {
    const d = bleManager.bmsData;
    samples.push({
      id: 1,
      name: d.hardwareName || 'JBD-BMS',
      bmsName: d.hardwareName || '',
      current: d.current || 0,
    });
  } else {
    currentLimits.resetMonitors();
    return;
  }

  currentLimits.evaluateLive(samples, cfg, nowMs, (alert) => {
    bleManager.pushCurrentLimitAlert(alert);
  }, (isMqttFresh || isWifiFresh) ? esp32WifiService.breakerTotalA : undefined);
}
