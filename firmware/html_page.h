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
.nbar{background:var(--sur);border:1px solid var(--brd);border-radius:8px;padding:10px 12px;margin-bottom:14px}
.nsum{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;font-size:10px;color:var(--mut);margin-bottom:8px;padding-bottom:6px;border-bottom:1px solid var(--brd)}
.ngrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(88px,1fr));gap:6px}
.nbtn{background:var(--sur2);border:1px solid var(--brd);border-radius:6px;padding:6px 8px;cursor:pointer;text-align:left;transition:all .15s;color:var(--txt)}
.nbtn:hover{border-color:var(--ac)}
.nbtn.on{border-color:var(--ac);background:rgba(0,212,255,.12)}
.nbtn.off{opacity:.55}
.nhdr{display:flex;align-items:center;justify-content:space-between;font-size:10px;font-weight:bold;margin-bottom:2px}
.ndot{width:6px;height:6px;border-radius:50%;background:var(--err)}
.ndot.ok{background:var(--ac2)}
.nsub{font-size:9px;color:var(--mut);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
footer{text-align:center;font-size:10px;color:var(--mut);padding-top:12px;border-top:1px solid var(--brd);letter-spacing:1px}
@media(max-width:420px){.grid{grid-template-columns:1fr 1fr}.frow{grid-template-columns:1fr}.fet-row{flex-direction:column}}
</style>
</head>
<body>

<!-- ═══════════════════════════════════ NAV ═══ -->
<nav>
  <div class="tab on" onclick="gNav('dash',this)">📊 Монітор</div>
  <div class="tab"    onclick="gNav('net',this)">📡 Мережа</div>
  <div class="tab"    onclick="gNav('tunnel',this)">🌐 Тунель та Мережа</div>
  <div class="tab"    onclick="gNav('eeprom',this)">⚙ EEPROM</div>
</nav>
<script>
function gNav(id, el) {
  var pgs = document.querySelectorAll('.pg');
  for (var i = 0; i < pgs.length; i++) pgs[i].classList.remove('on');
  var tabs = document.querySelectorAll('.tab');
  for (var j = 0; j < tabs.length; j++) tabs[j].classList.remove('on');
  var pg = document.getElementById('pg-' + id);
  if (pg) pg.classList.add('on');
  if (el && el.classList) el.classList.add('on');
  if (id === 'net' && typeof loadBleNetState === 'function') loadBleNetState();
}
</script>

<!-- ═══════════════════════════════════════════ -->
<!--  PAGE 1 — DASHBOARD                         -->
<!-- ═══════════════════════════════════════════ -->
<div class="pg on" id="pg-dash">

  <!-- Header / connection status -->
  <div class="phdr">
    <div class="logo">JBD <b>BMS</b> <span class="chip" id="roleChip" style="vertical-align:middle;margin-left:6px">NODE #1</span></div>
    <div class="srow">
      <div class="dot" id="wifiDot"></div>
      <span class="chip" id="wifiChip">WiFi --</span>
      <div class="dot" id="bmsDot"></div>
      <span class="chip" id="bmsChip">BMS --</span>
      <span class="chip" id="tunnelChip" style="display:none">Tunnel --</span>
    </div>
  </div>

  <!-- 10-Battery Node Switcher -->
  <div class="nbar" id="nodeBar">
    <div class="nsum">
      <span>Мережа батарей (<b id="hubOnlineCnt" style="color:var(--ac2)">0</b>/10 онлайн · Ch <b id="hubChLbl" style="color:var(--ac)">6</b>)</span>
      <span>Сума: <b id="hubTotPwr" style="color:var(--ac)">0 Вт</b> · <b id="hubTotCap" style="color:var(--ac2)">0.0 / 0.0 Аг</b></span>
    </div>
    <div class="ngrid" id="nodeGrid"></div>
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

  <!-- PSRAM History Chart (Hub) -->
  <div class="box" id="histBox">
    <div class="stitle">
      <span>Історія батареї <b id="histNodeLbl" style="color:var(--ac)">Node 1</b> (PSRAM, крок 30с)</span>
      <div style="display:flex;gap:6px;align-items:center">
        <select id="histMetric" onchange="renderHistoryChart()" style="background:var(--sur2);border:1px solid var(--brd);color:var(--txt);font-size:10px;padding:3px 6px;border-radius:4px">
          <option value="v">Напруга (В)</option>
          <option value="i">Струм (А)</option>
          <option value="p">Потужність (Вт)</option>
          <option value="soc">Заряд (SOC %)</option>
        </select>
        <button onclick="loadHistory()" style="padding:3px 8px;font-size:10px">⟳</button>
      </div>
    </div>
    <div id="histSvgWrap" style="width:100%;height:125px;background:var(--sur2);border:1px solid var(--brd);border-radius:6px;display:flex;align-items:center;justify-content:center;color:var(--mut);font-size:10px">
      Очікування даних історії...
    </div>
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

  <div class="sg" id="bleCard">
    <h3>🔵 Bluetooth (BLE) — підключення до JBD BMS</h3>
    <div class="hint" id="bleRoleHint" style="display:none;margin-bottom:10px;color:var(--warn)">
      ℹ️ BLE використовується лише в ролі Ноди батареї (ROLE_BMS_NODE = 1). Поточна роль: <b id="bleRoleName">--</b>.
    </div>

    <div class="strow">
      <span class="chip" id="bChip">
        <span class="dot" id="bDot" style="width:6px;height:6px"></span>&nbsp;
        <span id="bTxt">відключено</span>
      </span>
      <span style="font-size:11px;color:var(--mut)">
        Пристрій: <b id="bDevName" style="color:var(--txt)">—</b> · MAC: <code id="bSavedMac" style="color:var(--ac)">—</code>
      </span>
    </div>

    <div class="btns" style="align-items:center">
      <button class="bac" id="bScanBtn" onclick="bleScan()">🔍 Сканувати BLE</button>
      <button class="ber" id="bDiscBtn" onclick="bleDisconnect()">🔌 Відключити</button>
      <label style="font-size:11px;display:flex;align-items:center;gap:6px;cursor:pointer;margin-left:auto">
        <input type="checkbox" id="bAutoPoll" checked onchange="toggleAutoPoll(this.checked)" style="width:16px;height:16px;accent-color:var(--ac2)">
        Автоопитування (Auto-poll)
      </label>
    </div>

    <div class="blist" id="bList">
      <div style="padding:16px;text-align:center;color:var(--mut);font-size:11px">Натисніть «🔍 Сканувати BLE» для пошуку JBD BMS</div>
    </div>

    <div class="field">
      <label>Ручний ввід MAC-адреси BMS</label>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <input id="bManualMac" type="text" placeholder="AA:BB:CC:DD:EE:FF" style="flex:1;min-width:170px">
        <button class="bac2" id="bManualBtn" onclick="bleConnectManual()">Підключити за MAC</button>
      </div>
      <div class="hint">Використовуйте ручний ввід, якщо пристрій приховує назву в BLE-оголошенні.</div>
    </div>
  </div>
</div>

<!-- ═══════════════════════════════════════════ -->
<!--  PAGE 3 — TUNNEL & ESP-NOW MESH             -->
<!-- ═══════════════════════════════════════════ -->
<div class="pg" id="pg-tunnel">
  <div class="sg">
    <h3>🔀 Роль пристрою та ESP-NOW Mesh</h3>
    <div class="frow">
      <div class="field">
        <label>Роль у мережі</label>
        <select id="tRole">
          <option value="1">1 — Вузол батареї (BLE + ESP-NOW)</option>
          <option value="2">2 — Репітер ESP-NOW (Ретранслятор)</option>
          <option value="3">3 — Центральний Wi-Fi Хаб (PSRAM + ESPTunnel)</option>
        </select>
      </div>
      <div class="field">
        <label>Wi-Fi / ESP-NOW канал (1–13)</label>
        <input id="tChannel" type="number" min="1" max="13" placeholder="6">
      </div>
    </div>
    <div class="frow">
      <div class="field">
        <label>Node ID (1–10 для вузла)</label>
        <input id="tNodeId" type="number" min="1" max="10" placeholder="1">
      </div>
      <div class="field">
        <label>Назва батареї (Node Name)</label>
        <input id="tNodeName" type="text" maxlength="23" placeholder="Battery-1">
      </div>
    </div>
    <div class="hint">Зміна ролі, каналу або Node ID автоматично перезапустить ESP32 для застосування налаштувань.</div>
  </div>

  <div class="sg">
    <h3>🌐 ESPTunnel — Віддалений доступ (для Wi-Fi Хаба)</h3>
    <div class="strow">
      <span class="chip" id="tStatusChip">Статус: --</span>
      <label style="font-size:11px;display:flex;align-items:center;gap:6px"><input type="checkbox" id="tEnabled"> Увімкнути ESPTunnel</label>
    </div>
    <div class="field">
      <label>Tunnel Domain</label>
      <input id="tDomain" type="text" placeholder="tunnel.example.com">
    </div>
    <div class="frow">
      <div class="field">
        <label>Device ID</label>
        <input id="tDevice" type="text" placeholder="jbd-hub">
      </div>
      <div class="field">
        <label>Secret Key</label>
        <input id="tSecret" type="password" placeholder="secret">
      </div>
    </div>
    <hr class="hr">
    <div class="btns">
      <button class="bac2" onclick="saveTunnelConfig()">💾 Зберегти тунель і мережу</button>
      <button onclick="loadTunnelConfig()">⟳ Оновити</button>
    </div>
  </div>

  <div class="sg">
    <h3>⬆ OTA Оновлення прошивки (.bin)</h3>
    <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
      <input type="file" id="otaFile" accept=".bin" style="font-size:11px;color:var(--txt)">
      <button class="bwn" onclick="otaUpload()">🚀 Зашити OTA</button>
    </div>
    <div class="hint" id="otaStat" style="margin-top:6px">Оберіть скомпільований .bin файл прошивки</div>
  </div>
</div>

<!-- ═══════════════════════════════════════════ -->
<!--  PAGE 4 — EEPROM SETTINGS & ERROR COUNTERS  -->
<!-- ═══════════════════════════════════════════ -->
<div class="pg" id="pg-eeprom">
  <div class="phdr">
    <div class="logo">EEPROM <b>Налаштування та Аварії</b> <span class="chip" id="eepromNodeLbl" style="vertical-align:middle;margin-left:6px">Node 1</span></div>
    <div class="srow">
      <button class="bac" onclick="loadEEPROM()"><span class="spin" id="eLoadSpin" style="display:none"></span>⟳ Зчитати з BMS</button>
      <button class="bac2" onclick="saveEEPROM()">💾 Записати в BMS</button>
      <button onclick="exportEEPROMJson()">⬇ Експорт JSON</button>
      <button onclick="importEEPROMJson()">⬆ Імпорт JSON</button>
      <input type="file" id="eImportFile" accept=".json,application/json" style="display:none" onchange="handleImportFile(event)">
    </div>
  </div>

  <!-- Error Counters Section (0xAA) & Factory Info (0x15–0x17) -->
  <div class="sg">
    <h3>Журнал аварій BMS (0xAA) та заводські дані (0x15–0x17)</h3>
    <div class="frow" style="margin-bottom:10px">
      <div class="field">
        <label>Дата виробництва (0x15)</label>
        <input type="text" id="e_mfg_date_str" readonly placeholder="--" style="opacity:.8">
      </div>
      <div class="field">
        <label>Серійний номер (0x16)</label>
        <input type="number" id="e_serial_num" readonly placeholder="0" style="opacity:.8">
      </div>
    </div>
    <div class="frow" style="margin-bottom:10px">
      <div class="field">
        <label>Лічильник циклів (0x17)</label>
        <input type="number" id="e_cycle_cnt" placeholder="0">
      </div>
      <div class="field">
        <label>Швидкість саморозряду (0x14, ×0.1%)</label>
        <input type="number" id="e_dsg_rate" placeholder="2">
      </div>
    </div>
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
        <label>Проєктна ємність (0x10, ×10 мА·год)</label>
        <input type="number" id="e_design_cap" placeholder="10000">
      </div>
      <div class="field">
        <label>Циклічна ємність (0x11, ×10 мА·год)</label>
        <input type="number" id="e_cycle_cap" placeholder="10000">
      </div>
    </div>
    <div class="frow">
      <div class="field">
        <label>Напруга 100% (0x12, мВ/кліт.)</label>
        <input type="number" id="e_full_voltage" placeholder="3600">
      </div>
      <div class="field">
        <label>Напруга 0% (0x13 end_of_voltage, мВ)</label>
        <input type="number" id="e_end_voltage" placeholder="2800">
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
    <h3>Захист комірок та апаратний 2-й рівень (0x24–0x27, 0x36–0x39, 0x3D)</h3>
    <div class="frow">
      <div class="field">
        <label>COVP — Перенапруга комірки (0x24, мВ)</label>
        <input type="number" id="e_covp" placeholder="3650">
        <div class="hint">Діапазон: 2500–4500 мВ</div>
      </div>
      <div class="field">
        <label>COVP Rel — Відновлення (0x25, мВ)</label>
        <input type="number" id="e_covp_rel" placeholder="3400">
      </div>
    </div>
    <div class="frow">
      <div class="field">
        <label>CUVP — Перерозряд комірки (0x26, мВ)</label>
        <input type="number" id="e_cuvp" placeholder="2500">
        <div class="hint">Діапазон: 2000–3500 мВ</div>
      </div>
      <div class="field">
        <label>CUVP Rel — Відновлення (0x27, мВ)</label>
        <input type="number" id="e_cuvp_rel" placeholder="2700">
      </div>
    </div>
    <div class="frow">
      <div class="field">
        <label>Затримка COVP (0x3D hi, сек)</label>
        <input type="number" id="e_covp_delay" placeholder="2">
      </div>
      <div class="field">
        <label>Затримка CUVP (0x3D lo, сек)</label>
        <input type="number" id="e_cuvp_delay" placeholder="2">
      </div>
    </div>
    <div class="frow">
      <div class="field">
        <label>COVP High (0x36) — 2-й рівень OV (мВ)</label>
        <input type="number" id="e_covp_high" placeholder="3900">
      </div>
      <div class="field">
        <label>CUVP High (0x37) — 2-й рівень UV (мВ)</label>
        <input type="number" id="e_cuvp_high" placeholder="2200">
      </div>
    </div>
    <div class="field">
      <label>Затримки 2-го рівня OV/UV та SC Rel (0x39, raw U16)</label>
      <input type="number" id="e_cxvp_high_delay_sc_rel" placeholder="0">
    </div>
  </div>

  <!-- Pack & Current Group -->
  <div class="sg">
    <h3>Захист батареї, струму та КЗ (0x20–0x23, 0x28–0x2A, 0x38, 0x3C, 0x3E–0x3F)</h3>
    <div class="frow">
      <div class="field">
        <label>POVP — Перенапр. батареї (0x20, ×10 мВ)</label>
        <input type="number" id="e_povp" placeholder="5800">
      </div>
      <div class="field">
        <label>POVP Rel — Відновл. пакету (0x21, ×10 мВ)</label>
        <input type="number" id="e_povp_rel" placeholder="5600">
      </div>
    </div>
    <div class="frow">
      <div class="field">
        <label>PUVP — Перерозряд батареї (0x22, ×10 мВ)</label>
        <input type="number" id="e_puvp" placeholder="4000">
      </div>
      <div class="field">
        <label>PUVP Rel — Відновл. пакету (0x23, ×10 мВ)</label>
        <input type="number" id="e_puvp_rel" placeholder="4300">
      </div>
    </div>
    <div class="frow">
      <div class="field">
        <label>Затримка POVP (0x3C hi, сек)</label>
        <input type="number" id="e_povp_delay" placeholder="2">
      </div>
      <div class="field">
        <label>Затримка PUVP (0x3C lo, сек)</label>
        <input type="number" id="e_puvp_delay" placeholder="2">
      </div>
    </div>
    <div class="frow">
      <div class="field">
        <label>CHGOC — Струм заряду (0x28, ×10 мА)</label>
        <input type="number" id="e_chgoc" placeholder="5000">
      </div>
      <div class="field">
        <label>DSGOC — Струм розряду (0x29, ×10 мА)</label>
        <input type="number" id="e_dsgoc" placeholder="10000">
      </div>
    </div>
    <div class="frow">
      <div class="field">
        <label>Затримка CHGOC (0x3E hi, сек)</label>
        <input type="number" id="e_chgoc_delay" placeholder="5">
      </div>
      <div class="field">
        <label>Відновл. CHGOC (0x3E lo, сек)</label>
        <input type="number" id="e_chgoc_rel" placeholder="30">
      </div>
    </div>
    <div class="frow">
      <div class="field">
        <label>Затримка DSGOC (0x3F hi, сек)</label>
        <input type="number" id="e_dsgoc_delay" placeholder="5">
      </div>
      <div class="field">
        <label>Відновл. DSGOC (0x3F lo, сек)</label>
        <input type="number" id="e_dsgoc_rel" placeholder="30">
      </div>
    </div>
    <div class="frow">
      <div class="field">
        <label>SC &amp; DSGOC2 (0x38) — Апаратне КЗ</label>
        <input type="number" id="e_sc_dsgoc2" placeholder="0">
      </div>
      <div class="field">
        <label>Опір шунта Shunt Res (0x2A, ×0.1 мОм)</label>
        <input type="number" id="e_shunt_res" placeholder="10">
      </div>
    </div>
  </div>

  <!-- Temperature Protections Group -->
  <div class="sg">
    <h3>Температурні захисти (0x18–0x1F, 0x3A–0x3B)</h3>
    <div class="frow">
      <div class="field">
        <label>CHGOT — Перегрів заряду (0x18, °C)</label>
        <input type="number" step="0.1" id="e_chgot" placeholder="60">
      </div>
      <div class="field">
        <label>CHGOT Rel — Відновлення (0x19, °C)</label>
        <input type="number" step="0.1" id="e_chgot_rel" placeholder="50">
      </div>
    </div>
    <div class="frow">
      <div class="field">
        <label>CHGUT — Переохол. заряду (0x1A, °C)</label>
        <input type="number" step="0.1" id="e_chgut" placeholder="0">
      </div>
      <div class="field">
        <label>CHGUT Rel — Відновлення (0x1B, °C)</label>
        <input type="number" step="0.1" id="e_chgut_rel" placeholder="5">
      </div>
    </div>
    <div class="frow">
      <div class="field">
        <label>Затримка CHGOT (0x3A hi, сек)</label>
        <input type="number" id="e_chgot_delay" placeholder="2">
      </div>
      <div class="field">
        <label>Затримка CHGUT (0x3A lo, сек)</label>
        <input type="number" id="e_chgut_delay" placeholder="2">
      </div>
    </div>
    <div class="frow">
      <div class="field">
        <label>DSGOT — Перегрів розряду (0x1C, °C)</label>
        <input type="number" step="0.1" id="e_dsgot" placeholder="70">
      </div>
      <div class="field">
        <label>DSGOT Rel — Відновлення (0x1D, °C)</label>
        <input type="number" step="0.1" id="e_dsgot_rel" placeholder="60">
      </div>
    </div>
    <div class="frow">
      <div class="field">
        <label>DSGUT — Переохол. розряду (0x1E, °C)</label>
        <input type="number" step="0.1" id="e_dsgut" placeholder="-20">
      </div>
      <div class="field">
        <label>DSGUT Rel — Відновлення (0x1F, °C)</label>
        <input type="number" step="0.1" id="e_dsgut_rel" placeholder="-15">
      </div>
    </div>
    <div class="frow">
      <div class="field">
        <label>Затримка DSGOT (0x3B hi, сек)</label>
        <input type="number" id="e_dsgot_delay" placeholder="2">
      </div>
      <div class="field">
        <label>Затримка DSGUT (0x3B lo, сек)</label>
        <input type="number" id="e_dsgut_delay" placeholder="2">
      </div>
    </div>
  </div>

  <!-- Balancer & Config Group -->
  <div class="sg">
    <h3>Балансир, бітові маски та конфігурація (0x2B–0x31)</h3>
    <div class="frow">
      <div class="field">
        <label>Старт балансування (0x2B, мВ)</label>
        <input type="number" id="e_bal_start" placeholder="3400">
      </div>
      <div class="field">
        <label>Дельта балансування (0x2C, мВ)</label>
        <input type="number" id="e_bal_window" placeholder="30">
      </div>
    </div>
    <div class="frow">
      <div class="field">
        <label>Кількість комірок Cell Count (0x2F, S)</label>
        <input type="number" id="e_cell_cnt" placeholder="16">
      </div>
      <div class="field">
        <label>Керування FET (0x30 fet_ctrl)</label>
        <input type="number" id="e_fet_ctrl" placeholder="0">
      </div>
    </div>
    <div class="field">
      <label>Таймер LED (0x31, сек)</label>
      <input type="number" id="e_led_timer" placeholder="60">
    </div>

    <hr class="hr">
    <div class="stitle">
      <span>Функціональна конфігурація (0x2D func_config)</span>
      <span class="chip" id="e_func_hex">0x0000</span>
    </div>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:8px;margin-bottom:12px;font-size:11px">
      <label style="display:flex;align-items:center;gap:6px"><input type="checkbox" id="fc_0" onchange="updateMaskChips()"> switch (bit0 вимикач)</label>
      <label style="display:flex;align-items:center;gap:6px"><input type="checkbox" id="fc_1" onchange="updateMaskChips()"> scrl (bit1 екран/підсв.)</label>
      <label style="display:flex;align-items:center;gap:6px"><input type="checkbox" id="fc_2" onchange="updateMaskChips()"> balance_en (bit2 балансир)</label>
      <label style="display:flex;align-items:center;gap:6px"><input type="checkbox" id="fc_3" onchange="updateMaskChips()"> chg_balance_en (bit3 при заряді)</label>
      <label style="display:flex;align-items:center;gap:6px"><input type="checkbox" id="fc_4" onchange="updateMaskChips()"> led_en (bit4 LED)</label>
      <label style="display:flex;align-items:center;gap:6px"><input type="checkbox" id="fc_5" onchange="updateMaskChips()"> led_num (bit5 числовий LED)</label>
    </div>

    <div class="stitle">
      <span>Увімкнені датчики NTC (0x2E ntc_config)</span>
      <span class="chip" id="e_ntc_hex">0x0000</span>
    </div>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(95px,1fr));gap:8px;font-size:11px">
      <label style="display:flex;align-items:center;gap:6px"><input type="checkbox" id="ntc_0" onchange="updateMaskChips()"> NTC1</label>
      <label style="display:flex;align-items:center;gap:6px"><input type="checkbox" id="ntc_1" onchange="updateMaskChips()"> NTC2</label>
      <label style="display:flex;align-items:center;gap:6px"><input type="checkbox" id="ntc_2" onchange="updateMaskChips()"> NTC3</label>
      <label style="display:flex;align-items:center;gap:6px"><input type="checkbox" id="ntc_3" onchange="updateMaskChips()"> NTC4</label>
      <label style="display:flex;align-items:center;gap:6px"><input type="checkbox" id="ntc_4" onchange="updateMaskChips()"> NTC5</label>
      <label style="display:flex;align-items:center;gap:6px"><input type="checkbox" id="ntc_5" onchange="updateMaskChips()"> NTC6</label>
      <label style="display:flex;align-items:center;gap:6px"><input type="checkbox" id="ntc_6" onchange="updateMaskChips()"> NTC7</label>
      <label style="display:flex;align-items:center;gap:6px"><input type="checkbox" id="ntc_7" onchange="updateMaskChips()"> NTC8</label>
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
  const pg = document.getElementById('pg-' + id);
  if (pg) pg.classList.add('on');
  if (el && el.classList) el.classList.add('on');
  if (id === 'net' && typeof loadBleNetState === 'function') loadBleNetState();
}

let _tt;
function toast(msg, type = 'ok') {
  const el = document.getElementById('toast');
  if (!el) return;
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
function initFlagGrid() {
  const fg = document.getElementById('flagGrid');
  if (!fg || fg.children.length) return;
  fg.innerHTML = FLAGS.map(f => `<div class="flag" id="fl_${f.k}"><div class="fdot"></div>${f.l}</div>`).join('');
}
initFlagGrid();

let selectedNode = 1;
let currentRole = 1;
let cachedHistory = [];

function selectNode(n) {
  selectedNode = n;
  const eLbl = document.getElementById('eepromNodeLbl');
  if (eLbl) eLbl.textContent = 'Node ' + n;
  const hLbl = document.getElementById('histNodeLbl');
  if (hLbl) hLbl.textContent = 'Node ' + n;
  document.querySelectorAll('.nbtn').forEach(b => {
    b.classList.toggle('on', Number(b.dataset.node) === n);
  });
  pollData();
  loadHistory();
}

function loadNodes() {
  fetch('/api/nodes')
    .then(r => r.json())
    .then(d => {
      currentRole = d.role || 1;
      const rc = document.getElementById('roleChip');
      if (rc) {
        rc.textContent = currentRole === 3 ? 'WIFI HUB' : currentRole === 2 ? 'REPEATER' : ('NODE #' + (d.selectedNode || 1));
      }
      document.getElementById('hubOnlineCnt').textContent = d.onlineCount ?? 0;
      document.getElementById('hubChLbl').textContent = d.channel ?? 6;
      document.getElementById('hubTotPwr').textContent = (d.totalPower ?? 0).toFixed(0) + ' Вт';
      document.getElementById('hubTotCap').textContent = (d.remainingCapacityAh ?? 0).toFixed(1) + ' / ' + (d.totalCapacityAh ?? 0).toFixed(1) + ' Аг';

      const tc = document.getElementById('tunnelChip');
      if (tc) {
        tc.style.display = currentRole === 3 ? '' : 'none';
        tc.className = 'chip ' + (d.tunnelActive ? 'ok' : '');
        tc.textContent = d.tunnelActive ? 'Tunnel ON' : 'Tunnel OFF';
      }

      const grid = document.getElementById('nodeGrid');
      if (!grid) return;
      if (currentRole === 2) {
        grid.innerHTML = `<div style="grid-column:1/-1;font-size:10px;color:var(--mut)">Репітер: ретрансльовано <b>${d.relayedCount||0}</b> · відфільтровано дублів <b>${d.dedupCount||0}</b></div>`;
        return;
      }

      const nodes = d.nodes || [];
      if (currentRole === 1 && nodes.length === 1) {
        selectedNode = nodes[0].id || 1;
      }
      grid.innerHTML = nodes.map(n => {
        const active = Number(n.id) === Number(selectedNode);
        const cls = 'nbtn' + (active ? ' on' : '') + (n.online ? '' : ' off');
        const sub = n.online
          ? `${(n.voltage||0).toFixed(1)}V · ${n.soc||0}%`
          : 'Офлайн';
        return `<div class="${cls}" data-node="${n.id}" onclick="selectNode(${n.id})">
          <div class="nhdr"><span>N${n.id}</span><span class="ndot ${n.online?'ok':''}"></span></div>
          <div class="nsub">${n.name || ('Node-'+n.id)}</div>
          <div class="nsub" style="color:${n.online?'var(--ac2)':'var(--mut)'}">${sub}</div>
        </div>`;
      }).join('');
    })
    .catch(() => {});
}

function loadHistory() {
  if (currentRole !== 3) {
    const hb = document.getElementById('histBox');
    if (hb) hb.style.display = 'none';
    return;
  }
  const hb = document.getElementById('histBox');
  if (hb) hb.style.display = '';
  fetch('/api/history?node=' + selectedNode + '&limit=120')
    .then(r => r.json())
    .then(d => {
      cachedHistory = d.points || [];
      renderHistoryChart();
    })
    .catch(() => {});
}

function renderHistoryChart() {
  const wrap = document.getElementById('histSvgWrap');
  if (!wrap) return;
  if (!cachedHistory.length) {
    wrap.innerHTML = '<span>Немає записів історії для Node ' + selectedNode + ' (оновлюється кожні 30 с)</span>';
    return;
  }
  const key = document.getElementById('histMetric')?.value || 'v';
  const vals = cachedHistory.map(p => Number(p[key] ?? 0));
  const mn = Math.min(...vals), mx = Math.max(...vals);
  const rng = (mx - mn) || 1;
  const w = 600, h = 100, pad = 8;
  const pts = vals.map((v, idx) => {
    const x = vals.length === 1 ? w / 2 : (idx / (vals.length - 1)) * (w - pad * 2) + pad;
    const y = h - pad - ((v - mn) / rng) * (h - pad * 2);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(' ');
  const col = key === 'soc' ? '#00ff88' : key === 'i' ? '#ffaa00' : '#00d4ff';
  wrap.innerHTML = `<svg viewBox="0 0 ${w} ${h}" style="width:100%;height:100%">
    <polyline fill="none" stroke="${col}" stroke-width="2" points="${pts}"/>
    <text x="8" y="14" fill="#94a3b8" font-size="11">max ${mx.toFixed(2)}</text>
    <text x="8" y="${h-4}" fill="#94a3b8" font-size="11">min ${mn.toFixed(2)} (${vals.length} точок)</text>
  </svg>`;
}

function loadTunnelConfig() {
  fetch('/api/tunnel')
    .then(r => r.json())
    .then(d => {
      if (document.getElementById('tRole')) document.getElementById('tRole').value = String(d.role || 1);
      if (document.getElementById('tNodeId')) document.getElementById('tNodeId').value = d.nodeId || 1;
      if (document.getElementById('tNodeName')) document.getElementById('tNodeName').value = d.nodeName || '';
      if (document.getElementById('tChannel')) document.getElementById('tChannel').value = d.channel || 6;
      if (document.getElementById('tDomain')) document.getElementById('tDomain').value = d.domain || '';
      if (document.getElementById('tDevice')) document.getElementById('tDevice').value = d.device || '';
      if (document.getElementById('tSecret')) document.getElementById('tSecret').value = d.secret || '';
      if (document.getElementById('tEnabled')) document.getElementById('tEnabled').checked = !!d.enabled;
      const sc = document.getElementById('tStatusChip');
      if (sc) {
        sc.className = 'chip ' + (d.active ? 'ok' : (d.enabled ? 'wn' : ''));
        sc.textContent = d.active ? 'Статус: Підключено' : (d.enabled ? 'Статус: Очікування Wi-Fi' : 'Статус: Вимкнено');
      }
    })
    .catch(() => {});
}

function saveTunnelConfig() {
  const payload = {
    role: parseInt(document.getElementById('tRole').value || '1', 10),
    nodeId: parseInt(document.getElementById('tNodeId').value || '1', 10),
    nodeName: document.getElementById('tNodeName').value.trim(),
    channel: parseInt(document.getElementById('tChannel').value || '6', 10),
    domain: document.getElementById('tDomain').value.trim(),
    device: document.getElementById('tDevice').value.trim(),
    secret: document.getElementById('tSecret').value,
    enabled: document.getElementById('tEnabled').checked
  };
  toast('Збереження конфігурації...', 'wn');
  fetch('/api/tunnel', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  })
    .then(r => r.json())
    .then(d => {
      if (d.status === 'ok') {
        toast(d.restarting ? '✓ Збережено! Перезапуск ESP32...' : '✓ Налаштування тунелю збережено!', 'ok');
      } else {
        toast('Помилка: ' + (d.error || 'невідома'), 'er');
      }
    })
    .catch(() => toast('ESP32 не відповідає', 'er'));
}

let lastWifiNets = [];

function onWifiItemClick(idx) {
  const net = lastWifiNets[idx];
  const el = document.getElementById('wSsid');
  if (el && net) el.value = net.ssid || '';
}

function wifiScan() {
  const btn = document.getElementById('wScanBtn');
  if (btn) btn.disabled = true;
  toast('Сканування Wi-Fi мереж...', 'wn');
  fetch(EP_WIFISCAN)
    .then(r => r.json())
    .then(d => {
      if (btn) btn.disabled = false;
      const list = document.getElementById('wList');
      if (!list) return;
      lastWifiNets = d.networks || [];
      if (!lastWifiNets.length) {
        list.innerHTML = '<div style="padding:14px;text-align:center;color:var(--mut);font-size:11px">Мереж не знайдено</div>';
        return;
      }
      list.innerHTML = lastWifiNets.map((n, idx) => `<div class="witem" onclick="onWifiItemClick(${idx})">
        <div><div class="wssid">${escHtml(n.ssid || '')}</div><div class="wmeta">${n.open ? 'Відкрита' : 'Захищена'}</div></div>
        <div class="chip">${n.rssi} dBm</div>
      </div>`).join('');
    })
    .catch(() => {
      if (btn) btn.disabled = false;
      toast('Помилка сканування Wi-Fi', 'er');
    });
}

function wifiSave() {
  const ssid = document.getElementById('wSsid').value.trim();
  const password = document.getElementById('wPass').value;
  if (!ssid) { toast('Введіть SSID мережі', 'er'); return; }
  toast('Збереження Wi-Fi...', 'wn');
  fetch(EP_WIFICONNECT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ssid, password })
  })
    .then(r => r.json())
    .then(d => {
      toast(d.status === 'ok' ? '✓ Wi-Fi збережено, перезапуск...' : 'Помилка збереження Wi-Fi', d.status === 'ok' ? 'ok' : 'er');
    })
    .catch(() => toast('ESP32 не відповідає', 'er'));
}

let savedBmsMac = '';
let savedBmsName = '';
let lastBleDevices = [];

function escHtml(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function renderBleList(devices) {
  const list = document.getElementById('bList');
  if (!list) return;
  if (!devices || !devices.length) {
    list.innerHTML = '<div style="padding:14px;text-align:center;color:var(--mut);font-size:11px">BLE-пристроїв не знайдено</div>';
    return;
  }
  list.innerHTML = devices.map((d, idx) => {
    const mac = d.mac || '';
    const name = d.name || 'Unknown';
    const rssi = (d.rssi !== undefined && d.rssi !== null) ? (d.rssi + ' dBm') : 'BLE';
    const isSel = savedBmsMac && mac.toLowerCase() === savedBmsMac.toLowerCase();
    return `<div class="bitem${isSel ? ' sel' : ''}" onclick="onBleItemClick(${idx})">
      <div>
        <div class="bname">${escHtml(name)}</div>
        <div class="baddr">${escHtml(mac)}</div>
      </div>
      <div class="chip">${escHtml(rssi)}</div>
    </div>`;
  }).join('');
}

function onBleItemClick(idx) {
  const dev = lastBleDevices[idx];
  if (!dev || !dev.mac) return;
  bleConnect(dev.mac, dev.name || 'Unknown');
}

function bleScan() {
  if (currentRole !== 1) {
    toast('BLE доступний лише у ролі Ноди батареї (ROLE_BMS_NODE)', 'wn');
    return;
  }
  const btn = document.getElementById('bScanBtn');
  const list = document.getElementById('bList');
  if (btn) btn.disabled = true;
  if (list) {
    list.innerHTML = '<div style="padding:14px;text-align:center;color:var(--mut);font-size:11px"><span class="spin"></span>Сканування BLE (3 с)...</div>';
  }
  toast('Сканування BLE-пристроїв...', 'wn');

  fetch(EP_SCAN)
    .then(r => r.json())
    .then(d => {
      if (btn) btn.disabled = false;
      lastBleDevices = d.devices || [];
      renderBleList(lastBleDevices);
      toast('Знайдено BLE-пристроїв: ' + lastBleDevices.length, 'ok');
    })
    .catch(() => {
      if (btn) btn.disabled = false;
      if (list) list.innerHTML = '<div style="padding:14px;text-align:center;color:var(--err);font-size:11px">Помилка сканування BLE</div>';
      toast('Помилка сканування BLE', 'er');
    });
}

function bleConnect(mac, name) {
  if (currentRole !== 1) {
    toast('BLE доступний лише у ролі Ноди батареї (ROLE_BMS_NODE)', 'wn');
    return;
  }
  const cleanMac = String(mac || '').trim();
  const cleanName = String(name || '').trim() || 'JBD-BMS';
  if (!cleanMac) {
    toast('Вкажіть MAC-адресу BMS', 'er');
    return;
  }

  const mBtn = document.getElementById('bManualBtn');
  if (mBtn) mBtn.disabled = true;
  toast('Підключення до ' + cleanMac + '...', 'wn');

  fetch(EP_CONNECT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mac: cleanMac, name: cleanName })
  })
    .then(r => r.json())
    .then(d => {
      if (mBtn) mBtn.disabled = false;
      if (d.status === 'connected') {
        savedBmsMac = d.mac || cleanMac;
        savedBmsName = d.name || cleanName;
        const macEl = document.getElementById('bSavedMac');
        const nameEl = document.getElementById('bDevName');
        const manEl = document.getElementById('bManualMac');
        if (macEl) macEl.textContent = savedBmsMac;
        if (nameEl) nameEl.textContent = savedBmsName;
        if (manEl) manEl.value = savedBmsMac;
        if (lastBleDevices.length) renderBleList(lastBleDevices);
        toast('✓ Підключено до ' + savedBmsName, 'ok');
        pollData();
      } else {
        toast('Помилка підключення BLE (' + (d.message || d.status || 'failed') + ')', 'er');
      }
    })
    .catch(() => {
      if (mBtn) mBtn.disabled = false;
      toast('ESP32 не відповідає', 'er');
    });
}

function bleConnectManual() {
  const inp = document.getElementById('bManualMac');
  const mac = inp ? inp.value.trim() : '';
  if (!mac) {
    toast('Введіть MAC-адресу пристрою', 'er');
    return;
  }
  bleConnect(mac, 'JBD-BMS');
}

function bleDisconnect() {
  if (currentRole !== 1) {
    toast('BLE доступний лише у ролі Ноди батареї', 'wn');
    return;
  }
  toast('Відключення BLE...', 'wn');
  fetch(EP_DISCONNECT)
    .then(r => r.json())
    .then(() => {
      toast('BLE відключено', 'ok');
      pollData();
    })
    .catch(() => toast('ESP32 не відповідає', 'er'));
}

function loadAutoPollStatus() {
  fetch(EP_AUTOPOLL)
    .then(r => r.json())
    .then(d => {
      const cb = document.getElementById('bAutoPoll');
      if (cb && d.autoPolling !== undefined) cb.checked = !!d.autoPolling;
    })
    .catch(() => {});
}

function toggleAutoPoll(enabled) {
  fetch(EP_AUTOPOLL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ enabled: !!enabled })
  })
    .then(r => r.json())
    .then(d => {
      const on = !!d.autoPolling;
      const cb = document.getElementById('bAutoPoll');
      if (cb) cb.checked = on;
      toast(on ? '✓ Автоопитування увімкнено' : 'Автоопитування вимкнено', 'ok');
    })
    .catch(() => toast('ESP32 не відповідає', 'er'));
}

function loadBleNetState() {
  loadAutoPollStatus();
  fetch(EP_DATA + '?node=' + selectedNode)
    .then(r => r.json())
    .then(d => {
      if (d.role) currentRole = d.role;
      renderBmsStatus(d);
    })
    .catch(() => {});
}

function otaUpload() {
  const inp = document.getElementById('otaFile');
  const file = inp && inp.files && inp.files[0];
  if (!file) { toast('Оберіть .bin файл прошивки', 'er'); return; }
  const stat = document.getElementById('otaStat');
  if (stat) stat.textContent = 'Завантаження прошивки (' + (file.size / 1024).toFixed(0) + ' КБ)...';
  const fd = new FormData();
  fd.append('update', file, file.name);
  fetch(EP_UPDATE, { method: 'POST', body: fd })
    .then(r => r.json())
    .then(d => {
      if (d.status === 'ok') {
        if (stat) stat.textContent = '✓ Прошивку оновлено! Перезавантаження...';
        toast('✓ OTA успішне, перезапуск...', 'ok');
      } else {
        if (stat) stat.textContent = 'Помилка: ' + (d.message || 'OTA failed');
        toast('Помилка OTA', 'er');
      }
    })
    .catch(() => toast('Помилка з’єднання під час OTA', 'er'));
}

let updatingMosfet = false;

function updateMosfetState() {
  if (updatingMosfet) return;
  const chg = document.getElementById('chgToggle').checked;
  const dsg = document.getElementById('dsgToggle').checked;
  
  let mask = 0;
  if (!chg) mask |= 1;
  if (!dsg) mask |= 2;

  toast('Зміна стану MOSFET (Node ' + selectedNode + ')...', 'wn');
  fetch('/api/bms/mosfet?node=' + selectedNode, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mask })
  })
    .then(r => r.json())
    .then(d => {
      if (d.status === 'ok') {
        toast('✓ MOSFET оновлено', 'ok');
      } else {
        toast('Помилка: ' + (d.error || 'MOSFET'), 'er');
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

let lastEepromData = null;

function formatJbdDate(raw) {
  const v = Number(raw) || 0;
  if (!v) return '0x0000';
  const y = ((v >> 9) & 0x7F) + 2000;
  const m = String((v >> 5) & 0x0F).padStart(2, '0');
  const d = String(v & 0x1F).padStart(2, '0');
  return `${y}-${m}-${d} (${v})`;
}

function getFuncConfigMask() {
  let mask = (lastEepromData && typeof lastEepromData.func_config === 'number')
    ? (lastEepromData.func_config & ~0x3F) : 0;
  for (let i = 0; i < 6; i++) {
    const cb = document.getElementById('fc_' + i);
    if (cb && cb.checked) mask |= (1 << i);
  }
  return mask;
}

function getNtcConfigMask() {
  let mask = (lastEepromData && typeof lastEepromData.ntc_config === 'number')
    ? (lastEepromData.ntc_config & ~0xFF) : 0;
  for (let i = 0; i < 8; i++) {
    const cb = document.getElementById('ntc_' + i);
    if (cb && cb.checked) mask |= (1 << i);
  }
  return mask;
}

function updateMaskChips() {
  const fc = getFuncConfigMask();
  const nc = getNtcConfigMask();
  const fh = document.getElementById('e_func_hex');
  const nh = document.getElementById('e_ntc_hex');
  if (fh) fh.textContent = '0x' + fc.toString(16).toUpperCase().padStart(4, '0');
  if (nh) nh.textContent = '0x' + nc.toString(16).toUpperCase().padStart(4, '0');
}

function applyEEPROMToUI(d) {
  lastEepromData = d || {};
  const setVal = (id, v) => {
    const el = document.getElementById(id);
    if (el) el.value = (v !== undefined && v !== null) ? v : 0;
  };

  setVal('e_serial_num', d.serial_num);
  setVal('e_cycle_cnt', d.cycle_cnt);
  const mfgEl = document.getElementById('e_mfg_date_str');
  if (mfgEl) mfgEl.value = formatJbdDate(d.mfg_date);

  setVal('e_design_cap', d.design_cap);
  setVal('e_cycle_cap', d.cycle_cap);
  setVal('e_full_voltage', d.full_voltage);
  setVal('e_end_voltage', d.end_of_voltage);
  setVal('e_dsg_rate', d.dsg_rate);
  setVal('e_cap_100', d.cap_100);
  setVal('e_cap_90', d.cap_90);
  setVal('e_cap_80', d.cap_80);
  setVal('e_cap_70', d.cap_70);
  setVal('e_cap_60', d.cap_60);
  setVal('e_cap_50', d.cap_50);
  setVal('e_cap_40', d.cap_40);
  setVal('e_cap_30', d.cap_30);
  setVal('e_cap_20', d.cap_20);
  setVal('e_cap_10', d.cap_10);

  setVal('e_covp', d.covp);
  setVal('e_covp_rel', d.covp_rel);
  setVal('e_cuvp', d.cuvp);
  setVal('e_cuvp_rel', d.cuvp_rel);
  setVal('e_covp_delay', d.covp_delay);
  setVal('e_cuvp_delay', d.cuvp_delay);
  setVal('e_covp_high', d.covp_high);
  setVal('e_cuvp_high', d.cuvp_high);
  setVal('e_cxvp_high_delay_sc_rel', d.cxvp_high_delay_sc_rel);

  setVal('e_povp', d.povp);
  setVal('e_povp_rel', d.povp_rel);
  setVal('e_puvp', d.puvp);
  setVal('e_puvp_rel', d.puvp_rel);
  setVal('e_povp_delay', d.povp_delay);
  setVal('e_puvp_delay', d.puvp_delay);
  setVal('e_chgoc', d.chgoc);
  setVal('e_dsgoc', d.dsgoc);
  setVal('e_chgoc_delay', d.chgoc_delay);
  setVal('e_chgoc_rel', d.chgoc_rel);
  setVal('e_dsgoc_delay', d.dsgoc_delay);
  setVal('e_dsgoc_rel', d.dsgoc_rel);
  setVal('e_sc_dsgoc2', d.sc_dsgoc2);
  setVal('e_shunt_res', d.shunt_res);

  setVal('e_chgot', d.chgot);
  setVal('e_chgot_rel', d.chgot_rel);
  setVal('e_chgut', d.chgut);
  setVal('e_chgut_rel', d.chgut_rel);
  setVal('e_chgot_delay', d.chgot_delay);
  setVal('e_chgut_delay', d.chgut_delay);
  setVal('e_dsgot', d.dsgot);
  setVal('e_dsgot_rel', d.dsgot_rel);
  setVal('e_dsgut', d.dsgut);
  setVal('e_dsgut_rel', d.dsgut_rel);
  setVal('e_dsgot_delay', d.dsgot_delay);
  setVal('e_dsgut_delay', d.dsgut_delay);

  setVal('e_bal_start', d.bal_start);
  setVal('e_bal_window', d.bal_window);
  setVal('e_cell_cnt', d.cell_cnt);
  setVal('e_fet_ctrl', d.fet_ctrl);
  setVal('e_led_timer', d.led_timer);

  const fc = d.func_config || 0;
  for (let i = 0; i < 6; i++) {
    const cb = document.getElementById('fc_' + i);
    if (cb) cb.checked = ((fc >> i) & 1) !== 0;
  }
  const nc = d.ntc_config || 0;
  for (let i = 0; i < 8; i++) {
    const cb = document.getElementById('ntc_' + i);
    if (cb) cb.checked = ((nc >> i) & 1) !== 0;
  }
  updateMaskChips();

  if (d.error_counts_obj) {
    const eo = d.error_counts_obj;
    const errMap = [
      {k:'sc_err_cnt', l:'Коротке замикання (SC)'},
      {k:'chgoc_err_cnt', l:'Переван. заряду (ChgOC)'},
      {k:'dsgoc_err_cnt', l:'Переван. розряду (DsgOC)'},
      {k:'covp_err_cnt', l:'Перенапруга комірки (COVP)'},
      {k:'cuvp_err_cnt', l:'Недонапруга комірки (CUVP)'},
      {k:'chgot_err_cnt', l:'Перегрів заряду (ChgOT)'},
      {k:'chgut_err_cnt', l:'Переохол. заряду (ChgUT)'},
      {k:'dsgot_err_cnt', l:'Перегрів розряду (DsgOT)'},
      {k:'dsgut_err_cnt', l:'Переохол. розряду (DsgUT)'},
      {k:'povp_err_cnt', l:'Перенапруга батареї (POVP)'},
      {k:'puvp_err_cnt', l:'Недонапруга батареї (PUVP)'}
    ];
    document.getElementById('errorCountersGrid').innerHTML = errMap.map(e => `
      <div style="background:var(--sur2);padding:6px 10px;border-radius:6px;border:1px solid var(--brd)">
        <div style="color:var(--mut);font-size:9px">${e.l}</div>
        <div style="font-size:14px;font-weight:bold;color:var(--ac)">${eo[e.k] ?? 0} <span style="font-size:10px;color:var(--mut)">раз(ів)</span></div>
      </div>`).join('');
  }
}

function collectEEPROMPayload() {
  const numI = (id) => parseInt(document.getElementById(id)?.value || '0', 10) || 0;
  const numF = (id) => parseFloat(document.getElementById(id)?.value || '0') || 0;
  return {
    design_cap: numI('e_design_cap'),
    cycle_cap: numI('e_cycle_cap'),
    full_voltage: numI('e_full_voltage'),
    end_of_voltage: numI('e_end_voltage'),
    dsg_rate: numI('e_dsg_rate'),
    cap_100: numI('e_cap_100'),
    cap_90: numI('e_cap_90'),
    cap_80: numI('e_cap_80'),
    cap_70: numI('e_cap_70'),
    cap_60: numI('e_cap_60'),
    cap_50: numI('e_cap_50'),
    cap_40: numI('e_cap_40'),
    cap_30: numI('e_cap_30'),
    cap_20: numI('e_cap_20'),
    cap_10: numI('e_cap_10'),

    cycle_cnt: numI('e_cycle_cnt'),

    chgot: numF('e_chgot'),
    chgot_rel: numF('e_chgot_rel'),
    chgut: numF('e_chgut'),
    chgut_rel: numF('e_chgut_rel'),
    chgot_delay: numI('e_chgot_delay'),
    chgut_delay: numI('e_chgut_delay'),
    dsgot: numF('e_dsgot'),
    dsgot_rel: numF('e_dsgot_rel'),
    dsgut: numF('e_dsgut'),
    dsgut_rel: numF('e_dsgut_rel'),
    dsgot_delay: numI('e_dsgot_delay'),
    dsgut_delay: numI('e_dsgut_delay'),

    povp: numI('e_povp'),
    povp_rel: numI('e_povp_rel'),
    puvp: numI('e_puvp'),
    puvp_rel: numI('e_puvp_rel'),
    povp_delay: numI('e_povp_delay'),
    puvp_delay: numI('e_puvp_delay'),

    covp: numI('e_covp'),
    covp_rel: numI('e_covp_rel'),
    cuvp: numI('e_cuvp'),
    cuvp_rel: numI('e_cuvp_rel'),
    covp_delay: numI('e_covp_delay'),
    cuvp_delay: numI('e_cuvp_delay'),
    covp_high: numI('e_covp_high'),
    cuvp_high: numI('e_cuvp_high'),
    cxvp_high_delay_sc_rel: numI('e_cxvp_high_delay_sc_rel'),

    chgoc: numI('e_chgoc'),
    dsgoc: numI('e_dsgoc'),
    chgoc_delay: numI('e_chgoc_delay'),
    chgoc_rel: numI('e_chgoc_rel'),
    dsgoc_delay: numI('e_dsgoc_delay'),
    dsgoc_rel: numI('e_dsgoc_rel'),
    sc_dsgoc2: numI('e_sc_dsgoc2'),
    shunt_res: numI('e_shunt_res'),

    bal_start: numI('e_bal_start'),
    bal_window: numI('e_bal_window'),
    func_config: getFuncConfigMask(),
    ntc_config: getNtcConfigMask(),
    cell_cnt: numI('e_cell_cnt'),
    fet_ctrl: numI('e_fet_ctrl'),
    led_timer: numI('e_led_timer')
  };
}

function loadEEPROM() {
  const spin = document.getElementById('eLoadSpin');
  spin.style.display = 'inline-block';
  toast('Читання EEPROM з BMS (Node ' + selectedNode + ')...', 'wn');

  fetch('/api/bms/eeprom?node=' + selectedNode)
    .then(r => r.json())
    .then(d => {
      spin.style.display = 'none';
      if (d.error) {
        toast('Помилка: ' + d.error, 'er');
        return;
      }
      applyEEPROMToUI(d);
      toast('✓ EEPROM зчитано успішно', 'ok');
    })
    .catch(() => {
      spin.style.display = 'none';
      toast('ESP32 не відповідає', 'er');
    });
}

function saveEEPROM() {
  const payload = collectEEPROMPayload();

  if (payload.covp < 2500 || payload.covp > 4500) {
    toast('COVP має бути в межах 2500–4500 мВ', 'er');
    return;
  }
  if (payload.cuvp < 2000 || payload.cuvp > 3500) {
    toast('CUVP має бути в межах 2000–3500 мВ', 'er');
    return;
  }
  if (payload.cell_cnt < 3 || payload.cell_cnt > 32) {
    toast('Cell Count має бути в межах 3–32', 'er');
    return;
  }

  toast('Запис в EEPROM (Node ' + selectedNode + ')...', 'wn');
  fetch('/api/bms/eeprom?node=' + selectedNode, {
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

function exportEEPROMJson() {
  const data = Object.assign({}, lastEepromData || {}, collectEEPROMPayload());
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'jbd-bms-eeprom-' + new Date().toISOString().slice(0, 10) + '.json';
  a.click();
  URL.revokeObjectURL(url);
  toast('✓ Резервну копію JSON експортовано', 'ok');
}

function importEEPROMJson() {
  const inp = document.getElementById('eImportFile');
  if (inp) { inp.value = ''; inp.click(); }
}

function handleImportFile(ev) {
  const file = ev.target.files && ev.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const parsed = JSON.parse(String(reader.result || '{}'));
      applyEEPROMToUI(parsed);
      toast('✓ JSON імпортовано у форму. Натисніть «Записати в BMS»', 'ok');
    } catch (e) {
      toast('Некоректний файл JSON', 'er');
    }
  };
  reader.readAsText(file);
}

function renderWifiStatus(d) {
  const ok = d.wifiConnected;
  document.getElementById('wifiDot').className = 'dot' + (ok?' ok':'');
  document.getElementById('wifiChip').className = 'chip' + (ok?' ok':' er');
  document.getElementById('wifiChip').textContent = ok ? ('WiFi '+d.wifiInfo) : 'WiFi відключено';
  document.getElementById('wifiIp').textContent = ok ? d.wifiInfo : '--';
  const wd = document.getElementById('wDot');
  const wt = document.getElementById('wTxt');
  const wi = document.getElementById('wCurIp');
  if (wd) wd.className = 'dot' + (ok ? ' ok' : '');
  if (wt) wt.textContent = ok ? 'Підключено' : 'Лише AP / не підключено';
  if (wi) wi.textContent = ok ? d.wifiInfo : '';
}

function renderBmsStatus(d) {
  const ok = !!d.bmsConnected;
  const role = d.role || currentRole || 1;
  currentRole = role;
  if (d.bmsMac) savedBmsMac = d.bmsMac;
  if (d.bmsInfo || d.bmsSavedName) savedBmsName = d.bmsInfo || d.bmsSavedName;

  const bmsDotEl = document.getElementById('bmsDot');
  if (bmsDotEl) bmsDotEl.className = 'dot' + (ok?' ok':'');
  const bmsChipEl = document.getElementById('bmsChip');
  if (bmsChipEl) {
    bmsChipEl.className = 'chip' + (ok?' ok':' er');
    bmsChipEl.textContent = ok ? ('BMS '+d.bmsInfo) : 'BMS відключено';
  }
  const bmsNameEl = document.getElementById('bmsName');
  if (bmsNameEl) bmsNameEl.textContent = d.bmsInfo || '--';

  const bDot = document.getElementById('bDot');
  const bTxt = document.getElementById('bTxt');
  const bChip = document.getElementById('bChip');
  const bDev = document.getElementById('bDevName');
  const bMac = document.getElementById('bSavedMac');
  const bMan = document.getElementById('bManualMac');
  const bAp = document.getElementById('bAutoPoll');
  const bHint = document.getElementById('bleRoleHint');
  const bRoleName = document.getElementById('bleRoleName');
  const isNode = (role === 1);

  if (bDot) bDot.className = 'dot' + (ok ? ' ok' : '');
  if (bChip) bChip.className = 'chip' + (ok ? ' ok' : (isNode ? ' er' : ' wn'));
  if (bTxt) bTxt.textContent = !isNode ? 'лише для ROLE_BMS_NODE' : (ok ? 'підключено' : 'відключено');
  if (bDev) bDev.textContent = d.bmsInfo || d.bmsSavedName || savedBmsName || '—';
  if (bMac) bMac.textContent = d.bmsMac || savedBmsMac || '—';
  if (bAp && d.autoPolling !== undefined) bAp.checked = !!d.autoPolling;
  if (bMan && !bMan.value && (d.bmsMac || savedBmsMac) && document.activeElement !== bMan) {
    bMan.value = d.bmsMac || savedBmsMac;
  }
  if (bHint) {
    bHint.style.display = isNode ? 'none' : '';
    if (bRoleName) bRoleName.textContent = role === 3 ? 'Wi-Fi Хаб (ROLE_WIFI_HUB)' : 'Репітер (ROLE_REPEATER)';
  }
  const bScanBtn = document.getElementById('bScanBtn');
  const bDiscBtn = document.getElementById('bDiscBtn');
  const bManualBtn = document.getElementById('bManualBtn');
  if (bScanBtn) bScanBtn.disabled = !isNode;
  if (bDiscBtn) bDiscBtn.disabled = !isNode;
  if (bManualBtn) bManualBtn.disabled = !isNode;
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
    if (!el) return;
    if (t <= -900) {
      el.className = 'cval er';
      el.innerHTML = '<span style="font-size:14px;color:var(--err)">Обрив (-30°C)</span>';
    } else if (t <= -800) {
      el.className = 'cval er';
      el.innerHTML = '<span style="font-size:14px;color:var(--err)">КЗ (+150°C)</span>';
    } else {
      el.className = 'cval ok';
      el.innerHTML = t.toFixed(1)+'<span class="cu">°C</span>';
    }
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
  const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.innerText = v; };
  if (d.espUptime !== undefined) setTxt('espUptime', d.espUptime);
  if (d.espCpuFreq !== undefined) setTxt('espCpuFreq', d.espCpuFreq + ' MHz');
  if (d.espHeap !== undefined && d.espTotalHeap !== undefined) {
    setTxt('espHeap', (d.espTotalHeap - d.espHeap) + ' / ' + d.espTotalHeap + ' байт');
  }
  if (d.espTotalPsram !== undefined && d.espFreePsram !== undefined && d.espTotalPsram > 0) {
    setTxt('espPsram', Math.round((d.espTotalPsram - d.espFreePsram)/1024) + ' / ' + Math.round(d.espTotalPsram/1024) + ' КБ');
  } else {
    setTxt('espPsram', 'Немає');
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
let histInterval = null;
let isPolling = false;

function pollData() {
  if (isPolling) return;
  isPolling = true;

  fetch(EP_DATA + '?node=' + selectedNode)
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
    initFlagGrid();
    loadTunnelConfig();
    loadAutoPollStatus();
    loadNodes();
    pollData();
    setTimeout(loadHistory, 800);
    if (!pollInterval) {
      pollInterval = setInterval(() => {
        pollData();
        loadNodes();
      }, 2000);
    }
    if (!histInterval) {
      histInterval = setInterval(loadHistory, 30000);
    }
  } catch(e) {
    console.error('Poll interval error:', e);
  }
});
</script>
</body>
</html>
)===";
