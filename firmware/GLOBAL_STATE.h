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
#include "strings.h"

#if !defined(FW_ROLE_REPEATER)
#include <NimBLEDevice.h>
#endif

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
};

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
inline String wifiSSID = "";
inline String wifiPassword = "";
inline bool wifiConfigured = false;
inline bool wifiConnected = false;
inline IPAddress localIP;

// Mesh & Role Configuration (role is compile-time fixed via DEFAULT_DEVICE_ROLE)
inline uint8_t deviceRole = DEFAULT_DEVICE_ROLE;
inline uint8_t nodeId = 2;                  // 2..10 for ROLE_BMS_NODE (1 reserved for Hub battery)
inline String nodeName = "Battery-2";
inline uint8_t hubChannel = MESH_DEFAULT_CH; // 1..13

// Hybrid Web / AP Auto-Sleep State (Node & Repeater)
inline bool webServerActive = false;
inline bool softApActive = false;
inline unsigned long lastWebActivity = 0;
inline unsigned long lastHubHeartbeat = 0;
inline unsigned long repeaterWakeTime = 0;
inline bool meshInitialized = false;
inline volatile bool meshRadioScanLocked = false;
inline uint32_t repeaterRelayedCount = 0;
inline uint32_t repeaterDedupCount = 0;
inline uint8_t selectedHubNode = 1;

// Display State (inline definitions)
inline bool displayDetected = false;
inline bool displayActive = false;

// ─── Per-slot BMS State (Node: 3 slots, Hub: 1 local slot) ─
struct BmsSlot {
  String mac;
  String name;
  uint8_t addrType;
  bool connected;
  uint8_t virtualNodeId; // Node: 0=disabled, 2..10=active; Hub slot 0: 1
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
  unsigned long lastPollMs;
  unsigned long lastReconnectMs;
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

// ─── Function Declarations ────────────────────────────────
#if !defined(FW_ROLE_REPEATER)
// bms.h
int findSlotByTxChar(const NimBLERemoteCharacteristic* pChar);
int findSlotByClient(const NimBLEClient* pClient);
int findSlotByVirtualNodeId(uint8_t vNodeId);
bool isDuplicateVirtualNodeId(int slotIdx, uint8_t nid);
bool isVirtualNodeIdValid(int slotIdx, uint8_t nid, String& outError);
bool isAnyLocalSlotBusy();
void controlMOSFET(uint8_t mask, int slotIdx = 0);
bool readBasicInfo(int slotIdx = 0);
bool readCellVoltages(int slotIdx = 0);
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
void initBleProvisioning();
void stopBleProvisioning();
void handleBleProvisioning();
#endif

// wifi_manager.h
bool startSTAConnection();
bool checkSTAConnection();
bool initAPMode();
void stopAPMode();
void handleWiFiManager();
bool saveWiFiConfig(const String& ssid, const String& password);
void loadWiFiConfig();
void resetWiFiConfig();
String getWiFiStatusString();
bool isWiFiReady();
IPAddress getAPIP();
IPAddress getSTAIP();
#if !defined(FW_ROLE_REPEATER)
bool saveBMSConfig(int slotIdx, const String& mac, const String& name, uint8_t virtualNodeId, uint8_t addrType = 0);
bool saveBMSConfig(const String& mac);
void loadBMSConfig();
void resetBMSConfig(int slotIdx = 0);
#endif

// espnow_mesh.h
void loadMeshConfig();
bool saveMeshConfig(uint8_t id, const String& name, uint8_t channel);
void initMesh();
void handleMesh();
void handleBootButtonAndPower();
void startLocalWebAndAP();
void stopLocalWebAndAP();
void markWebActivity();
bool startEspnowScan(bool channelsMode);

#if defined(FW_ROLE_NODE)
void meshBroadcastTelemetry(int slotIdx = 0);
#endif

#if defined(FW_ROLE_HUB)
bool sendMeshMosfetAndWait(uint8_t targetNode, uint8_t mask, uint8_t& outStatus);
bool sendMeshEepromReadAndWait(uint8_t targetNode, uint16_t outRegs[MESH_EEPROM_REGS], uint16_t outErrors[MESH_ERROR_CNTS], uint8_t& outStatus);
bool sendMeshEepromWriteAndWait(uint8_t targetNode, const uint16_t inRegs[MESH_EEPROM_REGS], uint64_t writeMask, uint8_t& outStatus);
bool isHubNodeOnline(uint8_t idx0to9);
#endif

// mqtt_cloud.h
void loadMqttConfig();
void handleMqttCloud();
void resetMqttConnection();

// display.h
void loadDisplayConfig();
bool saveDisplayConfig(const DisplayConfig& cfg);
bool validateDisplayPins(const DisplayConfig& cfg, String& outError);
void markDisplayBootStable();
bool hwDisplaySupported();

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
void handleApiHistory();
void handleApiCloud();
#if !defined(FW_ROLE_REPEATER)
bool validateEepromJson(const JsonDocument& doc, String& outError);
void eepromRegsToJson(const uint16_t regs[MESH_EEPROM_REGS], const uint16_t errs[MESH_ERROR_CNTS], JsonDocument& doc);
void jsonToEepromRegs(const JsonDocument& doc, uint16_t regs[MESH_EEPROM_REGS], uint64_t& writeMask);
#endif
