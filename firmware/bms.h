// bms.h - BMS BLE Communication Module (Header-only)
#pragma once

#include "GLOBAL_STATE.h"
#include <Preferences.h>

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
#define REG_DEV_NAME        0xA0
#define REG_BARCODE         0xA2
#define REG_ERROR_CNTS      0xAA

// NTC diagnostics thresholds (in 0.1 K)
#define NTC_OPEN_RAW        2431  // -30.0°C
#define NTC_SHORTED_RAW     4231  // +150.0°C

// Forward declarations are provided in GLOBAL_STATE.h

// BLE Callbacks - No filtering, show all devices
class MyAdvertisedDeviceCallbacks : public BLEAdvertisedDeviceCallbacks {
  void onResult(BLEAdvertisedDevice advertisedDevice) {
    String deviceName = advertisedDevice.getName().c_str();
    String deviceAddress = advertisedDevice.getAddress().toString().c_str();
    int rssi = advertisedDevice.getRSSI();

    for (int i = 0; i < bmsCount; i++) {
      if (availableBMS[i].startsWith(deviceAddress + "|")) return;
    }

    String displayName = deviceName.length() > 0 ? deviceName : "Unknown_" + deviceAddress.substring(12);

    Serial.print("Знайдено BLE пристрій: ");
    Serial.print(deviceAddress);
    Serial.print(" - ");
    Serial.print(displayName);
    Serial.printf(" (%d dBm)\n", rssi);

    if (bmsCount < 20) {
      availableBMS[bmsCount] = deviceAddress + "|" + displayName + "|" + String(rssi);
      bmsCount++;
    }
  }
};

inline BLERemoteCharacteristic* lastNotifiedTxChar = nullptr;

class MyClientCallback : public BLEClientCallbacks {
  void onConnect(BLEClient* pclient) {
    Serial.println("[BLE] Підключено до сервера");
  }

  void onDisconnect(BLEClient* pclient) {
    Serial.println("[BLE] Відключено від сервера");
    bmsConnected = false;
    bleRxLen = 0;
    lastNotifiedTxChar = nullptr;
  }
};

// BLE Notification Callback with robust packet length reassembly
inline uint8_t lastBleChunk[24];
inline size_t lastBleChunkLen = 0;
inline unsigned long lastBleChunkMs = 0;

inline void notifyCallback(BLERemoteCharacteristic* pBLERemoteCharacteristic,
                    uint8_t* pData, size_t length, bool isNotify) {
  if (pData == nullptr || length == 0) return;

  // Ignore exact duplicate BLE notify frames arriving back-to-back (within 40 ms)
  unsigned long nowMs = millis();
  if (length <= sizeof(lastBleChunk) && length == lastBleChunkLen &&
      (nowMs - lastBleChunkMs) < 40 && memcmp(pData, lastBleChunk, length) == 0) {
    Serial.println("[BLE] Дубль notify-фрагмента проігноровано");
    return;
  }
  if (length <= sizeof(lastBleChunk)) {
    memcpy(lastBleChunk, pData, length);
    lastBleChunkLen = length;
    lastBleChunkMs = nowMs;
  } else {
    lastBleChunkLen = 0;
  }

  Serial.print("[BLE] Отримано фрагмент: ");
  for (size_t i = 0; i < length; i++) {
    Serial.printf("%02X ", pData[i]);
  }
  Serial.println();

  // Force-reset buffer on a new JBD response start header (0xDD 0x03 / 0xDD 0x04)
  if (length >= 2 && pData[0] == 0xDD && (pData[1] == 0x03 || pData[1] == 0x04)) {
    if (bleRxLen > 0) {
      Serial.println("[BLE] Новий стартовий заголовок 0xDD 0x03/0x04 — скидання попереднього буфера");
    }
    bleRxLen = 0;
    memset(bleRxBuffer, 0, sizeof(bleRxBuffer));
  }

  if (bleRxLen == 0 && pData[0] != 0xDD) {
    Serial.println("[BLE] Ігноруємо фрагмент без start byte 0xDD");
    return;
  }

  if (bleRxLen + length > sizeof(bleRxBuffer)) {
    Serial.println("[BLE] Переповнення буфера - скидання");
    bleRxLen = 0;
    memset(bleRxBuffer, 0, sizeof(bleRxBuffer));
    return;
  }

  memcpy(&bleRxBuffer[bleRxLen], pData, length);
  bleRxLen += length;

  Serial.printf("[BLE] Буфер: %d байтів\n", bleRxLen);

  if (bleRxLen >= 4) {
    uint8_t payloadLen = bleRxBuffer[3];
    uint16_t expectedLen = (uint16_t)payloadLen + 7;
    if (expectedLen > sizeof(bleRxBuffer)) {
      Serial.printf("[BLE] Некоректна очікувана довжина %u - скидання\n", (unsigned)expectedLen);
      bleRxLen = 0;
      memset(bleRxBuffer, 0, sizeof(bleRxBuffer));
      return;
    }

    if (bleRxLen >= expectedLen) {
      bool headerOk = (bleRxBuffer[0] == 0xDD);
      bool stopOk = (bleRxBuffer[expectedLen - 1] == 0x77);
      // JBD checksum over [status, length, payload...] bytes (index 2 .. payloadLen+3)
      uint16_t calcSum = 0;
      for (uint16_t i = 2; i < (uint16_t)(4 + payloadLen); i++) {
        calcSum += bleRxBuffer[i];
      }
      uint16_t expectedSum = ((~calcSum) + 1) & 0xFFFF;
      uint16_t packetSum = ((uint16_t)bleRxBuffer[expectedLen - 3] << 8) | bleRxBuffer[expectedLen - 2];
      bool crcOk = (expectedSum == packetSum);

      if (headerOk && stopOk && crcOk) {
        Serial.printf("[BLE] Повний пакет OK (%u байт, CRC 0x%04X): ", (unsigned)expectedLen, packetSum);
        for (uint16_t i = 0; i < expectedLen; i++) {
          Serial.printf("%02X ", bleRxBuffer[i]);
        }
        Serial.println();

        memcpy(bmsResponse, bleRxBuffer, expectedLen);
        bmsResponseLength = expectedLen;
        newDataReceived = true;
      } else {
        Serial.printf("[BLE] Помилка пакета (hdr=%d stop=%d crc=%d exp=0x%04X got=0x%04X) - скидання\n",
                      headerOk ? 1 : 0, stopOk ? 1 : 0, crcOk ? 1 : 0, expectedSum, packetSum);
      }

      bleRxLen = 0;
      memset(bleRxBuffer, 0, sizeof(bleRxBuffer));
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
    Serial.println("Занадто коротка відповідь для checksum");
    return false;
  }

  if (data[length - 1] != 0x77) {
    Serial.println("Відсутній кінцевий байт 0x77");
    return false;
  }

  uint16_t receivedChecksum = (data[length - 3] << 8) | data[length - 2];
  uint16_t calculatedChecksum = jbdChecksum(data + 2, length - 5);

  bool result = (calculatedChecksum == receivedChecksum);
  if (!result) {
    Serial.println("Checksum помилка - ПАКЕТ ВІДХИЛЕНО");
    return false;
  }
  return true;
}

// Send BMS command with retry mechanism
inline bool sendBMSCommand(const uint8_t* cmd, size_t cmdLen, uint32_t timeout) {
  if (!pClient || !pClient->isConnected() || !pRxCharacteristic) {
    Serial.println("BLE не підключено");
    return false;
  }

  Serial.print("[BMS] Відправка команди: ");
  for (size_t i = 0; i < cmdLen; i++) {
    Serial.printf("%02X ", cmd[i]);
  }
  Serial.println();

  const int maxRetries = 3;
  for (int attempt = 1; attempt <= maxRetries; attempt++) {
    newDataReceived = false;
    bmsResponseLength = 0;
    memset(bmsResponse, 0, sizeof(bmsResponse));
    bleRxLen = 0;  
    memset(bleRxBuffer, 0, sizeof(bleRxBuffer));

    pRxCharacteristic->writeValue((uint8_t*)cmd, cmdLen, false);

    uint32_t startTime = millis();
    while (!newDataReceived && (millis() - startTime) < timeout) {
      yield();  
    }

    if (newDataReceived) {
      delay(50);
      if (verifyChecksum(bmsResponse, bmsResponseLength)) {
        return true;
      }
    }
  }

  Serial.println("[BMS] Не вдалося отримати відповідь після всіх спроб");
  return false;
}

// Parse basic info (0x03)
inline bool readBasicInfo() {
  uint8_t cmd[] = {0xDD, 0xA5, 0x03, 0x00, 0xFF, 0xFD, 0x77};

  if (!sendBMSCommand(cmd, sizeof(cmd), 550)) {
    Serial.println("[BMS] 0xDD 0x03: немає відповіді (timeout)");
    return false;
  }

  if (bmsResponseLength < 0x1D || bmsResponse[1] != 0x03 || bmsResponse[2] != 0x00) {
    Serial.printf("[BMS] 0xDD 0x03: некоректна відповідь len=%u reg=0x%02X status=0x%02X\n",
                  (unsigned)bmsResponseLength, bmsResponse[1], bmsResponse[2]);
    return false;
  }

  if (bmsDataMutex != nullptr && xSemaphoreTake(bmsDataMutex, pdMS_TO_TICKS(100)) == pdTRUE) {
    bmsData.totalVoltage = ((bmsResponse[4] << 8) | bmsResponse[5]) / 100.0;
    bmsData.current = (int16_t)((bmsResponse[6] << 8) | bmsResponse[7]) / 100.0;
    bmsData.capacityRemaining = ((bmsResponse[8] << 8) | bmsResponse[9]) / 100.0;
    bmsData.capacityTotal = ((bmsResponse[10] << 8) | bmsResponse[11]) / 100.0;
    bmsData.cycleCount = (bmsResponse[12] << 8) | bmsResponse[13];
    
    uint16_t rawDate = (bmsResponse[14] << 8) | bmsResponse[15];
    int year = 2000 + ((rawDate >> 9) & 0x7F);
    int month = (rawDate >> 5) & 0x0F;
    int day = rawDate & 0x1F;
    bmsData.productionDate = String(year) + "/" + String(month) + "/" + String(day);

    bmsData.balanceStatus = (bmsResponse[16] << 8) | bmsResponse[17];
    bmsData.balanceStatusHigh = (bmsResponse[18] << 8) | bmsResponse[19];
    bmsData.protectionStatus = (bmsResponse[20] << 8) | bmsResponse[21];
    bmsData.softwareVersion = bmsResponse[22];
    bmsData.soc = bmsResponse[23];
    bmsData.fetStatus = bmsResponse[24];
    bmsData.cellCount = bmsResponse[25];
    bmsData.tempSensorCount = bmsResponse[26];

    for (int i = 0; i < bmsData.tempSensorCount && i < 6; i++) {
      uint16_t tempRaw = (bmsResponse[27 + i * 2] << 8) | bmsResponse[27 + i * 2 + 1];
      if (tempRaw <= NTC_OPEN_RAW) {
        bmsData.temperatures[i] = -999; // Open / disconnected (<= -30.0°C)
      } else if (tempRaw >= NTC_SHORTED_RAW) {
        bmsData.temperatures[i] = -888; // Shorted (>= +150.0°C)
      } else {
        bmsData.temperatures[i] = (tempRaw - 2731) / 10.0;
      }
    }
    for (int i = bmsData.tempSensorCount; i < 6; i++) {
      bmsData.temperatures[i] = 0;
    }

    xSemaphoreGive(bmsDataMutex);
  } else {
    return false;
  }

  yield();
  return true;
}

// Parse cell voltages (0x04)
inline bool readCellVoltages() {
  uint8_t cmd[] = {0xDD, 0xA5, 0x04, 0x00, 0xFF, 0xFC, 0x77};

  if (!sendBMSCommand(cmd, sizeof(cmd), 550)) {
    Serial.println("[BMS] 0xDD 0x04: немає відповіді (timeout)");
    return false;
  }

  if (bmsResponseLength < 7 || bmsResponse[1] != 0x04 || bmsResponse[2] != 0x00) {
    Serial.printf("[BMS] 0xDD 0x04: помилка відповіді reg=0x%02X status=0x%02X\n",
                  bmsResponse[1], bmsResponse[2]);
    return false;
  }

  uint8_t cellsInPacket = bmsResponse[3] / 2;
  size_t expectedLength = 4 + (cellsInPacket * 2) + 3;

  if (bmsResponseLength < expectedLength) {
    Serial.printf("[BMS] 0xDD 0x04: короткий пакет len=%u expected=%u\n",
                  (unsigned)bmsResponseLength, (unsigned)expectedLength);
    return false;
  }

  if (bmsDataMutex != nullptr && xSemaphoreTake(bmsDataMutex, pdMS_TO_TICKS(100)) == pdTRUE) {
    for (int i = 0; i < cellsInPacket && i < 24; i++) {
      uint16_t voltage = (bmsResponse[4 + i * 2] << 8) | bmsResponse[4 + i * 2 + 1];
      bmsData.cellVoltages[i] = voltage / 1000.0;
    }

    bmsData.cellCount = cellsInPacket;
    xSemaphoreGive(bmsDataMutex);
  } else {
    return false;
  }

  yield();
  return true;
}

// MOSFET control (0xE1)
inline void controlMOSFET(uint8_t mask) {
  uint8_t cmd[9] = {0xDD, 0x5A, 0xE1, 0x02, 0x00, mask, 0x00, 0x00, 0x77};
  uint16_t checksum = jbdChecksum(&cmd[2], 4);
  cmd[6] = (checksum >> 8) & 0xFF;
  cmd[7] = checksum & 0xFF;
  
  if (sendBMSCommand(cmd, sizeof(cmd), 550)) {
    if (bmsResponseLength >= 6 && bmsResponse[1] == 0xE1 && bmsResponse[2] == 0x00) {
      Serial.println("[BMS] MOSFET команда виконана успішно");
    } else {
      Serial.printf("[BMS] MOSFET помилка reg=0x%02X status=0x%02X\n", bmsResponse[1], bmsResponse[2]);
    }
  }
}

// ─── EEPROM & Factory Mode Functions ──────────────────────────────

inline bool enterFactoryMode() {
  uint8_t cmd[9] = {0xDD, 0x5A, 0x00, 0x02, 0x56, 0x78, 0x00, 0x00, 0x77};
  uint16_t checksum = jbdChecksum(&cmd[2], 4);
  cmd[6] = (checksum >> 8) & 0xFF;
  cmd[7] = checksum & 0xFF;
  Serial.println("[BMS] Вхід у Factory Mode...");
  if (!sendBMSCommand(cmd, sizeof(cmd), 550)) return false;
  return (bmsResponseLength >= 6 && bmsResponse[1] == 0x00 && bmsResponse[2] == 0x00);
}

inline bool readEEPROMReg(uint8_t regAddr, uint16_t &outValue) {
  uint8_t cmd[7] = {0xDD, 0xA5, regAddr, 0x00, 0x00, 0x00, 0x77};
  uint16_t checksum = jbdChecksum(&cmd[2], 2);
  cmd[4] = (checksum >> 8) & 0xFF;
  cmd[5] = checksum & 0xFF;

  if (!sendBMSCommand(cmd, sizeof(cmd), 550)) {
    return false;
  }

  if (bmsResponseLength < 9 || bmsResponse[1] != regAddr || bmsResponse[2] != 0x00) {
    return false;
  }

  outValue = (bmsResponse[4] << 8) | bmsResponse[5];
  return true;
}

inline bool writeEEPROMReg(uint8_t regAddr, uint16_t value) {
  uint8_t cmd[9] = {0xDD, 0x5A, regAddr, 0x02, (uint8_t)(value >> 8), (uint8_t)(value & 0xFF), 0x00, 0x00, 0x77};
  uint16_t checksum = jbdChecksum(&cmd[2], 4);
  cmd[6] = (checksum >> 8) & 0xFF;
  cmd[7] = checksum & 0xFF;

  if (!sendBMSCommand(cmd, sizeof(cmd), 550)) {
    return false;
  }

  if (bmsResponseLength < 6 || bmsResponse[1] != regAddr || bmsResponse[2] != 0x00) {
    Serial.printf("[BMS] Помилка запису рег 0x%02X, reg=0x%02X status=0x%02X (можливо встановлено пароль)\n",
                  regAddr, bmsResponse[1], bmsResponse[2]);
    return false;
  }

  return true;
}

inline bool exitFactoryModeSave() {
  uint8_t cmd[9] = {0xDD, 0x5A, 0x01, 0x02, 0x28, 0x28, 0x00, 0x00, 0x77};
  uint16_t checksum = jbdChecksum(&cmd[2], 4);
  cmd[6] = (checksum >> 8) & 0xFF;
  cmd[7] = checksum & 0xFF;
  Serial.println("[BMS] Вихід з Factory Mode зі збереженням...");
  if (!sendBMSCommand(cmd, sizeof(cmd), 550)) return false;
  return (bmsResponseLength >= 6 && bmsResponse[1] == 0x01 && bmsResponse[2] == 0x00);
}

// Fixed exit packet without save with correct CRC FF FD
inline bool exitFactoryModeWithoutSave() {
  uint8_t cmd[9] = {0xDD, 0x5A, 0x01, 0x02, 0x00, 0x00, 0xFF, 0xFD, 0x77};
  Serial.println("[BMS] Вихід з Factory Mode без збереження (CRC FF FD)...");
  if (!sendBMSCommand(cmd, sizeof(cmd), 550)) return false;
  return (bmsResponseLength >= 6 && bmsResponse[1] == 0x01 && bmsResponse[2] == 0x00);
}

// ──────────────────────────────────────────────────────────────────

inline void initBMS() {
  resetBMSData();
  if (!BLEDevice::getInitialized()) {
    BLEDevice::init("BMS-Controller");
  }
  
  Preferences prefs;
  prefs.begin("bms_app", true);
  BMS_MAC = prefs.getString("bms_mac", "");
  BMS_NAME = prefs.getString("name", "");
  prefs.end();
}

inline void startBLEScan() {
  if (bmsConnected) {
    if (pClient) pClient->disconnect();
    bmsConnected = false;
    delay(100);
  }
  bmsCount = 0;
  isScanning = true;

  BLEScan* pBLEScan = BLEDevice::getScan();
  pBLEScan->stop();
  delay(80);

  pBLEScan->setAdvertisedDeviceCallbacks(new MyAdvertisedDeviceCallbacks());
  pBLEScan->setActiveScan(true);
  pBLEScan->start(3, false);

  unsigned long startTime = millis();
  while (millis() - startTime < 3000) {
    yield();
  }
  isScanning = false;
}

inline bool connectToBMS(const String& mac, const String& name) {
  if (mac.length() == 0) return false;
  
  BLEAddress address(mac.c_str());
  if (!pClient) {
    pClient = BLEDevice::createClient();
    pClient->setClientCallbacks(new MyClientCallback());
  }
  
  if (pClient->isConnected()) {
    pClient->disconnect();
  }
  
  if (!pClient->connect(address)) return false;
  
  BLERemoteService* pRemoteService = pClient->getService(SERVICE_UUID);
  if (!pRemoteService) {
    pClient->disconnect();
    return false;
  }
  
  pTxCharacteristic = pRemoteService->getCharacteristic(CHAR_TX_UUID);
  pRxCharacteristic = pRemoteService->getCharacteristic(CHAR_RX_UUID);
  
  if (!pTxCharacteristic || !pRxCharacteristic) {
    pClient->disconnect();
    return false;
  }
  
  // Avoid duplicate notify callback registration on the same characteristic instance
  if (pTxCharacteristic->canNotify()) {
    if (lastNotifiedTxChar != pTxCharacteristic) {
      pTxCharacteristic->registerForNotify(notifyCallback);
      lastNotifiedTxChar = pTxCharacteristic;
      Serial.println("[BLE] Підписку notifyCallback на 0xFF01 зареєстровано");
    } else {
      Serial.println("[BLE] Підписка notifyCallback на 0xFF01 вже активна (повтор пропущено)");
    }
  }

  // Reset parser state on fresh connection
  bleRxLen = 0;
  memset(bleRxBuffer, 0, sizeof(bleRxBuffer));
  lastBleChunkLen = 0;
  lastBleChunkMs = 0;

  // Ensure BLE provisioning server is stopped once BMS is connected
  stopBleProvisioning();

  bmsConnected = true;
  BMS_MAC = mac;
  BMS_NAME = name;
  
  Preferences prefs;
  prefs.begin("bms_app", false);
  prefs.putString("bms_mac", mac);
  prefs.putString("name", name);
  prefs.end();
  
  return true;
}

inline void disconnectBMS() {
  if (pClient) {
    if (pTxCharacteristic != nullptr && lastNotifiedTxChar == pTxCharacteristic) {
      pTxCharacteristic->registerForNotify(nullptr);
    }
    lastNotifiedTxChar = nullptr;
    pClient->disconnect();
    bmsConnected = false;
  }
}

inline bool updateBMSData() {
  if (!bmsConnected || isEEPROMBusy) {
    Serial.printf("[BMS] Опитування пропущено: connected=%d eepromBusy=%d\n",
                  bmsConnected ? 1 : 0, isEEPROMBusy ? 1 : 0);
    return false;
  }

  if (!readBasicInfo()) {
    Serial.println("[BMS] Помилка читання базових даних (0x03)");
    return false;
  }

  delay(100);
  yield();

  if (!readCellVoltages()) {
    Serial.println("[BMS] Помилка читання напруг комірок (0x04)");
    return false;
  }

  Serial.printf("[BMS] OK: V=%.2fV I=%.2fA SOC=%u%% Cells=%u\n",
                bmsData.totalVoltage, bmsData.current, bmsData.soc, bmsData.cellCount);
  yield();
  return true;
}
