// ble_provision.h — BLE GATT & USB Serial Provisioning Service (Wi-Fi + Hub EMQX Cloud MQTT)
#pragma once

#include "GLOBAL_STATE.h"

#if !defined(FW_ROLE_REPEATER)

#if CONFIG_BT_NIMBLE_MAX_CONNECTIONS < (MAX_LOCAL_BMS + 1)
#error "CONFIG_BT_NIMBLE_MAX_CONNECTIONS must be >= MAX_LOCAL_BMS + 1 (at least 4 on Node)"
#endif

#define PROV_SERVICE_UUID  "7b4f0001-3c9e-4c2d-9f44-6e8b9a1c2d01"
#define PROV_CHAR_RX_UUID  "7b4f0002-3c9e-4c2d-9f44-6e8b9a1c2d01"
#define PROV_CHAR_TX_UUID  "7b4f0003-3c9e-4c2d-9f44-6e8b9a1c2d01"

inline NimBLEServer* provServer = nullptr;
inline NimBLECharacteristic* provTxChar = nullptr;
inline bool provBleInitialized = false;
inline bool provBleActive = false;
inline bool provPending = false;
inline String provRxBuffer = "";
inline String provPendingPayload = "";

inline String provSerialBuffer = "";
inline String provLastHandledPayload = "";
inline unsigned long provLastHandledAtMs = 0;
inline bool provLastOk = false;
inline bool provLastWifiOk = false;
inline String provLastIp = "";
inline bool provLastMqttOk = false;
inline String provLastErrCode = "";
inline String provLastErrText = "";
inline volatile uint8_t provLastWifiDisconnectReason = 0;

inline void provSendResult(
  bool ok,
  bool wifiOk,
  const String& ipStr,
  bool mqttOk,
  const String& errCode,
  const String& errText
) {
  provLastOk = ok;
  provLastWifiOk = wifiOk;
  provLastIp = ipStr;
  provLastMqttOk = mqttOk;
  provLastErrCode = errCode;
  provLastErrText = errText;

  StaticJsonDocument<768> res;
  res["ok"] = ok;
  res["wifi"] = wifiOk;
  res["ip"] = ipStr;
  res["mqtt"] = mqttOk;
  res["errorCode"] = errCode;
  res["errorText"] = errText;
  res["error"] = errText;

  String out;
  serializeJson(res, out);
  Serial.println(out);

  if (provTxChar != nullptr) {
    provTxChar->setValue((uint8_t*)out.c_str(), out.length());
    provTxChar->notify();
  }
}

inline void provSendPong() {
  StaticJsonDocument<320> pong;
  pong["ok"] = true;
  pong["pong"] = true;
  pong["role"] = FW_ROLE_CODE;
  pong["board"] = FW_BOARD_CODE;
  pong["lang"] = STR_LANG_CODE;
  pong["version"] = FW_VERSION;
  pong["imageKey"] = FW_IMAGE_KEY;
  pong["wifi"] = wifiConnected;

  String out;
  serializeJson(pong, out);
  Serial.println(out);
}

class ProvServerCallbacks : public NimBLEServerCallbacks {
  void onConnect(NimBLEServer* s) override {
    (void)s;
    Serial.println("[BLE-Prov] Client connected");
  }
  void onDisconnect(NimBLEServer* s) override {
    (void)s;
    if (!provBleActive) {
      Serial.println("[BLE-Prov] Client disconnected (provisioning paused, not restarting advertising)");
      return;
    }
    Serial.println("[BLE-Prov] Client disconnected, restarting advertising");
    if (!isScanning) {
      NimBLEDevice::startAdvertising();
    }
  }
};

class ProvRxCallbacks : public NimBLECharacteristicCallbacks {
  void onWrite(NimBLECharacteristic* c) override {
    std::string val = c->getValue();
    if (val.empty()) return;
    String chunk = String(val.c_str());

    if (chunk.startsWith("{")) {
      provRxBuffer = chunk;
    } else {
      provRxBuffer += chunk;
    }

    if (provRxBuffer.length() > 2048) {
      provRxBuffer = "";
      return;
    }

    String trimmed = provRxBuffer;
    trimmed.trim();
    if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
      provPendingPayload = trimmed;
      provRxBuffer = "";
      provPending = true;
    }
  }
};

inline void initBleProvisioning() {
  if (provBleInitialized) {
    provBleActive = true;
    ensureBleProvisioningAdvertising();
    return;
  }
  if (!NimBLEDevice::getInitialized()) {
    char devName[32];
    getBleSetupDeviceName(devName, sizeof(devName));
    NimBLEDevice::init(devName);
  }
  NimBLEDevice::setMTU(256);

  provServer = NimBLEDevice::createServer();
  provServer->setCallbacks(new ProvServerCallbacks());

  NimBLEService* svc = provServer->createService(PROV_SERVICE_UUID);

  provTxChar = svc->createCharacteristic(
    PROV_CHAR_TX_UUID,
    NIMBLE_PROPERTY::READ | NIMBLE_PROPERTY::NOTIFY
  );
  // NimBLE creates CCCD (0x2902) automatically for NOTIFY characteristics

  NimBLECharacteristic* rxChar = svc->createCharacteristic(
    PROV_CHAR_RX_UUID,
    NIMBLE_PROPERTY::WRITE | NIMBLE_PROPERTY::WRITE_NR
  );
  rxChar->setCallbacks(new ProvRxCallbacks());

  svc->start();

  NimBLEAdvertising* adv = NimBLEDevice::getAdvertising();
  adv->addServiceUUID(PROV_SERVICE_UUID);
  adv->setScanResponse(true);
  adv->setMinPreferred(0x06);
  // Moderate 300-500 ms interval (0.625 ms units) to minimize 2.4 GHz Wi-Fi/ESP-NOW contention
  adv->setMinInterval(480);
  adv->setMaxInterval(800);
  NimBLEDevice::startAdvertising();

  provBleInitialized = true;
  provBleActive = true;
  Serial.println("[BLE-Prov] Provisioning GATT service started (NimBLE, 300-500ms adv)");
}

inline void ensureBleProvisioningAdvertising() {
  if (!provBleInitialized || !provBleActive) return;
  if (!NimBLEDevice::getInitialized()) return;
  if (isScanning) return;
  if (provServer != nullptr && provServer->getConnectedCount() > 0) return;

  NimBLEAdvertising* adv = NimBLEDevice::getAdvertising();
  if (adv != nullptr && !adv->isAdvertising()) {
    adv->setMinInterval(480);
    adv->setMaxInterval(800);
    if (NimBLEDevice::startAdvertising()) {
      Serial.println("[BLE-Prov] Advertising restored");
    }
  }
}

inline void stopBleProvisioning() {
  if (!provBleActive && !provBleInitialized) return;
  provBleActive = false;
  if (NimBLEDevice::getInitialized()) {
    NimBLEAdvertising* adv = NimBLEDevice::getAdvertising();
    if (adv != nullptr) {
      adv->stop();
    }
  }
  Serial.println("[BLE-Prov] Advertising paused (OTA / deinit)");
}

inline void resumeBleProvisioning() {
  if (!provBleInitialized) {
    initBleProvisioning();
    return;
  }
  provBleActive = true;
  ensureBleProvisioningAdvertising();
}

inline void resetBleProvisioningStateForDeinit() {
  provBleInitialized = false;
  provBleActive = false;
  provServer = nullptr;
  provTxChar = nullptr;
  provPending = false;
  provRxBuffer = "";
  provPendingPayload = "";
}

inline void provPollSerial() {
  while (Serial.available() > 0) {
    char c = (char)Serial.read();
    if (c == '\r') continue;
    if (c == '\n') {
      String line = provSerialBuffer;
      provSerialBuffer = "";
      line.trim();
      if (line.startsWith("{") && line.endsWith("}")) {
        StaticJsonDocument<128> cmdPeek;
        if (!deserializeJson(cmdPeek, line)) {
          const char* cmdVal = cmdPeek["cmd"] | "";
          if (strcmp(cmdVal, "ping") == 0) {
            provSendPong();
            continue;
          }
          if (strcmp(cmdVal, "provision") == 0) {
            provPendingPayload = line;
            provPending = true;
            return;
          }
        } else if (line.indexOf("\"cmd\"") >= 0 && line.indexOf("ping") >= 0) {
          provSendPong();
          continue;
        } else if (line.indexOf("\"cmd\"") >= 0 && line.indexOf("provision") >= 0) {
          provPendingPayload = line;
          provPending = true;
          return;
        }
      }
    } else if (provSerialBuffer.length() < 2048) {
      provSerialBuffer += c;
    } else {
      provSerialBuffer = "";
    }
  }
}

inline void handleBleProvisioning() {
  static unsigned long lastAdvCheckMs = 0;
  unsigned long nowMs = millis();
  if (provBleInitialized && provBleActive && !isScanning && (nowMs - lastAdvCheckMs >= 1500UL)) {
    lastAdvCheckMs = nowMs;
    ensureBleProvisioningAdvertising();
  }

  if (!provPending) {
    provPollSerial();
  }
  if (!provPending) return;
  provPending = false;
  String raw = provPendingPayload;
  provPendingPayload = "";

  // Deduplicate immediate USB retry and echo last result without reconnecting
  if (provLastHandledAtMs > 0 && (millis() - provLastHandledAtMs) < 10000UL && raw == provLastHandledPayload) {
    provSendResult(provLastOk, provLastWifiOk, provLastIp, provLastMqttOk, provLastErrCode, provLastErrText);
    return;
  }

  DynamicJsonDocument doc(3072);
  if (deserializeJson(doc, raw)) {
    provSendResult(false, false, "", false, "invalid_json", STR_ERR_PROV_JSON);
    return;
  }

  String cmd = doc["cmd"] | "";
  if (cmd == "ping") {
    provSendPong();
    return;
  }
  if (cmd != "provision") {
    provSendResult(false, false, "", false, "unknown_cmd", STR_ERR_PROV_CMD);
    return;
  }

  provLastHandledPayload = raw;
  provLastHandledAtMs = millis();

  String ssid = doc["wifi_ssid"] | "";
  String pass = doc["wifi_pass"] | "";
  ssid.trim();
  if (ssid.length() == 0) {
    provSendResult(false, false, "", false, "missing_ssid", STR_ERR_PROV_SSID);
    return;
  }

  bool enableMqtt = doc["mqtt_enable"] | false;

  // Snapshot previous Wi-Fi state so we can restore it if connection fails (do NOT write NVS yet!)
  String prevSsid = wifiSSID;
  String prevPass = wifiPassword;
  bool prevConfigured = wifiConfigured;
  bool prevConnected = wifiConnected;
  IPAddress prevIp = localIP;

  // Apply candidate Wi-Fi credentials in RAM only and use the same startSTAConnection() as the web manager
  wifiSSID = ssid;
  wifiPassword = pass;
  wifiConfigured = true;
  provLastWifiDisconnectReason = 0;

  wifi_event_id_t evId = WiFi.onEvent(
    [](WiFiEvent_t event, WiFiEventInfo_t info) {
      if (event == ARDUINO_EVENT_WIFI_STA_DISCONNECTED) {
        provLastWifiDisconnectReason = info.wifi_sta_disconnected.reason;
      }
    },
    ARDUINO_EVENT_WIFI_STA_DISCONNECTED
  );

  Serial.printf("[Prov] Connecting to Wi-Fi SSID='%s' (timeout 30s)...\n", ssid.c_str());
  startSTAConnection();

  unsigned long startWifi = millis();
  wl_status_t stNow = WiFi.status();
  while (stNow != WL_CONNECTED && (millis() - startWifi) < 30000UL) {
    delay(150);
    yield();
    stNow = WiFi.status();
    if (stNow == WL_NO_SSID_AVAIL) {
      break;
    }
    // Exit early on explicit auth failure after giving the stack a moment to settle
    if ((millis() - startWifi) > 3500UL &&
        (provLastWifiDisconnectReason == 202 || // WIFI_REASON_AUTH_FAIL
         provLastWifiDisconnectReason == 15  || // WIFI_REASON_4WAY_HANDSHAKE_TIMEOUT
         provLastWifiDisconnectReason == 204)) { // WIFI_REASON_HANDSHAKE_TIMEOUT
      break;
    }
  }

  WiFi.removeEvent(evId);

  if (WiFi.status() != WL_CONNECTED) {
    wl_status_t failStatus = WiFi.status();
    uint8_t reason = provLastWifiDisconnectReason;
    String errCode = "timeout";
    String errText = STR_ERR_PROV_TIMEOUT;

    if (failStatus == WL_NO_SSID_AVAIL || reason == 201) { // WIFI_REASON_NO_AP_FOUND
      errCode = "ssid_not_found";
      errText = STR_ERR_PROV_SSID_NOT_FOUND;
    } else if (failStatus == WL_CONNECT_FAILED ||
               reason == 202 || // WIFI_REASON_AUTH_FAIL
               reason == 15  || // WIFI_REASON_4WAY_HANDSHAKE_TIMEOUT
               reason == 204 || // WIFI_REASON_HANDSHAKE_TIMEOUT
               reason == 14  || // WIFI_REASON_MIC_FAILURE
               reason == 205) { // WIFI_REASON_CONNECTION_FAIL
      errCode = "wrong_password";
      errText = STR_ERR_PROV_WRONG_PASS;
    }

    Serial.printf("[Prov] Wi-Fi failed: status=%d reason=%u code=%s\n",
                  (int)failStatus, (unsigned)reason, errCode.c_str());

    // Restore previous in-memory Wi-Fi state without modifying NVS; BLE provisioning remains active
    WiFi.disconnect(false);
    wifiSSID = prevSsid;
    wifiPassword = prevPass;
    wifiConfigured = prevConfigured;
    wifiConnected = prevConnected;
    localIP = prevIp;
    if (prevConfigured && prevSsid.length() > 0) {
      startSTAConnection();
    }

    provLastHandledAtMs = millis();
    provSendResult(false, false, "", false, errCode, errText);
    return;
  }

  // Wi-Fi connected — persist credentials to NVS now!
  checkSTAConnection();
  wifiConnected = true;
  localIP = WiFi.localIP();
  String ipStr = localIP.toString();
  Serial.printf("[Prov] Wi-Fi connected! IP=%s\n", ipStr.c_str());

  if (!saveWiFiConfig(ssid, pass)) {
    provLastHandledAtMs = millis();
    provSendResult(false, true, ipStr, false, "nvs_failed", STR_ERR_PROV_NVS);
    return;
  }

  if (!enableMqtt) {
    provLastHandledAtMs = millis();
    provSendResult(true, true, ipStr, false, "", "");
    return;
  }

#if !defined(FW_ROLE_HUB) || defined(BOARD_C3)
  // Role is compiled into firmware: Node cannot switch into Hub for MQTT Cloud
  provLastHandledAtMs = millis();
  provSendResult(true, true, ipStr, false, "mqtt_failed", STR_ERR_MQTT_HUB_ONLY);
  return;
#else
  String mHost    = doc["mqtt_host"] | String(DEFAULT_MQTT_HOST);
  uint16_t mPort  = doc["mqtt_port"] | 8883;
  String mUser    = doc["mqtt_user"] | String(DEFAULT_MQTT_USER);
  String mPass    = doc["mqtt_pass"] | "";
  String mPrefix  = doc["mqtt_prefix"] | String(DEFAULT_MQTT_PREFIX);
  bool updatePass = (mPass.length() > 0);
  saveMqttConfig(enableMqtt, mHost, mPort, mUser, mPass, updatePass, mPrefix,
                 mqttAllowMosfet, mqttAllowOta, mqttAllowEeprom);
  resetMqttConnection();

  Serial.printf("[Prov] Waiting for NTP & MQTT (%s:%d)...\n", mqttHost.c_str(), mqttPort);
  unsigned long startMqtt = millis();
  while (!mqttConnected && (millis() - startMqtt) < 20000UL) {
    handleMqttCloud();
    delay(150);
    yield();
  }

  if (!mqttConnected) {
    time_t nowSec = time(nullptr);
    struct tm tmNow;
    gmtime_r(&nowSec, &tmNow);
    int year = tmNow.tm_year + 1900;
    bool ntpOk = (year >= 2025);

    int st = mqttClient.state();
    char tlsBuf[128];
    tlsBuf[0] = '\0';
    int tlsErr = mqttTlsClient.lastError(tlsBuf, sizeof(tlsBuf));
    if (tlsErr != 0 && tlsBuf[0] == '\0') {
      mbedtls_strerror(tlsErr, tlsBuf, sizeof(tlsBuf));
    }

    String errCode = ntpOk ? "mqtt_failed" : "ntp_failed";
    String errText = ntpOk ? String(STR_ERR_PROV_MQTT_FAILED) : String(STR_ERR_PROV_NTP_FAILED);
    errText += " (rc=" + String(st);
    errText += ", NTP=" + (ntpOk ? ("OK(" + String(year) + ")") : String("NOT_SYNCED"));
    if (tlsErr != 0 || tlsBuf[0] != '\0') {
      errText += ", TLS=" + String(tlsErr) + " " + String(tlsBuf);
    } else if (mqttLastTlsErr != 0 || mqttLastTlsErrText.length() > 0) {
      errText += ", TLS=" + String(mqttLastTlsErr) + " " + mqttLastTlsErrText;
    }
    errText += ")";

    Serial.println("[Prov] MQTT diag: " + errText);
    provLastHandledAtMs = millis();
    provSendResult(true, true, ipStr, false, errCode, errText);
    return;
  }

  mqttPublishState();
  provLastHandledAtMs = millis();
  provSendResult(true, true, ipStr, true, "", "");
#endif
}

#else
// Repeater build: BLE provisioning stripped, but keep USB Serial ping response for post-flash verification
inline String provRepSerialBuffer = "";

inline void provSendPongRepeater() {
  StaticJsonDocument<320> pong;
  pong["ok"] = true;
  pong["pong"] = true;
  pong["role"] = FW_ROLE_CODE;
  pong["board"] = FW_BOARD_CODE;
  pong["lang"] = STR_LANG_CODE;
  pong["version"] = FW_VERSION;
  pong["imageKey"] = FW_IMAGE_KEY;
  pong["wifi"] = wifiConnected;

  String out;
  serializeJson(pong, out);
  Serial.println(out);
}

inline void initBleProvisioning() {}
inline void stopBleProvisioning() {}
inline void resumeBleProvisioning() {}
inline void resetBleProvisioningStateForDeinit() {}
inline void ensureBleProvisioningAdvertising() {}
inline void handleBleProvisioning() {
  while (Serial.available() > 0) {
    char c = (char)Serial.read();
    if (c == '\r') continue;
    if (c == '\n') {
      String line = provRepSerialBuffer;
      provRepSerialBuffer = "";
      line.trim();
      if (line.startsWith("{") && line.endsWith("}")) {
        StaticJsonDocument<128> cmdPeek;
        if (!deserializeJson(cmdPeek, line)) {
          const char* cmdVal = cmdPeek["cmd"] | "";
          if (strcmp(cmdVal, "ping") == 0) {
            provSendPongRepeater();
          }
        } else if (line.indexOf("\"cmd\"") >= 0 && line.indexOf("ping") >= 0) {
          provSendPongRepeater();
        }
      }
    } else if (provRepSerialBuffer.length() < 512) {
      provRepSerialBuffer += c;
    } else {
      provRepSerialBuffer = "";
    }
  }
}
#endif
