// main.cpp - Distributed JBD BMS Mesh Controller
// Supports 3 roles: ROLE_BMS_NODE (1), ROLE_REPEATER (2), ROLE_WIFI_HUB (3)

#include <Arduino.h>
#include "GLOBAL_STATE.h"
#include "wifi_manager.h"
#include "bms.h"
#include "espnow_mesh.h"
#include "mqtt_cloud.h"
#include "ble_provision.h"
#include "display.h"
#include "web_server.h"

void setup() {
  Serial.setRxBufferSize(1024);
  Serial.begin(115200);
  pinMode(BOOT_BUTTON_PIN, INPUT_PULLUP);

  Serial.println("[Main] =========================================");
  Serial.println("[Main] JBD BMS Distributed ESP-NOW Mesh v3.0");
  Serial.println("[Main] =========================================");

  // Load persisted role, mesh, MQTT cloud, BMS & WiFi settings
  loadMeshConfig();
  loadMqttConfig();
  loadBMSConfig();
  loadWiFiConfig();

  // Initialize Mutex for BMS / Hub node data protection
  bmsDataMutex = xSemaphoreCreateMutex();
  if (bmsDataMutex == nullptr) {
    Serial.println("[Main] Помилка створення мутексу!");
  }

  // Both ROLE_BMS_NODE and ROLE_WIFI_HUB can poll a locally paired JBD BMS over BLE
  if (deviceRole == ROLE_BMS_NODE || deviceRole == ROLE_WIFI_HUB) {
    Serial.printf("[Main] Крок 1: Ініціалізація BLE BMS (Role=%d)...\n", deviceRole);
    initBMS();
  } else {
    resetBMSData();
    Serial.printf("[Main] Крок 1: BLE пропущено (Role=%d)\n", deviceRole);
  }

  // Initialize WiFi (AP + optional STA on Hub & Node)
  Serial.println("[Main] Крок 2: Ініціалізація WiFi Manager...");
  initWiFiManager();

  // Initialize PSRAM for Hub 10-node buffer & history
#ifndef BOARD_C3
  if (!psramInit()) {
    Serial.println("[Main] PSRAM недоступна або не виявлена (використано звичайну пам'ять)");
  }
#else
  Serial.println("[Main] ESP32-C3: PSRAM відсутня, роль ROLE_WIFI_HUB вимкнена");
#endif

  // Initialize ESP-NOW Mesh & Hub PSRAM buffers
  Serial.println("[Main] Крок 3: Ініціалізація ESP-NOW Mesh...");
  initMesh();

  // Initialize Display (Node & Hub)
  if (deviceRole != ROLE_REPEATER) {
    Serial.println("[Main] Крок 4: Ініціалізація дисплея...");
    initDisplay();
  }

  // Initialize Web Server (always active at boot; Node/Repeater can auto-sleep later)
  Serial.println("[Main] Крок 5: Ініціалізація веб-сервера...");
  initWebServer();

  // Start BLE GATT Provisioning only when Wi-Fi is not yet configured (not used on Repeater)
  // (USB Serial provisioning always stays active inside handleBleProvisioning)
  if (deviceRole != ROLE_REPEATER && (!wifiConfigured || wifiSSID.length() == 0)) {
    initBleProvisioning();
  } else {
    Serial.println("[Main] BLE-сервер налаштування вимкнено (Wi-Fi налаштовано або роль Репітера)");
  }

  // Auto-connect to saved BMS on Node or Hub
  if ((deviceRole == ROLE_BMS_NODE || deviceRole == ROLE_WIFI_HUB) &&
      BMS_MAC.length() > 0 && !bmsConnected) {
    Serial.println("[Main] Спроба автоматичного підключення до BMS...");
    if (connectToBMS(BMS_MAC, BMS_NAME)) {
      Serial.println("[Main] Автоматично підключено до BMS");
    }
  }

  Serial.println("[Main] Запуск завершено!");
}

static void syncLocalBmsToHubSlot0() {
#ifndef BOARD_C3
  if (deviceRole != ROLE_WIFI_HUB || hubNodes == nullptr) return;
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
  if (bmsDataMutex != nullptr) xSemaphoreGive(bmsDataMutex);
#endif
}

void loop() {
  // Hub & Node WiFi STA connection manager
  if (deviceRole == ROLE_WIFI_HUB || deviceRole == ROLE_BMS_NODE) {
    handleWiFiManager();
  }

  // Web Server client handling (only when active)
  if (webServerActive) {
    server.handleClient();
  }

  // Hybrid auto-sleep & GPIO 0 BOOT button wake handler
  handleBootButtonAndPower();

  // ESP-NOW mesh loop (Repeater relay / Node remote cmds / Hub heartbeat + PSRAM history)
  handleMesh();

  // MQTT Cloud & remote HTTPS OTA (ROLE_WIFI_HUB on ESP32-S3 only)
  handleMqttCloud();

  // BLE GATT / USB Serial Onboarding Provisioning handler
  handleBleProvisioning();

  // Stop BLE provisioning advertising once Wi-Fi STA is active
  if (wifiConnected && provBleActive) {
    stopBleProvisioning();
  }

  // Local JBD BMS polling (Node broadcasts via ESP-NOW; Hub mirrors into slot N1)
  if (deviceRole == ROLE_BMS_NODE || deviceRole == ROLE_WIFI_HUB) {
    if (millis() - lastBMSUpdate > BMS_UPDATE_INTERVAL) {
      if (bmsConnected && autoPolling) {
        if (updateBMSData()) {
          if (deviceRole == ROLE_WIFI_HUB) {
            syncLocalBmsToHubSlot0();
          }
        }
      } else if (deviceRole == ROLE_WIFI_HUB && !bmsConnected && hubNodes != nullptr) {
        hubNodes[0].bmsConnected = false;
      }
      if (deviceRole == ROLE_BMS_NODE) {
        meshBroadcastTelemetry();
      }
      lastBMSUpdate = millis();
    }

    // Auto-reconnect BLE if disconnected
    static unsigned long lastBMSReconnect = 0;
    if (BMS_MAC.length() > 0 && !bmsConnected &&
        millis() - lastBMSReconnect > 25000) {
      lastBMSReconnect = millis();
      Serial.printf("[Main] Автоперепідключення до BMS %s...\n", BMS_MAC.c_str());
      if (connectToBMS(BMS_MAC, BMS_NAME)) {
        Serial.println("[Main] Автоматично перепідключено до BMS");
      }
    }
  }

  // Display update (Node, Hub, Repeater)
  handleDisplay();

  // Handle requested restart (e.g. role/WiFi/channel update)
  if (shouldRestart) {
    Serial.println("[Main] Перезапуск за запитом...");
    delay(800);
    ESP.restart();
  }

  yield();
  delay(5);
}
