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

// ─── Color Palette (RGB565) ───────────────────────────
#define COLOR_BG        0x0883   // #0A111B глибокий темно-синій фон
#define COLOR_CARD      0x1106   // #14202F темна картка
#define COLOR_CARD_HI   0x19AA   // #1A2A3E активна/виділена картка
#define COLOR_ACC       0x7EBF   // #7DD3FC фірмовий світло-блакитний акцент
#define COLOR_BORDER    0x19A8   // #1A2838 тонкий контур карток
#define COLOR_TEXT      0xFFFF   // #FFFFFF яскравий білий
#define COLOR_MUTED     0x8C71   // #8899A6 приглушений підпис
#define COLOR_GREEN     0x2E6B   // #2ECC71 зелений (заряд / норма / зв'язок)
#define COLOR_YELLOW    0xFDE0   // #F1C40F жовтий (попередження / балансир)
#define COLOR_RED       0xF9C6   // #E74C3C червоний (аварія / захист / розрив)
#define COLOR_BLUE      0x3B7F   // #3498DB синій індикатор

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

// ─── Helpers ──────────────────────────────────────────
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

static void _beginSlice() {
  if (!_sprOk) return;
  _spr.fillRect(0, 0, SCRW, SPRITE_H, COLOR_BG);
}

static void _pushSlice(uint8_t sliceIdx) {
  if (!_sprOk) return;
  _spr.pushSprite(0, sliceIdx * SPRITE_H);
}

// ═══════════════════════════════════════════════════════
//  1. ROLE_BMS_NODE — ВУЗОЛ БІЛЯ БАТАРЕЇ
// ═══════════════════════════════════════════════════════

// Page 0: Dashboard (4 slices × 80px = 320px)
static void _renderNodeDashboard() {
  float volt = bmsData.totalVoltage;
  float curr = bmsData.current;
  bool isChg = (curr > 0.15f);
  bool isDsg = (curr < -0.15f);
  float pwr = fabsf(volt * curr);
  uint8_t soc = bmsData.soc;

  // Calculate delta mV
  uint16_t mxMv = 0, mnMv = 9999;
  uint8_t cellCount = bmsData.cellCount > 0 ? bmsData.cellCount : 16;
  if (cellCount > 24) cellCount = 24;
  for (uint8_t i = 0; i < cellCount; i++) {
    uint16_t mv = (uint16_t)(bmsData.cellVoltages[i] * 1000.0f);
    if (mv > 0) {
      if (mv > mxMv) mxMv = mv;
      if (mv < mnMv) mnMv = mv;
    }
  }
  uint16_t deltaMv = (mxMv >= mnMv && mnMv < 9999) ? (mxMv - mnMv) : 0;

  // ─── SLICE 0 (y = 0..79): Header + SoC Card ──────────
  _beginSlice();
  {
    // Mini Header (y = 0..20)
    _spr.fillRect(0, 0, SCRW, 20, COLOR_CARD);
    _spr.drawFastHLine(0, 19, SCRW, COLOR_BORDER);
    _spr.setFont(&fonts::efontCN_12);
    _spr.setTextColor(COLOR_ACC, COLOR_CARD);
    _spr.setTextDatum(ML_DATUM);
    char hdrBuf[64];
    String nStr = nodeName.length() > 0 ? nodeName : String("Node");
    snprintf(hdrBuf, sizeof(hdrBuf), "ВУЗОЛ #%d • %s", nodeId, safeCStr(nStr.c_str(), "Node"));
    _spr.drawString(hdrBuf, 6, 10);

    // WiFi & BLE dots
    _spr.fillCircle(SCRW - 28, 10, 3, wifiConnected ? COLOR_GREEN : COLOR_RED);
    _spr.setFont(&fonts::Font0);
    _spr.setTextColor(COLOR_MUTED, COLOR_CARD);
    _spr.drawString("W", SCRW - 22, 10);

    _spr.fillCircle(SCRW - 12, 10, 3, bmsConnected ? COLOR_GREEN : COLOR_RED);
    _spr.drawString("B", SCRW - 6, 10);

    // SoC Card (y = 23..77, height = 54)
    _spr.fillRoundRect(6, 23, SCRW - 12, 54, 6, COLOR_CARD);
    _spr.drawRoundRect(6, 23, SCRW - 12, 54, 6, COLOR_BORDER);

    // Left: Big SoC Number (Font4)
    _spr.setFont(&fonts::Font4);
    _spr.setTextColor(_socColor(soc), COLOR_CARD);
    _spr.setTextDatum(ML_DATUM);
    char socStr[8];
    snprintf(socStr, sizeof(socStr), "%d%%", soc);
    _spr.drawString(socStr, 14, 46);

    // Right: Status badge & Capacity Ah
    _spr.setFont(&fonts::efontCN_12);
    _spr.setTextDatum(TR_DATUM);
    if (isChg) {
      _spr.setTextColor(COLOR_GREEN, COLOR_CARD);
      _spr.drawString("ЗАРЯД", SCRW - 14, 28);
    } else if (isDsg) {
      _spr.setTextColor(COLOR_YELLOW, COLOR_CARD);
      _spr.drawString("РОЗРЯД", SCRW - 14, 28);
    } else {
      _spr.setTextColor(COLOR_MUTED, COLOR_CARD);
      _spr.drawString("СПОКІЙ", SCRW - 14, 28);
    }

    _spr.setTextColor(COLOR_TEXT, COLOR_CARD);
    _spr.setTextDatum(MR_DATUM);
    char ahBuf[24];
    snprintf(ahBuf, sizeof(ahBuf), "%.1f / %.0f Ah", bmsData.capacityRemaining, bmsData.capacityTotal);
    _spr.drawString(ahBuf, SCRW - 14, 46);

    // Horizontal Progress Bar
    int16_t barW = SCRW - 28;
    _spr.fillRect(14, 66, barW, 5, COLOR_BG);
    int16_t fillW = (int16_t)(barW * _clampVal(soc / 100.0f, 0.0f, 1.0f));
    if (fillW > 0) _spr.fillRect(14, 66, fillW, 5, _socColor(soc));
  }
  _pushSlice(0);

  // ─── SLICE 1 (y = 80..159): Metrics Card (V, A, W, ΔV) ─
  _beginSlice();
  {
    _spr.fillRoundRect(6, 3, SCRW - 12, 74, 6, COLOR_CARD);
    _spr.drawRoundRect(6, 3, SCRW - 12, 74, 6, COLOR_BORDER);

    // Left Column: Voltage
    _spr.setFont(&fonts::efontCN_12);
    _spr.setTextColor(COLOR_MUTED, COLOR_CARD);
    _spr.setTextDatum(TL_DATUM);
    _spr.drawString("НАПРУГА", 14, 8);

    _spr.setFont(&fonts::Font4);
    _spr.setTextColor(COLOR_TEXT, COLOR_CARD);
    char vBuf[12];
    snprintf(vBuf, sizeof(vBuf), "%.2f V", volt);
    _spr.drawString(vBuf, 14, 24);

    // Right Column: Current & Power
    _spr.setFont(&fonts::efontCN_12);
    _spr.setTextColor(COLOR_MUTED, COLOR_CARD);
    _spr.setTextDatum(TR_DATUM);
    _spr.drawString("СТРУМ / ПОТУЖНІСТЬ", SCRW - 14, 8);

    _spr.setFont(&fonts::Font4);
    _spr.setTextColor(isChg ? COLOR_GREEN : isDsg ? COLOR_YELLOW : COLOR_TEXT, COLOR_CARD);
    char iBuf[12];
    snprintf(iBuf, sizeof(iBuf), "%+.1f A", curr);
    _spr.drawString(iBuf, SCRW - 14, 24);

    // Bottom Row: Power, Cycles, Delta V
    _spr.setFont(&fonts::efontCN_12);
    _spr.setTextDatum(BL_DATUM);
    _spr.setTextColor(COLOR_ACC, COLOR_CARD);
    char pwBuf[20];
    snprintf(pwBuf, sizeof(pwBuf), "%d W", (int)pwr);
    _spr.drawString(pwBuf, 14, 71);

    _spr.setTextDatum(BR_DATUM);
    _spr.setTextColor(COLOR_MUTED, COLOR_CARD);
    char dBuf[48];
    snprintf(dBuf, sizeof(dBuf), "ΔV: %dmV • Циклів: %d", deltaMv, bmsData.cycleCount);
    _spr.drawString(dBuf, SCRW - 14, 71);
  }
  _pushSlice(1);

  // ─── SLICE 2 (y = 160..239): Temps + MOSFET + Protection ─
  _beginSlice();
  {
    _spr.fillRoundRect(6, 3, SCRW - 12, 74, 6, COLOR_CARD);
    _spr.drawRoundRect(6, 3, SCRW - 12, 74, 6, COLOR_BORDER);

    // Row 1: Temperatures
    _spr.setFont(&fonts::efontCN_12);
    _spr.setTextDatum(TL_DATUM);
    _spr.setTextColor(COLOR_MUTED, COLOR_CARD);
    _spr.drawString("ТЕМП:", 14, 9);

    float t1 = bmsData.temperatures[0];
    float t2 = bmsData.temperatures[1];
    float tMos = bmsData.temperatures[2];

    _spr.setTextColor(_tempColor(t1), COLOR_CARD);
    char t1Str[12]; snprintf(t1Str, sizeof(t1Str), "T1:%.0f°", t1);
    _spr.drawString(t1Str, 56, 9);

    _spr.setTextColor(_tempColor(t2), COLOR_CARD);
    char t2Str[12]; snprintf(t2Str, sizeof(t2Str), "T2:%.0f°", t2);
    _spr.drawString(t2Str, 110, 9);

    _spr.setTextColor(_tempColor(tMos), COLOR_CARD);
    char tMStr[12]; snprintf(tMStr, sizeof(tMStr), "MOS:%.0f°", tMos);
    _spr.drawString(tMStr, 166, 9);

    // Row 2: MOSFET status
    _spr.setTextDatum(ML_DATUM);
    _spr.setTextColor(COLOR_MUTED, COLOR_CARD);
    _spr.drawString("КЛЮЧІ:", 14, 38);

    bool chgOn = (bmsData.fetStatus & 0x01);
    bool dsgOn = (bmsData.fetStatus & 0x02);

    _spr.fillRoundRect(62, 28, 48, 18, 4, chgOn ? COLOR_GREEN : COLOR_BG);
    _spr.setTextColor(chgOn ? COLOR_TEXT : COLOR_MUTED, chgOn ? COLOR_GREEN : COLOR_BG);
    _spr.setTextDatum(MC_DATUM);
    _spr.drawString("CHG", 86, 37);

    _spr.fillRoundRect(116, 28, 48, 18, 4, dsgOn ? COLOR_GREEN : COLOR_BG);
    _spr.setTextColor(dsgOn ? COLOR_TEXT : COLOR_MUTED, dsgOn ? COLOR_GREEN : COLOR_BG);
    _spr.drawString("DSG", 140, 37);

    // Row 3: Protection banner
    uint16_t ps = bmsData.protectionStatus;
    _spr.setTextDatum(BL_DATUM);
    if (ps == 0) {
      _spr.setTextColor(COLOR_GREEN, COLOR_CARD);
      _spr.drawString("✓ Захист: НОРМА (OK)", 14, 71);
    } else {
      _spr.setTextColor(COLOR_RED, COLOR_CARD);
      char psBuf[40];
      snprintf(psBuf, sizeof(psBuf), "! УВАГА: ЗАХИСТ 0x%04X", ps);
      _spr.drawString(psBuf, 14, 71);
    }
  }
  _pushSlice(2);

  // ─── SLICE 3 (y = 240..319): Mini Cell Bars & Footer ───
  _beginSlice();
  {
    _spr.fillRoundRect(6, 3, SCRW - 12, 54, 6, COLOR_CARD);
    _spr.drawRoundRect(6, 3, SCRW - 12, 54, 6, COLOR_BORDER);

    // Mini cell bars (up to 16 bars)
    int16_t numBars = cellCount > 16 ? 16 : cellCount;
    int16_t barW = 10;
    int16_t gap = (SCRW - 28 - (numBars * barW)) / (numBars > 1 ? (numBars - 1) : 1);
    if (gap < 2) gap = 2;

    float mnV = mnMv / 1000.0f;
    float mxV = mxMv / 1000.0f;
    float rng = (mxV - mnV) > 0.01f ? (mxV - mnV) : 0.05f;

    for (uint8_t i = 0; i < numBars; i++) {
      float cv = bmsData.cellVoltages[i];
      int16_t bx = 14 + i * (barW + gap);
      bool isBal = (i < 16) ? ((bmsData.balanceStatus >> i) & 1) : false;

      float pct = _clampVal((cv - (mnV - 0.02f)) / (rng + 0.04f), 0.1f, 1.0f);
      int16_t bh = (int16_t)(32 * pct);

      _spr.fillRect(bx, 10 + (34 - bh), barW, bh, isBal ? COLOR_YELLOW : COLOR_ACC);
      if (isBal) {
        _spr.drawFastHLine(bx, 8, barW, COLOR_YELLOW);
      }
    }

    _spr.setFont(&fonts::efontCN_12);
    _spr.setTextDatum(BL_DATUM);
    _spr.setTextColor(COLOR_MUTED, COLOR_CARD);
    _spr.drawString("16 Комірок (ΔV міні-бар)", 14, 52);

    // Footer Bar (y = 60..78)
    _spr.setFont(&fonts::efontCN_12);
    _spr.setTextDatum(ML_DATUM);
    _spr.setTextColor(COLOR_MUTED, COLOR_BG);
    char ftrBuf[32];
    snprintf(ftrBuf, sizeof(ftrBuf), "ESP-NOW ch%d", hubChannel);
    _spr.drawString(ftrBuf, 10, 69);

    // Dots for Page: ● ○ ○
    _spr.setTextDatum(MR_DATUM);
    _spr.setTextColor(COLOR_ACC, COLOR_BG);
    _spr.drawString("● ○ ○ (1/3)", SCRW - 10, 69);
  }
  _pushSlice(3);
}

// Page 1: Detailed Cell Voltages Grid (4×4 grid of cells)
static void _renderNodeCells() {
  uint8_t n = bmsData.cellCount > 0 ? bmsData.cellCount : 16;
  if (n > 24) n = 24;

  float mnV = 99.0f, mxV = 0.0f;
  for (uint8_t i = 0; i < n; i++) {
    float v = bmsData.cellVoltages[i];
    if (v > 0) {
      if (v > mxV) mxV = v;
      if (v < mnV) mnV = v;
    }
  }

  // Draw in 4 Slices
  for (uint8_t s = 0; s < 4; s++) {
    _beginSlice();

    if (s == 0) {
      // Header
      _spr.fillRect(0, 0, SCRW, 20, COLOR_CARD);
      _spr.drawFastHLine(0, 19, SCRW, COLOR_BORDER);
      _spr.setFont(&fonts::efontCN_12);
      _spr.setTextColor(COLOR_ACC, COLOR_CARD);
      _spr.setTextDatum(ML_DATUM);
      char hBuf[48];
      snprintf(hBuf, sizeof(hBuf), "КОМІРКИ БАТАРЕЇ (%dS)", n);
      _spr.drawString(hBuf, 8, 10);

      _spr.setTextDatum(MR_DATUM);
      _spr.setTextColor(COLOR_MUTED, COLOR_CARD);
      char dBuf[20];
      snprintf(dBuf, sizeof(dBuf), "ΔV: %.0fmV", (mxV - mnV) * 1000.0f);
      _spr.drawString(dBuf, SCRW - 8, 10);
    }

    // Each slice renders 1 row of 4 cells (cells 0..3 in slice 0, 4..7 in slice 1, 8..11 in slice 2, 12..15 in slice 3)
    int16_t rowIdx = s;
    int16_t startCell = rowIdx * 4;
    int16_t cellY = (s == 0) ? 24 : 4;
    int16_t cellH = (s == 0) ? 52 : 72;

    for (uint8_t c = 0; c < 4; c++) {
      uint8_t cellNum = startCell + c;
      if (cellNum >= n) break;

      float cv = bmsData.cellVoltages[cellNum];
      bool isHi = (cv == mxV && cv > 0);
      bool isLo = (cv == mnV && cv > 0);
      bool isBal = (cellNum < 16)
                     ? ((bmsData.balanceStatus >> cellNum) & 1)
                     : ((bmsData.balanceStatusHigh >> (cellNum - 16)) & 1);

      int16_t cellX = 6 + c * 57;
      int16_t cellW = 54;

      _spr.fillRoundRect(cellX, cellY, cellW, cellH, 4, isBal ? COLOR_CARD_HI : COLOR_CARD);
      _spr.drawRoundRect(cellX, cellY, cellW, cellH, 4, isHi ? COLOR_GREEN : isLo ? COLOR_YELLOW : COLOR_BORDER);

      // Cell label "C1"
      _spr.setFont(&fonts::Font0);
      _spr.setTextColor(isBal ? COLOR_YELLOW : COLOR_MUTED, isBal ? COLOR_CARD_HI : COLOR_CARD);
      _spr.setTextDatum(TL_DATUM);
      char cName[6];
      snprintf(cName, sizeof(cName), "C%d", cellNum + 1);
      _spr.drawString(cName, cellX + 3, cellY + 3);

      if (isBal) {
        _spr.setTextDatum(TR_DATUM);
        _spr.drawString("~", cellX + cellW - 3, cellY + 3);
      }

      // Voltage value
      _spr.setFont(&fonts::Font2);
      _spr.setTextColor(isHi ? COLOR_GREEN : isLo ? COLOR_YELLOW : COLOR_TEXT, isBal ? COLOR_CARD_HI : COLOR_CARD);
      _spr.setTextDatum(MC_DATUM);
      char vStr[8];
      snprintf(vStr, sizeof(vStr), "%.3f", cv);
      _spr.drawString(vStr, cellX + cellW / 2, cellY + cellH / 2);
    }

    if (s == 3) {
      // Footer page dots
      _spr.setFont(&fonts::efontCN_12);
      _spr.setTextDatum(MR_DATUM);
      _spr.setTextColor(COLOR_ACC, COLOR_BG);
      _spr.drawString("○ ● ○ (2/3)", SCRW - 10, 70);
    }

    _pushSlice(s);
  }
}

// Page 2: System Status & Network Node Info
static void _renderNodeStatus() {
  for (uint8_t s = 0; s < 4; s++) {
    _beginSlice();

    if (s == 0) {
      // Header
      _spr.fillRect(0, 0, SCRW, 20, COLOR_CARD);
      _spr.drawFastHLine(0, 19, SCRW, COLOR_BORDER);
      _spr.setFont(&fonts::efontCN_12);
      _spr.setTextColor(COLOR_ACC, COLOR_CARD);
      _spr.setTextDatum(ML_DATUM);
      _spr.drawString("СТАТУС СИСТЕМИ ТА МЕРЕЖІ", 8, 10);

      // Card 1: WiFi
      _spr.fillRoundRect(6, 24, SCRW - 12, 52, 6, COLOR_CARD);
      _spr.drawRoundRect(6, 24, SCRW - 12, 52, 6, COLOR_BORDER);
      _spr.setFont(&fonts::efontCN_12);
      _spr.setTextColor(COLOR_MUTED, COLOR_CARD);
      _spr.setTextDatum(TL_DATUM);
      _spr.drawString("WI-FI ЗВ'ЯЗОК", 14, 28);

      _spr.setTextColor(COLOR_TEXT, COLOR_CARD);
      String staIpStr = wifiConnected ? WiFi.localIP().toString() : String("Відключено");
      char wfBuf[48];
      snprintf(wfBuf, sizeof(wfBuf), "STA: %s", safeCStr(staIpStr.c_str(), "Відключено"));
      _spr.drawString(wfBuf, 14, 43);

      String apIpStr = WiFi.softAPIP().toString();
      char apBuf[40];
      snprintf(apBuf, sizeof(apBuf), "AP:  %s", safeCStr(apIpStr.c_str(), "192.168.4.1"));
      _spr.drawString(apBuf, 14, 58);
    } else if (s == 1) {
      // Card 2: BLE BMS Status
      _spr.fillRoundRect(6, 3, SCRW - 12, 74, 6, COLOR_CARD);
      _spr.drawRoundRect(6, 3, SCRW - 12, 74, 6, COLOR_BORDER);
      _spr.setFont(&fonts::efontCN_12);
      _spr.setTextColor(COLOR_MUTED, COLOR_CARD);
      _spr.setTextDatum(TL_DATUM);
      _spr.drawString("BLUETOOTH BMS (JBD)", 14, 7);

      _spr.setTextColor(bmsConnected ? COLOR_GREEN : COLOR_RED, COLOR_CARD);
      _spr.drawString(bmsConnected ? "✓ ПІДКЛЮЧЕНО" : "✗ ВІДКЛЮЧЕНО (ПОШУК...)", 14, 24);

      _spr.setTextColor(COLOR_TEXT, COLOR_CARD);
      char macBuf[40];
      snprintf(macBuf, sizeof(macBuf), "MAC: %s", BMS_MAC.length() > 0 ? safeCStr(BMS_MAC.c_str(), "00:00:00:00:00:00") : "00:00:00:00:00:00");
      _spr.drawString(macBuf, 14, 41);

      char infBuf[40];
      snprintf(infBuf, sizeof(infBuf), "Дата: %s", bmsData.productionDate.length() > 0 ? safeCStr(bmsData.productionDate.c_str(), "—") : "—");
      _spr.drawString(infBuf, 14, 58);
    } else if (s == 2) {
      // Card 3: Mesh Node & Channel
      _spr.fillRoundRect(6, 3, SCRW - 12, 74, 6, COLOR_CARD);
      _spr.drawRoundRect(6, 3, SCRW - 12, 74, 6, COLOR_BORDER);
      _spr.setFont(&fonts::efontCN_12);
      _spr.setTextColor(COLOR_MUTED, COLOR_CARD);
      _spr.setTextDatum(TL_DATUM);
      _spr.drawString("РОЗПОДІЛЕНА МЕРЕЖА ESP-NOW", 14, 7);

      _spr.setTextColor(COLOR_ACC, COLOR_CARD);
      char rBuf[48];
      snprintf(rBuf, sizeof(rBuf), "Роль: Вузол #%d (ROLE_BMS_NODE)", nodeId);
      _spr.drawString(rBuf, 14, 24);

      _spr.setTextColor(COLOR_TEXT, COLOR_CARD);
      char chBuf[40];
      snprintf(chBuf, sizeof(chBuf), "Канал: ch%d • TTL: 3", hubChannel);
      _spr.drawString(chBuf, 14, 41);

      bool hubOk = (lastHubHeartbeat > 0) && (millis() - lastHubHeartbeat <= 45000);
      _spr.setTextColor(hubOk ? COLOR_GREEN : COLOR_YELLOW, COLOR_CARD);
      _spr.drawString(hubOk ? "Хаб: НА ЗВ'ЯЗКУ (HEARTBEAT OK)" : "Хаб: ОЧІКУВАННЯ СИГНАЛУ...", 14, 58);
    } else if (s == 3) {
      // Card 4: Hardware & Footer
      _spr.fillRoundRect(6, 3, SCRW - 12, 54, 6, COLOR_CARD);
      _spr.drawRoundRect(6, 3, SCRW - 12, 54, 6, COLOR_BORDER);
      _spr.setFont(&fonts::efontCN_12);
      _spr.setTextColor(COLOR_MUTED, COLOR_CARD);
      _spr.setTextDatum(TL_DATUM);
      _spr.drawString("АПАРАТНА ПЛАТФОРМА", 14, 8);

      _spr.setTextColor(COLOR_TEXT, COLOR_CARD);
      char hwBuf[36];
      snprintf(hwBuf, sizeof(hwBuf), "ESP32-S3 • Heap: %d KB", (int)(ESP.getFreeHeap() / 1024));
      _spr.drawString(hwBuf, 14, 26);

      // Footer
      _spr.setTextDatum(MR_DATUM);
      _spr.setTextColor(COLOR_ACC, COLOR_BG);
      _spr.drawString("○ ○ ● (3/3)", SCRW - 10, 70);
    }

    _pushSlice(s);
  }
}

// ═══════════════════════════════════════════════════════
//  2. ROLE_WIFI_HUB — ЦЕНТРАЛЬНИЙ ХАБ МЕРЕЖІ
// ═══════════════════════════════════════════════════════

// Page 0: Hub Overview (10-Battery Mesh Fleet)
static void _renderHubOverview() {
  float totPwr = 0;
  float totCurr = 0;
  float totRemAh = 0;
  float totNomAh = 0;
  uint8_t onlineCnt = 0;

  if (hubNodes != nullptr) {
    for (uint8_t i = 0; i < MESH_MAX_NODES; i++) {
      if (isHubNodeOnline(i)) {
        onlineCnt++;
        totCurr += hubNodes[i].current;
        totPwr  += (hubNodes[i].totalVoltage * hubNodes[i].current);
        totRemAh += hubNodes[i].capacityRemaining;
        totNomAh += (hubNodes[i].capacityTotal > 0 ? hubNodes[i].capacityTotal : 100.0f);
      }
    }
  }

  // ─── SLICE 0 (y = 0..79): Header + Total Power Card ───
  _beginSlice();
  {
    // Hub Top Bar
    _spr.fillRect(0, 0, SCRW, 20, COLOR_CARD);
    _spr.drawFastHLine(0, 19, SCRW, COLOR_BORDER);
    _spr.setFont(&fonts::efontCN_12);
    _spr.setTextColor(COLOR_ACC, COLOR_CARD);
    _spr.setTextDatum(ML_DATUM);
    _spr.drawString("JBD HUB (ESP32-S3)", 6, 10);

    // Wi-Fi & MQTT Cloud Status
    _spr.setTextDatum(MR_DATUM);
    _spr.setTextColor(wifiConnected ? COLOR_GREEN : COLOR_RED, COLOR_CARD);
    _spr.drawString(wifiConnected ? "WIFI" : "NO-WIFI", SCRW - 48, 10);

    _spr.setTextColor(mqttConnected ? COLOR_GREEN : mqttEnabled ? COLOR_YELLOW : COLOR_MUTED, COLOR_CARD);
    _spr.drawString(mqttConnected ? "MQTT" : "MQ-OFF", SCRW - 6, 10);

    // Fleet Summary Card
    _spr.fillRoundRect(6, 23, SCRW - 12, 54, 6, COLOR_CARD);
    _spr.drawRoundRect(6, 23, SCRW - 12, 54, 6, COLOR_BORDER);

    // Total Power
    _spr.setFont(&fonts::Font4);
    _spr.setTextColor(COLOR_ACC, COLOR_CARD);
    _spr.setTextDatum(ML_DATUM);
    char pBuf[16];
    if (fabsf(totPwr) >= 1000.0f) {
      snprintf(pBuf, sizeof(pBuf), "%.2f kW", totPwr / 1000.0f);
    } else {
      snprintf(pBuf, sizeof(pBuf), "%.0f W", totPwr);
    }
    _spr.drawString(pBuf, 14, 46);

    // Right: Online batteries & Current
    _spr.setFont(&fonts::efontCN_12);
    _spr.setTextDatum(TR_DATUM);
    _spr.setTextColor(COLOR_GREEN, COLOR_CARD);
    char onlBuf[32];
    snprintf(onlBuf, sizeof(onlBuf), "%d / 10 ОНЛАЙН", onlineCnt);
    _spr.drawString(onlBuf, SCRW - 14, 28);

    _spr.setTextDatum(BR_DATUM);
    _spr.setTextColor(COLOR_TEXT, COLOR_CARD);
    char cBuf[20];
    snprintf(cBuf, sizeof(cBuf), "Σ %+.1f A", totCurr);
    _spr.drawString(cBuf, SCRW - 14, 69);
  }
  _pushSlice(0);

  // ─── SLICE 1 (y = 80..159): Nodes 1..5 Cards ─────────
  _beginSlice();
  {
    for (uint8_t i = 0; i < 5; i++) {
      int16_t bx = 6 + i * 46;
      int16_t bw = 43;
      int16_t by = 4;
      int16_t bh = 72;

      bool onl = isHubNodeOnline(i);
      bool sel = (selectedHubNode == (i + 1));
      bool flt = onl && (hubNodes[i].protectionStatus != 0);

      _spr.fillRoundRect(bx, by, bw, bh, 4, sel ? COLOR_CARD_HI : COLOR_CARD);
      _spr.drawRoundRect(bx, by, bw, bh, 4, flt ? COLOR_RED : sel ? COLOR_ACC : COLOR_BORDER);

      // Node #
      _spr.setFont(&fonts::Font0);
      _spr.setTextColor(onl ? COLOR_ACC : COLOR_MUTED, sel ? COLOR_CARD_HI : COLOR_CARD);
      _spr.setTextDatum(TL_DATUM);
      char nTag[6];
      snprintf(nTag, sizeof(nTag), "#%d", i + 1);
      _spr.drawString(nTag, bx + 3, by + 3);

      if (flt) {
        _spr.setTextDatum(TR_DATUM);
        _spr.setTextColor(COLOR_RED, sel ? COLOR_CARD_HI : COLOR_CARD);
        _spr.drawString("!", bx + bw - 3, by + 3);
      }

      if (onl) {
        _spr.setFont(&fonts::Font2);
        _spr.setTextColor(COLOR_TEXT, sel ? COLOR_CARD_HI : COLOR_CARD);
        _spr.setTextDatum(MC_DATUM);
        char vStr[8];
        snprintf(vStr, sizeof(vStr), "%.1f", hubNodes[i].totalVoltage);
        _spr.drawString(vStr, bx + bw / 2, by + 28);

        _spr.setFont(&fonts::Font0);
        _spr.setTextColor(_socColor(hubNodes[i].soc), sel ? COLOR_CARD_HI : COLOR_CARD);
        char sStr[8];
        snprintf(sStr, sizeof(sStr), "%d%%", hubNodes[i].soc);
        _spr.drawString(sStr, bx + bw / 2, by + 45);

        _spr.setTextColor(COLOR_MUTED, sel ? COLOR_CARD_HI : COLOR_CARD);
        char aStr[8];
        snprintf(aStr, sizeof(aStr), "%+.0fA", hubNodes[i].current);
        _spr.drawString(aStr, bx + bw / 2, by + 58);
      } else {
        _spr.setFont(&fonts::Font0);
        _spr.setTextColor(COLOR_MUTED, sel ? COLOR_CARD_HI : COLOR_CARD);
        _spr.setTextDatum(MC_DATUM);
        _spr.drawString("—.—", bx + bw / 2, by + 32);
        _spr.drawString("ОФЛ", bx + bw / 2, by + 48);
      }
    }
  }
  _pushSlice(1);

  // ─── SLICE 2 (y = 160..239): Nodes 6..10 Cards ────────
  _beginSlice();
  {
    for (uint8_t i = 5; i < 10; i++) {
      int16_t bx = 6 + (i - 5) * 46;
      int16_t bw = 43;
      int16_t by = 4;
      int16_t bh = 72;

      bool onl = isHubNodeOnline(i);
      bool sel = (selectedHubNode == (i + 1));
      bool flt = onl && (hubNodes[i].protectionStatus != 0);

      _spr.fillRoundRect(bx, by, bw, bh, 4, sel ? COLOR_CARD_HI : COLOR_CARD);
      _spr.drawRoundRect(bx, by, bw, bh, 4, flt ? COLOR_RED : sel ? COLOR_ACC : COLOR_BORDER);

      _spr.setFont(&fonts::Font0);
      _spr.setTextColor(onl ? COLOR_ACC : COLOR_MUTED, sel ? COLOR_CARD_HI : COLOR_CARD);
      _spr.setTextDatum(TL_DATUM);
      char nTag[6];
      snprintf(nTag, sizeof(nTag), "#%d", i + 1);
      _spr.drawString(nTag, bx + 3, by + 3);

      if (flt) {
        _spr.setTextDatum(TR_DATUM);
        _spr.setTextColor(COLOR_RED, sel ? COLOR_CARD_HI : COLOR_CARD);
        _spr.drawString("!", bx + bw - 3, by + 3);
      }

      if (onl) {
        _spr.setFont(&fonts::Font2);
        _spr.setTextColor(COLOR_TEXT, sel ? COLOR_CARD_HI : COLOR_CARD);
        _spr.setTextDatum(MC_DATUM);
        char vStr[8];
        snprintf(vStr, sizeof(vStr), "%.1f", hubNodes[i].totalVoltage);
        _spr.drawString(vStr, bx + bw / 2, by + 28);

        _spr.setFont(&fonts::Font0);
        _spr.setTextColor(_socColor(hubNodes[i].soc), sel ? COLOR_CARD_HI : COLOR_CARD);
        char sStr[8];
        snprintf(sStr, sizeof(sStr), "%d%%", hubNodes[i].soc);
        _spr.drawString(sStr, bx + bw / 2, by + 45);

        _spr.setTextColor(COLOR_MUTED, sel ? COLOR_CARD_HI : COLOR_CARD);
        char aStr[8];
        snprintf(aStr, sizeof(aStr), "%+.0fA", hubNodes[i].current);
        _spr.drawString(aStr, bx + bw / 2, by + 58);
      } else {
        _spr.setFont(&fonts::Font0);
        _spr.setTextColor(COLOR_MUTED, sel ? COLOR_CARD_HI : COLOR_CARD);
        _spr.setTextDatum(MC_DATUM);
        _spr.drawString("—.—", bx + bw / 2, by + 32);
        _spr.drawString("ОФЛ", bx + bw / 2, by + 48);
      }
    }
  }
  _pushSlice(2);

  // ─── SLICE 3 (y = 240..319): Totals & Footer ──────────
  _beginSlice();
  {
    _spr.fillRoundRect(6, 3, SCRW - 12, 54, 6, COLOR_CARD);
    _spr.drawRoundRect(6, 3, SCRW - 12, 54, 6, COLOR_BORDER);

    _spr.setFont(&fonts::efontCN_12);
    _spr.setTextColor(COLOR_MUTED, COLOR_CARD);
    _spr.setTextDatum(TL_DATUM);
    _spr.drawString("ЗАПАС ЕНЕРГІЇ МЕРЕЖІ", 14, 8);

    _spr.setTextColor(COLOR_TEXT, COLOR_CARD);
    _spr.setTextDatum(TR_DATUM);
    char capBuf[40];
    snprintf(capBuf, sizeof(capBuf), "%.0f / %.0f Ah", totRemAh, totNomAh);
    _spr.drawString(capBuf, SCRW - 14, 8);

    // Fleet Energy progress bar
    float fleetPct = totNomAh > 0 ? (totRemAh / totNomAh) : 0;
    _spr.fillRect(14, 28, SCRW - 28, 6, COLOR_BG);
    int16_t fFillW = (int16_t)((SCRW - 28) * _clampVal(fleetPct, 0.0f, 1.0f));
    if (fFillW > 0) _spr.fillRect(14, 28, fFillW, 6, COLOR_ACC);

    _spr.setFont(&fonts::efontCN_12);
    _spr.setTextDatum(BL_DATUM);
    _spr.setTextColor(COLOR_MUTED, COLOR_CARD);
    char kwhBuf[36];
    snprintf(kwhBuf, sizeof(kwhBuf), "~%.1f кВт·год", (totRemAh * 51.2f) / 1000.0f);
    _spr.drawString(kwhBuf, 14, 52);

    // Footer
    _spr.setTextDatum(MR_DATUM);
    _spr.setTextColor(COLOR_ACC, COLOR_BG);
    _spr.drawString("● ○ ○ (Хаб Огляд)", SCRW - 10, 70);
  }
  _pushSlice(3);
}

// Page 1: Hub Selected Node Detail
static void _renderHubNodeDetail() {
  if (selectedHubNode < 1 || selectedHubNode > MESH_MAX_NODES) selectedHubNode = 1;
  uint8_t nIdx = selectedHubNode - 1;
  const HubNodeState* st = (hubNodes != nullptr) ? &hubNodes[nIdx] : nullptr;
  bool onl = (st != nullptr) && isHubNodeOnline(nIdx);

  for (uint8_t s = 0; s < 4; s++) {
    _beginSlice();

    if (s == 0) {
      // Header with Node Switcher Indicator
      _spr.fillRect(0, 0, SCRW, 20, COLOR_CARD);
      _spr.drawFastHLine(0, 19, SCRW, COLOR_BORDER);
      _spr.setFont(&fonts::efontCN_12);
      _spr.setTextColor(COLOR_ACC, COLOR_CARD);
      _spr.setTextDatum(ML_DATUM);
      const char* nLabel = (onl && st && st->name[0] != '\0') ? st->name : "ОФЛАЙН";
      char hBuf[56];
      snprintf(hBuf, sizeof(hBuf), "БАТАРЕЯ #%d: %s", selectedHubNode, safeCStr(nLabel, "ОФЛАЙН"));
      _spr.drawString(hBuf, 8, 10);

      _spr.setTextDatum(MR_DATUM);
      _spr.setTextColor(onl ? COLOR_GREEN : COLOR_RED, COLOR_CARD);
      _spr.drawString(onl ? "✓ ОНЛАЙН" : "✗ ВТРАЧЕНО", SCRW - 8, 10);

      // Card 1: SoC & Voltage
      _spr.fillRoundRect(6, 24, SCRW - 12, 52, 6, COLOR_CARD);
      _spr.drawRoundRect(6, 24, SCRW - 12, 52, 6, COLOR_BORDER);

      if (onl && st) {
        _spr.setFont(&fonts::Font4);
        _spr.setTextColor(_socColor(st->soc), COLOR_CARD);
        _spr.setTextDatum(ML_DATUM);
        char socBuf[8];
        snprintf(socBuf, sizeof(socBuf), "%d%%", st->soc);
        _spr.drawString(socBuf, 14, 50);

        _spr.setFont(&fonts::Font4);
        _spr.setTextColor(COLOR_TEXT, COLOR_CARD);
        _spr.setTextDatum(MR_DATUM);
        char vBuf[12];
        snprintf(vBuf, sizeof(vBuf), "%.2f V", st->totalVoltage);
        _spr.drawString(vBuf, SCRW - 14, 50);
      } else {
        _spr.setFont(&fonts::efontCN_12);
        _spr.setTextColor(COLOR_MUTED, COLOR_CARD);
        _spr.setTextDatum(MC_DATUM);
        _spr.drawString("Немає даних від цієї батареї", SCRW / 2, 50);
      }
    } else if (s == 1) {
      _spr.fillRoundRect(6, 3, SCRW - 12, 74, 6, COLOR_CARD);
      _spr.drawRoundRect(6, 3, SCRW - 12, 74, 6, COLOR_BORDER);

      if (onl && st) {
        _spr.setFont(&fonts::efontCN_12);
        _spr.setTextColor(COLOR_MUTED, COLOR_CARD);
        _spr.setTextDatum(TL_DATUM);
        _spr.drawString("СТРУМ ТА ПОТУЖНІСТЬ", 14, 8);

        _spr.setFont(&fonts::Font4);
        _spr.setTextColor(st->current > 0.15f ? COLOR_GREEN : st->current < -0.15f ? COLOR_YELLOW : COLOR_TEXT, COLOR_CARD);
        char aBuf[12];
        snprintf(aBuf, sizeof(aBuf), "%+.1f A", st->current);
        _spr.drawString(aBuf, 14, 25);

        _spr.setTextDatum(TR_DATUM);
        _spr.setTextColor(COLOR_ACC, COLOR_CARD);
        char pBuf[12];
        snprintf(pBuf, sizeof(pBuf), "%d W", (int)fabsf(st->totalVoltage * st->current));
        _spr.drawString(pBuf, SCRW - 14, 25);

        _spr.setFont(&fonts::efontCN_12);
        _spr.setTextDatum(BL_DATUM);
        _spr.setTextColor(COLOR_MUTED, COLOR_CARD);
        char ahBuf[40];
        snprintf(ahBuf, sizeof(ahBuf), "Залишок: %.1f / %.0f Ah", st->capacityRemaining, st->capacityTotal);
        _spr.drawString(ahBuf, 14, 71);
      } else {
        _spr.setFont(&fonts::efontCN_12);
        _spr.setTextColor(COLOR_MUTED, COLOR_CARD);
        _spr.setTextDatum(MC_DATUM);
        _spr.drawString("Вузол не надсилає телеметрію", SCRW / 2, 40);
      }
    } else if (s == 2) {
      _spr.fillRoundRect(6, 3, SCRW - 12, 74, 6, COLOR_CARD);
      _spr.drawRoundRect(6, 3, SCRW - 12, 74, 6, COLOR_BORDER);

      if (onl && st) {
        _spr.setFont(&fonts::efontCN_12);
        _spr.setTextColor(COLOR_MUTED, COLOR_CARD);
        _spr.setTextDatum(TL_DATUM);
        _spr.drawString("ТЕМПЕРАТУРИ ТА ЗАХИСТ", 14, 8);

        _spr.setTextColor(_tempColor(st->temperatures[0]), COLOR_CARD);
        char tStr[28];
        snprintf(tStr, sizeof(tStr), "T1:%.0f° T2:%.0f°", st->temperatures[0], st->temperatures[1]);
        _spr.drawString(tStr, 14, 28);

        uint16_t ps = st->protectionStatus;
        _spr.setTextDatum(BL_DATUM);
        if (ps == 0) {
          _spr.setTextColor(COLOR_GREEN, COLOR_CARD);
          _spr.drawString("✓ Стан захисту: НОРМА", 14, 71);
        } else {
          _spr.setTextColor(COLOR_RED, COLOR_CARD);
          char psBuf[48];
          snprintf(psBuf, sizeof(psBuf), "! ЗАХИСТ: АВАРІЯ 0x%04X", ps);
          _spr.drawString(psBuf, 14, 71);
        }
      } else {
        _spr.setFont(&fonts::efontCN_12);
        _spr.setTextColor(COLOR_MUTED, COLOR_CARD);
        _spr.setTextDatum(MC_DATUM);
        _spr.drawString("Очікування зв'язку по ESP-NOW...", SCRW / 2, 40);
      }
    } else if (s == 3) {
      _spr.fillRoundRect(6, 3, SCRW - 12, 54, 6, COLOR_CARD);
      _spr.drawRoundRect(6, 3, SCRW - 12, 54, 6, COLOR_BORDER);

      _spr.setFont(&fonts::efontCN_12);
      _spr.setTextColor(COLOR_MUTED, COLOR_CARD);
      _spr.setTextDatum(TL_DATUM);
      _spr.drawString("НАВІГАЦІЯ ВУЗЛІВ", 14, 8);

      _spr.setTextColor(COLOR_ACC, COLOR_CARD);
      _spr.drawString("Кнопка BOOT: наступна нода", 14, 28);

      // Footer
      _spr.setTextDatum(MR_DATUM);
      _spr.setTextColor(COLOR_ACC, COLOR_BG);
      _spr.drawString("○ ● ○ (2/3)", SCRW - 10, 70);
    }

    _pushSlice(s);
  }
}

// Page 2: Hub System Status & MQTT Cloud
static void _renderHubStatus() {
  for (uint8_t s = 0; s < 4; s++) {
    _beginSlice();

    if (s == 0) {
      _spr.fillRect(0, 0, SCRW, 20, COLOR_CARD);
      _spr.drawFastHLine(0, 19, SCRW, COLOR_BORDER);
      _spr.setFont(&fonts::efontCN_12);
      _spr.setTextColor(COLOR_ACC, COLOR_CARD);
      _spr.setTextDatum(ML_DATUM);
      _spr.drawString("ТЕХНІЧНИЙ СТАН ХАБА", 8, 10);

      _spr.fillRoundRect(6, 24, SCRW - 12, 52, 6, COLOR_CARD);
      _spr.drawRoundRect(6, 24, SCRW - 12, 52, 6, COLOR_BORDER);
      _spr.setFont(&fonts::efontCN_12);
      _spr.setTextColor(COLOR_MUTED, COLOR_CARD);
      _spr.setTextDatum(TL_DATUM);
      _spr.drawString("WI-FI ПІДКЛЮЧЕННЯ", 14, 28);

      _spr.setTextColor(COLOR_TEXT, COLOR_CARD);
      String staIpStr = wifiConnected ? WiFi.localIP().toString() : String("Немає");
      char wBuf[48];
      snprintf(wBuf, sizeof(wBuf), "IP: %s (%d dBm)", safeCStr(staIpStr.c_str(), "Немає"), WiFi.RSSI());
      _spr.drawString(wBuf, 14, 43);

      String apIpStr = WiFi.softAPIP().toString();
      char apBuf[40];
      snprintf(apBuf, sizeof(apBuf), "AP: %s (ch%d)", safeCStr(apIpStr.c_str(), "192.168.4.1"), hubChannel);
      _spr.drawString(apBuf, 14, 58);
    } else if (s == 1) {
      _spr.fillRoundRect(6, 3, SCRW - 12, 74, 6, COLOR_CARD);
      _spr.drawRoundRect(6, 3, SCRW - 12, 74, 6, COLOR_BORDER);
      _spr.setFont(&fonts::efontCN_12);
      _spr.setTextColor(COLOR_MUTED, COLOR_CARD);
      _spr.setTextDatum(TL_DATUM);
      _spr.drawString("ХМАРА MQTT (TLS 8883)", 14, 7);

      _spr.setTextColor(mqttConnected ? COLOR_GREEN : mqttEnabled ? COLOR_YELLOW : COLOR_MUTED, COLOR_CARD);
      _spr.drawString(mqttConnected ? "✓ ПІДКЛЮЧЕНО (ONLINE)" : mqttEnabled ? "⏳ З'ЄДНАННЯ..." : "✗ ВИМКНЕНО", 14, 24);

      _spr.setTextColor(COLOR_TEXT, COLOR_CARD);
      char srvBuf[48];
      String srv = mqttHost.length() > 0 ? mqttHost : String("(не вказано)");
      if (srv.length() > 22) srv = srv.substring(0, 19) + "...";
      snprintf(srvBuf, sizeof(srvBuf), "Host: %s", safeCStr(srv.c_str(), "(не вказано)"));
      _spr.drawString(srvBuf, 14, 41);

      char devBuf[48];
      String pref = mqttPrefix.length() > 0 ? mqttPrefix : String("(auto)");
      if (pref.length() > 20) pref = pref.substring(0, 17) + "...";
      snprintf(devBuf, sizeof(devBuf), "Префікс: %s", safeCStr(pref.c_str(), "(auto)"));
      _spr.drawString(devBuf, 14, 58);
    } else if (s == 2) {
      _spr.fillRoundRect(6, 3, SCRW - 12, 74, 6, COLOR_CARD);
      _spr.drawRoundRect(6, 3, SCRW - 12, 74, 6, COLOR_BORDER);
      _spr.setFont(&fonts::efontCN_12);
      _spr.setTextColor(COLOR_MUTED, COLOR_CARD);
      _spr.setTextDatum(TL_DATUM);
      _spr.drawString("ESP-NOW МЕРЕЖА ТА PSRAM", 14, 7);

      uint8_t onl = 0;
      if (hubNodes != nullptr) {
        for (uint8_t i = 0; i < MESH_MAX_NODES; i++) if (isHubNodeOnline(i)) onl++;
      }

      _spr.setTextColor(COLOR_ACC, COLOR_CARD);
      char mBuf[44];
      snprintf(mBuf, sizeof(mBuf), "Батарей онлайн: %d з 10", onl);
      _spr.drawString(mBuf, 14, 24);

      _spr.setTextColor(COLOR_TEXT, COLOR_CARD);
      char psBuf[44];
      snprintf(psBuf, sizeof(psBuf), "PSRAM Вільна: %d KB", (int)(ESP.getFreePsram() / 1024));
      _spr.drawString(psBuf, 14, 41);

      char hstBuf[56];
      snprintf(hstBuf, sizeof(hstBuf), "Історія: %d точок (6 год @ 30с)", HUB_HISTORY_CAP);
      _spr.drawString(hstBuf, 14, 58);
    } else if (s == 3) {
      _spr.fillRoundRect(6, 3, SCRW - 12, 54, 6, COLOR_CARD);
      _spr.drawRoundRect(6, 3, SCRW - 12, 54, 6, COLOR_BORDER);
      _spr.setFont(&fonts::efontCN_12);
      _spr.setTextColor(COLOR_MUTED, COLOR_CARD);
      _spr.setTextDatum(TL_DATUM);
      _spr.drawString("ПАМ'ЯТЬ ТА МІКРОКОНТРОЛЕР", 14, 8);

      _spr.setTextColor(COLOR_TEXT, COLOR_CARD);
      char hpBuf[36];
      snprintf(hpBuf, sizeof(hpBuf), "ESP32-S3 • Heap: %d KB", (int)(ESP.getFreeHeap() / 1024));
      _spr.drawString(hpBuf, 14, 26);

      // Footer
      _spr.setTextDatum(MR_DATUM);
      _spr.setTextColor(COLOR_ACC, COLOR_BG);
      _spr.drawString("○ ○ ● (3/3)", SCRW - 10, 70);
    }

    _pushSlice(s);
  }
}

// ═══════════════════════════════════════════════════════
//  3. ROLE_REPEATER — РЕТРАНСЛЯТОР ESP-NOW
// ═══════════════════════════════════════════════════════

static void _renderRepeaterScreen() {
  for (uint8_t s = 0; s < 4; s++) {
    _beginSlice();

    if (s == 0) {
      _spr.fillRect(0, 0, SCRW, 20, COLOR_CARD);
      _spr.drawFastHLine(0, 19, SCRW, COLOR_BORDER);
      _spr.setFont(&fonts::efontCN_12);
      _spr.setTextColor(COLOR_ACC, COLOR_CARD);
      _spr.setTextDatum(ML_DATUM);
      _spr.drawString("JBD REPEATER MESH", 8, 10);

      _spr.fillRoundRect(6, 24, SCRW - 12, 52, 6, COLOR_CARD);
      _spr.drawRoundRect(6, 24, SCRW - 12, 52, 6, COLOR_BORDER);
      _spr.setFont(&fonts::efontCN_12);
      _spr.setTextColor(COLOR_MUTED, COLOR_CARD);
      _spr.setTextDatum(TL_DATUM);
      _spr.drawString("РЕЖИМ РЕТРАНСЛЯТОРА", 14, 28);

      _spr.setTextColor(COLOR_TEXT, COLOR_CARD);
      char chBuf[40];
      snprintf(chBuf, sizeof(chBuf), "Канал ESP-NOW: ch%d", hubChannel);
      _spr.drawString(chBuf, 14, 43);

      String apIpStr = WiFi.softAPIP().toString();
      char apBuf[40];
      snprintf(apBuf, sizeof(apBuf), "AP: %s", safeCStr(apIpStr.c_str(), "192.168.4.1"));
      _spr.drawString(apBuf, 14, 58);
    } else if (s == 1) {
      _spr.fillRoundRect(6, 3, SCRW - 12, 74, 6, COLOR_CARD);
      _spr.drawRoundRect(6, 3, SCRW - 12, 74, 6, COLOR_BORDER);

      _spr.setFont(&fonts::efontCN_12);
      _spr.setTextColor(COLOR_MUTED, COLOR_CARD);
      _spr.setTextDatum(TL_DATUM);
      _spr.drawString("СТАТИСТИКА РЕТРАНСЛЯЦІЇ", 14, 7);

      _spr.setFont(&fonts::Font4);
      _spr.setTextColor(COLOR_ACC, COLOR_CARD);
      char relBuf[16];
      snprintf(relBuf, sizeof(relBuf), "%u", repeaterRelayedCount);
      _spr.drawString(relBuf, 14, 25);

      _spr.setFont(&fonts::efontCN_12);
      _spr.setTextDatum(BL_DATUM);
      _spr.setTextColor(COLOR_MUTED, COLOR_CARD);
      char dedupBuf[48];
      snprintf(dedupBuf, sizeof(dedupBuf), "Фільтр дублів (48): %u", repeaterDedupCount);
      _spr.drawString(dedupBuf, 14, 71);
    } else if (s == 2) {
      _spr.fillRoundRect(6, 3, SCRW - 12, 74, 6, COLOR_CARD);
      _spr.drawRoundRect(6, 3, SCRW - 12, 74, 6, COLOR_BORDER);

      _spr.setFont(&fonts::efontCN_12);
      _spr.setTextColor(COLOR_MUTED, COLOR_CARD);
      _spr.setTextDatum(TL_DATUM);
      _spr.drawString("ЕНЕРГОЗБЕРЕЖЕННЯ (HYBRID SLEEP)", 14, 7);

      _spr.setTextColor(webServerActive ? COLOR_GREEN : COLOR_YELLOW, COLOR_CARD);
      _spr.drawString(webServerActive ? "✓ ВЕБ-СЕРВІС АКТИВНИЙ" : "💤 СОН (АКТИВНИЙ РЕТРАНСЛЯТОР)", 14, 25);

      _spr.setTextColor(COLOR_TEXT, COLOR_CARD);
      _spr.setTextDatum(BL_DATUM);
      _spr.drawString("BOOT кнопка: розбудити веб", 14, 71);
    } else if (s == 3) {
      _spr.fillRoundRect(6, 3, SCRW - 12, 54, 6, COLOR_CARD);
      _spr.drawRoundRect(6, 3, SCRW - 12, 54, 6, COLOR_BORDER);

      _spr.setFont(&fonts::efontCN_12);
      _spr.setTextColor(COLOR_MUTED, COLOR_CARD);
      _spr.setTextDatum(TL_DATUM);
      _spr.drawString("СИСТЕМА", 14, 8);

      _spr.setTextColor(COLOR_TEXT, COLOR_CARD);
      char hBuf[32];
      snprintf(hBuf, sizeof(hBuf), "Heap: %d KB", (int)(ESP.getFreeHeap() / 1024));
      _spr.drawString(hBuf, 14, 26);

      _spr.setTextDatum(MR_DATUM);
      _spr.setTextColor(COLOR_ACC, COLOR_BG);
      _spr.drawString("● Репітер", SCRW - 10, 70);
    }

    _pushSlice(s);
  }
}

// ─── Boot Splash ──────────────────────────────────────
static void _splash() {
  _tft.fillScreen(COLOR_BG);

  _tft.setFont(&fonts::Font4);
  _tft.setTextColor(COLOR_ACC, COLOR_BG);
  _tft.setTextDatum(MC_DATUM);
  _tft.drawString("JBD SMART BMS", SCRW / 2, SCRH / 2 - 45);

  _tft.setFont(&fonts::efontCN_12);
  _tft.setTextColor(COLOR_MUTED, COLOR_BG);
  _tft.drawString("Distributed ESP-NOW Mesh & Hub", SCRW / 2, SCRH / 2 - 15);

  const char* rStr = (deviceRole == ROLE_WIFI_HUB) ? "РОЛЬ: WI-FI ХАБ (HUB)" :
                     (deviceRole == ROLE_REPEATER) ? "РОЛЬ: РЕТРАНСЛЯТОР (REPEATER)" :
                                                     "РОЛЬ: ВУЗОЛ БАТАРЕЇ (NODE)";
  _tft.setTextColor(COLOR_TEXT, COLOR_BG);
  _tft.drawString(rStr, SCRW / 2, SCRH / 2 + 10);

  // Progress Bar
  int16_t bx = 30, by = SCRH / 2 + 35, bw = SCRW - 60;
  _tft.drawRoundRect(bx, by, bw, 8, 3, COLOR_BORDER);
  for (uint8_t p = 0; p <= 100; p += 5) {
    int16_t fw = (int16_t)((bw - 2) * (p / 100.0f));
    if (fw > 0) _tft.fillRect(bx + 1, by + 1, fw, 6, COLOR_ACC);
    delay(15);
    yield();
  }

  _tft.setFont(&fonts::efontCN_12);
  _tft.setTextColor(COLOR_GREEN, COLOR_BG);
  _tft.drawString("Систему ініціалізовано!", SCRW / 2, SCRH / 2 + 65);
  delay(350);
}

// ═══════════════════════════════════════════════════════
//  PUBLIC API
// ═══════════════════════════════════════════════════════

inline bool initDisplay() {
  Serial.println("[Display] initDisplay() LovyanGFX + ST7789 240×320");

  _tft.init();
  _tft.setRotation(0); // Портретна орієнтація, роз'єм USB знизу
  _tft.fillScreen(COLOR_BG);

  // Створення 80px DMA спрайту для усунення мерехтіння
  _spr.setColorDepth(16);
  if (_spr.createSprite(SCRW, SPRITE_H)) {
    _sprOk = true;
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
  _tft.setTextColor(COLOR_RED, COLOR_BG);
  _tft.setFont(&fonts::Font4);
  _tft.setCursor(10, 20);
  _tft.println("OTA UPDATE");
  _tft.setTextColor(COLOR_TEXT, COLOR_BG);
  _tft.setFont(&fonts::efontCN_12);
  _tft.setCursor(10, 60);
  _tft.println("Завантаження прошивки...");
  _tft.drawRoundRect(10, 85, 220, 18, 4, COLOR_BORDER);
}

inline void otaUpdateProgress(int percent) {
  if (!_inited || !displayActive) return;
  int pw = (216 * percent) / 100;
  if (pw > 0) _tft.fillRect(12, 87, pw, 14, COLOR_GREEN);
  _tft.setTextColor(COLOR_TEXT, COLOR_BG);
  _tft.setFont(&fonts::Font2);
  _tft.setCursor(10, 115);
  _tft.printf("Прогрес: %d%%", percent);
}

inline void otaUpdateComplete() {
  if (!_inited || !displayActive) return;
  _tft.fillScreen(COLOR_BG);
  _tft.setTextColor(COLOR_GREEN, COLOR_BG);
  _tft.setFont(&fonts::Font4);
  _tft.setCursor(10, 40);
  _tft.println("УСПІШНО!");
  _tft.setFont(&fonts::efontCN_12);
  _tft.setTextColor(COLOR_TEXT, COLOR_BG);
  _tft.setCursor(10, 80);
  _tft.println("Перезавантаження пристрою...");
  delay(800);
}

#endif // NO_DISPLAY
