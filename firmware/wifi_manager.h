// wifi_manager.h - Smart WiFi Manager Module (Role-aware AP + Hub/Node STA, fixed channel)
#pragma once

#include "GLOBAL_STATE.h"
#pragma push_macro("Serial")
#undef Serial
#include <Preferences.h>
#pragma pop_macro("Serial")

inline Preferences preferences;

#if !defined(FW_ROLE_REPEATER)
// ─── BMS Config Functions (Preferences, multi-slot) ──────
inline bool saveBMSConfig(int slotIdx, const String& mac, const String& name, uint8_t virtualNodeId, uint8_t addrType) {
  if (slotIdx < 0 || slotIdx >= MAX_LOCAL_BMS) return false;
  Serial.printf("[Config] Saving BMS slot %d: mac=%s name=%s vNodeId=%u addrType=%u\n",
                slotIdx, mac.c_str(), name.c_str(), (unsigned)virtualNodeId, (unsigned)addrType);

  char kMac[16], kName[16], kNid[16], kAtype[16];
  snprintf(kMac, sizeof(kMac), "bms_mac_%d", slotIdx);
  snprintf(kName, sizeof(kName), "bms_name_%d", slotIdx);
  snprintf(kNid, sizeof(kNid), "bms_nid_%d", slotIdx);
  snprintf(kAtype, sizeof(kAtype), "bms_atype_%d", slotIdx);

  if (!preferences.begin("bms_app", false)) {
    Serial.println("[Config] Failed to open NVS (bms_app) to save BMS slot");
    return false;
  }

  bool success = true;
  if (mac.length() > 0) {
    success &= (preferences.putString(kMac, mac) == mac.length());
  } else {
    preferences.remove(kMac);
  }
  if (name.length() > 0) {
    preferences.putString(kName, name);
  } else {
    preferences.remove(kName);
  }
  preferences.putUChar(kNid, virtualNodeId);
  preferences.putUChar(kAtype, addrType);

  if (slotIdx == 0) {
    if (mac.length() > 0) {
      preferences.putString("bms_mac", mac);
      preferences.putString("name", name);
      preferences.putBool("has_bms", true);
    } else {
      preferences.remove("bms_mac");
      preferences.remove("has_bms");
    }
  }
  preferences.end();
  delay(20);

  if (success) {
    bmsSlots[slotIdx].mac = mac;
    bmsSlots[slotIdx].name = name;
    bmsSlots[slotIdx].virtualNodeId = virtualNodeId;
    bmsSlots[slotIdx].addrType = addrType;
    if (slotIdx == 0) {
      BMS_MAC = mac;
      BMS_NAME = name;
    }
    return true;
  }
  return false;
}

inline bool saveBMSConfig(const String& mac) {
  return saveBMSConfig(0, mac, bmsSlots[0].name, bmsSlots[0].virtualNodeId, bmsSlots[0].addrType);
}

inline bool saveBMSLimit(int slotIdx, uint16_t limitA) {
  if (slotIdx < 0 || slotIdx >= MAX_LOCAL_BMS) return false;
  char kLim[16];
  snprintf(kLim, sizeof(kLim), "bms_lim_%d", slotIdx);
  if (!preferences.begin("bms_app", false)) {
    Serial.println("[Config] Failed to open NVS (bms_app) to save BMS limit");
    return false;
  }
  if (limitA > 0) {
    preferences.putUShort(kLim, limitA);
  } else {
    preferences.remove(kLim);
  }
  preferences.end();
  bmsSlots[slotIdx].limitA = limitA;
  bmsSlots[slotIdx].loadWarnSinceMs = 0;
  bmsSlots[slotIdx].loadCritSinceMs = 0;
  if (limitA == 0) {
    bmsSlots[slotIdx].loadState = 0;
  } else {
    updateLoadState(bmsSlots[slotIdx].connected ? fabsf(bmsSlots[slotIdx].data.current) : 0.0f,
                    limitA, bmsSlots[slotIdx].loadState,
                    bmsSlots[slotIdx].loadWarnSinceMs, bmsSlots[slotIdx].loadCritSinceMs, millis());
  }
  Serial.printf("[Config] Slot %d limitA saved: %u A\n", slotIdx, (unsigned)limitA);
  return true;
}

inline void loadBMSConfig() {
  if (!preferences.begin("bms_app", true)) return;

  String legacyMac = preferences.getString("bms_mac", "");
  String legacyName = preferences.getString("name", "");
  bool hasLegacyFlag = preferences.getBool("has_bms", false);

  bool migratedSlot0 = false;
  for (int i = 0; i < MAX_LOCAL_BMS; i++) {
    char kMac[16], kName[16], kNid[16], kAtype[16], kLim[16];
    snprintf(kMac, sizeof(kMac), "bms_mac_%d", i);
    snprintf(kName, sizeof(kName), "bms_name_%d", i);
    snprintf(kNid, sizeof(kNid), "bms_nid_%d", i);
    snprintf(kAtype, sizeof(kAtype), "bms_atype_%d", i);
    snprintf(kLim, sizeof(kLim), "bms_lim_%d", i);

    bool hasMacKey = preferences.isKey(kMac);
    bool hasNidKey = preferences.isKey(kNid);

    bmsSlots[i].mac = preferences.getString(kMac, "");
    bmsSlots[i].name = preferences.getString(kName, "");
    bmsSlots[i].addrType = preferences.getUChar(kAtype, 0);
    bmsSlots[i].limitA = preferences.getUShort(kLim, 0);
    bmsSlots[i].loadState = 0;
    bmsSlots[i].loadWarnSinceMs = 0;
    bmsSlots[i].loadCritSinceMs = 0;

#if defined(FW_ROLE_HUB)
    bmsSlots[i].virtualNodeId = 1;
#else
    if (hasNidKey) {
      uint8_t v = preferences.getUChar(kNid, 0);
      bmsSlots[i].virtualNodeId = (v >= 2 && v <= MESH_MAX_NODES) ? v : 0;
    } else if (i == 0) {
      bmsSlots[i].virtualNodeId = (nodeId >= 2 && nodeId <= MESH_MAX_NODES) ? nodeId : 0;
      migratedSlot0 = true;
    } else {
      bmsSlots[i].virtualNodeId = 0;
    }
#endif

    if (i == 0 && !hasMacKey && bmsSlots[0].mac.length() == 0 && hasLegacyFlag && legacyMac.length() > 0) {
      bmsSlots[0].mac = legacyMac;
      bmsSlots[0].name = legacyName.length() > 0 ? legacyName : String("JBD-BMS");
      migratedSlot0 = true;
    }
  }
  preferences.end();

#if defined(FW_ROLE_NODE)
  // Guard against accidental duplicates loaded from NVS
  for (int i = 0; i < MAX_LOCAL_BMS; i++) {
    uint8_t nid = bmsSlots[i].virtualNodeId;
    if (nid == 0) continue;
    for (int j = i + 1; j < MAX_LOCAL_BMS; j++) {
      if (bmsSlots[j].virtualNodeId == nid) {
        Serial.printf("[Config] Duplicate virtualNodeId=%u on slot %d, disabling slot %d\n",
                      (unsigned)nid, j, j);
        bmsSlots[j].virtualNodeId = 0;
      }
    }
  }
#endif

  if (migratedSlot0) {
    saveBMSConfig(0, bmsSlots[0].mac, bmsSlots[0].name, bmsSlots[0].virtualNodeId, bmsSlots[0].addrType);
  }

  BMS_MAC = bmsSlots[0].mac;
  BMS_NAME = bmsSlots[0].name;

  for (int i = 0; i < MAX_LOCAL_BMS; i++) {
    if (bmsSlots[i].mac.length() > 0 || bmsSlots[i].virtualNodeId >= 2) {
      Serial.printf("[Config] Slot %d: mac=%s name=%s vNodeId=%u\n",
                    i, bmsSlots[i].mac.c_str(), bmsSlots[i].name.c_str(),
                    (unsigned)bmsSlots[i].virtualNodeId);
    }
  }
}

inline void resetBMSConfig(int slotIdx) {
  if (slotIdx < 0 || slotIdx >= MAX_LOCAL_BMS) return;
  char kMac[16], kName[16], kNid[16], kAtype[16], kLim[16];
  snprintf(kMac, sizeof(kMac), "bms_mac_%d", slotIdx);
  snprintf(kName, sizeof(kName), "bms_name_%d", slotIdx);
  snprintf(kNid, sizeof(kNid), "bms_nid_%d", slotIdx);
  snprintf(kAtype, sizeof(kAtype), "bms_atype_%d", slotIdx);
  snprintf(kLim, sizeof(kLim), "bms_lim_%d", slotIdx);

  if (preferences.begin("bms_app", false)) {
    preferences.remove(kMac);
    preferences.remove(kName);
    preferences.remove(kNid);
    preferences.remove(kAtype);
    preferences.remove(kLim);
    if (slotIdx == 0) {
      preferences.remove("bms_mac");
      preferences.remove("has_bms");
    }
    preferences.end();
  }
  bmsSlots[slotIdx].mac = "";
  bmsSlots[slotIdx].name = "";
  bmsSlots[slotIdx].addrType = 0;
  bmsSlots[slotIdx].limitA = 0;
  bmsSlots[slotIdx].loadState = 0;
  bmsSlots[slotIdx].loadWarnSinceMs = 0;
  bmsSlots[slotIdx].loadCritSinceMs = 0;
#if defined(FW_ROLE_HUB)
  bmsSlots[slotIdx].virtualNodeId = 1;
#else
  bmsSlots[slotIdx].virtualNodeId = 0;
#endif
  if (slotIdx == 0) {
    BMS_MAC = "";
    BMS_NAME = "";
  }
}
#endif

// ─── WiFi TX Power Helpers ────────────────────────────────
inline wifi_power_t getWifiTxPowerEnum(uint8_t mode) {
  switch (mode) {
    case 1:  return WIFI_POWER_15dBm;
    case 2:  return WIFI_POWER_11dBm;
    default: return WIFI_POWER_19_5dBm;
  }
}

inline void applyWifiTxPower() {
  if (wifiTxPowerMode > 2) wifiTxPowerMode = 0;
  wifi_power_t pwr = getWifiTxPowerEnum(wifiTxPowerMode);
  WiFi.setTxPower(pwr);
  Serial.printf("[WiFi] Applied TX power mode=%u\n", (unsigned)wifiTxPowerMode);
}

inline bool saveWifiTxPower(uint8_t mode) {
  if (mode > 2) mode = 0;
  if (!preferences.begin("bms_app", false)) {
    Serial.println("[Config] Failed to open NVS (bms_app) to save tx_pwr");
    return false;
  }
  preferences.putUChar("tx_pwr", mode);
  preferences.end();
  wifiTxPowerMode = mode;
  applyWifiTxPower();
  saveBackupSettingsToNvs();
  Serial.printf("[Config] Saved Wi-Fi TX power mode=%u\n", (unsigned)wifiTxPowerMode);
  return true;
}

// ─── WiFi STA Config ─────────────────────────────────────
inline void loadWiFiConfig() {
#if defined(FW_ROLE_REPEATER)
  wifiSSID = "";
  wifiPassword = "";
  wifiConfigured = false;
  if (preferences.begin("bms_app", true)) {
    wifiTxPowerMode = preferences.getUChar("tx_pwr", 0);
    if (wifiTxPowerMode > 2) wifiTxPowerMode = 0;
    preferences.end();
  } else {
    wifiTxPowerMode = 0;
  }
#else
  if (!preferences.begin("bms_app", true)) {
    wifiSSID = "";
    wifiPassword = "";
    wifiConfigured = false;
    wifiTxPowerMode = 0;
    return;
  }
  wifiSSID = preferences.getString("ssid", "");
  wifiPassword = preferences.getString("pass", "");
  wifiTxPowerMode = preferences.getUChar("tx_pwr", 0);
  if (wifiTxPowerMode > 2) wifiTxPowerMode = 0;
  wifiSSID.trim();
  wifiConfigured = wifiSSID.length() > 0;
  preferences.end();

  if (wifiConfigured) {
    Serial.printf("[Config] Found saved Wi-Fi STA: %s (tx_pwr=%u)\n",
                  safeCStr(wifiSSID.c_str(), ""), (unsigned)wifiTxPowerMode);
  }
#endif
}

inline bool saveWiFiConfig(const String& ssid, const String& password, bool clearPass) {
  String cleanSsid = ssid;
  cleanSsid.trim();
  if (cleanSsid.length() == 0) return false;

  bool keepExistingPass = (password.length() == 0 && !clearPass && wifiConfigured &&
                           cleanSsid == wifiSSID && wifiPassword.length() > 0);
  String effectivePass = keepExistingPass ? wifiPassword : password;

  if (!preferences.begin("bms_app", false)) {
    Serial.println("[Config] Failed to open NVS (bms_app) to save Wi-Fi");
    return false;
  }

  size_t writtenSsid = preferences.putString("ssid", cleanSsid);
  bool success = (writtenSsid == cleanSsid.length());

  if (effectivePass.length() > 0) {
    if (!keepExistingPass) {
      size_t writtenPass = preferences.putString("pass", effectivePass);
      success &= (writtenPass == effectivePass.length());
    }
  } else {
    preferences.remove("pass");
  }
  preferences.end();
  delay(50);

  if (success) {
    wifiSSID = cleanSsid;
    wifiPassword = effectivePass;
    wifiConfigured = true;
    saveBackupSettingsToNvs();
    Serial.printf("[Config] Saved Wi-Fi STA: %s (pass=%s)\n",
                  safeCStr(wifiSSID.c_str(), ""),
                  wifiPassword.length() > 0 ? (keepExistingPass ? "kept" : "updated") : "none");
    return true;
  }
  Serial.println("[Config] Failed saving Wi-Fi to NVS");
  return false;
}

inline void resetWiFiConfig() {
  if (preferences.begin("bms_app", false)) {
    preferences.remove("ssid");
    preferences.remove("pass");
    preferences.end();
  }
  wifiSSID = "";
  wifiPassword = "";
  wifiConfigured = false;
  wifiConnected = false;
  saveBackupSettingsToNvs();
}

// ─── Role-specific AP SSID helper ─────────────────────────
inline String getRoleAPName() {
#if defined(FW_ROLE_REPEATER)
  return "JBD-Repeater-Setup";
#elif defined(FW_ROLE_HUB)
  return String("JBD-Hub-") + getHardwareHubSuffix();
#else
  return "JBD-Node-" + String(nodeId);
#endif
}

// ─── AP Mode Management (locked to hubChannel) ────────────
inline bool initAPMode() {
  String apSSID = getRoleAPName();
  if (WiFi.getMode() != WIFI_AP_STA) {
    WiFi.mode(WIFI_AP_STA);
  }
  applyWifiTxPower();
  uint8_t ch = (hubChannel >= 1 && hubChannel <= 13) ? hubChannel : MESH_DEFAULT_CH;
  bool success = WiFi.softAP(apSSID.c_str(), DEFAULT_AP_PASSWORD, ch, 0, 4);
  if (success) {
    softApActive = true;
    applyWifiTxPower();
    Serial.printf("[WiFi] AP '%s' started on ch%d (IP: %s)\n",
                  safeCStr(apSSID.c_str(), "JBD"), ch, WiFi.softAPIP().toString().c_str());
  } else {
    Serial.println("[WiFi] Failed to start AP");
  }
  return success;
}

inline void stopAPMode() {
  WiFi.softAPdisconnect(true);
  softApActive = false;
#if !defined(FW_ROLE_HUB)
  WiFi.mode(WIFI_STA);
#endif
  if (!wifiConnected) {
    esp_wifi_set_channel(hubChannel, WIFI_SECOND_CHAN_NONE);
  }
}

// ─── STA Connection (Hub & BMS Node) ─────────────────────
inline bool startSTAConnection() {
#if defined(FW_ROLE_REPEATER)
  return false;
#else
  if (!wifiConfigured || wifiSSID.length() == 0) return false;

  if (softApActive || deviceRole == ROLE_WIFI_HUB) {
    if (WiFi.getMode() != WIFI_AP_STA) {
      WiFi.mode(WIFI_AP_STA);
    }
  } else if (WiFi.getMode() != WIFI_AP_STA && WiFi.getMode() != WIFI_STA) {
    WiFi.mode(WIFI_AP_STA);
  }

  applyWifiTxPower();
  Serial.printf("[WiFi] Connecting to STA: %s...\n", safeCStr(wifiSSID.c_str(), ""));
  WiFi.disconnect(false);
  delay(50);
  WiFi.begin(wifiSSID.c_str(), wifiPassword.c_str());
  wifiConnectStartTime = millis();
  return true;
#endif
}

inline bool checkSTAConnection() {
#if defined(FW_ROLE_REPEATER)
  return false;
#else
  wl_status_t status = WiFi.status();
  if (status == WL_CONNECTED) {
    uint8_t ch = WiFi.channel();
    bool channelChanged = (ch >= 1 && ch <= 13 && ch != hubChannel);
    if (channelChanged) {
      hubChannel = ch;
      Serial.printf("[WiFi] Updated channel from STA router: ch=%d\n", hubChannel);
      if (softApActive) {
        Serial.printf("[WiFi] Restarting SoftAP on ch=%d...\n", hubChannel);
        WiFi.softAPdisconnect(false);
        delay(20);
        initAPMode();
      }
    }

    if (!wifiConnected) {
      wifiConnected = true;
      localIP = WiFi.localIP();
      if (ch >= 1 && ch <= 13) hubChannel = ch;
      Serial.printf("[WiFi] STA connected! IP: %s (ch=%d)\n", localIP.toString().c_str(), hubChannel);
    }
    return true;
  } else {
    if (wifiConnected) {
      wifiConnected = false;
      Serial.printf("[WiFi] STA lost, status=%d\n", status);
    }
    return false;
  }
#endif
}

// ─── Periodic WiFi Manager (Hub & BMS Node STA reconnect) ─
inline void handleWiFiManager() {
#if defined(FW_ROLE_REPEATER)
  return;
#else
  if (meshRadioScanLocked) return;

  static unsigned long lastCheck = 0;
  static unsigned long lastSTAAttempt = 0;
  static bool staConnecting = false;

  if (millis() - lastCheck > 3000) {
    lastCheck = millis();
    checkSTAConnection();

    if (wifiConfigured && !wifiConnected && !staConnecting) {
      if ((wifiConnectStartTime == 0 || (millis() - wifiConnectStartTime > 20000)) &&
          (millis() - lastSTAAttempt > 20000)) {
        if (startSTAConnection()) {
          staConnecting = true;
          lastSTAAttempt = millis();
        }
      }
    }

    if (staConnecting) {
      if (WiFi.status() == WL_CONNECTED) {
        staConnecting = false;
      } else if (millis() - lastSTAAttempt > 15000) {
        staConnecting = false;
      }
    }
  }
#endif
}

// ─── Init WiFi Manager ────────────────────────────────────
inline void initWiFiManager() {
  Serial.println("[WiFi] Initializing WiFi Manager...");
  WiFi.mode(WIFI_AP_STA);
  applyWifiTxPower();
  initAPMode();

#if !defined(FW_ROLE_REPEATER)
  if (wifiConfigured && wifiSSID.length() > 0) {
    startSTAConnection();
  }
#endif
}

// ─── Scan WiFi Networks ───────────────────────────────────
inline void scanWiFiNetworks(String networks[], int& count, int maxNetworks = 20) {
  count = 0;
#if defined(FW_ROLE_NODE)
  if (NimBLEDevice::getInitialized()) {
    NimBLEScan* sc = NimBLEDevice::getScan();
    if (sc) sc->stop();
  }
  delay(80);
#endif
  if (WiFi.getMode() == WIFI_OFF) WiFi.mode(WIFI_AP_STA);
  WiFi.setSleep(false);

  int numNetworks = WiFi.scanNetworks(false, false, false, 3000);
  if (numNetworks <= 0) {
    WiFi.scanDelete();
    return;
  }

  for (int i = 0; i < numNetworks && i < maxNetworks; i++) {
    networks[count++] = WiFi.SSID(i) + "|" + String(WiFi.RSSI(i)) + "|" + String(WiFi.encryptionType(i));
    yield();
  }
  WiFi.scanDelete();
  WiFi.setSleep(true);
}

inline String getWiFiStatusString() {
  String status = "AP: " + getRoleAPName();
  if (wifiConnected) status += " | STA: " + wifiSSID + " (" + localIP.toString() + ")";
  return status;
}

inline bool isWiFiReady() { return true; }
inline IPAddress getAPIP() { return WiFi.softAPIP(); }
inline IPAddress getSTAIP() { return wifiConnected ? WiFi.localIP() : IPAddress(0, 0, 0, 0); }
