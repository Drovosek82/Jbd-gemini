import { ESPLoader, Transport, IEspLoaderTerminal } from 'esptool-js';

export type FlashStatus =
  | 'idle'
  | 'connecting'
  | 'erasing'
  | 'flashing'
  | 'resetting'
  | 'done'
  | 'error';

export interface FlashState {
  status: FlashStatus;
  percent: number;
  writtenBytes: number;
  totalBytes: number;
  chipName: string | null;
  flashSize: string | null;
  error: string | null;
}

export interface FlashBinaryOptions {
  data: Uint8Array;
  address: number; // 0x0 for merged.bin, 0x10000 for app.bin
  baudrate?: 921600 | 460800 | 115200;
  eraseAll?: boolean;
  fileName?: string;
  port?: SerialPort;
}

export function isWebSerialSupported(): boolean {
  return typeof navigator !== 'undefined' && 'serial' in navigator;
}

class EspWebFlasherService {
  public state: FlashState = {
    status: 'idle',
    percent: 0,
    writtenBytes: 0,
    totalBytes: 0,
    chipName: null,
    flashSize: null,
    error: null,
  };

  public logs: string[] = [];
  private listeners: Set<() => void> = new Set();
  private isBusy = false;

  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify() {
    this.listeners.forEach((fn) => fn());
  }

  public clearLogs() {
    this.logs = [];
    this.notify();
  }

  public appendLog(msg: string) {
    const clean = msg.replace(/\r/g, '');
    if (!clean) return;
    const lines = clean.split('\n');
    for (const line of lines) {
      if (line.length > 0) {
        this.logs.push(line);
      }
    }
    if (this.logs.length > 500) {
      this.logs = this.logs.slice(-500);
    }
    this.notify();
  }

  private appendInline(chunk: string) {
    const clean = chunk.replace(/\r/g, '');
    if (!clean) return;
    if (clean.includes('\n')) {
      this.appendLog(clean);
      return;
    }
    if (this.logs.length === 0) {
      this.logs.push(clean);
    } else {
      this.logs[this.logs.length - 1] += clean;
    }
    this.notify();
  }

  public resetState() {
    if (this.isBusy) return;
    this.state = {
      status: 'idle',
      percent: 0,
      writtenBytes: 0,
      totalBytes: 0,
      chipName: null,
      flashSize: null,
      error: null,
    };
    this.notify();
  }

  /**
   * Direct raw GitHub URLs for the committed merged binary (supports CORS without redirects)
   */
  private readonly githubRawCandidates = [
    'https://raw.githubusercontent.com/Drovosek82/Jbd-gemini/main/public/firmware/jbd_bms_esp32s3.merged.bin',
    'https://raw.githubusercontent.com/Drovosek82/Jbd-gemini/master/public/firmware/jbd_bms_esp32s3.merged.bin',
  ];

  /**
   * Check whether jbd_bms_esp32s3.merged.bin is available (200 OK) directly on GitHub Raw
   */
  public async checkGitHubRawAvailability(): Promise<{
    available: boolean;
    url: string | null;
    sizeBytes: number | null;
    error?: string;
  }> {
    for (const baseUrl of this.githubRawCandidates) {
      const checkUrl = `${baseUrl}?t=${Date.now()}`;
      try {
        let res = await fetch(checkUrl, {
          method: 'HEAD',
          cache: 'no-store',
        });

        if (res.status === 405) {
          res = await fetch(checkUrl, {
            method: 'GET',
            headers: { Range: 'bytes=0-0' },
            cache: 'no-store',
          });
        }

        if (res.status === 200 || res.status === 206) {
          const contentType = res.headers.get('content-type') || '';
          if (contentType.includes('text/html')) continue;
          const lenHeader = res.headers.get('content-length');
          const sizeBytes = lenHeader ? parseInt(lenHeader, 10) : null;
          if (sizeBytes !== null && sizeBytes < 1024) continue;
          return {
            available: true,
            url: baseUrl,
            sizeBytes: Number.isFinite(sizeBytes as number) ? sizeBytes : null,
          };
        }
      } catch {
        // Try next branch candidate
      }
    }

    return {
      available: false,
      url: null,
      sizeBytes: null,
      error: 'Файл прошивки jbd_bms_esp32s3.merged.bin наразі недоступний на GitHub.',
    };
  }

  /**
   * Download prebuilt jbd_bms_esp32s3.merged.bin directly from GitHub Raw into Uint8Array
   */
  public async loadGitHubRawBinary(
    preferredUrl?: string | null
  ): Promise<{ name: string; data: Uint8Array; url: string }> {
    const candidates = preferredUrl
      ? [preferredUrl, ...this.githubRawCandidates.filter((u) => u !== preferredUrl)]
      : this.githubRawCandidates;

    let lastStatus: number | null = null;
    for (const baseUrl of candidates) {
      const fetchUrl = `${baseUrl}?t=${Date.now()}`;
      this.appendLog(`[GitHub] Завантаження jbd_bms_esp32s3.merged.bin...`);
      try {
        const res = await fetch(fetchUrl, { cache: 'no-store' });
        lastStatus = res.status;
        if (res.status !== 200) continue;

        const contentType = res.headers.get('content-type') || '';
        const buf = await res.arrayBuffer();
        const data = new Uint8Array(buf);

        const headerAscii = String.fromCharCode(...data.slice(0, Math.min(15, data.length))).toLowerCase();
        if (
          contentType.includes('text/html') ||
          headerAscii.startsWith('<!doctype') ||
          headerAscii.startsWith('<html') ||
          data.length < 1024
        ) {
          continue;
        }

        const name = 'jbd_bms_esp32s3.merged.bin';
        this.appendLog(`[GitHub] Завантажено ${name} (${(data.length / 1024).toFixed(1)} KB)`);
        return { name, data, url: baseUrl };
      } catch {
        // try next candidate
      }
    }

    throw new Error(
      lastStatus
        ? `Не вдалося завантажити прошивку з GitHub (HTTP ${lastStatus}). Перевірте інтернет або виберіть .bin файл у «Додатково».`
        : 'Не вдалося завантажити прошивку з GitHub. Перевірте інтернет або виберіть .bin файл у «Додатково».'
    );
  }

  /**
   * Request a USB Serial port immediately within a user click gesture.
   * Returns null if the user dismissed the browser port picker.
   */
  public async requestSerialPort(): Promise<SerialPort | null> {
    if (!isWebSerialSupported()) {
      throw new Error('Потрібен Google Chrome або Microsoft Edge на комп’ютері.');
    }

    try {
      return await navigator.serial.requestPort({
        filters: [
          { usbVendorId: 0x303a }, // Espressif native USB / JTAG (ESP32-S3 / C3)
          { usbVendorId: 0x10c4 }, // Silicon Labs CP210x
          { usbVendorId: 0x1a86 }, // WCH CH340 / CH9102
          { usbVendorId: 0x0403 }, // FTDI
        ],
      });
    } catch (err: any) {
      if (err?.name === 'NotFoundError') {
        return null;
      }
      return await navigator.serial.requestPort();
    }
  }

  /**
   * Connect to ESP32-S3 via Web Serial API and flash binary using esptool-js
   */
  public async flashBinary(options: FlashBinaryOptions): Promise<boolean> {
    if (this.isBusy) {
      throw new Error('Прошивка вже триває...');
    }

    if (!isWebSerialSupported()) {
      throw new Error('Потрібен Google Chrome або Microsoft Edge на комп’ютері.');
    }

    const {
      data,
      address,
      baudrate = 921600,
      eraseAll = false,
      fileName = 'firmware.bin',
      port: providedPort,
    } = options;

    this.isBusy = true;
    this.state = {
      status: 'connecting',
      percent: 0,
      writtenBytes: 0,
      totalBytes: data.length,
      chipName: null,
      flashSize: null,
      error: null,
    };
    this.notify();

    let port: SerialPort | null = providedPort || null;
    let transport: Transport | null = null;

    const terminal: IEspLoaderTerminal = {
      clean: () => {
        this.logs = [];
        this.notify();
      },
      writeLine: (line: string) => {
        this.appendLog(line);
      },
      write: (chunk: string) => {
        this.appendInline(chunk);
      },
    };

    try {
      if (!port) {
        this.appendLog(
          `[WebSerial] Запит USB-порту (швидкість: ${baudrate} baud, адреса: 0x${address.toString(16).toUpperCase()})...`
        );
        port = await this.requestSerialPort();
        if (!port) {
          throw new Error('Вибір USB-порту скасовано.');
        }
      }

      transport = new Transport(port, false);

      const esploader = new ESPLoader({
        transport,
        baudrate,
        terminal,
        debugLogging: false,
      });

      this.appendLog('[ESPLoader] Підключення до завантажувача ESP32...');
      const chipName = await esploader.main('default_reset');
      this.state.chipName = chipName;
      this.notify();

      const detectedSize = await esploader.detectFlashSize();
      this.state.flashSize = detectedSize;
      this.notify();

      if (eraseAll) {
        this.state.status = 'erasing';
        this.notify();
        this.appendLog('[ESPLoader] Повне очищення флеш-пам’яті...');
      } else {
        this.state.status = 'flashing';
        this.notify();
      }

      this.appendLog(
        `[Flash] Запис ${fileName} (${data.length} байт) за адресою 0x${address.toString(16).toUpperCase()}...`
      );

      let lastLoggedPct = -1;

      await esploader.writeFlash({
        fileArray: [
          {
            data,
            address,
          },
        ],
        flashSize: 'keep',
        flashMode: 'keep',
        flashFreq: 'keep',
        eraseAll,
        compress: true,
        reportProgress: (_fileIndex: number, written: number, total: number) => {
          this.state.status = 'flashing';
          this.state.writtenBytes = written;
          this.state.totalBytes = total;
          const pct = total > 0 ? Math.min(100, Math.round((written / total) * 100)) : 0;
          this.state.percent = pct;

          if (pct !== lastLoggedPct && (pct % 10 === 0 || pct === 100)) {
            lastLoggedPct = pct;
            this.appendLog(`[Flash] Прогрес запису: ${pct}% (${written}/${total} байт)`);
          }
          this.notify();
        },
      });

      this.state.status = 'resetting';
      this.state.percent = 100;
      this.notify();
      this.appendLog('[ESPLoader] Прошивку записано! Виконуємо Hard Reset...');

      try {
        await esploader.after('hard_reset', false);
      } catch {
        // Native USB CDC disconnects immediately on hard reset — this is expected on ESP32-S3
        this.appendLog('[ESPLoader] USB-порт переініціалізовано після перезавантаження плати.');
      }

      this.state.status = 'done';
      this.appendLog('[OK] ✅ Прошивку успішно завершено! Можна відключати або відкривати веб-інтерфейс плати.');
      this.notify();
      return true;
    } catch (err: any) {
      const msg = err?.message || String(err);
      this.state.status = 'error';
      this.state.error = msg;
      this.appendLog(`[ERROR] ❌ ${msg}`);
      if (
        msg.includes('Failed to connect') ||
        msg.includes('Timed out') ||
        msg.includes('sync')
      ) {
        this.appendLog(
          '[TIP] Для ESP32-S3 Super Mini: затисніть кнопку BOOT, натисніть RESET (RST), потім відпустіть BOOT і спробуйте ще раз.'
        );
      }
      this.notify();
      return false;
    } finally {
      if (transport) {
        try {
          await transport.disconnect();
        } catch {
          // ignore disconnect errors after reset
        }
      }
      if (port && port.readable) {
        try {
          await port.close();
        } catch {
          // ignore if already closed by transport
        }
      }
      this.isBusy = false;
    }
  }
}

export const espWebFlasher = new EspWebFlasherService();
