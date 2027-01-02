// display.h — Runtime-Configurable LovyanGFX ST7789 240x320 Display + Safe Mode + Single-Language UI
#pragma once

#include <WiFi.h>
#include <Preferences.h>
#include <driver/gpio.h>
#include "GLOBAL_STATE.h"

// ─── Always-Compiled Display Config, Validation & Safe Mode ─
inline bool hwDisplaySupported() {
#ifdef NO_DISPLAY
  return false;
#else
  return true;
#endif
}

inline void loadDisplayConfig() {
#ifdef BOARD_C3
  displayConfig = { false, 4, 6, -1, 5, 7, 10, -1, 0, true, 0, false };
#else
  displayConfig = { false, 13, 12, -1, 10, 9, 11, -1, 0, true, 0, false };
#endif

  Preferences p;
  if (p.begin("disp_cfg", true)) {
    displayConfig.enabled  = p.getBool("enabled", false);
    displayConfig.sclk     = p.getChar("sclk", displayConfig.sclk);
    displayConfig.mosi     = p.getChar("mosi", displayConfig.mosi);
    displayConfig.miso     = p.getChar("miso", displayConfig.miso);
    displayConfig.dc       = p.getChar("dc", displayConfig.dc);
    displayConfig.cs       = p.getChar("cs", displayConfig.cs);
    displayConfig.rst      = p.getChar("rst", displayConfig.rst);
    displayConfig.bl       = p.getChar("bl", displayConfig.bl);
    displayConfig.rot      = p.getUChar("rot", 0) & 0x03;
    displayConfig.invert   = p.getBool("inv", true);
    displayConfig.bootFail = p.getUChar("boot_fail", 0);
    displayConfig.safeWarn = p.getBool("safe_warn", false);
    p.end();
  }
  displaySafeDisabled = displayConfig.safeWarn;
  Serial.printf("[DisplayCfg] enabled=%d safeWarn=%d bootFail=%u SCLK=%d MOSI=%d MISO=%d DC=%d CS=%d RST=%d BL=%d\n",
                displayConfig.enabled ? 1 : 0, displayConfig.safeWarn ? 1 : 0, displayConfig.bootFail,
                displayConfig.sclk, displayConfig.mosi, displayConfig.miso,
                displayConfig.dc, displayConfig.cs, displayConfig.rst, displayConfig.bl);
}

inline bool saveDisplayConfig(const DisplayConfig& cfg) {
  Preferences p;
  if (!p.begin("disp_cfg", false)) {
    Serial.println("[DisplayCfg] Failed to open NVS disp_cfg");
    return false;
  }
  p.putBool("enabled", cfg.enabled);
  p.putChar("sclk", cfg.sclk);
  p.putChar("mosi", cfg.mosi);
  p.putChar("miso", cfg.miso);
  p.putChar("dc", cfg.dc);
  p.putChar("cs", cfg.cs);
  p.putChar("rst", cfg.rst);
  p.putChar("bl", cfg.bl);
  p.putUChar("rot", cfg.rot & 0x03);
  p.putBool("inv", cfg.invert);
  p.putUChar("boot_fail", 0);
  p.putBool("safe_warn", false);
  p.end();

  displayConfig = cfg;
  displayConfig.rot = cfg.rot & 0x03;
  displayConfig.bootFail = 0;
  displayConfig.safeWarn = false;
  displaySafeDisabled = false;
  saveBackupSettingsToNvs();
  return true;
}

inline void markDisplayBootStable() {
  static bool stabilityMarked = false;
  if (stabilityMarked) return;
  if (millis() < 20000UL) return;
  stabilityMarked = true;
  if (displayConfig.bootFail != 0) {
    Preferences p;
    if (p.begin("disp_cfg", false)) {
      p.putUChar("boot_fail", 0);
      p.end();
    }
    displayConfig.bootFail = 0;
    Serial.println("[DisplayCfg] System stable >=20s: cleared boot_fail counter");
  }
}

inline bool _isForbiddenDisplayPin(int8_t pin, const char* label, bool allowInputOnly, String& outError) {
  char buf[160];
  if (pin == -1) return false;
  if (pin < 0 || !GPIO_IS_VALID_GPIO((gpio_num_t)pin) ||
      (!allowInputOnly && !GPIO_IS_VALID_OUTPUT_GPIO((gpio_num_t)pin))) {
    snprintf(buf, sizeof(buf), STR_ERR_PIN_INVALID_FMT, (int)pin, label);
    outError = String(buf);
    return true;
  }
#ifdef BOARD_C3
  if (pin == 18 || pin == 19) {
    snprintf(buf, sizeof(buf), STR_ERR_PIN_USB_FMT, (int)pin, label);
    outError = String(buf);
    return true;
  }
  if (pin >= 11 && pin <= 17) {
    snprintf(buf, sizeof(buf), STR_ERR_PIN_FLASH_FMT, (int)pin, label);
    outError = String(buf);
    return true;
  }
  if (pin == 2 || pin == 8 || pin == 9) {
    snprintf(buf, sizeof(buf), STR_ERR_PIN_STRAP_FMT, (int)pin, label);
    outError = String(buf);
    return true;
  }
#else
  if (pin == 19 || pin == 20) {
    snprintf(buf, sizeof(buf), STR_ERR_PIN_USB_FMT, (int)pin, label);
    outError = String(buf);
    return true;
  }
  if (pin >= 26 && pin <= 37) {
    snprintf(buf, sizeof(buf), STR_ERR_PIN_FLASH_FMT, (int)pin, label);
    outError = String(buf);
    return true;
  }
  if (pin == 0 || pin == 3 || pin == 45 || pin == 46) {
    snprintf(buf, sizeof(buf), STR_ERR_PIN_STRAP_FMT, (int)pin, label);
    outError = String(buf);
    return true;
  }
  if (pin == 48) {
    snprintf(buf, sizeof(buf), STR_ERR_PIN_OCCUPIED_FMT, (int)pin, label);
    outError = String(buf);
    return true;
  }
#endif
  return false;
}

inline bool validateDisplayPins(const DisplayConfig& cfg, String& outError) {
  outError = "";
  const char* names[7] = { "SCLK", "MOSI", "MISO", "DC", "CS", "RST", "BL" };
  int8_t pins[7] = { cfg.sclk, cfg.mosi, cfg.miso, cfg.dc, cfg.cs, cfg.rst, cfg.bl };
  bool required[7] = { true, true, false, true, true, false, false };
  bool inputOnlyAllowed[7] = { false, false, true, false, false, false, false };

  char buf[160];
  for (int i = 0; i < 7; i++) {
    if (cfg.enabled && required[i] && pins[i] < 0) {
      snprintf(buf, sizeof(buf), STR_ERR_PIN_REQUIRED_FMT, names[i]);
      outError = String(buf);
      return false;
    }
    if (_isForbiddenDisplayPin(pins[i], names[i], inputOnlyAllowed[i], outError)) {
      return false;
    }
  }

  for (int i = 0; i < 7; i++) {
    if (pins[i] < 0) continue;
    for (int j = i + 1; j < 7; j++) {
      if (pins[j] < 0) continue;
      if (pins[i] == pins[j]) {
        snprintf(buf, sizeof(buf), STR_ERR_PIN_DUP_FMT, (int)pins[i], names[i], names[j]);
        outError = String(buf);
        return false;
      }
    }
  }

  return true;
}

#ifdef NO_DISPLAY

// ─── NO_DISPLAY Stubs ─────────────────────────────────────
inline bool initDisplay() {
  displayDetected = false;
  displayActive = false;
  diagDisplayReason = "no_display_build";
  return false;
}

inline void handleDisplay() {}
inline void nextDisplayPage() {}

inline void nextHubNode() {
  selectedHubNode = (selectedHubNode % MESH_MAX_NODES) + 1;
}

inline void selectHubNode(uint8_t id) {
  if (id >= 1 && id <= MESH_MAX_NODES) selectedHubNode = id;
}

inline void setDisplayBrightness(uint8_t) {}
inline void setDisplayPower(bool) { displayActive = false; }
inline void setPageInterval(uint32_t) {}
inline void otaUpdateStart() {}
inline void otaUpdateProgress(int) {}
inline void otaUpdateComplete() {}
inline void displayResetCountdown(int) {}
inline void displayResetCancel() {}
inline void displayResettingNotice() {}

#else

#include "lgfx_config.h"
#include "espnow_mesh.h"

#if defined(FW_LANG_EN)
  #define UI_FONT_SM (&fonts::Font2)
  #define UI_FONT_MD (&fonts::Font2)
  typedef const lgfx::IFont* UiFontPtr;
#else
  #pragma push_macro("Serial")
  #undef Serial
  #include <utils.h>
  #include <fonts/segoeuiUkr8.h>
  #include <fonts/segoeuibUkr12.h>
  #pragma pop_macro("Serial")
  #define UI_FONT_SM (&segoeuiUkr8)
  #define UI_FONT_MD (&segoeuibUkr12)
  typedef const GFXfont* UiFontPtr;
#endif

// ─── Color Palette (RGB565 matching web dashboard) ────
static constexpr uint16_t _rgb565(uint8_t r, uint8_t g, uint8_t b) {
  return (uint16_t)(((r & 0xF8) << 8) | ((g & 0xFC) << 3) | (b >> 3));
}

#define COLOR_BG        _rgb565(5, 11, 26)
#define COLOR_CARD      _rgb565(13, 24, 48)
#define COLOR_CARD_HI   _rgb565(19, 35, 69)
#define COLOR_BORDER    _rgb565(28, 43, 74)
#define COLOR_TEXT      _rgb565(230, 237, 247)
#define COLOR_MUTED     _rgb565(141, 162, 189)
#define COLOR_OFFLINE   _rgb565(71, 85, 105)
#define COLOR_ACC       _rgb565(34, 211, 238)
#define COLOR_GREEN     _rgb565(52, 211, 153)
#define COLOR_YELLOW    _rgb565(251, 191, 36)
#define COLOR_RED       _rgb565(248, 113, 113)
#define COLOR_VIOLET    _rgb565(167, 139, 250)
#define COLOR_BLUE      _rgb565(56, 189, 248)

// ─── Dimensions & Slices ──────────────────────────────
#define SCRW            240
#define SCRH            320
#define SPRITE_H        80       // 80px DMA sprite (38.4 KB)

// ─── Dynamic LovyanGFX Instance & Sprite (nullptr when disabled) ─
static LGFX*        _tft      = nullptr;
static LGFX_Sprite* _spr      = nullptr;

// ─── State ────────────────────────────────────────────
static uint8_t   _pg        = 0;
static uint8_t   _PG_CNT    = 3;
static uint32_t  _pgTimer   = 0;
static uint32_t  _PG_MS     = 7000;
static uint32_t  _drawTimer = 0;
static uint32_t  _DRAW_MS   = 1000;
static uint8_t   _brt       = 220;
static bool      _inited    = false;
static bool      _sprOk     = false;
static bool      _resetOverlayActive = false;
static int       _lastResetCountdownSec = -1;

// ─── Value & Color Helpers ────────────────────────────
static inline float _clampVal(float v, float lo, float hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

static inline uint16_t _socColor(uint8_t s) {
  if (s <= 15) return COLOR_RED;
  if (s <= 30) return COLOR_YELLOW;
  return COLOR_GREEN;
}

static inline uint16_t _tempColor(float t) {
  if (t > 50.0f) return COLOR_RED;
  if (t > 40.0f) return COLOR_YELLOW;
  if (t <  5.0f) return COLOR_BLUE;
  return COLOR_GREEN;
}

static float _getMaxTemp(const float* temps, uint8_t count) {
  if (temps == nullptr || count == 0) return 0.0f;
  uint8_t n = (count <= 6) ? count : 6;
  float mx = -99.0f;
  bool found = false;
  for (uint8_t i = 0; i < n; i++) {
    float t = temps[i];
    if (t > -60.0f && t < 140.0f) {
      if (!found || t > mx) {
        mx = t;
        found = true;
      }
    }
  }
  return found ? mx : 0.0f;
}

static void _formatTempRangeStr(const float* temps, uint8_t count, char* out, size_t len, uint16_t* outColor) {
  if (!out || len == 0) return;
  if (temps == nullptr || count == 0) {
    snprintf(out, len, "T: --");
    if (outColor) *outColor = COLOR_MUTED;
    return;
  }
  uint8_t n = (count <= 6) ? count : 6;
  float mn = 999.0f, mx = -999.0f;
  uint8_t validCnt = 0;
  bool hasOpen = false, hasShort = false;
  for (uint8_t i = 0; i < n; i++) {
    float t = temps[i];
    if (t <= -900.0f) { hasOpen = true; continue; }
    if (t <= -800.0f) { hasShort = true; continue; }
    if (t > -100.0f && t < 140.0f) {
      if (t < mn) mn = t;
      if (t > mx) mx = t;
      validCnt++;
    }
  }
  if (validCnt == 0) {
    if (hasOpen) {
      snprintf(out, len, "%s", STR_TEMP_OPEN_SHORT);
      if (outColor) *outColor = COLOR_RED;
    } else if (hasShort) {
      snprintf(out, len, "%s", STR_TEMP_SHORT_SHORT);
      if (outColor) *outColor = COLOR_RED;
    } else {
      snprintf(out, len, "T: --");
      if (outColor) *outColor = COLOR_MUTED;
    }
    return;
  }
  int mnI = (int)lroundf(mn);
  int mxI = (int)lroundf(mx);
  if (mnI == mxI) {
#if defined(FW_LANG_EN)
    snprintf(out, len, "T: %dC (%u)", mxI, (unsigned)n);
#else
    snprintf(out, len, "T: %d°C (%u)", mxI, (unsigned)n);
#endif
  } else {
#if defined(FW_LANG_EN)
    snprintf(out, len, "T: %d-%dC (%u)", mnI, mxI, (unsigned)n);
#else
    snprintf(out, len, "T: %d-%d°C (%u)", mnI, mxI, (unsigned)n);
#endif
  }
  if (outColor) *outColor = (hasOpen || hasShort) ? COLOR_RED : _tempColor(mx);
}

static inline uint16_t _cellDevColor(float diffMv) {
  if (diffMv > 80.0f) return COLOR_RED;
  if (diffMv > 40.0f) return COLOR_YELLOW;
  if (diffMv > 15.0f) return COLOR_ACC;
  return COLOR_GREEN;
}

static void _beginSlice() {
  if (!_sprOk || !_spr) return;
  _spr->fillRect(0, 0, SCRW, SPRITE_H, COLOR_BG);
}

static void _pushSlice(uint8_t sliceIdx) {
  if (!_sprOk || !_spr) return;
  _spr->pushSprite(0, sliceIdx * SPRITE_H);
}

#if !defined(FW_LANG_EN)
// Ukrainian Font Wrapper (Ukr_GFX_fonts, zero heap)
static void _encodeUa(const char* src, char* dst, size_t dstSize) {
  if (!dst || dstSize == 0) return;
  if (!src) {
    dst[0] = '\0';
    return;
  }
  size_t out = 0;
  size_t i = 0;
  while (src[i] && out < dstSize - 1) {
    uint8_t first = (uint8_t)src[i++];
    if ((first & 0x80) == 0) {
      dst[out++] = (first >= 0x20 && first <= 0x7E) ? (char)first : '?';
      continue;
    }
    if ((first & 0xE0) == 0xC0) {
      if (!src[i]) {
        dst[out++] = '?';
        break;
      }
      uint8_t second = (uint8_t)src[i++];
      if (first == 208) {
        uint8_t n = second;
        switch (second) {
          case 129: n = 192; break;
          case 132: n = 194; break;
          case 134: n = 196; break;
          case 135: n = 198; break;
        }
        dst[out++] = (char)n;
      } else if (first == 209) {
        uint8_t n = second;
        switch (second) {
          case 145: n = 193; break;
          case 148: n = 195; break;
          case 150: n = 197; break;
          case 151: n = 199; break;
        }
        dst[out++] = (char)n;
      } else if (first == 210) {
        if (second == 144) dst[out++] = (char)200;
        else if (second == 145) dst[out++] = (char)201;
        else dst[out++] = '?';
      } else if (first == 194 && second == 176) {
        dst[out++] = (char)0xCC;
      } else if (first == 202 && second == 188) {
        dst[out++] = '\'';
      } else {
        dst[out++] = '?';
      }
      continue;
    }
    if ((first & 0xF0) == 0xE0) {
      uint8_t b2 = src[i] ? (uint8_t)src[i++] : 0;
      uint8_t b3 = (b2 && src[i]) ? (uint8_t)src[i++] : 0;
      if (first == 0xE2 && b2 == 0x80 && (b3 == 0x98 || b3 == 0x99)) {
        dst[out++] = '\'';
      } else if (first == 0xE2 && b2 == 0x80 && (b3 == 0x93 || b3 == 0x94)) {
        dst[out++] = '-';
      } else if (first == 0xE2 && b2 == 0x82 && b3 == 0xB4) {
        dst[out++] = (char)0xCA;
      } else {
        dst[out++] = '?';
      }
      continue;
    }
    if ((first & 0xF8) == 0xF0) {
      if (src[i]) i++;
      if (src[i]) i++;
      if (src[i]) i++;
      dst[out++] = '?';
      continue;
    }
    dst[out++] = '?';
  }
  dst[out] = '\0';
}
#endif

static inline void _encodeUiText(const char* src, char* dst, size_t dstSize) {
#if !defined(FW_LANG_EN)
  _encodeUa(src, dst, dstSize);
#else
  if (!dst || dstSize == 0) return;
  size_t out = 0;
  size_t i = 0;
  if (src) {
    while (src[i] && out < dstSize - 1) {
      uint8_t c = (uint8_t)src[i++];
      if (c >= 0x20 && c <= 0x7E) {
        dst[out++] = (char)c;
      } else if ((c & 0xE0) == 0xC0) {
        if (src[i]) i++;
        dst[out++] = '?';
      } else if ((c & 0xF0) == 0xE0) {
        if (src[i]) i++;
        if (src[i]) i++;
        dst[out++] = '?';
      } else if ((c & 0xF8) == 0xF0) {
        if (src[i]) i++;
        if (src[i]) i++;
        if (src[i]) i++;
        dst[out++] = '?';
      } else {
        dst[out++] = '?';
      }
    }
  }
  dst[out] = '\0';
#endif
}

static inline void _drawTextUi(lgfx::LGFXBase& target, UiFontPtr font,
                               int16_t x, int16_t y, const char* text,
                               uint16_t color, uint8_t datum = TL_DATUM) {
  char enc[128];
  _encodeUiText(text, enc, sizeof(enc));
  target.setFont(font);
  target.setTextDatum(datum);
  target.setTextColor(color);
  target.drawString(enc, x, y);
}

static inline void _sprTextUi(int16_t yOff, int16_t x, int16_t screenY,
                              const char* text, uint16_t color,
                              uint8_t datum = TL_DATUM,
                              UiFontPtr font = UI_FONT_SM) {
  if (!_spr) return;
  int16_t ly = screenY + yOff;
  if (ly < -36 || ly > SPRITE_H + 36) return;
  _drawTextUi(*_spr, font, x, ly, text, color, datum);
}

static inline void _sprTextAscii(int16_t yOff, int16_t x, int16_t screenY,
                                 const char* text, uint16_t color,
                                 uint8_t datum = TL_DATUM,
                                 const lgfx::IFont* font = &fonts::Font2) {
  if (!_spr) return;
  int16_t ly = screenY + yOff;
  if (ly < -36 || ly > SPRITE_H + 36) return;
  _spr->setFont(font);
  _spr->setTextDatum(datum);
  _spr->setTextColor(color);
  _spr->drawString(text ? text : "", x, ly);
}

// ─── Formatting Helpers (stack buffers only) ──────────
static void _formatWatts(float watts, char* buf, size_t len) {
  long w = (long)roundf(watts);
  if (w == 0) {
    snprintf(buf, len, "0 W");
    return;
  }
  char sign = (w > 0) ? '+' : '-';
  long aw = labs(w);
  if (aw >= 1000) {
    snprintf(buf, len, "%c%ld %03ld W", sign, aw / 1000, aw % 1000);
  } else {
    snprintf(buf, len, "%c%ld W", sign, aw);
  }
}

static void _formatRuntime(float remAh, float nomAh, float curr, char* buf, size_t len) {
  if (curr < -0.15f && remAh > 0.05f) {
    float hrs = remAh / fabsf(curr);
    uint32_t mins = (uint32_t)roundf(hrs * 60.0f);
    if (mins >= 6000) {
      snprintf(buf, len, "%s", STR_FMT_ETA_GT99);
    } else if (mins >= 60) {
      snprintf(buf, len, STR_FMT_ETA_HM, (unsigned long)(mins / 60), (unsigned long)(mins % 60));
    } else {
      snprintf(buf, len, STR_FMT_ETA_M, (unsigned long)(mins > 0 ? mins : 1));
    }
  } else if (curr > 0.15f && nomAh > remAh + 0.05f) {
    float hrs = ((nomAh - remAh) / curr) * 1.05f;
    uint32_t mins = (uint32_t)roundf(hrs * 60.0f);
    if (mins >= 6000) {
      snprintf(buf, len, "%s", STR_FMT_ETA_CHG_GT99);
    } else if (mins >= 60) {
      snprintf(buf, len, STR_FMT_ETA_CHG_HM, (unsigned long)(mins / 60), (unsigned long)(mins % 60));
    } else {
      snprintf(buf, len, STR_FMT_ETA_CHG_M, (unsigned long)(mins > 0 ? mins : 1));
    }
  } else if (nomAh > 0.0f) {
    snprintf(buf, len, "%.0f / %.0f Ah", remAh, nomAh);
  } else {
    snprintf(buf, len, "%s", STR_FMT_WAITING_DATA);
  }
}

// ─── Slice-Aware Vector Primitives ────────────────────
static void _drawCard(int16_t yOff, int16_t x, int16_t y, int16_t w, int16_t h,
                      uint16_t fillCol, uint16_t borderCol, uint8_t r = 6) {
  int16_t ly = y + yOff;
  if (ly + h < 0 || ly >= SPRITE_H) return;
  _spr->fillRoundRect(x, ly, w, h, r, fillCol);
  _spr->drawRoundRect(x, ly, w, h, r, borderCol);
}

static void _drawDashedRect(int16_t yOff, int16_t x, int16_t y, int16_t w, int16_t h,
                            uint16_t fillCol, uint16_t borderCol) {
  int16_t ly = y + yOff;
  if (ly + h < 0 || ly >= SPRITE_H) return;
  _spr->fillRoundRect(x, ly, w, h, 4, fillCol);
  for (int16_t px = x + 3; px < x + w - 3; px += 6) {
    int16_t seg = (px + 3 <= x + w - 3) ? 3 : (x + w - 3 - px);
    if (seg > 0) {
      _spr->drawFastHLine(px, ly, seg, borderCol);
      _spr->drawFastHLine(px, ly + h - 1, seg, borderCol);
    }
  }
  for (int16_t py = ly + 3; py < ly + h - 3; py += 6) {
    int16_t seg = (py + 3 <= ly + h - 3) ? 3 : (ly + h - 3 - py);
    if (seg > 0) {
      _spr->drawFastVLine(x, py, seg, borderCol);
      _spr->drawFastVLine(x + w - 1, py, seg, borderCol);
    }
  }
}

static void _drawBattery(int16_t yOff, int16_t x, int16_t y, int16_t w, int16_t h,
                         uint8_t soc, uint16_t fillCol, uint16_t borderCol,
                         bool selected, bool offline, bool fault,
                         bool bigPct, const char* bottomLabel = nullptr) {
  int16_t ly = y + yOff;
  int16_t totalH = h + (bottomLabel ? 12 : 0);
  if (ly + totalH < -4 || ly >= SPRITE_H + 4) return;

  if (selected) {
    _spr->drawRoundRect(x - 2, ly - 2, w + 4, h + 4, 5, COLOR_ACC);
  }

  int16_t capH = 3;
  int16_t capW = w / 2;
  if (capW < 10) capW = 10;
  int16_t capX = x + (w - capW) / 2;
  _spr->fillRect(capX, ly, capW, capH, borderCol);

  int16_t bodyY = ly + capH;
  int16_t bodyH = h - capH;
  _spr->fillRoundRect(x, bodyY, w, bodyH, 4, selected ? COLOR_CARD_HI : COLOR_BG);
  _spr->drawRoundRect(x, bodyY, w, bodyH, 4, borderCol);

  if (offline) {
    _spr->drawLine(x + 6, bodyY + 6, x + w - 7, bodyY + bodyH - 7, COLOR_OFFLINE);
    _spr->drawLine(x + w - 7, bodyY + 6, x + 6, bodyY + bodyH - 7, COLOR_OFFLINE);
  } else {
    int16_t inX = x + 3;
    int16_t inW = w - 6;
    int16_t maxFillH = bodyH - 6;
    int16_t fillH = (int16_t)(maxFillH * _clampVal(soc / 100.0f, 0.0f, 1.0f));
    if (soc > 0 && fillH < 3) fillH = 3;
    if (fillH > 0) {
      int16_t fy = bodyY + 3 + (maxFillH - fillH);
      _spr->fillRoundRect(inX, fy, inW, fillH, 2, fillCol);
    }

    char pctBuf[8];
    snprintf(pctBuf, sizeof(pctBuf), "%d%%", soc);
    const lgfx::IFont* pf = bigPct ? (const lgfx::IFont*)&fonts::Font2 : (const lgfx::IFont*)&fonts::Font0;
    int16_t cy = bodyY + bodyH / 2;
    _spr->setFont(pf);
    _spr->setTextDatum(MC_DATUM);
    _spr->setTextColor(COLOR_BG);
    _spr->drawString(pctBuf, x + w / 2 + 1, cy + 1);
    _spr->setTextColor(COLOR_TEXT);
    _spr->drawString(pctBuf, x + w / 2, cy);

    if (fault) {
      _spr->fillCircle(x + w - 6, bodyY + 6, 4, COLOR_RED);
      _spr->setFont(&fonts::Font0);
      _spr->setTextDatum(MC_DATUM);
      _spr->setTextColor(COLOR_BG);
      _spr->drawString("!", x + w - 6, bodyY + 6);
    }
  }

  if (bottomLabel) {
    _spr->setFont(&fonts::Font0);
    _spr->setTextDatum(TC_DATUM);
    _spr->setTextColor(selected ? COLOR_ACC : (offline ? COLOR_MUTED : COLOR_TEXT));
    _spr->drawString(bottomLabel, x + w / 2, ly + h + 2);
  }
}

static void _drawArrow(int16_t yOff, int16_t x1, int16_t x2, int16_t y, int8_t dir, uint16_t color) {
  int16_t ly = y + yOff;
  if (ly < -8 || ly >= SPRITE_H + 8) return;
  if (dir == 0) {
    for (int16_t px = x1; px <= x2 - 3; px += 5) {
      _spr->drawFastHLine(px, ly, 2, COLOR_OFFLINE);
    }
    return;
  }
  _spr->drawFastHLine(x1, ly, x2 - x1 + 1, color);
  _spr->drawFastHLine(x1, ly + 1, x2 - x1 + 1, color);
  if (dir > 0) {
    _spr->fillTriangle(x2, ly, x2 - 5, ly - 4, x2 - 5, ly + 5, color);
  } else {
    _spr->fillTriangle(x1, ly, x1 + 5, ly - 4, x1 + 5, ly + 5, color);
  }
}

static void _drawHouseIcon(int16_t yOff, int16_t x, int16_t y, int16_t w, int16_t h,
                           uint16_t strokeCol, uint16_t accentCol) {
  int16_t ly = y + yOff;
  if (ly + h < 0 || ly >= SPRITE_H) return;
  int16_t midX = x + w / 2;
  int16_t roofY = ly + h * 42 / 100;
  _spr->drawLine(midX, ly + 2, x + 1, roofY, strokeCol);
  _spr->drawLine(midX, ly + 2, x + w - 2, roofY, strokeCol);
  _spr->drawLine(midX, ly + 3, x + 2, roofY, strokeCol);
  _spr->drawLine(midX, ly + 3, x + w - 3, roofY, strokeCol);

  int16_t wallX = x + 5;
  int16_t wallW = w - 10;
  int16_t wallH = ly + h - roofY - 2;
  _spr->drawRect(wallX, roofY, wallW, wallH, strokeCol);

  int16_t winW = wallW / 3;
  if (winW < 6) winW = 6;
  _spr->fillRect(midX - winW / 2, roofY + 5, winW, winW, accentCol);
}

static void _drawThermometerIcon(int16_t yOff, int16_t x, int16_t y, uint16_t color) {
  int16_t ly = y + yOff;
  if (ly + 14 < 0 || ly >= SPRITE_H) return;
  _spr->drawRoundRect(x + 2, ly, 4, 10, 2, COLOR_MUTED);
  _spr->fillCircle(x + 4, ly + 11, 3, color);
  _spr->drawFastVLine(x + 4, ly + 3, 7, color);
}

static void _drawCheckIcon(int16_t yOff, int16_t x, int16_t y, uint16_t color) {
  int16_t ly = y + yOff;
  if (ly + 10 < 0 || ly >= SPRITE_H) return;
  _spr->drawLine(x, ly + 5, x + 3, ly + 8, color);
  _spr->drawLine(x + 3, ly + 8, x + 8, ly + 1, color);
  _spr->drawLine(x, ly + 6, x + 3, ly + 9, color);
  _spr->drawLine(x + 3, ly + 9, x + 8, ly + 2, color);
}

static void _drawCrossIcon(int16_t yOff, int16_t x, int16_t y, uint16_t color) {
  int16_t ly = y + yOff;
  if (ly + 10 < 0 || ly >= SPRITE_H) return;
  _spr->drawLine(x, ly + 1, x + 7, ly + 8, color);
  _spr->drawLine(x + 7, ly + 1, x, ly + 8, color);
  _spr->drawLine(x + 1, ly + 1, x + 8, ly + 8, color);
  _spr->drawLine(x + 8, ly + 1, x + 1, ly + 8, color);
}

static void _drawAlertIcon(int16_t yOff, int16_t x, int16_t y, uint16_t color) {
  int16_t ly = y + yOff;
  if (ly + 12 < 0 || ly >= SPRITE_H) return;
  _spr->fillTriangle(x + 5, ly, x, ly + 10, x + 10, ly + 10, color);
  _spr->drawFastVLine(x + 5, ly + 3, 4, COLOR_BG);
  _spr->drawPixel(x + 5, ly + 8, COLOR_BG);
}

static void _drawPageDots(int16_t yOff, uint8_t activePage, uint8_t totalPages,
                          int16_t rightX, int16_t centerY) {
  int16_t ly = centerY + yOff;
  if (ly < -6 || ly >= SPRITE_H + 6) return;
  for (uint8_t i = 0; i < totalPages; i++) {
    int16_t cx = rightX - (int16_t)(totalPages - 1 - i) * 10 - 3;
    if (i == activePage) {
      _spr->fillCircle(cx, ly, 3, COLOR_ACC);
    } else {
      _spr->drawCircle(cx, ly, 3, COLOR_MUTED);
    }
  }
}

static void _drawTopBarBase(int16_t yOff, const char* title) {
  if (yOff > 0 || yOff + 24 < 0) return;
  _spr->fillRect(0, yOff, SCRW, 24, COLOR_CARD);
  _spr->drawFastHLine(0, 23 + yOff, SCRW, COLOR_BORDER);
  _sprTextUi(yOff, 6, 12, title, COLOR_ACC, ML_DATUM, UI_FONT_MD);
}

static uint16_t _loadBarColor(uint8_t loadState, float absCurr, uint16_t limitA) {
  if (loadState >= 2) return COLOR_RED;
  if (loadState == 1) return COLOR_YELLOW;
  if (limitA == 0) return COLOR_MUTED;
  float pct = (absCurr / (float)limitA) * 100.0f;
  if (pct > 95.0f) return COLOR_RED;
  if (pct > 80.0f) return COLOR_YELLOW;
  return COLOR_GREEN;
}

static void _drawLoadBar(int16_t yOff, int16_t x, int16_t y, int16_t w, int16_t h,
                         float absCurr, uint16_t limitA, uint8_t loadState) {
  int16_t ly = y + yOff;
  if (ly + h < 0 || ly >= SPRITE_H) return;
  _spr->fillRoundRect(x, ly, w, h, h > 3 ? 2 : 1, COLOR_BG);
  if (limitA == 0) return;
  float ratio = _clampVal(absCurr / (float)limitA, 0.0f, 1.0f);
  int16_t fw = (int16_t)(w * ratio);
  if (absCurr > 0.05f && fw < 2) fw = 2;
  if (fw > 0) {
    _spr->fillRoundRect(x, ly, fw, h, h > 3 ? 2 : 1, _loadBarColor(loadState, absCurr, limitA));
  }
}

static inline int16_t _uiTextWidth(const char* text, UiFontPtr font) {
  if (!_spr || !text || !text[0]) return 0;
  char enc[128];
  _encodeUiText(text, enc, sizeof(enc));
  _spr->setFont(font);
  return (int16_t)_spr->textWidth(enc);
}

static inline int16_t _uiFontHeight(UiFontPtr font) {
  if (!_spr) return 14;
  _spr->setFont(font);
  int16_t h = (int16_t)_spr->fontHeight();
  return h > 0 ? h : 14;
}

static inline int16_t _asciiTextWidth(const char* text, const lgfx::IFont* font) {
  if (!_spr || !text || !text[0]) return 0;
  _spr->setFont(font);
  return (int16_t)_spr->textWidth(text);
}

static void _utf8TruncateChars(const char* src, size_t maxChars, char* out, size_t outSize) {
  if (!out || outSize == 0) return;
  out[0] = '\0';
  if (!src) return;
  size_t si = 0, oi = 0, chars = 0;
  while (src[si] != '\0' && chars < maxChars) {
    uint8_t b = (uint8_t)src[si];
    size_t seq = 1;
    if ((b & 0xE0) == 0xC0) seq = 2;
    else if ((b & 0xF0) == 0xE0) seq = 3;
    else if ((b & 0xF8) == 0xF0) seq = 4;
    if (oi + seq >= outSize) break;
    bool ok = true;
    for (size_t k = 0; k < seq; k++) {
      if (src[si + k] == '\0') { ok = false; break; }
    }
    if (!ok) break;
    for (size_t k = 0; k < seq; k++) out[oi++] = src[si++];
    chars++;
  }
  out[oi] = '\0';
}

static void _utf8TruncateWidth(const char* src, UiFontPtr font, int16_t maxWidthPx,
                              char* out, size_t outSize) {
  if (!out || outSize == 0) return;
  out[0] = '\0';
  if (!src || !src[0]) return;
  if (!_spr || maxWidthPx <= 0) {
    _utf8TruncateChars(src, outSize > 1 ? outSize - 1 : 0, out, outSize);
    return;
  }

  size_t srcLen = strlen(src);
  size_t copyLen = srcLen < outSize - 1 ? srcLen : outSize - 1;
  memcpy(out, src, copyLen);
  out[copyLen] = '\0';
  // Ensure we did not cut mid UTF-8 sequence
  while (copyLen > 0 && ((uint8_t)out[copyLen - 1] & 0xC0) == 0x80) copyLen--;
  if (copyLen > 0 && ((uint8_t)out[copyLen - 1] & 0x80) != 0) {
    uint8_t lead = (uint8_t)out[copyLen - 1];
    size_t seq = ((lead & 0xE0) == 0xC0) ? 2 : ((lead & 0xF0) == 0xE0) ? 3 : ((lead & 0xF8) == 0xF0) ? 4 : 1;
    if (copyLen - 1 + seq > srcLen) copyLen--;
  }
  out[copyLen] = '\0';

  if (_uiTextWidth(out, font) <= maxWidthPx && copyLen == srcLen) {
    return;
  }

  size_t offsets[128];
  size_t charCnt = 0;
  size_t si = 0;
  while (src[si] != '\0' && charCnt < 127) {
    uint8_t b = (uint8_t)src[si];
    size_t seq = 1;
    if ((b & 0xE0) == 0xC0) seq = 2;
    else if ((b & 0xF0) == 0xE0) seq = 3;
    else if ((b & 0xF8) == 0xF0) seq = 4;
    bool ok = true;
    for (size_t k = 0; k < seq; k++) {
      if (src[si + k] == '\0') { ok = false; break; }
    }
    if (!ok) break;
    offsets[charCnt++] = si;
    si += seq;
  }
  offsets[charCnt] = si;

  size_t bestBytes = 0;
  for (size_t c = charCnt; c > 0; c--) {
    size_t bytes = offsets[c];
    if (bytes + 4 >= outSize) continue;
    memcpy(out, src, bytes);
    if (c < charCnt) {
      out[bytes] = '.';
      out[bytes + 1] = '.';
      out[bytes + 2] = '.';
      out[bytes + 3] = '\0';
    } else {
      out[bytes] = '\0';
    }
    if (_uiTextWidth(out, font) <= maxWidthPx) {
      bestBytes = bytes;
      if (c == charCnt) return;
      return;
    }
  }
  (void)bestBytes;
  out[0] = '\0';
}

static uint8_t _wrapTwoLinesUi(const char* src, UiFontPtr font, int16_t maxWidthPx,
                               char* line1, size_t l1Sz, char* line2, size_t l2Sz) {
  if (line1 && l1Sz > 0) line1[0] = '\0';
  if (line2 && l2Sz > 0) line2[0] = '\0';
  if (!src || !src[0] || !line1 || l1Sz == 0) return 0;

  if (!_spr || maxWidthPx <= 0 || _uiTextWidth(src, font) <= maxWidthPx) {
    _utf8TruncateWidth(src, font, maxWidthPx, line1, l1Sz);
    return 1;
  }

  size_t offsets[128];
  size_t charCnt = 0;
  size_t si = 0;
  while (src[si] != '\0' && charCnt < 127) {
    uint8_t b = (uint8_t)src[si];
    size_t seq = 1;
    if ((b & 0xE0) == 0xC0) seq = 2;
    else if ((b & 0xF0) == 0xE0) seq = 3;
    else if ((b & 0xF8) == 0xF0) seq = 4;
    bool ok = true;
    for (size_t k = 0; k < seq; k++) {
      if (src[si + k] == '\0') { ok = false; break; }
    }
    if (!ok) break;
    offsets[charCnt++] = si;
    si += seq;
  }
  offsets[charCnt] = si;

  size_t splitBytes = 0;
  size_t lastSpaceBytes = 0;
  char tmp[128];
  for (size_t c = 1; c <= charCnt; c++) {
    size_t b = offsets[c];
    if (b >= sizeof(tmp) || b >= l1Sz) break;
    memcpy(tmp, src, b);
    tmp[b] = '\0';
    if (_uiTextWidth(tmp, font) > maxWidthPx) break;
    splitBytes = b;
    if (c < charCnt && (src[b] == ' ' || src[b] == ',')) {
      lastSpaceBytes = b + ((src[b] == ',') ? 1 : 0);
    }
  }

  size_t cut = (lastSpaceBytes > 0) ? lastSpaceBytes : splitBytes;
  if (cut == 0 && charCnt > 0) cut = offsets[1];
  if (cut >= l1Sz) cut = l1Sz - 1;
  memcpy(line1, src, cut);
  line1[cut] = '\0';
  while (cut > 0 && line1[cut - 1] == ' ') line1[--cut] = '\0';

  const char* rest = src + ((lastSpaceBytes > 0) ? lastSpaceBytes : splitBytes);
  while (*rest == ' ') rest++;
  if (*rest != '\0' && line2 && l2Sz > 0) {
    _utf8TruncateWidth(rest, font, maxWidthPx, line2, l2Sz);
    if (line2[0] != '\0') return 2;
  }
  return 1;
}

static uint8_t _drawWrappedUiText(int16_t yOff, int16_t x, int16_t screenY,
                                  const char* text, uint16_t color,
                                  uint8_t datum, UiFontPtr font,
                                  int16_t maxWidthPx, int16_t lineGap = 1) {
  char l1[96], l2[96];
  uint8_t lines = _wrapTwoLinesUi(text, font, maxWidthPx, l1, sizeof(l1), l2, sizeof(l2));
  if (lines >= 1 && l1[0] != '\0') {
    _sprTextUi(yOff, x, screenY, l1, color, datum, font);
  }
  if (lines >= 2 && l2[0] != '\0') {
    int16_t fh = _uiFontHeight(font);
    _sprTextUi(yOff, x, screenY + fh + lineGap, l2, color, datum, font);
  }
  return lines;
}

static void _formatProtectionWords(uint16_t ps, char* out, size_t outSize) {
  if (!out || outSize == 0) return;
  out[0] = '\0';
  if (ps == 0) return;

  const char* names[13] = {
    STR_DISP_PROT_BIT0,  STR_DISP_PROT_BIT1,  STR_DISP_PROT_BIT2,  STR_DISP_PROT_BIT3,
    STR_DISP_PROT_BIT4,  STR_DISP_PROT_BIT5,  STR_DISP_PROT_BIT6,  STR_DISP_PROT_BIT7,
    STR_DISP_PROT_BIT8,  STR_DISP_PROT_BIT9,  STR_DISP_PROT_BIT10, STR_DISP_PROT_BIT11,
    STR_DISP_PROT_BIT12
  };

  size_t pos = 0;
  for (uint8_t bit = 0; bit < 13; bit++) {
    if ((ps & (1U << bit)) == 0) continue;
    const char* part = names[bit];
    size_t plen = strlen(part);
    if (pos > 0) {
      if (pos + 2 >= outSize) break;
      out[pos++] = ',';
      out[pos++] = ' ';
    }
    if (pos + plen >= outSize) {
      size_t rem = outSize - pos - 1;
      if (rem > 0) {
        memcpy(out + pos, part, rem);
        pos += rem;
      }
      break;
    }
    memcpy(out + pos, part, plen);
    pos += plen;
  }
  out[pos] = '\0';

  if (pos == 0) {
    snprintf(out, outSize, STR_DISP_PROT_FALLBACK_FMT, ps);
  }
}

#if defined(FW_ROLE_NODE)
// ═══════════════════════════════════════════════════════
//  1. ROLE_BMS_NODE (supports up to 3 concurrent BMS slots)
// ═══════════════════════════════════════════════════════

static uint8_t _nodeActiveSlotPos = 0;

static uint8_t _collectNodeActiveSlots(uint8_t outSlots[MAX_LOCAL_BMS]) {
  uint8_t cnt = 0;
  for (uint8_t i = 0; i < MAX_LOCAL_BMS; i++) {
    if (bmsSlots[i].mac.length() > 0 || bmsSlots[i].connected || bmsSlots[i].virtualNodeId >= 2) {
      outSlots[cnt++] = i;
    }
  }
  if (cnt == 0) {
    outSlots[0] = 0;
    return 1;
  }
  return cnt;
}

static uint8_t _getCurrentNodeDisplaySlot() {
  uint8_t active[MAX_LOCAL_BMS];
  uint8_t cnt = _collectNodeActiveSlots(active);
  return active[_nodeActiveSlotPos % cnt];
}

static void _renderNodeDashboard() {
  uint8_t slotIdx = _getCurrentNodeDisplaySlot();
  const BmsSlot& sl = bmsSlots[slotIdx];
  const BMSData& d = sl.data;
  bool conn = sl.connected;

  float volt = conn ? d.totalVoltage : 0.0f;
  float curr = conn ? d.current : 0.0f;
  bool isChg = (curr > 0.15f);
  bool isDsg = (curr < -0.15f);
  float pwr = volt * curr;
  uint8_t soc = conn ? d.soc : 0;

  uint16_t mxMv = 0, mnMv = 9999;
  uint32_t sumMv = 0;
  uint8_t activeCells = 0;
  uint8_t cellCount = d.cellCount > 0 ? d.cellCount : 16;
  if (cellCount > 24) cellCount = 24;
  for (uint8_t i = 0; i < cellCount; i++) {
    uint16_t mv = (uint16_t)(d.cellVoltages[i] * 1000.0f);
    if (mv > 0) {
      if (mv > mxMv) mxMv = mv;
      if (mv < mnMv) mnMv = mv;
      sumMv += mv;
      activeCells++;
    }
  }
  uint16_t deltaMv = (mxMv >= mnMv && mnMv < 9999) ? (mxMv - mnMv) : 0;
  float meanV = activeCells > 0 ? ((float)sumMv / activeCells / 1000.0f) : 0.0f;

  uint8_t activeList[MAX_LOCAL_BMS];
  uint8_t activeCnt = _collectNodeActiveSlots(activeList);
  uint8_t activePos = (_nodeActiveSlotPos % activeCnt) + 1;
  char badgeBuf[16];
  snprintf(badgeBuf, sizeof(badgeBuf), STR_FMT_NODE_SLOT_BADGE, (int)activePos, (int)activeCnt);

  char hdrBuf[28];
  if (sl.virtualNodeId >= 2) {
    snprintf(hdrBuf, sizeof(hdrBuf), STR_HDR_NODE_SLOT_FMT, (int)(slotIdx + 1), (int)sl.virtualNodeId);
  } else {
    snprintf(hdrBuf, sizeof(hdrBuf), STR_HDR_NODE_SLOT_OFF_FMT, (int)(slotIdx + 1));
  }

  const char* stateStr = isChg ? STR_STATE_CHARGE : isDsg ? STR_STATE_DISCHARGE : STR_STATE_IDLE;
  int16_t stateW = _uiTextWidth(stateStr, UI_FONT_SM);
  int16_t nameMaxW = (SCRW - 14) - stateW - 6 - 64;
  if (nameMaxW < 36) nameMaxW = 36;
  String dispName = getBatteryDisplayName(
      (uint8_t)(sl.virtualNodeId >= 2 ? sl.virtualNodeId : nodeId),
      sl.name.length() > 0 ? sl.name.c_str() : nodeName.c_str(),
      sl.bmsName.c_str());
  char shortName[48];
  _utf8TruncateWidth(dispName.c_str(), UI_FONT_SM, nameMaxW, shortName, sizeof(shortName));
  char shortBms[48];
  _utf8TruncateWidth(sl.bmsName.c_str(), UI_FONT_SM, SCRW - 14 - 64, shortBms, sizeof(shortBms));
  bool hasBmsSub = (shortBms[0] != '\0' && strcmp(shortBms, shortName) != 0);
  int16_t fhSm = _uiFontHeight(UI_FONT_SM);
  int16_t nameY = 33;
  int16_t bmsY = nameY + fhSm + 1;
  int16_t voltY = hasBmsSub ? (bmsY + fhSm + 1) : (nameY + fhSm + 3);
  if (voltY > 64) voltY = 64;
  int16_t ahY = voltY + 23;
  if (ahY > 88) ahY = 88;

  char socVoltBuf[16];
  snprintf(socVoltBuf, sizeof(socVoltBuf), "%.2f V", volt);

  char ahBuf[28];
  snprintf(ahBuf, sizeof(ahBuf), "%.1f / %.0f Ah", d.capacityRemaining, d.capacityTotal);

  char currBuf[24];
  if (sl.limitA > 0 && conn) {
    snprintf(currBuf, sizeof(currBuf), STR_FMT_CURR_LIMIT, fabsf(curr), (unsigned)sl.limitA);
  } else {
    snprintf(currBuf, sizeof(currBuf), "%+.1f A", curr);
  }

  char pwrBuf[20];
  _formatWatts(pwr, pwrBuf, sizeof(pwrBuf));

  char dvBuf[40];
  snprintf(dvBuf, sizeof(dvBuf), STR_FMT_DV_CYCLES, deltaMv, d.cycleCount);

  bool chgOn = (d.fetStatus & 0x01) != 0;
  bool dsgOn = (d.fetStatus & 0x02) != 0;
  uint16_t ps = d.protectionStatus;

  char tRangeStr[28];
  uint16_t tRangeCol = COLOR_MUTED;
  _formatTempRangeStr(conn ? d.temperatures : nullptr, conn ? d.tempSensorCount : 0,
                      tRangeStr, sizeof(tRangeStr), &tRangeCol);

  char chBuf[24];
  snprintf(chBuf, sizeof(chBuf), "ESP-NOW ch%d", hubChannel);

  for (uint8_t s = 0; s < 4; s++) {
    int16_t yOff = -(int16_t)(s * SPRITE_H);
    _beginSlice();

    if (s == 0) {
      _drawTopBarBase(yOff, hdrBuf);
      _sprTextUi(yOff, SCRW - 44, 12, badgeBuf, COLOR_ACC, MR_DATUM, UI_FONT_SM);
      _spr->fillCircle(SCRW - 34, 12, 3, wifiConnected ? COLOR_GREEN : COLOR_OFFLINE);
      _sprTextAscii(yOff, SCRW - 25, 12, "W", COLOR_MUTED, ML_DATUM, &fonts::Font0);
      _spr->fillCircle(SCRW - 14, 12, 3, conn ? COLOR_GREEN : COLOR_RED);
      _sprTextAscii(yOff, SCRW - 6, 12, "B", COLOR_MUTED, ML_DATUM, &fonts::Font0);
    }

    _drawCard(yOff, 6, 28, SCRW - 12, 78, COLOR_CARD, COLOR_BORDER, 8);
    uint16_t socCol = conn ? _socColor(soc) : COLOR_OFFLINE;
    _drawBattery(yOff, 14, 36, 40, 62, soc, socCol, socCol, false, !conn, ps != 0, false);

    _sprTextUi(yOff, 64, nameY, shortName, COLOR_TEXT, TL_DATUM, UI_FONT_SM);
    _sprTextUi(yOff, SCRW - 14, nameY, stateStr,
               isChg ? COLOR_GREEN : isDsg ? COLOR_YELLOW : COLOR_MUTED,
               TR_DATUM, UI_FONT_SM);
    if (hasBmsSub) {
      _sprTextUi(yOff, 64, bmsY, shortBms, COLOR_MUTED, TL_DATUM, UI_FONT_SM);
    }

    _sprTextAscii(yOff, 64, voltY, socVoltBuf, COLOR_TEXT, TL_DATUM, &fonts::Font4);
    _sprTextAscii(yOff, 64, ahY, ahBuf, COLOR_MUTED, TL_DATUM, &fonts::Font2);

    _drawCard(yOff, 6, 112, SCRW - 12, 70, COLOR_CARD, COLOR_BORDER, 8);
    _sprTextUi(yOff, 14, 117, STR_LBL_CURRENT, COLOR_MUTED, TL_DATUM, UI_FONT_SM);
    _sprTextUi(yOff, SCRW - 14, 117, STR_LBL_POWER, COLOR_MUTED, TR_DATUM, UI_FONT_SM);

    uint16_t curCol = (sl.limitA > 0 && conn)
                        ? _loadBarColor(sl.loadState, fabsf(curr), sl.limitA)
                        : (isChg ? COLOR_GREEN : isDsg ? COLOR_YELLOW : COLOR_TEXT);
    if (sl.limitA > 0 && conn) {
      _sprTextUi(yOff, 14, 134, currBuf, curCol, TL_DATUM, UI_FONT_MD);
      _drawLoadBar(yOff, 14, 155, SCRW - 28, 6, fabsf(curr), sl.limitA, sl.loadState);
    } else {
      _sprTextAscii(yOff, 14, 134, currBuf, curCol, TL_DATUM, &fonts::Font4);
    }
    _sprTextAscii(yOff, SCRW - 14, 136, pwrBuf, COLOR_ACC, TR_DATUM, &fonts::Font2);
    _sprTextUi(yOff, 14, 166, dvBuf, COLOR_MUTED, TL_DATUM, UI_FONT_SM);

    _drawCard(yOff, 6, 188, SCRW - 12, 64, COLOR_CARD, COLOR_BORDER, 8);
    _drawThermometerIcon(yOff, 13, 193, tRangeCol);
    _sprTextUi(yOff, 26, 194, tRangeStr, tRangeCol, TL_DATUM, UI_FONT_SM);

    _drawCard(yOff, 14, 212, 54, 18, chgOn ? COLOR_CARD_HI : COLOR_BG, chgOn ? COLOR_GREEN : COLOR_BORDER, 4);
    _sprTextAscii(yOff, 41, 221, "CHG", chgOn ? COLOR_GREEN : COLOR_OFFLINE, MC_DATUM, &fonts::Font0);

    _drawCard(yOff, 74, 212, 54, 18, dsgOn ? COLOR_CARD_HI : COLOR_BG, dsgOn ? COLOR_GREEN : COLOR_BORDER, 4);
    _sprTextAscii(yOff, 101, 221, "DSG", dsgOn ? COLOR_GREEN : COLOR_OFFLINE, MC_DATUM, &fonts::Font0);

    if (nodeId == 1 || sl.virtualNodeId == 1) {
      _drawAlertIcon(yOff, 14, 235, COLOR_RED);
      char warnClip[64];
      _utf8TruncateWidth(STR_NODE_ID1_RESERVED_WARN, UI_FONT_SM, SCRW - 36, warnClip, sizeof(warnClip));
      _sprTextUi(yOff, 28, 234, warnClip, COLOR_RED, TL_DATUM, UI_FONT_SM);
    } else if (ps == 0) {
      _drawCheckIcon(yOff, 14, 236, COLOR_GREEN);
      _sprTextUi(yOff, 28, 234, STR_PROT_OK, COLOR_GREEN, TL_DATUM, UI_FONT_SM);
    } else {
      _drawAlertIcon(yOff, 14, 235, COLOR_RED);
      char psFull[128], psClip[96];
      _formatProtectionWords(ps, psFull, sizeof(psFull));
      _utf8TruncateWidth(psFull, UI_FONT_SM, SCRW - 36, psClip, sizeof(psClip));
      _sprTextUi(yOff, 28, 234, psClip, COLOR_RED, TL_DATUM, UI_FONT_SM);
    }

    _drawCard(yOff, 6, 256, SCRW - 12, 42, COLOR_CARD, COLOR_BORDER, 8);
    int16_t numBars = cellCount > 16 ? 16 : cellCount;
    int16_t barW = 10;
    int16_t gap = (SCRW - 28 - (numBars * barW)) / (numBars > 1 ? (numBars - 1) : 1);
    if (gap < 2) gap = 2;
    bool hasCurve = conn && d.socCurveRead && isValidSocCurve(d.socCurveMv);

    if (yOff + 290 >= 0 && yOff + 260 < SPRITE_H) {
      for (uint8_t i = 0; i < numBars; i++) {
        float cv = d.cellVoltages[i];
        int16_t bx = 14 + i * (barW + gap);
        bool isBal = (i < 16) ? (((d.balanceStatus >> i) & 1) != 0) : false;
        _spr->fillRect(bx, 262 + yOff, barW, 22, COLOR_BG);
        if (hasCurve && cv > 0.1f) {
          float cellSoc = computeCellSocFromCurve(cv, d.socCurveMv);
          if (cellSoc >= 0.0f) {
            float pct = _clampVal(cellSoc / 100.0f, 0.0f, 1.0f);
            int16_t bh = (int16_t)lroundf(22.0f * pct);
            if (bh > 0) {
              uint16_t bCol = isBal ? COLOR_YELLOW : _cellDevColor(fabsf(cv - meanV) * 1000.0f);
              _spr->fillRect(bx, 262 + yOff + (22 - bh), barW, bh, bCol);
            }
          }
        }
      }
    }
    char cellLblClip[64];
    _utf8TruncateWidth(hasCurve ? STR_LBL_CELLS_CHARGE : STR_WAIT_EEPROM_BMS, UI_FONT_SM, SCRW - 28, cellLblClip, sizeof(cellLblClip));
    _sprTextUi(yOff, 14, 285, cellLblClip, hasCurve ? COLOR_MUTED : COLOR_YELLOW, TL_DATUM, UI_FONT_SM);

    _sprTextAscii(yOff, 10, 310, chBuf, COLOR_MUTED, ML_DATUM, &fonts::Font0);
    _drawPageDots(yOff, 0, 3, SCRW - 10, 310);

    _pushSlice(s);
  }
}

static void _renderNodeCells() {
  uint8_t slotIdx = _getCurrentNodeDisplaySlot();
  const BmsSlot& sl = bmsSlots[slotIdx];
  const BMSData& d = sl.data;

  uint8_t n = d.cellCount > 0 ? d.cellCount : 16;
  if (n > 24) n = 24;

  float mnV = 99.0f, mxV = 0.0f, sumV = 0.0f;
  uint8_t activeCnt = 0;
  for (uint8_t i = 0; i < n; i++) {
    float v = d.cellVoltages[i];
    if (v > 0.0f) {
      if (v > mxV) mxV = v;
      if (v < mnV) mnV = v;
      sumV += v;
      activeCnt++;
    }
  }
  float meanV = activeCnt > 0 ? (sumV / activeCnt) : 0.0f;
  float deltaMv = (activeCnt > 0 && mxV >= mnV) ? ((mxV - mnV) * 1000.0f) : 0.0f;
  bool hasCurve = sl.connected && d.socCurveRead && isValidSocCurve(d.socCurveMv);

  char hdrBuf[28];
  if (sl.virtualNodeId >= 2) {
    snprintf(hdrBuf, sizeof(hdrBuf), STR_HDR_NODE_SLOT_FMT, (int)(slotIdx + 1), (int)sl.virtualNodeId);
  } else {
    snprintf(hdrBuf, sizeof(hdrBuf), "%s S%d", STR_HDR_CELLS, (int)(slotIdx + 1));
  }
  char dBuf[28];
  snprintf(dBuf, sizeof(dBuf), "%dS | dV: %.0f mV", n, deltaMv);
  char avgBuf[24];
  snprintf(avgBuf, sizeof(avgBuf), STR_FMT_AVG_V, meanV);

  uint8_t shownCells = n > 16 ? 16 : n;

  uint8_t activeList[MAX_LOCAL_BMS];
  uint8_t slotCnt = _collectNodeActiveSlots(activeList);
  uint8_t activePos = (_nodeActiveSlotPos % slotCnt) + 1;
  char badgeBuf[16];
  snprintf(badgeBuf, sizeof(badgeBuf), STR_FMT_NODE_SLOT_BADGE, (int)activePos, (int)slotCnt);

  for (uint8_t s = 0; s < 4; s++) {
    int16_t yOff = -(int16_t)(s * SPRITE_H);
    _beginSlice();

    if (s == 0) {
      _drawTopBarBase(yOff, hdrBuf);
      _sprTextUi(yOff, SCRW - 8, 12, badgeBuf, COLOR_ACC, MR_DATUM, UI_FONT_SM);
      _sprTextAscii(yOff, SCRW - 42, 12, dBuf,
                    deltaMv > 50.0f ? COLOR_YELLOW : COLOR_MUTED,
                    MR_DATUM, &fonts::Font2);
    }

    for (uint8_t cIdx = 0; cIdx < shownCells; cIdx++) {
      uint8_t row = cIdx / 4;
      uint8_t col = cIdx % 4;
      int16_t cellX = 6 + col * 57;
      int16_t cellY = 28 + row * 68;
      int16_t cellW = 54;
      int16_t cellH = 62;

      if (cellY + cellH + yOff < 0 || cellY + yOff >= SPRITE_H) continue;

      float cv = d.cellVoltages[cIdx];
      bool isBal = (cIdx < 16)
                     ? (((d.balanceStatus >> cIdx) & 1) != 0)
                     : (((d.balanceStatusHigh >> (cIdx - 16)) & 1) != 0);
      float diffMv = (cv > 0.0f && meanV > 0.0f) ? fabsf(cv - meanV) * 1000.0f : 0.0f;
      uint16_t barCol = (cv > 0.0f) ? _cellDevColor(diffMv) : COLOR_OFFLINE;
      uint16_t brdCol = isBal ? COLOR_YELLOW : COLOR_BORDER;

      _drawCard(yOff, cellX, cellY, cellW, cellH, isBal ? COLOR_CARD_HI : COLOR_CARD, brdCol, 6);

      char cName[6];
      snprintf(cName, sizeof(cName), "C%d", cIdx + 1);
      _sprTextAscii(yOff, cellX + 4, cellY + 4, cName,
                    isBal ? COLOR_YELLOW : COLOR_MUTED, TL_DATUM, &fonts::Font0);

      if (isBal) {
        _sprTextAscii(yOff, cellX + cellW - 4, cellY + 4, "B", COLOR_YELLOW, TR_DATUM, &fonts::Font0);
      }

      int16_t barX = cellX + 5;
      int16_t barY = cellY + 18 + yOff;
      int16_t barW = cellW - 10;
      _spr->fillRoundRect(barX, barY, barW, 12, 3, COLOR_BG);
      if (cv > 0.1f && hasCurve) {
        float cellSoc = computeCellSocFromCurve(cv, d.socCurveMv);
        if (cellSoc >= 0.0f) {
          float pct = _clampVal(cellSoc / 100.0f, 0.0f, 1.0f);
          int16_t fillW = (int16_t)lroundf(barW * pct);
          if (fillW > 0) {
            if (fillW < 3) fillW = 3;
            _spr->fillRoundRect(barX, barY, fillW, 12, 3, barCol);
          }
        } else {
          _sprTextAscii(yOff, cellX + cellW / 2, cellY + 24, STR_CELL_WAIT_DASH, COLOR_MUTED, MC_DATUM, &fonts::Font0);
        }
      } else {
        _sprTextAscii(yOff, cellX + cellW / 2, cellY + 24, STR_CELL_WAIT_DASH, COLOR_MUTED, MC_DATUM, &fonts::Font0);
      }

      char vStr[8];
      snprintf(vStr, sizeof(vStr), "%.3f", cv);
      _sprTextAscii(yOff, cellX + cellW / 2, cellY + 46, vStr, COLOR_TEXT, MC_DATUM, &fonts::Font2);
    }

    if (s == 3) {
      if (hasCurve) {
        _sprTextUi(yOff, 10, 310, avgBuf, COLOR_MUTED, ML_DATUM, UI_FONT_SM);
      } else {
        char waitClip[64];
        _utf8TruncateWidth(STR_WAIT_EEPROM_BMS, UI_FONT_SM, SCRW - 58, waitClip, sizeof(waitClip));
        _sprTextUi(yOff, 10, 310, waitClip, COLOR_YELLOW, ML_DATUM, UI_FONT_SM);
      }
      _drawPageDots(yOff, 1, 3, SCRW - 10, 310);
    }

    _pushSlice(s);
  }
}

static void _renderNodeStatus() {
  char wfBuf[48];
  if (wifiConnected) {
    String staIpStr = WiFi.localIP().toString();
    snprintf(wfBuf, sizeof(wfBuf), "STA: %s", safeCStr(staIpStr.c_str(), "0.0.0.0"));
  } else {
    snprintf(wfBuf, sizeof(wfBuf), "%s", STR_STA_DISCONNECTED);
  }

  String apIpStr = WiFi.softAPIP().toString();
  char apBuf[40];
  snprintf(apBuf, sizeof(apBuf), "AP:  %s", safeCStr(apIpStr.c_str(), "192.168.4.1"));

  char slotBufs[MAX_LOCAL_BMS][44];
  uint16_t slotCols[MAX_LOCAL_BMS];
  for (int i = 0; i < MAX_LOCAL_BMS; i++) {
    const BmsSlot& sl = bmsSlots[i];
    if (sl.connected) {
      snprintf(slotBufs[i], sizeof(slotBufs[i]), STR_FMT_SLOT_LINE_ON,
               i + 1, (int)sl.virtualNodeId, (int)sl.data.soc, sl.data.totalVoltage);
      slotCols[i] = COLOR_GREEN;
    } else if (sl.mac.length() > 0 || sl.virtualNodeId >= 2) {
      snprintf(slotBufs[i], sizeof(slotBufs[i]), STR_FMT_SLOT_LINE_DISC,
               i + 1, (int)sl.virtualNodeId);
      slotCols[i] = COLOR_RED;
    } else {
      snprintf(slotBufs[i], sizeof(slotBufs[i]), STR_FMT_SLOT_LINE_OFF, i + 1);
      slotCols[i] = COLOR_MUTED;
    }
  }

  char rBuf[48];
  snprintf(rBuf, sizeof(rBuf), STR_FMT_ROLE_NODE_STATUS, nodeId);

  char chBuf[40];
  snprintf(chBuf, sizeof(chBuf), STR_FMT_CH_TTL, hubChannel);

  bool hubOk = (lastHubHeartbeat > 0) && (millis() - lastHubHeartbeat <= NODE_HUB_LOST_MS);

  char hwBuf[44];
  snprintf(hwBuf, sizeof(hwBuf), "v%s | Heap: %d KB", FW_VERSION, (int)(ESP.getFreeHeap() / 1024));

  char pgBuf[32];
  snprintf(pgBuf, sizeof(pgBuf), STR_FMT_PAGE_OF_3, 3);

  uint8_t activeList[MAX_LOCAL_BMS];
  uint8_t activeCnt = _collectNodeActiveSlots(activeList);
  uint8_t activePos = (_nodeActiveSlotPos % activeCnt) + 1;
  char badgeBuf[16];
  snprintf(badgeBuf, sizeof(badgeBuf), STR_FMT_NODE_SLOT_BADGE, (int)activePos, (int)activeCnt);

  for (uint8_t s = 0; s < 4; s++) {
    int16_t yOff = -(int16_t)(s * SPRITE_H);
    _beginSlice();

    if (s == 0) {
      _drawTopBarBase(yOff, STR_HDR_NODE_STATUS);
      _sprTextUi(yOff, SCRW - 8, 12, badgeBuf, COLOR_ACC, MR_DATUM, UI_FONT_SM);
    }

    char lineClip[64];
    _drawCard(yOff, 6, 28, SCRW - 12, 64, COLOR_CARD, COLOR_BORDER, 8);
    _sprTextUi(yOff, 14, 34, STR_LBL_WIFI_LINK, COLOR_MUTED, TL_DATUM, UI_FONT_SM);
    _utf8TruncateWidth(wfBuf, UI_FONT_SM, SCRW - 28, lineClip, sizeof(lineClip));
    _sprTextUi(yOff, 14, 52, lineClip, wifiConnected ? COLOR_GREEN : COLOR_TEXT, TL_DATUM, UI_FONT_SM);
    _utf8TruncateWidth(apBuf, UI_FONT_SM, SCRW - 28, lineClip, sizeof(lineClip));
    _sprTextUi(yOff, 14, 70, lineClip, COLOR_TEXT, TL_DATUM, UI_FONT_SM);

    _drawCard(yOff, 6, 98, SCRW - 12, 74, COLOR_CARD, COLOR_BORDER, 8);
    _sprTextUi(yOff, 14, 104, STR_LBL_BLE_BMS, COLOR_MUTED, TL_DATUM, UI_FONT_SM);
    for (int i = 0; i < MAX_LOCAL_BMS && i < 3; i++) {
      _utf8TruncateWidth(slotBufs[i], UI_FONT_SM, SCRW - 28, lineClip, sizeof(lineClip));
      _sprTextUi(yOff, 14, 121 + i * 16, lineClip, slotCols[i], TL_DATUM, UI_FONT_SM);
    }

    _drawCard(yOff, 6, 178, SCRW - 12, 72, COLOR_CARD, COLOR_BORDER, 8);
    _sprTextUi(yOff, 14, 184, STR_LBL_ESPNOW_NET, COLOR_MUTED, TL_DATUM, UI_FONT_SM);
    _utf8TruncateWidth(rBuf, UI_FONT_SM, SCRW - 28, lineClip, sizeof(lineClip));
    _sprTextUi(yOff, 14, 202, lineClip, nodeId == 1 ? COLOR_RED : COLOR_ACC, TL_DATUM, UI_FONT_SM);
    _utf8TruncateWidth(chBuf, UI_FONT_SM, SCRW - 28, lineClip, sizeof(lineClip));
    _sprTextUi(yOff, 14, 218, lineClip, COLOR_TEXT, TL_DATUM, UI_FONT_SM);
    const char* hubLine = nodeId == 1 ? STR_NODE_ID1_RESERVED_WARN : (hubOk ? STR_HUB_ONLINE : STR_HUB_WAITING);
    _utf8TruncateWidth(hubLine, UI_FONT_SM, SCRW - 28, lineClip, sizeof(lineClip));
    _sprTextUi(yOff, 14, 234, lineClip,
               nodeId == 1 ? COLOR_RED : (hubOk ? COLOR_GREEN : COLOR_YELLOW), TL_DATUM, UI_FONT_SM);

    _drawCard(yOff, 6, 256, SCRW - 12, 42, COLOR_CARD, COLOR_BORDER, 8);
    _sprTextUi(yOff, 14, 261, STR_LBL_ESP_MEM, COLOR_MUTED, TL_DATUM, UI_FONT_SM);
    _utf8TruncateWidth(hwBuf, UI_FONT_SM, SCRW - 28, lineClip, sizeof(lineClip));
    _sprTextUi(yOff, 14, 278, lineClip, COLOR_TEXT, TL_DATUM, UI_FONT_SM);

    _sprTextUi(yOff, 10, 310, pgBuf, COLOR_MUTED, ML_DATUM, UI_FONT_SM);
    _drawPageDots(yOff, 2, 3, SCRW - 10, 310);

    _pushSlice(s);
  }
}
#endif // FW_ROLE_NODE

#if defined(FW_ROLE_HUB)
// ═══════════════════════════════════════════════════════
//  2. ROLE_WIFI_HUB
// ═══════════════════════════════════════════════════════

static void _renderHubOverview() {
  float totPwr = 0.0f;
  float totCurr = 0.0f;
  float totAbsCurr = 0.0f;
  float totRemAh = 0.0f;
  float totNomAh = 0.0f;
  uint32_t socSum = 0;
  uint8_t onlineCnt = 0;
  uint8_t seenOfflineCnt = 0;
  uint8_t firstOfflineId = 0;
  uint8_t faultId = 0;
  uint8_t hotId = 0;
  float hotVal = 0.0f;
  uint8_t lowSocId = 0;
  uint8_t lowSocVal = 100;
  uint8_t noBmsCnt = 0;
  uint8_t firstNoBmsId = 0;
  uint8_t loadCritId = 0;
  uint8_t loadWarnId = 0;

  uint8_t knownIds[MESH_MAX_NODES];
  uint8_t knownListCnt = 0;

  if (hubNodes != nullptr) {
    for (uint8_t i = 0; i < MESH_MAX_NODES; i++) {
      if (isHubNodeKnown(i)) {
        knownIds[knownListCnt++] = i;
      }
      if (isHubNodeOnline(i)) {
        onlineCnt++;
        if (!hubNodes[i].bmsConnected) {
          noBmsCnt++;
          if (firstNoBmsId == 0) firstNoBmsId = i + 1;
          continue;
        }
        totCurr += hubNodes[i].current;
        totAbsCurr += fabsf(hubNodes[i].current);
        totPwr  += (hubNodes[i].totalVoltage * hubNodes[i].current);
        totRemAh += hubNodes[i].capacityRemaining;
        totNomAh += (hubNodes[i].capacityTotal > 0 ? hubNodes[i].capacityTotal : 100.0f);
        socSum += hubNodes[i].soc;

        if (hubNodes[i].protectionStatus != 0 && faultId == 0) faultId = i + 1;
        if (hubNodes[i].loadState >= 2 && loadCritId == 0) loadCritId = i + 1;
        else if (hubNodes[i].loadState == 1 && loadWarnId == 0) loadWarnId = i + 1;
        float mt = _getMaxTemp(hubNodes[i].temperatures, hubNodes[i].tempSensorCount);
        if (mt > 40.0f && mt > hotVal) { hotVal = mt; hotId = i + 1; }
        if (hubNodes[i].soc <= 20 && hubNodes[i].soc < lowSocVal) { lowSocVal = hubNodes[i].soc; lowSocId = i + 1; }
      } else if (isHubNodeKnown(i) && hubNodes[i].hasData) {
        seenOfflineCnt++;
        if (firstOfflineId == 0) firstOfflineId = i + 1;
      }
    }
  }

  uint8_t fleetSoc = 0;
  if (totNomAh > 0.0f) {
    fleetSoc = (uint8_t)_clampVal((totRemAh / totNomAh) * 100.0f, 0.0f, 100.0f);
  } else if (onlineCnt > noBmsCnt) {
    fleetSoc = (uint8_t)(socSum / (onlineCnt - noBmsCnt));
  }

  int8_t flowDir = 0;
  if (totCurr < -0.15f) flowDir = 1;
  else if (totCurr > 0.15f) flowDir = -1;

  uint8_t knownCnt = getHubKnownCount();
  char cntBuf[12];
  snprintf(cntBuf, sizeof(cntBuf), "%d/%d", onlineCnt, knownCnt);

  char pwrBuf[20];
  _formatWatts(totPwr, pwrBuf, sizeof(pwrBuf));

  char totCurrBuf[36];
  if (hubBreakerTotalA > 0) {
    snprintf(totCurrBuf, sizeof(totCurrBuf), STR_FMT_TOTAL_CURR, totAbsCurr, (unsigned)hubBreakerTotalA);
  } else {
    _formatRuntime(totRemAh, totNomAh, totCurr, totCurrBuf, sizeof(totCurrBuf));
  }

  uint16_t warnCol = COLOR_GREEN;
  uint16_t warnBorder = COLOR_BORDER;
  uint8_t warnType = 0;
  char warnBuf[48];
  char conflictMac[18] = {0};
  uint8_t conflictCnt = getActiveHubId1Conflicts(conflictMac, sizeof(conflictMac));
  if (hubNodeOtaActive && hubNodeOtaTargetNode > 0) {
    warnCol = COLOR_ACC;
    warnBorder = COLOR_ACC;
    warnType = 2;
    if (hubNodeOtaStateStr == "downloading_hub") {
      snprintf(warnBuf, sizeof(warnBuf), STR_FMT_HUB_OTA_DL, hubNodeOtaTargetNode, hubNodeOtaPercent);
    } else if (hubNodeOtaStateStr == "downloading") {
      snprintf(warnBuf, sizeof(warnBuf), STR_FMT_HUB_OTA_NODE_DL, hubNodeOtaTargetNode, hubNodeOtaPercent);
    } else if (hubNodeOtaStateStr == "verifying") {
      snprintf(warnBuf, sizeof(warnBuf), STR_FMT_HUB_OTA_VERIFY, hubNodeOtaTargetNode);
    } else if (hubNodeOtaStateStr == "rebooting") {
      snprintf(warnBuf, sizeof(warnBuf), STR_FMT_HUB_OTA_REBOOT, hubNodeOtaTargetNode);
    } else {
      snprintf(warnBuf, sizeof(warnBuf), STR_FMT_HUB_OTA_CONN, hubNodeOtaTargetNode);
    }
  } else if (conflictCnt > 0) {
    warnCol = COLOR_RED;
    warnBorder = COLOR_RED;
    warnType = 1;
    snprintf(warnBuf, sizeof(warnBuf), STR_HUB_ID1_CONFLICT_SHORT, conflictMac);
  } else if (faultId > 0) {
    warnCol = COLOR_RED;
    warnBorder = COLOR_RED;
    warnType = 1;
    snprintf(warnBuf, sizeof(warnBuf), STR_FMT_WARN_FAULT, faultId);
  } else if (hubTotalLoadState >= 2) {
    warnCol = COLOR_RED;
    warnBorder = COLOR_RED;
    warnType = 1;
    snprintf(warnBuf, sizeof(warnBuf), "%s", STR_WARN_TOTAL_LOAD_CRIT);
  } else if (loadCritId > 0) {
    warnCol = COLOR_RED;
    warnBorder = COLOR_RED;
    warnType = 1;
    snprintf(warnBuf, sizeof(warnBuf), STR_FMT_WARN_LOAD_CRIT, loadCritId);
  } else if (hubTotalLoadState == 1) {
    warnCol = COLOR_YELLOW;
    warnBorder = COLOR_YELLOW;
    warnType = 2;
    snprintf(warnBuf, sizeof(warnBuf), "%s", STR_WARN_TOTAL_LOAD_WARN);
  } else if (loadWarnId > 0) {
    warnCol = COLOR_YELLOW;
    warnBorder = COLOR_YELLOW;
    warnType = 2;
    snprintf(warnBuf, sizeof(warnBuf), STR_FMT_WARN_LOAD_WARN, loadWarnId);
  } else if (knownCnt == 0) {
    warnCol = COLOR_MUTED;
    warnBorder = COLOR_BORDER;
    warnType = 2;
    snprintf(warnBuf, sizeof(warnBuf), "%s", STR_NO_KNOWN_BATS);
  } else if (onlineCnt == 0) {
    warnCol = COLOR_YELLOW;
    warnBorder = COLOR_BORDER;
    warnType = 2;
    snprintf(warnBuf, sizeof(warnBuf), STR_FMT_WARN_WAIT, knownCnt);
  } else if (noBmsCnt > 0) {
    warnCol = COLOR_YELLOW;
    warnBorder = COLOR_YELLOW;
    warnType = 2;
    if (noBmsCnt == 1) {
      snprintf(warnBuf, sizeof(warnBuf), STR_FMT_WARN_NO_BMS_ONE, firstNoBmsId);
    } else {
      snprintf(warnBuf, sizeof(warnBuf), STR_FMT_WARN_NO_BMS_MANY, noBmsCnt);
    }
  } else if (seenOfflineCnt > 0) {
    warnCol = COLOR_YELLOW;
    warnBorder = COLOR_YELLOW;
    warnType = 2;
    if (seenOfflineCnt == 1) {
      snprintf(warnBuf, sizeof(warnBuf), STR_FMT_WARN_LOST_ONE, firstOfflineId);
    } else {
      snprintf(warnBuf, sizeof(warnBuf), STR_FMT_WARN_OFFLINE_MANY, seenOfflineCnt);
    }
  } else if (hotId > 0) {
    warnCol = COLOR_YELLOW;
    warnBorder = COLOR_YELLOW;
    warnType = 2;
    snprintf(warnBuf, sizeof(warnBuf), STR_FMT_WARN_HOT, hotId, hotVal);
  } else if (lowSocId > 0) {
    warnCol = COLOR_YELLOW;
    warnBorder = COLOR_YELLOW;
    warnType = 2;
    snprintf(warnBuf, sizeof(warnBuf), STR_FMT_WARN_LOW_SOC, lowSocId, lowSocVal);
  } else {
    snprintf(warnBuf, sizeof(warnBuf), "%s", STR_WARN_ALL_OK);
  }

  char chBuf[20];
  snprintf(chBuf, sizeof(chBuf), "ESP-NOW ch%d", hubChannel);

  for (uint8_t s = 0; s < 4; s++) {
    int16_t yOff = -(int16_t)(s * SPRITE_H);
    _beginSlice();

    if (s == 0) {
      uint8_t dTot = 0, dOnl = 0, dNoBat = 0, dHub = 0, dNode = 0, dRep = 0;
      getHubDeviceCounts(dTot, dOnl, dNoBat, dHub, dNode, dRep);
      char devTop[24];
      snprintf(devTop, sizeof(devTop), STR_FMT_ESP32_TOP, (int)dTot, (int)dOnl);
      _drawTopBarBase(yOff, "JBD BMS");

      int16_t titleRight = 6 + _uiTextWidth("JBD BMS", UI_FONT_MD);
      int16_t cntW = _asciiTextWidth(cntBuf, &fonts::Font2);
      int16_t rightLimit = SCRW - 6 - cntW - 6;
      int16_t xStart = titleRight + 6;
      int16_t step = 19;
      int16_t wmeEnd = xStart + 3 + 2 * step + 5 + 6;
      if (wmeEnd > rightLimit) {
        step = 16;
        wmeEnd = xStart + 3 + 2 * step + 5 + 6;
      }

      int16_t wx = xStart + 3;
      int16_t mx = wx + step;
      int16_t ex = mx + step;
      _spr->fillCircle(wx, 12, 3, wifiConnected ? COLOR_GREEN : COLOR_OFFLINE);
      _sprTextAscii(yOff, wx + 5, 12, "W", wifiConnected ? COLOR_TEXT : COLOR_MUTED, ML_DATUM, &fonts::Font0);
      uint16_t mqCol = mqttConnected ? COLOR_GREEN : mqttEnabled ? COLOR_YELLOW : COLOR_OFFLINE;
      _spr->fillCircle(mx, 12, 3, mqCol);
      _sprTextAscii(yOff, mx + 5, 12, "M", mqttConnected ? COLOR_TEXT : COLOR_MUTED, ML_DATUM, &fonts::Font0);
      _spr->fillCircle(ex, 12, 3, meshInitialized ? COLOR_GREEN : COLOR_OFFLINE);
      _sprTextAscii(yOff, ex + 5, 12, "E", meshInitialized ? COLOR_TEXT : COLOR_MUTED, ML_DATUM, &fonts::Font0);

      int16_t devX = wmeEnd + 5;
      int16_t devW = _asciiTextWidth(devTop, &fonts::Font0);
      if (devX + devW <= rightLimit) {
        _sprTextAscii(yOff, devX, 12, devTop, COLOR_ACC, ML_DATUM, &fonts::Font0);
      }

      _sprTextAscii(yOff, SCRW - 6, 12, cntBuf,
                    onlineCnt > 0 ? COLOR_GREEN : COLOR_MUTED, MR_DATUM, &fonts::Font2);
    }

    _drawCard(yOff, 6, 28, SCRW - 12, 112, COLOR_CARD, COLOR_BORDER, 8);
    uint16_t fBatCol = (onlineCnt == 0) ? COLOR_OFFLINE : (faultId > 0 ? COLOR_RED : _socColor(fleetSoc));
    _drawBattery(yOff, 14, 38, 34, 46, fleetSoc, fBatCol, fBatCol, false, onlineCnt == 0, faultId > 0, false);

    _drawArrow(yOff, 52, 79, 61, flowDir, flowDir != 0 ? COLOR_ACC : COLOR_OFFLINE);
    _drawDashedRect(yOff, 82, 40, 76, 42, COLOR_BG, COLOR_VIOLET);
    _sprTextAscii(yOff, 120, 54, "Anenji 6.2", COLOR_TEXT, MC_DATUM, &fonts::Font0);
    _sprTextUi(yOff, 120, 69, STR_LBL_INVERTER, COLOR_VIOLET, MC_DATUM, UI_FONT_SM);
    _drawArrow(yOff, 161, 187, 61, flowDir, flowDir != 0 ? COLOR_ACC : COLOR_OFFLINE);
    _drawHouseIcon(yOff, 190, 41, 34, 40, COLOR_TEXT, flowDir != 0 ? COLOR_ACC : COLOR_OFFLINE);

    uint16_t pwrCol = (flowDir > 0) ? COLOR_ACC : (flowDir < 0) ? COLOR_GREEN : COLOR_MUTED;
    _sprTextAscii(yOff, SCRW / 2, 100, pwrBuf, pwrCol, MC_DATUM, &fonts::Font4);
    uint16_t totCurCol = (hubBreakerTotalA > 0)
                           ? _loadBarColor(hubTotalLoadState, totAbsCurr, hubBreakerTotalA)
                           : COLOR_MUTED;
    _sprTextUi(yOff, SCRW / 2, 123, totCurrBuf, totCurCol, MC_DATUM, UI_FONT_SM);
    if (hubBreakerTotalA > 0) {
      _drawLoadBar(yOff, 24, 132, SCRW - 48, 4, totAbsCurr, hubBreakerTotalA, hubTotalLoadState);
    }

    if (knownListCnt == 0) {
      _drawCard(yOff, 10, 160, SCRW - 20, 90, COLOR_CARD, COLOR_BORDER, 8);
      _sprTextUi(yOff, SCRW / 2, 205, STR_NO_KNOWN_BATS, COLOR_MUTED, MC_DATUM, UI_FONT_MD);
    } else if (knownListCnt == 1) {
      uint8_t idx = knownIds[0];
      bool onl = isHubNodeOnline(idx);
      bool bmsOk = onl && hubNodes[idx].bmsConnected;
      bool flt = bmsOk && (hubNodes[idx].protectionStatus != 0);
      uint16_t stCol = !onl ? COLOR_OFFLINE : (!bmsOk ? COLOR_YELLOW : (flt ? COLOR_RED : _socColor(hubNodes[idx].soc)));
      _drawCard(yOff, 10, 148, SCRW - 20, 118, COLOR_CARD, COLOR_ACC, 8);
      _drawBattery(yOff, 22, 160, 52, 84, bmsOk ? hubNodes[idx].soc : 0, stCol, onl ? stCol : COLOR_OFFLINE, false, !bmsOk, flt, true);

      const int16_t txtX = 86;
      const int16_t txtMaxW = (SCRW - 14) - txtX;
      int16_t fhMd = _uiFontHeight(UI_FONT_MD);
      int16_t fhSm = _uiFontHeight(UI_FONT_SM);

      String dn = getBatteryDisplayName(idx + 1, hubNodes[idx].name, hubNodes[idx].bmsName);
      char shortN[48];
      _utf8TruncateWidth(dn.c_str(), UI_FONT_MD, txtMaxW, shortN, sizeof(shortN));
      int16_t nameY = 158;
      _sprTextUi(yOff, txtX, nameY, shortN, COLOR_TEXT, TL_DATUM, UI_FONT_MD);

      char shortB[48];
      _utf8TruncateWidth(hubNodes[idx].bmsName, UI_FONT_SM, txtMaxW, shortB, sizeof(shortB));
      bool hasBmsSub = (shortB[0] != '\0' && strcmp(shortB, dn.c_str()) != 0 && strcmp(shortB, shortN) != 0);
      int16_t bmsY = nameY + fhMd + 2;
      if (hasBmsSub) {
        _sprTextUi(yOff, txtX, bmsY, shortB, COLOR_MUTED, TL_DATUM, UI_FONT_SM);
      }
      int16_t infoY = hasBmsSub ? (bmsY + fhSm + 4) : (nameY + fhMd + 6);
      if (bmsOk) {
        char cStr[28], cClip[28];
        if (hubNodes[idx].limitA > 0) snprintf(cStr, sizeof(cStr), STR_FMT_CURR_LIMIT, fabsf(hubNodes[idx].current), (unsigned)hubNodes[idx].limitA);
        else snprintf(cStr, sizeof(cStr), "%.1f V  %+.1f A", hubNodes[idx].totalVoltage, hubNodes[idx].current);
        _utf8TruncateWidth(cStr, UI_FONT_SM, txtMaxW, cClip, sizeof(cClip));
        _sprTextUi(yOff, txtX, infoY, cClip, COLOR_TEXT, TL_DATUM, UI_FONT_SM);
        if (hubNodes[idx].limitA > 0) {
          _drawLoadBar(yOff, txtX, infoY + fhSm + 4, txtMaxW, 6, fabsf(hubNodes[idx].current), hubNodes[idx].limitA, hubNodes[idx].loadState);
        }
      } else {
        _drawWrappedUiText(yOff, txtX, infoY, onl ? STR_BMS_DISCONNECTED_SHORT : STR_STATUS_OFFLINE,
                           COLOR_MUTED, TL_DATUM, UI_FONT_SM, txtMaxW, 1);
      }
    } else if (knownListCnt <= 5) {
      int16_t slotW = (SCRW - 12) / knownListCnt;
      int16_t batW = slotW - 8;
      if (batW > 56) batW = 56;
      for (uint8_t k = 0; k < knownListCnt; k++) {
        uint8_t idx = knownIds[k];
        int16_t bx = 6 + k * slotW + (slotW - batW) / 2;
        int16_t by = 152;
        bool onl = isHubNodeOnline(idx);
        bool bmsOk = onl && hubNodes[idx].bmsConnected;
        bool sel = (selectedHubNode == (idx + 1));
        bool flt = bmsOk && (hubNodes[idx].protectionStatus != 0);
        uint16_t stCol = COLOR_OFFLINE;
        if (onl) {
          if (!bmsOk) stCol = COLOR_YELLOW;
          else if (flt) stCol = COLOR_RED;
          else stCol = _socColor(hubNodes[idx].soc);
        }
        String dn = getBatteryDisplayName(idx + 1, hubNodes[idx].name, hubNodes[idx].bmsName);
        char shortN[48];
        _utf8TruncateWidth(dn.c_str(), UI_FONT_SM, slotW - 4, shortN, sizeof(shortN));
        _drawBattery(yOff, bx, by, batW, 74,
                     bmsOk ? hubNodes[idx].soc : 0,
                     stCol, onl ? stCol : COLOR_OFFLINE,
                     sel, !bmsOk, flt, knownListCnt <= 3, nullptr);
        if (hubNodes[idx].limitA > 0 && bmsOk) {
          _drawLoadBar(yOff, bx, by + 77, batW, 4, fabsf(hubNodes[idx].current), hubNodes[idx].limitA, hubNodes[idx].loadState);
        }
        _sprTextUi(yOff, bx + batW / 2, by + 86, shortN, onl ? COLOR_TEXT : COLOR_MUTED, TC_DATUM, UI_FONT_SM);
      }
    } else {
      for (uint8_t k = 0; k < knownListCnt; k++) {
        uint8_t idx = knownIds[k];
        uint8_t row = k / 5;
        uint8_t col = k % 5;
        int16_t bx = 11 + col * 45;
        int16_t by = 146 + row * 63;

        bool onl = isHubNodeOnline(idx);
        bool bmsOk = onl && hubNodes[idx].bmsConnected;
        bool sel = (selectedHubNode == (idx + 1));
        bool flt = bmsOk && (hubNodes[idx].protectionStatus != 0);
        float mt = bmsOk ? _getMaxTemp(hubNodes[idx].temperatures, hubNodes[idx].tempSensorCount) : 0.0f;
        bool hot = bmsOk && (mt > 40.0f);

        uint16_t stCol = COLOR_OFFLINE;
        if (onl) {
          if (!bmsOk) stCol = COLOR_YELLOW;
          else if (flt) stCol = COLOR_RED;
          else if (hot || hubNodes[idx].soc <= 30) stCol = (hubNodes[idx].soc <= 15 || mt > 50.0f) ? COLOR_RED : COLOR_YELLOW;
          else stCol = COLOR_GREEN;
        }

        String dn = getBatteryDisplayName(idx + 1, hubNodes[idx].name, hubNodes[idx].bmsName);
        char shortN[48];
        _utf8TruncateWidth(dn.c_str(), UI_FONT_SM, 43, shortN, sizeof(shortN));
        _drawBattery(yOff, bx, by, 38, 44,
                     bmsOk ? hubNodes[idx].soc : 0,
                     stCol, onl ? stCol : COLOR_OFFLINE,
                     sel, !bmsOk, flt, false, nullptr);
        if (hubNodes[idx].limitA > 0 && bmsOk) {
          _drawLoadBar(yOff, bx, by + 46, 38, 3, fabsf(hubNodes[idx].current), hubNodes[idx].limitA, hubNodes[idx].loadState);
        }
        _sprTextUi(yOff, bx + 19, by + 50, shortN, onl ? COLOR_TEXT : COLOR_MUTED, TC_DATUM, UI_FONT_SM);
      }
    }

    _drawCard(yOff, 6, 274, SCRW - 12, 26, COLOR_CARD, warnBorder, 6);
    if (warnType == 0) _drawCheckIcon(yOff, 14, 282, COLOR_GREEN);
    else if (warnType == 1) _drawAlertIcon(yOff, 14, 281, COLOR_RED);
    else _drawAlertIcon(yOff, 14, 281, COLOR_YELLOW);
    char warnClip[64];
    _utf8TruncateWidth(warnBuf, UI_FONT_SM, SCRW - 40, warnClip, sizeof(warnClip));
    _sprTextUi(yOff, 29, 287, warnClip, warnCol, ML_DATUM, UI_FONT_SM);

    _sprTextAscii(yOff, 10, 310, chBuf, COLOR_MUTED, ML_DATUM, &fonts::Font0);
    _drawPageDots(yOff, 0, 3, SCRW - 10, 310);

    _pushSlice(s);
  }
}

static void _renderHubNodeDetail() {
  if (selectedHubNode < 1 || selectedHubNode > MESH_MAX_NODES) selectedHubNode = 1;
  uint8_t nIdx = selectedHubNode - 1;
  const HubNodeState* st = (hubNodes != nullptr) ? &hubNodes[nIdx] : nullptr;
  bool onl = (st != nullptr) && isHubNodeOnline(nIdx);
  bool bmsOk = onl && (st != nullptr) && st->bmsConnected;

  char hdrBuf[36];
  if (selectedHubNode == 1) {
    snprintf(hdrBuf, sizeof(hdrBuf), STR_HDR_BATTERY_FMT " (%s)", selectedHubNode, STR_HUB_LOCAL_BAT_TAG);
  } else {
    snprintf(hdrBuf, sizeof(hdrBuf), STR_HDR_BATTERY_FMT, selectedHubNode);
  }

  uint8_t soc = (bmsOk && st) ? st->soc : 0;
  float volt = (bmsOk && st) ? st->totalVoltage : 0.0f;
  float curr = (bmsOk && st) ? st->current : 0.0f;
  float pwr = volt * curr;
  uint16_t ps = (bmsOk && st) ? st->protectionStatus : 0;
  bool chgOn = (bmsOk && st) ? ((st->fetStatus & 0x01) != 0) : false;
  bool dsgOn = (bmsOk && st) ? ((st->fetStatus & 0x02) != 0) : false;

  float mnC = 99.0f, mxC = 0.0f;
  uint8_t cc = (onl && st && st->cellCount > 0) ? st->cellCount : 16;
  if (cc > 24) cc = 24;
  if (onl && st) {
    for (uint8_t i = 0; i < cc; i++) {
      float cv = st->cellVoltages[i];
      if (cv > 0.0f) {
        if (cv < mnC) mnC = cv;
        if (cv > mxC) mxC = cv;
      }
    }
  }
  if (mnC > 90.0f) mnC = 0.0f;

  char vBuf[14], iBuf[24], tBuf[28], cBuf[28], pBuf[24], ahBuf[32];
  uint16_t tCol = COLOR_MUTED;
  _formatTempRangeStr((bmsOk && st) ? st->temperatures : nullptr,
                      (bmsOk && st) ? st->tempSensorCount : 0,
                      tBuf, sizeof(tBuf), &tCol);
  snprintf(vBuf, sizeof(vBuf), "%.2f V", volt);
  if (bmsOk && st && st->limitA > 0) {
    snprintf(iBuf, sizeof(iBuf), STR_FMT_CURR_LIMIT, fabsf(curr), (unsigned)st->limitA);
  } else {
    snprintf(iBuf, sizeof(iBuf), "%+.1f A", curr);
  }
  snprintf(cBuf, sizeof(cBuf), "%.2f - %.2f V", mnC, mxC);
  _formatWatts(pwr, pBuf, sizeof(pBuf));
  snprintf(ahBuf, sizeof(ahBuf), "%.1f / %.0f Ah",
           (onl && st) ? st->capacityRemaining : 0.0f,
           (onl && st) ? st->capacityTotal : 0.0f);

  char pgBuf[32];
  snprintf(pgBuf, sizeof(pgBuf), STR_FMT_PAGE_OF_3, 2);

  const char* stStr = !onl ? STR_STATUS_OFFLINE : (bmsOk ? STR_STATUS_ONLINE : STR_STATUS_NO_BMS);
  uint16_t stCol = !onl ? COLOR_RED : (bmsOk ? COLOR_GREEN : COLOR_YELLOW);
  int16_t stW = _uiTextWidth(stStr, UI_FONT_SM);
  int16_t stLeft = SCRW - 8 - stW;
  int16_t dotX = stLeft - 9; // 6px gap between dot right edge (dotX + 3) and text left edge
  char hdrClip[40];
  _utf8TruncateWidth(hdrBuf, UI_FONT_MD, dotX - 14, hdrClip, sizeof(hdrClip));

  for (uint8_t s = 0; s < 4; s++) {
    int16_t yOff = -(int16_t)(s * SPRITE_H);
    _beginSlice();

    if (s == 0) {
      _drawTopBarBase(yOff, hdrClip);
      _spr->fillCircle(dotX, 12, 3, stCol);
      _sprTextUi(yOff, SCRW - 8, 12, stStr, stCol, MR_DATUM, UI_FONT_SM);
    }

    _drawCard(yOff, 6, 28, SCRW - 12, 118, COLOR_CARD, COLOR_BORDER, 8);
    uint16_t batCol = !onl ? COLOR_OFFLINE : (!bmsOk ? COLOR_YELLOW : (ps != 0 ? COLOR_RED : _socColor(soc)));
    _drawBattery(yOff, 16, 40, 52, 94, soc, batCol, batCol, false, !bmsOk, ps != 0, true);

    const int16_t rX = 78;
    const int16_t rMaxW = (SCRW - 12) - rX; // 150px right of battery icon, inside card border
    const int16_t rCenterX = rX + rMaxW / 2;

    if (bmsOk && st) {
      int16_t fhSm = _uiFontHeight(UI_FONT_SM);
      int16_t fhMd = _uiFontHeight(UI_FONT_MD);
      String dispName = getBatteryDisplayName(selectedHubNode, st->name, st->bmsName);
      char shortN[48];
      _utf8TruncateWidth(dispName.c_str(), UI_FONT_SM, rMaxW, shortN, sizeof(shortN));
      int16_t nameY = 31;
      _sprTextUi(yOff, rX, nameY, shortN, COLOR_TEXT, TL_DATUM, UI_FONT_SM);

      char shortB[48];
      _utf8TruncateWidth(st->bmsName, UI_FONT_SM, rMaxW, shortB, sizeof(shortB));
      bool hasBmsSub = (shortB[0] != '\0' && strcmp(shortB, dispName.c_str()) != 0 && strcmp(shortB, shortN) != 0);
      int16_t bmsY = nameY + fhSm + 1;
      if (hasBmsSub) {
        _sprTextUi(yOff, rX, bmsY, shortB, COLOR_MUTED, TL_DATUM, UI_FONT_SM);
      }

      int16_t vY = hasBmsSub ? (bmsY + fhSm + 1) : (nameY + fhSm + 3);
      if (vY > 65) vY = 65;
      _sprTextAscii(yOff, rX, vY, vBuf, COLOR_TEXT, TL_DATUM, &fonts::Font4);

      int16_t iY = vY + 23;
      if (iY > 88) iY = 88;
      uint16_t iCol = (st->limitA > 0)
                        ? _loadBarColor(st->loadState, fabsf(curr), st->limitA)
                        : (curr > 0.15f ? COLOR_GREEN : curr < -0.15f ? COLOR_YELLOW : COLOR_TEXT);
      if (st->limitA > 0) {
        _sprTextUi(yOff, rX, iY, iBuf, iCol, TL_DATUM, UI_FONT_MD);
        _drawLoadBar(yOff, rX, iY + fhMd + 1, rMaxW - 4, 5, fabsf(curr), st->limitA, st->loadState);
      } else {
        _sprTextAscii(yOff, rX, iY, iBuf, iCol, TL_DATUM, &fonts::Font4);
      }

      int16_t tY = iY + 24;
      if (tY > 112) tY = 112;
      int16_t pW = _asciiTextWidth(pBuf, &fonts::Font2);
      int16_t tMaxW = (SCRW - 14 - pW - 4) - (rX + 14);
      char tClip[32];
      _utf8TruncateWidth(tBuf, UI_FONT_SM, tMaxW > 40 ? tMaxW : 40, tClip, sizeof(tClip));
      _drawThermometerIcon(yOff, rX, tY, tCol);
      _sprTextUi(yOff, rX + 14, tY, tClip, tCol, TL_DATUM, UI_FONT_SM);
      _sprTextAscii(yOff, SCRW - 14, tY + 1, pBuf, COLOR_ACC, TR_DATUM, &fonts::Font2);
      int16_t cY = tY + 18;
      if (cY > 130) cY = 130;
      _sprTextAscii(yOff, rX, cY, cBuf, COLOR_MUTED, TL_DATUM, &fonts::Font2);
    } else if (onl && st) {
      String dispName = getBatteryDisplayName(selectedHubNode, st->name, st->bmsName);
      uint8_t nLines = _drawWrappedUiText(yOff, rCenterX, 42, dispName.c_str(), COLOR_TEXT, TC_DATUM, UI_FONT_SM, rMaxW, 1);
      int16_t fhSm = _uiFontHeight(UI_FONT_SM);
      int16_t yBms = 42 + nLines * (fhSm + 1) + 4;
      uint8_t bLines = _drawWrappedUiText(yOff, rCenterX, yBms, STR_BMS_DISCONNECTED_SHORT, COLOR_YELLOW, TC_DATUM, UI_FONT_SM, rMaxW, 1);
      int16_t yDisc = yBms + bLines * (fhSm + 1) + 4;
      _drawWrappedUiText(yOff, rCenterX, yDisc, STR_STATUS_DISC_SCAN, COLOR_MUTED, TC_DATUM, UI_FONT_SM, rMaxW, 1);
    } else {
      int16_t fhSm = _uiFontHeight(UI_FONT_SM);
      uint8_t dLines = _drawWrappedUiText(yOff, rCenterX, 66, STR_NO_DATA, COLOR_MUTED, TC_DATUM, UI_FONT_SM, rMaxW, 1);
      _drawWrappedUiText(yOff, rCenterX, 66 + dLines * (fhSm + 1) + 4, STR_NODE_OFFLINE, COLOR_OFFLINE, TC_DATUM, UI_FONT_SM, rMaxW, 1);
    }

    _drawCard(yOff, 6, 152, SCRW - 12, 82, COLOR_CARD, COLOR_BORDER, 8);
    _sprTextUi(yOff, 14, 158, STR_LBL_CAP_MOSFET, COLOR_MUTED, TL_DATUM, UI_FONT_SM);
    _sprTextAscii(yOff, 14, 176, ahBuf, COLOR_TEXT, TL_DATUM, &fonts::Font2);
    if (onl && st) {
      char cycBuf[24];
      snprintf(cycBuf, sizeof(cycBuf), STR_FMT_CYCLES, st->cycleCount);
      _sprTextUi(yOff, SCRW - 14, 176, cycBuf, COLOR_MUTED, TR_DATUM, UI_FONT_SM);
    }

    _drawCard(yOff, 14, 198, 102, 28, chgOn ? COLOR_CARD_HI : COLOR_BG, chgOn ? COLOR_GREEN : COLOR_BORDER, 6);
    if (chgOn) _drawCheckIcon(yOff, 21, 207, COLOR_GREEN);
    else _drawCrossIcon(yOff, 21, 207, COLOR_OFFLINE);
    _sprTextUi(yOff, 35, 212, chgOn ? STR_CHG_ON : STR_CHG_OFF,
               chgOn ? COLOR_GREEN : COLOR_MUTED, ML_DATUM, UI_FONT_SM);

    _drawCard(yOff, 124, 198, 102, 28, dsgOn ? COLOR_CARD_HI : COLOR_BG, dsgOn ? COLOR_GREEN : COLOR_BORDER, 6);
    if (dsgOn) _drawCheckIcon(yOff, 131, 207, COLOR_GREEN);
    else _drawCrossIcon(yOff, 131, 207, COLOR_OFFLINE);
    _sprTextUi(yOff, 145, 212, dsgOn ? STR_DSG_ON : STR_DSG_OFF,
               dsgOn ? COLOR_GREEN : COLOR_MUTED, ML_DATUM, UI_FONT_SM);

    _drawCard(yOff, 6, 240, SCRW - 12, 58, COLOR_CARD, (!bmsOk && onl) ? COLOR_YELLOW : (ps != 0 ? COLOR_RED : COLOR_BORDER), 8);
    if (!onl) {
      _drawWrappedUiText(yOff, 14, 246, STR_WAIT_TELEMETRY, COLOR_MUTED, TL_DATUM, UI_FONT_SM, SCRW - 28, 1);
    } else if (!bmsOk) {
      _drawAlertIcon(yOff, 14, 247, COLOR_YELLOW);
      _drawWrappedUiText(yOff, 28, 246, STR_BMS_DISCONNECTED_SHORT, COLOR_YELLOW, TL_DATUM, UI_FONT_SM, SCRW - 40, 1);
    } else if (ps == 0) {
      _drawCheckIcon(yOff, 14, 248, COLOR_GREEN);
      _drawWrappedUiText(yOff, 28, 246, STR_PROT_STATUS_OK, COLOR_GREEN, TL_DATUM, UI_FONT_SM, SCRW - 40, 1);
    } else {
      _drawAlertIcon(yOff, 14, 247, COLOR_RED);
      char psBuf[128];
      _formatProtectionWords(ps, psBuf, sizeof(psBuf));
      _drawWrappedUiText(yOff, 28, 246, psBuf, COLOR_RED, TL_DATUM, UI_FONT_SM, SCRW - 40, 1);
    }
    _sprTextUi(yOff, 14, 279, STR_HINT_BOOT_NEXT, COLOR_ACC, TL_DATUM, UI_FONT_SM);

    _sprTextUi(yOff, 10, 310, pgBuf, COLOR_MUTED, ML_DATUM, UI_FONT_SM);
    _drawPageDots(yOff, 1, 3, SCRW - 10, 310);

    _pushSlice(s);
  }
}

static void _renderHubStatus() {
  char wBuf[48];
  if (wifiConnected) {
    String staIpStr = WiFi.localIP().toString();
    snprintf(wBuf, sizeof(wBuf), "IP: %s (%d dBm)", safeCStr(staIpStr.c_str(), "0.0.0.0"), WiFi.RSSI());
  } else {
    snprintf(wBuf, sizeof(wBuf), "%s", STR_IP_NOT_CONNECTED);
  }

  String apIpStr = WiFi.softAPIP().toString();
  char apBuf[40];
  snprintf(apBuf, sizeof(apBuf), "AP: %s (ch%d)", safeCStr(apIpStr.c_str(), "192.168.4.1"), hubChannel);

  char srvBuf[44];
  String srv = mqttHost.length() > 0 ? mqttHost : String(STR_NOT_SET);
  if (srv.length() > 21) srv = srv.substring(0, 18) + "...";
  snprintf(srvBuf, sizeof(srvBuf), "Host: %s", safeCStr(srv.c_str(), STR_NOT_SET));

  char devBuf[44];
  String pref = mqttPrefix.length() > 0 ? mqttPrefix : String("(auto)");
  if (pref.length() > 18) pref = pref.substring(0, 15) + "...";
  snprintf(devBuf, sizeof(devBuf), STR_FMT_PREFIX, safeCStr(pref.c_str(), "(auto)"));

  uint8_t onl = 0;
  if (hubNodes != nullptr) {
    for (uint8_t i = 0; i < MESH_MAX_NODES; i++) if (isHubNodeOnline(i)) onl++;
  }
  uint8_t knownCnt = getHubKnownCount();
  uint8_t dTot = 0, dOnl = 0, dNoBat = 0, dHub = 0, dNode = 0, dRep = 0;
  getHubDeviceCounts(dTot, dOnl, dNoBat, dHub, dNode, dRep);
  char mBuf[48];
  snprintf(mBuf, sizeof(mBuf), STR_FMT_BATS_ESP_SUMMARY, knownCnt, onl, (int)dNoBat);
  char eBuf[40];
  snprintf(eBuf, sizeof(eBuf), STR_FMT_ESP32_COUNT, (int)dTot, (int)dOnl);

  char psBuf[40];
  snprintf(psBuf, sizeof(psBuf), STR_FMT_PSRAM_FREE, (int)(ESP.getFreePsram() / 1024));

  char hstBuf[44];
  snprintf(hstBuf, sizeof(hstBuf), STR_FMT_HISTORY_PTS, HUB_HISTORY_CAP);

  char hpBuf[44];
  snprintf(hpBuf, sizeof(hpBuf), "S3 v%s | Heap: %dK", FW_VERSION, (int)(ESP.getFreeHeap() / 1024));

  char pgBuf[32];
  snprintf(pgBuf, sizeof(pgBuf), STR_FMT_PAGE_OF_3, 3);

  for (uint8_t s = 0; s < 4; s++) {
    int16_t yOff = -(int16_t)(s * SPRITE_H);
    _beginSlice();

    if (s == 0) _drawTopBarBase(yOff, STR_HDR_HUB_STATUS);

    char lineClip[64];
    _drawCard(yOff, 6, 28, SCRW - 12, 66, COLOR_CARD, COLOR_BORDER, 8);
    _sprTextUi(yOff, 14, 34, STR_LBL_WIFI_CONN, COLOR_MUTED, TL_DATUM, UI_FONT_SM);
    _utf8TruncateWidth(wBuf, UI_FONT_SM, SCRW - 28, lineClip, sizeof(lineClip));
    _sprTextUi(yOff, 14, 52, lineClip, wifiConnected ? COLOR_GREEN : COLOR_TEXT, TL_DATUM, UI_FONT_SM);
    _utf8TruncateWidth(apBuf, UI_FONT_SM, SCRW - 28, lineClip, sizeof(lineClip));
    _sprTextUi(yOff, 14, 70, lineClip, COLOR_TEXT, TL_DATUM, UI_FONT_SM);

    _drawCard(yOff, 6, 100, SCRW - 12, 74, COLOR_CARD, COLOR_BORDER, 8);
    _sprTextUi(yOff, 14, 106, STR_LBL_MQTT_CLOUD, COLOR_MUTED, TL_DATUM, UI_FONT_SM);
    if (mqttConnected) {
      _drawCheckIcon(yOff, 14, 125, COLOR_GREEN);
      _sprTextUi(yOff, 28, 123, STR_STATUS_CONNECTED, COLOR_GREEN, TL_DATUM, UI_FONT_SM);
    } else if (mqttEnabled) {
      _spr->fillCircle(18, 129 + yOff, 3, COLOR_YELLOW);
      _sprTextUi(yOff, 28, 123, STR_MQTT_CONNECTING, COLOR_YELLOW, TL_DATUM, UI_FONT_SM);
    } else {
      _drawCrossIcon(yOff, 14, 125, COLOR_OFFLINE);
      _sprTextUi(yOff, 28, 123, STR_STATUS_DISABLED, COLOR_MUTED, TL_DATUM, UI_FONT_SM);
    }
    _utf8TruncateWidth(srvBuf, UI_FONT_SM, SCRW - 28, lineClip, sizeof(lineClip));
    _sprTextUi(yOff, 14, 141, lineClip, COLOR_TEXT, TL_DATUM, UI_FONT_SM);
    _utf8TruncateWidth(devBuf, UI_FONT_SM, SCRW - 28, lineClip, sizeof(lineClip));
    _sprTextUi(yOff, 14, 157, lineClip, COLOR_MUTED, TL_DATUM, UI_FONT_SM);

    _drawCard(yOff, 6, 180, SCRW - 12, 72, COLOR_CARD, COLOR_BORDER, 8);
    _sprTextUi(yOff, 14, 185, STR_LBL_ESPNOW_PSRAM, COLOR_MUTED, TL_DATUM, UI_FONT_SM);
    _utf8TruncateWidth(eBuf, UI_FONT_SM, SCRW - 28, lineClip, sizeof(lineClip));
    _sprTextUi(yOff, 14, 201, lineClip, COLOR_ACC, TL_DATUM, UI_FONT_SM);
    _utf8TruncateWidth(mBuf, UI_FONT_SM, SCRW - 28, lineClip, sizeof(lineClip));
    _sprTextUi(yOff, 14, 217, lineClip, COLOR_TEXT, TL_DATUM, UI_FONT_SM);
    _utf8TruncateWidth(psBuf, UI_FONT_SM, SCRW - 28, lineClip, sizeof(lineClip));
    _sprTextUi(yOff, 14, 233, lineClip, COLOR_MUTED, TL_DATUM, UI_FONT_SM);

    _drawCard(yOff, 6, 258, SCRW - 12, 40, COLOR_CARD, COLOR_BORDER, 8);
    _sprTextUi(yOff, 14, 263, STR_LBL_MCU, COLOR_MUTED, TL_DATUM, UI_FONT_SM);
    _utf8TruncateWidth(hpBuf, UI_FONT_SM, SCRW - 28, lineClip, sizeof(lineClip));
    _sprTextUi(yOff, 14, 279, lineClip, COLOR_TEXT, TL_DATUM, UI_FONT_SM);

    _sprTextUi(yOff, 10, 310, pgBuf, COLOR_MUTED, ML_DATUM, UI_FONT_SM);
    _drawPageDots(yOff, 2, 3, SCRW - 10, 310);

    _pushSlice(s);
  }
}
#endif // FW_ROLE_HUB

#if defined(FW_ROLE_REPEATER)
// ═══════════════════════════════════════════════════════
//  3. ROLE_REPEATER
// ═══════════════════════════════════════════════════════

static void _renderRepeaterScreen() {
  char chBuf[32];
  snprintf(chBuf, sizeof(chBuf), STR_FMT_ESPNOW_CH, hubChannel);

  String apIpStr = WiFi.softAPIP().toString();
  char apBuf[32];
  snprintf(apBuf, sizeof(apBuf), "AP: %s", safeCStr(apIpStr.c_str(), "192.168.4.1"));

  char relBuf[16];
  snprintf(relBuf, sizeof(relBuf), "%u", repeaterRelayedCount);

  char dedupBuf[40];
  snprintf(dedupBuf, sizeof(dedupBuf), STR_FMT_DEDUP_FILTER, repeaterDedupCount);

  char hBuf[40];
  snprintf(hBuf, sizeof(hBuf), "v%s | Heap: %d KB", FW_VERSION, (int)(ESP.getFreeHeap() / 1024));

  for (uint8_t s = 0; s < 4; s++) {
    int16_t yOff = -(int16_t)(s * SPRITE_H);
    _beginSlice();

    if (s == 0) _drawTopBarBase(yOff, STR_HDR_REPEATER);

    _drawCard(yOff, 6, 28, SCRW - 12, 64, COLOR_CARD, COLOR_BORDER, 8);
    _sprTextUi(yOff, 14, 34, STR_LBL_REPEATER_MODE, COLOR_MUTED, TL_DATUM, UI_FONT_SM);
    _sprTextUi(yOff, 14, 52, chBuf, COLOR_TEXT, TL_DATUM, UI_FONT_SM);
    _sprTextUi(yOff, 14, 70, apBuf, COLOR_TEXT, TL_DATUM, UI_FONT_SM);

    _drawCard(yOff, 6, 98, SCRW - 12, 74, COLOR_CARD, COLOR_BORDER, 8);
    _sprTextUi(yOff, 14, 104, STR_LBL_RELAY_STATS, COLOR_MUTED, TL_DATUM, UI_FONT_SM);
    _sprTextAscii(yOff, 14, 124, relBuf, COLOR_ACC, TL_DATUM, &fonts::Font4);
    _sprTextUi(yOff, 14, 154, dedupBuf, COLOR_MUTED, TL_DATUM, UI_FONT_SM);

    _drawCard(yOff, 6, 178, SCRW - 12, 72, COLOR_CARD, COLOR_BORDER, 8);
    _sprTextUi(yOff, 14, 184, STR_LBL_POWER_SAVE, COLOR_MUTED, TL_DATUM, UI_FONT_SM);
    if (webServerActive) {
      _drawCheckIcon(yOff, 14, 205, COLOR_GREEN);
      _sprTextUi(yOff, 28, 203, STR_WEB_ACTIVE, COLOR_GREEN, TL_DATUM, UI_FONT_SM);
    } else {
      _spr->fillCircle(18, 209 + yOff, 3, COLOR_YELLOW);
      _sprTextUi(yOff, 28, 203, STR_SLEEP_REPEATER, COLOR_YELLOW, TL_DATUM, UI_FONT_SM);
    }
    _sprTextUi(yOff, 14, 231, STR_HINT_BOOT_WAKE, COLOR_TEXT, TL_DATUM, UI_FONT_SM);

    _drawCard(yOff, 6, 256, SCRW - 12, 42, COLOR_CARD, COLOR_BORDER, 8);
    _sprTextUi(yOff, 14, 261, STR_LBL_SYSTEM, COLOR_MUTED, TL_DATUM, UI_FONT_SM);
    _sprTextUi(yOff, 14, 278, hBuf, COLOR_TEXT, TL_DATUM, UI_FONT_SM);

    _sprTextUi(yOff, SCRW - 10, 310, STR_TAG_REPEATER, COLOR_ACC, MR_DATUM, UI_FONT_SM);

    _pushSlice(s);
  }
}
#endif // FW_ROLE_REPEATER

// ─── Boot Splash ──────────────────────────────────────
static void _splash() {
  if (!_tft) return;
  _tft->fillScreen(COLOR_BG);

  _tft->setFont(&fonts::Font4);
  _tft->setTextColor(COLOR_ACC);
  _tft->setTextDatum(MC_DATUM);
  _tft->drawString("JBD SMART BMS", SCRW / 2, SCRH / 2 - 48);

  _drawTextUi(*_tft, UI_FONT_SM, SCRW / 2, SCRH / 2 - 16,
              STR_SPLASH_SUBTITLE, COLOR_MUTED, MC_DATUM);

#if defined(FW_ROLE_HUB)
  const char* rStr = STR_SPLASH_ROLE_HUB;
#elif defined(FW_ROLE_REPEATER)
  const char* rStr = STR_SPLASH_ROLE_REPEATER;
#else
  const char* rStr = STR_SPLASH_ROLE_NODE;
#endif
  _drawTextUi(*_tft, UI_FONT_MD, SCRW / 2, SCRH / 2 + 14,
              rStr, COLOR_TEXT, MC_DATUM);

  int16_t bx = 30, by = SCRH / 2 + 40, bw = SCRW - 60;
  _tft->fillRoundRect(bx, by, bw, 8, 4, COLOR_CARD);
  _tft->drawRoundRect(bx, by, bw, 8, 4, COLOR_BORDER);
  for (uint8_t p = 0; p <= 100; p += 5) {
    int16_t fw = (int16_t)((bw - 2) * (p / 100.0f));
    if (fw > 0) _tft->fillRoundRect(bx + 1, by + 1, fw, 6, 3, COLOR_ACC);
    delay(15);
    yield();
  }

  _drawTextUi(*_tft, UI_FONT_SM, SCRW / 2, SCRH / 2 + 68,
              STR_SPLASH_READY, COLOR_GREEN, MC_DATUM);
  delay(350);
}

// ═══════════════════════════════════════════════════════
//  PUBLIC API
// ═══════════════════════════════════════════════════════

inline bool initDisplay() {
  if (!displayConfig.enabled) {
    displayDetected = false;
    displayActive = false;
    _inited = false;
    diagDisplayReason = displayConfig.safeWarn ? "safe_mode_disabled" : "user_disabled";
    Serial.println("[Display] Disabled in NVS (display_enabled=false) - skipping LovyanGFX & sprite alloc");
    return false;
  }

  // Safe mode protection: increment boot_fail before touching SPI
  uint8_t nextFail = displayConfig.bootFail + 1;
  displayConfig.bootFail = nextFail;
  {
    Preferences p;
    if (p.begin("disp_cfg", false)) {
      p.putUChar("boot_fail", nextFail);
      p.end();
    }
  }
  if (nextFail >= 3) {
    Serial.println("[Display] Safe mode: boot_fail >= 3, disabling display and booting headless");
    diagDisplayReason = "safe_mode_boot_fail";
    diagLogEvent(DIAG_EVT_DISPLAY, DIAG_LVL_ERR, "Display safe-mode disabled");
    displayConfig.enabled = false;
    displayConfig.bootFail = 0;
    displayConfig.safeWarn = true;
    displaySafeDisabled = true;
    Preferences p;
    if (p.begin("disp_cfg", false)) {
      p.putBool("enabled", false);
      p.putUChar("boot_fail", 0);
      p.putBool("safe_warn", true);
      p.end();
    }
    displayDetected = false;
    displayActive = false;
    return false;
  }

  String pinErr;
  if (!validateDisplayPins(displayConfig, pinErr)) {
    Serial.printf("[Display] Invalid pin config (%s) - aborting init\n", pinErr.c_str());
    diagDisplayReason = "invalid_pins";
    diagLogEvent(DIAG_EVT_DISPLAY, DIAG_LVL_ERR, "Display invalid pins");
    displayDetected = false;
    displayActive = false;
    return false;
  }

  Serial.println("[Display] Allocating LovyanGFX + ST7789 240x320");
  _tft = new LGFX(displayConfig);
  if (!_tft) {
    diagDisplayReason = "alloc_failed";
    Serial.println("[Display] ERROR: LGFX allocation failed");
    return false;
  }
  _spr = new LGFX_Sprite(_tft);

  _tft->init();
  _tft->setRotation(displayConfig.rot & 0x03);
#if !defined(FW_LANG_EN)
  _tft->setAttribute(lgfx::attribute::utf8_switch, false);
#endif
  _tft->fillScreen(COLOR_BG);

  if (_spr) {
    _spr->setColorDepth(16);
    if (_spr->createSprite(SCRW, SPRITE_H)) {
      _sprOk = true;
#if !defined(FW_LANG_EN)
      _spr->setAttribute(lgfx::attribute::utf8_switch, false);
#endif
      Serial.println("[Display] 80px LGFX_Sprite allocated (38.4 KB)");
    } else {
      _sprOk = false;
      Serial.println("[Display] Warning: Sprite allocation failed");
    }
  }

  _tft->setBrightness(_brt);
  displayDetected = true;
  displayActive   = true;

  _splash();
  _tft->fillScreen(COLOR_BG);

  _pgTimer  = millis();
  _drawTimer = 0;
  _inited   = true;
  diagDisplayReason = "ok";

  Serial.println("[Display] initDisplay() OK");
  return true;
}

inline void handleDisplay() {
  if (!_inited || !displayDetected || !displayActive || !_sprOk || !_tft || !_spr) return;
  if (_resetOverlayActive) return;

  uint32_t now = millis();

#if !defined(FW_ROLE_REPEATER)
  if (now - _pgTimer >= _PG_MS) {
#if defined(FW_ROLE_NODE)
    uint8_t active[MAX_LOCAL_BMS];
    uint8_t cnt = _collectNodeActiveSlots(active);
    if (_pg == 2) {
      _nodeActiveSlotPos = (_nodeActiveSlotPos + 1) % cnt;
      _pg = 0; // Cycle Dashboard -> Cells -> Status for each occupied slot
    } else {
      _pg = (_pg + 1) % _PG_CNT;
    }
#else
    _pg = (_pg + 1) % _PG_CNT;
#endif
    _pgTimer = now;
    _drawTimer = 0;
  }
#endif

  if (now - _drawTimer < _DRAW_MS) return;
  _drawTimer = now;

#if defined(FW_ROLE_HUB)
  switch (_pg) {
    case 0: _renderHubOverview();   break;
    case 1: _renderHubNodeDetail(); break;
    case 2: _renderHubStatus();     break;
    default: _renderHubOverview();  break;
  }
#elif defined(FW_ROLE_REPEATER)
  _renderRepeaterScreen();
#else
  switch (_pg) {
    case 0: _renderNodeDashboard(); break;
    case 1: _renderNodeCells();     break;
    case 2: _renderNodeStatus();    break;
    default: _renderNodeDashboard(); break;
  }
#endif

  yield();
}

inline void nextDisplayPage() {
#if defined(FW_ROLE_HUB)
  if (_pg == 1) {
    selectedHubNode = (selectedHubNode % MESH_MAX_NODES) + 1;
  } else {
    _pg = (_pg + 1) % _PG_CNT;
  }
#elif defined(FW_ROLE_NODE)
  uint8_t active[MAX_LOCAL_BMS];
  uint8_t cnt = _collectNodeActiveSlots(active);
  if (_pg == 2) {
    _nodeActiveSlotPos = (_nodeActiveSlotPos + 1) % cnt;
    _pg = 0;
  } else {
    _pg = (_pg + 1) % _PG_CNT;
  }
#else
  _pg = (_pg + 1) % _PG_CNT;
#endif
  _pgTimer = millis();
  _drawTimer = 0;
}

inline void nextHubNode() {
  selectedHubNode = (selectedHubNode % MESH_MAX_NODES) + 1;
  _drawTimer = 0;
}

inline void selectHubNode(uint8_t id) {
  if (id >= 1 && id <= MESH_MAX_NODES) {
    selectedHubNode = id;
    _drawTimer = 0;
  }
}

inline void setDisplayBrightness(uint8_t brt) {
  _brt = brt;
  if (!_inited || !displayDetected || !_tft) return;
  _tft->setBrightness(brt);
}

inline void setDisplayPower(bool on) {
  displayActive = on;
  if (!on) {
    diagDisplayReason = "power_off";
    diagLogEvent(DIAG_EVT_DISPLAY, DIAG_LVL_INFO, "Display power off");
  } else if (_inited && displayDetected) {
    diagDisplayReason = "ok";
  }
  if (!_inited || !displayDetected || !_tft) return;
  _tft->setBrightness(on ? _brt : 0);
  if (!on) _tft->fillScreen(COLOR_BG);
}

inline void setPageInterval(uint32_t ms) {
  _PG_MS = ms;
}

// ─── OTA Display Feedback ──────────────────────────
inline void otaUpdateStart() {
  if (!_inited || !displayActive || !_tft) return;
  _tft->fillScreen(COLOR_BG);
  _tft->fillRoundRect(10, 40, SCRW - 20, 150, 8, COLOR_CARD);
  _tft->drawRoundRect(10, 40, SCRW - 20, 150, 8, COLOR_BORDER);

  _drawTextUi(*_tft, UI_FONT_MD, SCRW / 2, 66,
              STR_OTA_TITLE, COLOR_ACC, MC_DATUM);
  _drawTextUi(*_tft, UI_FONT_SM, SCRW / 2, 94,
              STR_OTA_DOWNLOADING, COLOR_TEXT, MC_DATUM);

  _tft->fillRoundRect(22, 114, SCRW - 44, 16, 4, COLOR_BG);
  _tft->drawRoundRect(22, 114, SCRW - 44, 16, 4, COLOR_BORDER);
}

inline void otaUpdateProgress(int percent) {
  if (!_inited || !displayActive || !_tft) return;
  int p = percent < 0 ? 0 : percent > 100 ? 100 : percent;
  int16_t maxW = SCRW - 48;
  int16_t pw = (maxW * p) / 100;
  if (pw > 0) _tft->fillRoundRect(24, 116, pw, 12, 3, COLOR_GREEN);

  _tft->fillRect(22, 140, SCRW - 44, 24, COLOR_CARD);
  char pBuf[24];
  snprintf(pBuf, sizeof(pBuf), STR_OTA_PROGRESS_FMT, p);
  _drawTextUi(*_tft, UI_FONT_SM, SCRW / 2, 152, pBuf, COLOR_TEXT, MC_DATUM);
}

inline void otaUpdateComplete() {
  if (!_inited || !displayActive || !_tft) return;
  _tft->fillScreen(COLOR_BG);
  _tft->fillRoundRect(10, 70, SCRW - 20, 120, 8, COLOR_CARD);
  _tft->drawRoundRect(10, 70, SCRW - 20, 120, 8, COLOR_GREEN);

  _drawTextUi(*_tft, UI_FONT_MD, SCRW / 2, 110,
              STR_OTA_SUCCESS, COLOR_GREEN, MC_DATUM);
  _drawTextUi(*_tft, UI_FONT_SM, SCRW / 2, 144,
              STR_OTA_REBOOTING, COLOR_TEXT, MC_DATUM);
  delay(800);
}

inline void displayResetCountdown(int secLeft) {
  if (!_inited || !displayDetected || !displayActive || !_tft) return;
  if (!_resetOverlayActive) {
    _resetOverlayActive = true;
    _lastResetCountdownSec = -1;
    _tft->fillScreen(COLOR_BG);
    _tft->fillRoundRect(10, 56, SCRW - 20, 178, 8, COLOR_CARD);
    _tft->drawRoundRect(10, 56, SCRW - 20, 178, 8, COLOR_RED);
    _drawTextUi(*_tft, UI_FONT_MD, SCRW / 2, 92,
                STR_DISP_RESET_TITLE, COLOR_RED, MC_DATUM);
    _drawTextUi(*_tft, UI_FONT_SM, SCRW / 2, 184,
                STR_DISP_RESET_RELEASE_HINT, COLOR_TEXT, MC_DATUM);
  }
  if (secLeft != _lastResetCountdownSec) {
    _lastResetCountdownSec = secLeft;
    _tft->fillRect(18, 118, SCRW - 36, 42, COLOR_CARD);
    char buf[48];
    snprintf(buf, sizeof(buf), STR_DISP_RESET_COUNTDOWN_FMT, secLeft);
    _drawTextUi(*_tft, UI_FONT_MD, SCRW / 2, 138, buf, COLOR_YELLOW, MC_DATUM);
  }
}

inline void displayResetCancel() {
  if (!_resetOverlayActive) return;
  _resetOverlayActive = false;
  _lastResetCountdownSec = -1;
  _drawTimer = 0;
  if (_inited && displayDetected && displayActive && _tft) {
    _tft->fillScreen(COLOR_BG);
  }
}

inline void displayResettingNotice() {
  if (!_inited || !displayDetected || !displayActive || !_tft) return;
  _resetOverlayActive = true;
  _lastResetCountdownSec = -1;
  _tft->fillScreen(COLOR_BG);
  _tft->fillRoundRect(10, 76, SCRW - 20, 120, 8, COLOR_CARD);
  _tft->drawRoundRect(10, 76, SCRW - 20, 120, 8, COLOR_RED);
  _drawTextUi(*_tft, UI_FONT_MD, SCRW / 2, 136,
              STR_DISP_RESETTING, COLOR_YELLOW, MC_DATUM);
}

#endif // NO_DISPLAY
