// Web Serial (USB) Provisioning helper for ESP32 Onboarding Wizard
import type { ProvisionPayload, ProvisionResult } from './bleProvisioning';
import { langManager } from './i18n';

function skippedMsg(): string {
  return langManager.lang === 'uk'
    ? 'USB-налаштування пропущено користувачем.'
    : 'USB provisioning skipped by user.';
}

export type SerialProvisionStage =
  | 'waiting_reboot'
  | 'opening'
  | 'waiting_boot'
  | 'board_replied'
  | 'sending'
  | 'waiting';

export interface SerialPongInfo {
  role?: string;
  version?: string;
  wifi?: boolean;
}

export class SerialProvisionError extends Error {
  public readonly phase: 'open' | 'ping_timeout' | 'response_timeout' | 'aborted' | 'io';
  public readonly boardLogs: string[];

  constructor(
    message: string,
    phase: 'open' | 'ping_timeout' | 'response_timeout' | 'aborted' | 'io',
    boardLogs: string[]
  ) {
    super(message);
    this.name = 'SerialProvisionError';
    this.phase = phase;
    this.boardLogs = boardLogs;
  }
}

const ESPRESSIF_USB_VID = 0x303a;
const MAX_BOARD_LOGS = 30;
const PING_INTERVAL_MS = 700;
const PING_TIMEOUT_MS = 25000;
const PROVISION_RETRY_INTERVAL_MS = 3000;
const PROVISION_RESPONSE_TIMEOUT_MS = 60000;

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

    const finish = (p: SerialPort) => {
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

async function writeSerialLine(port: SerialPort, line: string): Promise<void> {
  if (!port.writable) return;
  const writer = port.writable.getWriter();
  try {
    const bytes = new TextEncoder().encode(line);
    await writer.write(bytes);
  } finally {
    try {
      writer.releaseLock();
    } catch {
      // ignore release errors
    }
  }
}

/**
 * Handshake with {"cmd":"ping"} every 700ms (up to 25s) before sending {"cmd":"provision",...}.
 * Once pong is received, sends provisioning JSON and retries every 3s (up to 60s) until the
 * board replies with a standalone JSON result line.
 */
export async function provisionBoardOverSerial(
  port: SerialPort,
  payload: ProvisionPayload,
  onStatus?: (stage: SerialProvisionStage) => void,
  options?: {
    rebootDelayMs?: number;
    pingTimeoutMs?: number;
    timeoutMs?: number;
    signal?: AbortSignal;
    onResolvedPort?: (resolved: SerialPort) => void;
    onBoardLog?: (lines: string[]) => void;
    onPong?: (info: SerialPongInfo) => void;
  }
): Promise<ProvisionResult> {
  const rebootDelayMs = options?.rebootDelayMs ?? 0;
  const pingTimeoutMs = options?.pingTimeoutMs ?? PING_TIMEOUT_MS;
  const responseTimeoutMs = options?.timeoutMs ?? PROVISION_RESPONSE_TIMEOUT_MS;
  const signal = options?.signal;
  const uk = langManager.lang === 'uk';

  const recentLogs: string[] = [];
  const pushLog = (line: string) => {
    const clean = line.replace(/\r/g, '').trim();
    if (!clean) return;
    recentLogs.push(clean);
    if (recentLogs.length > MAX_BOARD_LOGS) {
      recentLogs.splice(0, recentLogs.length - MAX_BOARD_LOGS);
    }
    options?.onBoardLog?.([...recentLogs]);
  };

  const checkAborted = () => {
    if (signal?.aborted) {
      throw new SerialProvisionError(skippedMsg(), 'aborted', [...recentLogs]);
    }
  };

  let activePort = port;

  if (rebootDelayMs > 0) {
    onStatus?.('waiting_reboot');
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

  // Native USB CDC (ESP32-S3/C3) briefly re-enumerates after reset; retry finding fresh port
  let opened = false;
  let lastOpenErr: unknown = null;
  for (let attempt = 0; attempt < 5 && !opened; attempt++) {
    checkAborted();
    if (attempt > 0) {
      activePort = await findMatchingReenumeratedPort(activePort, 600, signal);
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
    const errMsg =
      lastOpenErr instanceof Error
        ? lastOpenErr.message
        : uk
        ? 'Не вдалося відкрити USB-порт для передачі конфігурації.'
        : 'Failed to open USB port for sending configuration.';
    throw new SerialProvisionError(errMsg, 'open', [...recentLogs]);
  }

  // Prevent opening the port from resetting ESP32 via DTR/RTS lines
  try {
    await activePort.setSignals({ dataTerminalReady: false, requestToSend: false });
  } catch {
    // ignore if USB adapter does not support setSignals
  }

  let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  let stopped = false;

  const cleanup = async () => {
    stopped = true;
    try {
      if (reader) {
        await reader.cancel().catch(() => {});
        reader.releaseLock();
        reader = null;
      }
    } catch {
      // ignore
    }
    await safeClosePortIfOpen(activePort);
  };

  try {
    checkAborted();
    if (!activePort.writable || !activePort.readable) {
      throw new SerialProvisionError(
        uk ? 'USB-порт не готовий до читання/запису.' : 'USB port is not ready for read/write.',
        'io',
        [...recentLogs]
      );
    }

    const pingLine = '{"cmd":"ping"}\n';
    const provisionLine = `${JSON.stringify(payload)}\n`;

    let pongReceived = false;
    let resolvePong: ((info: SerialPongInfo) => void) | null = null;
    let resolveProvision: ((res: ProvisionResult) => void) | null = null;

    const pongPromise = new Promise<SerialPongInfo>((resolve) => {
      resolvePong = resolve;
    });
    const provisionPromise = new Promise<ProvisionResult>((resolve) => {
      resolveProvision = resolve;
    });

    // Start single background reader loop before writing anything
    reader = activePort.readable.getReader();
    const decoder = new TextDecoder('utf-8');
    let lineBuffer = '';

    const handleCompleteLine = (rawLine: string) => {
      const line = rawLine.trim();
      if (!line) return;
      pushLog(line);

      // Ignore all non-JSON board log lines (still saved above for diagnostics)
      if (!line.startsWith('{') || !line.endsWith('}')) return;

      try {
        const parsed = JSON.parse(line) as Partial<ProvisionResult> & {
          pong?: boolean;
          role?: string;
          version?: string;
        };

        if (!pongReceived && parsed.ok === true && parsed.pong === true) {
          pongReceived = true;
          resolvePong?.({
            role: parsed.role ? String(parsed.role) : undefined,
            version: parsed.version ? String(parsed.version) : undefined,
            wifi: typeof parsed.wifi === 'boolean' ? parsed.wifi : undefined,
          });
          return;
        }

        if (pongReceived && typeof parsed.ok === 'boolean' && 'ip' in parsed) {
          const errText = parsed.errorText
            ? String(parsed.errorText)
            : String(parsed.error || '');
          resolveProvision?.({
            ok: Boolean(parsed.ok),
            wifi: Boolean(parsed.wifi),
            ip: String(parsed.ip || ''),
            mqtt: Boolean(parsed.mqtt),
            errorCode: parsed.errorCode ? String(parsed.errorCode) : '',
            errorText: errText,
            error: errText,
          });
        }
      } catch {
        // Malformed or partial JSON — keep as diagnostic log only
      }
    };

    const readLoopTask = (async () => {
      try {
        while (!stopped && reader) {
          const { value, done } = await reader.read();
          if (done) break;
          if (!value) continue;

          lineBuffer += decoder.decode(value, { stream: true });
          const lines = lineBuffer.split(/\r?\n/);
          lineBuffer = lines.pop() ?? '';
          for (const l of lines) {
            handleCompleteLine(l);
          }
          if (lineBuffer.length > 4096) {
            pushLog(lineBuffer.slice(0, 200));
            lineBuffer = lineBuffer.slice(-512);
          }
        }
      } catch (err: any) {
        if (!stopped && err?.message) {
          pushLog(`[USB-RX] ${err.message}`);
        }
      }
    })();

    // ─── Phase 1: Ping handshake every 700ms (up to 25s) ─────
    onStatus?.('waiting_boot');
    let pingTimer: ReturnType<typeof setInterval> | null = null;
    let pingTimeoutTimer: ReturnType<typeof setTimeout> | null = null;
    let abortListener: (() => void) | null = null;

    const sendPingSafe = () => {
      if (stopped || pongReceived) return;
      writeSerialLine(activePort, pingLine).catch((err: any) => {
        if (!stopped && err?.message) {
          pushLog(`[USB-TX ping] ${err.message}`);
        }
      });
    };

    try {
      const pongInfo = await new Promise<SerialPongInfo>((resolve, reject) => {
        let settled = false;
        const finishResolve = (info: SerialPongInfo) => {
          if (settled) return;
          settled = true;
          resolve(info);
        };
        const finishReject = (err: Error) => {
          if (settled) return;
          settled = true;
          reject(err);
        };

        pongPromise.then(finishResolve);

        abortListener = () => {
          finishReject(new SerialProvisionError(skippedMsg(), 'aborted', [...recentLogs]));
        };
        if (signal?.aborted) {
          abortListener();
          return;
        }
        signal?.addEventListener('abort', abortListener, { once: true });

        sendPingSafe();
        pingTimer = setInterval(sendPingSafe, PING_INTERVAL_MS);
        pingTimeoutTimer = setTimeout(() => {
          finishReject(
            new SerialProvisionError(
              uk
                ? 'Плата не відповідає по USB: натисніть RESET і спробуйте ще раз, перевірте, що вибрано саме її порт'
                : 'Board is not responding over USB: press RESET and try again, and check that the correct port is selected',
              'ping_timeout',
              [...recentLogs]
            )
          );
        }, pingTimeoutMs);
      });

      options?.onPong?.(pongInfo);
    } finally {
      if (pingTimer) clearInterval(pingTimer);
      if (pingTimeoutTimer) clearTimeout(pingTimeoutTimer);
      if (abortListener && signal) signal.removeEventListener('abort', abortListener);
    }

    onStatus?.('board_replied');
    await waitWithAbort(200, signal);

    // ─── Phase 2: Send provision JSON & retry every 3s (up to 60s) ─
    onStatus?.('sending');
    let retryTimer: ReturnType<typeof setInterval> | null = null;
    let responseTimeoutTimer: ReturnType<typeof setTimeout> | null = null;
    let provAbortListener: (() => void) | null = null;

    const sendProvisionSafe = () => {
      if (stopped) return;
      writeSerialLine(activePort, provisionLine).catch((err: any) => {
        if (!stopped && err?.message) {
          pushLog(`[USB-TX provision] ${err.message}`);
        }
      });
    };

    try {
      sendProvisionSafe();
      onStatus?.('waiting');
      retryTimer = setInterval(sendProvisionSafe, PROVISION_RETRY_INTERVAL_MS);

      const result = await new Promise<ProvisionResult>((resolve, reject) => {
        let settled = false;
        const finishResolve = (res: ProvisionResult) => {
          if (settled) return;
          settled = true;
          resolve(res);
        };
        const finishReject = (err: Error) => {
          if (settled) return;
          settled = true;
          reject(err);
        };

        provisionPromise.then(finishResolve);

        provAbortListener = () => {
          finishReject(new SerialProvisionError(skippedMsg(), 'aborted', [...recentLogs]));
        };
        if (signal?.aborted) {
          provAbortListener();
          return;
        }
        signal?.addEventListener('abort', provAbortListener, { once: true });

        responseTimeoutTimer = setTimeout(() => {
          const lastBoardLine = recentLogs.length > 0 ? recentLogs[recentLogs.length - 1] : '';
          const suffix = lastBoardLine ? ` (${lastBoardLine})` : '';
          finishReject(
            new SerialProvisionError(
              uk
                ? `Плата відповіла по USB, але не повернула результат підключення до Wi-Fi за ${Math.round(responseTimeoutMs / 1000)} с.${suffix}`
                : `Board replied over USB, but did not return a Wi-Fi connection result within ${Math.round(responseTimeoutMs / 1000)} s.${suffix}`,
              'response_timeout',
              [...recentLogs]
            )
          );
        }, responseTimeoutMs);
      });

      stopped = true;
      void readLoopTask;
      return result;
    } finally {
      if (retryTimer) clearInterval(retryTimer);
      if (responseTimeoutTimer) clearTimeout(responseTimeoutTimer);
      if (provAbortListener && signal) signal.removeEventListener('abort', provAbortListener);
    }
  } finally {
    await cleanup();
  }
}
