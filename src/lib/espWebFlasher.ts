import { ESPLoader, Transport, IEspLoaderTerminal } from 'esptool-js';
import { langManager, translations } from './i18n';
import { md5FilledFF, md5Uint8Array } from './md5';

export type FlashStatus =
  | 'idle'
  | 'connecting'
  | 'erasing'
  | 'flashing'
  | 'verifying_md5'
  | 'resetting'
  | 'verifying_boot'
  | 'verifying_erase'
  | 'done'
  | 'error';

export type VerificationCheckStatus = 'pending' | 'pass' | 'warn' | 'fail';

export interface BootPongInfo {
  role?: string;
  board?: string;
  lang?: string;
  version?: string;
  imageKey?: string;
}

export interface FlashVerificationReport {
  chipMatch: VerificationCheckStatus;
  writeImage: VerificationCheckStatus;
  md5Match: VerificationCheckStatus;
  boardBooted: VerificationCheckStatus;
  roleVersionMatch: VerificationCheckStatus;
  localMd5?: string;
  flashMd5?: string;
  bootInfo?: BootPongInfo;
  mismatchWarnings?: string[];
  bootTimedOut?: boolean;
}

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

export interface ManifestRollbackEntry {
  version: string;
  date?: string;
  appUrl: string;
  mergedUrl?: string;
  sizeApp?: number;
  sizeMerged?: number;
  sha256App?: string;
  sha256Merged?: string;
  appMd5?: string;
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
  previousVersion?: ManifestRollbackEntry;
  history?: ManifestRollbackEntry[];
}

export interface FirmwareManifest {
  version: string;
  generatedAt?: string;
  knownBadVersions?: string[];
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
  md5Mismatch: boolean;
  eraseVerified: boolean | null;
  verificationReport: FlashVerificationReport | null;
}

export interface FlashBinaryOptions {
  data: Uint8Array;
  address: number; // 0x0 for merged.bin, 0x10000 for app.bin
  baudrate?: 921600 | 460800 | 115200;
  eraseAll?: boolean;
  fileName?: string;
  port?: SerialPort;
  expectedChip?: 'esp32s3' | 'esp32c3';
  expectedTarget?: FirmwareTargetConfig;
  expectedVersion?: string | null;
}

export function isWebSerialSupported(): boolean {
  return typeof navigator !== 'undefined' && 'serial' in navigator;
}

export type SerialUserOs = 'windows' | 'macos' | 'linux' | 'unknown';

export function detectUserOs(): SerialUserOs {
  if (typeof navigator === 'undefined') return 'unknown';
  const navAny = navigator as Navigator & { userAgentData?: { platform?: string } };
  const hintPlatform = String(navAny.userAgentData?.platform || '').toLowerCase();
  const platform = String(navigator.platform || '').toLowerCase();
  const ua = String(navigator.userAgent || '').toLowerCase();
  const combined = `${hintPlatform} ${platform} ${ua}`;

  if (hintPlatform.includes('win') || platform.includes('win') || ua.includes('windows')) {
    return 'windows';
  }
  if (
    hintPlatform.includes('mac') ||
    platform.includes('mac') ||
    (ua.includes('macintosh') && !ua.includes('iphone') && !ua.includes('ipad'))
  ) {
    return 'macos';
  }
  // Exclude Android devices so they never receive desktop Linux dialout instructions
  if (
    !ua.includes('android') &&
    (hintPlatform.includes('linux') ||
      platform.includes('linux') ||
      combined.includes('x11') ||
      ua.includes('linux'))
  ) {
    return 'linux';
  }
  return 'unknown';
}

export function getSerialUserOsLabel(os: SerialUserOs = detectUserOs()): string {
  if (os === 'windows') return 'Windows';
  if (os === 'macos') return 'macOS';
  if (os === 'linux') return 'Linux';
  return '';
}

export function isSerialOpenPortError(rawError: string): boolean {
  const lower = rawError.toLowerCase();
  return (
    lower.includes("failed to execute 'open' on 'serialport'") ||
    lower.includes('failed to open serial port') ||
    lower.includes('не вдалося відкрити послідовний порт') ||
    lower.includes('serialport') ||
    lower.includes('already open') ||
    lower.includes('invalidstateerror') ||
    lower.includes('in use') ||
    lower.includes('access')
  );
}

export function isEspressifNativeUsbPort(port: SerialPort | null | undefined): boolean {
  if (!port || typeof port.getInfo !== 'function') return false;
  try {
    const info = port.getInfo();
    return info?.usbVendorId === 0x303a && info?.usbProductId === 0x1001;
  } catch {
    return false;
  }
}

export function getOpenPortTipsForOs(
  lang: 'uk' | 'en' = langManager.lang,
  os: SerialUserOs = detectUserOs(),
  options?: { isNativeUsb?: boolean }
): string[] {
  const errs = translations[lang].flasherPage.errors;
  const osTips =
    os === 'windows' && options?.isNativeUsb
      ? errs.openPortNativeUsbWindowsTips
      : errs.openPortTipsByOs[os];
  return [...errs.openPortTipsCommon, ...osTips];
}

export interface DownloadProgress {
  loaded: number;
  total: number; // 0 if unknown
  percent: number | null;
}

export interface UsbChipDetection {
  board: FirmwareBoard | null;
  label: string | null;
  vendorId: number | null;
  productId: number | null;
  supported: boolean;
  /** True when VID:PID is 0x303A:0x1001, shared by ESP32-S3 and ESP32-C3 native USB Serial/JTAG */
  ambiguousNativeUsb: boolean;
}

export interface SerialProbeResult {
  version: string | null;
  role: FirmwareRole | null;
  board: FirmwareBoard | null;
  lang: FirmwareLang | null;
  imageKey: string | null;
  source: 'pong' | 'boot_log' | 'none';
  rawLine: string | null;
}

/**
 * Best-effort ESP32 board detection from Web Serial port.getInfo().
 * Keeps full backwards compatibility when getInfo() is missing or omits USB IDs.
 * - 0x303A:0x1002 -> ESP32-C3
 * - 0x303A (e.g. 0x1001 or 0x0002) -> ESP32-S3 (0x1001 flagged ambiguous because S3 & C3 share it)
 */
export function detectBoardFromPortInfo(port: SerialPort | null | undefined): UsbChipDetection {
  if (!port || typeof port.getInfo !== 'function') {
    return {
      board: null,
      label: null,
      vendorId: null,
      productId: null,
      supported: false,
      ambiguousNativeUsb: false,
    };
  }
  let info: SerialPortInfo = {};
  try {
    info = port.getInfo() || {};
  } catch {
    return {
      board: null,
      label: null,
      vendorId: null,
      productId: null,
      supported: false,
      ambiguousNativeUsb: false,
    };
  }
  const vid = typeof info.usbVendorId === 'number' ? info.usbVendorId : null;
  const pid = typeof info.usbProductId === 'number' ? info.usbProductId : null;
  if (vid === null) {
    return {
      board: null,
      label: null,
      vendorId: null,
      productId: pid,
      supported: false,
      ambiguousNativeUsb: false,
    };
  }
  if (vid === 0x303a) {
    if (pid === 0x1002) {
      return {
        board: 'c3',
        label: 'ESP32-C3',
        vendorId: vid,
        productId: pid,
        supported: true,
        ambiguousNativeUsb: false,
      };
    }
    return {
      board: 's3',
      label: 'ESP32-S3',
      vendorId: vid,
      productId: pid,
      supported: true,
      ambiguousNativeUsb: pid === 0x1001,
    };
  }
  return {
    board: null,
    label: null,
    vendorId: vid,
    productId: pid,
    supported: true,
    ambiguousNativeUsb: false,
  };
}

/**
 * Extract firmware version from ESP32 boot log lines such as:
 *   "[Main] JBD BMS Distributed ESP-NOW Mesh v1.2.3"
 *   "FW_VERSION: 1.2.3"
 */
export function parseVersionFromBootLine(line: string): string | null {
  const clean = line.replace(/\r/g, '').trim();
  if (!clean) return null;
  const meshMatch = /JBD\s+BMS\s+Distributed\s+ESP-NOW\s+Mesh\s+v?(\d+\.\d+\.\d+(?:[-+.\w]*)?)/i.exec(clean);
  if (meshMatch?.[1]) return meshMatch[1];
  const fwMatch = /\bFW_VERSION\b\s*[:=]\s*v?(\d+\.\d+\.\d+(?:[-+.\w]*)?)/i.exec(clean);
  if (fwMatch?.[1]) return fwMatch[1];
  return null;
}

function parseFlashSizeBytes(detectedSize: string | null | undefined): number {
  const m = /^(\d+)\s*MB$/i.exec(String(detectedSize || '').trim());
  const mb = m ? parseInt(m[1], 10) : 4;
  return (Number.isFinite(mb) && mb > 0 ? mb : 4) * 1024 * 1024;
}

function createInitialVerificationReport(): FlashVerificationReport {
  return {
    chipMatch: 'pending',
    writeImage: 'pending',
    md5Match: 'pending',
    boardBooted: 'pending',
    roleVersionMatch: 'pending',
  };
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
    md5Mismatch: false,
    eraseVerified: null,
    verificationReport: null,
  };

  public logs: string[] = [];
  public lastFlashedPort: SerialPort | null = null;
  public connectedPort: SerialPort | null = null;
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
    if (
      this.logs.length > 0 &&
      (clean.startsWith('Connecting...') || translated.startsWith('Підключення...')) &&
      this.logs[this.logs.length - 1].length > 0
    ) {
      this.logs.push(translated);
    } else if (this.logs.length === 0) {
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
      md5Mismatch: false,
      eraseVerified: null,
      verificationReport: null,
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

  private async ensurePortClosed(port: SerialPort | null): Promise<boolean> {
    if (!port) return true;
    if (!port.readable && !port.writable) return true;

    // Wait briefly if another reader/writer is still finishing release instead of calling getReader() on a locked stream
    const lockWaitDeadline = Date.now() + 600;
    while ((port.readable?.locked || port.writable?.locked) && Date.now() < lockWaitDeadline) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    if (port.readable?.locked || port.writable?.locked) {
      console.warn('[WebSerial] Port streams are still locked before close', {
        readableLocked: Boolean(port.readable?.locked),
        writableLocked: Boolean(port.writable?.locked),
      });
    }

    let closed = false;
    for (let attempt = 0; attempt < 2 && !closed; attempt++) {
      if (!port.readable && !port.writable) {
        closed = true;
        break;
      }
      try {
        await port.close();
        closed = true;
      } catch (err) {
        console.warn(`[WebSerial] port.close() attempt ${attempt + 1} failed:`, err);
        if (attempt === 0) {
          await new Promise((resolve) => setTimeout(resolve, 250));
        }
      }
    }

    // Give Windows usbser.sys a short window to finish releasing the COM handle
    await new Promise((resolve) => setTimeout(resolve, 200));
    return closed || (!port.readable && !port.writable);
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
      expectedTarget,
      expectedVersion,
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
      md5Mismatch: false,
      eraseVerified: null,
      verificationReport: createInitialVerificationReport(),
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
        if (transport) {
          try {
            await transport.disconnect();
          } catch {
            // ignore disconnect errors before retry
          }
          transport = null;
        }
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
          if (this.state.verificationReport) {
            this.state.verificationReport.chipMatch = 'fail';
          }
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
      if (this.state.verificationReport) {
        this.state.verificationReport.chipMatch = 'pass';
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
      let capturedLocalMd5 = md5Uint8Array(data);
      let capturedUncsize = data.length;
      let writePhaseCompleted = false;

      const md5MismatchErrorMsg = uk
        ? 'Прошивку записано з помилкою. Повторіть запис (змініть кабель або швидкість на 460800)'
        : 'Firmware write verification failed (MD5 mismatch). Retry flashing (try another USB cable or 460800 baud rate)';

      try {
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
          calculateMD5Hash: (image: Uint8Array) => {
            const digest = md5Uint8Array(image);
            capturedLocalMd5 = digest;
            capturedUncsize = image.length;
            return digest;
          },
          reportProgress: (_fileIndex: number, written: number, total: number) => {
            this.state.status = 'flashing';
            this.state.writtenBytes = written;
            this.state.totalBytes = total;
            const pct = total > 0 ? Math.min(100, Math.round((written / total) * 100)) : 0;
            this.state.percent = pct;
            if (total > 0 && written >= total) {
              writePhaseCompleted = true;
            }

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
      } catch (writeErr: any) {
        const wMsg = String(writeErr?.message || writeErr || '').toLowerCase();
        if (wMsg.includes('md5') && wMsg.includes('does not match')) {
          if (this.state.verificationReport) {
            this.state.verificationReport.writeImage = writePhaseCompleted ? 'pass' : 'fail';
            this.state.verificationReport.md5Match = 'fail';
            this.state.verificationReport.localMd5 = capturedLocalMd5;
          }
          this.state.md5Mismatch = true;
          throw new Error(md5MismatchErrorMsg);
        }
        if (this.state.verificationReport) {
          this.state.verificationReport.writeImage = 'fail';
        }
        throw writeErr;
      }

      if (this.state.verificationReport) {
        this.state.verificationReport.writeImage = 'pass';
        this.state.verificationReport.localMd5 = capturedLocalMd5;
      }

      this.state.status = 'verifying_md5';
      this.state.percent = 100;
      this.notify();

      this.appendLog(
        uk
          ? `[Verify] Перевірка MD5 у флеш-пам’яті (${capturedUncsize} байт)...`
          : `[Verify] Checking flash MD5 (${capturedUncsize} bytes)...`
      );
      const flashMd5 = String(await esploader.flashMd5sum(address, capturedUncsize)).toLowerCase();
      if (this.state.verificationReport) {
        this.state.verificationReport.flashMd5 = flashMd5;
      }
      if (flashMd5 !== capturedLocalMd5) {
        if (this.state.verificationReport) {
          this.state.verificationReport.md5Match = 'fail';
        }
        this.state.md5Mismatch = true;
        throw new Error(md5MismatchErrorMsg);
      }
      if (this.state.verificationReport) {
        this.state.verificationReport.md5Match = 'pass';
      }
      this.appendLog(
        uk
          ? `[Verify] ✔ MD5 збігається (${flashMd5}).`
          : `[Verify] ✔ MD5 matches (${flashMd5}).`
      );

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

      this.state.status = 'verifying_boot';
      this.notify();
      this.appendLog(
        uk
          ? '[Verify] Очікування запуску плати по USB Serial (до 25 с)...'
          : '[Verify] Waiting for board boot ping over USB Serial (up to 25 s)...'
      );

      const bootPong = port ? await this.pingBootedBoard(port, 25000, uk) : null;
      if (this.state.verificationReport) {
        if (bootPong) {
          this.state.verificationReport.boardBooted = 'pass';
          this.state.verificationReport.bootInfo = bootPong;
          this.state.verificationReport.bootTimedOut = false;

          const warnings: string[] = [];
          if (expectedTarget) {
            if (bootPong.role && bootPong.role !== expectedTarget.role) {
              warnings.push(
                uk
                  ? `Роль плати: ${bootPong.role} (очікувалось ${expectedTarget.role})`
                  : `Board role: ${bootPong.role} (expected ${expectedTarget.role})`
              );
            }
            if (bootPong.imageKey && bootPong.imageKey !== expectedTarget.key) {
              warnings.push(
                uk
                  ? `Образ: ${bootPong.imageKey} (очікувалось ${expectedTarget.key})`
                  : `Image: ${bootPong.imageKey} (expected ${expectedTarget.key})`
              );
            }
          }
          if (
            expectedVersion &&
            bootPong.version &&
            bootPong.version !== 'dev' &&
            bootPong.version !== expectedVersion
          ) {
            warnings.push(
              uk
                ? `Версія: v${bootPong.version} (очікувалось v${expectedVersion})`
                : `Version: v${bootPong.version} (expected v${expectedVersion})`
            );
          }
          this.state.verificationReport.mismatchWarnings = warnings;
          this.state.verificationReport.roleVersionMatch = warnings.length > 0 ? 'warn' : 'pass';
          this.appendLog(
            uk
              ? `[Verify] ✔ Плата відповіла: ${bootPong.role || '?'}, v${bootPong.version || '?'}, ${bootPong.imageKey || '?'}`
              : `[Verify] ✔ Board replied: ${bootPong.role || '?'}, v${bootPong.version || '?'}, ${bootPong.imageKey || '?'}`
          );
        } else {
          this.state.verificationReport.boardBooted = 'fail';
          this.state.verificationReport.roleVersionMatch = 'pending';
          this.state.verificationReport.bootTimedOut = true;
          this.appendLog(
            uk
              ? '[Verify] ⚠ Плата не відповіла за 25 с: натисніть RESET'
              : '[Verify] ⚠ Board did not respond within 25 s: press RESET'
          );
        }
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

      if (isSerialOpenPortError(msg)) {
        const os = detectUserOs();
        const osLabel = getSerialUserOsLabel(os);
        const tips = getOpenPortTipsForOs(uk ? 'uk' : 'en', os, {
          isNativeUsb: isEspressifNativeUsbPort(port),
        });
        const numbered = tips.map((t, idx) => `${idx + 1}) ${t}`).join(' ');
        this.appendLog(
          uk
            ? `[ПІДКАЗКА${osLabel ? ` · ${osLabel}` : ''}] ${numbered}`
            : `[HINT${osLabel ? ` · ${osLabel}` : ''}] ${numbered}`
        );
      } else if (
        lower.includes('failed to connect') ||
        lower.includes('timed out') ||
        lower.includes('sync')
      ) {
        this.appendLog(
          uk
            ? '[ПІДКАЗКА] Сайт сам не натискає кнопки на платі — переведіть ESP32-S3 у режим прошивки вручну: затисніть кнопку BOOT, коротко натисніть і відпустіть RESET, потім відпустіть BOOT і спробуйте ще раз.'
            : '[HINT] This website cannot press buttons on the board — enter bootloader mode manually: hold BOOT, briefly press and release RESET, then release BOOT and try again.'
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
        await this.ensurePortClosed(port);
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
      md5Mismatch: false,
      eraseVerified: null,
      verificationReport: null,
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
        if (transport) {
          try {
            await transport.disconnect();
          } catch {
            // ignore disconnect errors before retry
          }
          transport = null;
        }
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
      this.state.percent = 40;
      this.notify();

      this.appendLog(
        uk
          ? `[ESPLoader] Повне стирання флеш-пам’яті (${chipName}, ${detectedSize})...`
          : `[ESPLoader] Erasing entire flash (${chipName}, ${detectedSize})...`
      );
      await esploader.eraseFlash();

      this.state.status = 'verifying_erase';
      this.state.percent = 75;
      this.notify();
      this.appendLog(
        uk
          ? '[Verify] Перевірка порожності флеш-пам’яті (0xFF)...'
          : '[Verify] Verifying blank flash regions (0xFF)...'
      );

      const totalFlashBytes = parseFlashSizeBytes(detectedSize);
      const endStart = Math.max(0, totalFlashBytes - 0x20000);
      const regions: Array<{ addr: number; size: number }> = [
        { addr: 0x0, size: 0x20000 },
        { addr: 0x8000, size: 0x1000 },
        { addr: 0x10000, size: 0x20000 },
      ];
      if (endStart > 0x30000) {
        regions.push({ addr: endStart, size: 0x20000 });
      }

      for (const reg of regions) {
        const expectedFfMd5 = md5FilledFF(reg.size);
        const actualMd5 = String(await esploader.flashMd5sum(reg.addr, reg.size)).toLowerCase();
        const addrHex = `0x${reg.addr.toString(16)}`;
        const endHex = `0x${(reg.addr + reg.size).toString(16)}`;
        if (actualMd5 !== expectedFfMd5) {
          this.state.eraseVerified = false;
          this.appendLog(
            uk
              ? `[Verify] ❌ Ділянка ${addrHex}–${endHex} не порожня (MD5=${actualMd5} != ${expectedFfMd5})`
              : `[Verify] ❌ Region ${addrHex}–${endHex} is not blank (MD5=${actualMd5} != ${expectedFfMd5})`
          );
          throw new Error(
            uk
              ? 'Не вся пам’ять стерта: повторіть стирання (BOOT+RESET, швидкість 115200)'
              : 'Not all flash memory is erased: retry erasing (BOOT+RESET, 115200 baud)'
          );
        }
        this.appendLog(
          uk
            ? `[Verify] ✔ ${addrHex}–${endHex}: порожньо (0xFF)`
            : `[Verify] ✔ ${addrHex}–${endHex}: blank (0xFF)`
        );
      }

      this.state.eraseVerified = true;
      this.state.percent = 100;
      this.state.status = 'done';
      this.appendLog(
        uk
          ? '[OK] ✅ Перевірено: плата порожня. Тепер її можна прошивати будь-якою програмою, у тому числі іншим проєктом.'
          : '[OK] ✅ Verified: board flash is blank. You can now flash any firmware, including another project.'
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
      if (isSerialOpenPortError(msg)) {
        const os = detectUserOs();
        const osLabel = getSerialUserOsLabel(os);
        const tips = getOpenPortTipsForOs(uk ? 'uk' : 'en', os, {
          isNativeUsb: isEspressifNativeUsbPort(port),
        });
        const numbered = tips.map((t, idx) => `${idx + 1}) ${t}`).join(' ');
        this.appendLog(
          uk
            ? `[ПІДКАЗКА${osLabel ? ` · ${osLabel}` : ''}] ${numbered}`
            : `[HINT${osLabel ? ` · ${osLabel}` : ''}] ${numbered}`
        );
      } else if (
        lower.includes('failed to connect') ||
        lower.includes('timed out') ||
        lower.includes('sync')
      ) {
        this.appendLog(
          uk
            ? '[ПІДКАЗКА] Сайт сам не натискає кнопки на платі — переведіть ESP32-S3 у режим прошивки вручну: затисніть кнопку BOOT, коротко натисніть і відпустіть RESET, потім відпустіть BOOT і спробуйте ще раз.'
            : '[HINT] This website cannot press buttons on the board — enter bootloader mode manually: hold BOOT, briefly press and release RESET, then release BOOT and try again.'
        );
      }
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
        await this.ensurePortClosed(port);
      }
      this.isBusy = false;
    }
  }

  /**
   * Ping the newly-flashed board over USB Serial at 115200 baud up to timeoutMs (25s).
   * Always closes the port afterwards so OnboardingWizard retains clean exclusive access.
   */
  public async pingBootedBoard(
    port: SerialPort,
    timeoutMs: number = 25000,
    uk: boolean = langManager.lang === 'uk'
  ): Promise<BootPongInfo | null> {
    const deadline = Date.now() + timeoutMs;
    await this.ensurePortClosed(port);

    let opened = false;
    while (!opened && Date.now() < deadline) {
      try {
        await port.open({ baudRate: 115200 });
        opened = true;
      } catch {
        await new Promise((r) => setTimeout(r, 400));
      }
    }
    if (!opened || !port.readable || !port.writable) {
      await this.ensurePortClosed(port);
      return null;
    }

    try {
      await port.setSignals({ dataTerminalReady: false, requestToSend: false });
    } catch {
      // ignore if USB adapter does not support setSignals
    }

    let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
    let activeWriter: WritableStreamDefaultWriter<Uint8Array> | null = null;
    let inFlightPing: Promise<void> | null = null;
    let readLoop: Promise<void> | null = null;
    let stopped = false;

    try {
      reader = port.readable.getReader();
      const decoder = new TextDecoder('utf-8');
      const encoder = new TextEncoder();
      let lineBuffer = '';
      let resolvePong: ((info: BootPongInfo | null) => void) | null = null;

      const pongPromise = new Promise<BootPongInfo | null>((resolve) => {
        resolvePong = resolve;
      });

      const handleLine = (raw: string) => {
        const line = raw.trim();
        if (!line || !line.startsWith('{') || !line.endsWith('}')) return;
        try {
          const parsed = JSON.parse(line) as {
            ok?: boolean;
            pong?: boolean;
            role?: string;
            board?: string;
            lang?: string;
            version?: string;
            imageKey?: string;
          };
          if (parsed.ok === true && parsed.pong === true) {
            resolvePong?.({
              role: parsed.role ? String(parsed.role) : undefined,
              board: parsed.board ? String(parsed.board) : undefined,
              lang: parsed.lang ? String(parsed.lang) : undefined,
              version: parsed.version ? String(parsed.version) : undefined,
              imageKey: parsed.imageKey ? String(parsed.imageKey) : undefined,
            });
          }
        } catch {
          // Ignore partial or non-matching JSON lines
        }
      };

      readLoop = (async () => {
        try {
          while (!stopped && reader) {
            const { value, done } = await reader.read();
            if (done) break;
            if (!value) continue;
            lineBuffer += decoder.decode(value, { stream: true });
            const lines = lineBuffer.split(/\r?\n/);
            lineBuffer = lines.pop() ?? '';
            for (const l of lines) handleLine(l);
            if (lineBuffer.length > 4096) lineBuffer = lineBuffer.slice(-512);
          }
        } catch {
          // Ignore read errors during closing
        }
      })();

      const sendPing = () => {
        if (stopped || inFlightPing || !port.writable || port.writable.locked) return;
        inFlightPing = (async () => {
          let writer: WritableStreamDefaultWriter<Uint8Array> | null = null;
          try {
            writer = port.writable!.getWriter();
            activeWriter = writer;
            await writer.write(encoder.encode('{"cmd":"ping"}\n'));
          } catch {
            // ignore transient write error while board boots
          } finally {
            if (writer) {
              try {
                writer.releaseLock();
              } catch {
                // ignore
              }
            }
            if (activeWriter === writer) activeWriter = null;
          }
        })().finally(() => {
          inFlightPing = null;
        });
      };

      let pingTimer: ReturnType<typeof setInterval> | null = null;
      let timeoutTimer: ReturnType<typeof setTimeout> | null = null;
      try {
        const remaining = Math.max(1000, deadline - Date.now());
        sendPing();
        pingTimer = setInterval(sendPing, 800);
        const result = await new Promise<BootPongInfo | null>((resolve) => {
          pongPromise.then(resolve);
          timeoutTimer = setTimeout(() => resolve(null), remaining);
        });
        return result;
      } finally {
        if (pingTimer) clearInterval(pingTimer);
        if (timeoutTimer) clearTimeout(timeoutTimer);
      }
    } catch {
      if (uk) {
        this.appendLog('[Verify] Не вдалося прочитати відповідь USB Serial після перезавантаження.');
      }
      return null;
    } finally {
      stopped = true;
      if (inFlightPing) {
        await Promise.race([
          inFlightPing,
          new Promise<void>((resolve) => setTimeout(resolve, 400)),
        ]);
      }
      if (activeWriter) {
        try {
          await activeWriter.abort();
        } catch {
          // ignore
        }
        try {
          activeWriter.releaseLock();
        } catch {
          // ignore
        }
        activeWriter = null;
      }
      if (reader) {
        try {
          await reader.cancel();
        } catch {
          // ignore
        }
        if (readLoop) {
          await Promise.race([
            readLoop,
            new Promise<void>((resolve) => setTimeout(resolve, 400)),
          ]);
        }
        try {
          reader.releaseLock();
        } catch {
          // ignore
        }
      }
      await this.ensurePortClosed(port);
    }
  }

  /**
   * Listen briefly to boot log lines (for FW_VERSION / "JBD BMS Distributed ESP-NOW Mesh vX.Y.Z")
   * while sending {"cmd":"ping"} so already-booted boards report version, role, board, lang & imageKey.
   * Always closes the port afterwards so flashBinary() retains clean exclusive access.
   */
  public async probeConnectedPort(
    port: SerialPort,
    timeoutMs: number = 3500
  ): Promise<SerialProbeResult> {
    const empty: SerialProbeResult = {
      version: null,
      role: null,
      board: null,
      lang: null,
      imageKey: null,
      source: 'none',
      rawLine: null,
    };
    if (!port || this.isBusy) return empty;
    this.connectedPort = port;
    await this.ensurePortClosed(port);

    try {
      await port.open({ baudRate: 115200 });
    } catch {
      return empty;
    }

    if (!port.readable) {
      await this.ensurePortClosed(port);
      return empty;
    }

    try {
      await port.setSignals({ dataTerminalReady: false, requestToSend: false });
    } catch {
      // ignore if USB adapter does not support setSignals
    }

    let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
    let stopped = false;
    let result: SerialProbeResult = { ...empty };
    let resolveDone: (() => void) | null = null;

    const donePromise = new Promise<void>((resolve) => {
      resolveDone = resolve;
    });

    const parseImageKeyHint = (key?: string) => {
      const m = /^jbd_(hub|node|repeater)_(s3|c3)_(uk|en)$/.exec(String(key || '').trim());
      if (!m) return {};
      return {
        role: m[1] as FirmwareRole,
        board: m[2] as FirmwareBoard,
        lang: m[3] as FirmwareLang,
      };
    };

    const handleLine = (raw: string) => {
      const line = raw.replace(/\r/g, '').trim();
      if (!line) return;

      // 1) JSON pong reply (highest priority: contains role, board, lang, version, imageKey)
      if (line.startsWith('{') && line.endsWith('}')) {
        try {
          const parsed = JSON.parse(line) as {
            ok?: boolean;
            pong?: boolean;
            role?: string;
            board?: string;
            lang?: string;
            version?: string;
            imageKey?: string;
          };
          if (parsed.ok === true && parsed.pong === true) {
            const keyInfo = parseImageKeyHint(parsed.imageKey);
            const rawRole = parsed.role ? String(parsed.role).toLowerCase() : keyInfo.role;
            const rawBoard = parsed.board ? String(parsed.board).toLowerCase() : keyInfo.board;
            const rawLang = parsed.lang ? String(parsed.lang).toLowerCase() : keyInfo.lang;
            const ver = parsed.version ? String(parsed.version).replace(/^v/i, '').trim() : null;
            result = {
              version: ver && ver !== 'dev' ? ver : result.version,
              role:
                rawRole === 'hub' || rawRole === 'node' || rawRole === 'repeater'
                  ? rawRole
                  : result.role,
              board: rawBoard === 's3' || rawBoard === 'c3' ? rawBoard : result.board,
              lang: rawLang === 'uk' || rawLang === 'en' ? rawLang : result.lang,
              imageKey: parsed.imageKey ? String(parsed.imageKey) : result.imageKey,
              source: 'pong',
              rawLine: line,
            };
            resolveDone?.();
            return;
          }
        } catch {
          // fall through to boot log parsing
        }
      }

      // 2) Boot log FW_VERSION line (e.g. "[Main] JBD BMS Distributed ESP-NOW Mesh v1.2.3")
      const bootVer = parseVersionFromBootLine(line);
      if (bootVer && result.source !== 'pong') {
        result = {
          ...result,
          version: bootVer,
          source: 'boot_log',
          rawLine: line,
        };
      }
    };

    let pingTimer: ReturnType<typeof setInterval> | null = null;
    let timeoutTimer: ReturnType<typeof setTimeout> | null = null;
    let activeWriter: WritableStreamDefaultWriter<Uint8Array> | null = null;
    let inFlightPing: Promise<void> | null = null;
    let readLoop: Promise<void> | null = null;

    try {
      reader = port.readable.getReader();
      const decoder = new TextDecoder('utf-8');
      const encoder = new TextEncoder();
      let lineBuffer = '';

      readLoop = (async () => {
        try {
          while (!stopped && reader) {
            const { value, done } = await reader.read();
            if (done) break;
            if (!value) continue;
            lineBuffer += decoder.decode(value, { stream: true });
            const lines = lineBuffer.split(/\r?\n/);
            lineBuffer = lines.pop() ?? '';
            for (const l of lines) handleLine(l);
            if (lineBuffer.length > 4096) lineBuffer = lineBuffer.slice(-512);
          }
        } catch {
          // ignore read error when closing
        }
      })();

      const sendPing = () => {
        if (stopped || inFlightPing || !port.writable || port.writable.locked) return;
        inFlightPing = (async () => {
          let writer: WritableStreamDefaultWriter<Uint8Array> | null = null;
          try {
            writer = port.writable!.getWriter();
            activeWriter = writer;
            await writer.write(encoder.encode('{"cmd":"ping"}\n'));
          } catch {
            // ignore transient write errors
          } finally {
            if (writer) {
              try {
                writer.releaseLock();
              } catch {
                // ignore
              }
            }
            if (activeWriter === writer) activeWriter = null;
          }
        })().finally(() => {
          inFlightPing = null;
        });
      };

      sendPing();
      pingTimer = setInterval(sendPing, 650);

      await new Promise<void>((resolve) => {
        donePromise.then(resolve);
        timeoutTimer = setTimeout(resolve, Math.max(800, timeoutMs));
      });
      return result;
    } catch {
      return result;
    } finally {
      stopped = true;
      if (pingTimer) clearInterval(pingTimer);
      if (timeoutTimer) clearTimeout(timeoutTimer);
      if (inFlightPing) {
        await Promise.race([
          inFlightPing,
          new Promise<void>((resolve) => setTimeout(resolve, 400)),
        ]);
      }
      if (activeWriter) {
        try {
          await activeWriter.abort();
        } catch {
          // ignore
        }
        try {
          activeWriter.releaseLock();
        } catch {
          // ignore
        }
        activeWriter = null;
      }
      if (reader) {
        try {
          await reader.cancel();
        } catch {
          // ignore
        }
        if (readLoop) {
          await Promise.race([
            readLoop,
            new Promise<void>((resolve) => setTimeout(resolve, 400)),
          ]);
        }
        try {
          reader.releaseLock();
        } catch {
          // ignore
        }
      }
      await this.ensurePortClosed(port);
    }
  }

  /**
   * Release current Serial port references and reset transient flash state
   * without touching saved Role/Board/Lang configuration (for sequential board flashing).
   */
  public async releaseConnectedPort(): Promise<void> {
    if (this.isBusy) return;
    const ports = [this.connectedPort, this.lastFlashedPort];
    this.connectedPort = null;
    this.lastFlashedPort = null;
    this.needsManualReset = false;
    this.waitingForPort = false;
    for (const p of ports) {
      if (p) {
        await this.ensurePortClosed(p);
      }
    }
    this.resetState();
  }
}

export const espWebFlasher = new EspWebFlasherService();
