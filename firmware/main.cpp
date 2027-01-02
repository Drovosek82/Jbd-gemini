// main.cpp - Distributed JBD BMS Mesh Controller
// Compile-time roles: FW_ROLE_NODE (1), FW_ROLE_REPEATER (2), FW_ROLE_HUB (3)

#include <Arduino.h>
#include "GLOBAL_STATE.h"
#include "wifi_manager.h"
#if !defined(FW_ROLE_REPEATER)
#include "bms.h"
#endif
#include "espnow_mesh.h"
#include "ota_direct.h"
#include "mqtt_cloud.h"
#include "ble_provision.h"
#include "display.h"
#include "status_led.h"
#include "config_backup.h"
#include "web_server.h"

void setup() {
  diagInitEarly();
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
  loadOtaDirectConfig();
  loadMqttConfig();
#if !defined(FW_ROLE_REPEATER)
  loadBMSConfig();
#endif
  loadWiFiConfig();
  loadDisplayConfig();
  restoreSettingsFromBackupIfNeeded();

  // Initialize Mutex for BMS / Hub node data protection
  bmsDataMutex = xSemaphoreCreateMutex();
  if (bmsDataMutex == nullptr) {
    Serial.println(STR_ERR_MUTEX_INIT);
    safeYieldDelay(10000);
    ESP.restart();
    return;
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

  // Initialize PSRAM for Hub 10-node buffer, history & large JSON documents
#ifndef BOARD_C3
  if (psramInit() && psramFound()) {
    Serial.printf("[Main] PSRAM OK: total=%u B, free=%u B\n",
                  (unsigned)ESP.getPsramSize(), (unsigned)ESP.getFreePsram());
  } else {
    Serial.println("[Main] PSRAM not detected or disabled (using internal heap)");
  }
#else
  Serial.println("[Main] ESP32-C3: no PSRAM, Hub role disabled");
#endif
  diagInitAfterPsram();

  // Step 3: ESP-NOW Mesh & Hub PSRAM buffers
  Serial.println("[Main] Step 3: Init ESP-NOW Mesh...");
  initMesh();

  // Step 4: Runtime Display Driver (disabled by default in NVS until user enables pins)
  Serial.println("[Main] Step 4: Init Display driver...");
  initDisplay();
  initStatusLed();

  // Step 5: Web Server (active at boot; Node/Repeater auto-sleep later)
  Serial.println("[Main] Step 5: Init Web Server...");
  initWebServer();

#if !defined(FW_ROLE_REPEATER)
  // Keep BLE GATT Provisioning server always available on Hub & Node (even when Wi-Fi is configured)
  initBleProvisioning();

  // Auto-connect to saved BMS slot(s) on Node or Hub
  for (int s = 0; s < MAX_LOCAL_BMS; s++) {
    if (bmsSlots[s].mac.length() > 0 && !bmsSlots[s].connected) {
      Serial.printf("[Main] Auto-connecting slot %d to saved BMS %s...\n", s, bmsSlots[s].mac.c_str());
      if (connectToBMS(s, bmsSlots[s].mac, bmsSlots[s].name)) {
        Serial.printf("[Main] Slot %d auto-connected\n", s);
      }
      if (MAX_LOCAL_BMS > 1) delay(150);
    }
  }
#endif

#if defined(FW_ROLE_HUB) && !defined(BOARD_C3)
  if (hubNodes != nullptr && hubLocalBatEnabled) {
    hubNodes[0].nodeId = 1;
    hubNodes[0].hasData = true;
    hubNodes[0].lastSeenMs = millis();
    hubNodes[0].bmsConnected = bmsSlots[0].connected;
    strncpy(hubNodes[0].imageKey, FW_IMAGE_KEY, sizeof(hubNodes[0].imageKey) - 1);
    hubNodes[0].imageKey[sizeof(hubNodes[0].imageKey) - 1] = '\0';
    strncpy(hubNodes[0].fwVersion, FW_VERSION, sizeof(hubNodes[0].fwVersion) - 1);
    hubNodes[0].fwVersion[sizeof(hubNodes[0].fwVersion) - 1] = '\0';
    strncpy(hubNodes[0].chipCode, FW_BOARD_CODE, sizeof(hubNodes[0].chipCode) - 1);
    hubNodes[0].chipCode[sizeof(hubNodes[0].chipCode) - 1] = '\0';
    hubNodes[0].staIp = wifiConnected ? (uint32_t)localIP : 0;
    if (bmsSlots[0].mac.length() > 0 || (bmsSlots[0].connected && bmsSlots[0].data.totalVoltage > 0.0f)) {
      markHubNodeKnown(1);
    }
    if (bmsSlots[0].bmsName.length() > 0) {
      updateHubNodeBmsName(1, bmsSlots[0].bmsName.c_str());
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
  if (hubNodes == nullptr || !hubLocalBatEnabled) return;
  if (bmsDataMutex != nullptr && xSemaphoreTake(bmsDataMutex, pdMS_TO_TICKS(100)) != pdTRUE) {
    return;
  }
  const BmsSlot& sl = bmsSlots[0];
  const BMSData& d = sl.data;
  HubNodeState& st = hubNodes[0];
  st.nodeId = 1;
  String label = (sl.name.length() > 0) ? sl.name : (nodeName.length() > 0 ? nodeName : String("Battery-1"));
  strncpy(st.name, label.c_str(), sizeof(st.name) - 1);
  st.name[sizeof(st.name) - 1] = '\0';
  strncpy(st.prodDate, d.productionDate.c_str(), sizeof(st.prodDate) - 1);
  st.prodDate[sizeof(st.prodDate) - 1] = '\0';
  strncpy(st.imageKey, FW_IMAGE_KEY, sizeof(st.imageKey) - 1);
  st.imageKey[sizeof(st.imageKey) - 1] = '\0';
  strncpy(st.fwVersion, FW_VERSION, sizeof(st.fwVersion) - 1);
  st.fwVersion[sizeof(st.fwVersion) - 1] = '\0';
  strncpy(st.chipCode, FW_BOARD_CODE, sizeof(st.chipCode) - 1);
  st.chipCode[sizeof(st.chipCode) - 1] = '\0';
  st.hasData = true;
  st.lastSeenMs = millis();
  st.bmsConnected = sl.connected;
  st.totalVoltage = sl.connected ? d.totalVoltage : 0.0f;
  st.current = sl.connected ? d.current : 0.0f;
  st.capacityRemaining = sl.connected ? d.capacityRemaining : 0.0f;
  st.capacityTotal = sl.connected ? d.capacityTotal : 0.0f;
  st.cycleCount = sl.connected ? d.cycleCount : 0;
  st.soc = sl.connected ? d.soc : 0;
  st.cellCount = sl.connected ? d.cellCount : 0;
  if (sl.connected) {
    memcpy(st.cellVoltages, d.cellVoltages, sizeof(st.cellVoltages));
    memcpy(st.temperatures, d.temperatures, sizeof(st.temperatures));
  }
  st.balanceStatus = sl.connected ? d.balanceStatus : 0;
  st.balanceStatusHigh = sl.connected ? d.balanceStatusHigh : 0;
  st.protectionStatus = sl.connected ? d.protectionStatus : 0;
  st.fetStatus = sl.connected ? d.fetStatus : 0;
  st.softwareVersion = sl.connected ? d.softwareVersion : 0;
  st.tempSensorCount = sl.connected ? d.tempSensorCount : 0;
  st.staIp = wifiConnected ? (uint32_t)localIP : 0;
  updateLoadState(sl.connected ? fabsf(d.current) : 0.0f,
                  bmsSlots[0].limitA, bmsSlots[0].loadState,
                  bmsSlots[0].loadWarnSinceMs, bmsSlots[0].loadCritSinceMs, millis());
  st.limitA = bmsSlots[0].limitA;
  st.loadState = bmsSlots[0].loadState;
  st.covpMv = d.covpMv;
  st.cuvpMv = d.cuvpMv;
  st.chemCode = sl.connected
    ? resolveEffectiveChemistry(d.covpMv, d.cuvpMv, d.cellVoltages, d.cellCount)
    : (d.covpMv > 0 ? detectChemistryFromThresholds(d.covpMv, d.cuvpMv) : CHEM_UNKNOWN);
  memcpy(st.socCurveMv, d.socCurveMv, sizeof(st.socCurveMv));
  st.socCurveRead = d.socCurveRead;
  st.bmsOfflineSinceMs = sl.connected ? 0UL : sl.lastDisconnectMs;
  if (sl.bmsName.length() > 0) {
    updateHubNodeBmsName(1, sl.bmsName.c_str());
  }
  if (sl.mac.length() > 0 || (sl.connected && d.totalVoltage > 0.0f)) {
    markHubNodeKnown(1);
  }
  if (bmsDataMutex != nullptr) xSemaphoreGive(bmsDataMutex);
}
#endif

void loop() {
  diagLoopStart();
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

  // Direct Wi-Fi GitHub OTA check (FW_ROLE_NODE only)
  handleOtaDirect();

  // MQTT Cloud & remote HTTPS OTA (ROLE_WIFI_HUB on ESP32-S3 only)
  handleMqttCloud();

  // BLE GATT / USB Serial Provisioning & ping handler (Serial ping also active on Repeater)
  handleBleProvisioning();

#if !defined(FW_ROLE_REPEATER)

#if defined(FW_ROLE_HUB) && !defined(BOARD_C3)
  // Hub polls single local BMS (slot 0 -> battery #1) when enabled
  if (hubLocalBatEnabled && !nodeOtaInProgress && (millis() - lastBMSUpdate > BMS_UPDATE_INTERVAL)) {
    if (bmsSlots[0].connected && autoPolling && !bmsSlots[0].isBusy) {
      updateBMSData(0);
    } else if (!bmsSlots[0].connected) {
      checkBmsSlotLongAbsence(0);
    }
    syncLocalBmsToHubSlot0();
    lastBMSUpdate = millis();
  }
  static unsigned long lastHubTotalEvalMs = 0;
  if (millis() - lastHubTotalEvalMs >= 1000UL) {
    lastHubTotalEvalMs = millis();
    updateHubTotalLoadState(lastHubTotalEvalMs);
  }

  static unsigned long lastBMSReconnect = 0;
  if (hubLocalBatEnabled && !nodeOtaInProgress && !isScanning && bmsSlots[0].mac.length() > 0 && !bmsSlots[0].connected &&
      millis() - lastBMSReconnect > 25000) {
    lastBMSReconnect = millis();
    Serial.printf("[Main] Reconnecting Hub local BMS %s...\n", bmsSlots[0].mac.c_str());
    if (connectToBMS(0, bmsSlots[0].mac, bmsSlots[0].name)) {
      Serial.println("[Main] Hub local BMS auto-reconnected");
    }
  }
#elif defined(FW_ROLE_NODE)
  // Node non-blocking Round-Robin polling (1 slot per turn with radio spacing)
  static uint8_t rrPollIdx = 0;
  static unsigned long lastRRPollMs = 0;
  unsigned long nowMs = millis();

  if (!nodeOtaInProgress && !isScanning && !isAnyLocalSlotBusy() &&
      (nowMs - lastRRPollMs >= NODE_RR_SLOT_GAP_MS)) {
    for (int step = 0; step < MAX_LOCAL_BMS; step++) {
      uint8_t s = (rrPollIdx + step) % MAX_LOCAL_BMS;
      BmsSlot& sl = bmsSlots[s];
      bool activeConnected = sl.connected && !sl.isBusy;
      bool configuredOffline = (!sl.connected && sl.virtualNodeId >= 1 && sl.virtualNodeId <= MESH_MAX_NODES);
      if ((activeConnected || configuredOffline) && (nowMs - sl.lastPollMs >= BMS_UPDATE_INTERVAL)) {
        if (activeConnected && autoPolling) {
          updateBMSData(s);
        } else if (!sl.connected) {
          checkBmsSlotLongAbsence(s);
        }
        sl.lastPollMs = millis();
        updateLoadState(sl.connected ? fabsf(sl.data.current) : 0.0f,
                        sl.limitA, sl.loadState,
                        sl.loadWarnSinceMs, sl.loadCritSinceMs, sl.lastPollMs);
        if (sl.virtualNodeId >= 1 && sl.virtualNodeId <= MESH_MAX_NODES) {
          meshBroadcastTelemetry(s);
        }
        lastRRPollMs = millis();
        rrPollIdx = (s + 1) % MAX_LOCAL_BMS;
        break;
      }
    }
  }

  // Staggered Round-Robin auto-reconnect (1 slot per 10s, min 25s per slot)
  static uint8_t rrReconnectIdx = 0;
  static unsigned long lastRRReconnectTick = 0;
  if (!nodeOtaInProgress && !isScanning && !isAnyLocalSlotBusy() &&
      (nowMs - lastRRReconnectTick >= 10000)) {
    for (int step = 0; step < MAX_LOCAL_BMS; step++) {
      uint8_t s = (rrReconnectIdx + step) % MAX_LOCAL_BMS;
      BmsSlot& sl = bmsSlots[s];
      if (sl.mac.length() > 0 && !sl.connected && (nowMs - sl.lastReconnectMs >= 25000)) {
        sl.lastReconnectMs = nowMs;
        lastRRReconnectTick = nowMs;
        rrReconnectIdx = (s + 1) % MAX_LOCAL_BMS;
        Serial.printf("[Main] Reconnecting slot %d BMS %s...\n", s, sl.mac.c_str());
        if (connectToBMS(s, sl.mac, sl.name)) {
          Serial.printf("[Main] Slot %d auto-reconnected\n", s);
        }
        break;
      }
    }
  }
#endif
#endif

  // Display update & 20s Safe-Mode stability check
  handleDisplay();
  handleStatusLed();
  markDisplayBootStable();

  // Handle requested restart (e.g. WiFi/channel/display config update)
  if (shouldRestart) {
    Serial.println("[Main] Restarting by request...");
    delay(800);
    ESP.restart();
  }

  // Log internal free heap once per minute for leak monitoring
  unsigned long heapNowMs = millis();
  if ((unsigned long)(heapNowMs - lastHeapLogMs) >= 60000UL) {
    lastHeapLogMs = heapNowMs;
    Serial.printf("[Heap] free=%u B min=%u B maxAlloc=%u B\n",
                  (unsigned)ESP.getFreeHeap(),
                  (unsigned)ESP.getMinFreeHeap(),
                  (unsigned)ESP.getMaxAllocHeap());
  }

  diagLoopEnd();
  diagTick();
  yield();
  delay(5);
}
