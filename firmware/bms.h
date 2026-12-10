// bms.h - BMS BLE Communication Module (Header-only)
#pragma once

#include "GLOBAL_STATE.h"
#include <Preferences.h>

// EEPROM Register Constants (JBD BMS Factory Mode)
#define REG_DESIGN_CAP   0x10
#define REG_CYCLE_CAP    0x11
#define REG_FULL_VOLTAGE 0x12
#define REG_END_VOLTAGE  0x13
#define REG_POVP         0x20
#define REG_PUVP         0x22
#define REG_COVP         0x24
#define REG_COVP_REL     0x25
#define REG_CUVP         0x26
#define REG_CUVP_REL     0x27
#define REG_CHGOC        0x28
#define REG_DSGOC        0x29
#define REG_BAL_START    0x2A
#define REG_BAL_WINDOW   0x2B
#define REG_SHUNT_RES    0x2C
#define REG_FUNC_CONFIG  0x2D
#define REG_NTC_CONFIG   0x2E
#define REG_CELL_CNT     0x2F

// Forward declarations of core functions
inline bool sendBMSCommand(const uint8_t* cmd, size_t cmdLen, uint32_t timeout = 550);

// BLE Callbacks - No filtering, show all devices
class MyAdvertisedDeviceCallbacks : public BLEAdvertisedDeviceCallbacks {
  void onResult(BLEAdvertisedDevice advertisedDevice) {
    String deviceName = advertisedDevice.getName().c_str();
    String deviceAddress = advertisedDevice.getAddress().toString().c_str();
    
    // Use MAC address as name if device has no name
    String displayName = deviceName.length() > 0 ? deviceName : "Unknown_" + deviceAddress.substring(12);
    
    Serial.print("Знайдено BLE пристрій: ");
    Serial.print(deviceAddress);
    Serial.print(" - ");
    Serial.println(displayName);
    
    // Add all devices, no filtering
    if (bmsCount < 20) {
      availableBMS[bmsCount] = deviceAddress + "|" + displayName;
      bmsCount++;
    }
  }
};

class MyClientCallback : public BLEClientCallbacks {
  void onConnect(BLEClient* pclient) {
    Serial.println("[BLE] Підключено до сервера");
  }

  void onDisconnect(BLEClient* pclient) {
    Serial.println("[BLE] Відключено від сервера");
    bmsConnected = false;
  }
};

// BLE Notification Callback with robust packet length reassembly
inline void notifyCallback(BLERemoteCharacteristic* pBLERemoteCharacteristic,
                    uint8_t* pData, size_t length, bool isNotify) {

  Serial.print("[BLE] Отримано фрагмент: ");
  for (size_t i = 0; i < length; i++) {
    Serial.printf("%02X ", pData[i]);
  }
  Serial.println();

  // If buffer is empty and first byte is NOT 0xDD, ignore this fragment
  if (bleRxLen == 0 && (length == 0 || pData[0] != 0xDD)) {
    Serial.println("[BLE] Ігноруємо фрагмент без start byte 0xDD");
    return;
  }

  // Check buffer overflow
  if (bleRxLen + length > sizeof(bleRxBuffer)) {
    Serial.println("[BLE] Переповнення буфера - скидання");
    bleRxLen = 0;
    memset(bleRxBuffer, 0, sizeof(bleRxBuffer));
    return;
  }

  // Append bytes sequentially
  memcpy(&bleRxBuffer[bleRxLen], pData, length);
  bleRxLen += length;

  Serial.printf("[BLE] Буфер: %d байтів\n", bleRxLen);

  // Check for complete packet based on JBD packet length: bleRxBuffer[3] + 7
  if (bleRxLen >= 4) {
    uint8_t expectedLen = bleRxBuffer[3] + 7;
    if (bleRxLen >= expectedLen) {
      if (bleRxBuffer[0] == 0xDD && bleRxBuffer[expectedLen - 1] == 0x77) {
        Serial.print("[BLE] Повний пакет зібрано: ");
        for (size_t i = 0; i < expectedLen; i++) {
          Serial.printf("%02X ", bleRxBuffer[i]);
        }
        Serial.println();

        // Copy to global response buffer
        memcpy(bmsResponse, bleRxBuffer, expectedLen);
        bmsResponseLength = expectedLen;
        newDataReceived = true;

        // Clear buffer after successful packet assembly
        bleRxLen = 0;
        memset(bleRxBuffer, 0, sizeof(bleRxBuffer));
      } else {
        Serial.println("[BLE] Невірний заголовок або стоп-байт - скидання");
        bleRxLen = 0;
        memset(bleRxBuffer, 0, sizeof(bleRxBuffer));
      }
    }
  }
}

// JBD Checksum calculation according to protocol specification
// Sum bytes starting from index 2 (command code cmd), then index 3 (len) and payload bytes.
// Start byte (0xDD, index 0) and Mode/Status byte (0xA5/0x5A, index 1) are NOT included.
inline uint16_t jbdChecksum(const uint8_t* data, size_t len) {
  uint16_t sum = 0;
  for (size_t i = 0; i < len; i++) {
    sum += data[i];
  }
  return ((~sum) + 1) & 0xFFFF;
}

// Decode protection state according to JBD protocol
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

  // Remove trailing comma and space
  if (result.length() > 2) {
    result = result.substring(0, result.length() - 2);
  }

  return result;
}

// Verify checksum according to JBD protocol documentation
inline bool verifyChecksum(const uint8_t* data, size_t length) {
  if (length < 6) {
    Serial.println("Занадто коротка відповідь для checksum");
    return false;
  }

  if (data[length - 1] != 0x77) {
    Serial.println("Відсутній кінцевий байт 0x77");
    return false;
  }

  // Debug logging
  Serial.printf("[Checksum] Length=%u\n", length);
  Serial.print("[Checksum] Data: ");
  for (size_t i = 0; i < length; i++) {
    Serial.printf("%02X ", data[i]);
  }
  Serial.println();

  uint16_t receivedChecksum = (data[length - 3] << 8) | data[length - 2];

  // Calculate checksum starting from index 2 (cmd), summing length - 5 bytes
  uint16_t calculatedChecksum = jbdChecksum(data + 2, length - 5);

  Serial.printf("[Checksum] Calculated=%04X  Received=%04X\n", calculatedChecksum, receivedChecksum);

  bool result = (calculatedChecksum == receivedChecksum);
  if (!result) {
    Serial.println("Checksum помилка - ПАКЕТ ВІДХИЛЕНО");
    return false;
  } else {
    Serial.println("Checksum OK");
  }

  return result;
}

// Send BMS command with wakeup timeout and retry mechanism (3 attempts, 550ms timeout)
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
    // Clear buffers before new request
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
      delay(50); // Small delay for stability
      if (verifyChecksum(bmsResponse, bmsResponseLength)) {
        Serial.println("Checksum пройдено успішно");
        return true;
      } else {
        Serial.printf("[BMS] Помилка checksum на спробі %d/%d\n", attempt, maxRetries);
      }
    } else {
      Serial.printf("[BMS] Таймаут очікування відповіді (спроба %d/%d)\n", attempt, maxRetries);
    }
  }

  Serial.println("[BMS] Не вдалося отримати відповідь після всіх спроб");
  return false;
}

// Parse basic BMS info (Command 0x03)
inline bool readBasicInfo() {
  uint8_t cmd[] = {0xDD, 0xA5, 0x03, 0x00, 0xFF, 0xFD, 0x77};

  if (!sendBMSCommand(cmd, sizeof(cmd), 550)) {  // 550ms timeout with retry
    return false;
  }

  if (bmsResponseLength < 0x1D || bmsResponse[1] != 0x00) {
    Serial.println("Неповна відповідь або статус помилки для базової інформації");
    return false;
  }

  // Lock mutex to protect BMS data during write
  if (bmsDataMutex != nullptr && xSemaphoreTake(bmsDataMutex, pdMS_TO_TICKS(100)) == pdTRUE) {
    // Parse data according to JBD protocol specification (4-byte header offset)
    bmsData.totalVoltage = ((bmsResponse[4] << 8) | bmsResponse[5]) / 100.0;
    bmsData.current = (int16_t)((bmsResponse[6] << 8) | bmsResponse[7]) / 100.0;
    bmsData.capacityRemaining = ((bmsResponse[8] << 8) | bmsResponse[9]) / 100.0;
    bmsData.capacityTotal = ((bmsResponse[10] << 8) | bmsResponse[11]) / 100.0;
    bmsData.cycleCount = (bmsResponse[12] << 8) | bmsResponse[13];
    
    // [14..15] — mfgDate (2 bytes, Big-Endian rawDate)
    uint16_t rawDate = (bmsResponse[14] << 8) | bmsResponse[15];
    int year = 2000 + (rawDate >> 9);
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

    // Parse temperatures (0.1K -> °C: (value - 2731) / 10)
    for (int i = 0; i < bmsData.tempSensorCount && i < 6; i++) {
      uint16_t tempRaw = (bmsResponse[27 + i * 2] << 8) | bmsResponse[27 + i * 2 + 1];
      bmsData.temperatures[i] = (tempRaw - 2731) / 10.0;
    }
    for (int i = bmsData.tempSensorCount; i < 6; i++) {
      bmsData.temperatures[i] = 0;
    }

    Serial.printf("[BMS] Напруга: %.2fV, Струм: %.2fA, SOC: %d%%\n",
                  bmsData.totalVoltage, bmsData.current, bmsData.soc);
    Serial.printf("[BMS] Температурні датчики: %d, T1: %.1f°C\n",
                  bmsData.tempSensorCount, bmsData.temperatures[0]);

    // Decode and log protection status
    String protectionDecoded = decodeProtectionState(bmsData.protectionStatus);
    if (protectionDecoded.length() > 0) {
      Serial.printf("[BMS] Захисти: %s (0x%04X)\n", protectionDecoded.c_str(), bmsData.protectionStatus);
    }

    // Unlock mutex
    xSemaphoreGive(bmsDataMutex);
  } else {
    Serial.println("[BMS] Помилка захоплення мутексу в readBasicInfo");
    return false;
  }

  yield();
  return true;
}

// Parse cell voltages (Command 0x04)
inline bool readCellVoltages() {
  uint8_t cmd[] = {0xDD, 0xA5, 0x04, 0x00, 0xFF, 0xFC, 0x77};

  if (!sendBMSCommand(cmd, sizeof(cmd), 550)) {
    return false;
  }

  if (bmsResponse[1] != 0x00) {
    Serial.println("[BMS] Статус помилки для напруг банок");
    return false;
  }

  uint8_t cellsInPacket = bmsResponse[3] / 2;
  size_t expectedLength = 4 + (cellsInPacket * 2) + 3; // Fixed: +3 (2 CRC + 1 stop 0x77)

  if (bmsResponseLength < expectedLength) {
    Serial.printf("Неповна відповідь для напруг банок: очікується %d, отримано %d\n",
                  expectedLength, bmsResponseLength);
    return false;
  }

  if (bmsDataMutex != nullptr && xSemaphoreTake(bmsDataMutex, pdMS_TO_TICKS(100)) == pdTRUE) {
    for (int i = 0; i < cellsInPacket && i < 24; i++) {
      uint16_t voltage = (bmsResponse[4 + i * 2] << 8) | bmsResponse[4 + i * 2 + 1];
      bmsData.cellVoltages[i] = voltage / 1000.0;  // Convert mV to V
    }

    bmsData.cellCount = cellsInPacket;
    Serial.printf("[BMS] Напруги банок прочитано: %d комірок\n", cellsInPacket);

    xSemaphoreGive(bmsDataMutex);
  } else {
    Serial.println("[BMS] Помилка захоплення мутексу в readCellVoltages");
    return false;
  }

  yield();
  return true;
}

// MOSFET control (Command 0xE1, write mode 0x5A)
inline void controlMOSFET(uint8_t mask) {
  uint8_t cmd[9] = {0xDD, 0x5A, 0xE1, 0x02, 0x00, mask, 0x00, 0x00, 0x77};
  uint16_t checksum = jbdChecksum(&cmd[2], 4);
  
  cmd[6] = (checksum >> 8) & 0xFF;
  cmd[7] = checksum & 0xFF;
  
  Serial.printf("[BMS] Керування MOSFET маска: %02X\n", mask);
  
  if (sendBMSCommand(cmd, sizeof(cmd), 550)) {
    if (bmsResponse[1] == 0x00) {
      Serial.println("[BMS] MOSFET команда відправлена успішно");
    } else {
      Serial.printf("[BMS] MOSFET помилка статусу: 0x%02X\n", bmsResponse[1]);
    }
  } else {
    Serial.println("[BMS] Помилка відправки MOSFET команди");
  }
}

// ─── EEPROM & Factory Mode Functions ──────────────────────────────

// Enter Factory Mode
inline bool enterFactoryMode() {
  uint8_t cmd[9] = {0xDD, 0x5A, 0x00, 0x02, 0x56, 0x78, 0x00, 0x00, 0x77};
  uint16_t checksum = jbdChecksum(&cmd[2], 4);
  cmd[6] = (checksum >> 8) & 0xFF;
  cmd[7] = checksum & 0xFF;
  Serial.println("[BMS] Вхід у Factory Mode...");
  if (!sendBMSCommand(cmd, sizeof(cmd), 550)) return false;
  if (bmsResponse[1] != 0x00) {
    Serial.printf("[BMS] Помилка входу в Factory Mode, статус: 0x%02X\n", bmsResponse[1]);
    return false;
  }
  return true;
}

// Read EEPROM Register (checks status byte bmsResponse[1])
inline bool readEEPROMReg(uint8_t regAddr, uint16_t &outValue) {
  uint8_t cmd[7] = {0xDD, 0xA5, regAddr, 0x00, 0x00, 0x00, 0x77};
  uint16_t checksum = jbdChecksum(&cmd[2], 2);
  cmd[4] = (checksum >> 8) & 0xFF;
  cmd[5] = checksum & 0xFF;

  Serial.printf("[BMS] Читання EEPROM рег 0x%02X\n", regAddr);
  if (!sendBMSCommand(cmd, sizeof(cmd), 550)) {
    return false;
  }

  if (bmsResponseLength < 7 || bmsResponse[1] != 0x00) {
    Serial.printf("[BMS] Помилка або статус помилки при читанні EEPROM (status=0x%02X)\n", bmsResponseLength >= 2 ? bmsResponse[1] : 0xFF);
    return false;
  }

  // Response format: DD <status> <regAddr> 00 02 <VAL_H> <VAL_L> <CRC_H> <CRC_L> 77
  // Wait, let's check exact index of value for read EEPROM response:
  // bmsResponse[0] = 0xDD
  // bmsResponse[1] = status (0x00)
  // bmsResponse[2] = regAddr
  // bmsResponse[3] = 0x00 (or length)
  // bmsResponse[4] = 0x02 (length)
  // bmsResponse[5] = VAL_H
  // bmsResponse[6] = VAL_L
  // Let's verify JBD read EEPROM register response format:
  // Usually: DD <status> <reg> <len> <val_h> <val_l> <crc_h> <crc_l> 77 -> length field is at byte 3, data starts at byte 4 or 5.
  // Wait! Let's check our previous readEEPROMReg implementation:
  // outValue = (bmsResponse[4] << 8) | bmsResponse[5];
  // Let's make sure it correctly matches JBD protocol response format:
  // JBD response format for read register:
  // [0] 0xDD
  // [1] Status (0x00)
  // [2] Cmd/RegAddr
  // [3] Length of data (e.g., 0x02)
  // [4] Data High
  // [5] Data Low
  // [6..7] CRC
  // [8] 0x77
  // So Data High is at index 4, Data Low is at index 5! Our previous code `bmsResponse[4]` and `bmsResponse[5]` was already correct!
  outValue = (bmsResponse[4] << 8) | bmsResponse[5];
  Serial.printf("[BMS] EEPROM рег 0x%02X = %u (0x%04X)\n", regAddr, outValue, outValue);
  return true;
}

// Write EEPROM Register (checks status byte bmsResponse[1])
inline bool writeEEPROMReg(uint8_t regAddr, uint16_t value) {
  uint8_t cmd[9] = {0xDD, 0x5A, regAddr, 0x02, (uint8_t)(value >> 8), (uint8_t)(value & 0xFF), 0x00, 0x00, 0x77};
  uint16_t checksum = jbdChecksum(&cmd[2], 4);
  cmd[6] = (checksum >> 8) & 0xFF;
  cmd[7] = checksum & 0xFF;

  Serial.printf("[BMS] Запис EEPROM рег 0x%02X = %u (0x%04X)\n", regAddr, value, value);
  if (!sendBMSCommand(cmd, sizeof(cmd), 550)) {
    return false;
  }

  if (bmsResponseLength < 6 || bmsResponse[1] != 0x00) {
    Serial.printf("[BMS] Захист/помилка запису в EEPROM рег 0x%02X (status=0x%02X — можливо BMS заблокована паролем)\n", regAddr, bmsResponseLength >= 2 ? bmsResponse[1] : 0xFF);
    return false;
  }

  return true;
}

// Exit Factory Mode and Save
inline bool exitFactoryModeSave() {
  uint8_t cmd[9] = {0xDD, 0x5A, 0x01, 0x02, 0x28, 0x28, 0x00, 0x00, 0x77};
  uint16_t checksum = jbdChecksum(&cmd[2], 4);
  cmd[6] = (checksum >> 8) & 0xFF;
  cmd[7] = checksum & 0xFF;
  Serial.println("[BMS] Вихід з Factory Mode зі збереженням...");
  if (!sendBMSCommand(cmd, sizeof(cmd), 550)) return false;
  return (bmsResponse[1] == 0x00);
}

// Exit Factory Mode without Save (Corrected CRC FF FD)
inline bool exitFactoryModeWithoutSave() {
  uint8_t cmd[9] = {0xDD, 0x5A, 0x01, 0x02, 0x00, 0x00, 0x00, 0x00, 0x77};
  uint16_t checksum = jbdChecksum(&cmd[2], 4); // Dynamically calculates FF FD
  cmd[6] = (checksum >> 8) & 0xFF;
  cmd[7] = checksum & 0xFF;
  Serial.println("[BMS] Вихід з Factory Mode без збереження...");
  if (!sendBMSCommand(cmd, sizeof(cmd), 550)) return false;
  return (bmsResponse[1] == 0x00);
}

// ──────────────────────────────────────────────────────────────────

// Initialize BMS
inline void initBMS() {
  Serial.println("[BMS] initBMS() called");
  memset(&bmsData, 0, sizeof(bmsData));
  BLEDevice::init("BMS-Controller");
  Serial.println("[BMS] BLE initialized");
  
  Preferences prefs;
  prefs.begin("bms_app", true);
  BMS_MAC = prefs.getString("bms_mac", "");
  BMS_NAME = prefs.getString("name", "");
  prefs.end();
  
  if (BMS_MAC.length() > 0) {
    Serial.printf("[BMS] Завантажено збережену конфігурацію: %s (%s)\n", BMS_MAC.c_str(), BMS_NAME.c_str());
  }
  Serial.println("[BMS] initBMS() completed");
}

// Start BLE scan
inline void startBLEScan() {
  if (bmsConnected) {
    Serial.println("[BLE] Сканування заборонено - вже підключено до BMS");
    return;
  }

  Serial.println("=== ЗАПУСК СКАНУВАННЯ BLE ===");
  bmsCount = 0;
  isScanning = true;

  WiFi.disconnect();
  delay(100);

  BLEScan* pBLEScan = BLEDevice::getScan();
  pBLEScan->stop();
  delay(100);

  pBLEScan->setAdvertisedDeviceCallbacks(new MyAdvertisedDeviceCallbacks());
  pBLEScan->setActiveScan(true);
  pBLEScan->start(3, false);

  static unsigned long scanStartTime = 0;
  scanStartTime = millis();
  while (millis() - scanStartTime < 3000) {
    yield();
  }
  Serial.println("=== СКАНУВАННЯ ЗАВЕРШЕНО ===");
  Serial.print("Знайдено пристроїв: ");
  Serial.println(bmsCount);

  isScanning = false;

  WiFi.mode(WIFI_AP_STA);
  delay(100);
}

// Connect to BMS
inline bool connectToBMS(const String& mac, const String& name) {
  if (mac.length() == 0) {
    Serial.println("MAC адреса не вказана");
    return false;
  }
  
  Serial.printf("Підключення до BMS: %s (%s)\n", mac.c_str(), name.c_str());
  
  BLEAddress address(mac.c_str());
  if (!pClient) {
    pClient = BLEDevice::createClient();
    pClient->setClientCallbacks(new MyClientCallback());
  }
  
  if (pClient->isConnected()) {
    pClient->disconnect();
  }
  
  if (!pClient->connect(address)) {
    Serial.println("Не вдалося підключитися до BMS");
    return false;
  }
  
  BLERemoteService* pRemoteService = pClient->getService(SERVICE_UUID);
  if (!pRemoteService) {
    Serial.println("Сервіс не знайдено");
    pClient->disconnect();
    return false;
  }
  
  pTxCharacteristic = pRemoteService->getCharacteristic(CHAR_TX_UUID);
  pRxCharacteristic = pRemoteService->getCharacteristic(CHAR_RX_UUID);
  
  if (!pTxCharacteristic || !pRxCharacteristic) {
    Serial.println("Характеристики не знайдено");
    pClient->disconnect();
    return false;
  }
  
  if (pTxCharacteristic->canNotify()) {
    pTxCharacteristic->registerForNotify(notifyCallback);
  }
  
  bmsConnected = true;
  BMS_MAC = mac;
  BMS_NAME = name;
  
  Preferences prefs;
  prefs.begin("bms_app", false);
  prefs.putString("bms_mac", mac);
  prefs.putString("name", name);
  prefs.end();
  Serial.println("[BMS] Збережено BMS конфігурацію");
  
  Serial.println("Підключено до BMS успішно!");
  return true;
}

// Disconnect BMS
inline void disconnectBMS() {
  if (pClient) {
    pClient->disconnect();
    bmsConnected = false;
  }
}

// Update BMS data
inline bool updateBMSData() {
  if (!bmsConnected || isEEPROMBusy) {
    return false;
  }

  Serial.println("[BMS] Оновлення даних...");

  if (!readBasicInfo()) {
    Serial.println("[BMS] Помилка читання базової інформації");
    return false;
  }

  delay(100);
  yield();

  if (!readCellVoltages()) {
    Serial.println("[BMS] Помилка читання напруг банок");
    return false;
  }

  Serial.println("[BMS] Дані успішно оновлені");
  yield();
  return true;
}
