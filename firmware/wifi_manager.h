// wifi_manager.h - Smart WiFi Manager Module (Role-aware AP + Hub/Node STA, fixed channel)
#pragma once

#include "GLOBAL_STATE.h"
#include <Preferences.h>

inline Preferences preferences;

#if !defined(FW_ROLE_REPEATER)
// ─── BMS Config Functions (Preferences) ──────────────────
inline bool saveBMSConfig(const String& mac) {
  Serial.printf("[Config] Saving BMS MAC: %s\n", mac.c_str());
  preferences.begin("bms_app", false);
  bool success = preferences.putString("bms_mac", mac);
  success &= preferences.putBool("has_bms", true);
  preferences.end();
  delay(50);

  if (success) {
    BMS_MAC = mac;
    return true;
  }
  return false;
}

inline void loadBMSConfig() {
  preferences.begin("bms_app", true);
  String mac = preferences.getString("bms_mac", "");
  bool has_bms = preferences.getBool("has_bms", false);
  preferences.end();

  if (has_bms && mac.length() > 0) {
    BMS_MAC = mac;
    Serial.printf("[Config] Found saved BMS MAC: %s\n", BMS_MAC.c_str());
  }
}

inline void resetBMSConfig() {
  preferences.begin("bms_app", false);
  preferences.remove("bms_mac");
  preferences.remove("has_bms");
  preferences.end();
  BMS_MAC = "";
}
#endif

// ─── WiFi STA Config ─────────────────────────────────────
inline void loadWiFiConfig() {
#if defined(FW_ROLE_REPEATER)
  wifiSSID = "";
  wifiPassword = "";
  wifiConfigured = false;
#else
  if (!preferences.begin("bms_app", true)) {
    wifiSSID = "";
    wifiPassword = "";
    wifiConfigured = false;
    return;
  }
  wifiSSID = preferences.getString("ssid", "");
  wifiPassword = preferences.getString("pass", "");
  wifiSSID.trim();
  wifiConfigured = wifiSSID.length() > 0;
  preferences.end();

  if (wifiConfigured) {
    Serial.printf("[Config] Found saved Wi-Fi STA: %s\n", safeCStr(wifiSSID.c_str(), ""));
  }
#endif
}

inline bool saveWiFiConfig(const String& ssid, const String& password) {
  String cleanSsid = ssid;
  cleanSsid.trim();
  if (cleanSsid.length() == 0) return false;

  if (!preferences.begin("bms_app", false)) {
    Serial.println("[Config] Failed to open NVS (bms_app) to save Wi-Fi");
    return false;
  }

  size_t writtenSsid = preferences.putString("ssid", cleanSsid);
  bool success = (writtenSsid == cleanSsid.length());

  if (password.length() > 0) {
    size_t writtenPass = preferences.putString("pass", password);
    success &= (writtenPass == password.length());
  } else {
    preferences.remove("pass");
  }
  preferences.end();
  delay(50);

  if (success) {
    wifiSSID = cleanSsid;
    wifiPassword = password;
    wifiConfigured = true;
    Serial.printf("[Config] Saved Wi-Fi STA: %s\n", safeCStr(wifiSSID.c_str(), ""));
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
}

// ─── Role-specific AP SSID helper ─────────────────────────
inline String getRoleAPName() {
#if defined(FW_ROLE_REPEATER)
  return "JBD-Repeater-Setup";
#elif defined(FW_ROLE_HUB)
  return "JBD-Hub";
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
  uint8_t ch = (hubChannel >= 1 && hubChannel <= 13) ? hubChannel : MESH_DEFAULT_CH;
  bool success = WiFi.softAP(apSSID.c_str(), DEFAULT_AP_PASSWORD, ch, 0, 4);
  if (success) {
    softApActive = true;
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
  BLEDevice::getScan()->stop();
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
