// ble_provision.h — BLE GATT Provisioning Service for Onboarding Wizard (Wi-Fi + EMQX Cloud MQTT)
#pragma once

#include "GLOBAL_STATE.h"
#include <BLEServer.h>
#include <BLEUtils.h>
#include <BLE2902.h>

#define PROV_SERVICE_UUID  "7b4f0001-3c9e-4c2d-9f44-6e8b9a1c2d01"
#define PROV_CHAR_RX_UUID  "7b4f0002-3c9e-4c2d-9f44-6e8b9a1c2d01"
#define PROV_CHAR_TX_UUID  "7b4f0003-3c9e-4c2d-9f44-6e8b9a1c2d01"

inline BLEServer* provServer = nullptr;
inline BLECharacteristic* provTxChar = nullptr;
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
inline String provLastErr = "";

inline void provSendResult(bool ok, bool wifiOk, const String& ipStr, bool mqttOk, const String& errMsg) {
  provLastOk = ok;
  provLastWifiOk = wifiOk;
  provLastIp = ipStr;
  provLastMqttOk = mqttOk;
  provLastErr = errMsg;

  StaticJsonDocument<512> res;
  res["ok"] = ok;
  res["wifi"] = wifiOk;
  res["ip"] = ipStr;
  res["mqtt"] = mqttOk;
  res["error"] = errMsg;

  String out;
  serializeJson(res, out);
  Serial.println(out);

  if (provTxChar != nullptr) {
    provTxChar->setValue((uint8_t*)out.c_str(), out.length());
    provTxChar->notify();
  }
}

class ProvServerCallbacks : public BLEServerCallbacks {
  void onConnect(BLEServer* s) override {
    Serial.println("[BLE-Prov] Client connected");
  }
  void onDisconnect(BLEServer* s) override {
    if (!provBleActive) {
      Serial.println("[BLE-Prov] Client disconnected (provisioning stopped, not restarting advertising)");
      return;
    }
    Serial.println("[BLE-Prov] Client disconnected, restarting advertising");
    delay(100);
    BLEDevice::startAdvertising();
  }
};

class ProvRxCallbacks : public BLECharacteristicCallbacks {
  void onWrite(BLECharacteristic* c) override {
    std::string val = c->getValue();
    if (val.empty()) return;
    String chunk = String(val.c_str());

    // Start fresh buffer when receiving the beginning of a JSON object
    if (chunk.startsWith("{")) {
      provRxBuffer = chunk;
    } else {
      provRxBuffer += chunk;
    }

    if (provRxBuffer.length() > 1536) {
      provRxBuffer = "";
      return;
    }

    // Trigger deferred processing once we have a complete JSON object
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
  if (provBleInitialized) return;
  if (!BLEDevice::getInitialized()) {
    uint32_t chip = (uint32_t)(ESP.getEfuseMac() & 0xFFFF);
    char devName[32];
    snprintf(devName, sizeof(devName), "JBD-Setup-%04X", (unsigned int)chip);
    BLEDevice::init(devName);
  }
  BLEDevice::setMTU(256);

  provServer = BLEDevice::createServer();
  provServer->setCallbacks(new ProvServerCallbacks());

  BLEService* svc = provServer->createService(PROV_SERVICE_UUID);

  provTxChar = svc->createCharacteristic(
    PROV_CHAR_TX_UUID,
    BLECharacteristic::PROPERTY_READ | BLECharacteristic::PROPERTY_NOTIFY
  );
  provTxChar->addDescriptor(new BLE2902());

  BLECharacteristic* rxChar = svc->createCharacteristic(
    PROV_CHAR_RX_UUID,
    BLECharacteristic::PROPERTY_WRITE | BLECharacteristic::PROPERTY_WRITE_NR
  );
  rxChar->setCallbacks(new ProvRxCallbacks());

  svc->start();

  BLEAdvertising* adv = BLEDevice::getAdvertising();
  adv->addServiceUUID(PROV_SERVICE_UUID);
  adv->setScanResponse(true);
  adv->setMinPreferred(0x06);
  adv->setMinPreferred(0x12);
  BLEDevice::startAdvertising();

  provBleInitialized = true;
  provBleActive = true;
  Serial.println("[BLE-Prov] Provisioning GATT service started");
}

inline void stopBleProvisioning() {
  if (!provBleActive && !provBleInitialized) return;
  provBleActive = false;
  if (BLEDevice::getInitialized()) {
    BLEAdvertising* adv = BLEDevice::getAdvertising();
    if (adv != nullptr) {
      adv->stop();
    }
  }
  Serial.println("[BLE-Prov] Advertising stopped — BLE radio freed for JBD BMS polling");
}

inline void provPollSerial() {
  while (Serial.available() > 0) {
    char c = (char)Serial.read();
    if (c == '\r') continue;
    if (c == '\n') {
      String line = provSerialBuffer;
      provSerialBuffer = "";
      line.trim();
      if (line.startsWith("{") && line.indexOf("\"cmd\"") >= 0 && line.indexOf("provision") >= 0) {
        provPendingPayload = line;
        provPending = true;
        return;
      }
    } else if (provSerialBuffer.length() < 1024) {
      provSerialBuffer += c;
    } else {
      // Prevent unbounded growth on noisy/binary input
      provSerialBuffer = "";
    }
  }
}

inline void handleBleProvisioning() {
  if (!provPending) {
    provPollSerial();
  }
  if (!provPending) return;
  provPending = false;
  String raw = provPendingPayload;
  provPendingPayload = "";

  // Deduplicate immediate USB retry (sent 500ms apart) and echo last result without reconnecting
  if (provLastHandledAtMs > 0 && (millis() - provLastHandledAtMs) < 10000UL && raw == provLastHandledPayload) {
    provSendResult(provLastOk, provLastWifiOk, provLastIp, provLastMqttOk, provLastErr);
    return;
  }

  DynamicJsonDocument doc(1536);
  if (deserializeJson(doc, raw)) {
    provSendResult(false, false, "", false, "Некоректний JSON команди налаштування");
    return;
  }

  String cmd = doc["cmd"] | "";
  if (cmd != "provision") {
    provSendResult(false, false, "", false, "Невідома команда (очікується provision)");
    return;
  }

  provLastHandledPayload = raw;
  provLastHandledAtMs = millis();

  String ssid = doc["wifi_ssid"] | "";
  String pass = doc["wifi_pass"] | "";
  ssid.trim();
  if (ssid.length() == 0) {
    provSendResult(false, false, "", false, "Не вказано назву домашньої Wi-Fi мережі (SSID)");
    return;
  }

  bool enableMqtt = doc["mqtt_enable"] | false;
  String mHost    = doc["mqtt_host"] | String(DEFAULT_MQTT_HOST);
  uint16_t mPort  = doc["mqtt_port"] | DEFAULT_MQTT_PORT;
  String mUser    = doc["mqtt_user"] | String(DEFAULT_MQTT_USER);
  String mPass    = doc["mqtt_pass"] | "";
  String mPrefix  = doc["mqtt_prefix"] | String(DEFAULT_MQTT_PREFIX);

  // Save Wi-Fi config to NVS
  if (!saveWiFiConfig(ssid, pass)) {
    provSendResult(false, false, "", false, "Помилка збереження Wi-Fi у пам'яті NVS");
    return;
  }

  // Save MQTT config to NVS (keep existing permissions unchanged)
  bool updatePass = (mPass.length() > 0);
  saveMqttConfig(enableMqtt, mHost, mPort, mUser, mPass, updatePass, mPrefix,
                 mqttAllowMosfet, mqttAllowOta, mqttAllowEeprom);
  resetMqttConnection();

  // Connect to Wi-Fi STA and wait up to 15 seconds for IP address
  Serial.printf("[BLE-Prov] Connecting to Wi-Fi SSID='%s'...\n", ssid.c_str());
  WiFi.disconnect(false);
  delay(150);
  WiFi.begin(ssid.c_str(), pass.c_str());

  unsigned long startWifi = millis();
  while (WiFi.status() != WL_CONNECTED && (millis() - startWifi) < 15000UL) {
    delay(150);
    yield();
  }

  if (WiFi.status() != WL_CONNECTED) {
    wifiConnected = false;
    provSendResult(false, false, "", false,
                   "Не вдалося підключитися до Wi-Fi. Перевірте SSID і пароль.");
    return;
  }

  wifiConnected = true;
  localIP = WiFi.localIP();
  String ipStr = localIP.toString();
  Serial.printf("[BLE-Prov] Wi-Fi connected! IP=%s\n", ipStr.c_str());

  // Local-only mode: done!
  if (!enableMqtt) {
    provSendResult(true, true, ipStr, false, "");
    delay(150);
    stopBleProvisioning();
    return;
  }

#ifdef BOARD_C3
  provSendResult(false, true, ipStr, false,
                 "ESP32-C3 не підтримує роль Wi-Fi Хаб (MQTT). Wi-Fi підключено локально.");
  return;
#else
  // Ensure ESP32-S3 switches to ROLE_WIFI_HUB when MQTT Cloud is enabled during onboarding
  if (deviceRole != ROLE_WIFI_HUB) {
    saveMeshConfig(ROLE_WIFI_HUB, nodeId, nodeName, hubChannel);
    Serial.println("[Prov] Role switched to ROLE_WIFI_HUB for MQTT Cloud");
  }

  // MQTT mode: ensure hub tries to sync NTP and connect to EMQX Cloud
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

    String stHint =
      (st == -2) ? "мережа/DNS/TLS" :
      (st == -4) ? "таймаут" :
      (st == 4)  ? "невірний логін/пароль" :
      (st == 5)  ? "відмова ACL" : "";

    String err = "Wi-Fi OK, MQTT rc=" + String(st);
    if (stHint.length() > 0) err += " (" + stHint + ")";
    err += ", NTP=" + (ntpOk ? ("OK(" + String(year) + ")") : ("НЕ СИНХР(" + String((long)nowSec) + ")"));
    if (tlsErr != 0 || tlsBuf[0] != '\0') {
      err += ", TLS=" + String(tlsErr) + " (" + String(tlsBuf) + ")";
    } else if (mqttLastTlsErr != 0 || mqttLastTlsErrText.length() > 0) {
      err += ", TLS=" + String(mqttLastTlsErr) + " (" + mqttLastTlsErrText + ")";
    }
    if (mqttLastError.length() > 0 && st == 0) {
      err += " | " + mqttLastError;
    }

    Serial.println("[Prov] MQTT diag: " + err);
    provSendResult(false, true, ipStr, false, err);
    return;
  }

  // Publish fresh state & online status immediately
  mqttPublishState();
  provSendResult(true, true, ipStr, true, "");
  delay(150);
  stopBleProvisioning();
#endif
}
