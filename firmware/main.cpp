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
  st.bmsConnected = bmsConnected;
  if (bmsConnected && bmsData.totalVoltage > 0.1f) {
    st.hasData = true;
    st.lastSeenMs = millis();
  }
  st.totalVoltage = bmsData.totalVoltage;
  st.current = bmsData.current;
  st.capacityRemaining = bmsData.capacityRemaining;
  st.capacityTotal = bmsData.capacityTotal;
  st.cycleCount = bmsData.cycleCount;
  st.soc = bmsData.soc;
  st.cellCount = bmsData.cellCount;
  memcpy(st.cellVoltages, bmsData.cellVoltages, sizeof(st.cellVoltages));
  memcpy(st.temperatures, bmsData.temperatures, sizeof(st.temperatures));
  st.balanceStatus = bmsData.balanceStatus;
  st.balanceStatusHigh = bmsData.balanceStatusHigh;
  st.protectionStatus = bmsData.protectionStatus;
  st.fetStatus = bmsData.fetStatus;
  st.softwareVersion = bmsData.softwareVersion;
  st.tempSensorCount = bmsData.tempSensorCount;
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
      hubNodes[0].bmsConnected = false;
      hubNodes[0].staIp = wifiConnected ? (uint32_t)localIP : 0;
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
