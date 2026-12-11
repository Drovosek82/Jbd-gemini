// wifi_manager.h - Smart WiFi Manager Module (Role-aware AP + Hub STA, fixed channel)
#pragma once

#include "GLOBAL_STATE.h"
#include <Preferences.h>

inline Preferences preferences;

// ─── BMS Config Functions (Preferences) ──────────────────
inline bool saveBMSConfig(const String& mac) {
  Serial.printf("[Config] Збереження BMS MAC: %s\n", mac.c_str());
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
    Serial.printf("[Config] Знайдено збережену BMS: %s\n", BMS_MAC.c_str());
  }
}

inline void resetBMSConfig() {
  preferences.begin("bms_app", false);
  preferences.remove("bms_mac");
  preferences.remove("has_bms");
  preferences.end();
  BMS_MAC = "";
}

// ─── WiFi STA Config (used by ROLE_WIFI_HUB) ──────────────
inline void loadWiFiConfig() {
  if (!preferences.begin("bms_app", true)) {
    wifiSSID = "";
    wifiPassword = "";
    wifiConfigured = false;
    return;
  }
  wifiSSID = preferences.getString("ssid", "");
  wifiPassword = preferences.getString("pass", "");
  wifiConfigured = wifiSSID.length() > 0;
  preferences.end();
}

inline bool saveWiFiConfig(const String& ssid, const String& password) {
  preferences.begin("bms_app", false);
  bool success = preferences.putString("ssid", ssid);
  success &= preferences.putString("pass", password);
  preferences.end();
  delay(50);

  if (success) {
    wifiSSID = ssid;
    wifiPassword = password;
    wifiConfigured = ssid.length() > 0;
    return true;
  }
  return false;
}

inline void resetWiFiConfig() {
  preferences.begin("bms_app", false);
  preferences.remove("ssid");
  preferences.remove("pass");
  preferences.end();
  wifiSSID = "";
  wifiPassword = "";
  wifiConfigured = false;
  wifiConnected = false;
}

// ─── Role-specific AP SSID helper ─────────────────────────
inline String getRoleAPName() {
  if (deviceRole == ROLE_REPEATER) return "JBD-Repeater";
  if (deviceRole == ROLE_WIFI_HUB) return "JBD-Hub";
  return "JBD-Node-" + String(nodeId);
}

// ─── STA Connection (Hub only) ────────────────────────────
inline bool startSTAConnection() {
  if (deviceRole != ROLE_WIFI_HUB) return false;
  if (!wifiConfigured || wifiSSID.length() == 0) return false;

  Serial.printf("[WiFi] Підключення Hub до роутера %s...\n", wifiSSID.c_str());
  WiFi.disconnect(false);
  delay(50);
  WiFi.begin(wifiSSID.c_str(), wifiPassword.c_str());
  wifiConnectStartTime = millis();
  return true;
}

inline bool checkSTAConnection() {
  if (deviceRole != ROLE_WIFI_HUB) return false;
  wl_status_t status = WiFi.status();
  if (status == WL_CONNECTED) {
    if (!wifiConnected) {
      wifiConnected = true;
      localIP = WiFi.localIP();
      uint8_t ch = WiFi.channel();
      if (ch >= 1 && ch <= 13) hubChannel = ch;
      Serial.printf("[WiFi] Hub підключено! IP: %s (ch=%d)\n", localIP.toString().c_str(), hubChannel);
    }
    return true;
  } else {
    if (wifiConnected) {
      wifiConnected = false;
      Serial.printf("[WiFi] Втрачено STA, статус: %d\n", status);
    }
    return false;
  }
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
    Serial.printf("[WiFi] AP '%s' запущено на каналі %d (IP: %s)\n",
                  apSSID.c_str(), ch, WiFi.softAPIP().toString().c_str());
  } else {
    Serial.println("[WiFi] Помилка запуску AP");
  }
  return success;
}

inline void stopAPMode() {
  WiFi.softAPdisconnect(true);
  softApActive = false;
  if (deviceRole != ROLE_WIFI_HUB) {
    WiFi.mode(WIFI_STA);
  }
  esp_wifi_set_channel(hubChannel, WIFI_SECOND_CHAN_NONE);
}

// ─── Periodic WiFi Manager (Hub STA reconnect) ────────────
inline void handleWiFiManager() {
  if (deviceRole != ROLE_WIFI_HUB) return;

  static unsigned long lastCheck = 0;
  static unsigned long lastSTAAttempt = 0;
  static bool staConnecting = false;

  if (millis() - lastCheck > 3000) {
    lastCheck = millis();
    checkSTAConnection();

    if (wifiConfigured && !wifiConnected && !staConnecting) {
      if (millis() - lastSTAAttempt > 20000) {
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
}

// ─── Init WiFi Manager ────────────────────────────────────
inline void initWiFiManager() {
  Serial.println("[WiFi] Ініціалізація WiFi Manager...");
  WiFi.mode(WIFI_AP_STA);
  initAPMode();

  if (deviceRole == ROLE_WIFI_HUB && wifiConfigured) {
    startSTAConnection();
  }
}

// ─── Scan WiFi Networks ───────────────────────────────────
inline void scanWiFiNetworks(String networks[], int& count, int maxNetworks = 20) {
  count = 0;
  if (deviceRole == ROLE_BMS_NODE) {
    BLEDevice::getScan()->stop();
    delay(80);
  }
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
