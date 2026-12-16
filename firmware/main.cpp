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

  // Only ROLE_BMS_NODE uses BLE to talk directly to a JBD BMS
  if (deviceRole == ROLE_BMS_NODE) {
    Serial.println("[Main] Крок 1: Ініціалізація BLE (ROLE_BMS_NODE)...");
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

  // Initialize BLE GATT Provisioning service for Onboarding Wizard
  initBleProvisioning();

  // Auto-connect to saved BMS on Node
  if (deviceRole == ROLE_BMS_NODE && BMS_MAC.length() > 0 && !bmsConnected) {
    Serial.println("[Main] Спроба автоматичного підключення до BMS...");
    if (connectToBMS(BMS_MAC, BMS_NAME)) {
      Serial.println("[Main] Автоматично підключено до BMS");
    }
  }

  Serial.println("[Main] Запуск завершено!");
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

  // BLE GATT Onboarding Provisioning handler
  handleBleProvisioning();

  // Node BLE polling & ESP-NOW telemetry broadcast
  if (deviceRole == ROLE_BMS_NODE) {
    if (millis() - lastBMSUpdate > BMS_UPDATE_INTERVAL) {
      if (bmsConnected && autoPolling) {
        updateBMSData();
      }
      meshBroadcastTelemetry();
      lastBMSUpdate = millis();
    }

    // Auto-reconnect BLE if disconnected
    static unsigned long lastBMSReconnect = 0;
    if (BMS_MAC.length() > 0 && !bmsConnected &&
        millis() - lastBMSReconnect > 25000) {
      lastBMSReconnect = millis();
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
