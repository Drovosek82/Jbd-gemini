// bms.h - Multi-slot BMS BLE Communication Module (NimBLE-Arduino 1.4.x, Header-only)
#pragma once

#include "GLOBAL_STATE.h"
#pragma push_macro("Serial")
#undef Serial
#include <Preferences.h>
#pragma pop_macro("Serial")

#if !defined(FW_ROLE_REPEATER)
inline bool diagBleEverConnected[MAX_LOCAL_BMS] = {false};

// Full 52-Register EEPROM Map & 11 Error Counters (JBD BMS / Overkill Solar Specification)
#define REG_DESIGN_CAP      0x10
#define REG_CYCLE_CAP       0x11
#define REG_FULL_VOLTAGE    0x12
#define REG_END_OF_VOLTAGE  0x13
#define REG_DSG_RATE        0x14
#define REG_MFG_DATE        0x15
#define REG_SERIAL_NUM      0x16
#define REG_CYCLE_CNT       0x17
#define REG_CHGOT           0x18
#define REG_CHGOT_REL       0x19
#define REG_CHGUT           0x1A
#define REG_CHGUT_REL       0x1B
#define REG_DSGOT           0x1C
#define REG_DSGOT_REL       0x1D
#define REG_DSGUT           0x1E
#define REG_DSGUT_REL       0x1F
#define REG_POVP            0x20
#define REG_POVP_REL        0x21
#define REG_PUVP            0x22
#define REG_PUVP_REL        0x23
#define REG_COVP            0x24
#define REG_COVP_REL        0x25
#define REG_CUVP            0x26
#define REG_CUVP_REL        0x27
#define REG_CHGOC           0x28
#define REG_DSGOC           0x29
#define REG_BAL_START       0x2A
#define REG_BAL_WINDOW      0x2B
#define REG_SHUNT_RES       0x2C
#define REG_FUNC_CONFIG     0x2D
#define REG_NTC_CONFIG      0x2E
#define REG_CELL_CNT        0x2F
#define REG_FET_CTRL        0x30
#define REG_LED_TIMER       0x31
#define REG_CAP_80          0x32
#define REG_CAP_60          0x33
#define REG_CAP_40          0x34
#define REG_CAP_20          0x35
#define REG_COVP_HIGH       0x36
#define REG_CUVP_HIGH       0x37
#define REG_SC_DSGOC2       0x38
#define REG_CXVP_HIGH_DELAY_SC_REL 0x39
#define REG_CHG_T_DELAYS    0x3A
#define REG_DSG_T_DELAYS    0x3B
#define REG_PACK_V_DELAYS   0x3C
#define REG_CELL_V_DELAYS   0x3D
#define REG_CHGOC_DELAYS    0x3E
#define REG_DSGOC_DELAYS    0x3F
#define REG_CAP_90          0x42
#define REG_CAP_70          0x43
#define REG_CAP_50          0x44
#define REG_CAP_30          0x45
#define REG_CAP_10          0x46
#define REG_CAP_100         0x47
#define REG_MANUFACTURER    0xA0
#define REG_DEVICE_NAME     0xA1
#define REG_BARCODE         0xA2
#define REG_DEV_NAME        0xA0
#define REG_ERROR_CNTS      0xAA

// NTC diagnostics thresholds (in 0.1 K)
#define NTC_OPEN_RAW        2431  // -30.0 C
#define NTC_SHORTED_RAW     4231  // +150.0 C

// ─── Slot Lookup & Virtual Node ID Validation ──────────────
inline int findSlotByTxChar(const NimBLERemoteCharacteristic* pChar) {
  if (pChar == nullptr) return -1;
  for (int i = 0; i < MAX_LOCAL_BMS; i++) {
    if (bmsSlots[i].pTxCharacteristic == pChar || bmsSlots[i].lastNotifiedTxChar == pChar) {
      return i;
    }
  }
  return -1;
}

inline int findSlotByClient(const NimBLEClient* pClient) {
  if (pClient == nullptr) return -1;
  for (int i = 0; i < MAX_LOCAL_BMS; i++) {
    if (bmsSlots[i].pClient == pClient) {
      return i;
    }
  }
  return -1;
}

inline bool isDuplicateVirtualNodeId(int slotIdx, uint8_t nid) {
  if (nid == 0) return false;
  for (int i = 0; i < MAX_LOCAL_BMS; i++) {
    if (i != slotIdx && bmsSlots[i].virtualNodeId == nid) {
      return true;
    }
  }
  return false;
}

inline bool isVirtualNodeIdValid(int slotIdx, uint8_t nid, String& outError) {
#if defined(FW_ROLE_HUB)
  (void)slotIdx;
  if (nid != 1) {
    outError = STR_ERR_NODE_ID_RESERVED;
    return false;
  }
  return true;
#else
  if (nid == 0) return true; // 0 = unassigned / ESP-NOW disabled for this slot
  if (nid < 1 || nid > MESH_MAX_NODES) {
    outError = STR_ERR_BAD_VIRTUAL_ID;
    return false;
  }
  if (nid == 1 && hubReservedMaskValid && lastHubReservedMaskMs > 0 &&
      (millis() - lastHubReservedMaskMs) <= 60000UL &&
      (hubReservedSlotsMask & 0x0001u) != 0) {
    outError = STR_ERR_NODE_ID_RESERVED;
    return false;
  }
  if (isDuplicateVirtualNodeId(slotIdx, nid)) {
    outError = STR_ERR_DUP_VIRTUAL_ID;
    return false;
  }
  return true;
#endif
}

inline int findSlotByVirtualNodeId(uint8_t vNodeId) {
#if defined(FW_ROLE_HUB)
  return (vNodeId == 1) ? 0 : -1;
#else
  if (vNodeId < 2 || vNodeId > MESH_MAX_NODES) return -1;
  int found = -1;
  for (int i = 0; i < MAX_LOCAL_BMS; i++) {
    if (bmsSlots[i].virtualNodeId == vNodeId) {
      if (found >= 0) return -1; // duplicate safety guard
      found = i;
    }
  }
  return found;
#endif
}

inline bool isAnyLocalSlotBusy() {
  if (isEEPROMBusy) return true;
  for (int i = 0; i < MAX_LOCAL_BMS; i++) {
    if (bmsSlots[i].isBusy) return true;
  }
  return false;
}

inline int8_t findScannedAddrType(const String& mac) {
  for (int i = 0; i < bmsCount; i++) {
    int pipe = availableBMS[i].indexOf('|');
    if (pipe > 0) {
      String dMac = availableBMS[i].substring(0, pipe);
      if (dMac.equalsIgnoreCase(mac)) {
        return (int8_t)availableBMSAddrType[i];
      }
    }
  }
  return -1;
}

inline String findScannedName(const String& mac) {
  for (int i = 0; i < bmsCount; i++) {
    int p1 = availableBMS[i].indexOf('|');
    if (p1 > 0) {
      String dMac = availableBMS[i].substring(0, p1);
      if (dMac.equalsIgnoreCase(mac)) {
        int p2 = availableBMS[i].indexOf('|', p1 + 1);
        String dName = (p2 > p1) ? availableBMS[i].substring(p1 + 1, p2) : availableBMS[i].substring(p1 + 1);
        if (dName.startsWith("Unknown_")) return "";
        return sanitizeBmsName(dName);
      }
    }
  }
  return "";
}

// ─── NimBLE Callbacks ──────────────────────────────────────
class MyAdvertisedDeviceCallbacks : public NimBLEAdvertisedDeviceCallbacks {
  void onResult(NimBLEAdvertisedDevice* advertisedDevice) override {
    if (!advertisedDevice) return;
    String deviceName = advertisedDevice->getName().c_str();
    String deviceAddress = advertisedDevice->getAddress().toString().c_str();
    uint8_t addrType = advertisedDevice->getAddressType();
    int rssi = advertisedDevice->getRSSI();

    for (int i = 0; i < bmsCount; i++) {
      if (availableBMS[i].startsWith(deviceAddress + "|")) return;
    }

    String displayName = deviceName.length() > 0
      ? deviceName
      : "Unknown_" + (deviceAddress.length() >= 12 ? deviceAddress.substring(12) : deviceAddress);

    Serial.printf("[BLE] Found device: %s (type=%u) - %s (%d dBm)\n",
                  deviceAddress.c_str(), (unsigned)addrType, displayName.c_str(), rssi);

    if (bmsCount < 20) {
      availableBMS[bmsCount] = deviceAddress + "|" + displayName + "|" + String(rssi);
      availableBMSAddrType[bmsCount] = addrType;
      bmsCount++;
    }
  }
};

class MyClientCallback : public NimBLEClientCallbacks {
  void onConnect(NimBLEClient* pclient) override {
    int slotIdx = findSlotByClient(pclient);
    Serial.printf("[BLE] Connected to GATT server (slot %d)\n", slotIdx);
    if (slotIdx >= 0 && slotIdx < MAX_LOCAL_BMS) {
      bmsSlots[slotIdx].connectedSinceMs = millis();
      if (pclient && pclient->isConnected()) {
        bmsSlots[slotIdx].lastRssi = pclient->getRssi();
      }
    }
  }

  void onDisconnect(NimBLEClient* pclient) override {
    int slotIdx = findSlotByClient(pclient);
    int lastErr = pclient ? pclient->getLastError() : 0;
    Serial.printf("[BLE] Disconnected from GATT server (slot %d, err=%d)\n", slotIdx, lastErr);
    if (slotIdx >= 0 && slotIdx < MAX_LOCAL_BMS) {
      BmsSlot& sl = bmsSlots[slotIdx];
      sl.connected = false;
      sl.connectedSinceMs = 0;
      sl.lastDisconnectMs = millis();
      sl.lastDisconnectCode = lastErr;
      if (sl.lastDisconnectReason[0] == '\0') {
        snprintf(sl.lastDisconnectReason, sizeof(sl.lastDisconnectReason), "link_lost");
      }
      diagLogEventf(DIAG_EVT_BLE, DIAG_LVL_WARN, "BLE S%d disc:%s (%d)",
                    slotIdx, sl.lastDisconnectReason, lastErr);
      sl.bleRxLen = 0;
      sl.newDataReceived = false;
      sl.pTxCharacteristic = nullptr;
      sl.pRxCharacteristic = nullptr;
      sl.lastNotifiedTxChar = nullptr;
      sl.lastBleChunkLen = 0;
      sl.lastBleChunkMs = 0;
    }
  }
};

inline MyAdvertisedDeviceCallbacks _bmsScanCallbacks;
inline MyClientCallback _bmsClientCallbacks;

// BLE Notification Callback with per-slot packet reassembly
inline void notifyCallback(NimBLERemoteCharacteristic* pChar,
                           uint8_t* pData, size_t length, bool isNotify) {
  (void)isNotify;
  if (pData == nullptr || length == 0) return;

  int slotIdx = findSlotByTxChar(pChar);
  if (slotIdx < 0 || slotIdx >= MAX_LOCAL_BMS) return;
  BmsSlot& sl = bmsSlots[slotIdx];

  // Ignore exact duplicate BLE notify frames arriving back-to-back (within 40 ms)
  unsigned long nowMs = millis();
  if (length <= sizeof(sl.lastBleChunk) && length == sl.lastBleChunkLen &&
      (nowMs - sl.lastBleChunkMs) < 40 && memcmp(pData, sl.lastBleChunk, length) == 0) {
    return;
  }
  if (length <= sizeof(sl.lastBleChunk)) {
    memcpy(sl.lastBleChunk, pData, length);
    sl.lastBleChunkLen = length;
    sl.lastBleChunkMs = nowMs;
  } else {
    sl.lastBleChunkLen = 0;
  }

  // Force-reset buffer on a new JBD response start header (0xDD 0x03 / 0xDD 0x04)
  if (length >= 2 && pData[0] == 0xDD && (pData[1] == 0x03 || pData[1] == 0x04)) {
    sl.bleRxLen = 0;
    memset(sl.bleRxBuffer, 0, sizeof(sl.bleRxBuffer));
  }

  if (sl.bleRxLen == 0 && pData[0] != 0xDD) {
    return;
  }

  if (sl.bleRxLen + length > sizeof(sl.bleRxBuffer)) {
    Serial.printf("[BLE][S%d] Buffer overflow - reset\n", slotIdx);
    sl.parseErrorCount++;
    sl.bleRxLen = 0;
    memset(sl.bleRxBuffer, 0, sizeof(sl.bleRxBuffer));
    return;
  }

  memcpy(&sl.bleRxBuffer[sl.bleRxLen], pData, length);
  sl.bleRxLen += (uint8_t)length;

  if (sl.bleRxLen >= 4) {
    uint8_t payloadLen = sl.bleRxBuffer[3];
    uint16_t expectedLen = (uint16_t)payloadLen + 7;
    if (expectedLen > sizeof(sl.bleRxBuffer)) {
      Serial.printf("[BLE][S%d] Invalid expected length %u - reset\n", slotIdx, (unsigned)expectedLen);
      sl.parseErrorCount++;
      sl.bleRxLen = 0;
      memset(sl.bleRxBuffer, 0, sizeof(sl.bleRxBuffer));
      return;
    }

    if (sl.bleRxLen >= expectedLen) {
      bool headerOk = (sl.bleRxBuffer[0] == 0xDD);
      bool stopOk = (sl.bleRxBuffer[expectedLen - 1] == 0x77);
      uint16_t calcSum = 0;
      for (uint16_t i = 2; i < (uint16_t)(4 + payloadLen); i++) {
        calcSum += sl.bleRxBuffer[i];
      }
      uint16_t expectedSum = ((~calcSum) + 1) & 0xFFFF;
      uint16_t packetSum = ((uint16_t)sl.bleRxBuffer[expectedLen - 3] << 8) | sl.bleRxBuffer[expectedLen - 2];
      bool crcOk = (expectedSum == packetSum);

      if (headerOk && stopOk && crcOk) {
        memcpy(sl.bmsResponse, sl.bleRxBuffer, expectedLen);
        sl.bmsResponseLength = expectedLen;
        sl.newDataReceived = true;
      } else {
        sl.parseErrorCount++;
        Serial.printf("[BLE][S%d] Packet error (hdr=%d stop=%d crc=%d exp=0x%04X got=0x%04X)\n",
                      slotIdx, headerOk ? 1 : 0, stopOk ? 1 : 0, crcOk ? 1 : 0, expectedSum, packetSum);
      }

      sl.bleRxLen = 0;
      memset(sl.bleRxBuffer, 0, sizeof(sl.bleRxBuffer));
    }
  }
}

// JBD Checksum calculation
inline uint16_t jbdChecksum(const uint8_t* data, size_t len) {
  uint16_t sum = 0;
  for (size_t i = 0; i < len; i++) {
    sum += data[i];
  }
  return ((~sum) + 1) & 0xFFFF;
}

// Decode protection state
inline String decodeProtectionState(uint16_t protectionStatus) {
  String result = "";

  if (protectionStatus & 0x0001) result += "Cell OVP, ";
  if (protectionStatus & 0x0002) result += "Cell UVP, ";
  if (protectionStatus & 0x0004) result += "Pack OVP, ";
  if (protectionStatus & 0x0008) result += "Pack UVP, ";
  if (protectionStatus & 0x0010) result += "Over-temp Charge, ";
  if (protectionStatus & 0x0020) result += "Under-temp Charge, ";
  if (protectionStatus & 0x0040) result += "Over-temp Discharge, ";
  if (protectionStatus & 0x0080) result += "Under-temp Discharge, ";
  if (protectionStatus & 0x0100) result += "Over-current Charge, ";
  if (protectionStatus & 0x0200) result += "Over-current Discharge, ";
  if (protectionStatus & 0x0400) result += "Short Circuit, ";
  if (protectionStatus & 0x0800) result += "Front-end IC Error, ";
  if (protectionStatus & 0x1000) result += "MOS Software Lock, ";

  if (result.length() > 2) {
    result = result.substring(0, result.length() - 2);
  }

  return result;
}

// Verify checksum
inline bool verifyChecksum(const uint8_t* data, size_t length) {
  if (length < 6) {
    Serial.println("[BMS] Response too short for checksum");
    return false;
  }

  if (data[length - 1] != 0x77) {
    Serial.println("[BMS] Missing 0x77 stop byte");
    return false;
  }

  uint16_t receivedChecksum = (data[length - 3] << 8) | data[length - 2];
  uint16_t calculatedChecksum = jbdChecksum(data + 2, length - 5);

  bool result = (calculatedChecksum == receivedChecksum);
  if (!result) {
    Serial.println("[BMS] Checksum mismatch - packet rejected");
    return false;
  }
  return true;
}

// Send BMS command to a specific slot with retry mechanism
inline bool sendBMSCommand(const uint8_t* cmd, size_t cmdLen, uint32_t timeout, int slotIdx) {
  if (slotIdx < 0 || slotIdx >= MAX_LOCAL_BMS) return false;
  BmsSlot& sl = bmsSlots[slotIdx];
  if (!sl.pClient || !sl.pClient->isConnected() || !sl.pRxCharacteristic) {
    Serial.printf("[BMS][S%d] BLE not connected\n", slotIdx);
    return false;
  }

  const int maxRetries = 3;
  for (int attempt = 1; attempt <= maxRetries; attempt++) {
    sl.newDataReceived = false;
    sl.bmsResponseLength = 0;
    memset(sl.bmsResponse, 0, sizeof(sl.bmsResponse));
    sl.bleRxLen = 0;
    memset(sl.bleRxBuffer, 0, sizeof(sl.bleRxBuffer));

    sl.pRxCharacteristic->writeValue(cmd, cmdLen, false);

    uint32_t startTime = millis();
    while (!sl.newDataReceived && (millis() - startTime) < timeout) {
      delay(2);
      yield();
    }

    if (sl.newDataReceived) {
      delay(40);
      if (verifyChecksum(sl.bmsResponse, sl.bmsResponseLength)) {
        return true;
      }
    }
  }

  Serial.printf("[BMS][S%d] Failed to get response after retries\n", slotIdx);
  sl.parseErrorCount++;
  return false;
}

// Parse basic info (0x03)
inline bool readBasicInfo(int slotIdx) {
  if (slotIdx < 0 || slotIdx >= MAX_LOCAL_BMS) return false;
  BmsSlot& sl = bmsSlots[slotIdx];
  uint8_t cmd[] = {0xDD, 0xA5, 0x03, 0x00, 0xFF, 0xFD, 0x77};

  if (!sendBMSCommand(cmd, sizeof(cmd), 550, slotIdx)) {
    Serial.printf("[BMS][S%d] 0xDD 0x03: response timeout\n", slotIdx);
    return false;
  }

  if (sl.bmsResponseLength < 0x1D || sl.bmsResponse[1] != 0x03 || sl.bmsResponse[2] != 0x00) {
    sl.parseErrorCount++;
    Serial.printf("[BMS][S%d] 0xDD 0x03: invalid response len=%u reg=0x%02X status=0x%02X\n",
                  slotIdx, (unsigned)sl.bmsResponseLength, sl.bmsResponse[1], sl.bmsResponse[2]);
    return false;
  }

  if (bmsDataMutex != nullptr && xSemaphoreTake(bmsDataMutex, pdMS_TO_TICKS(100)) == pdTRUE) {
    BMSData& d = sl.data;
    d.totalVoltage = ((sl.bmsResponse[4] << 8) | sl.bmsResponse[5]) / 100.0f;
    d.current = (int16_t)((sl.bmsResponse[6] << 8) | sl.bmsResponse[7]) / 100.0f;
    d.capacityRemaining = ((sl.bmsResponse[8] << 8) | sl.bmsResponse[9]) / 100.0f;
    d.capacityTotal = ((sl.bmsResponse[10] << 8) | sl.bmsResponse[11]) / 100.0f;
    d.cycleCount = (sl.bmsResponse[12] << 8) | sl.bmsResponse[13];

    uint16_t rawDate = (sl.bmsResponse[14] << 8) | sl.bmsResponse[15];
    int year = 2000 + ((rawDate >> 9) & 0x7F);
    int month = ((rawDate >> 5) & 0x0F) + 1;
    int day = rawDate & 0x1F;
    char dateBuf[16];
    snprintf(dateBuf, sizeof(dateBuf), "%04d-%02d-%02d", year, month, day);
    d.productionDate = String(dateBuf);

    d.balanceStatus = (sl.bmsResponse[16] << 8) | sl.bmsResponse[17];
    d.balanceStatusHigh = (sl.bmsResponse[18] << 8) | sl.bmsResponse[19];
    d.protectionStatus = (sl.bmsResponse[20] << 8) | sl.bmsResponse[21];
    d.softwareVersion = sl.bmsResponse[22];
    d.soc = sl.bmsResponse[23];
    d.fetStatus = sl.bmsResponse[24];
    d.cellCount = sl.bmsResponse[25];
    d.tempSensorCount = sl.bmsResponse[26];

    for (int i = 0; i < d.tempSensorCount && i < 6; i++) {
      uint16_t tempRaw = (sl.bmsResponse[27 + i * 2] << 8) | sl.bmsResponse[27 + i * 2 + 1];
      if (tempRaw <= NTC_OPEN_RAW) {
        d.temperatures[i] = -999; // Open / disconnected (<= -30.0 C)
      } else if (tempRaw >= NTC_SHORTED_RAW) {
        d.temperatures[i] = -888; // Shorted (>= +150.0 C)
      } else {
        d.temperatures[i] = (tempRaw - 2731) / 10.0f;
      }
    }
    for (int i = d.tempSensorCount; i < 6; i++) {
      d.temperatures[i] = 0;
    }

    xSemaphoreGive(bmsDataMutex);
  } else {
    return false;
  }

  yield();
  return true;
}

// Parse cell voltages (0x04)
inline bool readCellVoltages(int slotIdx) {
  if (slotIdx < 0 || slotIdx >= MAX_LOCAL_BMS) return false;
  BmsSlot& sl = bmsSlots[slotIdx];
  uint8_t cmd[] = {0xDD, 0xA5, 0x04, 0x00, 0xFF, 0xFC, 0x77};

  if (!sendBMSCommand(cmd, sizeof(cmd), 550, slotIdx)) {
    Serial.printf("[BMS][S%d] 0xDD 0x04: response timeout\n", slotIdx);
    return false;
  }

  if (sl.bmsResponseLength < 7 || sl.bmsResponse[1] != 0x04 || sl.bmsResponse[2] != 0x00) {
    sl.parseErrorCount++;
    Serial.printf("[BMS][S%d] 0xDD 0x04: response error reg=0x%02X status=0x%02X\n",
                  slotIdx, sl.bmsResponse[1], sl.bmsResponse[2]);
    return false;
  }

  uint8_t cellsInPacket = sl.bmsResponse[3] / 2;
  size_t expectedLength = 4 + (cellsInPacket * 2) + 3;

  if (sl.bmsResponseLength < expectedLength) {
    sl.parseErrorCount++;
    Serial.printf("[BMS][S%d] 0xDD 0x04: short packet len=%u expected=%u\n",
                  slotIdx, (unsigned)sl.bmsResponseLength, (unsigned)expectedLength);
    return false;
  }

  if (bmsDataMutex != nullptr && xSemaphoreTake(bmsDataMutex, pdMS_TO_TICKS(100)) == pdTRUE) {
    BMSData& d = sl.data;
    for (int i = 0; i < cellsInPacket && i < 24; i++) {
      uint16_t voltage = (sl.bmsResponse[4 + i * 2] << 8) | sl.bmsResponse[4 + i * 2 + 1];
      d.cellVoltages[i] = voltage / 1000.0f;
    }

    d.cellCount = cellsInPacket;
    xSemaphoreGive(bmsDataMutex);
  } else {
    return false;
  }

  yield();
  return true;
}

// Read JBD hardware version string (0x05)
inline String readHardwareVersion(int slotIdx) {
  if (slotIdx < 0 || slotIdx >= MAX_LOCAL_BMS) return "";
  BmsSlot& sl = bmsSlots[slotIdx];
  uint8_t cmd[7] = {0xDD, 0xA5, 0x05, 0x00, 0x00, 0x00, 0x77};
  uint16_t cs = jbdChecksum(&cmd[2], 2);
  cmd[4] = (cs >> 8) & 0xFF;
  cmd[5] = cs & 0xFF;

  if (!sendBMSCommand(cmd, sizeof(cmd), 600, slotIdx)) {
    return "";
  }
  if (sl.bmsResponseLength < 7 || sl.bmsResponse[1] != 0x05 || sl.bmsResponse[2] != 0x00) {
    return "";
  }
  uint8_t payloadLen = sl.bmsResponse[3];
  if (payloadLen == 0 || (size_t)(4 + payloadLen + 3) > sl.bmsResponseLength) {
    return "";
  }
  String raw;
  raw.reserve(payloadLen);
  for (uint8_t i = 0; i < payloadLen; i++) {
    char c = (char)sl.bmsResponse[4 + i];
    if (c == '\0') break;
    raw += c;
  }
  String clean = sanitizeBmsName(raw);
  if (bmsDataMutex != nullptr && xSemaphoreTake(bmsDataMutex, pdMS_TO_TICKS(100)) == pdTRUE) {
    sl.data.hardwareVersion = clean;
    xSemaphoreGive(bmsDataMutex);
  } else {
    sl.data.hardwareVersion = clean;
  }
  return clean;
}

// Read JBD device name (0xA0 -> 0x05 hardwareVersion -> BLE adv name fallback)
inline String readBMSDeviceName(int slotIdx) {
  if (slotIdx < 0 || slotIdx >= MAX_LOCAL_BMS) return "";
  BmsSlot& sl = bmsSlots[slotIdx];
  String resolved = "";

  // 1) Try register 0xA0 (REG_DEV_NAME)
  uint8_t cmd[7] = {0xDD, 0xA5, REG_DEV_NAME, 0x00, 0x00, 0x00, 0x77};
  uint16_t cs = jbdChecksum(&cmd[2], 2);
  cmd[4] = (cs >> 8) & 0xFF;
  cmd[5] = cs & 0xFF;
  if (sendBMSCommand(cmd, sizeof(cmd), 600, slotIdx) &&
      sl.bmsResponseLength >= 7 && sl.bmsResponse[1] == REG_DEV_NAME && sl.bmsResponse[2] == 0x00) {
    uint8_t payloadLen = sl.bmsResponse[3];
    if (payloadLen > 0 && (size_t)(4 + payloadLen + 3) <= sl.bmsResponseLength) {
      String raw;
      raw.reserve(payloadLen);
      for (uint8_t i = 0; i < payloadLen; i++) {
        char c = (char)sl.bmsResponse[4 + i];
        if (c == '\0') break;
        raw += c;
      }
      resolved = sanitizeBmsName(raw);
      if (resolved.length() > 0) {
        Serial.printf("[BMS][S%d] Device name from 0xA0: '%s'\n", slotIdx, resolved.c_str());
      }
    }
  }

  // 2) Fallback: command 0x05 (hardwareVersion string)
  if (resolved.length() == 0) {
    delay(60);
    String hw = readHardwareVersion(slotIdx);
    if (hw.length() > 0) {
      resolved = hw;
      Serial.printf("[BMS][S%d] Device name fallback from 0x05: '%s'\n", slotIdx, resolved.c_str());
    }
  }

  // 3) Fallback: BLE advertised name
  if (resolved.length() == 0) {
    String advName = findScannedName(sl.mac);
    if (advName.length() == 0 && sl.name.length() > 0 &&
        sl.name != "JBD-BMS" && !sl.name.startsWith("Unknown_") && !isDefaultBatteryName(sl.name.c_str())) {
      advName = sanitizeBmsName(sl.name);
    }
    if (advName.length() > 0) {
      resolved = advName;
      Serial.printf("[BMS][S%d] Device name fallback from BLE adv: '%s'\n", slotIdx, resolved.c_str());
    }
  }

  sl.bmsName = resolved;
  return resolved;
}

// Read JBD ASCII string register (0xA0 manufacturer, 0xA1 device_name, 0xA2 barcode)
inline String readBmsStringReg(uint8_t reg, int slotIdx) {
  if (slotIdx < 0 || slotIdx >= MAX_LOCAL_BMS) return "";
  BmsSlot& sl = bmsSlots[slotIdx];
  uint8_t cmd[7] = {0xDD, 0xA5, reg, 0x00, 0x00, 0x00, 0x77};
  uint16_t cs = jbdChecksum(&cmd[2], 2);
  cmd[4] = (cs >> 8) & 0xFF;
  cmd[5] = cs & 0xFF;

  if (!sendBMSCommand(cmd, sizeof(cmd), 600, slotIdx)) {
    return "";
  }
  if (sl.bmsResponseLength < 7 || sl.bmsResponse[1] != reg || sl.bmsResponse[2] != 0x00) {
    return "";
  }
  uint8_t payloadLen = sl.bmsResponse[3];
  if (payloadLen == 0 || (size_t)(4 + payloadLen + 3) > sl.bmsResponseLength) {
    return "";
  }
  String raw;
  raw.reserve(payloadLen);
  for (uint8_t i = 0; i < payloadLen; i++) {
    char c = (char)sl.bmsResponse[4 + i];
    if (c == '\0') break;
    raw += c;
  }
  String clean = sanitizeBmsName(raw);
  if (bmsDataMutex != nullptr && xSemaphoreTake(bmsDataMutex, pdMS_TO_TICKS(100)) == pdTRUE) {
    if (reg == REG_MANUFACTURER) sl.data.manufacturer = clean;
    else if (reg == REG_DEVICE_NAME || reg == 0x05) sl.data.hardwareVersion = clean;
    else if (reg == REG_BARCODE) sl.data.barcode = clean;
    xSemaphoreGive(bmsDataMutex);
  } else {
    if (reg == REG_MANUFACTURER) sl.data.manufacturer = clean;
    else if (reg == REG_DEVICE_NAME || reg == 0x05) sl.data.hardwareVersion = clean;
    else if (reg == REG_BARCODE) sl.data.barcode = clean;
  }
  return clean;
}

// ─── JBD Write Frame Builder & Safety Validations ───────────────
inline unsigned long lastBmsWriteTimeMs = 0;

inline bool canWriteBms(String& error_msg) {
  unsigned long now = millis();
  if (lastBmsWriteTimeMs > 0 && (now - lastBmsWriteTimeMs < 30000UL)) {
    unsigned long waitSec = (30000UL - (now - lastBmsWriteTimeMs)) / 1000UL + 1;
    error_msg = "Захист від частого запису: зачекайте " + String(waitSec) + " с перед наступною командою";
    return false;
  }
  return true;
}

inline std::vector<uint8_t> buildJbdWriteFrame(uint8_t address, const std::vector<uint8_t>& data) {
  std::vector<uint8_t> frame;
  uint8_t len = (uint8_t)data.size();
  frame.reserve(7 + len);
  frame.push_back(0xDD);
  frame.push_back(0x5A);
  frame.push_back(address);
  frame.push_back(len);
  for (uint8_t b : data) {
    frame.push_back(b);
  }
  uint16_t sum = address + len;
  for (uint8_t b : data) {
    sum += b;
  }
  uint16_t checksum = ((~sum) + 1) & 0xFFFF;
  frame.push_back((uint8_t)(checksum >> 8));
  frame.push_back((uint8_t)(checksum & 0xFF));
  frame.push_back(0x77);
  return frame;
}

inline bool writeBmsStringReg(uint8_t reg, const String& val, int slotIdx, String* outError) {
  if (slotIdx < 0 || slotIdx >= MAX_LOCAL_BMS) {
    if (outError) *outError = "Invalid slot index";
    return false;
  }
  String err;
  if (!canWriteBms(err)) {
    if (outError) *outError = err;
    return false;
  }
  uint8_t len = val.length();
  if (len > 31) len = 31;
  std::vector<uint8_t> data;
  data.reserve(len);
  for (uint8_t i = 0; i < len; i++) {
    data.push_back((uint8_t)val[i]);
  }
  std::vector<uint8_t> frame = buildJbdWriteFrame(reg, data);
  if (!sendBMSCommand(frame.data(), frame.size(), 1000, slotIdx)) {
    if (outError) *outError = "Failed to send string write frame";
    return false;
  }
  BmsSlot& sl = bmsSlots[slotIdx];
  if (sl.bmsResponseLength < 4 || sl.bmsResponse[2] != 0x00) {
    if (outError) *outError = "BMS returned write error: 0x" + String(sl.bmsResponse[2], HEX);
    return false;
  }
  lastBmsWriteTimeMs = millis();
  return true;
}

inline bool validateEepromWrite(const BMS_Config& new_cfg, const BMS_Config& old_cfg, String& error_msg) {
  if (new_cfg.covp <= new_cfg.cuvp) {
    error_msg = "Помилка: перенапруга (COVP) має бути строго більшою за недонапругу (CUVP)";
    return false;
  }
  if (new_cfg.covp < 2000 || new_cfg.covp > 4500) {
    error_msg = "Помилка: напруга COVP виходить за межі безпеки (2000-4500 мВ)";
    return false;
  }
  if (new_cfg.cuvp < 2000 || new_cfg.cuvp > 4500) {
    error_msg = "Помилка: напруга CUVP виходить за межі безпеки (2000-4500 мВ)";
    return false;
  }
  if (new_cfg.full_voltage <= new_cfg.end_of_voltage) {
    error_msg = "Помилка: напруга повного заряду (full_voltage) має бути більшою за напругу кінця розряду (end_of_voltage)";
    return false;
  }
  if (new_cfg.chgoc > 100000) {
    error_msg = "Помилка: струм заряду перевищує 1000 А";
    return false;
  }
  int32_t dsgSigned = (int32_t)(int16_t)new_cfg.dsgoc;
  if (abs(dsgSigned) > 100000) {
    error_msg = "Помилка: струм розряду перевищує 1000 А";
    return false;
  }
  return true;
}

inline unsigned long lastBmsMosfetTimeMs = 0;

inline bool canWriteMosfet(String& error_msg, uint8_t* outWaitSec) {
  unsigned long now = millis();
  if (lastBmsMosfetTimeMs > 0 && (now - lastBmsMosfetTimeMs < 3000UL)) {
    unsigned long waitSec = (3000UL - (now - lastBmsMosfetTimeMs)) / 1000UL + 1UL;
    if (waitSec > 255UL) waitSec = 255UL;
    if (outWaitSec) *outWaitSec = (uint8_t)waitSec;
    char buf[96];
    snprintf(buf, sizeof(buf), STR_MOSFET_RATE_LIMIT_FMT, (unsigned int)waitSec);
    error_msg = String(buf);
    return false;
  }
  if (outWaitSec) *outWaitSec = 0;
  return true;
}

inline String formatMosfetProtectionCauses(uint16_t prot) {
  String out = "";
  auto appendCause = [&](const char* c) {
    if (out.length() > 0) out += ", ";
    out += c;
  };
  if (prot & 0x1000) appendCause(STR_PROT_CAUSE_SW_LOCK);
  if (prot & (0x0001 | 0x0004)) appendCause(STR_PROT_CAUSE_OVP);
  if (prot & (0x0002 | 0x0008)) appendCause(STR_PROT_CAUSE_UVP);
  if (prot & (0x0100 | 0x0200)) appendCause(STR_PROT_CAUSE_OCP);
  if (prot & (0x0010 | 0x0020 | 0x0040 | 0x0080)) appendCause(STR_PROT_CAUSE_TEMP);
  if (prot & 0x0400) appendCause(STR_PROT_CAUSE_SCP);
  if (prot & 0x0800) appendCause(STR_PROT_CAUSE_AFE);
  return out;
}

inline String formatMosfetErrorMsg(const MosfetExecResult& res) {
  char buf[192];
  switch (res.code) {
    case MOSFET_RES_OK:
      return "";
    case MOSFET_RES_NO_BMS:
      return String(STR_MOSFET_NO_BMS);
    case MOSFET_RES_NO_RESP:
      return String(STR_MOSFET_NO_RESP);
    case MOSFET_RES_REJECTED:
      snprintf(buf, sizeof(buf), STR_MOSFET_REJECTED_FMT, (unsigned int)res.bmsStatus);
      return String(buf);
    case MOSFET_RES_NOT_SWITCHED: {
      String causes = formatMosfetProtectionCauses(res.protectionStatus);
      if (causes.length() > 0) {
        snprintf(buf, sizeof(buf), STR_MOSFET_NOT_SWITCHED_FMT, causes.c_str());
        return String(buf);
      }
      return String(STR_MOSFET_NOT_SWITCHED);
    }
    case MOSFET_RES_RATE_LIMIT: {
      uint8_t ws = res.waitSec > 0 ? res.waitSec : 1;
      snprintf(buf, sizeof(buf), STR_MOSFET_RATE_LIMIT_FMT, (unsigned int)ws);
      return String(buf);
    }
    case MOSFET_RES_INVALID:
      return String(STR_MOSFET_INVALID_MASK);
    case MOSFET_RES_RADIO_BUSY:
      return String(STR_ERR_RADIO_BUSY);
    case MOSFET_RES_NODE_OFFLINE:
      return String(STR_ERR_NODE_OFFLINE_EEPROM);
    case MOSFET_RES_TIMEOUT:
    default:
      return String(STR_ERR_NODE_TIMEOUT);
  }
}

// MOSFET control (0xE1) with response + 0x03 fetStatus verification
inline bool controlMOSFET(uint8_t mask, int slotIdx, String* outError, MosfetExecResult* outRes) {
  MosfetExecResult res;
  memset(&res, 0, sizeof(res));

  if (slotIdx < 0 || slotIdx >= MAX_LOCAL_BMS) {
    res.code = MOSFET_RES_INVALID;
    if (outRes) *outRes = res;
    if (outError) *outError = String(STR_MOSFET_INVALID_SLOT);
    return false;
  }
  if (mask > 0x03) {
    res.code = MOSFET_RES_INVALID;
    if (outRes) *outRes = res;
    if (outError) *outError = String(STR_MOSFET_INVALID_MASK);
    return false;
  }

  BmsSlot& sl = bmsSlots[slotIdx];
  res.fetStatus = sl.data.fetStatus;
  res.protectionStatus = sl.data.protectionStatus;

  if (!sl.connected) {
    res.code = MOSFET_RES_NO_BMS;
    if (outRes) *outRes = res;
    if (outError) *outError = formatMosfetErrorMsg(res);
    return false;
  }

  String waitErr;
  uint8_t waitSec = 0;
  if (!canWriteMosfet(waitErr, &waitSec)) {
    res.code = MOSFET_RES_RATE_LIMIT;
    res.waitSec = waitSec;
    if (outRes) *outRes = res;
    if (outError) *outError = waitErr;
    return false;
  }

  std::vector<uint8_t> payload = {0x00, mask};
  std::vector<uint8_t> frame = buildJbdWriteFrame(0xE1, payload);

  sl.isBusy = true;
  bool sent = sendBMSCommand(frame.data(), frame.size(), 600, slotIdx);
  if (!sent) {
    sl.isBusy = false;
    res.code = MOSFET_RES_NO_RESP;
    if (outRes) *outRes = res;
    if (outError) *outError = formatMosfetErrorMsg(res);
    return false;
  }

  lastBmsMosfetTimeMs = millis();

  if (sl.bmsResponseLength < 4 || sl.bmsResponse[1] != 0xE1) {
    sl.isBusy = false;
    res.code = MOSFET_RES_NO_RESP;
    if (outRes) *outRes = res;
    if (outError) *outError = formatMosfetErrorMsg(res);
    return false;
  }

  if (sl.bmsResponse[2] != 0x00) {
    res.code = MOSFET_RES_REJECTED;
    res.bmsStatus = sl.bmsResponse[2];
    sl.isBusy = false;
    if (outRes) *outRes = res;
    if (outError) *outError = formatMosfetErrorMsg(res);
    return false;
  }

  // Command 0xE1 accepted -> wait briefly and re-read 0x03 to verify real fetStatus
  delay(80);
  bool readOk = readBasicInfo(slotIdx);
  if (!readOk) {
    delay(80);
    readOk = readBasicInfo(slotIdx);
  }
  sl.isBusy = false;

  if (!readOk) {
    res.code = MOSFET_RES_NO_RESP;
    if (outRes) *outRes = res;
    if (outError) *outError = formatMosfetErrorMsg(res);
    return false;
  }

  if (bmsDataMutex != nullptr && xSemaphoreTake(bmsDataMutex, pdMS_TO_TICKS(100)) == pdTRUE) {
    res.fetStatus = sl.data.fetStatus;
    res.protectionStatus = sl.data.protectionStatus;
    xSemaphoreGive(bmsDataMutex);
  } else {
    res.fetStatus = sl.data.fetStatus;
    res.protectionStatus = sl.data.protectionStatus;
  }

  uint8_t expectedFet = (~mask) & 0x03;
  if ((res.fetStatus & 0x03) != expectedFet) {
    res.code = MOSFET_RES_NOT_SWITCHED;
    if (outRes) *outRes = res;
    if (outError) *outError = formatMosfetErrorMsg(res);
    return false;
  }

  res.code = MOSFET_RES_OK;
  if (outRes) *outRes = res;
  if (outError) *outError = "";
  return true;
}

// ─── EEPROM & Factory Mode Functions ──────────────────────────────
inline bool enterFactoryMode(int slotIdx) {
  if (slotIdx < 0 || slotIdx >= MAX_LOCAL_BMS) return false;
  BmsSlot& sl = bmsSlots[slotIdx];
  std::vector<uint8_t> data = {0x56, 0x78};
  std::vector<uint8_t> frame = buildJbdWriteFrame(0x00, data);
  Serial.printf("[BMS][S%d] Entering factory mode...\n", slotIdx);
  if (!sendBMSCommand(frame.data(), frame.size(), 550, slotIdx)) return false;
  return (sl.bmsResponseLength >= 6 && sl.bmsResponse[1] == 0x00 && sl.bmsResponse[2] == 0x00);
}

inline bool readEEPROMReg(uint8_t regAddr, uint16_t &outValue, int slotIdx) {
  if (slotIdx < 0 || slotIdx >= MAX_LOCAL_BMS) return false;
  BmsSlot& sl = bmsSlots[slotIdx];
  uint8_t cmd[7] = {0xDD, 0xA5, regAddr, 0x00, 0x00, 0x00, 0x77};
  uint16_t checksum = jbdChecksum(&cmd[2], 2);
  cmd[4] = (checksum >> 8) & 0xFF;
  cmd[5] = checksum & 0xFF;

  if (!sendBMSCommand(cmd, sizeof(cmd), 550, slotIdx)) {
    return false;
  }

  if (sl.bmsResponseLength < 9 || sl.bmsResponse[1] != regAddr || sl.bmsResponse[2] != 0x00) {
    return false;
  }

  outValue = (sl.bmsResponse[4] << 8) | sl.bmsResponse[5];
  return true;
}

inline bool writeEEPROMReg(uint8_t regAddr, uint16_t value, int slotIdx) {
  if (slotIdx < 0 || slotIdx >= MAX_LOCAL_BMS) return false;
  BmsSlot& sl = bmsSlots[slotIdx];
  std::vector<uint8_t> data = {(uint8_t)(value >> 8), (uint8_t)(value & 0xFF)};
  std::vector<uint8_t> frame = buildJbdWriteFrame(regAddr, data);

  if (!sendBMSCommand(frame.data(), frame.size(), 550, slotIdx)) {
    return false;
  }

  if (sl.bmsResponseLength < 6 || sl.bmsResponse[1] != regAddr || sl.bmsResponse[2] != 0x00) {
    Serial.printf("[BMS][S%d] EEPROM write failed addr=0x%02X reg=0x%02X status=0x%02X\n",
                  slotIdx, regAddr, sl.bmsResponse[1], sl.bmsResponse[2]);
    return false;
  }

  return true;
}

inline bool exitFactoryModeSave(int slotIdx) {
  if (slotIdx < 0 || slotIdx >= MAX_LOCAL_BMS) return false;
  BmsSlot& sl = bmsSlots[slotIdx];
  std::vector<uint8_t> data = {0x28, 0x28};
  std::vector<uint8_t> frame = buildJbdWriteFrame(0x01, data);
  Serial.printf("[BMS][S%d] Exiting factory mode with save...\n", slotIdx);
  if (!sendBMSCommand(frame.data(), frame.size(), 550, slotIdx)) return false;
  return (sl.bmsResponseLength >= 6 && sl.bmsResponse[1] == 0x01 && sl.bmsResponse[2] == 0x00);
}

inline bool exitFactoryModeWithoutSave(int slotIdx) {
  if (slotIdx < 0 || slotIdx >= MAX_LOCAL_BMS) return false;
  BmsSlot& sl = bmsSlots[slotIdx];
  std::vector<uint8_t> data = {0x00, 0x00};
  std::vector<uint8_t> frame = buildJbdWriteFrame(0x01, data);
  Serial.printf("[BMS][S%d] Exiting factory mode without save...\n", slotIdx);
  if (!sendBMSCommand(frame.data(), frame.size(), 550, slotIdx)) return false;
  return (sl.bmsResponseLength >= 6 && sl.bmsResponse[1] == 0x01 && sl.bmsResponse[2] == 0x00);
}

// One-shot EEPROM chemistry + SoC voltage curve read on connect (no write: always exits without save)
inline bool readEepromChemistryOnConnect(int slotIdx) {
  if (slotIdx < 0 || slotIdx >= MAX_LOCAL_BMS) return false;
  BmsSlot& sl = bmsSlots[slotIdx];
  if (!sl.connected || sl.isBusy || isEEPROMBusy) return false;

  sl.isBusy = true;
  uint16_t covpMv = 0;
  uint16_t cuvpMv = 0;
  uint16_t endVoltMv = 0;
  uint16_t curve[SOC_CURVE_POINTS] = {0};
  static const uint8_t curveRegs[10] = {
    REG_CAP_10, REG_CAP_20, REG_CAP_30, REG_CAP_40, REG_CAP_50,
    REG_CAP_60, REG_CAP_70, REG_CAP_80, REG_CAP_90, REG_CAP_100
  };
  uint8_t failStep = REG_COVP;
  bool protOk = false;
  bool anyCurveRead = false;

  if (!enterFactoryMode(slotIdx)) {
    failStep = 0x00;
  } else {
    delay(45);
    yield();
    if (!readEEPROMReg(REG_COVP, covpMv, slotIdx)) {
      failStep = REG_COVP;
    } else {
      delay(45);
      yield();
      if (!readEEPROMReg(REG_CUVP, cuvpMv, slotIdx)) {
        failStep = REG_CUVP;
      } else {
        protOk = true;
      }
    }

    // Read SoC voltage curve points (10%..100%) + cell-level 0% (0x13) if supported
    delay(40);
    yield();
    if (readEEPROMReg(REG_END_OF_VOLTAGE, endVoltMv, slotIdx)) {
      anyCurveRead = true;
    }
    for (int i = 0; i < 10; i++) {
      delay(40);
      yield();
      uint16_t v = 0;
      if (readEEPROMReg(curveRegs[i], v, slotIdx)) {
        curve[i + 1] = v;
        anyCurveRead = true;
      }
    }
    curve[0] = (endVoltMv >= 1000 && endVoltMv <= 4500 && (curve[1] < 1000 || endVoltMv <= curve[1])) ? endVoltMv : 0;

    delay(45);
    yield();
    if (!exitFactoryModeWithoutSave(slotIdx) && protOk) {
      failStep = 0x01;
      protOk = false;
    }
  }

  sl.isBusy = false;
  sl.eepromPending = false;
  bool curveOk = anyCurveRead && isValidSocCurve(curve);

  if (protOk && covpMv > 0) {
    uint8_t chem = resolveEffectiveChemistry(covpMv, cuvpMv, sl.data.cellVoltages, sl.data.cellCount);
    if (bmsDataMutex != nullptr && xSemaphoreTake(bmsDataMutex, pdMS_TO_TICKS(100)) == pdTRUE) {
      sl.data.covpMv = covpMv;
      sl.data.cuvpMv = cuvpMv;
      sl.data.chemCode = chem;
      sl.data.eepromRead = true;
      if (curveOk) {
        memcpy(sl.data.socCurveMv, curve, sizeof(sl.data.socCurveMv));
        sl.data.socCurveRead = true;
      } else {
        memset(sl.data.socCurveMv, 0, sizeof(sl.data.socCurveMv));
        sl.data.socCurveRead = false;
      }
      xSemaphoreGive(bmsDataMutex);
    } else {
      sl.data.covpMv = covpMv;
      sl.data.cuvpMv = cuvpMv;
      sl.data.chemCode = chem;
      sl.data.eepromRead = true;
      if (curveOk) {
        memcpy(sl.data.socCurveMv, curve, sizeof(sl.data.socCurveMv));
        sl.data.socCurveRead = true;
      } else {
        memset(sl.data.socCurveMv, 0, sizeof(sl.data.socCurveMv));
        sl.data.socCurveRead = false;
      }
    }
    Serial.printf("[BMS][S%d/N%u] EEPROM read OK: COVP=%umV CUVP=%umV chem=%s curve=%s\n",
                  slotIdx, (unsigned)sl.virtualNodeId,
                  (unsigned)covpMv, (unsigned)cuvpMv, chemCodeToStr(chem),
                  curveOk ? "ok" : "invalid");
    return true;
  }

  uint8_t fallbackChem = detectChemistryFromCells(sl.data.cellVoltages, sl.data.cellCount);
  if (bmsDataMutex != nullptr && xSemaphoreTake(bmsDataMutex, pdMS_TO_TICKS(100)) == pdTRUE) {
    sl.data.chemCode = fallbackChem;
    sl.data.eepromRead = false;
    if (curveOk) {
      memcpy(sl.data.socCurveMv, curve, sizeof(sl.data.socCurveMv));
      sl.data.socCurveRead = true;
    } else {
      memset(sl.data.socCurveMv, 0, sizeof(sl.data.socCurveMv));
      sl.data.socCurveRead = false;
    }
    xSemaphoreGive(bmsDataMutex);
  } else {
    sl.data.chemCode = fallbackChem;
    sl.data.eepromRead = false;
    if (curveOk) {
      memcpy(sl.data.socCurveMv, curve, sizeof(sl.data.socCurveMv));
      sl.data.socCurveRead = true;
    } else {
      memset(sl.data.socCurveMv, 0, sizeof(sl.data.socCurveMv));
      sl.data.socCurveRead = false;
    }
  }
  Serial.printf("[BMS][S%d/N%u] EEPROM read failed (step=0x%02X, curve=%s)\n",
                slotIdx, (unsigned)sl.virtualNodeId, (unsigned)failStep,
                curveOk ? "ok" : "none");
  return curveOk;
}

// ──────────────────────────────────────────────────────────────────

inline void initBMS() {
  resetBMSData();
  for (int i = 0; i < MAX_LOCAL_BMS; i++) {
    bmsSlots[i].connected = false;
    bmsSlots[i].pClient = nullptr;
    bmsSlots[i].pTxCharacteristic = nullptr;
    bmsSlots[i].pRxCharacteristic = nullptr;
    bmsSlots[i].lastNotifiedTxChar = nullptr;
    bmsSlots[i].bleRxLen = 0;
    bmsSlots[i].bmsResponseLength = 0;
    bmsSlots[i].newDataReceived = false;
    bmsSlots[i].lastBleChunkLen = 0;
    bmsSlots[i].lastBleChunkMs = 0;
    bmsSlots[i].isBusy = false;
    bmsSlots[i].eepromPending = false;
    bmsSlots[i].basicInfoReadOnce = false;
    bmsSlots[i].lastPollMs = 0;
    bmsSlots[i].lastReconnectMs = 0;
    bmsSlots[i].lastDisconnectMs = 0;
    bmsSlots[i].connectedSinceMs = 0;
    bmsSlots[i].reconnectCount = 0;
    bmsSlots[i].parseErrorCount = 0;
    bmsSlots[i].lastRssi = 0;
    bmsSlots[i].lastDisconnectCode = 0;
    bmsSlots[i].lastDisconnectReason[0] = '\0';
    diagBleEverConnected[i] = false;
  }

  if (!NimBLEDevice::getInitialized()) {
    char devName[32];
    getBleSetupDeviceName(devName, sizeof(devName));
    NimBLEDevice::init(devName);
    NimBLEDevice::setMTU(256);
    NimBLEDevice::setPower(ESP_PWR_LVL_P6);
  }

  Serial.printf("[BLE] NimBLE initialized (MAX_LOCAL_BMS=%d, max_conn=%d)\n",
                MAX_LOCAL_BMS, (int)CONFIG_BT_NIMBLE_MAX_CONNECTIONS);
}

inline void startBLEScan() {
  bmsCount = 0;
  isScanning = true;

  NimBLEScan* pBLEScan = NimBLEDevice::getScan();
  if (pBLEScan) {
    pBLEScan->stop();
    pBLEScan->clearResults();
    delay(60);

    pBLEScan->setAdvertisedDeviceCallbacks(&_bmsScanCallbacks, false);
    pBLEScan->setActiveScan(true);
    pBLEScan->setInterval(100);
    pBLEScan->setWindow(80);
    pBLEScan->start(3, false);
    pBLEScan->clearResults();
  }

  isScanning = false;
  ensureBleProvisioningAdvertising();
}

inline bool connectToBMS(int slotIdx, const String& mac, const String& name, int8_t addrTypeHint = -1) {
  if (slotIdx < 0 || slotIdx >= MAX_LOCAL_BMS) return false;
  if (mac.length() == 0) return false;

  BmsSlot& sl = bmsSlots[slotIdx];
  if (!NimBLEDevice::getInitialized()) {
    char devName[32];
    getBleSetupDeviceName(devName, sizeof(devName));
    NimBLEDevice::init(devName);
    NimBLEDevice::setMTU(256);
  }

  // Avoid two slots connecting to the exact same BMS MAC
  for (int i = 0; i < MAX_LOCAL_BMS; i++) {
    if (i != slotIdx && bmsSlots[i].connected && bmsSlots[i].mac.equalsIgnoreCase(mac)) {
      Serial.printf("[BLE][S%d] MAC %s is already connected in slot %d\n", slotIdx, mac.c_str(), i);
      return false;
    }
  }

  int8_t detectedType = (addrTypeHint >= 0) ? addrTypeHint : findScannedAddrType(mac);
  uint8_t primaryType = (detectedType >= 0) ? (uint8_t)detectedType : sl.addrType;

  if (!sl.pClient) {
    sl.pClient = NimBLEDevice::createClient();
    if (!sl.pClient) {
      Serial.printf("[BLE][S%d] Failed to create NimBLEClient\n", slotIdx);
      return false;
    }
    sl.pClient->setClientCallbacks(&_bmsClientCallbacks, false);
    sl.pClient->setConnectionParams(24, 48, 0, 400);
    sl.pClient->setConnectTimeout(6);
  }

  if (sl.pClient->isConnected()) {
    sl.pClient->disconnect();
    delay(80);
  }

  NimBLEAddress addrPrimary(mac.c_str(), primaryType);
  Serial.printf("[BLE][S%d] Connecting to %s (type=%u)...\n", slotIdx, mac.c_str(), (unsigned)primaryType);
  bool ok = sl.pClient->connect(addrPrimary);
  uint8_t usedType = primaryType;

  if (!ok && detectedType < 0) {
    uint8_t altType = (primaryType == BLE_ADDR_PUBLIC) ? BLE_ADDR_RANDOM : BLE_ADDR_PUBLIC;
    NimBLEAddress addrAlt(mac.c_str(), altType);
    Serial.printf("[BLE][S%d] Retrying %s with addrType=%u...\n", slotIdx, mac.c_str(), (unsigned)altType);
    ok = sl.pClient->connect(addrAlt);
    if (ok) usedType = altType;
  }

  if (!ok) {
    sl.lastDisconnectCode = sl.pClient ? sl.pClient->getLastError() : -1;
    snprintf(sl.lastDisconnectReason, sizeof(sl.lastDisconnectReason), "connect_failed");
    Serial.printf("[BLE][S%d] Connect failed for %s (err=%d)\n", slotIdx, mac.c_str(), sl.lastDisconnectCode);
    return false;
  }

  NimBLERemoteService* pRemoteService = sl.pClient->getService(SERVICE_UUID);
  if (!pRemoteService) {
    Serial.printf("[BLE][S%d] JBD service 0xFF00 not found\n", slotIdx);
    snprintf(sl.lastDisconnectReason, sizeof(sl.lastDisconnectReason), "service_missing");
    sl.pClient->disconnect();
    return false;
  }

  sl.pTxCharacteristic = pRemoteService->getCharacteristic(CHAR_TX_UUID);
  sl.pRxCharacteristic = pRemoteService->getCharacteristic(CHAR_RX_UUID);

  if (!sl.pTxCharacteristic || !sl.pRxCharacteristic) {
    Serial.printf("[BLE][S%d] Characteristics 0xFF01/0xFF02 not found\n", slotIdx);
    snprintf(sl.lastDisconnectReason, sizeof(sl.lastDisconnectReason), "char_missing");
    sl.pClient->disconnect();
    return false;
  }

  if (sl.pTxCharacteristic->canNotify()) {
    if (sl.lastNotifiedTxChar != sl.pTxCharacteristic) {
      if (sl.pTxCharacteristic->subscribe(true, notifyCallback)) {
        sl.lastNotifiedTxChar = sl.pTxCharacteristic;
        Serial.printf("[BLE][S%d] Subscribed notifyCallback on 0xFF01\n", slotIdx);
      } else {
        Serial.printf("[BLE][S%d] Failed to subscribe on 0xFF01\n", slotIdx);
      }
    }
  }

  // Reset parser state on fresh connection
  sl.bleRxLen = 0;
  memset(sl.bleRxBuffer, 0, sizeof(sl.bleRxBuffer));
  sl.bmsResponseLength = 0;
  sl.newDataReceived = false;
  sl.lastBleChunkLen = 0;
  sl.lastBleChunkMs = 0;

  bool macChanged = (sl.mac.length() > 0 && !sl.mac.equalsIgnoreCase(mac));
  bool longAbsence = (sl.lastDisconnectMs > 0 && (millis() - sl.lastDisconnectMs) >= BMS_LONG_ABSENCE_MS);
  bool needEepromRead = (!sl.data.socCurveRead || !sl.data.eepromRead || macChanged || longAbsence);

  sl.connected = true;
  sl.mac = mac;
  sl.name = name.length() > 0 ? name : String("JBD-BMS");
  sl.addrType = usedType;
  sl.connectedSinceMs = millis();
  sl.lastDisconnectMs = 0;
  sl.lastDisconnectReason[0] = '\0';
  sl.lastRssi = (sl.pClient && sl.pClient->isConnected()) ? sl.pClient->getRssi() : 0;
  if (diagBleEverConnected[slotIdx]) {
    sl.reconnectCount++;
  } else {
    diagBleEverConnected[slotIdx] = true;
  }
  diagLogEventf(DIAG_EVT_BLE, DIAG_LVL_INFO, "BLE S%d conn (%d dBm)", slotIdx, sl.lastRssi);

  if (needEepromRead) {
    sl.data.covpMv = 0;
    sl.data.cuvpMv = 0;
    sl.data.chemCode = CHEM_UNKNOWN;
    sl.data.eepromRead = false;
    memset(sl.data.socCurveMv, 0, sizeof(sl.data.socCurveMv));
    sl.data.socCurveRead = false;
    sl.eepromPending = true;
  } else {
    sl.eepromPending = false;
  }
  sl.basicInfoReadOnce = false;

  // Read BMS hardware/device name once after each successful BLE connection
  delay(100);
  readBMSDeviceName(slotIdx);

#if defined(FW_ROLE_HUB)
  sl.virtualNodeId = 1;
  BMS_MAC = sl.mac;
  BMS_NAME = sl.name;
#endif

  saveBMSConfig(slotIdx, sl.mac, sl.name, sl.virtualNodeId, sl.addrType);
  ensureBleProvisioningAdvertising();
  Serial.printf("[BLE][S%d] Connected OK: %s (bmsName='%s', %s), vNodeId=%u\n",
                slotIdx, sl.name.c_str(), sl.bmsName.c_str(), sl.mac.c_str(), (unsigned)sl.virtualNodeId);
  return true;
}

inline bool connectToBMS(const String& mac, const String& name) {
  return connectToBMS(0, mac, name, -1);
}

inline void disconnectBMS(int slotIdx = 0) {
  if (slotIdx < 0 || slotIdx >= MAX_LOCAL_BMS) return;
  BmsSlot& sl = bmsSlots[slotIdx];
  snprintf(sl.lastDisconnectReason, sizeof(sl.lastDisconnectReason),
           "%s", nodeOtaInProgress ? "ble_ota_deinit" : "user_disconnect");
  if (sl.pClient) {
    if (sl.pTxCharacteristic != nullptr && sl.lastNotifiedTxChar == sl.pTxCharacteristic && sl.pClient->isConnected()) {
      sl.pTxCharacteristic->unsubscribe();
    }
    sl.lastNotifiedTxChar = nullptr;
    if (sl.pClient->isConnected()) {
      sl.pClient->disconnect();
    }
  }
  sl.connected = false;
  sl.connectedSinceMs = 0;
  sl.lastDisconnectMs = millis();
  sl.bleRxLen = 0;
  sl.newDataReceived = false;
  sl.eepromPending = false;
  sl.basicInfoReadOnce = false;
}

inline void checkBmsSlotLongAbsence(int slotIdx) {
  if (slotIdx < 0 || slotIdx >= MAX_LOCAL_BMS) return;
  BmsSlot& sl = bmsSlots[slotIdx];
  if (sl.connected) return;
  if ((sl.data.socCurveRead || sl.data.eepromRead) &&
      sl.lastDisconnectMs > 0 && (millis() - sl.lastDisconnectMs) >= BMS_LONG_ABSENCE_MS) {
    if (bmsDataMutex != nullptr && xSemaphoreTake(bmsDataMutex, pdMS_TO_TICKS(50)) == pdTRUE) {
      sl.data.covpMv = 0;
      sl.data.cuvpMv = 0;
      sl.data.chemCode = CHEM_UNKNOWN;
      sl.data.eepromRead = false;
      memset(sl.data.socCurveMv, 0, sizeof(sl.data.socCurveMv));
      sl.data.socCurveRead = false;
      xSemaphoreGive(bmsDataMutex);
    } else {
      sl.data.covpMv = 0;
      sl.data.cuvpMv = 0;
      sl.data.chemCode = CHEM_UNKNOWN;
      sl.data.eepromRead = false;
      memset(sl.data.socCurveMv, 0, sizeof(sl.data.socCurveMv));
      sl.data.socCurveRead = false;
    }
    Serial.printf("[BMS][S%d/N%u] Cleared cached EEPROM SoC curve after long absence\n",
                  slotIdx, (unsigned)sl.virtualNodeId);
  }
}

inline bool updateBMSData(int slotIdx = 0) {
  if (slotIdx < 0 || slotIdx >= MAX_LOCAL_BMS) return false;
  BmsSlot& sl = bmsSlots[slotIdx];
  if (!sl.connected || sl.isBusy || isEEPROMBusy) {
    return false;
  }

  // Run one-shot EEPROM chemistry read in its own cycle (never mixed with 0x03/0x04)
  if (sl.eepromPending && sl.basicInfoReadOnce) {
    return readEepromChemistryOnConnect(slotIdx);
  }

  if (!readBasicInfo(slotIdx)) {
    Serial.printf("[BMS][S%d] Failed reading basic info (0x03)\n", slotIdx);
    return false;
  }

  delay(80);
  yield();

  if (!readCellVoltages(slotIdx)) {
    Serial.printf("[BMS][S%d] Failed reading cell voltages (0x04)\n", slotIdx);
    return false;
  }

  sl.basicInfoReadOnce = true;
  sl.data.chemCode = resolveEffectiveChemistry(sl.data.covpMv, sl.data.cuvpMv,
                                               sl.data.cellVoltages, sl.data.cellCount);

  Serial.printf("[BMS][S%d/N%u] OK: V=%.2fV I=%.2fA SOC=%u%% Cells=%u\n",
                slotIdx, (unsigned)sl.virtualNodeId,
                sl.data.totalVoltage, sl.data.current, sl.data.soc, sl.data.cellCount);
  yield();
  return true;
}

#else
// Repeater build: BLE & BMS code completely stripped
inline void initBMS() { resetBMSData(); }
inline bool updateBMSData(int slotIdx = 0) { (void)slotIdx; return false; }
#endif
