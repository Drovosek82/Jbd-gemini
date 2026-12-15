// espnow_mesh.h — Distributed 3-Role ESP-NOW Mesh, Repeater, Hub PSRAM & ESPTunnel
#pragma once

#include "GLOBAL_STATE.h"
#include "bms.h"
#include "wifi_manager.h"

#if __has_include(<esp_idf_version.h>)
#include <esp_idf_version.h>
#endif

#if defined(USE_ESP_TUNNEL) || __has_include(<ESPTunnel.h>)
#include <ESPTunnel.h>
#define HAS_ESP_TUNNEL 1
#else
#define HAS_ESP_TUNNEL 0
#endif

// ─── ESP-NOW Message Types ────────────────────────────────
#define MSG_BASIC_INFO    0x01  // Basic telemetry (0x03)
#define MSG_CELLS_1_16    0x02  // Cell voltages 1..16 (0x04)
#define MSG_CELLS_17_24   0x03  // Cell voltages 17..24
#define MSG_CMD_MOSFET    0x10  // Hub -> Node: MOSFET control
#define MSG_CMD_EEPROM    0x11  // Hub -> Node: EEPROM read/write
#define MSG_ACK_RESP      0x20  // Node -> Hub: Command ACK / EEPROM data
#define MSG_HEARTBEAT     0xFE  // Hub -> All: Heartbeat / Channel sync

#define EEPROM_ACT_READ   0
#define EEPROM_ACT_WRITE  1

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
};

struct MeshCells1To16Payload {
  uint8_t  cellCount;
  uint16_t cells_mV[16];
};

struct MeshCells17To24Payload {
  uint8_t  cellCount;
  uint16_t cells_mV[8];
};

struct MeshHeartbeatPayload {
  uint8_t  wifiChannel;
  uint32_t hubTimestamp;
};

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
  uint8_t  status;    // 0 = OK, 1 = no BMS, 2 = factory err, 3 = write/lock err
  uint8_t  hasEeprom; // 0 or 1
  uint16_t regs[MESH_EEPROM_REGS];
  uint16_t errorCounts[MESH_ERROR_CNTS];
};
#pragma pack(pop)

// ─── Hub PSRAM Structures (POD only — safe for ps_malloc) ─
struct HubNodeState {
  uint8_t  nodeId;
  char     name[24];
  char     prodDate[16];
  bool     hasData;
  bool     bmsConnected;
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
};

#define HUB_HISTORY_CAP 720 // 6 hours @ 30s per node (~144 KB total in PSRAM)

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

// ─── Repeater 48-Entry Circular Dedup Cache ───────────────
#define REPEATER_DEDUP_SIZE 48
struct SeenPacket {
  uint8_t  nodeId;
  uint16_t packetId;
  bool     used;
};
inline SeenPacket repeaterCache[REPEATER_DEDUP_SIZE];
inline uint8_t repeaterCacheIdx = 0;

// ─── Runtime Mesh State ───────────────────────────────────
inline const uint8_t MESH_BCAST_MAC[6] = {0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF};
inline uint16_t meshSeq = 1;

// Deferred command buffer for Node (processed safely inside loop(), never inside WiFi ISR/CB)
inline volatile bool pendingNodeCmdReady = false;
inline uint8_t pendingNodeCmdBuf[250];
inline size_t pendingNodeCmdLen = 0;

// Pending ACK wait state for Hub
inline volatile bool hubAckReceived = false;
inline uint16_t hubAckWaitReqId = 0;
inline uint8_t hubAckWaitNodeId = 0;
inline MeshAckPayload hubAckData;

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

// ─── CRC16 (CCITT-FALSE / Modbus style) ───────────────────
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
  // Hub uses bit15 = 1 (0x8000..0xFFFF), Node uses bit15 = 0 (0x0001..0x7FFE)
  return (deviceRole == ROLE_WIFI_HUB) ? (0x8000 | seq) : seq;
}

inline bool sendMeshPacket(uint8_t msgType, uint8_t targetOrSrcNode, uint8_t ttl, const void* payload, size_t payloadLen, uint16_t explicitPktId = 0) {
  if (!meshInitialized) return false;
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
  return esp_now_send(MESH_BCAST_MAC, buf, totalLen) == ESP_OK;
}

// ─── Preferences Load/Save ────────────────────────────────
inline void loadMeshConfig() {
  Preferences p;
  p.begin("mesh_cfg", true);
  deviceRole = p.getUChar("role", DEFAULT_DEVICE_ROLE);
  if (deviceRole < ROLE_BMS_NODE || deviceRole > ROLE_WIFI_HUB) deviceRole = DEFAULT_DEVICE_ROLE;
#ifdef BOARD_C3
  if (deviceRole == ROLE_WIFI_HUB) deviceRole = ROLE_BMS_NODE;
#endif
  nodeId = p.getUChar("node_id", 1);
  if (nodeId < 1 || nodeId > MESH_MAX_NODES) nodeId = 1;
  nodeName = p.getString("node_name", "Battery-" + String(nodeId));
  hubChannel = p.getUChar("channel", MESH_DEFAULT_CH);
  if (hubChannel < 1 || hubChannel > 13) hubChannel = MESH_DEFAULT_CH;
  p.end();
  selectedHubNode = 1;
  Serial.printf("[Mesh] Role=%d NodeID=%d Name=%s Channel=%d\n",
                deviceRole, nodeId, safeCStr(nodeName.c_str(), "Battery"), hubChannel);
}

inline bool saveMeshConfig(uint8_t role, uint8_t id, const String& name, uint8_t channel) {
  if (role < ROLE_BMS_NODE || role > ROLE_WIFI_HUB) return false;
#ifdef BOARD_C3
  if (role == ROLE_WIFI_HUB) return false;
#endif
  if (id < 1 || id > MESH_MAX_NODES) id = 1;
  if (channel < 1 || channel > 13) channel = MESH_DEFAULT_CH;

  Preferences p;
  p.begin("mesh_cfg", false);
  p.putUChar("role", role);
  p.putUChar("node_id", id);
  p.putString("node_name", name.length() > 0 ? name : ("Battery-" + String(id)));
  p.putUChar("channel", channel);
  p.end();

  deviceRole = role;
  nodeId = id;
  nodeName = name.length() > 0 ? name : ("Battery-" + String(id));
  hubChannel = channel;
  return true;
}

inline void loadTunnelConfig() {
  Preferences p;
  p.begin("tunnel_cfg", true);
  tunnelDomain  = p.getString("domain", "");
  tunnelDevice  = p.getString("device", "jbd-hub");
  tunnelSecret  = p.getString("secret", "");
  tunnelEnabled = p.getBool("enabled", false);
  p.end();
}

inline bool saveTunnelConfig(const String& domain, const String& device, const String& secret, bool enabled) {
  Preferences p;
  p.begin("tunnel_cfg", false);
  p.putString("domain", domain);
  p.putString("device", device);
  p.putString("secret", secret);
  p.putBool("enabled", enabled);
  p.end();

  tunnelDomain = domain;
  tunnelDevice = device;
  tunnelSecret = secret;
  tunnelEnabled = enabled;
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
  Serial.println("[Power] Local WebServer & SoftAP STOPPED (ESP-NOW + BLE only)");
}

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
  if (!hubNodes[idx0to9].hasData) return false;
  return (millis() - hubNodes[idx0to9].lastSeenMs) <= NODE_HUB_LOST_MS;
}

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

// ─── ESP-NOW Receive Callback ─────────────────────────────
#if defined(ESP_IDF_VERSION_MAJOR) && ESP_IDF_VERSION_MAJOR >= 5
inline void _onEspNowRecv(const esp_now_recv_info_t* info, const uint8_t* data, int len) {
#else
inline void _onEspNowRecv(const uint8_t* mac, const uint8_t* data, int len) {
#endif
  if (len < (int)sizeof(MeshHeader) || len > 250) return;
  if (!verifyMeshPacket(data, (size_t)len)) return;

  MeshHeader hdr;
  memcpy(&hdr, data, sizeof(MeshHeader));
  const uint8_t* payload = data + sizeof(MeshHeader);
  size_t payloadLen = (size_t)len - sizeof(MeshHeader);

  // ── ROLE_REPEATER: Dedup & queue relay ──────────────────
  if (deviceRole == ROLE_REPEATER) {
    if (isPacketSeenAndRecord(hdr.nodeId, hdr.packetId)) {
      repeaterDedupCount++;
      return;
    }
    if (hdr.ttl > 0) {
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
  }

  // ── ROLE_BMS_NODE: Heartbeat & Remote Commands ──────────
  if (deviceRole == ROLE_BMS_NODE) {
    if (hdr.msgType == MSG_HEARTBEAT && payloadLen >= sizeof(MeshHeartbeatPayload)) {
      MeshHeartbeatPayload hb;
      memcpy(&hb, payload, sizeof(hb));
      lastHubHeartbeat = millis();
      if (!wifiConnected && hb.wifiChannel >= 1 && hb.wifiChannel <= 13 && hb.wifiChannel != hubChannel) {
        hubChannel = hb.wifiChannel;
      }
      return;
    }
    if ((hdr.msgType == MSG_CMD_MOSFET || hdr.msgType == MSG_CMD_EEPROM) && hdr.nodeId == nodeId) {
      lastHubHeartbeat = millis();
      if (!pendingNodeCmdReady) {
        memcpy(pendingNodeCmdBuf, data, (size_t)len);
        pendingNodeCmdLen = (size_t)len;
        pendingNodeCmdReady = true;
      }
    }
    return;
  }

  // ── ROLE_WIFI_HUB: Collect Telemetry & ACKs ─────────────
  if (deviceRole == ROLE_WIFI_HUB) {
    if (hdr.nodeId < 1 || hdr.nodeId > MESH_MAX_NODES) return;
    uint8_t idx = hdr.nodeId - 1;

    if (hdr.msgType == MSG_BASIC_INFO && payloadLen >= sizeof(MeshBasicInfoPayload) && hubNodes) {
      MeshBasicInfoPayload p;
      memcpy(&p, payload, sizeof(p));
      HubNodeState& st = hubNodes[idx];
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
      return;
    }

    if (hdr.msgType == MSG_CELLS_1_16 && payloadLen >= sizeof(MeshCells1To16Payload) && hubNodes) {
      MeshCells1To16Payload p;
      memcpy(&p, payload, sizeof(p));
      HubNodeState& st = hubNodes[idx];
      st.lastSeenMs = millis();
      st.cellCount = p.cellCount;
      for (int i = 0; i < 16 && i < p.cellCount; i++) {
        st.cellVoltages[i] = p.cells_mV[i] / 1000.0f;
      }
      return;
    }

    if (hdr.msgType == MSG_CELLS_17_24 && payloadLen >= sizeof(MeshCells17To24Payload) && hubNodes) {
      MeshCells17To24Payload p;
      memcpy(&p, payload, sizeof(p));
      HubNodeState& st = hubNodes[idx];
      st.lastSeenMs = millis();
      for (int i = 0; i < 8 && (16 + i) < p.cellCount; i++) {
        st.cellVoltages[16 + i] = p.cells_mV[i] / 1000.0f;
      }
      return;
    }

    if (hdr.msgType == MSG_ACK_RESP && payloadLen >= 5) {
      MeshAckPayload ack;
      memset(&ack, 0, sizeof(ack));
      size_t copyLen = min(payloadLen, sizeof(MeshAckPayload));
      memcpy(&ack, payload, copyLen);
      if (ack.reqId == hubAckWaitReqId && hdr.nodeId == hubAckWaitNodeId) {
        memcpy(&hubAckData, &ack, sizeof(MeshAckPayload));
        hubAckReceived = true;
      }
    }
  }
}

// ─── ESP-NOW Initialization ───────────────────────────────
inline void initMesh() {
  if (deviceRole == ROLE_WIFI_HUB) {
    initHubPSRAM();
  }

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

  esp_now_register_recv_cb(_onEspNowRecv);

  esp_now_peer_info_t peerInfo;
  memset(&peerInfo, 0, sizeof(peerInfo));
  memcpy(peerInfo.peer_addr, MESH_BCAST_MAC, 6);
  peerInfo.channel = 0; // Follow active radio channel
  peerInfo.encrypt = false;
  if (!esp_now_is_peer_exist(MESH_BCAST_MAC)) {
    esp_now_add_peer(&peerInfo);
  }

  meshInitialized = true;
  repeaterWakeTime = millis();
  lastWebActivity = millis();
  Serial.printf("[Mesh] ESP-NOW initialized (Role=%d, Channel=%d)\n", deviceRole, hubChannel);
}

// ─── Node Telemetry Broadcast ─────────────────────────────
inline void meshBroadcastTelemetry() {
  if (!meshInitialized || deviceRole != ROLE_BMS_NODE) return;

  MeshBasicInfoPayload info;
  memset(&info, 0, sizeof(info));

  uint8_t cellCnt = 0;
  float cellsSnapshot[24];
  memset(cellsSnapshot, 0, sizeof(cellsSnapshot));

  if (bmsDataMutex != nullptr && xSemaphoreTake(bmsDataMutex, pdMS_TO_TICKS(100)) == pdTRUE) {
    info.voltage_cV = (uint16_t)round(bmsData.totalVoltage * 100.0f);
    info.current_cA = (int16_t)round(bmsData.current * 100.0f);
    info.capRem_cAh = (uint16_t)round(bmsData.capacityRemaining * 100.0f);
    info.capTot_cAh = (uint16_t)round(bmsData.capacityTotal * 100.0f);
    info.cycleCount = bmsData.cycleCount;
    info.balanceStatus = bmsData.balanceStatus;
    info.balanceStatusHigh = bmsData.balanceStatusHigh;
    info.protectionStatus = bmsData.protectionStatus;
    info.soc = bmsData.soc;
    info.fetStatus = bmsData.fetStatus;
    info.cellCount = bmsData.cellCount;
    info.tempSensorCount = bmsData.tempSensorCount;
    info.softwareVersion = bmsData.softwareVersion;
    info.bmsConnected = bmsConnected ? 1 : 0;
    for (int i = 0; i < 6; i++) {
      info.temperatures_dC[i] = (int16_t)round(bmsData.temperatures[i] * 10.0f);
    }
    String effectiveName = nodeName.length() > 0 ? nodeName : (BMS_NAME.length() > 0 ? BMS_NAME : ("Node-" + String(nodeId)));
    strncpy(info.nodeName, safeCStr(effectiveName.c_str(), "Node"), sizeof(info.nodeName) - 1);
    info.nodeName[sizeof(info.nodeName) - 1] = '\0';
    strncpy(info.prodDate, safeCStr(bmsData.productionDate.c_str(), ""), sizeof(info.prodDate) - 1);
    info.prodDate[sizeof(info.prodDate) - 1] = '\0';

    cellCnt = bmsData.cellCount;
    for (int i = 0; i < cellCnt && i < 24; i++) {
      cellsSnapshot[i] = bmsData.cellVoltages[i];
    }
    xSemaphoreGive(bmsDataMutex);
  }

  sendMeshPacket(MSG_BASIC_INFO, nodeId, MESH_MAX_TTL, &info, sizeof(info));

  if (bmsConnected && cellCnt > 0) {
    delay(8);
    MeshCells1To16Payload c1;
    memset(&c1, 0, sizeof(c1));
    c1.cellCount = cellCnt;
    for (int i = 0; i < 16 && i < cellCnt; i++) {
      c1.cells_mV[i] = (uint16_t)round(cellsSnapshot[i] * 1000.0f);
    }
    sendMeshPacket(MSG_CELLS_1_16, nodeId, MESH_MAX_TTL, &c1, sizeof(c1));

    if (cellCnt > 16) {
      delay(8);
      MeshCells17To24Payload c2;
      memset(&c2, 0, sizeof(c2));
      c2.cellCount = cellCnt;
      for (int i = 16; i < 24 && i < cellCnt; i++) {
        c2.cells_mV[i - 16] = (uint16_t)round(cellsSnapshot[i] * 1000.0f);
      }
      sendMeshPacket(MSG_CELLS_17_24, nodeId, MESH_MAX_TTL, &c2, sizeof(c2));
    }
  }
}

// ─── Node: Process Remote MOSFET & EEPROM Commands ────────
inline void processPendingNodeCommand() {
  if (!pendingNodeCmdReady) return;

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

  if (hdr.msgType == MSG_CMD_MOSFET && len >= sizeof(MeshHeader) + sizeof(MeshCmdMosfetPayload)) {
    MeshCmdMosfetPayload cmd;
    memcpy(&cmd, payload, sizeof(cmd));

    MeshAckPayload ack;
    memset(&ack, 0, sizeof(ack));
    ack.reqId = cmd.reqId;
    ack.ackForMsgType = MSG_CMD_MOSFET;
    ack.hasEeprom = 0;

    if (!bmsConnected) {
      ack.status = 1;
    } else {
      isEEPROMBusy = true;
      if (bmsDataMutex != nullptr) xSemaphoreTake(bmsDataMutex, pdMS_TO_TICKS(500));
      controlMOSFET(cmd.mask);
      if (bmsDataMutex != nullptr) xSemaphoreGive(bmsDataMutex);
      isEEPROMBusy = false;
      ack.status = 0;
    }
    sendMeshPacket(MSG_ACK_RESP, nodeId, MESH_MAX_TTL, &ack, 5);
    return;
  }

  if (hdr.msgType == MSG_CMD_EEPROM && len >= sizeof(MeshHeader) + sizeof(MeshCmdEepromPayload)) {
    MeshCmdEepromPayload cmd;
    memcpy(&cmd, payload, sizeof(cmd));

    MeshAckPayload ack;
    memset(&ack, 0, sizeof(ack));
    ack.reqId = cmd.reqId;
    ack.ackForMsgType = MSG_CMD_EEPROM;

    if (!bmsConnected) {
      ack.status = 1;
      ack.hasEeprom = 0;
      sendMeshPacket(MSG_ACK_RESP, nodeId, MESH_MAX_TTL, &ack, 5);
      return;
    }

    isEEPROMBusy = true;
    if (bmsDataMutex != nullptr) xSemaphoreTake(bmsDataMutex, pdMS_TO_TICKS(500));

    if (!enterFactoryMode()) {
      if (bmsDataMutex != nullptr) xSemaphoreGive(bmsDataMutex);
      isEEPROMBusy = false;
      ack.status = 2;
      ack.hasEeprom = 0;
      sendMeshPacket(MSG_ACK_RESP, nodeId, MESH_MAX_TTL, &ack, 5);
      return;
    }

    if (cmd.action == EEPROM_ACT_READ) {
      uint16_t val = 0;
      for (int i = 0; i < MESH_EEPROM_REGS; i++) {
        delay(35);
        ack.regs[i] = readEEPROMReg(MESH_REG_ADDRS[i], val) ? val : 0;
      }

      // Read 11 error counters from 0xAA
      uint8_t errCmd[7] = {0xDD, 0xA5, REG_ERROR_CNTS, 0x00, 0x00, 0x00, 0x77};
      uint16_t cs = jbdChecksum(&errCmd[2], 2);
      errCmd[4] = (cs >> 8) & 0xFF;
      errCmd[5] = cs & 0xFF;
      delay(40);
      if (sendBMSCommand(errCmd, sizeof(errCmd), 550) && bmsResponseLength >= 27 && bmsResponse[2] == 0x00) {
        for (int i = 0; i < MESH_ERROR_CNTS; i++) {
          ack.errorCounts[i] = (bmsResponse[4 + i * 2] << 8) | bmsResponse[4 + i * 2 + 1];
        }
      }

      exitFactoryModeWithoutSave();
      ack.status = 0;
      ack.hasEeprom = 1;
      if (bmsDataMutex != nullptr) xSemaphoreGive(bmsDataMutex);
      isEEPROMBusy = false;
      sendMeshPacket(MSG_ACK_RESP, nodeId, MESH_MAX_TTL, &ack, sizeof(MeshAckPayload));
    } else {
      bool ok = true;
      for (int i = 0; i < MESH_EEPROM_REGS; i++) {
        if ((cmd.writeMask >> i) & 1ULL) {
          // Skip read-only factory registers 0x15 (idx 5) & 0x16 (idx 6)
          if (MESH_REG_ADDRS[i] == REG_MFG_DATE || MESH_REG_ADDRS[i] == REG_SERIAL_NUM) continue;
          delay(40);
          if (!writeEEPROMReg(MESH_REG_ADDRS[i], cmd.regs[i])) {
            ok = false;
          }
        }
      }
      delay(50);
      if (ok) {
        exitFactoryModeSave();
        ack.status = 0;
      } else {
        exitFactoryModeWithoutSave();
        ack.status = 3;
      }
      ack.hasEeprom = 0;
      if (bmsDataMutex != nullptr) xSemaphoreGive(bmsDataMutex);
      isEEPROMBusy = false;
      sendMeshPacket(MSG_ACK_RESP, nodeId, MESH_MAX_TTL, &ack, 5);
    }
  }
}

// ─── Hub Synchronous Remote Command Helpers (3 Retries) ───
inline bool sendMeshMosfetAndWait(uint8_t targetNode, uint8_t mask, uint8_t& outStatus) {
  if (!meshInitialized || deviceRole != ROLE_WIFI_HUB) return false;
  if (targetNode < 1 || targetNode > MESH_MAX_NODES) return false;

  for (int attempt = 0; attempt < 3; attempt++) {
    uint16_t reqId = nextPacketId();
    MeshCmdMosfetPayload cmd = { reqId, mask };

    hubAckReceived = false;
    hubAckWaitReqId = reqId;
    hubAckWaitNodeId = targetNode;

    sendMeshPacket(MSG_CMD_MOSFET, targetNode, MESH_MAX_TTL, &cmd, sizeof(cmd), reqId);

    unsigned long start = millis();
    while (!hubAckReceived && (millis() - start) < 1800) {
      delay(10);
      yield();
    }

    if (hubAckReceived && hubAckData.ackForMsgType == MSG_CMD_MOSFET) {
      outStatus = hubAckData.status;
      return (outStatus == 0);
    }
  }
  outStatus = 255; // timeout
  return false;
}

inline bool sendMeshEepromReadAndWait(uint8_t targetNode, uint16_t outRegs[MESH_EEPROM_REGS], uint16_t outErrors[MESH_ERROR_CNTS], uint8_t& outStatus) {
  if (!meshInitialized || deviceRole != ROLE_WIFI_HUB) return false;
  if (targetNode < 1 || targetNode > MESH_MAX_NODES) return false;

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

    // EEPROM reading 54 regs over BLE takes ~2.5-4.5 seconds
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
        return true;
      }
      return false;
    }
  }
  outStatus = 255;
  return false;
}

inline bool sendMeshEepromWriteAndWait(uint8_t targetNode, const uint16_t inRegs[MESH_EEPROM_REGS], uint64_t writeMask, uint8_t& outStatus) {
  if (!meshInitialized || deviceRole != ROLE_WIFI_HUB) return false;
  if (targetNode < 1 || targetNode > MESH_MAX_NODES) return false;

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
      return (outStatus == 0);
    }
  }
  outStatus = 255;
  return false;
}

// ─── ESPTunnel Integration (ROLE_WIFI_HUB) ───────────────
inline void startTunnelIfConfigured() {
  if (deviceRole != ROLE_WIFI_HUB) return;
  if (tunnelStarted || !tunnelEnabled || !wifiConnected) return;
  if (tunnelDomain.length() == 0 || tunnelDevice.length() == 0 || tunnelSecret.length() == 0) return;

#if HAS_ESP_TUNNEL
  Serial.printf("[Tunnel] Starting ESPTunnel: domain=%s device=%s\n",
                safeCStr(tunnelDomain.c_str(), ""), safeCStr(tunnelDevice.c_str(), ""));
  startPrivateTunnel(safeCStr(tunnelDomain.c_str(), ""), safeCStr(tunnelDevice.c_str(), ""), safeCStr(tunnelSecret.c_str(), ""));
  tunnelStarted = true;
#else
  Serial.println("[Tunnel] ESPTunnel.h not installed (add https://github.com/bahr1k/esp-arduino-tunnel)");
#endif
}

// ─── BOOT Button & Auto-Sleep Controller ──────────────────
inline void handleBootButtonAndPower() {
  static unsigned long bootPressStart = 0;
  static bool bootWasPressed = false;
  static bool bootTriggered = false;

  bool pressed = (digitalRead(BOOT_BUTTON_PIN) == LOW);
  unsigned long now = millis();

  if (pressed) {
    if (!bootWasPressed) {
      bootWasPressed = true;
      bootPressStart = now;
      bootTriggered = false;
      // Immediate wake if sleeping on Node or Repeater
      if ((deviceRole == ROLE_BMS_NODE || deviceRole == ROLE_REPEATER) && !webServerActive) {
        startLocalWebAndAP();
        bootTriggered = true;
      }
    } else if (!bootTriggered && (now - bootPressStart >= 2500)) {
      bootTriggered = true;
      if (deviceRole == ROLE_BMS_NODE || deviceRole == ROLE_REPEATER) {
        startLocalWebAndAP();
      }
    }
  } else {
    bootWasPressed = false;
    bootTriggered = false;
  }

  if (deviceRole == ROLE_BMS_NODE) {
    bool hubOnline = (lastHubHeartbeat > 0) && ((now - lastHubHeartbeat) <= NODE_HUB_LOST_MS);

    if (hubOnline) {
      // Hub link active -> sleep local AP + WebServer after 3 minutes of HTTP inactivity
      if (webServerActive && (now - lastWebActivity > NODE_WEB_IDLE_SLEEP_MS)) {
        stopLocalWebAndAP();
      }
    } else {
      // Hub lost > 45s (or never seen yet) -> ensure emergency local AP + WebServer is UP
      if (!webServerActive) {
        startLocalWebAndAP();
      }
    }
  } else if (deviceRole == ROLE_REPEATER) {
    // Repeater service web stays active for 5 minutes after boot or BOOT button press
    if (webServerActive && (now - repeaterWakeTime > REPEATER_WEB_IDLE_MS) && (now - lastWebActivity > REPEATER_WEB_IDLE_MS)) {
      stopLocalWebAndAP();
    }
  }
}

// ─── Periodic Mesh Loop (Hub Heartbeat/History + Repeater Relay + Node Cmds) ─
inline void handleMesh() {
  unsigned long now = millis();

  if (deviceRole == ROLE_REPEATER) {
    while (relayReadIdx != relayWriteIdx) {
      RelaySlot& slot = relayQueue[relayReadIdx];
      if (slot.ready) {
        esp_now_send(MESH_BCAST_MAC, slot.buf, slot.len);
        slot.ready = false;
        repeaterRelayedCount++;
      }
      relayReadIdx = (relayReadIdx + 1) % RELAY_QUEUE_SIZE;
    }
    return;
  }

  if (deviceRole == ROLE_BMS_NODE) {
    processPendingNodeCommand();
    return;
  }

  if (deviceRole == ROLE_WIFI_HUB) {
    // Sync channel with STA router if connected
    if (wifiConnected) {
      uint8_t staCh = WiFi.channel();
      if (staCh >= 1 && staCh <= 13 && staCh != hubChannel) {
        hubChannel = staCh;
        Serial.printf("[Hub] Channel synced to router AP: ch=%d\n", hubChannel);
      }
      startTunnelIfConfigured();
    }

    // Broadcast Heartbeat every 5s
    static unsigned long lastHb = 0;
    if (now - lastHb >= HUB_HEARTBEAT_INTERVAL) {
      lastHb = now;
      MeshHeartbeatPayload hb;
      hb.wifiChannel = hubChannel;
      hb.hubTimestamp = (uint32_t)(now / 1000UL);
      sendMeshPacket(MSG_HEARTBEAT, 0, MESH_MAX_TTL, &hb, sizeof(hb));
    }

    // Record 30s history points in PSRAM for every online battery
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

    // Mirror currently selected node into global bmsData for Hub TFT display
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
        memcpy(bmsData.cellVoltages, st.cellVoltages, sizeof(bmsData.cellVoltages));
        memcpy(bmsData.temperatures, st.temperatures, sizeof(bmsData.temperatures));
        xSemaphoreGive(bmsDataMutex);
      }
    }
  }
}
