// espnow_mesh.h — Distributed Role-Split ESP-NOW Mesh, Discovery, Repeater & Hub PSRAM
#pragma once

#include "GLOBAL_STATE.h"
#include "bms.h"
#include "wifi_manager.h"
#pragma push_macro("Serial")
#undef Serial
#include <stddef.h>
#include <Update.h>
#if defined(FW_ROLE_NODE)
#include <HTTPClient.h>
#endif

#if __has_include(<esp_idf_version.h>)
#include <esp_idf_version.h>
#endif
#pragma pop_macro("Serial")

// ─── ESP-NOW Message Types ────────────────────────────────
#define MSG_BASIC_INFO    0x01  // Basic telemetry (0x03)
#define MSG_CELLS_1_16    0x02  // Cell voltages 1..16 (0x04)
#define MSG_CELLS_17_24   0x03  // Cell voltages 17..24
#define MSG_DEVICE_INFO   0x04  // Node/Repeater -> Hub: ESP32 device info (MAC-keyed, nodeId may be 0)
#define MSG_CMD_MOSFET    0x10  // Hub -> Node: MOSFET control
#define MSG_CMD_EEPROM    0x11  // Hub -> Node: EEPROM read/write
#define MSG_ACK_RESP      0x20  // Node -> Hub: Command ACK / EEPROM data
#define MSG_HEARTBEAT     0xFE  // Hub -> All: Heartbeat / Channel sync

#define EEPROM_ACT_READ   0
#define EEPROM_ACT_WRITE  1

#if !defined(FW_ROLE_REPEATER)
// Full ordered list of all JBD EEPROM registers (0x10..0x3F + 0x42..0x47 = 54 regs)
inline const uint8_t MESH_REG_ADDRS[MESH_EEPROM_REGS] = {
  REG_DESIGN_CAP, REG_CYCLE_CAP, REG_FULL_VOLTAGE, REG_END_OF_VOLTAGE, REG_DSG_RATE, // 0..4
  REG_MFG_DATE, REG_SERIAL_NUM, REG_CYCLE_CNT,                                        // 5..7
  REG_CHGOT, REG_CHGOT_REL, REG_CHGUT, REG_CHGUT_REL,                                 // 8..11
  REG_DSGOT, REG_DSGOT_REL, REG_DSGUT, REG_DSGUT_REL,                                 // 12..15
  REG_POVP, REG_POVP_REL, REG_PUVP, REG_PUVP_REL,                                     // 16..19
  REG_COVP, REG_COVP_REL, REG_CUVP, REG_CUVP_REL,                                     // 20..23
  REG_CHGOC, REG_DSGOC, REG_BAL_START, REG_BAL_WINDOW, REG_SHUNT_RES,                 // 24..28
  REG_FUNC_CONFIG, REG_NTC_CONFIG, REG_CELL_CNT, REG_FET_CTRL, REG_LED_TIMER,         // 29..33
  REG_CAP_80, REG_CAP_60, REG_CAP_40, REG_CAP_20,                                     // 34..37
  REG_COVP_HIGH, REG_CUVP_HIGH, REG_SC_DSGOC2, REG_CXVP_HIGH_DELAY_SC_REL,            // 38..41
  REG_CHG_T_DELAYS, REG_DSG_T_DELAYS, REG_PACK_V_DELAYS, REG_CELL_V_DELAYS,           // 42..45
  REG_CHGOC_DELAYS, REG_DSGOC_DELAYS,                                                 // 46..47
  REG_CAP_90, REG_CAP_70, REG_CAP_50, REG_CAP_30, REG_CAP_10, REG_CAP_100             // 48..53
};

// ─── RAII Guard for Local EEPROM Operations (per slot) ────
class EEPROMAutoExit {
  bool saveOnExit;
  bool active;
  int slotIdx;
public:
  EEPROMAutoExit(bool save = false, int slot = 0) : saveOnExit(save), active(true), slotIdx(slot) {
    if (slotIdx < 0 || slotIdx >= MAX_LOCAL_BMS) slotIdx = 0;
    bmsSlots[slotIdx].isBusy = true;
    if (bmsDataMutex != nullptr) xSemaphoreTake(bmsDataMutex, pdMS_TO_TICKS(500));
  }
  void commitAndExit(bool save = true) {
    saveOnExit = save;
    finish();
  }
  void finish() {
    if (!active) return;
    active = false;
    if (bmsSlots[slotIdx].connected) {
      if (saveOnExit) exitFactoryModeSave(slotIdx);
      else exitFactoryModeWithoutSave(slotIdx);
    }
    if (bmsDataMutex != nullptr) xSemaphoreGive(bmsDataMutex);
    bmsSlots[slotIdx].isBusy = false;
  }
  ~EEPROMAutoExit() { finish(); }
};

inline bool readLocalEeprom(int slotIdx, int logNodeId, uint16_t regs[MESH_EEPROM_REGS],
                            uint16_t errs[MESH_ERROR_CNTS], uint8_t& outStatus,
                            uint16_t* outRegCount = nullptr) {
  unsigned long t0 = millis();
  if (outRegCount) *outRegCount = 0;
  Serial.printf("[EEPROM] READ node=%d slot=%d start\n", logNodeId, slotIdx);
  diagLogEventf(DIAG_EVT_BLE, DIAG_LVL_INFO, "EEPROM READ n=%d s=%d start", logNodeId, slotIdx);

  if (slotIdx < 0 || slotIdx >= MAX_LOCAL_BMS || !bmsSlots[slotIdx].connected) {
    outStatus = 1;
    unsigned long dur = millis() - t0;
    Serial.printf("[EEPROM] READ node=%d slot=%d err=bms_disconnected dur=%lums regs=0\n",
                  logNodeId, slotIdx, dur);
    diagLogEventf(DIAG_EVT_BLE, DIAG_LVL_WARN, "EEPROM R n=%d no_bms %lums", logNodeId, dur);
    return false;
  }

  BmsSlot& sl = bmsSlots[slotIdx];
  EEPROMAutoExit eepromGuard(false, slotIdx);
  if (!enterFactoryMode(slotIdx)) {
    outStatus = 2;
    unsigned long dur = millis() - t0;
    Serial.printf("[EEPROM] READ node=%d slot=%d err=factory_mode_failed dur=%lums regs=0\n",
                  logNodeId, slotIdx, dur);
    diagLogEventf(DIAG_EVT_BLE, DIAG_LVL_ERR, "EEPROM R n=%d fact_err %lums", logNodeId, dur);
    return false;
  }

  uint16_t readOkCnt = 0;
  uint16_t val = 0;
  for (int i = 0; i < MESH_EEPROM_REGS; i++) {
    delay(35);
    if (readEEPROMReg(MESH_REG_ADDRS[i], val, slotIdx)) {
      regs[i] = val;
      readOkCnt++;
    } else {
      regs[i] = 0;
    }
  }

  uint8_t errCmd[7] = {0xDD, 0xA5, REG_ERROR_CNTS, 0x00, 0x00, 0x00, 0x77};
  uint16_t cs = jbdChecksum(&errCmd[2], 2);
  errCmd[4] = (cs >> 8) & 0xFF;
  errCmd[5] = cs & 0xFF;
  delay(40);
  if (sendBMSCommand(errCmd, sizeof(errCmd), 550, slotIdx) && sl.bmsResponseLength >= 27 &&
      sl.bmsResponse[1] == REG_ERROR_CNTS && sl.bmsResponse[2] == 0x00) {
    for (int i = 0; i < MESH_ERROR_CNTS; i++) {
      errs[i] = (sl.bmsResponse[4 + i * 2] << 8) | sl.bmsResponse[4 + i * 2 + 1];
    }
  }

  if (regs[20] > 0) {
    sl.data.covpMv = regs[20];
    sl.data.cuvpMv = regs[22];
    sl.data.chemCode = resolveEffectiveChemistry(regs[20], regs[22], sl.data.cellVoltages, sl.data.cellCount);
    sl.data.eepromRead = true;
  }
  extractSocCurveFromRegs(regs, sl.data.socCurveMv);
  sl.data.socCurveRead = isValidSocCurve(sl.data.socCurveMv);
  sl.eepromPending = false;

  eepromGuard.commitAndExit(false);
  outStatus = 0;
  if (outRegCount) *outRegCount = readOkCnt;
  unsigned long dur = millis() - t0;
  Serial.printf("[EEPROM] READ node=%d slot=%d ok dur=%lums regs=%u\n",
                logNodeId, slotIdx, dur, (unsigned)readOkCnt);
  diagLogEventf(DIAG_EVT_BLE, DIAG_LVL_INFO, "EEPROM R n=%d ok r=%u %lums",
                logNodeId, (unsigned)readOkCnt, dur);
  return true;
}

inline bool readLocalEepromPackedDelays(int slotIdx, uint16_t regs[MESH_EEPROM_REGS], uint8_t& outStatus) {
  if (slotIdx < 0 || slotIdx >= MAX_LOCAL_BMS || !bmsSlots[slotIdx].connected) {
    outStatus = 1;
    return false;
  }
  EEPROMAutoExit eepromGuard(false, slotIdx);
  if (!enterFactoryMode(slotIdx)) {
    outStatus = 2;
    return false;
  }
  for (int i = 42; i <= 47; i++) {
    uint16_t tmp = 0;
    delay(30);
    if (readEEPROMReg(MESH_REG_ADDRS[i], tmp, slotIdx)) regs[i] = tmp;
  }
  eepromGuard.commitAndExit(false);
  outStatus = 0;
  return true;
}

inline bool writeLocalEeprom(int slotIdx, int logNodeId, const uint16_t regs[MESH_EEPROM_REGS],
                             uint64_t writeMask, uint8_t& outStatus,
                             uint16_t* outWrittenCount = nullptr) {
  unsigned long t0 = millis();
  if (outWrittenCount) *outWrittenCount = 0;
  Serial.printf("[EEPROM] WRITE node=%d slot=%d start\n", logNodeId, slotIdx);
  diagLogEventf(DIAG_EVT_BLE, DIAG_LVL_INFO, "EEPROM WRITE n=%d s=%d start", logNodeId, slotIdx);

  if (slotIdx < 0 || slotIdx >= MAX_LOCAL_BMS || !bmsSlots[slotIdx].connected) {
    outStatus = 1;
    unsigned long dur = millis() - t0;
    Serial.printf("[EEPROM] WRITE node=%d slot=%d err=bms_disconnected dur=%lums regs=0\n",
                  logNodeId, slotIdx, dur);
    diagLogEventf(DIAG_EVT_BLE, DIAG_LVL_WARN, "EEPROM W n=%d no_bms %lums", logNodeId, dur);
    return false;
  }

  BmsSlot& sl = bmsSlots[slotIdx];
  EEPROMAutoExit eepromGuard(false, slotIdx);
  if (!enterFactoryMode(slotIdx)) {
    outStatus = 2;
    unsigned long dur = millis() - t0;
    Serial.printf("[EEPROM] WRITE node=%d slot=%d err=factory_mode_failed dur=%lums regs=0\n",
                  logNodeId, slotIdx, dur);
    diagLogEventf(DIAG_EVT_BLE, DIAG_LVL_ERR, "EEPROM W n=%d fact_err %lums", logNodeId, dur);
    return false;
  }

  bool ok = true;
  uint16_t writtenCnt = 0;
  for (int i = 0; i < MESH_EEPROM_REGS; i++) {
    if ((writeMask >> i) & 1ULL) {
      if (MESH_REG_ADDRS[i] == REG_MFG_DATE || MESH_REG_ADDRS[i] == REG_SERIAL_NUM) continue;
      delay(40);
      if (writeEEPROMReg(MESH_REG_ADDRS[i], regs[i], slotIdx)) {
        writtenCnt++;
      } else {
        ok = false;
      }
    }
  }

  delay(50);
  if (ok) {
    if ((writeMask >> 20) & 1ULL) sl.data.covpMv = regs[20];
    if ((writeMask >> 22) & 1ULL) sl.data.cuvpMv = regs[22];
    if (((writeMask >> 20) & 1ULL) || ((writeMask >> 22) & 1ULL)) {
      sl.data.chemCode = resolveEffectiveChemistry(sl.data.covpMv, sl.data.cuvpMv,
                                                   sl.data.cellVoltages, sl.data.cellCount);
      sl.data.eepromRead = true;
    }
    if ((writeMask >> 52) & 1ULL) sl.data.socCurveMv[1]  = regs[52];
    if ((writeMask >> 37) & 1ULL) sl.data.socCurveMv[2]  = regs[37];
    if ((writeMask >> 51) & 1ULL) sl.data.socCurveMv[3]  = regs[51];
    if ((writeMask >> 36) & 1ULL) sl.data.socCurveMv[4]  = regs[36];
    if ((writeMask >> 50) & 1ULL) sl.data.socCurveMv[5]  = regs[50];
    if ((writeMask >> 35) & 1ULL) sl.data.socCurveMv[6]  = regs[35];
    if ((writeMask >> 49) & 1ULL) sl.data.socCurveMv[7]  = regs[49];
    if ((writeMask >> 34) & 1ULL) sl.data.socCurveMv[8]  = regs[34];
    if ((writeMask >> 48) & 1ULL) sl.data.socCurveMv[9]  = regs[48];
    if ((writeMask >> 53) & 1ULL) sl.data.socCurveMv[10] = regs[53];
    if ((writeMask >> 3)  & 1ULL) {
      uint16_t endV = regs[3];
      uint16_t cap10 = sl.data.socCurveMv[1];
      sl.data.socCurveMv[0] = (endV >= 1000 && endV <= 4500 && (cap10 < 1000 || endV <= cap10)) ? endV : 0;
    }
    sl.data.socCurveRead = isValidSocCurve(sl.data.socCurveMv);
    // Schedule one-shot verify read on next idle poll cycle to confirm persisted BMS EEPROM
    sl.eepromPending = true;
    eepromGuard.commitAndExit(true);
    lastBmsWriteTimeMs = millis();
    outStatus = 0;
    if (outWrittenCount) *outWrittenCount = writtenCnt;
    unsigned long dur = millis() - t0;
    Serial.printf("[EEPROM] WRITE node=%d slot=%d ok dur=%lums regs=%u\n",
                  logNodeId, slotIdx, dur, (unsigned)writtenCnt);
    diagLogEventf(DIAG_EVT_BLE, DIAG_LVL_INFO, "EEPROM W n=%d ok r=%u %lums",
                  logNodeId, (unsigned)writtenCnt, dur);
    return true;
  }

  eepromGuard.commitAndExit(false);
  outStatus = 3;
  if (outWrittenCount) *outWrittenCount = writtenCnt;
  unsigned long dur = millis() - t0;
  Serial.printf("[EEPROM] WRITE node=%d slot=%d err=write_failed_locked dur=%lums regs=%u\n",
                logNodeId, slotIdx, dur, (unsigned)writtenCnt);
  diagLogEventf(DIAG_EVT_BLE, DIAG_LVL_ERR, "EEPROM W n=%d lock_err r=%u %lums",
                logNodeId, (unsigned)writtenCnt, dur);
  return false;
}
#endif

// ─── Wire Protocol Structs (Max 250 bytes ESP-NOW v1) ─────
#pragma pack(push, 1)
struct MeshHeader {
  uint8_t  magic;     // 0xAA
  uint8_t  msgType;   // MSG_*
  uint8_t  nodeId;    // 1..10 (0 for Hub broadcast heartbeat)
  uint8_t  ttl;       // 3 -> decremented by repeaters
  uint16_t packetId;  // Unique ID for dedup & ACK
  uint16_t crc;       // CRC16 over header(crc=0) + payload
};
static_assert(sizeof(MeshHeader) == 8, "MeshHeader must be 8 bytes");

struct MeshBasicInfoPayload {
  uint16_t voltage_cV;
  int16_t  current_cA;
  uint16_t capRem_cAh;
  uint16_t capTot_cAh;
  uint16_t cycleCount;
  uint16_t balanceStatus;
  uint16_t balanceStatusHigh;
  uint16_t protectionStatus;
  uint8_t  soc;
  uint8_t  fetStatus;
  uint8_t  cellCount;
  uint8_t  tempSensorCount;
  uint8_t  softwareVersion;
  uint8_t  bmsConnected;
  int16_t  temperatures_dC[6]; // degC * 10 (-9990 open, -8880 short)
  char     nodeName[24];
  char     prodDate[12];
  char     imageKey[32];
  char     fwVersion[16];
  char     chipCode[8];
  uint8_t  staIp[4];
  char     bmsName[49]; // UTF-8 sanitized BMS device name (max 24 chars, 48B + NUL)
  uint16_t limitA;      // Configured current limit (A), 0 = unset
  uint8_t  loadState;   // 0=ok, 1=warn, 2=crit
  uint16_t covpMv;      // EEPROM REG_COVP (0x24) in mV, 0 = unread
  uint16_t cuvpMv;      // EEPROM REG_CUVP (0x26) in mV, 0 = unread
  uint8_t  chemCode;    // 0=unknown, 1=li-ion, 2=lifepo4, 3=lto
  uint16_t socCurveMv[SOC_CURVE_POINTS]; // [0]=0% (end_of_voltage if cell-level), [1..10]=10%..100% mV
  uint8_t  socCurveRead; // 1 = valid BMS EEPROM SoC voltage curve
};
static_assert(sizeof(MeshHeader) + sizeof(MeshBasicInfoPayload) <= 250, "MeshBasicInfoPayload exceeds ESP-NOW 250B limit");

#define MSG_OTA_REQUEST    0x15
#define MSG_NODE_REBOOT    0x16  // Hub -> Node: Remote reboot
#define MSG_HUB_BIND       0x17  // Hub -> Node: Bind / Unbind hub MAC
#define MSG_OTA_DIRECT_CMD 0x18  // Hub -> Node: Trigger direct Wi-Fi GitHub OTA check
#define MSG_OTA_STATUS     0x26

#define OTA_NODE_ST_ACCEPTED    0
#define OTA_NODE_ST_CONNECTING  1
#define OTA_NODE_ST_DOWNLOADING 2
#define OTA_NODE_ST_VERIFYING   3
#define OTA_NODE_ST_REBOOTING   4
#define OTA_NODE_ST_OK          5
#define OTA_NODE_ST_ERROR       6
#define OTA_NODE_ST_DIRECT_TRY  7
#define OTA_NODE_ST_DIRECT_FAIL 8

#define OTA_SRC_MESH   0
#define OTA_SRC_DIRECT 1

struct MeshOtaDirectCmdPayload {
  uint32_t otaId;
  char     imageKey[32];
  char     expectedVersion[16];
  uint8_t  force;        // 1 = force direct Wi-Fi check (do not fallback silently)
  uint8_t  targetMac[6]; // Optional tail: exact target Node STA MAC
};
#define MESH_OTA_DIRECT_CMD_MIN_SIZE offsetof(MeshOtaDirectCmdPayload, targetMac)
static_assert(sizeof(MeshHeader) + sizeof(MeshOtaDirectCmdPayload) <= 250, "MeshOtaDirectCmdPayload exceeds ESP-NOW 250B limit");

struct MeshOtaRequestPayload {
  uint32_t otaId;
  char     imageKey[32];
  char     apSsid[32];
  char     apPass[32];
  uint8_t  channel;
  uint32_t hubIp;
  uint16_t port;
  char     path[32];
  uint32_t fileSize;
  char     md5[33];
  char     expectedVersion[16];
  uint8_t  targetMac[6]; // Optional tail: exact target Node STA MAC
};
#define MESH_OTA_REQ_MIN_SIZE offsetof(MeshOtaRequestPayload, targetMac)
static_assert(sizeof(MeshHeader) + sizeof(MeshOtaRequestPayload) <= 250, "MeshOtaRequestPayload exceeds ESP-NOW 250B limit");

struct MeshOtaStatusPayload {
  uint32_t otaId;
  uint8_t  state;    // 0=accepted, 1=connecting, 2=downloading, 3=verifying, 4=rebooting, 5=ok, 6=error
  uint8_t  percent;
  uint8_t  errorCode;
  char     versionStr[16];
  char     errorMsg[32];
};

struct MeshNodeRebootPayload {
  uint32_t token;
  uint8_t  reason;
  uint8_t  targetMac[6]; // Optional tail: exact target Node STA MAC
};
#define MESH_NODE_REBOOT_MIN_SIZE offsetof(MeshNodeRebootPayload, targetMac)
static_assert(sizeof(MeshHeader) + sizeof(MeshNodeRebootPayload) <= 250, "MeshNodeRebootPayload exceeds ESP-NOW 250B limit");

struct MeshHubBindPayload {
  uint8_t  action;       // 1 = BIND, 0 = UNBIND
  uint8_t  targetMac[6]; // Target Node STA MAC
  uint8_t  hubMac[6];    // Sender Hub STA MAC (verified against srcMac)
  uint32_t token;
};
static_assert(sizeof(MeshHeader) + sizeof(MeshHubBindPayload) <= 250, "MeshHubBindPayload exceeds ESP-NOW 250B limit");

struct MeshCells1To16Payload {
  uint8_t  cellCount;
  uint16_t cells_mV[16];
};

struct MeshCells17To24Payload {
  uint8_t  cellCount;
  uint16_t cells_mV[8];
};

struct MeshDeviceInfoPayload {
  uint8_t  mac[6];
  uint8_t  role;          // ROLE_BMS_NODE=1, ROLE_REPEATER=2, ROLE_WIFI_HUB=3
  char     name[24];
  char     fwVersion[16];
  char     imageKey[32];
  uint8_t  bmsCount;      // occupied BMS slots (0+)
  uint8_t  staIp[4];      // STA IPv4 bytes if connected, else 0.0.0.0
  char     apSsid[32];
  uint32_t uptimeSec;
  uint8_t  hubBound;      // 1 = bound to boundHubMac (optional tail for backward compatibility)
  uint8_t  boundHubMac[6];
  uint16_t usedSlotsMask;       // Optional tail: bit (id-1) for Node's configured slot IDs (2..10)
  uint16_t unverifiedSlotsMask; // Optional tail: bit (id-1) picked while Hub was offline
  uint8_t  otaFlags;            // Optional tail v3: bit0=wifi, bit1=inetKnown, bit2=inetOk, bit3=knownHubMac, bit4=directCooldown
};
#define MESH_DEVICE_INFO_MIN_SIZE offsetof(MeshDeviceInfoPayload, hubBound)
#define MESH_DEV_OTA_FLAG_WIFI_OK          0x01
#define MESH_DEV_OTA_FLAG_INTERNET_KNOWN   0x02
#define MESH_DEV_OTA_FLAG_INTERNET_OK      0x04
#define MESH_DEV_OTA_FLAG_KNOWN_HUB_MAC    0x08
#define MESH_DEV_OTA_FLAG_DIRECT_FAIL_COOL 0x10

struct MeshHeartbeatPayload {
  uint8_t  wifiChannel;
  uint32_t hubTimestamp;
  uint8_t  hubIp[4];
  uint16_t reservedSlotsMask;           // Optional tail v1: bit (id-1) = reserved on Hub (1..10)
  uint8_t  slotOwners[MESH_MAX_NODES];  // Optional tail v2: 0=free, 1=Hub, 2..10=owner Node ID
};
#define MESH_HEARTBEAT_MIN_SIZE    offsetof(MeshHeartbeatPayload, hubIp)
#define MESH_HEARTBEAT_LEGACY_SIZE offsetof(MeshHeartbeatPayload, reservedSlotsMask)

struct MeshCmdMosfetPayload {
  uint16_t reqId;
  uint8_t  mask;
};

struct MeshCmdEepromPayload {
  uint16_t reqId;
  uint8_t  action; // 0 = READ, 1 = WRITE
  uint8_t  reserved;
  uint64_t writeMask;
  uint16_t regs[MESH_EEPROM_REGS];
};

struct MeshAckPayload {
  uint16_t reqId;
  uint8_t  ackForMsgType;
  uint8_t  status;    // 0=OK, 1=no BMS, 2=factory err, 3=write/lock err, 4=radio busy, 5=offline, 255=timeout
  uint8_t  hasEeprom; // 0 or 1
  uint16_t regs[MESH_EEPROM_REGS];
  uint16_t errorCounts[MESH_ERROR_CNTS];
};
struct MeshMosfetAckPayload {
  uint16_t reqId;
  uint8_t  ackForMsgType; // MSG_CMD_MOSFET
  uint8_t  status;        // MosfetResultCode
  uint8_t  hasEeprom;     // 0
  uint8_t  fetStatus;
  uint16_t protectionStatus;
  uint8_t  bmsStatus;
  uint8_t  waitSec;
};
#pragma pack(pop)
static_assert(sizeof(MeshHeader) + sizeof(MeshDeviceInfoPayload) <= 250, "MSG_DEVICE_INFO exceeds 250B ESP-NOW limit");
static_assert(sizeof(MeshHeader) + sizeof(MeshHeartbeatPayload) <= 250, "MSG_HEARTBEAT exceeds 250B ESP-NOW limit");
static_assert(sizeof(MeshHeader) + sizeof(MeshMosfetAckPayload) <= 250, "MSG_ACK_RESP MOSFET exceeds 250B ESP-NOW limit");

// ─── ESP-NOW Peer Discovery & Scan State (All Roles) ──────
#define MESH_DISCOVERY_MAX       24
#define ESPNOW_LISTEN_MS         30000UL
#define ESPNOW_CH_DWELL_MS       2500UL

struct MeshDiscoveredPeer {
  bool          used;
  uint8_t       mac[6];
  uint8_t       nodeId;
  uint8_t       roleGuess; // ROLE_WIFI_HUB, ROLE_BMS_NODE, ROLE_REPEATER, or 0
  uint8_t       channel;
  uint8_t       lastTtl;
  int8_t        lastRssi;
  unsigned long lastSeenMs;
};

inline MeshDiscoveredPeer discoveredPeers[MESH_DISCOVERY_MAX];
inline volatile uint32_t espnowHeardTotal = 0;
inline volatile unsigned long espnowLastRxMs = 0;

inline bool espnowScanActive = false;
inline bool espnowScanChannelsMode = false; // false = listen (30s current ch), true = sweep ch 1..13
inline uint8_t espnowScanCurrentCh = 0;
inline unsigned long espnowScanStartMs = 0;
inline unsigned long espnowScanChStepMs = 0;
inline uint8_t espnowScanSavedChannel = MESH_DEFAULT_CH;
inline bool espnowScanSavedSoftAp = false;

inline void formatMacAddress(const uint8_t* mac, char* out, size_t len) {
  if (!mac || len < 18) {
    if (out && len > 0) out[0] = '\0';
    return;
  }
  snprintf(out, len, "%02X:%02X:%02X:%02X:%02X:%02X",
           mac[0], mac[1], mac[2], mac[3], mac[4], mac[5]);
}

inline bool parseMacAddress(const char* str, uint8_t outMac[6]) {
  if (!str || !outMac) return false;
  unsigned int b[6];
  if (sscanf(str, "%2x:%2x:%2x:%2x:%2x:%2x", &b[0], &b[1], &b[2], &b[3], &b[4], &b[5]) != 6) {
    return false;
  }
  // Ensure strict canonical length (17 chars, no trailing garbage)
  if (strlen(str) != 17) return false;
  bool allZero = true;
  bool allFF = true;
  for (int i = 0; i < 6; i++) {
    if (b[i] > 0xFF) return false;
    outMac[i] = (uint8_t)b[i];
    if (outMac[i] != 0x00) allZero = false;
    if (outMac[i] != 0xFF) allFF = false;
  }
  return (!allZero && !allFF);
}

inline bool isMacNonZero(const uint8_t mac[6]) {
  if (!mac) return false;
  for (int i = 0; i < 6; i++) {
    if (mac[i] != 0) return true;
  }
  return false;
}

inline void _getLocalStaMac(uint8_t outMac[6]) {
  if (!outMac) return;
  memset(outMac, 0, 6);
  if (esp_wifi_get_mac(WIFI_IF_STA, outMac) != ESP_OK) {
    uint64_t ef = ESP.getEfuseMac();
    for (int i = 0; i < 6; i++) outMac[i] = (uint8_t)((ef >> (i * 8)) & 0xFF);
  }
}

inline void recordDiscoveredPeer(const uint8_t* srcMac, uint8_t peerNodeId, uint8_t roleGuess, uint8_t channel, uint8_t ttl, int8_t rssi = 0) {
  espnowHeardTotal++;
  unsigned long now = millis();
  espnowLastRxMs = now;
  if (!srcMac) return;

  int emptyIdx = -1;
  int oldestIdx = 0;
  unsigned long oldestMs = 0xFFFFFFFFUL;

  for (int i = 0; i < MESH_DISCOVERY_MAX; i++) {
    MeshDiscoveredPeer& p = discoveredPeers[i];
    if (p.used) {
      if (memcmp(p.mac, srcMac, 6) == 0 && p.roleGuess == roleGuess) {
        p.nodeId = peerNodeId;
        p.channel = channel;
        p.lastTtl = ttl;
        if (rssi != 0) p.lastRssi = rssi;
        p.lastSeenMs = now;
        return;
      }
      if (p.lastSeenMs < oldestMs) {
        oldestMs = p.lastSeenMs;
        oldestIdx = i;
      }
    } else if (emptyIdx < 0) {
      emptyIdx = i;
    }
  }

  int target = (emptyIdx >= 0) ? emptyIdx : oldestIdx;
  MeshDiscoveredPeer& dst = discoveredPeers[target];
  dst.used = true;
  memcpy(dst.mac, srcMac, 6);
  dst.nodeId = peerNodeId;
  dst.roleGuess = roleGuess;
  dst.channel = channel;
  dst.lastTtl = ttl;
  dst.lastRssi = rssi;
  dst.lastSeenMs = now;
}

#if defined(FW_ROLE_HUB)
// ─── Hub PSRAM Structures (POD only — safe for ps_malloc) ─
struct HubNodeState {
  uint8_t  nodeId;
  char     name[24];
  char     prodDate[16];
  bool     hasData;
  bool     bmsConnected;
  bool     hasMac;
  uint8_t  mac[6];
  bool     hasBoundMac;
  uint8_t  boundMac[6];
  bool     hasOwnerMac; // Bound Node board MAC currently owning this battery slot (#1..#10)
  uint8_t  ownerMac[6];
  unsigned long lastSeenMs;
  float    totalVoltage;
  float    current;
  float    capacityRemaining;
  float    capacityTotal;
  uint16_t cycleCount;
  uint8_t  soc;
  uint8_t  cellCount;
  float    cellVoltages[24];
  float    temperatures[6];
  uint16_t balanceStatus;
  uint16_t balanceStatusHigh;
  uint16_t protectionStatus;
  uint8_t  fetStatus;
  uint8_t  softwareVersion;
  uint8_t  tempSensorCount;
  char     imageKey[32];
  char     fwVersion[16];
  char     chipCode[8];
  uint32_t staIp;
  char     bmsName[49];
  uint16_t limitA;
  uint8_t  loadState;
  uint16_t covpMv;
  uint16_t cuvpMv;
  uint8_t  chemCode;
  uint16_t socCurveMv[SOC_CURVE_POINTS];
  bool     socCurveRead;
  unsigned long bmsOfflineSinceMs;
};

#define HUB_HISTORY_CAP 720 // 6 hours @ 30s per node

struct HistoryPoint {
  uint32_t tsSec;
  float    voltage;
  float    current;
  float    power;
  uint8_t  soc;
};

struct HubNodeHistory {
  uint16_t head;
  uint16_t count;
  HistoryPoint points[HUB_HISTORY_CAP];
};

inline HubNodeState*   hubNodes   = nullptr;
inline HubNodeHistory* hubHistory = nullptr;
inline uint16_t        hubKnownMask = 0; // Bit (nodeId-1) = known battery 1..10
inline uint16_t        hubBreakerTotalA = 0;
inline uint8_t         hubTotalLoadState = 0;
inline unsigned long   hubTotalWarnSinceMs = 0;
inline unsigned long   hubTotalCritSinceMs = 0;

inline void _saveHubKnownMask() {
  Preferences p;
  p.begin("hub_known", false);
  p.putUShort("mask", hubKnownMask);
  p.end();
}

inline void _saveHubSlotOwnersNvs() {
  if (!hubNodes) return;
  uint8_t owners[MESH_MAX_NODES][6];
  memset(owners, 0, sizeof(owners));
  for (int i = 0; i < MESH_MAX_NODES; i++) {
    if (hubNodes[i].hasOwnerMac) {
      bool nz = false;
      for (int b = 0; b < 6; b++) if (hubNodes[i].ownerMac[b] != 0) nz = true;
      if (nz) memcpy(owners[i], hubNodes[i].ownerMac, 6);
    }
  }
  Preferences p;
  p.begin("hub_known", false);
  p.putBytes("owners", owners, sizeof(owners));
  p.end();
}

inline void saveHubBreakerTotalA(uint16_t amps) {
  hubBreakerTotalA = amps;
  Preferences p;
  p.begin("hub_known", false);
  if (amps > 0) p.putUShort("brk_tot", amps);
  else p.remove("brk_tot");
  p.end();
  hubTotalWarnSinceMs = 0;
  hubTotalCritSinceMs = 0;
  if (amps == 0) hubTotalLoadState = 0;
  Serial.printf("[Hub] breakerTotalA saved: %u A\n", (unsigned)amps);
}

inline float getHubTotalAbsCurrent() {
  if (hubNodes == nullptr) return 0.0f;
  float sum = 0.0f;
  for (uint8_t i = 0; i < MESH_MAX_NODES; i++) {
    if (isHubNodeOnline(i) && hubNodes[i].bmsConnected) {
      sum += fabsf(hubNodes[i].current);
    }
  }
  return sum;
}

inline void updateHubTotalLoadState(unsigned long nowMs) {
  float totAbs = getHubTotalAbsCurrent();
  updateLoadState(totAbs, hubBreakerTotalA, hubTotalLoadState,
                  hubTotalWarnSinceMs, hubTotalCritSinceMs, nowMs);
}

inline void loadHubKnownState() {
  Preferences p;
  p.begin("hub_known", true);
  hubKnownMask = p.getUShort("mask", 0) & 0x03FFu;
  hubBreakerTotalA = p.getUShort("brk_tot", 0);
  if (hubNodes != nullptr) {
    for (int i = 0; i < MESH_MAX_NODES; i++) {
      char key[10];
      snprintf(key, sizeof(key), "bms_%d", i);
      String saved = p.getString(key, "");
      if (saved.length() > 0) {
        String clean = sanitizeBmsName(saved);
        strncpy(hubNodes[i].bmsName, clean.c_str(), sizeof(hubNodes[i].bmsName) - 1);
        hubNodes[i].bmsName[sizeof(hubNodes[i].bmsName) - 1] = '\0';
      }
    }
    size_t oLen = p.getBytesLength("owners");
    if (oLen == sizeof(uint8_t) * 6 * MESH_MAX_NODES) {
      uint8_t owners[MESH_MAX_NODES][6];
      p.getBytes("owners", owners, sizeof(owners));
      for (int i = 0; i < MESH_MAX_NODES; i++) {
        bool nz = false;
        for (int b = 0; b < 6; b++) if (owners[i][b] != 0) nz = true;
        if (nz) {
          memcpy(hubNodes[i].ownerMac, owners[i], 6);
          hubNodes[i].hasOwnerMac = true;
        }
      }
    }
  }
  p.end();
  Serial.printf("[Hub] Loaded knownMask=0x%03X (%u known), breakerTotalA=%u A\n",
                (unsigned)hubKnownMask, (unsigned)getHubKnownCount(), (unsigned)hubBreakerTotalA);
}

inline bool isHubNodeKnown(uint8_t idx0to9) {
  if (idx0to9 >= MESH_MAX_NODES) return false;
  return (hubKnownMask & (uint16_t)(1u << idx0to9)) != 0;
}

inline uint8_t getHubKnownCount() {
  uint8_t c = 0;
  for (uint8_t i = 0; i < MESH_MAX_NODES; i++) {
    if (hubKnownMask & (uint16_t)(1u << i)) c++;
  }
  return c;
}

inline void markHubNodeKnown(uint8_t nodeId) {
  if (nodeId < 1 || nodeId > MESH_MAX_NODES) return;
  uint16_t bit = (uint16_t)(1u << (nodeId - 1));
  if ((hubKnownMask & bit) == 0) {
    hubKnownMask |= bit;
    _saveHubKnownMask();
    Serial.printf("[Hub] Node #%u marked KNOWN (mask=0x%03X)\n", (unsigned)nodeId, (unsigned)hubKnownMask);
  }
}

inline void updateHubNodeBmsName(uint8_t nodeId, const char* bmsName) {
  if (hubNodes == nullptr || nodeId < 1 || nodeId > MESH_MAX_NODES || !bmsName) return;
  uint8_t idx = nodeId - 1;
  String clean = sanitizeBmsName(String(bmsName));
  if (clean.length() == 0) return;
  if (strncmp(hubNodes[idx].bmsName, clean.c_str(), sizeof(hubNodes[idx].bmsName) - 1) != 0) {
    strncpy(hubNodes[idx].bmsName, clean.c_str(), sizeof(hubNodes[idx].bmsName) - 1);
    hubNodes[idx].bmsName[sizeof(hubNodes[idx].bmsName) - 1] = '\0';
    Preferences p;
    p.begin("hub_known", false);
    char key[10];
    snprintf(key, sizeof(key), "bms_%d", (int)idx);
    p.putString(key, clean);
    p.end();
  }
}

inline void saveHubNodeBindingsNvs();
inline void clearHubSlotConflictsForNode(uint8_t nodeId);

inline uint16_t getHubReservedSlotsMaskEx(const uint8_t* excludeMac);

inline uint16_t getHubReservedSlotsMask() {
  return getHubReservedSlotsMaskEx(nullptr);
}

inline const char* getHubSlotReserveReason(uint8_t idx0to9) {
  if (idx0to9 >= MESH_MAX_NODES) return "free";
  if (idx0to9 == 0 && hubLocalBatEnabled) return "hub";
  if (hubNodes == nullptr) return "free";
  const HubNodeState& st = hubNodes[idx0to9];
  bool onl = isHubNodeOnline(idx0to9);
  if (st.hasOwnerMac || st.hasBoundMac) {
    return onl ? "bound_online" : "bound_offline";
  }
  if (onl) return "online_unbound";
  if (isHubNodeKnown(idx0to9)) return "known_unbound";
  return "free";
}

inline void fillHubHeartbeatPayload(MeshHeartbeatPayload& hb, unsigned long nowMs) {
  memset(&hb, 0, sizeof(hb));
  hb.wifiChannel = hubChannel;
  hb.hubTimestamp = (uint32_t)(nowMs / 1000UL);
  if (wifiConnected) {
    hb.hubIp[0] = localIP[0];
    hb.hubIp[1] = localIP[1];
    hb.hubIp[2] = localIP[2];
    hb.hubIp[3] = localIP[3];
  }
  hb.reservedSlotsMask = getHubReservedSlotsMask();
  for (uint8_t i = 0; i < MESH_MAX_NODES; i++) {
    if ((hb.reservedSlotsMask & (uint16_t)(1u << i)) == 0) {
      hb.slotOwners[i] = 0;
      continue;
    }
    uint8_t oid = 0;
    String oname;
    getHubSlotOwnerInfo(i, oid, oname);
    hb.slotOwners[i] = oid;
  }
}

inline bool forgetHubNode(uint8_t nodeId) {
  if (nodeId < 2 || nodeId > MESH_MAX_NODES) return false;
  uint8_t idx = nodeId - 1;
  if (isHubNodeOnline(idx)) return false;
  uint16_t bit = (uint16_t)(1u << idx);
  hubKnownMask &= (uint16_t)(~bit);
  if (hubNodes != nullptr) {
    hubNodes[idx].hasData = false;
    hubNodes[idx].bmsConnected = false;
    hubNodes[idx].lastSeenMs = 0;
    hubNodes[idx].bmsOfflineSinceMs = 0;
    hubNodes[idx].covpMv = 0;
    hubNodes[idx].cuvpMv = 0;
    hubNodes[idx].chemCode = CHEM_UNKNOWN;
    memset(hubNodes[idx].socCurveMv, 0, sizeof(hubNodes[idx].socCurveMv));
    hubNodes[idx].socCurveRead = false;
    hubNodes[idx].bmsName[0] = '\0';
    snprintf(hubNodes[idx].name, sizeof(hubNodes[idx].name), "Node-%d", (int)nodeId);
  }
  Preferences p;
  p.begin("hub_known", false);
  p.putUShort("mask", hubKnownMask);
  char key[10];
  snprintf(key, sizeof(key), "bms_%d", (int)idx);
  p.remove(key);
  p.end();
  if (hubNodes != nullptr) {
    hubNodes[idx].hasOwnerMac = false;
    memset(hubNodes[idx].ownerMac, 0, 6);
    hubNodes[idx].hasBoundMac = false;
    memset(hubNodes[idx].boundMac, 0, 6);
    hubNodes[idx].hasMac = false;
    memset(hubNodes[idx].mac, 0, 6);
    hubNodes[idx].staIp = 0;
  }
  _saveHubSlotOwnersNvs();
  saveHubNodeBindingsNvs();
  clearHubSlotConflictsForNode(nodeId);
  Serial.printf("[Hub] Node #%u forgotten (mask=0x%03X)\n", (unsigned)nodeId, (unsigned)hubKnownMask);
  return true;
}

inline void updateHubNodeEepromFromRegs(uint8_t targetNode, const uint16_t regs[MESH_EEPROM_REGS], uint64_t writeMask = ~0ULL) {
  if (hubNodes == nullptr || targetNode < 1 || targetNode > MESH_MAX_NODES || !regs) return;
  HubNodeState& st = hubNodes[targetNode - 1];
  if ((writeMask >> 20) & 1ULL) st.covpMv = regs[20];
  if ((writeMask >> 22) & 1ULL) st.cuvpMv = regs[22];
  st.chemCode = resolveEffectiveChemistry(st.covpMv, st.cuvpMv, st.cellVoltages, st.cellCount);
  if (writeMask == ~0ULL) {
    extractSocCurveFromRegs(regs, st.socCurveMv);
  } else {
    if ((writeMask >> 52) & 1ULL) st.socCurveMv[1]  = regs[52];
    if ((writeMask >> 37) & 1ULL) st.socCurveMv[2]  = regs[37];
    if ((writeMask >> 51) & 1ULL) st.socCurveMv[3]  = regs[51];
    if ((writeMask >> 36) & 1ULL) st.socCurveMv[4]  = regs[36];
    if ((writeMask >> 50) & 1ULL) st.socCurveMv[5]  = regs[50];
    if ((writeMask >> 35) & 1ULL) st.socCurveMv[6]  = regs[35];
    if ((writeMask >> 49) & 1ULL) st.socCurveMv[7]  = regs[49];
    if ((writeMask >> 34) & 1ULL) st.socCurveMv[8]  = regs[34];
    if ((writeMask >> 48) & 1ULL) st.socCurveMv[9]  = regs[48];
    if ((writeMask >> 53) & 1ULL) st.socCurveMv[10] = regs[53];
    if ((writeMask >> 3)  & 1ULL) {
      uint16_t endV = regs[3];
      uint16_t cap10 = st.socCurveMv[1];
      st.socCurveMv[0] = (endV >= 1000 && endV <= 4500 && (cap10 < 1000 || endV <= cap10)) ? endV : 0;
    }
  }
  st.socCurveRead = isValidSocCurve(st.socCurveMv);
}

inline void checkHubNodesBmsAbsence(unsigned long nowMs) {
  if (hubNodes == nullptr) return;
  for (int i = 0; i < MESH_MAX_NODES; i++) {
    HubNodeState& st = hubNodes[i];
    bool nodeOnline = isHubNodeOnline((uint8_t)i);
    bool bmsActive = nodeOnline && st.bmsConnected;
    if (bmsActive) {
      st.bmsOfflineSinceMs = 0;
      continue;
    }
    if (st.bmsOfflineSinceMs == 0) {
      if (st.hasData || st.socCurveRead) {
        st.bmsOfflineSinceMs = (st.lastSeenMs > 0 && !nodeOnline) ? st.lastSeenMs : nowMs;
      }
    } else if ((nowMs - st.bmsOfflineSinceMs) >= BMS_LONG_ABSENCE_MS) {
      if (st.socCurveRead || st.covpMv != 0 || st.cuvpMv != 0) {
        st.covpMv = 0;
        st.cuvpMv = 0;
        st.chemCode = CHEM_UNKNOWN;
        memset(st.socCurveMv, 0, sizeof(st.socCurveMv));
        st.socCurveRead = false;
      }
    }
  }
}

// ─── Hub Network ESP32 Device Registry (up to 16 entries, keyed by MAC) ───
#define HUB_DEVICES_MAX        16
#define HUB_DEVICE_ONLINE_MS   90000UL

struct HubDeviceEntry {
  bool          used;
  bool          known;
  uint8_t       mac[6];
  uint8_t       role;
  char          name[24];
  char          fwVersion[16];
  char          imageKey[32];
  uint8_t       bmsCount;
  uint32_t      staIp;
  char          apSsid[32];
  uint32_t      uptimeSec;
  unsigned long lastSeenMs;
  uint16_t      usedSlotsMask; // BMS battery slots (1..10) currently enabled on this Node
  bool          bound;         // True if this Node board MAC is bound to this Hub
  uint8_t       nodeId;        // Board primary ID (1=Hub, 2..10=Node, 0=unknown/Repeater)
  bool          hasHubBoundField;   // True if Node's MSG_DEVICE_INFO included hubBound/boundHubMac tail
  bool          peerHubBound;       // Raw hubBound flag reported by Node
  bool          peerHubBoundToSelf; // True if Node reported hubBound==1 && boundHubMac == this Hub MAC
  bool          hasOtaFlags;        // True if Node's MSG_DEVICE_INFO included otaFlags tail
  uint8_t       otaFlags;           // Cached MESH_DEV_OTA_FLAG_* bitmask from Node
};

#pragma pack(push, 1)
struct HubDevicePersist {
  uint8_t used;
  uint8_t mac[6];
  uint8_t role;
  char    name[24];
};

struct HubNodeBindPersist {
  uint8_t hasBoundMac;
  uint8_t mac[6];
};
#pragma pack(pop)

inline void saveHubNodeBindingsNvs() {
  if (!hubNodes) return;
  HubNodeBindPersist buf[MESH_MAX_NODES];
  memset(buf, 0, sizeof(buf));
  for (int i = 1; i < MESH_MAX_NODES; i++) {
    if (hubNodes[i].hasBoundMac && isMacNonZero(hubNodes[i].boundMac)) {
      buf[i].hasBoundMac = 1;
      memcpy(buf[i].mac, hubNodes[i].boundMac, 6);
    }
  }
  Preferences p;
  p.begin("hub_devs", false);
  p.putBytes("nodes", buf, sizeof(buf));
  p.end();
}

inline bool isHubNodeMacAllowed(uint8_t nodeId, const uint8_t* srcMac) {
  if (nodeId < 2 || nodeId > MESH_MAX_NODES || !hubNodes) return true;
  const HubNodeState& st = hubNodes[nodeId - 1];
  if (!st.hasBoundMac) return true;
  return (srcMac != nullptr && memcmp(srcMac, st.boundMac, 6) == 0);
}

inline bool isMacBoundToAnyNode(const uint8_t mac[6], uint8_t* outNodeId = nullptr) {
  if (!hubNodes || !mac) return false;
  for (int i = 1; i < MESH_MAX_NODES; i++) {
    if (hubNodes[i].hasBoundMac && memcmp(hubNodes[i].boundMac, mac, 6) == 0) {
      if (outNodeId) *outNodeId = (uint8_t)(i + 1);
      return true;
    }
  }
  return false;
}

inline bool bindHubNodeMac(uint8_t nodeId, const uint8_t mac[6]) {
  if (nodeId < 2 || nodeId > MESH_MAX_NODES || !hubNodes || !isMacNonZero(mac)) return false;
  uint8_t idx = nodeId - 1;
  HubNodeState& st = hubNodes[idx];
  bool macChanged = (!st.hasBoundMac || memcmp(st.boundMac, mac, 6) != 0);
  if (macChanged) {
    // Clear stale telemetry from any previous device occupying this slot
    st.hasData = false;
    st.bmsConnected = false;
    st.lastSeenMs = 0;
    st.staIp = 0;
    st.hasMac = false;
    memset(st.mac, 0, 6);
  }
  memcpy(st.boundMac, mac, 6);
  st.hasBoundMac = true;
  markHubNodeKnown(nodeId);
  saveHubNodeBindingsNvs();
  char macStr[18];
  formatMacAddress(mac, macStr, sizeof(macStr));
  Serial.printf("[Hub] Node #%u bound to MAC %s\n", (unsigned)nodeId, macStr);
  return true;
}

inline bool unbindHubNodeMac(uint8_t nodeId) {
  if (nodeId < 2 || nodeId > MESH_MAX_NODES || !hubNodes) return false;
  uint8_t idx = nodeId - 1;
  HubNodeState& st = hubNodes[idx];
  st.hasBoundMac = false;
  memset(st.boundMac, 0, 6);
  st.hasData = false;
  st.bmsConnected = false;
  st.lastSeenMs = 0;
  st.staIp = 0;
  st.hasMac = false;
  memset(st.mac, 0, 6);
  saveHubNodeBindingsNvs();
  clearHubSlotConflictsForNode(nodeId);
  Serial.printf("[Hub] Node #%u unbound\n", (unsigned)nodeId);
  return true;
}

inline HubDeviceEntry hubDevices[HUB_DEVICES_MAX];

inline bool isHubDeviceOnline(const unsigned long lastSeenMs) {
  if (lastSeenMs == 0) return false;
  return (millis() - lastSeenMs) <= HUB_DEVICE_ONLINE_MS;
}

inline uint16_t getHubReservedSlotsMaskEx(const uint8_t* excludeMac) {
  uint16_t mask = hubLocalBatEnabled ? (1u << 0) : 0u; // Slot #1 reserved ONLY when Hub local battery is enabled
  if (hubNodes != nullptr) {
    for (uint8_t i = 0; i < MESH_MAX_NODES; i++) {
      if (i == 0 && hubLocalBatEnabled) continue;
      // Reserve slot only when actual battery telemetry exists (not merely a bound Node board without BMS)
      if (hubNodes[i].hasData) {
        if (excludeMac != nullptr && hubNodes[i].hasOwnerMac && memcmp(hubNodes[i].ownerMac, excludeMac, 6) == 0) {
          continue;
        }
        mask |= (uint16_t)(1u << i);
      }
    }
  }
  for (int i = 0; i < HUB_DEVICES_MAX; i++) {
    const HubDeviceEntry& d = hubDevices[i];
    if (!d.used || d.role != ROLE_BMS_NODE) continue;
    if (!isHubDeviceOnline(d.lastSeenMs)) continue;
    if (excludeMac != nullptr && memcmp(d.mac, excludeMac, 6) == 0) continue;
    mask |= (uint16_t)(d.usedSlotsMask & 0x03FFu);
  }
  return mask;
}

inline const HubDeviceEntry* findOnlineHubDeviceByMac(const uint8_t mac[6]) {
  if (!mac || !isMacNonZero(mac)) return nullptr;
  for (int i = 0; i < HUB_DEVICES_MAX; i++) {
    const HubDeviceEntry& d = hubDevices[i];
    if (!d.used || d.role != ROLE_BMS_NODE) continue;
    if (!isHubDeviceOnline(d.lastSeenMs)) continue;
    if (memcmp(d.mac, mac, 6) == 0) return &d;
  }
  return nullptr;
}

inline const HubDeviceEntry* findHubDeviceByMacAny(const uint8_t mac[6]) {
  if (!mac || !isMacNonZero(mac)) return nullptr;
  for (int i = 0; i < HUB_DEVICES_MAX; i++) {
    const HubDeviceEntry& d = hubDevices[i];
    if (!d.used) continue;
    if (memcmp(d.mac, mac, 6) == 0) return &d;
  }
  return nullptr;
}

inline bool isHubVersionLegacyNoAirBind(const char* ver) {
  if (!ver || !ver[0]) return false;
  const char* s = (ver[0] == 'v' || ver[0] == 'V') ? (ver + 1) : ver;
  int maj = 0, minV = 0, pat = 0;
  if (sscanf(s, "%d.%d.%d", &maj, &minV, &pat) != 3) return false;
  if (maj < 1) return true;
  if (maj == 1 && minV == 0 && pat <= 86) return true;
  return false;
}

inline bool isHubVersionBelow1089(const char* ver) {
  if (!ver || !ver[0]) return false;
  const char* s = (ver[0] == 'v' || ver[0] == 'V') ? (ver + 1) : ver;
  int maj = 0, minV = 0, pat = 0;
  if (sscanf(s, "%d.%d.%d", &maj, &minV, &pat) != 3) return false;
  if (maj < 1) return true;
  if (maj == 1 && minV == 0 && pat < 89) return true;
  return false;
}

inline void computeHubNodeOtaPaths(bool isLocalHubSlot, bool boardOnline, const char* effVer,
                                   const HubDeviceEntry* anyDev,
                                   bool& outDirect, bool& outMesh,
                                   const char*& outDirectReason, const char*& outMeshReason) {
  if (isLocalHubSlot) {
    outDirect = wifiConnected;
    outMesh = false;
    outDirectReason = wifiConnected ? "ok" : "no_wifi";
    outMeshReason = "hub_self";
    return;
  }
  if (isHubVersionBelow1089(effVer)) {
    outDirect = false;
    outMesh = false;
    outDirectReason = "legacy_fw";
    outMeshReason = "legacy_fw";
    return;
  }
  if (!boardOnline) {
    outDirect = false;
    outMesh = false;
    outDirectReason = "node_offline";
    outMeshReason = "node_offline";
    return;
  }
  if (anyDev != nullptr && anyDev->hasOtaFlags) {
    uint8_t f = anyDev->otaFlags;
    if ((f & MESH_DEV_OTA_FLAG_WIFI_OK) == 0) {
      outDirect = false;
      outDirectReason = "no_wifi";
    } else if ((f & MESH_DEV_OTA_FLAG_INTERNET_KNOWN) != 0 && (f & MESH_DEV_OTA_FLAG_INTERNET_OK) == 0) {
      outDirect = false;
      outDirectReason = "no_internet";
    } else if ((f & MESH_DEV_OTA_FLAG_DIRECT_FAIL_COOL) != 0) {
      outDirect = false;
      outDirectReason = "direct_cooldown";
    } else {
      outDirect = true;
      outDirectReason = "ok";
    }
    if ((f & MESH_DEV_OTA_FLAG_KNOWN_HUB_MAC) == 0) {
      outMesh = false;
      outMeshReason = "known_hub_missing";
    } else if (anyDev->hasHubBoundField && anyDev->peerHubBound && !anyDev->peerHubBoundToSelf) {
      outMesh = false;
      outMeshReason = "bound_other_hub";
    } else {
      outMesh = true;
      outMeshReason = "ok";
    }
    return;
  }
  if (anyDev != nullptr && anyDev->staIp != 0) {
    outDirect = true;
    outDirectReason = "ok";
  } else {
    outDirect = false;
    outDirectReason = "no_wifi";
  }
  if (anyDev != nullptr && anyDev->hasHubBoundField && anyDev->peerHubBoundToSelf) {
    outMesh = true;
    outMeshReason = "ok";
  } else if (anyDev != nullptr && anyDev->hasHubBoundField && anyDev->peerHubBound && !anyDev->peerHubBoundToSelf) {
    outMesh = false;
    outMeshReason = "bound_other_hub";
  } else {
    outMesh = false;
    outMeshReason = "known_hub_missing";
  }
}

inline bool hasHubUnconfirmedBoundOrLegacyNode() {
  for (int i = 0; i < HUB_DEVICES_MAX; i++) {
    const HubDeviceEntry& d = hubDevices[i];
    if (!d.used || d.role != ROLE_BMS_NODE) continue;
    if (!isHubDeviceOnline(d.lastSeenMs)) continue;
    if ((d.bound || isHubDeviceMacBound(d.mac)) && !d.peerHubBoundToSelf) return true;
    if (!d.hasHubBoundField || isHubVersionLegacyNoAirBind(d.fwVersion)) return true;
  }
  return false;
}

inline bool isHubNodeBoardOnline(uint8_t idx0to9) {
  if (isHubNodeOnline(idx0to9)) return true;
  if (!hubNodes || idx0to9 >= MESH_MAX_NODES) return false;
  const HubNodeState& st = hubNodes[idx0to9];
  if (st.hasOwnerMac && findOnlineHubDeviceByMac(st.ownerMac) != nullptr) return true;
  if (st.hasBoundMac && findOnlineHubDeviceByMac(st.boundMac) != nullptr) return true;
  return false;
}

inline void getHubNodeEffectiveFwInfo(uint8_t idx0to9, String& outVersion, String& outImageKey) {
  outVersion = "";
  outImageKey = "";
  if (!hubNodes || idx0to9 >= MESH_MAX_NODES) return;
  const HubNodeState& st = hubNodes[idx0to9];
  if (st.fwVersion[0] != '\0' && strcmp(st.fwVersion, "unknown") != 0) {
    outVersion = String(st.fwVersion);
  }
  if (st.imageKey[0] != '\0' && strcmp(st.imageKey, "unknown") != 0) {
    outImageKey = String(st.imageKey);
  }
  if (outVersion.length() == 0 || outImageKey.length() == 0) {
    const HubDeviceEntry* dev = nullptr;
    if (st.hasOwnerMac) dev = findOnlineHubDeviceByMac(st.ownerMac);
    if (!dev && st.hasBoundMac) dev = findOnlineHubDeviceByMac(st.boundMac);
    if (dev != nullptr) {
      if (outVersion.length() == 0 && dev->fwVersion[0] != '\0') outVersion = String(dev->fwVersion);
      if (outImageKey.length() == 0 && dev->imageKey[0] != '\0') outImageKey = String(dev->imageKey);
    }
  }
}

inline void _saveHubDevicesNvs() {
  Preferences p;
  p.begin("hub_devs", false);
  HubDevicePersist buf[HUB_DEVICES_MAX];
  memset(buf, 0, sizeof(buf));
  uint8_t selfMac[6];
  _getLocalStaMac(selfMac);
  int w = 0;
  for (int i = 0; i < HUB_DEVICES_MAX && w < HUB_DEVICES_MAX; i++) {
    if (!hubDevices[i].used || !hubDevices[i].known) continue;
    if (memcmp(hubDevices[i].mac, selfMac, 6) == 0) continue; // Hub re-adds itself dynamically
    buf[w].used = 1;
    memcpy(buf[w].mac, hubDevices[i].mac, 6);
    buf[w].role = hubDevices[i].role;
    strncpy(buf[w].name, hubDevices[i].name, sizeof(buf[w].name) - 1);
    buf[w].name[sizeof(buf[w].name) - 1] = '\0';
    w++;
  }
  p.putBytes("list", buf, sizeof(buf));
  p.end();
}

inline void _saveHubBoundMacsNvs() {
  uint8_t macs[HUB_DEVICES_MAX][6];
  memset(macs, 0, sizeof(macs));
  int w = 0;
  for (int i = 0; i < HUB_DEVICES_MAX && w < HUB_DEVICES_MAX; i++) {
    if (!hubDevices[i].used || !hubDevices[i].bound || !isMacNonZero(hubDevices[i].mac)) continue;
    memcpy(macs[w], hubDevices[i].mac, 6);
    w++;
  }
  Preferences p;
  p.begin("hub_devs", false);
  p.putBytes("bound_macs", macs, sizeof(macs));
  p.end();
}

struct HubDeviceNodeIdPersist {
  uint8_t mac[6];
  uint8_t nodeId;
};

inline void _saveHubDeviceNodeIdsNvs() {
  HubDeviceNodeIdPersist buf[HUB_DEVICES_MAX];
  memset(buf, 0, sizeof(buf));
  int w = 0;
  for (int i = 0; i < HUB_DEVICES_MAX && w < HUB_DEVICES_MAX; i++) {
    if (!hubDevices[i].used || hubDevices[i].role != ROLE_BMS_NODE) continue;
    if (hubDevices[i].nodeId < 2 || hubDevices[i].nodeId > MESH_MAX_NODES) continue;
    if (!isMacNonZero(hubDevices[i].mac)) continue;
    memcpy(buf[w].mac, hubDevices[i].mac, 6);
    buf[w].nodeId = hubDevices[i].nodeId;
    w++;
  }
  Preferences p;
  p.begin("hub_devs", false);
  p.putBytes("node_ids", buf, sizeof(buf));
  p.end();
}

inline bool isHubDeviceMacBound(const uint8_t mac[6]) {
  if (!mac || !isMacNonZero(mac)) return false;
  for (int i = 0; i < HUB_DEVICES_MAX; i++) {
    if (hubDevices[i].used && hubDevices[i].bound && memcmp(hubDevices[i].mac, mac, 6) == 0) {
      return true;
    }
  }
  return false;
}

inline void clearHubBatterySlot(uint8_t slot1to10) {
  if (slot1to10 < 1 || slot1to10 > MESH_MAX_NODES || !hubNodes) return;
  uint8_t idx = slot1to10 - 1;
  uint16_t bit = (uint16_t)(1u << idx);
  hubKnownMask &= (uint16_t)(~bit);
  Preferences p;
  p.begin("hub_known", false);
  p.putUShort("mask", hubKnownMask);
  char key[10];
  snprintf(key, sizeof(key), "bms_%d", (int)idx);
  p.remove(key);
  p.end();
  HubNodeState& st = hubNodes[idx];
  st.hasData = false;
  st.bmsConnected = false;
  st.lastSeenMs = 0;
  st.hasOwnerMac = false;
  memset(st.ownerMac, 0, 6);
  st.hasMac = false;
  memset(st.mac, 0, 6);
  st.staIp = 0;
  st.totalVoltage = 0.0f;
  st.current = 0.0f;
  st.capacityRemaining = 0.0f;
  st.capacityTotal = 0.0f;
  st.soc = 0;
  st.cellCount = 0;
  st.name[0] = '\0';
  st.bmsName[0] = '\0';
  st.fwVersion[0] = '\0';
  st.imageKey[0] = '\0';
  st.chipCode[0] = '\0';
  _saveHubSlotOwnersNvs();
  clearHubSlotConflictsForNode(slot1to10);
}

inline void setHubLocalBatEnabled(bool enabled) {
  hubLocalBatEnabled = enabled;
  Preferences p;
  p.begin("mesh_cfg", false);
  p.putUChar("hub_bat_en", enabled ? 1 : 0);
  p.end();
  if (!enabled && hubNodes != nullptr && !hubNodes[0].hasOwnerMac) {
    clearHubBatterySlot(1);
  }
  if (enabled) {
    Serial.println("[Hub] Local battery on slot #1 ENABLED");
  } else {
    Serial.println("[Hub] Local battery on slot #1 DISABLED (slot #1 released for Nodes)");
  }
}

inline bool bindHubDeviceMac(const uint8_t mac[6]) {
  if (!mac || !isMacNonZero(mac)) return false;
  int idx = -1;
  for (int i = 0; i < HUB_DEVICES_MAX; i++) {
    if (hubDevices[i].used && memcmp(hubDevices[i].mac, mac, 6) == 0) { idx = i; break; }
  }
  if (idx < 0) {
    for (int i = 0; i < HUB_DEVICES_MAX; i++) {
      if (!hubDevices[i].used) { idx = i; break; }
    }
    if (idx < 0) return false;
    memset(&hubDevices[idx], 0, sizeof(HubDeviceEntry));
    hubDevices[idx].used = true;
    hubDevices[idx].known = true;
    hubDevices[idx].role = ROLE_BMS_NODE;
    memcpy(hubDevices[idx].mac, mac, 6);
  }
  hubDevices[idx].known = true;
  hubDevices[idx].bound = true;
  _saveHubDevicesNvs();
  _saveHubBoundMacsNvs();
  char macStr[18];
  formatMacAddress(mac, macStr, sizeof(macStr));
  Serial.printf("[Hub] Device board bound by MAC %s\n", macStr);
  return true;
}

inline bool unbindHubDeviceMac(const uint8_t mac[6]) {
  if (!mac || !isMacNonZero(mac)) return false;
  for (int i = 0; i < HUB_DEVICES_MAX; i++) {
    if (hubDevices[i].used && memcmp(hubDevices[i].mac, mac, 6) == 0) {
      hubDevices[i].bound = false;
    }
  }
  if (hubNodes != nullptr) {
    for (int i = 0; i < MESH_MAX_NODES; i++) {
      if (hubNodes[i].hasOwnerMac && memcmp(hubNodes[i].ownerMac, mac, 6) == 0) {
        clearHubBatterySlot((uint8_t)(i + 1));
      }
      if (i >= 1 && hubNodes[i].hasBoundMac && memcmp(hubNodes[i].boundMac, mac, 6) == 0) {
        hubNodes[i].hasBoundMac = false;
        memset(hubNodes[i].boundMac, 0, 6);
      }
    }
    saveHubNodeBindingsNvs();
  }
  _saveHubBoundMacsNvs();
  char macStr[18];
  formatMacAddress(mac, macStr, sizeof(macStr));
  Serial.printf("[Hub] Device board unbound by MAC %s\n", macStr);
  return true;
}

inline int _findHubDeviceByMac(const uint8_t mac[6]) {
  for (int i = 0; i < HUB_DEVICES_MAX; i++) {
    if (hubDevices[i].used && memcmp(hubDevices[i].mac, mac, 6) == 0) return i;
  }
  return -1;
}

inline void refreshHubSelfDevice() {
  uint8_t selfMac[6];
  _getLocalStaMac(selfMac);
  int idx = _findHubDeviceByMac(selfMac);
  if (idx < 0) {
    for (int i = 0; i < HUB_DEVICES_MAX; i++) {
      if (!hubDevices[i].used) { idx = i; break; }
    }
    if (idx < 0) idx = 0;
    memset(&hubDevices[idx], 0, sizeof(HubDeviceEntry));
    hubDevices[idx].used = true;
    hubDevices[idx].known = true;
    memcpy(hubDevices[idx].mac, selfMac, 6);
  }
  HubDeviceEntry& d = hubDevices[idx];
  d.role = ROLE_WIFI_HUB;
  d.nodeId = 1;
  String selfName = nodeName.length() > 0 ? nodeName : String("Wi-Fi Hub");
  strncpy(d.name, selfName.c_str(), sizeof(d.name) - 1);
  d.name[sizeof(d.name) - 1] = '\0';
  strncpy(d.fwVersion, FW_VERSION, sizeof(d.fwVersion) - 1);
  d.fwVersion[sizeof(d.fwVersion) - 1] = '\0';
  strncpy(d.imageKey, FW_IMAGE_KEY, sizeof(d.imageKey) - 1);
  d.imageKey[sizeof(d.imageKey) - 1] = '\0';
  uint8_t localBat = 0;
  if (bmsSlots[0].mac.length() > 0 || bmsSlots[0].connected || (hubNodes && hubNodes[0].bmsConnected)) {
    localBat = 1;
  }
  d.bmsCount = localBat;
  d.staIp = wifiConnected ? (uint32_t)localIP : 0;
  String ap = getRoleAPName();
  strncpy(d.apSsid, ap.c_str(), sizeof(d.apSsid) - 1);
  d.apSsid[sizeof(d.apSsid) - 1] = '\0';
  d.uptimeSec = (uint32_t)(millis() / 1000UL);
  d.lastSeenMs = millis();
  if (d.lastSeenMs == 0) d.lastSeenMs = 1;
}

inline void getHubSlotOwnerInfo(uint8_t idx0to9, uint8_t& outOwnerNodeId, String& outOwnerNodeName) {
  outOwnerNodeId = 0;
  outOwnerNodeName = "";
  if (idx0to9 >= MESH_MAX_NODES) return;
  if (idx0to9 == 0 && hubLocalBatEnabled) {
    outOwnerNodeId = 1;
    outOwnerNodeName = nodeName.length() > 0 ? nodeName : String("Wi-Fi Hub");
    return;
  }
  const uint8_t* ownerMacPtr = nullptr;
  if (hubNodes != nullptr) {
    const HubNodeState& st = hubNodes[idx0to9];
    ownerMacPtr = st.hasOwnerMac ? st.ownerMac : ((idx0to9 >= 1 && st.hasBoundMac) ? st.boundMac : nullptr);
  }
  if (ownerMacPtr != nullptr && isMacNonZero(ownerMacPtr)) {
    int dIdx = _findHubDeviceByMac(ownerMacPtr);
    if (dIdx >= 0) {
      outOwnerNodeId = hubDevices[dIdx].nodeId;
      if (hubDevices[dIdx].name[0] != '\0') {
        outOwnerNodeName = String(hubDevices[dIdx].name);
      }
    }
    if (outOwnerNodeId == 0) {
      for (int p = 0; p < MESH_DISCOVERY_MAX; p++) {
        if (discoveredPeers[p].used &&
            discoveredPeers[p].roleGuess == ROLE_BMS_NODE &&
            discoveredPeers[p].nodeId >= 2 && discoveredPeers[p].nodeId <= MESH_MAX_NODES &&
            memcmp(discoveredPeers[p].mac, ownerMacPtr, 6) == 0) {
          outOwnerNodeId = discoveredPeers[p].nodeId;
          break;
        }
      }
    }
    return;
  }
  uint16_t slotBit = (uint16_t)(1u << idx0to9);
  for (int i = 0; i < HUB_DEVICES_MAX; i++) {
    const HubDeviceEntry& d = hubDevices[i];
    if (!d.used || d.role != ROLE_BMS_NODE) continue;
    if (!isHubDeviceOnline(d.lastSeenMs)) continue;
    if ((d.usedSlotsMask & slotBit) != 0) {
      outOwnerNodeId = d.nodeId;
      if (d.name[0] != '\0') outOwnerNodeName = String(d.name);
      return;
    }
  }
}

inline void loadHubDevices() {
  memset(hubDevices, 0, sizeof(hubDevices));
  hubDeviceTableFull = false;
  Preferences p;
  p.begin("hub_devs", true);
  size_t len = p.getBytesLength("list");
  if (len == sizeof(HubDevicePersist) * HUB_DEVICES_MAX) {
    HubDevicePersist buf[HUB_DEVICES_MAX];
    p.getBytes("list", buf, sizeof(buf));
    for (int i = 0; i < HUB_DEVICES_MAX; i++) {
      if (!buf[i].used) continue;
      bool zeroMac = true;
      for (int b = 0; b < 6; b++) if (buf[i].mac[b] != 0) zeroMac = false;
      if (zeroMac) continue;
      int slot = -1;
      for (int j = 0; j < HUB_DEVICES_MAX; j++) {
        if (!hubDevices[j].used) { slot = j; break; }
      }
      if (slot < 0) break;
      hubDevices[slot].used = true;
      hubDevices[slot].known = true;
      memcpy(hubDevices[slot].mac, buf[i].mac, 6);
      hubDevices[slot].role = buf[i].role;
      strncpy(hubDevices[slot].name, buf[i].name, sizeof(hubDevices[slot].name) - 1);
      hubDevices[slot].name[sizeof(hubDevices[slot].name) - 1] = '\0';
      hubDevices[slot].lastSeenMs = 0; // offline until heard again
    }
  }
  if (hubNodes != nullptr) {
    size_t bindLen = p.getBytesLength("nodes");
    if (bindLen == sizeof(HubNodeBindPersist) * MESH_MAX_NODES) {
      HubNodeBindPersist binds[MESH_MAX_NODES];
      p.getBytes("nodes", binds, sizeof(binds));
      for (int i = 1; i < MESH_MAX_NODES; i++) {
        if (binds[i].hasBoundMac && isMacNonZero(binds[i].mac)) {
          hubNodes[i].hasBoundMac = true;
          memcpy(hubNodes[i].boundMac, binds[i].mac, 6);
        } else {
          hubNodes[i].hasBoundMac = false;
          memset(hubNodes[i].boundMac, 0, 6);
        }
      }
    }
  }
  // Load MAC-based board bindings (separate key so HubDevicePersist layout stays intact)
  size_t bMacLen = p.getBytesLength("bound_macs");
  bool migratedLegacy = false;
  if (bMacLen == sizeof(uint8_t) * 6 * HUB_DEVICES_MAX) {
    uint8_t macs[HUB_DEVICES_MAX][6];
    p.getBytes("bound_macs", macs, sizeof(macs));
    for (int i = 0; i < HUB_DEVICES_MAX; i++) {
      if (!isMacNonZero(macs[i])) continue;
      int slot = _findHubDeviceByMac(macs[i]);
      if (slot < 0) {
        for (int j = 0; j < HUB_DEVICES_MAX; j++) {
          if (!hubDevices[j].used) { slot = j; break; }
        }
        if (slot < 0) continue;
        memset(&hubDevices[slot], 0, sizeof(HubDeviceEntry));
        hubDevices[slot].used = true;
        hubDevices[slot].known = true;
        hubDevices[slot].role = ROLE_BMS_NODE;
        memcpy(hubDevices[slot].mac, macs[i], 6);
      }
      hubDevices[slot].bound = true;
    }
  }
  // One-time seamless migration of legacy per-slot boundMac entries into board MAC bindings
  if (hubNodes != nullptr) {
    for (int i = 1; i < MESH_MAX_NODES; i++) {
      if (hubNodes[i].hasBoundMac && isMacNonZero(hubNodes[i].boundMac) && !isHubDeviceMacBound(hubNodes[i].boundMac)) {
        int slot = _findHubDeviceByMac(hubNodes[i].boundMac);
        if (slot < 0) {
          for (int j = 0; j < HUB_DEVICES_MAX; j++) {
            if (!hubDevices[j].used) { slot = j; break; }
          }
          if (slot >= 0) {
            memset(&hubDevices[slot], 0, sizeof(HubDeviceEntry));
            hubDevices[slot].used = true;
            hubDevices[slot].known = true;
            hubDevices[slot].role = ROLE_BMS_NODE;
            memcpy(hubDevices[slot].mac, hubNodes[i].boundMac, 6);
          }
        }
        if (slot >= 0) {
          hubDevices[slot].bound = true;
          migratedLegacy = true;
        }
      }
    }
  }
  size_t nidLen = p.getBytesLength("node_ids");
  if (nidLen == sizeof(HubDeviceNodeIdPersist) * HUB_DEVICES_MAX) {
    HubDeviceNodeIdPersist ids[HUB_DEVICES_MAX];
    p.getBytes("node_ids", ids, sizeof(ids));
    for (int i = 0; i < HUB_DEVICES_MAX; i++) {
      if (!isMacNonZero(ids[i].mac) || ids[i].nodeId < 2 || ids[i].nodeId > MESH_MAX_NODES) continue;
      int slot = _findHubDeviceByMac(ids[i].mac);
      if (slot >= 0 && hubDevices[slot].role == ROLE_BMS_NODE) {
        hubDevices[slot].nodeId = ids[i].nodeId;
      }
    }
  }
  p.end();
  if (migratedLegacy) {
    _saveHubBoundMacsNvs();
  }
  Preferences mc;
  mc.begin("mesh_cfg", true);
  hubLocalBatEnabled = (mc.getUChar("hub_bat_en", 1) != 0);
  mc.end();
  refreshHubSelfDevice();
}

inline bool _isHubDeviceProtectedFromEviction(int devIdx, const uint8_t selfMac[6]) {
  const HubDeviceEntry& d = hubDevices[devIdx];
  if (!d.used) return false;
  if (memcmp(d.mac, selfMac, 6) == 0) return true;
  if (isHubDeviceOnline(d.lastSeenMs)) return true;
  if (d.bound || d.known) return true;
  if (hubNodes != nullptr) {
    for (int s = 0; s < MESH_MAX_NODES; s++) {
      if (hubNodes[s].hasOwnerMac && memcmp(hubNodes[s].ownerMac, d.mac, 6) == 0) return true;
      if (s >= 1 && hubNodes[s].hasBoundMac && memcmp(hubNodes[s].boundMac, d.mac, 6) == 0) return true;
    }
  }
  return false;
}

inline void upsertHubDeviceFromInfo(const MeshDeviceInfoPayload& info, size_t payloadLen, const uint8_t* srcMac, uint8_t hdrNodeId = 0) {
  uint8_t devMac[6];
  bool payloadMacOk = false;
  for (int b = 0; b < 6; b++) if (info.mac[b] != 0) payloadMacOk = true;
  if (payloadMacOk) {
    memcpy(devMac, info.mac, 6);
  } else if (srcMac != nullptr) {
    memcpy(devMac, srcMac, 6);
  } else {
    return;
  }

  uint8_t selfMac[6];
  _getLocalStaMac(selfMac);
  if (memcmp(devMac, selfMac, 6) == 0) return;

  int idx = _findHubDeviceByMac(devMac);
  bool persistChanged = false;
  if (idx < 0) {
    for (int i = 0; i < HUB_DEVICES_MAX; i++) {
      if (!hubDevices[i].used) { idx = i; break; }
    }
    if (idx < 0) {
      // Only overwrite offline entries that are NOT bound, NOT known, and NOT battery slot owners
      unsigned long oldestMs = 0xFFFFFFFFUL;
      for (int i = 0; i < HUB_DEVICES_MAX; i++) {
        if (_isHubDeviceProtectedFromEviction(i, selfMac)) continue;
        if (hubDevices[i].lastSeenMs < oldestMs) {
          oldestMs = hubDevices[i].lastSeenMs;
          idx = i;
        }
      }
      if (idx < 0) {
        static unsigned long lastFullLogMs = 0;
        unsigned long nowMs = millis();
        if (!hubDeviceTableFull || (nowMs - lastFullLogMs) >= 60000UL) {
          lastFullLogMs = nowMs;
          char macStr[18];
          formatMacAddress(devMac, macStr, sizeof(macStr));
          Serial.printf("[Hub] Device table full (%d/%d): cannot add %s (all slots protected)\n",
                        HUB_DEVICES_MAX, HUB_DEVICES_MAX, macStr);
        }
        hubDeviceTableFull = true;
        return;
      }
    }
    memset(&hubDevices[idx], 0, sizeof(HubDeviceEntry));
    hubDevices[idx].used = true;
    hubDevices[idx].known = true;
    memcpy(hubDevices[idx].mac, devMac, 6);
    persistChanged = true;
    bool anyFree = false;
    for (int i = 0; i < HUB_DEVICES_MAX; i++) {
      if (!hubDevices[i].used) { anyFree = true; break; }
    }
    if (anyFree) hubDeviceTableFull = false;
  }

  HubDeviceEntry& d = hubDevices[idx];
  char safeName[24];
  memset(safeName, 0, sizeof(safeName));
  strncpy(safeName, info.name, sizeof(safeName) - 1);
  if (d.role != info.role || strncmp(d.name, safeName, sizeof(d.name) - 1) != 0) {
    persistChanged = true;
  }
  d.role = info.role;
  strncpy(d.name, safeName, sizeof(d.name) - 1);
  d.name[sizeof(d.name) - 1] = '\0';
  strncpy(d.fwVersion, info.fwVersion, sizeof(d.fwVersion) - 1);
  d.fwVersion[sizeof(d.fwVersion) - 1] = '\0';
  strncpy(d.imageKey, info.imageKey, sizeof(d.imageKey) - 1);
  d.imageKey[sizeof(d.imageKey) - 1] = '\0';
  d.bmsCount = info.bmsCount;
  d.staIp = (uint32_t)IPAddress(info.staIp[0], info.staIp[1], info.staIp[2], info.staIp[3]);
  strncpy(d.apSsid, info.apSsid, sizeof(d.apSsid) - 1);
  d.apSsid[sizeof(d.apSsid) - 1] = '\0';
  d.uptimeSec = info.uptimeSec;
  d.lastSeenMs = millis();
  if (d.lastSeenMs == 0) d.lastSeenMs = 1;
  bool hasExtMask = (payloadLen >= offsetof(MeshDeviceInfoPayload, otaFlags));
  d.usedSlotsMask = (info.role == ROLE_BMS_NODE && hasExtMask) ? (uint16_t)(info.usedSlotsMask & 0x03FFu) : 0;
  bool hasBindTail = (payloadLen >= offsetof(MeshDeviceInfoPayload, usedSlotsMask));
  d.hasHubBoundField = hasBindTail;
  if (hasBindTail) {
    d.peerHubBound = (info.hubBound != 0) && isMacNonZero(info.boundHubMac);
    d.peerHubBoundToSelf = d.peerHubBound && (memcmp(info.boundHubMac, selfMac, 6) == 0);
  } else {
    d.peerHubBound = false;
    d.peerHubBoundToSelf = false;
  }
  bool hasOtaFlags = (payloadLen >= sizeof(MeshDeviceInfoPayload));
  d.hasOtaFlags = hasOtaFlags;
  d.otaFlags = hasOtaFlags ? info.otaFlags : 0;

  // Explicit slot disable on a bound Node: when the user turns off a BMS slot on Node web UI,
  // its bit clears in usedSlotsMask -> remove the battery cleanly with NO alarm/warning.
  if (info.role == ROLE_BMS_NODE && hasExtMask && hubNodes != nullptr && isHubDeviceMacBound(devMac)) {
    for (uint8_t s = 1; s <= MESH_MAX_NODES; s++) {
      uint16_t bit = (uint16_t)(1u << (s - 1));
      HubNodeState& st = hubNodes[s - 1];
      if (st.hasOwnerMac && memcmp(st.ownerMac, devMac, 6) == 0 && (d.usedSlotsMask & bit) == 0) {
        clearHubBatterySlot(s);
        Serial.printf("[Hub] Slot #%u explicitly disabled on bound Node — removed cleanly\n", (unsigned)s);
      }
    }
  }

  if (info.role == ROLE_WIFI_HUB) {
    d.nodeId = 1;
  } else if (info.role == ROLE_BMS_NODE) {
    if (hdrNodeId >= 2 && hdrNodeId <= MESH_MAX_NODES && d.nodeId != hdrNodeId) {
      d.nodeId = hdrNodeId;
      _saveHubDeviceNodeIdsNvs();
    }
  } else {
    d.nodeId = 0;
  }

  if (persistChanged) {
    _saveHubDevicesNvs();
  }
}

inline void getHubDeviceCounts(uint8_t& outTotal, uint8_t& outOnline, uint8_t& outNoBat, uint8_t& outHub, uint8_t& outNode, uint8_t& outRepeater) {
  refreshHubSelfDevice();
  outTotal = outOnline = outNoBat = outHub = outNode = outRepeater = 0;
  uint8_t selfMac[6];
  _getLocalStaMac(selfMac);
  for (int i = 0; i < HUB_DEVICES_MAX; i++) {
    const HubDeviceEntry& d = hubDevices[i];
    if (!d.used) continue;
    outTotal++;
    bool isSelf = (memcmp(d.mac, selfMac, 6) == 0);
    if (isSelf || isHubDeviceOnline(d.lastSeenMs)) outOnline++;
    if (d.bmsCount == 0 && d.role != ROLE_WIFI_HUB) outNoBat++;
    if (d.role == ROLE_WIFI_HUB) outHub++;
    else if (d.role == ROLE_REPEATER) outRepeater++;
    else outNode++;
  }
}

inline bool forgetHubDevice(const uint8_t mac[6], int& outErrCode) {
  // outErrCode: 0=ok, 1=not found, 2=self, 3=online
  uint8_t selfMac[6];
  _getLocalStaMac(selfMac);
  if (memcmp(mac, selfMac, 6) == 0) { outErrCode = 2; return false; }
  int idx = _findHubDeviceByMac(mac);
  if (idx < 0) { outErrCode = 1; return false; }
  if (isHubDeviceOnline(hubDevices[idx].lastSeenMs)) { outErrCode = 3; return false; }
  memset(&hubDevices[idx], 0, sizeof(HubDeviceEntry));
  hubDeviceTableFull = false;
  _saveHubDevicesNvs();
  outErrCode = 0;
  return true;
}

inline bool isForeignBoundDeviceInfo(const MeshDeviceInfoPayload& di, size_t payloadLen) {
  if (payloadLen < offsetof(MeshDeviceInfoPayload, usedSlotsMask)) return false;
  if (di.hubBound == 0 || !isMacNonZero(di.boundHubMac)) return false;
  uint8_t selfMac[6];
  _getLocalStaMac(selfMac);
  return memcmp(di.boundHubMac, selfMac, 6) != 0;
}

inline void removeForeignPeerAndDevice(const uint8_t mac[6]) {
  if (!mac || !isMacNonZero(mac)) return;
  for (int i = 0; i < MESH_DISCOVERY_MAX; i++) {
    if (discoveredPeers[i].used && memcmp(discoveredPeers[i].mac, mac, 6) == 0) {
      discoveredPeers[i].used = false;
    }
  }
  if (!isMacBoundToAnyNode(mac)) {
    int idx = _findHubDeviceByMac(mac);
    if (idx >= 0) {
      memset(&hubDevices[idx], 0, sizeof(HubDeviceEntry));
      hubDeviceTableFull = false;
      _saveHubDevicesNvs();
    }
  }
}

// Hub ID=1 conflict tracking (external devices claiming reserved slot 1)
#define HUB_ID_CONFLICT_MAX 8
#define HUB_ID_CONFLICT_TTL_MS 120000UL
struct HubIdConflict {
  bool          used;
  uint8_t       mac[6];
  unsigned long lastSeenMs;
  uint32_t      count;
};
inline HubIdConflict hubIdConflicts[HUB_ID_CONFLICT_MAX];

// Hub slot conflict tracking (ID=1 reserved + IDs 2..10 collisions / unbound claims / offline-picked overlaps)
#define HUB_SLOT_CONFLICT_MAX 12
struct HubSlotConflict {
  bool          used;
  uint8_t       nodeId;      // 1..10
  uint8_t       mac[6];
  uint32_t      staIp;
  char          nodeName[24];
  uint8_t       reason;      // 1=id1_reserved, 2=bound_mac_mismatch, 3=unverified_slot_collision, 4=reserved_unbound_claimed
  unsigned long lastSeenMs;
  uint32_t      count;
};
inline HubSlotConflict hubSlotConflicts[HUB_SLOT_CONFLICT_MAX];

inline void clearHubSlotConflictsForNode(uint8_t nodeId) {
  for (int i = 0; i < HUB_SLOT_CONFLICT_MAX; i++) {
    if (hubSlotConflicts[i].used && hubSlotConflicts[i].nodeId == nodeId) {
      hubSlotConflicts[i].used = false;
    }
  }
}

inline void enrichHubSlotConflictInfo(const uint8_t mac[6], uint32_t staIp, const char* name) {
  if (!mac) return;
  for (int i = 0; i < HUB_SLOT_CONFLICT_MAX; i++) {
    HubSlotConflict& c = hubSlotConflicts[i];
    if (c.used && memcmp(c.mac, mac, 6) == 0) {
      if (staIp != 0) c.staIp = staIp;
      if (name && name[0] != '\0') {
        strncpy(c.nodeName, name, sizeof(c.nodeName) - 1);
        c.nodeName[sizeof(c.nodeName) - 1] = '\0';
      }
    }
  }
}

inline void recordHubSlotConflict(uint8_t nodeId, const uint8_t* mac, uint32_t staIp, const char* name, uint8_t reason) {
  if (!mac || nodeId < 1 || nodeId > MESH_MAX_NODES) return;
  unsigned long now = millis();
  int emptyIdx = -1;
  int oldestIdx = 0;
  unsigned long oldestMs = 0xFFFFFFFFUL;
  for (int i = 0; i < HUB_SLOT_CONFLICT_MAX; i++) {
    HubSlotConflict& c = hubSlotConflicts[i];
    if (c.used) {
      if (c.nodeId == nodeId && memcmp(c.mac, mac, 6) == 0) {
        c.lastSeenMs = now;
        c.count++;
        c.reason = reason;
        if (staIp != 0) c.staIp = staIp;
        if (name && name[0] != '\0') {
          strncpy(c.nodeName, name, sizeof(c.nodeName) - 1);
          c.nodeName[sizeof(c.nodeName) - 1] = '\0';
        }
        return;
      }
      if (c.lastSeenMs < oldestMs) {
        oldestMs = c.lastSeenMs;
        oldestIdx = i;
      }
    } else if (emptyIdx < 0) {
      emptyIdx = i;
    }
  }
  int target = (emptyIdx >= 0) ? emptyIdx : oldestIdx;
  HubSlotConflict& dst = hubSlotConflicts[target];
  memset(&dst, 0, sizeof(dst));
  dst.used = true;
  dst.nodeId = nodeId;
  memcpy(dst.mac, mac, 6);
  dst.staIp = staIp;
  if (name && name[0] != '\0') {
    strncpy(dst.nodeName, name, sizeof(dst.nodeName) - 1);
    dst.nodeName[sizeof(dst.nodeName) - 1] = '\0';
  }
  dst.reason = reason;
  dst.lastSeenMs = now;
  dst.count = 1;
}

inline void recordHubId1Conflict(const uint8_t* mac) {
  unsigned long now = millis();
  if (!mac) return;
  recordHubSlotConflict(1, mac, 0, nullptr, 1);
  int emptyIdx = -1;
  int oldestIdx = 0;
  unsigned long oldestMs = 0xFFFFFFFFUL;
  for (int i = 0; i < HUB_ID_CONFLICT_MAX; i++) {
    HubIdConflict& c = hubIdConflicts[i];
    if (c.used) {
      if (memcmp(c.mac, mac, 6) == 0) {
        c.lastSeenMs = now;
        c.count++;
        return;
      }
      if (c.lastSeenMs < oldestMs) {
        oldestMs = c.lastSeenMs;
        oldestIdx = i;
      }
    } else if (emptyIdx < 0) {
      emptyIdx = i;
    }
  }
  int target = (emptyIdx >= 0) ? emptyIdx : oldestIdx;
  HubIdConflict& dst = hubIdConflicts[target];
  dst.used = true;
  memcpy(dst.mac, mac, 6);
  dst.lastSeenMs = now;
  dst.count = 1;
}

inline void checkHubDeviceInfoSlotConflicts(const MeshDeviceInfoPayload& di, size_t payloadLen, uint8_t hdrNodeId, const uint8_t* srcMac) {
  if (!hubNodes) return;
  uint8_t devMac[6];
  if (isMacNonZero(di.mac)) memcpy(devMac, di.mac, 6);
  else if (srcMac != nullptr) memcpy(devMac, srcMac, 6);
  else return;
  uint8_t selfMac[6];
  _getLocalStaMac(selfMac);
  if (memcmp(devMac, selfMac, 6) == 0) return;

  uint32_t ipVal = (uint32_t)IPAddress(di.staIp[0], di.staIp[1], di.staIp[2], di.staIp[3]);
  char safeName[24];
  memset(safeName, 0, sizeof(safeName));
  strncpy(safeName, di.name, sizeof(safeName) - 1);
  enrichHubSlotConflictInfo(devMac, ipVal, safeName);

  if (di.role != ROLE_BMS_NODE) return;

  bool hasExtMask = (payloadLen >= sizeof(MeshDeviceInfoPayload));
  uint16_t usedMask = hasExtMask ? di.usedSlotsMask : 0;
  uint16_t unvMask  = hasExtMask ? di.unverifiedSlotsMask : 0;
  if (!hasExtMask && hdrNodeId >= 1 && hdrNodeId <= MESH_MAX_NODES) {
    usedMask |= (uint16_t)(1u << (hdrNodeId - 1));
  }
  uint16_t reservedMask = getHubReservedSlotsMaskEx(devMac);

  bool devIsBound = isHubDeviceMacBound(devMac);
  for (uint8_t s = 1; s <= MESH_MAX_NODES; s++) {
    uint16_t bit = (uint16_t)(1u << (s - 1));
    if ((usedMask & bit) == 0) continue;
    if (s == 1 && hubLocalBatEnabled) {
      recordHubId1Conflict(devMac);
      recordHubSlotConflict(1, devMac, ipVal, safeName, 1);
      continue;
    }
    const HubNodeState& st = hubNodes[s - 1];
    if (st.hasOwnerMac) {
      if (memcmp(st.ownerMac, devMac, 6) != 0) {
        recordHubSlotConflict(s, devMac, ipVal, safeName, 2);
      }
      // Owned by this exact Node board -> no conflict
    } else if (!devIsBound && isHubNodeKnown(s - 1)) {
      recordHubSlotConflict(s, devMac, ipVal, safeName, 4);
    } else if ((unvMask & bit) != 0 && (reservedMask & bit) != 0) {
      recordHubSlotConflict(s, devMac, ipVal, safeName, 3);
    }
  }
}

inline uint8_t getActiveHubId1Conflicts(char* firstMacOut = nullptr, size_t firstMacLen = 0) {
  unsigned long now = millis();
  uint8_t cnt = 0;
  unsigned long newestMs = 0;
  int newestIdx = -1;
  for (int i = 0; i < HUB_ID_CONFLICT_MAX; i++) {
    HubIdConflict& c = hubIdConflicts[i];
    if (c.used && (now - c.lastSeenMs) <= HUB_ID_CONFLICT_TTL_MS) {
      cnt++;
      if (newestIdx < 0 || c.lastSeenMs >= newestMs) {
        newestMs = c.lastSeenMs;
        newestIdx = i;
      }
    }
  }
  if (firstMacOut && firstMacLen >= 18) {
    if (newestIdx >= 0) {
      formatMacAddress(hubIdConflicts[newestIdx].mac, firstMacOut, firstMacLen);
    } else {
      firstMacOut[0] = '\0';
    }
  }
  return cnt;
}

// Pending ACK wait state for Hub
inline volatile bool hubAckReceived = false;
inline uint16_t hubAckWaitReqId = 0;
inline uint8_t hubAckWaitNodeId = 0;
inline MeshAckPayload hubAckData;
inline MeshMosfetAckPayload hubMosfetAckData;
inline uint16_t hubAckDataLen = 0;

// Hub-side Node OTA state & progress
inline bool hubNodeOtaActive = false;
inline uint8_t hubNodeOtaTargetNode = 0;
inline uint8_t hubNodeOtaTargetMac[6] = {0};
inline bool hubNodeOtaHasTargetMac = false;
inline uint32_t hubNodeOtaId = 0;
inline String hubNodeOtaCmdId = "";
inline String hubNodeOtaStateStr = "idle";
inline uint8_t hubNodeOtaPercent = 0;
inline String hubNodeOtaError = "";
inline String hubNodeOtaVersion = "";
inline unsigned long hubNodeOtaStartMs = 0;
inline unsigned long hubNodeOtaLastProgressMs = 0;
inline unsigned long hubNodeOtaRebootWaitStartMs = 0;
inline String hubSavedApPassword = "";
inline String hubTempApPassword = "";
inline uint8_t* hubNodeOtaBinBuffer = nullptr;
inline size_t hubNodeOtaBinSize = 0;
inline char hubNodeOtaBinMd5[33] = {0};

inline volatile bool hubNodeOtaStatusPending = false;
inline uint8_t hubNodeOtaLastReportedState = 0;
inline uint8_t hubNodeOtaLastReportedPercent = 0;
inline uint8_t hubNodeOtaLastReportedError = 0;
inline uint8_t hubNodeOtaLastReportedSource = OTA_SRC_MESH;
inline char hubNodeOtaLastReportedMsg[32] = {0};
inline char hubNodeOtaLastReportedVer[16] = {0};
inline volatile bool hubNodeDirectOtaPending = false;
inline uint8_t hubNodeDirectOtaNode = 0;
inline uint8_t hubNodeDirectOtaState = 0;
inline uint8_t hubNodeDirectOtaPercent = 0;
inline uint8_t hubNodeDirectOtaErr = 0;
inline char hubNodeDirectOtaVer[16] = {0};
inline char hubNodeDirectOtaMsg[32] = {0};
inline MeshOtaRequestPayload hubNodeOtaLastReq;
inline bool hubNodeOtaConfirmed = false;
inline uint8_t hubNodeOtaReqAttempts = 0;
inline unsigned long hubNodeOtaLastReqTxMs = 0;
#else
inline bool hubNodeOtaActive = false;
inline uint8_t* hubNodeOtaBinBuffer = nullptr;
inline size_t hubNodeOtaBinSize = 0;
#endif

#if defined(FW_ROLE_NODE)
inline bool pendingOtaReady = false;
inline uint8_t pendingOtaTargetNodeId = 0;
inline MeshOtaRequestPayload pendingOtaReq;
inline uint32_t activeOtaRequestId = 0;
inline volatile bool pendingRemoteReboot = false;
inline unsigned long pendingRemoteRebootAtMs = 0;
inline uint8_t knownHubMac[6] = {0};
inline bool hasKnownHubMac = false;
inline uint8_t boundHubMac[6] = {0};
inline bool hubBound = false;
inline volatile bool pendingBindReady = false;
inline uint8_t pendingBindAction = 0; // 1 = BIND, 0 = UNBIND
inline uint8_t pendingBindHubMac[6] = {0};
#endif

inline bool isAnyOtaActive() {
  if (otaInProgress || hubNodeOtaActive || nodeOtaInProgress) return true;
  if (otaStatusPhase == "manifest" || otaStatusPhase == "downloading" ||
      otaStatusPhase == "flashing" || otaStatusPhase == "ap_transfer" ||
      otaStatusPhase == "node_flashing" || otaStatusPhase == "verifying" ||
      otaStatusPhase == "rebooting") {
    return true;
  }
  return false;
}

#if defined(FW_ROLE_REPEATER)
// ─── Repeater 48-Entry Circular Dedup Cache ───────────────
#define REPEATER_DEDUP_SIZE 48
struct SeenPacket {
  uint8_t  nodeId;
  uint16_t packetId;
  bool     used;
};
inline SeenPacket repeaterCache[REPEATER_DEDUP_SIZE];
inline uint8_t repeaterCacheIdx = 0;

// Deferred relay queue for Repeater (ring of 8 packets processed in loop)
#define RELAY_QUEUE_SIZE 8
struct RelaySlot {
  bool ready;
  uint8_t len;
  uint8_t buf[250];
};
inline RelaySlot relayQueue[RELAY_QUEUE_SIZE];
inline volatile uint8_t relayWriteIdx = 0;
inline uint8_t relayReadIdx = 0;
#endif

#if defined(FW_ROLE_NODE)
// Deferred command buffer for Node (processed safely inside loop(), never inside WiFi callback)
inline volatile bool pendingNodeCmdReady = false;
inline uint8_t pendingNodeCmdBuf[250];
inline size_t pendingNodeCmdLen = 0;
#endif

// ─── Runtime Mesh State ───────────────────────────────────
inline const uint8_t MESH_BCAST_MAC[6] = {0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF};
inline uint16_t meshSeq = 1;

// ─── CRC16 ────────────────────────────────────────────────
inline uint16_t meshCrc16(const uint8_t* data, size_t len) {
  uint16_t crc = 0xFFFF;
  for (size_t i = 0; i < len; i++) {
    crc ^= (uint16_t)data[i];
    for (int b = 0; b < 8; b++) {
      if (crc & 1) crc = (crc >> 1) ^ 0xA001;
      else crc >>= 1;
    }
  }
  return crc;
}

inline bool verifyMeshPacket(const uint8_t* raw, size_t len) {
  if (len < sizeof(MeshHeader)) return false;
  MeshHeader hdr;
  memcpy(&hdr, raw, sizeof(MeshHeader));
  if (hdr.magic != MESH_MAGIC) return false;
  uint16_t rxCrc = hdr.crc;
  uint8_t tmp[250];
  if (len > sizeof(tmp)) return false;
  memcpy(tmp, raw, len);
  ((MeshHeader*)tmp)->crc = 0;
  return meshCrc16(tmp, len) == rxCrc;
}

inline uint16_t nextPacketId() {
  uint16_t seq = meshSeq++;
  if (meshSeq == 0 || meshSeq >= 0x7FFF) meshSeq = 1;
  return (DEFAULT_DEVICE_ROLE == ROLE_WIFI_HUB) ? (0x8000 | seq) : seq;
}

inline bool sendMeshPacket(uint8_t msgType, uint8_t targetOrSrcNode, uint8_t ttl, const void* payload, size_t payloadLen, uint16_t explicitPktId = 0) {
  if (!meshInitialized) return false;
#if defined(FW_ROLE_NODE)
  // Block battery/command/OTA transmissions while reserved ID=1 is configured in NVS.
  // MSG_DEVICE_INFO uses nodeId=0 and MAC identity, so it remains active for discovery.
  if (nodeId == 1 && msgType != MSG_DEVICE_INFO && msgType != MSG_OTA_STATUS && msgType != MSG_ACK_RESP) return false;
#endif
  size_t totalLen = sizeof(MeshHeader) + payloadLen;
  if (totalLen > 250) return false;

  uint8_t buf[250];
  MeshHeader* hdr = (MeshHeader*)buf;
  hdr->magic = MESH_MAGIC;
  hdr->msgType = msgType;
  hdr->nodeId = targetOrSrcNode;
  hdr->ttl = ttl;
  hdr->packetId = (explicitPktId != 0) ? explicitPktId : nextPacketId();
  hdr->crc = 0;
  if (payload && payloadLen > 0) {
    memcpy(buf + sizeof(MeshHeader), payload, payloadLen);
  }
  hdr->crc = meshCrc16(buf, totalLen);
  diagEspnowTxAttempt++;
  if (esp_now_send(MESH_BCAST_MAC, buf, totalLen) != ESP_OK) {
    diagEspnowTxSubmitFail++;
    diagEspnowErrKind = 1;
    diagEspnowErrPending = true;
    return false;
  }
  return true;
}

// ─── Preferences Load/Save (Role is compile-time fixed) ───
inline void loadMeshConfig() {
  deviceRole = DEFAULT_DEVICE_ROLE;

  Preferences p;
  p.begin("mesh_cfg", false);
  uint8_t storedRole = p.getUChar("role", DEFAULT_DEVICE_ROLE);
  if (storedRole != DEFAULT_DEVICE_ROLE) {
    p.putUChar("role", DEFAULT_DEVICE_ROLE);
    Serial.printf("[Mesh] Ignoring NVS role=%u; enforced firmware role=%u\n",
                  storedRole, DEFAULT_DEVICE_ROLE);
  }
#if defined(FW_ROLE_NODE)
  nodeId = p.getUChar("node_id", 2);
  if (nodeId < 1 || nodeId > MESH_MAX_NODES) nodeId = 2;
  // Do NOT auto-overwrite saved ID=1; leave it as 1 so Node blocks TX and warns user
  if (nodeId == 1) {
    Serial.println("[Mesh] WARNING: Node ID 1 is reserved for the Hub battery! ESP-NOW TX blocked until ID is changed (2..10).");
  }
#else
  nodeId = p.getUChar("node_id", 1);
  if (nodeId < 1 || nodeId > MESH_MAX_NODES) nodeId = 1;
#endif
#if defined(FW_ROLE_NODE)
  nodeName = p.getString("node_name", "Node-" + String(nodeId));
#elif defined(FW_ROLE_REPEATER)
  nodeName = p.getString("node_name", "Repeater");
#else
  nodeName = p.getString("node_name", "Wi-Fi Hub");
#endif
  hubChannel = p.getUChar("channel", MESH_DEFAULT_CH);
  if (hubChannel < 1 || hubChannel > 13) hubChannel = MESH_DEFAULT_CH;
#if defined(FW_ROLE_NODE)
  hubBound = (p.getUChar("hub_bound", 0) != 0);
  nodeOfflineSelectedMask = p.getUShort("off_mask", 0) & 0x03FFu;
  memset(boundHubMac, 0, 6);
  if (hubBound && p.getBytesLength("hub_mac") == 6) {
    p.getBytes("hub_mac", boundHubMac, 6);
    if (isMacNonZero(boundHubMac)) {
      memcpy(knownHubMac, boundHubMac, 6);
      hasKnownHubMac = true;
    } else {
      hubBound = false;
      memset(boundHubMac, 0, 6);
    }
  } else {
    hubBound = false;
  }
#endif
  p.end();

  selectedHubNode = 1;
#if defined(FW_ROLE_NODE)
  if (hubBound) {
    char bMac[18];
    formatMacAddress(boundHubMac, bMac, sizeof(bMac));
    Serial.printf("[Mesh] Role=%d NodeID=%d Name=%s Channel=%d BoundHub=%s\n",
                  deviceRole, nodeId, safeCStr(nodeName.c_str(), "Battery"), hubChannel, bMac);
  } else {
    Serial.printf("[Mesh] Role=%d NodeID=%d Name=%s Channel=%d BoundHub=NONE\n",
                  deviceRole, nodeId, safeCStr(nodeName.c_str(), "Battery"), hubChannel);
  }
#else
  Serial.printf("[Mesh] Role=%d NodeID=%d Name=%s Channel=%d\n",
                deviceRole, nodeId, safeCStr(nodeName.c_str(), "Battery"), hubChannel);
#endif
}

#if defined(FW_ROLE_NODE)
inline void saveNodeHubBinding(const uint8_t mac[6]) {
  if (!isMacNonZero(mac)) return;
  memcpy(boundHubMac, mac, 6);
  hubBound = true;
  memcpy(knownHubMac, mac, 6);
  hasKnownHubMac = true;
  Preferences p;
  p.begin("mesh_cfg", false);
  p.putBytes("hub_mac", boundHubMac, 6);
  p.putUChar("hub_bound", 1);
  p.end();
  char macStr[18];
  formatMacAddress(boundHubMac, macStr, sizeof(macStr));
  Serial.printf("[Node] Bound to Hub MAC %s (saved to NVS)\n", macStr);
}

inline void clearNodeHubBinding() {
  hubBound = false;
  memset(boundHubMac, 0, 6);
  hasKnownHubMac = false;
  memset(knownHubMac, 0, 6);
  Preferences p;
  p.begin("mesh_cfg", false);
  p.remove("hub_mac");
  p.putUChar("hub_bound", 0);
  p.end();
  Serial.println("[Node] Hub MAC binding CLEARED (now open to bind)");
}

inline void saveNodeOfflineMask() {
  Preferences p;
  p.begin("mesh_cfg", false);
  p.putUShort("off_mask", nodeOfflineSelectedMask & 0x03FFu);
  p.end();
}

inline bool isHubReservedMaskFresh() {
  return hubReservedMaskValid && lastHubReservedMaskMs > 0 &&
         (millis() - lastHubReservedMaskMs) <= NODE_HUB_LOST_MS;
}

inline uint16_t getNodeLocalUsedSlotsMask(int excludeBmsSlot) {
  uint16_t mask = 0;
  for (int i = 0; i < MAX_LOCAL_BMS; i++) {
    if (i == excludeBmsSlot) continue;
    uint8_t vid = bmsSlots[i].virtualNodeId;
    if (vid >= 1 && vid <= MESH_MAX_NODES) {
      mask |= (uint16_t)(1u << (vid - 1));
    }
  }
  return mask;
}

inline uint16_t getNodeAllUsedSlotsMask() {
  // Only configured BMS battery slots (1..10) reserve Hub battery slots; primary nodeId is for board identity only
  return getNodeLocalUsedSlotsMask(-1);
}

inline bool isNodeSlotReservedByOther(uint8_t nid, int excludeBmsSlot) {
  if (nid < 1 || nid > MESH_MAX_NODES) return false;
  if (nid == 1 && isHubReservedMaskFresh() && (hubReservedSlotsMask & 0x0001u) != 0) {
    // Allow keeping #1 only if this exact slot already holds it and Hub wasn't blocking it
    if (!(excludeBmsSlot >= 0 && excludeBmsSlot < MAX_LOCAL_BMS &&
          bmsSlots[excludeBmsSlot].virtualNodeId == 1 &&
          (nodeOfflineSelectedMask & 0x0001u) == 0)) {
      return true;
    }
  }
  uint16_t bit = (uint16_t)(1u << (nid - 1));
  if ((getNodeLocalUsedSlotsMask(excludeBmsSlot) & bit) != 0) return true;
  if (!isHubReservedMaskFresh()) return false;
  if ((hubReservedSlotsMask & bit) == 0) return false;
  // Already assigned to this exact BMS slot and not picked offline? Keep allowed.
  if (excludeBmsSlot >= 0 && excludeBmsSlot < MAX_LOCAL_BMS &&
      bmsSlots[excludeBmsSlot].virtualNodeId == nid &&
      (nodeOfflineSelectedMask & bit) == 0) {
    return false;
  }
  return true;
}

inline uint16_t getNodeConflictingSlotsMask() {
  if (!isHubReservedMaskFresh()) return 0;
  uint16_t used = getNodeAllUsedSlotsMask();
  uint16_t overlap = used & hubReservedSlotsMask;
  uint16_t conflicts = (overlap & 0x0001u); // #1 conflicts only when Hub local battery is enabled (bit 0 set in Hub mask)
  // Any BMS slot picked while Hub was offline that now appears reserved on Hub is a conflict
  conflicts |= (overlap & nodeOfflineSelectedMask);
  return conflicts;
}

inline void markNodeOfflineSlotSelected(uint8_t nid) {
  if (nid < 1 || nid > MESH_MAX_NODES) return;
  uint16_t bit = (uint16_t)(1u << (nid - 1));
  if ((nodeOfflineSelectedMask & bit) == 0) {
    nodeOfflineSelectedMask |= bit;
    saveNodeOfflineMask();
  }
}

inline void clearNodeOfflineSlotSelected(uint8_t nid) {
  if (nid < 1 || nid > MESH_MAX_NODES) return;
  uint16_t bit = (uint16_t)(1u << (nid - 1));
  if ((nodeOfflineSelectedMask & bit) != 0) {
    nodeOfflineSelectedMask &= (uint16_t)(~bit);
    saveNodeOfflineMask();
  }
}

inline void clearNodeOfflineSlotsVerifiedFree() {
  if (!isHubReservedMaskFresh() || nodeOfflineSelectedMask == 0) return;
  uint16_t nextMask = nodeOfflineSelectedMask & hubReservedSlotsMask;
  // Also drop bits no longer configured on this Node
  nextMask &= getNodeAllUsedSlotsMask();
  if (nextMask != nodeOfflineSelectedMask) {
    nodeOfflineSelectedMask = nextMask;
    saveNodeOfflineMask();
  }
}
#endif

inline bool saveMeshConfig(uint8_t id, const String& name, uint8_t channel) {
#if defined(FW_ROLE_NODE)
  if (id == 1) return false; // Reserved for Hub local battery
  if (id < 2 || id > MESH_MAX_NODES) id = 2;
#else
  if (id < 1 || id > MESH_MAX_NODES) id = 1;
#endif
  if (channel < 1 || channel > 13) channel = MESH_DEFAULT_CH;
  String cleanName = name;
  cleanName.trim();
#if defined(FW_ROLE_NODE)
  if (cleanName.length() == 0) cleanName = "Node-" + String(id);
#elif defined(FW_ROLE_REPEATER)
  if (cleanName.length() == 0) cleanName = "Repeater";
#else
  if (cleanName.length() == 0) cleanName = "Wi-Fi Hub";
#endif

  Preferences p;
  p.begin("mesh_cfg", false);
  p.putUChar("role", DEFAULT_DEVICE_ROLE);
  p.putUChar("node_id", id);
  p.putString("node_name", cleanName);
  p.putUChar("channel", channel);
  p.end();

  deviceRole = DEFAULT_DEVICE_ROLE;
  nodeId = id;
  nodeName = cleanName;
  hubChannel = channel;
  saveBackupSettingsToNvs();
  return true;
}

// ─── Hybrid Web & AP Power Management ─────────────────────
inline void markWebActivity() {
  lastWebActivity = millis();
}

inline void startLocalWebAndAP() {
  if (softApActive && webServerActive) {
    lastWebActivity = millis();
    return;
  }
  initAPMode();
  server.begin();
  webServerActive = true;
  softApActive = true;
  lastWebActivity = millis();
  repeaterWakeTime = millis();
  Serial.println("[Power] Local WebServer & SoftAP STARTED");
}

inline void stopLocalWebAndAP() {
  if (!webServerActive && !softApActive) return;
  server.stop();
  stopAPMode();
  if (!wifiConnected) {
    esp_wifi_set_channel(hubChannel, WIFI_SECOND_CHAN_NONE);
  }
  webServerActive = false;
  softApActive = false;
  Serial.println("[Power] Local WebServer & SoftAP STOPPED");
}

#if defined(FW_ROLE_HUB)
// ─── PSRAM Allocation for Hub ─────────────────────────────
inline void initHubPSRAM() {
  size_t nodesSize = sizeof(HubNodeState) * MESH_MAX_NODES;
  size_t histSize  = sizeof(HubNodeHistory) * MESH_MAX_NODES;

  if (hubNodes == nullptr) {
    bool usedPsram = false;
    if (psramFound()) {
      hubNodes = (HubNodeState*)ps_malloc(nodesSize);
      if (hubNodes != nullptr) {
        memset(hubNodes, 0, nodesSize);
        usedPsram = true;
      }
    }
    if (hubNodes == nullptr) {
      hubNodes = (HubNodeState*)calloc(MESH_MAX_NODES, sizeof(HubNodeState));
      if (hubNodes != nullptr) {
        Serial.printf("[Hub] hubNodes allocated on heap fallback (%u bytes)\n", (unsigned)nodesSize);
      } else {
        Serial.println("[Hub] ERROR: Failed to allocate hubNodes!");
      }
    } else if (usedPsram) {
      Serial.printf("[Hub] hubNodes allocated in PSRAM (%u bytes)\n", (unsigned)nodesSize);
    }

    if (hubNodes != nullptr) {
      for (int i = 0; i < MESH_MAX_NODES; i++) {
        hubNodes[i].nodeId = i + 1;
        snprintf(hubNodes[i].name, sizeof(hubNodes[i].name), "Node-%d", i + 1);
      }
      loadHubKnownState();
      loadHubDevices();
      // Slot 0 (ID #1) is the Hub's local battery only when hubLocalBatEnabled is true
      if (hubLocalBatEnabled) {
        hubNodes[0].hasData = true;
        hubNodes[0].lastSeenMs = millis();
        strncpy(hubNodes[0].name, "Battery-1", sizeof(hubNodes[0].name) - 1);
        hubNodes[0].name[sizeof(hubNodes[0].name) - 1] = '\0';
        strncpy(hubNodes[0].imageKey, FW_IMAGE_KEY, sizeof(hubNodes[0].imageKey) - 1);
        hubNodes[0].imageKey[sizeof(hubNodes[0].imageKey) - 1] = '\0';
        strncpy(hubNodes[0].fwVersion, FW_VERSION, sizeof(hubNodes[0].fwVersion) - 1);
        hubNodes[0].fwVersion[sizeof(hubNodes[0].fwVersion) - 1] = '\0';
        strncpy(hubNodes[0].chipCode, FW_BOARD_CODE, sizeof(hubNodes[0].chipCode) - 1);
        hubNodes[0].chipCode[sizeof(hubNodes[0].chipCode) - 1] = '\0';
      } else {
        hubNodes[0].hasData = false;
        hubNodes[0].lastSeenMs = 0;
      }
    }
  }

  if (hubHistory == nullptr) {
    bool usedPsram = false;
    if (psramFound()) {
      hubHistory = (HubNodeHistory*)ps_malloc(histSize);
      if (hubHistory != nullptr) {
        memset(hubHistory, 0, histSize);
        usedPsram = true;
      }
    }
    if (hubHistory == nullptr) {
      hubHistory = (HubNodeHistory*)calloc(MESH_MAX_NODES, sizeof(HubNodeHistory));
      if (hubHistory != nullptr) {
        Serial.printf("[Hub] hubHistory allocated on heap fallback (%u bytes)\n", (unsigned)histSize);
      } else {
        Serial.println("[Hub] ERROR: Failed to allocate hubHistory!");
      }
    } else if (usedPsram) {
      Serial.printf("[Hub] hubHistory allocated in PSRAM (%u bytes)\n", (unsigned)histSize);
    }
  }
}

inline bool isHubNodeOnline(uint8_t idx0to9) {
  if (!hubNodes || idx0to9 >= MESH_MAX_NODES) return false;
  if (idx0to9 == 0 && hubLocalBatEnabled) return true; // Slot 1 is Hub's local battery when enabled
  if (!hubNodes[idx0to9].hasData) return false;
  return (millis() - hubNodes[idx0to9].lastSeenMs) <= NODE_HUB_LOST_MS;
}
#endif

#if defined(FW_ROLE_REPEATER)
// ─── Repeater Dedup Filter (48 pairs nodeId + packetId) ───
inline bool isPacketSeenAndRecord(uint8_t nId, uint16_t pktId) {
  for (int i = 0; i < REPEATER_DEDUP_SIZE; i++) {
    if (repeaterCache[i].used &&
        repeaterCache[i].nodeId == nId &&
        repeaterCache[i].packetId == pktId) {
      return true;
    }
  }
  repeaterCache[repeaterCacheIdx].nodeId = nId;
  repeaterCache[repeaterCacheIdx].packetId = pktId;
  repeaterCache[repeaterCacheIdx].used = true;
  repeaterCacheIdx = (repeaterCacheIdx + 1) % REPEATER_DEDUP_SIZE;
  return false;
}
#endif

// ─── ESP-NOW Send Callback ────────────────────────────────
#if defined(ESP_IDF_VERSION_MAJOR) && ESP_IDF_VERSION_MAJOR >= 5
inline void _onEspNowSend(const wifi_tx_info_t* tx_info, esp_now_send_status_t status) {
  (void)tx_info;
#else
inline void _onEspNowSend(const uint8_t* mac_addr, esp_now_send_status_t status) {
  (void)mac_addr;
#endif
  if (status == ESP_NOW_SEND_SUCCESS) {
    diagEspnowTxCbOk++;
  } else {
    diagEspnowTxCbFail++;
    diagEspnowErrKind = 2;
    diagEspnowErrPending = true;
  }
}

// ─── ESP-NOW Receive Callback ─────────────────────────────
#if defined(ESP_IDF_VERSION_MAJOR) && ESP_IDF_VERSION_MAJOR >= 5
inline void _onEspNowRecv(const esp_now_recv_info_t* info, const uint8_t* data, int len) {
  const uint8_t* srcMac = (info != nullptr) ? info->src_addr : nullptr;
  int8_t rxRssi = (info != nullptr && info->rx_ctrl != nullptr) ? (int8_t)info->rx_ctrl->rssi : 0;
#else
inline void _onEspNowRecv(const uint8_t* mac, const uint8_t* data, int len) {
  const uint8_t* srcMac = mac;
  int8_t rxRssi = 0;
#endif
  if (len < (int)sizeof(MeshHeader) || len > 250) {
    diagEspnowRxInvalid++;
    return;
  }
  if (!verifyMeshPacket(data, (size_t)len)) {
    diagEspnowRxInvalid++;
    return;
  }
  diagEspnowRxOk++;

  MeshHeader hdr;
  memcpy(&hdr, data, sizeof(MeshHeader));
  const uint8_t* payload = data + sizeof(MeshHeader);
  size_t payloadLen = (size_t)len - sizeof(MeshHeader);

  uint8_t roleGuess = 0;
  if (hdr.ttl < MESH_MAX_TTL) {
    roleGuess = ROLE_REPEATER;
  } else if (hdr.msgType == MSG_HEARTBEAT || hdr.msgType == MSG_CMD_MOSFET || hdr.msgType == MSG_CMD_EEPROM || hdr.msgType == MSG_OTA_REQUEST || hdr.msgType == MSG_OTA_DIRECT_CMD || hdr.msgType == MSG_NODE_REBOOT || hdr.msgType == MSG_HUB_BIND) {
    roleGuess = ROLE_WIFI_HUB;
  } else if (hdr.msgType == MSG_BASIC_INFO || hdr.msgType == MSG_CELLS_1_16 || hdr.msgType == MSG_CELLS_17_24 || hdr.msgType == MSG_ACK_RESP) {
    roleGuess = ROLE_BMS_NODE;
  } else if (hdr.msgType == MSG_DEVICE_INFO && payloadLen >= MESH_DEVICE_INFO_MIN_SIZE) {
    MeshDeviceInfoPayload diTmp;
    memset(&diTmp, 0, sizeof(diTmp));
    memcpy(&diTmp, payload, min(payloadLen, sizeof(diTmp)));
    if (diTmp.role == ROLE_WIFI_HUB || diTmp.role == ROLE_BMS_NODE || diTmp.role == ROLE_REPEATER) {
      roleGuess = diTmp.role;
    }
#if defined(FW_ROLE_HUB)
    if (isForeignBoundDeviceInfo(diTmp, payloadLen)) {
      const uint8_t* fMac = isMacNonZero(diTmp.mac) ? diTmp.mac : srcMac;
      removeForeignPeerAndDevice(fMac);
      return;
    }
#endif
  }
  uint8_t activeCh = (espnowScanActive && espnowScanChannelsMode && espnowScanCurrentCh >= 1 && espnowScanCurrentCh <= 13)
                       ? espnowScanCurrentCh
                       : hubChannel;
  recordDiscoveredPeer(srcMac, hdr.nodeId, roleGuess, activeCh, hdr.ttl, rxRssi);

#if defined(FW_ROLE_REPEATER)
  if (isPacketSeenAndRecord(hdr.nodeId, hdr.packetId)) {
    repeaterDedupCount++;
    diagEspnowRxDup++;
    return;
  }
  if (hdr.msgType == MSG_HEARTBEAT && payloadLen >= 5) {
    MeshHeartbeatPayload hb;
    memset(&hb, 0, sizeof(hb));
    memcpy(&hb, payload, min(payloadLen, sizeof(hb)));
    lastHubHeartbeat = millis();
    if (payloadLen >= offsetof(MeshHeartbeatPayload, reservedSlotsMask)) {
      uint32_t hip = (uint32_t)IPAddress(hb.hubIp[0], hb.hubIp[1], hb.hubIp[2], hb.hubIp[3]);
      if (hip != 0) knownHubIp = hip;
    }
  }
  if (hdr.ttl > 0 && hdr.msgType != MSG_OTA_REQUEST && hdr.msgType != MSG_OTA_DIRECT_CMD && hdr.msgType != MSG_NODE_REBOOT && hdr.msgType != MSG_HUB_BIND) {
    uint8_t nextIdx = (relayWriteIdx + 1) % RELAY_QUEUE_SIZE;
    if (nextIdx != relayReadIdx) {
      RelaySlot& slot = relayQueue[relayWriteIdx];
      memcpy(slot.buf, data, (size_t)len);
      MeshHeader* rHdr = (MeshHeader*)slot.buf;
      rHdr->ttl = hdr.ttl - 1;
      rHdr->crc = 0;
      rHdr->crc = meshCrc16(slot.buf, (size_t)len);
      slot.len = (uint8_t)len;
      slot.ready = true;
      relayWriteIdx = nextIdx;
    }
  }
  return;
#elif defined(FW_ROLE_NODE)
  auto isFromTrustedHub = [&]() -> bool {
    if (!srcMac) return false;
    if (hubBound) return memcmp(srcMac, boundHubMac, 6) == 0;
    return (hasKnownHubMac && memcmp(srcMac, knownHubMac, 6) == 0);
  };

  if (hdr.msgType == MSG_HUB_BIND && payloadLen >= sizeof(MeshHubBindPayload)) {
    if (hdr.ttl != MESH_MAX_TTL || srcMac == nullptr) return;
    MeshHubBindPayload bp;
    memcpy(&bp, payload, sizeof(bp));
    uint8_t selfMac[6];
    _getLocalStaMac(selfMac);
    if (memcmp(bp.targetMac, selfMac, 6) != 0) return;
    if (memcmp(bp.hubMac, srcMac, 6) != 0) return;

    MeshAckPayload ack;
    memset(&ack, 0, sizeof(ack));
    ack.reqId = hdr.packetId;
    ack.ackForMsgType = MSG_HUB_BIND;
    ack.hasEeprom = 0;

    if (hubBound && memcmp(srcMac, boundHubMac, 6) != 0) {
      Serial.println("[Node] Ignored MSG_HUB_BIND from foreign Hub (already bound)");
      ack.status = 2; // rejected: bound to another hub
      sendMeshPacket(MSG_ACK_RESP, hdr.nodeId, MESH_MAX_TTL, &ack, 5);
      return;
    }

    if (bp.action == 1) {
      memcpy(knownHubMac, srcMac, 6);
      hasKnownHubMac = true;
      memcpy(pendingBindHubMac, srcMac, 6);
      pendingBindAction = 1;
      pendingBindReady = true;
      ack.status = 0;
    } else if (bp.action == 0) {
      pendingBindAction = 0;
      pendingBindReady = true;
      ack.status = 0;
    } else {
      ack.status = 1;
    }
    sendMeshPacket(MSG_ACK_RESP, hdr.nodeId, MESH_MAX_TTL, &ack, 5);
    return;
  }

  if (hdr.msgType == MSG_HEARTBEAT && payloadLen >= 5) {
    if (espnowScanActive && espnowScanChannelsMode && espnowScanCurrentCh != hubChannel) return;
    if (hubBound) {
      if (srcMac == nullptr || hdr.ttl != MESH_MAX_TTL || memcmp(srcMac, boundHubMac, 6) != 0) {
        return; // Strictly ignore heartbeats from neighboring Hubs
      }
    } else if (srcMac && hdr.ttl == MESH_MAX_TTL) {
      if (!hasKnownHubMac) {
        memcpy(knownHubMac, srcMac, 6);
        hasKnownHubMac = true;
      } else if (memcmp(srcMac, knownHubMac, 6) != 0) {
        return; // Do not overwrite knownHubMac from a neighboring Hub
      }
    } else {
      return;
    }
    MeshHeartbeatPayload hb;
    memset(&hb, 0, sizeof(hb));
    memcpy(&hb, payload, min(payloadLen, sizeof(hb)));
    lastHubHeartbeat = millis();
    diagNodeLastHubAckMs = lastHubHeartbeat;
    if (payloadLen >= offsetof(MeshHeartbeatPayload, reservedSlotsMask)) {
      uint32_t hip = (uint32_t)IPAddress(hb.hubIp[0], hb.hubIp[1], hb.hubIp[2], hb.hubIp[3]);
      if (hip != 0) knownHubIp = hip;
    }
    if (payloadLen >= offsetof(MeshHeartbeatPayload, slotOwners)) {
      bool wasFresh = isHubReservedMaskFresh();
      hubReservedSlotsMask = hb.reservedSlotsMask;
      if (payloadLen >= sizeof(MeshHeartbeatPayload)) {
        memcpy(hubSlotOwners, hb.slotOwners, MESH_MAX_NODES);
      } else {
        memset(hubSlotOwners, 0, sizeof(hubSlotOwners));
      }
      hubReservedMaskValid = true;
      lastHubReservedMaskMs = millis();
      if (!wasFresh) {
        nodeForceDeviceInfoNow = true;
      }
      clearNodeOfflineSlotsVerifiedFree();
    }
    if (!wifiConnected && hb.wifiChannel >= 1 && hb.wifiChannel <= 13 && hb.wifiChannel != hubChannel) {
      hubChannel = hb.wifiChannel;
    }
    return;
  }
  uint8_t selfMacNode[6];
  _getLocalStaMac(selfMacNode);
  bool matchesOtaId = (hdr.nodeId >= 1 && hdr.nodeId <= MESH_MAX_NODES) &&
                      (hdr.nodeId == nodeId || findSlotByVirtualNodeId(hdr.nodeId) >= 0);

  if (hdr.msgType == MSG_NODE_REBOOT && payloadLen >= MESH_NODE_REBOOT_MIN_SIZE) {
    MeshNodeRebootPayload rp;
    memset(&rp, 0, sizeof(rp));
    memcpy(&rp, payload, min(payloadLen, sizeof(rp)));
    bool hasTailMac = (payloadLen >= sizeof(MeshNodeRebootPayload)) && isMacNonZero(rp.targetMac);
    bool macMatch = hasTailMac ? (memcmp(rp.targetMac, selfMacNode, 6) == 0) : matchesOtaId;
    if (!macMatch || (!hasTailMac && hdr.nodeId == 1)) return;
    if (!isFromTrustedHub() || hdr.ttl != MESH_MAX_TTL) {
      Serial.printf("[Node] Ignored untrusted MSG_NODE_REBOOT (ttl=%d, hubBound=%d, hasKnown=%d)\n",
                    hdr.ttl, hubBound ? 1 : 0, hasKnownHubMac ? 1 : 0);
      return;
    }
    Serial.printf("[Node] Remote reboot requested (nid=%u, byMac=%d); restarting in 250 ms\n",
                  (unsigned)hdr.nodeId, hasTailMac ? 1 : 0);
    pendingRemoteReboot = true;
    pendingRemoteRebootAtMs = millis() + 250UL;
    return;
  }
  if (hdr.msgType == MSG_OTA_DIRECT_CMD && payloadLen >= MESH_OTA_DIRECT_CMD_MIN_SIZE) {
    MeshOtaDirectCmdPayload req;
    memset(&req, 0, sizeof(req));
    memcpy(&req, payload, min(payloadLen, sizeof(req)));
    bool hasTailMac = (payloadLen >= sizeof(MeshOtaDirectCmdPayload)) && isMacNonZero(req.targetMac);
    bool targetMatch = hasTailMac ? (memcmp(req.targetMac, selfMacNode, 6) == 0) : (hdr.nodeId != 1 && matchesOtaId);
    if (!targetMatch) {
      if (hasTailMac) return;
      return;
    }
    uint8_t replyId = (hdr.nodeId >= 1 && hdr.nodeId <= MESH_MAX_NODES) ? hdr.nodeId : nodeId;
    if (hdr.ttl != MESH_MAX_TTL || !isFromTrustedHub()) {
      otaDirectSendStatus(replyId, req.otaId, OTA_NODE_ST_DIRECT_FAIL, 0, 1, FW_VERSION, "untrusted_hub_mac");
      return;
    }
    lastHubHeartbeat = millis();
    diagNodeLastHubAckMs = lastHubHeartbeat;
    if (strncmp(req.imageKey, FW_IMAGE_KEY, sizeof(req.imageKey)) != 0 && req.imageKey[0] != '\0') {
      otaDirectSendStatus(replyId, req.otaId, OTA_NODE_ST_DIRECT_FAIL, 0, 1, FW_VERSION, "imageKey mismatch");
      return;
    }
    if (otaMode == OTA_MODE_MESH_ONLY) {
      Serial.println("[OTA-Direct] Ignored direct cmd (otaMode=mesh-only)");
      otaDirectSendStatus(replyId, req.otaId, OTA_NODE_ST_DIRECT_FAIL, 0, 1, FW_VERSION, "mesh_only");
      return;
    }
    if (!wifiConnected) {
      Serial.println("[OTA-Direct] Cannot run direct cmd (no Wi-Fi)");
      otaDirectSendStatus(replyId, req.otaId, OTA_NODE_ST_DIRECT_FAIL, 0, 1, FW_VERSION, "no_wifi");
      return;
    }
    if (!req.force && otaDirectFailedRecently()) {
      Serial.println("[OTA-Direct] Recent direct failure (<30m); asking Hub for mesh fallback");
      otaDirectSendStatus(replyId, req.otaId, OTA_NODE_ST_DIRECT_FAIL, 0, 2, FW_VERSION, "recent_direct_fail");
      return;
    }
    if (nodeOtaInProgress || pendingOtaReady) {
      otaDirectSendStatus(replyId, req.otaId, OTA_NODE_ST_ERROR, 0, 1, FW_VERSION, "busy_ota");
      return;
    }
    Serial.printf("[OTA-Direct] Accepted direct OTA trigger id=%u (nid=%u, force=%u)\n",
                  (unsigned)req.otaId, (unsigned)replyId, (unsigned)req.force);
    otaDirectSendStatus(replyId, req.otaId, OTA_NODE_ST_DIRECT_TRY, 0, 0, FW_VERSION, "accepted");
    otaDirectTrigger(req.otaId, replyId, req.expectedVersion, req.force != 0);
    return;
  }
  if (hdr.msgType == MSG_OTA_REQUEST && payloadLen >= MESH_OTA_REQ_MIN_SIZE) {
    MeshOtaRequestPayload req;
    memset(&req, 0, sizeof(req));
    memcpy(&req, payload, min(payloadLen, sizeof(req)));
    bool hasTailMac = (payloadLen >= sizeof(MeshOtaRequestPayload)) && isMacNonZero(req.targetMac);
    bool targetMatch = hasTailMac ? (memcmp(req.targetMac, selfMacNode, 6) == 0) : (hdr.nodeId != 1 && matchesOtaId);
    auto sendOtaReject = [&](uint8_t replyId, uint8_t errCode, const char* reason, uint8_t srcCode = OTA_SRC_MESH) {
      uint8_t pkt[sizeof(MeshOtaStatusPayload) + 1];
      MeshOtaStatusPayload st;
      memset(&st, 0, sizeof(st));
      st.otaId = req.otaId;
      st.state = OTA_NODE_ST_ERROR;
      st.errorCode = errCode;
      if (reason != nullptr) {
        strncpy(st.errorMsg, reason, sizeof(st.errorMsg) - 1);
      }
      memcpy(pkt, &st, sizeof(st));
      pkt[sizeof(st)] = srcCode;
      sendMeshPacket(MSG_OTA_STATUS, replyId, MESH_MAX_TTL, pkt, sizeof(pkt));
    };

    if (!targetMatch) {
      if (hasTailMac) return; // Targeted to another board by MAC — stay silent
      Serial.printf("[Node-OTA] Rejected: node_id_mismatch (req=%u, mine=%u)\n",
                    (unsigned)hdr.nodeId, (unsigned)nodeId);
      uint8_t replyId = (nodeId >= 2 && nodeId <= MESH_MAX_NODES) ? nodeId : hdr.nodeId;
      sendOtaReject(replyId, 1, "node_id_mismatch");
      return;
    }
    uint8_t replyId = (hdr.nodeId >= 1 && hdr.nodeId <= MESH_MAX_NODES) ? hdr.nodeId : nodeId;
    if (hdr.ttl != MESH_MAX_TTL) {
      Serial.printf("[Node-OTA] Rejected: relayed_ttl (ttl=%d, expected=%d)\n",
                    hdr.ttl, MESH_MAX_TTL);
      sendOtaReject(replyId, 1, "relayed_ttl");
      return;
    }
    if (!isFromTrustedHub()) {
      Serial.printf("[Node-OTA] Rejected: untrusted_hub_mac (hubBound=%d, hasKnown=%d)\n",
                    hubBound ? 1 : 0, hasKnownHubMac ? 1 : 0);
      sendOtaReject(replyId, 1, "untrusted_hub_mac");
      return;
    }
    lastHubHeartbeat = millis();
    diagNodeLastHubAckMs = lastHubHeartbeat;
    if (strncmp(req.imageKey, FW_IMAGE_KEY, sizeof(req.imageKey)) != 0) {
      Serial.printf("[Node-OTA] Rejected: imageKey mismatch (got '%s', mine '%s')\n", req.imageKey, FW_IMAGE_KEY);
      sendOtaReject(replyId, 1, "imageKey mismatch");
      return;
    }

    // Prefer direct Wi-Fi OTA when Node is on Wi-Fi and direct OTA hasn't failed in the last 30 min (or otaMode == direct-only)
    bool shouldTryDirect = false;
    if (otaDirectShouldRejectMeshOta(shouldTryDirect)) {
      if (otaMode == OTA_MODE_DIRECT_ONLY && !shouldTryDirect) {
        Serial.println("[Node-OTA] Rejected mesh OTA (otaMode=direct-only, no Wi-Fi)");
        sendOtaReject(replyId, 1, "direct_only_no_wifi", OTA_SRC_DIRECT);
      } else if (!nodeOtaInProgress && !pendingOtaReady) {
        Serial.println("[Node-OTA] Deferring mesh OTA request to direct Wi-Fi OTA");
        otaDirectSendStatus(replyId, req.otaId, OTA_NODE_ST_DIRECT_TRY, 0, 0, req.expectedVersion, "direct_preferred");
        otaDirectTrigger(req.otaId, replyId, req.expectedVersion, false);
      }
      return;
    }

    if (!nodeOtaInProgress && !pendingOtaReady) {
      pendingOtaReq = req;
      pendingOtaTargetNodeId = replyId;
      activeOtaRequestId = req.otaId;
      pendingOtaReady = true;
      Serial.printf("[Node-OTA] Accepted OTA request id=%u for key=%s (nid=%u, byMac=%d, mode=%s)\n",
                    req.otaId, req.imageKey, (unsigned)replyId, hasTailMac ? 1 : 0,
                    req.apSsid[0] == '\0' ? "STA" : "SoftAP");
      uint8_t pkt[sizeof(MeshOtaStatusPayload) + 1];
      MeshOtaStatusPayload st;
      memset(&st, 0, sizeof(st));
      st.otaId = req.otaId;
      st.state = OTA_NODE_ST_ACCEPTED;
      memcpy(pkt, &st, sizeof(st));
      pkt[sizeof(st)] = OTA_SRC_MESH;
      sendMeshPacket(MSG_OTA_STATUS, replyId, MESH_MAX_TTL, pkt, sizeof(pkt));
    } else if (req.otaId != activeOtaRequestId) {
      Serial.printf("[Node-OTA] Rejected: busy_ota (reqId=%u, activeId=%u)\n",
                    (unsigned)req.otaId, (unsigned)activeOtaRequestId);
      sendOtaReject(replyId, 1, "busy_ota");
    }
    return;
  }
  if (hdr.nodeId == 1 && findSlotByVirtualNodeId(1) < 0) return;
  if ((hdr.msgType == MSG_CMD_MOSFET || hdr.msgType == MSG_CMD_EEPROM) &&
      findSlotByVirtualNodeId(hdr.nodeId) >= 0) {
    if (hdr.ttl != MESH_MAX_TTL || !isFromTrustedHub()) {
      return; // Reject commands from foreign/neighboring Hubs
    }
    if (nodeOtaInProgress) return; // 3.2: Ignore commands during OTA
    lastHubHeartbeat = millis();
    diagNodeLastHubAckMs = lastHubHeartbeat;
    if (!pendingNodeCmdReady) {
      memcpy(pendingNodeCmdBuf, data, (size_t)len);
      pendingNodeCmdLen = (size_t)len;
      pendingNodeCmdReady = true;
    }
  }
  return;
#elif defined(FW_ROLE_HUB)
  // Do not overwrite Hub fleet telemetry when swept onto a foreign scan channel
  if (espnowScanActive && espnowScanChannelsMode && espnowScanCurrentCh != hubChannel) return;

  // MSG_DEVICE_INFO is keyed by MAC and may carry nodeId == 0 ("no battery")
  if (hdr.msgType == MSG_DEVICE_INFO && payloadLen >= MESH_DEVICE_INFO_MIN_SIZE) {
    MeshDeviceInfoPayload di;
    memset(&di, 0, sizeof(di));
    memcpy(&di, payload, min(payloadLen, sizeof(di)));
    if (isForeignBoundDeviceInfo(di, payloadLen)) {
      const uint8_t* fMac = isMacNonZero(di.mac) ? di.mac : srcMac;
      removeForeignPeerAndDevice(fMac);
      return;
    }
    upsertHubDeviceFromInfo(di, payloadLen, srcMac, hdr.nodeId);
    checkHubDeviceInfoSlotConflicts(di, payloadLen, hdr.nodeId, srcMac);
    return;
  }

  // Match OTA status & ACK responses first so Nodes with 0 batteries or slot #1 can complete bind/OTA
  if (hdr.msgType == MSG_OTA_STATUS && payloadLen >= sizeof(MeshOtaStatusPayload)) {
    MeshOtaStatusPayload st;
    memcpy(&st, payload, sizeof(st));
    uint8_t srcCode = (payloadLen >= sizeof(MeshOtaStatusPayload) + 1) ? payload[sizeof(MeshOtaStatusPayload)] : OTA_SRC_MESH;
    bool macMatch = !hubNodeOtaHasTargetMac || (srcMac && memcmp(srcMac, hubNodeOtaTargetMac, 6) == 0);
    bool nodeMatch = (hubNodeOtaTargetNode == 0) || (hdr.nodeId == hubNodeOtaTargetNode);
    if (hubNodeOtaActive) {
      bool idMatch = (st.otaId == hubNodeOtaId);
      char safeMsg[33];
      memcpy(safeMsg, st.errorMsg, 32);
      safeMsg[32] = '\0';
      otaTracePush("rx st n=%u id=%lu match=%d s=%u pct=%u ec=%u src=%u m=%s",
                   (unsigned)hdr.nodeId, (unsigned long)st.otaId, idMatch ? 1 : 0,
                   (unsigned)st.state, (unsigned)st.percent, (unsigned)st.errorCode,
                   (unsigned)srcCode, safeMsg);
    }
    if (hubNodeOtaActive && st.otaId == hubNodeOtaId) {
      if (macMatch || (!hubNodeOtaHasTargetMac && nodeMatch)) {
        hubNodeOtaLastProgressMs = millis();
        hubNodeOtaPercent = st.percent;
        hubNodeOtaLastReportedState = st.state;
        hubNodeOtaLastReportedPercent = st.percent;
        hubNodeOtaLastReportedError = st.errorCode;
        hubNodeOtaLastReportedSource = srcCode;
        strncpy(hubNodeOtaLastReportedMsg, st.errorMsg, sizeof(hubNodeOtaLastReportedMsg) - 1);
        hubNodeOtaLastReportedMsg[sizeof(hubNodeOtaLastReportedMsg) - 1] = '\0';
        strncpy(hubNodeOtaLastReportedVer, st.versionStr, sizeof(hubNodeOtaLastReportedVer) - 1);
        hubNodeOtaLastReportedVer[sizeof(hubNodeOtaLastReportedVer) - 1] = '\0';
        hubNodeOtaStatusPending = true;
      } else {
        Serial.printf("[Hub-Node-OTA] Ignored OTA_STATUS from node=%u (target=%u, state=%u, msg='%s')\n",
                      (unsigned)hdr.nodeId, (unsigned)hubNodeOtaTargetNode,
                      (unsigned)st.state, st.errorMsg);
      }
    } else if (srcCode == OTA_SRC_DIRECT && hdr.nodeId >= 2 && hdr.nodeId <= MESH_MAX_NODES) {
      // Autonomous 6-hour direct Wi-Fi OTA status update from Node (Hub relays to MQTT)
      hubNodeDirectOtaNode = hdr.nodeId;
      hubNodeDirectOtaState = st.state;
      hubNodeDirectOtaPercent = st.percent;
      hubNodeDirectOtaErr = st.errorCode;
      strncpy(hubNodeDirectOtaVer, st.versionStr, sizeof(hubNodeDirectOtaVer) - 1);
      hubNodeDirectOtaVer[sizeof(hubNodeDirectOtaVer) - 1] = '\0';
      strncpy(hubNodeDirectOtaMsg, st.errorMsg, sizeof(hubNodeDirectOtaMsg) - 1);
      hubNodeDirectOtaMsg[sizeof(hubNodeDirectOtaMsg) - 1] = '\0';
      hubNodeDirectOtaPending = true;
    }
    return;
  }

  if (hdr.msgType == MSG_ACK_RESP && payloadLen >= 5) {
    MeshAckPayload ack;
    memset(&ack, 0, sizeof(ack));
    size_t copyLen = min(payloadLen, sizeof(MeshAckPayload));
    memcpy(&ack, payload, copyLen);
    bool nodeMatch = (hubAckWaitNodeId == 0) || (hdr.nodeId == hubAckWaitNodeId);
    if (ack.reqId == hubAckWaitReqId && nodeMatch) {
      memcpy(&hubAckData, &ack, sizeof(MeshAckPayload));
      hubAckDataLen = (uint16_t)payloadLen;
      memset(&hubMosfetAckData, 0, sizeof(hubMosfetAckData));
      memcpy(&hubMosfetAckData, payload, min(payloadLen, sizeof(MeshMosfetAckPayload)));
      hubAckReceived = true;
    }
    return;
  }

  // Slot #1 is reserved for Hub's local battery ONLY when hubLocalBatEnabled is true
  if (hdr.nodeId == 1 && hubLocalBatEnabled &&
      (hdr.msgType == MSG_BASIC_INFO || hdr.msgType == MSG_CELLS_1_16 || hdr.msgType == MSG_CELLS_17_24)) {
    recordHubId1Conflict(srcMac);
    char macStr[18];
    formatMacAddress(srcMac, macStr, sizeof(macStr));
    Serial.printf("[Hub] IGNORED packet from external device claiming reserved ID=1 (MAC %s)\n", macStr);
    return;
  }
  if (hdr.nodeId < 1 || hdr.nodeId > MESH_MAX_NODES) return;
  uint8_t idx = hdr.nodeId - 1;
  bool directFromBoundBoard = (hdr.ttl == MESH_MAX_TTL && srcMac != nullptr && isHubDeviceMacBound(srcMac));
  bool ownerIsBound = (hubNodes && hubNodes[idx].hasOwnerMac && isHubDeviceMacBound(hubNodes[idx].ownerMac));
  bool legacyBoundOk = (hubNodes && hubNodes[idx].hasBoundMac &&
                        (hdr.ttl < MESH_MAX_TTL || (srcMac && memcmp(srcMac, hubNodes[idx].boundMac, 6) == 0)));

  if (hdr.msgType == MSG_BASIC_INFO && payloadLen >= 68 && hubNodes) {
    MeshBasicInfoPayload p;
    memset(&p, 0, sizeof(p));
    memcpy(&p, payload, min(payloadLen, sizeof(p)));
    HubNodeState& st = hubNodes[idx];

    if (st.hasOwnerMac && hdr.ttl == MESH_MAX_TTL && srcMac && memcmp(st.ownerMac, srcMac, 6) != 0) {
      // Another Node board is claiming the same battery slot!
      recordHubSlotConflict(hdr.nodeId, srcMac, 0, p.nodeName, 2);
      return;
    }
    if (!directFromBoundBoard && !ownerIsBound && !legacyBoundOk) {
      if (isHubNodeKnown(idx)) {
        recordHubSlotConflict(hdr.nodeId, srcMac, 0, p.nodeName, 4);
      }
      // Do not populate telemetry, MAC, or mark known for unbound boards.
      return;
    }
    if (srcMac && hdr.ttl == MESH_MAX_TTL) {
      bool ownerChanged = (!st.hasOwnerMac || memcmp(st.ownerMac, srcMac, 6) != 0);
      memcpy(st.mac, srcMac, 6);
      st.hasMac = true;
      memcpy(st.ownerMac, srcMac, 6);
      st.hasOwnerMac = true;
      if (ownerChanged) {
        _saveHubSlotOwnersNvs();
      }
    }
    st.nodeId = hdr.nodeId;
    st.hasData = true;
    st.lastSeenMs = millis();
    st.bmsConnected = (p.bmsConnected != 0);
    st.totalVoltage = p.voltage_cV / 100.0f;
    st.current = p.current_cA / 100.0f;
    st.capacityRemaining = p.capRem_cAh / 100.0f;
    st.capacityTotal = p.capTot_cAh / 100.0f;
    st.cycleCount = p.cycleCount;
    st.balanceStatus = p.balanceStatus;
    st.balanceStatusHigh = p.balanceStatusHigh;
    st.protectionStatus = p.protectionStatus;
    st.soc = p.soc;
    st.fetStatus = p.fetStatus;
    st.cellCount = p.cellCount;
    st.tempSensorCount = p.tempSensorCount;
    st.softwareVersion = p.softwareVersion;
    for (int i = 0; i < 6; i++) {
      st.temperatures[i] = p.temperatures_dC[i] / 10.0f;
    }
    strncpy(st.name, p.nodeName, sizeof(st.name) - 1);
    st.name[sizeof(st.name) - 1] = '\0';
    strncpy(st.prodDate, p.prodDate, sizeof(st.prodDate) - 1);
    st.prodDate[sizeof(st.prodDate) - 1] = '\0';
    if (payloadLen >= offsetof(MeshBasicInfoPayload, staIp)) {
      strncpy(st.imageKey, p.imageKey, sizeof(st.imageKey) - 1);
      st.imageKey[sizeof(st.imageKey) - 1] = '\0';
      strncpy(st.fwVersion, p.fwVersion, sizeof(st.fwVersion) - 1);
      st.fwVersion[sizeof(st.fwVersion) - 1] = '\0';
      strncpy(st.chipCode, p.chipCode, sizeof(st.chipCode) - 1);
      st.chipCode[sizeof(st.chipCode) - 1] = '\0';
    } else {
      st.imageKey[0] = '\0';
      strncpy(st.fwVersion, "unknown", sizeof(st.fwVersion) - 1);
      st.fwVersion[sizeof(st.fwVersion) - 1] = '\0';
      st.chipCode[0] = '\0';
    }
    if (payloadLen >= offsetof(MeshBasicInfoPayload, bmsName)) {
      st.staIp = (uint32_t)IPAddress(p.staIp[0], p.staIp[1], p.staIp[2], p.staIp[3]);
    } else {
      st.staIp = 0;
    }
    if (payloadLen > offsetof(MeshBasicInfoPayload, bmsName)) {
      p.bmsName[sizeof(p.bmsName) - 1] = '\0';
      if (p.bmsName[0] != '\0') {
        updateHubNodeBmsName(hdr.nodeId, p.bmsName);
      }
    }
    if (payloadLen >= offsetof(MeshBasicInfoPayload, limitA) + sizeof(uint16_t)) {
      st.limitA = p.limitA;
    }
    if (payloadLen >= offsetof(MeshBasicInfoPayload, loadState) + sizeof(uint8_t)) {
      st.loadState = (p.loadState <= 2) ? p.loadState : 0;
    } else if (st.limitA > 0 && st.bmsConnected) {
      float pct = (fabsf(st.current) / (float)st.limitA) * 100.0f;
      st.loadState = (pct > 95.0f) ? 2 : (pct > 80.0f ? 1 : 0);
    } else {
      st.loadState = 0;
    }
    if (payloadLen >= offsetof(MeshBasicInfoPayload, covpMv) + sizeof(uint16_t)) {
      st.covpMv = p.covpMv;
    } else {
      st.covpMv = 0;
    }
    if (payloadLen >= offsetof(MeshBasicInfoPayload, cuvpMv) + sizeof(uint16_t)) {
      st.cuvpMv = p.cuvpMv;
    } else {
      st.cuvpMv = 0;
    }
    if (payloadLen >= offsetof(MeshBasicInfoPayload, chemCode) + sizeof(uint8_t)) {
      st.chemCode = p.chemCode;
    } else {
      st.chemCode = CHEM_UNKNOWN;
    }
    if (st.bmsConnected) {
      st.bmsOfflineSinceMs = 0;
    } else if (st.bmsOfflineSinceMs == 0) {
      st.bmsOfflineSinceMs = millis();
    }
    if (payloadLen >= offsetof(MeshBasicInfoPayload, socCurveRead) + sizeof(uint8_t)) {
      if (p.socCurveRead != 0 && isValidSocCurve(p.socCurveMv)) {
        memcpy(st.socCurveMv, p.socCurveMv, sizeof(st.socCurveMv));
        st.socCurveRead = true;
      } else if (st.bmsConnected || (st.bmsOfflineSinceMs > 0 && (millis() - st.bmsOfflineSinceMs) >= BMS_LONG_ABSENCE_MS)) {
        memset(st.socCurveMv, 0, sizeof(st.socCurveMv));
        st.socCurveRead = false;
      }
    }
    st.chemCode = resolveEffectiveChemistry(st.covpMv, st.cuvpMv, st.cellVoltages, st.cellCount);
    // Mark battery slot known so if BMS disconnects (while slot stays enabled), Hub warns the user
    markHubNodeKnown(hdr.nodeId);
    return;
  }

  if (hdr.msgType == MSG_CELLS_1_16 && payloadLen >= sizeof(MeshCells1To16Payload) && hubNodes) {
    HubNodeState& st = hubNodes[idx];
    if (!directFromBoundBoard && !ownerIsBound && !legacyBoundOk) return;
    if (st.hasOwnerMac && hdr.ttl == MESH_MAX_TTL && srcMac && memcmp(st.ownerMac, srcMac, 6) != 0) return;
    MeshCells1To16Payload p;
    memcpy(&p, payload, sizeof(p));
    st.lastSeenMs = millis();
    st.cellCount = p.cellCount;
    for (int i = 0; i < 16 && i < p.cellCount; i++) {
      st.cellVoltages[i] = p.cells_mV[i] / 1000.0f;
    }
    st.chemCode = resolveEffectiveChemistry(st.covpMv, st.cuvpMv, st.cellVoltages, st.cellCount);
    return;
  }

  if (hdr.msgType == MSG_CELLS_17_24 && payloadLen >= sizeof(MeshCells17To24Payload) && hubNodes) {
    HubNodeState& st = hubNodes[idx];
    if (!directFromBoundBoard && !ownerIsBound && !legacyBoundOk) return;
    if (st.hasOwnerMac && hdr.ttl == MESH_MAX_TTL && srcMac && memcmp(st.ownerMac, srcMac, 6) != 0) return;
    MeshCells17To24Payload p;
    memcpy(&p, payload, sizeof(p));
    st.lastSeenMs = millis();
    for (int i = 0; i < 8 && (16 + i) < p.cellCount; i++) {
      st.cellVoltages[16 + i] = p.cells_mV[i] / 1000.0f;
    }
    st.chemCode = resolveEffectiveChemistry(st.covpMv, st.cuvpMv, st.cellVoltages, st.cellCount);
    return;
  }
#endif
}

// ─── ESP-NOW Initialization ───────────────────────────────
inline void initMesh() {
#if defined(FW_ROLE_HUB)
  initHubPSRAM();
#endif

  esp_wifi_set_promiscuous(false);
  if (WiFi.status() == WL_CONNECTED) {
    uint8_t ch = WiFi.channel();
    if (ch >= 1 && ch <= 13) hubChannel = ch;
  } else if (!wifiConfigured) {
    esp_wifi_set_channel(hubChannel, WIFI_SECOND_CHAN_NONE);
  }

  if (esp_now_init() != ESP_OK) {
    Serial.println("[Mesh] esp_now_init failed!");
    meshInitialized = false;
    return;
  }

  esp_now_register_send_cb(_onEspNowSend);
  esp_now_register_recv_cb(_onEspNowRecv);

  esp_now_peer_info_t peerInfo;
  memset(&peerInfo, 0, sizeof(peerInfo));
  memcpy(peerInfo.peer_addr, MESH_BCAST_MAC, 6);
  peerInfo.channel = 0;
  peerInfo.encrypt = false;
  if (!esp_now_is_peer_exist(MESH_BCAST_MAC)) {
    esp_now_add_peer(&peerInfo);
  }

  meshInitialized = true;
  repeaterWakeTime = millis();
  lastWebActivity = millis();
  Serial.printf("[Mesh] ESP-NOW initialized (Role=%d, Channel=%d)\n", deviceRole, hubChannel);
}

// ─── ESP-NOW Discovery Scan Controller (Non-blocking) ─────
inline bool startEspnowScan(bool channelsMode) {
  if (espnowScanActive) return false;
  espnowScanActive = true;
  espnowScanChannelsMode = channelsMode;
  espnowScanStartMs = millis();
  espnowScanChStepMs = espnowScanStartMs;
  if (channelsMode) {
    espnowScanSavedChannel = hubChannel;
    espnowScanSavedSoftAp = softApActive;
    espnowScanCurrentCh = 0; // Delayed 150ms in handleEspnowScan so HTTP response finishes
    Serial.printf("[Mesh] Starting channels 1-13 discovery sweep (restore ch=%d)\n", hubChannel);
  } else {
    espnowScanCurrentCh = hubChannel;
    Serial.printf("[Mesh] Starting 30s passive discovery listen on ch=%d\n", hubChannel);
  }
  return true;
}

inline void handleEspnowScan() {
  if (!espnowScanActive) return;
  unsigned long now = millis();

  if (!espnowScanChannelsMode) {
    if (now - espnowScanStartMs >= ESPNOW_LISTEN_MS) {
      espnowScanActive = false;
      Serial.println("[Mesh] 30s discovery listen finished");
    }
    return;
  }

  // Channel sweep 1..13
  if (espnowScanCurrentCh == 0) {
    if (now - espnowScanStartMs < 180UL) return;
    meshRadioScanLocked = true;
    WiFi.disconnect(false);
    wifiConnected = false;
    if (softApActive) {
      WiFi.softAPdisconnect(false);
      softApActive = false;
    }
    WiFi.mode(WIFI_STA);
    espnowScanCurrentCh = 1;
    esp_wifi_set_channel(1, WIFI_SECOND_CHAN_NONE);
    espnowScanChStepMs = now;
    Serial.println("[Mesh] Discovery scan channel 1/13");
    return;
  }

  if (now - espnowScanChStepMs >= ESPNOW_CH_DWELL_MS) {
    espnowScanChStepMs = now;
    if (espnowScanCurrentCh < 13) {
      espnowScanCurrentCh++;
      esp_wifi_set_channel(espnowScanCurrentCh, WIFI_SECOND_CHAN_NONE);
      Serial.printf("[Mesh] Discovery scan channel %d/13\n", espnowScanCurrentCh);
    } else {
      // Restore original Hub/Node/Repeater channel, SoftAP and STA connection
      hubChannel = espnowScanSavedChannel;
      WiFi.mode(WIFI_AP_STA);
      esp_wifi_set_channel(hubChannel, WIFI_SECOND_CHAN_NONE);
      if (espnowScanSavedSoftAp || deviceRole == ROLE_WIFI_HUB) {
        initAPMode();
      }
      if (wifiConfigured && wifiSSID.length() > 0) {
        startSTAConnection();
      }
      meshRadioScanLocked = false;
      espnowScanActive = false;
      espnowScanCurrentCh = hubChannel;
      Serial.printf("[Mesh] Channels 1-13 discovery sweep finished; restored ch=%d\n", hubChannel);
    }
  }
}

#if defined(FW_ROLE_NODE)
// ─── Node Telemetry Broadcast (per BmsSlot) ───────────────
inline void meshBroadcastTelemetry(int slotIdx) {
  if (!meshInitialized || meshRadioScanLocked) return;
  if (slotIdx < 0 || slotIdx >= MAX_LOCAL_BMS) return;

  BmsSlot& sl = bmsSlots[slotIdx];
  uint8_t txNodeId = sl.virtualNodeId;
  if (txNodeId < 1 || txNodeId > MESH_MAX_NODES) return; // 0=disabled
  if (txNodeId == 1 && isHubReservedMaskFresh() && (hubReservedSlotsMask & 0x0001u) != 0) return; // #1 reserved by Hub local battery
  if (isDuplicateVirtualNodeId(slotIdx, txNodeId)) return;

  MeshBasicInfoPayload info;
  memset(&info, 0, sizeof(info));

  uint8_t cellCnt = 0;
  bool isConn = sl.connected;
  float cellsSnapshot[24];
  memset(cellsSnapshot, 0, sizeof(cellsSnapshot));

  if (bmsDataMutex != nullptr && xSemaphoreTake(bmsDataMutex, pdMS_TO_TICKS(100)) == pdTRUE) {
    const BMSData& d = sl.data;
    info.voltage_cV = (uint16_t)round(d.totalVoltage * 100.0f);
    info.current_cA = (int16_t)round(d.current * 100.0f);
    info.capRem_cAh = (uint16_t)round(d.capacityRemaining * 100.0f);
    info.capTot_cAh = (uint16_t)round(d.capacityTotal * 100.0f);
    info.cycleCount = d.cycleCount;
    info.balanceStatus = d.balanceStatus;
    info.balanceStatusHigh = d.balanceStatusHigh;
    info.protectionStatus = d.protectionStatus;
    info.soc = d.soc;
    info.fetStatus = d.fetStatus;
    info.cellCount = d.cellCount;
    info.tempSensorCount = d.tempSensorCount;
    info.softwareVersion = d.softwareVersion;
    info.bmsConnected = isConn ? 1 : 0;
    for (int i = 0; i < 6; i++) {
      info.temperatures_dC[i] = (int16_t)round(d.temperatures[i] * 10.0f);
    }
    String effectiveName;
    if (sl.name.length() > 0 && sl.name != "JBD-BMS") {
      effectiveName = sl.name;
    } else if (slotIdx == 0 && nodeName.length() > 0) {
      effectiveName = nodeName;
    } else if (nodeName.length() > 0) {
      effectiveName = nodeName + "-S" + String(slotIdx + 1);
    } else {
      effectiveName = "Node-" + String(txNodeId);
    }
    strncpy(info.nodeName, safeCStr(effectiveName.c_str(), "Node"), sizeof(info.nodeName) - 1);
    info.nodeName[sizeof(info.nodeName) - 1] = '\0';
    strncpy(info.prodDate, safeCStr(d.productionDate.c_str(), ""), sizeof(info.prodDate) - 1);
    info.prodDate[sizeof(info.prodDate) - 1] = '\0';

    cellCnt = d.cellCount;
    for (int i = 0; i < cellCnt && i < 24; i++) {
      cellsSnapshot[i] = d.cellVoltages[i];
    }
    info.covpMv = d.covpMv;
    info.cuvpMv = d.cuvpMv;
    info.chemCode = resolveEffectiveChemistry(d.covpMv, d.cuvpMv, d.cellVoltages, d.cellCount);
    memcpy(info.socCurveMv, d.socCurveMv, sizeof(info.socCurveMv));
    info.socCurveRead = d.socCurveRead ? 1 : 0;
    xSemaphoreGive(bmsDataMutex);
  }

  strncpy(info.imageKey, FW_IMAGE_KEY, sizeof(info.imageKey) - 1);
  info.imageKey[sizeof(info.imageKey) - 1] = '\0';
  strncpy(info.fwVersion, FW_VERSION, sizeof(info.fwVersion) - 1);
  info.fwVersion[sizeof(info.fwVersion) - 1] = '\0';
  strncpy(info.chipCode, FW_BOARD_CODE, sizeof(info.chipCode) - 1);
  info.chipCode[sizeof(info.chipCode) - 1] = '\0';
  if (wifiConnected) {
    IPAddress nodeStaIp = WiFi.localIP();
    info.staIp[0] = nodeStaIp[0];
    info.staIp[1] = nodeStaIp[1];
    info.staIp[2] = nodeStaIp[2];
    info.staIp[3] = nodeStaIp[3];
  }
  if (sl.bmsName.length() > 0) {
    strncpy(info.bmsName, sl.bmsName.c_str(), sizeof(info.bmsName) - 1);
    info.bmsName[sizeof(info.bmsName) - 1] = '\0';
  }
  info.limitA = sl.limitA;
  info.loadState = sl.loadState;

  sendMeshPacket(MSG_BASIC_INFO, txNodeId, MESH_MAX_TTL, &info, sizeof(info));

  if (isConn && cellCnt > 0) {
    delay(8);
    MeshCells1To16Payload c1;
    memset(&c1, 0, sizeof(c1));
    c1.cellCount = cellCnt;
    for (int i = 0; i < 16 && i < cellCnt; i++) {
      c1.cells_mV[i] = (uint16_t)round(cellsSnapshot[i] * 1000.0f);
    }
    sendMeshPacket(MSG_CELLS_1_16, txNodeId, MESH_MAX_TTL, &c1, sizeof(c1));

    if (cellCnt > 16) {
      delay(8);
      MeshCells17To24Payload c2;
      memset(&c2, 0, sizeof(c2));
      c2.cellCount = cellCnt;
      for (int i = 16; i < 24 && i < cellCnt; i++) {
        c2.cells_mV[i - 16] = (uint16_t)round(cellsSnapshot[i] * 1000.0f);
      }
      sendMeshPacket(MSG_CELLS_17_24, txNodeId, MESH_MAX_TTL, &c2, sizeof(c2));
    }
  }
}

// ─── Node: Report Direct Wi-Fi OTA status to Hub over ESP-NOW ──
inline void otaDirectSendStatus(uint8_t replyNodeId, uint32_t otaId, uint8_t state,
                                uint8_t pct, uint8_t errCode, const char* version, const char* msg) {
  uint8_t effNode = (replyNodeId >= 1 && replyNodeId <= MESH_MAX_NODES) ? replyNodeId : nodeId;
  if (effNode < 1 || effNode > MESH_MAX_NODES) return;
  uint8_t pkt[sizeof(MeshOtaStatusPayload) + 1];
  MeshOtaStatusPayload st;
  memset(&st, 0, sizeof(st));
  st.otaId = otaId;
  st.state = state;
  st.percent = pct;
  st.errorCode = errCode;
  if (version != nullptr && version[0] != '\0') {
    strncpy(st.versionStr, version, sizeof(st.versionStr) - 1);
  }
  if (msg != nullptr && msg[0] != '\0') {
    strncpy(st.errorMsg, msg, sizeof(st.errorMsg) - 1);
  }
  memcpy(pkt, &st, sizeof(st));
  pkt[sizeof(st)] = OTA_SRC_DIRECT;
  sendMeshPacket(MSG_OTA_STATUS, effNode, MESH_MAX_TTL, pkt, sizeof(pkt));
}

// ─── Node: Stream OTA Update from Hub SoftAP ──────────────
inline void processNodeOta() {
  if (!pendingOtaReady) return;
  pendingOtaReady = false;
  nodeOtaInProgress = true;

  MeshOtaRequestPayload req = pendingOtaReq;
  uint8_t otaReplyId = (pendingOtaTargetNodeId >= 1 && pendingOtaTargetNodeId <= MESH_MAX_NODES)
                         ? pendingOtaTargetNodeId
                         : nodeId;
  bool bleDeinitialized = false;
  diagLogEventf(DIAG_EVT_OTA, DIAG_LVL_INFO, "Node OTA start id=%lu", (unsigned long)req.otaId);

  auto sendStatus = [&](uint8_t state, uint8_t pct, uint8_t errCode, const char* msg) {
    uint8_t pkt[sizeof(MeshOtaStatusPayload) + 1];
    MeshOtaStatusPayload st;
    memset(&st, 0, sizeof(st));
    st.otaId = req.otaId;
    st.state = state;
    st.percent = pct;
    st.errorCode = errCode;
    strncpy(st.versionStr, req.expectedVersion, sizeof(st.versionStr) - 1);
    if (msg != nullptr) {
      strncpy(st.errorMsg, msg, sizeof(st.errorMsg) - 1);
    }
    memcpy(pkt, &st, sizeof(st));
    pkt[sizeof(st)] = OTA_SRC_MESH;
    sendMeshPacket(MSG_OTA_STATUS, otaReplyId, MESH_MAX_TTL, pkt, sizeof(pkt));
  };

  auto failOta = [&](uint8_t errCode, const char* msg, uint8_t pct = 0) {
    Serial.printf("[Node-OTA] FAILED code=%u msg='%s' pct=%u\n",
                  (unsigned)errCode, msg ? msg : "", (unsigned)pct);
    diagLogEventf(DIAG_EVT_OTA, DIAG_LVL_ERR, "Node OTA err:%s", msg ? msg : "unknown");
    for (int i = 0; i < 3; i++) {
      sendStatus(OTA_NODE_ST_ERROR, pct, errCode, msg ? msg : "");
      delay(80);
      yield();
    }
    WiFi.disconnect(false);
    pendingOtaReady = false;
    nodeOtaInProgress = false;
    activeOtaRequestId = 0;
    Serial.println("[Node-OTA] Resetting OTA state and rebooting in 400 ms...");
    delay(400);
    ESP.restart();
  };

  // Repeat OTA_NODE_ST_ACCEPTED 3x with 60 ms spacing before BLE deinit (broadcast has no ACK)
  for (int i = 0; i < 3; i++) {
    sendStatus(OTA_NODE_ST_ACCEPTED, 0, 0, "");
    delay(60);
    yield();
  }

#if !defined(FW_ROLE_REPEATER)
  // Fully shut down BLE stack before connecting/downloading firmware
  Serial.printf("[Node-OTA] Shutting down BLE before OTA (free heap=%u B)...\n",
                (unsigned)ESP.getFreeHeap());
  stopBleProvisioning();
  if (NimBLEDevice::getInitialized()) {
    NimBLEScan* pScan = NimBLEDevice::getScan();
    if (pScan != nullptr) {
      if (pScan->isScanning()) {
        pScan->stop();
      }
      pScan->clearResults();
    }
    isScanning = false;
    for (int i = 0; i < MAX_LOCAL_BMS; i++) {
      disconnectBMS(i);
      bmsSlots[i].pClient = nullptr;
      bmsSlots[i].pTxCharacteristic = nullptr;
      bmsSlots[i].pRxCharacteristic = nullptr;
      bmsSlots[i].lastNotifiedTxChar = nullptr;
      bmsSlots[i].connected = false;
      bmsSlots[i].isBusy = false;
    }
    delay(120);
    yield();
    NimBLEDevice::deinit(true);
    resetBleProvisioningStateForDeinit();
    bleDeinitialized = true;
    delay(150);
    yield();
    Serial.printf("[Node-OTA] BLE deinit(true) complete (free heap=%u B)\n",
                  (unsigned)ESP.getFreeHeap());
  }
#endif

  auto connectToTempSoftAp = [&]() -> bool {
    Serial.printf("[Node-OTA] Connecting to Hub SoftAP: SSID='%s' ch=%d...\n", req.apSsid, req.channel);
    sendStatus(OTA_NODE_ST_CONNECTING, 0, 0, "");

    WiFi.disconnect(false);
    delay(120);
    WiFi.begin(req.apSsid, req.apPass, req.channel);

    unsigned long startConn = millis();
    while (WiFi.status() != WL_CONNECTED && (millis() - startConn) < 20000UL) {
      if (pendingRemoteReboot && (long)(millis() - pendingRemoteRebootAtMs) >= 0) {
        ESP.restart();
      }
      delay(150);
      yield();
    }
    return (WiFi.status() == WL_CONNECTED);
  };

  bool usingStaMode = (req.apSsid[0] == '\0');
  bool connectedToTempAp = false;
  if (usingStaMode) {
    if (WiFi.status() != WL_CONNECTED) {
      failOta(2, "node_sta_not_connected");
      return;
    }
    Serial.printf("[Node-OTA] Using LAN STA connection (no WiFi.disconnect), My IP=%s\n",
                  WiFi.localIP().toString().c_str());
    sendStatus(OTA_NODE_ST_CONNECTING, 0, 0, "");
  } else {
    if (!connectToTempSoftAp()) {
      failOta(2, "node_ap_connect_failed");
      return;
    }
    connectedToTempAp = true;
  }

  IPAddress hubIp(req.hubIp);
  String url = "http://" + hubIp.toString() + ":" + String(req.port) + String(req.path);
  Serial.printf("[Node-OTA] Ready! My IP=%s. GET %s\n",
                WiFi.localIP().toString().c_str(), url.c_str());

  WiFiClient client;
  HTTPClient http;
  http.setReuse(false);
  http.useHTTP10(true);
  http.setConnectTimeout(10000);
  http.setTimeout(25000);

  if (!http.begin(client, url)) {
    failOta(3, "node_http_connect_failed");
    return;
  }

  int httpCode = http.GET();
  if (httpCode != HTTP_CODE_OK && !connectedToTempAp && req.apSsid[0] != '\0') {
    Serial.printf("[Node-OTA] STA HTTP GET failed (code=%d), falling back to Hub SoftAP '%s'\n",
                  httpCode, req.apSsid);
    http.end();
    if (!connectToTempSoftAp()) {
      failOta(2, "node_ap_connect_failed");
      return;
    }
    connectedToTempAp = true;
    if (!http.begin(client, url)) {
      failOta(3, "node_http_connect_failed");
      return;
    }
    httpCode = http.GET();
  }

  char errBuf[32];
  if (httpCode != HTTP_CODE_OK) {
    Serial.printf("[Node-OTA] HTTPClient GET failed: code=%d (%s) bytes=0/%u\n",
                  httpCode, HTTPClient::errorToString(httpCode).c_str(), (unsigned)req.fileSize);
    snprintf(errBuf, sizeof(errBuf), "http_code=%d 0/%u", httpCode, (unsigned)req.fileSize);
    http.end();
    failOta(4, errBuf);
    return;
  }

  int contentLength = http.getSize();
  size_t expectedSize = (req.fileSize > 0)
                          ? (size_t)req.fileSize
                          : ((contentLength > 0) ? (size_t)contentLength : 0);
  if (expectedSize == 0 || expectedSize > ESP.getFreeSketchSpace()) {
    Serial.printf("[Node-OTA] Invalid size: %u (contentLen=%d, free sketch=%u)\n",
                  (unsigned)expectedSize, contentLength, (unsigned)ESP.getFreeSketchSpace());
    http.end();
    failOta(5, "invalid_firmware_size");
    return;
  }

  WiFiClient* stream = http.getStreamPtr();
  if (stream == nullptr) {
    http.end();
    snprintf(errBuf, sizeof(errBuf), "http_code=%d 0/%u",
             HTTPC_ERROR_NO_STREAM, (unsigned)expectedSize);
    failOta(4, errBuf);
    return;
  }

  // Read first block (512 bytes) to verify image header & chip ID before touching flash
  uint8_t firstBuf[512];
  size_t firstRead = 0;
  unsigned long startFirst = millis();
  while (firstRead < sizeof(firstBuf) && firstRead < expectedSize &&
         (millis() - startFirst < 10000UL)) {
    int avail = stream->available();
    if (avail > 0) {
      size_t want = sizeof(firstBuf) - firstRead;
      if (expectedSize - firstRead < want) want = expectedSize - firstRead;
      if ((size_t)avail < want) want = (size_t)avail;
      int r = stream->readBytes(firstBuf + firstRead, want);
      if (r > 0) {
        firstRead += (size_t)r;
      }
    } else if (!stream->connected()) {
      break;
    } else {
      if (pendingRemoteReboot && (long)(millis() - pendingRemoteRebootAtMs) >= 0) {
        ESP.restart();
      }
      delay(10);
      yield();
    }
  }

  if (firstRead < 16) {
    Serial.printf("[Node-OTA] Header read truncated: %u/%u bytes\n",
                  (unsigned)firstRead, (unsigned)expectedSize);
    snprintf(errBuf, sizeof(errBuf), "bytes=%u/%u", (unsigned)firstRead, (unsigned)expectedSize);
    http.end();
    failOta(6, errBuf);
    return;
  }

  // 1. Magic check: byte 0 == 0xE9
  if (firstBuf[0] != 0xE9) {
    Serial.printf("[Node-OTA] Invalid magic byte: 0x%02X (expected 0xE9)\n", firstBuf[0]);
    http.end();
    failOta(7, "invalid_magic_byte");
    return;
  }

  // 2. Chip ID check: bytes 12..13
  uint16_t chipId = (uint16_t)firstBuf[12] | ((uint16_t)firstBuf[13] << 8);
#if defined(BOARD_C3)
  const uint16_t expectedChipId = 0x0005; // ESP32-C3
#else
  const uint16_t expectedChipId = 0x0009; // ESP32-S3
#endif

  if (chipId != expectedChipId) {
    Serial.printf("[Node-OTA] Chip ID mismatch: 0x%04X (expected 0x%04X)\n", chipId, expectedChipId);
    http.end();
    failOta(8, "chip_id_mismatch");
    return;
  }

  // Start Update
  if (!Update.begin(expectedSize, U_FLASH)) {
    Serial.printf("[Node-OTA] Update.begin failed: %s\n", Update.errorString());
    http.end();
    failOta(9, "flash_write_error");
    return;
  }

  if (strlen(req.md5) == 32) {
    Update.setMD5(req.md5);
  }

  if (Update.write(firstBuf, firstRead) != firstRead) {
    Update.abort();
    http.end();
    failOta(10, "flash_write_error");
    return;
  }

  size_t totalWritten = firstRead;
  uint8_t chunk[1024];
  uint8_t lastPct = 0;
  unsigned long lastStatusMs = millis();
  unsigned long lastDataMs = millis();
  bool readTimedOut = false;

  sendStatus(OTA_NODE_ST_DOWNLOADING, (uint8_t)((totalWritten * 100ULL) / expectedSize), 0, "");

  while (totalWritten < expectedSize) {
    int avail = stream->available();
    if (avail > 0) {
      size_t toRead = sizeof(chunk);
      if (expectedSize - totalWritten < toRead) toRead = expectedSize - totalWritten;
      if ((size_t)avail < toRead) toRead = (size_t)avail;
      int r = stream->readBytes(chunk, toRead);
      if (r > 0) {
        if (Update.write(chunk, (size_t)r) != (size_t)r) {
          Serial.println("[Node-OTA] Flash write error!");
          Update.abort();
          http.end();
          failOta(11, "flash_write_error", (uint8_t)((totalWritten * 100ULL) / expectedSize));
          return;
        }
        totalWritten += (size_t)r;
        lastDataMs = millis();

        uint8_t pct = (uint8_t)((totalWritten * 100ULL) / expectedSize);
        unsigned long nowStMs = millis();
        if (pct >= lastPct + 5 || (nowStMs - lastStatusMs >= 1000UL && pct != lastPct) || pct == 100) {
          lastPct = pct;
          lastStatusMs = nowStMs;
          sendStatus(OTA_NODE_ST_DOWNLOADING, pct, 0, "");
          Serial.printf("[Node-OTA] Progress: %u%% (%u/%u)\n",
                        (unsigned)pct, (unsigned)totalWritten, (unsigned)expectedSize);
        }
      }
    } else if (!stream->connected()) {
      break;
    } else if (millis() - lastDataMs >= 25000UL) {
      readTimedOut = true;
      break;
    } else {
      if (pendingRemoteReboot && (long)(millis() - pendingRemoteRebootAtMs) >= 0) {
        ESP.restart();
      }
      delay(5);
      yield();
    }
  }

  http.end();

  if (totalWritten != expectedSize) {
    uint8_t pct = (uint8_t)((totalWritten * 100ULL) / expectedSize);
    Serial.printf("[Node-OTA] Incomplete write: %u/%u bytes (timeout=%d)\n",
                  (unsigned)totalWritten, (unsigned)expectedSize, readTimedOut ? 1 : 0);
    Update.abort();
    if (readTimedOut) {
      snprintf(errBuf, sizeof(errBuf), "http_code=%d %u/%u",
               HTTPC_ERROR_READ_TIMEOUT, (unsigned)totalWritten, (unsigned)expectedSize);
    } else {
      snprintf(errBuf, sizeof(errBuf), "http_drop %u/%u",
               (unsigned)totalWritten, (unsigned)expectedSize);
    }
    failOta(12, errBuf, pct);
    return;
  }

  sendStatus(OTA_NODE_ST_VERIFYING, 100, 0, "");
  Serial.println("[Node-OTA] Verifying MD5 & partition...");

  if (!Update.end(true)) {
    String uErr = Update.errorString();
    Serial.printf("[Node-OTA] Update.end failed: %s\n", uErr.c_str());
    String lowErr = uErr;
    lowErr.toLowerCase();
    failOta(13, (lowErr.indexOf("md5") >= 0) ? "md5_mismatch" : "flash_write_error", 100);
    return;
  }

  if (!Update.isFinished()) {
    Serial.println("[Node-OTA] Update not finished!");
    failOta(14, "flash_write_error", 100);
    return;
  }

  Serial.println("[Node-OTA] Update SUCCESS! Notifying Hub and rebooting...");
  diagLogEvent(DIAG_EVT_OTA, DIAG_LVL_INFO, "Node OTA success");
  for (int i = 0; i < 2; i++) {
    sendStatus(OTA_NODE_ST_REBOOTING, 100, 0, "");
    delay(150);
  }

  WiFi.disconnect(false);
  delay(100);

  ESP.restart();
}

// ─── Node: Process Remote MOSFET & EEPROM Commands (per slot) ─
inline void processPendingNodeCommand() {
  if (nodeOtaInProgress || !pendingNodeCmdReady) return;

  uint8_t localBuf[250];
  size_t len = pendingNodeCmdLen;
  if (len < sizeof(MeshHeader) || len > sizeof(localBuf)) {
    pendingNodeCmdReady = false;
    return;
  }
  memcpy(localBuf, pendingNodeCmdBuf, len);
  pendingNodeCmdReady = false;

  MeshHeader hdr;
  memcpy(&hdr, localBuf, sizeof(MeshHeader));
  const uint8_t* payload = localBuf + sizeof(MeshHeader);

  int slotIdx = findSlotByVirtualNodeId(hdr.nodeId);
  if (slotIdx < 0 || slotIdx >= MAX_LOCAL_BMS) return;
  BmsSlot& sl = bmsSlots[slotIdx];
  uint8_t replyId = sl.virtualNodeId;

  if (hdr.msgType == MSG_CMD_MOSFET && len >= sizeof(MeshHeader) + sizeof(MeshCmdMosfetPayload)) {
    MeshCmdMosfetPayload cmd;
    memcpy(&cmd, payload, sizeof(cmd));

    MeshMosfetAckPayload ack;
    memset(&ack, 0, sizeof(ack));
    ack.reqId = cmd.reqId;
    ack.ackForMsgType = MSG_CMD_MOSFET;
    ack.hasEeprom = 0;

    MosfetExecResult mres;
    memset(&mres, 0, sizeof(mres));
    controlMOSFET(cmd.mask, slotIdx, nullptr, &mres);

    ack.status = mres.code;
    ack.fetStatus = mres.fetStatus;
    ack.protectionStatus = mres.protectionStatus;
    ack.bmsStatus = mres.bmsStatus;
    ack.waitSec = mres.waitSec;

    sendMeshPacket(MSG_ACK_RESP, replyId, MESH_MAX_TTL, &ack, sizeof(ack));
    if (sl.connected) {
      meshBroadcastTelemetry(slotIdx);
    }
    return;
  }

  if (hdr.msgType == MSG_CMD_EEPROM && len >= sizeof(MeshHeader) + sizeof(MeshCmdEepromPayload)) {
    MeshCmdEepromPayload cmd;
    memcpy(&cmd, payload, sizeof(cmd));

    MeshAckPayload ack;
    memset(&ack, 0, sizeof(ack));
    ack.reqId = cmd.reqId;
    ack.ackForMsgType = MSG_CMD_EEPROM;

    uint8_t st = 0;
    if (cmd.action == EEPROM_ACT_READ) {
      bool ok = readLocalEeprom(slotIdx, (int)replyId, ack.regs, ack.errorCounts, st);
      ack.status = st;
      ack.hasEeprom = ok ? 1 : 0;
      sendMeshPacket(MSG_ACK_RESP, replyId, MESH_MAX_TTL, &ack,
                     ok ? sizeof(MeshAckPayload) : 5);
      if (ok && sl.connected) {
        meshBroadcastTelemetry(slotIdx);
      }
    } else {
      bool ok = writeLocalEeprom(slotIdx, (int)replyId, cmd.regs, cmd.writeMask, st);
      ack.status = st;
      ack.hasEeprom = 0;
      sendMeshPacket(MSG_ACK_RESP, replyId, MESH_MAX_TTL, &ack, 5);
      if (ok && sl.connected) {
        meshBroadcastTelemetry(slotIdx);
      }
    }
  }
}
#endif

#if defined(FW_ROLE_HUB)
// ─── Hub Synchronous Remote Command Helpers (3 Retries) ───
inline bool sendMeshMosfetAndWait(uint8_t targetNode, uint8_t mask, MosfetExecResult& outRes) {
  memset(&outRes, 0, sizeof(outRes));
  if (!meshInitialized || meshRadioScanLocked) {
    outRes.code = MOSFET_RES_RADIO_BUSY;
    return false;
  }
  if (targetNode < 1 || targetNode > MESH_MAX_NODES) {
    outRes.code = MOSFET_RES_INVALID;
    return false;
  }
  if (hubNodes != nullptr && !isHubNodeOnline(targetNode - 1)) {
    outRes.code = MOSFET_RES_NODE_OFFLINE;
    return false;
  }

  for (int attempt = 0; attempt < 3; attempt++) {
    uint16_t reqId = nextPacketId();
    MeshCmdMosfetPayload cmd = { reqId, mask };

    hubAckReceived = false;
    hubAckDataLen = 0;
    hubAckWaitReqId = reqId;
    hubAckWaitNodeId = targetNode;

    sendMeshPacket(MSG_CMD_MOSFET, targetNode, MESH_MAX_TTL, &cmd, sizeof(cmd), reqId);

    unsigned long start = millis();
    while (!hubAckReceived && (millis() - start) < 2800) {
      delay(10);
      yield();
    }

    if (hubAckReceived && hubAckData.ackForMsgType == MSG_CMD_MOSFET) {
      outRes.code = hubAckData.status;
      if (hubAckDataLen >= sizeof(MeshMosfetAckPayload)) {
        outRes.fetStatus = hubMosfetAckData.fetStatus;
        outRes.protectionStatus = hubMosfetAckData.protectionStatus;
        outRes.bmsStatus = hubMosfetAckData.bmsStatus;
        outRes.waitSec = hubMosfetAckData.waitSec;
        if (hubNodes != nullptr &&
            (outRes.code == MOSFET_RES_OK ||
             outRes.code == MOSFET_RES_NOT_SWITCHED ||
             outRes.code == MOSFET_RES_REJECTED ||
             outRes.code == MOSFET_RES_RATE_LIMIT)) {
          hubNodes[targetNode - 1].fetStatus = outRes.fetStatus;
          hubNodes[targetNode - 1].protectionStatus = outRes.protectionStatus;
          hubNodes[targetNode - 1].lastSeenMs = millis();
        }
      } else if (hubNodes != nullptr) {
        outRes.fetStatus = hubNodes[targetNode - 1].fetStatus;
        outRes.protectionStatus = hubNodes[targetNode - 1].protectionStatus;
      }
      return (outRes.code == MOSFET_RES_OK);
    }
  }
  outRes.code = MOSFET_RES_TIMEOUT;
  if (hubNodes != nullptr && targetNode >= 1 && targetNode <= MESH_MAX_NODES) {
    outRes.fetStatus = hubNodes[targetNode - 1].fetStatus;
    outRes.protectionStatus = hubNodes[targetNode - 1].protectionStatus;
  }
  return false;
}

inline bool sendMeshEepromReadAndWait(uint8_t targetNode, uint16_t outRegs[MESH_EEPROM_REGS], uint16_t outErrors[MESH_ERROR_CNTS], uint8_t& outStatus) {
  unsigned long t0 = millis();
  Serial.printf("[EEPROM] READ node=%u slot=-1 start\n", (unsigned)targetNode);
  diagLogEventf(DIAG_EVT_BLE, DIAG_LVL_INFO, "EEPROM READ n=%u start", (unsigned)targetNode);

  if (!meshInitialized || meshRadioScanLocked) {
    outStatus = 4; // radio_unavailable
    unsigned long dur = millis() - t0;
    Serial.printf("[EEPROM] READ node=%u slot=-1 err=radio_unavailable dur=%lums regs=0\n", (unsigned)targetNode, dur);
    diagLogEventf(DIAG_EVT_BLE, DIAG_LVL_WARN, "EEPROM R n=%u radio %lums", (unsigned)targetNode, dur);
    return false;
  }
  if (targetNode < 1 || targetNode > MESH_MAX_NODES ||
      hubNodes == nullptr || (!hubNodes[targetNode - 1].hasOwnerMac && !hubNodes[targetNode - 1].hasBoundMac) || !isHubNodeOnline(targetNode - 1)) {
    outStatus = 5; // node_offline
    unsigned long dur = millis() - t0;
    Serial.printf("[EEPROM] READ node=%u slot=-1 err=node_offline dur=%lums regs=0\n", (unsigned)targetNode, dur);
    diagLogEventf(DIAG_EVT_BLE, DIAG_LVL_WARN, "EEPROM R n=%u offline %lums", (unsigned)targetNode, dur);
    return false;
  }

  for (int attempt = 0; attempt < 3; attempt++) {
    uint16_t reqId = nextPacketId();
    MeshCmdEepromPayload cmd;
    memset(&cmd, 0, sizeof(cmd));
    cmd.reqId = reqId;
    cmd.action = EEPROM_ACT_READ;

    hubAckReceived = false;
    hubAckWaitReqId = reqId;
    hubAckWaitNodeId = targetNode;

    sendMeshPacket(MSG_CMD_EEPROM, targetNode, MESH_MAX_TTL, &cmd, sizeof(cmd), reqId);

    unsigned long start = millis();
    while (!hubAckReceived && (millis() - start) < 7500) {
      delay(15);
      yield();
    }

    if (hubAckReceived && hubAckData.ackForMsgType == MSG_CMD_EEPROM) {
      outStatus = hubAckData.status;
      if (outStatus == 0 && hubAckData.hasEeprom) {
        memcpy(outRegs, hubAckData.regs, sizeof(uint16_t) * MESH_EEPROM_REGS);
        memcpy(outErrors, hubAckData.errorCounts, sizeof(uint16_t) * MESH_ERROR_CNTS);
        updateHubNodeEepromFromRegs(targetNode, outRegs, ~0ULL);
        unsigned long dur = millis() - t0;
        Serial.printf("[EEPROM] READ node=%u slot=-1 ok dur=%lums regs=%d\n",
                      (unsigned)targetNode, dur, MESH_EEPROM_REGS);
        diagLogEventf(DIAG_EVT_BLE, DIAG_LVL_INFO, "EEPROM R n=%u ok r=%d %lums",
                      (unsigned)targetNode, MESH_EEPROM_REGS, dur);
        return true;
      }
      const char* errName = (outStatus == 1) ? "bms_disconnected" :
                            (outStatus == 2) ? "factory_mode_failed" : "node_err";
      unsigned long dur = millis() - t0;
      Serial.printf("[EEPROM] READ node=%u slot=-1 err=%s dur=%lums regs=0\n",
                    (unsigned)targetNode, errName, dur);
      diagLogEventf(DIAG_EVT_BLE, DIAG_LVL_ERR, "EEPROM R n=%u %s %lums",
                    (unsigned)targetNode, (outStatus == 1) ? "no_bms" : "fact_err", dur);
      return false;
    }
  }
  outStatus = 255;
  unsigned long dur = millis() - t0;
  Serial.printf("[EEPROM] READ node=%u slot=-1 err=espnow_timeout dur=%lums regs=0\n", (unsigned)targetNode, dur);
  diagLogEventf(DIAG_EVT_BLE, DIAG_LVL_ERR, "EEPROM R n=%u timeout %lums", (unsigned)targetNode, dur);
  return false;
}

inline bool sendMeshEepromWriteAndWait(uint8_t targetNode, const uint16_t inRegs[MESH_EEPROM_REGS], uint64_t writeMask, uint8_t& outStatus) {
  unsigned long t0 = millis();
  uint16_t targetRegsCnt = 0;
  for (int i = 0; i < MESH_EEPROM_REGS; i++) {
    if ((writeMask >> i) & 1ULL) {
      if (MESH_REG_ADDRS[i] == REG_MFG_DATE || MESH_REG_ADDRS[i] == REG_SERIAL_NUM) continue;
      targetRegsCnt++;
    }
  }
  Serial.printf("[EEPROM] WRITE node=%u slot=-1 start regs=%u\n", (unsigned)targetNode, (unsigned)targetRegsCnt);
  diagLogEventf(DIAG_EVT_BLE, DIAG_LVL_INFO, "EEPROM WRITE n=%u start", (unsigned)targetNode);

  if (!meshInitialized || meshRadioScanLocked) {
    outStatus = 4; // radio_unavailable
    unsigned long dur = millis() - t0;
    Serial.printf("[EEPROM] WRITE node=%u slot=-1 err=radio_unavailable dur=%lums regs=0\n", (unsigned)targetNode, dur);
    diagLogEventf(DIAG_EVT_BLE, DIAG_LVL_WARN, "EEPROM W n=%u radio %lums", (unsigned)targetNode, dur);
    return false;
  }
  if (targetNode < 1 || targetNode > MESH_MAX_NODES ||
      hubNodes == nullptr || (!hubNodes[targetNode - 1].hasOwnerMac && !hubNodes[targetNode - 1].hasBoundMac) || !isHubNodeOnline(targetNode - 1)) {
    outStatus = 5; // node_offline
    unsigned long dur = millis() - t0;
    Serial.printf("[EEPROM] WRITE node=%u slot=-1 err=node_offline dur=%lums regs=0\n", (unsigned)targetNode, dur);
    diagLogEventf(DIAG_EVT_BLE, DIAG_LVL_WARN, "EEPROM W n=%u offline %lums", (unsigned)targetNode, dur);
    return false;
  }

  for (int attempt = 0; attempt < 3; attempt++) {
    uint16_t reqId = nextPacketId();
    MeshCmdEepromPayload cmd;
    memset(&cmd, 0, sizeof(cmd));
    cmd.reqId = reqId;
    cmd.action = EEPROM_ACT_WRITE;
    cmd.writeMask = writeMask;
    memcpy(cmd.regs, inRegs, sizeof(uint16_t) * MESH_EEPROM_REGS);

    hubAckReceived = false;
    hubAckWaitReqId = reqId;
    hubAckWaitNodeId = targetNode;

    sendMeshPacket(MSG_CMD_EEPROM, targetNode, MESH_MAX_TTL, &cmd, sizeof(cmd), reqId);

    unsigned long start = millis();
    while (!hubAckReceived && (millis() - start) < 8500) {
      delay(15);
      yield();
    }

    if (hubAckReceived && hubAckData.ackForMsgType == MSG_CMD_EEPROM) {
      outStatus = hubAckData.status;
      bool ok = (outStatus == 0);
      unsigned long dur = millis() - t0;
      if (ok) {
        updateHubNodeEepromFromRegs(targetNode, inRegs, writeMask);
        Serial.printf("[EEPROM] WRITE node=%u slot=-1 ok dur=%lums regs=%u\n",
                      (unsigned)targetNode, dur, (unsigned)targetRegsCnt);
        diagLogEventf(DIAG_EVT_BLE, DIAG_LVL_INFO, "EEPROM W n=%u ok r=%u %lums",
                      (unsigned)targetNode, (unsigned)targetRegsCnt, dur);
      } else {
        const char* errName = (outStatus == 1) ? "bms_disconnected" :
                              (outStatus == 2) ? "factory_mode_failed" :
                              (outStatus == 3) ? "write_failed_locked" : "node_err";
        Serial.printf("[EEPROM] WRITE node=%u slot=-1 err=%s dur=%lums regs=0\n",
                      (unsigned)targetNode, errName, dur);
        diagLogEventf(DIAG_EVT_BLE, DIAG_LVL_ERR, "EEPROM W n=%u st=%u %lums",
                      (unsigned)targetNode, (unsigned)outStatus, dur);
      }
      return ok;
    }
  }
  outStatus = 255;
  unsigned long dur = millis() - t0;
  Serial.printf("[EEPROM] WRITE node=%u slot=-1 err=espnow_timeout dur=%lums regs=0\n", (unsigned)targetNode, dur);
  diagLogEventf(DIAG_EVT_BLE, DIAG_LVL_ERR, "EEPROM W n=%u timeout %lums", (unsigned)targetNode, dur);
  return false;
}

inline bool sendMeshOtaRequest(uint8_t targetNode, const MeshOtaRequestPayload& req, const uint8_t* targetMac = nullptr) {
  if (!meshInitialized || meshRadioScanLocked) return false;
  bool hasMac = (targetMac != nullptr && isMacNonZero(targetMac));
  if (!hasMac && (targetNode < 1 || targetNode > MESH_MAX_NODES)) return false;
  MeshOtaRequestPayload txReq = req;
  if (hasMac) memcpy(txReq.targetMac, targetMac, 6);
  uint16_t reqId = nextPacketId();
  return sendMeshPacket(MSG_OTA_REQUEST, hasMac ? targetNode : targetNode, MESH_MAX_TTL, &txReq, sizeof(txReq), reqId);
}

inline bool sendMeshOtaDirectCmd(uint8_t targetNode, const MeshOtaDirectCmdPayload& cmd, const uint8_t* targetMac = nullptr) {
  if (!meshInitialized || meshRadioScanLocked) return false;
  bool hasMac = (targetMac != nullptr && isMacNonZero(targetMac));
  if (!hasMac && (targetNode < 1 || targetNode > MESH_MAX_NODES)) return false;
  MeshOtaDirectCmdPayload txCmd = cmd;
  if (hasMac) memcpy(txCmd.targetMac, targetMac, 6);
  uint16_t reqId = nextPacketId();
  return sendMeshPacket(MSG_OTA_DIRECT_CMD, targetNode, MESH_MAX_TTL, &txCmd, sizeof(txCmd), reqId);
}

inline bool sendMeshNodeReboot(uint8_t targetNode, uint8_t reason = 1, const uint8_t* targetMac = nullptr) {
  if (!meshInitialized || meshRadioScanLocked) return false;
  bool hasMac = (targetMac != nullptr && isMacNonZero(targetMac));
  if (!hasMac && (targetNode < 1 || targetNode > MESH_MAX_NODES)) return false;
  MeshNodeRebootPayload p;
  memset(&p, 0, sizeof(p));
  p.token = (uint32_t)millis() ^ (uint32_t)random(1000, 999999);
  p.reason = reason;
  if (hasMac) memcpy(p.targetMac, targetMac, 6);
  bool anyOk = false;
  for (int i = 0; i < 3; i++) {
    uint16_t reqId = nextPacketId();
    if (sendMeshPacket(MSG_NODE_REBOOT, targetNode, MESH_MAX_TTL, &p, sizeof(p), reqId)) {
      anyOk = true;
    }
    if (i < 2) {
      delay(80);
      yield();
    }
  }
  return anyOk;
}

inline bool sendMeshHubBind(uint8_t targetNode, const uint8_t targetMac[6], bool bind, bool& outAcked, uint8_t& outAckStatus) {
  outAcked = false;
  outAckStatus = 255;
  if (!meshInitialized || meshRadioScanLocked) return false;
  if (!isMacNonZero(targetMac)) return false;

  MeshHubBindPayload p;
  memset(&p, 0, sizeof(p));
  p.action = bind ? 1 : 0;
  memcpy(p.targetMac, targetMac, 6);
  _getLocalStaMac(p.hubMac);
  p.token = (uint32_t)millis() ^ (uint32_t)random(1000, 999999);

  bool anyTx = false;
  for (int i = 0; i < 3; i++) {
    uint16_t reqId = nextPacketId();
    hubAckReceived = false;
    hubAckWaitReqId = reqId;
    hubAckWaitNodeId = 0; // Match bind ACK strictly by reqId (board may have 0 batteries)
    if (sendMeshPacket(MSG_HUB_BIND, targetNode, MESH_MAX_TTL, &p, sizeof(p), reqId)) {
      anyTx = true;
    }
    unsigned long waitStart = millis();
    while (millis() - waitStart < 180UL) {
      if (hubAckReceived && hubAckData.ackForMsgType == MSG_HUB_BIND) {
        outAcked = true;
        outAckStatus = hubAckData.status;
        if (outAckStatus == 0) {
          int devIdx = _findHubDeviceByMac(targetMac);
          if (devIdx >= 0) {
            hubDevices[devIdx].hasHubBoundField = true;
            hubDevices[devIdx].peerHubBound = bind;
            hubDevices[devIdx].peerHubBoundToSelf = bind;
          }
        }
        return true;
      }
      delay(5);
      yield();
    }
  }
  return anyTx;
}

// Sends full 21-byte MSG_HEARTBEAT and optionally a parallel legacy 9-byte MSG_HEARTBEAT
// (wifiChannel + hubTimestamp + hubIp) for older v1.0.86 nodes.
inline void sendHubHeartbeatDual(unsigned long nowMs, bool includeLegacy = true) {
  MeshHeartbeatPayload hb;
  fillHubHeartbeatPayload(hb, nowMs);
  sendMeshPacket(MSG_HEARTBEAT, 0, MESH_MAX_TTL, &hb, sizeof(hb));
  if (includeLegacy) {
    delay(10);
    yield();
    sendMeshPacket(MSG_HEARTBEAT, 0, MESH_MAX_TTL, &hb, MESH_HEARTBEAT_LEGACY_SIZE);
  }
}
#endif

// ─── BOOT Button & Auto-Sleep Controller ──────────────────
// 1.5s hold wakes local AP/Web on Node/Repeater; 10s runtime hold triggers resetBoardToNew().
inline void handleBootButtonAndPower() {
  if (meshRadioScanLocked) return;

  static bool bootInitChecked = false;
  static bool bootWaitReleaseOnStart = false;
  static unsigned long bootPressStart = 0;
  static bool bootWasPressed = false;
  static bool bootWakeTriggered = false;
  static bool bootResetCountdownShown = false;
  static int bootLastCountdownSec = -1;

  bool pressed = (digitalRead(BOOT_BUTTON_PIN) == LOW);
  unsigned long now = millis();

  if (!bootInitChecked) {
    bootInitChecked = true;
    if (pressed) {
      bootWaitReleaseOnStart = true;
      Serial.println("[BOOT] Button held at power-on/reset - ignoring until released");
    }
  }

  if (bootWaitReleaseOnStart) {
    if (!pressed) {
      bootWaitReleaseOnStart = false;
    }
  } else if (pressed) {
    if (!bootWasPressed) {
      bootWasPressed = true;
      bootPressStart = now;
      bootWakeTriggered = false;
      bootResetCountdownShown = false;
      bootLastCountdownSec = -1;
#if defined(FW_ROLE_NODE) || defined(FW_ROLE_REPEATER)
      if (!webServerActive) {
        startLocalWebAndAP();
        bootWakeTriggered = true;
      }
#endif
    } else {
      unsigned long heldMs = now - bootPressStart;
      if (!bootWakeTriggered && heldMs >= 1500UL) {
        bootWakeTriggered = true;
#if defined(FW_ROLE_NODE) || defined(FW_ROLE_REPEATER)
        startLocalWebAndAP();
#endif
      }

      if (heldMs >= 2000UL && !isAnyOtaActive()) {
        int secLeft = (heldMs >= 10000UL) ? 0 : (int)((10999UL - heldMs) / 1000UL);
        if (secLeft != bootLastCountdownSec) {
          bootLastCountdownSec = secLeft;
          if (secLeft > 0) {
            bootResetCountdownShown = true;
            displayResetCountdown(secLeft);
            Serial.printf("[Reset] Hold BOOT: %d s remaining (release to cancel)\n", secLeft);
          } else {
            Serial.println("[Reset] BOOT held 10s - resetting board to new state!");
            resetBoardToNew();
          }
        }
      }
    }
  } else {
    if (bootResetCountdownShown) {
      bootResetCountdownShown = false;
      displayResetCancel();
      Serial.println("[Reset] BOOT released - board reset cancelled");
    }
    bootWasPressed = false;
    bootWakeTriggered = false;
    bootLastCountdownSec = -1;
  }

#if defined(FW_ROLE_NODE)
  bool hubOnline = (lastHubHeartbeat > 0) && ((now - lastHubHeartbeat) <= NODE_HUB_LOST_MS);
  if (hubOnline) {
    if (webServerActive && (now - lastWebActivity > NODE_WEB_IDLE_SLEEP_MS)) {
      stopLocalWebAndAP();
    }
  } else {
    if (!webServerActive) {
      startLocalWebAndAP();
    }
  }
#elif defined(FW_ROLE_REPEATER)
  if (softApActive || webServerActive) {
    if (WiFi.softAPgetStationNum() > 0) {
      lastWebActivity = now;
      repeaterWakeTime = now;
    } else if ((now - repeaterWakeTime >= REPEATER_WEB_IDLE_MS) &&
               (now - lastWebActivity >= REPEATER_WEB_IDLE_MS)) {
      Serial.println("[Repeater] 60s idle window expired - disabling AP, pure repeater mode");
      stopLocalWebAndAP();
    }
  }
#endif
}

// ─── Periodic Device Info Announcement (Node & Repeater) ─
#if defined(FW_ROLE_NODE) || defined(FW_ROLE_REPEATER)
#define DEVICE_INFO_INTERVAL_MS 30000UL
inline void sendDeviceInfoIfDue(unsigned long now) {
  if (!meshInitialized || meshRadioScanLocked) return;
  static bool sentOnce = false;
  static unsigned long lastSentMs = 0;
  static uint32_t lastSentIp = 0;
  uint32_t curIp = wifiConnected ? (uint32_t)localIP : 0;
  bool ipChanged = (curIp != lastSentIp);
  bool forceNow = false;
#if defined(FW_ROLE_NODE)
  if (nodeForceDeviceInfoNow) {
    forceNow = true;
    nodeForceDeviceInfoNow = false;
  }
#endif
  if (sentOnce && !ipChanged && !forceNow && (now - lastSentMs) < DEVICE_INFO_INTERVAL_MS) return;

  sentOnce = true;
  lastSentMs = now;
  lastSentIp = curIp;

  MeshDeviceInfoPayload di;
  memset(&di, 0, sizeof(di));
  if (esp_wifi_get_mac(WIFI_IF_STA, di.mac) != ESP_OK) {
    uint64_t ef = ESP.getEfuseMac();
    for (int i = 0; i < 6; i++) di.mac[i] = (uint8_t)((ef >> (i * 8)) & 0xFF);
  }
  di.role = DEFAULT_DEVICE_ROLE;
#if defined(FW_ROLE_REPEATER)
  strncpy(di.name, "Repeater", sizeof(di.name) - 1);
  di.bmsCount = 0;
#else
  String dn = nodeName.length() > 0 ? nodeName : (String("Node-") + String(nodeId));
  strncpy(di.name, dn.c_str(), sizeof(di.name) - 1);
  uint8_t bCnt = 0;
  for (int i = 0; i < MAX_LOCAL_BMS; i++) {
    if (bmsSlots[i].mac.length() > 0 || bmsSlots[i].connected) bCnt++;
  }
  di.bmsCount = bCnt;
#endif
  strncpy(di.fwVersion, FW_VERSION, sizeof(di.fwVersion) - 1);
  strncpy(di.imageKey, FW_IMAGE_KEY, sizeof(di.imageKey) - 1);
  if (curIp != 0) {
    IPAddress ipObj(curIp);
    di.staIp[0] = ipObj[0]; di.staIp[1] = ipObj[1]; di.staIp[2] = ipObj[2]; di.staIp[3] = ipObj[3];
  }
  String ap = getRoleAPName();
  strncpy(di.apSsid, ap.c_str(), sizeof(di.apSsid) - 1);
  di.uptimeSec = (uint32_t)(now / 1000UL);
#if defined(FW_ROLE_NODE)
  if (hubBound && isMacNonZero(boundHubMac)) {
    di.hubBound = 1;
    memcpy(di.boundHubMac, boundHubMac, 6);
  }
  di.usedSlotsMask = getNodeAllUsedSlotsMask();
  di.unverifiedSlotsMask = nodeOfflineSelectedMask & di.usedSlotsMask;
  uint8_t oFlags = 0;
  if (wifiConnected) oFlags |= MESH_DEV_OTA_FLAG_WIFI_OK;
  if (otaDirectInternetKnown) oFlags |= MESH_DEV_OTA_FLAG_INTERNET_KNOWN;
  if (otaDirectInternetOk) oFlags |= MESH_DEV_OTA_FLAG_INTERNET_OK;
  if (hasKnownHubMac) oFlags |= MESH_DEV_OTA_FLAG_KNOWN_HUB_MAC;
  if (otaDirectFailedRecently()) oFlags |= MESH_DEV_OTA_FLAG_DIRECT_FAIL_COOL;
  di.otaFlags = oFlags;
#endif

  // Use nodeId=0 ("no battery") or Node ID 2..10; Hub always keys MSG_DEVICE_INFO by MAC
  uint8_t hdrNode = 0;
#if defined(FW_ROLE_NODE)
  hdrNode = (nodeId >= 2 && nodeId <= MESH_MAX_NODES) ? nodeId : 0;
#endif
  sendMeshPacket(MSG_DEVICE_INFO, hdrNode, MESH_MAX_TTL, &di, sizeof(di));
}
#endif

// ─── Periodic Mesh Loop ───────────────────────────────────
inline void handleMesh() {
  unsigned long now = millis();

  handleEspnowScan();

#if defined(FW_ROLE_REPEATER)
  if (meshRadioScanLocked) return;
  while (relayReadIdx != relayWriteIdx) {
    RelaySlot& slot = relayQueue[relayReadIdx];
    if (slot.ready) {
      diagEspnowTxAttempt++;
      if (esp_now_send(MESH_BCAST_MAC, slot.buf, slot.len) != ESP_OK) {
        diagEspnowTxSubmitFail++;
        diagEspnowErrKind = 1;
        diagEspnowErrPending = true;
      }
      slot.ready = false;
      repeaterRelayedCount++;
    }
    relayReadIdx = (relayReadIdx + 1) % RELAY_QUEUE_SIZE;
  }
  sendDeviceInfoIfDue(now);
  return;
#elif defined(FW_ROLE_NODE)
  if (pendingBindReady) {
    uint8_t act = pendingBindAction;
    uint8_t macCopy[6];
    memcpy(macCopy, pendingBindHubMac, 6);
    pendingBindReady = false;
    if (act == 1) {
      saveNodeHubBinding(macCopy);
    } else {
      clearNodeHubBinding();
    }
  }
  if (pendingRemoteReboot && (long)(millis() - pendingRemoteRebootAtMs) >= 0) {
    Serial.println("[Node] Executing pending remote reboot...");
    ESP.restart();
  }
  processNodeOta();
  processPendingNodeCommand();
  sendDeviceInfoIfDue(now);
  return;
#elif defined(FW_ROLE_HUB)
  if (meshRadioScanLocked) return;

  if (wifiConnected) {
    uint8_t staCh = WiFi.channel();
    if (staCh >= 1 && staCh <= 13 && staCh != hubChannel) {
      hubChannel = staCh;
      Serial.printf("[Hub] Channel synced to router AP: ch=%d\n", hubChannel);
    }
  }

  static unsigned long lastHb = 0;
  if (now - lastHb >= HUB_HEARTBEAT_INTERVAL) {
    lastHb = now;
    checkHubNodesBmsAbsence(now);
    sendHubHeartbeatDual(now, hasHubUnconfirmedBoundOrLegacyNode());
  }

  static unsigned long lastHist = 0;
  if (hubNodes && hubHistory && (now - lastHist >= HUB_HISTORY_INTERVAL)) {
    lastHist = now;
    uint32_t ts = (uint32_t)(now / 1000UL);
    for (int i = 0; i < MESH_MAX_NODES; i++) {
      if (isHubNodeOnline(i)) {
        HubNodeHistory& h = hubHistory[i];
        HistoryPoint& pt = h.points[h.head];
        pt.tsSec   = ts;
        pt.voltage = hubNodes[i].totalVoltage;
        pt.current = hubNodes[i].current;
        pt.power   = hubNodes[i].totalVoltage * hubNodes[i].current;
        pt.soc     = hubNodes[i].soc;
        h.head = (h.head + 1) % HUB_HISTORY_CAP;
        if (h.count < HUB_HISTORY_CAP) h.count++;
      }
    }
  }

  if (hubNodes != nullptr && selectedHubNode >= 1 && selectedHubNode <= MESH_MAX_NODES) {
    uint8_t idx = selectedHubNode - 1;
    HubNodeState& st = hubNodes[idx];
    st.name[sizeof(st.name) - 1] = '\0';
    st.prodDate[sizeof(st.prodDate) - 1] = '\0';
    if (bmsDataMutex != nullptr && xSemaphoreTake(bmsDataMutex, pdMS_TO_TICKS(50)) == pdTRUE) {
      bmsConnected = isHubNodeOnline(idx) && st.bmsConnected;
      BMS_NAME = String(st.name);
      bmsData.totalVoltage = st.totalVoltage;
      bmsData.current = st.current;
      bmsData.capacityRemaining = st.capacityRemaining;
      bmsData.capacityTotal = st.capacityTotal;
      bmsData.cycleCount = st.cycleCount;
      bmsData.soc = st.soc;
      bmsData.cellCount = st.cellCount;
      bmsData.fetStatus = st.fetStatus;
      bmsData.balanceStatus = st.balanceStatus;
      bmsData.balanceStatusHigh = st.balanceStatusHigh;
      bmsData.protectionStatus = st.protectionStatus;
      bmsData.softwareVersion = st.softwareVersion;
      bmsData.tempSensorCount = st.tempSensorCount;
      bmsData.productionDate = String(st.prodDate);
      bmsData.covpMv = st.covpMv;
      bmsData.cuvpMv = st.cuvpMv;
      bmsData.chemCode = st.chemCode;
      bmsData.eepromRead = (st.covpMv > 0);
      memcpy(bmsData.socCurveMv, st.socCurveMv, sizeof(bmsData.socCurveMv));
      bmsData.socCurveRead = st.socCurveRead;
      memcpy(bmsData.cellVoltages, st.cellVoltages, sizeof(bmsData.cellVoltages));
      memcpy(bmsData.temperatures, st.temperatures, sizeof(bmsData.temperatures));
      xSemaphoreGive(bmsDataMutex);
    }
  }
#endif
}
