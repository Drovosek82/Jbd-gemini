// mqtt_cloud.h — MQTT over TLS + Remote HTTPS Manifest OTA (FW_ROLE_HUB on ESP32-S3 only)
#pragma once

#include "GLOBAL_STATE.h"

#if defined(FW_ROLE_HUB) && !defined(BOARD_C3)

// Ensure PubSubClient buffer size constant is at least 24576 bytes
#ifndef MQTT_MAX_PACKET_SIZE
#define MQTT_MAX_PACKET_SIZE 24576
#elif MQTT_MAX_PACKET_SIZE < 20000
#undef MQTT_MAX_PACKET_SIZE
#define MQTT_MAX_PACKET_SIZE 24576
#endif
static const uint16_t MQTT_MIN_BUFFER_SIZE = 24576;

// ─── Default EMQX Cloud Settings (used when NVS is empty) ──
#ifndef DEFAULT_APP_URL
#define DEFAULT_APP_URL ""
#endif
static const char* DEFAULT_MQTT_HOST   = "";
static const uint16_t DEFAULT_MQTT_PORT = 0;
static const char* DEFAULT_MQTT_USER   = "";
static const char* DEFAULT_MQTT_PREFIX = "";
static const char* FIRMWARE_MANIFEST_URL = "https://raw.githubusercontent.com/Drovosek82/Jbd-gemini/firmware-bin/manifest.json";

// ─── MQTT & Remote OTA Config (inline state) ──────────────
inline bool mqttEnabled = false;
inline String mqttHost = DEFAULT_MQTT_HOST;
inline uint16_t mqttPort = DEFAULT_MQTT_PORT;
inline String mqttUser = DEFAULT_MQTT_USER;
inline String mqttPass = "";
inline String mqttPrefix = DEFAULT_MQTT_PREFIX;
inline String mqttAppUrl = DEFAULT_APP_URL;
inline bool mqttAllowMosfet = false;
inline bool mqttAllowOta = false;
inline bool mqttAllowEeprom = false;
inline bool mqttAllowNodeDirectOta = true;

inline bool mqttConnected = false;
inline String mqttLastError = "";
inline int mqttLastState = 0;
inline int mqttLastTlsErr = 0;
inline String mqttLastTlsErrText = "";
inline String mqttOtaState = "idle";
inline String mqttOtaMessage = "";
inline uint8_t mqttOtaPercent = 0;
inline bool mqttOtaRequested = false;
inline bool mqttOtaIsRollback = false;
inline bool hubNodeOtaRollback = false;
inline bool mqttNtpStarted = false;
inline unsigned long mqttHubOtaErrorAtMs = 0;
inline unsigned long hubNodeOtaErrorAtMs = 0;
inline bool hubNodeOtaUsedSta = false;
inline bool hubNodeOtaFallbackDone = false;
inline unsigned long hubNodeOtaFallbackSendAtMs = 0;

// Direct Wi-Fi Node OTA negotiation state (Hub)
inline bool hubNodeOtaModeDirectWait = false;
inline bool hubNodeOtaForceDirect = false;
inline bool hubNodeOtaDirectAccepted = false;
inline uint8_t hubNodeOtaDirectAttempts = 0;
inline unsigned long hubNodeOtaLastDirectTxMs = 0;
inline String hubNodeOtaLastSource = "mesh";
inline String hubNodeOtaDirectTargetKey = "";
inline MeshOtaDirectCmdPayload hubNodeOtaLastDirectCmd;
inline unsigned long lastHubOtaAvailCheckMs = 0;
static const unsigned long HUB_OTA_AVAIL_INTERVAL_MS = 6UL * 3600UL * 1000UL;

// ─── Command Subscription Self-Check Probe (QoS 0, non-retained) ───
static const unsigned long MQTT_CMD_PROBE_TIMEOUT_MS  = 4000UL;
static const unsigned long MQTT_CMD_PROBE_INTERVAL_MS = 600000UL; // 10 min
inline bool mqttCmdSubProbePending = false;
inline bool mqttCmdSubProbeDone = false;
inline bool mqttCmdSubscribed = false;
inline volatile bool mqttCmdSubProbeMatched = false;
inline unsigned long mqttCmdSubProbeSentMs = 0;
inline unsigned long mqttCmdSubLastProbeMs = 0;
inline char mqttCmdSubProbeId[16] = "";

inline String mqttCmdSubAclRule() {
  String p = mqttPrefix;
  p.trim();
  while (p.startsWith("/")) p.remove(0, 1);
  int slash = p.indexOf('/');
  String root = (slash > 0) ? p.substring(0, slash) : p;
  if (root.length() == 0) root = "jbd";
  return root + "/+/hubs/+/cmd";
}

inline void mqttResetCmdSubProbe() {
  mqttCmdSubProbePending = false;
  mqttCmdSubProbeDone = false;
  mqttCmdSubscribed = false;
  mqttCmdSubProbeMatched = false;
  mqttCmdSubProbeSentMs = 0;
  mqttCmdSubLastProbeMs = 0;
  mqttCmdSubProbeId[0] = '\0';
}

inline String defaultMqttPrefix() {
  return String(DEFAULT_MQTT_PREFIX);
}

inline void loadMqttConfig() {
  Preferences p;
  p.begin("mqtt_cfg", true);
  mqttEnabled     = p.getBool("enabled", false);
  mqttHost        = p.getString("host", DEFAULT_MQTT_HOST);
  mqttPort        = p.getUShort("port", DEFAULT_MQTT_PORT);
  mqttUser        = p.getString("user", DEFAULT_MQTT_USER);
  mqttPass        = p.getString("pass", "");
  mqttPrefix      = p.getString("prefix", DEFAULT_MQTT_PREFIX);
  mqttAppUrl      = p.getString("app_url", DEFAULT_APP_URL);
  mqttAllowMosfet = p.getBool("allow_mos", false);
  mqttAllowOta    = p.getBool("allow_ota", false);
  mqttAllowEeprom = p.getBool("allow_eep", false);
  mqttAllowNodeDirectOta = p.getBool("allow_ndir", true);
  p.end();

  mqttHost.trim();
  mqttUser.trim();
  mqttPrefix.trim();
  mqttAppUrl.trim();
  while (mqttPrefix.startsWith("/")) mqttPrefix.remove(0, 1);
  while (mqttPrefix.endsWith("/")) mqttPrefix.remove(mqttPrefix.length() - 1);
  while (mqttAppUrl.endsWith("/")) mqttAppUrl.remove(mqttAppUrl.length() - 1);
  if (mqttHost.length() == 0) mqttHost = DEFAULT_MQTT_HOST;
  if (mqttUser.length() == 0) mqttUser = DEFAULT_MQTT_USER;
  if (mqttPrefix.length() == 0) mqttPrefix = defaultMqttPrefix();
  if (mqttAppUrl.length() == 0) mqttAppUrl = DEFAULT_APP_URL;
  if (mqttPort == 0) mqttPort = DEFAULT_MQTT_PORT;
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
  bool allowOta,
  bool allowEeprom = false,
  bool updateAppUrl = false,
  const String& appUrl = "",
  bool updateAllowNodeDirect = false,
  bool allowNodeDirect = true
) {
  String cleanHost = host;
  cleanHost.trim();
  String cleanPrefix = prefix;
  cleanPrefix.trim();
  while (cleanPrefix.startsWith("/")) cleanPrefix.remove(0, 1);
  while (cleanPrefix.endsWith("/")) cleanPrefix.remove(cleanPrefix.length() - 1);
  if (port == 0 && (enabled || cleanHost.length() > 0)) port = 8883;
  String cleanAppUrl = appUrl;
  cleanAppUrl.trim();
  while (cleanAppUrl.endsWith("/")) cleanAppUrl.remove(cleanAppUrl.length() - 1);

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
  p.putBool("allow_eep", allowEeprom);
  if (updateAllowNodeDirect) {
    p.putBool("allow_ndir", allowNodeDirect);
  }
  if (updateAppUrl) {
    p.putString("app_url", cleanAppUrl);
  }
  p.end();

  mqttEnabled     = enabled;
  mqttHost        = cleanHost;
  mqttPort        = port;
  mqttUser        = user;
  if (updatePass) mqttPass = pass;
  mqttPrefix      = cleanPrefix;
  mqttAllowMosfet = allowMosfet;
  mqttAllowOta    = allowOta;
  mqttAllowEeprom = allowEeprom;
  if (updateAllowNodeDirect) mqttAllowNodeDirectOta = allowNodeDirect;
  if (updateAppUrl) mqttAppUrl = cleanAppUrl;
  saveBackupSettingsToNvs();
  return true;
}

#pragma push_macro("Serial")
#undef Serial
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <PubSubClient.h>
#include <HTTPUpdate.h>
#include <time.h>
#include <mbedtls/error.h>
#include <MD5Builder.h>
#pragma pop_macro("Serial")

#ifndef JBD_ROOT_CAS_DEFINED
#define JBD_ROOT_CAS_DEFINED
// ─── Embedded Root CA Certificates (NO setInsecure!) ──────
// ISRG Root X1 (Let's Encrypt) + DigiCert Global Root G2 + DigiCert Global Root CA G1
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
-----BEGIN CERTIFICATE-----
MIIDrzCCApegAwIBAgIQCDvgVpBCRrGhdWrJWZHHSjANBgkqhkiG9w0BAQUFADBh
MQswCQYDVQQGEwJVUzEVMBMGA1UEChMMRGlnaUNlcnQgSW5jMRkwFwYDVQQLExB3
d3cuZGlnaWNlcnQuY29tMSAwHgYDVQQDExdEaWdpQ2VydCBHbG9iYWwgUm9vdCBD
QTAeFw0wNjExMTAwMDAwMDBaFw0zMTExMTAwMDAwMDBaMGExCzAJBgNVBAYTAlVT
MRUwEwYDVQQKEwxEaWdpQ2VydCBJbmMxGTAXBgNVBAsTEHd3dy5kaWdpY2VydC5j
b20xIDAeBgNVBAMTF0RpZ2lDZXJ0IEdsb2JhbCBSb290IENBMIIBIjANBgkqhkiG
9w0BAQEFAAOCAQ8AMIIBCgKCAQEA4jvhEXLeqKTTo1eqUKKPC3eQyaKl7hLOllsB
CSDMAZOnTjC3U/dDxGkAV53ijSLdhwZAAIEJzs4bg7/fzTtxRuLWZscFs3YnFo97
nh6Vfe63SKMI2tavegw5BmV/Sl0fvBf4q77uKNd0f3p4mVmFaG5cIzJLv07A6Fpt
43C/dxC//AH2hdmoRBBYMql1GNXRor5H4idq9Joz+EkIYIvUX7Q6hL+hqkpMfT7P
T19sdl6gSzeRntwi5m3OFBqOasv+zbMUZBfHWymeMr/y7vrTC0LUq7dBMtoM1O/4
gdW7jVg/tRvoSSiicNoxBN33shbyTApOB6jtSj1etX+jkMOvJwIDAQABo2MwYTAO
BgNVHQ8BAf8EBAMCAYYwDwYDVR0TAQH/BAUwAwEB/zAdBgNVHQ4EFgQUA95QNVbR
TLtm8KPiGxvDl7I90VUwHwYDVR0jBBgwFoAUA95QNVbRTLtm8KPiGxvDl7I90VUw
DQYJKoZIhvcNAQEFBQADggEBAMucN6pIExIK+t1EnE9SsPTfrgT1eXkIoyQY/Esr
hMAtudXH/vTBH1jLuG2cenTnmCmrEbXjcKChzUyImZOMkXDiqw8cvpOp/2PV5Adg
06O/nVsJ8dWO41P0jmP6P6fbtGbfYmbW0W5BjfIttep3Sp+dWOIrWcBAI+0tKIJF
PnlUkiaY4IBIqDfv8NZ5YBberOgOzW6sRBc4L0na4UU+Krk2U886UAb3LujEV0ls
YSEY1QSteDwsOoBrp+uvFRTp2InBuThs4pFsiv9kuXclVzDAGySj4dzp30d8tbQk
CAUw7C29C79Fv1C5qfPrmAESrciIxpg0X40KPMbp1ZWVbd4=
-----END CERTIFICATE-----
)EOF";
#endif

inline WiFiClientSecure mqttTlsClient;
inline PubSubClient mqttClient(mqttTlsClient);
inline bool mqttClientConfigured = false;
inline unsigned long lastMqttReconnectAttempt = 0;
inline unsigned long lastMqttPublishMs = 0;
inline unsigned long lastMqttHeartbeatMs = 0;

inline String mqttTopic(const char* suffix) {
  return mqttPrefix + "/hubs/" + getHardwareHubId() + "/" + suffix;
}

inline bool mqttPublishPresence(bool online) {
  if (!mqttClient.connected()) return false;
  uint16_t onlineCnt = 0;
  if (hubNodes != nullptr) {
    for (int i = 0; i < MESH_MAX_NODES; i++) {
      if (isHubNodeOnline(i)) onlineCnt++;
    }
  }
  String hubId = getHardwareHubId();
  String ipStr = wifiConnected ? localIP.toString() : String("");
  char buf[256];
  snprintf(
    buf,
    sizeof(buf),
    "{\"hubId\":\"%s\",\"online\":%s,\"status\":\"%s\",\"ip\":\"%s\",\"fw\":\"%s\",\"ch\":%d,\"uptimeSec\":%lu,\"onlineCount\":%u}",
    hubId.c_str(),
    online ? "true" : "false",
    online ? "online" : "offline",
    ipStr.c_str(),
    FW_VERSION,
    (int)hubChannel,
    (unsigned long)(millis() / 1000UL),
    (unsigned int)onlineCnt
  );
  return mqttClient.publish(mqttTopic("presence").c_str(), buf, true);
}

inline void otaTraceAttachJson(JsonDocument& doc, size_t maxTotalBytes = 1536) {
  static char lines[OTA_TRACE_CAP][OTA_TRACE_LINE_LEN];
  uint8_t cnt = otaTraceSnapshot(lines);
  if (cnt == 0) return;

  size_t baseLen = measureJson(doc) + 12;
  uint8_t startIdx = cnt;
  size_t acc = baseLen;
  for (int i = (int)cnt - 1; i >= 0; i--) {
    size_t est = strlen(lines[i]) + 4;
    for (const char* p = lines[i]; *p; p++) {
      if (*p == '"' || *p == '\\') est++;
    }
    if (acc + est > maxTotalBytes) break;
    acc += est;
    startIdx = (uint8_t)i;
  }

  JsonArray arr = doc.createNestedArray("trace");
  for (uint8_t i = startIdx; i < cnt; i++) {
    arr.add((const char*)lines[i]);
  }
  while (arr.size() > 0 && measureJson(doc) > maxTotalBytes) {
    arr.remove(0);
  }
}

// ─── JSON Control-Character Sanitization & Validation ─────
inline String mqttSanitizeCStr(const char* src, size_t maxLen, const char* fieldTag = nullptr, int nodeId = -1) {
  if (!src || maxLen == 0) return String();
  String out;
  out.reserve(maxLen < 64 ? maxLen : 64);
  bool hadBad = false;
  unsigned char firstBad = 0;
  for (size_t i = 0; i < maxLen; i++) {
    unsigned char uc = (unsigned char)src[i];
    if (uc == 0) break;
    if (uc < 0x20 || uc == 0x7F) {
      if (!hadBad) { hadBad = true; firstBad = uc; }
      continue;
    }
    out += (char)uc;
  }
  if (hadBad && fieldTag) {
    Serial.printf("[MQTT] Stripped control char 0x%02X in field '%s' (node=%d)\n",
                  (unsigned)firstBad, fieldTag, nodeId);
  }
  return out;
}

inline String mqttSanitizeStr(const String& src, const char* fieldTag = nullptr, int nodeId = -1) {
  return mqttSanitizeCStr(src.c_str(), src.length(), fieldTag, nodeId);
}

inline bool mqttEscapeAndValidateJson(String& json, const char* topicTag) {
  if (json.length() == 0) return false;
  bool needsEscape = false;
  for (size_t i = 0; i < json.length(); i++) {
    unsigned char uc = (unsigned char)json[i];
    if (uc < 0x20 || uc == 0x7F) {
      needsEscape = true;
      Serial.printf("[MQTT] Control char 0x%02X in %s JSON at pos=%u (len=%u)\n",
                    (unsigned)uc, topicTag ? topicTag : "json", (unsigned)i, (unsigned)json.length());
      break;
    }
  }
  if (!needsEscape) return true;

  String escaped;
  escaped.reserve(json.length() + 32);
  for (size_t i = 0; i < json.length(); i++) {
    unsigned char uc = (unsigned char)json[i];
    if (uc < 0x20) {
      if (uc == '\n') escaped += "\\n";
      else if (uc == '\r') escaped += "\\r";
      else if (uc == '\t') escaped += "\\t";
      else if (uc == '\b') escaped += "\\b";
      else if (uc == '\f') escaped += "\\f";
      else {
        char ubuf[7];
        snprintf(ubuf, sizeof(ubuf), "\\u%04x", (unsigned)uc);
        escaped += ubuf;
      }
    } else if (uc == 0x7F) {
      continue;
    } else {
      escaped += (char)uc;
    }
  }
  json = escaped;
  return true;
}

inline void mqttPublishUnifiedOtaStatus(bool force) {
  if (!mqttClient.connected()) return;

  unsigned long nowMs = millis();
  bool phaseChanged = (otaStatusPhase != otaStatusLastPubPhase);
  bool hasErr = (otaStatusError.length() > 0 || otaStatusPhase == "error");
  int pctDiff = (int)otaStatusProgress - otaStatusLastPubPct;
  if (pctDiff < 0) pctDiff = -pctDiff;

  if (!force && !phaseChanged && !hasErr) {
    bool dueByTime = (nowMs - otaStatusLastPubMs >= 1000UL);
    bool dueByPct = (pctDiff >= 5) || (otaStatusProgress == 100 && otaStatusLastPubPct != 100);
    if (!dueByTime && !dueByPct) return;
  }

  otaStatusLastPubMs = nowMs;
  otaStatusLastPubPct = (int)otaStatusProgress;
  otaStatusLastPubPhase = otaStatusPhase;

  bool includeTrace = (otaStatusTarget == "node" && (otaStatusPhase == "error" || otaStatusPhase == "done"));
  PSRAM_JSON_DOC(doc, 2560);
  // Unified OTA fields
  doc["hubId"] = mqttSanitizeStr(getHardwareHubId(), "hubId");
  doc["target"] = mqttSanitizeStr(otaStatusTarget, "otaTarget");
  doc["nodeId"] = otaStatusNodeId;
  doc["phase"] = mqttSanitizeStr(otaStatusPhase, "otaPhase");
  doc["progress"] = otaStatusProgress;
  doc["bytesDone"] = otaStatusBytesDone;
  doc["bytesTotal"] = otaStatusBytesTotal;
  doc["error"] = mqttSanitizeStr(otaStatusError, "otaError", (int)otaStatusNodeId);
  {
    time_t nowSec = time(nullptr);
    if (nowSec > NTP_MIN_VALID_EPOCH) {
      doc["ts"] = (uint32_t)nowSec;
    } else {
      doc["uptime"] = (uint32_t)(millis() / 1000UL);
    }
  }
  // Backward-compatible legacy fields
  doc["state"] = mqttSanitizeStr(mqttOtaState, "otaState");
  doc["percent"] = mqttOtaPercent;
  doc["version"] = otaStatusVersion.length() > 0 ? mqttSanitizeStr(otaStatusVersion, "otaVersion") : String(FW_VERSION);
  doc["message"] = mqttSanitizeStr(mqttOtaMessage, "otaMessage");
  doc["allowOta"] = mqttAllowOta;
  if (otaStatusRollback) {
    doc["rollback"] = true;
  }
  if (includeTrace) {
    otaTraceAttachJson(doc, 1536);
  }

  String out;
  serializeJson(doc, out);
  if (mqttEscapeAndValidateJson(out, "ota/status")) {
    mqttClient.publish(mqttTopic("ota/status").c_str(), out.c_str(), true);
  }
}

inline void mqttPublishOtaStatus(const char* state, const String& msg) {
  mqttOtaState = String(state);
  mqttOtaMessage = msg;
  if (otaStatusTarget != "node") {
    otaStatusTarget = "hub";
    otaStatusNodeId = 1;
    if (mqttOtaState == "idle") {
      if (otaStatusPhase != "done" && otaStatusPhase != "error") {
        otaStatusPhase = "idle";
      }
    } else if (mqttOtaState == "success") {
      otaStatusPhase = "rebooting";
      otaStatusProgress = 100;
      otaStatusError = "";
      mqttHubOtaErrorAtMs = 0;
    } else if (mqttOtaState == "error") {
      otaStatusPhase = "error";
      if (otaStatusError.length() == 0) otaStatusError = msg;
      mqttHubOtaErrorAtMs = millis();
    } else if (mqttOtaState == "downloading") {
      if (otaStatusPhase == "idle") otaStatusPhase = "downloading";
      otaStatusProgress = mqttOtaPercent;
      mqttHubOtaErrorAtMs = 0;
    }
    if (mqttOtaState == "idle") {
      mqttHubOtaErrorAtMs = 0;
    }
  }
  mqttPublishUnifiedOtaStatus(true);
}

inline void mqttPublishNodesMeta();

inline void mqttPublishState() {
  if (!mqttClient.connected()) return;
  if (mqttClient.getBufferSize() < MQTT_MIN_BUFFER_SIZE) {
    mqttClient.setBufferSize(MQTT_MIN_BUFFER_SIZE);
  }

  PSRAM_JSON_DOC(doc, 32768);
  doc["hubId"] = getHardwareHubId();
  doc["role"] = deviceRole;
  doc["channel"] = hubChannel;
  doc["fwVersion"] = FW_VERSION;
  doc["imageKey"] = FW_IMAGE_KEY;
  doc["allowMosfet"] = mqttAllowMosfet;
  doc["allowOta"] = mqttAllowOta;
  doc["allowEeprom"] = mqttAllowEeprom;
  doc["allowNodeDirectOta"] = mqttAllowNodeDirectOta;
  if (mqttCmdSubProbeDone) {
    doc["cmdSubscribed"] = mqttCmdSubscribed;
  }
  doc["otaState"] = mqttSanitizeStr(mqttOtaState, "otaState");
  doc["otaMessage"] = mqttSanitizeStr(mqttOtaMessage, "otaMessage");
  doc["otaPercent"] = mqttOtaPercent;
  if (hubNodeOtaTargetNode > 0 && hubNodeOtaStateStr != "idle") {
    JsonObject no = doc.createNestedObject("nodeOta");
    no["active"] = hubNodeOtaActive;
    no["node"] = hubNodeOtaTargetNode;
    no["state"] = mqttSanitizeStr(hubNodeOtaStateStr, "nodeOta.state", (int)hubNodeOtaTargetNode);
    no["percent"] = hubNodeOtaPercent;
    no["version"] = mqttSanitizeStr(hubNodeOtaVersion, "nodeOta.version", (int)hubNodeOtaTargetNode);
    no["error"] = mqttSanitizeStr(hubNodeOtaError, "nodeOta.error", (int)hubNodeOtaTargetNode);
    if (hubNodeOtaRollback) no["rollback"] = true;
    no["elapsedSec"] = hubNodeOtaStartMs > 0 ? (unsigned long)((millis() - hubNodeOtaStartMs) / 1000UL) : 0UL;
  }
  doc["wifiConnected"] = wifiConnected;
  doc["wifiInfo"] = wifiConnected ? localIP.toString() : "";
  doc["uptimeSec"] = (unsigned long)(millis() / 1000UL);
  time_t nowSec = time(nullptr);
  if (nowSec > NTP_MIN_VALID_EPOCH) {
    doc["ts"] = (uint32_t)nowSec;
  }

  float totalPower = 0.0f;
  float totalCap = 0.0f;
  float remCap = 0.0f;
  float sumVoltage = 0.0f;
  float minVoltage = 0.0f;
  float maxVoltage = 0.0f;
  float totalCurrent = 0.0f;
  uint32_t sumSoc = 0;
  int voltCnt = 0;
  int onlineBmsCnt = 0;
  int onlineCnt = 0;
  int offlineCnt = 0;
  int problemCnt = 0;
  int knownCnt = 0;
  // Main state omits duplicate batteries[] array and empty slots to stay well under broker size limits.
  JsonArray legacyNodesArr = doc.createNestedArray("nodes");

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
      bool bmsConn = online && st.bmsConnected;
      bool isProblem = known && (!online || !st.bmsConnected);
      bool isStale = (known || isReserved) && !online;
      if (known) {
        knownCnt++;
        if (!online) offlineCnt++;
        if (isProblem) problemCnt++;
      }
      float pwr = st.totalVoltage * st.current;
      if (online) {
        onlineCnt++;
        if (st.bmsConnected) {
          onlineBmsCnt++;
          totalPower += pwr;
          totalCap += st.capacityTotal;
          remCap += st.capacityRemaining;
          totalCurrent += st.current;
          sumSoc += st.soc;
          if (st.totalVoltage > 0.0f) {
            sumVoltage += st.totalVoltage;
            if (voltCnt == 0 || st.totalVoltage < minVoltage) minVoltage = st.totalVoltage;
            if (voltCnt == 0 || st.totalVoltage > maxVoltage) maxVoltage = st.totalVoltage;
            voltCnt++;
          }
        }
      }
      // Skip empty unreserved slots in main state payload to keep JSON compact
      if (!isReserved && !known && !online) {
        continue;
      }
      PSRAM_JSON_DOC(batDoc, 3072);
      JsonObject o = batDoc.to<JsonObject>();
      o["id"] = i + 1;
      if (isLocalHubSlot) o["local"] = true;
      o["known"] = known;
      o["reserved"] = isReserved;
      o["reserveReason"] = getHubSlotReserveReason(i);
      const uint8_t* devMacPtr = st.hasOwnerMac ? st.ownerMac : (st.hasBoundMac ? st.boundMac : nullptr);
      const HubDeviceEntry* liveDev = (!isLocalHubSlot && devMacPtr != nullptr) ? findOnlineHubDeviceByMac(devMacPtr) : nullptr;
      bool boardOnline = online || (liveDev != nullptr);
      st.bmsName[sizeof(st.bmsName) - 1] = '\0';
      st.fwVersion[sizeof(st.fwVersion) - 1] = '\0';
      st.imageKey[sizeof(st.imageKey) - 1] = '\0';
      st.chipCode[sizeof(st.chipCode) - 1] = '\0';
      String effName = st.name[0]
        ? mqttSanitizeCStr(st.name, sizeof(st.name), "bat.name", i + 1)
        : (liveDev && liveDev->name[0] ? mqttSanitizeCStr(liveDev->name, sizeof(liveDev->name), "bat.liveName", i + 1) : "");
      String effImgKey = st.imageKey[0]
        ? mqttSanitizeCStr(st.imageKey, sizeof(st.imageKey), "bat.imageKey", i + 1)
        : (liveDev && liveDev->imageKey[0] ? mqttSanitizeCStr(liveDev->imageKey, sizeof(liveDev->imageKey), "bat.liveImageKey", i + 1) : "");
      String effVer = (st.fwVersion[0] && strcmp(st.fwVersion, "unknown") != 0)
        ? mqttSanitizeCStr(st.fwVersion, sizeof(st.fwVersion), "bat.version", i + 1)
        : (liveDev && liveDev->fwVersion[0] ? mqttSanitizeCStr(liveDev->fwVersion, sizeof(liveDev->fwVersion), "bat.liveVersion", i + 1) : mqttSanitizeCStr(st.fwVersion, sizeof(st.fwVersion), "bat.version", i + 1));
      uint8_t ownerNodeId = 0;
      String ownerNodeName;
      getHubSlotOwnerInfo((uint8_t)i, ownerNodeId, ownerNodeName);
      unsigned long lastSeenSecVal = isLocalHubSlot
        ? 0UL
        : (st.hasData ? (unsigned long)((now - st.lastSeenMs) / 1000UL)
                      : (liveDev ? (unsigned long)((now - liveDev->lastSeenMs) / 1000UL) : 999999UL));
      uint32_t offlineSinceSecVal = online ? 0U : (uint32_t)lastSeenSecVal;
      o["name"] = effName;
      o["bmsName"] = mqttSanitizeCStr(st.bmsName, sizeof(st.bmsName), "bat.bmsName", i + 1);
      o["ownerNodeId"] = ownerNodeId;
      o["ownerNodeName"] = mqttSanitizeStr(ownerNodeName, "bat.ownerNodeName", i + 1);
      o["online"] = online;
      o["boardOnline"] = boardOnline;
      o["bmsConnected"] = bmsConn;
      o["lastSeenSec"] = lastSeenSecVal;
      o["offlineSinceSec"] = offlineSinceSecVal;
      o["problem"] = isProblem;
      o["stale"] = isStale;
      o["voltage"] = st.totalVoltage;
      o["current"] = st.current;
      o["limitA"] = st.limitA;
      o["loadState"] = (online && st.bmsConnected) ? st.loadState : 0;
      o["soc"] = st.soc;
      o["power"] = pwr;
      o["capacityRemaining"] = st.capacityRemaining;
      o["capacityTotal"] = st.capacityTotal;
      o["cellCount"] = st.cellCount;
      o["fetStatus"] = online && st.bmsConnected ? st.fetStatus : 0;
      o["protectionStatus"] = online && st.bmsConnected ? st.protectionStatus : 0;
      o["imageKey"] = effImgKey;
      o["version"] = effVer;
      o["chip"] = mqttSanitizeCStr(st.chipCode, sizeof(st.chipCode), "bat.chip", i + 1);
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
      o["bound"] = !isLocalHubSlot && hasRemoteOwner;
      if (!isLocalHubSlot && devMacPtr != nullptr) {
        char bMac[18];
        formatMacAddress(devMacPtr, bMac, sizeof(bMac));
        o["boundMac"] = String(bMac);
        o["mac"] = String(bMac);
      } else if (st.hasMac) {
        char sMac[18];
        formatMacAddress(st.mac, sMac, sizeof(sMac));
        o["mac"] = String(sMac);
      }
      if (online && bmsConn) {
        JsonArray tArr = o.createNestedArray("temperatures");
        for (uint8_t t = 0; t < st.tempSensorCount && t < 6; t++) {
          tArr.add(st.temperatures[t]);
        }
        JsonArray cArr = o.createNestedArray("cellVoltages");
        for (uint8_t c = 0; c < st.cellCount && c < 24; c++) {
          cArr.add(st.cellVoltages[c]);
        }
      }
      legacyNodesArr.add(batDoc.as<JsonObjectConst>());

      if (isReserved || known) {
        // Include OTA/binding diagnostics in per-battery state topic, not main state
        bool hasHubBoundInfo = (anyDev != nullptr && anyDev->hasHubBoundField);
        bool nodeHubBound = (hasHubBoundInfo && anyDev->peerHubBoundToSelf);
        bool legacyNoAirBind = (!isLocalHubSlot && (isHubVersionLegacyNoAirBind(effVer.c_str()) || (liveDev != nullptr && hasRemoteOwner && !liveDev->hasHubBoundField)));
        o["hasHubBoundInfo"] = hasHubBoundInfo;
        o["nodeHubBound"] = nodeHubBound;
        o["legacyAirBindUnsupported"] = legacyNoAirBind;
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
        o["hubId"] = getHardwareHubId();
        o["batteryId"] = i + 1;
        o["uptimeSec"] = (unsigned long)(now / 1000UL);
        if (nowSec > NTP_MIN_VALID_EPOCH) {
          o["ts"] = (uint32_t)nowSec;
        }
        char batTopic[32];
        snprintf(batTopic, sizeof(batTopic), "battery/%d/state", i + 1);
        String batOut;
        serializeJson(batDoc, batOut);
        if (mqttEscapeAndValidateJson(batOut, "battery/state")) {
          if (!mqttClient.publish(mqttTopic(batTopic).c_str(), batOut.c_str(), true)) {
            Serial.printf("[MQTT] Battery #%d state publish failed: len=%u, buf=%u, reason=%d\n",
                          i + 1, (unsigned)batOut.length(), (unsigned)mqttClient.getBufferSize(), (int)mqttClient.state());
          }
        }
      }
    }
  }

  doc["avgVoltage"] = (voltCnt > 0) ? (sumVoltage / (float)voltCnt) : 0.0f;
  doc["minVoltage"] = (voltCnt > 0) ? minVoltage : 0.0f;
  doc["maxVoltage"] = (voltCnt > 0) ? maxVoltage : 0.0f;
  doc["totalCurrent"] = totalCurrent;
  doc["avgSoc"] = (onlineBmsCnt > 0) ? ((float)sumSoc / (float)onlineBmsCnt) : 0.0f;
  doc["totalPower"] = totalPower;
  doc["totalCapacityAh"] = totalCap;
  doc["remainingCapacityAh"] = remCap;
  doc["onlineCount"] = onlineCnt;
  doc["offlineCount"] = offlineCnt;
  doc["problemCount"] = problemCnt;
  doc["onlineBmsCount"] = onlineBmsCnt;
  doc["maxBatteries"] = MESH_MAX_NODES;
  int effKnownCnt = (hubNodes != nullptr) ? knownCnt : (int)getHubKnownCount();
  doc["knownCount"] = effKnownCnt;
  doc["totalCount"] = effKnownCnt;
  doc["breakerTotalA"] = hubBreakerTotalA;
  doc["totalLoadState"] = hubTotalLoadState;
  doc["reservedMask"] = getHubReservedSlotsMask();
  doc["hubLocalBatEnabled"] = hubLocalBatEnabled;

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
      co["message"] = mqttSanitizeCStr(msgBuf, sizeof(msgBuf), "idConflict.message", 1);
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
      if (sc.nodeName[0] != '\0') so["name"] = mqttSanitizeCStr(sc.nodeName, sizeof(sc.nodeName), "slotConflict.name", (int)sc.nodeId);
      so["reason"] = sc.reason;
      so["lastSeenSec"] = (unsigned long)((confNow - sc.lastSeenMs) / 1000UL);
      so["count"] = sc.count;
      so["message"] = mqttSanitizeCStr(msgBuf, sizeof(msgBuf), "slotConflict.message", (int)sc.nodeId);
    }
  }

  {
    uint8_t dTot = 0, dOnl = 0, dNoBat = 0, dHub = 0, dNode = 0, dRep = 0;
    getHubDeviceCounts(dTot, dOnl, dNoBat, dHub, dNode, dRep);
    JsonObject dv = doc.createNestedObject("devices");
    dv["total"] = dTot;
    dv["online"] = dOnl;
    JsonArray dl = dv.createNestedArray("list");
    unsigned long devNow = millis();
    uint8_t selfMac[6];
    _getLocalStaMac(selfMac);
    for (int i = 0; i < HUB_DEVICES_MAX; i++) {
      const HubDeviceEntry& d = hubDevices[i];
      if (!d.used) continue;
      char macStr[18];
      formatMacAddress(d.mac, macStr, sizeof(macStr));
      bool isSelf = (memcmp(d.mac, selfMac, 6) == 0);
      bool onl = isSelf || isHubDeviceOnline(d.lastSeenMs);
      JsonObject o = dl.createNestedObject();
      o["mac"] = macStr;
      o["role"] = (d.role == ROLE_WIFI_HUB) ? "hub" : (d.role == ROLE_REPEATER ? "repeater" : "node");
      o["name"] = mqttSanitizeCStr(d.name, sizeof(d.name), "dev.name", (int)d.nodeId);
      o["ver"] = mqttSanitizeCStr(d.fwVersion, sizeof(d.fwVersion), "dev.ver", (int)d.nodeId);
      o["imageKey"] = mqttSanitizeCStr(d.imageKey, sizeof(d.imageKey), "dev.imageKey", (int)d.nodeId);
      o["ip"] = (d.staIp != 0) ? IPAddress(d.staIp).toString() : "";
      o["batt"] = d.bmsCount;
      o["online"] = onl;
      o["bound"] = d.bound;
      o["usedSlotsMask"] = d.usedSlotsMask;
    }
    (void)devNow;
  }

  {
    JsonArray ap = doc.createNestedArray("availablePeers");
    unsigned long pNow = millis();
    uint8_t added = 0;
    uint8_t selfMac[6];
    _getLocalStaMac(selfMac);
    for (int i = 0; i < MESH_DISCOVERY_MAX && added < 8; i++) {
      const MeshDiscoveredPeer& dp = discoveredPeers[i];
      if (!dp.used) continue;
      if (dp.roleGuess != ROLE_BMS_NODE) continue;
      unsigned long ageSec = (pNow - dp.lastSeenMs) / 1000UL;
      if (ageSec > 120) continue;
      if (memcmp(dp.mac, selfMac, 6) == 0) continue;
      if (isHubDeviceMacBound(dp.mac)) continue;
      char mStr[18];
      formatMacAddress(dp.mac, mStr, sizeof(mStr));
      JsonObject po = ap.createNestedObject();
      po["mac"] = String(mStr);
      po["nodeId"] = dp.nodeId;
      po["rssi"] = (int)dp.lastRssi;
      po["ageSec"] = ageSec;
      added++;
    }
  }

  doc["heapMin"] = (uint32_t)heap_caps_get_minimum_free_size(MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT);
  doc["largestBlock"] = (uint32_t)heap_caps_get_largest_free_block(MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT);
  doc["resetReason"] = mqttSanitizeStr(String(diagGetResetReasonKey()), "resetReason");
  doc["resetCount"] = diagGetTotalResets();
  doc["rssi"] = wifiConnected ? WiFi.RSSI() : 0;
  doc["uptime"] = (uint32_t)(esp_timer_get_time() / 1000000ULL);

  if (doc.overflowed()) {
    diagMqttPubFail++;
    Serial.println("[MQTT] ERROR: state JSON document overflowed — skipping corrupt publish");
    return;
  }
  String out;
  serializeJson(doc, out);
  if (!mqttEscapeAndValidateJson(out, "state")) {
    diagMqttPubFail++;
    return;
  }
  if (out.length() >= mqttClient.getBufferSize()) {
    diagMqttPubFail++;
    Serial.printf("[MQTT] State publish failed: len=%u, buf=%u, reason=%d (buffer_overflow)\n",
                  (unsigned)out.length(), (unsigned)mqttClient.getBufferSize(), (int)mqttClient.state());
    return;
  }
  if (mqttClient.publish(mqttTopic("state").c_str(), out.c_str(), true)) {
    diagMqttPubOk++;
  } else {
    diagMqttPubFail++;
    Serial.printf("[MQTT] State publish failed: len=%u, buf=%u, reason=%d\n",
                  (unsigned)out.length(), (unsigned)mqttClient.getBufferSize(), (int)mqttClient.state());
  }

  // Publish OTA paths & binding metadata separately on <prefix>/hubs/<hubId>/nodes
  mqttPublishNodesMeta();
}

inline void mqttPublishNodesMeta() {
  if (!mqttClient.connected()) return;
  if (mqttClient.getBufferSize() < MQTT_MIN_BUFFER_SIZE) {
    mqttClient.setBufferSize(MQTT_MIN_BUFFER_SIZE);
  }
  PSRAM_JSON_DOC(doc, 8192);
  doc["hubId"] = getHardwareHubId();
  time_t nowSec = time(nullptr);
  if (nowSec > NTP_MIN_VALID_EPOCH) {
    doc["ts"] = (uint32_t)nowSec;
  } else {
    doc["uptimeSec"] = (unsigned long)(millis() / 1000UL);
  }

  JsonArray nArr = doc.createNestedArray("nodes");
  if (hubNodes != nullptr) {
    for (int i = 0; i < MESH_MAX_NODES; i++) {
      HubNodeState& st = hubNodes[i];
      bool isLocalHubSlot = (i == 0 && hubLocalBatEnabled);
      bool hasRemoteOwner = st.hasOwnerMac || (i >= 1 && st.hasBoundMac);
      bool isReserved = isLocalHubSlot || hasRemoteOwner || isHubNodeKnown(i) || isHubNodeOnline(i);
      if (!isReserved) continue;
      const uint8_t* devMacPtr = st.hasOwnerMac ? st.ownerMac : (st.hasBoundMac ? st.boundMac : nullptr);
      const HubDeviceEntry* liveDev = (!isLocalHubSlot && devMacPtr != nullptr) ? findOnlineHubDeviceByMac(devMacPtr) : nullptr;
      const HubDeviceEntry* anyDev = liveDev ? liveDev : ((!isLocalHubSlot && devMacPtr != nullptr) ? findHubDeviceByMacAny(devMacPtr) : nullptr);
      bool online = (isLocalHubSlot || hasRemoteOwner) && isHubNodeOnline(i);
      bool boardOnline = online || (liveDev != nullptr);
      String effVer = (st.fwVersion[0] && strcmp(st.fwVersion, "unknown") != 0)
        ? mqttSanitizeCStr(st.fwVersion, sizeof(st.fwVersion), "nmeta.version", i + 1)
        : (liveDev && liveDev->fwVersion[0] ? mqttSanitizeCStr(liveDev->fwVersion, sizeof(liveDev->fwVersion), "nmeta.liveVersion", i + 1) : "");
      bool hasHubBoundInfo = (anyDev != nullptr && anyDev->hasHubBoundField);
      bool nodeHubBound = (hasHubBoundInfo && anyDev->peerHubBoundToSelf);
      bool legacyNoAirBind = (!isLocalHubSlot && (isHubVersionLegacyNoAirBind(effVer.c_str()) || (liveDev != nullptr && hasRemoteOwner && !liveDev->hasHubBoundField)));
      bool otaDirectOk = false, otaMeshOk = false;
      const char* otaDirectReason = "node_offline";
      const char* otaMeshReason = "node_offline";
      computeHubNodeOtaPaths(isLocalHubSlot, boardOnline, effVer.c_str(), anyDev,
                             otaDirectOk, otaMeshOk, otaDirectReason, otaMeshReason);
      JsonObject no = nArr.createNestedObject();
      no["id"] = i + 1;
      no["bound"] = !isLocalHubSlot && hasRemoteOwner;
      no["hasHubBoundInfo"] = hasHubBoundInfo;
      no["nodeHubBound"] = nodeHubBound;
      no["legacyAirBindUnsupported"] = legacyNoAirBind;
      JsonObject op = no.createNestedObject("otaPaths");
      op["direct"] = otaDirectOk;
      op["mesh"] = otaMeshOk;
      no["otaDirectReason"] = otaDirectReason;
      no["otaMeshReason"] = otaMeshReason;
    }
  }

  JsonArray dArr = doc.createNestedArray("devices");
  uint8_t selfMac[6];
  _getLocalStaMac(selfMac);
  for (int i = 0; i < HUB_DEVICES_MAX; i++) {
    const HubDeviceEntry& d = hubDevices[i];
    if (!d.used) continue;
    char macStr[18];
    formatMacAddress(d.mac, macStr, sizeof(macStr));
    bool isSelf = (memcmp(d.mac, selfMac, 6) == 0);
    bool onl = isSelf || isHubDeviceOnline(d.lastSeenMs);
    bool otaDirectOk = false, otaMeshOk = false;
    const char* otaDirectReason = "node_offline";
    const char* otaMeshReason = "node_offline";
    computeHubNodeOtaPaths(isSelf, onl, d.fwVersion, &d,
                           otaDirectOk, otaMeshOk, otaDirectReason, otaMeshReason);
    JsonObject dv = dArr.createNestedObject();
    dv["mac"] = macStr;
    dv["bound"] = d.bound;
    dv["hasHubBoundInfo"] = d.hasHubBoundField;
    dv["nodeHubBound"] = d.peerHubBoundToSelf;
    dv["legacyAirBindUnsupported"] = (d.role == ROLE_BMS_NODE && !isSelf && (isHubVersionLegacyNoAirBind(d.fwVersion) || (d.bound && onl && !d.hasHubBoundField)));
    JsonObject op = dv.createNestedObject("otaPaths");
    op["direct"] = otaDirectOk;
    op["mesh"] = otaMeshOk;
    dv["otaDirectReason"] = mqttSanitizeCStr(otaDirectReason, 32, "nmeta.otaDirectReason", (int)d.nodeId);
    dv["otaMeshReason"] = mqttSanitizeCStr(otaMeshReason, 32, "nmeta.otaMeshReason", (int)d.nodeId);
  }

  if (doc.overflowed()) {
    Serial.println("[MQTT] ERROR: nodes meta JSON overflowed");
    return;
  }
  String out;
  serializeJson(doc, out);
  if (!mqttEscapeAndValidateJson(out, "nodes")) return;
  if (out.length() >= mqttClient.getBufferSize()) {
    Serial.printf("[MQTT] Nodes meta publish failed: len=%u, buf=%u, reason=%d (buffer_overflow)\n",
                  (unsigned)out.length(), (unsigned)mqttClient.getBufferSize(), (int)mqttClient.state());
    return;
  }
  if (!mqttClient.publish(mqttTopic("nodes").c_str(), out.c_str(), true)) {
    Serial.printf("[MQTT] Nodes meta publish failed: len=%u, buf=%u, reason=%d\n",
                  (unsigned)out.length(), (unsigned)mqttClient.getBufferSize(), (int)mqttClient.state());
  }
}

inline String otaAppendCacheBuster(const String& url) {
  time_t nowSec = time(nullptr);
  char tsBuf[28];
  if (nowSec > NTP_MIN_VALID_EPOCH) {
    snprintf(tsBuf, sizeof(tsBuf), "%lu%03lu", (unsigned long)nowSec, (unsigned long)(millis() % 1000UL));
  } else {
    snprintf(tsBuf, sizeof(tsBuf), "%lu", (unsigned long)millis());
  }
  return url + ((url.indexOf('?') >= 0) ? "&t=" : "?t=") + String(tsBuf);
}

inline bool otaIsValidHttpsUrl(const String& url) {
  if (!url.startsWith("https://")) return false;
  for (size_t i = 0; i < url.length(); i++) {
    char c = url.charAt(i);
    if (c == ' ' || c == '\t' || c == '\r' || c == '\n') return false;
  }
  return true;
}

inline void otaTraceUrlAndHeap(const char* tag, const String& url) {
  const size_t kChunk = 68;
  size_t len = url.length();
  if (len <= kChunk) {
    otaTracePush("%s url=%s", tag, url.c_str());
  } else {
    otaTracePush("%s url=%.68s", tag, url.c_str());
    otaTracePush("%s url2=%.68s", tag, url.c_str() + kChunk);
  }
  otaTracePush("%s heap=%u max=%u psram=%u",
               tag,
               (unsigned)ESP.getFreeHeap(),
               (unsigned)ESP.getMaxAllocHeap(),
               (unsigned)ESP.getFreePsram());
}

inline void otaTraceHttpTlsError(const char* tag, int httpCode, WiFiClientSecure& secureClient) {
  String httpErr = HTTPClient::errorToString(httpCode);
  char errBuf[96];
  errBuf[0] = '\0';
  int tlsErr = secureClient.lastError(errBuf, sizeof(errBuf));
  if (tlsErr != 0 && errBuf[0] == '\0') {
    mbedtls_strerror(tlsErr, errBuf, sizeof(errBuf));
  }
  Serial.printf("[OTA-HTTPS] %s failed: code=%d (%s) tls=%d (%s)\n",
                tag, httpCode, httpErr.c_str(), tlsErr, errBuf[0] ? errBuf : "-");
  otaTracePush("%s err=%d (%s)", tag, httpCode, httpErr.c_str());
  otaTracePush("%s tls=%d %s", tag, tlsErr, errBuf[0] ? errBuf : "-");
}

inline bool otaPauseBleIfLowHeap(bool& pausedOut) {
  if (pausedOut) return false;
  if (ESP.getMaxAllocHeap() >= 45000U) return false;
  pausedOut = true;
  stopBleProvisioning();
#if !defined(FW_ROLE_REPEATER)
  if (NimBLEDevice::getInitialized()) {
    NimBLEScan* pScan = NimBLEDevice::getScan();
    if (pScan != nullptr) {
      if (pScan->isScanning()) {
        pScan->stop();
      }
      pScan->clearResults();
    }
    isScanning = false;
  }
#endif
  delay(80);
  yield();
  Serial.printf("[OTA-HTTPS] Low maxAlloc -> BLE scan paused (heap=%u max=%u)\n",
                (unsigned)ESP.getFreeHeap(), (unsigned)ESP.getMaxAllocHeap());
  otaTracePush("ble pause heap=%u max=%u",
               (unsigned)ESP.getFreeHeap(), (unsigned)ESP.getMaxAllocHeap());
  return true;
}

inline void otaResumeBleIfPaused(bool& paused) {
  if (!paused) return;
  paused = false;
  resumeBleProvisioning();
  otaTracePush("ble resume heap=%u", (unsigned)ESP.getFreeHeap());
}

inline void performRemoteHubOta(bool isRollback = false) {
  mqttHubOtaErrorAtMs = 0;
  hubNodeOtaErrorAtMs = 0;
  otaStatusRollback = isRollback;
  if (!mqttAllowOta) {
    otaSetUnifiedState("hub", 1, "error", 0, 0, 0, "disabled", FW_VERSION);
    mqttPublishOtaStatus("error", "Remote OTA disabled in Hub settings");
    return;
  }

  otaTraceClear();
  bool blePaused = false;

  String manifestUrl = otaAppendCacheBuster(String(FIRMWARE_MANIFEST_URL));
  manifestUrl.trim();
  Serial.printf("[OTA-HTTPS] Fetching manifest for key '%s' from %s\n", FW_IMAGE_KEY, manifestUrl.c_str());
  mqttOtaPercent = 0;
  otaSetUnifiedState("hub", 1, "manifest", 0, 0, 0, "", FW_VERSION);
  mqttOtaState = "downloading";
  mqttOtaMessage = "Fetching release manifest...";
  mqttPublishUnifiedOtaStatus(true);
  mqttClient.loop();

  if (!otaIsValidHttpsUrl(manifestUrl)) {
    otaTracePush("hub man bad_url=%s", manifestUrl.c_str());
    otaSetUnifiedState("hub", 1, "error", 0, 0, 0, "manifest_fetch_failed");
    mqttPublishOtaStatus("error", "manifest_fetch_failed");
    return;
  }

  otaPauseBleIfLowHeap(blePaused);
  otaTraceUrlAndHeap("hub man", manifestUrl);

  String body = "";
  {
    WiFiClientSecure manifestClient;
    manifestClient.setCACert(MQTT_AND_GITHUB_ROOT_CAS);

    HTTPClient manifestHttp;
    manifestHttp.setFollowRedirects(HTTPC_STRICT_FOLLOW_REDIRECTS);
    manifestHttp.setTimeout(10000);
    if (!manifestHttp.begin(manifestClient, manifestUrl)) {
      otaTraceHttpTlsError("hub man begin", -1, manifestClient);
      manifestHttp.end();
      manifestClient.stop();
      otaResumeBleIfPaused(blePaused);
      otaSetUnifiedState("hub", 1, "error", 0, 0, 0, "manifest_fetch_failed");
      mqttPublishOtaStatus("error", "manifest_fetch_failed");
      return;
    }

    int httpCode = manifestHttp.GET();
    if (httpCode != HTTP_CODE_OK) {
      otaTraceHttpTlsError("hub man GET", httpCode, manifestClient);
      manifestHttp.end();
      manifestClient.stop();
      otaResumeBleIfPaused(blePaused);
      String errCode = (httpCode > 0) ? (String("http_status_") + String(httpCode)) : String("manifest_fetch_failed");
      otaSetUnifiedState("hub", 1, "error", 0, 0, 0, errCode.c_str());
      mqttPublishOtaStatus("error", errCode);
      return;
    }

    body = manifestHttp.getString();
    manifestHttp.end();
    manifestClient.stop();
  }

  StaticJsonDocument<512> filter;
  const char* sectionKey = isRollback ? "previousVersion" : "latest";
  filter[FW_IMAGE_KEY][sectionKey]["version"] = true;
  filter[FW_IMAGE_KEY][sectionKey]["appUrl"] = true;
  filter[FW_IMAGE_KEY][sectionKey]["sizeApp"] = true;
  filter[FW_IMAGE_KEY][sectionKey]["appSize"] = true;
  filter[FW_IMAGE_KEY][sectionKey]["appMd5"] = true;
  if (isRollback) {
    filter["images"][FW_IMAGE_KEY]["previousVersion"]["version"] = true;
    filter["images"][FW_IMAGE_KEY]["previousVersion"]["appUrl"] = true;
    filter["images"][FW_IMAGE_KEY]["previousVersion"]["sizeApp"] = true;
    filter["images"][FW_IMAGE_KEY]["previousVersion"]["appSize"] = true;
    filter["images"][FW_IMAGE_KEY]["previousVersion"]["appMd5"] = true;
  }

  StaticJsonDocument<1024> manifestDoc;
  DeserializationError jErr = deserializeJson(manifestDoc, body, DeserializationOption::Filter(filter));
  if (jErr) {
    Serial.printf("[OTA-HTTPS] Manifest parse failed: %s\n", jErr.c_str());
    otaResumeBleIfPaused(blePaused);
    otaSetUnifiedState("hub", 1, "error", 0, 0, 0, "manifest_json_error");
    mqttPublishOtaStatus("error", String("manifest_json_error: ") + jErr.c_str());
    return;
  }

  JsonObjectConst targetObj = manifestDoc[FW_IMAGE_KEY][sectionKey];
  if (isRollback && targetObj.isNull() && manifestDoc["images"].containsKey(FW_IMAGE_KEY)) {
    targetObj = manifestDoc["images"][FW_IMAGE_KEY]["previousVersion"];
  }
  String otaUrl = targetObj["appUrl"] | "";
  String latestVer = targetObj["version"] | "";
  uint32_t expectedSize = targetObj["sizeApp"] | (targetObj["appSize"] | 0);
  otaUrl.trim();
  if (!otaIsValidHttpsUrl(otaUrl)) {
    if (isRollback) {
      Serial.printf("[OTA-HTTPS] Missing valid previousVersion.appUrl for %s\n", FW_IMAGE_KEY);
      otaResumeBleIfPaused(blePaused);
      otaSetUnifiedState("hub", 1, "error", 0, 0, 0, "no_previous_version");
      mqttPublishOtaStatus("error", "no_previous_version");
      return;
    }
    Serial.printf("[OTA-HTTPS] Missing valid latest.appUrl for %s\n", FW_IMAGE_KEY);
    otaResumeBleIfPaused(blePaused);
    otaSetUnifiedState("hub", 1, "error", 0, 0, 0, "manifest_missing_url");
    mqttPublishOtaStatus("error", String("manifest_missing_url for ") + FW_IMAGE_KEY);
    return;
  }

  if (!isRollback && latestVer.length() > 0 && latestVer == String(FW_VERSION)) {
    Serial.printf("[OTA-HTTPS] Already at latest version v%s\n", FW_VERSION);
    otaResumeBleIfPaused(blePaused);
    otaSetUnifiedState("hub", 1, "done", 100, expectedSize, expectedSize, "", FW_VERSION);
    mqttPublishOtaStatus("idle", String("Already at latest version v") + FW_VERSION);
    return;
  }
  if (isRollback && latestVer.length() > 0 && latestVer == String(FW_VERSION)) {
    Serial.printf("[OTA-HTTPS] Previous version matches current v%s\n", FW_VERSION);
    otaResumeBleIfPaused(blePaused);
    otaSetUnifiedState("hub", 1, "error", 0, 0, 0, "already_on_previous", FW_VERSION);
    mqttPublishOtaStatus("error", "already_on_previous");
    return;
  }

  String targetVer = latestVer.length() > 0 ? latestVer : (isRollback ? String("previous") : String("latest"));
  String verTag = "v" + targetVer;
  String otaBinUrl = otaAppendCacheBuster(otaUrl);
  otaBinUrl.trim();
  Serial.printf("[OTA-HTTPS] %s %s from %s\n", isRollback ? "Rolling back to" : "Installing", verTag.c_str(), otaBinUrl.c_str());
  diagLogEventf(DIAG_EVT_OTA, DIAG_LVL_INFO, "Hub OTA %s %s", isRollback ? "rollback" : "start", verTag.c_str());
  otaSetUnifiedState("hub", 1, "downloading", 0, 0, expectedSize, "", targetVer.c_str());
  mqttOtaState = "downloading";
  mqttOtaMessage = (isRollback ? "Rollback downloading " : "Downloading ") + verTag + "...";
  mqttPublishUnifiedOtaStatus(true);
  mqttClient.loop();

  stopBleProvisioning();
  otaPauseBleIfLowHeap(blePaused);
  blePaused = true;
  otaTraceUrlAndHeap("hub bin", otaBinUrl);

  WiFiClientSecure otaClient;
  otaClient.setCACert(MQTT_AND_GITHUB_ROOT_CAS);

  httpUpdate.setFollowRedirects(HTTPC_STRICT_FOLLOW_REDIRECTS);
  httpUpdate.rebootOnUpdate(false);

  httpUpdate.onProgress([verTag, targetVer, expectedSize](int cur, int total) {
    uint32_t totBytes = (total > 0) ? (uint32_t)total : expectedSize;
    uint32_t doneBytes = (cur > 0) ? (uint32_t)cur : 0;
    int pct = (totBytes > 0) ? (int)(((unsigned long long)doneBytes * 100ULL) / totBytes) : 0;
    if (pct > 100) pct = 100;
    mqttOtaPercent = (uint8_t)pct;
    mqttOtaState = "downloading";
    mqttOtaMessage = "Flashing " + verTag + ": " + String(pct) + "%";
    otaSetUnifiedState("hub", 1, (doneBytes > 0 ? "flashing" : "downloading"), (uint8_t)pct, doneBytes, totBytes, "", targetVer.c_str());
    mqttPublishUnifiedOtaStatus(false);
    mqttClient.loop();
  });

  t_httpUpdate_return ret = httpUpdate.update(otaClient, otaBinUrl);
  switch (ret) {
    case HTTP_UPDATE_FAILED: {
      String rawErr = httpUpdate.getLastErrorString();
      int errNum = httpUpdate.getLastError();
      otaTraceHttpTlsError("hub bin", errNum, otaClient);
      otaClient.stop();
      Serial.printf("[OTA-HTTPS] Failed (%d): %s\n", errNum, rawErr.c_str());
      String errCode = "firmware_download_failed";
      String lowErr = rawErr;
      lowErr.toLowerCase();
      if (lowErr.indexOf("md5") >= 0) errCode = "md5_mismatch";
      else if (lowErr.indexOf("write") >= 0 || lowErr.indexOf("flash") >= 0 || lowErr.indexOf("erase") >= 0) errCode = "flash_write_error";
      else if (lowErr.indexOf("http") >= 0 && errNum > 0) errCode = "http_status_" + String(errNum);
      else if (rawErr.length() > 0) errCode = rawErr;
      diagLogEventf(DIAG_EVT_OTA, DIAG_LVL_ERR, "Hub OTA err:%s", errCode.c_str());
      otaSetUnifiedState("hub", 1, "error", mqttOtaPercent, otaStatusBytesDone, otaStatusBytesTotal, errCode.c_str(), targetVer.c_str());
      mqttPublishOtaStatus("error", errCode);
      otaResumeBleIfPaused(blePaused);
      break;
    }
    case HTTP_UPDATE_NO_UPDATES:
      otaClient.stop();
      Serial.println("[OTA-HTTPS] No updates available");
      otaSetUnifiedState("hub", 1, "done", 100, otaStatusBytesTotal, otaStatusBytesTotal, "", FW_VERSION);
      mqttPublishOtaStatus("idle", "No updates available");
      otaResumeBleIfPaused(blePaused);
      break;
    case HTTP_UPDATE_OK:
      otaClient.stop();
      Serial.println("[OTA-HTTPS] Update OK! Restarting...");
      diagLogEvent(DIAG_EVT_OTA, DIAG_LVL_INFO, "Hub OTA success");
      mqttOtaPercent = 100;
      otaSetUnifiedState("hub", 1, "rebooting", 100, otaStatusBytesTotal, otaStatusBytesTotal, "", targetVer.c_str());
      mqttPublishOtaStatus("success", "Update installed, rebooting...");
      mqttClient.loop();
      delay(400);
      shouldRestart = true;
      break;
  }
}

// ─── Command Protection, Verification & Audit Ring Buffers ─
static const uint8_t MQTT_DEDUP_SIZE = 16;
static const uint8_t MQTT_AUDIT_SIZE = 20;
static const unsigned long MQTT_EEPROM_RATE_LIMIT_MS = 30000UL;
static const long MQTT_CMD_MAX_AGE_SEC = 60L;

struct MqttAuditEntry {
  uint32_t ts;
  char id[40];
  char cmd[20];
  uint8_t node;
  bool ok;
  bool verified;
  char error[64];
  char params[96];
};

inline String mqttSeenIds[MQTT_DEDUP_SIZE];
inline uint8_t mqttSeenHead = 0;
inline unsigned long mqttLastEepromWriteMs[MESH_MAX_NODES] = {0};

inline MqttAuditEntry mqttAuditBuf[MQTT_AUDIT_SIZE];
inline uint8_t mqttAuditHead = 0;
inline uint8_t mqttAuditCount = 0;

inline bool mqttPendingCmd = false;
inline String mqttPendingCmdPayload = "";

inline bool isMqttCmdDuplicate(const String& id) {
  if (id.length() == 0) return false;
  for (uint8_t i = 0; i < MQTT_DEDUP_SIZE; i++) {
    if (mqttSeenIds[i] == id) return true;
  }
  return false;
}

inline void rememberMqttCmdId(const String& id) {
  if (id.length() == 0) return;
  mqttSeenIds[mqttSeenHead] = id;
  mqttSeenHead = (mqttSeenHead + 1) % MQTT_DEDUP_SIZE;
}

inline void mqttPublishAudit(const String& id, const char* cmd, int node, bool ok, bool verified, const String& err, const String& paramsSummary = "") {
  time_t nowSec = time(nullptr);
  uint32_t ts = (nowSec > NTP_MIN_VALID_EPOCH) ? (uint32_t)nowSec : (uint32_t)(millis() / 1000UL);

  MqttAuditEntry& e = mqttAuditBuf[mqttAuditHead];
  e.ts = ts;
  strncpy(e.id, id.c_str(), sizeof(e.id) - 1);
  e.id[sizeof(e.id) - 1] = '\0';
  strncpy(e.cmd, cmd, sizeof(e.cmd) - 1);
  e.cmd[sizeof(e.cmd) - 1] = '\0';
  e.node = (node >= 0 && node <= 255) ? (uint8_t)node : 0;
  e.ok = ok;
  e.verified = verified;
  strncpy(e.error, err.c_str(), sizeof(e.error) - 1);
  e.error[sizeof(e.error) - 1] = '\0';
  strncpy(e.params, paramsSummary.c_str(), sizeof(e.params) - 1);
  e.params[sizeof(e.params) - 1] = '\0';

  mqttAuditHead = (mqttAuditHead + 1) % MQTT_AUDIT_SIZE;
  if (mqttAuditCount < MQTT_AUDIT_SIZE) mqttAuditCount++;

  Serial.printf("[AUDIT] id=%s cmd=%s node=%d ok=%d verified=%d err=%s params=%s\n",
                e.id, e.cmd, e.node, e.ok, e.verified, e.error, e.params);

  if (!mqttClient.connected()) return;
  PSRAM_JSON_DOC(doc, 4096);
  JsonArray arr = doc.to<JsonArray>();
  uint8_t start = (mqttAuditHead + MQTT_AUDIT_SIZE - mqttAuditCount) % MQTT_AUDIT_SIZE;
  for (uint8_t i = 0; i < mqttAuditCount; i++) {
    uint8_t idx = (start + i) % MQTT_AUDIT_SIZE;
    const MqttAuditEntry& item = mqttAuditBuf[idx];
    JsonObject o = arr.createNestedObject();
    o["ts"] = item.ts;
    o["id"] = item.id;
    o["cmd"] = item.cmd;
    o["node"] = item.node;
    o["ok"] = item.ok;
    o["verified"] = item.verified;
    if (item.error[0] != '\0') o["error"] = item.error;
    if (item.params[0] != '\0') o["params"] = item.params;
  }
  String out;
  serializeJson(doc, out);
  mqttClient.publish(mqttTopic("audit").c_str(), out.c_str(), true);
}

inline void mqttPublishCmdResult(
  const String& id,
  const char* cmd,
  int node,
  bool ok,
  bool verified,
  const String& err,
  JsonDocument* extraRegs = nullptr,
  JsonDocument* oldValues = nullptr,
  JsonDocument* newValues = nullptr,
  const String& auditParams = ""
) {
  if (mqttClient.connected()) {
    bool hasExtra = (extraRegs != nullptr || oldValues != nullptr || newValues != nullptr);
    PSRAM_JSON_DOC(doc, hasExtra ? 4096 : 512);
    doc["id"] = id;
    doc["cmd"] = cmd;
    doc["node"] = node;
    doc["ok"] = ok;
    doc["verified"] = verified;
    doc["error"] = err;
    if (extraRegs != nullptr) {
      doc["regs"] = extraRegs->as<JsonObjectConst>();
    }
    if (oldValues != nullptr) {
      doc["oldValues"] = oldValues->as<JsonObjectConst>();
    }
    if (newValues != nullptr) {
      doc["newValues"] = newValues->as<JsonObjectConst>();
    }
    String out;
    serializeJson(doc, out);
    mqttClient.publish(mqttTopic("result").c_str(), out.c_str(), false);
  }
  mqttPublishAudit(id, cmd, node, ok, verified, err, auditParams);
}

// ─── Hub Node Remote OTA Manager ──────────────────────────
inline String generateRandomApPass() {
  const char chars[] = "abcdefghjkmnpqrstuvwxyz23456789";
  String p = "";
  for (int i = 0; i < 8; i++) {
    p += chars[random(0, sizeof(chars) - 1)];
  }
  return p;
}

inline void mqttPublishNodeOtaStatus(
  uint8_t node,
  const char* state,
  uint8_t percent,
  const char* version,
  const char* error,
  const char* unifiedPhase = nullptr,
  uint32_t bytesDone = 0,
  uint32_t bytesTotal = 0,
  bool forceUnifiedPub = true,
  const char* detailMsg = nullptr
) {
  hubNodeOtaStateStr = String(state ? state : "idle");
  hubNodeOtaPercent = percent;
  hubNodeOtaError = String(error ? error : "");
  if (version && strlen(version) > 0) hubNodeOtaVersion = String(version);

  const char* effPhase = unifiedPhase;
  if (!effPhase) {
    if (hubNodeOtaStateStr == "downloading_hub") effPhase = "downloading";
    else if (hubNodeOtaStateStr == "accepted" || hubNodeOtaStateStr == "connecting" || hubNodeOtaStateStr == "node_connecting") effPhase = "ap_transfer";
    else if (hubNodeOtaStateStr == "downloading") effPhase = (hubNodeOtaBytesSent >= hubNodeOtaBinSize && hubNodeOtaBinSize > 0) ? "node_flashing" : "ap_transfer";
    else if (hubNodeOtaStateStr == "verifying") effPhase = "node_flashing";
    else if (hubNodeOtaStateStr == "rebooting") effPhase = "rebooting";
    else if (hubNodeOtaStateStr == "ok") effPhase = "done";
    else if (hubNodeOtaStateStr == "error") effPhase = "error";
    else effPhase = "idle";
  }

  uint32_t effTotal = bytesTotal > 0 ? bytesTotal : (uint32_t)hubNodeOtaBinSize;
  uint32_t effDone = bytesDone;
  if (effDone == 0 && effTotal > 0 && percent > 0 &&
      hubNodeOtaStateStr != "connecting" && hubNodeOtaStateStr != "node_connecting" &&
      hubNodeOtaStateStr != "error") {
    effDone = (uint32_t)(((uint64_t)effTotal * percent) / 100ULL);
  }
  otaSetUnifiedState("node", node, effPhase, percent, effDone, effTotal, hubNodeOtaError.c_str(), hubNodeOtaVersion.c_str());
  mqttOtaState = (hubNodeOtaStateStr == "error")
                   ? "error"
                   : (hubNodeOtaStateStr == "ok"
                        ? "success"
                        : (hubNodeOtaStateStr == "idle" ? "idle" : "downloading"));
  mqttOtaPercent = percent;
  if (detailMsg && strlen(detailMsg) > 0) {
    mqttOtaMessage = String(detailMsg);
  } else {
    mqttOtaMessage = hubNodeOtaError.length() > 0 ? hubNodeOtaError : hubNodeOtaStateStr;
  }
  mqttPublishUnifiedOtaStatus(forceUnifiedPub);

  if (!mqttClient.connected()) return;

  PSRAM_JSON_DOC(doc, 2560);
  doc["hubId"] = getHardwareHubId();
  doc["active"] = hubNodeOtaActive;
  doc["node"] = node;
  doc["state"] = hubNodeOtaStateStr;
  doc["phase"] = otaStatusPhase;
  doc["percent"] = percent;
  doc["bytesDone"] = otaStatusBytesDone;
  doc["bytesTotal"] = otaStatusBytesTotal;
  doc["version"] = hubNodeOtaVersion;
  doc["error"] = hubNodeOtaError;
  doc["message"] = mqttOtaMessage;
  doc["elapsedSec"] = hubNodeOtaStartMs > 0 ? (unsigned long)((millis() - hubNodeOtaStartMs) / 1000UL) : 0UL;
  {
    time_t nowSec = time(nullptr);
    if (nowSec > NTP_MIN_VALID_EPOCH) {
      doc["ts"] = (uint32_t)nowSec;
    } else {
      doc["uptime"] = (uint32_t)(millis() / 1000UL);
    }
  }
  doc["source"] = hubNodeOtaLastSource.length() > 0 ? hubNodeOtaLastSource : String("mesh");
  if (hubNodeOtaRollback) doc["rollback"] = true;
  otaTraceAttachJson(doc, 1536);

  String out;
  serializeJson(doc, out);
  mqttClient.publish(mqttTopic("ota/node").c_str(), out.c_str(), true);

  // Also publish compact per-node status topic: <prefix>/nodes/<nodeId>/ota/status
  if (node >= 2 && node <= MESH_MAX_NODES) {
    StaticJsonDocument<256> nd;
    nd["state"] = hubNodeOtaStateStr;
    nd["progress"] = percent;
    nd["source"] = hubNodeOtaLastSource.length() > 0 ? hubNodeOtaLastSource : String("mesh");
    if (hubNodeOtaRollback) nd["rollback"] = true;
    if (hubNodeOtaStateStr == "ok") nd["result"] = "ok";
    else if (hubNodeOtaStateStr == "error") nd["result"] = "error";
    if (hubNodeOtaVersion.length() > 0) nd["version"] = hubNodeOtaVersion;
    if (hubNodeOtaError.length() > 0) nd["error"] = hubNodeOtaError;
    String ndOut;
    serializeJson(nd, ndOut);
    String ndTopic = mqttPrefix + "/nodes/" + String(node) + "/ota/status";
    mqttClient.publish(ndTopic.c_str(), ndOut.c_str(), true);
  }
}

inline void mqttPublishDirectNodeOtaTopic(uint8_t node, const char* state, uint8_t progress,
                                          const char* source, const char* result,
                                          const char* version, const char* error) {
  if (!mqttClient.connected() || node < 2 || node > MESH_MAX_NODES) return;
  StaticJsonDocument<256> nd;
  nd["state"] = state ? state : "idle";
  nd["progress"] = progress;
  nd["source"] = source ? source : "direct";
  if (result && result[0]) nd["result"] = result;
  if (version && version[0]) nd["version"] = version;
  if (error && error[0]) nd["error"] = error;
  String ndOut;
  serializeJson(nd, ndOut);
  String ndTopic = mqttPrefix + "/nodes/" + String(node) + "/ota/status";
  mqttClient.publish(ndTopic.c_str(), ndOut.c_str(), true);
}

inline int hubCompareSemver(const String& a, const String& b) {
  int pa[3] = {0, 0, 0};
  int pb[3] = {0, 0, 0};
  auto parse = [](const String& v, int out[3]) {
    int start = (v.length() > 0 && (v.charAt(0) == 'v' || v.charAt(0) == 'V')) ? 1 : 0;
    int part = 0, val = 0;
    for (int i = start; i < (int)v.length() && part < 3; i++) {
      char c = v.charAt(i);
      if (c >= '0' && c <= '9') val = val * 10 + (c - '0');
      else if (c == '.') { out[part++] = val; val = 0; }
      else break;
    }
    if (part < 3) out[part] = val;
  };
  parse(a, pa);
  parse(b, pb);
  for (int i = 0; i < 3; i++) {
    if (pa[i] != pb[i]) return pa[i] > pb[i] ? 1 : -1;
  }
  return 0;
}

inline void hubCheckAndPublishOtaAvailable() {
  if (!wifiConnected || !mqttConnected || hubNodeOtaActive || mqttOtaRequested) return;
  if (ESP.getFreeHeap() < 45000) return;

  String manifestUrl = otaAppendCacheBuster(String(FIRMWARE_MANIFEST_URL));
  if (!otaIsValidHttpsUrl(manifestUrl)) return;

  String body = "";
  {
    WiFiClientSecure client;
    client.setCACert(MQTT_AND_GITHUB_ROOT_CAS);
    HTTPClient http;
    http.setFollowRedirects(HTTPC_STRICT_FOLLOW_REDIRECTS);
    http.setTimeout(8000);
    if (!http.begin(client, manifestUrl)) {
      http.end();
      client.stop();
      return;
    }
    int code = http.GET();
    if (code != HTTP_CODE_OK) {
      http.end();
      client.stop();
      return;
    }
    body = http.getString();
    http.end();
    client.stop();
  }

  DynamicJsonDocument doc(4096);
  if (deserializeJson(doc, body)) return;

  String hubLatest = doc[FW_IMAGE_KEY]["latest"]["version"] | "";
  bool hubAvail = (hubLatest.length() > 0 && hubCompareSemver(hubLatest, String(FW_VERSION)) > 0);
  bool anyNodeAvail = false;

  DynamicJsonDocument outDoc(1536);
  outDoc["hubId"] = getHardwareHubId();
  time_t nowSec = time(nullptr);
  if (nowSec > NTP_MIN_VALID_EPOCH) outDoc["ts"] = (uint32_t)nowSec;
  JsonObject hubObj = outDoc.createNestedObject("hub");
  hubObj["imageKey"] = FW_IMAGE_KEY;
  hubObj["current"] = FW_VERSION;
  hubObj["latest"] = hubLatest;
  hubObj["updateAvailable"] = hubAvail;

  JsonArray nodesArr = outDoc.createNestedArray("nodes");
  if (hubNodes != nullptr) {
    for (int id = 2; id <= MESH_MAX_NODES; id++) {
      if (!isHubNodeBoardOnline(id - 1)) continue;
      String curVer, imgKey;
      getHubNodeEffectiveFwInfo(id - 1, curVer, imgKey);
      imgKey.trim();
      if (imgKey.length() == 0 || imgKey == "unknown") continue;
      String latestVer = doc[imgKey]["latest"]["version"] | "";
      bool upd = (latestVer.length() > 0 && curVer.length() > 0 && curVer != "unknown" &&
                  hubCompareSemver(latestVer, curVer) > 0);
      if (upd) {
        anyNodeAvail = true;
        JsonObject no = nodesArr.createNestedObject();
        no["node"] = id;
        no["imageKey"] = imgKey;
        no["current"] = curVer;
        no["latest"] = latestVer;
        no["updateAvailable"] = true;
      }
    }
  }

  outDoc["anyUpdate"] = (hubAvail || anyNodeAvail);
  String out;
  serializeJson(outDoc, out);
  mqttClient.publish(mqttTopic("ota/available").c_str(), out.c_str(), true);
  Serial.printf("[Hub-OTA] Published ota/available (hubUpd=%d, nodesUpd=%d)\n",
                hubAvail ? 1 : 0, anyNodeAvail ? 1 : 0);
}

inline void endHubNodeOta(bool success, const char* finalErr = "", const char* detailMsg = nullptr) {
  otaTracePush("end ok=%d err=%s", success ? 1 : 0, (finalErr && finalErr[0]) ? finalErr : "-");
  if (hubTempApPassword.length() > 0) {
    WiFi.softAP(getRoleAPName().c_str(), DEFAULT_AP_PASSWORD, hubChannel, 0, 4);
    hubTempApPassword = "";
  }
  if (hubNodeOtaBinBuffer != nullptr) {
    free(hubNodeOtaBinBuffer);
    hubNodeOtaBinBuffer = nullptr;
  }
  uint32_t prevTotal = (uint32_t)hubNodeOtaBinSize;
  hubNodeOtaBinSize = 0;
  hubNodeOtaBytesSent = 0;
  hubNodeOtaBinMd5[0] = '\0';
  hubNodeOtaConfirmed = false;
  hubNodeOtaReqAttempts = 0;
  hubNodeOtaLastReqTxMs = 0;
  hubNodeOtaUsedSta = false;
  hubNodeOtaFallbackDone = false;
  hubNodeOtaFallbackSendAtMs = 0;
  hubNodeOtaModeDirectWait = false;
  hubNodeOtaForceDirect = false;
  hubNodeOtaDirectAccepted = false;
  hubNodeOtaDirectAttempts = 0;
  hubNodeOtaLastDirectTxMs = 0;
  hubNodeOtaActive = false;
  if (!success && finalErr && strlen(finalErr) > 0) {
    diagLogEventf(DIAG_EVT_OTA, DIAG_LVL_ERR, "N%u OTA err:%s", (unsigned)hubNodeOtaTargetNode, finalErr);
    hubNodeOtaErrorAtMs = millis();
    mqttPublishNodeOtaStatus(hubNodeOtaTargetNode, "error", hubNodeOtaPercent, hubNodeOtaVersion.c_str(), finalErr, "error", otaStatusBytesDone, otaStatusBytesTotal > 0 ? otaStatusBytesTotal : prevTotal, true, detailMsg);
    if (hubNodeOtaCmdId.length() > 0) {
      mqttPublishCmdResult(hubNodeOtaCmdId, "ota_node", hubNodeOtaTargetNode, false, false, finalErr);
    }
  } else if (success) {
    hubNodeOtaErrorAtMs = 0;
    diagLogEventf(DIAG_EVT_OTA, DIAG_LVL_INFO, "N%u OTA ok", (unsigned)hubNodeOtaTargetNode);
    if (hubNodeOtaCmdId.length() > 0) {
      mqttPublishCmdResult(hubNodeOtaCmdId, "ota_node", hubNodeOtaTargetNode, true, true, "");
    }
  }
}

inline bool clearHubOtaErrorState() {
  if (hubNodeOtaActive || mqttOtaRequested) return false;
  hubNodeOtaErrorAtMs = 0;
  mqttHubOtaErrorAtMs = 0;
  hubNodeOtaStateStr = "idle";
  hubNodeOtaError = "";
  hubNodeOtaPercent = 0;
  mqttOtaState = "idle";
  mqttOtaMessage = "";
  mqttOtaPercent = 0;
  otaStatusPhase = "idle";
  otaStatusError = "";
  otaStatusRollback = false;
  hubNodeOtaRollback = false;
  otaSetUnifiedState("hub", 1, "idle", 0, 0, 0, "");
  mqttPublishUnifiedOtaStatus(true);
  if (hubNodeOtaTargetNode > 0) {
    mqttPublishNodeOtaStatus(hubNodeOtaTargetNode, "idle", 0, hubNodeOtaVersion.c_str(), "", "idle", 0, 0, true, "");
  }
  mqttPublishState();
  return true;
}

inline bool startHubNodeOtaMesh(uint8_t targetNode, const String& cmdId, const uint8_t* explicitMac = nullptr, bool isRollback = false);

inline bool startHubNodeOta(uint8_t targetNode, const String& cmdId, const uint8_t* explicitMac = nullptr,
                            bool forceDirect = false, bool forceMesh = false, bool isRollback = false) {
  auto failPrecheck = [&](const char* errCode) {
    hubNodeOtaTargetNode = targetNode;
    hubNodeOtaStateStr = "error";
    hubNodeOtaError = String(errCode ? errCode : "");
    hubNodeOtaErrorAtMs = millis();
    mqttHubOtaErrorAtMs = 0;
    otaSetUnifiedState("node", targetNode, "error", 0, 0, 0, errCode);
    mqttOtaState = "error";
    mqttOtaMessage = String(errCode);
    mqttPublishUnifiedOtaStatus(true);
    mqttPublishCmdResult(cmdId, "ota_node", targetNode, false, false, errCode);
  };

  if (hubNodeOtaActive) {
    mqttPublishCmdResult(cmdId, "ota_node", targetNode, false, false, "ota_in_progress");
    return false;
  }
  if (!mqttAllowOta) {
    failPrecheck("disabled");
    return false;
  }
  if (!wifiConnected || !mqttConnected) {
    failPrecheck("hub_offline");
    return false;
  }
  bool hasExplicitMac = (explicitMac != nullptr && isMacNonZero(explicitMac));
  if (!hasExplicitMac && targetNode == 1 && hubLocalBatEnabled) {
    failPrecheck(STR_ERR_OTA_HUB_BATTERY);
    return false;
  }
  if (!hasExplicitMac && (targetNode < 1 || targetNode > MESH_MAX_NODES)) {
    failPrecheck("invalid_node");
    return false;
  }

  // Prefer direct Wi-Fi OTA on Nodes when policy allows (default ON) or user explicitly forced direct.
  // Rollback always goes through Hub mesh so previous/ binary URL and checksum are controlled by Hub.
  bool tryDirect = !isRollback && ((mqttAllowNodeDirectOta && !forceMesh) || forceDirect);
  if (tryDirect) {
    uint8_t resolvedMac[6] = {0};
    bool hasTargetMac = false;
    String effVer = "";
    String imgKey = "";
    if (hasExplicitMac) {
      memcpy(resolvedMac, explicitMac, 6);
      hasTargetMac = true;
      const HubDeviceEntry* liveDev = findOnlineHubDeviceByMac(resolvedMac);
      if (liveDev == nullptr) { failPrecheck("node_offline"); return false; }
      if (liveDev->fwVersion[0] != '\0') effVer = String(liveDev->fwVersion);
      if (liveDev->imageKey[0] != '\0') imgKey = String(liveDev->imageKey);
    } else {
      if (hubNodes == nullptr || !isHubNodeBoardOnline(targetNode - 1)) { failPrecheck("node_offline"); return false; }
      HubNodeState& nodeSt = hubNodes[targetNode - 1];
      getHubNodeEffectiveFwInfo(targetNode - 1, effVer, imgKey);
      if (nodeSt.hasOwnerMac) { memcpy(resolvedMac, nodeSt.ownerMac, 6); hasTargetMac = true; }
      else if (nodeSt.hasBoundMac) { memcpy(resolvedMac, nodeSt.boundMac, 6); hasTargetMac = true; }
    }
    imgKey.trim();
    if (imgKey.length() == 0 || imgKey == "unknown") { failPrecheck("unknown_image_key"); return false; }

    hubNodeOtaActive = true;
    hubNodeOtaErrorAtMs = 0;
    mqttHubOtaErrorAtMs = 0;
    hubNodeOtaTargetNode = targetNode;
    hubNodeOtaHasTargetMac = hasTargetMac;
    if (hasTargetMac) memcpy(hubNodeOtaTargetMac, resolvedMac, 6);
    else memset(hubNodeOtaTargetMac, 0, 6);
    hubNodeOtaId = (uint32_t)random(100000, 999999);
    hubNodeOtaCmdId = cmdId;
    hubNodeOtaStartMs = millis();
    hubNodeOtaLastProgressMs = millis();
    hubNodeOtaRebootWaitStartMs = 0;
    hubNodeOtaPercent = 0;
    hubNodeOtaError = "";
    hubNodeOtaVersion = "";
    hubNodeOtaBytesSent = 0;
    hubNodeOtaStatusPending = false;
    hubNodeOtaLastReportedSource = OTA_SRC_DIRECT;
    hubNodeOtaLastSource = "direct";
    hubNodeOtaModeDirectWait = true;
    hubNodeOtaForceDirect = forceDirect;
    hubNodeOtaDirectAccepted = false;
    hubNodeOtaDirectTargetKey = imgKey;

    MeshOtaDirectCmdPayload cmd;
    memset(&cmd, 0, sizeof(cmd));
    cmd.otaId = hubNodeOtaId;
    strncpy(cmd.imageKey, imgKey.c_str(), sizeof(cmd.imageKey) - 1);
    cmd.force = forceDirect ? 1 : 0;
    hubNodeOtaLastDirectCmd = cmd;

    bool txOk = sendMeshOtaDirectCmd(targetNode, cmd, hasTargetMac ? resolvedMac : nullptr);
    hubNodeOtaDirectAttempts = 1;
    hubNodeOtaLastDirectTxMs = millis();
    otaTraceClear();
    otaTracePush("tx direct 1/3 ok=%d id=%lu force=%d n=%u", txOk ? 1 : 0,
                 (unsigned long)hubNodeOtaId, forceDirect ? 1 : 0, (unsigned)targetNode);
    Serial.printf("[Hub-Node-OTA] Sending direct Wi-Fi OTA trigger to node=%u (force=%d, tx=%d)\n",
                  (unsigned)targetNode, forceDirect ? 1 : 0, txOk ? 1 : 0);
    mqttPublishNodeOtaStatus(targetNode, "connecting", 0, "", "", "downloading", 0, 0, true, "direct_check");
    mqttPublishCmdResult(cmdId, "ota_node", targetNode, true, false, "direct_started");
    return true;
  }

  hubNodeOtaLastSource = "mesh";
  return startHubNodeOtaMesh(targetNode, cmdId, explicitMac, isRollback);
}

inline bool startHubNodeOtaMesh(uint8_t targetNode, const String& cmdId, const uint8_t* explicitMac, bool isRollback) {
  auto failPrecheck = [&](const char* errCode) {
    hubNodeOtaTargetNode = targetNode;
    hubNodeOtaStateStr = "error";
    hubNodeOtaError = String(errCode ? errCode : "");
    hubNodeOtaErrorAtMs = millis();
    mqttHubOtaErrorAtMs = 0;
    otaSetUnifiedState("node", targetNode, "error", 0, 0, 0, errCode);
    mqttOtaState = "error";
    mqttOtaMessage = String(errCode);
    mqttPublishUnifiedOtaStatus(true);
    mqttPublishCmdResult(cmdId, "ota_node", targetNode, false, false, errCode);
  };

  if (hubNodeOtaActive) {
    mqttPublishCmdResult(cmdId, "ota_node", targetNode, false, false, "ota_in_progress");
    return false;
  }
  if (!mqttAllowOta) {
    failPrecheck("disabled");
    return false;
  }
  if (!wifiConnected || !mqttConnected) {
    failPrecheck("hub_offline");
    return false;
  }
  bool hasExplicitMac = (explicitMac != nullptr && isMacNonZero(explicitMac));
  if (!hasExplicitMac && targetNode == 1 && hubLocalBatEnabled) {
    failPrecheck(STR_ERR_OTA_HUB_BATTERY);
    return false;
  }
  if (!hasExplicitMac && (targetNode < 1 || targetNode > MESH_MAX_NODES)) {
    failPrecheck("invalid_node");
    return false;
  }

  uint8_t resolvedMac[6] = {0};
  bool hasTargetMac = false;
  String effVer = "";
  String imgKey = "";
  uint32_t effStaIp = 0;

  if (hasExplicitMac) {
    memcpy(resolvedMac, explicitMac, 6);
    hasTargetMac = true;
    const HubDeviceEntry* liveDev = findOnlineHubDeviceByMac(resolvedMac);
    if (liveDev == nullptr) {
      failPrecheck("node_offline");
      return false;
    }
    if (liveDev->fwVersion[0] != '\0') effVer = String(liveDev->fwVersion);
    if (liveDev->imageKey[0] != '\0') imgKey = String(liveDev->imageKey);
    effStaIp = liveDev->staIp;
  } else {
    if (hubNodes == nullptr || !isHubNodeBoardOnline(targetNode - 1)) {
      failPrecheck("node_offline");
      return false;
    }
    HubNodeState& nodeSt = hubNodes[targetNode - 1];
    getHubNodeEffectiveFwInfo(targetNode - 1, effVer, imgKey);
    effStaIp = nodeSt.staIp;
    if (nodeSt.hasOwnerMac) { memcpy(resolvedMac, nodeSt.ownerMac, 6); hasTargetMac = true; }
    else if (nodeSt.hasBoundMac) { memcpy(resolvedMac, nodeSt.boundMac, 6); hasTargetMac = true; }
    if (effStaIp == 0 && hasTargetMac) {
      const HubDeviceEntry* liveDev = findOnlineHubDeviceByMac(resolvedMac);
      if (liveDev != nullptr && liveDev->staIp != 0) effStaIp = liveDev->staIp;
    }
  }
  imgKey.trim();
  if (imgKey.length() == 0 || imgKey == "unknown") {
    failPrecheck("unknown_image_key");
    return false;
  }

  hubNodeOtaActive = true;
  hubNodeOtaErrorAtMs = 0;
  mqttHubOtaErrorAtMs = 0;
  hubNodeOtaTargetNode = targetNode;
  hubNodeOtaHasTargetMac = hasTargetMac;
  if (hasTargetMac) memcpy(hubNodeOtaTargetMac, resolvedMac, 6);
  else memset(hubNodeOtaTargetMac, 0, 6);
  hubNodeOtaId = (uint32_t)random(100000, 999999);
  hubNodeOtaCmdId = cmdId;
  hubNodeOtaStartMs = millis();
  hubNodeOtaLastProgressMs = millis();
  hubNodeOtaRebootWaitStartMs = 0;
  hubNodeOtaPercent = 0;
  hubNodeOtaError = "";
  hubNodeOtaVersion = "";
  hubNodeOtaBytesSent = 0;
  hubNodeOtaStatusPending = false;
  hubNodeOtaUsedSta = false;
  hubNodeOtaFallbackDone = false;
  hubNodeOtaFallbackSendAtMs = 0;
  hubNodeOtaModeDirectWait = false;
  hubNodeOtaForceDirect = false;
  hubNodeOtaDirectAccepted = false;
  hubNodeOtaRollback = isRollback;
  otaStatusRollback = isRollback;
  hubNodeOtaLastSource = "mesh";
  otaTraceClear();

  mqttPublishNodeOtaStatus(targetNode, "downloading_hub", 0, "", "", "manifest", 0, 0, true);
  diagLogEventf(DIAG_EVT_OTA, DIAG_LVL_INFO, "Hub->N%u OTA start", (unsigned)targetNode);
  mqttPublishCmdResult(cmdId, "ota_node", targetNode, true, false, "started");
  mqttClient.loop();

  // 1. Fetch manifest (scoped so manifestClient mbedTLS RAM is fully freed before binClient)
  bool blePaused = false;
  String manifestUrl = otaAppendCacheBuster(String(FIRMWARE_MANIFEST_URL));
  manifestUrl.trim();
  Serial.printf("[Hub-Node-OTA] Fetching manifest for key '%s' from %s\n", imgKey.c_str(), manifestUrl.c_str());

  if (!otaIsValidHttpsUrl(manifestUrl)) {
    otaTracePush("man bad_url=%s", manifestUrl.c_str());
    endHubNodeOta(false, "manifest_fetch_failed");
    return false;
  }

  otaPauseBleIfLowHeap(blePaused);
  otaTraceUrlAndHeap("man", manifestUrl);

  String body = "";
  {
    WiFiClientSecure manifestClient;
    manifestClient.setCACert(MQTT_AND_GITHUB_ROOT_CAS);

    HTTPClient manifestHttp;
    manifestHttp.setFollowRedirects(HTTPC_STRICT_FOLLOW_REDIRECTS);
    manifestHttp.setTimeout(12000);
    if (!manifestHttp.begin(manifestClient, manifestUrl)) {
      otaTraceHttpTlsError("man begin", -1, manifestClient);
      manifestHttp.end();
      manifestClient.stop();
      otaResumeBleIfPaused(blePaused);
      endHubNodeOta(false, "manifest_fetch_failed");
      return false;
    }

    int httpCode = manifestHttp.GET();
    if (httpCode != HTTP_CODE_OK) {
      otaTraceHttpTlsError("man GET", httpCode, manifestClient);
      manifestHttp.end();
      manifestClient.stop();
      otaResumeBleIfPaused(blePaused);
      String errCode = (httpCode > 0) ? ("http_status_" + String(httpCode)) : String("manifest_fetch_failed");
      endHubNodeOta(false, errCode.c_str());
      return false;
    }

    body = manifestHttp.getString();
    manifestHttp.end();
    manifestClient.stop();
  }

  StaticJsonDocument<640> filter;
  if (isRollback) {
    filter["images"][imgKey]["previousVersion"]["version"] = true;
    filter["images"][imgKey]["previousVersion"]["appUrl"] = true;
    filter["images"][imgKey]["previousVersion"]["appMd5"] = true;
    filter["images"][imgKey]["previousVersion"]["appSize"] = true;
    filter["images"][imgKey]["previousVersion"]["sizeApp"] = true;
    filter[imgKey]["previousVersion"]["version"] = true;
    filter[imgKey]["previousVersion"]["appUrl"] = true;
    filter[imgKey]["previousVersion"]["appMd5"] = true;
    filter[imgKey]["previousVersion"]["appSize"] = true;
    filter[imgKey]["previousVersion"]["sizeApp"] = true;
  } else {
    filter["images"][imgKey]["version"] = true;
    filter["images"][imgKey]["appUrl"] = true;
    filter["images"][imgKey]["appMd5"] = true;
    filter["images"][imgKey]["appSize"] = true;
    filter["images"][imgKey]["sizeApp"] = true;
    filter[imgKey]["latest"]["version"] = true;
    filter[imgKey]["latest"]["appUrl"] = true;
    filter[imgKey]["latest"]["appMd5"] = true;
    filter[imgKey]["latest"]["appSize"] = true;
    filter[imgKey]["latest"]["sizeApp"] = true;
    filter[imgKey]["latest"]["md5"] = true;
    filter[imgKey]["latest"]["size"] = true;
  }

  PSRAM_JSON_DOC(manifestDoc, 3072);
  DeserializationError jErr = deserializeJson(manifestDoc, body, DeserializationOption::Filter(filter));
  if (jErr) {
    otaResumeBleIfPaused(blePaused);
    endHubNodeOta(false, "manifest_json_error");
    return false;
  }

  String latestVer = "";
  String appUrl = "";
  String expectedMd5 = "";
  size_t expectedSize = 0;

  if (isRollback) {
    JsonObjectConst imgObj;
    if (manifestDoc.containsKey(imgKey) && manifestDoc[imgKey].containsKey("previousVersion")) {
      imgObj = manifestDoc[imgKey]["previousVersion"];
    } else if (manifestDoc.containsKey("images") && manifestDoc["images"].containsKey(imgKey) &&
               manifestDoc["images"][imgKey].containsKey("previousVersion")) {
      imgObj = manifestDoc["images"][imgKey]["previousVersion"];
    }
    if (!imgObj.isNull()) {
      latestVer = imgObj["version"] | "";
      appUrl = imgObj["appUrl"] | "";
      expectedMd5 = imgObj["appMd5"] | (imgObj["md5"] | "");
      expectedSize = imgObj["sizeApp"] | (imgObj["appSize"] | (imgObj["size"] | 0));
    }
    appUrl.trim();
    if (!otaIsValidHttpsUrl(appUrl)) {
      otaResumeBleIfPaused(blePaused);
      endHubNodeOta(false, "no_previous_version");
      return false;
    }
  } else {
    if (manifestDoc.containsKey("images") && manifestDoc["images"].containsKey(imgKey)) {
      JsonObjectConst imgObj = manifestDoc["images"][imgKey];
      latestVer = imgObj["version"] | "";
      appUrl = imgObj["appUrl"] | "";
      expectedMd5 = imgObj["appMd5"] | (imgObj["md5"] | "");
      expectedSize = imgObj["sizeApp"] | (imgObj["appSize"] | (imgObj["size"] | 0));
    } else if (manifestDoc.containsKey(imgKey)) {
      JsonObjectConst imgObj = manifestDoc[imgKey]["latest"];
      latestVer = imgObj["version"] | "";
      appUrl = imgObj["appUrl"] | "";
      expectedMd5 = imgObj["appMd5"] | (imgObj["md5"] | "");
      expectedSize = imgObj["sizeApp"] | (imgObj["appSize"] | (imgObj["size"] | 0));
    }

    if (appUrl.length() == 0) {
      appUrl = "https://raw.githubusercontent.com/Drovosek82/Jbd-gemini/firmware-bin/" + imgKey + ".app.bin";
    }
    appUrl.trim();
  }

  hubNodeOtaVersion = latestVer.length() > 0 ? latestVer : (isRollback ? "previous" : "latest");

  // Check if version is already latest (skip downgrade check on rollback)
  if (!isRollback && latestVer.length() > 0 && effVer == latestVer) {
    otaResumeBleIfPaused(blePaused);
    endHubNodeOta(false, "already_latest");
    return false;
  }
  if (isRollback && latestVer.length() > 0 && effVer == latestVer) {
    otaResumeBleIfPaused(blePaused);
    endHubNodeOta(false, "already_on_previous");
    return false;
  }

  // 2. Download firmware binary from appUrl into PSRAM
  String binUrl = otaAppendCacheBuster(appUrl);
  binUrl.trim();
  Serial.printf("[Hub-Node-OTA] Downloading firmware binary from: %s\n", binUrl.c_str());
  mqttPublishNodeOtaStatus(targetNode, "downloading_hub", 0, hubNodeOtaVersion.c_str(), "", "downloading", 0, (uint32_t)expectedSize, true);
  mqttClient.loop();

  if (!otaIsValidHttpsUrl(binUrl)) {
    otaTracePush("bin bad_url=%s", binUrl.c_str());
    otaResumeBleIfPaused(blePaused);
    endHubNodeOta(false, "firmware_https_begin_failed");
    return false;
  }

  otaPauseBleIfLowHeap(blePaused);
  otaTraceUrlAndHeap("bin", binUrl);

  WiFiClientSecure binClient;
  binClient.setCACert(MQTT_AND_GITHUB_ROOT_CAS);

  HTTPClient binHttp;
  binHttp.setFollowRedirects(HTTPC_STRICT_FOLLOW_REDIRECTS);
  binHttp.setTimeout(30000);
  if (!binHttp.begin(binClient, binUrl)) {
    otaTraceHttpTlsError("bin begin", -1, binClient);
    binHttp.end();
    binClient.stop();
    otaResumeBleIfPaused(blePaused);
    endHubNodeOta(false, "firmware_https_begin_failed");
    return false;
  }

  int binCode = binHttp.GET();
  if (binCode != HTTP_CODE_OK) {
    otaTraceHttpTlsError("bin GET", binCode, binClient);
    binHttp.end();
    binClient.stop();
    otaResumeBleIfPaused(blePaused);
    String errCode = (binCode > 0) ? ("http_status_" + String(binCode)) : String("firmware_https_begin_failed");
    endHubNodeOta(false, errCode.c_str());
    return false;
  }

  int len = binHttp.getSize();
  if (len <= 0) {
    binHttp.end();
    binClient.stop();
    otaResumeBleIfPaused(blePaused);
    endHubNodeOta(false, "invalid_firmware_size");
    return false;
  }

  if (expectedSize > 0 && (size_t)len != expectedSize) {
    binHttp.end();
    binClient.stop();
    otaResumeBleIfPaused(blePaused);
    endHubNodeOta(false, "size_mismatch");
    return false;
  }

  if (hubNodeOtaBinBuffer != nullptr) {
    free(hubNodeOtaBinBuffer);
    hubNodeOtaBinBuffer = nullptr;
  }

  if (!psramFound()) {
    Serial.printf("[Hub-Node-OTA] PSRAM not available (need=%d B)\n", len);
    binHttp.end();
    binClient.stop();
    otaResumeBleIfPaused(blePaused);
    endHubNodeOta(false, "psram_not_available");
    return false;
  }

  size_t freePsram = ESP.getFreePsram();
  if (freePsram < (size_t)len) {
    Serial.printf("[Hub-Node-OTA] Insufficient PSRAM: need=%d B, free=%u B\n",
                  len, (unsigned)freePsram);
    binHttp.end();
    binClient.stop();
    otaResumeBleIfPaused(blePaused);
    endHubNodeOta(false, "out_of_psram");
    return false;
  }

  hubNodeOtaBinBuffer = (uint8_t*)ps_malloc((size_t)len);
  if (hubNodeOtaBinBuffer == nullptr) {
    Serial.printf("[Hub-Node-OTA] Failed to allocate %d B in PSRAM (free=%u B)\n",
                  len, (unsigned)ESP.getFreePsram());
    binHttp.end();
    binClient.stop();
    otaResumeBleIfPaused(blePaused);
    endHubNodeOta(false, "out_of_psram");
    return false;
  }
  Serial.printf("[Hub-Node-OTA] Allocated %d B in PSRAM (free=%u B)\n",
                len, (unsigned)ESP.getFreePsram());
  hubNodeOtaBinSize = (size_t)len;

  WiFiClient* stream = binHttp.getStreamPtr();
  size_t downloaded = 0;
  unsigned long dlStart = millis();
  unsigned long lastMqttLoop = millis();

  while (binHttp.connected() && downloaded < (size_t)len && (millis() - dlStart < 90000UL)) {
    size_t avail = stream->available();
    if (avail > 0) {
      size_t toRead = avail;
      if (toRead > (size_t)len - downloaded) toRead = (size_t)len - downloaded;
      int r = stream->read(hubNodeOtaBinBuffer + downloaded, toRead);
      if (r > 0) {
        downloaded += (size_t)r;
        dlStart = millis();
        int dlPct = (int)(((unsigned long long)downloaded * 100ULL) / (size_t)len);
        if (dlPct > 100) dlPct = 100;
        mqttPublishNodeOtaStatus(targetNode, "downloading_hub", (uint8_t)dlPct, hubNodeOtaVersion.c_str(), "", "downloading", (uint32_t)downloaded, (uint32_t)len, false);
      }
    } else {
      delay(5);
      yield();
    }
    if (millis() - lastMqttLoop > 500) {
      lastMqttLoop = millis();
      mqttClient.loop();
    }
  }
  binHttp.end();
  binClient.stop();
  otaResumeBleIfPaused(blePaused);

  if (downloaded != (size_t)len) {
    Serial.printf("[Hub-Node-OTA] Download truncated: %u / %u bytes\n", downloaded, len);
    endHubNodeOta(false, "download_truncated");
    return false;
  }

  MD5Builder md5b;
  md5b.begin();
  const size_t kMd5Chunk = 16384;
  size_t md5Off = 0;
  while (md5Off < hubNodeOtaBinSize) {
    size_t remaining = hubNodeOtaBinSize - md5Off;
    uint16_t chunk = (uint16_t)min(kMd5Chunk, remaining);
    md5b.add(hubNodeOtaBinBuffer + md5Off, chunk);
    md5Off += chunk;
  }
  md5b.calculate();
  String calcMd5 = md5b.toString();
  strncpy(hubNodeOtaBinMd5, calcMd5.c_str(), sizeof(hubNodeOtaBinMd5) - 1);
  hubNodeOtaBinMd5[sizeof(hubNodeOtaBinMd5) - 1] = '\0';

  if (expectedMd5.length() > 0 && !expectedMd5.equalsIgnoreCase(calcMd5)) {
    char md5Detail[192];
    snprintf(md5Detail, sizeof(md5Detail),
             "expected=%s, actual=%s, bytes=%u/%d",
             expectedMd5.c_str(), calcMd5.c_str(), (unsigned)downloaded, len);
    Serial.printf("[Hub-Node-OTA] MD5 mismatch: %s\n", md5Detail);
    endHubNodeOta(false, "md5_mismatch", md5Detail);
    return false;
  }

  Serial.printf("[Hub-Node-OTA] Download OK: %u bytes, MD5=%s\n", hubNodeOtaBinSize, hubNodeOtaBinMd5);

  // 3. Choose LAN STA transfer when both Hub and target Node have non-zero local STA IPs; else fallback to SoftAP
  bool hubStaReady = (WiFi.status() == WL_CONNECTED && (uint32_t)WiFi.localIP() != 0);
  bool nodeStaReady = (effStaIp != 0);
  bool useLanSta = (hubStaReady && nodeStaReady);

  MeshOtaRequestPayload req;
  memset(&req, 0, sizeof(req));
  req.otaId = hubNodeOtaId;
  strncpy(req.imageKey, imgKey.c_str(), sizeof(req.imageKey) - 1);
  req.port = 80;
  strncpy(req.path, "/ota/node.bin", sizeof(req.path) - 1);
  req.fileSize = (uint32_t)hubNodeOtaBinSize;
  strncpy(req.md5, hubNodeOtaBinMd5, sizeof(req.md5) - 1);
  strncpy(req.expectedVersion, hubNodeOtaVersion.c_str(), sizeof(req.expectedVersion) - 1);

  if (useLanSta) {
    hubNodeOtaUsedSta = true;
    hubTempApPassword = "";
    req.apSsid[0] = '\0';
    req.apPass[0] = '\0';
    uint8_t staCh = WiFi.channel();
    req.channel = (staCh >= 1 && staCh <= 13) ? staCh : hubChannel;
    IPAddress hubStaIp = WiFi.localIP();
    req.hubIp = (uint32_t)hubStaIp;
    Serial.printf("[Hub-Node-OTA] Using LAN STA transfer: http://%s:%u%s (target node=%u, nodeIp=%s)\n",
                  hubStaIp.toString().c_str(), (unsigned)req.port, req.path,
                  (unsigned)targetNode, IPAddress(effStaIp).toString().c_str());
    otaTracePush("start n=%u id=%lu STA ch=%u hub=%s nip=%s sz=%u md5=%.8s",
                 (unsigned)targetNode, (unsigned long)hubNodeOtaId,
                 (unsigned)req.channel, hubStaIp.toString().c_str(),
                 IPAddress(effStaIp).toString().c_str(),
                 (unsigned)req.fileSize, req.md5);
  } else {
    hubNodeOtaUsedSta = false;
    hubTempApPassword = generateRandomApPass();
    if (!WiFi.softAP(getRoleAPName().c_str(), hubTempApPassword.c_str(), hubChannel, 0, 4)) {
      otaTracePush("softap start FAIL ch=%u", (unsigned)hubChannel);
      Serial.println("[Hub-Node-OTA] Failed to start temporary SoftAP");
      endHubNodeOta(false, "softap_start_failed");
      return false;
    }
    delay(400);
    Serial.printf("[Hub-Node-OTA] Temporary SoftAP active: SSID='%s', pass='%s', ch=%d\n",
                  getRoleAPName().c_str(), hubTempApPassword.c_str(), hubChannel);
    strncpy(req.apSsid, getRoleAPName().c_str(), sizeof(req.apSsid) - 1);
    strncpy(req.apPass, hubTempApPassword.c_str(), sizeof(req.apPass) - 1);
    req.channel = hubChannel;
    IPAddress apIp = WiFi.softAPIP();
    req.hubIp = (uint32_t)apIp;
    otaTracePush("start n=%u id=%lu SoftAP ch=%u hub=%s nip=%s sz=%u md5=%.8s",
                 (unsigned)targetNode, (unsigned long)hubNodeOtaId,
                 (unsigned)req.channel, apIp.toString().c_str(),
                 IPAddress(effStaIp).toString().c_str(),
                 (unsigned)req.fileSize, req.md5);
  }

  // 4. Send initial OTA_REQUEST via ESP-NOW; retries continue in handleHubNodeOtaLoop() every 500 ms up to 6 attempts
  hubNodeOtaLastReq = req;
  hubNodeOtaConfirmed = false;
  hubNodeOtaLastProgressMs = millis();
  hubNodeOtaStartMs = millis();
  hubNodeOtaBytesSent = 0;

  bool txOk = sendMeshOtaRequest(targetNode, req, hubNodeOtaHasTargetMac ? hubNodeOtaTargetMac : nullptr);
  hubNodeOtaReqAttempts = 1;
  hubNodeOtaLastReqTxMs = millis();
  otaTracePush("tx req %u/6 ok=%d id=%lu %s",
               (unsigned)hubNodeOtaReqAttempts, txOk ? 1 : 0,
               (unsigned long)req.otaId, useLanSta ? "STA" : "SoftAP");
  Serial.printf("[Hub-Node-OTA] OTA_REQUEST attempt %u/6 tx=%d (mode=%s, ch=%u, node=%u)\n",
                (unsigned)hubNodeOtaReqAttempts, txOk ? 1 : 0,
                useLanSta ? "STA" : "SoftAP", (unsigned)req.channel, (unsigned)targetNode);

  mqttPublishNodeOtaStatus(targetNode, "connecting", 0, hubNodeOtaVersion.c_str(), "", "ap_transfer", 0, (uint32_t)hubNodeOtaBinSize, true);
  return true;
}

inline void handleHubNodeOtaLoop() {
  if (!hubNodeOtaActive) return;

  unsigned long now = millis();

  if (hubNodeOtaStatusPending) {
    hubNodeOtaStatusPending = false;
    uint8_t st = hubNodeOtaLastReportedState;
    uint8_t pct = hubNodeOtaLastReportedPercent;
    uint8_t errCode = hubNodeOtaLastReportedError;
    uint8_t srcCode = hubNodeOtaLastReportedSource;
    const char* errMsg = hubNodeOtaLastReportedMsg;
    if (srcCode == OTA_SRC_DIRECT) hubNodeOtaLastSource = "direct";
    else hubNodeOtaLastSource = "mesh";
    if (hubNodeOtaLastReportedVer[0] != '\0') {
      hubNodeOtaVersion = String(hubNodeOtaLastReportedVer);
    }

    unsigned long evNow = millis();
    bool firstConfirm = !hubNodeOtaConfirmed;
    hubNodeOtaConfirmed = true;
    hubNodeOtaLastProgressMs = evNow;
    uint32_t sentNow = (uint32_t)hubNodeOtaBytesSent;
    uint32_t totBytes = (uint32_t)hubNodeOtaBinSize;
    if (sentNow == 0 && totBytes > 0 && pct > 0) {
      sentNow = (uint32_t)(((uint64_t)totBytes * pct) / 100ULL);
    }

    if (st == OTA_NODE_ST_DIRECT_TRY) {
      hubNodeOtaDirectAccepted = true;
      hubNodeOtaModeDirectWait = true;
      hubNodeOtaLastSource = "direct";
      if (firstConfirm) hubNodeOtaStartMs = evNow;
      mqttPublishNodeOtaStatus(hubNodeOtaTargetNode, "downloading", 0, hubNodeOtaVersion.c_str(), "", "downloading", 0, 0, true, "direct_checking");
      return;
    } else if (st == OTA_NODE_ST_DIRECT_FAIL) {
      String reason = (errMsg && strlen(errMsg) > 0) ? String(errMsg) : String("direct_fail");
      if (!hubNodeOtaForceDirect) {
        uint8_t fbNode = hubNodeOtaTargetNode;
        String fbCmdId = hubNodeOtaCmdId;
        bool fbHasMac = hubNodeOtaHasTargetMac;
        uint8_t fbMac[6];
        if (fbHasMac) memcpy(fbMac, hubNodeOtaTargetMac, 6);
        Serial.printf("[Hub-Node-OTA] Direct OTA failed (%s); falling back to ESP-NOW mesh for node=%u\n",
                      reason.c_str(), (unsigned)fbNode);
        hubNodeOtaActive = false;
        hubNodeOtaModeDirectWait = false;
        hubNodeOtaForceDirect = false;
        hubNodeOtaDirectAccepted = false;
        startHubNodeOtaMesh(fbNode, fbCmdId, fbHasMac ? fbMac : nullptr);
        return;
      }
      mqttPublishNodeOtaStatus(hubNodeOtaTargetNode, "error", pct, hubNodeOtaVersion.c_str(), reason.c_str(), "error", 0, 0, true);
      endHubNodeOta(false, reason.c_str());
      return;
    } else if (st == OTA_NODE_ST_ACCEPTED) {
      if (firstConfirm) hubNodeOtaStartMs = evNow;
      hubNodeOtaLastProgressMs = evNow;
      mqttPublishNodeOtaStatus(hubNodeOtaTargetNode, "accepted", 0, hubNodeOtaVersion.c_str(), "", "ap_transfer", 0, totBytes, true);
    } else if (st == OTA_NODE_ST_CONNECTING) {
      if (firstConfirm) hubNodeOtaStartMs = evNow;
      hubNodeOtaLastProgressMs = evNow;
      mqttPublishNodeOtaStatus(hubNodeOtaTargetNode, "node_connecting", 0, hubNodeOtaVersion.c_str(), "", "ap_transfer", 0, totBytes, true);
    } else if (st == OTA_NODE_ST_DOWNLOADING) {
      bool transferDone = (totBytes > 0 && sentNow >= totBytes);
      mqttPublishNodeOtaStatus(
        hubNodeOtaTargetNode,
        "downloading",
        pct,
        hubNodeOtaVersion.c_str(),
        "",
        hubNodeOtaLastSource == "direct" ? "downloading" : (transferDone ? "node_flashing" : "ap_transfer"),
        sentNow > 0 ? sentNow : (uint32_t)(((uint64_t)totBytes * pct) / 100ULL),
        totBytes,
        false
      );
    } else if (st == OTA_NODE_ST_VERIFYING) {
      mqttPublishNodeOtaStatus(hubNodeOtaTargetNode, "verifying", 100, hubNodeOtaVersion.c_str(), "", "node_flashing", totBytes, totBytes, true);
    } else if (st == OTA_NODE_ST_REBOOTING) {
      mqttPublishNodeOtaStatus(hubNodeOtaTargetNode, "rebooting", 100, hubNodeOtaVersion.c_str(), "", "rebooting", totBytes, totBytes, true);
      hubNodeOtaRebootWaitStartMs = evNow;
    } else if (st == OTA_NODE_ST_OK) {
      mqttPublishNodeOtaStatus(hubNodeOtaTargetNode, "ok", 100, hubNodeOtaVersion.c_str(), "", "done", totBytes, totBytes, true);
      endHubNodeOta(true);
      return;
    } else if (st == OTA_NODE_ST_ERROR) {
      String err = (errMsg && strlen(errMsg) > 0) ? String(errMsg) : ("node_err_" + String(errCode));
      if (err == "node_ap_connect_failed" && hubNodeOtaUsedSta && !hubNodeOtaFallbackDone) {
        hubNodeOtaFallbackDone = true;
        hubNodeOtaUsedSta = false;
        hubNodeOtaConfirmed = false;
        hubNodeOtaReqAttempts = 0;
        hubNodeOtaLastReqTxMs = 0;
        hubNodeOtaStatusPending = false;
        hubNodeOtaBytesSent = 0;

        hubTempApPassword = generateRandomApPass();
        if (!WiFi.softAP(getRoleAPName().c_str(), hubTempApPassword.c_str(), hubChannel, 0, 4)) {
          otaTracePush("fb STA->SoftAP softap=FAIL ch=%u", (unsigned)hubChannel);
          Serial.println("[Hub-Node-OTA] Fallback SoftAP start failed");
          endHubNodeOta(false, "softap_start_failed");
          return;
        }
        delay(400);

        uint32_t oldOtaId = hubNodeOtaId;
        uint32_t newOtaId = (uint32_t)random(100000, 999999);
        while (newOtaId == oldOtaId) {
          newOtaId = (uint32_t)random(100000, 999999);
        }
        hubNodeOtaId = newOtaId;

        MeshOtaRequestPayload req;
        memset(&req, 0, sizeof(req));
        req.otaId = hubNodeOtaId;
        strncpy(req.imageKey, hubNodeOtaLastReq.imageKey, sizeof(req.imageKey) - 1);
        strncpy(req.apSsid, getRoleAPName().c_str(), sizeof(req.apSsid) - 1);
        strncpy(req.apPass, hubTempApPassword.c_str(), sizeof(req.apPass) - 1);
        req.channel = hubChannel;
        req.hubIp = (uint32_t)WiFi.softAPIP();
        req.port = 80;
        strncpy(req.path, "/ota/node.bin", sizeof(req.path) - 1);
        req.fileSize = hubNodeOtaLastReq.fileSize;
        strncpy(req.md5, hubNodeOtaLastReq.md5, sizeof(req.md5) - 1);
        strncpy(req.expectedVersion, hubNodeOtaLastReq.expectedVersion, sizeof(req.expectedVersion) - 1);
        memcpy(req.targetMac, hubNodeOtaLastReq.targetMac, 6);
        hubNodeOtaLastReq = req;

        unsigned long fbNow = millis();
        hubNodeOtaStartMs = fbNow;
        hubNodeOtaLastProgressMs = fbNow;
        hubNodeOtaRebootWaitStartMs = 0;
        hubNodeOtaFallbackSendAtMs = fbNow + 2500UL;

        otaTracePush("fb STA->SoftAP %lu->%lu ok=1 ip=%s ch=%u wait=2500ms",
                     (unsigned long)oldOtaId, (unsigned long)hubNodeOtaId,
                     WiFi.softAPIP().toString().c_str(), (unsigned)hubChannel);
        Serial.printf("[Hub-Node-OTA] Legacy node rejected empty STA SSID (node_ap_connect_failed); retrying via SoftAP '%s' ch=%d\n",
                      getRoleAPName().c_str(), hubChannel);
        mqttPublishNodeOtaStatus(hubNodeOtaTargetNode, "connecting", 0, hubNodeOtaVersion.c_str(), "", "ap_transfer", 0, totBytes, true);
        return;
      }
      mqttPublishNodeOtaStatus(hubNodeOtaTargetNode, "error", pct, hubNodeOtaVersion.c_str(), err.c_str(), "error", sentNow, totBytes, true);
      endHubNodeOta(false, err.c_str());
      return;
    }
  }

  // Non-blocking delay before first fallback OTA_REQUEST so a rebooting legacy Node can come up and catch MSG_HEARTBEAT
  if (hubNodeOtaFallbackSendAtMs != 0) {
    if ((long)(now - hubNodeOtaFallbackSendAtMs) < 0) {
      return;
    }
    hubNodeOtaFallbackSendAtMs = 0;
    unsigned long fbSendNow = millis();
    hubNodeOtaStartMs = fbSendNow;
    hubNodeOtaLastProgressMs = fbSendNow;
    hubNodeOtaRebootWaitStartMs = 0;

    MeshHeartbeatPayload hb;
    fillHubHeartbeatPayload(hb, fbSendNow);
    sendMeshPacket(MSG_HEARTBEAT, 0, MESH_MAX_TTL, &hb, sizeof(hb));
    delay(40);

    bool txOk = sendMeshOtaRequest(hubNodeOtaTargetNode, hubNodeOtaLastReq, hubNodeOtaHasTargetMac ? hubNodeOtaTargetMac : nullptr);
    unsigned long txDoneNow = millis();
    hubNodeOtaReqAttempts = 1;
    hubNodeOtaLastReqTxMs = txDoneNow;
    if (!hubNodeOtaConfirmed) {
      hubNodeOtaStartMs = txDoneNow;
      hubNodeOtaLastProgressMs = txDoneNow;
    }
    otaTracePush("tx req %u/6 ok=%d id=%lu SoftAP",
                 (unsigned)hubNodeOtaReqAttempts, txOk ? 1 : 0,
                 (unsigned long)hubNodeOtaLastReq.otaId);
    Serial.printf("[Hub-Node-OTA] Fallback OTA_REQUEST attempt %u/6 tx=%d (SoftAP ch=%u, node=%u)\n",
                  (unsigned)hubNodeOtaReqAttempts, txOk ? 1 : 0,
                  (unsigned)hubNodeOtaLastReq.channel, (unsigned)hubNodeOtaTargetNode);
  }

  // Direct Wi-Fi Node OTA wait/retry handler (does not download app.bin on Hub unless fallback is needed)
  if (hubNodeOtaModeDirectWait) {
    if (!hubNodeOtaDirectAccepted && hubNodeOtaDirectAttempts < 3 &&
        (now >= hubNodeOtaLastDirectTxMs) && (now - hubNodeOtaLastDirectTxMs >= 700UL)) {
      bool txOk = sendMeshOtaDirectCmd(hubNodeOtaTargetNode, hubNodeOtaLastDirectCmd,
                                       hubNodeOtaHasTargetMac ? hubNodeOtaTargetMac : nullptr);
      hubNodeOtaDirectAttempts++;
      hubNodeOtaLastDirectTxMs = millis();
      otaTracePush("tx direct %u/3 ok=%d id=%lu", (unsigned)hubNodeOtaDirectAttempts,
                   txOk ? 1 : 0, (unsigned long)hubNodeOtaId);
    }
    unsigned long dNow = millis();
    if (!hubNodeOtaDirectAccepted && (dNow >= hubNodeOtaStartMs) && (dNow - hubNodeOtaStartMs >= 10000UL)) {
      if (!hubNodeOtaForceDirect) {
        uint8_t fbNode = hubNodeOtaTargetNode;
        String fbCmdId = hubNodeOtaCmdId;
        bool fbHasMac = hubNodeOtaHasTargetMac;
        uint8_t fbMac[6];
        if (fbHasMac) memcpy(fbMac, hubNodeOtaTargetMac, 6);
        Serial.printf("[Hub-Node-OTA] Node=%u did not answer direct trigger (legacy?); falling back to ESP-NOW mesh\n",
                      (unsigned)fbNode);
        hubNodeOtaActive = false;
        hubNodeOtaModeDirectWait = false;
        hubNodeOtaDirectAccepted = false;
        startHubNodeOtaMesh(fbNode, fbCmdId, fbHasMac ? fbMac : nullptr);
        return;
      }
      mqttPublishNodeOtaStatus(hubNodeOtaTargetNode, "error", 0, "", "direct_ota_no_response", "error", 0, 0, true);
      endHubNodeOta(false, "direct_ota_no_response");
      return;
    }
    if ((dNow >= hubNodeOtaLastProgressMs) && (dNow - hubNodeOtaLastProgressMs > 180000UL)) {
      endHubNodeOta(false, "direct_ota_timeout");
      return;
    }
    return;
  }

  // Retry broadcast OTA_REQUEST every 500 ms (up to 6 attempts) until Node confirms receipt
  if (!hubNodeOtaConfirmed && hubNodeOtaReqAttempts < 6 &&
      (now >= hubNodeOtaLastReqTxMs) && (now - hubNodeOtaLastReqTxMs >= 500UL)) {
    if (hubNodeOtaFallbackDone && hubNodeOtaReqAttempts == 3) {
      MeshHeartbeatPayload hb;
      fillHubHeartbeatPayload(hb, millis());
      sendMeshPacket(MSG_HEARTBEAT, 0, MESH_MAX_TTL, &hb, sizeof(hb));
      delay(40);
    }
    bool txOk = sendMeshOtaRequest(hubNodeOtaTargetNode, hubNodeOtaLastReq, hubNodeOtaHasTargetMac ? hubNodeOtaTargetMac : nullptr);
    hubNodeOtaReqAttempts++;
    hubNodeOtaLastReqTxMs = millis();
    otaTracePush("tx req %u/6 ok=%d id=%lu %s",
                 (unsigned)hubNodeOtaReqAttempts, txOk ? 1 : 0,
                 (unsigned long)hubNodeOtaLastReq.otaId,
                 hubNodeOtaUsedSta ? "STA" : "SoftAP");
    Serial.printf("[Hub-Node-OTA] OTA_REQUEST attempt %u/6 tx=%d (node=%u)\n",
                  (unsigned)hubNodeOtaReqAttempts, txOk ? 1 : 0, (unsigned)hubNodeOtaTargetNode);
  }

  // Re-sample millis() after any delay()/callback so unsigned subtraction never underflows
  unsigned long curNow = millis();
  unsigned long dtStart = (curNow >= hubNodeOtaStartMs) ? (curNow - hubNodeOtaStartMs) : 0UL;
  unsigned long dtProg = (curNow >= hubNodeOtaLastProgressMs) ? (curNow - hubNodeOtaLastProgressMs) : 0UL;

  // 1. Total timeout: 10 min
  if ((curNow >= hubNodeOtaStartMs) && (curNow - hubNodeOtaStartMs > 600000UL)) {
    otaTracePush("timeout total dtS=%lu dtP=%lu st=%s", dtStart, dtProg, hubNodeOtaStateStr.c_str());
    Serial.printf("[Hub-Node-OTA] Total timeout (10 min, dtS=%lu, dtP=%lu, st=%s)\n",
                  dtStart, dtProg, hubNodeOtaStateStr.c_str());
    endHubNodeOta(false, "node_ota_timeout");
    return;
  }

  // 2. Reboot wait check: 3 min
  // Also recover if s=4 (REBOOTING) was lost in ESP-NOW broadcast while node was verifying/rebooting
  bool canVerifyVersionOnline =
    (hubNodeOtaRebootWaitStartMs > 0) ||
    (hubNodeOtaStateStr == "verifying" && hubNodeOtaBytesSent > 0 && hubNodeOtaBytesSent >= hubNodeOtaBinSize);
  if (canVerifyVersionOnline) {
    if (hubNodes != nullptr && hubNodeOtaTargetNode >= 1 && hubNodeOtaTargetNode <= MESH_MAX_NODES) {
      if (isHubNodeBoardOnline(hubNodeOtaTargetNode - 1)) {
        String liveVer, liveKey;
        getHubNodeEffectiveFwInfo(hubNodeOtaTargetNode - 1, liveVer, liveKey);
        if (hubNodeOtaVersion.length() > 0 && liveVer == hubNodeOtaVersion) {
          Serial.printf("[Hub-Node-OTA] Node %d returned with target version %s! OTA SUCCESS\n",
                        hubNodeOtaTargetNode, liveVer.c_str());
          mqttPublishNodeOtaStatus(hubNodeOtaTargetNode, "ok", 100, hubNodeOtaVersion.c_str(), "", "done", (uint32_t)hubNodeOtaBinSize, (uint32_t)hubNodeOtaBinSize, true);
          endHubNodeOta(true);
          return;
        }
      }
    }
    if (hubNodeOtaRebootWaitStartMs > 0 && (curNow >= hubNodeOtaRebootWaitStartMs) && (curNow - hubNodeOtaRebootWaitStartMs > 180000UL)) {
      unsigned long dtRbt = curNow - hubNodeOtaRebootWaitStartMs;
      otaTracePush("timeout reboot dtR=%lu dtS=%lu dtP=%lu st=%s",
                   dtRbt, dtStart, dtProg, hubNodeOtaStateStr.c_str());
      Serial.printf("[Hub-Node-OTA] Node reboot timeout (3 min, dtR=%lu, dtS=%lu, dtP=%lu, st=%s)\n",
                    dtRbt, dtStart, dtProg, hubNodeOtaStateStr.c_str());
      endHubNodeOta(false, "node_ota_timeout");
      return;
    }
    if (hubNodeOtaRebootWaitStartMs > 0) return;
  }

  // 3. Node did not answer in 20s (node_connecting / accepted clear this via hubNodeOtaConfirmed)
  if (!hubNodeOtaConfirmed && hubNodeOtaPercent == 0 &&
      (hubNodeOtaStateStr == "connecting" || hubNodeOtaStateStr == "downloading_hub")) {
    if ((curNow >= hubNodeOtaStartMs) && (curNow - hubNodeOtaStartMs > 20000UL)) {
      otaTracePush("timeout unreach dtS=%lu dtP=%lu st=%s", dtStart, dtProg, hubNodeOtaStateStr.c_str());
      Serial.printf("[Hub-Node-OTA] Node did not respond within 20s (dtS=%lu, dtP=%lu, st=%s)\n",
                    dtStart, dtProg, hubNodeOtaStateStr.c_str());
      endHubNodeOta(false, "node_unreachable");
      return;
    }
  }

  // 4. No progress for 60s
  if ((curNow >= hubNodeOtaLastProgressMs) && (curNow - hubNodeOtaLastProgressMs > 60000UL)) {
    otaTracePush("timeout noprog dtS=%lu dtP=%lu st=%s", dtStart, dtProg, hubNodeOtaStateStr.c_str());
    Serial.printf("[Hub-Node-OTA] No progress for 60s (dtS=%lu, dtP=%lu, st=%s)\n",
                  dtStart, dtProg, hubNodeOtaStateStr.c_str());
    endHubNodeOta(false, "node_ota_timeout");
    return;
  }
}

inline void mqttStartCmdSubProbe() {
  if (!mqttClient.connected()) return;
  uint32_t rnd = esp_random();
  snprintf(mqttCmdSubProbeId, sizeof(mqttCmdSubProbeId), "%08lx", (unsigned long)rnd);
  mqttCmdSubProbeMatched = false;
  mqttCmdSubProbePending = true;
  mqttCmdSubProbeSentMs = millis();
  mqttCmdSubLastProbeMs = mqttCmdSubProbeSentMs;
  String probePayload = String("{\"probe\":\"") + mqttCmdSubProbeId + "\"}";
  bool pubOk = mqttClient.publish(mqttTopic("cmd").c_str(), probePayload.c_str(), false);
  if (!pubOk) {
    mqttCmdSubProbePending = false;
    mqttCmdSubProbeDone = true;
    mqttCmdSubscribed = false;
    diagLogEvent(DIAG_EVT_MQTT, DIAG_LVL_WARN, "MQTT cmd probe publish failed");
    Serial.printf("[MQTT] Cmd sub probe publish failed (ACL %s)\n", mqttCmdSubAclRule().c_str());
  }
}

inline void onMqttMessage(char* topic, byte* payload, unsigned int length) {
  String t = String(topic);
  if (t != mqttTopic("cmd")) return;
  if (length == 0 || length > 3072) return;

  char* buf = (char*)malloc(length + 1);
  if (!buf) return;
  memcpy(buf, payload, length);
  buf[length] = '\0';

  // Intercept self-check probe packets immediately: never execute or audit them
  if (length <= 96 && strstr(buf, "\"probe\"") != nullptr) {
    StaticJsonDocument<128> probeDoc;
    if (!deserializeJson(probeDoc, buf) && probeDoc.containsKey("probe")) {
      const char* pid = probeDoc["probe"] | "";
      if (mqttCmdSubProbePending && mqttCmdSubProbeId[0] != '\0' && strcmp(pid, mqttCmdSubProbeId) == 0) {
        mqttCmdSubProbeMatched = true;
      }
      free(buf);
      return;
    }
  }

  mqttPendingCmdPayload = String(buf);
  free(buf);
  mqttPendingCmd = true;
}

inline void processPendingMqttCommand() {
  if (!mqttPendingCmd) return;
  mqttPendingCmd = false;
  String raw = mqttPendingCmdPayload;
  mqttPendingCmdPayload = "";

  PSRAM_JSON_DOC(doc, 3072);
  if (deserializeJson(doc, raw)) {
    Serial.println("[MQTT] Invalid JSON in /cmd");
    mqttPublishCmdResult("", "unknown", 0, false, false, "invalid_json");
    return;
  }

  // Defensive guard: never execute or audit probe packets
  if (doc.containsKey("probe")) {
    return;
  }

  String cmdId = doc.containsKey("id") ? doc["id"].as<String>() : "";
  cmdId.trim();

  if (cmdId.length() > 0 && isMqttCmdDuplicate(cmdId)) {
    Serial.printf("[MQTT] Duplicate cmd ignored: id=%s\n", cmdId.c_str());
    return;
  }

  auto checkControlEnvelope = [&](const char* cmdName, int nodeNum) -> bool {
    if (cmdId.length() == 0) {
      mqttPublishCmdResult("", cmdName, nodeNum, false, false, "missing_id");
      return false;
    }
    if (!doc.containsKey("ts")) {
      mqttPublishCmdResult(cmdId, cmdName, nodeNum, false, false, "missing_ts");
      return false;
    }
    time_t nowSec = time(nullptr);
    if (nowSec < NTP_MIN_VALID_EPOCH) {
      mqttPublishCmdResult(cmdId, cmdName, nodeNum, false, false, "clock_not_synced");
      return false;
    }
    long long tsVal = doc["ts"].as<long long>();
    if (tsVal > 10000000000LL) tsVal /= 1000LL;
    long age = (long)((long long)nowSec - tsVal);
    if (age > MQTT_CMD_MAX_AGE_SEC) {
      rememberMqttCmdId(cmdId);
      mqttPublishCmdResult(cmdId, cmdName, nodeNum, false, false, "expired");
      return false;
    }
    return true;
  };

  if (doc.containsKey("ota") && (String(doc["ota"].as<const char*>()) == "update" || String(doc["ota"].as<const char*>()) == "rollback")) {
    bool isRollback = (String(doc["ota"].as<const char*>()) == "rollback");
    if (!checkControlEnvelope("ota", 0)) return;
    rememberMqttCmdId(cmdId);
    if (!mqttAllowOta) {
      otaStatusRollback = isRollback;
      otaSetUnifiedState("hub", 1, "error", 0, 0, 0, "disabled", FW_VERSION);
      mqttPublishOtaStatus("error", "disabled");
      mqttPublishCmdResult(cmdId, "ota", 0, false, false, "disabled");
      return;
    }
    mqttPublishAudit(cmdId, isRollback ? "ota_rollback" : "ota", 0, true, false, "started");
    mqttOtaIsRollback = isRollback;
    mqttOtaRequested = true;
    return;
  }

  int n = doc["node"] | 0;

  if (doc.containsKey("ota") && (String(doc["ota"].as<const char*>()) == "node" || String(doc["ota"].as<const char*>()) == "node_direct")) {
    bool isRollback = (doc["rollback"] | false);
    if (!checkControlEnvelope("ota_node", n)) return;
    rememberMqttCmdId(cmdId);
    if (!mqttAllowOta) {
      hubNodeOtaTargetNode = (uint8_t)n;
      hubNodeOtaStateStr = "error";
      hubNodeOtaError = "disabled";
      hubNodeOtaRollback = isRollback;
      otaStatusRollback = isRollback;
      hubNodeOtaErrorAtMs = millis();
      otaSetUnifiedState("node", (uint8_t)n, "error", 0, 0, 0, "disabled");
      mqttOtaState = "error";
      mqttOtaMessage = "disabled";
      mqttPublishUnifiedOtaStatus(true);
      mqttPublishCmdResult(cmdId, "ota_node", n, false, false, "disabled");
      return;
    }
    uint8_t targetMac[6] = {0};
    bool hasMac = false;
    if (doc.containsKey("mac")) {
      String macRaw = doc["mac"].as<String>();
      macRaw.trim();
      hasMac = parseMacAddress(macRaw.c_str(), targetMac);
    }
    bool forceDirect = !isRollback && ((String(doc["ota"].as<const char*>()) == "node_direct") ||
                       (doc["forceDirect"] | false) ||
                       (doc["force_direct"] | false));
    bool forceMesh = isRollback || (doc.containsKey("source") && String(doc["source"].as<const char*>()) == "mesh");
    startHubNodeOta((uint8_t)n, cmdId, hasMac ? targetMac : nullptr, forceDirect, forceMesh, isRollback);
    return;
  }

  if (doc.containsKey("cmd") && String(doc["cmd"].as<const char*>()) == "set_node_direct_ota") {
    if (!checkControlEnvelope("set_node_direct_ota", 0)) return;
    rememberMqttCmdId(cmdId);
    if (!doc.containsKey("enabled")) {
      mqttPublishCmdResult(cmdId, "set_node_direct_ota", 0, false, false, "missing_enabled");
      return;
    }
    bool en = doc["enabled"].as<bool>();
    saveMqttConfig(mqttEnabled, mqttHost, mqttPort, mqttUser, mqttPass, false,
                   mqttPrefix, mqttAllowMosfet, mqttAllowOta, mqttAllowEeprom,
                   false, "", true, en);
    mqttPublishState();
    mqttPublishCmdResult(cmdId, "set_node_direct_ota", 0, true, true, "");
    return;
  }

  if (doc.containsKey("cmd") && String(doc["cmd"].as<const char*>()) == "clear_ota") {
    if (!checkControlEnvelope("clear_ota", n)) return;
    rememberMqttCmdId(cmdId);
    bool cleared = clearHubOtaErrorState();
    mqttPublishCmdResult(cmdId, "clear_ota", n, cleared, cleared, cleared ? "" : "ota_in_progress");
    return;
  }

  if (doc.containsKey("cmd") && String(doc["cmd"].as<const char*>()) == "clear_audit") {
    if (!checkControlEnvelope("clear_audit", 0)) return;
    rememberMqttCmdId(cmdId);
    mqttAuditHead = 0;
    mqttAuditCount = 0;
    memset(mqttAuditBuf, 0, sizeof(mqttAuditBuf));
    Serial.println("[AUDIT] Cleared via MQTT command");
    if (mqttClient.connected()) {
      mqttClient.publish(mqttTopic("audit").c_str(), "[]", true);
      PSRAM_JSON_DOC(resDoc, 256);
      resDoc["id"] = cmdId;
      resDoc["cmd"] = "clear_audit";
      resDoc["node"] = 0;
      resDoc["ok"] = true;
      resDoc["verified"] = true;
      resDoc["error"] = "";
      String out;
      serializeJson(resDoc, out);
      mqttClient.publish(mqttTopic("result").c_str(), out.c_str(), false);
    }
    return;
  }

  if (doc.containsKey("cmd") && String(doc["cmd"].as<const char*>()) == "get_ota_trace") {
    if (!checkControlEnvelope("get_ota_trace", n)) return;
    rememberMqttCmdId(cmdId);
    if (mqttClient.connected()) {
      PSRAM_JSON_DOC(resDoc, 2560);
      resDoc["id"] = cmdId;
      resDoc["cmd"] = "get_ota_trace";
      resDoc["node"] = hubNodeOtaTargetNode;
      resDoc["ok"] = true;
      resDoc["verified"] = true;
      resDoc["error"] = "";
      resDoc["active"] = hubNodeOtaActive;
      resDoc["state"] = hubNodeOtaStateStr;
      resDoc["otaId"] = hubNodeOtaId;
      otaTraceAttachJson(resDoc, 1536);
      String out;
      serializeJson(resDoc, out);
      mqttClient.publish(mqttTopic("result").c_str(), out.c_str(), false);
    }
    return;
  }

  if (doc.containsKey("cmd") && String(doc["cmd"].as<const char*>()) == "reboot_node") {
    if (!checkControlEnvelope("reboot_node", n)) return;
    rememberMqttCmdId(cmdId);
    uint8_t targetMac[6] = {0};
    bool hasMac = false;
    if (doc.containsKey("mac")) {
      String macRaw = doc["mac"].as<String>();
      macRaw.trim();
      hasMac = parseMacAddress(macRaw.c_str(), targetMac);
    }
    if (!hasMac && (n < 1 || n > MESH_MAX_NODES)) {
      mqttPublishCmdResult(cmdId, "reboot_node", n, false, false, "invalid_node");
      return;
    }
    MeshHeartbeatPayload hb;
    fillHubHeartbeatPayload(hb, millis());
    sendMeshPacket(MSG_HEARTBEAT, 0, MESH_MAX_TTL, &hb, sizeof(hb));
    delay(40);
    bool txOk = sendMeshNodeReboot((uint8_t)n, 1, hasMac ? targetMac : nullptr);
    otaTracePush("tx reboot n=%u byMac=%d ok=%d", (unsigned)n, hasMac ? 1 : 0, txOk ? 1 : 0);
    Serial.printf("[Hub] Sent MSG_NODE_REBOOT to node=%d byMac=%d ok=%d\n", n, hasMac ? 1 : 0, txOk ? 1 : 0);
    mqttPublishCmdResult(cmdId, "reboot_node", n, txOk, false, txOk ? "reboot_sent" : "espnow_tx_failed");
    return;
  }

  if (doc.containsKey("cmd") && String(doc["cmd"].as<const char*>()) == "bind_device") {
    if (!checkControlEnvelope("bind_device", 0)) return;
    rememberMqttCmdId(cmdId);
    String macRaw = doc.containsKey("mac") ? doc["mac"].as<String>() : "";
    macRaw.trim();
    uint8_t targetMac[6];
    if (!parseMacAddress(macRaw.c_str(), targetMac)) {
      mqttPublishCmdResult(cmdId, "bind_device", 0, false, false, "invalid_mac");
      return;
    }
    bool wasBound = isHubDeviceMacBound(targetMac);
    bindHubDeviceMac(targetMac);

    sendHubHeartbeatDual(millis(), true);
    delay(40);

    bool acked = false;
    uint8_t ackStatus = 255;
    bool txOk = sendMeshHubBind(0, targetMac, true, acked, ackStatus);
    if (acked && ackStatus == 2) {
      if (!wasBound) unbindHubDeviceMac(targetMac);
      mqttPublishCmdResult(cmdId, "bind_device", 0, false, true, "node_bound_to_other_hub");
      mqttPublishState();
      return;
    }
    bool verified = acked && (ackStatus == 0);
    mqttPublishCmdResult(cmdId, "bind_device", 0, txOk, verified,
                         verified ? "bound" : (txOk ? "bound_local_unacked" : "espnow_tx_failed"));
    mqttPublishState();
    return;
  }

  if (doc.containsKey("cmd") && String(doc["cmd"].as<const char*>()) == "unbind_device") {
    if (!checkControlEnvelope("unbind_device", 0)) return;
    rememberMqttCmdId(cmdId);
    String macRaw = doc.containsKey("mac") ? doc["mac"].as<String>() : "";
    macRaw.trim();
    uint8_t targetMac[6];
    if (!parseMacAddress(macRaw.c_str(), targetMac)) {
      mqttPublishCmdResult(cmdId, "unbind_device", 0, false, false, "invalid_mac");
      return;
    }
    bool acked = false;
    uint8_t ackStatus = 255;
    sendMeshHubBind(0, targetMac, false, acked, ackStatus);
    unbindHubDeviceMac(targetMac);
    bool verified = acked && (ackStatus == 0);
    mqttPublishCmdResult(cmdId, "unbind_device", 0, true, verified,
                         verified ? "unbound" : "unbound_local_unacked");
    mqttPublishState();
    return;
  }

  if (doc.containsKey("cmd") && String(doc["cmd"].as<const char*>()) == "bind_node") {
    if (!checkControlEnvelope("bind_node", n)) return;
    rememberMqttCmdId(cmdId);
    String macRaw = doc.containsKey("mac") ? doc["mac"].as<String>() : "";
    macRaw.trim();
    uint8_t targetMac[6];
    if (!parseMacAddress(macRaw.c_str(), targetMac)) {
      mqttPublishCmdResult(cmdId, "bind_node", n, false, false, "invalid_mac");
      return;
    }
    bool wasBound = isHubDeviceMacBound(targetMac);
    bindHubDeviceMac(targetMac);

    sendHubHeartbeatDual(millis(), true);
    delay(40);

    bool acked = false;
    uint8_t ackStatus = 255;
    bool txOk = sendMeshHubBind((uint8_t)n, targetMac, true, acked, ackStatus);
    if (acked && ackStatus == 2) {
      if (!wasBound) unbindHubDeviceMac(targetMac);
      mqttPublishCmdResult(cmdId, "bind_node", n, false, true, "node_bound_to_other_hub");
      mqttPublishState();
      return;
    }
    bool verified = acked && (ackStatus == 0);
    mqttPublishCmdResult(cmdId, "bind_node", n, txOk, verified,
                         verified ? "bound" : (txOk ? "bound_local_unacked" : "espnow_tx_failed"));
    mqttPublishState();
    return;
  }

  if (doc.containsKey("cmd") && String(doc["cmd"].as<const char*>()) == "unbind_node") {
    if (!checkControlEnvelope("unbind_node", n)) return;
    rememberMqttCmdId(cmdId);
    if (n < 1 || n > MESH_MAX_NODES) {
      mqttPublishCmdResult(cmdId, "unbind_node", n, false, false, "invalid_node");
      return;
    }
    bool hasMac = false;
    uint8_t oldMac[6] = {0};
    if (hubNodes) {
      if (hubNodes[n - 1].hasOwnerMac) { memcpy(oldMac, hubNodes[n - 1].ownerMac, 6); hasMac = true; }
      else if (hubNodes[n - 1].hasBoundMac) { memcpy(oldMac, hubNodes[n - 1].boundMac, 6); hasMac = true; }
    }
    bool acked = false;
    uint8_t ackStatus = 255;
    if (hasMac) {
      sendMeshHubBind((uint8_t)n, oldMac, false, acked, ackStatus);
      unbindHubDeviceMac(oldMac);
    }
    unbindHubNodeMac((uint8_t)n);
    forgetHubNode((uint8_t)n);
    bool verified = acked && (ackStatus == 0);
    mqttPublishCmdResult(cmdId, "unbind_node", n, true, verified,
                         verified ? "unbound" : (hasMac ? "unbound_local_unacked" : "not_bound"));
    mqttPublishState();
    return;
  }

  if (doc.containsKey("cmd") && String(doc["cmd"].as<const char*>()) == "forget_node") {
    if (!checkControlEnvelope("forget_node", n)) return;
    rememberMqttCmdId(cmdId);
    if (n < 1 || n > MESH_MAX_NODES) {
      mqttPublishCmdResult(cmdId, "forget_node", n, false, false, "invalid_node");
      return;
    }
    bool hasMac = false;
    uint8_t oldMac[6] = {0};
    if (hubNodes) {
      if (hubNodes[n - 1].hasOwnerMac) { memcpy(oldMac, hubNodes[n - 1].ownerMac, 6); hasMac = true; }
      else if (hubNodes[n - 1].hasBoundMac) { memcpy(oldMac, hubNodes[n - 1].boundMac, 6); hasMac = true; }
    }
    bool acked = false;
    uint8_t ackStatus = 255;
    if (hasMac) {
      sendMeshHubBind((uint8_t)n, oldMac, false, acked, ackStatus);
      unbindHubDeviceMac(oldMac);
    }
    unbindHubNodeMac((uint8_t)n);
    forgetHubNode((uint8_t)n);
    bool verified = !hasMac || (acked && (ackStatus == 0));
    mqttPublishCmdResult(cmdId, "forget_node", n, true, verified,
                         verified ? "forgotten" : "forgotten_local_unacked");
    mqttPublishState();
    return;
  }

  bool isMosfet = doc.containsKey("mosfet") || (doc.containsKey("node") && doc.containsKey("mask"));
  if (isMosfet) {
    if (!checkControlEnvelope("mosfet", n)) return;
    rememberMqttCmdId(cmdId);
    if (!mqttAllowMosfet) {
      mqttPublishCmdResult(cmdId, "mosfet", n, false, false, "disabled");
      return;
    }
    if (n < 1 || n > MESH_MAX_NODES) {
      mqttPublishCmdResult(cmdId, "mosfet", n, false, false, "invalid_node");
      return;
    }
    int mask = -1;
    if (doc.containsKey("mosfet") && doc["mosfet"].is<JsonObjectConst>() && doc["mosfet"].containsKey("mask")) {
      mask = doc["mosfet"]["mask"].as<int>();
    } else if (doc.containsKey("mask")) {
      mask = doc["mask"].as<int>();
    }
    if (mask < 0 || mask > 3) {
      mqttPublishCmdResult(cmdId, "mosfet", n, false, false, "invalid_mask");
      return;
    }

    MosfetExecResult mres;
    memset(&mres, 0, sizeof(mres));
    bool ok = false;

    if (n == 1 && hubLocalBatEnabled) {
      if (!bmsSlots[0].connected) {
        mqttPublishCmdResult(cmdId, "mosfet", n, false, false, "bms_not_connected");
        return;
      }
      ok = controlMOSFET((uint8_t)mask, 0, nullptr, &mres);
      if (hubNodes != nullptr) {
        hubNodes[0].fetStatus = mres.fetStatus;
        hubNodes[0].protectionStatus = mres.protectionStatus;
        hubNodes[0].lastSeenMs = millis();
      }
    } else {
      if (hubNodes == nullptr || !isHubNodeOnline(n - 1)) {
        mqttPublishCmdResult(cmdId, "mosfet", n, false, false, "node_offline");
        return;
      }
      if (!hubNodes[n - 1].bmsConnected) {
        mqttPublishCmdResult(cmdId, "mosfet", n, false, false, "bms_not_connected");
        return;
      }
      ok = sendMeshMosfetAndWait((uint8_t)n, (uint8_t)mask, mres);
    }

    uint8_t expectedFet = (~((uint8_t)mask)) & 0x03;
    bool confirmedOk = ok && (mres.code == MOSFET_RES_OK) && ((mres.fetStatus & 0x03) == expectedFet);

    mqttPublishState();

    if (!confirmedOk) {
      String errCode = "node_error";
      switch (mres.code) {
        case MOSFET_RES_NO_BMS:
          errCode = "bms_not_connected";
          break;
        case MOSFET_RES_NO_RESP:
          errCode = "no_response";
          break;
        case MOSFET_RES_REJECTED:
          errCode = "bms_rejected:0x" + String(mres.bmsStatus, HEX);
          break;
        case MOSFET_RES_NOT_SWITCHED:
        case MOSFET_RES_OK:
          errCode = "not_switched:0x" + String(mres.protectionStatus, HEX);
          break;
        case MOSFET_RES_RATE_LIMIT:
          errCode = "rate_limit:" + String(mres.waitSec > 0 ? mres.waitSec : 1);
          break;
        case MOSFET_RES_RADIO_BUSY:
          errCode = "radio_busy";
          break;
        case MOSFET_RES_NODE_OFFLINE:
          errCode = "node_offline";
          break;
        case MOSFET_RES_TIMEOUT:
          errCode = "espnow_timeout";
          break;
        case MOSFET_RES_INVALID:
        default:
          errCode = "invalid_mask";
          break;
      }
      mqttPublishCmdResult(cmdId, "mosfet", n, false, false, errCode);
      return;
    }

    mqttPublishCmdResult(cmdId, "mosfet", n, true, true, "");
    return;
  }

  if (doc.containsKey("eeprom")) {
    String action = doc["eeprom"].as<String>();
    if (action == "write") {
      if (!checkControlEnvelope("eeprom_write", n)) return;
    }
    rememberMqttCmdId(cmdId);
    const char* cmdType = (action == "write") ? "eeprom_write" : "eeprom_read";
    if (n < 1 || n > MESH_MAX_NODES) {
      mqttPublishCmdResult(cmdId, cmdType, n, false, false, "invalid_node");
      return;
    }
    if (n == 1 && hubLocalBatEnabled) {
      if (!bmsSlots[0].connected) {
        mqttPublishCmdResult(cmdId, cmdType, n, false, false, "bms_disconnected");
        return;
      }
    } else {
      if (hubNodes == nullptr || (!hubNodes[n - 1].hasOwnerMac && !hubNodes[n - 1].hasBoundMac) || !isHubNodeOnline(n - 1)) {
        mqttPublishCmdResult(cmdId, cmdType, n, false, false, "node_offline");
        return;
      }
      if (!hubNodes[n - 1].bmsConnected) {
        mqttPublishCmdResult(cmdId, cmdType, n, false, false, "bms_disconnected");
        return;
      }
    }

    auto mapEepromErr = [](uint8_t st, const char* timeoutCode) -> String {
      if (st == 1) return "bms_disconnected";
      if (st == 2) return "factory_mode_failed";
      if (st == 3) return "write_failed_locked";
      if (st == 4) return "radio_unavailable";
      if (st == 5) return "node_offline";
      return timeoutCode;
    };

    if (action == "read") {
      Serial.printf("[EEPROM] Read request from MQTT, node %d\n", n);
      uint16_t regs[MESH_EEPROM_REGS] = {0};
      uint16_t errs[MESH_ERROR_CNTS] = {0};
      uint8_t status = 0;
      bool ok = (n == 1 && hubLocalBatEnabled)
        ? readLocalEeprom(0, 1, regs, errs, status)
        : sendMeshEepromReadAndWait((uint8_t)n, regs, errs, status);
      if (!ok) {
        mqttPublishCmdResult(cmdId, "eeprom_read", n, false, false, mapEepromErr(status, "espnow_timeout"));
        return;
      }
      if (n == 1 && hubLocalBatEnabled) {
        updateHubNodeEepromFromRegs(1, regs, ~0ULL);
      }
      StaticJsonDocument<2560> regsDoc;
      eepromRegsToJson(regs, errs, regsDoc);
      mqttPublishCmdResult(cmdId, "eeprom_read", n, true, true, "", &regsDoc);
      return;
    }

    if (action == "write") {
      if (!mqttAllowEeprom) {
        mqttPublishCmdResult(cmdId, "eeprom_write", n, false, false, "disabled");
        return;
      }
      unsigned long now = millis();
      if (mqttLastEepromWriteMs[n - 1] > 0 && (now - mqttLastEepromWriteMs[n - 1]) < MQTT_EEPROM_RATE_LIMIT_MS) {
        unsigned long waitSec = (MQTT_EEPROM_RATE_LIMIT_MS - (now - mqttLastEepromWriteMs[n - 1]) + 999UL) / 1000UL;
        String rlErr = "Rate limit exceeded, try again in " + String(waitSec) + " seconds";
        Serial.printf("[EEPROM] %s (node %d)\n", rlErr.c_str(), n);
        mqttPublishCmdResult(cmdId, "eeprom_write", n, false, false, rlErr);
        return;
      }
      if (!doc.containsKey("regs") || !doc["regs"].is<JsonObjectConst>()) {
        mqttPublishCmdResult(cmdId, "eeprom_write", n, false, false, "missing_regs");
        return;
      }

      StaticJsonDocument<2048> regsDoc;
      regsDoc.set(doc["regs"].as<JsonObjectConst>());

      // Normalize optional camelCase aliases to canonical JBD keys
      if (regsDoc.containsKey("covpMv") && !regsDoc.containsKey("covp")) {
        regsDoc["covp"] = regsDoc["covpMv"];
      }
      if (regsDoc.containsKey("cuvpMv") && !regsDoc.containsKey("cuvp")) {
        regsDoc["cuvp"] = regsDoc["cuvpMv"];
      }
      if (regsDoc.containsKey("chgOtMv") && !regsDoc.containsKey("chgot")) {
        regsDoc["chgot"] = regsDoc["chgOtMv"];
      }
      if (regsDoc.containsKey("chgOt") && !regsDoc.containsKey("chgot")) {
        regsDoc["chgot"] = regsDoc["chgOt"];
      }
      if (regsDoc.containsKey("dsgOtMv") && !regsDoc.containsKey("dsgot")) {
        regsDoc["dsgot"] = regsDoc["dsgOtMv"];
      }
      if (regsDoc.containsKey("dsgOt") && !regsDoc.containsKey("dsgot")) {
        regsDoc["dsgot"] = regsDoc["dsgOt"];
      }

      String regsJsonStr;
      serializeJson(regsDoc, regsJsonStr);
      Serial.printf("[EEPROM] Write request from MQTT, node %d, regs: %s\n", n, regsJsonStr.c_str());

      // Strict Hub-side safety validation before writing to BMS
      if (regsDoc.containsKey("covp")) {
        long v = regsDoc["covp"].as<long>();
        if (v < 2800 || v > 4350) {
          String err = "Validation failed: covpMv out of range";
          Serial.printf("[EEPROM] %s (%ld mV)\n", err.c_str(), v);
          mqttPublishCmdResult(cmdId, "eeprom_write", n, false, false, err);
          return;
        }
      }
      if (regsDoc.containsKey("cuvp")) {
        long v = regsDoc["cuvp"].as<long>();
        if (v < 2000 || v > 3000) {
          String err = "Validation failed: cuvpMv out of range";
          Serial.printf("[EEPROM] %s (%ld mV)\n", err.c_str(), v);
          mqttPublishCmdResult(cmdId, "eeprom_write", n, false, false, err);
          return;
        }
      }
      if (regsDoc.containsKey("chgot")) {
        float t = regsDoc["chgot"].as<float>();
        if (t < 0.0f || t > 80.0f) {
          String err = "Validation failed: chgOt out of range (0-80C)";
          Serial.printf("[EEPROM] %s (%.1f C)\n", err.c_str(), t);
          mqttPublishCmdResult(cmdId, "eeprom_write", n, false, false, err);
          return;
        }
      }
      if (regsDoc.containsKey("dsgot")) {
        float t = regsDoc["dsgot"].as<float>();
        if (t < -40.0f || t > 80.0f) {
          String err = "Validation failed: dsgOt out of range (-40..80C)";
          Serial.printf("[EEPROM] %s (%.1f C)\n", err.c_str(), t);
          mqttPublishCmdResult(cmdId, "eeprom_write", n, false, false, err);
          return;
        }
      }

      String valErr;
      if (!validateEepromJson(regsDoc, valErr)) {
        String err = String("Validation failed: ") + valErr;
        Serial.printf("[EEPROM] %s\n", err.c_str());
        mqttPublishCmdResult(cmdId, "eeprom_write", n, false, false, err);
        return;
      }

      // Read current values BEFORE writing (for oldValues and effective COVP > CUVP + 200 check)
      uint16_t curRegs[MESH_EEPROM_REGS] = {0};
      uint16_t curErrs[MESH_ERROR_CNTS] = {0};
      uint8_t rSt = 0;
      bool rOk = (n == 1 && hubLocalBatEnabled)
        ? readLocalEeprom(0, 1, curRegs, curErrs, rSt)
        : sendMeshEepromReadAndWait((uint8_t)n, curRegs, curErrs, rSt);
      if (!rOk) {
        mqttPublishCmdResult(cmdId, "eeprom_write", n, false, false, mapEepromErr(rSt, "pre_read_timeout"));
        return;
      }

      long effCovp = regsDoc.containsKey("covp") ? regsDoc["covp"].as<long>() : (long)curRegs[20];
      long effCuvp = regsDoc.containsKey("cuvp") ? regsDoc["cuvp"].as<long>() : (long)curRegs[22];
      if (effCovp <= effCuvp + 200L) {
        String err = "Validation failed: covpMv must be greater than cuvpMv + 200 mV";
        Serial.printf("[EEPROM] %s (covp=%ld cuvp=%ld)\n", err.c_str(), effCovp, effCuvp);
        mqttPublishCmdResult(cmdId, "eeprom_write", n, false, false, err);
        return;
      }

      uint16_t targetRegs[MESH_EEPROM_REGS];
      memcpy(targetRegs, curRegs, sizeof(curRegs));
      uint64_t writeMask = 0;
      jsonToEepromRegs(regsDoc, targetRegs, writeMask);
      if (writeMask == 0) {
        mqttPublishCmdResult(cmdId, "eeprom_write", n, false, false, "no_valid_regs");
        return;
      }

      StaticJsonDocument<2048> curJson;
      eepromRegsToJson(curRegs, curErrs, curJson);
      StaticJsonDocument<1024> oldValuesDoc;
      StaticJsonDocument<1024> reqValuesDoc;
      String auditParams = "";
      for (JsonPairConst kv : regsDoc.as<JsonObjectConst>()) {
        const char* k = kv.key().c_str();
        if (strcmp(k, "covpMv") == 0 || strcmp(k, "cuvpMv") == 0 ||
            strcmp(k, "chgOtMv") == 0 || strcmp(k, "chgOt") == 0 ||
            strcmp(k, "dsgOtMv") == 0 || strcmp(k, "dsgOt") == 0) {
          continue;
        }
        if (curJson.containsKey(k)) {
          oldValuesDoc[k] = curJson[k];
        }
        reqValuesDoc[k] = kv.value();
        if (auditParams.length() < 84) {
          String part = (auditParams.length() > 0 ? "," : "") + String(k) + ":";
          if (curJson.containsKey(k)) part += curJson[k].as<String>() + "->";
          part += kv.value().as<String>();
          if (auditParams.length() + part.length() <= 92) {
            auditParams += part;
          }
        }
      }

      Serial.println("[EEPROM] Validation passed, writing to BMS");
      mqttLastEepromWriteMs[n - 1] = millis();
      uint8_t wSt = 0;
      bool wOk = (n == 1 && hubLocalBatEnabled)
        ? writeLocalEeprom(0, 1, targetRegs, writeMask, wSt)
        : sendMeshEepromWriteAndWait((uint8_t)n, targetRegs, writeMask, wSt);
      if (!wOk) {
        mqttPublishCmdResult(cmdId, "eeprom_write", n, false, false, mapEepromErr(wSt, "espnow_timeout"),
                             nullptr, &oldValuesDoc, &reqValuesDoc, auditParams);
        return;
      }

      Serial.println("[EEPROM] Write successful, verifying...");
      delay(120);
      uint16_t verifyRegs[MESH_EEPROM_REGS] = {0};
      uint16_t verifyErrs[MESH_ERROR_CNTS] = {0};
      uint8_t vSt = 0;
      bool vOk = (n == 1 && hubLocalBatEnabled)
        ? readLocalEeprom(0, 1, verifyRegs, verifyErrs, vSt)
        : sendMeshEepromReadAndWait((uint8_t)n, verifyRegs, verifyErrs, vSt);
      if (!vOk) {
        Serial.println("[EEPROM] Verification failed (re-read error)");
        mqttPublishCmdResult(cmdId, "eeprom_write", n, false, false, "Verification failed",
                             nullptr, &oldValuesDoc, &reqValuesDoc, auditParams);
        return;
      }

      StaticJsonDocument<2048> verifyJson;
      eepromRegsToJson(verifyRegs, verifyErrs, verifyJson);
      StaticJsonDocument<1024> newValuesDoc;
      for (JsonPairConst kv : reqValuesDoc.as<JsonObjectConst>()) {
        const char* k = kv.key().c_str();
        if (verifyJson.containsKey(k)) {
          newValuesDoc[k] = verifyJson[k];
        } else {
          newValuesDoc[k] = kv.value();
        }
      }

      bool allMatch = true;
      for (int i = 0; i < MESH_EEPROM_REGS; i++) {
        if ((writeMask >> i) & 1ULL) {
          if (MESH_REG_ADDRS[i] == REG_MFG_DATE || MESH_REG_ADDRS[i] == REG_SERIAL_NUM) continue;
          if (verifyRegs[i] != targetRegs[i]) {
            Serial.printf("[MQTT] EEPROM verify mismatch reg[%d]=0x%02X: wrote=%u read=%u\n",
                          i, MESH_REG_ADDRS[i], targetRegs[i], verifyRegs[i]);
            allMatch = false;
          }
        }
      }
      if (allMatch) {
        Serial.println("[EEPROM] Verification passed");
        updateHubNodeEepromFromRegs((uint8_t)n, verifyRegs, ~0ULL);
        if (n == 1 && hubLocalBatEnabled) {
          bmsSlots[0].eepromPending = false;
        }
        mqttPublishCmdResult(cmdId, "eeprom_write", n, true, true, "",
                             nullptr, &oldValuesDoc, &newValuesDoc, auditParams);
      } else {
        Serial.println("[EEPROM] Verification failed");
        mqttPublishCmdResult(cmdId, "eeprom_write", n, false, false, "Verification failed",
                             nullptr, &oldValuesDoc, &newValuesDoc, auditParams);
      }
      return;
    }

    mqttPublishCmdResult(cmdId, "eeprom", n, false, false, "unknown_action");
    return;
  }

  rememberMqttCmdId(cmdId);
  mqttPublishCmdResult(cmdId, "unknown", n, false, false, "unknown_command");
}

inline void mqttReconnectNonBlocking() {
  unsigned long now = millis();
  if (now - lastMqttReconnectAttempt < 7000) return;
  lastMqttReconnectAttempt = now;
  diagMqttLastConnAttemptMs = now;

  if (!mqttClientConfigured) {
    uint16_t targetPort = mqttPort > 0 ? mqttPort : 8883;
    mqttTlsClient.setCACert(MQTT_AND_GITHUB_ROOT_CAS);
    mqttClient.setServer(mqttHost.c_str(), targetPort);
    mqttClient.setCallback(onMqttMessage);
    mqttClient.setBufferSize(24576);
    mqttClient.setSocketTimeout(5);
    mqttClientConfigured = true;
  }

  String clientId = getHardwareHubId();
  String willTopic = mqttTopic("presence");
  String willPayload = "{\"hubId\":\"" + clientId + "\",\"online\":false,\"status\":\"offline\"}";
  Serial.printf("[MQTT] Connecting to %s:%d as %s...\n", mqttHost.c_str(), mqttPort > 0 ? mqttPort : 8883, clientId.c_str());

  bool ok = mqttClient.connect(
    clientId.c_str(),
    mqttUser.length() > 0 ? mqttUser.c_str() : nullptr,
    mqttPass.length() > 0 ? mqttPass.c_str() : nullptr,
    willTopic.c_str(),
    1,
    true,
    willPayload.c_str()
  );

  static bool mqttEverConnected = false;
  if (ok) {
    mqttConnected = true;
    mqttLastState = 0;
    mqttLastTlsErr = 0;
    mqttLastTlsErrText = "";
    mqttLastError = "";
    if (mqttEverConnected) {
      diagMqttReconnectCount++;
    } else {
      mqttEverConnected = true;
    }
    diagLogEvent(DIAG_EVT_MQTT, DIAG_LVL_INFO, "MQTT connected");
    Serial.println("[MQTT] Connected (TLS verified)");
    bool presenceOk = mqttPublishPresence(true);
    if (presenceOk) diagMqttPubOk++; else diagMqttPubFail++;
    Serial.printf("[MQTT] Topics prefix=%s/hubs/%s (presence_ok=%d)\n", mqttPrefix.c_str(), clientId.c_str(), presenceOk ? 1 : 0);
    mqttResetCmdSubProbe();
    bool subOk = mqttClient.subscribe(mqttTopic("cmd").c_str());
    if (subOk) {
      mqttStartCmdSubProbe();
    } else {
      mqttCmdSubProbeDone = true;
      mqttCmdSubscribed = false;
      mqttCmdSubLastProbeMs = millis();
      diagLogEvent(DIAG_EVT_MQTT, DIAG_LVL_WARN, "MQTT cmd subscribe call failed");
      Serial.printf("[MQTT] Cmd subscribe FAILED: check subscribe ACL %s\n", mqttCmdSubAclRule().c_str());
    }
    mqttPublishOtaStatus(mqttOtaState.c_str(), mqttOtaMessage.length() > 0 ? mqttOtaMessage : "Ready");
    mqttPublishState();
    lastMqttPublishMs = millis();
    lastMqttHeartbeatMs = millis();
  } else {
    mqttConnected = false;
    int st = mqttClient.state();
    mqttLastState = st;

    char tlsBuf[128];
    tlsBuf[0] = '\0';
    int tlsErr = mqttTlsClient.lastError(tlsBuf, sizeof(tlsBuf));
    if (tlsErr != 0 && tlsBuf[0] == '\0') {
      mbedtls_strerror(tlsErr, tlsBuf, sizeof(tlsBuf));
    }
    mqttLastTlsErr = tlsErr;
    mqttLastTlsErrText = String(tlsBuf);

    time_t nowSec = time(nullptr);
    struct tm tmNow;
    gmtime_r(&nowSec, &tmNow);
    int year = tmNow.tm_year + 1900;
    bool ntpOk = (year >= 2025);

    String stDesc =
      (st == -4) ? "connection_timeout" :
      (st == -3) ? "connection_lost" :
      (st == -2) ? "network_or_tls_failed" :
      (st == -1) ? "disconnected" :
      (st == 1)  ? "bad_protocol" :
      (st == 2)  ? "bad_client_id" :
      (st == 3)  ? "broker_unavailable" :
      (st == 4)  ? "bad_credentials" :
      (st == 5)  ? "unauthorized_acl" : "unknown";

    mqttLastError = "MQTT state=" + String(st) + " (" + stDesc + ")"
                  + ", NTP=" + (ntpOk ? ("OK(" + String(year) + ")") : ("NOT_SYNCED(" + String((long)nowSec) + ")"));
    if (tlsErr != 0 || mqttLastTlsErrText.length() > 0) {
      mqttLastError += ", TLS=" + String(tlsErr) + " (" + mqttLastTlsErrText + ")";
    }
    if (st != diagLastMqttErrLoggedRc || diagLastMqttErrEvtMs == 0 || (now - diagLastMqttErrEvtMs >= 60000UL)) {
      diagLastMqttErrEvtMs = now;
      diagLastMqttErrLoggedRc = st;
      diagLogEventf(DIAG_EVT_MQTT, DIAG_LVL_ERR, "MQTT fail rc=%d tls=%d", st, tlsErr);
    }
    Serial.println("[MQTT] Connect failed: " + mqttLastError);
  }
}

inline void resetMqttConnection() {
  bool wasConn = mqttConnected || mqttClient.connected();
  if (mqttClient.connected()) {
    mqttPublishPresence(false);
    mqttClient.disconnect();
  }
  mqttConnected = false;
  mqttClientConfigured = false;
  mqttResetCmdSubProbe();
  lastMqttReconnectAttempt = 0;
  if (wasConn) {
    diagLogEvent(DIAG_EVT_MQTT, DIAG_LVL_WARN, "MQTT reset/disconnected");
  }
}

inline void handleMqttCloud() {
  if (!mqttEnabled || mqttHost.length() == 0 || mqttPrefix.length() == 0) {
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
  if (nowSec < NTP_MIN_VALID_EPOCH) {
    mqttLastError = "Waiting for NTP time sync (TLS)";
    return;
  }

  if (!mqttClient.connected()) {
    if (mqttConnected) {
      diagLogEventf(DIAG_EVT_MQTT, DIAG_LVL_WARN, "MQTT lost rc=%d", mqttClient.state());
    }
    mqttConnected = false;
    mqttResetCmdSubProbe();
    mqttReconnectNonBlocking();
    return;
  }

  mqttConnected = true;
  mqttClient.loop();

  if (mqttCmdSubProbeMatched) {
    mqttCmdSubProbeMatched = false;
    mqttCmdSubProbePending = false;
    bool changed = (!mqttCmdSubProbeDone || !mqttCmdSubscribed);
    mqttCmdSubProbeDone = true;
    mqttCmdSubscribed = true;
    mqttCmdSubLastProbeMs = millis();
    if (changed) {
      diagLogEvent(DIAG_EVT_MQTT, DIAG_LVL_INFO, "MQTT cmd sub OK");
      Serial.println("[MQTT] Cmd subscription self-check OK");
      mqttPublishState();
    }
  } else if (mqttCmdSubProbePending && (millis() - mqttCmdSubProbeSentMs >= MQTT_CMD_PROBE_TIMEOUT_MS)) {
    mqttCmdSubProbePending = false;
    bool changed = (!mqttCmdSubProbeDone || mqttCmdSubscribed);
    mqttCmdSubProbeDone = true;
    mqttCmdSubscribed = false;
    mqttCmdSubLastProbeMs = millis();
    if (changed) {
      diagLogEvent(DIAG_EVT_MQTT, DIAG_LVL_WARN, "MQTT cmd sub FAILED (ACL)");
      Serial.printf("[MQTT] Cmd subscription self-check FAILED: check ACL %s\n", mqttCmdSubAclRule().c_str());
      mqttPublishState();
    }
  }

  if (mqttPendingCmd) {
    processPendingMqttCommand();
    return;
  }

  if (mqttOtaRequested) {
    bool isRollback = mqttOtaIsRollback;
    mqttOtaRequested = false;
    mqttOtaIsRollback = false;
    performRemoteHubOta(isRollback);
    return;
  }

  handleHubNodeOtaLoop();

  // Relay autonomous 6-hour Node direct Wi-Fi OTA status updates to MQTT (credentials stay on Hub)
  if (hubNodeDirectOtaPending) {
    hubNodeDirectOtaPending = false;
    uint8_t dn = hubNodeDirectOtaNode;
    uint8_t ds = hubNodeDirectOtaState;
    uint8_t dp = hubNodeDirectOtaPercent;
    const char* dv = hubNodeDirectOtaVer;
    const char* dm = hubNodeDirectOtaMsg;
    const char* stStr = "idle";
    const char* resStr = "";
    if (ds == OTA_NODE_ST_DIRECT_TRY) stStr = "checking";
    else if (ds == OTA_NODE_ST_DOWNLOADING) stStr = "downloading";
    else if (ds == OTA_NODE_ST_VERIFYING) stStr = "verifying";
    else if (ds == OTA_NODE_ST_OK) { stStr = "ok"; resStr = "ok"; }
    else if (ds == OTA_NODE_ST_ERROR || ds == OTA_NODE_ST_DIRECT_FAIL) { stStr = "error"; resStr = "error"; }
    mqttPublishDirectNodeOtaTopic(dn, stStr, dp, "direct", resStr, dv, (ds == OTA_NODE_ST_ERROR || ds == OTA_NODE_ST_DIRECT_FAIL) ? dm : "");
  }

  unsigned long now = millis();
  if (!hubNodeOtaActive && !mqttOtaRequested &&
      (lastHubOtaAvailCheckMs == 0 ? (now >= 30000UL) : ((unsigned long)(now - lastHubOtaAvailCheckMs) >= HUB_OTA_AVAIL_INTERVAL_MS))) {
    lastHubOtaAvailCheckMs = now;
    hubCheckAndPublishOtaAvailable();
  }
  if (!mqttCmdSubProbePending && !hubNodeOtaActive && !mqttOtaRequested &&
      (mqttCmdSubLastProbeMs == 0 || (now - mqttCmdSubLastProbeMs >= MQTT_CMD_PROBE_INTERVAL_MS))) {
    mqttStartCmdSubProbe();
  }
  if (!hubNodeOtaActive && !mqttOtaRequested) {
    String lateVer, lateKey;
    if (hubNodeOtaErrorAtMs > 0 && hubNodeOtaError == "node_ota_timeout" &&
        hubNodes != nullptr && hubNodeOtaTargetNode >= 2 && hubNodeOtaTargetNode <= MESH_MAX_NODES &&
        hubNodeOtaVersion.length() > 0 && isHubNodeBoardOnline(hubNodeOtaTargetNode - 1) &&
        (getHubNodeEffectiveFwInfo(hubNodeOtaTargetNode - 1, lateVer, lateKey), lateVer == hubNodeOtaVersion)) {
      hubNodeOtaErrorAtMs = 0;
      otaTracePush("late online n=%u v=%s -> ok", (unsigned)hubNodeOtaTargetNode, hubNodeOtaVersion.c_str());
      diagLogEventf(DIAG_EVT_OTA, DIAG_LVL_INFO, "N%u OTA late ok v=%s", (unsigned)hubNodeOtaTargetNode, hubNodeOtaVersion.c_str());
      mqttPublishNodeOtaStatus(hubNodeOtaTargetNode, "ok", 100, hubNodeOtaVersion.c_str(), "", "done", otaStatusBytesTotal, otaStatusBytesTotal, true);
      otaSetUnifiedState("node", hubNodeOtaTargetNode, "done", 100, otaStatusBytesTotal, otaStatusBytesTotal, "", hubNodeOtaVersion.c_str());
      mqttOtaState = "success";
      mqttOtaMessage = "ok";
      mqttPublishUnifiedOtaStatus(true);
      mqttPublishState();
    }
    if (hubNodeOtaErrorAtMs > 0 && (now - hubNodeOtaErrorAtMs >= 60000UL)) {
      hubNodeOtaErrorAtMs = 0;
      hubNodeOtaRollback = false;
      otaStatusRollback = false;
      uint8_t errNode = hubNodeOtaTargetNode;
      mqttPublishNodeOtaStatus(errNode, "idle", 0, hubNodeOtaVersion.c_str(), "", "idle", 0, 0, true, "");
    }
    if (mqttHubOtaErrorAtMs > 0 && (now - mqttHubOtaErrorAtMs >= 60000UL)) {
      mqttHubOtaErrorAtMs = 0;
      otaStatusRollback = false;
      otaSetUnifiedState("hub", 1, "idle", 0, 0, 0, "");
      mqttOtaPercent = 0;
      mqttPublishOtaStatus("idle", "");
    }
  }

  if (now - lastMqttHeartbeatMs >= 10000UL) {
    lastMqttHeartbeatMs = now;
    if (mqttPublishPresence(true)) {
      diagMqttPubOk++;
    } else {
      diagMqttPubFail++;
      Serial.println("[MQTT] Heartbeat publish failed (/presence)");
    }
  }
  if (now - lastMqttPublishMs >= 5000UL) {
    lastMqttPublishMs = now;
    mqttPublishState();
  }
}

#else
// Non-Hub builds (Node / Repeater / C3): MQTT, TLS Root CAs, and HTTPUpdate stripped
inline bool mqttEnabled = false;
inline bool mqttConnected = false;
inline String mqttHost = "";
inline uint16_t mqttPort = 0;
inline String mqttUser = "";
inline String mqttPass = "";
inline String mqttPrefix = "";
inline String mqttAppUrl = "";
inline bool mqttAllowMosfet = false;
inline bool mqttAllowOta = false;
inline bool mqttAllowEeprom = false;
inline bool mqttAllowNodeDirectOta = true;
inline String mqttLastError = "";
inline bool mqttCmdSubProbePending = false;
inline bool mqttCmdSubProbeDone = false;
inline bool mqttCmdSubscribed = false;
inline String mqttCmdSubAclRule() { return "jbd/+/hubs/+/cmd"; }
inline String mqttOtaState = "idle";
inline String mqttOtaMessage = "";
inline uint8_t mqttOtaPercent = 0;

inline void loadMqttConfig() {}
inline void resetMqttConnection() {}
inline void handleMqttCloud() {}
inline void handleHubNodeOtaLoop() {}
inline void mqttPublishState() {}
inline void mqttPublishOtaStatus(const char* state, const String& msg) {
  mqttOtaState = String(state);
  mqttOtaMessage = msg;
}
inline void mqttPublishUnifiedOtaStatus(bool force) { (void)force; }
inline void mqttPublishNodeOtaStatus(uint8_t node, const char* state, uint8_t percent, const char* version, const char* error) {}
#endif
