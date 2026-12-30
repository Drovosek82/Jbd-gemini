// diagnostics.h — Diagnostics Engine: Metrics, RTC Crash-Surviving Event Log & Serial Ring Buffer
#pragma once

#include <Arduino.h>
#include <Preferences.h>
#include <WiFi.h>
#include <esp_wifi.h>
#include <esp_system.h>
#include <esp_chip_info.h>
#include <esp_ota_ops.h>
#include <esp_heap_caps.h>
#include <esp_timer.h>
#include <nvs.h>
#include <nvs_flash.h>
#include <time.h>
#include <math.h>
#include <stdarg.h>
#include <utility>
#include "strings.h"

// ─── Event Types & Levels ─────────────────────────────────
enum DiagEventType : uint8_t {
  DIAG_EVT_BOOT    = 0,
  DIAG_EVT_WIFI    = 1,
  DIAG_EVT_MQTT    = 2,
  DIAG_EVT_BLE     = 3,
  DIAG_EVT_ESPNOW  = 4,
  DIAG_EVT_OTA     = 5,
  DIAG_EVT_MEM     = 6,
  DIAG_EVT_PERF    = 7,
  DIAG_EVT_DISPLAY = 8,
  DIAG_EVT_POWER   = 9
};

enum DiagEventLevel : uint8_t {
  DIAG_LVL_INFO = 0,
  DIAG_LVL_WARN = 1,
  DIAG_LVL_ERR  = 2
};

// ─── RTC Crash-Surviving Store (~2.62 KB in RTC memory) ────
#define DIAG_RTC_MAGIC       0x4A424433UL // "JBD3"
#define DIAG_EVENT_CAP       50
#define DIAG_RECENT_BOOT_CAP 16

struct DiagEventEntry {
  uint32_t seq;
  uint32_t bootNum;
  uint32_t uptimeMs;
  uint32_t epoch;
  uint8_t  type;
  uint8_t  level;
  char     msg[34];
}; // 52 bytes -> 50 entries = 2600 bytes

struct DiagRtcStore {
  uint32_t       magic;
  uint32_t       bootCount;
  uint32_t       seqCounter;
  uint16_t       head;
  uint16_t       count;
  uint32_t       currentBootStartClock;
  uint32_t       lastSeenClock;
  uint32_t       recentBootClocks[DIAG_RECENT_BOOT_CAP];
  uint32_t       recentBrownoutClocks[DIAG_RECENT_BOOT_CAP];
  uint8_t        recentBootHead;
  uint8_t        recentBootCount;
  uint8_t        recentBrownoutHead;
  uint8_t        recentBrownoutCount;
  uint8_t        brownoutSeen;
  uint8_t        reserved[3];
  DiagEventEntry entries[DIAG_EVENT_CAP];
  uint32_t       crc32; // Must remain last field
};

inline RTC_NOINIT_ATTR DiagRtcStore diagRtc;
inline bool diagRtcPrevValid = false;
inline esp_reset_reason_t diagResetReason = ESP_RST_UNKNOWN;
inline uint32_t diagTotalResets = 0;
inline uint16_t diagCrashStreak = 0;
inline bool diagCrashStreakCleared = false;
inline uint8_t diagBrownoutThisBoot = 0;
inline volatile bool diagNvsBackupDirty = false;
inline bool (*diagBackupFlushFn)() = nullptr;

// ─── Runtime Diagnostic Counters ──────────────────────────
inline portMUX_TYPE diagMux = portMUX_INITIALIZER_UNLOCKED;

// Loop timing (60 x 1-sec buckets)
struct DiagLoopBucket {
  uint32_t sec;
  uint32_t sumUs;
  uint32_t count;
  uint32_t maxUs;
};
inline DiagLoopBucket diagLoopBuckets[60];
inline uint32_t diagLongLoopCount = 0; // > 500 ms
inline uint32_t diagLastLoopUs = 0;
inline uint32_t diagLoopIterStartUs = 0;

// Wi-Fi diagnostics
inline volatile uint8_t diagWifiLastDiscReason = 0;
inline volatile uint32_t diagWifiReconnectCount = 0;
inline volatile bool diagWifiWasConnected = false;
inline volatile bool diagWifiPendingEvt = false;
inline volatile bool diagWifiPendingConnected = false;
inline volatile uint8_t diagWifiPendingReason = 0;

// ESP-NOW diagnostics
inline volatile uint32_t diagEspnowTxAttempt = 0;
inline volatile uint32_t diagEspnowTxSubmitFail = 0;
inline volatile uint32_t diagEspnowTxCbOk = 0;
inline volatile uint32_t diagEspnowTxCbFail = 0;
inline volatile uint32_t diagEspnowRxOk = 0;
inline volatile uint32_t diagEspnowRxInvalid = 0;
inline volatile uint32_t diagEspnowRxDup = 0;
inline volatile unsigned long diagNodeLastHubAckMs = 0;
inline volatile bool diagEspnowErrPending = false;
inline volatile uint8_t diagEspnowErrKind = 0; // 1=submit_fail, 2=cb_fail

// MQTT diagnostics
inline uint32_t diagMqttPubOk = 0;
inline uint32_t diagMqttPubFail = 0;
inline uint32_t diagMqttReconnectCount = 0;
inline unsigned long diagMqttLastConnAttemptMs = 0;

// Display diagnostics reason
inline const char* diagDisplayReason = "init_pending";

// Rate limit timestamps for noisy events
inline unsigned long diagLastLowHeapEvtMs = 0;
inline unsigned long diagLastLongLoopEvtMs = 0;
inline unsigned long diagLastEspnowEvtMs = 0;
inline unsigned long diagLastWifiDiscEvtMs = 0;
inline uint8_t diagLastWifiDiscLoggedReason = 0;
inline unsigned long diagLastMqttErrEvtMs = 0;
inline int diagLastMqttErrLoggedRc = 0;

// ─── CRC32 Helper (bitwise, zero table RAM) ───────────────
inline uint32_t diagCalcCrc32(const void* data, size_t len) {
  const uint8_t* p = (const uint8_t*)data;
  uint32_t crc = 0xFFFFFFFFUL;
  for (size_t i = 0; i < len; i++) {
    crc ^= p[i];
    for (int b = 0; b < 8; b++) {
      crc = (crc >> 1) ^ ((crc & 1UL) ? 0xEDB88320UL : 0UL);
    }
  }
  return ~crc;
}

inline uint32_t diagRtcExpectedCrc() {
  return diagCalcCrc32(&diagRtc, offsetof(DiagRtcStore, crc32));
}

// ─── Clock Helper (Epoch if NTP synced, else monotonic RTC)
inline uint32_t diagCurrentClockSec() {
  time_t nowEpoch = time(nullptr);
  if (nowEpoch > NTP_MIN_VALID_EPOCH) {
    return (uint32_t)nowEpoch;
  }
  return diagRtc.currentBootStartClock + (uint32_t)(esp_timer_get_time() / 1000000ULL);
}

// ─── Reset Reason Helpers ─────────────────────────────────
inline const char* diagResetReasonKey(esp_reset_reason_t r = diagResetReason) {
  switch (r) {
    case ESP_RST_POWERON:   return "power_on";
    case ESP_RST_EXT:       return "external";
    case ESP_RST_SW:        return "software";
    case ESP_RST_PANIC:     return "panic";
    case ESP_RST_INT_WDT:   return "int_wdt";
    case ESP_RST_TASK_WDT:  return "task_wdt";
    case ESP_RST_WDT:       return "wdt";
    case ESP_RST_DEEPSLEEP: return "deep_sleep";
    case ESP_RST_BROWNOUT:  return "brownout";
    case ESP_RST_SDIO:      return "sdio";
    default:                return "unknown";
  }
}

inline bool diagIsCrashReset(esp_reset_reason_t r) {
  return (r == ESP_RST_PANIC || r == ESP_RST_INT_WDT || r == ESP_RST_TASK_WDT ||
          r == ESP_RST_WDT || r == ESP_RST_BROWNOUT);
}

inline const char* diagEventTypeName(uint8_t t) {
  switch (t) {
    case DIAG_EVT_BOOT:    return "boot";
    case DIAG_EVT_WIFI:    return "wifi";
    case DIAG_EVT_MQTT:    return "mqtt";
    case DIAG_EVT_BLE:     return "ble";
    case DIAG_EVT_ESPNOW:  return "espnow";
    case DIAG_EVT_OTA:     return "ota";
    case DIAG_EVT_MEM:     return "memory";
    case DIAG_EVT_PERF:    return "perf";
    case DIAG_EVT_DISPLAY: return "display";
    case DIAG_EVT_POWER:   return "power";
    default:               return "other";
  }
}

inline const char* diagWifiReasonText(uint8_t r) {
  switch (r) {
    case 0:   return "none";
    case 1:   return "unspecified";
    case 2:   return "auth_expire";
    case 3:   return "auth_leave";
    case 4:   return "assoc_expire";
    case 5:   return "assoc_toomany";
    case 6:   return "not_authed";
    case 7:   return "not_assoced";
    case 8:   return "assoc_leave";
    case 14:  return "mic_failure";
    case 15:  return "4way_timeout";
    case 23:  return "802_1x_auth_failed";
    case 200: return "beacon_timeout";
    case 201: return "no_ap_found";
    case 202: return "auth_fail";
    case 203: return "assoc_fail";
    case 204: return "handshake_timeout";
    case 205: return "connection_fail";
    case 206: return "ap_tsf_reset";
    default:  return "wifi_reason";
  }
}

// ─── Push Event into RTC Ring Buffer ──────────────────────
inline void diagLogEvent(uint8_t type, uint8_t level, const char* msg) {
  if (!msg) return;
  time_t nowSec = time(nullptr);
  uint32_t epoch = (nowSec > NTP_MIN_VALID_EPOCH) ? (uint32_t)nowSec : 0UL;
  uint32_t upMs = (uint32_t)(esp_timer_get_time() / 1000ULL);

  portENTER_CRITICAL(&diagMux);
  if (diagRtc.magic != DIAG_RTC_MAGIC) {
    memset(&diagRtc, 0, sizeof(diagRtc));
    diagRtc.magic = DIAG_RTC_MAGIC;
    diagRtc.bootCount = 1;
  }
  DiagEventEntry& e = diagRtc.entries[diagRtc.head];
  diagRtc.seqCounter++;
  e.seq = diagRtc.seqCounter;
  e.bootNum = diagRtc.bootCount;
  e.uptimeMs = upMs;
  e.epoch = epoch;
  e.type = type;
  e.level = level;
  strncpy(e.msg, msg, sizeof(e.msg) - 1);
  e.msg[sizeof(e.msg) - 1] = '\0';

  diagRtc.head = (diagRtc.head + 1) % DIAG_EVENT_CAP;
  if (diagRtc.count < DIAG_EVENT_CAP) diagRtc.count++;
  diagRtc.lastSeenClock = diagCurrentClockSec();
  diagRtc.crc32 = diagRtcExpectedCrc();
  portEXIT_CRITICAL(&diagMux);
}

inline void diagLogEventf(uint8_t type, uint8_t level, const char* fmt, ...) {
  char buf[34];
  va_list ap;
  va_start(ap, fmt);
  vsnprintf(buf, sizeof(buf), fmt, ap);
  va_end(ap);
  diagLogEvent(type, level, buf);
}

inline uint16_t diagGetResetsLastHour() {
  uint32_t nowClk = diagCurrentClockSec();
  uint16_t cnt = 0;
  portENTER_CRITICAL(&diagMux);
  uint8_t n = diagRtc.recentBootCount;
  if (n > DIAG_RECENT_BOOT_CAP) n = DIAG_RECENT_BOOT_CAP;
  for (uint8_t i = 0; i < n; i++) {
    uint32_t bt = diagRtc.recentBootClocks[i];
    if (bt > 0 && nowClk >= bt && (nowClk - bt) <= 3600UL) {
      cnt++;
    }
  }
  portEXIT_CRITICAL(&diagMux);
  return cnt;
}

inline uint16_t diagGetBrownoutsLastHour() {
  uint32_t nowClk = diagCurrentClockSec();
  uint16_t cnt = 0;
  portENTER_CRITICAL(&diagMux);
  uint8_t n = diagRtc.recentBrownoutCount;
  if (n > DIAG_RECENT_BOOT_CAP) n = DIAG_RECENT_BOOT_CAP;
  for (uint8_t i = 0; i < n; i++) {
    uint32_t bt = diagRtc.recentBrownoutClocks[i];
    if (bt > 0 && nowClk >= bt && (nowClk - bt) <= 3600UL) {
      cnt++;
    }
  }
  portEXIT_CRITICAL(&diagMux);
  return cnt;
}

inline bool diagIsPowerStableForNvs() {
  if (diagBrownoutThisBoot != 0 && millis() < 5000UL) {
    return false;
  }
  return true;
}

inline uint32_t diagGetTotalResets() { return diagTotalResets; }
inline uint16_t diagGetCrashStreak() { return diagCrashStreak; }
inline const char* diagGetResetReasonKey() { return diagResetReasonKey(diagResetReason); }

// ─── Serial Ring Buffer (8 KB DRAM or 32 KB PSRAM) ────────
#define DIAG_EARLY_LOG_BYTES   1024
#define DIAG_DRAM_LOG_BYTES    8192
#define DIAG_PSRAM_LOG_BYTES   32768

inline uint8_t  diagEarlyLogBuf[DIAG_EARLY_LOG_BYTES];
inline uint8_t* diagLogBuf = diagEarlyLogBuf;
inline size_t   diagLogCap = DIAG_EARLY_LOG_BYTES;
inline bool     diagLogIsPsram = false;
inline bool     diagLogHeapOwned = false;
inline uint64_t diagLogTotalBytes = 0;

inline void _diagAppendLogBytes(const uint8_t* data, size_t len) {
  if (!data || len == 0) return;
  portENTER_CRITICAL(&diagMux);
  if (diagLogBuf != nullptr && diagLogCap > 0) {
    if (len >= diagLogCap) {
      data += (len - diagLogCap);
      len = diagLogCap;
    }
    size_t pos = (size_t)(diagLogTotalBytes % diagLogCap);
    size_t first = diagLogCap - pos;
    if (first > len) first = len;
    memcpy(diagLogBuf + pos, data, first);
    if (len > first) {
      memcpy(diagLogBuf, data + first, len - first);
    }
    diagLogTotalBytes += len;
  }
  portEXIT_CRITICAL(&diagMux);
}

// Capture reference to genuine Serial (HWCDC / USBCDC / HardwareSerial) BEFORE macro override
inline decltype(::Serial)& diagRawSerial = ::Serial;

class DiagSerialClass : public Print {
public:
  template<typename... Args>
  void begin(Args&&... args) {
    diagRawSerial.begin(std::forward<Args>(args)...);
  }
  void end() { diagRawSerial.end(); }
  auto setRxBufferSize(size_t sz) -> decltype(diagRawSerial.setRxBufferSize(sz)) {
    return diagRawSerial.setRxBufferSize(sz);
  }
  int available() { return diagRawSerial.available(); }
  int read() { return diagRawSerial.read(); }
  int peek() { return diagRawSerial.peek(); }
  void flush() { diagRawSerial.flush(); }
  operator bool() { return (bool)diagRawSerial; }

  using Print::write;
  size_t write(uint8_t b) override {
    _diagAppendLogBytes(&b, 1);
    return diagRawSerial.write(b);
  }

  size_t write(const uint8_t* buffer, size_t size) override {
    if (buffer && size > 0) {
      _diagAppendLogBytes(buffer, size);
    }
    return diagRawSerial.write(buffer, size);
  }
};

inline DiagSerialClass DiagSerial;

// Snapshot lines from ring buffer since `sinceOffset` (bounded to maxChunkBytes per HTTP response)
inline size_t diagReadLogChunk(
  uint64_t sinceOffset,
  uint64_t& outNextSince,
  uint64_t& outOldestAvail,
  bool& outDropped,
  String& outLinesBuf,
  size_t maxChunkBytes = 4096
) {
  outDropped = false;
  outLinesBuf = "";

  // Temporary stack copy under critical section
  uint8_t* tmp = (uint8_t*)malloc(maxChunkBytes + 1);
  if (!tmp) {
    outNextSince = sinceOffset;
    outOldestAvail = sinceOffset;
    return 0;
  }

  size_t copied = 0;
  uint64_t startOff = 0;
  uint64_t totalNow = 0;

  portENTER_CRITICAL(&diagMux);
  totalNow = diagLogTotalBytes;
  uint64_t oldest = (totalNow > diagLogCap) ? (totalNow - diagLogCap) : 0ULL;
  outOldestAvail = oldest;

  if (sinceOffset > totalNow) {
    // Device rebooted since client cursor
    sinceOffset = oldest;
    outDropped = (oldest > 0);
  } else if (sinceOffset < oldest) {
    sinceOffset = oldest;
    outDropped = true;
  }

  // On initial fetch (since=0) if buffer is big, start from tail maxChunkBytes so UI stays snappy
  if (sinceOffset == 0 && totalNow > maxChunkBytes) {
    sinceOffset = totalNow - maxChunkBytes;
  }

  startOff = sinceOffset;
  uint64_t avail = totalNow - startOff;
  if (avail > maxChunkBytes) avail = maxChunkBytes;

  if (avail > 0 && diagLogBuf != nullptr && diagLogCap > 0) {
    size_t pos = (size_t)(startOff % diagLogCap);
    size_t first = diagLogCap - pos;
    if (first > (size_t)avail) first = (size_t)avail;
    memcpy(tmp, diagLogBuf + pos, first);
    if ((size_t)avail > first) {
      memcpy(tmp + first, diagLogBuf, (size_t)avail - first);
    }
    copied = (size_t)avail;
  }
  portEXIT_CRITICAL(&diagMux);

  tmp[copied] = '\0';
  if (copied == 0) {
    free(tmp);
    outNextSince = startOff;
    return 0;
  }

  // If we jumped into the middle of the buffer, skip partial leading line
  size_t startIdx = 0;
  if (startOff > 0 && (outDropped || sinceOffset > 0)) {
    // Find first newline ONLY if startOff was clamped/tailed mid-stream
    // Note: if client uses returned nextSince (which ends on '\n'), next fetch already aligns at line start!
    if (outDropped || (totalNow > maxChunkBytes && startOff == totalNow - maxChunkBytes)) {
      for (size_t i = 0; i < copied; i++) {
        if (tmp[i] == '\n') {
          startIdx = i + 1;
          break;
        }
      }
    }
  }

  // Trim trailing incomplete line ONLY if more data may still be printing right now
  size_t endIdx = copied;
  if (copied == maxChunkBytes || (startOff + copied) < totalNow) {
    for (size_t i = copied; i > startIdx; i--) {
      if (tmp[i - 1] == '\n') {
        endIdx = i;
        break;
      }
    }
  } else {
    // Even at tail, prefer ending on last '\n' unless buffer has no '\n' at all
    for (size_t i = copied; i > startIdx; i--) {
      if (tmp[i - 1] == '\n') {
        endIdx = i;
        break;
      }
    }
    // Wait briefly if partial line has no '\n' yet: hold cursor before partial fragment
    if (endIdx == copied && copied > 0 && tmp[copied - 1] != '\n') {
      endIdx = startIdx;
    }
  }

  if (endIdx > startIdx) {
    outLinesBuf.reserve(endIdx - startIdx + 1);
    for (size_t i = startIdx; i < endIdx; i++) {
      char c = (char)tmp[i];
      if (c == '\r') continue;
      outLinesBuf += c;
    }
  }
  outNextSince = startOff + endIdx;
  free(tmp);
  return endIdx - startIdx;
}

// ─── Early Init (top of setup(), BEFORE Serial.begin) ─────
inline void diagInitEarly() {
  diagResetReason = esp_reset_reason();
  diagBrownoutThisBoot = (diagResetReason == ESP_RST_BROWNOUT) ? 1 : 0;

  bool valid = (diagRtc.magic == DIAG_RTC_MAGIC) && (diagRtcExpectedCrc() == diagRtc.crc32);
  if (valid) {
    diagRtcPrevValid = true;
    diagRtc.bootCount++;
    uint32_t prevClk = diagRtc.lastSeenClock;
    time_t nowEpoch = time(nullptr);
    if (nowEpoch > NTP_MIN_VALID_EPOCH) {
      diagRtc.currentBootStartClock = (uint32_t)nowEpoch;
    } else {
      diagRtc.currentBootStartClock = (prevClk > 0) ? (prevClk + 1UL) : 1UL;
    }
    diagRtc.lastSeenClock = diagRtc.currentBootStartClock;
    if (diagBrownoutThisBoot) diagRtc.brownoutSeen = 1;
  } else {
    diagRtcPrevValid = false;
    memset(&diagRtc, 0, sizeof(diagRtc));
    diagRtc.magic = DIAG_RTC_MAGIC;
    diagRtc.bootCount = 1;
    diagRtc.currentBootStartClock = 1;
    diagRtc.lastSeenClock = 1;
    diagRtc.brownoutSeen = diagBrownoutThisBoot;
  }

  diagRtc.recentBootClocks[diagRtc.recentBootHead] = diagRtc.currentBootStartClock;
  diagRtc.recentBootHead = (diagRtc.recentBootHead + 1) % DIAG_RECENT_BOOT_CAP;
  if (diagRtc.recentBootCount < DIAG_RECENT_BOOT_CAP) diagRtc.recentBootCount++;
  if (diagBrownoutThisBoot) {
    diagRtc.recentBrownoutClocks[diagRtc.recentBrownoutHead] = diagRtc.currentBootStartClock;
    diagRtc.recentBrownoutHead = (diagRtc.recentBrownoutHead + 1) % DIAG_RECENT_BOOT_CAP;
    if (diagRtc.recentBrownoutCount < DIAG_RECENT_BOOT_CAP) diagRtc.recentBrownoutCount++;
  }
  diagRtc.crc32 = diagRtcExpectedCrc();

  // Persist lifetime reset counter & consecutive crash streak
  Preferences p;
  if (p.begin("diag_cfg", false)) {
    diagTotalResets = p.getULong("resets_tot", 0) + 1UL;
    p.putULong("resets_tot", diagTotalResets);

    diagCrashStreak = p.getUShort("crash_strk", 0);
    if (diagIsCrashReset(diagResetReason)) {
      diagCrashStreak++;
      p.putUShort("crash_strk", diagCrashStreak);
    } else if (diagResetReason == ESP_RST_SW) {
      diagCrashStreak = 0;
      p.putUShort("crash_strk", 0);
    }
    p.end();
  }

  uint8_t lvl = diagIsCrashReset(diagResetReason) ? DIAG_LVL_ERR : DIAG_LVL_INFO;
  diagLogEventf(DIAG_EVT_BOOT, lvl, "Boot #%lu: %s (%d)",
                (unsigned long)diagRtc.bootCount,
                diagResetReasonKey(diagResetReason),
                (int)diagResetReason);
  if (diagResetReason == ESP_RST_BROWNOUT) {
    diagLogEvent(DIAG_EVT_POWER, DIAG_LVL_ERR, "BROWNOUT: brownout reset");
  }
}

// ─── Upgrade Serial Log Ring Buffer after psramInit() ─────
inline void diagInitAfterPsram() {
  size_t targetCap = DIAG_DRAM_LOG_BYTES;
  uint8_t* newBuf = nullptr;
  bool isPs = false;

#ifndef BOARD_C3
  if (psramFound()) {
    newBuf = (uint8_t*)ps_malloc(DIAG_PSRAM_LOG_BYTES);
    if (newBuf != nullptr) {
      targetCap = DIAG_PSRAM_LOG_BYTES;
      isPs = true;
    }
  }
#endif

  if (newBuf == nullptr) {
    newBuf = (uint8_t*)malloc(DIAG_DRAM_LOG_BYTES);
    targetCap = DIAG_DRAM_LOG_BYTES;
    isPs = false;
  }

  if (newBuf != nullptr) {
    memset(newBuf, 0, targetCap);
    portENTER_CRITICAL(&diagMux);
    size_t existing = (size_t)min((uint64_t)diagLogCap, diagLogTotalBytes);
    if (existing > 0 && diagLogBuf != nullptr) {
      uint64_t startOff = diagLogTotalBytes - existing;
      size_t pos = (size_t)(startOff % diagLogCap);
      size_t first = diagLogCap - pos;
      if (first > existing) first = existing;
      memcpy(newBuf, diagLogBuf + pos, first);
      if (existing > first) {
        memcpy(newBuf + first, diagLogBuf, existing - first);
      }
      diagLogTotalBytes = existing;
    } else {
      diagLogTotalBytes = 0;
    }
    diagLogBuf = newBuf;
    diagLogCap = targetCap;
    diagLogIsPsram = isPs;
    diagLogHeapOwned = true;
    portEXIT_CRITICAL(&diagMux);
  }

  // Persistent Wi-Fi diagnostic listener (safe: flags processed in diagTick)
  WiFi.onEvent([](WiFiEvent_t event, WiFiEventInfo_t info) {
    if (event == ARDUINO_EVENT_WIFI_STA_CONNECTED) {
      diagWifiPendingConnected = true;
      diagWifiPendingEvt = true;
    } else if (event == ARDUINO_EVENT_WIFI_STA_DISCONNECTED) {
      uint8_t r = info.wifi_sta_disconnected.reason;
      diagWifiLastDiscReason = r;
      if (diagWifiWasConnected) {
        diagWifiReconnectCount++;
      }
      diagWifiWasConnected = false;
      diagWifiPendingConnected = false;
      diagWifiPendingReason = r;
      diagWifiPendingEvt = true;
    } else if (event == ARDUINO_EVENT_WIFI_STA_GOT_IP) {
      if (diagWifiWasConnected) {
        // already marked
      }
      diagWifiWasConnected = true;
    }
  });
}

// ─── Loop Timing Hooks ────────────────────────────────────
inline void diagLoopStart() {
  diagLoopIterStartUs = (uint32_t)esp_timer_get_time();
}

inline void diagLoopEnd() {
  uint32_t nowUs = (uint32_t)esp_timer_get_time();
  uint32_t durUs = nowUs - diagLoopIterStartUs;
  diagLastLoopUs = durUs;

  uint32_t sec = (uint32_t)(nowUs / 1000000ULL);
  DiagLoopBucket& b = diagLoopBuckets[sec % 60U];
  if (b.sec != sec) {
    b.sec = sec;
    b.sumUs = durUs;
    b.count = 1;
    b.maxUs = durUs;
  } else {
    b.sumUs += durUs;
    b.count++;
    if (durUs > b.maxUs) b.maxUs = durUs;
  }

  if (durUs > 500000UL) {
    diagLongLoopCount++;
    if (durUs > 1000000UL) {
      unsigned long nowMs = millis();
      if (diagLastLongLoopEvtMs == 0 || (nowMs - diagLastLongLoopEvtMs >= 30000UL)) {
        diagLastLongLoopEvtMs = nowMs;
        diagLogEventf(DIAG_EVT_PERF, DIAG_LVL_WARN, "Long loop: %lu ms", (unsigned long)(durUs / 1000UL));
      }
    }
  }
}

inline void diagGetLoopStats60s(float& outAvgMs, float& outMaxMs) {
  uint32_t curSec = (uint32_t)(esp_timer_get_time() / 1000000ULL);
  uint64_t sumUs = 0;
  uint32_t cnt = 0;
  uint32_t maxUs = 0;
  for (int i = 0; i < 60; i++) {
    const DiagLoopBucket& b = diagLoopBuckets[i];
    if (b.count > 0 && curSec >= b.sec && (curSec - b.sec) < 60UL) {
      sumUs += b.sumUs;
      cnt += b.count;
      if (b.maxUs > maxUs) maxUs = b.maxUs;
    }
  }
  outAvgMs = (cnt > 0) ? ((float)sumUs / (float)cnt / 1000.0f) : 0.0f;
  outMaxMs = (float)maxUs / 1000.0f;
}

// ─── Periodic Housekeeping in loop() (1s cadence) ──────────
inline void diagTick() {
  static unsigned long lastTickMs = 0;
  static unsigned long lastClockSaveMs = 0;
  unsigned long nowMs = millis();

  // Process deferred Wi-Fi event safely in loop()
  if (diagWifiPendingEvt) {
    diagWifiPendingEvt = false;
    bool conn = diagWifiPendingConnected;
    uint8_t reason = diagWifiPendingReason;
    if (conn) {
      if (!diagWifiWasConnected) {
        diagWifiWasConnected = true;
      }
      diagLogEvent(DIAG_EVT_WIFI, DIAG_LVL_INFO, "STA connected");
    } else {
      bool isNewReason = (reason != diagLastWifiDiscLoggedReason);
      if (reason != 8 && (isNewReason || diagLastWifiDiscEvtMs == 0 || (nowMs - diagLastWifiDiscEvtMs >= 60000UL))) {
        diagLastWifiDiscEvtMs = nowMs;
        diagLastWifiDiscLoggedReason = reason;
        diagLogEventf(DIAG_EVT_WIFI, DIAG_LVL_WARN, "STA disc (%u: %s)", (unsigned)reason, diagWifiReasonText(reason));
      }
    }
  }

  // Process deferred ESP-NOW error flag safely in loop()
  if (diagEspnowErrPending) {
    diagEspnowErrPending = false;
    if (diagLastEspnowEvtMs == 0 || (nowMs - diagLastEspnowEvtMs >= 30000UL)) {
      diagLastEspnowEvtMs = nowMs;
      diagLogEventf(DIAG_EVT_ESPNOW, DIAG_LVL_WARN, "TX error (%s)",
                    diagEspnowErrKind == 1 ? "submit_fail" : "send_fail");
    }
  }

  if (nowMs - lastTickMs < 1000UL) return;
  lastTickMs = nowMs;

  // Low internal heap check (< 20 KB)
  uint32_t intFree = (uint32_t)heap_caps_get_free_size(MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT);
  if (intFree < 20480UL) {
    if (diagLastLowHeapEvtMs == 0 || (nowMs - diagLastLowHeapEvtMs >= 60000UL)) {
      diagLastLowHeapEvtMs = nowMs;
      diagLogEventf(DIAG_EVT_MEM, DIAG_LVL_ERR, "Low heap: %lu KB", (unsigned long)(intFree / 1024UL));
    }
  }

  // Clear consecutive crash streak once healthy for >= 60s
  if (!diagCrashStreakCleared && diagCrashStreak > 0 && nowMs >= 60000UL) {
    diagCrashStreakCleared = true;
    diagCrashStreak = 0;
    Preferences p;
    if (p.begin("diag_cfg", false)) {
      p.putUShort("crash_strk", 0);
      p.end();
    }
  }

  // Flush deferred NVS backup once power is stable (>=5s after brownout)
  if (diagNvsBackupDirty && diagBackupFlushFn != nullptr && diagIsPowerStableForNvs()) {
    if (diagBackupFlushFn()) {
      diagNvsBackupDirty = false;
    }
  }

  // Periodically keep RTC clock fresh (every 10s) for accurate last-hour reset count across sudden crashes
  if (nowMs - lastClockSaveMs >= 10000UL) {
    lastClockSaveMs = nowMs;
    portENTER_CRITICAL(&diagMux);
    diagRtc.lastSeenClock = diagCurrentClockSec();
    diagRtc.crc32 = diagRtcExpectedCrc();
    portEXIT_CRITICAL(&diagMux);
  }
}

// Redirect all firmware Serial calls through DiagSerial
#define Serial DiagSerial
