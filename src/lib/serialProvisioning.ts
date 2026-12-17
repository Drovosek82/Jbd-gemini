// Web Serial (USB) Provisioning helper for ESP32 Onboarding Wizard
import type { ProvisionPayload, ProvisionResult } from './bleProvisioning';
import { langManager } from './i18n';

function skippedMsg(): string {
  return langManager.lang === 'uk'
    ? 'USB-налаштування пропущено користувачем.'
    : 'USB provisioning skipped by user.';
}

export type SerialProvisionStage = 'waiting_reboot' | 'opening' | 'sending' | 'waiting';

const ESPRESSIF_USB_VID = 0x303a;

function waitWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error(skippedMsg()));
      return;
    }
    const onAbort = () => {
      clearTimeout(t);
      reject(new Error(skippedMsg()));
    };
    const t = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function safeClosePortIfOpen(port: SerialPort): Promise<void> {
  if (!port.readable && !port.writable) return;
  try {
    if (port.readable?.locked) {
      // Cannot cancel locked reader externally without reference, port.close() below will still be attempted
    }
    await port.close();
  } catch {
    // ignore close errors on already disconnected/closing port
  }
  await new Promise((r) => setTimeout(r, 150));
}

async function findMatchingReenumeratedPort(
  previousPort: SerialPort,
  waitMs: number,
  signal?: AbortSignal
): Promise<SerialPort> {
  if (typeof navigator === 'undefined' || !('serial' in navigator)) {
    return previousPort;
  }

  const origInfo = previousPort.getInfo?.() || {};
  const matchScore = (candidate: SerialPort): number => {
    const info = candidate.getInfo?.() || {};
    if (
      origInfo.usbVendorId &&
      info.usbVendorId === origInfo.usbVendorId &&
      origInfo.usbProductId &&
      info.usbProductId === origInfo.usbProductId
    ) {
      return candidate === previousPort ? 4 : 5;
    }
    if (origInfo.usbVendorId && info.usbVendorId === origInfo.usbVendorId) {
      return candidate === previousPort ? 2 : 3;
    }
    if (info.usbVendorId === ESPRESSIF_USB_VID) {
      return candidate === previousPort ? 1 : 2;
    }
    return candidate === previousPort ? 1 : 0;
  };

  const pickBest = async (): Promise<SerialPort | null> => {
    try {
      const ports = await navigator.serial.getPorts();
      if (!ports.length) return null;
      let best: SerialPort | null = null;
      let bestScore = -1;
      for (const p of ports) {
        const sc = matchScore(p);
        if (sc > bestScore) {
          bestScore = sc;
          best = p;
        }
      }
      return bestScore > 0 ? best : ports[0];
    } catch {
      return null;
    }
  };

  const immediate = await pickBest();
  if (immediate && immediate !== previousPort) {
    return immediate;
  }

  return await new Promise<SerialPort>((resolve, reject) => {
    let settled = false;

    const finish = async (p: SerialPort) => {
      if (settled) return;
      settled = true;
      cleanupListeners();
      resolve(p);
    };

    const onConnect = (ev: Event) => {
      const connectedPort = (ev as unknown as { target?: SerialPort }).target;
      if (connectedPort) {
        finish(connectedPort);
      }
    };

    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanupListeners();
      reject(new Error(skippedMsg()));
    };

    const pollTimer = setInterval(async () => {
      const found = await pickBest();
      if (found && found !== previousPort) {
        finish(found);
      }
    }, 250);

    const timeoutTimer = setTimeout(async () => {
      const found = await pickBest();
      finish(found || previousPort);
    }, waitMs);

    const cleanupListeners = () => {
      clearInterval(pollTimer);
      clearTimeout(timeoutTimer);
      navigator.serial.removeEventListener('connect', onConnect);
      signal?.removeEventListener('abort', onAbort);
    };

    navigator.serial.addEventListener('connect', onConnect);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Send JSON {"cmd":"provision",...} over an existing (or freshly re-enumerated) USB SerialPort
 * at 115200 baud and wait for the standalone JSON response line from firmware.
 */
export async function provisionBoardOverSerial(
  port: SerialPort,
  payload: ProvisionPayload,
  onStatus?: (stage: SerialProvisionStage) => void,
  options?: {
    rebootDelayMs?: number;
    timeoutMs?: number;
    signal?: AbortSignal;
    onResolvedPort?: (resolved: SerialPort) => void;
  }
): Promise<ProvisionResult> {
  const rebootDelayMs = options?.rebootDelayMs ?? 2000;
  const timeoutMs = options?.timeoutMs ?? 45000;
  const signal = options?.signal;

  const checkAborted = () => {
    if (signal?.aborted) {
      throw new Error(skippedMsg());
    }
  };

  let activePort = port;

  if (rebootDelayMs > 0) {
    onStatus?.('waiting_reboot');
    // Wait rebootDelayMs while also listening for ESP32-S3 Native USB CDC re-enumeration
    const [resolved] = await Promise.all([
      findMatchingReenumeratedPort(port, rebootDelayMs, signal),
      waitWithAbort(rebootDelayMs, signal),
    ]);
    activePort = resolved;
  } else {
    activePort = await findMatchingReenumeratedPort(port, 350, signal);
  }

  options?.onResolvedPort?.(activePort);
  checkAborted();
  onStatus?.('opening');

  // Native USB CDC (ESP32-S3/C3) briefly re-enumerates after hard reset; search fresh port across retries.
  let opened = false;
  let lastOpenErr: unknown = null;
  for (let attempt = 0; attempt < 4 && !opened; attempt++) {
    checkAborted();
    if (attempt > 0) {
      activePort = await findMatchingReenumeratedPort(activePort, 500, signal);
      options?.onResolvedPort?.(activePort);
    }

    await safeClosePortIfOpen(activePort);

    try {
      await activePort.open({ baudRate: 115200 });
      opened = true;
    } catch (err: any) {
      lastOpenErr = err;
      const msg = String(err?.message || '').toLowerCase();
      if (msg.includes('already open')) {
        opened = true;
        break;
      }
      await waitWithAbort(500, signal);
    }
  }

  if (!opened) {
    throw lastOpenErr instanceof Error
      ? lastOpenErr
      : new Error(
          langManager.lang === 'uk'
            ? 'Не вдалося відкрити USB-порт для передачі конфігурації.'
            : 'Failed to open USB port for sending configuration.'
        );
  }

  let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  let writer: WritableStreamDefaultWriter<Uint8Array> | null = null;

  const cleanup = async () => {
    try {
      if (reader) {
        await reader.cancel().catch(() => {});
        reader.releaseLock();
        reader = null;
      }
    } catch {
      // ignore
    }
    try {
      if (writer) {
        writer.releaseLock();
        writer = null;
      }
    } catch {
      // ignore
    }
    await safeClosePortIfOpen(activePort);
  };

  try {
    checkAborted();
    if (!activePort.writable || !activePort.readable) {
      throw new Error(
        langManager.lang === 'uk'
          ? 'USB-порт не готовий до читання/запису.'
          : 'USB port is not ready for read/write.'
      );
    }

    onStatus?.('sending');
    const jsonLine = `${JSON.stringify(payload)}\n`;
    const bytes = new TextEncoder().encode(jsonLine);

    // Acquire reader before sending so fast firmware replies are never missed
    reader = activePort.readable.getReader();

    // Send twice at a 500ms interval in case the first packet lands during ESP32-S3 USB CDC warm-up
    writer = activePort.writable.getWriter();
    await writer.write(bytes);
    await waitWithAbort(500, signal);
    await writer.write(bytes);
    writer.releaseLock();
    writer = null;

    onStatus?.('waiting');

    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    const deadline = Date.now() + timeoutMs;

    while (Date.now() < deadline) {
      checkAborted();

      const remainingMs = Math.max(100, deadline - Date.now());
      let readTimer: ReturnType<typeof setTimeout> | null = null;

      const result = await Promise.race([
        reader.read(),
        new Promise<{ done: true; value: undefined }>((_, reject) => {
          readTimer = setTimeout(
            () =>
              reject(
                new Error(
                  langManager.lang === 'uk'
                    ? 'Час очікування відповіді по USB вийшов.'
                    : 'USB response timed out.'
                )
              ),
            remainingMs
          );
          if (signal) {
            signal.addEventListener(
              'abort',
              () => {
                if (readTimer) clearTimeout(readTimer);
                reject(new Error(skippedMsg()));
              },
              { once: true }
            );
          }
        }),
      ]).finally(() => {
        if (readTimer) clearTimeout(readTimer);
      });

      if (result.done) {
        break;
      }
      if (!result.value) {
        continue;
      }

      buffer += decoder.decode(result.value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line.startsWith('{') || !line.endsWith('}')) continue;
        try {
          const parsed = JSON.parse(line) as Partial<ProvisionResult>;
          if (typeof parsed.ok === 'boolean' && 'ip' in parsed) {
            return {
              ok: Boolean(parsed.ok),
              wifi: Boolean(parsed.wifi),
              ip: String(parsed.ip || ''),
              mqtt: Boolean(parsed.mqtt),
              error: String(parsed.error || ''),
            };
          }
        } catch {
          // ignore non-JSON or unrelated log line
        }
      }

      // Guard buffer size against long noise
      if (buffer.length > 4096) {
        buffer = buffer.slice(-512);
      }
    }

    throw new Error(
      langManager.lang === 'uk'
        ? 'Не отримано JSON-відповідь від плати по USB за відведений час.'
        : 'No JSON response received from the board over USB within the timeout.'
    );
  } finally {
    await cleanup();
  }
}
