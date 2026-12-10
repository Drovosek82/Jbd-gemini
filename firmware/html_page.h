// html_page.h — Web Interface HTML stored in PROGMEM (flash)
#pragma once
#include <pgmspace.h>

static const char HTML_PAGE[] PROGMEM = R"===(
<!DOCTYPE html>
<html lang="uk">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>JBD BMS Controller</title>
<style>
:root{
  --bg:#0a0e1a;--sur:#111827;--sur2:#1a2235;--brd:#1e2d45;
  --ac:#00d4ff;--ac2:#00ff88;--warn:#ffaa00;--err:#ff4455;
  --txt:#e2e8f0;--mut:#64748b;
}
*{margin:0;padding:0;box-sizing:border-box}
body{background:var(--bg);color:var(--txt);font-family:'Courier New',monospace;padding-bottom:24px}

/* ── NAV ── */
nav{display:flex;background:var(--sur);border-bottom:1px solid var(--brd);position:sticky;top:0;z-index:99}
.tab{flex:1;padding:13px 4px;text-align:center;font-size:10px;letter-spacing:.8px;text-transform:uppercase;color:var(--mut);cursor:pointer;border-bottom:2px solid transparent;transition:all .2s;user-select:none}
.tab.on{color:var(--ac);border-bottom-color:var(--ac)}
.tab:hover:not(.on){color:var(--txt)}

/* ── PAGES ── */
.pg{display:none;padding:14px}
.pg.on{display:block}

/* ── HEADER ── */
.phdr{display:flex;align-items:center;justify-content:space-between;background:var(--sur);border:1px solid var(--brd);border-radius:8px;padding:11px 16px;margin-bottom:14px}
.logo{font-size:16px;font-weight:bold;color:var(--ac);letter-spacing:2px}
.logo b{color:var(--ac2)}
.srow{display:flex;align-items:center;gap:8px;font-size:11px;color:var(--mut);flex-wrap:wrap}
.dot{width:8px;height:8px;border-radius:50%;background:var(--err);animation:pu 2s infinite;flex-shrink:0}
.dot.ok{background:var(--ac2);animation:none}
@keyframes pu{0%,100%{opacity:1}50%{opacity:.3}}
.chip{font-size:10px;padding:2px 8px;border-radius:4px;background:var(--sur2);border:1px solid var(--brd);color:var(--mut);white-space:nowrap}
.chip.ok{background:rgba(0,255,136,.1);color:var(--ac2);border-color:var(--ac2)}
.chip.er{background:rgba(255,68,85,.1);color:var(--err);border-color:var(--err)}
.chip.wn{background:rgba(255,170,0,.1);color:var(--warn);border-color:var(--warn)}

/* ── METRIC CARDS ── */
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:10px;margin-bottom:14px}
.card{background:var(--sur);border:1px solid var(--brd);border-radius:8px;padding:12px 14px}
.clbl{font-size:10px;color:var(--mut);text-transform:uppercase;letter-spacing:1px;margin-bottom:5px}
.cval{font-size:24px;font-weight:bold;color:var(--ac);line-height:1}
.cu{font-size:12px;color:var(--mut);margin-left:3px}
.csub{font-size:10px;color:var(--mut);margin-top:4px}
.card.wn .cval{color:var(--warn)}
.card.er .cval{color:var(--err)}
.card.ok .cval{color:var(--ac2)}

/* ── SOC ── */
.soc-box{background:var(--sur);border:1px solid var(--brd);border-radius:8px;padding:14px;margin-bottom:14px}
.soc-hdr{display:flex;justify-content:space-between;align-items:baseline;margin-bottom:9px}
.soc-lbl{font-size:10px;color:var(--mut);text-transform:uppercase;letter-spacing:1px}
.soc-num{font-size:30px;font-weight:bold;color:var(--ac2)}
.bar{height:12px;background:var(--sur2);border-radius:6px;overflow:hidden;border:1px solid var(--brd)}
.bar-f{height:100%;border-radius:6px;background:var(--ac2);transition:width .8s,background .4s}
.bar-f.wn{background:var(--warn)}
.bar-f.er{background:var(--err)}
.soc-ft{display:flex;justify-content:space-between;margin-top:5px;font-size:10px;color:var(--mut)}

/* ── FET STATUS ── */
.fet-row{display:flex;gap:8px;margin-bottom:14px;flex-wrap:wrap}
.fet-card{flex:1;min-width:130px;background:var(--sur);border:1px solid var(--brd);border-radius:8px;padding:11px 13px;display:flex;align-items:center;gap:10px}
.fled{width:10px;height:10px;border-radius:50%;background:var(--brd);flex-shrink:0;transition:all .3s}
.fled.on{background:var(--ac2);box-shadow:0 0 8px var(--ac2)}
.fled.off{background:var(--err)}

/* ── SECTION BOX ── */
.box{background:var(--sur);border:1px solid var(--brd);border-radius:8px;padding:14px;margin-bottom:14px}
.stitle{font-size:10px;color:var(--mut);text-transform:uppercase;letter-spacing:1px;margin-bottom:11px;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px}

/* ── CELL GRID ── */
.cgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(74px,1fr));gap:6px}
.cell{background:var(--sur2);border:1px solid var(--brd);border-radius:6px;padding:7px;text-align:center;transition:border-color .3s,background .3s}
.cell.hi{border-color:var(--ac2)}
.cell.lo{border-color:var(--warn)}
.cell.bal{border-color:var(--warn);background:rgba(255,170,0,.1);animation:balp 1s infinite}
@keyframes balp{0%,100%{opacity:1}50%{opacity:.6}}
.cnum{font-size:9px;color:var(--mut);margin-bottom:2px}
.cv{font-size:12px;font-weight:bold;color:var(--txt)}
.cbar{height:3px;background:var(--brd);border-radius:2px;margin-top:5px;overflow:hidden}
.cbf{height:100%;background:var(--ac2);border-radius:2px;transition:width .5s}
.cell.lo .cbf{background:var(--warn)}
.cell.bal .cbf{background:var(--warn)}
.bal-icon{font-size:9px;color:var(--warn);float:right}

/* ── TEMPS ── */
.trow{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px}
.tcard{flex:1;min-width:100px;background:var(--sur);border:1px solid var(--brd);border-radius:8px;padding:12px}

/* ── PROTECTION FLAGS ── */
.fgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(165px,1fr));gap:5px;margin-top:10px}
.flag{display:flex;align-items:center;gap:6px;font-size:10px;color:var(--mut);padding:5px 8px;background:var(--sur2);border-radius:5px;border:1px solid var(--brd)}
.flag.on{color:var(--err);border-color:var(--err);background:rgba(255,68,85,.1)}
.fdot{width:6px;height:6px;border-radius:50%;background:var(--brd);flex-shrink:0}
.flag.on .fdot{background:var(--err)}

/* ── BUTTONS ── */
.btns{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px}
button{background:transparent;border:1px solid var(--brd);color:var(--txt);font-family:'Courier New',monospace;font-size:11px;padding:8px 13px;border-radius:6px;cursor:pointer;letter-spacing:.6px;transition:all .2s}
button:hover{border-color:var(--ac);color:var(--ac)}
button.bac{border-color:var(--ac);color:var(--ac)}
button.bac2{border-color:var(--ac2);color:var(--ac2)}
button.bwn{border-color:var(--warn);color:var(--warn)}
button.ber{border-color:var(--err);color:var(--err)}
button:active{transform:scale(.97)}
button:disabled{opacity:.4;cursor:not-allowed;transform:none}

/* ── SETTINGS ── */
.sg{background:var(--sur);border:1px solid var(--brd);border-radius:8px;padding:14px;margin-bottom:12px}
.sg h3{font-size:10px;color:var(--mut);text-transform:uppercase;letter-spacing:1px;margin-bottom:12px;padding-bottom:8px;border-bottom:1px solid var(--brd)}
.field{margin-bottom:10px}
.field label{display:block;font-size:10px;color:var(--mut);text-transform:uppercase;letter-spacing:1px;margin-bottom:5px}
.field input,.field select{width:100%;background:var(--sur2);border:1px solid var(--brd);color:var(--txt);font-family:'Courier New',monospace;font-size:12px;padding:8px 10px;border-radius:5px;outline:none;transition:border .2s}
.field input:focus,.field select:focus{border-color:var(--ac)}
.frow{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.hint{font-size:10px;color:var(--mut);margin-top:4px;line-height:1.5}
.hr{border:none;border-top:1px solid var(--brd);margin:12px 0}

/* ── LISTS ── */
.wlist,.blist{border:1px solid var(--brd);border-radius:6px;margin-bottom:10px;overflow-y:auto}
.wlist{max-height:215px}
.blist{max-height:210px}
.witem,.bitem{display:flex;align-items:center;justify-content:space-between;padding:9px 12px;border-bottom:1px solid var(--brd);cursor:pointer;transition:background .15s}
.witem:last-child,.bitem:last-child{border-bottom:none}
.witem:hover{background:rgba(0,212,255,.05)}
.bitem:hover{background:rgba(0,255,136,.05)}
.witem.sel{background:rgba(0,212,255,.08);border-left:2px solid var(--ac)}
.bitem.sel{background:rgba(0,255,136,.08);border-left:2px solid var(--ac2)}
.wssid,.bname{font-size:12px;font-weight:bold}
.wmeta,.baddr{font-size:10px;color:var(--mut);margin-top:2px;font-family:monospace}

/* ── MISC ── */
.spin{display:inline-block;width:13px;height:13px;border:2px solid var(--brd);border-top-color:var(--ac);border-radius:50%;animation:sp .7s linear infinite;vertical-align:middle;margin-right:5px}
@keyframes sp{to{transform:rotate(360deg)}}
.toast{position:fixed;bottom:20px;left:50%;transform:translateX(-50%);background:var(--sur);border:1px solid var(--brd);border-radius:8px;padding:9px 18px;font-size:11px;opacity:0;transition:opacity .25s;pointer-events:none;z-index:999;white-space:nowrap;max-width:90vw}
.toast.show{opacity:1}
.toast.ok{border-color:var(--ac2);color:var(--ac2)}
.toast.er{border-color:var(--err);color:var(--err)}
.toast.wn{border-color:var(--warn);color:var(--warn)}
.strow{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:10px}
.rinfo{font-size:10px;color:var(--mut);display:flex;flex-wrap:wrap;gap:8px;margin-bottom:12px}
footer{text-align:center;font-size:10px;color:var(--mut);padding-top:12px;border-top:1px solid var(--brd);letter-spacing:1px}
@media(max-width:420px){.grid{grid-template-columns:1fr 1fr}.frow{grid-template-columns:1fr}.fet-row{flex-direction:column}}
</style>
</head>
<body>

<!-- ═══════════════════════════════════ NAV ═══ -->
<nav>
  <div class="tab on" onclick="gNav('dash',this)">📊 Монітор</div>
  <div class="tab"    onclick="gNav('net',this)">📡 Мережа</div>
  <div class="tab"    onclick="gNav('cloud',this)">☁ Хмара</div>
  <div class="tab"    onclick="gNav('eeprom',this)">⚙ EEPROM</div>
</nav>

<!-- ═══════════════════════════════════════════ -->
<!--  PAGE 1 — DASHBOARD                         -->
<!-- ═══════════════════════════════════════════ -->
<div class="pg on" id="pg-dash">

  <!-- Header / connection status -->
  <div class="phdr">
    <div class="logo">JBD <b>BMS</b></div>
    <div class="srow">
      <div class="dot" id="wifiDot"></div>
      <span class="chip" id="wifiChip">WiFi --</span>
      <div class="dot" id="bmsDot"></div>
      <span class="chip" id="bmsChip">BMS --</span>
    </div>
  </div>

  <!-- SOC -->
  <div class="soc-box">
    <div class="soc-hdr">
      <span class="soc-lbl">Заряд (SOC)</span>
      <span class="soc-num" id="socN">--%</span>
    </div>
    <div class="bar"><div class="bar-f" id="socF" style="width:0%"></div></div>
    <div class="soc-ft">
      <span>0%</span>
      <span id="socAh">-- / -- Аг</span>
      <span>100%</span>
    </div>
  </div>

  <!-- Main metrics -->
  <div class="grid">
    <div class="card" id="vCard">
      <div class="clbl">Напруга пакету</div>
      <div class="cval" id="vPack">--<span class="cu">В</span></div>
      <div class="csub" id="vDiff">Δ клітин: --</div>
    </div>
    <div class="card" id="iCard">
      <div class="clbl">Струм</div>
      <div class="cval" id="vCurr">--<span class="cu">А</span></div>
      <div class="csub" id="iMode">--</div>
    </div>
    <div class="card">
      <div class="clbl">Потужність</div>
      <div class="cval" id="vPwr">--<span class="cu">Вт</span></div>
      <div class="csub" id="pwrDir">--</div>
    </div>
    <div class="card">
      <div class="clbl">Цикли</div>
      <div class="cval" id="vCyc">--<span class="cu">шт</span></div>
      <div class="csub" id="bmsName" style="color:var(--ac);overflow:hidden;white-space:nowrap;text-overflow:ellipsis">--</div>
    </div>
  </div>

  <!-- FET status -->
  <div class="fet-row">
    <div class="fet-card">
      <div class="fled" id="fChgLed"></div>
      <div>
        <div class="clbl" style="margin-bottom:2px">Заряд MOS (bit0)</div>
        <div style="font-size:11px;font-weight:bold" id="fChgTxt">--</div>
      </div>
    </div>
    <div class="fet-card">
      <div class="fled" id="fDsgLed"></div>
      <div>
        <div class="clbl" style="margin-bottom:2px">Розряд MOS (bit1)</div>
        <div style="font-size:11px;font-weight:bold" id="fDsgTxt">--</div>
      </div>
    </div>
    <div class="fet-card" id="dispCard">
      <div class="fled" id="fDispLed"></div>
      <div>
        <div class="clbl" style="margin-bottom:2px">Дисплей</div>
        <div style="font-size:11px;font-weight:bold" id="fDispTxt">--</div>
      </div>
    </div>
  </div>

  <!-- FET CONTROL SWITCHES -->
  <div class="box">
    <div class="stitle"><span>Керування ключами FET (MOSFET)</span></div>
    <div class="frow">
      <div class="field">
        <label>Зарядний ключ (Charge FET)</label>
        <div style="display:flex;align-items:center;gap:10px;margin-top:5px;">
          <input type="checkbox" id="chgToggle" onchange="updateMosfetState()" style="width:20px;height:20px;accent-color:var(--ac2)">
          <span id="chgStateLbl" style="font-size:11px;color:var(--mut)">Невідомо</span>
        </div>
      </div>
      <div class="field">
        <label>Розрядний ключ (Discharge FET)</label>
        <div style="display:flex;align-items:center;gap:10px;margin-top:5px;">
          <input type="checkbox" id="dsgToggle" onchange="updateMosfetState()" style="width:20px;height:20px;accent-color:var(--ac2)">
          <span id="dsgStateLbl" style="font-size:11px;color:var(--mut)">Невідомо</span>
        </div>
      </div>
    </div>
  </div>

  <!-- Temperatures -->
  <div class="trow" id="tRow"></div>

  <!-- Cell voltages -->
  <div class="box">
    <div class="stitle">
      <span>Напруги клітин</span>
      <div style="display:flex;gap:6px;align-items:center">
        <span id="balInd" style="font-size:10px;color:var(--warn);display:none">⚡ Балансування</span>
        <span class="chip" id="cellChip">-- клітин</span>
      </div>
    </div>
    <div class="cgrid" id="cellGrid">
      <div style="color:var(--mut);font-size:10px;grid-column:1/-1">BMS не підключено</div>
    </div>
  </div>

  <!-- Protection flags -->
  <div class="box">
    <div class="stitle">
      <span>Захисні прапори JBD</span>
      <span style="font-size:9px;color:var(--mut)">protectionStatus · bit0–bit12</span>
    </div>
    <div style="font-size:10px;color:var(--mut);margin-bottom:8px">
      Raw: <span id="protRaw" style="color:var(--ac);font-family:monospace">0x0000</span>
    </div>
    <div class="fgrid" id="flagGrid"></div>
  </div>

  <!-- ESP32 System Info -->
  <div class="card" style="margin-bottom:14px">
    <h3>⚙️ Системна інформація ESP32-S3</h3>
    <div style="display:grid;grid-template-columns:repeat(2,1fr);gap:8px;font-size:10px;margin-top:10px">
      <div>
        <span style="color:var(--mut)">Uptime:</span>
        <strong id="espUptime" style="color:var(--ac);font-family:monospace">--</strong>
      </div>
      <div>
        <span style="color:var(--mut)">CPU Freq:</span>
        <strong id="espCpuFreq" style="color:var(--ac);font-family:monospace">-- MHz</strong>
      </div>
      <div>
        <span style="color:var(--mut)">Heap RAM:</span>
        <strong id="espHeap" style="color:var(--ac);font-family:monospace">-- / -- байт</strong>
      </div>
      <div>
        <span style="color:var(--mut)">PSRAM:</span>
        <strong id="espPsram" style="color:var(--ac);font-family:monospace">--</strong>
      </div>
    </div>
  </div>

  <div class="rinfo">
    <span id="lastUpd">Не оновлено</span>
    <span>|</span><span>Polling: <code>/data</code> кожні 2 с</span>
    <span>|</span><span>WiFi IP: <span id="wifiIp" style="color:var(--ac)">--</span></span>
  </div>

  <footer>ESP32-S3 Super Mini · JBD BMS · LittleFS</footer>
</div>

<!-- ═══════════════════════════════════════════ -->
<!--  PAGE 2 — NETWORK                           -->
<!-- ═══════════════════════════════════════════ -->
<div class="pg" id="pg-net">
  <div class="sg">
    <h3>📶 Wi-Fi STA — підключення ESP32 до мережі</h3>
    <div class="hint" style="margin-bottom:10px">
      AP завжди активна: <code>JBD-BMS-ESP32</code>
    </div>

    <div class="strow">
      <button class="bac" id="wScanBtn" onclick="wifiScan()">⟳ Сканувати</button>
      <span class="chip" id="wChip">
        <span class="dot" id="wDot" style="width:6px;height:6px"></span>&nbsp;
        <span id="wTxt">завантаження...</span>
      </span>
      <span id="wCurIp" style="font-size:11px;color:var(--ac)"></span>
    </div>

    <div class="wlist" id="wList">
      <div style="padding:16px;text-align:center;color:var(--mut);font-size:11px">Натисніть «Сканувати»</div>
    </div>

    <div class="field">
      <label>SSID</label>
      <input id="wSsid" type="text" placeholder="SSID мережі">
    </div>
    <div class="field">
      <label>Пароль</label>
      <input id="wPass" type="password" placeholder="Пароль Wi-Fi" autocomplete="new-password">
    </div>
    <hr class="hr">
    <div class="btns">
      <button class="bac2" onclick="wifiSave()">💾 Зберегти і підключити</button>
    </div>
  </div>
</div>

<!-- ═══════════════════════════════════════════ -->
<!--  PAGE 3 — CLOUD SERVER                      -->
<!-- ═══════════════════════════════════════════ -->
<div class="pg" id="pg-cloud">
  <div class="sg">
    <h3>☁️ Cloud Relay — відправка даних</h3>
    <div class="field">
      <label>Device ID</label>
      <input id="cDeviceId" type="text" placeholder="bms_001">
    </div>
    <div class="field">
      <label>Client ID</label>
      <input id="cClientId" type="text" placeholder="Користувач">
    </div>
    <div class="field">
      <label>Статус</label>
      <label style="font-size:11px"><input type="checkbox" id="cEnabled"> Увімкнути</label>
    </div>
    <div class="field">
      <label>Server URL</label>
      <input id="cServer" type="text" placeholder="https://...">
    </div>
    <div class="field">
      <label>API Key</label>
      <input id="cApiKey" type="password" placeholder="...">
    </div>
    <hr class="hr">
    <div class="btns">
      <button class="bac2" onclick="cloudSave()">💾 Зберегти</button>
    </div>
  </div>
</div>

<!-- ═══════════════════════════════════════════ -->
<!--  PAGE 4 — EEPROM SETTINGS & ERROR COUNTERS  -->
<!-- ═══════════════════════════════════════════ -->
<div class="pg" id="pg-eeprom">
  <div class="phdr">
    <div class="logo">EEPROM <b>Налаштування та Аварії</b></div>
    <div class="srow">
      <button class="bac" onclick="loadEEPROM()"><span class="spin" id="eLoadSpin" style="display:none"></span>⟳ Зчитати з BMS</button>
      <button class="bac2" onclick="saveEEPROM()">💾 Записати в BMS</button>
    </div>
  </div>

  <!-- Error Counters Section (0xAA) -->
  <div class="sg">
    <h3>Журнал аварій BMS (Лічильники спрацювань з 0xAA)</h3>
    <div class="hint" style="margin-bottom:10px">Кількість спрацювань захистів за весь час експлуатації батареї:</div>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:8px;font-size:11px" id="errorCountersGrid">
      <div style="color:var(--mut)">Дані не зчитано</div>
    </div>
  </div>

  <!-- Capacity & 11-point SoC Curve -->
  <div class="sg">
    <h3>Ємність та 11-точкова крива SoC (100% → 0%)</h3>
    <div class="frow">
      <div class="field">
        <label>Проєктна ємність (мА·год)</label>
        <input type="number" id="e_design_cap" placeholder="100000">
      </div>
      <div class="field">
        <label>Циклічна ємність (мА·год)</label>
        <input type="number" id="e_cycle_cap" placeholder="100000">
      </div>
    </div>
    <div class="frow">
      <div class="field">
        <label>Напруга 100% (мВ)</label>
        <input type="number" id="e_full_voltage" placeholder="54000">
      </div>
      <div class="field">
        <label>Напруга 0% (end_of_voltage, мВ)</label>
        <input type="number" id="e_end_voltage" placeholder="40000">
      </div>
    </div>
    <div style="font-size:10px;color:var(--mut);margin:8px 0 4px">Точки напруги кривої SoC (мВ):</div>
    <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(110px,1fr));gap:6px">
      <div class="field"><label>Cell 100% (0x47)</label><input type="number" id="e_cap_100" placeholder="3600"></div>
      <div class="field"><label>Cell 90% (0x42)</label><input type="number" id="e_cap_90" placeholder="3450"></div>
      <div class="field"><label>Cell 80% (0x32)</label><input type="number" id="e_cap_80" placeholder="3350"></div>
      <div class="field"><label>Cell 70% (0x43)</label><input type="number" id="e_cap_70" placeholder="3300"></div>
      <div class="field"><label>Cell 60% (0x33)</label><input type="number" id="e_cap_60" placeholder="3250"></div>
      <div class="field"><label>Cell 50% (0x44)</label><input type="number" id="e_cap_50" placeholder="3200"></div>
      <div class="field"><label>Cell 40% (0x34)</label><input type="number" id="e_cap_40" placeholder="3150"></div>
      <div class="field"><label>Cell 30% (0x45)</label><input type="number" id="e_cap_30" placeholder="3100"></div>
      <div class="field"><label>Cell 20% (0x35)</label><input type="number" id="e_cap_20" placeholder="3000"></div>
      <div class="field"><label>Cell 10% (0x46)</label><input type="number" id="e_cap_10" placeholder="2800"></div>
    </div>
  </div>

  <!-- Cell Protections -->
  <div class="sg">
    <h3>Захист комірок та апаратний 2-й рівень</h3>
    <div class="frow">
      <div class="field">
        <label>COVP — Перенапруга комірки (мВ)</label>
        <input type="number" id="e_covp" placeholder="3650">
        <div class="hint">Діапазон: 2500–4500 мВ</div>
      </div>
      <div class="field">
        <label>COVP Rel — Відновлення (мВ)</label>
        <input type="number" id="e_covp_rel" placeholder="3400">
      </div>
    </div>
    <div class="frow">
      <div class="field">
        <label>CUVP — Перерозряд комірки (мВ)</label>
        <input type="number" id="e_cuvp" placeholder="2500">
        <div class="hint">Діапазон: 2000–3500 мВ</div>
      </div>
      <div class="field">
        <label>CUVP Rel — Відновлення (мВ)</label>
        <input type="number" id="e_cuvp_rel" placeholder="2700">
      </div>
    </div>
    <div class="frow">
      <div class="field">
        <label>COVP High (0x36) — Апаратний 2-й рівень OV</label>
        <input type="number" id="e_covp_high" placeholder="3900">
      </div>
      <div class="field">
        <label>CUVP High (0x37) — Апаратний 2-й рівень UV</label>
        <input type="number" id="e_cuvp_high" placeholder="2200">
      </div>
    </div>
  </div>

  <!-- Pack & Current Group -->
  <div class="sg">
    <h3>Захист батареї, струму та КЗ</h3>
    <div class="frow">
      <div class="field">
        <label>POVP — Перенапр. батареї (×10 мВ)</label>
        <input type="number" id="e_povp" placeholder="5800">
      </div>
      <div class="field">
        <label>PUVP — Перерозряд батареї (×10 мВ)</label>
        <input type="number" id="e_puvp" placeholder="4000">
      </div>
    </div>
    <div class="frow">
      <div class="field">
        <label>CHGOC — Струм заряду (×10 мА)</label>
        <input type="number" id="e_chgoc" placeholder="5000">
      </div>
      <div class="field">
        <label>DSGOC — Струм розряду (×10 мА)</label>
        <input type="number" id="e_dsgoc" placeholder="10000">
      </div>
    </div>
    <div class="frow">
      <div class="field">
        <label>SC & DSGOC2 (0x38) — Захист КЗ</label>
        <input type="number" id="e_sc_dsgoc2" placeholder="0">
      </div>
      <div class="field">
        <label>Опір шунта Shunt Res (×0.1 мОм)</label>
        <input type="number" id="e_shunt_res" placeholder="10">
      </div>
    </div>
  </div>

  <!-- Balancer & Config Group -->
  <div class="sg">
    <h3>Балансир та конфігурація</h3>
    <div class="frow">
      <div class="field">
        <label>Старт балансування (мВ)</label>
        <input type="number" id="e_bal_start" placeholder="3400">
      </div>
      <div class="field">
        <label>Дельта балансування (мВ)</label>
        <input type="number" id="e_bal_window" placeholder="30">
      </div>
    </div>
    <div class="frow">
      <div class="field">
        <label>Кількість комірок Cell Count (S)</label>
        <input type="number" id="e_cell_cnt" placeholder="16">
      </div>
      <div class="field">
        <label>Таймер LED (сек)</label>
        <input type="number" id="e_led_timer" placeholder="60">
      </div>
    </div>
  </div>
</div>

<div class="toast" id="toast"></div>

<script>
'use strict';

const EP_DATA = '/data';
const EP_CONTROL = '/control';
const EP_SCAN = '/scan';
const EP_WIFISCAN = '/wifiscan';
const EP_WIFICONNECT = '/wificonnect';
const EP_CONNECT = '/connect';
const EP_AUTOPOLL = '/autopoll';
const EP_DISCONNECT = '/disconnect';
const EP_DISPLAY = '/display';
const EP_UPDATE = '/update';

function gNav(id, el) {
  document.querySelectorAll('.pg').forEach(p => p.classList.remove('on'));
  document.querySelectorAll('.tab').forEach(t => t.classList.remove('on'));
  document.getElementById('pg-' + id).classList.add('on');
  el.classList.add('on');
}

let _tt;
function toast(msg, type = 'ok') {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.className = 'toast show ' + type;
  clearTimeout(_tt);
  _tt = setTimeout(() => el.className = 'toast', 2800);
}

const FLAGS = [
  { bit:0,  k:'cell_ovp', l:'bit0 — Клітина: перенапруга'   },
  { bit:1,  k:'cell_uvp', l:'bit1 — Клітина: недонапруга'   },
  { bit:2,  k:'pack_ovp', l:'bit2 — Пакет: перенапруга'     },
  { bit:3,  k:'pack_uvp', l:'bit3 — Пакет: недонапруга'     },
  { bit:4,  k:'chg_otp',  l:'bit4 — Перегрів (заряд)'       },
  { bit:5,  k:'chg_utp',  l:'bit5 — Переохол. (заряд)'      },
  { bit:6,  k:'dsg_otp',  l:'bit6 — Перегрів (розряд)'      },
  { bit:7,  k:'dsg_utp',  l:'bit7 — Переохол. (розряд)'     },
  { bit:8,  k:'chg_ocp',  l:'bit8 — Перевантаж. (заряд)'    },
  { bit:9,  k:'dsg_ocp',  l:'bit9 — Перевантаж. (розряд)'   },
  { bit:10, k:'scp',      l:'bit10 — Коротке замикання'      },
  { bit:11, k:'afe_err',  l:'bit11 — Помилка AFE/IC'         },
  { bit:12, k:'sw_lock',  l:'bit12 — Software lock MOS'      },
];
document.getElementById('flagGrid').innerHTML =
  FLAGS.map(f => `<div class="flag" id="fl_${f.k}"><div class="fdot"></div>${f.l}</div>`).join('');

let updatingMosfet = false;

function updateMosfetState() {
  if (updatingMosfet) return;
  const chg = document.getElementById('chgToggle').checked;
  const dsg = document.getElementById('dsgToggle').checked;
  
  let mask = 0;
  if (!chg) mask |= 1;
  if (!dsg) mask |= 2;

  toast('Зміна стану MOSFET...', 'wn');
  fetch('/api/bms/mosfet', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mask })
  })
    .then(r => r.json())
    .then(d => {
      if (d.status === 'ok') {
        toast('✓ MOSFET оновлено', 'ok');
      } else {
        toast('Помилка керування MOSFET', 'er');
      }
    })
    .catch(() => toast('ESP32 не відповідає', 'er'));
}

function updateMosfetUI(fetStatus) {
  if (updatingMosfet) return;
  const chgOn = (fetStatus & 0x01) !== 0;
  const dsgOn = (fetStatus & 0x02) !== 0;

  updatingMosfet = true;
  document.getElementById('chgToggle').checked = chgOn;
  document.getElementById('dsgToggle').checked = dsgOn;
  document.getElementById('chgStateLbl').textContent = chgOn ? 'Увімкнено' : 'Вимкнено';
  document.getElementById('dsgStateLbl').textContent = dsgOn ? 'Увімкнено' : 'Вимкнено';
  updatingMosfet = false;
}

function loadEEPROM() {
  const spin = document.getElementById('eLoadSpin');
  spin.style.display = 'inline-block';
  toast('Читання EEPROM з BMS...', 'wn');

  fetch('/api/bms/eeprom')
    .then(r => r.json())
    .then(d => {
      spin.style.display = 'none';
      if (d.error) {
        toast('Помилка: ' + d.error, 'er');
        return;
      }
      document.getElementById('e_design_cap').value = d.design_cap || 0;
      document.getElementById('e_cycle_cap').value = d.cycle_cap || 0;
      document.getElementById('e_full_voltage').value = d.full_voltage || 0;
      document.getElementById('e_end_voltage').value = d.end_of_voltage || 0;
      document.getElementById('e_cap_100').value = d.cap_100 || 0;
      document.getElementById('e_cap_90').value = d.cap_90 || 0;
      document.getElementById('e_cap_80').value = d.cap_80 || 0;
      document.getElementById('e_cap_70').value = d.cap_70 || 0;
      document.getElementById('e_cap_60').value = d.cap_60 || 0;
      document.getElementById('e_cap_50').value = d.cap_50 || 0;
      document.getElementById('e_cap_40').value = d.cap_40 || 0;
      document.getElementById('e_cap_30').value = d.cap_30 || 0;
      document.getElementById('e_cap_20').value = d.cap_20 || 0;
      document.getElementById('e_cap_10').value = d.cap_10 || 0;

      document.getElementById('e_covp').value = d.covp || 0;
      document.getElementById('e_covp_rel').value = d.covp_rel || 0;
      document.getElementById('e_cuvp').value = d.cuvp || 0;
      document.getElementById('e_cuvp_rel').value = d.cuvp_rel || 0;
      document.getElementById('e_covp_high').value = d.covp_high || 0;
      document.getElementById('e_cuvp_high').value = d.cuvp_high || 0;

      document.getElementById('e_povp').value = d.povp || 0;
      document.getElementById('e_puvp').value = d.puvp || 0;
      document.getElementById('e_chgoc').value = d.chgoc || 0;
      document.getElementById('e_dsgoc').value = d.dsgoc || 0;
      document.getElementById('e_sc_dsgoc2').value = d.sc_dsgoc2 || 0;
      document.getElementById('e_shunt_res').value = d.shunt_res || 0;

      document.getElementById('e_bal_start').value = d.bal_start || 0;
      document.getElementById('e_bal_window').value = d.bal_window || 0;
      document.getElementById('e_cell_cnt').value = d.cell_cnt || 0;
      document.getElementById('e_led_timer').value = d.led_timer || 0;

      // Render error counters
      if (d.error_counts_obj) {
        const eo = d.error_counts_obj;
        const errMap = [
          {k:'sc_err_cnt', l:'Коротке замикання (SC)'},
          {k:'chgoc_err_cnt', l:'Переван. заряду (ChgOC)'},
          {k:'dsgoc_err_cnt', l:'Переван. розряду (DsgOC)'},
          {k:'covp_err_cnt', l:'Перенапряг комірки (COVP)'},
          {k:'cuvp_err_cnt', l:'Недонапряг комірки (CUVP)'},
          {k:'chgot_err_cnt', l:'Перегрів заряду (ChgOT)'},
          {k:'chgut_err_cnt', l:'Переохол. заряду (ChgUT)'},
          {k:'dsgot_err_cnt', l:'Перегрів розряду (DsgOT)'},
          {k:'dsgut_err_cnt', l:'Переохол. розряду (DsgUT)'},
          {k:'povp_err_cnt', l:'Перенапряг батареї (POVP)'},
          {k:'puvp_err_cnt', l:'Недонапряг батареї (PUVP)'}
        ];
        document.getElementById('errorCountersGrid').innerHTML = errMap.map(e => `
          <div style="background:var(--sur2);padding:6px 10px;border-radius:6px;border:1px solid var(--brd)">
            <div style="color:var(--mut);font-size:9px">${e.l}</div>
            <div style="font-size:14px;font-weight:bold;color:var(--ac)">${eo[e.k] ?? 0} <span style="font-size:10px;color:var(--mut)">раз(ів)</span></div>
          </div>`).join('');
      }

      toast('✓ EEPROM зчитано успішно', 'ok');
    })
    .catch(() => {
      spin.style.display = 'none';
      toast('ESP32 не відповідає', 'er');
    });
}

function saveEEPROM() {
  if (!confirm('Ви дійсно хочете записати нові налаштування в EEPROM BMS?')) return;

  const payload = {
    design_cap: parseInt(document.getElementById('e_design_cap').value || 0),
    cycle_cap: parseInt(document.getElementById('e_cycle_cap').value || 0),
    full_voltage: parseInt(document.getElementById('e_full_voltage').value || 0),
    end_of_voltage: parseInt(document.getElementById('e_end_voltage').value || 0),
    cap_100: parseInt(document.getElementById('e_cap_100').value || 0),
    cap_90: parseInt(document.getElementById('e_cap_90').value || 0),
    cap_80: parseInt(document.getElementById('e_cap_80').value || 0),
    cap_70: parseInt(document.getElementById('e_cap_70').value || 0),
    cap_60: parseInt(document.getElementById('e_cap_60').value || 0),
    cap_50: parseInt(document.getElementById('e_cap_50').value || 0),
    cap_40: parseInt(document.getElementById('e_cap_40').value || 0),
    cap_30: parseInt(document.getElementById('e_cap_30').value || 0),
    cap_20: parseInt(document.getElementById('e_cap_20').value || 0),
    cap_10: parseInt(document.getElementById('e_cap_10').value || 0),

    covp: parseInt(document.getElementById('e_covp').value || 0),
    covp_rel: parseInt(document.getElementById('e_covp_rel').value || 0),
    cuvp: parseInt(document.getElementById('e_cuvp').value || 0),
    cuvp_rel: parseInt(document.getElementById('e_cuvp_rel').value || 0),
    covp_high: parseInt(document.getElementById('e_covp_high').value || 0),
    cuvp_high: parseInt(document.getElementById('e_cuvp_high').value || 0),

    povp: parseInt(document.getElementById('e_povp').value || 0),
    puvp: parseInt(document.getElementById('e_puvp').value || 0),
    chgoc: parseInt(document.getElementById('e_chgoc').value || 0),
    dsgoc: parseInt(document.getElementById('e_dsgoc').value || 0),
    sc_dsgoc2: parseInt(document.getElementById('e_sc_dsgoc2').value || 0),
    shunt_res: parseInt(document.getElementById('e_shunt_res').value || 0),

    bal_start: parseInt(document.getElementById('e_bal_start').value || 0),
    bal_window: parseInt(document.getElementById('e_bal_window').value || 0),
    cell_cnt: parseInt(document.getElementById('e_cell_cnt').value || 0),
    led_timer: parseInt(document.getElementById('e_led_timer').value || 0)
  };

  if (payload.covp < 2500 || payload.covp > 4500) {
    toast('COVP має бути в межах 2500–4500 мВ', 'er');
    return;
  }
  if (payload.cuvp < 2000 || payload.cuvp > 3500) {
    toast('CUVP має бути в межах 2000–3500 мВ', 'er');
    return;
  }

  toast('Запис в EEPROM...', 'wn');
  fetch('/api/bms/eeprom', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  })
    .then(r => r.json())
    .then(d => {
      if (d.status === 'ok') {
        toast('✓ EEPROM успішно записано та збережено!', 'ok');
      } else {
        toast('Помилка: ' + (d.error || 'невідома'), 'er');
      }
    })
    .catch(() => toast('ESP32 не відповідає', 'er'));
}

function renderWifiStatus(d) {
  const ok = d.wifiConnected;
  document.getElementById('wifiDot').className = 'dot' + (ok?' ok':'');
  document.getElementById('wifiChip').className = 'chip' + (ok?' ok':' er');
  document.getElementById('wifiChip').textContent = ok ? ('WiFi '+d.wifiInfo) : 'WiFi відключено';
  document.getElementById('wifiIp').textContent = ok ? d.wifiInfo : '--';
}

function renderBmsStatus(d) {
  const ok = d.bmsConnected;
  const bmsDotEl = document.getElementById('bmsDot');
  if (bmsDotEl) bmsDotEl.className = 'dot' + (ok?' ok':'');
  const bmsChipEl = document.getElementById('bmsChip');
  if (bmsChipEl) {
    bmsChipEl.className = 'chip' + (ok?' ok':' er');
    bmsChipEl.textContent = ok ? ('BMS '+d.bmsInfo) : 'BMS відключено';
  }
  const bmsNameEl = document.getElementById('bmsName');
  if (bmsNameEl) bmsNameEl.textContent = d.bmsInfo || '--';
}

function renderFET(fetStatus, displayActive) {
  const chg = (fetStatus >> 0) & 1, dsg = (fetStatus >> 1) & 1;
  const setFet = (ledId, txtId, on) => {
    document.getElementById(ledId).className = 'fled ' + (on ? 'on' : 'off');
    const el = document.getElementById(txtId);
    el.textContent = on ? 'ВКЛ' : 'ВИКЛ';
    el.style.color = on ? 'var(--ac2)' : 'var(--err)';
  };
  setFet('fChgLed','fChgTxt', chg);
  setFet('fDsgLed','fDsgTxt', dsg);
  document.getElementById('fDispLed').className = 'fled ' + (displayActive ? 'on' : 'off');
  document.getElementById('fDispTxt').textContent = displayActive ? 'ВКЛ' : 'ВИКЛ';
  document.getElementById('fDispTxt').style.color = displayActive ? 'var(--ac2)' : 'var(--mut)';

  updateMosfetUI(fetStatus);
}

function renderCells(cvs, balLow, balHigh, cellCount) {
  const g = document.getElementById('cellGrid');
  const n = cellCount || cvs.length;
  const mn = Math.min(...cvs), mx = Math.max(...cvs), rng = mx-mn||.001;

  document.getElementById('cellChip').textContent = n + ' клітин · Δ ' + ((mx-mn)*1000).toFixed(0) + ' мВ';
  document.getElementById('vDiff').textContent = 'Δ клітин: ' + ((mx-mn)*1000).toFixed(0) + ' мВ';

  const balAny = (balLow > 0 || balHigh > 0);
  document.getElementById('balInd').style.display = balAny ? '' : 'none';

  if (g.children.length !== cvs.length) {
    g.innerHTML = cvs.map((_,i) => `
      <div class="cell" id="cl${i}">
        <div class="cnum">C${i+1} <span class="bal-icon" id="bi${i}" style="display:none">⚡</span></div>
        <div class="cv" id="cv${i}">--</div>
        <div class="cbar"><div class="cbf" id="cb${i}" style="width:0%"></div></div>
      </div>`).join('');
  }

  cvs.forEach((v, i) => {
    const isBal = i < 16 ? ((balLow >> i) & 1) : ((balHigh >> (i-16)) & 1);
    const el = document.getElementById('cl' + i);
    el.className = 'cell' + (isBal ? ' bal' : v===mx ? ' hi' : v===mn ? ' lo' : '');
    document.getElementById('cv'+i).textContent = v.toFixed(3);
    document.getElementById('cb'+i).style.width = (((v-mn)/rng)*100).toFixed(1) + '%';
    const biEl = document.getElementById('bi'+i);
    if (biEl) biEl.style.display = isBal ? '' : 'none';
  });
}

function renderTemps(arr) {
  const row = document.getElementById('tRow');
  if (!arr || !arr.length) { row.innerHTML=''; return; }
  if (row.children.length !== arr.length) {
    row.innerHTML = arr.map((_,i) => `
      <div class="tcard" id="tc${i}">
        <div class="clbl">Датчик ${i+1}</div>
        <div class="cval ok" id="tv${i}">--<span class="cu">°C</span></div>
      </div>`).join('');
  }
  arr.forEach((t, i) => {
    const el = document.getElementById('tv'+i);
    if (el) el.innerHTML = t.toFixed(1)+'<span class="cu">°C</span>';
  });
}

function renderFlags(protectionStatus) {
  const v = protectionStatus || 0;
  document.getElementById('protRaw').textContent = '0x' + v.toString(16).toUpperCase().padStart(4,'0');
  FLAGS.forEach(f => {
    const el = document.getElementById('fl_' + f.k);
    if (el) el.className = 'flag' + (((v >> f.bit) & 1) ? ' on' : '');
  });
}

function renderEspSystem(d) {
  if (d.espUptime !== undefined) document.getElementById('espUptime').innerText = d.espUptime;
  if (d.espCpuFreq !== undefined) document.getElementById('espCpuFreq').innerText = d.espCpuFreq + " MHz";
  if (d.espHeap !== undefined && d.espTotalHeap !== undefined) {
    document.getElementById('espHeap').innerText = (d.espTotalHeap - d.espHeap) + " / " + d.espTotalHeap + " байт";
  }
  if (d.espTotalPsram !== undefined && d.espFreePsram !== undefined && d.espTotalPsram > 0) {
    document.getElementById('espPsram').innerText = Math.round((d.espTotalPsram - d.espFreePsram)/1024) + " / " + Math.round(d.espTotalPsram/1024) + " КБ";
  } else {
    document.getElementById('espPsram').innerText = "Немає";
  }
}

function render(d) {
  renderWifiStatus(d);
  renderBmsStatus(d);
  
  const soc = d.soc ?? 0;
  document.getElementById('socN').textContent = soc + '%';
  const bf = document.getElementById('socF');
  bf.style.width = soc + '%';
  bf.className = 'bar-f' + (soc<15?' er':soc<30?' wn':'');
  const cap = d.capacity ?? '--', tot = d.totalCapacity ?? '--';
  document.getElementById('socAh').textContent = (typeof cap==='number'?cap.toFixed(1):cap) + ' / ' + (typeof tot==='number'?tot.toFixed(1):tot) + ' Аг';

  const v = d.voltage ?? 0;
  document.getElementById('vPack').innerHTML = v.toFixed(2)+'<span class="cu">В</span>';

  const curr = d.current ?? 0;
  document.getElementById('vCurr').innerHTML = Math.abs(curr).toFixed(2)+'<span class="cu">А</span>';
  document.getElementById('iMode').textContent = curr>.1?'▲ Розряд':curr<-.1?'▼ Заряд':'— Відпочинок';

  const pwr = v*curr;
  document.getElementById('vPwr').innerHTML = Math.abs(pwr).toFixed(1)+'<span class="cu">Вт</span>';
  document.getElementById('pwrDir').textContent = pwr>5?'▲ Споживання':pwr<-5?'▼ Заряд':'—';

  document.getElementById('vCyc').innerHTML = (d.cycleCount??'--')+'<span class="cu">шт</span>';

  renderFET(d.fetStatus??0, d.displayActive??false);
  renderTemps(d.temperatures);

  if (d.cellVoltages?.length) {
    renderCells(d.cellVoltages, d.balanceStatus??0, d.balanceStatusHigh??0, d.cellCount??d.cellVoltages.length);
  }

  renderFlags(d.protectionStatus ?? 0);
  renderEspSystem(d);

  document.getElementById('lastUpd').textContent = 'Оновлено: ' + new Date().toLocaleTimeString('uk-UA');
}

let pollInterval = null;
let isPolling = false;

function pollData() {
  if (isPolling) return;
  isPolling = true;

  fetch(EP_DATA)
    .then(r => {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    })
    .then(d => {
      render(d);
      isPolling = false;
    })
    .catch(() => {
      isPolling = false;
    });
}

document.addEventListener('DOMContentLoaded', () => {
  try {
    if (!pollInterval) {
      pollInterval = setInterval(pollData, 2000);
    }
  } catch(e) {
    console.error('Poll interval error:', e);
  }
});
</script>
</body>
</html>
)===";
