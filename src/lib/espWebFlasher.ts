import { ESPLoader, Transport, IEspLoaderTerminal } from 'esptool-js';
import { langManager } from './i18n';

export type FlashStatus =
  | 'idle'
  | 'connecting'
  | 'erasing'
  | 'flashing'
  | 'resetting'
  | 'done'
  | 'error';

export type FirmwareRole = 'hub' | 'node' | 'repeater';
export type FirmwareBoard = 's3' | 'c3';
export type FirmwareLang = 'uk' | 'en';

export interface FirmwareTargetConfig {
  key: string;
  role: FirmwareRole;
  board: FirmwareBoard;
  lang: FirmwareLang;
  mergedFile: string;
  appFile: string;
  expectedChip: 'esp32s3' | 'esp32c3';
  chipLabel: string;
}

export interface ManifestImageEntry {
  version: string;
  date?: string;
  key: string;
  role: FirmwareRole;
  board: FirmwareBoard;
  lang: FirmwareLang;
  mergedFile: string;
  appFile: string;
  mergedUrl: string;
  appUrl: string;
  sizeMerged: number;
  sizeApp: number;
  sha256Merged?: string;
  sha256App?: string;
  appMd5?: string;
  mergedMd5?: string;
  notes?: string;
  notesUk?: string;
  notesEn?: string;
  notesLang?: 'uk' | 'en';
}

export interface FirmwareManifest {
  version: string;
  generatedAt?: string;
  images: Record<string, ManifestImageEntry>;
}

export const GITHUB_REPO_URL = 'https://github.com/Drovosek82/Jbd-gemini';
export const GITHUB_RELEASES_URL = `${GITHUB_REPO_URL}/releases/tag/firmware-latest`;
export const GITHUB_RELEASE_DOWNLOAD_BASE = `${GITHUB_REPO_URL}/releases/download/firmware-latest`;
export const FIRMWARE_BIN_RAW_BASE =
  'https://raw.githubusercontent.com/Drovosek82/Jbd-gemini/firmware-bin';
export const FIRMWARE_MANIFEST_URL = `${FIRMWARE_BIN_RAW_BASE}/manifest.json`;

export function normalizeTargetSelection(
  role: FirmwareRole,
  board: FirmwareBoard,
  lang: FirmwareLang
): { role: FirmwareRole; board: FirmwareBoard; lang: FirmwareLang } {
  const safeRole: FirmwareRole = board === 'c3' && role === 'hub' ? 'node' : role;
  return { role: safeRole, board, lang };
}

export function getFirmwareTarget(
  role: FirmwareRole,
  board: FirmwareBoard,
  lang: FirmwareLang
): FirmwareTargetConfig {
  const norm = normalizeTargetSelection(role, board, lang);
  const key = `jbd_${norm.role}_${norm.board}_${norm.lang}`;
  return {
    key,
    role: norm.role,
    board: norm.board,
    lang: norm.lang,
    mergedFile: `${key}.merged.bin`,
    appFile: `${key}.app.bin`,
    expectedChip: norm.board === 'c3' ? 'esp32c3' : 'esp32s3',
    chipLabel: norm.board === 'c3' ? 'ESP32-C3' : 'ESP32-S3',
  };
}

export function getGitHubRawMergedUrl(target: FirmwareTargetConfig): string {
  return `${FIRMWARE_BIN_RAW_BASE}/${target.mergedFile}`;
}

export function getGitHubReleaseAppUrl(target: FirmwareTargetConfig): string {
  return `${FIRMWARE_BIN_RAW_BASE}/${target.appFile}`;
}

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
  expectedChip?: 'esp32s3' | 'esp32c3';
}

export function isWebSerialSupported(): boolean {
  return typeof navigator !== 'undefined' && 'serial' in navigator;
}

export interface DownloadProgress {
  loaded: number;
  total: number; // 0 if unknown
  percent: number | null;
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
  public lastFlashedPort: SerialPort | null = null;
  public needsManualReset = false;
  public waitingForPort = false;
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

  private translateEsptoolText(text: string): string {
    if (langManager.lang !== 'uk') {
      return text;
    }
    return text
      .replace(/^Serial port /g, 'Послідовний порт ')
      .replace(/^Connecting\.\.\./g, 'Підключення...')
      .replace(/^Detecting chip type\.\.\. /g, 'Визначення чипа... ')
      .replace(/^Chip is /g, 'Чип: ')
      .replace(/^Features: /g, 'Можливості: ')
      .replace(/^Crystal is /g, 'Кварц: ')
      .replace(/^MAC: /g, 'MAC: ')
      .replace(/^Uploading stub\.\.\./g, 'Завантаження флешера...')
      .replace(/^Running stub\.\.\./g, 'Запуск флешера...')
      .replace(/^Stub running\.\.\./g, 'Флешер запущено...')
      .replace(/^Changing baud rate to /g, 'Зміна швидкості на ')
      .replace(/^Changed\./g, 'Швидкість змінено.')
      .replace(/^Configuring flash size\.\.\./g, 'Налаштування розміру флеш-пам’яті...')
      .replace(/^Flash will be erased from /g, 'Очищення флеш-пам’яті: ')
      .replace(/^Hard resetting via RTS pin\.\.\./g, 'Перезавантаження плати (RTS)...');
  }

  public appendLog(msg: string) {
    const clean = msg.replace(/\r/g, '');
    if (!clean) return;
    const lines = clean.split('\n');
    for (const line of lines) {
      if (line.length > 0) {
        this.logs.push(this.translateEsptoolText(line));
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
    const translated = this.translateEsptoolText(clean);
    if (this.logs.length === 0) {
      this.logs.push(translated);
    } else {
      this.logs[this.logs.length - 1] += translated;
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
   * Fetch firmware manifest.json from orphan firmware-bin branch
   */
  public async fetchFirmwareManifest(): Promise<FirmwareManifest | null> {
    try {
      const res = await fetch(`${FIRMWARE_MANIFEST_URL}?t=${Date.now()}`, {
        cache: 'no-store',
      });
      if (!res.ok) return null;
      const data = await res.json();
      if (!data || typeof data !== 'object') return null;

      const images: Record<string, ManifestImageEntry> = {};
      if (data.images && typeof data.images === 'object') {
        for (const [k, v] of Object.entries<any>(data.images)) {
          if (v && v.mergedUrl) images[k] = v as ManifestImageEntry;
        }
      }
      for (const [k, v] of Object.entries<any>(data)) {
        if (k.startsWith('jbd_') && v?.latest?.mergedUrl && !images[k]) {
          images[k] = v.latest as ManifestImageEntry;
        }
      }
      if (Object.keys(images).length === 0) return null;

      return {
        version: String(data.version || Object.values(images)[0]?.version || ''),
        generatedAt: data.generatedAt ? String(data.generatedAt) : undefined,
        images,
      };
    } catch {
      return null;
    }
  }

  /**
   * Build direct raw GitHub URLs (branch firmware-bin) for the given merged binary
   */
  private getGithubRawCandidates(mergedFileName: string): string[] {
    return [`${FIRMWARE_BIN_RAW_BASE}/${mergedFileName}`];
  }

  /**
   * Check whether the selected merged.bin is available via manifest or direct HEAD on firmware-bin
   */
  public async checkGitHubRawAvailability(
    mergedFileName: string = 'jbd_hub_s3_uk.merged.bin',
    manifest?: FirmwareManifest | null
  ): Promise<{
    available: boolean;
    url: string | null;
    appUrl?: string | null;
    sizeBytes: number | null;
    version?: string | null;
    error?: string;
  }> {
    const key = mergedFileName.replace(/\.merged\.bin$/, '');
    const mEntry = manifest?.images?.[key];
    if (mEntry && mEntry.mergedUrl && mEntry.sizeMerged > 1024) {
      return {
        available: true,
        url: mEntry.mergedUrl,
        appUrl: mEntry.appUrl || `${FIRMWARE_BIN_RAW_BASE}/${mEntry.appFile}`,
        sizeBytes: mEntry.sizeMerged,
        version: mEntry.version || manifest?.version || null,
      };
    }

    for (const baseUrl of this.getGithubRawCandidates(mergedFileName)) {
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
            appUrl: `${FIRMWARE_BIN_RAW_BASE}/${key}.app.bin`,
            sizeBytes: Number.isFinite(sizeBytes as number) ? sizeBytes : null,
            version: manifest?.version || null,
          };
        }
      } catch {
        // Check failed
      }
    }

    return {
      available: false,
      url: null,
      sizeBytes: null,
      error:
        langManager.lang === 'uk'
          ? `Файл прошивки ${mergedFileName} наразі недоступний на GitHub (гілка firmware-bin).`
          : `Firmware file ${mergedFileName} is currently unavailable on GitHub (firmware-bin branch).`,
    };
  }

  /**
   * Download prebuilt merged binary directly from GitHub Raw into Uint8Array
   * with real streaming progress reporting.
   */
  public async loadGitHubRawBinary(
    mergedFileName: string = 'jbd_hub_s3_uk.merged.bin',
    preferredUrl?: string | null,
    onProgress?: (progress: DownloadProgress) => void,
    knownSizeBytes?: number | null
  ): Promise<{ name: string; data: Uint8Array; url: string }> {
    const defaultCandidates = this.getGithubRawCandidates(mergedFileName);
    const candidates =
      preferredUrl && preferredUrl.endsWith(`/${mergedFileName}`)
        ? [preferredUrl, ...defaultCandidates.filter((u) => u !== preferredUrl)]
        : defaultCandidates;

    let lastStatus: number | null = null;
    for (const baseUrl of candidates) {
      const fetchUrl = `${baseUrl}?t=${Date.now()}`;
      this.appendLog(
        langManager.lang === 'uk'
          ? `[GitHub] Завантаження ${mergedFileName}...`
          : `[GitHub] Downloading ${mergedFileName}...`
      );
      onProgress?.({ loaded: 0, total: knownSizeBytes || 0, percent: 0 });
      try {
        const res = await fetch(fetchUrl, { cache: 'no-store' });
        lastStatus = res.status;
        if (res.status !== 200) continue;

        const contentType = res.headers.get('content-type') || '';
        const lenHeader = res.headers.get('content-length');
        const parsedLen = lenHeader ? parseInt(lenHeader, 10) : 0;
        const totalBytes =
          Number.isFinite(parsedLen) && parsedLen > 0
            ? parsedLen
            : knownSizeBytes && knownSizeBytes > 0
            ? knownSizeBytes
            : 0;

        let data: Uint8Array;
        const reader = res.body?.getReader();

        if (reader) {
          const chunks: Uint8Array[] = [];
          let loaded = 0;
          let lastEmitMs = 0;

          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (value && value.byteLength > 0) {
              chunks.push(value);
              loaded += value.byteLength;
              const now = performance.now();
              if (now - lastEmitMs >= 60) {
                lastEmitMs = now;
                const effectiveTotal = totalBytes > 0 ? Math.max(totalBytes, loaded) : 0;
                const pct =
                  effectiveTotal > 0
                    ? Math.min(99, Math.round((loaded / effectiveTotal) * 100))
                    : null;
                onProgress?.({ loaded, total: effectiveTotal, percent: pct });
              }
            }
          }

          data = new Uint8Array(loaded);
          let offset = 0;
          for (const c of chunks) {
            data.set(c, offset);
            offset += c.byteLength;
          }
          onProgress?.({ loaded, total: loaded, percent: 100 });
        } else {
          const buf = await res.arrayBuffer();
          data = new Uint8Array(buf);
          onProgress?.({ loaded: data.length, total: data.length, percent: 100 });
        }

        const headerAscii = String.fromCharCode(...data.slice(0, Math.min(15, data.length))).toLowerCase();
        if (
          contentType.includes('text/html') ||
          headerAscii.startsWith('<!doctype') ||
          headerAscii.startsWith('<html') ||
          data.length < 1024
        ) {
          continue;
        }

        this.appendLog(
          langManager.lang === 'uk'
            ? `[GitHub] Завантажено ${mergedFileName} (${(data.length / 1024).toFixed(1)} KB)`
            : `[GitHub] Downloaded ${mergedFileName} (${(data.length / 1024).toFixed(1)} KB)`
        );
        return { name: mergedFileName, data, url: baseUrl };
      } catch {
        // try next candidate
      }
    }

    const uk = langManager.lang === 'uk';
    throw new Error(
      lastStatus
        ? uk
          ? `Не вдалося завантажити ${mergedFileName} з GitHub (HTTP ${lastStatus}). Перевірте інтернет або виберіть .bin файл у «Додатково».`
          : `Failed to download ${mergedFileName} from GitHub (HTTP ${lastStatus}). Check internet or select a .bin file in "Advanced".`
        : uk
        ? `Не вдалося завантажити ${mergedFileName} з GitHub. Перевірте інтернет або виберіть .bin файл у «Додатково».`
        : `Failed to download ${mergedFileName} from GitHub. Check internet or select a .bin file in "Advanced".`
    );
  }

  /**
   * Request a USB Serial port immediately within a user click gesture.
   * Returns null if the user dismissed the browser port picker.
   */
  public async requestSerialPort(): Promise<SerialPort | null> {
    if (!isWebSerialSupported()) {
      throw new Error(
        langManager.lang === 'uk'
          ? 'Потрібен Google Chrome або Microsoft Edge на комп’ютері.'
          : 'Google Chrome or Microsoft Edge on desktop is required.'
      );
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

  private async ensurePortClosed(port: SerialPort | null): Promise<void> {
    if (!port) return;
    if (port.readable || port.writable) {
      try {
        if (port.readable?.locked) {
          const reader = port.readable.getReader();
          await reader.cancel();
          reader.releaseLock();
        }
      } catch {
        // ignore reader unlock errors
      }
      try {
        await port.close();
      } catch {
        // ignore close errors
      }
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }

  /**
   * After flashing ESP32-S3/C3 over native USB (VID 0x303a), wait up to 5 s for the
   * port to appear. If it does not appear within 5 s, flag needsManualReset so the UI
   * shows "Press RESET" and keep waiting automatically up to 60 s.
   */
  private async waitForNativeUsbPort(previousPort: SerialPort, uk: boolean): Promise<SerialPort> {
    if (typeof navigator === 'undefined' || !('serial' in navigator)) {
      return previousPort;
    }

    const origInfo = previousPort.getInfo?.() || {};
    const matchesDevice = (p: SerialPort): boolean => {
      const info = p.getInfo?.() || {};
      if (info.usbVendorId === 0x303a) return true;
      if (origInfo.usbVendorId && info.usbVendorId === origInfo.usbVendorId) return true;
      return p === previousPort;
    };

    const findPort = async (): Promise<SerialPort | null> => {
      try {
        const ports = await navigator.serial.getPorts();
        return ports.find(matchesDevice) || null;
      } catch {
        return null;
      }
    };

    // Give USB-Serial/JTAG a brief moment to start re-enumerating after reset pulse
    await new Promise((r) => setTimeout(r, 900));
    const immediate = await findPort();
    if (immediate) {
      this.needsManualReset = false;
      this.waitingForPort = false;
      this.notify();
      return immediate;
    }

    this.waitingForPort = true;
    this.notify();

    return await new Promise<SerialPort>((resolve) => {
      let settled = false;
      let promptTimer: ReturnType<typeof setTimeout> | null = null;
      let totalTimer: ReturnType<typeof setTimeout> | null = null;
      let pollTimer: ReturnType<typeof setInterval> | null = null;

      const finish = (p: SerialPort, found: boolean) => {
        if (settled) return;
        settled = true;
        if (promptTimer) clearTimeout(promptTimer);
        if (totalTimer) clearTimeout(totalTimer);
        if (pollTimer) clearInterval(pollTimer);
        navigator.serial.removeEventListener('connect', onConnect);
        this.waitingForPort = false;
        this.needsManualReset = !found;
        this.notify();
        resolve(p);
      };

      const onConnect = (ev: Event) => {
        const target = (ev as unknown as { target?: SerialPort }).target;
        if (target && matchesDevice(target)) {
          this.appendLog(
            uk ? '[USB] Порт знову знайдено після перезавантаження.' : '[USB] Port reappeared after reset.'
          );
          finish(target, true);
        }
      };

      navigator.serial.addEventListener('connect', onConnect);

      pollTimer = setInterval(async () => {
        const p = await findPort();
        if (p) {
          this.appendLog(
            uk ? '[USB] Порт готовий до передачі налаштувань.' : '[USB] Port ready for provisioning.'
          );
          finish(p, true);
        }
      }, 300);

      promptTimer = setTimeout(() => {
        if (settled) return;
        this.needsManualReset = true;
        this.appendLog(
          uk
            ? '[USB] Порт не з’явився за 5 с — натисніть RESET на платі. Автоматично чекаю порт до 60 с...'
            : '[USB] Port did not reappear within 5 s — press RESET on the board. Waiting automatically up to 60 s...'
        );
        this.notify();
      }, 4100); // 900ms initial wait + 4100ms = 5s total

      totalTimer = setTimeout(() => {
        this.appendLog(
          uk
            ? '[USB] Час автоматичного очікування порту вийшов (60 с). Натисніть RESET і повторіть крок 3.'
            : '[USB] Automatic port wait timed out (60 s). Press RESET and retry Step 3.'
        );
        finish(previousPort, false);
      }, 59100); // 900ms initial + 59100ms = 60s total
    });
  }

  /**
   * Connect to ESP32-S3 via Web Serial API and flash binary using esptool-js
   */
  public async flashBinary(options: FlashBinaryOptions): Promise<boolean> {
    if (this.isBusy) {
      throw new Error(
        langManager.lang === 'uk' ? 'Прошивка вже триває...' : 'Flashing is already in progress...'
      );
    }

    if (!isWebSerialSupported()) {
      throw new Error(
        langManager.lang === 'uk'
          ? 'Потрібен Google Chrome або Microsoft Edge на комп’ютері.'
          : 'Google Chrome or Microsoft Edge on desktop is required.'
      );
    }

      const {
      data,
      address,
      baudrate = 921600,
      eraseAll = false,
      fileName = 'firmware.bin',
      port: providedPort,
      expectedChip,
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
      const uk = langManager.lang === 'uk';
      if (!port) {
        this.appendLog(
          uk
            ? `[WebSerial] Запит USB-порту (швидкість: ${baudrate} baud, адреса: 0x${address.toString(16).toUpperCase()})...`
            : `[WebSerial] Requesting USB port (baudrate: ${baudrate}, address: 0x${address.toString(16).toUpperCase()})...`
        );
        port = await this.requestSerialPort();
        if (!port) {
          throw new Error(uk ? 'Вибір USB-порту скасовано.' : 'USB port selection cancelled.');
        }
      }

      await this.ensurePortClosed(port);

      let esploader: ESPLoader;
      let chipName: string;

      try {
        transport = new Transport(port, false);
        esploader = new ESPLoader({
          transport,
          baudrate,
          terminal,
          debugLogging: false,
        });

        this.appendLog(
          uk ? '[ESPLoader] Підключення до завантажувача ESP32...' : '[ESPLoader] Connecting to ESP32 bootloader...'
        );
        chipName = await esploader.main('default_reset');
      } catch (firstErr: any) {
        const firstMsg = (firstErr?.message || String(firstErr)).toLowerCase();
        const isTransientOpenError =
          firstMsg.includes('failed to open serial port') ||
          firstMsg.includes('already open') ||
          firstMsg.includes('invalidstateerror');

        if (!isTransientOpenError) {
          throw firstErr;
        }

        this.appendLog(
          uk
            ? '[WebSerial] Повторна спроба відкрити порт через 500 мс...'
            : '[WebSerial] Retrying port open in 500 ms...'
        );
        await this.ensurePortClosed(port);
        await new Promise((resolve) => setTimeout(resolve, 450));

        transport = new Transport(port, false);
        esploader = new ESPLoader({
          transport,
          baudrate,
          terminal,
          debugLogging: false,
        });
        chipName = await esploader.main('default_reset');
      }

      this.state.chipName = chipName;
      this.notify();

      if (expectedChip) {
        const normDetected = String(chipName || '').toLowerCase().replace(/[^a-z0-9]/g, '');
        if (!normDetected.includes(expectedChip)) {
          const expectedLabel = expectedChip === 'esp32c3' ? 'ESP32-C3' : 'ESP32-S3';
          const suggestedLabel = normDetected.includes('esp32c3')
            ? 'ESP32-C3 Super Mini'
            : normDetected.includes('esp32s3')
            ? 'ESP32-S3 Super Mini'
            : chipName;
          throw new Error(
            uk
              ? `Невідповідність плати: підключено чип «${chipName}», але обрано прошивку для ${expectedLabel}. Запис скасовано — оберіть плату «${suggestedLabel}» та спробуйте знову.`
              : `Chip mismatch: connected chip is "${chipName}", but firmware for ${expectedLabel} was selected. Write aborted — select "${suggestedLabel}" and try again.`
          );
        }
      }

      const detectedSize = await esploader.detectFlashSize();
      this.state.flashSize = detectedSize;
      this.notify();

      if (eraseAll) {
        this.state.status = 'erasing';
        this.notify();
        this.appendLog(uk ? '[ESPLoader] Повне очищення флеш-пам’яті...' : '[ESPLoader] Erasing full flash...');
      } else {
        this.state.status = 'flashing';
        this.notify();
      }

      this.appendLog(
        uk
          ? `[Flash] Запис ${fileName} (${data.length} байт) за адресою 0x${address.toString(16).toUpperCase()}...`
          : `[Flash] Writing ${fileName} (${data.length} bytes) at address 0x${address.toString(16).toUpperCase()}...`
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
            this.appendLog(
              uk
                ? `[Flash] Прогрес запису: ${pct}% (${written}/${total} байт)`
                : `[Flash] Write progress: ${pct}% (${written}/${total} bytes)`
            );
          }
          this.notify();
        },
      });

      this.state.status = 'resetting';
      this.state.percent = 100;
      this.needsManualReset = false;
      this.waitingForPort = false;
      this.notify();

      const portInfo = port.getInfo?.() || {};
      const isNativeUsb = portInfo.usbVendorId === 0x303a;

      this.appendLog(
        uk
          ? isNativeUsb
            ? '[ESPLoader] Прошивку записано! Виконуємо скидання USB-Serial/JTAG...'
            : '[ESPLoader] Прошивку записано! Виконуємо перезавантаження...'
          : isNativeUsb
          ? '[ESPLoader] Firmware written! Performing USB-Serial/JTAG reset...'
          : '[ESPLoader] Firmware written! Resetting board...'
      );

      try {
        if (isNativeUsb) {
          // esptool-js HardReset only calls setRTS(false) without pulsing RTS=true first,
          // and UsbJtagSerialReset asserts DTR=true (download mode latch).
          // Keep DTR=false (IO0=HIGH) and pulse RTS (EN=LOW -> HIGH) via custom_reset.
          await esploader.after('custom_reset', false, 'D0|R0|W50|R1|W100|R0|W50|D0');
        } else {
          await esploader.after('hard_reset', false);
        }
      } catch {
        // Native USB CDC disconnects immediately on reset — expected on ESP32-S3/C3
        this.appendLog(
          uk
            ? '[ESPLoader] USB-порт переініціалізовано після перезавантаження плати.'
            : '[ESPLoader] USB port re-enumerated after board reset.'
        );
      }

      // Explicit hardware reset fallback for classic UART bridges (not native USB, already pulsed above)
      if (!isNativeUsb && port && (port.readable || port.writable)) {
        try {
          await port.setSignals({ dataTerminalReady: false, requestToSend: true });
          await new Promise((r) => setTimeout(r, 100));
          await port.setSignals({ dataTerminalReady: false, requestToSend: false });
        } catch {
          // Ignore if port disconnected during hard reset
        }
      }

      // Always release esptool transport & serial port BEFORE notifying status='done' so Web Serial provisioning has exclusive access
      if (transport) {
        try {
          await transport.disconnect();
        } catch {
          // ignore disconnect errors after reset
        }
        transport = null;
      }
      if (port && (port.readable || port.writable)) {
        try {
          await port.close();
        } catch {
          // ignore if already closed by transport
        }
      }

      if (isNativeUsb && port) {
        port = await this.waitForNativeUsbPort(port, uk);
      }

      this.lastFlashedPort = port;
      this.state.status = 'done';
      this.appendLog(
        uk
          ? '[OK] ✅ Прошивку успішно завершено! Можна переходити до Кроку 3.'
          : '[OK] ✅ Flashing completed! You can proceed to Step 3.'
      );
      this.notify();
      return true;
    } catch (err: any) {
      const uk = langManager.lang === 'uk';
      const msg = err?.message || String(err);
      const lower = msg.toLowerCase();
      this.state.status = 'error';
      this.state.error = msg;
      this.appendLog(uk ? `[ПОМИЛКА] ❌ ${msg}` : `[ERROR] ❌ ${msg}`);

      if (
        lower.includes('failed to open serial port') ||
        lower.includes('serialport') ||
        lower.includes('access') ||
        lower.includes('in use')
      ) {
        this.appendLog(
          uk
            ? '[ПІДКАЗКА] Порт зайнятий або плата перезавантажується: 1) Закрийте Arduino IDE, монітор порту чи інші вкладки з цим портом. 2) Переведіть ESP32-S3 у режим прошивки вручну: затисніть BOOT → натисніть і відпустіть RESET → відпустіть BOOT → знову натисніть «Прошити». 3) Якщо ви на Linux, додайте права: sudo usermod -aG dialout $USER.'
            : '[HINT] Port is busy or board is rebooting: 1) Close Arduino IDE, Serial Monitor, or other tabs using this port. 2) Enter bootloader mode manually: hold BOOT → press & release RESET → release BOOT → click "Flash" again. 3) On Linux, add permission: sudo usermod -aG dialout $USER.'
        );
      } else if (
        lower.includes('failed to connect') ||
        lower.includes('timed out') ||
        lower.includes('sync')
      ) {
        this.appendLog(
          uk
            ? '[ПІДКАЗКА] Для ESP32-S3 Super Mini: затисніть кнопку BOOT, натисніть і відпустіть RESET, потім відпустіть BOOT і спробуйте ще раз.'
            : '[HINT] For ESP32-S3 Super Mini: hold the BOOT button, press and release RESET, then release BOOT and try again.'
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
      if (port && (port.readable || port.writable)) {
        try {
          await port.close();
        } catch {
          // ignore if already closed by transport
        }
      }
      this.isBusy = false;
    }
  }

  public async eraseFlashOnly(options: {
    baudrate?: 921600 | 460800 | 115200;
    port?: SerialPort;
  } = {}): Promise<boolean> {
    if (!isWebSerialSupported()) {
      throw new Error(
        langManager.lang === 'uk'
          ? 'Потрібен Google Chrome або Microsoft Edge на комп’ютері.'
          : 'Google Chrome or Microsoft Edge on desktop is required.'
      );
    }
    if (this.isBusy) {
      throw new Error(
        langManager.lang === 'uk'
          ? 'Операція з USB-портом вже виконується.'
          : 'Another USB serial operation is already running.'
      );
    }

    const { baudrate = 921600, port: providedPort } = options;

    this.isBusy = true;
    this.state = {
      status: 'connecting',
      percent: 0,
      writtenBytes: 0,
      totalBytes: 0,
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
      const uk = langManager.lang === 'uk';
      if (!port) {
        this.appendLog(
          uk
            ? `[WebSerial] Запит USB-порту для повного стирання (швидкість: ${baudrate} baud)...`
            : `[WebSerial] Requesting USB port for full erase (baudrate: ${baudrate})...`
        );
        port = await this.requestSerialPort();
        if (!port) {
          throw new Error(uk ? 'Вибір USB-порту скасовано.' : 'USB port selection cancelled.');
        }
      }

      await this.ensurePortClosed(port);

      let esploader: ESPLoader;
      let chipName: string;

      try {
        transport = new Transport(port, false);
        esploader = new ESPLoader({
          transport,
          baudrate,
          terminal,
          debugLogging: false,
        });
        this.appendLog(
          uk ? '[ESPLoader] Підключення до завантажувача ESP32...' : '[ESPLoader] Connecting to ESP32 bootloader...'
        );
        chipName = await esploader.main('default_reset');
      } catch (firstErr: any) {
        const firstMsg = (firstErr?.message || String(firstErr)).toLowerCase();
        const isTransientOpenError =
          firstMsg.includes('failed to open serial port') ||
          firstMsg.includes('already open') ||
          firstMsg.includes('invalidstateerror');

        if (!isTransientOpenError) {
          throw firstErr;
        }

        this.appendLog(
          uk
            ? '[WebSerial] Повторна спроба відкрити порт через 500 мс...'
            : '[WebSerial] Retrying port open in 500 ms...'
        );
        await this.ensurePortClosed(port);
        await new Promise((resolve) => setTimeout(resolve, 450));

        transport = new Transport(port, false);
        esploader = new ESPLoader({
          transport,
          baudrate,
          terminal,
          debugLogging: false,
        });
        chipName = await esploader.main('default_reset');
      }

      this.state.chipName = chipName;
      const detectedSize = await esploader.detectFlashSize();
      this.state.flashSize = detectedSize;
      this.state.status = 'erasing';
      this.state.percent = 50;
      this.notify();

      this.appendLog(
        uk
          ? `[ESPLoader] Повне стирання флеш-пам’яті (${chipName}, ${detectedSize})...`
          : `[ESPLoader] Erasing entire flash (${chipName}, ${detectedSize})...`
      );
      await esploader.eraseFlash();

      this.state.percent = 100;
      this.state.status = 'done';
      this.appendLog(
        uk
          ? '[OK] ✅ Флеш-пам’ять повністю стерто. Тепер прошийте плату в розділі вище.'
          : '[OK] ✅ Entire flash erased. Now flash the firmware in the section above.'
      );
      this.notify();
      return true;
    } catch (err: any) {
      const uk = langManager.lang === 'uk';
      const msg = err?.message || String(err);
      this.state.status = 'error';
      this.state.error = msg;
      this.appendLog(uk ? `[ПОМИЛКА] ❌ ${msg}` : `[ERROR] ❌ ${msg}`);
      this.notify();
      return false;
    } finally {
      if (transport) {
        try {
          await transport.disconnect();
        } catch {
          // ignore disconnect errors
        }
      }
      if (port && (port.readable || port.writable)) {
        try {
          await port.close();
        } catch {
          // ignore if already closed
        }
      }
      this.isBusy = false;
    }
  }
}

export const espWebFlasher = new EspWebFlasherService();
