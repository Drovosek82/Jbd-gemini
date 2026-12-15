// mqtt_cloud.h — MQTT over TLS (HiveMQ Cloud / ISRG Root X1) + Remote HTTPS OTA for ROLE_WIFI_HUB (ESP32-S3)
#pragma once

#include "GLOBAL_STATE.h"

#ifndef FW_VERSION
#define FW_VERSION "dev"
#endif

#ifndef FW_APP_BIN_NAME
#define FW_APP_BIN_NAME "jbd_bms_esp32s3.app.bin"
#endif

// ─── MQTT & Remote OTA Config (inline state) ──────────────
inline bool mqttEnabled = false;
inline String mqttHost = "";
inline uint16_t mqttPort = 8883;
inline String mqttUser = "";
inline String mqttPass = "";
inline String mqttPrefix = "";
inline bool mqttAllowMosfet = false;
inline bool mqttAllowOta = false;

inline bool mqttConnected = false;
inline String mqttLastError = "";
inline String mqttOtaState = "idle";
inline String mqttOtaMessage = "";
inline bool mqttOtaRequested = false;
inline bool mqttNtpStarted = false;

inline String defaultMqttPrefix() {
  uint32_t chip = (uint32_t)(ESP.getEfuseMac() & 0xFFFFFF);
  char buf[32];
  snprintf(buf, sizeof(buf), "jbd/hub-%06x", (unsigned int)chip);
  return String(buf);
}

inline void loadMqttConfig() {
  Preferences p;
  p.begin("mqtt_cfg", true);
  mqttEnabled     = p.getBool("enabled", false);
  mqttHost        = p.getString("host", "");
  mqttPort        = p.getUShort("port", 8883);
  mqttUser        = p.getString("user", "");
  mqttPass        = p.getString("pass", "");
  mqttPrefix      = p.getString("prefix", "");
  mqttAllowMosfet = p.getBool("allow_mos", false);
  mqttAllowOta    = p.getBool("allow_ota", false);
  p.end();

  if (mqttPrefix.length() == 0) {
    mqttPrefix = defaultMqttPrefix();
  }
  if (mqttPort == 0) {
    mqttPort = 8883;
  }
}

inline bool saveMqttConfig(
  bool enabled,
  const String& host,
  uint16_t port,
  const String& user,
  const String& pass,
  bool updatePass,
  const String& prefix,
  bool allowMosfet,
  bool allowOta
) {
  String cleanHost = host;
  cleanHost.trim();
  String cleanPrefix = prefix;
  cleanPrefix.trim();
  while (cleanPrefix.endsWith("/")) cleanPrefix.remove(cleanPrefix.length() - 1);
  if (cleanPrefix.length() == 0) cleanPrefix = defaultMqttPrefix();
  if (port == 0) port = 8883;

  Preferences p;
  p.begin("mqtt_cfg", false);
  p.putBool("enabled", enabled);
  p.putString("host", cleanHost);
  p.putUShort("port", port);
  p.putString("user", user);
  if (updatePass) {
    p.putString("pass", pass);
  }
  p.putString("prefix", cleanPrefix);
  p.putBool("allow_mos", allowMosfet);
  p.putBool("allow_ota", allowOta);
  p.end();

  mqttEnabled     = enabled;
  mqttHost        = cleanHost;
  mqttPort        = port;
  mqttUser        = user;
  if (updatePass) mqttPass = pass;
  mqttPrefix      = cleanPrefix;
  mqttAllowMosfet = allowMosfet;
  mqttAllowOta    = allowOta;
  return true;
}

#ifndef BOARD_C3

#include <WiFiClientSecure.h>
#include <PubSubClient.h>
#include <HTTPUpdate.h>
#include <time.h>

// ─── Embedded Root CA Certificates (NO setInsecure!) ──────
// ISRG Root X1 (Let's Encrypt / HiveMQ Cloud) + DigiCert Global Root G2 (GitHub Releases / objects.githubusercontent.com)
static const char MQTT_AND_GITHUB_ROOT_CAS[] PROGMEM = R"EOF(
-----BEGIN CERTIFICATE-----
MIIFazCCA1OgAwIBAgIRAIIQz7DSQONZRGPgu2OCiwAwDQYJKoZIhvcNAQELBQAw
TzELMAkGA1UEBhMCVVMxKTAnBgNVBAoTIEludGVybmV0IFNlY3VyaXR5IFJlc2Vh
cmNoIEdyb3VwMRUwEwYDVQQDEwxJU1JHIFJvb3QgWDEwHhcNMTUwNjA0MTEwNDM4
WhcNMzUwNjA0MTEwNDM4WjBPMQswCQYDVQQGEwJVUzEpMCcGA1UEChMgSW50ZXJu
ZXQgU2VjdXJpdHkgUmVzZWFyY2ggR3JvdXAxFTATBgNVBAMTDElTUkcgUm9vdCBY
MTCCAiIwDQYJKoZIhvcNAQEBBQADggIPADCCAgoCggIBAK3oJHP0FDfzm54rVygc
h77ct984kIxuPOZXoHj3dcKi/vVqbvYATyjb3miGbESTtrFj/RQSa78f0uoxmyF+
0TM8ukj13Xnfs7j/EvEhmkvBioZxaUpmZmyPfjxwv60pIgbz5MDmgK7iS4+3mX6U
A5/TR5d8mUgjU+g4rk8Kb4Mu0UlXjIB0ttov0DiNewNwIRt18jA8+o+u3dpjq+sW
T8KOEUt+zwvo/7V3LvSye0rgTBIlDHCNAymg4VMk7BPZ7hm/ELNKjD+Jo2FR3qyH
B5T0Y3HsLuJvW5iB4YlcNHlsdu87kGJ55tukmi8mxdAQ4Q7e2RCOFvu396j3x+UC
B5iPNgiV5+I3lg02dZ77DnKxHZu8A/lJBdiB3QW0KtZB6awBdpUKD9jf1b0SHzUv
KBds0pjBqAlkd25HN7rOrFleaJ1/ctaJxQZBKT5ZPt0m9STJEadao0xAH0ahmbWn
OlFuhjuefXKnEgV4We0+UXgVCwOPjdAvBbI+e0ocS3MFEvzG6uBQE3xDk3SzynTn
jh8BCNAw1FtxNrQHusEwMFxIt4I7mKZ9YIqioymCzLq9gwQbooMDQaHWBfEbwrbw
qHyGO0aoSCqI3Haadr8faqU9GY/rOPNk3sgrDQoo//fb4hVC1CLQJ13hef4Y53CI
rU7m2Ys6xt0nUW7/vGT1M0NPAgMBAAGjQjBAMA4GA1UdDwEB/wQEAwIBBjAPBgNV
HRMBAf8EBTADAQH/MB0GA1UdDgQWBBR5tFnme7bl5AFzgAiIyBpY9umbbjANBgkq
hkiG9w0BAQsFAAOCAgEAVR9YqbyyqFDQDLHYGmkgJykIrGF1XIpu+ILlaS/V9lZL
ubhzEFnTIZd+50xx+7LSYK05qAvqFyFWhfFQDlnrzuBZ6brJFe+GnY+EgPbk6ZGQ
3BebYhtF8GaV0nxvwuo77x/Py9auJ/GpsMiu/X1+mvoiBOv/2X/qkSsisRcOj/KK
NFtY2PwByVS5uCbMiogziUwthDyC3+6WVwW6LLv3xLfHTjuCvjHIInNzktHCgKQ5
ORAzI4JMPJ+GslWYHb4phowim57iaztXOoJwTdwJx4nLCgdNbOhdjsnvzqvHu7Ur
TkXWStAmzOVyyghqpZXjFaH3pO3JLF+l+/+sKAIuvtd7u+Nxe5AW0wdeRlN8NwdC
jNPElpzVmbUq4JUagEiuTDkHzsxHpFKVK7q4+63SM1N95R1NbdWhscdCb+ZAJzVc
oyi3B43njTOQ5yOf+1CceWxG1bQVs5ZufpsMljq4Ui0/1lvh+wjChP4kqKOJ2qxq
4RgqsahDYVvTH9w7jXbyLeiNdd8XM2w9U/t7y0Ff/9yi0GE44Za4rF2LN9d11TPA
mRGunUHBcnWEvgJBQl9nJEiU0Zsnvgc/ubhPgXRR4Xq37Z0j4r7g1SgEEzwxA57d
emyPxgcYxn/eR44/KJ4EBs+lVDR3veyJm+kXQ99b21/+jh5Xos1AnX5iItreGCc=
-----END CERTIFICATE-----
-----BEGIN CERTIFICATE-----
MIIDjjCCAnagAwIBAgIQAzrx5qcRqaC7KGSxHQn65TANBgkqhkiG9w0BAQsFADBh
MQswCQYDVQQGEwJVUzEVMBMGA1UEChMMRGlnaUNlcnQgSW5jMRkwFwYDVQQLExB3
d3cuZGlnaWNlcnQuY29tMSAwHgYDVQQDExdEaWdpQ2VydCBHbG9iYWwgUm9vdCBH
MjAeFw0xMzA4MDExMjAwMDBaFw0zODAxMTUxMjAwMDBaMGExCzAJBgNVBAYTAlVT
MRUwEwYDVQQKEwxEaWdpQ2VydCBJbmMxGTAXBgNVBAsTEHd3dy5kaWdpY2VydC5j
b20xIDAeBgNVBAMTF0RpZ2lDZXJ0IEdsb2JhbCBSb290IEcyMIIBIjANBgkqhkiG
9w0BAQEFAAOCAQ8AMIIBCgKCAQEAuzfNNNx7a8myaJCtSnX/RrohCgiN9RlUyfuI
2/Ou8jqJkTx65qsGGmvPrC3oXgkkRLpimn7Wo6h+4FR1IAWsULecYxpsMNzaHxmx
1x7e/dfgy5SDN67sH0NO3Xss0r0upS/kqbitOtSZpLYl6ZtrAGCSYP9PIUkY92eQ
q2EGnI/yuum06ZIya7XzV+hdG82MHauVBJVJ8zUtluNJbd134/tJS7SsVQepj5Wz
tCO7TG1F8PapspUwtP1MVYwnSlcUfIKdzXOS0xZKBgyMUNGPHgm+F6HmIcr9g+UQ
vIOlCsRnKPZzFBQ9RnbDhxSJITRNrw9FDKZJobq7nMWxM4MphQIDAQABo0IwQDAP
BgNVHRMBAf8EBTADAQH/MA4GA1UdDwEB/wQEAwIBhjAdBgNVHQ4EFgQUTiJUIBiV
5uNu5g/6+rkS7QYXjzkwDQYJKoZIhvcNAQELBQADggEBAGBnKJRvDkhj6zHd6mcY
1Yl9PMWLSn/pvtsrF9+wX3N3KjITOYFnQoQj8kVnNeyIv/iPsGEMNKSuIEyExtv4
NeF22d+mQrvHRAiGfzZ0JFrabA0UWTW98kndth/Jsw1HKj2ZL7tcu7XUIOGZX1NG
Fdtom/DzMNU+MeKNhJ7jitralj41E6Vf8PlwUHBHQRFXGU7Aj64GxJUTFy8bJZ91
8rGOmaFvE7FBcf6IKshPECBV1/MUReXgRPTqh5Uykw7+U0b6LJ3/iyK5S9kJRaTe
pLiaWN0bfVKfjllDiIGknibVb63dDcY3fe0Dkhvld1927jyNxF1WW6LZZm6zNTfl
MrY=
-----END CERTIFICATE-----
)EOF";

inline WiFiClientSecure mqttTlsClient;
inline PubSubClient mqttClient(mqttTlsClient);
inline bool mqttClientConfigured = false;
inline unsigned long lastMqttReconnectAttempt = 0;
inline unsigned long lastMqttPublishMs = 0;

inline String mqttTopic(const char* suffix) {
  return mqttPrefix + "/" + suffix;
}

inline void mqttPublishOtaStatus(const char* state, const String& msg) {
  mqttOtaState = String(state);
  mqttOtaMessage = msg;
  if (!mqttClient.connected()) return;

  StaticJsonDocument<256> doc;
  doc["state"] = state;
  doc["version"] = FW_VERSION;
  doc["message"] = msg;
  doc["allowOta"] = mqttAllowOta;
  String out;
  serializeJson(doc, out);
  mqttClient.publish(mqttTopic("ota").c_str(), out.c_str(), true);
}

inline void mqttPublishState() {
  if (!mqttClient.connected()) return;

  DynamicJsonDocument doc(4096);
  doc["role"] = deviceRole;
  doc["channel"] = hubChannel;
  doc["fwVersion"] = FW_VERSION;
  doc["allowMosfet"] = mqttAllowMosfet;
  doc["allowOta"] = mqttAllowOta;
  doc["otaState"] = mqttOtaState;
  doc["otaMessage"] = mqttOtaMessage;
  doc["wifiConnected"] = wifiConnected;
  doc["wifiInfo"] = wifiConnected ? localIP.toString() : "";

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
      o["name"] = String(st.name);
      o["online"] = online;
      o["bmsConnected"] = online && st.bmsConnected;
      o["lastSeenSec"] = st.hasData ? (unsigned long)((now - st.lastSeenMs) / 1000UL) : 999999UL;
      o["voltage"] = st.totalVoltage;
      o["current"] = st.current;
      o["soc"] = st.soc;
      o["power"] = pwr;
      o["capacityRemaining"] = st.capacityRemaining;
      o["capacityTotal"] = st.capacityTotal;
      o["cellCount"] = st.cellCount;
      JsonArray tArr = o.createNestedArray("temperatures");
      for (uint8_t t = 0; t < st.tempSensorCount && t < 6; t++) {
        tArr.add(st.temperatures[t]);
      }
      JsonArray cArr = o.createNestedArray("cellVoltages");
      for (uint8_t c = 0; c < st.cellCount && c < 24; c++) {
        cArr.add(st.cellVoltages[c]);
      }
    }
  }

  doc["totalPower"] = totalPower;
  doc["totalCapacityAh"] = totalCap;
  doc["remainingCapacityAh"] = remCap;
  doc["onlineCount"] = onlineCnt;

  String out;
  serializeJson(doc, out);
  mqttClient.publish(mqttTopic("state").c_str(), out.c_str(), true);
}

inline void performRemoteHubOta() {
  if (!mqttAllowOta) {
    mqttPublishOtaStatus("error", "Remote OTA disabled in Hub settings");
    return;
  }

  String otaUrl = String("https://github.com/Drovosek82/Jbd-gemini/releases/download/firmware-latest/") + FW_APP_BIN_NAME;
  Serial.printf("[OTA-HTTPS] Starting remote update from %s\n", otaUrl.c_str());
  mqttPublishOtaStatus("downloading", "Downloading firmware from GitHub...");
  mqttClient.loop();

  WiFiClientSecure otaClient;
  otaClient.setCACert(MQTT_AND_GITHUB_ROOT_CAS);

  httpUpdate.setFollowRedirects(HTTPC_STRICT_FOLLOW_REDIRECTS);
  httpUpdate.rebootOnUpdate(false);

  t_httpUpdate_return ret = httpUpdate.update(otaClient, otaUrl);
  switch (ret) {
    case HTTP_UPDATE_FAILED: {
      String err = httpUpdate.getLastErrorString();
      Serial.printf("[OTA-HTTPS] Failed (%d): %s\n", httpUpdate.getLastError(), err.c_str());
      mqttPublishOtaStatus("error", String("OTA failed: ") + err);
      break;
    }
    case HTTP_UPDATE_NO_UPDATES:
      Serial.println("[OTA-HTTPS] No updates available");
      mqttPublishOtaStatus("idle", "No updates available");
      break;
    case HTTP_UPDATE_OK:
      Serial.println("[OTA-HTTPS] Update OK! Restarting...");
      mqttPublishOtaStatus("success", "Update installed, restarting...");
      mqttClient.loop();
      delay(400);
      shouldRestart = true;
      break;
  }
}

inline void onMqttMessage(char* topic, byte* payload, unsigned int length) {
  String t = String(topic);
  if (t != mqttTopic("cmd")) return;
  if (length == 0 || length > 256) return;

  char buf[257];
  memcpy(buf, payload, length);
  buf[length] = '\0';

  StaticJsonDocument<256> doc;
  if (deserializeJson(doc, buf)) {
    Serial.println("[MQTT] Invalid JSON in /cmd");
    return;
  }

  // Command 1: Remote MOSFET control (same validation as POST /api/bms/mosfet)
  if (doc.containsKey("node") && doc.containsKey("mask")) {
    if (!mqttAllowMosfet) {
      Serial.println("[MQTT] MOSFET cmd ignored (remote control disabled)");
      return;
    }
    int n = doc["node"].as<int>();
    int mask = doc["mask"].as<int>();
    if (n < 1 || n > MESH_MAX_NODES || mask < 0 || mask > 3) {
      Serial.printf("[MQTT] Invalid MOSFET cmd: node=%d mask=%d\n", n, mask);
      return;
    }
    uint8_t st = 0;
    bool ok = sendMeshMosfetAndWait((uint8_t)n, (uint8_t)mask, st);
    Serial.printf("[MQTT] MOSFET cmd node=%d mask=%d ok=%d status=%d\n", n, mask, ok, st);
    mqttPublishState();
    return;
  }

  // Command 2: Remote Hub OTA update (no URL accepted!)
  if (doc.containsKey("ota") && String(doc["ota"].as<const char*>()) == "update") {
    if (!mqttAllowOta) {
      mqttPublishOtaStatus("error", "Remote OTA disabled in Hub settings");
      return;
    }
    mqttOtaRequested = true;
    return;
  }
}

inline void mqttReconnectNonBlocking() {
  unsigned long now = millis();
  if (now - lastMqttReconnectAttempt < 7000) return;
  lastMqttReconnectAttempt = now;

  if (!mqttClientConfigured) {
    mqttTlsClient.setCACert(MQTT_AND_GITHUB_ROOT_CAS);
    mqttClient.setServer(mqttHost.c_str(), mqttPort);
    mqttClient.setCallback(onMqttMessage);
    mqttClient.setBufferSize(4096);
    mqttClient.setSocketTimeout(5);
    mqttClientConfigured = true;
  }

  String clientId = "jbd-hub-" + String((uint32_t)(ESP.getEfuseMac() & 0xFFFFFF), HEX);
  String willTopic = mqttTopic("status");
  Serial.printf("[MQTT] Connecting to %s:%d as %s...\n", mqttHost.c_str(), mqttPort, clientId.c_str());

  bool ok = mqttClient.connect(
    clientId.c_str(),
    mqttUser.length() > 0 ? mqttUser.c_str() : nullptr,
    mqttPass.length() > 0 ? mqttPass.c_str() : nullptr,
    willTopic.c_str(),
    1,
    true,
    "offline"
  );

  if (ok) {
    mqttConnected = true;
    mqttLastError = "";
    Serial.println("[MQTT] Connected (TLS verified)");
    mqttClient.publish(willTopic.c_str(), "online", true);
    if (mqttAllowMosfet || mqttAllowOta) {
      mqttClient.subscribe(mqttTopic("cmd").c_str());
    }
    mqttPublishOtaStatus(mqttOtaState.c_str(), mqttOtaMessage.length() > 0 ? mqttOtaMessage : "Ready");
    mqttPublishState();
    lastMqttPublishMs = millis();
  } else {
    mqttConnected = false;
    int st = mqttClient.state();
    mqttLastError = "MQTT error state=" + String(st);
    Serial.printf("[MQTT] Connect failed, rc=%d\n", st);
  }
}

inline void resetMqttConnection() {
  if (mqttClient.connected()) {
    mqttClient.publish(mqttTopic("status").c_str(), "offline", true);
    mqttClient.disconnect();
  }
  mqttConnected = false;
  mqttClientConfigured = false;
  lastMqttReconnectAttempt = 0;
}

inline void handleMqttCloud() {
  if (deviceRole != ROLE_WIFI_HUB) return;

  if (!mqttEnabled || mqttHost.length() == 0) {
    if (mqttConnected) resetMqttConnection();
    return;
  }

  if (!wifiConnected) {
    mqttConnected = false;
    return;
  }

  if (!mqttNtpStarted) {
    configTime(0, 0, "pool.ntp.org", "time.google.com");
    mqttNtpStarted = true;
    Serial.println("[MQTT] NTP time sync started for TLS certificate validation");
  }

  time_t nowSec = time(nullptr);
  if (nowSec < 1700000000) {
    mqttLastError = "Waiting for NTP time sync (TLS)";
    return;
  }

  if (!mqttClient.connected()) {
    mqttConnected = false;
    mqttReconnectNonBlocking();
    return;
  }

  mqttConnected = true;
  mqttClient.loop();

  if (mqttOtaRequested) {
    mqttOtaRequested = false;
    performRemoteHubOta();
    return;
  }

  unsigned long now = millis();
  if (now - lastMqttPublishMs >= 5000) {
    lastMqttPublishMs = now;
    mqttPublishState();
  }
}

#else
// ESP32-C3 (no ROLE_WIFI_HUB) stubs
inline void resetMqttConnection() {}
inline void handleMqttCloud() {}
inline void mqttPublishState() {}
inline void mqttPublishOtaStatus(const char* state, const String& msg) {
  mqttOtaState = String(state);
  mqttOtaMessage = msg;
}
#endif
