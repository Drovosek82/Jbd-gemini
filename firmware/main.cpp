// main.cpp - Distributed JBD BMS Mesh Controller
// Compile-time roles: FW_ROLE_NODE (1), FW_ROLE_REPEATER (2), FW_ROLE_HUB (3)

#include <Arduino.h>
#include "GLOBAL_STATE.h"
#include "wifi_manager.h"
#if !defined(FW_ROLE_REPEATER)
#include "bms.h"
#endif
#include "espnow_mesh.h"
#include "mqtt_cloud.h"
#if !defined(FW_ROLE_REPEATER)
#include "ble_provision.h"
#endif
#include "display.h"
#include "web_server.h"

void setup() {
  Serial.setRxBufferSize(2048);
  Serial.begin(115200);
  pinMode(BOOT_BUTTON_PIN, INPUT_PULLUP);

  Serial.println("[Main] =========================================");
  Serial.printf("[Main] JBD BMS Distributed ESP-NOW Mesh v%s\n", FW_VERSION);
  Serial.printf("[Main] Image=%s Role=%s Board=%s Lang=%s\n",
                FW_IMAGE_KEY, FW_ROLE_CODE, FW_BOARD_CODE, STR_LANG_CODE);
  Serial.println("[Main] =========================================");

  // Load persisted config (role is fixed at compile time)
  loadMeshConfig();
  loadMqttConfig();
#if !defined(FW_ROLE_REPEATER)
  loadBMSConfig();
#endif
  loadWiFiConfig();
  loadDisplayConfig();

  // Initialize Mutex for BMS / Hub node data protection
  bmsDataMutex = xSemaphoreCreateMutex();
  if (bmsDataMutex == nullptr) {
    Serial.println("[Main] Failed to create bmsDataMutex!");
  }

  // Step 1: BLE BMS client (Node & Hub only; stripped from Repeater)
#if !defined(FW_ROLE_REPEATER)
  Serial.printf("[Main] Step 1: Init BLE BMS client (Role=%s)...\n", FW_ROLE_CODE);
  initBMS();
#else
  resetBMSData();
  Serial.println("[Main] Step 1: BLE BMS client stripped on Repeater build");
#endif

  // Step 2: WiFi Manager (AP + STA on Hub/Node; service AP on Repeater)
  Serial.println("[Main] Step 2: Init WiFi Manager...");
  initWiFiManager();

  // Initialize PSRAM for Hub 10-node buffer & history
#ifndef BOARD_C3
  if (!psramInit()) {
    Serial.println("[Main] PSRAM not detected or disabled (using internal heap)");
  }
#else
  Serial.println("[Main] ESP32-C3: no PSRAM, Hub role disabled");
#endif

  // Step 3: ESP-NOW Mesh & Hub PSRAM buffers
  Serial.println("[Main] Step 3: Init ESP-NOW Mesh...");
  initMesh();

  // Step 4: Runtime Display Driver (disabled by default in NVS until user enables pins)
  Serial.println("[Main] Step 4: Init Display driver...");
  initDisplay();

  // Step 5: Web Server (active at boot; Node/Repeater auto-sleep later)
  Serial.println("[Main] Step 5: Init Web Server...");
  initWebServer();

#if !defined(FW_ROLE_REPEATER)
  // Start BLE GATT Provisioning only when Wi-Fi is not yet configured
  // (USB Serial provisioning always stays active inside handleBleProvisioning)
  if (!wifiConfigured || wifiSSID.length() == 0) {
    initBleProvisioning();
  } else {
    Serial.println("[Main] BLE provisioning advertising skipped (Wi-Fi already configured)");
  }

  // Auto-connect to saved BMS on Node or Hub
  if (BMS_MAC.length() > 0 && !bmsConnected) {
    Serial.println("[Main] Auto-connecting to saved BMS...");
    if (connectToBMS(BMS_MAC, BMS_NAME)) {
      Serial.println("[Main] Auto-connected to BMS");
    }
  }
#endif

#if defined(FW_ROLE_HUB) && !defined(BOARD_C3)
  if (hubNodes != nullptr) {
    hubNodes[0].nodeId = 1;
    hubNodes[0].hasData = true;
    hubNodes[0].lastSeenMs = millis();
    hubNodes[0].bmsConnected = bmsConnected;
    strncpy(hubNodes[0].imageKey, FW_IMAGE_KEY, sizeof(hubNodes[0].imageKey) - 1);
    hubNodes[0].imageKey[sizeof(hubNodes[0].imageKey) - 1] = '\0';
    strncpy(hubNodes[0].fwVersion, FW_VERSION, sizeof(hubNodes[0].fwVersion) - 1);
    hubNodes[0].fwVersion[sizeof(hubNodes[0].fwVersion) - 1] = '\0';
    strncpy(hubNodes[0].chipCode, FW_BOARD_CODE, sizeof(hubNodes[0].chipCode) - 1);
    hubNodes[0].chipCode[sizeof(hubNodes[0].chipCode) - 1] = '\0';
    hubNodes[0].staIp = wifiConnected ? (uint32_t)localIP : 0;
  }
#endif

  Serial.println("[Main] Boot sequence complete!");
#if !defined(FW_ROLE_REPEATER)
  Serial.println("[PROV] ready");
#endif
}

#if defined(FW_ROLE_HUB) && !defined(BOARD_C3)
static void syncLocalBmsToHubSlot0() {
  if (hubNodes == nullptr) return;
  if (bmsDataMutex != nullptr && xSemaphoreTake(bmsDataMutex, pdMS_TO_TICKS(100)) != pdTRUE) {
    return;
  }
  HubNodeState& st = hubNodes[0];
  st.nodeId = 1;
  String label = (BMS_NAME.length() > 0) ? BMS_NAME : (nodeName.length() > 0 ? nodeName : String("Battery-1"));
  strncpy(st.name, label.c_str(), sizeof(st.name) - 1);
  st.name[sizeof(st.name) - 1] = '\0';
  strncpy(st.prodDate, bmsData.productionDate.c_str(), sizeof(st.prodDate) - 1);
  st.prodDate[sizeof(st.prodDate) - 1] = '\0';
  strncpy(st.imageKey, FW_IMAGE_KEY, sizeof(st.imageKey) - 1);
  st.imageKey[sizeof(st.imageKey) - 1] = '\0';
  strncpy(st.fwVersion, FW_VERSION, sizeof(st.fwVersion) - 1);
  st.fwVersion[sizeof(st.fwVersion) - 1] = '\0';
  strncpy(st.chipCode, FW_BOARD_CODE, sizeof(st.chipCode) - 1);
  st.chipCode[sizeof(st.chipCode) - 1] = '\0';
  st.hasData = true;
  st.lastSeenMs = millis();
  st.bmsConnected = bmsConnected;
  st.totalVoltage = bmsConnected ? bmsData.totalVoltage : 0.0f;
  st.current = bmsConnected ? bmsData.current : 0.0f;
  st.capacityRemaining = bmsConnected ? bmsData.capacityRemaining : 0.0f;
  st.capacityTotal = bmsConnected ? bmsData.capacityTotal : 0.0f;
  st.cycleCount = bmsConnected ? bmsData.cycleCount : 0;
  st.soc = bmsConnected ? bmsData.soc : 0;
  st.cellCount = bmsConnected ? bmsData.cellCount : 0;
  if (bmsConnected) {
    memcpy(st.cellVoltages, bmsData.cellVoltages, sizeof(st.cellVoltages));
    memcpy(st.temperatures, bmsData.temperatures, sizeof(st.temperatures));
  }
  st.balanceStatus = bmsConnected ? bmsData.balanceStatus : 0;
  st.balanceStatusHigh = bmsConnected ? bmsData.balanceStatusHigh : 0;
  st.protectionStatus = bmsConnected ? bmsData.protectionStatus : 0;
  st.fetStatus = bmsConnected ? bmsData.fetStatus : 0;
  st.softwareVersion = bmsConnected ? bmsData.softwareVersion : 0;
  st.tempSensorCount = bmsConnected ? bmsData.tempSensorCount : 0;
  st.staIp = wifiConnected ? (uint32_t)localIP : 0;
  if (bmsDataMutex != nullptr) xSemaphoreGive(bmsDataMutex);
}
#endif

void loop() {
#if !defined(FW_ROLE_REPEATER)
  // Hub & Node WiFi STA connection manager
  handleWiFiManager();
#endif

  // Web Server client handling (only when active)
  if (webServerActive) {
    server.handleClient();
  }

  // Hybrid auto-sleep & BOOT button wake / display page handler
  handleBootButtonAndPower();

  // ESP-NOW mesh loop (Discovery scan / Repeater relay / Node remote cmds / Hub heartbeat)
  handleMesh();

  // MQTT Cloud & remote HTTPS OTA (ROLE_WIFI_HUB on ESP32-S3 only)
  handleMqttCloud();

#if !defined(FW_ROLE_REPEATER)
  // BLE GATT / USB Serial Onboarding Provisioning handler
  handleBleProvisioning();

  // Stop BLE provisioning advertising once Wi-Fi STA is active
  if (wifiConnected && provBleActive) {
    stopBleProvisioning();
  }

  // Local JBD BMS polling (Node broadcasts via ESP-NOW; Hub mirrors into slot N1)
  if (!nodeOtaInProgress && (millis() - lastBMSUpdate > BMS_UPDATE_INTERVAL)) {
    if (bmsConnected && autoPolling) {
      if (updateBMSData()) {
#if defined(FW_ROLE_HUB) && !defined(BOARD_C3)
        syncLocalBmsToHubSlot0();
#endif
      }
    }
#if defined(FW_ROLE_HUB) && !defined(BOARD_C3)
    else if (!bmsConnected && hubNodes != nullptr) {
      syncLocalBmsToHubSlot0();
    }
#endif

#if defined(FW_ROLE_NODE)
    meshBroadcastTelemetry();
#endif
    lastBMSUpdate = millis();
  }

  // Auto-reconnect BLE if disconnected
  static unsigned long lastBMSReconnect = 0;
  if (!nodeOtaInProgress && BMS_MAC.length() > 0 && !bmsConnected &&
      millis() - lastBMSReconnect > 25000) {
    lastBMSReconnect = millis();
    Serial.printf("[Main] Reconnecting to BMS %s...\n", BMS_MAC.c_str());
    if (connectToBMS(BMS_MAC, BMS_NAME)) {
      Serial.println("[Main] Auto-reconnected to BMS");
    }
  }
#endif

  // Display update & 20s Safe-Mode stability check
  handleDisplay();
  markDisplayBootStable();

  // Handle requested restart (e.g. WiFi/channel/display config update)
  if (shouldRestart) {
    Serial.println("[Main] Restarting by request...");
    delay(800);
    ESP.restart();
  }

  yield();
  delay(5);
}
