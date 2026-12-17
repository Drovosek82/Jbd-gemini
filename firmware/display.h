// display.h — LovyanGFX Flicker-Free ST7789 240×320 Display Module
// Board:   ESP32-S3 Super Mini / ESP32-S3 FH4R2 (2MB PSRAM)
// Screen:  GMT020-02 (COG ST7789V, 240×320, SPI 4-line)
// Library: LovyanGFX (lgfx_config.h)
//
// Palette:
//   BG   = 0x0A111B (0x0883) — Deep Navy Background
//   CARD = 0x14202F (0x1106) — Dark Elevated Card
//   ACC  = 0x7DD3FC (0x7EBF) — Light Cyan Accent
//
// Rendering:
//   80px LGFX_Sprite (240×80) DMA double-buffered slice pipeline for 100% flicker-free UI.
//   Supports 3 Roles:
//     1. ROLE_BMS_NODE — Battery Dashboard, Detailed Cells Grid, Node System Status
//     2. ROLE_WIFI_HUB — Hub Overview (10-Battery Mesh Fleet), Node Detail, Hub System Status
//     3. ROLE_REPEATER — Compact Repeater Stats (Relayed Packets, Dedup Filter, Activity)
// ─────────────────────────────────────────────────────────

#pragma once

#include <WiFi.h>
#include "GLOBAL_STATE.h"

#ifdef NO_DISPLAY

// ─── NO_DISPLAY Stubs (ESP32-S3 headless / ESP32-C3) ────
inline bool initDisplay() {
  displayDetected = false;
  displayActive = false;
  return false;
}

inline void handleDisplay() {}

inline void nextDisplayPage() {}

inline void nextHubNode() {
  selectedHubNode = (selectedHubNode % MESH_MAX_NODES) + 1;
}

inline void selectHubNode(uint8_t id) {
  if (id >= 1 && id <= MESH_MAX_NODES) {
    selectedHubNode = id;
  }
}

inline void setDisplayBrightness(uint8_t) {}

inline void setDisplayPower(bool) {
  displayActive = false;
}

inline void setPageInterval(uint32_t) {}

inline void otaUpdateStart() {}
inline void otaUpdateProgress(int) {}
inline void otaUpdateComplete() {}

#else

#include "lgfx_config.h"
#include "espnow_mesh.h"
#include <utils.h>
#include <fonts/segoeuiUkr8.h>
#include <fonts/segoeuibUkr12.h>

// ─── Color Palette (RGB565 matching web dashboard) ────
static constexpr uint16_t _rgb565(uint8_t r, uint8_t g, uint8_t b) {
  return (uint16_t)(((r & 0xF8) << 8) | ((g & 0xFC) << 3) | (b >> 3));
}

#define COLOR_BG        _rgb565(5, 11, 26)     // #050b1a глибокий темно-синій фон
#define COLOR_CARD      _rgb565(13, 24, 48)    // #0d1830 картка
#define COLOR_CARD_HI   _rgb565(19, 35, 69)    // #132345 активна/виділена картка
#define COLOR_BORDER    _rgb565(28, 43, 74)    // #1c2b4a рамка карток
#define COLOR_TEXT      _rgb565(230, 237, 247) // #e6edf7 основний текст
#define COLOR_MUTED     _rgb565(141, 162, 189) // #8da2bd приглушений текст
#define COLOR_OFFLINE   _rgb565(71, 85, 105)   // #475569 неактивний / офлайн
#define COLOR_ACC       _rgb565(34, 211, 238)  // #22d3ee бірюзовий акцент
#define COLOR_GREEN     _rgb565(52, 211, 153)  // #34d399 зелений (норма / онлайн / заряд)
#define COLOR_YELLOW    _rgb565(251, 191, 36)  // #fbbf24 жовтий (попередження / нагрів)
#define COLOR_RED       _rgb565(248, 113, 113) // #f87171 червоний (аварія / захист)
#define COLOR_VIOLET    _rgb565(167, 139, 250) // #a78bfa фіолетовий (інвертор)
#define COLOR_BLUE      _rgb565(56, 189, 248)  // #38bdf8 холодний датчик

// ─── Dimensions & Slices ──────────────────────────────
#define SCRW            240
#define SCRH            320
#define SPRITE_H        80       // 80px DMA спрайт (38.4 KB)

// ─── LovyanGFX Instance & 80px Sprite ─────────────────
static LGFX _tft;
static LGFX_Sprite _spr(&_tft);

// ─── State ────────────────────────────────────────────
static uint8_t   _pg        = 0;
static uint8_t   _PG_CNT    = 3;
static uint32_t  _pgTimer   = 0;
static uint32_t  _PG_MS     = 7000;   // авто-перемикання сторінок кожні 7 с
static uint32_t  _drawTimer = 0;
static uint32_t  _DRAW_MS   = 1000;   // оновлення 1 раз на секунду
static uint8_t   _brt       = 220;    // PWM яскравість (0-255)
static bool      _inited    = false;
static bool      _sprOk     = false;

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
  uint8_t n = (count > 0 && count <= 6) ? count : 3;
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

static inline uint16_t _cellDevColor(float diffMv) {
  if (diffMv > 80.0f) return COLOR_RED;
  if (diffMv > 40.0f) return COLOR_YELLOW;
  if (diffMv > 15.0f) return COLOR_ACC;
  return COLOR_GREEN;
}

static void _beginSlice() {
  if (!_sprOk) return;
  _spr.fillRect(0, 0, SCRW, SPRITE_H, COLOR_BG);
}

static void _pushSlice(uint8_t sliceIdx) {
  if (!_sprOk) return;
  _spr.pushSprite(0, sliceIdx * SPRITE_H);
}

// ─── Ukrainian Font Wrapper (Ukr_GFX_fonts, zero heap) ─
// Перекодування UTF-8 -> коди гліфів Ukr_GFX_fonts у стековий буфер
// з вимкненим внутрішнім UTF-8 декодером LovyanGFX (utf8_switch = false).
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
      dst[out++] = (char)first;
      continue;
    }
    if ((first & 0xE0) == 0xC0) {
      if (!src[i]) break;
      uint8_t second = (uint8_t)src[i++];
      if (first == 208) {
        uint8_t n = second;
        switch (second) {
          case 129: n = 192; break; // Ё
          case 132: n = 194; break; // Є
          case 134: n = 196; break; // І
          case 135: n = 198; break; // Ї
        }
        dst[out++] = (char)n;
      } else if (first == 209) {
        uint8_t n = second;
        switch (second) {
          case 145: n = 193; break; // ё
          case 148: n = 195; break; // є
          case 150: n = 197; break; // і
          case 151: n = 199; break; // ї
        }
        dst[out++] = (char)n;
      } else if (first == 210) {
        if (second == 144) dst[out++] = (char)200;      // Ґ
        else if (second == 145) dst[out++] = (char)201; // ґ
      } else if (first == 194 && second == 176) {
        dst[out++] = (char)0xCC; // ° (U+00B0)
      } else if (first == 202 && second == 188) {
        dst[out++] = '\'';       // ʼ (U+02BC)
      }
      continue;
    }
    if ((first & 0xF0) == 0xE0) {
      uint8_t b2 = src[i] ? (uint8_t)src[i++] : 0;
      uint8_t b3 = (b2 && src[i]) ? (uint8_t)src[i++] : 0;
      if (first == 0xE2 && b2 == 0x80 && (b3 == 0x98 || b3 == 0x99)) {
        dst[out++] = '\''; // ’
      } else if (first == 0xE2 && b2 == 0x80 && (b3 == 0x93 || b3 == 0x94)) {
        dst[out++] = '-';  // – / —
      } else if (first == 0xE2 && b2 == 0x82 && b3 == 0xB4) {
        dst[out++] = (char)0xCA; // ₴
      }
      continue;
    }
    if ((first & 0xF8) == 0xF0) {
      if (src[i]) i++;
      if (src[i]) i++;
      if (src[i]) i++;
      continue;
    }
  }
  dst[out] = '\0';
}

static inline void _drawTextUa(lgfx::LGFXBase& target, const GFXfont* font,
                               int16_t x, int16_t y, const char* text,
                               uint16_t color, uint8_t datum = TL_DATUM) {
  char enc[128];
  _encodeUa(text, enc, sizeof(enc));
  target.setFont(font);
  target.setTextDatum(datum);
  target.setTextColor(color);
  target.drawString(enc, x, y);
}

static inline void _sprTextUa(int16_t yOff, int16_t x, int16_t screenY,
                              const char* text, uint16_t color,
                              uint8_t datum = TL_DATUM,
                              const GFXfont* font = &segoeuiUkr8) {
  int16_t ly = screenY + yOff;
  if (ly < -36 || ly > SPRITE_H + 36) return;
  _drawTextUa(_spr, font, x, ly, text, color, datum);
}

static inline void _sprTextAscii(int16_t yOff, int16_t x, int16_t screenY,
                                 const char* text, uint16_t color,
                                 uint8_t datum = TL_DATUM,
                                 const lgfx::IFont* font = &fonts::Font2) {
  int16_t ly = screenY + yOff;
  if (ly < -36 || ly > SPRITE_H + 36) return;
  _spr.setFont(font);
  _spr.setTextDatum(datum);
  _spr.setTextColor(color);
  _spr.drawString(text, x, ly);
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
      snprintf(buf, len, "~ >99 год");
    } else if (mins >= 60) {
      snprintf(buf, len, "~ %lu год %02lu хв", (unsigned long)(mins / 60), (unsigned long)(mins % 60));
    } else {
      snprintf(buf, len, "~ %lu хв", (unsigned long)(mins > 0 ? mins : 1));
    }
  } else if (curr > 0.15f && nomAh > remAh + 0.05f) {
    float hrs = ((nomAh - remAh) / curr) * 1.05f;
    uint32_t mins = (uint32_t)roundf(hrs * 60.0f);
    if (mins >= 6000) {
      snprintf(buf, len, "Заряд ~ >99 год");
    } else if (mins >= 60) {
      snprintf(buf, len, "Заряд ~ %lu год %02lu хв", (unsigned long)(mins / 60), (unsigned long)(mins % 60));
    } else {
      snprintf(buf, len, "Заряд ~ %lu хв", (unsigned long)(mins > 0 ? mins : 1));
    }
  } else if (nomAh > 0.0f) {
    snprintf(buf, len, "%.0f / %.0f Ah", remAh, nomAh);
  } else {
    snprintf(buf, len, "Очікування даних");
  }
}

// ─── Slice-Aware Vector Primitives ────────────────────
static void _drawCard(int16_t yOff, int16_t x, int16_t y, int16_t w, int16_t h,
                      uint16_t fillCol, uint16_t borderCol, uint8_t r = 6) {
  int16_t ly = y + yOff;
  if (ly + h < 0 || ly >= SPRITE_H) return;
  _spr.fillRoundRect(x, ly, w, h, r, fillCol);
  _spr.drawRoundRect(x, ly, w, h, r, borderCol);
}

static void _drawDashedRect(int16_t yOff, int16_t x, int16_t y, int16_t w, int16_t h,
                            uint16_t fillCol, uint16_t borderCol) {
  int16_t ly = y + yOff;
  if (ly + h < 0 || ly >= SPRITE_H) return;
  _spr.fillRoundRect(x, ly, w, h, 4, fillCol);
  for (int16_t px = x + 3; px < x + w - 3; px += 6) {
    int16_t seg = (px + 3 <= x + w - 3) ? 3 : (x + w - 3 - px);
    if (seg > 0) {
      _spr.drawFastHLine(px, ly, seg, borderCol);
      _spr.drawFastHLine(px, ly + h - 1, seg, borderCol);
    }
  }
  for (int16_t py = ly + 3; py < ly + h - 3; py += 6) {
    int16_t seg = (py + 3 <= ly + h - 3) ? 3 : (ly + h - 3 - py);
    if (seg > 0) {
      _spr.drawFastVLine(x, py, seg, borderCol);
      _spr.drawFastVLine(x + w - 1, py, seg, borderCol);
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
    _spr.drawRoundRect(x - 2, ly - 2, w + 4, h + 4, 5, COLOR_ACC);
  }

  int16_t capH = 3;
  int16_t capW = w / 2;
  if (capW < 10) capW = 10;
  int16_t capX = x + (w - capW) / 2;
  _spr.fillRect(capX, ly, capW, capH, borderCol);

  int16_t bodyY = ly + capH;
  int16_t bodyH = h - capH;
  _spr.fillRoundRect(x, bodyY, w, bodyH, 4, selected ? COLOR_CARD_HI : COLOR_BG);
  _spr.drawRoundRect(x, bodyY, w, bodyH, 4, borderCol);

  if (offline) {
    _spr.drawLine(x + 6, bodyY + 6, x + w - 7, bodyY + bodyH - 7, COLOR_OFFLINE);
    _spr.drawLine(x + w - 7, bodyY + 6, x + 6, bodyY + bodyH - 7, COLOR_OFFLINE);
  } else {
    int16_t inX = x + 3;
    int16_t inW = w - 6;
    int16_t maxFillH = bodyH - 6;
    int16_t fillH = (int16_t)(maxFillH * _clampVal(soc / 100.0f, 0.0f, 1.0f));
    if (soc > 0 && fillH < 3) fillH = 3;
    if (fillH > 0) {
      int16_t fy = bodyY + 3 + (maxFillH - fillH);
      _spr.fillRoundRect(inX, fy, inW, fillH, 2, fillCol);
    }

    char pctBuf[8];
    snprintf(pctBuf, sizeof(pctBuf), "%d%%", soc);
    const lgfx::IFont* pf = bigPct ? (const lgfx::IFont*)&fonts::Font2 : (const lgfx::IFont*)&fonts::Font0;
    int16_t cy = bodyY + bodyH / 2;
    _spr.setFont(pf);
    _spr.setTextDatum(MC_DATUM);
    _spr.setTextColor(COLOR_BG);
    _spr.drawString(pctBuf, x + w / 2 + 1, cy + 1);
    _spr.setTextColor(COLOR_TEXT);
    _spr.drawString(pctBuf, x + w / 2, cy);

    if (fault) {
      _spr.fillCircle(x + w - 6, bodyY + 6, 4, COLOR_RED);
      _spr.setFont(&fonts::Font0);
      _spr.setTextDatum(MC_DATUM);
      _spr.setTextColor(COLOR_BG);
      _spr.drawString("!", x + w - 6, bodyY + 6);
    }
  }

  if (bottomLabel) {
    _spr.setFont(&fonts::Font0);
    _spr.setTextDatum(TC_DATUM);
    _spr.setTextColor(selected ? COLOR_ACC : (offline ? COLOR_MUTED : COLOR_TEXT));
    _spr.drawString(bottomLabel, x + w / 2, ly + h + 2);
  }
}

static void _drawArrow(int16_t yOff, int16_t x1, int16_t x2, int16_t y, int8_t dir, uint16_t color) {
  int16_t ly = y + yOff;
  if (ly < -8 || ly >= SPRITE_H + 8) return;
  if (dir == 0) {
    for (int16_t px = x1; px <= x2 - 3; px += 5) {
      _spr.drawFastHLine(px, ly, 2, COLOR_OFFLINE);
    }
    return;
  }
  _spr.drawFastHLine(x1, ly, x2 - x1 + 1, color);
  _spr.drawFastHLine(x1, ly + 1, x2 - x1 + 1, color);
  if (dir > 0) {
    _spr.fillTriangle(x2, ly, x2 - 5, ly - 4, x2 - 5, ly + 5, color);
  } else {
    _spr.fillTriangle(x1, ly, x1 + 5, ly - 4, x1 + 5, ly + 5, color);
  }
}

static void _drawHouseIcon(int16_t yOff, int16_t x, int16_t y, int16_t w, int16_t h,
                           uint16_t strokeCol, uint16_t accentCol) {
  int16_t ly = y + yOff;
  if (ly + h < 0 || ly >= SPRITE_H) return;
  int16_t midX = x + w / 2;
  int16_t roofY = ly + h * 42 / 100;
  _spr.drawLine(midX, ly + 2, x + 1, roofY, strokeCol);
  _spr.drawLine(midX, ly + 2, x + w - 2, roofY, strokeCol);
  _spr.drawLine(midX, ly + 3, x + 2, roofY, strokeCol);
  _spr.drawLine(midX, ly + 3, x + w - 3, roofY, strokeCol);

  int16_t wallX = x + 5;
  int16_t wallW = w - 10;
  int16_t wallH = ly + h - roofY - 2;
  _spr.drawRect(wallX, roofY, wallW, wallH, strokeCol);

  int16_t winW = wallW / 3;
  if (winW < 6) winW = 6;
  _spr.fillRect(midX - winW / 2, roofY + 5, winW, winW, accentCol);
}

static void _drawThermometerIcon(int16_t yOff, int16_t x, int16_t y, uint16_t color) {
  int16_t ly = y + yOff;
  if (ly + 14 < 0 || ly >= SPRITE_H) return;
  _spr.drawRoundRect(x + 2, ly, 4, 10, 2, COLOR_MUTED);
  _spr.fillCircle(x + 4, ly + 11, 3, color);
  _spr.drawFastVLine(x + 4, ly + 3, 7, color);
}

static void _drawCheckIcon(int16_t yOff, int16_t x, int16_t y, uint16_t color) {
  int16_t ly = y + yOff;
  if (ly + 10 < 0 || ly >= SPRITE_H) return;
  _spr.drawLine(x, ly + 5, x + 3, ly + 8, color);
  _spr.drawLine(x + 3, ly + 8, x + 8, ly + 1, color);
  _spr.drawLine(x, ly + 6, x + 3, ly + 9, color);
  _spr.drawLine(x + 3, ly + 9, x + 8, ly + 2, color);
}

static void _drawCrossIcon(int16_t yOff, int16_t x, int16_t y, uint16_t color) {
  int16_t ly = y + yOff;
  if (ly + 10 < 0 || ly >= SPRITE_H) return;
  _spr.drawLine(x, ly + 1, x + 7, ly + 8, color);
  _spr.drawLine(x + 7, ly + 1, x, ly + 8, color);
  _spr.drawLine(x + 1, ly + 1, x + 8, ly + 8, color);
  _spr.drawLine(x + 8, ly + 1, x + 1, ly + 8, color);
}

static void _drawAlertIcon(int16_t yOff, int16_t x, int16_t y, uint16_t color) {
  int16_t ly = y + yOff;
  if (ly + 12 < 0 || ly >= SPRITE_H) return;
  _spr.fillTriangle(x + 5, ly, x, ly + 10, x + 10, ly + 10, color);
  _spr.drawFastVLine(x + 5, ly + 3, 4, COLOR_BG);
  _spr.drawPixel(x + 5, ly + 8, COLOR_BG);
}

static void _drawPageDots(int16_t yOff, uint8_t activePage, uint8_t totalPages,
                          int16_t rightX, int16_t centerY) {
  int16_t ly = centerY + yOff;
  if (ly < -6 || ly >= SPRITE_H + 6) return;
  for (uint8_t i = 0; i < totalPages; i++) {
    int16_t cx = rightX - (int16_t)(totalPages - 1 - i) * 10 - 3;
    if (i == activePage) {
      _spr.fillCircle(cx, ly, 3, COLOR_ACC);
    } else {
      _spr.drawCircle(cx, ly, 3, COLOR_MUTED);
    }
  }
}

static void _drawTopBarBase(int16_t yOff, const char* title) {
  if (yOff > 0 || yOff + 24 < 0) return;
  _spr.fillRect(0, yOff, SCRW, 24, COLOR_CARD);
  _spr.drawFastHLine(0, 23 + yOff, SCRW, COLOR_BORDER);
  _sprTextUa(yOff, 6, 12, title, COLOR_ACC, ML_DATUM, &segoeuibUkr12);
}

// ═══════════════════════════════════════════════════════
//  1. ROLE_BMS_NODE — ВУЗОЛ БІЛЯ БАТАРЕЇ
// ═══════════════════════════════════════════════════════

// Page 0: Node Dashboard
static void _renderNodeDashboard() {
  float volt = bmsData.totalVoltage;
  float curr = bmsData.current;
  bool isChg = (curr > 0.15f);
  bool isDsg = (curr < -0.15f);
  float pwr = volt * curr;
  uint8_t soc = bmsData.soc;

  uint16_t mxMv = 0, mnMv = 9999;
  uint32_t sumMv = 0;
  uint8_t activeCells = 0;
  uint8_t cellCount = bmsData.cellCount > 0 ? bmsData.cellCount : 16;
  if (cellCount > 24) cellCount = 24;
  for (uint8_t i = 0; i < cellCount; i++) {
    uint16_t mv = (uint16_t)(bmsData.cellVoltages[i] * 1000.0f);
    if (mv > 0) {
      if (mv > mxMv) mxMv = mv;
      if (mv < mnMv) mnMv = mv;
      sumMv += mv;
      activeCells++;
    }
  }
  uint16_t deltaMv = (mxMv >= mnMv && mnMv < 9999) ? (mxMv - mnMv) : 0;
  float meanV = activeCells > 0 ? ((float)sumMv / activeCells / 1000.0f) : 0.0f;

  char hdrBuf[28];
  snprintf(hdrBuf, sizeof(hdrBuf), "ВУЗОЛ #%d", nodeId);

  char socVoltBuf[16];
  snprintf(socVoltBuf, sizeof(socVoltBuf), "%.2f V", volt);

  char ahBuf[28];
  snprintf(ahBuf, sizeof(ahBuf), "%.1f / %.0f Ah", bmsData.capacityRemaining, bmsData.capacityTotal);

  char currBuf[16];
  snprintf(currBuf, sizeof(currBuf), "%+.1f A", curr);

  char pwrBuf[20];
  _formatWatts(pwr, pwrBuf, sizeof(pwrBuf));

  char dvBuf[40];
  snprintf(dvBuf, sizeof(dvBuf), "dV: %dmV | Цикл: %d", deltaMv, bmsData.cycleCount);

  float t1 = bmsData.temperatures[0];
  float t2 = bmsData.temperatures[1];
  float tMos = bmsData.temperatures[2];
  bool chgOn = (bmsData.fetStatus & 0x01) != 0;
  bool dsgOn = (bmsData.fetStatus & 0x02) != 0;
  uint16_t ps = bmsData.protectionStatus;

  char t1Str[16], t2Str[16], tMosStr[16];
  snprintf(t1Str, sizeof(t1Str), "T1:%.0f°", t1);
  snprintf(t2Str, sizeof(t2Str), "T2:%.0f°", t2);
  snprintf(tMosStr, sizeof(tMosStr), "MOS:%.0f°", tMos);

  char chBuf[24];
  snprintf(chBuf, sizeof(chBuf), "ESP-NOW ch%d", hubChannel);

  for (uint8_t s = 0; s < 4; s++) {
    int16_t yOff = -(int16_t)(s * SPRITE_H);
    _beginSlice();

    // Header (0..24)
    if (s == 0) {
      _drawTopBarBase(yOff, hdrBuf);
      _spr.fillCircle(SCRW - 36, 12, 3, wifiConnected ? COLOR_GREEN : COLOR_OFFLINE);
      _sprTextAscii(yOff, SCRW - 26, 12, "W", COLOR_MUTED, ML_DATUM, &fonts::Font0);
      _spr.fillCircle(SCRW - 14, 12, 3, bmsConnected ? COLOR_GREEN : COLOR_RED);
      _sprTextAscii(yOff, SCRW - 6, 12, "B", COLOR_MUTED, ML_DATUM, &fonts::Font0);
    }

    // Card 1: SoC Battery + Voltage (y = 28..106)
    _drawCard(yOff, 6, 28, SCRW - 12, 78, COLOR_CARD, COLOR_BORDER, 8);
    uint16_t socCol = bmsConnected ? _socColor(soc) : COLOR_OFFLINE;
    _drawBattery(yOff, 14, 36, 40, 62, soc, socCol, socCol, false, !bmsConnected, ps != 0, false);

    _sprTextUa(yOff, 64, 38,
               isChg ? "ЗАРЯД" : isDsg ? "РОЗРЯД" : "СПОКІЙ",
               isChg ? COLOR_GREEN : isDsg ? COLOR_YELLOW : COLOR_MUTED,
               TL_DATUM, &segoeuiUkr8);

    const char* nPtr = nodeName.length() > 0 ? safeCStr(nodeName.c_str(), "Node") : "Node";
    _sprTextUa(yOff, SCRW - 14, 38, nPtr, COLOR_MUTED, TR_DATUM, &segoeuiUkr8);

    _sprTextAscii(yOff, 64, 58, socVoltBuf, COLOR_TEXT, TL_DATUM, &fonts::Font4);
    _sprTextAscii(yOff, 64, 88, ahBuf, COLOR_MUTED, TL_DATUM, &fonts::Font2);

    // Card 2: Current & Power (y = 112..182)
    _drawCard(yOff, 6, 112, SCRW - 12, 70, COLOR_CARD, COLOR_BORDER, 8);
    _sprTextUa(yOff, 14, 118, "СТРУМ", COLOR_MUTED, TL_DATUM, &segoeuiUkr8);
    _sprTextUa(yOff, SCRW - 14, 118, "ПОТУЖНІСТЬ", COLOR_MUTED, TR_DATUM, &segoeuiUkr8);

    _sprTextAscii(yOff, 14, 134, currBuf,
                  isChg ? COLOR_GREEN : isDsg ? COLOR_YELLOW : COLOR_TEXT,
                  TL_DATUM, &fonts::Font4);
    _sprTextAscii(yOff, SCRW - 14, 138, pwrBuf, COLOR_ACC, TR_DATUM, &fonts::Font2);
    _sprTextUa(yOff, 14, 165, dvBuf, COLOR_MUTED, TL_DATUM, &segoeuiUkr8);

    // Card 3: Temps, MOSFET & Protection (y = 188..252)
    _drawCard(yOff, 6, 188, SCRW - 12, 64, COLOR_CARD, COLOR_BORDER, 8);
    _drawThermometerIcon(yOff, 13, 193, _tempColor(_getMaxTemp(bmsData.temperatures, 3)));
    _sprTextUa(yOff, 26, 194, t1Str, _tempColor(t1), TL_DATUM, &segoeuiUkr8);
    _sprTextUa(yOff, 84, 194, t2Str, _tempColor(t2), TL_DATUM, &segoeuiUkr8);
    _sprTextUa(yOff, 144, 194, tMosStr, _tempColor(tMos), TL_DATUM, &segoeuiUkr8);

    // MOSFET badges
    _drawCard(yOff, 14, 212, 54, 18, chgOn ? COLOR_CARD_HI : COLOR_BG, chgOn ? COLOR_GREEN : COLOR_BORDER, 4);
    _sprTextAscii(yOff, 41, 221, "CHG", chgOn ? COLOR_GREEN : COLOR_OFFLINE, MC_DATUM, &fonts::Font0);

    _drawCard(yOff, 74, 212, 54, 18, dsgOn ? COLOR_CARD_HI : COLOR_BG, dsgOn ? COLOR_GREEN : COLOR_BORDER, 4);
    _sprTextAscii(yOff, 101, 221, "DSG", dsgOn ? COLOR_GREEN : COLOR_OFFLINE, MC_DATUM, &fonts::Font0);

    if (ps == 0) {
      _drawCheckIcon(yOff, 14, 236, COLOR_GREEN);
      _sprTextUa(yOff, 28, 234, "Захист: НОРМА", COLOR_GREEN, TL_DATUM, &segoeuiUkr8);
    } else {
      _drawAlertIcon(yOff, 14, 235, COLOR_RED);
      char psBuf[32];
      snprintf(psBuf, sizeof(psBuf), "ЗАХИСТ: 0x%04X", ps);
      _sprTextUa(yOff, 28, 234, psBuf, COLOR_RED, TL_DATUM, &segoeuiUkr8);
    }

    // Card 4: Mini cell bars (y = 256..298)
    _drawCard(yOff, 6, 256, SCRW - 12, 42, COLOR_CARD, COLOR_BORDER, 8);
    int16_t numBars = cellCount > 16 ? 16 : cellCount;
    int16_t barW = 10;
    int16_t gap = (SCRW - 28 - (numBars * barW)) / (numBars > 1 ? (numBars - 1) : 1);
    if (gap < 2) gap = 2;
    float mnV = mnMv / 1000.0f;
    float mxV = mxMv / 1000.0f;
    float rng = (mxV - mnV) > 0.01f ? (mxV - mnV) : 0.05f;

    if (yOff + 290 >= 0 && yOff + 260 < SPRITE_H) {
      for (uint8_t i = 0; i < numBars; i++) {
        float cv = bmsData.cellVoltages[i];
        int16_t bx = 14 + i * (barW + gap);
        bool isBal = (i < 16) ? (((bmsData.balanceStatus >> i) & 1) != 0) : false;
        float pct = _clampVal((cv - (mnV - 0.02f)) / (rng + 0.04f), 0.12f, 1.0f);
        int16_t bh = (int16_t)(22 * pct);
        uint16_t bCol = isBal ? COLOR_YELLOW : _cellDevColor(fabsf(cv - meanV) * 1000.0f);
        _spr.fillRect(bx, 262 + yOff + (22 - bh), barW, bh, bCol);
      }
    }
    _sprTextUa(yOff, 14, 285, "Комірки (відхилення)", COLOR_MUTED, TL_DATUM, &segoeuiUkr8);

    // Footer (302..320)
    _sprTextAscii(yOff, 10, 310, chBuf, COLOR_MUTED, ML_DATUM, &fonts::Font0);
    _drawPageDots(yOff, 0, 3, SCRW - 10, 310);

    _pushSlice(s);
  }
}

// Page 1: Detailed Cell Voltages Bars (4x4 grid colored by deviation from mean)
static void _renderNodeCells() {
  uint8_t n = bmsData.cellCount > 0 ? bmsData.cellCount : 16;
  if (n > 24) n = 24;

  float mnV = 99.0f, mxV = 0.0f, sumV = 0.0f;
  uint8_t activeCnt = 0;
  for (uint8_t i = 0; i < n; i++) {
    float v = bmsData.cellVoltages[i];
    if (v > 0.0f) {
      if (v > mxV) mxV = v;
      if (v < mnV) mnV = v;
      sumV += v;
      activeCnt++;
    }
  }
  float meanV = activeCnt > 0 ? (sumV / activeCnt) : 0.0f;
  float deltaMv = (activeCnt > 0 && mxV >= mnV) ? ((mxV - mnV) * 1000.0f) : 0.0f;
  float span = (mxV - mnV) > 0.01f ? (mxV - mnV) : 0.04f;

  char hBuf[24];
  snprintf(hBuf, sizeof(hBuf), "КОМІРКИ");
  char dBuf[28];
  snprintf(dBuf, sizeof(dBuf), "%dS | dV: %.0f mV", n, deltaMv);
  char avgBuf[24];
  snprintf(avgBuf, sizeof(avgBuf), "Сер: %.3f V", meanV);

  uint8_t shownCells = n > 16 ? 16 : n;

  for (uint8_t s = 0; s < 4; s++) {
    int16_t yOff = -(int16_t)(s * SPRITE_H);
    _beginSlice();

    if (s == 0) {
      _drawTopBarBase(yOff, hBuf);
      _sprTextAscii(yOff, SCRW - 8, 12, dBuf,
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

      float cv = bmsData.cellVoltages[cIdx];
      bool isBal = (cIdx < 16)
                     ? (((bmsData.balanceStatus >> cIdx) & 1) != 0)
                     : (((bmsData.balanceStatusHigh >> (cIdx - 16)) & 1) != 0);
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

      // Deviation bar inside cell card
      int16_t barX = cellX + 5;
      int16_t barY = cellY + 18 + yOff;
      int16_t barW = cellW - 10;
      _spr.fillRoundRect(barX, barY, barW, 12, 3, COLOR_BG);
      if (cv > 0.0f) {
        float pct = _clampVal((cv - (mnV - 0.005f)) / (span + 0.01f), 0.2f, 1.0f);
        int16_t fillW = (int16_t)(barW * pct);
        if (fillW < 4) fillW = 4;
        _spr.fillRoundRect(barX, barY, fillW, 12, 3, barCol);
      }

      char vStr[8];
      snprintf(vStr, sizeof(vStr), "%.3f", cv);
      _sprTextAscii(yOff, cellX + cellW / 2, cellY + 46, vStr, COLOR_TEXT, MC_DATUM, &fonts::Font2);
    }

    if (s == 3) {
      _sprTextUa(yOff, 10, 310, avgBuf, COLOR_MUTED, ML_DATUM, &segoeuiUkr8);
      _drawPageDots(yOff, 1, 3, SCRW - 10, 310);
    }

    _pushSlice(s);
  }
}

// Page 2: System Status & Network Node Info
static void _renderNodeStatus() {
  char wfBuf[48];
  if (wifiConnected) {
    String staIpStr = WiFi.localIP().toString();
    snprintf(wfBuf, sizeof(wfBuf), "STA: %s", safeCStr(staIpStr.c_str(), "0.0.0.0"));
  } else {
    snprintf(wfBuf, sizeof(wfBuf), "STA: Відключено");
  }

  String apIpStr = WiFi.softAPIP().toString();
  char apBuf[40];
  snprintf(apBuf, sizeof(apBuf), "AP:  %s", safeCStr(apIpStr.c_str(), "192.168.4.1"));

  char macBuf[40];
  snprintf(macBuf, sizeof(macBuf), "MAC: %s", BMS_MAC.length() > 0 ? safeCStr(BMS_MAC.c_str(), "--") : "--");

  char infBuf[40];
  snprintf(infBuf, sizeof(infBuf), "Дата: %s", bmsData.productionDate.length() > 0 ? safeCStr(bmsData.productionDate.c_str(), "--") : "--");

  char rBuf[48];
  snprintf(rBuf, sizeof(rBuf), "Роль: Вузол #%d (NODE)", nodeId);

  char chBuf[40];
  snprintf(chBuf, sizeof(chBuf), "Канал: ch%d | TTL: 3", hubChannel);

  bool hubOk = (lastHubHeartbeat > 0) && (millis() - lastHubHeartbeat <= 45000);

  char hwBuf[36];
  snprintf(hwBuf, sizeof(hwBuf), "Heap: %d KB", (int)(ESP.getFreeHeap() / 1024));

  for (uint8_t s = 0; s < 4; s++) {
    int16_t yOff = -(int16_t)(s * SPRITE_H);
    _beginSlice();

    if (s == 0) _drawTopBarBase(yOff, "СТАТУС ВУЗЛА");

    // Card 1: WiFi (28..92)
    _drawCard(yOff, 6, 28, SCRW - 12, 64, COLOR_CARD, COLOR_BORDER, 8);
    _sprTextUa(yOff, 14, 34, "WI-FI ЗВ'ЯЗОК", COLOR_MUTED, TL_DATUM, &segoeuiUkr8);
    _sprTextUa(yOff, 14, 52, wfBuf, wifiConnected ? COLOR_GREEN : COLOR_TEXT, TL_DATUM, &segoeuiUkr8);
    _sprTextUa(yOff, 14, 70, apBuf, COLOR_TEXT, TL_DATUM, &segoeuiUkr8);

    // Card 2: BLE BMS (98..172)
    _drawCard(yOff, 6, 98, SCRW - 12, 74, COLOR_CARD, COLOR_BORDER, 8);
    _sprTextUa(yOff, 14, 104, "BLUETOOTH BMS (JBD)", COLOR_MUTED, TL_DATUM, &segoeuiUkr8);
    if (bmsConnected) {
      _drawCheckIcon(yOff, 14, 123, COLOR_GREEN);
      _sprTextUa(yOff, 28, 121, "ПІДКЛЮЧЕНО", COLOR_GREEN, TL_DATUM, &segoeuiUkr8);
    } else {
      _drawCrossIcon(yOff, 14, 123, COLOR_RED);
      _sprTextUa(yOff, 28, 121, "ВІДКЛЮЧЕНО (ПОШУК)", COLOR_RED, TL_DATUM, &segoeuiUkr8);
    }
    _sprTextUa(yOff, 14, 139, macBuf, COLOR_TEXT, TL_DATUM, &segoeuiUkr8);
    _sprTextUa(yOff, 14, 155, infBuf, COLOR_MUTED, TL_DATUM, &segoeuiUkr8);

    // Card 3: Mesh (178..250)
    _drawCard(yOff, 6, 178, SCRW - 12, 72, COLOR_CARD, COLOR_BORDER, 8);
    _sprTextUa(yOff, 14, 184, "МЕРЕЖА ESP-NOW", COLOR_MUTED, TL_DATUM, &segoeuiUkr8);
    _sprTextUa(yOff, 14, 202, rBuf, COLOR_ACC, TL_DATUM, &segoeuiUkr8);
    _sprTextUa(yOff, 14, 218, chBuf, COLOR_TEXT, TL_DATUM, &segoeuiUkr8);
    _sprTextUa(yOff, 14, 234,
               hubOk ? "Хаб: НА ЗВ'ЯЗКУ" : "Хаб: ОЧІКУВАННЯ...",
               hubOk ? COLOR_GREEN : COLOR_YELLOW, TL_DATUM, &segoeuiUkr8);

    // Card 4: Hardware (256..298)
    _drawCard(yOff, 6, 256, SCRW - 12, 42, COLOR_CARD, COLOR_BORDER, 8);
    _sprTextUa(yOff, 14, 261, "ПАМ'ЯТЬ ESP32", COLOR_MUTED, TL_DATUM, &segoeuiUkr8);
    _sprTextUa(yOff, 14, 278, hwBuf, COLOR_TEXT, TL_DATUM, &segoeuiUkr8);

    _sprTextUa(yOff, 10, 310, "Сторінка 3/3", COLOR_MUTED, ML_DATUM, &segoeuiUkr8);
    _drawPageDots(yOff, 2, 3, SCRW - 10, 310);

    _pushSlice(s);
  }
}

// ═══════════════════════════════════════════════════════
//  2. ROLE_WIFI_HUB — ЦЕНТРАЛЬНИЙ ХАБ МЕРЕЖІ
// ═══════════════════════════════════════════════════════

// Page 0: Hub Overview (Zones 0..24, 28..140, 144..270, 274..320)
static void _renderHubOverview() {
  float totPwr = 0.0f;
  float totCurr = 0.0f;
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

  if (hubNodes != nullptr) {
    for (uint8_t i = 0; i < MESH_MAX_NODES; i++) {
      if (isHubNodeOnline(i)) {
        onlineCnt++;
        totCurr += hubNodes[i].current;
        totPwr  += (hubNodes[i].totalVoltage * hubNodes[i].current);
        totRemAh += hubNodes[i].capacityRemaining;
        totNomAh += (hubNodes[i].capacityTotal > 0 ? hubNodes[i].capacityTotal : 100.0f);
        socSum += hubNodes[i].soc;

        if (hubNodes[i].protectionStatus != 0 && faultId == 0) {
          faultId = i + 1;
        }
        float mt = _getMaxTemp(hubNodes[i].temperatures, hubNodes[i].tempSensorCount);
        if (mt > 40.0f && mt > hotVal) {
          hotVal = mt;
          hotId = i + 1;
        }
        if (hubNodes[i].soc <= 20 && hubNodes[i].soc < lowSocVal) {
          lowSocVal = hubNodes[i].soc;
          lowSocId = i + 1;
        }
      } else if (hubNodes[i].hasData) {
        seenOfflineCnt++;
        if (firstOfflineId == 0) firstOfflineId = i + 1;
      }
    }
  }

  uint8_t fleetSoc = 0;
  if (totNomAh > 0.0f) {
    fleetSoc = (uint8_t)_clampVal((totRemAh / totNomAh) * 100.0f, 0.0f, 100.0f);
  } else if (onlineCnt > 0) {
    fleetSoc = (uint8_t)(socSum / onlineCnt);
  }

  int8_t flowDir = 0;
  if (totCurr < -0.15f) flowDir = 1;       // Розряд: АКБ -> Інвертор -> Дім
  else if (totCurr > 0.15f) flowDir = -1; // Заряд: Дім/Мережа -> Інвертор -> АКБ

  char cntBuf[10];
  snprintf(cntBuf, sizeof(cntBuf), "%d/%d", onlineCnt, MESH_MAX_NODES);

  char pwrBuf[20];
  _formatWatts(totPwr, pwrBuf, sizeof(pwrBuf));

  char etaBuf[36];
  _formatRuntime(totRemAh, totNomAh, totCurr, etaBuf, sizeof(etaBuf));

  // Highest-priority alert banner
  uint16_t warnCol = COLOR_GREEN;
  uint16_t warnBorder = COLOR_BORDER;
  uint8_t warnType = 0; // 0=ok, 1=alert, 2=offline/warn
  char warnBuf[44];
  if (faultId > 0) {
    warnCol = COLOR_RED;
    warnBorder = COLOR_RED;
    warnType = 1;
    snprintf(warnBuf, sizeof(warnBuf), "Аварія захисту на #%d", faultId);
  } else if (onlineCnt == 0) {
    warnCol = COLOR_YELLOW;
    warnBorder = COLOR_BORDER;
    warnType = 2;
    snprintf(warnBuf, sizeof(warnBuf), "Очікування батарей (0/%d)", MESH_MAX_NODES);
  } else if (seenOfflineCnt > 0) {
    warnCol = COLOR_YELLOW;
    warnBorder = COLOR_YELLOW;
    warnType = 2;
    if (seenOfflineCnt == 1) {
      snprintf(warnBuf, sizeof(warnBuf), "Втрачено зв'язок: #%d", firstOfflineId);
    } else {
      snprintf(warnBuf, sizeof(warnBuf), "Офлайн батарей: %d", seenOfflineCnt);
    }
  } else if (hotId > 0) {
    warnCol = COLOR_YELLOW;
    warnBorder = COLOR_YELLOW;
    warnType = 2;
    snprintf(warnBuf, sizeof(warnBuf), "Нагрів #%d: %.0f°C", hotId, hotVal);
  } else if (lowSocId > 0) {
    warnCol = COLOR_YELLOW;
    warnBorder = COLOR_YELLOW;
    warnType = 2;
    snprintf(warnBuf, sizeof(warnBuf), "Низький заряд #%d: %d%%", lowSocId, lowSocVal);
  } else {
    snprintf(warnBuf, sizeof(warnBuf), "Усе гаразд");
  }

  char chBuf[20];
  snprintf(chBuf, sizeof(chBuf), "ESP-NOW ch%d", hubChannel);

  for (uint8_t s = 0; s < 4; s++) {
    int16_t yOff = -(int16_t)(s * SPRITE_H);
    _beginSlice();

    // ─── Zone 1 (0..24 px): Top Bar ───────────────────
    if (s == 0) {
      _drawTopBarBase(yOff, "JBD BMS");
      // Wi-Fi dot + W
      _spr.fillCircle(122, 12, 3, wifiConnected ? COLOR_GREEN : COLOR_OFFLINE);
      _sprTextAscii(yOff, 127, 12, "W", wifiConnected ? COLOR_TEXT : COLOR_MUTED, ML_DATUM, &fonts::Font0);
      // MQTT dot + M
      uint16_t mqCol = mqttConnected ? COLOR_GREEN : mqttEnabled ? COLOR_YELLOW : COLOR_OFFLINE;
      _spr.fillCircle(144, 12, 3, mqCol);
      _sprTextAscii(yOff, 149, 12, "M", mqttConnected ? COLOR_TEXT : COLOR_MUTED, ML_DATUM, &fonts::Font0);
      // ESP-NOW dot + E
      _spr.fillCircle(166, 12, 3, meshInitialized ? COLOR_GREEN : COLOR_OFFLINE);
      _sprTextAscii(yOff, 171, 12, "E", meshInitialized ? COLOR_TEXT : COLOR_MUTED, ML_DATUM, &fonts::Font0);
      // Online nodes counter "9/10"
      _sprTextAscii(yOff, SCRW - 6, 12, cntBuf,
                    onlineCnt > 0 ? COLOR_GREEN : COLOR_MUTED, MR_DATUM, &fonts::Font2);
    }

    // ─── Zone 2 (28..140 px): Energy Flow + Power + ETA ─
    _drawCard(yOff, 6, 28, SCRW - 12, 112, COLOR_CARD, COLOR_BORDER, 8);

    // Left: Fleet Battery
    uint16_t fBatCol = (onlineCnt == 0) ? COLOR_OFFLINE : (faultId > 0 ? COLOR_RED : _socColor(fleetSoc));
    _drawBattery(yOff, 14, 38, 34, 46, fleetSoc, fBatCol, fBatCol, false, onlineCnt == 0, faultId > 0, false);

    // Arrow 1: Battery <-> Inverter
    _drawArrow(yOff, 52, 79, 61, flowDir, flowDir != 0 ? COLOR_ACC : COLOR_OFFLINE);

    // Center: Inverter (dashed violet border)
    _drawDashedRect(yOff, 82, 40, 76, 42, COLOR_BG, COLOR_VIOLET);
    _sprTextAscii(yOff, 120, 54, "Anenji 6.2", COLOR_TEXT, MC_DATUM, &fonts::Font0);
    _sprTextUa(yOff, 120, 69, "Інвертор", COLOR_VIOLET, MC_DATUM, &segoeuiUkr8);

    // Arrow 2: Inverter <-> House
    _drawArrow(yOff, 161, 187, 61, flowDir, flowDir != 0 ? COLOR_ACC : COLOR_OFFLINE);

    // Right: House Icon
    _drawHouseIcon(yOff, 190, 41, 34, 40, COLOR_TEXT, flowDir != 0 ? COLOR_ACC : COLOR_OFFLINE);

    // Big Power in Font4 + Runtime ETA
    uint16_t pwrCol = (flowDir > 0) ? COLOR_ACC : (flowDir < 0) ? COLOR_GREEN : COLOR_MUTED;
    _sprTextAscii(yOff, SCRW / 2, 102, pwrBuf, pwrCol, MC_DATUM, &fonts::Font4);
    _sprTextUa(yOff, SCRW / 2, 127, etaBuf, COLOR_MUTED, MC_DATUM, &segoeuiUkr8);

    // ─── Zone 3 (144..270 px): 5x2 Battery Bank ────────
    for (uint8_t i = 0; i < MESH_MAX_NODES; i++) {
      uint8_t row = i / 5;
      uint8_t col = i % 5;
      int16_t bx = 11 + col * 45;
      int16_t by = 146 + row * 63;

      bool onl = isHubNodeOnline(i);
      bool sel = (selectedHubNode == (i + 1));
      bool flt = onl && (hubNodes[i].protectionStatus != 0);
      float mt = onl ? _getMaxTemp(hubNodes[i].temperatures, hubNodes[i].tempSensorCount) : 0.0f;
      bool hot = onl && (mt > 40.0f);

      uint16_t stCol = COLOR_OFFLINE;
      if (onl) {
        if (flt) stCol = COLOR_RED;
        else if (hot || hubNodes[i].soc <= 30) stCol = (hubNodes[i].soc <= 15 || mt > 50.0f) ? COLOR_RED : COLOR_YELLOW;
        else stCol = COLOR_GREEN;
      }

      char idTag[4];
      snprintf(idTag, sizeof(idTag), "%d", i + 1);
      _drawBattery(yOff, bx, by, 38, 50,
                   onl ? hubNodes[i].soc : 0,
                   stCol, onl ? stCol : COLOR_OFFLINE,
                   sel, !onl, flt, false, idTag);
    }

    // ─── Zone 4 (274..320 px): Warning Strip & Page Dots
    _drawCard(yOff, 6, 274, SCRW - 12, 26, COLOR_CARD, warnBorder, 6);
    if (warnType == 0) {
      _drawCheckIcon(yOff, 14, 282, COLOR_GREEN);
    } else if (warnType == 1) {
      _drawAlertIcon(yOff, 14, 281, COLOR_RED);
    } else {
      _drawAlertIcon(yOff, 14, 281, COLOR_YELLOW);
    }
    _sprTextUa(yOff, 29, 287, warnBuf, warnCol, ML_DATUM, &segoeuiUkr8);

    // Bottom footer with drawn page dots
    _sprTextAscii(yOff, 10, 310, chBuf, COLOR_MUTED, ML_DATUM, &fonts::Font0);
    _drawPageDots(yOff, 0, 3, SCRW - 10, 310);

    _pushSlice(s);
  }
}

// Page 1: Hub Selected Node Detail
static void _renderHubNodeDetail() {
  if (selectedHubNode < 1 || selectedHubNode > MESH_MAX_NODES) selectedHubNode = 1;
  uint8_t nIdx = selectedHubNode - 1;
  const HubNodeState* st = (hubNodes != nullptr) ? &hubNodes[nIdx] : nullptr;
  bool onl = (st != nullptr) && isHubNodeOnline(nIdx);

  char hdrBuf[28];
  snprintf(hdrBuf, sizeof(hdrBuf), "БАТАРЕЯ #%d", selectedHubNode);

  uint8_t soc = (onl && st) ? st->soc : 0;
  float volt = (onl && st) ? st->totalVoltage : 0.0f;
  float curr = (onl && st) ? st->current : 0.0f;
  float pwr = volt * curr;
  float maxT = (onl && st) ? _getMaxTemp(st->temperatures, st->tempSensorCount) : 0.0f;
  uint16_t ps = (onl && st) ? st->protectionStatus : 0;
  bool chgOn = (onl && st) ? ((st->fetStatus & 0x01) != 0) : false;
  bool dsgOn = (onl && st) ? ((st->fetStatus & 0x02) != 0) : false;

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

  char vBuf[14], iBuf[14], tBuf[14], cBuf[28], pBuf[24], ahBuf[32];
  snprintf(vBuf, sizeof(vBuf), "%.2f V", volt);
  snprintf(iBuf, sizeof(iBuf), "%+.1f A", curr);
  snprintf(tBuf, sizeof(tBuf), "%.0f°C", maxT);
  snprintf(cBuf, sizeof(cBuf), "%.2f - %.2f V", mnC, mxC);
  _formatWatts(pwr, pBuf, sizeof(pBuf));
  snprintf(ahBuf, sizeof(ahBuf), "%.1f / %.0f Ah",
           (onl && st) ? st->capacityRemaining : 0.0f,
           (onl && st) ? st->capacityTotal : 0.0f);

  for (uint8_t s = 0; s < 4; s++) {
    int16_t yOff = -(int16_t)(s * SPRITE_H);
    _beginSlice();

    if (s == 0) {
      _drawTopBarBase(yOff, hdrBuf);
      _spr.fillCircle(SCRW - 64, 12, 3, onl ? COLOR_GREEN : COLOR_RED);
      _sprTextUa(yOff, SCRW - 8, 12, onl ? "ОНЛАЙН" : "ОФЛАЙН",
                 onl ? COLOR_GREEN : COLOR_RED, MR_DATUM, &segoeuiUkr8);
    }

    // Card 1: Big Battery on left + V, A, Max Temp, Min/Max cells on right (y = 28..146)
    _drawCard(yOff, 6, 28, SCRW - 12, 118, COLOR_CARD, COLOR_BORDER, 8);

    uint16_t batCol = !onl ? COLOR_OFFLINE : (ps != 0 ? COLOR_RED : _socColor(soc));
    _drawBattery(yOff, 16, 40, 52, 94, soc, batCol, batCol, false, !onl, ps != 0, true);

    if (onl && st) {
      const char* nLabel = (st->name[0] != '\0') ? st->name : "Node";
      _sprTextUa(yOff, 80, 36, nLabel, COLOR_MUTED, TL_DATUM, &segoeuiUkr8);
      _sprTextAscii(yOff, 80, 54, vBuf, COLOR_TEXT, TL_DATUM, &fonts::Font4);
      _sprTextAscii(yOff, 80, 82, iBuf,
                    curr > 0.15f ? COLOR_GREEN : curr < -0.15f ? COLOR_YELLOW : COLOR_TEXT,
                    TL_DATUM, &fonts::Font4);

      _drawThermometerIcon(yOff, 80, 110, _tempColor(maxT));
      _sprTextUa(yOff, 94, 110, tBuf, _tempColor(maxT), TL_DATUM, &segoeuiUkr8);
      _sprTextAscii(yOff, 142, 111, pBuf, COLOR_ACC, TL_DATUM, &fonts::Font2);
      _sprTextAscii(yOff, 80, 129, cBuf, COLOR_MUTED, TL_DATUM, &fonts::Font2);
    } else {
      _sprTextUa(yOff, 152, 78, "Немає даних", COLOR_MUTED, MC_DATUM, &segoeuiUkr8);
      _sprTextUa(yOff, 152, 98, "Вузол офлайн", COLOR_OFFLINE, MC_DATUM, &segoeuiUkr8);
    }

    // Card 2: Capacity & Charge/Discharge MOSFETs (y = 152..234)
    _drawCard(yOff, 6, 152, SCRW - 12, 82, COLOR_CARD, COLOR_BORDER, 8);
    _sprTextUa(yOff, 14, 158, "ЄМНІСТЬ ТА КЛЮЧІ MOSFET", COLOR_MUTED, TL_DATUM, &segoeuiUkr8);
    _sprTextAscii(yOff, 14, 176, ahBuf, COLOR_TEXT, TL_DATUM, &fonts::Font2);
    if (onl && st) {
      char cycBuf[24];
      snprintf(cycBuf, sizeof(cycBuf), "Цикли: %d", st->cycleCount);
      _sprTextUa(yOff, SCRW - 14, 176, cycBuf, COLOR_MUTED, TR_DATUM, &segoeuiUkr8);
    }

    // MOSFET CHG & DSG colored tiles
    _drawCard(yOff, 14, 198, 102, 28, chgOn ? COLOR_CARD_HI : COLOR_BG, chgOn ? COLOR_GREEN : COLOR_BORDER, 6);
    if (chgOn) _drawCheckIcon(yOff, 21, 207, COLOR_GREEN);
    else _drawCrossIcon(yOff, 21, 207, COLOR_OFFLINE);
    _sprTextUa(yOff, 35, 212, chgOn ? "CHG ВКЛ" : "CHG ВИМК",
               chgOn ? COLOR_GREEN : COLOR_MUTED, ML_DATUM, &segoeuiUkr8);

    _drawCard(yOff, 124, 198, 102, 28, dsgOn ? COLOR_CARD_HI : COLOR_BG, dsgOn ? COLOR_GREEN : COLOR_BORDER, 6);
    if (dsgOn) _drawCheckIcon(yOff, 131, 207, COLOR_GREEN);
    else _drawCrossIcon(yOff, 131, 207, COLOR_OFFLINE);
    _sprTextUa(yOff, 145, 212, dsgOn ? "DSG ВКЛ" : "DSG ВИМК",
               dsgOn ? COLOR_GREEN : COLOR_MUTED, ML_DATUM, &segoeuiUkr8);

    // Card 3: Protection & Hint (y = 240..298)
    _drawCard(yOff, 6, 240, SCRW - 12, 58, COLOR_CARD, ps != 0 ? COLOR_RED : COLOR_BORDER, 8);
    if (!onl) {
      _sprTextUa(yOff, 14, 250, "Очікування телеметрії", COLOR_MUTED, TL_DATUM, &segoeuiUkr8);
    } else if (ps == 0) {
      _drawCheckIcon(yOff, 14, 250, COLOR_GREEN);
      _sprTextUa(yOff, 28, 248, "Стан захисту: НОРМА", COLOR_GREEN, TL_DATUM, &segoeuiUkr8);
    } else {
      _drawAlertIcon(yOff, 14, 249, COLOR_RED);
      char psBuf[32];
      snprintf(psBuf, sizeof(psBuf), "ЗАХИСТ: 0x%04X", ps);
      _sprTextUa(yOff, 28, 248, psBuf, COLOR_RED, TL_DATUM, &segoeuiUkr8);
    }
    _sprTextUa(yOff, 14, 274, "BOOT: наступна батарея", COLOR_ACC, TL_DATUM, &segoeuiUkr8);

    _sprTextUa(yOff, 10, 310, "Сторінка 2/3", COLOR_MUTED, ML_DATUM, &segoeuiUkr8);
    _drawPageDots(yOff, 1, 3, SCRW - 10, 310);

    _pushSlice(s);
  }
}

// Page 2: Hub System Status & MQTT Cloud
static void _renderHubStatus() {
  char wBuf[48];
  if (wifiConnected) {
    String staIpStr = WiFi.localIP().toString();
    snprintf(wBuf, sizeof(wBuf), "IP: %s (%d dBm)", safeCStr(staIpStr.c_str(), "0.0.0.0"), WiFi.RSSI());
  } else {
    snprintf(wBuf, sizeof(wBuf), "IP: Немає підключення");
  }

  String apIpStr = WiFi.softAPIP().toString();
  char apBuf[40];
  snprintf(apBuf, sizeof(apBuf), "AP: %s (ch%d)", safeCStr(apIpStr.c_str(), "192.168.4.1"), hubChannel);

  char srvBuf[44];
  String srv = mqttHost.length() > 0 ? mqttHost : String("(не вказано)");
  if (srv.length() > 21) srv = srv.substring(0, 18) + "...";
  snprintf(srvBuf, sizeof(srvBuf), "Host: %s", safeCStr(srv.c_str(), "(не вказано)"));

  char devBuf[44];
  String pref = mqttPrefix.length() > 0 ? mqttPrefix : String("(auto)");
  if (pref.length() > 18) pref = pref.substring(0, 15) + "...";
  snprintf(devBuf, sizeof(devBuf), "Префікс: %s", safeCStr(pref.c_str(), "(auto)"));

  uint8_t onl = 0;
  if (hubNodes != nullptr) {
    for (uint8_t i = 0; i < MESH_MAX_NODES; i++) if (isHubNodeOnline(i)) onl++;
  }
  char mBuf[40];
  snprintf(mBuf, sizeof(mBuf), "Батарей онлайн: %d з %d", onl, MESH_MAX_NODES);

  char psBuf[40];
  snprintf(psBuf, sizeof(psBuf), "PSRAM вільна: %d KB", (int)(ESP.getFreePsram() / 1024));

  char hstBuf[44];
  snprintf(hstBuf, sizeof(hstBuf), "Історія: %d точок (6 год)", HUB_HISTORY_CAP);

  char hpBuf[36];
  snprintf(hpBuf, sizeof(hpBuf), "ESP32-S3 | Heap: %d KB", (int)(ESP.getFreeHeap() / 1024));

  for (uint8_t s = 0; s < 4; s++) {
    int16_t yOff = -(int16_t)(s * SPRITE_H);
    _beginSlice();

    if (s == 0) _drawTopBarBase(yOff, "СТАН ХАБА");

    // Card 1: WiFi (28..94)
    _drawCard(yOff, 6, 28, SCRW - 12, 66, COLOR_CARD, COLOR_BORDER, 8);
    _sprTextUa(yOff, 14, 34, "WI-FI ПІДКЛЮЧЕННЯ", COLOR_MUTED, TL_DATUM, &segoeuiUkr8);
    _sprTextUa(yOff, 14, 52, wBuf, wifiConnected ? COLOR_GREEN : COLOR_TEXT, TL_DATUM, &segoeuiUkr8);
    _sprTextUa(yOff, 14, 70, apBuf, COLOR_TEXT, TL_DATUM, &segoeuiUkr8);

    // Card 2: MQTT (100..174)
    _drawCard(yOff, 6, 100, SCRW - 12, 74, COLOR_CARD, COLOR_BORDER, 8);
    _sprTextUa(yOff, 14, 106, "ХМАРА MQTT (TLS 8883)", COLOR_MUTED, TL_DATUM, &segoeuiUkr8);
    if (mqttConnected) {
      _drawCheckIcon(yOff, 14, 125, COLOR_GREEN);
      _sprTextUa(yOff, 28, 123, "ПІДКЛЮЧЕНО", COLOR_GREEN, TL_DATUM, &segoeuiUkr8);
    } else if (mqttEnabled) {
      _spr.fillCircle(18, 129 + yOff, 3, COLOR_YELLOW);
      _sprTextUa(yOff, 28, 123, "З'ЄДНАННЯ...", COLOR_YELLOW, TL_DATUM, &segoeuiUkr8);
    } else {
      _drawCrossIcon(yOff, 14, 125, COLOR_OFFLINE);
      _sprTextUa(yOff, 28, 123, "ВИМКНЕНО", COLOR_MUTED, TL_DATUM, &segoeuiUkr8);
    }
    _sprTextUa(yOff, 14, 141, srvBuf, COLOR_TEXT, TL_DATUM, &segoeuiUkr8);
    _sprTextUa(yOff, 14, 157, devBuf, COLOR_MUTED, TL_DATUM, &segoeuiUkr8);

    // Card 3: Mesh & PSRAM (180..252)
    _drawCard(yOff, 6, 180, SCRW - 12, 72, COLOR_CARD, COLOR_BORDER, 8);
    _sprTextUa(yOff, 14, 186, "ESP-NOW ТА PSRAM", COLOR_MUTED, TL_DATUM, &segoeuiUkr8);
    _sprTextUa(yOff, 14, 204, mBuf, COLOR_ACC, TL_DATUM, &segoeuiUkr8);
    _sprTextUa(yOff, 14, 220, psBuf, COLOR_TEXT, TL_DATUM, &segoeuiUkr8);
    _sprTextUa(yOff, 14, 236, hstBuf, COLOR_MUTED, TL_DATUM, &segoeuiUkr8);

    // Card 4: MCU (258..298)
    _drawCard(yOff, 6, 258, SCRW - 12, 40, COLOR_CARD, COLOR_BORDER, 8);
    _sprTextUa(yOff, 14, 263, "МІКРОКОНТРОЛЕР", COLOR_MUTED, TL_DATUM, &segoeuiUkr8);
    _sprTextUa(yOff, 14, 279, hpBuf, COLOR_TEXT, TL_DATUM, &segoeuiUkr8);

    _sprTextUa(yOff, 10, 310, "Сторінка 3/3", COLOR_MUTED, ML_DATUM, &segoeuiUkr8);
    _drawPageDots(yOff, 2, 3, SCRW - 10, 310);

    _pushSlice(s);
  }
}

// ═══════════════════════════════════════════════════════
//  3. ROLE_REPEATER — РЕТРАНСЛЯТОР ESP-NOW
// ═══════════════════════════════════════════════════════

static void _renderRepeaterScreen() {
  char chBuf[32];
  snprintf(chBuf, sizeof(chBuf), "Канал ESP-NOW: ch%d", hubChannel);

  String apIpStr = WiFi.softAPIP().toString();
  char apBuf[32];
  snprintf(apBuf, sizeof(apBuf), "AP: %s", safeCStr(apIpStr.c_str(), "192.168.4.1"));

  char relBuf[16];
  snprintf(relBuf, sizeof(relBuf), "%u", repeaterRelayedCount);

  char dedupBuf[40];
  snprintf(dedupBuf, sizeof(dedupBuf), "Фільтр дублів (48): %u", repeaterDedupCount);

  char hBuf[32];
  snprintf(hBuf, sizeof(hBuf), "Heap: %d KB", (int)(ESP.getFreeHeap() / 1024));

  for (uint8_t s = 0; s < 4; s++) {
    int16_t yOff = -(int16_t)(s * SPRITE_H);
    _beginSlice();

    if (s == 0) _drawTopBarBase(yOff, "JBD РЕПІТЕР");

    _drawCard(yOff, 6, 28, SCRW - 12, 64, COLOR_CARD, COLOR_BORDER, 8);
    _sprTextUa(yOff, 14, 34, "РЕЖИМ РЕТРАНСЛЯТОРА", COLOR_MUTED, TL_DATUM, &segoeuiUkr8);
    _sprTextUa(yOff, 14, 52, chBuf, COLOR_TEXT, TL_DATUM, &segoeuiUkr8);
    _sprTextUa(yOff, 14, 70, apBuf, COLOR_TEXT, TL_DATUM, &segoeuiUkr8);

    _drawCard(yOff, 6, 98, SCRW - 12, 74, COLOR_CARD, COLOR_BORDER, 8);
    _sprTextUa(yOff, 14, 104, "СТАТИСТИКА РЕТРАНСЛЯЦІЇ", COLOR_MUTED, TL_DATUM, &segoeuiUkr8);
    _sprTextAscii(yOff, 14, 124, relBuf, COLOR_ACC, TL_DATUM, &fonts::Font4);
    _sprTextUa(yOff, 14, 154, dedupBuf, COLOR_MUTED, TL_DATUM, &segoeuiUkr8);

    _drawCard(yOff, 6, 178, SCRW - 12, 72, COLOR_CARD, COLOR_BORDER, 8);
    _sprTextUa(yOff, 14, 184, "ЕНЕРГОЗБЕРЕЖЕННЯ", COLOR_MUTED, TL_DATUM, &segoeuiUkr8);
    if (webServerActive) {
      _drawCheckIcon(yOff, 14, 205, COLOR_GREEN);
      _sprTextUa(yOff, 28, 203, "ВЕБ-СЕРВІС АКТИВНИЙ", COLOR_GREEN, TL_DATUM, &segoeuiUkr8);
    } else {
      _spr.fillCircle(18, 209 + yOff, 3, COLOR_YELLOW);
      _sprTextUa(yOff, 28, 203, "СОН (АКТИВНИЙ РЕПІТЕР)", COLOR_YELLOW, TL_DATUM, &segoeuiUkr8);
    }
    _sprTextUa(yOff, 14, 231, "Кнопка BOOT: розбудити веб", COLOR_TEXT, TL_DATUM, &segoeuiUkr8);

    _drawCard(yOff, 6, 256, SCRW - 12, 42, COLOR_CARD, COLOR_BORDER, 8);
    _sprTextUa(yOff, 14, 261, "СИСТЕМА", COLOR_MUTED, TL_DATUM, &segoeuiUkr8);
    _sprTextUa(yOff, 14, 278, hBuf, COLOR_TEXT, TL_DATUM, &segoeuiUkr8);

    _sprTextUa(yOff, SCRW - 10, 310, "Репітер", COLOR_ACC, MR_DATUM, &segoeuiUkr8);

    _pushSlice(s);
  }
}

// ─── Boot Splash ──────────────────────────────────────
static void _splash() {
  _tft.fillScreen(COLOR_BG);

  _tft.setFont(&fonts::Font4);
  _tft.setTextColor(COLOR_ACC);
  _tft.setTextDatum(MC_DATUM);
  _tft.drawString("JBD SMART BMS", SCRW / 2, SCRH / 2 - 48);

  _drawTextUa(_tft, &segoeuiUkr8, SCRW / 2, SCRH / 2 - 16,
              "ESP-NOW Mesh та Хмара", COLOR_MUTED, MC_DATUM);

  const char* rStr = (deviceRole == ROLE_WIFI_HUB) ? "РОЛЬ: WI-FI ХАБ" :
                     (deviceRole == ROLE_REPEATER) ? "РОЛЬ: РЕПІТЕР" :
                                                     "РОЛЬ: ВУЗОЛ";
  _drawTextUa(_tft, &segoeuibUkr12, SCRW / 2, SCRH / 2 + 14,
              rStr, COLOR_TEXT, MC_DATUM);

  int16_t bx = 30, by = SCRH / 2 + 40, bw = SCRW - 60;
  _tft.fillRoundRect(bx, by, bw, 8, 4, COLOR_CARD);
  _tft.drawRoundRect(bx, by, bw, 8, 4, COLOR_BORDER);
  for (uint8_t p = 0; p <= 100; p += 5) {
    int16_t fw = (int16_t)((bw - 2) * (p / 100.0f));
    if (fw > 0) _tft.fillRoundRect(bx + 1, by + 1, fw, 6, 3, COLOR_ACC);
    delay(15);
    yield();
  }

  _drawTextUa(_tft, &segoeuiUkr8, SCRW / 2, SCRH / 2 + 68,
              "Систему ініціалізовано!", COLOR_GREEN, MC_DATUM);
  delay(350);
}

// ═══════════════════════════════════════════════════════
//  PUBLIC API
// ═══════════════════════════════════════════════════════

inline bool initDisplay() {
  Serial.println("[Display] initDisplay() LovyanGFX + ST7789 240x320");

  _tft.init();
  _tft.setRotation(0); // Портретна орієнтація, роз'єм USB знизу
  _tft.setAttribute(lgfx::attribute::utf8_switch, false);
  _tft.fillScreen(COLOR_BG);

  // Створення 80px DMA спрайту для усунення мерехтіння
  _spr.setColorDepth(16);
  if (_spr.createSprite(SCRW, SPRITE_H)) {
    _sprOk = true;
    _spr.setAttribute(lgfx::attribute::utf8_switch, false);
    Serial.println("[Display] 80px LGFX_Sprite allocated successfully (38.4 KB)");
  } else {
    _sprOk = false;
    Serial.println("[Display] Warning: Sprite allocation failed, rendering direct");
  }

  _tft.setBrightness(_brt);
  displayDetected = true;
  displayActive   = true;

  _splash();
  _tft.fillScreen(COLOR_BG);

  _pgTimer  = millis();
  _drawTimer = 0;
  _inited   = true;

  Serial.println("[Display] initDisplay() OK");
  return true;
}

inline void handleDisplay() {
  if (!_inited || !displayDetected || !displayActive || !_sprOk) return;

  uint32_t now = millis();

  // Авто-ротація сторінок
  if (deviceRole != ROLE_REPEATER && (now - _pgTimer >= _PG_MS)) {
    _pg = (_pg + 1) % _PG_CNT;
    _pgTimer = now;
    _drawTimer = 0;
  }

  // Обмеження частоти перемальовування
  if (now - _drawTimer < _DRAW_MS) return;
  _drawTimer = now;

  // Вибір рендеру відповідно до ролі пристрою
  if (deviceRole == ROLE_WIFI_HUB) {
    switch (_pg) {
      case 0: _renderHubOverview();   break;
      case 1: _renderHubNodeDetail(); break;
      case 2: _renderHubStatus();     break;
      default: _renderHubOverview();  break;
    }
  } else if (deviceRole == ROLE_REPEATER) {
    _renderRepeaterScreen();
  } else {
    // ROLE_BMS_NODE
    switch (_pg) {
      case 0: _renderNodeDashboard(); break;
      case 1: _renderNodeCells();     break;
      case 2: _renderNodeStatus();    break;
      default: _renderNodeDashboard(); break;
    }
  }

  yield();
}

inline void nextDisplayPage() {
  if (deviceRole == ROLE_WIFI_HUB && _pg == 1) {
    // On Hub Page 1 (Node Detail), cycle through nodes 1..10
    selectedHubNode = (selectedHubNode % MESH_MAX_NODES) + 1;
  } else {
    _pg = (_pg + 1) % _PG_CNT;
  }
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
  if (!_inited || !displayDetected) return;
  _tft.setBrightness(brt);
}

inline void setDisplayPower(bool on) {
  displayActive = on;
  if (!_inited || !displayDetected) return;
  _tft.setBrightness(on ? _brt : 0);
  if (!on) _tft.fillScreen(COLOR_BG);
}

inline void setPageInterval(uint32_t ms) {
  _PG_MS = ms;
}

// ─── OTA Display Feedback ──────────────────────────
inline void otaUpdateStart() {
  if (!_inited || !displayActive) return;
  _tft.fillScreen(COLOR_BG);
  _tft.fillRoundRect(10, 40, SCRW - 20, 150, 8, COLOR_CARD);
  _tft.drawRoundRect(10, 40, SCRW - 20, 150, 8, COLOR_BORDER);

  _drawTextUa(_tft, &segoeuibUkr12, SCRW / 2, 66,
              "ОНОВЛЕННЯ OTA", COLOR_ACC, MC_DATUM);
  _drawTextUa(_tft, &segoeuiUkr8, SCRW / 2, 94,
              "Завантаження прошивки...", COLOR_TEXT, MC_DATUM);

  _tft.fillRoundRect(22, 114, SCRW - 44, 16, 4, COLOR_BG);
  _tft.drawRoundRect(22, 114, SCRW - 44, 16, 4, COLOR_BORDER);
}

inline void otaUpdateProgress(int percent) {
  if (!_inited || !displayActive) return;
  int p = percent < 0 ? 0 : percent > 100 ? 100 : percent;
  int16_t maxW = SCRW - 48;
  int16_t pw = (maxW * p) / 100;
  if (pw > 0) _tft.fillRoundRect(24, 116, pw, 12, 3, COLOR_GREEN);

  _tft.fillRect(22, 140, SCRW - 44, 24, COLOR_CARD);
  char pBuf[24];
  snprintf(pBuf, sizeof(pBuf), "Прогрес: %d%%", p);
  _drawTextUa(_tft, &segoeuiUkr8, SCRW / 2, 152, pBuf, COLOR_TEXT, MC_DATUM);
}

inline void otaUpdateComplete() {
  if (!_inited || !displayActive) return;
  _tft.fillScreen(COLOR_BG);
  _tft.fillRoundRect(10, 70, SCRW - 20, 120, 8, COLOR_CARD);
  _tft.drawRoundRect(10, 70, SCRW - 20, 120, 8, COLOR_GREEN);

  _drawTextUa(_tft, &segoeuibUkr12, SCRW / 2, 110,
              "УСПІШНО!", COLOR_GREEN, MC_DATUM);
  _drawTextUa(_tft, &segoeuiUkr8, SCRW / 2, 144,
              "Перезавантаження...", COLOR_TEXT, MC_DATUM);
  delay(800);
}

#endif // NO_DISPLAY
