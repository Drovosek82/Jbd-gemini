// web_server.h — Web Server Module (Header-only, 3-Role ESP-NOW Mesh + Hub)
// ESP32-S3 Super Mini + JBD BMS
// ─────────────────────────────────────────────────────────────
#pragma once

#pragma push_macro("Serial")
#undef Serial
#include <WebServer.h>
#include <Update.h>
#pragma pop_macro("Serial")
#include "soc/rtc_cntl_reg.h"
#include "GLOBAL_STATE.h"
#include "display.h"
#include "espnow_mesh.h"
#include "html_page.h"

// ─── Forward declaration for auth checks ──────────────────
inline bool isLocalHttpClient();

// ─── CORS helper (allow configured appUrl & local LAN origins only) ─
inline bool isLocalCorsOrigin(const String& origin) {
  String lower = origin;
  lower.toLowerCase();
  if (lower.startsWith("http://localhost") || lower.startsWith("https://localhost")) return true;
  if (lower.startsWith("http://127.") || lower.startsWith("https://127.")) return true;
  if (lower.startsWith("http://10.") || lower.startsWith("https://10.")) return true;
  if (lower.startsWith("http://192.168.") || lower.startsWith("https://192.168.")) return true;
  if (lower.startsWith("http://169.254.") || lower.startsWith("https://169.254.")) return true;
  if (lower.startsWith("http://172.") || lower.startsWith("https://172.")) {
    int dot1 = lower.indexOf('.');
    int dot2 = lower.indexOf('.', dot1 + 1);
    if (dot1 > 0 && dot2 > dot1) {
      int second = lower.substring(dot1 + 1, dot2).toInt();
      if (second >= 16 && second <= 31) return true;
    }
  }
  int hostStart = lower.indexOf("://");
  if (hostStart > 0) {
    String rest = lower.substring(hostStart + 3);
    int slashIdx = rest.indexOf('/');
    if (slashIdx >= 0) rest = rest.substring(0, slashIdx);
    int colonIdx = rest.indexOf(':');
    if (colonIdx >= 0) rest = rest.substring(0, colonIdx);
    if (rest.endsWith(".local")) return true;
  }
  return false;
}

inline bool isAllowedCorsOrigin(const String& origin) {
  if (origin.length() == 0) return false;
  if (isLocalCorsOrigin(origin)) return true;
  if (mqttAppUrl.length() > 0) {
    String normCfg = mqttAppUrl;
    normCfg.trim();
    while (normCfg.endsWith("/")) normCfg.remove(normCfg.length() - 1);
    String normOri = origin;
    normOri.trim();
    while (normOri.endsWith("/")) normOri.remove(normOri.length() - 1);
    if (normCfg.length() > 0 && normOri.equalsIgnoreCase(normCfg)) return true;
  }
  return false;
}

inline void sendCorsHeaders() {
  String origin = server.header("Origin");
  if (origin.length() > 0 && isAllowedCorsOrigin(origin)) {
    server.sendHeader("Access-Control-Allow-Origin", origin);
    server.sendHeader("Vary", "Origin");
  }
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

inline String jsonErr(const char* msg) {
  StaticJsonDocument<256> doc;
  doc["error"] = msg ? msg : "";
  String out;
  serializeJson(doc, out);
  return out;
}

inline String jsonErr(const String& msg) {
  return jsonErr(msg.c_str());
}

// ─── handleApiInfo — GET /api/info ────────────────────────
inline void handleApiInfo() {
  markWebActivity();
  sendCorsHeaders();

  StaticJsonDocument<512> doc;
  doc["role"] = deviceRole;
  doc["roleCode"] = FW_ROLE_CODE;
#if defined(FW_ROLE_HUB)
  doc["roleName"] = STR_ROLE_NAME_HUB;
#elif defined(FW_ROLE_REPEATER)
  doc["roleName"] = STR_ROLE_NAME_REPEATER;
#else
  doc["roleName"] = STR_ROLE_NAME_NODE;
#endif
  doc["lang"] = STR_LANG_CODE;
  doc["board"] = FW_BOARD_CODE;
  doc["version"] = FW_VERSION;
  doc["imageKey"] = FW_IMAGE_KEY;
  doc["channel"] = hubChannel;
  doc["nodeId"] = nodeId;
  doc["nodeName"] = sanitizeJsonString(nodeName);
#if defined(FW_ROLE_NODE)
  doc["idReservedWarning"] = (nodeId == 1);
  if (nodeId == 1) {
    doc["idWarningText"] = STR_NODE_ID1_RESERVED_WARN;
  }
#endif
#if defined(FW_ROLE_HUB) && !defined(BOARD_C3)
  doc["hubAllowed"] = true;
#else
  doc["hubAllowed"] = false;
#endif
  doc["hwDisplaySupported"] = hwDisplaySupported();
  doc["displayEnabled"] = displayConfig.enabled;
  doc["displayActive"] = displayActive;
  doc["displayDetected"] = displayDetected;
  doc["displaySafeDisabled"] = displaySafeDisabled;
  if (displaySafeDisabled) {
    doc["displaySafeWarning"] = STR_DISPLAY_SAFE_WARN;
  }
  doc["wifiConnected"] = wifiConnected;
  doc["wifiIp"] = wifiConnected ? localIP.toString() : "";
  doc["wifiSsid"] = sanitizeJsonString(wifiSSID);
  doc["wifiConfigured"] = wifiConfigured;
  doc["wifiHasPass"] = (wifiPassword.length() > 0);
  doc["wifiTxPower"] = wifiTxPowerMode;
  doc["apSsid"] = getRoleAPName();
  uint16_t boHour = diagGetBrownoutsLastHour();
  doc["brownoutLastHour"] = boHour;
  doc["brownoutAlert"] = (boHour >= 2);

  String res;
  serializeJson(doc, res);
  server.send(200, "application/json", res);
}

// ─── handleApiDisplay — GET/POST /api/display ─────────────
inline void handleApiDisplay() {
  markWebActivity();
  sendCorsHeaders();
  if (server.method() == HTTP_OPTIONS) { server.send(204); return; }

  if (server.method() == HTTP_GET) {
    StaticJsonDocument<512> doc;
    doc["hwSupported"] = hwDisplaySupported();
    doc["board"] = FW_BOARD_CODE;
    doc["enabled"] = displayConfig.enabled;
    doc["active"] = displayActive;
    doc["detected"] = displayDetected;
    doc["safeDisabled"] = displaySafeDisabled;
    doc["safeWarn"] = displayConfig.safeWarn;
    if (displaySafeDisabled) {
      doc["safeWarningText"] = STR_DISPLAY_SAFE_WARN;
    }
    doc["sclk"] = displayConfig.sclk;
    doc["mosi"] = displayConfig.mosi;
    doc["miso"] = displayConfig.miso;
    doc["dc"]   = displayConfig.dc;
    doc["cs"]   = displayConfig.cs;
    doc["rst"]  = displayConfig.rst;
    doc["bl"]   = displayConfig.bl;
    doc["rot"]  = displayConfig.rot;
    doc["inv"]  = displayConfig.invert;
    String res;
    serializeJson(doc, res);
    server.send(200, "application/json", res);
    return;
  }

  if (!hwDisplaySupported()) {
    server.send(400, "application/json", jsonErr(STR_ERR_DISPLAY_NOT_SUPP));
    return;
  }

  if (!server.hasArg("plain")) {
    server.send(400, "application/json", jsonErr(STR_ERR_MISSING_BODY));
    return;
  }

  StaticJsonDocument<512> doc;
  if (deserializeJson(doc, server.arg("plain"))) {
    server.send(400, "application/json", jsonErr(STR_ERR_INVALID_JSON));
    return;
  }

  DisplayConfig newCfg = displayConfig;
  if (doc.containsKey("enabled")) newCfg.enabled = doc["enabled"].as<bool>();
  if (doc.containsKey("sclk"))    newCfg.sclk    = (int8_t)doc["sclk"].as<int>();
  if (doc.containsKey("mosi"))    newCfg.mosi    = (int8_t)doc["mosi"].as<int>();
  if (doc.containsKey("miso"))    newCfg.miso    = (int8_t)doc["miso"].as<int>();
  if (doc.containsKey("dc"))      newCfg.dc      = (int8_t)doc["dc"].as<int>();
  if (doc.containsKey("cs"))      newCfg.cs      = (int8_t)doc["cs"].as<int>();
  if (doc.containsKey("rst"))     newCfg.rst     = (int8_t)doc["rst"].as<int>();
  if (doc.containsKey("bl"))      newCfg.bl      = (int8_t)doc["bl"].as<int>();
  if (doc.containsKey("rot"))     newCfg.rot     = (uint8_t)(doc["rot"].as<int>() & 0x03);
  if (doc.containsKey("inv"))     newCfg.invert  = doc["inv"].as<bool>();

  String valErr;
  if (!validateDisplayPins(newCfg, valErr)) {
    server.send(400, "application/json", jsonErr(valErr));
    return;
  }

  if (!saveDisplayConfig(newCfg)) {
    server.send(500, "application/json", "{\"error\":\"Failed to save display config\"}");
    return;
  }

  shouldRestart = true;
  server.send(200, "application/json", "{\"status\":\"ok\",\"restarting\":true}");
}

// ─── handleApiEspnow — GET /api/espnow ────────────────────
inline void handleApiEspnow() {
  markWebActivity();
  sendCorsHeaders();

  PSRAM_JSON_DOC(doc, 4096);
  doc["channel"] = hubChannel;
  doc["active"] = meshInitialized;
  doc["scanning"] = espnowScanActive;
  doc["scanMode"] = espnowScanActive ? (espnowScanChannelsMode ? "channels" : "listen") : "idle";
  doc["scanChannel"] = espnowScanActive ? espnowScanCurrentCh : hubChannel;

  int pct = 0;
  unsigned long now = millis();
  if (espnowScanActive) {
    if (espnowScanChannelsMode) {
      pct = (int)((espnowScanCurrentCh * 100) / 13);
    } else {
      pct = (int)min(100UL, ((now - espnowScanStartMs) * 100UL) / ESPNOW_LISTEN_MS);
    }
  }
  doc["scanProgressPct"] = pct;

  int onlineCnt = 0;
#if defined(FW_ROLE_HUB)
  if (hubNodes != nullptr) {
    for (int i = 0; i < MESH_MAX_NODES; i++) {
      if (isHubNodeOnline(i)) onlineCnt++;
    }
  }
#elif defined(FW_ROLE_NODE) || defined(FW_ROLE_REPEATER)
  bool hbLinked = (lastHubHeartbeat > 0 && (now - lastHubHeartbeat) <= NODE_HUB_LOST_MS);
  onlineCnt = hbLinked ? 1 : 0;
  doc["hubLinked"] = hbLinked;
  doc["hubLastSeenSec"] = (lastHubHeartbeat > 0) ? (unsigned long)((now - lastHubHeartbeat) / 1000UL) : 999999UL;
  doc["hubIp"] = (knownHubIp != 0) ? IPAddress(knownHubIp).toString() : "";
  const char* hubReason = "ok";
  if (!hbLinked) {
    if (lastHubHeartbeat == 0) {
      hubReason = "no_heartbeat_received";
    } else if ((now - lastHubHeartbeat) > NODE_HUB_LOST_MS) {
      hubReason = "heartbeat_timeout";
    }
  }
#if defined(FW_ROLE_NODE)
  doc["hubBound"] = hubBound;
  if (hubBound) {
    char bhMac[18];
    formatMacAddress(boundHubMac, bhMac, sizeof(bhMac));
    doc["boundHubMac"] = bhMac;
    if (!hbLinked && lastHubHeartbeat > 0) {
      hubReason = "bound_hub_timeout";
    }
  } else {
    doc["boundHubMac"] = "";
    if (!hbLinked && lastHubHeartbeat == 0 && !hasKnownHubMac) {
      hubReason = "unbound_no_hub";
    }
  }
#endif
  doc["hubLinkReason"] = hubReason;
#endif
  doc["onlineCount"] = onlineCnt;
  doc["totalHeard"] = (uint32_t)espnowHeardTotal;

  JsonArray peersArr = doc.createNestedArray("peers");
  JsonArray availArr = doc.createNestedArray("availablePeers");
  JsonArray guideArr = doc.createNestedArray("guidance");

  uint8_t firstMacForNode[MESH_MAX_NODES + 1][6];
  bool seenNodeMac[MESH_MAX_NODES + 1];
  memset(seenNodeMac, 0, sizeof(seenNodeMac));

  for (int i = 0; i < MESH_DISCOVERY_MAX; i++) {
    const MeshDiscoveredPeer& p = discoveredPeers[i];
    if (!p.used) continue;

    unsigned long ageSec = (now - p.lastSeenMs) / 1000UL;
    char macStr[20];
    formatMacAddress(p.mac, macStr, sizeof(macStr));

    const char* roleLbl =
      (p.roleGuess == ROLE_WIFI_HUB)  ? STR_ESPNOW_ROLE_HUB :
      (p.roleGuess == ROLE_BMS_NODE)  ? STR_ESPNOW_ROLE_NODE :
      (p.roleGuess == ROLE_REPEATER)  ? STR_ESPNOW_ROLE_REPEATER : STR_ESPNOW_ROLE_UNKNOWN;

    const char* statusStr = "unknown";
    if (p.roleGuess == ROLE_REPEATER) {
      statusStr = (ageSec <= 60) ? "online" : "known_offline";
    } else if (p.roleGuess == ROLE_WIFI_HUB) {
      statusStr = (ageSec <= (NODE_HUB_LOST_MS / 1000UL)) ? "online" : "known_offline";
    } else if (p.nodeId >= 1 && p.nodeId <= MESH_MAX_NODES) {
#if defined(FW_ROLE_HUB)
      if (hubNodes != nullptr) {
        const HubNodeState& st = hubNodes[p.nodeId - 1];
        if (st.hasData) {
          bool sameMac = (!st.hasMac || memcmp(st.mac, p.mac, 6) == 0);
          if (sameMac) {
            statusStr = isHubNodeOnline(p.nodeId - 1) ? "online" : "known_offline";
          } else {
            statusStr = "unknown";
          }
        }
      }
#else
      statusStr = (ageSec <= 45) ? "online" : "known_offline";
#endif
    }

    JsonObject jo = peersArr.createNestedObject();
    jo["mac"] = macStr;
    jo["nodeId"] = p.nodeId;
    jo["role"] = p.roleGuess;
    jo["roleName"] = roleLbl;
    jo["channel"] = p.channel;
    jo["rssi"] = (int)p.lastRssi;
    jo["lastSeenSec"] = ageSec;
    jo["status"] = statusStr;
#if defined(FW_ROLE_HUB)
    bool isBoundThisHub = isHubDeviceMacBound(p.mac);
    bool slotBoundOther = false;
    if (hubNodes && p.nodeId >= 1 && p.nodeId <= MESH_MAX_NODES) {
      const HubNodeState& bst = hubNodes[p.nodeId - 1];
      if (bst.hasOwnerMac && memcmp(bst.ownerMac, p.mac, 6) != 0) {
        slotBoundOther = true;
      }
    }
    jo["bound"] = isBoundThisHub;
    jo["slotBound"] = slotBoundOther;
    bool isAvail = (p.roleGuess == ROLE_BMS_NODE && !isBoundThisHub && ageSec <= 120);
    jo["available"] = isAvail;
    if (isAvail) {
      JsonObject ao = availArr.createNestedObject();
      ao["mac"] = macStr;
      ao["nodeId"] = p.nodeId;
      ao["rssi"] = (int)p.lastRssi;
      ao["ageSec"] = ageSec;
      ao["slotBound"] = slotBoundOther;
    }
#endif

    if (p.channel != hubChannel && ageSec <= 180) {
      char gBuf[192];
      snprintf(gBuf, sizeof(gBuf), STR_ESPNOW_CH_GUIDE_FMT,
               (int)p.nodeId, (int)p.channel, (int)hubChannel, (int)hubChannel);
      guideArr.add(String(gBuf));
    }

    if (p.roleGuess == ROLE_BMS_NODE && p.nodeId == 1 && ageSec <= 120) {
#if defined(FW_ROLE_HUB)
      char confBuf[192];
      snprintf(confBuf, sizeof(confBuf), STR_HUB_ID1_CONFLICT_FMT, macStr);
      guideArr.add(String(confBuf));
#endif
    } else if (p.roleGuess == ROLE_BMS_NODE && p.nodeId >= 2 && p.nodeId <= MESH_MAX_NODES && ageSec <= 60) {
      if (!seenNodeMac[p.nodeId]) {
        seenNodeMac[p.nodeId] = true;
        memcpy(firstMacForNode[p.nodeId], p.mac, 6);
      } else if (memcmp(firstMacForNode[p.nodeId], p.mac, 6) != 0) {
        char dupBuf[160];
        snprintf(dupBuf, sizeof(dupBuf), STR_ESPNOW_DUP_ID_FMT, (int)p.nodeId, macStr);
        guideArr.add(String(dupBuf));
      }
    }
  }

  String res;
  serializeJson(doc, res);
  server.send(200, "application/json", res);
}

// ─── handleApiEspnowScan — POST /api/espnow/scan ──────────
inline void handleApiEspnowScan() {
  markWebActivity();
  sendCorsHeaders();
  if (server.method() == HTTP_OPTIONS) { server.send(204); return; }

  String mode = server.hasArg("mode") ? server.arg("mode") : "";
  if (mode.length() == 0 && server.hasArg("plain")) {
    StaticJsonDocument<128> doc;
    if (!deserializeJson(doc, server.arg("plain"))) {
      mode = doc["mode"] | "";
    }
  }
  mode.trim();
  if (mode.length() == 0) mode = "listen";

  if (mode != "listen" && mode != "channels") {
    server.send(400, "application/json", jsonErr(STR_ESPNOW_SCAN_BAD_MODE));
    return;
  }

  if (!startEspnowScan(mode == "channels")) {
    server.send(409, "application/json", jsonErr(STR_ESPNOW_SCAN_BUSY));
    return;
  }

  server.send(200, "application/json", "{\"status\":\"ok\",\"mode\":\"" + mode + "\"}");
}

#if !defined(FW_ROLE_REPEATER)
inline int parseSlotArg(int fallback = -1) {
#if defined(FW_ROLE_HUB)
  (void)fallback;
  return 0;
#else
  if (server.hasArg("slot")) {
    int s = server.arg("slot").toInt();
    if (s >= 0 && s < MAX_LOCAL_BMS) return s;
  }
  if (fallback >= 0 && fallback < MAX_LOCAL_BMS) return fallback;
  return 0;
#endif
}
#endif

// ─── handleApiNodes — GET /api/nodes ──────────────────────
inline void handleApiNodes() {
  markWebActivity();
  sendCorsHeaders();

  PSRAM_JSON_DOC(doc, 10240);
  doc["role"] = deviceRole;
  doc["lang"] = STR_LANG_CODE;
  doc["channel"] = hubChannel;
  doc["selectedNode"] = (deviceRole == ROLE_WIFI_HUB) ? selectedHubNode : nodeId;
  doc["mqttConnected"] = mqttConnected;
  doc["fwVersion"] = FW_VERSION;
  doc["imageKey"] = FW_IMAGE_KEY;
  doc["otaState"] = mqttOtaState;
  doc["otaMessage"] = mqttOtaMessage;
  doc["otaPercent"] = mqttOtaPercent;
  uint16_t boHour = diagGetBrownoutsLastHour();
  doc["brownoutLastHour"] = boHour;
  doc["brownoutAlert"] = (boHour >= 2);

#if defined(FW_ROLE_REPEATER)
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
#elif defined(FW_ROLE_HUB)
  doc["hubLocalBatEnabled"] = hubLocalBatEnabled;
  float totalPower = 0.0f;
  float totalCap = 0.0f;
  float remCap = 0.0f;
  int onlineCnt = 0;
  JsonArray arr = doc.createNestedArray("nodes");

  if (hubNodes != nullptr) {
    unsigned long now = millis();
    for (int i = 0; i < MESH_MAX_NODES; i++) {
      HubNodeState& st = hubNodes[i];
      st.name[sizeof(st.name) - 1] = '\0';
      bool isLocalHubSlot = (i == 0 && hubLocalBatEnabled);
      bool hasRemoteOwner = st.hasOwnerMac || (i >= 1 && st.hasBoundMac);
      bool isReserved = isLocalHubSlot || hasRemoteOwner || isHubNodeKnown(i) || isHubNodeOnline(i);
      bool online = (isLocalHubSlot || hasRemoteOwner) && isHubNodeOnline(i);
      bool known = (i == 0 && !hubLocalBatEnabled && !hasRemoteOwner) ? false : (isHubNodeKnown(i) || (!isLocalHubSlot && hasRemoteOwner));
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
      if (isLocalHubSlot) o["local"] = true;
      o["known"] = known;
      o["reserved"] = isReserved;
      o["reserveReason"] = getHubSlotReserveReason(i);
      const uint8_t* devMacPtr = st.hasOwnerMac ? st.ownerMac : (st.hasBoundMac ? st.boundMac : nullptr);
      const HubDeviceEntry* liveDev = (!isLocalHubSlot && devMacPtr != nullptr) ? findOnlineHubDeviceByMac(devMacPtr) : nullptr;
      bool boardOnline = online || (liveDev != nullptr);
      String effName = st.name[0] ? String(st.name) : (liveDev && liveDev->name[0] ? String(liveDev->name) : "");
      String effImgKey = st.imageKey[0] ? String(st.imageKey) : (liveDev && liveDev->imageKey[0] ? String(liveDev->imageKey) : "");
      String effVer = (st.fwVersion[0] && strcmp(st.fwVersion, "unknown") != 0)
        ? String(st.fwVersion)
        : (liveDev && liveDev->fwVersion[0] ? String(liveDev->fwVersion) : (st.fwVersion[0] ? String(st.fwVersion) : ""));
      o["name"] = sanitizeJsonString(effName);
      o["bmsName"] = sanitizeJsonString(String(st.bmsName));
      uint8_t ownerNodeId = 0;
      String ownerNodeName;
      getHubSlotOwnerInfo((uint8_t)i, ownerNodeId, ownerNodeName);
      o["ownerNodeId"] = ownerNodeId;
      o["ownerNodeName"] = sanitizeJsonString(ownerNodeName);
      o["online"] = online;
      o["boardOnline"] = boardOnline;
      o["bmsConnected"] = online && st.bmsConnected;
      o["lastSeenSec"] = isLocalHubSlot ? 0UL : (st.hasData ? (unsigned long)((now - st.lastSeenMs) / 1000UL) : (liveDev ? (unsigned long)((now - liveDev->lastSeenMs) / 1000UL) : 999999UL));
      o["voltage"] = st.totalVoltage;
      o["current"] = st.current;
      o["limitA"] = st.limitA;
      o["loadState"] = (online && st.bmsConnected) ? st.loadState : 0;
      o["soc"] = st.soc;
      o["power"] = pwr;
      o["capacityRemaining"] = st.capacityRemaining;
      o["capacityTotal"] = st.capacityTotal;
      o["fetStatus"] = (online && st.bmsConnected) ? st.fetStatus : 0;
      o["protectionStatus"] = (online && st.bmsConnected) ? st.protectionStatus : 0;
      o["imageKey"] = effImgKey;
      o["version"] = effVer;
      o["chip"] = st.chipCode[0] ? String(st.chipCode) : "";
      o["ip"] = (st.staIp != 0) ? IPAddress(st.staIp).toString() : (liveDev && liveDev->staIp != 0 ? IPAddress(liveDev->staIp).toString() : "");
      uint8_t effChem = resolveEffectiveChemistry(st.covpMv, st.cuvpMv, st.cellVoltages, st.cellCount);
      o["chem"] = chemCodeToStr(effChem);
      o["covpMv"] = st.covpMv;
      o["cuvpMv"] = st.cuvpMv;
      o["socCurveRead"] = st.socCurveRead;
      if (st.socCurveRead) {
        JsonArray scArr = o.createNestedArray("socCurveMv");
        for (int ci = 0; ci < SOC_CURVE_POINTS; ci++) scArr.add(st.socCurveMv[ci]);
      }
      const HubDeviceEntry* anyDev = liveDev ? liveDev : ((!isLocalHubSlot && devMacPtr != nullptr) ? findHubDeviceByMacAny(devMacPtr) : nullptr);
      bool hasHubBoundInfo = (anyDev != nullptr && anyDev->hasHubBoundField);
      bool nodeHubBound = (hasHubBoundInfo && anyDev->peerHubBoundToSelf);
      bool legacyNoAirBind = (!isLocalHubSlot && (isHubVersionLegacyNoAirBind(effVer.c_str()) || (liveDev != nullptr && hasRemoteOwner && !liveDev->hasHubBoundField)));
      o["bound"] = !isLocalHubSlot && hasRemoteOwner;
      o["hasHubBoundInfo"] = hasHubBoundInfo;
      o["nodeHubBound"] = nodeHubBound;
      o["legacyAirBindUnsupported"] = legacyNoAirBind;
      {
        bool otaDirectOk = false, otaMeshOk = false;
        const char* otaDirectReason = "node_offline";
        const char* otaMeshReason = "node_offline";
        computeHubNodeOtaPaths(isLocalHubSlot, boardOnline, effVer.c_str(), anyDev,
                               otaDirectOk, otaMeshOk, otaDirectReason, otaMeshReason);
        JsonObject op = o.createNestedObject("otaPaths");
        op["direct"] = otaDirectOk;
        op["mesh"] = otaMeshOk;
        o["otaDirectReason"] = otaDirectReason;
        o["otaMeshReason"] = otaMeshReason;
      }
      if (!isLocalHubSlot && devMacPtr != nullptr) {
        char bMac[18];
        formatMacAddress(devMacPtr, bMac, sizeof(bMac));
        o["boundMac"] = String(bMac);
        o["mac"] = String(bMac);
      } else if (st.hasMac) {
        char sMac[18];
        formatMacAddress(st.mac, sMac, sizeof(sMac));
        o["mac"] = String(sMac);
      } else {
        o["mac"] = "";
      }
    }
  }

  JsonArray confArr = doc.createNestedArray("idConflicts");
  unsigned long confNow = millis();
  for (int i = 0; i < HUB_ID_CONFLICT_MAX; i++) {
    if (hubIdConflicts[i].used && (confNow - hubIdConflicts[i].lastSeenMs) <= HUB_ID_CONFLICT_TTL_MS) {
      char macStr[18];
      formatMacAddress(hubIdConflicts[i].mac, macStr, sizeof(macStr));
      char msgBuf[192];
      snprintf(msgBuf, sizeof(msgBuf), STR_HUB_ID1_CONFLICT_FMT, macStr);
      JsonObject co = confArr.createNestedObject();
      co["nodeId"] = 1;
      co["mac"] = macStr;
      co["lastSeenSec"] = (unsigned long)((confNow - hubIdConflicts[i].lastSeenMs) / 1000UL);
      co["count"] = hubIdConflicts[i].count;
      co["message"] = String(msgBuf);
    }
  }

  JsonArray sConfArr = doc.createNestedArray("slotConflicts");
  for (int i = 0; i < HUB_SLOT_CONFLICT_MAX; i++) {
    if (hubSlotConflicts[i].used && (confNow - hubSlotConflicts[i].lastSeenMs) <= HUB_ID_CONFLICT_TTL_MS) {
      const HubSlotConflict& sc = hubSlotConflicts[i];
      char macStr[18];
      formatMacAddress(sc.mac, macStr, sizeof(macStr));
      char msgBuf[220];
      if (sc.reason == 1) snprintf(msgBuf, sizeof(msgBuf), STR_HUB_ID1_CONFLICT_FMT, macStr);
      else if (sc.reason == 4) snprintf(msgBuf, sizeof(msgBuf), STR_HUB_SLOT_UNBOUND_FMT, (int)sc.nodeId, macStr);
      else if (sc.reason == 3) snprintf(msgBuf, sizeof(msgBuf), STR_HUB_SLOT_UNVERIFIED_FMT, (int)sc.nodeId, macStr);
      else snprintf(msgBuf, sizeof(msgBuf), STR_HUB_SLOT_CONFLICT_FMT, (int)sc.nodeId, macStr);
      JsonObject so = sConfArr.createNestedObject();
      so["nodeId"] = sc.nodeId;
      so["mac"] = macStr;
      if (sc.staIp != 0) so["ip"] = IPAddress(sc.staIp).toString();
      if (sc.nodeName[0] != '\0') so["name"] = sanitizeJsonString(String(sc.nodeName));
      so["reason"] = sc.reason;
      so["lastSeenSec"] = (unsigned long)((confNow - sc.lastSeenMs) / 1000UL);
      so["count"] = sc.count;
      so["message"] = String(msgBuf);
    }
  }

  doc["reservedMask"] = getHubReservedSlotsMask();
  doc["totalPower"] = totalPower;
  doc["totalCapacityAh"] = totalCap;
  doc["remainingCapacityAh"] = remCap;
  doc["onlineCount"] = onlineCnt;
  doc["knownCount"] = getHubKnownCount();
  doc["breakerTotalA"] = hubBreakerTotalA;
  doc["totalLoadState"] = hubTotalLoadState;
  if (hubNodeOtaTargetNode > 0 && hubNodeOtaStateStr != "idle") {
    JsonObject no = doc.createNestedObject("nodeOta");
    no["active"] = hubNodeOtaActive;
    no["node"] = hubNodeOtaTargetNode;
    no["state"] = hubNodeOtaStateStr;
    no["percent"] = hubNodeOtaPercent;
    no["version"] = hubNodeOtaVersion;
    no["error"] = hubNodeOtaError;
    no["elapsedSec"] = hubNodeOtaStartMs > 0 ? (unsigned long)((millis() - hubNodeOtaStartMs) / 1000UL) : 0UL;
  }

  String response;
  serializeJson(doc, response);
  server.send(200, "application/json", response);
#else
  JsonArray arr = doc.createNestedArray("nodes");
  float totPwr = 0.0f, totCap = 0.0f, remCap = 0.0f;
  int onlineCnt = 0;
  for (int i = 0; i < MAX_LOCAL_BMS; i++) {
    BmsSlot& sl = bmsSlots[i];
    bool configured = (sl.mac.length() > 0 || sl.connected || sl.virtualNodeId >= 1);
    if (!configured && i > 0) continue;
    JsonObject o = arr.createNestedObject();
    o["slot"] = i;
    o["id"] = (sl.virtualNodeId >= 1) ? sl.virtualNodeId : nodeId;
    o["virtualNodeId"] = sl.virtualNodeId;
    o["name"] = sanitizeJsonString(sl.name.length() > 0 ? sl.name : (i == 0 && nodeName.length() > 0 ? nodeName : ("Slot-" + String(i + 1))));
    o["bmsName"] = sanitizeJsonString(sl.bmsName);
    o["known"] = configured || sl.connected;
    o["online"] = true;
    o["bmsConnected"] = sl.connected;
    o["lastSeenSec"] = 0;
    o["voltage"] = sl.connected ? sl.data.totalVoltage : 0.0f;
    o["current"] = sl.connected ? sl.data.current : 0.0f;
    o["limitA"] = sl.limitA;
    o["loadState"] = sl.connected ? sl.loadState : 0;
    o["soc"] = sl.connected ? sl.data.soc : 0;
    float pwr = sl.connected ? (sl.data.totalVoltage * sl.data.current) : 0.0f;
    o["power"] = pwr;
    o["capacityRemaining"] = sl.connected ? sl.data.capacityRemaining : 0.0f;
    o["capacityTotal"] = sl.connected ? sl.data.capacityTotal : 0.0f;
    o["fetStatus"] = sl.connected ? sl.data.fetStatus : 0;
    o["protectionStatus"] = sl.connected ? sl.data.protectionStatus : 0;
    o["imageKey"] = FW_IMAGE_KEY;
    o["version"] = FW_VERSION;
    o["chip"] = FW_BOARD_CODE;
    o["ip"] = wifiConnected ? localIP.toString() : "";
    uint8_t nChem = resolveEffectiveChemistry(sl.data.covpMv, sl.data.cuvpMv, sl.data.cellVoltages, sl.data.cellCount);
    o["chem"] = chemCodeToStr(nChem);
    o["covpMv"] = sl.data.covpMv;
    o["cuvpMv"] = sl.data.cuvpMv;
    o["socCurveRead"] = sl.data.socCurveRead;
    if (sl.data.socCurveRead) {
      JsonArray scArr = o.createNestedArray("socCurveMv");
      for (int ci = 0; ci < SOC_CURVE_POINTS; ci++) scArr.add(sl.data.socCurveMv[ci]);
    }
    if (sl.connected) {
      totPwr += pwr;
      totCap += sl.data.capacityTotal;
      remCap += sl.data.capacityRemaining;
    }
    onlineCnt++;
  }

  doc["totalPower"] = totPwr;
  doc["totalCapacityAh"] = totCap;
  doc["remainingCapacityAh"] = remCap;
  doc["onlineCount"] = onlineCnt;
  doc["knownCount"] = onlineCnt;
  doc["maxSlots"] = MAX_LOCAL_BMS;
#if defined(FW_ROLE_NODE)
  doc["hubReservedMask"] = hubReservedSlotsMask;
  doc["hubReservedKnown"] = isHubReservedMaskFresh();
  JsonArray ownersArr = doc.createNestedArray("hubSlotOwners");
  for (int i = 0; i < MESH_MAX_NODES; i++) {
    ownersArr.add(hubSlotOwners[i]);
  }
  doc["localUsedMask"] = getNodeLocalUsedSlotsMask(-1);
  doc["nodeConflictMask"] = getNodeConflictingSlotsMask();
  doc["unverifiedSlotsMask"] = nodeOfflineSelectedMask;
#endif

  String response;
  serializeJson(doc, response);
  server.send(200, "application/json", response);
#endif
}

// ─── handleApiDevices — GET /api/devices ──────────────────
static bool _parseMacStr(const String& s, uint8_t out[6]) {
  unsigned int b[6];
  if (sscanf(s.c_str(), "%2x:%2x:%2x:%2x:%2x:%2x", &b[0], &b[1], &b[2], &b[3], &b[4], &b[5]) != 6) {
    return false;
  }
  for (int i = 0; i < 6; i++) {
    if (b[i] > 255) return false;
    out[i] = (uint8_t)b[i];
  }
  return true;
}

inline void handleApiDevices() {
  markWebActivity();
  sendCorsHeaders();
#if !defined(FW_ROLE_HUB)
  server.send(404, "application/json", "{\"error\":\"Hub only\"}");
  return;
#else
  PSRAM_JSON_DOC(doc, 8192);
  uint8_t total = 0, online = 0, noBat = 0, hubCnt = 0, nodeCnt = 0, repCnt = 0;
  getHubDeviceCounts(total, online, noBat, hubCnt, nodeCnt, repCnt);
  doc["total"] = total;
  doc["online"] = online;
  doc["noBattery"] = noBat;
  doc["deviceTableFull"] = hubDeviceTableFull;
  JsonObject br = doc.createNestedObject("byRole");
  br["hub"] = hubCnt;
  br["node"] = nodeCnt;
  br["repeater"] = repCnt;

  JsonArray arr = doc.createNestedArray("devices");
  unsigned long now = millis();
  uint8_t selfMac[6];
  _getLocalStaMac(selfMac);
  for (int i = 0; i < HUB_DEVICES_MAX; i++) {
    const HubDeviceEntry& d = hubDevices[i];
    if (!d.used) continue;
    char macStr[18];
    formatMacAddress(d.mac, macStr, sizeof(macStr));
    bool isSelf = (memcmp(d.mac, selfMac, 6) == 0);
    bool isOnl = isSelf || isHubDeviceOnline(d.lastSeenMs);
    unsigned long ageSec = isSelf ? 0UL : (d.lastSeenMs > 0 ? (unsigned long)((now - d.lastSeenMs) / 1000UL) : 999999UL);
    const char* roleCode = (d.role == ROLE_WIFI_HUB) ? "hub" : (d.role == ROLE_REPEATER ? "repeater" : "node");

    JsonObject o = arr.createNestedObject();
    uint8_t devOwnerId = (d.role == ROLE_WIFI_HUB) ? 1 : ((d.role == ROLE_BMS_NODE) ? d.nodeId : 0);
    o["mac"] = macStr;
    o["role"] = d.role;
    o["roleCode"] = roleCode;
    o["nodeId"] = devOwnerId;
    o["ownerNodeId"] = devOwnerId;
    o["ownerNodeName"] = sanitizeJsonString(String(d.name));
    o["name"] = sanitizeJsonString(String(d.name));
    o["fwVersion"] = String(d.fwVersion);
    o["imageKey"] = String(d.imageKey);
    o["bmsCount"] = d.bmsCount;
    o["ip"] = (d.staIp != 0) ? IPAddress(d.staIp).toString() : "";
    o["apSsid"] = String(d.apSsid);
    o["uptimeSec"] = d.uptimeSec;
    o["lastSeenSec"] = ageSec;
    o["online"] = isOnl;
    o["self"] = isSelf;
    o["bound"] = d.bound;
    o["hasHubBoundInfo"] = d.hasHubBoundField;
    o["nodeHubBound"] = d.peerHubBoundToSelf;
    o["legacyAirBindUnsupported"] = (d.role == ROLE_BMS_NODE && !isSelf && (isHubVersionLegacyNoAirBind(d.fwVersion) || (d.bound && isOnl && !d.hasHubBoundField)));
    o["usedSlotsMask"] = d.usedSlotsMask;
    {
      bool otaDirectOk = false, otaMeshOk = false;
      const char* otaDirectReason = "node_offline";
      const char* otaMeshReason = "node_offline";
      computeHubNodeOtaPaths(isSelf, isOnl, d.fwVersion, &d,
                             otaDirectOk, otaMeshOk, otaDirectReason, otaMeshReason);
      JsonObject op = o.createNestedObject("otaPaths");
      op["direct"] = otaDirectOk;
      op["mesh"] = otaMeshOk;
      o["otaDirectReason"] = otaDirectReason;
      o["otaMeshReason"] = otaMeshReason;
    }
  }

  String res;
  serializeJson(doc, res);
  server.send(200, "application/json", res);
#endif
}

// ─── handleApiDevicesForget — POST /api/devices/forget {mac} ─
inline void handleApiDevicesForget() {
  markWebActivity();
  sendCorsHeaders();
#if !defined(FW_ROLE_HUB)
  server.send(404, "application/json", "{\"error\":\"Hub only\"}");
  return;
#else
  String body = server.arg("plain");
  StaticJsonDocument<192> doc;
  if (deserializeJson(doc, body) != DeserializationError::Ok) {
    server.send(400, "application/json", "{\"error\":\"Invalid JSON\"}");
    return;
  }
  String macStr = doc["mac"] | "";
  macStr.trim();
  uint8_t mac[6];
  if (!_parseMacStr(macStr, mac)) {
    server.send(400, "application/json", "{\"error\":\"" STR_ERR_DEV_BAD_MAC "\"}");
    return;
  }
  int errCode = 0;
  if (!forgetHubDevice(mac, errCode)) {
    if (errCode == 2) {
      server.send(400, "application/json", "{\"error\":\"" STR_ERR_DEV_SELF "\"}");
    } else if (errCode == 3) {
      server.send(409, "application/json", "{\"error\":\"" STR_ERR_DEV_ONLINE "\"}");
    } else {
      server.send(404, "application/json", "{\"error\":\"" STR_ERR_DEV_NOT_FOUND "\"}");
    }
    return;
  }
  server.send(200, "application/json", "{\"status\":\"ok\"}");
#endif
}

// ─── handleApiDevicesBind — POST /api/devices/bind {mac} ──
inline void handleApiDevicesBind() {
  markWebActivity();
  sendCorsHeaders();
  if (server.method() == HTTP_OPTIONS) { server.send(204); return; }
#if !defined(FW_ROLE_HUB)
  server.send(404, "application/json", "{\"status\":\"error\",\"error\":\"Hub only\"}");
  return;
#else
  String macStr = "";
  if (server.hasArg("plain") && server.arg("plain").length() > 0) {
    StaticJsonDocument<192> doc;
    if (deserializeJson(doc, server.arg("plain"))) {
      server.send(400, "application/json", jsonErr(STR_ERR_INVALID_JSON));
      return;
    }
    if (doc.containsKey("mac")) macStr = doc["mac"].as<String>();
  } else if (server.hasArg("mac")) {
    macStr = server.arg("mac");
  }
  macStr.trim();
  uint8_t targetMac[6];
  if (!_parseMacStr(macStr, targetMac)) {
    server.send(400, "application/json", "{\"status\":\"error\",\"error\":\"invalid_mac\"}");
    return;
  }
  bool wasBound = isHubDeviceMacBound(targetMac);
  if (!bindHubDeviceMac(targetMac)) {
    server.send(500, "application/json", "{\"status\":\"error\",\"error\":\"bind_failed\"}");
    return;
  }
  sendHubHeartbeatDual(millis(), true);
  safeYieldDelay(40);

  bool acked = false;
  uint8_t ackStatus = 255;
  bool txOk = sendMeshHubBind(0, targetMac, true, acked, ackStatus);
  if (acked && ackStatus == 2) {
    if (!wasBound) unbindHubDeviceMac(targetMac);
    server.send(409, "application/json", "{\"status\":\"error\",\"error\":\"node_bound_to_other_hub\"}");
    return;
  }
  bool verified = acked && (ackStatus == 0);
  char normMac[18];
  formatMacAddress(targetMac, normMac, sizeof(normMac));
  StaticJsonDocument<256> resp;
  resp["status"] = txOk ? "ok" : "error";
  resp["mac"] = normMac;
  resp["bound"] = true;
  resp["acked"] = acked;
  resp["verified"] = verified;
  resp["message"] = verified ? "bound" : (txOk ? "bound_local_unacked" : "espnow_tx_failed");
  String res;
  serializeJson(resp, res);
  server.send(txOk ? 200 : 500, "application/json", res);
#endif
}

// ─── handleApiDevicesUnbind — POST /api/devices/unbind {mac} ─
inline void handleApiDevicesUnbind() {
  markWebActivity();
  sendCorsHeaders();
  if (server.method() == HTTP_OPTIONS) { server.send(204); return; }
#if !defined(FW_ROLE_HUB)
  server.send(404, "application/json", "{\"status\":\"error\",\"error\":\"Hub only\"}");
  return;
#else
  String macStr = "";
  if (server.hasArg("plain") && server.arg("plain").length() > 0) {
    StaticJsonDocument<192> doc;
    if (deserializeJson(doc, server.arg("plain"))) {
      server.send(400, "application/json", jsonErr(STR_ERR_INVALID_JSON));
      return;
    }
    if (doc.containsKey("mac")) macStr = doc["mac"].as<String>();
  } else if (server.hasArg("mac")) {
    macStr = server.arg("mac");
  }
  macStr.trim();
  uint8_t targetMac[6];
  if (!_parseMacStr(macStr, targetMac)) {
    server.send(400, "application/json", "{\"status\":\"error\",\"error\":\"invalid_mac\"}");
    return;
  }
  bool acked = false;
  uint8_t ackStatus = 255;
  sendMeshHubBind(0, targetMac, false, acked, ackStatus);
  unbindHubDeviceMac(targetMac);
  bool verified = acked && (ackStatus == 0);
  char normMac[18];
  formatMacAddress(targetMac, normMac, sizeof(normMac));
  StaticJsonDocument<256> resp;
  resp["status"] = "ok";
  resp["mac"] = normMac;
  resp["bound"] = false;
  resp["acked"] = acked;
  resp["verified"] = verified;
  resp["message"] = verified ? "unbound" : "unbound_local_unacked";
  String res;
  serializeJson(resp, res);
  server.send(200, "application/json", res);
#endif
}

// ─── handleApiNodesForget — POST /api/nodes/forget {id} ───
inline void handleApiNodesForget() {
  markWebActivity();
  sendCorsHeaders();
  if (server.method() == HTTP_OPTIONS) { server.send(204); return; }
#if !defined(FW_ROLE_HUB)
  server.send(400, "application/json", "{\"status\":\"error\",\"error\":\"Hub only\"}");
  return;
#else
  int id = -1;
  if (server.hasArg("plain") && server.arg("plain").length() > 0) {
    StaticJsonDocument<128> doc;
    if (deserializeJson(doc, server.arg("plain"))) {
      server.send(400, "application/json", jsonErr(STR_ERR_INVALID_JSON));
      return;
    }
    if (doc.containsKey("id")) id = doc["id"].as<int>();
  } else if (server.hasArg("id")) {
    id = server.arg("id").toInt();
  }
  if (id == 1) {
    server.send(400, "application/json", jsonErr(STR_ERR_FORGET_LOCAL));
    return;
  }
  if (id < 2 || id > MESH_MAX_NODES) {
    server.send(400, "application/json", jsonErr(STR_ERR_FORGET_ID_RANGE));
    return;
  }
  if (isHubNodeOnline((uint8_t)(id - 1))) {
    server.send(409, "application/json", jsonErr(STR_ERR_FORGET_ONLINE));
    return;
  }
  forgetHubNode((uint8_t)id);
  StaticJsonDocument<160> resp;
  resp["status"] = "ok";
  resp["id"] = id;
  resp["knownCount"] = getHubKnownCount();
  String res;
  serializeJson(resp, res);
  server.send(200, "application/json", res);
#endif
}

// ─── handleApiNodesBind — POST /api/nodes/bind {id, mac} ──
inline void handleApiNodesBind() {
  markWebActivity();
  sendCorsHeaders();
  if (server.method() == HTTP_OPTIONS) { server.send(204); return; }
#if !defined(FW_ROLE_HUB)
  server.send(400, "application/json", "{\"status\":\"error\",\"error\":\"Hub only\"}");
  return;
#else
  int id = -1;
  String macStr = "";
  if (server.hasArg("plain") && server.arg("plain").length() > 0) {
    StaticJsonDocument<192> doc;
    if (deserializeJson(doc, server.arg("plain"))) {
      server.send(400, "application/json", jsonErr(STR_ERR_INVALID_JSON));
      return;
    }
    if (doc.containsKey("id")) id = doc["id"].as<int>();
    if (doc.containsKey("mac")) macStr = doc["mac"].as<String>();
  } else {
    if (server.hasArg("id")) id = server.arg("id").toInt();
    if (server.hasArg("mac")) macStr = server.arg("mac");
  }
  macStr.trim();
  if (id < 2 || id > MESH_MAX_NODES) {
    server.send(400, "application/json", "{\"status\":\"error\",\"error\":\"invalid_node\"}");
    return;
  }
  uint8_t targetMac[6];
  if (!_parseMacStr(macStr, targetMac)) {
    server.send(400, "application/json", "{\"status\":\"error\",\"error\":\"invalid_mac\"}");
    return;
  }
  bool wasBound = isHubDeviceMacBound(targetMac);
  bindHubDeviceMac(targetMac);

  sendHubHeartbeatDual(millis(), true);
  safeYieldDelay(40);

  bool acked = false;
  uint8_t ackStatus = 255;
  bool txOk = sendMeshHubBind((uint8_t)id, targetMac, true, acked, ackStatus);
  if (acked && ackStatus == 2) {
    if (!wasBound) unbindHubDeviceMac(targetMac);
    server.send(409, "application/json", "{\"status\":\"error\",\"error\":\"node_bound_to_other_hub\"}");
    return;
  }
  bool verified = acked && (ackStatus == 0);
  char normMac[18];
  formatMacAddress(targetMac, normMac, sizeof(normMac));
  StaticJsonDocument<256> resp;
  resp["status"] = txOk ? "ok" : "error";
  resp["id"] = id;
  resp["mac"] = normMac;
  resp["bound"] = true;
  resp["acked"] = acked;
  resp["verified"] = verified;
  resp["message"] = verified ? "bound" : (txOk ? "bound_local_unacked" : "espnow_tx_failed");
  String res;
  serializeJson(resp, res);
  server.send(txOk ? 200 : 500, "application/json", res);
#endif
}

// ─── handleApiNodesUnbind — POST /api/nodes/unbind {id} ───
inline void handleApiNodesUnbind() {
  markWebActivity();
  sendCorsHeaders();
  if (server.method() == HTTP_OPTIONS) { server.send(204); return; }
#if !defined(FW_ROLE_HUB)
  server.send(400, "application/json", "{\"status\":\"error\",\"error\":\"Hub only\"}");
  return;
#else
  int id = -1;
  if (server.hasArg("plain") && server.arg("plain").length() > 0) {
    StaticJsonDocument<128> doc;
    if (deserializeJson(doc, server.arg("plain"))) {
      server.send(400, "application/json", jsonErr(STR_ERR_INVALID_JSON));
      return;
    }
    if (doc.containsKey("id")) id = doc["id"].as<int>();
  } else if (server.hasArg("id")) {
    id = server.arg("id").toInt();
  }
  if (id < 2 || id > MESH_MAX_NODES) {
    server.send(400, "application/json", "{\"status\":\"error\",\"error\":\"invalid_node\"}");
    return;
  }
  bool hasMac = false;
  uint8_t oldMac[6] = {0};
  if (hubNodes) {
    if (hubNodes[id - 1].hasOwnerMac) { memcpy(oldMac, hubNodes[id - 1].ownerMac, 6); hasMac = true; }
    else if (hubNodes[id - 1].hasBoundMac) { memcpy(oldMac, hubNodes[id - 1].boundMac, 6); hasMac = true; }
  }
  bool acked = false;
  uint8_t ackStatus = 255;
  if (hasMac) {
    sendMeshHubBind((uint8_t)id, oldMac, false, acked, ackStatus);
    unbindHubDeviceMac(oldMac);
  }
  unbindHubNodeMac((uint8_t)id);
  forgetHubNode((uint8_t)id);
  bool verified = acked && (ackStatus == 0);
  StaticJsonDocument<256> resp;
  resp["status"] = "ok";
  resp["id"] = id;
  resp["bound"] = false;
  resp["acked"] = acked;
  resp["verified"] = verified;
  resp["knownCount"] = getHubKnownCount();
  resp["message"] = verified ? "unbound" : (hasMac ? "unbound_local_unacked" : "not_bound");
  String res;
  serializeJson(resp, res);
  server.send(200, "application/json", res);
#endif
}

// ─── handleApiBmsLimit — POST /api/bms/limit {slot, limitA} ─
inline void handleApiBmsLimit() {
  markWebActivity();
  sendCorsHeaders();
  if (server.method() == HTTP_OPTIONS) { server.send(204); return; }
#if defined(FW_ROLE_REPEATER)
  server.send(400, "application/json", jsonErr(STR_ERR_REPEATER_NO_BMS));
  return;
#else
  StaticJsonDocument<192> doc;
  if (!server.hasArg("plain") || deserializeJson(doc, server.arg("plain"))) {
    server.send(400, "application/json", jsonErr(STR_ERR_INVALID_JSON));
    return;
  }
#if defined(FW_ROLE_HUB)
  int slot = 0;
  if (doc.containsKey("id") && doc["id"].as<int>() != 1) {
    server.send(400, "application/json", jsonErr(STR_ERR_INVALID_SLOT));
    return;
  }
#else
  int slot = doc.containsKey("slot") ? doc["slot"].as<int>() : parseSlotArg(selectedLocalSlot);
  if (slot < 0 || slot >= MAX_LOCAL_BMS) {
    server.send(400, "application/json", jsonErr(STR_ERR_INVALID_SLOT));
    return;
  }
#endif
  int rawLimit = doc.containsKey("limitA") ? doc["limitA"].as<int>() : 0;
  if (rawLimit < 0) rawLimit = 0;
  if (rawLimit > 2000) rawLimit = 2000;
  if (!saveBMSLimit(slot, (uint16_t)rawLimit)) {
    server.send(500, "application/json", "{\"status\":\"error\",\"message\":\"NVS save failed\"}");
    return;
  }
#if defined(FW_ROLE_HUB) && !defined(BOARD_C3)
  if (hubNodes != nullptr) {
    hubNodes[0].limitA = bmsSlots[0].limitA;
    hubNodes[0].loadState = bmsSlots[0].loadState;
  }
#elif defined(FW_ROLE_NODE)
  if (bmsSlots[slot].virtualNodeId >= 1 && bmsSlots[slot].virtualNodeId <= MESH_MAX_NODES) {
    meshBroadcastTelemetry(slot);
  }
#endif
  StaticJsonDocument<160> resp;
  resp["status"] = "ok";
  resp["slot"] = slot;
  resp["limitA"] = bmsSlots[slot].limitA;
  resp["loadState"] = bmsSlots[slot].loadState;
  String res;
  serializeJson(resp, res);
  server.send(200, "application/json", res);
#endif
}

// ─── handleApiHubBreaker — POST /api/hub/breaker {breakerTotalA} ─
inline void handleApiHubBreaker() {
  markWebActivity();
  sendCorsHeaders();
  if (server.method() == HTTP_OPTIONS) { server.send(204); return; }
#if !defined(FW_ROLE_HUB)
  server.send(400, "application/json", "{\"status\":\"error\",\"error\":\"Hub only\"}");
  return;
#else
  StaticJsonDocument<160> doc;
  if (!server.hasArg("plain") || deserializeJson(doc, server.arg("plain"))) {
    server.send(400, "application/json", jsonErr(STR_ERR_INVALID_JSON));
    return;
  }
  int raw = doc.containsKey("breakerTotalA") ? doc["breakerTotalA"].as<int>() : 0;
  if (raw < 0) raw = 0;
  if (raw > 5000) raw = 5000;
  saveHubBreakerTotalA((uint16_t)raw);
  updateHubTotalLoadState(millis());
  StaticJsonDocument<160> resp;
  resp["status"] = "ok";
  resp["breakerTotalA"] = hubBreakerTotalA;
  resp["totalLoadState"] = hubTotalLoadState;
  String res;
  serializeJson(resp, res);
  server.send(200, "application/json", res);
#endif
}

// ─── handleData — GET /data?node=X ────────────────────────
inline void handleData() {
  markWebActivity();
  sendCorsHeaders();
  if (!isLocalHttpClient()) {
    if (mqttPass.length() == 0 ||
        !server.authenticate(mqttUser.length() > 0 ? mqttUser.c_str() : "admin", mqttPass.c_str())) {
      server.sendHeader("WWW-Authenticate", "Basic realm=\"JBD BMS\"");
      server.send(401, "application/json", jsonErr(STR_ERR_REMOTE_AUTH_REQUIRED));
      return;
    }
  }

  StaticJsonDocument<5120> doc;
  doc["role"] = deviceRole;
  doc["lang"] = STR_LANG_CODE;
  doc["channel"] = hubChannel;
  doc["mqttConnected"] = mqttConnected;
  doc["mqttEnabled"] = mqttEnabled;
  doc["fwVersion"] = FW_VERSION;
  doc["imageKey"] = FW_IMAGE_KEY;
  doc["wifiConnected"] = wifiConnected;
  doc["wifiInfo"] = wifiConnected ? localIP.toString() : "";
  doc["wifiSsid"] = sanitizeJsonString(wifiSSID);
  doc["wifiConfigured"] = wifiConfigured;
  doc["wifiHasPass"] = (wifiPassword.length() > 0);
  doc["wifiTxPower"] = wifiTxPowerMode;
  uint16_t boHourData = diagGetBrownoutsLastHour();
  doc["brownoutLastHour"] = boHourData;
  doc["brownoutAlert"] = (boHourData >= 2);
  doc["hwDisplaySupported"] = hwDisplaySupported();
  doc["displayEnabled"] = displayConfig.enabled;
  doc["displayActive"] = displayActive;
  doc["displayDetected"] = displayDetected;
  doc["displaySafeDisabled"] = displaySafeDisabled;
  if (displaySafeDisabled) {
    doc["displaySafeWarning"] = STR_DISPLAY_SAFE_WARN;
  }

#if defined(FW_ROLE_HUB)
  int n = server.hasArg("node") ? server.arg("node").toInt() : selectedHubNode;
  if (n < 1 || n > MESH_MAX_NODES) n = 1;
  selectedHubNode = (uint8_t)n;
  doc["bmsMac"] = sanitizeJsonString(bmsSlots[0].mac);
  doc["bmsSavedName"] = sanitizeJsonString(bmsSlots[0].name);
  doc["localBmsName"] = sanitizeJsonString(bmsSlots[0].bmsName);
  doc["localBmsConnected"] = bmsSlots[0].connected;
  doc["autoPolling"] = autoPolling;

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
    if (n == 1) doc["local"] = true;
    doc["known"] = isHubNodeKnown(n - 1);
    doc["knownCount"] = getHubKnownCount();
    doc["nodeName"] = sanitizeJsonString(String(st.name));
    doc["bmsName"] = sanitizeJsonString(String(st.bmsName));
    doc["nodeOnline"] = nodeOnline;
    doc["lastSeenSec"] = (n == 1) ? 0UL : (st.hasData ? (unsigned long)((millis() - st.lastSeenMs) / 1000UL) : 999999UL);
    doc["bmsConnected"] = bmsOk;
    doc["bmsInfo"] = bmsOk ? sanitizeJsonString(String(st.bmsName[0] ? st.bmsName : st.name)) : (nodeOnline ? String("Node offline BMS") : String(""));

    doc["voltage"] = bmsOk ? st.totalVoltage : 0.0f;
    doc["current"] = bmsOk ? st.current : 0.0f;
    doc["limitA"] = st.limitA;
    doc["loadState"] = bmsOk ? st.loadState : 0;
    doc["breakerTotalA"] = hubBreakerTotalA;
    doc["totalLoadState"] = hubTotalLoadState;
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
    if (n == 1) {
      doc["manufacturer"] = sanitizeJsonString(bmsSlots[0].data.manufacturer);
      doc["deviceName"] = sanitizeJsonString(bmsSlots[0].data.hardwareVersion.length() > 0 ? bmsSlots[0].data.hardwareVersion : (bmsSlots[0].bmsName.length() > 0 ? bmsSlots[0].bmsName : bmsSlots[0].name));
      doc["barcode"] = sanitizeJsonString(bmsSlots[0].data.barcode);
    } else {
      doc["manufacturer"] = "";
      doc["deviceName"] = sanitizeJsonString(String(st.bmsName[0] ? st.bmsName : st.name));
      doc["barcode"] = "";
    }
    doc["nodeIp"] = (st.staIp != 0) ? IPAddress(st.staIp).toString() : "";
    uint8_t effChem = resolveEffectiveChemistry(st.covpMv, st.cuvpMv, st.cellVoltages, st.cellCount);
    doc["chem"] = chemCodeToStr(effChem);
    doc["covpMv"] = st.covpMv;
    doc["cuvpMv"] = st.cuvpMv;
    doc["socCurveRead"] = st.socCurveRead;
    if (st.socCurveRead) {
      JsonArray scArr = doc.createNestedArray("socCurveMv");
      for (int ci = 0; ci < SOC_CURVE_POINTS; ci++) scArr.add(st.socCurveMv[ci]);
    }

    if (bmsOk && st.tempSensorCount > 0) {
      JsonArray temps = doc.createNestedArray("temperatures");
      for (uint8_t i = 0; i < st.tempSensorCount && i < 6; i++) temps.add(st.temperatures[i]);
    }
    if (bmsOk && st.cellCount > 0) {
      JsonArray cells = doc.createNestedArray("cellVoltages");
      for (uint8_t i = 0; i < st.cellCount && i < 24; i++) cells.add(st.cellVoltages[i]);
    }
  }
#elif defined(FW_ROLE_REPEATER)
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
#else
  int slot = parseSlotArg(selectedLocalSlot);
  if (!server.hasArg("slot") && server.hasArg("node")) {
    int match = findSlotByVirtualNodeId((uint8_t)server.arg("node").toInt());
    if (match >= 0) slot = match;
  }
  if (slot < 0 || slot >= MAX_LOCAL_BMS) slot = 0;
  selectedLocalSlot = (uint8_t)slot;
  BmsSlot& sl = bmsSlots[slot];

  doc["slot"] = slot;
  doc["maxSlots"] = MAX_LOCAL_BMS;
  doc["virtualNodeId"] = sl.virtualNodeId;
  doc["primaryNodeId"] = nodeId;
  doc["nodeId"] = (sl.virtualNodeId >= 1) ? sl.virtualNodeId : nodeId;
#if defined(FW_ROLE_NODE)
  doc["idReservedWarning"] = (nodeId == 1) || (sl.virtualNodeId == 1 && isHubReservedMaskFresh() && (hubReservedSlotsMask & 0x0001u) != 0);
#else
  doc["idReservedWarning"] = false;
#endif
  doc["nodeName"] = sanitizeJsonString(sl.name.length() > 0 ? sl.name : nodeName);
  doc["bmsName"] = sanitizeJsonString(sl.bmsName);
  doc["bmsMac"] = sanitizeJsonString(sl.mac);
  doc["bmsSavedName"] = sanitizeJsonString(sl.name);
  doc["autoPolling"] = autoPolling;
  doc["hubOnline"] = (lastHubHeartbeat > 0) && ((millis() - lastHubHeartbeat) <= NODE_HUB_LOST_MS);
#if defined(FW_ROLE_NODE)
  doc["hubReservedMask"] = hubReservedSlotsMask;
  doc["hubReservedKnown"] = isHubReservedMaskFresh();
  doc["localUsedMask"] = getNodeLocalUsedSlotsMask(-1);
  doc["nodeConflictMask"] = getNodeConflictingSlotsMask();
  doc["unverifiedSlotsMask"] = nodeOfflineSelectedMask;
#endif

  JsonArray slotsArr = doc.createNestedArray("slots");
  for (int i = 0; i < MAX_LOCAL_BMS; i++) {
    BmsSlot& sItem = bmsSlots[i];
    JsonObject so = slotsArr.createNestedObject();
    so["slot"] = i;
    so["mac"] = sanitizeJsonString(sItem.mac);
    so["name"] = sanitizeJsonString(sItem.name);
    so["bmsName"] = sanitizeJsonString(sItem.bmsName);
    so["virtualNodeId"] = sItem.virtualNodeId;
    so["connected"] = sItem.connected;
    so["bmsConnected"] = sItem.connected;
    so["soc"] = sItem.connected ? sItem.data.soc : 0;
    so["voltage"] = sItem.connected ? sItem.data.totalVoltage : 0.0f;
    so["current"] = sItem.connected ? sItem.data.current : 0.0f;
    so["limitA"] = sItem.limitA;
    so["loadState"] = sItem.connected ? sItem.loadState : 0;
    so["cellCount"] = sItem.connected ? sItem.data.cellCount : 0;
  }
  doc["limitA"] = sl.limitA;
  doc["loadState"] = sl.connected ? sl.loadState : 0;

  if (bmsDataMutex != nullptr && xSemaphoreTake(bmsDataMutex, pdMS_TO_TICKS(100)) == pdTRUE) {
    bool isConn = sl.connected;
    const BMSData& d = sl.data;
    doc["bmsConnected"] = isConn;
    doc["bmsInfo"] = isConn ? sanitizeJsonString(sl.name) : "";

    if (!isConn) {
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
      doc["socCurveRead"] = d.socCurveRead;
      if (d.socCurveRead) {
        JsonArray scArr = doc.createNestedArray("socCurveMv");
        for (int ci = 0; ci < SOC_CURVE_POINTS; ci++) scArr.add(d.socCurveMv[ci]);
      }
    } else {
      doc["voltage"] = d.totalVoltage;
      doc["current"] = d.current;
      doc["soc"] = d.soc;
      doc["capacity"] = d.capacityRemaining;
      doc["totalCapacity"] = d.capacityTotal;
      doc["cellCount"] = d.cellCount;
      doc["fetStatus"] = d.fetStatus;
      doc["cycleCount"] = d.cycleCount;
      doc["tempSensorCount"] = d.tempSensorCount;
      doc["balanceStatus"] = d.balanceStatus;
      doc["balanceStatusHigh"] = d.balanceStatusHigh;
      doc["protectionStatus"] = d.protectionStatus;
      doc["protectionDecoded"] = sanitizeJsonString(decodeProtectionState(d.protectionStatus));
      doc["softwareVersion"] = sanitizeJsonString(String(d.softwareVersion));
      doc["productionDate"] = sanitizeJsonString(d.productionDate);
      doc["manufacturer"] = sanitizeJsonString(d.manufacturer);
      doc["deviceName"] = sanitizeJsonString(d.hardwareVersion.length() > 0 ? d.hardwareVersion : (sl.bmsName.length() > 0 ? sl.bmsName : sl.name));
      doc["barcode"] = sanitizeJsonString(d.barcode);
      uint8_t effChem = resolveEffectiveChemistry(d.covpMv, d.cuvpMv, d.cellVoltages, d.cellCount);
      doc["chem"] = chemCodeToStr(effChem);
      doc["covpMv"] = d.covpMv;
      doc["cuvpMv"] = d.cuvpMv;
      doc["socCurveRead"] = d.socCurveRead;
      if (d.socCurveRead) {
        JsonArray scArr = doc.createNestedArray("socCurveMv");
        for (int ci = 0; ci < SOC_CURVE_POINTS; ci++) scArr.add(d.socCurveMv[ci]);
      }

      if (d.tempSensorCount > 0) {
        JsonArray temps = doc.createNestedArray("temperatures");
        for (uint8_t i = 0; i < d.tempSensorCount && i < 6; i++) temps.add(d.temperatures[i]);
      }
      if (d.cellCount > 0) {
        JsonArray cells = doc.createNestedArray("cellVoltages");
        for (uint8_t i = 0; i < d.cellCount && i < 24; i++) cells.add(d.cellVoltages[i]);
      }
    }
    xSemaphoreGive(bmsDataMutex);
  } else {
    doc["bmsConnected"] = false;
    doc["bmsInfo"] = "";
  }
#endif

  unsigned long totalSeconds = millis() / 1000;
  char uptime_str[40];
  snprintf(uptime_str, sizeof(uptime_str), STR_FMT_UPTIME,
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

#if defined(FW_ROLE_HUB)
  PSRAM_JSON_DOC(doc, 24576);
  doc["node"] = n;
  doc["intervalSec"] = HUB_HISTORY_INTERVAL / 1000;
  JsonArray pts = doc.createNestedArray("points");

  if (hubHistory != nullptr) {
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
#else
  server.send(200, "application/json", "{\"node\":" + String(n) + ",\"intervalSec\":30,\"count\":0,\"points\":[]}");
#endif
}

// ─── handleApiCloud — GET/POST /api/cloud ─────────────────
inline void handleApiCloud() {
  markWebActivity();
  sendCorsHeaders();
  if (server.method() == HTTP_OPTIONS) { server.send(204); return; }
  if (!isLocalHttpClient()) {
    if (mqttPass.length() == 0 ||
        !server.authenticate(mqttUser.length() > 0 ? mqttUser.c_str() : "admin", mqttPass.c_str())) {
      server.sendHeader("WWW-Authenticate", "Basic realm=\"JBD BMS\"");
      server.send(401, "application/json", jsonErr(STR_ERR_REMOTE_AUTH_REQUIRED));
      return;
    }
  }

  if (server.method() == HTTP_GET) {
    StaticJsonDocument<1024> doc;
    doc["mqttEnabled"] = mqttEnabled;
    doc["mqttHost"] = mqttHost;
    doc["mqttPort"] = mqttPort;
    doc["mqttUser"] = mqttUser;
    doc["hasPass"] = (mqttPass.length() > 0);
    doc["mqttPrefix"] = mqttPrefix;
    doc["appUrl"] = mqttAppUrl;
    doc["allowMosfet"] = mqttAllowMosfet;
    doc["allowOta"] = mqttAllowOta;
    doc["allowEeprom"] = mqttAllowEeprom;
    doc["allowNodeDirectOta"] = mqttAllowNodeDirectOta;
    doc["mqttConnected"] = mqttConnected;
    doc["mqttLastError"] = mqttLastError;
    doc["cmdSubChecked"] = mqttCmdSubProbeDone;
    doc["cmdSubPending"] = mqttCmdSubProbePending;
    doc["cmdSubscribed"] = mqttCmdSubscribed;
    doc["cmdSubRule"] = mqttCmdSubAclRule();
    doc["fwVersion"] = FW_VERSION;
    doc["lang"] = STR_LANG_CODE;
    doc["otaState"] = mqttOtaState;
    doc["otaMessage"] = mqttOtaMessage;
    doc["otaPercent"] = mqttOtaPercent;
    doc["role"] = deviceRole;
    doc["nodeId"] = nodeId;
    doc["nodeName"] = nodeName;
    doc["channel"] = hubChannel;
    doc["wifiTxPower"] = wifiTxPowerMode;
    doc["board"] = FW_BOARD_CODE;
#if defined(FW_ROLE_HUB) && !defined(BOARD_C3)
    doc["hubAllowed"] = true;
    doc["hubLocalBatEnabled"] = hubLocalBatEnabled;
#else
    doc["hubAllowed"] = false;
#endif
#if defined(FW_ROLE_NODE)
    doc["otaMode"] = otaMode;
    doc["hubReservedMask"] = hubReservedSlotsMask;
    doc["hubReservedKnown"] = isHubReservedMaskFresh();
    doc["localUsedMask"] = getNodeLocalUsedSlotsMask(-1);
    doc["nodeConflictMask"] = getNodeConflictingSlotsMask();
    doc["unverifiedSlotsMask"] = nodeOfflineSelectedMask;
#endif
    String res;
    serializeJson(doc, res);
    server.send(200, "application/json", res);
    return;
  }

  StaticJsonDocument<768> doc;
  if (deserializeJson(doc, server.arg("plain"))) {
    server.send(400, "application/json", jsonErr(STR_ERR_INVALID_JSON));
    return;
  }

  if (doc.containsKey("role") && doc["role"].as<int>() != (int)deviceRole) {
    server.send(400, "application/json", jsonErr(STR_ERR_ROLE_LOCKED));
    return;
  }

  bool restartRequired = false;

  if (doc.containsKey("nodeId") || doc.containsKey("nodeName") || doc.containsKey("channel")) {
    uint8_t newId   = doc.containsKey("nodeId") ? (uint8_t)doc["nodeId"].as<int>() : nodeId;
    String  newName = doc.containsKey("nodeName") ? doc["nodeName"].as<String>() : nodeName;
    uint8_t newCh   = doc.containsKey("channel") ? (uint8_t)doc["channel"].as<int>() : hubChannel;

#if defined(FW_ROLE_NODE)
    if (newId == 1 || newId < 2 || newId > MESH_MAX_NODES) {
      server.send(400, "application/json", jsonErr(STR_ERR_NODE_ID_RESERVED));
      return;
    }
#endif

    if (newCh != hubChannel || newId != nodeId) {
      restartRequired = true;
    }
    if (!saveMeshConfig(newId, newName, newCh)) {
      server.send(400, "application/json", jsonErr(STR_ERR_NODE_ID_RESERVED));
      return;
    }
  }

  bool touchesMqtt = doc.containsKey("mqttEnabled") || doc.containsKey("mqttHost") || doc.containsKey("mqttPort") ||
                     doc.containsKey("mqttUser") || doc.containsKey("mqttPass") || doc.containsKey("clearPass") ||
                     doc.containsKey("mqttPrefix") || doc.containsKey("appUrl") || doc.containsKey("allowMosfet") ||
                     doc.containsKey("allowOta") || doc.containsKey("allowEeprom") || doc.containsKey("allowNodeDirectOta");

  if (touchesMqtt) {
#if !defined(FW_ROLE_HUB) || defined(BOARD_C3)
    if (doc.containsKey("mqttEnabled") && doc["mqttEnabled"].as<bool>()) {
      server.send(400, "application/json", jsonErr(STR_ERR_MQTT_HUB_ONLY));
      return;
    }
#else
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
    bool updNDir     = doc.containsKey("allowNodeDirectOta");
    bool allowNDir   = updNDir ? doc["allowNodeDirectOta"].as<bool>() : mqttAllowNodeDirectOta;
    bool updateAppUrl = doc.containsKey("appUrl");
    String appUrl    = updateAppUrl ? doc["appUrl"].as<String>() : mqttAppUrl;
    appUrl.trim();
    while (appUrl.endsWith("/")) appUrl.remove(appUrl.length() - 1);
    if (updateAppUrl && appUrl.length() > 0 && !appUrl.startsWith("http://") && !appUrl.startsWith("https://")) {
      appUrl = "";
      updateAppUrl = false;
    }

    saveMqttConfig(en, host, port, user, pass, updatePass, prefix, allowMos, allowOta, allowEep, updateAppUrl, appUrl, updNDir, allowNDir);
    if (!restartRequired) {
      resetMqttConnection();
    }
#endif
  }

#if defined(FW_ROLE_NODE)
  if (doc.containsKey("otaMode")) {
    int m = doc["otaMode"].as<int>();
    if (m < 0 || m > 2) {
      server.send(400, "application/json", jsonErr("invalid_ota_mode"));
      return;
    }
    saveOtaDirectConfig((uint8_t)m);
  }
#endif

  if (doc.containsKey("wifiTxPower") || doc.containsKey("txPower")) {
    int tp = doc.containsKey("wifiTxPower") ? doc["wifiTxPower"].as<int>() : doc["txPower"].as<int>();
    if (tp < 0 || tp > 2) tp = 0;
    saveWifiTxPower((uint8_t)tp);
  }

#if defined(FW_ROLE_HUB)
  if (doc.containsKey("hubLocalBatEnabled")) {
    bool en = doc["hubLocalBatEnabled"].as<bool>();
    if (en != hubLocalBatEnabled) {
      setHubLocalBatEnabled(en);
      if (meshInitialized && !meshRadioScanLocked) {
        MeshHeartbeatPayload hb;
        fillHubHeartbeatPayload(hb, millis());
        sendMeshPacket(MSG_HEARTBEAT, 0, MESH_MAX_TTL, &hb, sizeof(hb));
      }
    }
  }
#endif

  if (restartRequired) shouldRestart = true;
  server.send(200, "application/json",
              String("{\"status\":\"ok\",\"restarting\":") + (restartRequired ? "true" : "false") + "}");
}

#if !defined(FW_ROLE_REPEATER)
// Helper: build JSON response for MOSFET command result
inline int mosfetHttpStatusForCode(uint8_t code) {
  switch (code) {
    case MOSFET_RES_OK:           return 200;
    case MOSFET_RES_RATE_LIMIT:   return 429;
    case MOSFET_RES_NOT_SWITCHED:
    case MOSFET_RES_REJECTED:     return 409;
    case MOSFET_RES_TIMEOUT:      return 504;
    case MOSFET_RES_NO_RESP:
    case MOSFET_RES_RADIO_BUSY:   return 503;
    default:                      return 400;
  }
}

inline void sendMosfetResultJson(int targetId, bool isSlot, uint8_t mask, bool ok, const MosfetExecResult& mres, const String& errMsg) {
  StaticJsonDocument<512> resp;
  bool confirmedOk = ok && (mres.code == MOSFET_RES_OK);
  resp["status"] = confirmedOk ? "ok" : "error";
  if (isSlot) resp["slot"] = targetId;
  else resp["node"] = targetId;
  resp["mask"] = mask;
  resp["code"] = mres.code;
  resp["fetStatus"] = mres.fetStatus;
  resp["protectionStatus"] = mres.protectionStatus;
  if (mres.protectionStatus != 0) {
    resp["protectionCauses"] = sanitizeJsonString(formatMosfetProtectionCauses(mres.protectionStatus));
  }
  if (mres.waitSec > 0) resp["waitSec"] = mres.waitSec;
  if (mres.code == MOSFET_RES_REJECTED) resp["bmsStatus"] = mres.bmsStatus;
  if (!confirmedOk) {
    resp["error"] = sanitizeJsonString(errMsg.length() > 0 ? errMsg : formatMosfetErrorMsg(mres));
  }
  String out;
  serializeJson(resp, out);
  server.send(confirmedOk ? 200 : mosfetHttpStatusForCode(mres.code), "application/json", out);
}
#endif

inline bool isLocalHttpClient() {
  WiFiClient client = server.client();
  if (!client) return false;
  IPAddress rip = client.remoteIP();
  if (rip == IPAddress(0, 0, 0, 0)) return false;
  if (rip[0] == 127) return true;                                  // loopback
  if (rip[0] == 10) return true;                                   // 10.0.0.0/8
  if (rip[0] == 172 && rip[1] >= 16 && rip[1] <= 31) return true;  // 172.16.0.0/12
  if (rip[0] == 192 && rip[1] == 168) return true;                 // 192.168.0.0/16 (incl. SoftAP 192.168.4.x)
  if (rip[0] == 169 && rip[1] == 254) return true;                 // link-local
  IPAddress apIp = WiFi.softAPIP();
  if (apIp != IPAddress(0, 0, 0, 0) && rip[0] == apIp[0] && rip[1] == apIp[1] && rip[2] == apIp[2]) {
    return true;
  }
  if (wifiConnected && localIP != IPAddress(0, 0, 0, 0) &&
      rip[0] == localIP[0] && rip[1] == localIP[1] && rip[2] == localIP[2]) {
    return true;
  }
  return false;
}

inline bool requireRemoteAuth() {
  if (isLocalHttpClient()) return true;
  if (mqttPass.length() == 0 ||
      !server.authenticate(mqttUser.length() > 0 ? mqttUser.c_str() : "admin", mqttPass.c_str())) {
    server.sendHeader("WWW-Authenticate", "Basic realm=\"JBD BMS\"");
    server.send(401, "application/json", jsonErr(STR_ERR_REMOTE_AUTH_REQUIRED));
    return false;
  }
  return true;
}

// ─── handleControl — GET /control?cmd=mos&state=0-3 ───────
inline void handleControl() {
  markWebActivity();
  sendCorsHeaders();
#if defined(FW_ROLE_REPEATER)
  server.send(400, "application/json", jsonErr(STR_ERR_REPEATER_NO_BMS));
  return;
#else
  String cmd = server.arg("cmd");
  if (cmd == "mos") {
    if (!requireRemoteAuth()) return;
    if (!isLocalHttpClient() && !mqttAllowMosfet) {
      server.send(403, "application/json", "{\"status\":\"error\",\"error\":\"disabled\"}");
      return;
    }
    int state = server.arg("state").toInt();
    if (state >= 0 && state <= 3) {
      MosfetExecResult mres;
      memset(&mres, 0, sizeof(mres));
      String errMsg = "";
#if defined(FW_ROLE_HUB)
      int n = server.hasArg("node") ? server.arg("node").toInt() : selectedHubNode;
      if (n < 1 || n > MESH_MAX_NODES) n = 1;
      bool ok = false;
      if (n == 1 && hubLocalBatEnabled) {
        ok = controlMOSFET((uint8_t)state, 0, &errMsg, &mres);
        if (hubNodes != nullptr && bmsSlots[0].connected) {
          hubNodes[0].fetStatus = mres.fetStatus;
          hubNodes[0].protectionStatus = mres.protectionStatus;
          hubNodes[0].lastSeenMs = millis();
        }
      } else {
        ok = sendMeshMosfetAndWait((uint8_t)n, (uint8_t)state, mres);
        if (!ok) errMsg = formatMosfetErrorMsg(mres);
      }
      sendMosfetResultJson(n, false, (uint8_t)state, ok, mres, errMsg);
#else
      int slot = parseSlotArg(selectedLocalSlot);
      bool ok = controlMOSFET((uint8_t)state, slot, &errMsg, &mres);
      sendMosfetResultJson(slot, true, (uint8_t)state, ok, mres, errMsg);
#endif
    } else {
      server.send(400, "application/json", "{\"status\":\"error\",\"error\":\"state must be 0-3\"}");
    }
  } else {
    server.send(400, "application/json", "{\"status\":\"error\",\"error\":\"unknown cmd\"}");
  }
#endif
}

// ─── BLE Scan / Connect / Disconnect ──────────────────────
inline void handleScan() {
  markWebActivity();
  sendCorsHeaders();
#if defined(FW_ROLE_REPEATER)
  server.send(200, "application/json", "{\"devices\":[]}");
  return;
#else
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
#endif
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
#if defined(FW_ROLE_REPEATER)
  server.send(400, "application/json", jsonErr(STR_ERR_REPEATER_NO_BMS));
  return;
#else
  StaticJsonDocument<320> doc;
  DeserializationError err = deserializeJson(doc, server.arg("plain"));
  if (err) {
    server.send(400, "application/json", jsonErr(STR_ERR_INVALID_JSON));
    return;
  }
  int slot = doc.containsKey("slot") ? doc["slot"].as<int>() : parseSlotArg(selectedLocalSlot);
  if (slot < 0 || slot >= MAX_LOCAL_BMS) {
    server.send(400, "application/json", jsonErr(STR_ERR_INVALID_SLOT));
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

  uint8_t prevNid = bmsSlots[slot].virtualNodeId;
  uint8_t nextNid = prevNid;
#if defined(FW_ROLE_NODE)
  if (doc.containsKey("virtualNodeId")) {
    int rawNid = doc["virtualNodeId"].as<int>();
    if (rawNid < 0 || rawNid > MESH_MAX_NODES) {
      server.send(400, "application/json", jsonErr(STR_ERR_BAD_VIRTUAL_ID));
      return;
    }
    nextNid = (uint8_t)rawNid;
    String vErr;
    if (!isVirtualNodeIdValid(slot, nextNid, vErr)) {
      server.send(400, "application/json", jsonErr(vErr));
      return;
    }
    if (nextNid >= 1 && nextNid != prevNid) {
      if (isHubReservedMaskFresh() && isNodeSlotReservedByOther(nextNid, slot)) {
        char errBuf[96];
        snprintf(errBuf, sizeof(errBuf), STR_ERR_NODE_ID_TAKEN_HUB_FMT, (unsigned)nextNid);
        server.send(409, "application/json", jsonErr(errBuf));
        return;
      }
    }
    bmsSlots[slot].virtualNodeId = nextNid;
  }
#endif

  if (connectToBMS(slot, mac, name)) {
    selectedLocalSlot = (uint8_t)slot;
#if defined(FW_ROLE_NODE)
    if (nextNid != prevNid) {
      if (prevNid >= 1) clearNodeOfflineSlotSelected(prevNid);
      if (nextNid >= 1) {
        if (!isHubReservedMaskFresh()) markNodeOfflineSlotSelected(nextNid);
        else clearNodeOfflineSlotSelected(nextNid);
      }
      nodeForceDeviceInfoNow = true;
    }
#endif
#if defined(FW_ROLE_HUB)
    markHubNodeKnown(1);
    if (bmsSlots[0].bmsName.length() > 0) {
      updateHubNodeBmsName(1, bmsSlots[0].bmsName.c_str());
    }
#endif
    StaticJsonDocument<320> resp;
    resp["status"] = "connected";
    resp["slot"] = slot;
    resp["mac"] = mac;
    resp["name"] = name;
    resp["bmsName"] = sanitizeJsonString(bmsSlots[slot].bmsName);
    resp["virtualNodeId"] = bmsSlots[slot].virtualNodeId;
    String res;
    serializeJson(resp, res);
    server.send(200, "application/json", res);
  } else {
    bmsSlots[slot].virtualNodeId = prevNid;
    server.send(400, "application/json", "{\"status\":\"failed\"}");
  }
#endif
}

inline void handleApiBmsSlot() {
  markWebActivity();
  sendCorsHeaders();
  if (server.method() == HTTP_OPTIONS) { server.send(204); return; }
#if defined(FW_ROLE_REPEATER)
  server.send(400, "application/json", jsonErr(STR_ERR_REPEATER_NO_BMS));
  return;
#else
  StaticJsonDocument<320> doc;
  if (deserializeJson(doc, server.arg("plain"))) {
    server.send(400, "application/json", jsonErr(STR_ERR_INVALID_JSON));
    return;
  }
  int slot = doc.containsKey("slot") ? doc["slot"].as<int>() : parseSlotArg(selectedLocalSlot);
  if (slot < 0 || slot >= MAX_LOCAL_BMS) {
    server.send(400, "application/json", jsonErr(STR_ERR_INVALID_SLOT));
    return;
  }
  BmsSlot& sl = bmsSlots[slot];
  uint8_t newNid = sl.virtualNodeId;
  String newName = doc.containsKey("name") ? doc["name"].as<String>() : sl.name;
  newName.trim();
  if (newName.length() > 23) newName = newName.substring(0, 23);

  if (doc.containsKey("virtualNodeId")) {
    int rawNid = doc["virtualNodeId"].as<int>();
    if (rawNid < 0 || rawNid > MESH_MAX_NODES) {
      server.send(400, "application/json", jsonErr(STR_ERR_BAD_VIRTUAL_ID));
      return;
    }
    newNid = (uint8_t)rawNid;
    String vErr;
    if (!isVirtualNodeIdValid(slot, newNid, vErr)) {
      server.send(400, "application/json", jsonErr(vErr));
      return;
    }
#if defined(FW_ROLE_NODE)
    if (newNid >= 1 && newNid != sl.virtualNodeId) {
      if (isHubReservedMaskFresh() && isNodeSlotReservedByOther(newNid, slot)) {
        char errBuf[96];
        snprintf(errBuf, sizeof(errBuf), STR_ERR_NODE_ID_TAKEN_HUB_FMT, (unsigned)newNid);
        server.send(409, "application/json", jsonErr(errBuf));
        return;
      }
    }
#endif
  }

#if defined(FW_ROLE_NODE)
  uint8_t oldSlotNid = sl.virtualNodeId;
#endif
  if (!saveBMSConfig(slot, sl.mac, newName, newNid, sl.addrType)) {
    server.send(500, "application/json", "{\"status\":\"error\",\"message\":\"NVS save failed\"}");
    return;
  }
#if defined(FW_ROLE_NODE)
  if (doc.containsKey("virtualNodeId") && newNid != oldSlotNid) {
    if (oldSlotNid >= 1) clearNodeOfflineSlotSelected(oldSlotNid);
    if (newNid >= 1) {
      if (!isHubReservedMaskFresh()) markNodeOfflineSlotSelected(newNid);
      else clearNodeOfflineSlotSelected(newNid);
    }
    nodeForceDeviceInfoNow = true;
  }
#endif
  if (doc.containsKey("limitA")) {
    int rawLimit = doc["limitA"].as<int>();
    if (rawLimit < 0) rawLimit = 0;
    if (rawLimit > 2000) rawLimit = 2000;
    saveBMSLimit(slot, (uint16_t)rawLimit);
  }

  StaticJsonDocument<256> resp;
  resp["status"] = "ok";
  resp["slot"] = slot;
  resp["mac"] = sl.mac;
  resp["name"] = sl.name;
  resp["virtualNodeId"] = sl.virtualNodeId;
  resp["limitA"] = sl.limitA;
  resp["loadState"] = sl.loadState;
  String res;
  serializeJson(resp, res);
  server.send(200, "application/json", res);
#endif
}

inline void handleDisconnect() {
  markWebActivity();
  sendCorsHeaders();
#if !defined(FW_ROLE_REPEATER)
  int slot = parseSlotArg(selectedLocalSlot);
  disconnectBMS(slot);
  server.send(200, "application/json", "{\"status\":\"disconnected\",\"slot\":" + String(slot) + "}");
#else
  server.send(200, "application/json", "{\"status\":\"disconnected\"}");
#endif
}

inline void handleResetBMS() {
  markWebActivity();
  sendCorsHeaders();
#if !defined(FW_ROLE_REPEATER)
  int slot = parseSlotArg(selectedLocalSlot);
  disconnectBMS(slot);
  resetBMSConfig(slot);
#if defined(FW_ROLE_NODE)
  nodeForceDeviceInfoNow = true;
#endif
  server.send(200, "application/json", "{\"status\":\"ok\",\"slot\":" + String(slot) + ",\"message\":\"BMS config reset\"}");
#else
  server.send(200, "application/json", "{\"status\":\"ok\",\"message\":\"BMS config reset\"}");
#endif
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
  bool clearPass = doc.containsKey("clearPass") && doc["clearPass"].as<bool>();
  ssid.trim();

  if (ssid.length() == 0) {
    server.send(400, "application/json", "{\"status\":\"error\",\"message\":\"SSID is required\"}");
    return;
  }

  if (saveWiFiConfig(ssid, password, clearPass)) {
    if (doc.containsKey("wifiTxPower") || doc.containsKey("txPower")) {
      int tp = doc.containsKey("wifiTxPower") ? doc["wifiTxPower"].as<int>() : doc["txPower"].as<int>();
      if (tp < 0 || tp > 2) tp = 0;
      saveWifiTxPower((uint8_t)tp);
    }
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
  bool clearPass = doc.containsKey("clearPass") && doc["clearPass"].as<bool>();
  ssid.trim();

  if (ssid.length() == 0) {
    server.send(400, "application/json", "{\"status\":\"error\",\"message\":\"SSID is required\"}");
    return;
  }

  if (saveWiFiConfig(ssid, password, clearPass)) {
    if (doc.containsKey("wifiTxPower") || doc.containsKey("txPower")) {
      int tp = doc.containsKey("wifiTxPower") ? doc["wifiTxPower"].as<int>() : doc["txPower"].as<int>();
      if (tp < 0 || tp > 2) tp = 0;
      saveWifiTxPower((uint8_t)tp);
    }
    server.send(200, "application/json", "{\"status\":\"ok\",\"message\":\"WiFi saved successfully\"}");
  } else {
    server.send(500, "application/json", "{\"status\":\"error\",\"message\":\"Failed to save WiFi config\"}");
  }
}

inline void handleApiWifiTxPower() {
  markWebActivity();
  sendCorsHeaders();
  if (server.method() == HTTP_OPTIONS) { server.send(204); return; }

  int mode = -1;
  if (server.hasArg("plain") && server.arg("plain").length() > 0) {
    StaticJsonDocument<128> doc;
    if (deserializeJson(doc, server.arg("plain"))) {
      server.send(400, "application/json", jsonErr(STR_ERR_INVALID_JSON));
      return;
    }
    if (doc.containsKey("wifiTxPower")) mode = doc["wifiTxPower"].as<int>();
    else if (doc.containsKey("txPower")) mode = doc["txPower"].as<int>();
  } else if (server.hasArg("txPower")) {
    mode = server.arg("txPower").toInt();
  }

  if (mode < 0 || mode > 2) {
    server.send(400, "application/json", jsonErr(STR_ERR_INVALID_JSON));
    return;
  }

  if (!saveWifiTxPower((uint8_t)mode)) {
    server.send(500, "application/json", "{\"error\":\"Failed to save TX power\"}");
    return;
  }

  StaticJsonDocument<128> resp;
  resp["status"] = "ok";
  resp["wifiTxPower"] = wifiTxPowerMode;
  String out;
  serializeJson(resp, out);
  server.send(200, "application/json", out);
}

inline void handleBalance() {
  markWebActivity();
  sendCorsHeaders();
  int state = server.arg("state").toInt();
  server.send(200, "text/plain; charset=utf-8", state ? STR_BAL_ON : STR_BAL_OFF);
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
  doc["roleCode"] = FW_ROLE_CODE;
  doc["lang"] = STR_LANG_CODE;
  doc["version"] = FW_VERSION;
  doc["node_id"] = nodeId;
  doc["channel"] = hubChannel;
  doc["mac_address"] = WiFi.macAddress();
  doc["flash_size_mb"] = ESP.getFlashChipSize() / 1024 / 1024;
  doc["psram_size"] = ESP.getPsramSize();
  doc["psram_free"] = ESP.getFreePsram();
  doc["heap_free"] = ESP.getFreeHeap();
  doc["heap_min_free"] = ESP.getMinFreeHeap();
  doc["heap_max_alloc"] = ESP.getMaxAllocHeap();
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
  if (server.hasArg("role") && server.arg("role").toInt() != (int)deviceRole) {
    server.send(400, "application/json", jsonErr(STR_ERR_ROLE_LOCKED));
    return;
  }
  if (server.hasArg("plain") && server.arg("plain").length() > 0) {
    StaticJsonDocument<256> doc;
    if (!deserializeJson(doc, server.arg("plain"))) {
      if (doc.containsKey("role") && doc["role"].as<int>() != (int)deviceRole) {
        server.send(400, "application/json", jsonErr(STR_ERR_ROLE_LOCKED));
        return;
      }
    }
  }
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
inline bool otaUploadOk = false;
inline String otaErrorMsg = "";
inline size_t otaFullSize = 0;

inline void handleApiOtaStatus() {
  markWebActivity();
  sendCorsHeaders();
  if (server.method() == HTTP_OPTIONS) { server.send(204); return; }

  StaticJsonDocument<512> doc;
  doc["target"] = otaStatusTarget.length() > 0 ? otaStatusTarget : ((deviceRole == ROLE_WIFI_HUB) ? String("hub") : String("node"));
  doc["nodeId"] = (otaStatusNodeId > 0) ? otaStatusNodeId : ((deviceRole == ROLE_WIFI_HUB) ? 1 : nodeId);
  doc["phase"] = otaStatusPhase;
  doc["progress"] = otaStatusProgress;
  doc["bytesDone"] = otaStatusBytesDone;
  doc["bytesTotal"] = otaStatusBytesTotal;
  doc["error"] = otaStatusError;
  doc["ts"] = otaNowTs();
  doc["version"] = otaStatusVersion.length() > 0 ? otaStatusVersion : String(FW_VERSION);
  doc["fwVersion"] = FW_VERSION;
  doc["state"] = mqttOtaState;
  doc["percent"] = mqttOtaPercent;
  doc["message"] = mqttOtaMessage;
  doc["allowOta"] = mqttAllowOta;
  doc["allowMosfet"] = mqttAllowMosfet;
  doc["allowNodeDirectOta"] = mqttAllowNodeDirectOta;
#if defined(FW_ROLE_NODE)
  doc["otaMode"] = otaMode;
#endif

  String res;
  serializeJson(doc, res);
  server.send(200, "application/json", res);
}

inline void handleApiOtaConfig() {
  markWebActivity();
  sendCorsHeaders();
  if (server.method() == HTTP_OPTIONS) { server.send(204); return; }

  if (server.method() == HTTP_GET) {
    StaticJsonDocument<256> doc;
    doc["role"] = deviceRole;
    doc["otaMode"] = otaMode;
    doc["allowNodeDirectOta"] = mqttAllowNodeDirectOta;
    String res;
    serializeJson(doc, res);
    server.send(200, "application/json", res);
    return;
  }

  StaticJsonDocument<256> doc;
  if (deserializeJson(doc, server.arg("plain"))) {
    server.send(400, "application/json", jsonErr(STR_ERR_INVALID_JSON));
    return;
  }
#if defined(FW_ROLE_NODE)
  if (doc.containsKey("otaMode")) {
    int m = -1;
    if (doc["otaMode"].is<const char*>()) {
      String s = doc["otaMode"].as<String>();
      s.trim();
      if (s == "auto") m = OTA_MODE_AUTO;
      else if (s == "direct-only") m = OTA_MODE_DIRECT_ONLY;
      else if (s == "mesh-only") m = OTA_MODE_MESH_ONLY;
    } else {
      m = doc["otaMode"].as<int>();
    }
    if (m < 0 || m > 2) {
      server.send(400, "application/json", jsonErr("invalid_ota_mode"));
      return;
    }
    saveOtaDirectConfig((uint8_t)m);
  }
#elif defined(FW_ROLE_HUB) && !defined(BOARD_C3)
  if (doc.containsKey("allowNodeDirectOta")) {
    bool en = doc["allowNodeDirectOta"].as<bool>();
    saveMqttConfig(mqttEnabled, mqttHost, mqttPort, mqttUser, mqttPass, false,
                   mqttPrefix, mqttAllowMosfet, mqttAllowOta, mqttAllowEeprom,
                   false, "", true, en);
  }
#endif
  StaticJsonDocument<256> out;
  out["status"] = "ok";
  out["otaMode"] = otaMode;
  out["allowNodeDirectOta"] = mqttAllowNodeDirectOta;
  String res;
  serializeJson(out, res);
  server.send(200, "application/json", res);
}

inline void handleApiOtaMode() {
  markWebActivity();
  sendCorsHeaders();
  if (server.method() == HTTP_OPTIONS) { server.send(204); return; }

  if (server.method() == HTTP_GET) {
    StaticJsonDocument<128> doc;
    doc["mode"] = otaMode;
    String res;
    serializeJson(doc, res);
    server.send(200, "application/json", res);
    return;
  }

  StaticJsonDocument<128> doc;
  if (deserializeJson(doc, server.arg("plain")) || !doc.containsKey("mode") || !doc["mode"].is<int>()) {
    server.send(400, "application/json", jsonErr(STR_ERR_INVALID_JSON));
    return;
  }
  int m = doc["mode"].as<int>();
  if (m < OTA_MODE_AUTO || m > OTA_MODE_MESH_ONLY) {
    server.send(400, "application/json", jsonErr("invalid_ota_mode"));
    return;
  }
#if defined(FW_ROLE_NODE)
  saveOtaDirectConfig((uint8_t)m);
#endif
  StaticJsonDocument<128> out;
  out["status"] = "ok";
  out["mode"] = otaMode;
  String res;
  serializeJson(out, res);
  server.send(200, "application/json", res);
}

inline void handleUpdateUpload() {
  markWebActivity();
  HTTPUpload& upload = server.upload();
  const char* selfTarget = (deviceRole == ROLE_WIFI_HUB) ? "hub" : "node";
  const uint8_t selfNodeId = (deviceRole == ROLE_WIFI_HUB) ? 1 : nodeId;

  switch (upload.status) {
    case UPLOAD_FILE_START:
      otaInProgress = false;
      otaUploadOk = false;
      otaErrorMsg = "";
      otaFullSize = server.header("Content-Length").toInt();
      Serial.printf("[OTA] Start: %s (Content-Length=%u)\n",
                    safeCStr(upload.filename.c_str(), "firmware.bin"), (unsigned)otaFullSize);
      if (otaFullSize > 2000000UL) {
        otaErrorMsg = STR_OTA_FILE_TOO_LARGE;
        otaSetUnifiedState(selfTarget, selfNodeId, "error", 0, 0, (uint32_t)otaFullSize, "invalid_firmware_size");
        diagLogEvent(DIAG_EVT_OTA, DIAG_LVL_ERR, "HTTP OTA too large");
        Serial.printf("[OTA] Rejected oversized image: %u bytes\n", (unsigned)otaFullSize);
        break;
      }
#if !defined(FW_ROLE_REPEATER)
      stopBleProvisioning();
#endif
      otaUpdateStart();
      if (!Update.begin(UPDATE_SIZE_UNKNOWN)) {
        otaErrorMsg = Update.errorString();
        Update.abort();
        otaSetUnifiedState(selfTarget, selfNodeId, "error", 0, 0, (uint32_t)otaFullSize, "flash_write_error");
        diagLogEvent(DIAG_EVT_OTA, DIAG_LVL_ERR, "HTTP OTA begin err");
        Serial.printf("[OTA] Begin failed: %s\n", safeCStr(otaErrorMsg.c_str(), "unknown"));
#if !defined(FW_ROLE_REPEATER)
        resumeBleProvisioning();
#endif
      } else {
        otaInProgress = true;
        otaSetUnifiedState(selfTarget, selfNodeId, "flashing", 0, 0, (uint32_t)otaFullSize, "");
        diagLogEvent(DIAG_EVT_OTA, DIAG_LVL_INFO, "HTTP OTA start");
      }
      break;

    case UPLOAD_FILE_WRITE:
      if (!otaInProgress) break;
      if (Update.write(upload.buf, upload.currentSize) != upload.currentSize) {
        otaErrorMsg = Update.errorString();
        Update.abort();
        otaInProgress = false;
        otaSetUnifiedState(selfTarget, selfNodeId, "error", otaStatusProgress, (uint32_t)upload.totalSize, (uint32_t)otaFullSize, "flash_write_error");
        diagLogEvent(DIAG_EVT_OTA, DIAG_LVL_ERR, "HTTP OTA write err");
        Serial.printf("[OTA] Write failed: %s\n", safeCStr(otaErrorMsg.c_str(), "unknown"));
#if !defined(FW_ROLE_REPEATER)
        resumeBleProvisioning();
#endif
        break;
      }
      if (otaFullSize > 0) {
        size_t pctVal = (upload.totalSize * 100) / otaFullSize;
        if (pctVal > 100) pctVal = 100;
        otaUpdateProgress((int)pctVal);
        otaSetUnifiedState(selfTarget, selfNodeId, "flashing", (uint8_t)pctVal, (uint32_t)upload.totalSize, (uint32_t)otaFullSize, "");
      } else {
        otaSetUnifiedState(selfTarget, selfNodeId, "flashing", otaStatusProgress, (uint32_t)upload.totalSize, 0, "");
      }
      break;

    case UPLOAD_FILE_END:
      if (!otaInProgress) break;
      if (Update.end(true)) {
        otaUploadOk = true;
        otaUpdateProgress(100);
        otaUpdateComplete();
        uint32_t finTotal = (uint32_t)(otaFullSize > 0 ? otaFullSize : upload.totalSize);
        otaSetUnifiedState(selfTarget, selfNodeId, "rebooting", 100, (uint32_t)upload.totalSize, finTotal, "");
        diagLogEvent(DIAG_EVT_OTA, DIAG_LVL_INFO, "HTTP OTA success");
        Serial.printf("[OTA] End OK (%u bytes)\n", (unsigned)upload.totalSize);
      } else {
        otaErrorMsg = Update.errorString();
        Update.abort();
        otaSetUnifiedState(selfTarget, selfNodeId, "error", otaStatusProgress, (uint32_t)upload.totalSize, (uint32_t)otaFullSize, "flash_write_error");
        diagLogEvent(DIAG_EVT_OTA, DIAG_LVL_ERR, "HTTP OTA end err");
        Serial.printf("[OTA] End failed: %s\n", safeCStr(otaErrorMsg.c_str(), "unknown"));
#if !defined(FW_ROLE_REPEATER)
        resumeBleProvisioning();
#endif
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
      otaSetUnifiedState(selfTarget, selfNodeId, "error", otaStatusProgress, otaStatusBytesDone, otaStatusBytesTotal, "ota_aborted");
      diagLogEvent(DIAG_EVT_OTA, DIAG_LVL_WARN, "HTTP OTA aborted");
      Serial.println("[OTA] Upload aborted");
#if !defined(FW_ROLE_REPEATER)
      resumeBleProvisioning();
#endif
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
    safeYieldDelay(500);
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

#if !defined(FW_ROLE_REPEATER)
// ─── EEPROM JSON <-> 54-Register Array Helpers ────────────
inline void eepromRegsToJson(const uint16_t regs[MESH_EEPROM_REGS], const uint16_t errs[MESH_ERROR_CNTS], JsonDocument& doc) {
  auto tempC = [](uint16_t raw) -> float {
    return round(((raw - 2731) / 10.0f) * 10.0f) / 10.0f;
  };
  doc["design_cap"]    = regs[0];
  doc["design_cap_mah"]= (uint32_t)regs[0] * 10;
  doc["cycle_cap"]     = regs[1];
  doc["cycle_cap_mah"] = (uint32_t)regs[1] * 10;
  doc["full_voltage"]  = regs[2];
  doc["end_of_voltage"]= regs[3];
  doc["dsg_rate"]      = regs[4];
  doc["mfg_date"]      = regs[5];
  doc["mfg_year"]      = 2000 + ((regs[5] >> 9) & 0x7F);
  doc["mfg_month"]     = ((regs[5] >> 5) & 0x0F) + 1;
  doc["mfg_day"]       = regs[5] & 0x1F;
  char dateBuf[16];
  snprintf(dateBuf, sizeof(dateBuf), "%04d-%02d-%02d",
           2000 + ((regs[5] >> 9) & 0x7F),
           ((regs[5] >> 5) & 0x0F) + 1,
           regs[5] & 0x1F);
  doc["mfg_date_str"]  = String(dateBuf);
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
  doc["povp_mv"]       = (uint32_t)regs[16] * 10;
  doc["povp_rel"]      = regs[17];
  doc["povp_rel_mv"]   = (uint32_t)regs[17] * 10;
  doc["puvp"]          = regs[18];
  doc["puvp_mv"]       = (uint32_t)regs[18] * 10;
  doc["puvp_rel"]      = regs[19];
  doc["puvp_rel_mv"]   = (uint32_t)regs[19] * 10;
  doc["covp"]          = regs[20];
  doc["covp_rel"]      = regs[21];
  doc["cuvp"]          = regs[22];
  doc["cuvp_rel"]      = regs[23];

  doc["chgoc"]         = regs[24];
  doc["chgoc_ma"]      = (uint32_t)regs[24] * 10;
  doc["dsgoc"]         = (int16_t)regs[25];
  doc["dsgoc_ma"]      = (int32_t)(int16_t)regs[25] * 10;
  doc["bal_start"]     = regs[26];
  doc["bal_window"]    = regs[27];
  doc["shunt_res"]     = regs[28];
  doc["shunt_res_mohm"]= regs[28] * 0.1f;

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
  if (doc.containsKey("dsgoc")) {
    int32_t dsgVal = doc["dsgoc"].as<int32_t>();
    regs[25] = (uint16_t)(int16_t)dsgVal;
    writeMask |= (1ULL << 25);
  }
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
  uint16_t covp = doc.containsKey("covp") ? (uint16_t)doc["covp"].as<int>() : 0;
  uint16_t cuvp = doc.containsKey("cuvp") ? (uint16_t)doc["cuvp"].as<int>() : 0;
  uint16_t full_v = doc.containsKey("full_voltage") ? (uint16_t)doc["full_voltage"].as<int>() : 0;
  uint16_t end_v = doc.containsKey("end_of_voltage") ? (uint16_t)doc["end_of_voltage"].as<int>() : 0;
  uint32_t chgoc = doc.containsKey("chgoc") ? (uint32_t)doc["chgoc"].as<int>() : 0;
  int32_t dsgoc = doc.containsKey("dsgoc") ? doc["dsgoc"].as<int32_t>() : 0;

  if (covp > 0 && (covp < 2000 || covp > 4500)) {
    outError = "Помилка: напруга COVP виходить за безпечні межі (2000–4500 мВ)";
    return false;
  }
  if (cuvp > 0 && (cuvp < 2000 || cuvp > 4500)) {
    outError = "Помилка: напруга CUVP виходить за безпечні межі (2000–4500 мВ)";
    return false;
  }
  if (covp > 0 && cuvp > 0 && covp <= cuvp) {
    outError = "Помилка: перенапруга (COVP) має бути строго більшою за недонапругу (CUVP)";
    return false;
  }
  if (full_v > 0 && end_v > 0 && full_v <= end_v) {
    outError = "Помилка: напруга повного заряду (full_voltage) має бути більшою за напругу кінця розряду (end_of_voltage)";
    return false;
  }
  if (chgoc > 100000) {
    outError = "Помилка: струм заряду перевищує безпечний ліміт 1000 А";
    return false;
  }
  if (abs(dsgoc) > 100000) {
    outError = "Помилка: струм розряду перевищує безпечний ліміт 1000 А";
    return false;
  }
  if (doc.containsKey("cell_cnt")) {
    uint8_t cell_cnt = doc["cell_cnt"];
    if (cell_cnt < 3 || cell_cnt > 32) {
      outError = "Помилка: кількість комірок має бути від 3 до 32";
      return false;
    }
  }
  return true;
}

inline int eepromErrorHttpStatus(uint8_t st, bool isLocal) {
  if (st == 1) return isLocal ? 400 : 502;
  if (st == 4 || st == 5) return 503;
  if (st == 255) return 504;
  return 500;
}

inline const char* eepromErrorMsg(uint8_t st) {
  switch (st) {
    case 1:   return STR_ERR_NO_BMS;
    case 2:   return STR_ERR_FACTORY_MODE;
    case 3:   return STR_ERR_WRITE_LOCKED;
    case 4:   return STR_ERR_RADIO_BUSY;
    case 5:   return STR_ERR_NODE_OFFLINE_EEPROM;
    default:  return STR_ERR_NODE_TIMEOUT;
  }
}
#endif

// ─── handleBMSGetEEPROM — GET /api/bms/eeprom?node=X ──────
inline void handleBMSGetEEPROM() {
  markWebActivity();
  sendCorsHeaders();

#if defined(FW_ROLE_REPEATER)
  server.send(400, "application/json", jsonErr(STR_ERR_REPEATER_NO_BMS));
  return;
#elif defined(FW_ROLE_HUB)
  int n = server.hasArg("node") ? server.arg("node").toInt() : selectedHubNode;
  if (n < 1 || n > MESH_MAX_NODES) n = 1;
  uint16_t regs[MESH_EEPROM_REGS] = {0};
  uint16_t errs[MESH_ERROR_CNTS] = {0};
  uint8_t status = 0;

  if (n == 1) {
    if (!bmsSlots[0].connected) {
      server.send(400, "application/json", jsonErr(STR_ERR_NO_BMS));
      return;
    }
    if (!readLocalEeprom(0, 1, regs, errs, status)) {
      server.send(eepromErrorHttpStatus(status, true), "application/json", jsonErr(eepromErrorMsg(status)));
      return;
    }
    updateHubNodeEepromFromRegs(1, regs, ~0ULL);
  } else {
    if (!sendMeshEepromReadAndWait((uint8_t)n, regs, errs, status)) {
      server.send(eepromErrorHttpStatus(status, false), "application/json", jsonErr(eepromErrorMsg(status)));
      return;
    }
  }

  StaticJsonDocument<3072> doc;
  doc["node"] = n;
  eepromRegsToJson(regs, errs, doc);
  if (n == 1) {
    if (bmsSlots[0].data.manufacturer.length() == 0) readBmsStringReg(REG_MANUFACTURER, 0);
    if (bmsSlots[0].data.barcode.length() == 0) readBmsStringReg(REG_BARCODE, 0);
    doc["manufacturer"] = sanitizeJsonString(bmsSlots[0].data.manufacturer);
    doc["device_name"] = sanitizeJsonString(bmsSlots[0].data.hardwareVersion.length() > 0 ? bmsSlots[0].data.hardwareVersion : bmsSlots[0].bmsName);
    doc["barcode"] = sanitizeJsonString(bmsSlots[0].data.barcode);
  } else {
    HubNodeState& rSt = hubNodes[n - 1];
    doc["manufacturer"] = "";
    doc["device_name"] = sanitizeJsonString(String(rSt.bmsName[0] ? rSt.bmsName : rSt.name));
    doc["barcode"] = "";
  }
  String response;
  serializeJson(doc, response);
  server.send(200, "application/json", response);
#else
  int slot = parseSlotArg(selectedLocalSlot);
  if (!server.hasArg("slot") && server.hasArg("node")) {
    int match = findSlotByVirtualNodeId((uint8_t)server.arg("node").toInt());
    if (match >= 0) slot = match;
  }
  BmsSlot& sl = bmsSlots[slot];
  if (!sl.connected) {
    server.send(400, "application/json", jsonErr(STR_ERR_NO_BMS));
    return;
  }

  uint16_t regs[MESH_EEPROM_REGS] = {0};
  uint16_t errs[MESH_ERROR_CNTS] = {0};
  uint8_t status = 0;
  int logN = (sl.virtualNodeId >= 2) ? (int)sl.virtualNodeId : (int)nodeId;
  if (!readLocalEeprom(slot, logN, regs, errs, status)) {
    server.send(eepromErrorHttpStatus(status, true), "application/json", jsonErr(eepromErrorMsg(status)));
    return;
  }

  StaticJsonDocument<3072> doc;
  doc["slot"] = slot;
  doc["node"] = sl.virtualNodeId >= 2 ? sl.virtualNodeId : nodeId;
  eepromRegsToJson(regs, errs, doc);
  if (sl.data.manufacturer.length() == 0) readBmsStringReg(REG_MANUFACTURER, slot);
  if (sl.data.barcode.length() == 0) readBmsStringReg(REG_BARCODE, slot);
  doc["manufacturer"] = sanitizeJsonString(sl.data.manufacturer);
  doc["device_name"] = sanitizeJsonString(sl.data.hardwareVersion.length() > 0 ? sl.data.hardwareVersion : sl.bmsName);
  doc["barcode"] = sanitizeJsonString(sl.data.barcode);
  String response;
  serializeJson(doc, response);
  server.send(200, "application/json", response);
#endif
}

// ─── handleBMSPostEEPROM — POST /api/bms/eeprom?node=X ────
inline void handleBMSPostEEPROM() {
  markWebActivity();
  sendCorsHeaders();
  if (server.method() == HTTP_OPTIONS) { server.send(204); return; }

#if defined(FW_ROLE_REPEATER)
  server.send(400, "application/json", jsonErr(STR_ERR_REPEATER_NO_BMS));
  return;
#else
  if (!server.hasArg("plain")) {
    server.send(400, "application/json", jsonErr(STR_ERR_MISSING_BODY));
    return;
  }

  StaticJsonDocument<3072> doc;
  if (deserializeJson(doc, server.arg("plain"))) {
    server.send(400, "application/json", jsonErr(STR_ERR_INVALID_JSON));
    return;
  }

  String validationErr;
  if (!validateEepromJson(doc, validationErr)) {
    server.send(400, "application/json", jsonErr(validationErr));
    return;
  }

  String writeRateErr;
  if (!canWriteBms(writeRateErr)) {
    server.send(429, "application/json", jsonErr(writeRateErr.c_str()));
    return;
  }

  bool partialDelay =
    (doc.containsKey("chgot_delay") != doc.containsKey("chgut_delay")) ||
    (doc.containsKey("dsgot_delay") != doc.containsKey("dsgut_delay")) ||
    (doc.containsKey("povp_delay")  != doc.containsKey("puvp_delay"))  ||
    (doc.containsKey("covp_delay")  != doc.containsKey("cuvp_delay"))  ||
    (doc.containsKey("chgoc_delay") != doc.containsKey("chgoc_rel"))   ||
    (doc.containsKey("dsgoc_delay") != doc.containsKey("dsgoc_rel"));

#if defined(FW_ROLE_HUB)
  int n = server.hasArg("node") ? server.arg("node").toInt() : selectedHubNode;
  if (n < 1 || n > MESH_MAX_NODES) n = 1;

  uint16_t regs[MESH_EEPROM_REGS] = {0};
  uint16_t errs[MESH_ERROR_CNTS] = {0};
  uint64_t writeMask = 0;

  if (n == 1) {
    if (!bmsSlots[0].connected) {
      server.send(400, "application/json", jsonErr(STR_ERR_NO_BMS));
      return;
    }
    if (partialDelay) {
      uint8_t rSt = 0;
      if (!readLocalEepromPackedDelays(0, regs, rSt)) {
        server.send(eepromErrorHttpStatus(rSt, true), "application/json", jsonErr(eepromErrorMsg(rSt)));
        return;
      }
    }
    jsonToEepromRegs(doc, regs, writeMask);
    uint8_t status = 0;
    if (!writeLocalEeprom(0, 1, regs, writeMask, status)) {
      server.send(eepromErrorHttpStatus(status, true), "application/json", jsonErr(eepromErrorMsg(status)));
      return;
    }
    updateHubNodeEepromFromRegs(1, regs, writeMask);
    if (doc.containsKey("manufacturer") || doc.containsKey("device_name") || doc.containsKey("barcode")) {
      enterFactoryMode(0);
      if (doc.containsKey("manufacturer")) {
        writeBmsStringReg(REG_MANUFACTURER, doc["manufacturer"].as<String>(), 0);
        safeYieldDelay(40);
      }
      if (doc.containsKey("device_name")) {
        writeBmsStringReg(REG_DEVICE_NAME, doc["device_name"].as<String>(), 0);
        safeYieldDelay(40);
      }
      if (doc.containsKey("barcode")) {
        writeBmsStringReg(REG_BARCODE, doc["barcode"].as<String>(), 0);
        safeYieldDelay(40);
      }
      exitFactoryModeSave(0);
    }
  } else {
    if (partialDelay) {
      uint8_t rSt = 0;
      if (!sendMeshEepromReadAndWait((uint8_t)n, regs, errs, rSt)) {
        server.send(eepromErrorHttpStatus(rSt, false), "application/json", jsonErr(eepromErrorMsg(rSt)));
        return;
      }
    }
    jsonToEepromRegs(doc, regs, writeMask);
    uint8_t status = 0;
    if (!sendMeshEepromWriteAndWait((uint8_t)n, regs, writeMask, status)) {
      server.send(eepromErrorHttpStatus(status, false), "application/json", jsonErr(eepromErrorMsg(status)));
      return;
    }
  }
  server.send(200, "application/json", "{\"status\":\"ok\",\"node\":" + String(n) + "}");
#else
  int slot = parseSlotArg(selectedLocalSlot);
  if (!server.hasArg("slot") && server.hasArg("node")) {
    int match = findSlotByVirtualNodeId((uint8_t)server.arg("node").toInt());
    if (match >= 0) slot = match;
  }
  BmsSlot& sl = bmsSlots[slot];
  if (!sl.connected) {
    server.send(400, "application/json", jsonErr(STR_ERR_NO_BMS));
    return;
  }

  uint16_t regs[MESH_EEPROM_REGS] = {0};
  uint64_t writeMask = 0;
  if (partialDelay) {
    uint8_t rSt = 0;
    if (!readLocalEepromPackedDelays(slot, regs, rSt)) {
      server.send(eepromErrorHttpStatus(rSt, true), "application/json", jsonErr(eepromErrorMsg(rSt)));
      return;
    }
  }
  jsonToEepromRegs(doc, regs, writeMask);

  uint8_t status = 0;
  int logN = (sl.virtualNodeId >= 2) ? (int)sl.virtualNodeId : (int)nodeId;
  if (!writeLocalEeprom(slot, logN, regs, writeMask, status)) {
    server.send(eepromErrorHttpStatus(status, true), "application/json", jsonErr(eepromErrorMsg(status)));
    return;
  }
  if (doc.containsKey("manufacturer") || doc.containsKey("device_name") || doc.containsKey("barcode")) {
    enterFactoryMode(slot);
    if (doc.containsKey("manufacturer")) {
      writeBmsStringReg(REG_MANUFACTURER, doc["manufacturer"].as<String>(), slot);
      safeYieldDelay(40);
    }
    if (doc.containsKey("device_name")) {
      writeBmsStringReg(REG_DEVICE_NAME, doc["device_name"].as<String>(), slot);
      safeYieldDelay(40);
    }
    if (doc.containsKey("barcode")) {
      writeBmsStringReg(REG_BARCODE, doc["barcode"].as<String>(), slot);
      safeYieldDelay(40);
    }
    exitFactoryModeSave(slot);
  }
  server.send(200, "application/json", "{\"status\":\"ok\",\"slot\":" + String(slot) + "}");
#endif
#endif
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

#if defined(FW_ROLE_REPEATER)
  server.send(400, "application/json", jsonErr(STR_ERR_REPEATER_NO_BMS));
  return;
#else
  if (!requireRemoteAuth()) return;
  if (!isLocalHttpClient() && !mqttAllowMosfet) {
    server.send(403, "application/json", "{\"status\":\"error\",\"error\":\"disabled\"}");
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
      server.send(400, "application/json", jsonErr(STR_ERR_INVALID_JSON));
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

  MosfetExecResult mres;
  memset(&mres, 0, sizeof(mres));
  String errMsg = "";

#if defined(FW_ROLE_HUB)
  int n = server.hasArg("node") ? server.arg("node").toInt() : selectedHubNode;
  if (n < 1 || n > MESH_MAX_NODES) n = 1;
  bool ok = false;
  if (n == 1 && hubLocalBatEnabled) {
    ok = controlMOSFET(mask, 0, &errMsg, &mres);
    if (hubNodes != nullptr && bmsSlots[0].connected) {
      hubNodes[0].fetStatus = mres.fetStatus;
      hubNodes[0].protectionStatus = mres.protectionStatus;
      hubNodes[0].lastSeenMs = millis();
    }
  } else {
    ok = sendMeshMosfetAndWait((uint8_t)n, mask, mres);
    if (!ok) errMsg = formatMosfetErrorMsg(mres);
  }
  sendMosfetResultJson(n, false, mask, ok, mres, errMsg);
#else
  int slot = parseSlotArg(selectedLocalSlot);
  if (!server.hasArg("slot") && server.hasArg("node")) {
    int match = findSlotByVirtualNodeId((uint8_t)server.arg("node").toInt());
    if (match >= 0) slot = match;
  }
  bool ok = controlMOSFET(mask, slot, &errMsg, &mres);
  sendMosfetResultJson(slot, true, mask, ok, mres, errMsg);
#endif
#endif
}

// ─── Diagnostics HTTP Endpoints (Collected only on demand) ─
inline void handleApiDiag() {
  markWebActivity();
  sendCorsHeaders();

  PSRAM_JSON_DOC(doc, 4096);
  doc["role"] = FW_ROLE_CODE;
  doc["board"] = FW_BOARD_CODE;
  doc["lang"] = STR_LANG_CODE;

  // 1. Chip & Firmware
  JsonObject chip = doc.createNestedObject("chip");
  chip["model"] = ESP.getChipModel();
  chip["revision"] = ESP.getChipRevision();
  chip["cores"] = ESP.getChipCores();
  chip["cpuFreqMhz"] = ESP.getCpuFreqMHz();
  chip["flashSize"] = ESP.getFlashChipSize();
  chip["flashSpeedMhz"] = ESP.getFlashChipSpeed() / 1000000UL;
#ifndef BOARD_C3
  chip["psramSize"] = psramFound() ? ESP.getPsramSize() : 0;
  chip["psramFree"] = psramFound() ? ESP.getFreePsram() : 0;
  chip["psramMinFree"] = psramFound() ? ESP.getMinFreePsram() : 0;
#else
  chip["psramSize"] = 0;
  chip["psramFree"] = 0;
  chip["psramMinFree"] = 0;
#endif
  chip["staMac"] = WiFi.macAddress();
  chip["apMac"] = WiFi.softAPmacAddress();
  float coreT = temperatureRead();
  if (isfinite(coreT) && coreT > -40.0f && coreT < 150.0f) {
    chip["tempAvail"] = true;
    chip["tempC"] = roundf(coreT * 10.0f) / 10.0f;
  } else {
    chip["tempAvail"] = false;
    chip["tempC"] = nullptr;
  }

  JsonObject fw = doc.createNestedObject("firmware");
  fw["version"] = FW_VERSION;
  fw["imageKey"] = FW_IMAGE_KEY;
  fw["buildDate"] = __DATE__;
  fw["buildTime"] = __TIME__;
  const esp_partition_t* running = esp_ota_get_running_partition();
  fw["otaSlot"] = (running && running->label[0]) ? running->label : "unknown";
  fw["otaOffset"] = running ? (uint32_t)running->address : 0UL;
  fw["otaSlotSize"] = running ? (uint32_t)running->size : 0UL;
  fw["appSize"] = ESP.getSketchSize();
  fw["freeOtaSpace"] = ESP.getFreeSketchSpace();

  // 2. Reboots & Stability
  JsonObject reb = doc.createNestedObject("reboots");
  reb["reasonCode"] = (int)diagResetReason;
  reb["reason"] = diagGetResetReasonKey();
  reb["brownout"] = (diagBrownoutThisBoot != 0);
  reb["bootCount"] = diagRtc.bootCount;
  reb["rtcValid"] = diagRtcPrevValid;
  reb["lastHour"] = diagGetResetsLastHour();
  reb["totalResets"] = diagGetTotalResets();
  reb["crashStreak"] = diagGetCrashStreak();
  reb["uptimeSec"] = (uint32_t)(esp_timer_get_time() / 1000000ULL);
  uint16_t boHourDiag = diagGetBrownoutsLastHour();
  reb["brownoutLastHour"] = boHourDiag;
  reb["brownoutAlert"] = (boHourDiag >= 2);
  reb["nvsPowerStable"] = diagIsPowerStableForNvs();

  // 3. Memory & NVS
  JsonObject mem = doc.createNestedObject("memory");
  mem["heapFreeInternal"] = (uint32_t)heap_caps_get_free_size(MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT);
  mem["heapTotalInternal"] = (uint32_t)heap_caps_get_total_size(MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT);
  mem["heapMinFreeInternal"] = (uint32_t)heap_caps_get_minimum_free_size(MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT);
  mem["largestBlockInternal"] = (uint32_t)heap_caps_get_largest_free_block(MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT);
  mem["heapMinFreeAll"] = (uint32_t)esp_get_minimum_free_heap_size();
#ifndef BOARD_C3
  mem["largestBlockPsram"] = psramFound() ? (uint32_t)heap_caps_get_largest_free_block(MALLOC_CAP_SPIRAM) : 0UL;
#else
  mem["largestBlockPsram"] = 0UL;
#endif
  mem["logBufBytes"] = (uint32_t)diagLogCap;
  mem["logBufPsram"] = diagLogIsPsram;

  nvs_stats_t nvsSt;
  memset(&nvsSt, 0, sizeof(nvsSt));
  esp_err_t nvsErr = nvs_get_stats("nvs", &nvsSt);
  mem["nvsOk"] = (nvsErr == ESP_OK);
  mem["nvsUsed"] = (uint32_t)nvsSt.used_entries;
  mem["nvsFree"] = (uint32_t)nvsSt.free_entries;
  mem["nvsTotal"] = (uint32_t)nvsSt.total_entries;

  // 4. Performance
  float loopAvg = 0.0f, loopMax = 0.0f;
  diagGetLoopStats60s(loopAvg, loopMax);
  JsonObject perf = doc.createNestedObject("perf");
  perf["loopAvgMs"] = roundf(loopAvg * 100.0f) / 100.0f;
  perf["loopMaxMs"] = roundf(loopMax * 100.0f) / 100.0f;
  perf["loopLastMs"] = roundf(((float)diagLastLoopUs / 1000.0f) * 100.0f) / 100.0f;
  perf["longLoopsOver500ms"] = diagLongLoopCount;
  perf["stackFreeBytes"] = (uint32_t)uxTaskGetStackHighWaterMark(NULL);

  // 5. Wi-Fi
  JsonObject wf = doc.createNestedObject("wifi");
  wifi_mode_t wMode = WiFi.getMode();
  wf["mode"] = (wMode == WIFI_AP_STA) ? "AP+STA" : (wMode == WIFI_STA) ? "STA" : (wMode == WIFI_AP) ? "AP" : "OFF";
  wf["staConnected"] = wifiConnected;
  wf["ssid"] = wifiConnected ? sanitizeJsonString(WiFi.SSID()) : sanitizeJsonString(wifiSSID);
  int curCh = wifiConnected ? WiFi.channel() : (int)hubChannel;
  wf["channel"] = curCh > 0 ? curCh : (int)hubChannel;
  wf["rssi"] = wifiConnected ? WiFi.RSSI() : 0;
  wf["ip"] = wifiConnected ? WiFi.localIP().toString() : "";
  wf["gateway"] = wifiConnected ? WiFi.gatewayIP().toString() : "";
  wf["dns"] = wifiConnected ? WiFi.dnsIP().toString() : "";
  wf["apActive"] = (wMode == WIFI_AP || wMode == WIFI_AP_STA);
  wf["apSsid"] = getRoleAPName();
  wf["apIp"] = WiFi.softAPIP().toString();
  wf["apClients"] = WiFi.softAPgetStationNum();
  wf["lastDiscCode"] = (uint8_t)diagWifiLastDiscReason;
  wf["lastDiscReason"] = diagWifiReasonText((uint8_t)diagWifiLastDiscReason);
  wf["reconnectCount"] = (uint32_t)diagWifiReconnectCount;
  wf["txPowerMode"] = wifiTxPowerMode;
  int8_t txPwr = 0;
  if (esp_wifi_get_max_tx_power(&txPwr) == ESP_OK) {
    wf["txPowerDbm"] = roundf(((float)txPwr * 0.25f) * 10.0f) / 10.0f;
  } else {
    wf["txPowerDbm"] = nullptr;
  }

  // 6. ESP-NOW
  JsonObject en = doc.createNestedObject("espnow");
  en["initialized"] = meshInitialized;
  en["channel"] = hubChannel;
  esp_now_peer_num_t pn;
  memset(&pn, 0, sizeof(pn));
  if (meshInitialized && esp_now_get_peer_num(&pn) == ESP_OK) {
    en["peerCount"] = pn.total_num;
  } else {
    en["peerCount"] = 0;
  }
  int discCnt = 0;
  for (int i = 0; i < MESH_DISCOVERY_MAX; i++) {
    if (discoveredPeers[i].used) discCnt++;
  }
  en["discoveredCount"] = discCnt;
  en["txAttempt"] = (uint32_t)diagEspnowTxAttempt;
  en["txSubmitFail"] = (uint32_t)diagEspnowTxSubmitFail;
  en["txOk"] = (uint32_t)diagEspnowTxCbOk;
  en["txFail"] = (uint32_t)diagEspnowTxCbFail;
  en["rxOk"] = (uint32_t)diagEspnowRxOk;
  en["rxDup"] = (uint32_t)diagEspnowRxDup;
  en["rxInvalid"] = (uint32_t)diagEspnowRxInvalid;
  unsigned long nowMs = millis();
  en["lastRxAgeMs"] = (espnowLastRxMs > 0) ? (long)(nowMs - espnowLastRxMs) : -1L;
#if defined(FW_ROLE_NODE)
  en["lastHubAckAgeMs"] = (diagNodeLastHubAckMs > 0) ? (long)(nowMs - diagNodeLastHubAckMs) : -1L;
#endif

  // 7. BLE (Node & Hub only)
#if !defined(FW_ROLE_REPEATER)
  JsonObject bl = doc.createNestedObject("ble");
  bl["initialized"] = NimBLEDevice::getInitialized();
  bl["scanning"] = isScanning;
  bl["provAdvertising"] = (provBleActive && NimBLEDevice::getInitialized());
  int connBleCnt = 0;
  JsonArray slArr = bl.createNestedArray("slots");
  for (int i = 0; i < MAX_LOCAL_BMS; i++) {
    BmsSlot& sl = bmsSlots[i];
    if (sl.connected) connBleCnt++;
    if (sl.connected && sl.pClient && sl.pClient->isConnected()) {
      sl.lastRssi = sl.pClient->getRssi();
    }
    JsonObject so = slArr.createNestedObject();
    so["slot"] = i;
    so["mac"] = sl.mac;
    so["name"] = sanitizeJsonString(sl.bmsName.length() > 0 ? sl.bmsName : sl.name);
    so["connected"] = sl.connected;
    so["rssi"] = sl.connected ? sl.lastRssi : 0;
    so["connAgeSec"] = (sl.connected && sl.connectedSinceMs > 0) ? (uint32_t)((nowMs - sl.connectedSinceMs) / 1000UL) : 0UL;
    so["reconnectCount"] = sl.reconnectCount;
    so["lastDiscCode"] = sl.lastDisconnectCode;
    so["lastDiscReason"] = sl.lastDisconnectReason;
    so["parseErrors"] = sl.parseErrorCount;
  }
  bl["connectedCount"] = connBleCnt;
#endif

  // 8. MQTT (Hub on S3 only)
#if defined(FW_ROLE_HUB) && !defined(BOARD_C3)
  JsonObject mq = doc.createNestedObject("mqtt");
  mq["enabled"] = mqttEnabled;
  mq["connected"] = mqttConnected;
  mq["host"] = sanitizeJsonString(mqttHost);
  mq["port"] = mqttPort;
  mq["rc"] = mqttLastState;
  mq["tlsErr"] = mqttLastTlsErr;
  mq["lastError"] = sanitizeJsonString(mqttLastError);
  mq["cmdSubChecked"] = mqttCmdSubProbeDone;
  mq["cmdSubPending"] = mqttCmdSubProbePending;
  mq["cmdSubscribed"] = mqttCmdSubscribed;
  mq["cmdSubRule"] = mqttCmdSubAclRule();
  mq["pubOk"] = diagMqttPubOk;
  mq["pubFail"] = diagMqttPubFail;
  mq["reconnectCount"] = diagMqttReconnectCount;
  unsigned long retryMs = 0;
  if (mqttEnabled && wifiConnected && !mqttConnected && lastMqttReconnectAttempt > 0) {
    unsigned long elapsed = nowMs - lastMqttReconnectAttempt;
    retryMs = (elapsed < 7000UL) ? (7000UL - elapsed) : 0UL;
  }
  mq["nextRetryMs"] = (uint32_t)retryMs;
  time_t nowEpoch = time(nullptr);
  bool ntpOk = (nowEpoch > NTP_MIN_VALID_EPOCH);
  mq["ntpSynced"] = ntpOk;
  if (ntpOk) {
    struct tm tmUtc;
    gmtime_r(&nowEpoch, &tmUtc);
    char iso[28];
    strftime(iso, sizeof(iso), "%Y-%m-%dT%H:%M:%SZ", &tmUtc);
    mq["utcIso"] = iso;
  } else {
    mq["utcIso"] = "";
  }
#endif

  // 9. Display State
  JsonObject dsp = doc.createNestedObject("display");
  dsp["supported"] = hwDisplaySupported();
  dsp["enabled"] = displayConfig.enabled;
  dsp["active"] = displayActive;
  dsp["detected"] = displayDetected;
  dsp["safeDisabled"] = displaySafeDisabled;
  dsp["bootFail"] = displayConfig.bootFail;
  dsp["reason"] = diagDisplayReason;

  String res;
  serializeJson(doc, res);
  server.send(200, "application/json", res);
}

inline void handleApiDiagEvents() {
  markWebActivity();
  sendCorsHeaders();

  DiagEventEntry* snap = (DiagEventEntry*)_jbdPsramAlloc(sizeof(DiagEventEntry) * DIAG_EVENT_CAP);
  if (!snap) {
    server.send(500, "application/json", jsonErr("out_of_memory"));
    return;
  }

  uint32_t curBoot = 1;
  uint16_t cnt = 0;
  uint16_t head = 0;
  bool prevValid = diagRtcPrevValid;

  portENTER_CRITICAL(&diagMux);
  curBoot = diagRtc.bootCount;
  cnt = diagRtc.count;
  if (cnt > DIAG_EVENT_CAP) cnt = DIAG_EVENT_CAP;
  head = diagRtc.head % DIAG_EVENT_CAP;
  for (uint16_t i = 0; i < cnt; i++) {
    // Copy newest -> oldest
    uint16_t idx = (uint16_t)((head + DIAG_EVENT_CAP - 1 - i) % DIAG_EVENT_CAP);
    snap[i] = diagRtc.entries[idx];
  }
  portEXIT_CRITICAL(&diagMux);

  PSRAM_JSON_DOC(doc, 8192);
  doc["currentBoot"] = curBoot;
  doc["rtcPrevValid"] = prevValid;
  doc["resetReason"] = diagGetResetReasonKey();
  doc["count"] = cnt;
  JsonArray arr = doc.createNestedArray("events");
  for (uint16_t i = 0; i < cnt; i++) {
    const DiagEventEntry& e = snap[i];
    JsonObject o = arr.createNestedObject();
    o["seq"] = e.seq;
    o["bootNum"] = e.bootNum;
    o["beforeLastReboot"] = (e.bootNum < curBoot);
    o["uptimeMs"] = e.uptimeMs;
    o["epoch"] = e.epoch;
    o["type"] = diagEventTypeName(e.type);
    o["level"] = e.level;
    const char* evtMsg = e.msg;
    if (strcmp(e.msg, "cfg_restored") == 0) evtMsg = STR_EVT_CFG_RESTORED;
    else if (strcmp(e.msg, "board_reset") == 0) evtMsg = STR_EVT_BOARD_RESET;
    else if (strcmp(e.msg, "download_mode") == 0) evtMsg = STR_EVT_DOWNLOAD_MODE;
    o["msg"] = evtMsg;
  }
  free(snap);

  String res;
  serializeJson(doc, res);
  server.send(200, "application/json", res);
}

inline void handleApiDiagLog() {
  markWebActivity();
  sendCorsHeaders();

  uint64_t since = 0ULL;
  if (server.hasArg("since")) {
    since = strtoull(server.arg("since").c_str(), nullptr, 10);
  }

  uint64_t nextSince = since;
  uint64_t oldestAvail = 0;
  bool dropped = false;
  String text;
  diagReadLogChunk(since, nextSince, oldestAvail, dropped, text, 3072);

  PSRAM_JSON_DOC(doc, 6144);
  doc["bootCount"] = diagRtc.bootCount;
  doc["capacity"] = (uint32_t)diagLogCap;
  doc["psram"] = diagLogIsPsram;
  doc["totalBytes"] = (uint64_t)diagLogTotalBytes;
  doc["oldestAvail"] = (uint64_t)oldestAvail;
  doc["nextSince"] = (uint64_t)nextSince;
  doc["dropped"] = dropped;
  doc["text"] = text;

  String res;
  serializeJson(doc, res);
  server.send(200, "application/json", res);
}

// ─── Full Board Reset to New State ────────────────────────
inline void handleApiBoardReset() {
  markWebActivity();
  sendCorsHeaders();
  if (server.method() == HTTP_OPTIONS) { server.send(204); return; }

  if (isAnyOtaActive()) {
    server.send(409, "application/json", jsonErr(STR_ERR_RESET_OTA_ACTIVE));
    return;
  }

  if (!server.hasArg("plain")) {
    server.send(400, "application/json", jsonErr(STR_ERR_MISSING_BODY));
    return;
  }

  StaticJsonDocument<256> doc;
  DeserializationError err = deserializeJson(doc, server.arg("plain"));
  if (err) {
    server.send(400, "application/json", jsonErr(STR_ERR_INVALID_JSON));
    return;
  }

  String confirmWord = doc["confirm"] | "";
  confirmWord.trim();
  bool validConfirm = (confirmWord == "RESET");
#if !defined(FW_LANG_EN)
  if (confirmWord == "СКИНУТИ") validConfirm = true;
#endif
  if (!validConfirm) {
    server.send(400, "application/json", jsonErr(STR_ERR_RESET_CONFIRM));
    return;
  }

  server.send(200, "application/json", "{\"status\":\"ok\",\"ok\":true,\"resetting\":true}");
  WiFiClient client = server.client();
  if (client) client.flush();
  safeYieldDelay(350);
  resetBoardToNew();
}

// ─── Reboot into ROM Download Mode (Local HTTP Only) ──────
inline void handleApiEnterDownloadMode() {
  markWebActivity();
  sendCorsHeaders();
  if (server.method() == HTTP_OPTIONS) { server.send(204); return; }

  if (isAnyOtaActive()) {
    server.send(409, "application/json", jsonErr(STR_ERR_DOWNLOAD_OTA_ACTIVE));
    return;
  }

  if (!server.hasArg("plain")) {
    server.send(400, "application/json", jsonErr(STR_ERR_MISSING_BODY));
    return;
  }

  StaticJsonDocument<256> doc;
  DeserializationError err = deserializeJson(doc, server.arg("plain"));
  if (err) {
    server.send(400, "application/json", jsonErr(STR_ERR_INVALID_JSON));
    return;
  }

  String confirmWord = doc["confirm"] | "";
  confirmWord.trim();
  if (confirmWord != "DOWNLOAD") {
    server.send(400, "application/json", jsonErr(STR_ERR_DOWNLOAD_CONFIRM));
    return;
  }

  diagLogEvent(DIAG_EVT_BOOT, DIAG_LVL_WARN, "download_mode");
  Serial.println("[Boot] Entering ROM download mode via /api/enter-download-mode");

  server.send(200, "application/json", "{\"status\":\"ok\",\"ok\":true,\"downloadMode\":true}");
  WiFiClient client = server.client();
  if (client) client.flush();
  safeYieldDelay(200);

  REG_WRITE(RTC_CNTL_OPTION1_REG, RTC_CNTL_FORCE_DOWNLOAD_BOOT);
  esp_restart();
}

// ─── initWebServer ────────────────────────────────────────
inline void initWebServer() {
  server.on("/",                HTTP_GET,     handleRoot);
  server.on("/",                HTTP_OPTIONS, handleOptions);
  server.on("/api/info",        HTTP_GET,     handleApiInfo);
  server.on("/api/info",        HTTP_OPTIONS, handleOptions);
  server.on("/api/display",     HTTP_GET,     handleApiDisplay);
  server.on("/api/display",     HTTP_POST,    handleApiDisplay);
  server.on("/api/display",     HTTP_OPTIONS, handleOptions);
  server.on("/api/espnow",      HTTP_GET,     handleApiEspnow);
  server.on("/api/espnow",      HTTP_OPTIONS, handleOptions);
  server.on("/api/espnow/scan", HTTP_POST,    handleApiEspnowScan);
  server.on("/api/espnow/scan", HTTP_OPTIONS, handleOptions);
  server.on("/data",            HTTP_GET,     handleData);
  server.on("/data",            HTTP_OPTIONS, handleOptions);
  server.on("/api/nodes",       HTTP_GET,     handleApiNodes);
  server.on("/api/nodes",       HTTP_OPTIONS, handleOptions);
  server.on("/api/nodes/forget", HTTP_POST,   handleApiNodesForget);
  server.on("/api/nodes/forget", HTTP_OPTIONS, handleOptions);
  server.on("/api/nodes/bind",   HTTP_POST,   handleApiNodesBind);
  server.on("/api/nodes/bind",   HTTP_OPTIONS, handleOptions);
  server.on("/api/nodes/unbind", HTTP_POST,   handleApiNodesUnbind);
  server.on("/api/nodes/unbind", HTTP_OPTIONS, handleOptions);
#if defined(FW_ROLE_NODE)
  server.on("/api/node/unbind", HTTP_POST, []() {
    markWebActivity();
    sendCorsHeaders();
    clearNodeHubBinding();
    server.send(200, "application/json", "{\"ok\":true,\"hubBound\":false}");
  });
  server.on("/api/node/unbind", HTTP_OPTIONS, handleOptions);
#endif
  server.on("/api/devices",        HTTP_GET,     handleApiDevices);
  server.on("/api/devices",        HTTP_OPTIONS, handleOptions);
  server.on("/api/devices/bind",   HTTP_POST,    handleApiDevicesBind);
  server.on("/api/devices/bind",   HTTP_OPTIONS, handleOptions);
  server.on("/api/devices/unbind", HTTP_POST,    handleApiDevicesUnbind);
  server.on("/api/devices/unbind", HTTP_OPTIONS, handleOptions);
  server.on("/api/devices/forget", HTTP_POST,    handleApiDevicesForget);
  server.on("/api/devices/forget", HTTP_OPTIONS, handleOptions);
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
  server.on("/api/wifi/txpower", HTTP_POST,   handleApiWifiTxPower);
  server.on("/api/wifi/txpower", HTTP_OPTIONS, handleOptions);
  server.on("/connect",         HTTP_POST,    handleConnect);
  server.on("/connect",         HTTP_OPTIONS, handleOptions);
  server.on("/api/bms/slot",    HTTP_POST,    handleApiBmsSlot);
  server.on("/api/bms/slot",    HTTP_OPTIONS, handleOptions);
  server.on("/api/bms/limit",   HTTP_POST,    handleApiBmsLimit);
  server.on("/api/bms/limit",   HTTP_OPTIONS, handleOptions);
  server.on("/api/hub/breaker", HTTP_POST,    handleApiHubBreaker);
  server.on("/api/hub/breaker", HTTP_OPTIONS, handleOptions);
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
  server.on("/api/ota/status",  HTTP_GET,     handleApiOtaStatus);
  server.on("/api/ota/status",  HTTP_OPTIONS, handleOptions);
  server.on("/api/ota/config",  HTTP_GET,     handleApiOtaConfig);
  server.on("/api/ota/config",  HTTP_POST,    handleApiOtaConfig);
  server.on("/api/ota/config",  HTTP_OPTIONS, handleOptions);
  server.on("/api/ota/mode",    HTTP_GET,     handleApiOtaMode);
  server.on("/api/ota/mode",    HTTP_POST,    handleApiOtaMode);
  server.on("/api/ota/mode",    HTTP_OPTIONS, handleOptions);
  server.on("/api/ota/clear",   HTTP_POST, []() {
    markWebActivity();
    sendCorsHeaders();
#if defined(FW_ROLE_HUB) && !defined(BOARD_C3)
    bool ok = clearHubOtaErrorState();
    server.send(ok ? 200 : 409, "application/json", ok ? "{\"ok\":true}" : "{\"ok\":false,\"error\":\"ota_in_progress\"}");
#else
    otaStatusPhase = "idle";
    otaStatusError = "";
    mqttOtaState = "idle";
    mqttOtaMessage = "";
    server.send(200, "application/json", "{\"ok\":true}");
#endif
  });
  server.on("/api/ota/clear",   HTTP_OPTIONS, handleOptions);
  server.on("/api/ota/rollback", HTTP_POST, []() {
    markWebActivity();
    sendCorsHeaders();
#if defined(FW_ROLE_HUB) && !defined(BOARD_C3)
    if (!mqttAllowOta) {
      server.send(403, "application/json", "{\"ok\":false,\"error\":\"disabled\"}");
      return;
    }
    if (hubNodeOtaActive || mqttOtaRequested) {
      server.send(409, "application/json", "{\"ok\":false,\"error\":\"ota_in_progress\"}");
      return;
    }
    int targetNode = 0;
    if (server.hasArg("plain") && server.arg("plain").length() > 0) {
      StaticJsonDocument<128> reqDoc;
      if (!deserializeJson(reqDoc, server.arg("plain"))) {
        targetNode = reqDoc["node"] | 0;
      }
    } else if (server.hasArg("node")) {
      targetNode = server.arg("node").toInt();
    }
    if (targetNode >= 2 && targetNode <= MESH_MAX_NODES) {
      String cmdId = "web_rbk_" + String(millis());
      bool started = startHubNodeOta((uint8_t)targetNode, cmdId, nullptr, false, true, true);
      server.send(started ? 200 : 400, "application/json", started ? "{\"ok\":true,\"target\":\"node\",\"rollback\":true}" : "{\"ok\":false,\"error\":\"rollback_start_failed\"}");
      return;
    }
    if (targetNode == 0 || targetNode == 1) {
      otaStatusRollback = true;
      mqttOtaIsRollback = true;
      mqttOtaRequested = true;
      server.send(200, "application/json", "{\"ok\":true,\"target\":\"hub\",\"rollback\":true}");
      return;
    }
    server.send(400, "application/json", "{\"ok\":false,\"error\":\"invalid_node\"}");
#else
    server.send(403, "application/json", "{\"ok\":false,\"error\":\"hub_only\"}");
#endif
  });
  server.on("/api/ota/rollback", HTTP_OPTIONS, handleOptions);
  server.on("/api/diag",        HTTP_GET,     handleApiDiag);
  server.on("/api/diag",        HTTP_OPTIONS, handleOptions);
  server.on("/api/diag/events", HTTP_GET,     handleApiDiagEvents);
  server.on("/api/diag/events", HTTP_OPTIONS, handleOptions);
  server.on("/api/diag/log",    HTTP_GET,     handleApiDiagLog);
  server.on("/api/diag/log",    HTTP_OPTIONS, handleOptions);
  server.on("/api/board-reset", HTTP_POST,    handleApiBoardReset);
  server.on("/api/board-reset", HTTP_OPTIONS, handleOptions);
  server.on("/api/enter-download-mode", HTTP_POST,    handleApiEnterDownloadMode);
  server.on("/api/enter-download-mode", HTTP_OPTIONS, handleOptions);
#if defined(FW_ROLE_HUB) && !defined(BOARD_C3)
  server.on("/ota/node.bin",    HTTP_GET, []() {
    WiFiClient client = server.client();
    char rIp[24] = {0};
    if (client) {
      strncpy(rIp, client.remoteIP().toString().c_str(), sizeof(rIp) - 1);
    }
    if (!hubNodeOtaActive || hubNodeOtaBinBuffer == nullptr || hubNodeOtaBinSize == 0) {
      otaTracePush("http 404 ip=%s", rIp[0] ? rIp : "-");
      server.send(404, "text/plain", "Node OTA not ready");
      return;
    }
    if (!client || !client.connected()) {
      otaTracePush("http disc before hdr ip=%s", rIp[0] ? rIp : "-");
      Serial.println("[Hub-Node-OTA] HTTP client disconnected before headers");
      return;
    }
    client.setNoDelay(true);
    client.setTimeout(30);

    const size_t totalSize = hubNodeOtaBinSize;
    char rangeBuf[28] = {0};
    if (server.hasHeader("Range")) {
      strncpy(rangeBuf, server.header("Range").c_str(), sizeof(rangeBuf) - 1);
    }
    otaTracePush("http GET ip=%s rng=%s sz=%u", rIp[0] ? rIp : "-", rangeBuf[0] ? rangeBuf : "-", (unsigned)totalSize);
    char hdr[192];
    int hdrLen = snprintf(
      hdr, sizeof(hdr),
      "HTTP/1.1 200 OK\r\n"
      "Content-Type: application/octet-stream\r\n"
      "Content-Length: %u\r\n"
      "Cache-Control: no-store\r\n"
      "Connection: close\r\n\r\n",
      (unsigned)totalSize
    );
    if (hdrLen <= 0 || client.write((const uint8_t*)hdr, (size_t)hdrLen) != (size_t)hdrLen) {
      otaTracePush("http hdr write fail ip=%s", rIp[0] ? rIp : "-");
      Serial.println("[Hub-Node-OTA] Failed to write HTTP response headers");
      return;
    }

    Serial.printf("[Hub-Node-OTA] HTTP stream start: %u bytes\n", (unsigned)totalSize);
    uint8_t txBuf[2048];
    size_t sent = 0;
    uint8_t lastLogPct = 0;
    unsigned long startMs = millis();
    unsigned long lastWriteOkMs = startMs;
    hubNodeOtaBytesSent = 0;

    while (sent < totalSize) {
      if (!client.connected()) {
        Serial.printf("[Hub-Node-OTA] Client disconnected at %u/%u bytes\n",
                      (unsigned)sent, (unsigned)totalSize);
        break;
      }
      size_t toWrite = sizeof(txBuf);
      if (totalSize - sent < toWrite) toWrite = totalSize - sent;
      memcpy(txBuf, hubNodeOtaBinBuffer + sent, toWrite);

      size_t written = client.write(txBuf, toWrite);
      if (written > 0) {
        sent += written;
        lastWriteOkMs = millis();
        hubNodeOtaBytesSent = (uint32_t)sent;
        hubNodeOtaLastProgressMs = lastWriteOkMs;
        otaStatusBytesDone = (uint32_t)sent;
        otaStatusBytesTotal = (uint32_t)totalSize;
        uint8_t pct = (uint8_t)((sent * 100ULL) / totalSize);
        otaStatusProgress = pct;
        otaStatusPhase = (sent >= totalSize) ? "node_flashing" : "ap_transfer";
        if (pct >= lastLogPct + 10 || sent == totalSize) {
          lastLogPct = pct;
          Serial.printf("[Hub-Node-OTA] HTTP stream %u%% (%u/%u bytes)\n",
                        (unsigned)pct, (unsigned)sent, (unsigned)totalSize);
        }
        if (written < toWrite) {
          safeYieldDelay(4);
        }
        yield();
      } else {
        if (millis() - lastWriteOkMs > 15000UL) {
          Serial.printf("[Hub-Node-OTA] HTTP stream write stall timeout at %u/%u bytes\n",
                        (unsigned)sent, (unsigned)totalSize);
          break;
        }
        safeYieldDelay(10);
        yield();
      }
    }

    client.flush();
    bool disc = (sent < totalSize || !client.connected());
    otaTracePush("http end %u/%uB %lums disc=%d",
                 (unsigned)sent, (unsigned)totalSize,
                 (unsigned long)(millis() - startMs), disc ? 1 : 0);
    Serial.printf("[Hub-Node-OTA] HTTP stream end: %u/%u bytes in %lu ms (connected=%d)\n",
                  (unsigned)sent, (unsigned)totalSize,
                  (unsigned long)(millis() - startMs), client.connected() ? 1 : 0);
    if (sent >= totalSize) {
      safeYieldDelay(80);
    }
  });
#endif
  server.onNotFound(handleNotFound);

  const char* headerkeys[] = {"Content-Length", "Range", "Origin", "Authorization"};
  server.collectHeaders(headerkeys, 4);

  server.begin();
  webServerActive = true;
  lastWebActivity = millis();
  repeaterWakeTime = millis();
  Serial.printf("[Web] Server started (Role=%s, Lang=%s, Ch=%d)\n",
                FW_ROLE_CODE, STR_LANG_CODE, hubChannel);
}
