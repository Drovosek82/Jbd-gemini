// Web Serial (USB) Provisioning helper for ESP32 Onboarding Wizard
import type { ProvisionPayload, ProvisionResult } from './bleProvisioning';

export type SerialProvisionStage = 'waiting_reboot' | 'opening' | 'sending' | 'waiting';

/**
 * Send JSON {"cmd":"provision",...} over an existing (or freshly requested) USB SerialPort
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
  }
): Promise<ProvisionResult> {
  const rebootDelayMs = options?.rebootDelayMs ?? 2000;
  const timeoutMs = options?.timeoutMs ?? 45000;
  const signal = options?.signal;

  const checkAborted = () => {
    if (signal?.aborted) {
      throw new Error('USB-налаштування пропущено користувачем.');
    }
  };

  if (rebootDelayMs > 0) {
    onStatus?.('waiting_reboot');
    await new Promise<void>((resolve, reject) => {
      const t = setTimeout(resolve, rebootDelayMs);
      if (signal) {
        signal.addEventListener(
          'abort',
          () => {
            clearTimeout(t);
            reject(new Error('USB-налаштування пропущено користувачем.'));
          },
          { once: true }
        );
      }
    });
  }

  checkAborted();
  onStatus?.('opening');

  // If the port is still open (e.g. from esptool-js), close & reopen cleanly at 115200 baud.
  if (port.readable || port.writable) {
    try {
      await port.close();
    } catch {
      // ignore if already closing
    }
    await new Promise((r) => setTimeout(r, 200));
  }

  // Native USB CDC (ESP32-S3/C3) briefly re-enumerates after hard reset; retry open once or twice.
  let opened = false;
  let lastOpenErr: unknown = null;
  for (let attempt = 0; attempt < 3 && !opened; attempt++) {
    checkAborted();
    try {
      await port.open({ baudRate: 115200 });
      opened = true;
    } catch (err: any) {
      lastOpenErr = err;
      const msg = String(err?.message || '').toLowerCase();
      if (msg.includes('already open')) {
        opened = true;
        break;
      }
      await new Promise((r) => setTimeout(r, 500));
    }
  }

  if (!opened) {
    throw lastOpenErr instanceof Error
      ? lastOpenErr
      : new Error('Не вдалося відкрити USB-порт для передачі конфігурації.');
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
    try {
      if (port.readable || port.writable) {
        await port.close();
      }
    } catch {
      // ignore
    }
  };

  try {
    checkAborted();
    if (!port.writable || !port.readable) {
      throw new Error('USB-порт не готовий до читання/запису.');
    }

    onStatus?.('sending');
    const jsonLine = `${JSON.stringify(payload)}\n`;
    const bytes = new TextEncoder().encode(jsonLine);

    writer = port.writable.getWriter();
    await writer.write(bytes);
    writer.releaseLock();
    writer = null;

    onStatus?.('waiting');
    reader = port.readable.getReader();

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
            () => reject(new Error('Час очікування відповіді по USB вийшов.')),
            remainingMs
          );
          if (signal) {
            signal.addEventListener(
              'abort',
              () => {
                if (readTimer) clearTimeout(readTimer);
                reject(new Error('USB-налаштування пропущено користувачем.'));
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

    throw new Error('Не отримано JSON-відповідь від плати по USB за відведений час.');
  } finally {
    await cleanup();
  }
}
