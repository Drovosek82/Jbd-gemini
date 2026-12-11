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
   * Fetch prebuilt .bin firmware from repository's public/firmware/ directory
   */
  public async loadRepoBinary(
    url: string = '/firmware/jbd_bms_esp32s3.bin'
  ): Promise<{ name: string; data: Uint8Array }> {
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) {
      throw new Error(
        `Готовий файл прошивки (${url}) не знайдено на сервері (HTTP ${res.status}). Завантажте .bin зібраний через GitHub Actions або Arduino IDE.`
      );
    }

    const contentType = res.headers.get('content-type') || '';
    const buf = await res.arrayBuffer();
    const data = new Uint8Array(buf);

    // Guard against Vite SPA fallback returning index.html
    const headerAscii = String.fromCharCode(...data.slice(0, Math.min(15, data.length))).toLowerCase();
    if (
      contentType.includes('text/html') ||
      headerAscii.startsWith('<!doctype') ||
      headerAscii.startsWith('<html')
    ) {
      throw new Error(
        `Файл ${url} ще не додано в public/firmware/. Запустіть GitHub Actions (build-firmware.yml) або виберіть локальний .bin файл.`
      );
    }

    if (data.length < 1024) {
      throw new Error(`Файл ${url} пошкоджений або занадто малий (${data.length} байт).`);
    }

    const name = url.split('/').pop() || 'jbd_bms_esp32s3.bin';
    this.appendLog(`[Repo] Завантажено ${name} (${(data.length / 1024).toFixed(1)} KB)`);
    return { name, data };
  }

  /**
   * Connect to ESP32-S3 via Web Serial API and flash binary using esptool-js
   */
  public async flashBinary(options: FlashBinaryOptions): Promise<boolean> {
    if (this.isBusy) {
      throw new Error('Прошивка вже триває...');
    }

    if (!isWebSerialSupported()) {
      throw new Error(
        'Ваш браузер не підтримує Web Serial API. Використовуйте Chrome, Edge або Opera на ПК.'
      );
    }

    const {
      data,
      address,
      baudrate = 921600,
      eraseAll = false,
      fileName = 'firmware.bin',
    } = options;

    this.isBusy = true;
    this.logs = [];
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

    let port: SerialPort | null = null;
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
      this.appendLog(
        `[WebSerial] Запит USB-порту (швидкість: ${baudrate} baud, адреса: 0x${address.toString(16).toUpperCase()})...`
      );

      port = await navigator.serial.requestPort({
        filters: [
          { usbVendorId: 0x303a }, // Espressif native USB / JTAG (ESP32-S3 / C3)
          { usbVendorId: 0x10c4 }, // Silicon Labs CP210x
          { usbVendorId: 0x1a86 }, // WCH CH340 / CH9102
          { usbVendorId: 0x0403 }, // FTDI
        ],
      }).catch(async (err) => {
        // Fallback without filters if user cancels or uses uncommon USB-UART bridge
        if (err?.name === 'NotFoundError') {
          throw new Error('Вибір USB-порту скасовано користувачем.');
        }
        return await navigator.serial.requestPort();
      });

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
