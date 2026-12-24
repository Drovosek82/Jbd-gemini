// lgfx_config.h — LovyanGFX runtime-configurable ST7789 240x320 driver
// Included exclusively by display.h when NO_DISPLAY is not defined.
#pragma once

#pragma push_macro("Serial")
#undef Serial
#include <LovyanGFX.hpp>
#pragma pop_macro("Serial")
#include "GLOBAL_STATE.h"

class LGFX : public lgfx::LGFX_Device {
  lgfx::Panel_ST7789  _panel;
  lgfx::Bus_SPI       _bus;
  lgfx::Light_PWM     _light;

public:
  explicit LGFX(const DisplayConfig& dcfg) {
    Serial.println("[LGFX] Constructor - configuring SPI and panel");

    // ── SPI Bus ─────────────────────────────────────────
    {
      auto cfg = _bus.config();
      cfg.spi_host    = SPI2_HOST;
      cfg.spi_mode    = 0;
      cfg.freq_write  = 40000000;
      cfg.freq_read   = 16000000;
      cfg.spi_3wire   = false;
      cfg.use_lock    = true;
      cfg.dma_channel = SPI_DMA_CH_AUTO;

      cfg.pin_sclk    = dcfg.sclk;
      cfg.pin_mosi    = dcfg.mosi;
      cfg.pin_miso    = dcfg.miso;
      cfg.pin_dc      = dcfg.dc;

      Serial.printf("[LGFX] SPI pins: SCLK=%d MOSI=%d MISO=%d DC=%d\n",
                    dcfg.sclk, dcfg.mosi, dcfg.miso, dcfg.dc);
      _bus.config(cfg);
      _panel.setBus(&_bus);
    }

    // ── Panel ST7789V ────────────────────────────────────
    {
      auto cfg = _panel.config();
      cfg.pin_cs           = dcfg.cs;
      cfg.pin_rst          = dcfg.rst;
      cfg.pin_busy         = -1;

      Serial.printf("[LGFX] Panel pins: CS=%d RST=%d BL=%d rot=%u inv=%d\n",
                    dcfg.cs, dcfg.rst, dcfg.bl, dcfg.rot, dcfg.invert ? 1 : 0);

      cfg.memory_width     = 240;
      cfg.memory_height    = 320;
      cfg.panel_width      = 240;
      cfg.panel_height     = 320;

      cfg.offset_x         = 0;
      cfg.offset_y         = 0;
      cfg.offset_rotation  = 0;

      cfg.dummy_read_pixel = 8;
      cfg.dummy_read_bits  = 1;

      cfg.readable         = false;
      cfg.invert           = dcfg.invert;
      cfg.rgb_order        = false;
      cfg.dlen_16bit       = false;
      cfg.bus_shared       = false;

      _panel.config(cfg);
    }

    // ── Backlight PWM (only when pin_bl >= 0) ────────────
    {
      auto cfg = _light.config();
      cfg.pin_bl      = dcfg.bl;
      cfg.invert      = false;
      cfg.freq        = 5000;
      cfg.pwm_channel = 0;

      if (cfg.pin_bl >= 0) {
        ledcSetup(cfg.pwm_channel, cfg.freq, 8);
        ledcAttachPin(cfg.pin_bl, cfg.pwm_channel);
        _light.config(cfg);
        _panel.setLight(&_light);
      }
    }

    setPanel(&_panel);
  }
};
