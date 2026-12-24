// config_backup.h — Redundant NVS Settings Backup with CRC32 & Brownout Guard
#pragma once

#include "GLOBAL_STATE.h"
#pragma push_macro("Serial")
#undef Serial
#include <Preferences.h>
#include <stddef.h>
#pragma pop_macro("Serial")

#define CFG_BACKUP_MAGIC     0x4A424B31UL // "JBK1"
#define CFG_BACKUP_VERSION   1

#define BAK_FLAG_WIFI        0x01
#define BAK_FLAG_MESH        0x02
#define BAK_FLAG_MQTT        0x04
#define BAK_FLAG_DISP        0x08
#define BAK_FLAG_TXPWR       0x10

#pragma pack(push, 1)
struct SettingsBackupBlob {
  uint32_t magic;
  uint16_t version;
  uint8_t  savedFlags;
  uint8_t  role;
  uint8_t  channel;
  uint8_t  nodeId;
  char     nodeName[24];

  uint8_t  wifiConfigured;
  uint8_t  wifiTxPowerMode;
  char     wifiSsid[33];
  char     wifiPass[65];

  uint8_t  mqttEnabled;
  uint16_t mqttPort;
  uint8_t  mqttAllowMosfet;
  uint8_t  mqttAllowOta;
  uint8_t  mqttAllowEeprom;
  char     mqttHost[128];
  char     mqttUser[64];
  char     mqttPass[64];
  char     mqttPrefix[96];
  char     mqttAppUrl[128];

  uint8_t  dispEnabled;
  int8_t   dispSclk;
  int8_t   dispMosi;
  int8_t   dispMiso;
  int8_t   dispDc;
  int8_t   dispCs;
  int8_t   dispRst;
  int8_t   dispBl;
  uint8_t  dispRot;
  uint8_t  dispInvert;

  uint32_t crc32; // Must remain last field
};
#pragma pack(pop)

inline bool _bakDeferredPrimaryWrite = false;
inline SettingsBackupBlob _bakPendingPrimaryBlob;

inline uint32_t _calcBackupCrc(const SettingsBackupBlob& b) {
  return diagCalcCrc32(&b, offsetof(SettingsBackupBlob, crc32));
}

inline bool _writePrimaryDomainsFromBlob(const SettingsBackupBlob& b, bool writeMesh, bool writeWifi, bool writeTxPwr, bool writeMqtt, bool writeDisp) {
  if (!diagIsPowerStableForNvs()) return false;
  bool ok = true;

  if (writeMesh) {
    Preferences p;
    if (p.begin("mesh_cfg", false)) {
      p.putUChar("role", DEFAULT_DEVICE_ROLE);
      p.putUChar("node_id", nodeId);
      p.putString("node_name", nodeName);
      p.putUChar("channel", hubChannel);
      p.end();
    } else {
      ok = false;
    }
  }

  if (writeWifi || writeTxPwr) {
    Preferences p;
    if (p.begin("bms_app", false)) {
      if (writeWifi) {
        if (wifiConfigured && wifiSSID.length() > 0) {
          p.putString("ssid", wifiSSID);
          if (wifiPassword.length() > 0) p.putString("pass", wifiPassword);
          else p.remove("pass");
        }
      }
      if (writeTxPwr) {
        p.putUChar("tx_pwr", wifiTxPowerMode);
      }
      p.end();
    } else {
      ok = false;
    }
  }

#if defined(FW_ROLE_HUB) && !defined(BOARD_C3)
  if (writeMqtt) {
    Preferences p;
    if (p.begin("mqtt_cfg", false)) {
      p.putBool("enabled", mqttEnabled);
      p.putString("host", mqttHost);
      p.putUShort("port", mqttPort);
      p.putString("user", mqttUser);
      if (mqttPass.length() > 0) p.putString("pass", mqttPass);
      else p.remove("pass");
      p.putString("prefix", mqttPrefix);
      p.putBool("allow_mos", mqttAllowMosfet);
      p.putBool("allow_ota", mqttAllowOta);
      p.putBool("allow_eep", mqttAllowEeprom);
      if (mqttAppUrl.length() > 0) p.putString("app_url", mqttAppUrl);
      p.end();
    } else {
      ok = false;
    }
  }
#else
  (void)writeMqtt;
#endif

  if (writeDisp) {
    Preferences p;
    if (p.begin("disp_cfg", false)) {
      p.putBool("enabled", displayConfig.enabled);
      p.putChar("sclk", displayConfig.sclk);
      p.putChar("mosi", displayConfig.mosi);
      p.putChar("miso", displayConfig.miso);
      p.putChar("dc", displayConfig.dc);
      p.putChar("cs", displayConfig.cs);
      p.putChar("rst", displayConfig.rst);
      p.putChar("bl", displayConfig.bl);
      p.putUChar("rot", displayConfig.rot & 0x03);
      p.putBool("inv", displayConfig.invert);
      p.putUChar("boot_fail", displayConfig.bootFail);
      p.putBool("safe_warn", displayConfig.safeWarn);
      p.end();
    } else {
      ok = false;
    }
  }

  (void)b;
  return ok;
}

inline void _populateBackupBlob(SettingsBackupBlob& b) {
  memset(&b, 0, sizeof(b));
  b.magic = CFG_BACKUP_MAGIC;
  b.version = CFG_BACKUP_VERSION;

  uint8_t flags = 0;
  {
    Preferences p;
    if (p.begin("mesh_cfg", true)) {
      if (p.isKey("channel") || p.isKey("node_id") || p.isKey("role")) flags |= BAK_FLAG_MESH;
      p.end();
    }
  }
  {
    Preferences p;
    if (p.begin("bms_app", true)) {
      if (p.isKey("ssid") || wifiConfigured) flags |= BAK_FLAG_WIFI;
      if (p.isKey("tx_pwr") || wifiTxPowerMode > 0) flags |= BAK_FLAG_TXPWR;
      p.end();
    }
  }
#if defined(FW_ROLE_HUB) && !defined(BOARD_C3)
  {
    Preferences p;
    if (p.begin("mqtt_cfg", true)) {
      if (p.isKey("host") || p.isKey("prefix") || p.isKey("enabled") ||
          mqttEnabled || mqttHost.length() > 0 || mqttPrefix.length() > 0) {
        flags |= BAK_FLAG_MQTT;
      }
      p.end();
    }
  }
#endif
  {
    Preferences p;
    if (p.begin("disp_cfg", true)) {
      if (p.isKey("enabled") || p.isKey("sclk")) flags |= BAK_FLAG_DISP;
      p.end();
    }
  }

  b.savedFlags = flags;
  b.role = DEFAULT_DEVICE_ROLE;
  b.channel = (hubChannel >= 1 && hubChannel <= 13) ? hubChannel : MESH_DEFAULT_CH;
  b.nodeId = nodeId;
  strncpy(b.nodeName, nodeName.c_str(), sizeof(b.nodeName) - 1);

  b.wifiConfigured = wifiConfigured ? 1 : 0;
  b.wifiTxPowerMode = (wifiTxPowerMode <= 2) ? wifiTxPowerMode : 0;
  strncpy(b.wifiSsid, wifiSSID.c_str(), sizeof(b.wifiSsid) - 1);
  strncpy(b.wifiPass, wifiPassword.c_str(), sizeof(b.wifiPass) - 1);

#if defined(FW_ROLE_HUB) && !defined(BOARD_C3)
  b.mqttEnabled = mqttEnabled ? 1 : 0;
  b.mqttPort = mqttPort;
  b.mqttAllowMosfet = mqttAllowMosfet ? 1 : 0;
  b.mqttAllowOta = mqttAllowOta ? 1 : 0;
  b.mqttAllowEeprom = mqttAllowEeprom ? 1 : 0;
  strncpy(b.mqttHost, mqttHost.c_str(), sizeof(b.mqttHost) - 1);
  strncpy(b.mqttUser, mqttUser.c_str(), sizeof(b.mqttUser) - 1);
  strncpy(b.mqttPass, mqttPass.c_str(), sizeof(b.mqttPass) - 1);
  strncpy(b.mqttPrefix, mqttPrefix.c_str(), sizeof(b.mqttPrefix) - 1);
  strncpy(b.mqttAppUrl, mqttAppUrl.c_str(), sizeof(b.mqttAppUrl) - 1);
#endif

  b.dispEnabled = displayConfig.enabled ? 1 : 0;
  b.dispSclk = displayConfig.sclk;
  b.dispMosi = displayConfig.mosi;
  b.dispMiso = displayConfig.miso;
  b.dispDc = displayConfig.dc;
  b.dispCs = displayConfig.cs;
  b.dispRst = displayConfig.rst;
  b.dispBl = displayConfig.bl;
  b.dispRot = displayConfig.rot & 0x03;
  b.dispInvert = displayConfig.invert ? 1 : 0;

  b.crc32 = _calcBackupCrc(b);
}

inline bool saveBackupSettingsToNvs(bool markDirtyIfUnstable) {
  if (!diagIsPowerStableForNvs()) {
    if (markDirtyIfUnstable) diagNvsBackupDirty = true;
    Serial.println("[Backup] Skipped NVS backup write (recent brownout < 5s)");
    return false;
  }

  SettingsBackupBlob b;
  _populateBackupBlob(b);

  Preferences p;
  if (!p.begin("cfg_bak", false)) {
    Serial.println("[Backup] Failed to open NVS namespace cfg_bak");
    return false;
  }
  size_t written = p.putBytes("blob", &b, sizeof(b));
  p.end();
  if (written == sizeof(b)) {
    diagNvsBackupDirty = false;
    Serial.printf("[Backup] Saved NVS backup (flags=0x%02X, ch=%u, crc=0x%08lX)\n",
                  (unsigned)b.savedFlags, (unsigned)b.channel, (unsigned long)b.crc32);
    return true;
  }
  Serial.println("[Backup] Failed writing cfg_bak blob");
  return false;
}

inline bool _diagBackupFlushHandler() {
  bool ok = true;
  if (_bakDeferredPrimaryWrite) {
    if (_writePrimaryDomainsFromBlob(_bakPendingPrimaryBlob, true, true, true, true, true)) {
      _bakDeferredPrimaryWrite = false;
      Serial.println("[Backup] Flushed deferred primary NVS restore");
    } else {
      ok = false;
    }
  }
  if (!saveBackupSettingsToNvs(false)) {
    ok = false;
  }
  return ok;
}

inline void restoreSettingsFromBackupIfNeeded() {
  diagBackupFlushFn = _diagBackupFlushHandler;

  Preferences bakPref;
  if (!bakPref.begin("cfg_bak", true)) {
    return;
  }
  if (!bakPref.isKey("blob") || bakPref.getBytesLength("blob") != sizeof(SettingsBackupBlob)) {
    bakPref.end();
    return;
  }

  SettingsBackupBlob bak;
  memset(&bak, 0, sizeof(bak));
  size_t rd = bakPref.getBytes("blob", &bak, sizeof(bak));
  bakPref.end();

  if (rd != sizeof(bak) || bak.magic != CFG_BACKUP_MAGIC || bak.version != CFG_BACKUP_VERSION ||
      _calcBackupCrc(bak) != bak.crc32) {
    Serial.println("[Backup] Secondary NVS backup invalid or CRC mismatch");
    return;
  }

  // Ensure NUL-termination of all string buffers from NVS
  bak.nodeName[sizeof(bak.nodeName) - 1] = '\0';
  bak.wifiSsid[sizeof(bak.wifiSsid) - 1] = '\0';
  bak.wifiPass[sizeof(bak.wifiPass) - 1] = '\0';
  bak.mqttHost[sizeof(bak.mqttHost) - 1] = '\0';
  bak.mqttUser[sizeof(bak.mqttUser) - 1] = '\0';
  bak.mqttPass[sizeof(bak.mqttPass) - 1] = '\0';
  bak.mqttPrefix[sizeof(bak.mqttPrefix) - 1] = '\0';
  bak.mqttAppUrl[sizeof(bak.mqttAppUrl) - 1] = '\0';

  bool restoredMesh = false;
  bool restoredWifi = false;
  bool restoredTx = false;
  bool restoredMqtt = false;
  bool restoredDisp = false;

  // 1. Check Mesh (role, channel, node_id, node_name)
  if ((bak.savedFlags & BAK_FLAG_MESH) && bak.channel >= 1 && bak.channel <= 13) {
    bool meshBad = false;
    Preferences pm;
    if (!pm.begin("mesh_cfg", true)) {
      meshBad = true;
    } else {
      bool hasCh = pm.isKey("channel");
      bool hasId = pm.isKey("node_id");
      bool hasRole = pm.isKey("role");
      uint8_t ch = pm.getUChar("channel", 0);
      uint8_t nid = pm.getUChar("node_id", 0);
      pm.end();
      if (!hasCh || !hasId || !hasRole || ch < 1 || ch > 13 || nid < 1 || nid > MESH_MAX_NODES) {
        meshBad = true;
      }
    }
    if (meshBad) {
      deviceRole = DEFAULT_DEVICE_ROLE;
      hubChannel = bak.channel;
#if defined(FW_ROLE_NODE)
      nodeId = (bak.nodeId >= 2 && bak.nodeId <= MESH_MAX_NODES) ? bak.nodeId : 2;
#else
      nodeId = (bak.nodeId >= 1 && bak.nodeId <= MESH_MAX_NODES) ? bak.nodeId : 1;
#endif
      if (bak.nodeName[0] != '\0') nodeName = String(bak.nodeName);
      restoredMesh = true;
    }
  }

  // 2. Check Wi-Fi (SSID, password) & TX Power
#if !defined(FW_ROLE_REPEATER)
  if ((bak.savedFlags & BAK_FLAG_WIFI) && bak.wifiConfigured && bak.wifiSsid[0] != '\0') {
    bool wifiBad = false;
    Preferences pw;
    if (!pw.begin("bms_app", true)) {
      wifiBad = true;
    } else {
      String curS = pw.getString("ssid", "");
      curS.trim();
      if (!pw.isKey("ssid") || curS.length() == 0) {
        wifiBad = true;
      }
      pw.end();
    }
    if (wifiBad) {
      wifiSSID = String(bak.wifiSsid);
      wifiSSID.trim();
      wifiPassword = String(bak.wifiPass);
      wifiConfigured = (wifiSSID.length() > 0);
      restoredWifi = wifiConfigured;
    }
  }
#endif
  if ((bak.savedFlags & BAK_FLAG_TXPWR) && bak.wifiTxPowerMode <= 2) {
    bool txBad = false;
    Preferences pt;
    if (!pt.begin("bms_app", true)) {
      txBad = true;
    } else {
      if (!pt.isKey("tx_pwr") || pt.getUChar("tx_pwr", 99) > 2) {
        txBad = true;
      }
      pt.end();
    }
    if (txBad) {
      wifiTxPowerMode = bak.wifiTxPowerMode;
      restoredTx = true;
    }
  }

  // 3. Check MQTT (Hub S3 only)
#if defined(FW_ROLE_HUB) && !defined(BOARD_C3)
  if ((bak.savedFlags & BAK_FLAG_MQTT) &&
      (bak.mqttEnabled || bak.mqttHost[0] != '\0' || bak.mqttPrefix[0] != '\0')) {
    bool mqttBad = false;
    Preferences pq;
    if (!pq.begin("mqtt_cfg", true)) {
      mqttBad = true;
    } else {
      if (!pq.isKey("host") && !pq.isKey("prefix") && !pq.isKey("enabled")) {
        mqttBad = true;
      }
      pq.end();
    }
    if (mqttBad) {
      mqttEnabled = (bak.mqttEnabled != 0);
      mqttHost = String(bak.mqttHost);
      mqttPort = bak.mqttPort;
      mqttUser = String(bak.mqttUser);
      mqttPass = String(bak.mqttPass);
      mqttPrefix = String(bak.mqttPrefix);
      mqttAppUrl = String(bak.mqttAppUrl);
      mqttAllowMosfet = (bak.mqttAllowMosfet != 0);
      mqttAllowOta = (bak.mqttAllowOta != 0);
      mqttAllowEeprom = (bak.mqttAllowEeprom != 0);
      restoredMqtt = true;
    }
  }
#endif

  // 4. Check Display
  if (bak.savedFlags & BAK_FLAG_DISP) {
    bool dispBad = false;
    String pinErr;
    Preferences pd;
    if (!pd.begin("disp_cfg", true)) {
      dispBad = true;
    } else {
      if (!pd.isKey("enabled") && !pd.isKey("sclk")) {
        dispBad = true;
      }
      pd.end();
    }
    if (!dispBad && !validateDisplayPins(displayConfig, pinErr)) {
      dispBad = true;
    }
    if (dispBad) {
      DisplayConfig cand = displayConfig;
      cand.enabled = (bak.dispEnabled != 0);
      cand.sclk = bak.dispSclk;
      cand.mosi = bak.dispMosi;
      cand.miso = bak.dispMiso;
      cand.dc = bak.dispDc;
      cand.cs = bak.dispCs;
      cand.rst = bak.dispRst;
      cand.bl = bak.dispBl;
      cand.rot = bak.dispRot & 0x03;
      cand.invert = (bak.dispInvert != 0);
      if (validateDisplayPins(cand, pinErr)) {
        displayConfig = cand;
        restoredDisp = true;
      }
    }
  }

  if (restoredMesh || restoredWifi || restoredTx || restoredMqtt || restoredDisp) {
    Serial.printf("[Backup] Primary NVS corrupted/empty — restored (mesh=%d wifi=%d tx=%d mqtt=%d disp=%d)\n",
                  restoredMesh ? 1 : 0, restoredWifi ? 1 : 0, restoredTx ? 1 : 0,
                  restoredMqtt ? 1 : 0, restoredDisp ? 1 : 0);
    diagLogEvent(DIAG_EVT_BOOT, DIAG_LVL_WARN, "cfg_restored");

    if (!_writePrimaryDomainsFromBlob(bak, restoredMesh, restoredWifi, restoredTx, restoredMqtt, restoredDisp)) {
      _bakPendingPrimaryBlob = bak;
      _bakDeferredPrimaryWrite = true;
      diagNvsBackupDirty = true;
      Serial.println("[Backup] Deferred primary NVS rewrite (recent brownout < 5s)");
    }
  }
}

// ─── Full Board Reset to New State ────────────────────────
// Preserves BMS battery EEPROM and firmware image; wipes all board NVS, Wi-Fi, BLE bonds, and RTC history.
inline void resetBoardToNew() {
  if (isAnyOtaActive()) {
    Serial.println("[Reset] Blocked: firmware update (OTA) is active");
    return;
  }

  Serial.println("[Reset] Resetting board to new state...");
  diagNvsBackupDirty = false;
  _bakDeferredPrimaryWrite = false;
  diagBackupFlushFn = nullptr;

  displayResettingNotice();

  static const char* const kNamespaces[] = {
    "bms_app",
    "mesh_cfg",
    "mqtt_cfg",
    "disp_cfg",
    "cfg_bak",
    "diag_cfg",
    "hub_known",
    "hub_devs"
  };

  for (size_t i = 0; i < sizeof(kNamespaces) / sizeof(kNamespaces[0]); i++) {
    Preferences p;
    if (p.begin(kNamespaces[i], false)) {
      p.clear();
      p.end();
      Serial.printf("[Reset] Cleared NVS namespace '%s'\n", kNamespaces[i]);
    }
  }

#if !defined(FW_ROLE_REPEATER)
  if (NimBLEDevice::getInitialized()) {
    NimBLEDevice::deleteAllBonds();
    Serial.println("[Reset] Deleted all BLE bonds");
  }
#endif

  WiFi.disconnect(true, true);
  delay(40);
  esp_wifi_restore();
  Serial.println("[Reset] Cleared Wi-Fi credentials (disconnect + esp_wifi_restore)");

  // Clear RTC event log completely, then record reset event right before reboot
  portENTER_CRITICAL(&diagMux);
  memset(&diagRtc, 0, sizeof(diagRtc));
  diagRtc.magic = DIAG_RTC_MAGIC;
  diagRtc.bootCount = 0; // Incremented to 1 in diagInitEarly() after ESP.restart()
  diagRtc.currentBootStartClock = 1;
  diagRtc.lastSeenClock = 1;
  diagRtc.crc32 = diagRtcExpectedCrc();
  portEXIT_CRITICAL(&diagMux);

  diagLogEvent(DIAG_EVT_BOOT, DIAG_LVL_WARN, "board_reset");
  Serial.println("[Reset] Recorded RTC reset event; rebooting now...");
  delay(150);
  ESP.restart();
}

