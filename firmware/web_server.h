// web_server.h — Web Server Module (Header-only, 3-Role ESP-NOW Mesh + Hub)
// ESP32-S3 Super Mini + JBD BMS
// ─────────────────────────────────────────────────────────────
#pragma once

#include <WebServer.h>
#include <Update.h>
#include "GLOBAL_STATE.h"
#include "display.h"
#include "espnow_mesh.h"
#include "html_page.h"

// ─── CORS helper ──────────────────────────────────────────
inline void sendCorsHeaders() {
  server.sendHeader("Access-Control-Allow-Origin", "*");
  server.sendHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  server.sendHeader("Access-Control-Allow-Headers", "Content-Type, X-Hub-Secret, Authorization");
}

// ─── handleRoot — serve Gzip-compressed web interface ─────
inline void handleRoot() {
  markWebActivity();
  server.client().setTimeout(10);
  server.sendHeader("Content-Encoding", "gzip");
  server.sendHeader("Cache-Control", "no-store, no-cache, must-revalidate");
  server.send_P(200, "text/html; charset=utf-8", (const char*)HTML_PAGE_GZ, HTML_PAGE_GZ_LEN);
}

// ─── sanitizeJsonString ───────────────────────────────────
inline String sanitizeJsonString(const String& input) {
  String output;
  output.reserve(input.length());
  for (size_t i = 0; i < input.length(); i++) {
    char c = input.charAt(i);
    if (c < 0x20 && c != '\t' && c != '\n' && c != '\r') continue;
    output += c;
  }
  return output;
}

// ─── handleApiNodes — GET /api/nodes ──────────────────────
inline void handleApiNodes() {
  markWebActivity();
  sendCorsHeaders();

  DynamicJsonDocument doc(4096);
  doc["role"] = deviceRole;
  doc["channel"] = hubChannel;
  doc["selectedNode"] = (deviceRole == ROLE_WIFI_HUB) ? selectedHubNode : nodeId;
  doc["mqttConnected"] = mqttConnected;
  doc["fwVersion"] = FW_VERSION;

  if (deviceRole == ROLE_REPEATER) {
    doc["relayedCount"] = repeaterRelayedCount;
    doc["dedupCount"] = repeaterDedupCount;
    doc["totalPower"] = 0.0;
    doc["totalCapacityAh"] = 0.0;
    doc["remainingCapacityAh"] = 0.0;
    doc["onlineCount"] = 0;
    doc.createNestedArray("nodes");
    String res;
    serializeJson(doc, res);
    server.send(200, "application/json", res);
    return;
  }

  float totalPower = 0.0f;
  float totalCap = 0.0f;
  float remCap = 0.0f;
  int onlineCnt = 0;
  JsonArray arr = doc.createNestedArray("nodes");

  if (deviceRole == ROLE_WIFI_HUB) {
    if (hubNodes != nullptr) {
      unsigned long now = millis();
      for (int i = 0; i < MESH_MAX_NODES; i++) {
        HubNodeState& st = hubNodes[i];
        st.name[sizeof(st.name) - 1] = '\0';
        bool online = isHubNodeOnline(i);
        float pwr = st.totalVoltage * st.current;
        if (online) {
          onlineCnt++;
          if (st.bmsConnected) {
            totalPower += pwr;
            totalCap += st.capacityTotal;
            remCap += st.capacityRemaining;
          }
        }

        JsonObject o = arr.createNestedObject();
        o["id"] = i + 1;
        o["name"] = sanitizeJsonString(String(st.name));
        o["online"] = online;
        o["bmsConnected"] = online && st.bmsConnected;
        o["lastSeenSec"] = st.hasData ? (unsigned long)((now - st.lastSeenMs) / 1000UL) : 999999UL;
        o["voltage"] = st.totalVoltage;
        o["current"] = st.current;
        o["soc"] = st.soc;
        o["power"] = pwr;
        o["capacityRemaining"] = st.capacityRemaining;
        o["capacityTotal"] = st.capacityTotal;
      }
    }
  } else {
    // ROLE_BMS_NODE single-node view
    JsonObject o = arr.createNestedObject();
    o["id"] = nodeId;
    o["name"] = sanitizeJsonString(nodeName.length() > 0 ? nodeName : BMS_NAME);
    o["online"] = true;
    o["bmsConnected"] = bmsConnected;
    o["lastSeenSec"] = 0;
    o["voltage"] = bmsConnected ? bmsData.totalVoltage : 0.0f;
    o["current"] = bmsConnected ? bmsData.current : 0.0f;
    o["soc"] = bmsConnected ? bmsData.soc : 0;
    o["power"] = bmsConnected ? (bmsData.totalVoltage * bmsData.current) : 0.0f;
    o["capacityRemaining"] = bmsConnected ? bmsData.capacityRemaining : 0.0f;
    o["capacityTotal"] = bmsConnected ? bmsData.capacityTotal : 0.0f;

    onlineCnt = 1;
    if (bmsConnected) {
      totalPower = bmsData.totalVoltage * bmsData.current;
      totalCap = bmsData.capacityTotal;
      remCap = bmsData.capacityRemaining;
    }
  }

  doc["totalPower"] = totalPower;
  doc["totalCapacityAh"] = totalCap;
  doc["remainingCapacityAh"] = remCap;
  doc["onlineCount"] = onlineCnt;

  String response;
  serializeJson(doc, response);
  server.send(200, "application/json", response);
}

// ─── handleData — GET /data?node=X ────────────────────────
inline void handleData() {
  markWebActivity();
  sendCorsHeaders();

  StaticJsonDocument<4096> doc;
  doc["role"] = deviceRole;
  doc["channel"] = hubChannel;
  doc["mqttConnected"] = mqttConnected;
  doc["mqttEnabled"] = mqttEnabled;
  doc["fwVersion"] = FW_VERSION;
  doc["wifiConnected"] = wifiConnected;
  doc["wifiInfo"] = wifiConnected ? localIP.toString() : "";
  doc["displayActive"] = displayActive;
  doc["displayDetected"] = displayDetected;

  if (deviceRole == ROLE_WIFI_HUB) {
    int n = server.hasArg("node") ? server.arg("node").toInt() : selectedHubNode;
    if (n < 1 || n > MESH_MAX_NODES) n = 1;
    selectedHubNode = (uint8_t)n;

    if (hubNodes == nullptr) {
      doc["nodeId"] = n;
      doc["nodeName"] = "Node-" + String(n);
      doc["nodeOnline"] = false;
      doc["lastSeenSec"] = 999999UL;
      doc["bmsConnected"] = false;
      doc["bmsInfo"] = "";
      doc["voltage"] = 0.0f;
      doc["current"] = 0.0f;
      doc["soc"] = 0;
      doc["capacity"] = 0.0f;
      doc["totalCapacity"] = 0.0f;
      doc["cellCount"] = 0;
      doc["fetStatus"] = 0;
      doc["cycleCount"] = 0;
      doc["tempSensorCount"] = 0;
      doc["balanceStatus"] = 0;
      doc["balanceStatusHigh"] = 0;
      doc["protectionStatus"] = 0;
      doc["protectionDecoded"] = "NODE OFFLINE";
      doc["softwareVersion"] = "0";
      doc["productionDate"] = "";
    } else {
      HubNodeState& st = hubNodes[n - 1];
      st.name[sizeof(st.name) - 1] = '\0';
      st.prodDate[sizeof(st.prodDate) - 1] = '\0';
      bool nodeOnline = isHubNodeOnline(n - 1);
      bool bmsOk = nodeOnline && st.bmsConnected;

      doc["nodeId"] = n;
      doc["nodeName"] = sanitizeJsonString(String(st.name));
      doc["nodeOnline"] = nodeOnline;
      doc["lastSeenSec"] = st.hasData ? (unsigned long)((millis() - st.lastSeenMs) / 1000UL) : 999999UL;
      doc["bmsConnected"] = bmsOk;
      doc["bmsInfo"] = bmsOk ? sanitizeJsonString(String(st.name)) : (nodeOnline ? String("Node offline BMS") : String(""));

      doc["voltage"] = bmsOk ? st.totalVoltage : 0.0f;
      doc["current"] = bmsOk ? st.current : 0.0f;
      doc["soc"] = bmsOk ? st.soc : 0;
      doc["capacity"] = bmsOk ? st.capacityRemaining : 0.0f;
      doc["totalCapacity"] = bmsOk ? st.capacityTotal : 0.0f;
      doc["cellCount"] = bmsOk ? st.cellCount : 0;
      doc["fetStatus"] = bmsOk ? st.fetStatus : 0;
      doc["cycleCount"] = bmsOk ? st.cycleCount : 0;
      doc["tempSensorCount"] = bmsOk ? st.tempSensorCount : 0;
      doc["balanceStatus"] = bmsOk ? st.balanceStatus : 0;
      doc["balanceStatusHigh"] = bmsOk ? st.balanceStatusHigh : 0;
      doc["protectionStatus"] = bmsOk ? st.protectionStatus : 0;
      doc["protectionDecoded"] = bmsOk ? sanitizeJsonString(decodeProtectionState(st.protectionStatus))
                                       : (nodeOnline ? String("BMS DISCONNECTED") : String("NODE OFFLINE"));
      doc["softwareVersion"] = String(st.softwareVersion);
      doc["productionDate"] = sanitizeJsonString(String(st.prodDate));

      if (bmsOk && st.tempSensorCount > 0) {
        JsonArray temps = doc.createNestedArray("temperatures");
        for (uint8_t i = 0; i < st.tempSensorCount && i < 6; i++) temps.add(st.temperatures[i]);
      }
      if (bmsOk && st.cellCount > 0) {
        JsonArray cells = doc.createNestedArray("cellVoltages");
        for (uint8_t i = 0; i < st.cellCount && i < 24; i++) cells.add(st.cellVoltages[i]);
      }
    }
  } else if (deviceRole == ROLE_REPEATER) {
    doc["nodeId"] = 0;
    doc["nodeName"] = "Repeater";
    doc["bmsConnected"] = false;
    doc["bmsInfo"] = "ESP-NOW Repeater";
    doc["relayedCount"] = repeaterRelayedCount;
    doc["dedupCount"] = repeaterDedupCount;
    doc["voltage"] = 0.0;
    doc["current"] = 0.0;
    doc["soc"] = 0;
    doc["capacity"] = 0.0;
    doc["totalCapacity"] = 0.0;
    doc["cellCount"] = 0;
    doc["fetStatus"] = 0;
    doc["cycleCount"] = 0;
    doc["tempSensorCount"] = 0;
    doc["protectionStatus"] = 0;
    doc["protectionDecoded"] = "REPEATER MODE";
  } else {
    // ROLE_BMS_NODE local telemetry
    doc["nodeId"] = nodeId;
    doc["nodeName"] = sanitizeJsonString(nodeName);
    doc["bmsMac"] = sanitizeJsonString(BMS_MAC);
    doc["bmsSavedName"] = sanitizeJsonString(BMS_NAME);
    doc["autoPolling"] = autoPolling;
    doc["hubOnline"] = (lastHubHeartbeat > 0) && ((millis() - lastHubHeartbeat) <= NODE_HUB_LOST_MS);

    if (bmsDataMutex != nullptr && xSemaphoreTake(bmsDataMutex, pdMS_TO_TICKS(100)) == pdTRUE) {
      doc["bmsConnected"] = bmsConnected;
      doc["bmsInfo"] = bmsConnected ? sanitizeJsonString(BMS_NAME) : "";

      if (!bmsConnected) {
        doc["voltage"] = 0.0;
        doc["current"] = 0.0;
        doc["soc"] = 0;
        doc["capacity"] = 0.0;
        doc["totalCapacity"] = 0.0;
        doc["cellCount"] = 0;
        doc["fetStatus"] = 0;
        doc["cycleCount"] = 0;
        doc["tempSensorCount"] = 0;
        doc["balanceStatus"] = 0;
        doc["balanceStatusHigh"] = 0;
        doc["protectionStatus"] = 0;
        doc["protectionDecoded"] = "BMS DISCONNECTED";
        doc["softwareVersion"] = "0";
        doc["productionDate"] = "";
      } else {
        doc["voltage"] = bmsData.totalVoltage;
        doc["current"] = bmsData.current;
        doc["soc"] = bmsData.soc;
        doc["capacity"] = bmsData.capacityRemaining;
        doc["totalCapacity"] = bmsData.capacityTotal;
        doc["cellCount"] = bmsData.cellCount;
        doc["fetStatus"] = bmsData.fetStatus;
        doc["cycleCount"] = bmsData.cycleCount;
        doc["tempSensorCount"] = bmsData.tempSensorCount;
        doc["balanceStatus"] = bmsData.balanceStatus;
        doc["balanceStatusHigh"] = bmsData.balanceStatusHigh;
        doc["protectionStatus"] = bmsData.protectionStatus;
        doc["protectionDecoded"] = sanitizeJsonString(decodeProtectionState(bmsData.protectionStatus));
        doc["softwareVersion"] = sanitizeJsonString(String(bmsData.softwareVersion));
        doc["productionDate"] = sanitizeJsonString(bmsData.productionDate);

        if (bmsData.tempSensorCount > 0) {
          JsonArray temps = doc.createNestedArray("temperatures");
          for (uint8_t i = 0; i < bmsData.tempSensorCount && i < 6; i++) temps.add(bmsData.temperatures[i]);
        }
        if (bmsData.cellCount > 0) {
          JsonArray cells = doc.createNestedArray("cellVoltages");
          for (uint8_t i = 0; i < bmsData.cellCount && i < 24; i++) cells.add(bmsData.cellVoltages[i]);
        }
      }
      xSemaphoreGive(bmsDataMutex);
    } else {
      doc["bmsConnected"] = false;
      doc["bmsInfo"] = "";
    }
  }

  // ESP32 System info
  unsigned long totalSeconds = millis() / 1000;
  char uptime_str[32];
  sprintf(uptime_str, "%lu год, %lu хв, %lu сек",
          totalSeconds / 3600, (totalSeconds % 3600) / 60, totalSeconds % 60);
  doc["espUptime"] = uptime_str;
  doc["espHeap"] = ESP.getFreeHeap();
  doc["espTotalHeap"] = ESP.getHeapSize();
  doc["espTotalPsram"] = ESP.getPsramSize() > 0 ? ESP.getPsramSize() : 0;
  doc["espFreePsram"] = ESP.getPsramSize() > 0 ? ESP.getFreePsram() : 0;
  doc["espCpuFreq"] = ESP.getCpuFreqMHz();
  doc["espTemp"] = temperatureRead();
  doc["flashSize"] = ESP.getFlashChipSize();
  if (wifiConnected) doc["wifiRssi"] = WiFi.RSSI();
  doc["apClients"] = WiFi.softAPgetStationNum();

  String response;
  serializeJson(doc, response);
  server.send(200, "application/json", response);
}

// ─── handleApiHistory — GET /api/history?node=X ───────────
inline void handleApiHistory() {
  markWebActivity();
  sendCorsHeaders();

  int n = server.hasArg("node") ? server.arg("node").toInt() : selectedHubNode;
  if (n < 1 || n > MESH_MAX_NODES) n = 1;
  int limit = server.hasArg("limit") ? server.arg("limit").toInt() : 120;
  if (limit < 10) limit = 10;
  if (limit > 360) limit = 360;

  DynamicJsonDocument doc(24576);
  doc["node"] = n;
  doc["intervalSec"] = HUB_HISTORY_INTERVAL / 1000;
  JsonArray pts = doc.createNestedArray("points");

  if (deviceRole == ROLE_WIFI_HUB && hubHistory != nullptr) {
    HubNodeHistory& h = hubHistory[n - 1];
    uint16_t available = h.count;
    uint16_t toSend = min((uint16_t)limit, available);
    uint16_t startIdx = (h.head + HUB_HISTORY_CAP - toSend) % HUB_HISTORY_CAP;

    for (uint16_t i = 0; i < toSend; i++) {
      uint16_t idx = (startIdx + i) % HUB_HISTORY_CAP;
      HistoryPoint& p = h.points[idx];
      JsonObject jo = pts.createNestedObject();
      jo["t"] = p.tsSec;
      jo["v"] = round(p.voltage * 100.0f) / 100.0f;
      jo["i"] = round(p.current * 100.0f) / 100.0f;
      jo["p"] = round(p.power * 10.0f) / 10.0f;
      jo["soc"] = p.soc;
    }
    doc["count"] = toSend;
  } else {
    doc["count"] = 0;
  }

  String response;
  serializeJson(doc, response);
  server.send(200, "application/json", response);
}

// ─── handleApiCloud — GET/POST /api/cloud ─────────────────
inline void handleApiCloud() {
  markWebActivity();
  sendCorsHeaders();
  if (server.method() == HTTP_OPTIONS) { server.send(204); return; }

  if (server.method() == HTTP_GET) {
    StaticJsonDocument<768> doc;
    doc["mqttEnabled"] = mqttEnabled;
    doc["mqttHost"] = mqttHost;
    doc["mqttPort"] = mqttPort;
    doc["mqttUser"] = mqttUser;
    doc["hasPass"] = (mqttPass.length() > 0);
    doc["mqttPrefix"] = mqttPrefix;
    doc["allowMosfet"] = mqttAllowMosfet;
    doc["allowOta"] = mqttAllowOta;
    doc["allowEeprom"] = mqttAllowEeprom;
    doc["mqttConnected"] = mqttConnected;
    doc["mqttLastError"] = mqttLastError;
    doc["fwVersion"] = FW_VERSION;
    doc["otaState"] = mqttOtaState;
    doc["otaMessage"] = mqttOtaMessage;
    doc["role"] = deviceRole;
    doc["nodeId"] = nodeId;
    doc["nodeName"] = nodeName;
    doc["channel"] = hubChannel;
#ifdef BOARD_C3
    doc["board"] = "c3";
    doc["hubAllowed"] = false;
#else
    doc["board"] = "s3";
    doc["hubAllowed"] = true;
#endif
    String res;
    serializeJson(doc, res);
    server.send(200, "application/json", res);
    return;
  }

  StaticJsonDocument<768> doc;
  if (deserializeJson(doc, server.arg("plain"))) {
    server.send(400, "application/json", "{\"error\":\"Invalid JSON\"}");
    return;
  }

  bool restartRequired = false;

  if (doc.containsKey("role") || doc.containsKey("nodeId") || doc.containsKey("nodeName") || doc.containsKey("channel")) {
    uint8_t newRole = doc.containsKey("role") ? (uint8_t)doc["role"].as<int>() : deviceRole;
    uint8_t newId   = doc.containsKey("nodeId") ? (uint8_t)doc["nodeId"].as<int>() : nodeId;
    String  newName = doc.containsKey("nodeName") ? doc["nodeName"].as<String>() : nodeName;
    uint8_t newCh   = doc.containsKey("channel") ? (uint8_t)doc["channel"].as<int>() : hubChannel;

#ifdef BOARD_C3
    if (newRole == ROLE_WIFI_HUB) {
      server.send(400, "application/json", "{\"error\":\"ROLE_WIFI_HUB не підтримується на ESP32-C3 (немає PSRAM)\"}");
      return;
    }
#endif
    if (newRole < ROLE_BMS_NODE || newRole > ROLE_WIFI_HUB) {
      server.send(400, "application/json", "{\"error\":\"Invalid role\"}");
      return;
    }

    if (newRole != deviceRole || newCh != hubChannel || newId != nodeId) {
      restartRequired = true;
    }
    if (!saveMeshConfig(newRole, newId, newName, newCh)) {
      server.send(400, "application/json", "{\"error\":\"Failed to save mesh role config\"}");
      return;
    }
  }

  if (doc.containsKey("mqttEnabled") || doc.containsKey("mqttHost") || doc.containsKey("mqttPort") ||
      doc.containsKey("mqttUser") || doc.containsKey("mqttPass") || doc.containsKey("clearPass") ||
      doc.containsKey("mqttPrefix") || doc.containsKey("allowMosfet") || doc.containsKey("allowOta") ||
      doc.containsKey("allowEeprom")) {
    bool en          = doc.containsKey("mqttEnabled") ? doc["mqttEnabled"].as<bool>() : mqttEnabled;
    String host      = doc.containsKey("mqttHost") ? doc["mqttHost"].as<String>() : mqttHost;
    uint16_t port    = doc.containsKey("mqttPort") ? (uint16_t)doc["mqttPort"].as<int>() : mqttPort;
    String user      = doc.containsKey("mqttUser") ? doc["mqttUser"].as<String>() : mqttUser;
    bool clearPass   = doc.containsKey("clearPass") && doc["clearPass"].as<bool>();
    bool hasNewPass  = doc.containsKey("mqttPass") && doc["mqttPass"].as<String>().length() > 0;
    String pass      = clearPass ? "" : (hasNewPass ? doc["mqttPass"].as<String>() : mqttPass);
    bool updatePass  = clearPass || hasNewPass;
    String prefix    = doc.containsKey("mqttPrefix") ? doc["mqttPrefix"].as<String>() : mqttPrefix;
    bool allowMos    = doc.containsKey("allowMosfet") ? doc["allowMosfet"].as<bool>() : mqttAllowMosfet;
    bool allowOta    = doc.containsKey("allowOta") ? doc["allowOta"].as<bool>() : mqttAllowOta;
    bool allowEep    = doc.containsKey("allowEeprom") ? doc["allowEeprom"].as<bool>() : mqttAllowEeprom;

    saveMqttConfig(en, host, port, user, pass, updatePass, prefix, allowMos, allowOta, allowEep);
    if (!restartRequired) {
      resetMqttConnection();
    }
  }

  if (restartRequired) shouldRestart = true;
  server.send(200, "application/json",
              String("{\"status\":\"ok\",\"restarting\":") + (restartRequired ? "true" : "false") + "}");
}

// ─── handleControl — GET /control?cmd=mos&state=0-3 ───────
inline void handleControl() {
  markWebActivity();
  sendCorsHeaders();
  String cmd = server.arg("cmd");
  if (cmd == "mos") {
    int state = server.arg("state").toInt();
    if (state >= 0 && state <= 3) {
      if (deviceRole == ROLE_WIFI_HUB) {
        int n = server.hasArg("node") ? server.arg("node").toInt() : selectedHubNode;
        uint8_t st = 0;
        if (sendMeshMosfetAndWait((uint8_t)n, (uint8_t)state, st)) {
          server.send(200, "application/json", "{\"status\":\"ok\",\"state\":" + String(state) + "}");
        } else {
          server.send(504, "application/json", "{\"status\":\"error\",\"message\":\"Node timeout\"}");
        }
      } else {
        controlMOSFET((uint8_t)state);
        server.send(200, "application/json", "{\"status\":\"ok\",\"state\":" + String(state) + "}");
      }
    } else {
      server.send(400, "application/json", "{\"status\":\"error\",\"message\":\"state must be 0-3\"}");
    }
  } else {
    server.send(400, "application/json", "{\"status\":\"error\",\"message\":\"unknown cmd\"}");
  }
}

// ─── BLE Scan / Connect / Disconnect (Node only) ──────────
inline void handleScan() {
  markWebActivity();
  sendCorsHeaders();
  if (deviceRole != ROLE_BMS_NODE && deviceRole != ROLE_WIFI_HUB) {
    server.send(200, "application/json", "{\"devices\":[]}");
    return;
  }
  startBLEScan();
  DynamicJsonDocument doc(2048);
  JsonArray devices = doc.createNestedArray("devices");
  for (int i = 0; i < bmsCount; i++) {
    int pipe1 = availableBMS[i].indexOf('|');
    if (pipe1 < 0) continue;
    int pipe2 = availableBMS[i].indexOf('|', pipe1 + 1);
    JsonObject d = devices.createNestedObject();
    d["mac"]  = availableBMS[i].substring(0, pipe1);
    if (pipe2 > pipe1) {
      d["name"] = availableBMS[i].substring(pipe1 + 1, pipe2);
      d["rssi"] = availableBMS[i].substring(pipe2 + 1).toInt();
    } else {
      d["name"] = availableBMS[i].substring(pipe1 + 1);
      d["rssi"] = -100;
    }
    yield();
  }
  String response;
  serializeJson(doc, response);
  server.send(200, "application/json", response);
}

inline void handleWiFiScan() {
  markWebActivity();
  sendCorsHeaders();
  int n = WiFi.scanNetworks();
  StaticJsonDocument<1024> doc;
  JsonArray networks = doc.createNestedArray("networks");
  for (int i = 0; i < n && i < 20; i++) {
    JsonObject net = networks.createNestedObject();
    net["ssid"] = WiFi.SSID(i);
    net["rssi"] = WiFi.RSSI(i);
    net["open"] = (WiFi.encryptionType(i) == WIFI_AUTH_OPEN);
    yield();
  }
  WiFi.scanDelete();
  String response;
  serializeJson(doc, response);
  server.send(200, "application/json", response);
}

inline void handleConnect() {
  markWebActivity();
  sendCorsHeaders();
  if (server.method() == HTTP_OPTIONS) { server.send(204); return; }
  if (deviceRole != ROLE_BMS_NODE && deviceRole != ROLE_WIFI_HUB) {
    server.send(400, "application/json", "{\"status\":\"not_a_node\"}");
    return;
  }
  StaticJsonDocument<256> doc;
  DeserializationError err = deserializeJson(doc, server.arg("plain"));
  if (err) {
    server.send(400, "application/json", "{\"status\":\"error\",\"message\":\"Invalid JSON\"}");
    return;
  }
  String mac = doc["mac"] | "";
  String name = doc["name"] | "";
  mac.trim();
  name.trim();
  if (mac.length() == 0) {
    server.send(400, "application/json", "{\"status\":\"error\",\"message\":\"MAC required\"}");
    return;
  }
  if (name.length() == 0) name = "JBD-BMS";
  if (connectToBMS(mac, name)) {
    saveBMSConfig(mac);
    StaticJsonDocument<192> resp;
    resp["status"] = "connected";
    resp["mac"] = mac;
    resp["name"] = name;
    String res;
    serializeJson(resp, res);
    server.send(200, "application/json", res);
  } else {
    server.send(400, "application/json", "{\"status\":\"failed\"}");
  }
}

inline void handleDisconnect() {
  markWebActivity();
  sendCorsHeaders();
  if (deviceRole == ROLE_BMS_NODE || deviceRole == ROLE_WIFI_HUB) disconnectBMS();
  server.send(200, "application/json", "{\"status\":\"disconnected\"}");
}

inline void handleResetBMS() {
  markWebActivity();
  sendCorsHeaders();
  resetBMSConfig();
  server.send(200, "application/json", "{\"status\":\"ok\",\"message\":\"BMS config reset\"}");
}

inline void handleDisplayWeb() {
  markWebActivity();
  sendCorsHeaders();
  String cmd = server.arg("cmd");
  if (!displayDetected) {
    server.send(200, "application/json", "{\"status\":\"ok\",\"displayActive\":false,\"displayDetected\":false}");
    return;
  }
  if (cmd == "toggle") setDisplayPower(!displayActive);
  server.send(200, "application/json",
              "{\"status\":\"ok\",\"displayActive\":" + String(displayActive ? "true" : "false") + "}");
}

inline void handleWiFiConnect() {
  markWebActivity();
  sendCorsHeaders();
  if (server.method() == HTTP_OPTIONS) { server.send(204); return; }

  StaticJsonDocument<256> doc;
  DeserializationError err = deserializeJson(doc, server.arg("plain"));
  if (err) {
    server.send(400, "application/json", "{\"status\":\"error\",\"message\":\"Invalid JSON\"}");
    return;
  }

  String ssid = doc["ssid"] | "";
  String password = doc.containsKey("password") ? (doc["password"] | "") : (doc["pass"] | "");
  ssid.trim();

  if (ssid.length() == 0) {
    server.send(400, "application/json", "{\"status\":\"error\",\"message\":\"SSID is required\"}");
    return;
  }

  if (saveWiFiConfig(ssid, password)) {
    shouldRestart = true;
    server.send(200, "application/json", "{\"status\":\"ok\",\"message\":\"WiFi saved, restarting...\",\"connected\":false}");
  } else {
    server.send(500, "application/json", "{\"status\":\"error\",\"message\":\"Failed to save WiFi config\"}");
  }
}

inline void handleSaveWiFi() {
  markWebActivity();
  sendCorsHeaders();
  if (server.method() == HTTP_OPTIONS) { server.send(204); return; }

  StaticJsonDocument<256> doc;
  DeserializationError err = deserializeJson(doc, server.arg("plain"));
  if (err) {
    server.send(400, "application/json", "{\"status\":\"error\",\"message\":\"Invalid JSON\"}");
    return;
  }

  String ssid = doc["ssid"] | "";
  String password = doc.containsKey("password") ? (doc["password"] | "") : (doc["pass"] | "");
  ssid.trim();

  if (ssid.length() == 0) {
    server.send(400, "application/json", "{\"status\":\"error\",\"message\":\"SSID is required\"}");
    return;
  }

  if (saveWiFiConfig(ssid, password)) {
    server.send(200, "application/json", "{\"status\":\"ok\",\"message\":\"WiFi saved successfully\"}");
  } else {
    server.send(500, "application/json", "{\"status\":\"error\",\"message\":\"Failed to save WiFi config\"}");
  }
}

inline void handleBalance() {
  markWebActivity();
  sendCorsHeaders();
  int state = server.arg("state").toInt();
  server.send(200, "text/plain", state ? "Балансування ввімкнено" : "Балансування вимкнено");
}

inline void handleAutoPoll() {
  markWebActivity();
  sendCorsHeaders();
  if (server.method() == HTTP_OPTIONS) { server.send(204); return; }
  if (server.method() == HTTP_POST) {
    StaticJsonDocument<64> doc;
    deserializeJson(doc, server.arg("plain"));
    autoPolling = doc["enabled"] | true;
    server.send(200, "application/json", "{\"status\":\"ok\",\"autoPolling\":" + String(autoPolling ? "true" : "false") + "}");
  } else {
    server.send(200, "application/json", "{\"status\":\"ok\",\"autoPolling\":" + String(autoPolling ? "true" : "false") + "}");
  }
}

inline void handleSystem() {
  markWebActivity();
  sendCorsHeaders();
  StaticJsonDocument<512> doc;
  esp_reset_reason_t reason = esp_reset_reason();
  const char* reasonStr = (reason == ESP_RST_POWERON) ? "Power On" :
                          (reason == ESP_RST_SW) ? "Software Reset" :
                          (reason == ESP_RST_BROWNOUT) ? "Brownout" : "Other";
  doc["reset_reason"] = reasonStr;
  doc["role"] = deviceRole;
  doc["node_id"] = nodeId;
  doc["channel"] = hubChannel;
  doc["mac_address"] = WiFi.macAddress();
  doc["flash_size_mb"] = ESP.getFlashChipSize() / 1024 / 1024;
  doc["psram_size"] = ESP.getPsramSize();
  doc["psram_free"] = ESP.getFreePsram();
  doc["heap_free"] = ESP.getFreeHeap();
  doc["heap_total"] = ESP.getHeapSize();
  doc["cpu_freq_mhz"] = ESP.getCpuFreqMHz();
  String response;
  serializeJson(doc, response);
  server.send(200, "application/json", response);
}

inline void handleSave() {
  markWebActivity();
  sendCorsHeaders();
  if (server.method() == HTTP_OPTIONS) { server.send(204); return; }
  server.send(200, "text/plain", "OK");
}

inline void handleOptions() {
  markWebActivity();
  sendCorsHeaders();
  server.send(204);
}

inline void handleNotFound() {
  markWebActivity();
  sendCorsHeaders();
  if (server.method() == HTTP_OPTIONS) {
    server.send(204);
    return;
  }
  server.send(404, "text/plain", "Not Found");
}

// ─── OTA Firmware Update ──────────────────────────────────
inline bool otaInProgress = false;
inline bool otaUploadOk = false;
inline String otaErrorMsg = "";
inline size_t otaFullSize = 0;

inline void handleUpdateUpload() {
  markWebActivity();
  HTTPUpload& upload = server.upload();

  switch (upload.status) {
    case UPLOAD_FILE_START:
      otaInProgress = false;
      otaUploadOk = false;
      otaErrorMsg = "";
      otaFullSize = server.header("Content-Length").toInt();
      Serial.printf("[OTA] Start: %s (Content-Length=%u)\n",
                    safeCStr(upload.filename.c_str(), "firmware.bin"), (unsigned)otaFullSize);
      if (otaFullSize > 2000000UL) {
        otaErrorMsg = "Файл завеликий для OTA (оберіть *.app.bin, а не *.merged.bin)";
        Serial.printf("[OTA] Rejected oversized image: %u bytes\n", (unsigned)otaFullSize);
        break;
      }
      otaUpdateStart();
      if (!Update.begin(UPDATE_SIZE_UNKNOWN)) {
        otaErrorMsg = Update.errorString();
        Update.abort();
        Serial.printf("[OTA] Begin failed: %s\n", safeCStr(otaErrorMsg.c_str(), "unknown"));
      } else {
        otaInProgress = true;
      }
      break;

    case UPLOAD_FILE_WRITE:
      if (!otaInProgress) break;
      if (Update.write(upload.buf, upload.currentSize) != upload.currentSize) {
        otaErrorMsg = Update.errorString();
        Update.abort();
        otaInProgress = false;
        Serial.printf("[OTA] Write failed: %s\n", safeCStr(otaErrorMsg.c_str(), "unknown"));
        break;
      }
      if (otaFullSize > 0) {
        size_t pctVal = (upload.totalSize * 100) / otaFullSize;
        if (pctVal > 100) pctVal = 100;
        otaUpdateProgress((int)pctVal);
      }
      break;

    case UPLOAD_FILE_END:
      if (!otaInProgress) break;
      if (Update.end(true)) {
        otaUploadOk = true;
        otaUpdateProgress(100);
        otaUpdateComplete();
        Serial.printf("[OTA] End OK (%u bytes)\n", (unsigned)upload.totalSize);
      } else {
        otaErrorMsg = Update.errorString();
        Update.abort();
        Serial.printf("[OTA] End failed: %s\n", safeCStr(otaErrorMsg.c_str(), "unknown"));
      }
      otaInProgress = false;
      break;

    case UPLOAD_FILE_ABORTED:
      if (otaInProgress) {
        Update.abort();
        otaInProgress = false;
      }
      otaUploadOk = false;
      if (otaErrorMsg.length() == 0) otaErrorMsg = "Upload aborted";
      Serial.println("[OTA] Upload aborted");
      break;
  }
}

inline void handleUpdateResponse() {
  markWebActivity();
  sendCorsHeaders();

  if (otaUploadOk && !Update.hasError()) {
    otaUploadOk = false;
    otaErrorMsg = "";
    server.send(200, "application/json", "{\"status\":\"ok\",\"message\":\"Updated. Rebooting...\"}");
    delay(500);
    ESP.restart();
    return;
  }

  String rawErr = otaErrorMsg.length() > 0 ? otaErrorMsg : (Update.hasError() ? String(Update.errorString()) : String("Update failed"));
  String msg = sanitizeJsonString(rawErr);
  msg.replace("\"", "'");
  otaUploadOk = false;
  otaInProgress = false;
  otaErrorMsg = "";
  server.send(500, "application/json", "{\"status\":\"error\",\"message\":\"" + msg + "\"}");
}

// ─── EEPROM JSON <-> 54-Register Array Helpers ────────────
inline void eepromRegsToJson(const uint16_t regs[MESH_EEPROM_REGS], const uint16_t errs[MESH_ERROR_CNTS], JsonDocument& doc) {
  auto tempC = [](uint16_t raw) -> float {
    return round(((raw - 2731) / 10.0f) * 10.0f) / 10.0f;
  };
  doc["design_cap"]    = regs[0];
  doc["cycle_cap"]     = regs[1];
  doc["full_voltage"]  = regs[2];
  doc["end_of_voltage"]= regs[3];
  doc["dsg_rate"]      = regs[4];
  doc["mfg_date"]      = regs[5];
  doc["serial_num"]    = regs[6];
  doc["cycle_cnt"]     = regs[7];

  doc["chgot"]         = tempC(regs[8]);
  doc["chgot_rel"]     = tempC(regs[9]);
  doc["chgut"]         = tempC(regs[10]);
  doc["chgut_rel"]     = tempC(regs[11]);
  doc["dsgot"]         = tempC(regs[12]);
  doc["dsgot_rel"]     = tempC(regs[13]);
  doc["dsgut"]         = tempC(regs[14]);
  doc["dsgut_rel"]     = tempC(regs[15]);

  doc["povp"]          = regs[16];
  doc["povp_rel"]      = regs[17];
  doc["puvp"]          = regs[18];
  doc["puvp_rel"]      = regs[19];
  doc["covp"]          = regs[20];
  doc["covp_rel"]      = regs[21];
  doc["cuvp"]          = regs[22];
  doc["cuvp_rel"]      = regs[23];

  doc["chgoc"]         = regs[24];
  doc["dsgoc"]         = regs[25];
  doc["bal_start"]     = regs[26];
  doc["bal_window"]    = regs[27];
  doc["shunt_res"]     = regs[28];

  doc["func_config"]   = regs[29];
  doc["ntc_config"]    = regs[30];
  doc["cell_cnt"]      = regs[31];
  doc["fet_ctrl"]      = regs[32];
  doc["led_timer"]     = regs[33];

  doc["cap_80"]        = regs[34];
  doc["cap_60"]        = regs[35];
  doc["cap_40"]        = regs[36];
  doc["cap_20"]        = regs[37];
  doc["covp_high"]     = regs[38];
  doc["cuvp_high"]     = regs[39];
  doc["sc_dsgoc2"]     = regs[40];
  doc["cxvp_high_delay_sc_rel"] = regs[41];

  doc["chgot_delay"]   = (regs[42] >> 8) & 0xFF;
  doc["chgut_delay"]   = regs[42] & 0xFF;
  doc["dsgot_delay"]   = (regs[43] >> 8) & 0xFF;
  doc["dsgut_delay"]   = regs[43] & 0xFF;
  doc["povp_delay"]    = (regs[44] >> 8) & 0xFF;
  doc["puvp_delay"]    = regs[44] & 0xFF;
  doc["covp_delay"]    = (regs[45] >> 8) & 0xFF;
  doc["cuvp_delay"]    = regs[45] & 0xFF;
  doc["chgoc_delay"]   = (regs[46] >> 8) & 0xFF;
  doc["chgoc_rel"]     = regs[46] & 0xFF;
  doc["dsgoc_delay"]   = (regs[47] >> 8) & 0xFF;
  doc["dsgoc_rel"]     = regs[47] & 0xFF;

  doc["cap_90"]        = regs[48];
  doc["cap_70"]        = regs[49];
  doc["cap_50"]        = regs[50];
  doc["cap_30"]        = regs[51];
  doc["cap_10"]        = regs[52];
  doc["cap_100"]       = regs[53];

  const char* errKeys[MESH_ERROR_CNTS] = {
    "sc_err_cnt", "chgoc_err_cnt", "dsgoc_err_cnt", "covp_err_cnt", "cuvp_err_cnt",
    "chgot_err_cnt", "chgut_err_cnt", "dsgot_err_cnt", "dsgut_err_cnt", "povp_err_cnt", "puvp_err_cnt"
  };
  JsonObject errObj = doc.createNestedObject("error_counts_obj");
  for (int i = 0; i < MESH_ERROR_CNTS; i++) {
    errObj[errKeys[i]] = errs[i];
  }
}

inline void jsonToEepromRegs(const JsonDocument& doc, uint16_t regs[MESH_EEPROM_REGS], uint64_t& writeMask) {
  writeMask = 0;
  auto setU16 = [&](int idx, const char* key) {
    if (doc.containsKey(key)) {
      regs[idx] = doc[key].as<uint16_t>();
      writeMask |= (1ULL << idx);
    }
  };
  auto setTemp = [&](int idx, const char* key) {
    if (doc.containsKey(key)) {
      float c = doc[key].as<float>();
      regs[idx] = (uint16_t)round(c * 10.0f + 2731.0f);
      writeMask |= (1ULL << idx);
    }
  };
  auto setPacked = [&](int idx, const char* kHi, const char* kLo) {
    if (doc.containsKey(kHi) || doc.containsKey(kLo)) {
      uint8_t hi = doc.containsKey(kHi) ? (uint8_t)doc[kHi].as<int>() : (uint8_t)((regs[idx] >> 8) & 0xFF);
      uint8_t lo = doc.containsKey(kLo) ? (uint8_t)doc[kLo].as<int>() : (uint8_t)(regs[idx] & 0xFF);
      regs[idx] = ((uint16_t)hi << 8) | lo;
      writeMask |= (1ULL << idx);
    }
  };

  setU16(0, "design_cap");
  setU16(1, "cycle_cap");
  setU16(2, "full_voltage");
  setU16(3, "end_of_voltage");
  setU16(4, "dsg_rate");
  setU16(7, "cycle_cnt");

  setTemp(8,  "chgot");
  setTemp(9,  "chgot_rel");
  setTemp(10, "chgut");
  setTemp(11, "chgut_rel");
  setTemp(12, "dsgot");
  setTemp(13, "dsgot_rel");
  setTemp(14, "dsgut");
  setTemp(15, "dsgut_rel");

  setU16(16, "povp");
  setU16(17, "povp_rel");
  setU16(18, "puvp");
  setU16(19, "puvp_rel");
  setU16(20, "covp");
  setU16(21, "covp_rel");
  setU16(22, "cuvp");
  setU16(23, "cuvp_rel");

  setU16(24, "chgoc");
  setU16(25, "dsgoc");
  setU16(26, "bal_start");
  setU16(27, "bal_window");
  setU16(28, "shunt_res");
  setU16(29, "func_config");
  setU16(30, "ntc_config");
  setU16(31, "cell_cnt");
  setU16(32, "fet_ctrl");
  setU16(33, "led_timer");

  setU16(34, "cap_80");
  setU16(35, "cap_60");
  setU16(36, "cap_40");
  setU16(37, "cap_20");
  setU16(38, "covp_high");
  setU16(39, "cuvp_high");
  setU16(40, "sc_dsgoc2");
  setU16(41, "cxvp_high_delay_sc_rel");

  setPacked(42, "chgot_delay", "chgut_delay");
  setPacked(43, "dsgot_delay", "dsgut_delay");
  setPacked(44, "povp_delay",  "puvp_delay");
  setPacked(45, "covp_delay",  "cuvp_delay");
  setPacked(46, "chgoc_delay", "chgoc_rel");
  setPacked(47, "dsgoc_delay", "dsgoc_rel");

  setU16(48, "cap_90");
  setU16(49, "cap_70");
  setU16(50, "cap_50");
  setU16(51, "cap_30");
  setU16(52, "cap_10");
  setU16(53, "cap_100");
}

// ─── Shared EEPROM Validation (used by HTTP POST and MQTT /cmd) ──
inline bool validateEepromJson(const JsonDocument& doc, String& outError) {
  if (doc.containsKey("covp")) {
    uint16_t covp = doc["covp"];
    if (covp < 2500 || covp > 4500) {
      outError = "COVP must be between 2500 and 4500 mV";
      return false;
    }
  }
  if (doc.containsKey("cuvp")) {
    uint16_t cuvp = doc["cuvp"];
    if (cuvp < 2000 || cuvp > 3500) {
      outError = "CUVP must be between 2000 and 3500 mV";
      return false;
    }
  }
  if (doc.containsKey("covp") && doc.containsKey("cuvp")) {
    uint16_t covp = doc["covp"];
    uint16_t cuvp = doc["cuvp"];
    if (covp <= cuvp) {
      outError = "COVP must be greater than CUVP";
      return false;
    }
  }
  if (doc.containsKey("cell_cnt")) {
    uint8_t cell_cnt = doc["cell_cnt"];
    if (cell_cnt < 3 || cell_cnt > 32) {
      outError = "Cell count must be between 3 and 32";
      return false;
    }
  }
  return true;
}

// ─── RAII Guard for Local EEPROM Operations ───────────────
class EEPROMAutoExit {
  bool saveOnExit;
  bool active;
public:
  EEPROMAutoExit(bool save = false) : saveOnExit(save), active(true) {
    isEEPROMBusy = true;
    if (bmsDataMutex != nullptr) xSemaphoreTake(bmsDataMutex, pdMS_TO_TICKS(500));
  }
  void commitAndExit(bool save = true) {
    saveOnExit = save;
    finish();
  }
  void finish() {
    if (!active) return;
    active = false;
    if (bmsConnected) {
      if (saveOnExit) exitFactoryModeSave();
      else exitFactoryModeWithoutSave();
    }
    if (bmsDataMutex != nullptr) xSemaphoreGive(bmsDataMutex);
    isEEPROMBusy = false;
  }
  ~EEPROMAutoExit() { finish(); }
};

// ─── handleBMSGetEEPROM — GET /api/bms/eeprom?node=X ──────
inline void handleBMSGetEEPROM() {
  markWebActivity();
  sendCorsHeaders();

  if (deviceRole == ROLE_WIFI_HUB) {
    int n = server.hasArg("node") ? server.arg("node").toInt() : selectedHubNode;
    if (n < 1 || n > MESH_MAX_NODES) n = 1;
    uint16_t regs[MESH_EEPROM_REGS] = {0};
    uint16_t errs[MESH_ERROR_CNTS] = {0};
    uint8_t status = 0;

    if (!sendMeshEepromReadAndWait((uint8_t)n, regs, errs, status)) {
      String msg = (status == 1) ? "BMS not connected on Node" :
                   (status == 2) ? "Node failed to enter factory mode" : "ESP-NOW timeout from Node";
      server.send(status == 255 ? 504 : 500, "application/json", "{\"error\":\"" + msg + "\"}");
      return;
    }

    StaticJsonDocument<3072> doc;
    doc["node"] = n;
    eepromRegsToJson(regs, errs, doc);
    String response;
    serializeJson(doc, response);
    server.send(200, "application/json", response);
    return;
  }

  if (deviceRole == ROLE_REPEATER) {
    server.send(400, "application/json", "{\"error\":\"Repeater has no BMS\"}");
    return;
  }

  // ROLE_BMS_NODE local BLE EEPROM read
  if (!bmsConnected) {
    server.send(400, "application/json", "{\"error\":\"BMS not connected\"}");
    return;
  }

  EEPROMAutoExit eepromGuard(false);
  if (!enterFactoryMode()) {
    server.send(500, "application/json", "{\"error\":\"Failed to enter factory mode\"}");
    return;
  }

  uint16_t regs[MESH_EEPROM_REGS] = {0};
  uint16_t errs[MESH_ERROR_CNTS] = {0};
  uint16_t val = 0;
  for (int i = 0; i < MESH_EEPROM_REGS; i++) {
    delay(35);
    regs[i] = readEEPROMReg(MESH_REG_ADDRS[i], val) ? val : 0;
  }

  uint8_t cmd[7] = {0xDD, 0xA5, REG_ERROR_CNTS, 0x00, 0x00, 0x00, 0x77};
  uint16_t cs = jbdChecksum(&cmd[2], 2);
  cmd[4] = (cs >> 8) & 0xFF;
  cmd[5] = cs & 0xFF;
  delay(40);
  if (sendBMSCommand(cmd, sizeof(cmd), 550) && bmsResponseLength >= 27 && bmsResponse[1] == REG_ERROR_CNTS && bmsResponse[2] == 0x00) {
    for (int i = 0; i < MESH_ERROR_CNTS; i++) {
      errs[i] = (bmsResponse[4 + i * 2] << 8) | bmsResponse[4 + i * 2 + 1];
    }
  }

  eepromGuard.commitAndExit(false);

  StaticJsonDocument<3072> doc;
  doc["node"] = nodeId;
  eepromRegsToJson(regs, errs, doc);
  String response;
  serializeJson(doc, response);
  server.send(200, "application/json", response);
}

// ─── handleBMSPostEEPROM — POST /api/bms/eeprom?node=X ────
inline void handleBMSPostEEPROM() {
  markWebActivity();
  sendCorsHeaders();
  if (server.method() == HTTP_OPTIONS) { server.send(204); return; }

  if (!server.hasArg("plain")) {
    server.send(400, "application/json", "{\"error\":\"Missing body\"}");
    return;
  }

  StaticJsonDocument<3072> doc;
  if (deserializeJson(doc, server.arg("plain"))) {
    server.send(400, "application/json", "{\"error\":\"Invalid JSON\"}");
    return;
  }

  String validationErr;
  if (!validateEepromJson(doc, validationErr)) {
    server.send(400, "application/json", "{\"error\":\"" + validationErr + "\"}");
    return;
  }

  if (deviceRole == ROLE_WIFI_HUB) {
    int n = server.hasArg("node") ? server.arg("node").toInt() : selectedHubNode;
    if (n < 1 || n > MESH_MAX_NODES) n = 1;

    uint16_t regs[MESH_EEPROM_REGS] = {0};
    uint16_t errs[MESH_ERROR_CNTS] = {0};
    uint64_t writeMask = 0;

    // If partial packed delay keys are sent without their pair, pre-read existing registers
    bool partialDelay =
      (doc.containsKey("chgot_delay") != doc.containsKey("chgut_delay")) ||
      (doc.containsKey("dsgot_delay") != doc.containsKey("dsgut_delay")) ||
      (doc.containsKey("povp_delay")  != doc.containsKey("puvp_delay"))  ||
      (doc.containsKey("covp_delay")  != doc.containsKey("cuvp_delay"))  ||
      (doc.containsKey("chgoc_delay") != doc.containsKey("chgoc_rel"))   ||
      (doc.containsKey("dsgoc_delay") != doc.containsKey("dsgoc_rel"));
    if (partialDelay) {
      uint8_t rSt = 0;
      sendMeshEepromReadAndWait((uint8_t)n, regs, errs, rSt);
    }

    jsonToEepromRegs(doc, regs, writeMask);
    uint8_t status = 0;
    if (!sendMeshEepromWriteAndWait((uint8_t)n, regs, writeMask, status)) {
      String msg = (status == 1) ? "BMS not connected on Node" :
                   (status == 3) ? "Write failed (BMS may be password-locked)" : "ESP-NOW timeout from Node";
      server.send(status == 255 ? 504 : 500, "application/json", "{\"error\":\"" + msg + "\"}");
      return;
    }
    server.send(200, "application/json", "{\"status\":\"ok\",\"node\":" + String(n) + "}");
    return;
  }

  if (deviceRole == ROLE_REPEATER) {
    server.send(400, "application/json", "{\"error\":\"Repeater has no BMS\"}");
    return;
  }

  // ROLE_BMS_NODE local BLE write
  if (!bmsConnected) {
    server.send(400, "application/json", "{\"error\":\"BMS not connected\"}");
    return;
  }

  EEPROMAutoExit eepromGuard(false);
  if (!enterFactoryMode()) {
    server.send(500, "application/json", "{\"error\":\"Failed to enter factory mode\"}");
    return;
  }

  uint16_t regs[MESH_EEPROM_REGS] = {0};
  uint64_t writeMask = 0;
  for (int i = 42; i <= 47; i++) {
    uint16_t tmp = 0;
    delay(30);
    if (readEEPROMReg(MESH_REG_ADDRS[i], tmp)) regs[i] = tmp;
  }
  jsonToEepromRegs(doc, regs, writeMask);

  bool writeSuccess = true;
  for (int i = 0; i < MESH_EEPROM_REGS; i++) {
    if ((writeMask >> i) & 1ULL) {
      if (MESH_REG_ADDRS[i] == REG_MFG_DATE || MESH_REG_ADDRS[i] == REG_SERIAL_NUM) continue;
      delay(40);
      if (!writeEEPROMReg(MESH_REG_ADDRS[i], regs[i])) writeSuccess = false;
    }
  }

  delay(50);
  if (!writeSuccess) {
    eepromGuard.commitAndExit(false);
    server.send(500, "application/json", "{\"error\":\"Failed to write EEPROM (password locked?)\"}");
    return;
  }
  eepromGuard.commitAndExit(true);
  server.send(200, "application/json", "{\"status\":\"ok\"}");
}

// ─── handleMOSFETPost — POST /api/bms/mosfet?node=X ────────
inline void handleMOSFETPost() {
  markWebActivity();
  sendCorsHeaders();
  if (server.method() == HTTP_OPTIONS) { server.send(204); return; }
  if (server.method() != HTTP_POST) {
    server.send(405, "application/json", "{\"error\":\"Method Not Allowed, use POST\"}");
    return;
  }

  bool hasMask = false;
  int parsedMask = -1;

  if (server.hasArg("mask")) {
    String maskStr = server.arg("mask");
    maskStr.trim();
    bool allDigits = maskStr.length() > 0;
    for (size_t i = 0; i < maskStr.length(); i++) {
      char c = maskStr.charAt(i);
      if (c < '0' || c > '9') {
        allDigits = false;
        break;
      }
    }
    if (allDigits) {
      parsedMask = maskStr.toInt();
      hasMask = true;
    }
  } else if (server.hasArg("plain")) {
    StaticJsonDocument<256> doc;
    DeserializationError err = deserializeJson(doc, server.arg("plain"));
    if (err) {
      server.send(400, "application/json", "{\"error\":\"Invalid JSON\"}");
      return;
    }
    if (doc.containsKey("mask") && doc["mask"].is<int>()) {
      parsedMask = doc["mask"].as<int>();
      hasMask = true;
    }
  }

  if (!hasMask || parsedMask < 0 || parsedMask > 3) {
    server.send(400, "application/json", "{\"error\":\"Missing or invalid mask (must be 0-3)\"}");
    return;
  }

  uint8_t mask = (uint8_t)parsedMask;

  if (deviceRole == ROLE_WIFI_HUB) {
    int n = server.hasArg("node") ? server.arg("node").toInt() : selectedHubNode;
    if (n < 1 || n > MESH_MAX_NODES) n = 1;
    uint8_t st = 0;
    if (!sendMeshMosfetAndWait((uint8_t)n, mask, st)) {
      server.send(st == 255 ? 504 : 500, "application/json", "{\"error\":\"Failed to control MOSFET on Node\"}");
      return;
    }
    server.send(200, "application/json", "{\"status\":\"ok\",\"node\":" + String(n) + ",\"mask\":" + String(mask) + "}");
    return;
  }

  if (deviceRole == ROLE_REPEATER || !bmsConnected) {
    server.send(400, "application/json", "{\"error\":\"BMS not connected\"}");
    return;
  }

  isEEPROMBusy = true;
  if (bmsDataMutex != nullptr) xSemaphoreTake(bmsDataMutex, pdMS_TO_TICKS(500));
  controlMOSFET(mask);
  if (bmsDataMutex != nullptr) xSemaphoreGive(bmsDataMutex);
  isEEPROMBusy = false;

  server.send(200, "application/json", "{\"status\":\"ok\",\"mask\":" + String(mask) + "}");
}

// ─── initWebServer ────────────────────────────────────────
inline void initWebServer() {
  server.on("/",                HTTP_GET,     handleRoot);
  server.on("/",                HTTP_OPTIONS, handleOptions);
  server.on("/data",            HTTP_GET,     handleData);
  server.on("/data",            HTTP_OPTIONS, handleOptions);
  server.on("/api/nodes",       HTTP_GET,     handleApiNodes);
  server.on("/api/nodes",       HTTP_OPTIONS, handleOptions);
  server.on("/api/history",     HTTP_GET,     handleApiHistory);
  server.on("/api/history",     HTTP_OPTIONS, handleOptions);
  server.on("/api/cloud",       HTTP_GET,     handleApiCloud);
  server.on("/api/cloud",       HTTP_POST,    handleApiCloud);
  server.on("/api/cloud",       HTTP_OPTIONS, handleOptions);
  server.on("/control",         HTTP_GET,     handleControl);
  server.on("/control",         HTTP_OPTIONS, handleOptions);
  server.on("/api/bms/eeprom",  HTTP_GET,     handleBMSGetEEPROM);
  server.on("/api/bms/eeprom",  HTTP_POST,    handleBMSPostEEPROM);
  server.on("/api/bms/eeprom",  HTTP_OPTIONS, handleOptions);
  server.on("/api/bms/mosfet",  HTTP_POST,    handleMOSFETPost);
  server.on("/api/bms/mosfet",  HTTP_OPTIONS, handleOptions);
  server.on("/scan",            HTTP_GET,     handleScan);
  server.on("/scan",            HTTP_OPTIONS, handleOptions);
  server.on("/wifiscan",        HTTP_GET,     handleWiFiScan);
  server.on("/wifiscan",        HTTP_OPTIONS, handleOptions);
  server.on("/wificonnect",     HTTP_POST,    handleWiFiConnect);
  server.on("/wificonnect",     HTTP_OPTIONS, handleOptions);
  server.on("/save_wifi",       HTTP_POST,    handleSaveWiFi);
  server.on("/save_wifi",       HTTP_OPTIONS, handleOptions);
  server.on("/connect",         HTTP_POST,    handleConnect);
  server.on("/connect",         HTTP_OPTIONS, handleOptions);
  server.on("/disconnect",      HTTP_GET,     handleDisconnect);
  server.on("/disconnect",      HTTP_OPTIONS, handleOptions);
  server.on("/reset-bms",       HTTP_GET,     handleResetBMS);
  server.on("/reset-bms",       HTTP_OPTIONS, handleOptions);
  server.on("/display",         HTTP_GET,     handleDisplayWeb);
  server.on("/display",         HTTP_OPTIONS, handleOptions);
  server.on("/balance",         HTTP_GET,     handleBalance);
  server.on("/balance",         HTTP_OPTIONS, handleOptions);
  server.on("/autopoll",        HTTP_GET,     handleAutoPoll);
  server.on("/autopoll",        HTTP_POST,    handleAutoPoll);
  server.on("/autopoll",        HTTP_OPTIONS, handleOptions);
  server.on("/system",          HTTP_GET,     handleSystem);
  server.on("/system",          HTTP_OPTIONS, handleOptions);
  server.on("/save",            HTTP_ANY,     handleSave);
  server.on("/update",          HTTP_POST,    handleUpdateResponse, handleUpdateUpload);
  server.on("/update",          HTTP_OPTIONS, handleOptions);
  server.onNotFound(handleNotFound);

  const char* headerkeys[] = {"Content-Length"};
  server.collectHeaders(headerkeys, 1);

  server.begin();
  webServerActive = true;
  lastWebActivity = millis();
  repeaterWakeTime = millis();
  Serial.printf("[Web] Server started (Role=%d, Ch=%d)\n", deviceRole, hubChannel);
}
