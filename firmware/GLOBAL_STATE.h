// GLOBAL_STATE.h - Centralized Global State (Header-only, ESP-NOW Mesh + Hub)
#pragma once

#include <Arduino.h>
#include <WiFi.h>
#include <WebServer.h>
#include <BLEDevice.h>
#include <BLEClient.h>
#include <ArduinoJson.h>
#include <Preferences.h>
#include <esp_now.h>
#include <esp_wifi.h>
#include <freertos/FreeRTOS.h>
#include <freertos/semphr.h>

// ─── Device Roles ─────────────────────────────────────────
#define ROLE_BMS_NODE 1
#define ROLE_REPEATER 2
#define ROLE_WIFI_HUB 3

#ifndef DEFAULT_DEVICE_ROLE
#define DEFAULT_DEVICE_ROLE ROLE_BMS_NODE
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

inline WebServer server(80);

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

// BLE Configuration (inline definitions)
inline const BLEUUID SERVICE_UUID("0000ff00-0000-1000-8000-00805f9b34fb");
inline const BLEUUID CHAR_TX_UUID("0000ff01-0000-1000-8000-00805f9b34fb");
inline const BLEUUID CHAR_RX_UUID("0000ff02-0000-1000-8000-00805f9b34fb");

// WiFi Configuration (inline definitions)
inline const char* DEFAULT_AP_PREFIX = "JBD-BMS";
inline const char* DEFAULT_AP_PASSWORD = "12345678";
inline String wifiSSID = "";
inline String wifiPassword = "";
inline bool wifiConfigured = false;
inline bool wifiConnected = false;
inline IPAddress localIP;

// Mesh & Role Configuration (stored in Preferences)
inline uint8_t deviceRole = DEFAULT_DEVICE_ROLE;
inline uint8_t nodeId = 1;                  // 1..10 for ROLE_BMS_NODE
inline String nodeName = "Battery-1";
inline uint8_t hubChannel = MESH_DEFAULT_CH; // 1..13

// Firmware version injected by CI
#ifndef FW_VERSION
#define FW_VERSION "dev"
#endif

// Hybrid Web / AP Auto-Sleep State (Node & Repeater)
inline bool webServerActive = false;
inline bool softApActive = false;
inline unsigned long lastWebActivity = 0;
inline unsigned long lastHubHeartbeat = 0;
inline unsigned long repeaterWakeTime = 0;
inline bool meshInitialized = false;
inline uint32_t repeaterRelayedCount = 0;
inline uint32_t repeaterDedupCount = 0;
inline uint8_t selectedHubNode = 1;

// Display State (inline definitions)
inline bool displayDetected = false;
inline bool displayActive = false;

// BLE Objects (inline definitions)
inline BLEClient* pClient = nullptr;
inline BLERemoteCharacteristic* pTxCharacteristic = nullptr;
inline BLERemoteCharacteristic* pRxCharacteristic = nullptr;

// BMS State (inline definitions)
inline BMSData bmsData;
inline bool bmsConnected = false;
inline String BMS_MAC = "";
inline String BMS_NAME = "";
inline uint8_t bmsResponse[512];
inline size_t bmsResponseLength = 0;
inline bool newDataReceived = false;

inline void resetBMSData() {
  bmsData.totalVoltage = 0.0f;
  bmsData.current = 0.0f;
  bmsData.capacityRemaining = 0.0f;
  bmsData.capacityTotal = 0.0f;
  bmsData.cycleCount = 0;
  bmsData.soc = 0;
  bmsData.cellCount = 0;
  memset(bmsData.cellVoltages, 0, sizeof(bmsData.cellVoltages));
  memset(bmsData.temperatures, 0, sizeof(bmsData.temperatures));
  bmsData.balanceStatus = 0;
  bmsData.balanceStatusHigh = 0;
  bmsData.protectionStatus = 0;
  bmsData.fetStatus = 0;
  bmsData.softwareVersion = 0;
  bmsData.tempSensorCount = 0;
  bmsData.productionDate = "";
  bmsData.hardwareVersion = "";
}
inline String availableBMS[20];
inline int bmsCount = 0;
inline bool isScanning = false;

// BLE fragment buffer for JBD/Xiaoxiang BMS
inline uint8_t bleRxBuffer[128];
inline uint8_t bleRxLen = 0;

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
// bms.h
void controlMOSFET(uint8_t mask);
bool readBasicInfo();
bool readCellVoltages();
bool enterFactoryMode();
bool readEEPROMReg(uint8_t regAddr, uint16_t &outValue);
bool writeEEPROMReg(uint8_t regAddr, uint16_t value);
bool exitFactoryModeSave();
bool exitFactoryModeWithoutSave();
bool sendBMSCommand(const uint8_t* cmd, size_t cmdLen, uint32_t timeout = 550);
bool verifyChecksum(const uint8_t* data, size_t length);
uint16_t jbdChecksum(const uint8_t* data, size_t length);
String decodeProtectionState(uint16_t protectionStatus);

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
bool saveBMSConfig(const String& mac);
void loadBMSConfig();
void resetBMSConfig();

// espnow_mesh.h
void loadMeshConfig();
bool saveMeshConfig(uint8_t role, uint8_t id, const String& name, uint8_t channel);
void initMesh();
void handleMesh();
void handleBootButtonAndPower();
void meshBroadcastTelemetry();
void startLocalWebAndAP();
void stopLocalWebAndAP();
void markWebActivity();
bool sendMeshMosfetAndWait(uint8_t targetNode, uint8_t mask, uint8_t& outStatus);
bool sendMeshEepromReadAndWait(uint8_t targetNode, uint16_t outRegs[MESH_EEPROM_REGS], uint16_t outErrors[MESH_ERROR_CNTS], uint8_t& outStatus);
bool sendMeshEepromWriteAndWait(uint8_t targetNode, const uint16_t inRegs[MESH_EEPROM_REGS], uint64_t writeMask, uint8_t& outStatus);
bool isHubNodeOnline(uint8_t idx0to9);

// mqtt_cloud.h
void loadMqttConfig();
void handleMqttCloud();
void resetMqttConnection();

// ble_provision.h
void initBleProvisioning();
void stopBleProvisioning();
void handleBleProvisioning();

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
void handleApiNodes();
void handleApiHistory();
void handleApiCloud();
bool validateEepromJson(const JsonDocument& doc, String& outError);
void eepromRegsToJson(const uint16_t regs[MESH_EEPROM_REGS], const uint16_t errs[MESH_ERROR_CNTS], JsonDocument& doc);
void jsonToEepromRegs(const JsonDocument& doc, uint16_t regs[MESH_EEPROM_REGS], uint64_t& writeMask);
