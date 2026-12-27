// status_led.h — Onboard Status LED Indicator (ESP32-S3 RGB GPIO48 / ESP32-C3 Blue GPIO8)
#pragma once

#include "GLOBAL_STATE.h"

#ifdef BOARD_C3
  #ifndef STATUS_LED_PIN
    #define STATUS_LED_PIN 8
  #endif
  #ifndef STATUS_LED_ACTIVE_LOW
    #define STATUS_LED_ACTIVE_LOW 1
  #endif
#else
  #ifndef STATUS_RGB_PIN
    #define STATUS_RGB_PIN 48
  #endif
#endif

enum StatusLedPattern : uint8_t {
  LED_PAT_OK    = 0, // Normal operation
  LED_PAT_SETUP = 1, // AP / Wi-Fi setup or waiting for initial config
  LED_PAT_WARN  = 2, // Missing BMS / missing Hub / low SoC / high temp / load warn
  LED_PAT_CRIT  = 3, // BMS protection active or critical load
  LED_PAT_OTA   = 4  // Firmware OTA update in progress
};

inline bool statusLedInitialized = false;
inline unsigned long lastStatusLedTickMs = 0;

#ifdef BOARD_C3
inline int8_t lastMonoLedState = -1;
#else
inline int16_t lastRgbR = -1;
inline int16_t lastRgbG = -1;
inline int16_t lastRgbB = -1;
#endif

inline void _writeStatusRgb(uint8_t r, uint8_t g, uint8_t b) {
#ifdef BOARD_C3
  (void)r; (void)g; (void)b;
#else
  if (lastRgbR == (int16_t)r && lastRgbG == (int16_t)g && lastRgbB == (int16_t)b) {
    return;
  }
  lastRgbR = r;
  lastRgbG = g;
  lastRgbB = b;
  neopixelWrite(STATUS_RGB_PIN, r, g, b);
#endif
}

inline void _writeStatusMono(bool on) {
#ifdef BOARD_C3
  int8_t v = on ? 1 : 0;
  if (lastMonoLedState == v) return;
  lastMonoLedState = v;
  #if STATUS_LED_ACTIVE_LOW
    digitalWrite(STATUS_LED_PIN, on ? LOW : HIGH);
  #else
    digitalWrite(STATUS_LED_PIN, on ? HIGH : LOW);
  #endif
#else
  (void)on;
#endif
}

inline StatusLedPattern _evaluateSystemLedPattern(unsigned long nowMs) {
  if (isAnyOtaActive()) {
    return LED_PAT_OTA;
  }

#if defined(FW_ROLE_HUB)
  bool anyCrit = (hubTotalLoadState >= 2);
  bool anyWarn = (hubTotalLoadState == 1);
  uint8_t onlineBms = 0;
  uint8_t offlineKnown = 0;

  if (hubNodes != nullptr) {
    for (uint8_t i = 0; i < MESH_MAX_NODES; i++) {
      if (isHubNodeOnline(i)) {
        if (!hubNodes[i].bmsConnected) {
          anyWarn = true;
          continue;
        }
        onlineBms++;
        if (hubNodes[i].protectionStatus != 0 || hubNodes[i].loadState >= 2) {
          anyCrit = true;
        } else if (hubNodes[i].loadState == 1 || hubNodes[i].soc <= 15) {
          anyWarn = true;
        } else {
          for (uint8_t t = 0; t < hubNodes[i].tempSensorCount && t < 6; t++) {
            if (hubNodes[i].temperatures[t] > 45.0f) {
              anyWarn = true;
              break;
            }
          }
        }
      } else if (isHubNodeKnown(i) && hubNodes[i].hasData) {
        offlineKnown++;
      }
    }
  }

  if (anyCrit) return LED_PAT_CRIT;
  if (!wifiConnected || softApActive) return LED_PAT_SETUP;
  if (anyWarn || offlineKnown > 0 || onlineBms == 0) return LED_PAT_WARN;
  return LED_PAT_OK;

#elif defined(FW_ROLE_NODE)
  bool anyCrit = false;
  bool anyWarn = false;
  uint8_t configuredCount = 0;
  uint8_t connectedCount = 0;

  for (int s = 0; s < MAX_LOCAL_BMS; s++) {
    const BmsSlot& sl = bmsSlots[s];
    bool isCfg = (sl.mac.length() > 0) || (sl.virtualNodeId >= 2);
    if (isCfg) configuredCount++;
    if (!sl.connected) continue;

    connectedCount++;
    if (sl.data.protectionStatus != 0 || sl.loadState >= 2) {
      anyCrit = true;
    } else if (sl.loadState == 1 || sl.data.soc <= 15) {
      anyWarn = true;
    } else {
      for (uint8_t t = 0; t < sl.data.tempSensorCount && t < 6; t++) {
        if (sl.data.temperatures[t] > 45.0f) {
          anyWarn = true;
          break;
        }
      }
    }
  }

  if (anyCrit) return LED_PAT_CRIT;
  if (configuredCount == 0 && softApActive) return LED_PAT_SETUP;

  bool hubOk = (lastHubHeartbeat > 0) && ((nowMs - lastHubHeartbeat) <= NODE_HUB_LOST_MS);
  if (!hubOk || connectedCount == 0 || connectedCount < configuredCount || anyWarn) {
    return LED_PAT_WARN;
  }
  if (softApActive) return LED_PAT_SETUP;
  return LED_PAT_OK;

#else // FW_ROLE_REPEATER
  (void)nowMs;
  if (softApActive || webServerActive) {
    return LED_PAT_SETUP;
  }
  if (repeaterRelayedCount == 0) {
    return LED_PAT_WARN;
  }
  return LED_PAT_OK;
#endif
}

inline void initStatusLed() {
#ifdef BOARD_C3
  pinMode(STATUS_LED_PIN, OUTPUT);
  lastMonoLedState = -1;
  _writeStatusMono(false);
#else
  lastRgbR = -1;
  lastRgbG = -1;
  lastRgbB = -1;
  _writeStatusRgb(0, 12, 24); // Brief blue startup pulse
#endif
  statusLedInitialized = true;
  lastStatusLedTickMs = 0;
}

inline void handleStatusLed() {
  if (!statusLedInitialized) return;
  unsigned long nowMs = millis();
  if (lastStatusLedTickMs != 0 && (nowMs - lastStatusLedTickMs) < 50UL) {
    return;
  }
  lastStatusLedTickMs = nowMs;

  StatusLedPattern pat = _evaluateSystemLedPattern(nowMs);

#ifdef BOARD_C3
  bool on = false;
  switch (pat) {
    case LED_PAT_OTA:
      on = ((nowMs % 160UL) < 80UL);
      break;
    case LED_PAT_CRIT:
      on = ((nowMs % 360UL) < 180UL);
      break;
    case LED_PAT_WARN: {
      unsigned long p = nowMs % 2000UL;
      on = (p < 120UL) || (p >= 260UL && p < 380UL);
      break;
    }
    case LED_PAT_SETUP:
      on = ((nowMs % 1000UL) < 500UL);
      break;
    case LED_PAT_OK:
    default:
      on = ((nowMs % 3000UL) < 80UL);
      break;
  }
  _writeStatusMono(on);
#else
  uint8_t r = 0, g = 0, b = 0;
  switch (pat) {
    case LED_PAT_OTA:
      if ((nowMs % 300UL) < 150UL) { r = 28; g = 0; b = 34; }
      break;
    case LED_PAT_CRIT:
      if ((nowMs % 500UL) < 250UL) { r = 38; g = 0; b = 0; }
      break;
    case LED_PAT_WARN: {
      unsigned long p = nowMs % 1400UL;
      if (p < 700UL) { r = 28; g = 18; b = 0; }
      break;
    }
    case LED_PAT_SETUP:
      if ((nowMs % 1200UL) < 600UL) { r = 0; g = 10; b = 34; }
      else { r = 0; g = 2; b = 7; }
      break;
    case LED_PAT_OK:
    default:
      r = 0; g = 18; b = 0;
      break;
  }
  _writeStatusRgb(r, g, b);
#endif
}
