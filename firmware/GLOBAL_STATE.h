// GLOBAL_STATE.h - Centralized Global State (Header-only, Role-Split ESP-NOW Mesh + Hub)
#pragma once

#include <Arduino.h>
#include <WiFi.h>
#include <WebServer.h>
#include <ArduinoJson.h>
#include <Preferences.h>
#include <esp_now.h>
#include <esp_wifi.h>
#include <freertos/FreeRTOS.h>
#include <freertos/semphr.h>
#include <time.h>
#include <stdarg.h>
#include <vector>
#include "strings.h"

#if !defined(FW_ROLE_REPEATER)
#include <NimBLEDevice.h>
#endif
#ifndef NTP_MIN_VALID_EPOCH
static constexpr time_t NTP_MIN_VALID_EPOCH = 1700000000;
#endif
inline unsigned long lastHeapLogMs = 0;

// Non-blocking-friendly delay helper that yields to Wi-Fi/FreeRTOS tasks
inline void safeYieldDelay(uint32_t ms) {
  unsigned long start = millis();
  while ((uint32_t)(millis() - start) < ms) {
    yield();
    delay(1);
  }
}

#include "diagnostics.h"

// ─── PSRAM Allocator for large ArduinoJson docs (v6 & v7) ─
inline void* _jbdPsramAlloc(size_t size) {
#ifndef BOARD_C3
  if (psramFound()) {
    void* p = ps_malloc(size);
    if (p != nullptr) return p;
  }
#endif
  return malloc(size);
}

inline void* _jbdPsramRealloc(void* ptr, size_t new_size) {
  if (new_size == 0) {
    free(ptr);
    return nullptr;
  }
#ifndef BOARD_C3
  if (psramFound()) {
    void* p = ps_realloc(ptr, new_size);
    if (p != nullptr) return p;
  }
#endif
  return realloc(ptr, new_size);
}

#if defined(ARDUINOJSON_VERSION_MAJOR) && ARDUINOJSON_VERSION_MAJOR >= 7
struct SpiRamAllocator : ArduinoJson::Allocator {
  void* allocate(size_t size) override { return _jbdPsramAlloc(size); }
  void deallocate(void* ptr) override { free(ptr); }
  void* reallocate(void* ptr, size_t new_size) override { return _jbdPsramRealloc(ptr, new_size); }
};
inline SpiRamAllocator spiRamAllocator;
#define PSRAM_JSON_DOC(name, cap) JsonDocument name(&spiRamAllocator)
#else
struct SpiRamAllocator {
  void* allocate(size_t size) { return _jbdPsramAlloc(size); }
  void deallocate(void* ptr) { free(ptr); }
  void* reallocate(void* ptr, size_t new_size) { return _jbdPsramRealloc(ptr, new_size); }
};
#define PSRAM_JSON_DOC(name, cap) BasicJsonDocument<SpiRamAllocator> name(cap)
#endif

// ─── Device Roles ─────────────────────────────────────────
#define ROLE_BMS_NODE 1
#define ROLE_REPEATER 2
#define ROLE_WIFI_HUB 3

#if !defined(FW_ROLE_HUB) && !defined(FW_ROLE_NODE) && !defined(FW_ROLE_REPEATER)
#define FW_ROLE_NODE
#endif

#if defined(BOARD_C3) && defined(FW_ROLE_HUB)
#error "FW_ROLE_HUB is only supported on ESP32-S3"
#endif

#if defined(FW_ROLE_HUB)
  #define DEFAULT_DEVICE_ROLE ROLE_WIFI_HUB
  #define FW_ROLE_CODE "hub"
#elif defined(FW_ROLE_REPEATER)
  #define DEFAULT_DEVICE_ROLE ROLE_REPEATER
  #define FW_ROLE_CODE "repeater"
#else
  #define DEFAULT_DEVICE_ROLE ROLE_BMS_NODE
  #define FW_ROLE_CODE "node"
#endif

#ifdef BOARD_C3
  #define FW_BOARD_CODE "c3"
#else
  #define FW_BOARD_CODE "s3"
#endif

#define _FW_STR_EXPAND(x) #x
#define _FW_STR(x) _FW_STR_EXPAND(x)
#ifndef FW_VERSION
  #ifdef FW_VERSION_RAW
    #define FW_VERSION _FW_STR(FW_VERSION_RAW)
  #else
    #define FW_VERSION "dev"
  #endif
#endif

#ifndef FW_IMAGE_KEY
  #if defined(NO_DISPLAY)
    #define FW_IMAGE_KEY "jbd_" FW_ROLE_CODE "_" FW_BOARD_CODE "_nodisplay_" STR_LANG_CODE
  #else
    #define FW_IMAGE_KEY "jbd_" FW_ROLE_CODE "_" FW_BOARD_CODE "_" STR_LANG_CODE
  #endif
#endif

#ifndef BOOT_BUTTON_PIN
  #ifdef BOARD_C3
    #define BOOT_BUTTON_PIN 9
  #else
    #define BOOT_BUTTON_PIN 0
  #endif
#endif

// ─── Mesh Constants ───────────────────────────────────────
#define MESH_MAGIC        0xAA
#define MESH_MAX_NODES    10
#define MESH_MAX_TTL      3
#define MESH_DEFAULT_CH   6
#define MESH_EEPROM_REGS  54
#define MESH_ERROR_CNTS   11
#define SOC_CURVE_POINTS  11
#define BMS_LONG_ABSENCE_MS 300000UL // 5 min offline/disconnected invalidates cached EEPROM SoC curve

// ─── Local BMS Slot Limits ────────────────────────────────
#define MAX_NODE_BMS      3
#if defined(FW_ROLE_HUB)
  #define MAX_LOCAL_BMS   1
#else
  #define MAX_LOCAL_BMS   MAX_NODE_BMS
#endif

inline WebServer server(80);

// ─── Display Configuration (NVS namespace "disp_cfg") ────
struct DisplayConfig {
  bool    enabled;
  int8_t  sclk;
  int8_t  mosi;
  int8_t  miso;
  int8_t  dc;
  int8_t  cs;
  int8_t  rst;
  int8_t  bl;
  uint8_t rot;
  bool    invert;
  uint8_t bootFail;
  bool    safeWarn;
};

#ifdef BOARD_C3
inline DisplayConfig displayConfig = { false, 4, 6, -1, 5, 7, 10, -1, 0, true, 0, false };
#else
inline DisplayConfig displayConfig = { false, 13, 12, -1, 10, 9, 11, -1, 0, true, 0, false };
#endif

inline bool displaySafeDisabled = false;

// BMS Data Structure
struct BMSData {
  float totalVoltage;
  float current;
  float capacityRemaining;
  float capacityTotal;
  uint16_t cycleCount;
  uint8_t soc;
  uint8_t cellCount;
  float cellVoltages[24];
  float temperatures[6];
  uint16_t balanceStatus;
  uint16_t balanceStatusHigh;
  uint16_t protectionStatus;
  uint8_t fetStatus;
  uint8_t softwareVersion;
  uint8_t tempSensorCount;
  String productionDate;
  String hardwareVersion;
  String manufacturer;
  String barcode;
  uint16_t covpMv;      // EEPROM REG_COVP (0x24) in mV (0 = unread)
  uint16_t cuvpMv;      // EEPROM REG_CUVP (0x26) in mV (0 = unread)
  uint8_t  chemCode;    // 0=unknown, 1=li-ion, 2=lifepo4, 3=lto
  bool     eepromRead;  // true once EEPROM COVP/CUVP read succeeded on this connection
  uint16_t socCurveMv[SOC_CURVE_POINTS]; // [0]=0% (end_of_voltage if cell-level else 0), [1..10]=10%..100% mV
  bool     socCurveRead; // true once BMS EEPROM SoC voltage curve has been read
};

#define CHEM_UNKNOWN 0
#define CHEM_LI_ION  1
#define CHEM_LIFEPO4 2
#define CHEM_LTO     3

inline const char* chemCodeToStr(uint8_t code) {
  switch (code) {
    case CHEM_LI_ION:  return "li-ion";
    case CHEM_LIFEPO4: return "lifepo4";
    case CHEM_LTO:     return "lto";
    default:           return "unknown";
  }
}

inline uint8_t detectChemistryFromThresholds(uint16_t covpMv, uint16_t cuvpMv) {
  (void)cuvpMv;
  if (covpMv >= 3950) return CHEM_LI_ION;
  if (covpMv >= 3350 && covpMv <= 3850) return CHEM_LIFEPO4;
  if (covpMv > 0 && covpMv <= 3000) return CHEM_LTO;
  return CHEM_UNKNOWN;
}

inline uint8_t detectChemistryFromCells(const float* cellVoltages, uint8_t cellCount) {
  if (cellVoltages == nullptr || cellCount == 0) return CHEM_UNKNOWN;
  uint16_t maxMv = 0;
  uint16_t minMv = 0xFFFF;
  for (uint8_t i = 0; i < cellCount && i < 24; i++) {
    if (cellVoltages[i] <= 0.1f || cellVoltages[i] > 5.5f) continue;
    uint16_t mv = (uint16_t)lroundf(cellVoltages[i] * 1000.0f);
    if (mv > maxMv) maxMv = mv;
    if (mv < minMv) minMv = mv;
  }
  if (maxMv >= 3750) return CHEM_LI_ION;
  if (maxMv > 0 && maxMv <= 2700 && minMv >= 1500) return CHEM_LTO;
  return CHEM_UNKNOWN;
}

inline uint8_t resolveEffectiveChemistry(uint16_t covpMv, uint16_t cuvpMv,
                                         const float* cellVoltages, uint8_t cellCount) {
  uint8_t fromEeprom = detectChemistryFromThresholds(covpMv, cuvpMv);
  if (fromEeprom != CHEM_UNKNOWN) return fromEeprom;
  return detectChemistryFromCells(cellVoltages, cellCount);
}

// Extract [0%=end_of_voltage (cell-level only), 10%..100%] curve in mV from 54-register EEPROM array
inline void extractSocCurveFromRegs(const uint16_t regs[MESH_EEPROM_REGS], uint16_t outCurve[SOC_CURVE_POINTS]) {
  if (!regs || !outCurve) return;
  uint16_t cap10 = regs[52];
  uint16_t endV  = regs[3];
  outCurve[0]  = (endV >= 1000 && endV <= 4500 && (cap10 < 1000 || endV <= cap10)) ? endV : 0;
  outCurve[1]  = cap10;    // REG_CAP_10  (0x46)
  outCurve[2]  = regs[37]; // REG_CAP_20  (0x35)
  outCurve[3]  = regs[51]; // REG_CAP_30  (0x45)
  outCurve[4]  = regs[36]; // REG_CAP_40  (0x34)
  outCurve[5]  = regs[50]; // REG_CAP_50  (0x44)
  outCurve[6]  = regs[35]; // REG_CAP_60  (0x33)
  outCurve[7]  = regs[49]; // REG_CAP_70  (0x43)
  outCurve[8]  = regs[34]; // REG_CAP_80  (0x32)
  outCurve[9]  = regs[48]; // REG_CAP_90  (0x42)
  outCurve[10] = regs[53]; // REG_CAP_100 (0x47)
}

inline bool isValidSocCurve(const uint16_t curve[SOC_CURVE_POINTS]) {
  if (!curve) return false;
  uint8_t validCnt = 0;
  uint16_t minV = 0xFFFF;
  uint16_t maxV = 0;
  for (int i = 0; i < SOC_CURVE_POINTS; i++) {
    uint16_t v = curve[i];
    if (v >= 1000 && v <= 5000) {
      validCnt++;
      if (v < minV) minV = v;
      if (v > maxV) maxV = v;
    }
  }
  return (validCnt >= 2 && maxV > minV && (maxV - minV) >= 10);
}

// Piecewise-linear interpolation strictly against BMS EEPROM SoC curve (returns -1 if unavailable)
inline float computeCellSocFromCurve(float cellVoltageV, const uint16_t curve[SOC_CURVE_POINTS]) {
  if (!curve || cellVoltageV <= 0.1f || cellVoltageV > 5.5f) return -1.0f;
  struct Pt { float pct; float mv; };
  Pt pts[SOC_CURVE_POINTS];
  int n = 0;
  for (int i = 0; i < SOC_CURVE_POINTS; i++) {
    uint16_t v = curve[i];
    if (v >= 1000 && v <= 5000) {
      pts[n].pct = (float)(i * 10);
      pts[n].mv  = (float)v;
      n++;
    }
  }
  if (n < 2) return -1.0f;
  // Insertion sort by mv ascending, tie-break pct ascending
  for (int i = 1; i < n; i++) {
    Pt key = pts[i];
    int j = i - 1;
    while (j >= 0 && (pts[j].mv > key.mv || (pts[j].mv == key.mv && pts[j].pct > key.pct))) {
      pts[j + 1] = pts[j];
      j--;
    }
    pts[j + 1] = key;
  }
  if ((pts[n - 1].mv - pts[0].mv) < 10.0f) return -1.0f;

  float mv = cellVoltageV * 1000.0f;
  if (mv <= pts[0].mv) return pts[0].pct;
  if (mv >= pts[n - 1].mv) return pts[n - 1].pct;

  for (int k = 0; k < n - 1; k++) {
    if (mv >= pts[k].mv && mv <= pts[k + 1].mv) {
      float dv = pts[k + 1].mv - pts[k].mv;
      if (dv < 0.5f) return pts[k].pct;
      float soc = pts[k].pct + ((mv - pts[k].mv) / dv) * (pts[k + 1].pct - pts[k].pct);
      if (soc < 0.0f) soc = 0.0f;
      if (soc > 100.0f) soc = 100.0f;
      return soc;
    }
  }
  return pts[n - 1].pct;
}

inline const char* safeCStr(const char* s, const char* fallback = "") {
  return s ? s : fallback;
}

#if !defined(FW_ROLE_REPEATER)
// BLE Configuration (NimBLE-Arduino)
inline const NimBLEUUID SERVICE_UUID("0000ff00-0000-1000-8000-00805f9b34fb");
inline const NimBLEUUID CHAR_TX_UUID("0000ff01-0000-1000-8000-00805f9b34fb");
inline const NimBLEUUID CHAR_RX_UUID("0000ff02-0000-1000-8000-00805f9b34fb");
#endif

// WiFi Configuration (inline definitions)
inline const char* DEFAULT_AP_PREFIX = "JBD-BMS";
inline const char* DEFAULT_AP_PASSWORD = "12345678";

// Hardware suffix derived strictly from the last 3 bytes of the factory eFuse MAC
// (never WiFi.macAddress() and never any NVS / cfg_bak value).
inline String getHardwareHubSuffix() {
  uint64_t efuse = ESP.getEfuseMac();
  const uint8_t* b = (const uint8_t*)&efuse;
  char buf[7];
  snprintf(buf, sizeof(buf), "%02x%02x%02x", b[3], b[4], b[5]);
  return String(buf);
}

inline String getHardwareHubId() {
  return String("jbd-hub-") + getHardwareHubSuffix();
}

inline String wifiSSID = "";
inline String wifiPassword = "";
inline bool wifiConfigured = false;
inline bool wifiConnected = false;
inline IPAddress localIP;
inline uint8_t wifiTxPowerMode = 0; // 0=max (19.5dBm), 1=mid (15dBm), 2=low (11dBm)

// Mesh & Role Configuration (role is compile-time fixed via DEFAULT_DEVICE_ROLE)
inline uint8_t deviceRole = DEFAULT_DEVICE_ROLE;
inline uint8_t nodeId = 2;                  // 2..10 for ROLE_BMS_NODE (1 reserved for Hub battery)
inline String nodeName =
#if defined(FW_ROLE_HUB)
  "Wi-Fi Hub";
#elif defined(FW_ROLE_REPEATER)
  "Repeater";
#else
  "Node-2";
#endif
inline uint8_t hubChannel = MESH_DEFAULT_CH; // 1..13
#if defined(FW_ROLE_HUB)
inline bool hubLocalBatEnabled = true;      // Hub optional local BMS on slot #1 (when false, slot #1 is free for Nodes)
inline bool hubDeviceTableFull = false;     // True when HUB_DEVICES_MAX is full of protected entries
#endif

// Hybrid Web / AP Auto-Sleep State (Node & Repeater)
inline bool webServerActive = false;
inline bool softApActive = false;
inline unsigned long lastWebActivity = 0;
inline unsigned long lastHubHeartbeat = 0;
inline uint32_t knownHubIp = 0;
inline unsigned long repeaterWakeTime = 0;
inline bool meshInitialized = false;
inline volatile bool meshRadioScanLocked = false;
inline uint32_t repeaterRelayedCount = 0;
inline uint32_t repeaterDedupCount = 0;
inline uint8_t selectedHubNode = 1;
#if defined(FW_ROLE_NODE)
inline uint16_t hubReservedSlotsMask = 0;       // Bit (id-1) = reserved on Hub (1..10)
inline uint8_t  hubSlotOwners[MESH_MAX_NODES] = {0}; // 0=free, 1=Hub, 2..10=owner Node ID
inline bool     hubReservedMaskValid = false;
inline unsigned long lastHubReservedMaskMs = 0;
inline uint16_t nodeOfflineSelectedMask = 0;    // Bit (id-1) = slot picked while Hub was unreachable
inline bool     nodeForceDeviceInfoNow = false;
#endif

// Display State (inline definitions)
inline bool displayDetected = false;
inline bool displayActive = false;

// ─── Per-slot BMS State (Node: 3 slots, Hub: 1 local slot) ─
struct BmsSlot {
  String mac;
  String name;
  String bmsName;
  uint8_t addrType;
  bool connected;
  uint8_t virtualNodeId; // Node: 0=disabled, 2..10=active; Hub slot 0: 1
  uint16_t limitA;       // Configured breaker/current limit (A), 0 = unset
  uint8_t loadState;     // 0=ok, 1=warn (>=80% for 10s), 2=crit (>=95% for 3s)
  unsigned long loadWarnSinceMs;
  unsigned long loadCritSinceMs;
  BMSData data;
#if !defined(FW_ROLE_REPEATER)
  NimBLEClient* pClient;
  NimBLERemoteCharacteristic* pTxCharacteristic;
  NimBLERemoteCharacteristic* pRxCharacteristic;
  NimBLERemoteCharacteristic* lastNotifiedTxChar;
  uint8_t bleRxBuffer[128];
  uint8_t bleRxLen;
  uint8_t bmsResponse[512];
  size_t bmsResponseLength;
  bool newDataReceived;
  uint8_t lastBleChunk[24];
  size_t lastBleChunkLen;
  unsigned long lastBleChunkMs;
  bool isBusy;
  bool eepromPending;
  bool basicInfoReadOnce;
  unsigned long lastPollMs;
  unsigned long lastReconnectMs;
  unsigned long lastDisconnectMs;
  unsigned long connectedSinceMs;
  uint32_t reconnectCount;
  uint32_t parseErrorCount;
  int lastRssi;
  int lastDisconnectCode;
  char lastDisconnectReason[24];
#endif
};

inline BmsSlot bmsSlots[MAX_LOCAL_BMS];
inline uint8_t selectedLocalSlot = 0;

#if !defined(FW_ROLE_REPEATER)
inline String availableBMS[20];
inline uint8_t availableBMSAddrType[20];
inline int bmsCount = 0;
inline bool isScanning = false;
#endif

// Mirror of currently selected Hub node (used on Hub display & Repeater defaults)
inline BMSData bmsData;
inline bool bmsConnected = false;
inline String BMS_MAC = "";
inline String BMS_NAME = "";

inline void resetBMSDataStruct(BMSData& d) {
  d.totalVoltage = 0.0f;
  d.current = 0.0f;
  d.capacityRemaining = 0.0f;
  d.capacityTotal = 0.0f;
  d.cycleCount = 0;
  d.soc = 0;
  d.cellCount = 0;
  memset(d.cellVoltages, 0, sizeof(d.cellVoltages));
  memset(d.temperatures, 0, sizeof(d.temperatures));
  d.balanceStatus = 0;
  d.balanceStatusHigh = 0;
  d.protectionStatus = 0;
  d.fetStatus = 0;
  d.softwareVersion = 0;
  d.tempSensorCount = 0;
  d.productionDate = "";
  d.hardwareVersion = "";
  d.manufacturer = "";
  d.barcode = "";
  d.covpMv = 0;
  d.cuvpMv = 0;
  d.chemCode = CHEM_UNKNOWN;
  d.eepromRead = false;
  memset(d.socCurveMv, 0, sizeof(d.socCurveMv));
  d.socCurveRead = false;
}

inline void resetBMSData() {
  resetBMSDataStruct(bmsData);
  for (int i = 0; i < MAX_LOCAL_BMS; i++) {
    resetBMSDataStruct(bmsSlots[i].data);
  }
}

// Mutex for protecting BMS & Mesh data access
inline SemaphoreHandle_t bmsDataMutex = nullptr;

// Timing Variables (inline definitions)
inline unsigned long lastBMSUpdate = 0;
inline unsigned long lastDisplayUpdate = 0;
inline unsigned long lastWiFiCheck = 0;
inline unsigned long wifiConnectStartTime = 0;
inline unsigned long lastReconnectAttempt = 0;

// Constants (inline definitions)
inline const unsigned long BMS_UPDATE_INTERVAL = 5000;
inline const unsigned long NODE_RR_SLOT_GAP_MS = 1800;       // Round-Robin spacing between Node BMS slots
inline const unsigned long DISPLAY_UPDATE_INTERVAL = 3000;
inline const unsigned long WIFI_CONNECT_TIMEOUT = 15000;
inline const unsigned long WIFI_CHECK_INTERVAL = 10000;
inline const unsigned long NODE_WEB_IDLE_SLEEP_MS = 180000;  // 3 min idle -> sleep when Hub online
inline const unsigned long NODE_HUB_LOST_MS = 45000;         // 45 sec no Hub heartbeat -> wake AP+Web
inline const unsigned long REPEATER_WEB_IDLE_MS = 60000;     // 60 sec service web window at startup
inline const unsigned long HUB_HEARTBEAT_INTERVAL = 5000;
inline const unsigned long HUB_HISTORY_INTERVAL = 30000;     // 30 sec history sample in PSRAM

// WiFi Manager State
inline bool shouldRestart = false;

// EEPROM Busy Flag & Auto-Poll Toggle
inline bool isEEPROMBusy = false;
inline bool autoPolling = true;

// Unified OTA Progress State (shared across MQTT, WebServer & Mesh)
inline bool otaInProgress = false;
inline bool nodeOtaInProgress = false;
inline String otaStatusTarget = "hub";       // "hub" | "node"
inline uint8_t otaStatusNodeId = 0;          // 1 for hub, 2..10 for node
inline String otaStatusPhase = "idle";       // "idle" | "manifest" | "downloading" | "flashing" | "ap_transfer" | "node_flashing" | "rebooting" | "done" | "error"
inline uint8_t otaStatusProgress = 0;        // 0..100
inline uint32_t otaStatusBytesDone = 0;
inline uint32_t otaStatusBytesTotal = 0;
inline String otaStatusError = "";
inline String otaStatusVersion = "";
inline unsigned long otaStatusLastPubMs = 0;
inline int otaStatusLastPubPct = -1;
inline String otaStatusLastPubPhase = "";
inline bool otaStatusRollback = false;
inline volatile uint32_t hubNodeOtaBytesSent = 0;

#if defined(FW_ROLE_HUB)
// ─── Hub-Node-OTA Diagnostic Trace Ring Buffer (no String allocs) ──
#define OTA_TRACE_CAP 16
#define OTA_TRACE_LINE_LEN 96
inline char otaTraceBuf[OTA_TRACE_CAP][OTA_TRACE_LINE_LEN];
inline uint8_t otaTraceHead = 0;
inline uint8_t otaTraceCount = 0;
inline unsigned long otaTraceStartMs = 0;
inline portMUX_TYPE otaTraceMux = portMUX_INITIALIZER_UNLOCKED;

inline void otaTraceClear() {
  portENTER_CRITICAL(&otaTraceMux);
  otaTraceHead = 0;
  otaTraceCount = 0;
  otaTraceStartMs = millis();
  for (uint8_t i = 0; i < OTA_TRACE_CAP; i++) otaTraceBuf[i][0] = '\0';
  portEXIT_CRITICAL(&otaTraceMux);
}

inline void otaTracePush(const char* fmt, ...) {
  if (!fmt) return;
  char msg[OTA_TRACE_LINE_LEN];
  va_list ap;
  va_start(ap, fmt);
  vsnprintf(msg, sizeof(msg), fmt, ap);
  va_end(ap);

  unsigned long now = millis();
  unsigned long elapsed = (otaTraceStartMs > 0 && now >= otaTraceStartMs) ? (now - otaTraceStartMs) : 0UL;
  unsigned long mm = elapsed / 60000UL;
  unsigned long ss = (elapsed % 60000UL) / 1000UL;
  unsigned long ms = elapsed % 1000UL;

  char line[OTA_TRACE_LINE_LEN];
  snprintf(line, sizeof(line), "+%02lu:%02lu.%03lu %s", mm % 100UL, ss, ms, msg);
  line[OTA_TRACE_LINE_LEN - 1] = '\0';

  portENTER_CRITICAL(&otaTraceMux);
  memcpy(otaTraceBuf[otaTraceHead], line, OTA_TRACE_LINE_LEN);
  otaTraceHead = (otaTraceHead + 1) % OTA_TRACE_CAP;
  if (otaTraceCount < OTA_TRACE_CAP) otaTraceCount++;
  portEXIT_CRITICAL(&otaTraceMux);
}

inline uint8_t otaTraceSnapshot(char outLines[OTA_TRACE_CAP][OTA_TRACE_LINE_LEN]) {
  portENTER_CRITICAL(&otaTraceMux);
  uint8_t cnt = otaTraceCount;
  uint8_t start = (uint8_t)((otaTraceHead + OTA_TRACE_CAP - cnt) % OTA_TRACE_CAP);
  for (uint8_t i = 0; i < cnt; i++) {
    uint8_t idx = (uint8_t)((start + i) % OTA_TRACE_CAP);
    memcpy(outLines[i], otaTraceBuf[idx], OTA_TRACE_LINE_LEN);
    outLines[i][OTA_TRACE_LINE_LEN - 1] = '\0';
  }
  portEXIT_CRITICAL(&otaTraceMux);
  return cnt;
}
#else
inline void otaTraceClear() {}
inline void otaTracePush(const char* fmt, ...) { (void)fmt; }
#endif

inline uint32_t otaNowTs() {
  time_t nowSec = time(nullptr);
  if (nowSec > NTP_MIN_VALID_EPOCH) return (uint32_t)nowSec;
  return (uint32_t)(millis() / 1000UL);
}

inline void otaSetUnifiedState(
  const char* target,
  uint8_t nodeIdVal,
  const char* phase,
  uint8_t progress,
  uint32_t bytesDone,
  uint32_t bytesTotal,
  const char* errorStr = "",
  const char* versionStr = nullptr
) {
  otaStatusTarget = String(target ? target : "hub");
  otaStatusNodeId = nodeIdVal;
  otaStatusPhase = String(phase ? phase : "idle");
  otaStatusProgress = progress > 100 ? 100 : progress;
  otaStatusBytesDone = bytesDone;
  otaStatusBytesTotal = bytesTotal;
  otaStatusError = String(errorStr ? errorStr : "");
  if (versionStr != nullptr && strlen(versionStr) > 0) {
    otaStatusVersion = String(versionStr);
  }
}

// ─── BMS Name Sanitization & Effective Display Name ───────
inline String sanitizeBmsName(const String& raw) {
  const char* s = raw.c_str();
  size_t len = raw.length();
  String out;
  out.reserve(len > 48 ? 48 : len);
  size_t chars = 0;
  size_t i = 0;
  while (i < len && chars < 24) {
    uint8_t b = (uint8_t)s[i];
    if (b == 0) break;
    // Printable ASCII
    if (b >= 0x20 && b <= 0x7E) {
      if (out.length() + 1 > 48) break;
      out += (char)b;
      i++;
      chars++;
      continue;
    }
    // Valid 2-byte UTF-8 (skip C1 controls 0xC2 0x80..0x9F)
    if (b >= 0xC2 && b <= 0xDF && i + 1 < len) {
      uint8_t b2 = (uint8_t)s[i + 1];
      if ((b2 & 0xC0) == 0x80 && !(b == 0xC2 && b2 <= 0x9F)) {
        if (out.length() + 2 > 48) break;
        out += (char)b;
        out += (char)b2;
        i += 2;
        chars++;
        continue;
      }
      i++;
      continue;
    }
    // Valid 3-byte UTF-8 (skip UTF-8 BOM EF BB BF & surrogates)
    if (b >= 0xE0 && b <= 0xEF && i + 2 < len) {
      uint8_t b2 = (uint8_t)s[i + 1];
      uint8_t b3 = (uint8_t)s[i + 2];
      bool ok2 = (b2 & 0xC0) == 0x80 && (b != 0xE0 || b2 >= 0xA0) && (b != 0xED || b2 <= 0x9F);
      bool ok3 = (b3 & 0xC0) == 0x80;
      bool isBom = (b == 0xEF && b2 == 0xBB && b3 == 0xBF);
      if (ok2 && ok3 && !isBom) {
        if (out.length() + 3 > 48) break;
        out += (char)b;
        out += (char)b2;
        out += (char)b3;
        i += 3;
        chars++;
        continue;
      }
      i++;
      continue;
    }
    // Valid 4-byte UTF-8
    if (b >= 0xF0 && b <= 0xF4 && i + 3 < len) {
      uint8_t b2 = (uint8_t)s[i + 1];
      uint8_t b3 = (uint8_t)s[i + 2];
      uint8_t b4 = (uint8_t)s[i + 3];
      bool ok = ((b2 & 0xC0) == 0x80) && ((b3 & 0xC0) == 0x80) && ((b4 & 0xC0) == 0x80) &&
                (b != 0xF0 || b2 >= 0x90) && (b != 0xF4 || b2 <= 0x8F);
      if (ok) {
        if (out.length() + 4 > 48) break;
        out += (char)b;
        out += (char)b2;
        out += (char)b3;
        out += (char)b4;
        i += 4;
        chars++;
        continue;
      }
      i++;
      continue;
    }
    // Skip control/invalid bytes
    i++;
  }
  out.trim();
  return out;
}

inline bool _matchesPrefixDigits(const String& s, const char* prefix) {
  size_t plen = strlen(prefix);
  if (s.length() <= plen) return false;
  if (strncmp(s.c_str(), prefix, plen) != 0) return false;
  for (size_t i = plen; i < s.length(); i++) {
    if (!isdigit((unsigned char)s[i])) return false;
  }
  return true;
}

inline bool isDefaultBatteryName(const char* name) {
  if (!name) return true;
  String s = String(name);
  s.trim();
  if (s.length() == 0) return true;
  if (s == "JBD-BMS") return true;
  if (_matchesPrefixDigits(s, "Node-")) return true;
  if (_matchesPrefixDigits(s, "Node ")) return true;
  if (_matchesPrefixDigits(s, "Battery-")) return true;
  if (_matchesPrefixDigits(s, "Battery ")) return true;
  if (_matchesPrefixDigits(s, "Slot-")) return true;
  if (_matchesPrefixDigits(s, "Батарея ")) return true;
  if (_matchesPrefixDigits(s, "Батарея-")) return true;
  if (_matchesPrefixDigits(s, "Акумулятор ")) return true;
  if (_matchesPrefixDigits(s, "Акумулятор-")) return true;
  return false;
}

inline String getBatteryDisplayName(uint8_t id, const char* userName, const char* bmsName) {
  if (userName && !isDefaultBatteryName(userName)) {
    String u = String(userName);
    u.trim();
    if (u.length() > 0) return u;
  }
  if (bmsName && bmsName[0] != '\0') {
    String b = String(bmsName);
    b.trim();
    if (b.length() > 0) return b;
  }
  char defBuf[32];
  snprintf(defBuf, sizeof(defBuf), STR_FMT_BATTERY_DEFAULT, (int)id);
  return String(defBuf);
}

// ─── Shared On-Board Current Overload Evaluation ──────────
// 0=normal, 1=warn (>=80% for >=10s, clears <75%), 2=crit (>=95% for >=3s, drops <90%)
inline uint8_t updateLoadState(float absCurrentA, uint16_t limitA,
                               uint8_t& state, unsigned long& warnSinceMs,
                               unsigned long& critSinceMs, unsigned long nowMs) {
  if (limitA == 0) {
    state = 0;
    warnSinceMs = 0;
    critSinceMs = 0;
    return 0;
  }
  float pct = (absCurrentA / (float)limitA) * 100.0f;

  if (pct >= 95.0f) {
    if (critSinceMs == 0) critSinceMs = (nowMs == 0) ? 1UL : nowMs;
    if ((nowMs - critSinceMs) >= 3000UL) {
      state = 2;
      return state;
    }
  } else if (pct < 90.0f) {
    critSinceMs = 0;
    if (state == 2) {
      state = (pct >= 75.0f) ? 1 : 0;
    }
  }

  if (state == 2) return 2;

  if (pct >= 80.0f) {
    if (warnSinceMs == 0) warnSinceMs = (nowMs == 0) ? 1UL : nowMs;
    if ((nowMs - warnSinceMs) >= 10000UL) {
      state = 1;
    }
  } else if (pct < 75.0f) {
    warnSinceMs = 0;
    if (state == 1) {
      state = 0;
    }
  }
  return state;
}

// ─── Function Declarations ────────────────────────────────
#if !defined(FW_ROLE_REPEATER)
// bms.h
struct BMS_Config {
  uint16_t covp;           // Перенапруга комірки (мВ)
  uint16_t cuvp;           // Недонапруга комірки (мВ)
  uint16_t full_voltage;   // Повний заряд батареї (мВ)
  uint16_t end_of_voltage; // Кінець розряду батареї (мВ)
  uint16_t chgoc;          // Струм заряду (сире значення raw, 1 од = 10 мА)
  uint16_t dsgoc;          // Струм розряду (сире значення raw, 1 од = 10 мА)
};

enum MosfetResultCode : uint8_t {
  MOSFET_RES_OK           = 0,
  MOSFET_RES_NO_BMS       = 1,
  MOSFET_RES_NO_RESP      = 2,
  MOSFET_RES_REJECTED     = 3,
  MOSFET_RES_NOT_SWITCHED = 4,
  MOSFET_RES_RATE_LIMIT   = 5,
  MOSFET_RES_INVALID      = 6,
  MOSFET_RES_RADIO_BUSY   = 7,
  MOSFET_RES_NODE_OFFLINE = 8,
  MOSFET_RES_TIMEOUT      = 255
};

struct MosfetExecResult {
  uint8_t  code;
  uint8_t  bmsStatus;
  uint8_t  fetStatus;
  uint16_t protectionStatus;
  uint8_t  waitSec;
};

bool validateEepromWrite(const BMS_Config& new_cfg, const BMS_Config& old_cfg, String& error_msg);
std::vector<uint8_t> buildJbdWriteFrame(uint8_t address, const std::vector<uint8_t>& data);
bool canWriteBms(String& error_msg);
bool canWriteMosfet(String& error_msg, uint8_t* outWaitSec = nullptr);
String formatMosfetProtectionCauses(uint16_t protectionStatus);
String formatMosfetErrorMsg(const MosfetExecResult& res);

int findSlotByTxChar(const NimBLERemoteCharacteristic* pChar);
int findSlotByClient(const NimBLEClient* pClient);
int findSlotByVirtualNodeId(uint8_t vNodeId);
bool isDuplicateVirtualNodeId(int slotIdx, uint8_t nid);
bool isVirtualNodeIdValid(int slotIdx, uint8_t nid, String& outError);
bool isAnyLocalSlotBusy();
bool controlMOSFET(uint8_t mask, int slotIdx = 0, String* outError = nullptr, MosfetExecResult* outRes = nullptr);
bool readBasicInfo(int slotIdx = 0);
bool readCellVoltages(int slotIdx = 0);
String readHardwareVersion(int slotIdx = 0);
String readBMSDeviceName(int slotIdx = 0);
String readBmsStringReg(uint8_t reg, int slotIdx = 0);
bool writeBmsStringReg(uint8_t reg, const String& val, int slotIdx = 0, String* outError = nullptr);
bool enterFactoryMode(int slotIdx = 0);
bool readEEPROMReg(uint8_t regAddr, uint16_t &outValue, int slotIdx = 0);
bool writeEEPROMReg(uint8_t regAddr, uint16_t value, int slotIdx = 0);
bool exitFactoryModeSave(int slotIdx = 0);
bool exitFactoryModeWithoutSave(int slotIdx = 0);
bool sendBMSCommand(const uint8_t* cmd, size_t cmdLen, uint32_t timeout = 550, int slotIdx = 0);
bool verifyChecksum(const uint8_t* data, size_t length);
uint16_t jbdChecksum(const uint8_t* data, size_t length);
String decodeProtectionState(uint16_t protectionStatus);

// ble_provision.h
inline void getBleSetupDeviceName(char* buf, size_t len) {
  uint32_t chip = (uint32_t)(ESP.getEfuseMac() & 0xFFFF);
  snprintf(buf, len, "JBD-Setup-%04X", (unsigned int)chip);
}
#endif

// ble_provision.h (Repeater provides USB Serial ping/pong + inline no-op stubs)
void initBleProvisioning();
void stopBleProvisioning();
void resumeBleProvisioning();
void resetBleProvisioningStateForDeinit();
void ensureBleProvisioningAdvertising();
void handleBleProvisioning();

// wifi_manager.h
bool startSTAConnection();
bool checkSTAConnection();
bool initAPMode();
void stopAPMode();
void handleWiFiManager();
bool saveWiFiConfig(const String& ssid, const String& password, bool clearPass = false);
void loadWiFiConfig();
void resetWiFiConfig();
void applyWifiTxPower();
bool saveWifiTxPower(uint8_t mode);
String getWiFiStatusString();
bool isWiFiReady();
IPAddress getAPIP();
IPAddress getSTAIP();

// config_backup.h
bool saveBackupSettingsToNvs(bool markDirtyIfUnstable = true);
void restoreSettingsFromBackupIfNeeded();
void resetBoardToNew();
#if !defined(FW_ROLE_REPEATER)
bool saveBMSConfig(int slotIdx, const String& mac, const String& name, uint8_t virtualNodeId, uint8_t addrType = 0);
bool saveBMSConfig(const String& mac);
bool saveBMSLimit(int slotIdx, uint16_t limitA);
void loadBMSConfig();
void resetBMSConfig(int slotIdx = 0);
#endif

// espnow_mesh.h
void loadMeshConfig();
bool saveMeshConfig(uint8_t id, const String& name, uint8_t channel);
void initMesh();
void handleMesh();
void handleBootButtonAndPower();
bool isAnyOtaActive();
void startLocalWebAndAP();
void stopLocalWebAndAP();
void markWebActivity();
bool startEspnowScan(bool channelsMode);

#if defined(FW_ROLE_NODE)
void meshBroadcastTelemetry(int slotIdx = 0);
bool isHubReservedMaskFresh();
uint16_t getNodeLocalUsedSlotsMask(int excludeBmsSlot = -1);
uint16_t getNodeAllUsedSlotsMask();
bool isNodeSlotReservedByOther(uint8_t nid, int excludeBmsSlot = -1);
uint16_t getNodeConflictingSlotsMask();
void markNodeOfflineSlotSelected(uint8_t nid);
void clearNodeOfflineSlotSelected(uint8_t nid);
void clearNodeOfflineSlotsVerifiedFree();
void otaDirectSendStatus(uint8_t replyNodeId, uint32_t otaId, uint8_t state, uint8_t pct, uint8_t errCode, const char* version, const char* msg);
#endif

// ota_direct.h
#define OTA_MODE_AUTO        0
#define OTA_MODE_DIRECT_ONLY 1
#define OTA_MODE_MESH_ONLY   2
inline uint8_t otaMode = OTA_MODE_AUTO;
inline bool otaDirectInternetKnown = false;
inline bool otaDirectInternetOk = false;
void loadOtaDirectConfig();
bool saveOtaDirectConfig(uint8_t mode);
bool otaDirectFailedRecently();
bool otaDirectShouldRejectMeshOta(bool& outShouldTriggerDirect);
void otaDirectTrigger(uint32_t otaId, uint8_t replyNodeId, const char* expectedVer, bool force);
bool otaDirectCheck(bool force = false, uint32_t otaId = 0, uint8_t replyNodeId = 0);
void handleOtaDirect();

#if defined(FW_ROLE_HUB)
bool sendMeshMosfetAndWait(uint8_t targetNode, uint8_t mask, MosfetExecResult& outRes);
bool sendMeshEepromReadAndWait(uint8_t targetNode, uint16_t outRegs[MESH_EEPROM_REGS], uint16_t outErrors[MESH_ERROR_CNTS], uint8_t& outStatus);
bool sendMeshEepromWriteAndWait(uint8_t targetNode, const uint16_t inRegs[MESH_EEPROM_REGS], uint64_t writeMask, uint8_t& outStatus);
bool isHubNodeOnline(uint8_t idx0to9);
bool isHubNodeBoardOnline(uint8_t idx0to9);
void getHubNodeEffectiveFwInfo(uint8_t idx0to9, String& outVersion, String& outImageKey);
void loadHubKnownState();
bool isHubNodeKnown(uint8_t idx0to9);
uint8_t getHubKnownCount();
void markHubNodeKnown(uint8_t nodeId);
void updateHubNodeBmsName(uint8_t nodeId, const char* bmsName);
bool forgetHubNode(uint8_t nodeId);
void clearHubBatterySlot(uint8_t slot1to10);
void setHubLocalBatEnabled(bool enabled);
uint16_t getHubReservedSlotsMask();
const char* getHubSlotReserveReason(uint8_t idx0to9);
void getHubSlotOwnerInfo(uint8_t idx0to9, uint8_t& outOwnerNodeId, String& outOwnerNodeName);
void saveHubBreakerTotalA(uint16_t amps);
float getHubTotalAbsCurrent();
void updateHubTotalLoadState(unsigned long nowMs);
void loadHubDevices();
void refreshHubSelfDevice();
void getHubDeviceCounts(uint8_t& outTotal, uint8_t& outOnline, uint8_t& outNoBat, uint8_t& outHub, uint8_t& outNode, uint8_t& outRepeater);
bool isHubDeviceOnline(const unsigned long lastSeenMs);
bool isHubDeviceMacBound(const uint8_t mac[6]);
bool bindHubDeviceMac(const uint8_t mac[6]);
bool unbindHubDeviceMac(const uint8_t mac[6]);
bool forgetHubDevice(const uint8_t mac[6], int& outErrCode);
#endif

// mqtt_cloud.h
void loadMqttConfig();
void handleMqttCloud();
void resetMqttConnection();
void mqttPublishUnifiedOtaStatus(bool force = false);

// display.h
void loadDisplayConfig();
bool saveDisplayConfig(const DisplayConfig& cfg);
bool validateDisplayPins(const DisplayConfig& cfg, String& outError);
void markDisplayBootStable();
bool hwDisplaySupported();
void displayResetCountdown(int secLeft);
void displayResetCancel();
void displayResettingNotice();

// status_led.h
void initStatusLed();
void handleStatusLed();

// web_server.h
void initWebServer();
void handleRoot();
void handleData();
void handleControl();
void handleScan();
void handleWiFiScan();
void handleConnect();
void handleDisconnect();
void handleDisplayWeb();
void handleBalance();
void handleAutoPoll();
void handleSystem();
void handleSave();
void handleOptions();
void handleNotFound();
void handleBMSGetEEPROM();
void handleBMSPostEEPROM();
void handleMOSFETPost();
void handleApiInfo();
void handleApiDisplay();
void handleApiEspnow();
void handleApiEspnowScan();
void handleApiNodes();
void handleApiNodesForget();
void handleApiDevices();
void handleApiDevicesForget();
void handleApiBmsLimit();
void handleApiHubBreaker();
void handleApiHistory();
void handleApiCloud();
void handleApiOtaStatus();
void handleApiDiag();
void handleApiDiagEvents();
void handleApiDiagLog();
void handleApiBoardReset();
#if !defined(FW_ROLE_REPEATER)
bool validateEepromJson(const JsonDocument& doc, String& outError);
void eepromRegsToJson(const uint16_t regs[MESH_EEPROM_REGS], const uint16_t errs[MESH_ERROR_CNTS], JsonDocument& doc);
void jsonToEepromRegs(const JsonDocument& doc, uint16_t regs[MESH_EEPROM_REGS], uint64_t& writeMask);
#endif
