import React, { useState, useEffect } from 'react';
import { langManager, translations } from '../lib/i18n';
import { AlertTriangle, Cpu, Monitor } from 'lucide-react';

type WiringRoleId = 'vcc' | 'gnd' | 'sclk' | 'mosi' | 'rst' | 'dc' | 'cs' | 'blk';

interface WiringConnectionDef {
  id: WiringRoleId;
  espPin: string;
  displayPin: string;
  color: string;
  espY: number;
  dispY: number;
}

const WIRING_DEFS_S3: WiringConnectionDef[] = [
  { id: 'vcc', espPin: '3V3', displayPin: 'VCC', color: '#ef4444', espY: 64, dispY: 64 },
  { id: 'gnd', espPin: 'GND', displayPin: 'GND', color: '#64748b', espY: 96, dispY: 96 },
  { id: 'sclk', espPin: 'GPIO 13', displayPin: 'SCL (SCLK)', color: '#f59e0b', espY: 128, dispY: 128 },
  { id: 'mosi', espPin: 'GPIO 12', displayPin: 'SDA (MOSI)', color: '#06b6d4', espY: 160, dispY: 160 },
  { id: 'rst', espPin: 'GPIO 11', displayPin: 'RST (RES)', color: '#a855f7', espY: 192, dispY: 192 },
  { id: 'dc', espPin: 'GPIO 10', displayPin: 'DC (RS)', color: '#10b981', espY: 224, dispY: 224 },
  { id: 'cs', espPin: 'GPIO 9', displayPin: 'CS', color: '#3b82f6', espY: 256, dispY: 256 },
  { id: 'blk', espPin: '', displayPin: 'BLK / LED+', color: '#f97316', espY: 64, dispY: 288 },
];

// Default ESP32-C3 SPI pins from firmware/display.h: SCLK=4, MOSI=6, DC=5, CS=7, RST=10
const WIRING_DEFS_C3: WiringConnectionDef[] = [
  { id: 'vcc', espPin: '3V3', displayPin: 'VCC', color: '#ef4444', espY: 64, dispY: 64 },
  { id: 'gnd', espPin: 'GND', displayPin: 'GND', color: '#64748b', espY: 96, dispY: 96 },
  { id: 'sclk', espPin: 'GPIO 4', displayPin: 'SCL (SCLK)', color: '#f59e0b', espY: 128, dispY: 128 },
  { id: 'mosi', espPin: 'GPIO 6', displayPin: 'SDA (MOSI)', color: '#06b6d4', espY: 160, dispY: 160 },
  { id: 'rst', espPin: 'GPIO 10', displayPin: 'RST (RES)', color: '#a855f7', espY: 192, dispY: 192 },
  { id: 'dc', espPin: 'GPIO 5', displayPin: 'DC (RS)', color: '#10b981', espY: 224, dispY: 224 },
  { id: 'cs', espPin: 'GPIO 7', displayPin: 'CS', color: '#3b82f6', espY: 256, dispY: 256 },
  { id: 'blk', espPin: '', displayPin: 'BLK / LED+', color: '#f97316', espY: 64, dispY: 288 },
];

interface Esp32DisplayWiringDiagramProps {
  isDark: boolean;
  board?: 's3' | 'c3';
  visible?: boolean;
}

export const Esp32DisplayWiringDiagram: React.FC<Esp32DisplayWiringDiagramProps> = ({
  isDark,
  board = 's3',
  visible = true,
}) => {
  const [activeId, setActiveId] = useState<string | null>(null);
  const [, setLangTick] = useState(0);

  useEffect(() => {
    return langManager.subscribe(() => setLangTick((t) => t + 1));
  }, []);

  if (!visible) return null;

  const isC3 = board === 'c3';
  const t = translations[langManager.lang].wiringDiagram;
  const defs = isC3 ? WIRING_DEFS_C3 : WIRING_DEFS_S3;
  const WIRING_CONNECTIONS = defs.map((d) => ({
    ...d,
    espPin: d.id === 'blk' ? t.blkEspPin : d.espPin,
    role: t.roles[d.id],
  }));

  const cardClass = isDark
    ? 'bg-slate-900/90 border-slate-800 text-slate-100'
    : 'bg-white border-slate-200 text-slate-900 shadow-sm';

  const subtleBoxClass = isDark
    ? 'bg-slate-950/70 border-slate-800 text-slate-300'
    : 'bg-slate-50 border-slate-200 text-slate-700';

  return (
    <div className={`rounded-2xl border p-5 space-y-4 ${cardClass}`}>
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="space-y-1">
          <h2 className="text-base font-bold flex items-center gap-2">
            <Monitor className="w-4 h-4 text-cyan-500 shrink-0" />
            <span>{isC3 ? t.titleC3 : t.title}</span>
          </h2>
          <p className={`text-xs sm:text-sm ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>
            {isC3 ? t.subtitleC3 : t.subtitle}
          </p>
        </div>
        <span
          className={`self-start sm:self-center px-2.5 py-1 rounded-lg text-[11px] font-semibold border shrink-0 ${
            isDark
              ? 'bg-cyan-500/10 text-cyan-400 border-cyan-500/30'
              : 'bg-cyan-50 text-cyan-700 border-cyan-200'
          }`}
        >
          LovyanGFX • SPI2
        </span>
      </div>

      {/* Visual SVG Diagram */}
      <div className={`rounded-xl border p-3 sm:p-4 overflow-x-auto ${subtleBoxClass}`}>
        <svg
          viewBox="0 0 760 330"
          className="w-full min-w-[540px] h-auto select-none"
          role="img"
          aria-label={isC3 ? t.ariaLabelC3 : t.ariaLabel}
        >
          {/* Background Grid Dots */}
          <defs>
            <pattern id="wiring-grid" width="20" height="20" patternUnits="userSpaceOnUse">
              <circle
                cx="2"
                cy="2"
                r="1"
                fill={isDark ? 'rgba(148,163,184,0.12)' : 'rgba(100,116,139,0.15)'}
              />
            </pattern>
          </defs>
          <rect width="760" height="330" rx="12" fill="url(#wiring-grid)" />

          {/* LEFT MODULE: ESP32-S3 Super Mini */}
          <g>
            <rect
              x="20"
              y="18"
              width="210"
              height="294"
              rx="14"
              fill={isDark ? '#0f172a' : '#1e293b'}
              stroke={isDark ? '#334155' : '#475569'}
              strokeWidth="2"
            />
            {/* Antenna area at top */}
            <rect x="85" y="26" width="80" height="18" rx="4" fill="#334155" />
            <text
              x="125"
              y="38"
              textAnchor="middle"
              fontSize="9"
              fontWeight="700"
              fill="#94a3b8"
              fontFamily="monospace"
            >
              Wi-Fi / BLE
            </text>

            {/* Board Title */}
            <text
              x="88"
              y="62"
              textAnchor="middle"
              fontSize="11.5"
              fontWeight="800"
              fill="#f8fafc"
              fontFamily="sans-serif"
            >
              {isC3 ? 'ESP32-C3' : 'ESP32-S3'}
            </text>
            <text
              x="88"
              y="77"
              textAnchor="middle"
              fontSize="10"
              fontWeight="600"
              fill={isC3 ? '#34d399' : '#38bdf8'}
              fontFamily="sans-serif"
            >
              {isC3 ? 'Super Mini / RISC-V' : 'Super Mini / FH4R2'}
            </text>

            {/* ESP Chip */}
            <rect
              x="44"
              y="102"
              width="78"
              height="78"
              rx="8"
              fill="#1e293b"
              stroke="#475569"
              strokeWidth="1.5"
            />
            <text
              x="83"
              y="138"
              textAnchor="middle"
              fontSize="10"
              fontWeight="700"
              fill="#cbd5e1"
              fontFamily="monospace"
            >
              {isC3 ? 'ESP32-C3' : 'ESP32-S3'}
            </text>
            <text
              x="83"
              y="153"
              textAnchor="middle"
              fontSize="8.5"
              fill="#64748b"
              fontFamily="monospace"
            >
              {isC3 ? t.chipC3Hint : t.chipS3Hint}
            </text>

            {/* BOOT & RST Buttons */}
            <rect x="40" y="206" width="38" height="24" rx="5" fill="#334155" stroke="#64748b" />
            <text x="59" y="221" textAnchor="middle" fontSize="8.5" fontWeight="700" fill="#e2e8f0">
              BOOT
            </text>
            <text x="59" y="241" textAnchor="middle" fontSize="8" fill="#94a3b8" fontFamily="monospace">
              GPIO 0
            </text>

            <rect x="88" y="206" width="38" height="24" rx="5" fill="#334155" stroke="#64748b" />
            <text x="107" y="221" textAnchor="middle" fontSize="8.5" fontWeight="700" fill="#e2e8f0">
              RST
            </text>

            {/* USB-C Port at bottom */}
            <rect x="64" y="276" width="52" height="28" rx="6" fill="#64748b" stroke="#cbd5e1" />
            <text x="90" y="294" textAnchor="middle" fontSize="9.5" fontWeight="800" fill="#0f172a">
              USB-C
            </text>

            {/* Right Header Pins on ESP32 */}
            {WIRING_CONNECTIONS.filter((c) => c.id !== 'blk').map((conn) => {
              const isHighlighted =
                activeId === conn.id || (activeId === 'blk' && conn.id === 'vcc');
              return (
                <g
                  key={conn.id}
                  onMouseEnter={() => setActiveId(conn.id)}
                  onMouseLeave={() => setActiveId(null)}
                  onClick={() => setActiveId((prev) => (prev === conn.id ? null : conn.id))}
                  className="cursor-pointer"
                >
                  <rect
                    x="146"
                    y={conn.espY - 11}
                    width="74"
                    height="22"
                    rx="5"
                    fill={isHighlighted ? conn.color : '#1e293b'}
                    stroke={conn.color}
                    strokeWidth={isHighlighted ? 2 : 1.2}
                  />
                  <text
                    x="180"
                    y={conn.espY + 3.5}
                    textAnchor="middle"
                    fontSize="10"
                    fontWeight="700"
                    fill="#ffffff"
                    fontFamily="monospace"
                  >
                    {conn.espPin}
                  </text>
                  <circle
                    cx="228"
                    cy={conn.espY}
                    r={isHighlighted ? 5.5 : 4}
                    fill={conn.color}
                    stroke="#ffffff"
                    strokeWidth="1.5"
                  />
                </g>
              );
            })}
          </g>

          {/* WIRING LINES */}
          <g fill="none">
            {WIRING_CONNECTIONS.map((conn, idx) => {
              const isDimmed = activeId !== null && activeId !== conn.id;
              const isHighlighted = activeId === conn.id;
              // Offset X bend slightly per wire so parallel vertical segments never overlap
              const bendX = conn.id === 'blk' ? 268 : 292 + idx * 24;
              const pathD =
                conn.espY === conn.dispY
                  ? `M 232 ${conn.espY} L 528 ${conn.dispY}`
                  : `M 232 ${conn.espY} L ${bendX} ${conn.espY} L ${bendX} ${conn.dispY} L 528 ${conn.dispY}`;

              return (
                <g
                  key={conn.id}
                  onMouseEnter={() => setActiveId(conn.id)}
                  onMouseLeave={() => setActiveId(null)}
                  onClick={() => setActiveId((prev) => (prev === conn.id ? null : conn.id))}
                  className="cursor-pointer"
                >
                  {/* Wide invisible hit target */}
                  <path d={pathD} stroke="transparent" strokeWidth="14" />
                  <path
                    d={pathD}
                    stroke={conn.color}
                    strokeWidth={isHighlighted ? 4.5 : 2.6}
                    strokeDasharray={conn.id === 'blk' ? '6 4' : undefined}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    opacity={isDimmed ? 0.2 : 0.95}
                  />
                  {/* Resistor badge on BLK wire */}
                  {conn.id === 'blk' && (
                    <g opacity={isDimmed ? 0.25 : 1}>
                      <rect
                        x="338"
                        y="277"
                        width="76"
                        height="20"
                        rx="5"
                        fill={isDark ? '#0f172a' : '#ffffff'}
                        stroke="#f97316"
                        strokeWidth="1.5"
                      />
                      <text
                        x="376"
                        y="290.5"
                        textAnchor="middle"
                        fontSize="9.5"
                        fontWeight="700"
                        fill="#f97316"
                        fontFamily="monospace"
                      >
                        {t.resistorOpt}
                      </text>
                    </g>
                  )}
                </g>
              );
            })}
          </g>

          {/* RIGHT MODULE: ST7789 240x320 Display */}
          <g>
            <rect
              x="530"
              y="18"
              width="210"
              height="294"
              rx="14"
              fill={isDark ? '#0f172a' : '#1e293b'}
              stroke={isDark ? '#334155' : '#475569'}
              strokeWidth="2"
            />

            {/* Display Title */}
            <text
              x="674"
              y="40"
              textAnchor="middle"
              fontSize="11"
              fontWeight="800"
              fill="#f8fafc"
              fontFamily="sans-serif"
            >
              {t.displayTitle}
            </text>
            <text
              x="674"
              y="55"
              textAnchor="middle"
              fontSize="9.5"
              fontWeight="600"
              fill="#38bdf8"
              fontFamily="monospace"
            >
              GMT020-02 • 240×320
            </text>

            {/* Simulated Screen */}
            <rect
              x="624"
              y="68"
              width="102"
              height="196"
              rx="8"
              fill="#0a111b"
              stroke="#334155"
              strokeWidth="1.5"
            />
            <text x="675" y="92" textAnchor="middle" fontSize="9.5" fontWeight="700" fill="#7dd3fc">
              JBD BMS
            </text>
            <rect x="634" y="102" width="82" height="36" rx="5" fill="#14202f" />
            <text
              x="675"
              y="124"
              textAnchor="middle"
              fontSize="13"
              fontWeight="800"
              fill="#ffffff"
              fontFamily="monospace"
            >
              52.4 V
            </text>
            <rect x="634" y="146" width="82" height="28" rx="5" fill="#14202f" />
            <text
              x="675"
              y="164"
              textAnchor="middle"
              fontSize="11"
              fontWeight="700"
              fill="#2ecc71"
              fontFamily="monospace"
            >
              SOC 86%
            </text>
            <rect x="634" y="182" width="82" height="28" rx="5" fill="#14202f" />
            <text
              x="675"
              y="200"
              textAnchor="middle"
              fontSize="10"
              fontWeight="700"
              fill="#facc15"
              fontFamily="monospace"
            >
              ΔV 4 mV
            </text>
            <rect x="634" y="218" width="82" height="34" rx="5" fill="#14202f" />
            <text x="675" y="238" textAnchor="middle" fontSize="9.5" fill="#94a3b8">
              24°C • OK
            </text>

            {/* Left Header Pins on Display */}
            {WIRING_CONNECTIONS.map((conn) => {
              const isHighlighted = activeId === conn.id;
              return (
                <g
                  key={conn.id}
                  onMouseEnter={() => setActiveId(conn.id)}
                  onMouseLeave={() => setActiveId(null)}
                  onClick={() => setActiveId((prev) => (prev === conn.id ? null : conn.id))}
                  className="cursor-pointer"
                >
                  <circle
                    cx="532"
                    cy={conn.dispY}
                    r={isHighlighted ? 5.5 : 4}
                    fill={conn.color}
                    stroke="#ffffff"
                    strokeWidth="1.5"
                  />
                  <rect
                    x="540"
                    y={conn.dispY - 11}
                    width="74"
                    height="22"
                    rx="5"
                    fill={isHighlighted ? conn.color : '#1e293b'}
                    stroke={conn.color}
                    strokeWidth={isHighlighted ? 2 : 1.2}
                  />
                  <text
                    x="577"
                    y={conn.dispY + 3.5}
                    textAnchor="middle"
                    fontSize="9.5"
                    fontWeight="700"
                    fill="#ffffff"
                    fontFamily="monospace"
                  >
                    {conn.displayPin}
                  </text>
                </g>
              );
            })}
          </g>
        </svg>
      </div>

      {/* Compact Pinout Table */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {WIRING_CONNECTIONS.map((conn) => {
          const isHighlighted = activeId === conn.id;
          return (
            <button
              key={conn.id}
              type="button"
              onMouseEnter={() => setActiveId(conn.id)}
              onMouseLeave={() => setActiveId(null)}
              onClick={() => setActiveId((prev) => (prev === conn.id ? null : conn.id))}
              className={`text-left rounded-xl border px-3 py-2 flex items-center justify-between gap-2 transition-all cursor-pointer ${
                isHighlighted
                  ? isDark
                    ? 'bg-slate-800 border-cyan-500/70'
                    : 'bg-cyan-50 border-cyan-400'
                  : subtleBoxClass
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  className="w-3 h-3 rounded-full shrink-0"
                  style={{ backgroundColor: conn.color }}
                />
                <div className="min-w-0">
                  <div className="text-xs font-bold font-mono truncate">
                    {conn.espPin} → {conn.displayPin}
                  </div>
                  <div className={`text-[11px] truncate ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                    {conn.role}
                  </div>
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Important Notes */}
      <div
        className={`rounded-xl border p-3.5 flex items-start gap-2.5 text-xs leading-relaxed ${
          isDark
            ? 'bg-amber-950/30 border-amber-700/50 text-amber-200'
            : 'bg-amber-50 border-amber-200 text-amber-900'
        }`}
      >
        <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
        <div className="space-y-1">
          <p className="font-semibold">
            {t.warnTitle}
          </p>
          <p className="opacity-90 flex items-center gap-1.5">
            <Cpu className="w-3.5 h-3.5 shrink-0 hidden sm:inline" />
            <span>
              {t.warnBody}
            </span>
          </p>
        </div>
      </div>
    </div>
  );
};
