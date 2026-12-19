// Web Bluetooth GATT Provisioning helper for ESP32 Onboarding Wizard
import { langManager } from './i18n';

export const PROV_SERVICE_UUID = '7b4f0001-3c9e-4c2d-9f44-6e8b9a1c2d01';
export const PROV_CHAR_RX_UUID = '7b4f0002-3c9e-4c2d-9f44-6e8b9a1c2d01';
export const PROV_CHAR_TX_UUID = '7b4f0003-3c9e-4c2d-9f44-6e8b9a1c2d01';

export interface ProvisionPayload {
  cmd: 'provision';
  wifi_ssid: string;
  wifi_pass: string;
  mqtt_enable: boolean;
  mqtt_host?: string;
  mqtt_port?: number;
  mqtt_user?: string;
  mqtt_pass?: string;
  mqtt_prefix?: string;
}

export interface ProvisionResult {
  ok: boolean;
  wifi: boolean;
  ip: string;
  mqtt: boolean;
  error: string;
  errorCode?: string;
  errorText?: string;
}

export function isWebBluetoothSupported(): boolean {
  return typeof navigator !== 'undefined' && 'bluetooth' in navigator;
}

export async function provisionBoardOverBle(
  payload: ProvisionPayload,
  onStatus?: (stage: 'picking' | 'connecting' | 'sending' | 'waiting') => void,
  timeoutMs = 45000
): Promise<ProvisionResult> {
  if (!isWebBluetoothSupported()) {
    throw new Error(
      langManager.lang === 'uk'
        ? 'Ваш браузер не підтримує Web Bluetooth. Використовуйте Chrome або Edge.'
        : 'Your browser does not support Web Bluetooth. Please use Chrome or Edge.'
    );
  }

  onStatus?.('picking');
  const bt = (navigator as any).bluetooth;
  const device = await bt.requestDevice({
    filters: [{ services: [PROV_SERVICE_UUID] }],
    optionalServices: [PROV_SERVICE_UUID],
  });

  onStatus?.('connecting');
  const server = await device.gatt.connect();
  try {
    const service = await server.getPrimaryService(PROV_SERVICE_UUID);
    const rxChar = await service.getCharacteristic(PROV_CHAR_RX_UUID);
    const txChar = await service.getCharacteristic(PROV_CHAR_TX_UUID);

    const resultPromise = new Promise<ProvisionResult>((resolve, reject) => {
      let settled = false;
      let rxBuf = '';
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          reject(
            new Error(
              langManager.lang === 'uk'
                ? 'Час очікування відповіді від плати вийшов (45 с).'
                : 'Board response timed out (45 s).'
            )
          );
        }
      }, timeoutMs);

      const handleNotif = (ev: any) => {
        const dv: DataView = ev.target.value;
        const text = new TextDecoder('utf-8').decode(dv);
        if (text.startsWith('{')) rxBuf = text;
        else rxBuf += text;

        const trimmed = rxBuf.trim();
        if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
          try {
            const parsed = JSON.parse(trimmed) as ProvisionResult;
            if (!settled) {
              settled = true;
              clearTimeout(timer);
              txChar.removeEventListener('characteristicvaluechanged', handleNotif);
              resolve({
                ok: Boolean(parsed.ok),
                wifi: Boolean(parsed.wifi),
                ip: String(parsed.ip || ''),
                mqtt: Boolean(parsed.mqtt),
                errorCode: parsed.errorCode ? String(parsed.errorCode) : '',
                errorText: parsed.errorText ? String(parsed.errorText) : String(parsed.error || ''),
                error: String(parsed.errorText || parsed.error || ''),
              });
            }
          } catch {
            // wait for remaining bytes
          }
        }
      };

      txChar.addEventListener('characteristicvaluechanged', handleNotif);
      txChar.startNotifications().catch((err: any) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(err);
        }
      });
    });

    onStatus?.('sending');
    const jsonBytes = new TextEncoder().encode(JSON.stringify(payload));
    const CHUNK_SIZE = 180;
    for (let offset = 0; offset < jsonBytes.length; offset += CHUNK_SIZE) {
      const slice = jsonBytes.slice(offset, offset + CHUNK_SIZE);
      if (typeof rxChar.writeValueWithoutResponse === 'function') {
        await rxChar.writeValueWithoutResponse(slice);
      } else {
        await rxChar.writeValue(slice);
      }
      await new Promise((r) => setTimeout(r, 40));
    }

    onStatus?.('waiting');
    return await resultPromise;
  } finally {
    try {
      if (device.gatt?.connected) {
        device.gatt.disconnect();
      }
    } catch {
      // ignore disconnect error
    }
  }
}
