// ota_direct.h — Direct HTTPS OTA update from GitHub for ESP32-S3 / ESP32-C3 Nodes
#pragma once

#include "GLOBAL_STATE.h"

#if defined(FW_ROLE_NODE)

#ifndef JBD_ROOT_CAS_DEFINED
#define JBD_ROOT_CAS_DEFINED
// Embedded Root CA Certificates (NO setInsecure!)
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

#pragma push_macro("Serial")
#undef Serial
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <Update.h>
#include <mbedtls/sha256.h>
#include <time.h>
#pragma pop_macro("Serial")

static const char* OTA_DIRECT_MANIFEST_URL =
  "https://raw.githubusercontent.com/Drovosek82/Jbd-gemini/firmware-bin/manifest.json";
static const unsigned long OTA_DIRECT_CHECK_INTERVAL_MS = 6UL * 3600UL * 1000UL; // 6 hours
static const unsigned long OTA_DIRECT_FAIL_COOLDOWN_MS  = 30UL * 60UL * 1000UL;  // 30 minutes
static const unsigned long OTA_DIRECT_INITIAL_DELAY_MS  = 60UL * 1000UL;         // wait 60s after boot

// OTA mode values stored in NVS ("ota_cfg" / "ota_mode"):
// 0 = auto (Wi-Fi direct when available, else ESP-NOW mesh fallback)
// 1 = direct-only (Wi-Fi direct only, never mesh)
// 2 = mesh-only (Hub ESP-NOW mesh only, legacy behavior)
// (otaMode is declared inline in GLOBAL_STATE.h so espnow_mesh.h can read it)
inline bool otaDirectNtpStarted = false;
inline unsigned long otaDirectLastCheckMs = 0;
inline unsigned long otaDirectLastFailMs = 0;
inline bool otaDirectBootDelayElapsed = false;
inline unsigned long otaDirectLastProbeMs = 0;
inline bool otaDirectProbeDoneForWifi = false;

inline volatile bool otaDirectPendingTrigger = false;
inline uint32_t otaDirectTriggerOtaId = 0;
inline uint8_t otaDirectTriggerReplyNodeId = 0;
inline char otaDirectTriggerExpectedVer[16] = {0};
inline bool otaDirectTriggerForce = false;

inline void loadOtaDirectConfig() {
  Preferences p;
  p.begin("ota_cfg", true);
  uint8_t m = p.getUChar("ota_mode", OTA_MODE_AUTO);
  p.end();
  if (m > OTA_MODE_MESH_ONLY) m = OTA_MODE_AUTO;
  otaMode = m;
  Serial.printf("[OTA-Direct] Loaded otaMode=%u (%s)\n",
                (unsigned)otaMode,
                otaMode == OTA_MODE_AUTO ? "auto" :
                (otaMode == OTA_MODE_DIRECT_ONLY ? "direct-only" : "mesh-only"));
}

inline bool saveOtaDirectConfig(uint8_t mode) {
  if (mode > OTA_MODE_MESH_ONLY) return false;
  Preferences p;
  p.begin("ota_cfg", false);
  p.putUChar("ota_mode", mode);
  p.end();
  otaMode = mode;
  Serial.printf("[OTA-Direct] Saved otaMode=%u\n", (unsigned)otaMode);
  return true;
}

inline bool otaDirectFailedRecently() {
  if (otaDirectLastFailMs == 0) return false;
  return (unsigned long)(millis() - otaDirectLastFailMs) < OTA_DIRECT_FAIL_COOLDOWN_MS;
}

inline bool otaDirectShouldRejectMeshOta(bool& outShouldTriggerDirect) {
  outShouldTriggerDirect = false;
  if (otaMode == OTA_MODE_MESH_ONLY) {
    return false;
  }
  if (otaMode == OTA_MODE_DIRECT_ONLY) {
    if (wifiConnected) outShouldTriggerDirect = true;
    return true;
  }
  // OTA_MODE_AUTO: prefer direct Wi-Fi OTA if connected and no recent failure (30 min)
  if (wifiConnected && !otaDirectFailedRecently()) {
    outShouldTriggerDirect = true;
    return true;
  }
  return false;
}

inline void otaDirectTrigger(uint32_t otaId, uint8_t replyNodeId, const char* expectedVer, bool force) {
  otaDirectTriggerOtaId = otaId;
  otaDirectTriggerReplyNodeId = replyNodeId;
  otaDirectTriggerForce = force;
  otaDirectTriggerExpectedVer[0] = '\0';
  if (expectedVer != nullptr && expectedVer[0] != '\0') {
    strncpy(otaDirectTriggerExpectedVer, expectedVer, sizeof(otaDirectTriggerExpectedVer) - 1);
    otaDirectTriggerExpectedVer[sizeof(otaDirectTriggerExpectedVer) - 1] = '\0';
  }
  otaDirectPendingTrigger = true;
}

// Strict HTTPS allowlist: GitHub raw firmware host only
inline bool otaDirectIsValidGithubUrl(const String& url) {
  if (!url.startsWith("https://raw.githubusercontent.com/")) return false;
  for (size_t i = 0; i < url.length(); i++) {
    char c = url.charAt(i);
    if (c == ' ' || c == '\t' || c == '\r' || c == '\n' || c == '"' || c == '\'') return false;
  }
  return true;
}

inline bool otaDirectIsValidSha256Hex(const String& s) {
  if (s.length() != 64) return false;
  for (size_t i = 0; i < 64; i++) {
    char c = s.charAt(i);
    bool isHex = (c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F');
    if (!isHex) return false;
  }
  return true;
}

inline String otaDirectAppendCacheBuster(const String& url) {
  time_t nowSec = time(nullptr);
  char tsBuf[28];
  if (nowSec > NTP_MIN_VALID_EPOCH) {
    snprintf(tsBuf, sizeof(tsBuf), "%lu%03lu", (unsigned long)nowSec, (unsigned long)(millis() % 1000UL));
  } else {
    snprintf(tsBuf, sizeof(tsBuf), "%lu", (unsigned long)millis());
  }
  return url + ((url.indexOf('?') >= 0) ? "&t=" : "?t=") + String(tsBuf);
}

inline int otaDirectCompareVersions(const String& a, const String& b) {
  int pa[3] = {0, 0, 0};
  int pb[3] = {0, 0, 0};
  auto parseVer = [](const String& v, int out[3]) {
    int start = 0;
    if (v.length() > 0 && (v.charAt(0) == 'v' || v.charAt(0) == 'V')) start = 1;
    int part = 0;
    int val = 0;
    for (int i = start; i < (int)v.length() && part < 3; i++) {
      char c = v.charAt(i);
      if (c >= '0' && c <= '9') {
        val = val * 10 + (c - '0');
      } else if (c == '.') {
        out[part++] = val;
        val = 0;
      } else {
        break;
      }
    }
    if (part < 3) out[part] = val;
  };
  parseVer(a, pa);
  parseVer(b, pb);
  for (int i = 0; i < 3; i++) {
    if (pa[i] != pb[i]) return pa[i] > pb[i] ? 1 : -1;
  }
  return 0;
}

inline bool otaDirectCheck(bool force, uint32_t otaId, uint8_t replyNodeId) {
  if (nodeOtaInProgress || pendingOtaReady) return false;
  if (!force && otaMode == OTA_MODE_MESH_ONLY) return false;
  if (force && otaMode == OTA_MODE_MESH_ONLY) {
    if (replyNodeId >= 1) {
      otaDirectSendStatus(replyNodeId, otaId, 8 /* DIRECT_FAIL */, 0, 1, FW_VERSION, "mesh_only");
    }
    return false;
  }

  uint8_t effReplyId = (replyNodeId >= 1 && replyNodeId <= MESH_MAX_NODES)
                         ? replyNodeId
                         : ((nodeId >= 2 && nodeId <= MESH_MAX_NODES) ? nodeId : 0);

  auto reportFail = [&](const char* msg, uint8_t pct = 0, const char* ver = "") {
    otaDirectLastFailMs = millis();
    Serial.printf("[OTA-Direct] Failed: %s\n", msg ? msg : "unknown");
    diagLogEventf(DIAG_EVT_OTA, DIAG_LVL_ERR, "OTA-D err:%s", msg ? msg : "err");
    if (effReplyId >= 1) {
      for (int i = 0; i < 2; i++) {
        otaDirectSendStatus(effReplyId, otaId, 8 /* DIRECT_FAIL */, pct, 2,
                            (ver && ver[0]) ? ver : FW_VERSION, msg ? msg : "direct_fail");
        delay(50);
        yield();
      }
    }
  };

  if (!wifiConnected) {
    otaDirectInternetKnown = false;
    otaDirectInternetOk = false;
    if (force) reportFail("no_wifi");
    return false;
  }

  if (!otaDirectNtpStarted) {
    configTime(0, 0, "pool.ntp.org", "time.google.com");
    otaDirectNtpStarted = true;
  }

  // Ensure clock is valid for strict TLS certificate validation
  time_t nowSec = time(nullptr);
  if (nowSec < NTP_MIN_VALID_EPOCH) {
    if (force) {
      unsigned long waitStart = millis();
      while (time(nullptr) < NTP_MIN_VALID_EPOCH && (millis() - waitStart) < 6000UL) {
        delay(200);
        yield();
      }
      nowSec = time(nullptr);
    }
    if (nowSec < NTP_MIN_VALID_EPOCH) {
      if (force) reportFail("ntp_timeout");
      return false;
    }
  }

  otaDirectLastCheckMs = millis();
  nodeOtaInProgress = true;
  Serial.println("[OTA-Direct] Checking GitHub...");

  if (effReplyId >= 1 && (force || otaId != 0)) {
    otaDirectSendStatus(effReplyId, otaId, 7 /* DIRECT_TRY */, 0, 0, FW_VERSION, "checking");
  }

  String manifestUrl = otaDirectAppendCacheBuster(String(OTA_DIRECT_MANIFEST_URL));
  if (!otaDirectIsValidGithubUrl(manifestUrl)) {
    nodeOtaInProgress = false;
    reportFail("bad_manifest_url");
    return false;
  }

  String body = "";
  {
    WiFiClientSecure client;
    client.setCACert(MQTT_AND_GITHUB_ROOT_CAS);
    HTTPClient http;
    http.setFollowRedirects(HTTPC_DISABLE_FOLLOW_REDIRECTS);
    http.setTimeout(10000);
    if (!http.begin(client, manifestUrl)) {
      http.end();
      client.stop();
      nodeOtaInProgress = false;
      reportFail("manifest_begin_fail");
      return false;
    }
    int code = http.GET();
    if (code != HTTP_CODE_OK) {
      http.end();
      client.stop();
      nodeOtaInProgress = false;
      char errBuf[32];
      snprintf(errBuf, sizeof(errBuf), "manifest_http_%d", code);
      otaDirectInternetKnown = true;
      otaDirectInternetOk = false;
      reportFail(errBuf);
      return false;
    }
    otaDirectInternetKnown = true;
    otaDirectInternetOk = true;
    body = http.getString();
    http.end();
    client.stop();
  }

  StaticJsonDocument<256> filter;
  filter[FW_IMAGE_KEY]["latest"]["version"] = true;
  filter[FW_IMAGE_KEY]["latest"]["appUrl"] = true;
  filter[FW_IMAGE_KEY]["latest"]["sizeApp"] = true;
  filter[FW_IMAGE_KEY]["latest"]["appSize"] = true;
  filter[FW_IMAGE_KEY]["latest"]["sha256App"] = true;
  filter[FW_IMAGE_KEY]["latest"]["appSha256"] = true;

  StaticJsonDocument<768> doc;
  DeserializationError jErr = deserializeJson(doc, body, DeserializationOption::Filter(filter));
  if (jErr) {
    nodeOtaInProgress = false;
    reportFail("manifest_json_err");
    return false;
  }

  String latestVer = doc[FW_IMAGE_KEY]["latest"]["version"] | "";
  String appUrl    = doc[FW_IMAGE_KEY]["latest"]["appUrl"] | "";
  String sha256Exp = doc[FW_IMAGE_KEY]["latest"]["sha256App"] |
                     (doc[FW_IMAGE_KEY]["latest"]["appSha256"] | "");
  uint32_t expectedSize = doc[FW_IMAGE_KEY]["latest"]["sizeApp"] |
                          (doc[FW_IMAGE_KEY]["latest"]["appSize"] | 0);
  latestVer.trim();
  appUrl.trim();
  sha256Exp.trim();
  sha256Exp.toLowerCase();

  if (latestVer.length() == 0) {
    nodeOtaInProgress = false;
    reportFail("manifest_missing_ver");
    return false;
  }

  if (otaDirectCompareVersions(latestVer, String(FW_VERSION)) <= 0) {
    Serial.printf("[OTA-Direct] Up to date (current=v%s, latest=v%s)\n", FW_VERSION, latestVer.c_str());
    nodeOtaInProgress = false;
    if (effReplyId >= 1 && (force || otaId != 0)) {
      otaDirectSendStatus(effReplyId, otaId, 5 /* OK */, 100, 0, FW_VERSION, "up_to_date");
    }
    return true;
  }

  if (!otaDirectIsValidGithubUrl(appUrl)) {
    nodeOtaInProgress = false;
    reportFail("bad_app_url", 0, latestVer.c_str());
    return false;
  }

  if (!otaDirectIsValidSha256Hex(sha256Exp)) {
    nodeOtaInProgress = false;
    reportFail("missing_sha256", 0, latestVer.c_str());
    return false;
  }

  String binUrl = otaDirectAppendCacheBuster(appUrl);
  Serial.printf("[OTA-Direct] New version v%s -> v%s (size=%u)\n",
                FW_VERSION, latestVer.c_str(), (unsigned)expectedSize);
  diagLogEventf(DIAG_EVT_OTA, DIAG_LVL_INFO, "OTA-D start v%s", latestVer.c_str());

  if (effReplyId >= 1) {
    otaDirectSendStatus(effReplyId, otaId, 2 /* DOWNLOADING */, 0, 0, latestVer.c_str(), "downloading");
  }

  WiFiClientSecure binClient;
  binClient.setCACert(MQTT_AND_GITHUB_ROOT_CAS);
  HTTPClient binHttp;
  binHttp.setFollowRedirects(HTTPC_DISABLE_FOLLOW_REDIRECTS);
  binHttp.setTimeout(15000);
  if (!binHttp.begin(binClient, binUrl)) {
    binHttp.end();
    binClient.stop();
    nodeOtaInProgress = false;
    reportFail("bin_begin_fail", 0, latestVer.c_str());
    return false;
  }

  int httpCode = binHttp.GET();
  if (httpCode != HTTP_CODE_OK) {
    binHttp.end();
    binClient.stop();
    nodeOtaInProgress = false;
    char errBuf[32];
    snprintf(errBuf, sizeof(errBuf), "bin_http_%d", httpCode);
    reportFail(errBuf, 0, latestVer.c_str());
    return false;
  }

  int contentLen = binHttp.getSize();
  uint32_t totalBytes = (contentLen > 0) ? (uint32_t)contentLen : expectedSize;
  if (totalBytes == 0 || totalBytes > 2097152UL) {
    binHttp.end();
    binClient.stop();
    nodeOtaInProgress = false;
    reportFail("invalid_bin_size", 0, latestVer.c_str());
    return false;
  }

  if (expectedSize > 0 && contentLen > 0 && (uint32_t)contentLen != expectedSize) {
    binHttp.end();
    binClient.stop();
    nodeOtaInProgress = false;
    reportFail("size_mismatch", 0, latestVer.c_str());
    return false;
  }

  if (!Update.begin(totalBytes, U_FLASH)) {
    binHttp.end();
    binClient.stop();
    nodeOtaInProgress = false;
    reportFail("update_begin_fail", 0, latestVer.c_str());
    return false;
  }

  mbedtls_sha256_context shaCtx;
  mbedtls_sha256_init(&shaCtx);
  mbedtls_sha256_starts(&shaCtx, 0);

  WiFiClient* stream = binHttp.getStreamPtr();
  uint8_t buf[1024];
  uint32_t written = 0;
  uint8_t lastReportedPct = 0;
  unsigned long lastRxMs = millis();
  bool dlFailed = false;
  const char* dlErr = "download_failed";

  while (written < totalBytes) {
    size_t avail = stream->available();
    if (avail > 0) {
      size_t toRead = avail;
      if (toRead > sizeof(buf)) toRead = sizeof(buf);
      if (written + toRead > totalBytes) toRead = totalBytes - written;
      int n = stream->readBytes(buf, toRead);
      if (n <= 0) {
        dlFailed = true;
        dlErr = "stream_read_err";
        break;
      }
      if (Update.write(buf, (size_t)n) != (size_t)n) {
        dlFailed = true;
        dlErr = "flash_write_err";
        break;
      }
      mbedtls_sha256_update(&shaCtx, buf, (size_t)n);
      written += (uint32_t)n;
      lastRxMs = millis();

      uint8_t pct = (uint8_t)((written * 100ULL) / totalBytes);
      if (pct >= lastReportedPct + 10 || (pct == 100 && lastReportedPct < 100)) {
        lastReportedPct = pct;
        Serial.printf("[OTA-Direct] Downloading %u%%...\n", (unsigned)pct);
        if (effReplyId >= 1) {
          otaDirectSendStatus(effReplyId, otaId, 2 /* DOWNLOADING */, pct, 0, latestVer.c_str(), "downloading");
        }
      }
    } else {
      if (!binHttp.connected() && written < totalBytes) {
        dlFailed = true;
        dlErr = "conn_closed";
        break;
      }
      if ((unsigned long)(millis() - lastRxMs) > 15000UL) {
        dlFailed = true;
        dlErr = "download_timeout";
        break;
      }
      delay(2);
      yield();
    }
  }

  binHttp.end();
  binClient.stop();

  uint8_t digest[32];
  mbedtls_sha256_finish(&shaCtx, digest);
  mbedtls_sha256_free(&shaCtx);

  if (dlFailed || written != totalBytes) {
    Update.abort();
    nodeOtaInProgress = false;
    reportFail(dlFailed ? dlErr : "incomplete_dl", lastReportedPct, latestVer.c_str());
    return false;
  }

  if (effReplyId >= 1) {
    otaDirectSendStatus(effReplyId, otaId, 3 /* VERIFYING */, 100, 0, latestVer.c_str(), "verifying");
  }

  char hexDigest[65];
  for (int i = 0; i < 32; i++) {
    snprintf(hexDigest + i * 2, 3, "%02x", digest[i]);
  }
  hexDigest[64] = '\0';

  if (strcmp(hexDigest, sha256Exp.c_str()) != 0) {
    Update.abort();
    nodeOtaInProgress = false;
    Serial.printf("[OTA-Direct] SHA256 mismatch! exp=%s got=%s\n", sha256Exp.c_str(), hexDigest);
    reportFail("sha256_mismatch", 100, latestVer.c_str());
    return false;
  }

  if (!Update.end(true)) {
    Update.abort();
    nodeOtaInProgress = false;
    reportFail("update_end_fail", 100, latestVer.c_str());
    return false;
  }

  otaDirectLastFailMs = 0;
  Serial.println("[OTA-Direct] Success, rebooting");
  diagLogEventf(DIAG_EVT_OTA, DIAG_LVL_INFO, "OTA-D ok v%s", latestVer.c_str());

  if (effReplyId >= 1) {
    for (int i = 0; i < 3; i++) {
      otaDirectSendStatus(effReplyId, otaId, 5 /* OK */, 100, 0, latestVer.c_str(), "ok");
      delay(60);
      yield();
    }
  }
  delay(400);
  ESP.restart();
  return true;
}

inline void otaDirectProbeGithub(unsigned long now) {
  if (!wifiConnected || nodeOtaInProgress || pendingOtaReady) return;
  const unsigned long PROBE_INTERVAL_MS = 5UL * 60UL * 1000UL;
  if (otaDirectProbeDoneForWifi && (unsigned long)(now - otaDirectLastProbeMs) < PROBE_INTERVAL_MS) return;
  if (!otaDirectProbeDoneForWifi && otaDirectLastProbeMs != 0 && (unsigned long)(now - otaDirectLastProbeMs) < 10000UL) return;

  otaDirectLastProbeMs = now;
  otaDirectProbeDoneForWifi = true;
  bool prevKnown = otaDirectInternetKnown;
  bool prevOk = otaDirectInternetOk;

  WiFiClient probe;
  probe.setTimeout(1500);
  bool ok = probe.connect("raw.githubusercontent.com", 443, 1500);
  if (ok) probe.stop();
  otaDirectInternetKnown = true;
  otaDirectInternetOk = ok;
  if (prevKnown != otaDirectInternetKnown || prevOk != otaDirectInternetOk) {
    nodeForceDeviceInfoNow = true;
    Serial.printf("[OTA-Direct] GitHub reachability: %s\n", ok ? "OK" : "UNREACHABLE");
  }
}

inline void handleOtaDirect() {
  if (nodeOtaInProgress || pendingOtaReady) return;

  if (otaDirectPendingTrigger) {
    otaDirectPendingTrigger = false;
    uint32_t id = otaDirectTriggerOtaId;
    uint8_t replyId = otaDirectTriggerReplyNodeId;
    bool force = otaDirectTriggerForce;
    otaDirectCheck(force, id, replyId);
    return;
  }

  if (!wifiConnected) {
    if (otaDirectInternetKnown || otaDirectInternetOk || otaDirectProbeDoneForWifi) {
      otaDirectInternetKnown = false;
      otaDirectInternetOk = false;
      otaDirectProbeDoneForWifi = false;
      otaDirectLastProbeMs = 0;
      nodeForceDeviceInfoNow = true;
    }
    return;
  }

  unsigned long now = millis();
  otaDirectProbeGithub(now);

  if (otaMode == OTA_MODE_MESH_ONLY) return;

  if (!otaDirectNtpStarted) {
    configTime(0, 0, "pool.ntp.org", "time.google.com");
    otaDirectNtpStarted = true;
  }
  if (!otaDirectBootDelayElapsed) {
    if (now >= OTA_DIRECT_INITIAL_DELAY_MS) {
      otaDirectBootDelayElapsed = true;
      otaDirectLastCheckMs = 0;
    } else {
      return;
    }
  }

  if (otaDirectLastCheckMs == 0 || (unsigned long)(now - otaDirectLastCheckMs) >= OTA_DIRECT_CHECK_INTERVAL_MS) {
    otaDirectCheck(false, 0, 0);
  }
}

#else
// Non-Node builds (Hub / Repeater)
inline void loadOtaDirectConfig() {}
inline bool saveOtaDirectConfig(uint8_t mode) { (void)mode; return false; }
inline bool otaDirectFailedRecently() { return false; }
inline bool otaDirectShouldRejectMeshOta(bool& outShouldTriggerDirect) { outShouldTriggerDirect = false; return false; }
inline void otaDirectTrigger(uint32_t otaId, uint8_t replyNodeId, const char* expectedVer, bool force) {
  (void)otaId; (void)replyNodeId; (void)expectedVer; (void)force;
}
inline bool otaDirectCheck(bool force, uint32_t otaId, uint8_t replyNodeId) {
  (void)force; (void)otaId; (void)replyNodeId; return false;
}
inline void handleOtaDirect() {}
#endif
