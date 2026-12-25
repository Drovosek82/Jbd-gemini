import React, { useState, useEffect, useMemo, useRef } from 'react';
import { bleManager } from '../lib/bleManager';
import { langManager, translations } from '../lib/i18n';
import { TelemetryHistoryPoint } from '../types/bms';
import {
  AreaChart,
  Area,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
  ReferenceLine,
} from 'recharts';
import {
  Play,
  Pause,
  Download,
  Upload,
  Trash2,
  Activity,
  Battery,
  Zap,
  Thermometer,
  Layers,
  BarChart3,
} from 'lucide-react';

type TimeRangeFilter = '5m' | '1h' | '24h' | '7d' | 'all';

const SENSOR_COLORS = ['#f59e0b', '#ec4899', '#22d3ee', '#10b981', '#a855f7', '#fb7185'];

function getPointTemps(h: TelemetryHistoryPoint): number[] {
  if (Array.isArray(h.temps) && h.temps.length > 0) {
    return h.temps.slice(0, 6);
  }
  const fallback: number[] = [];
  if (Number.isFinite(h.temp1)) fallback.push(h.temp1);
  if (Number.isFinite(h.temp2)) fallback.push(h.temp2);
  return fallback;
}

function isValidTempValue(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v > -100 && v < 140;
}

export const LiveCharts: React.FC = () => {
  const [isPaused, setIsPaused] = useState(false);
  const [timeRange, setTimeRange] = useState<TimeRangeFilter>('1h');
  const [activeTab, setActiveTab] = useState<'all' | 'soc' | 'vi' | 'temp' | 'cells'>('all');
  const [hiddenSensors, setHiddenSensors] = useState<Record<number, boolean>>({});
  const [confirmClear, setConfirmClear] = useState(false);
  const [ioNotice, setIoNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [, setTick] = useState(0);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const unsubLang = langManager.subscribe(() => setTick((t) => t + 1));
    if (isPaused) return unsubLang;
    const unsubBle = bleManager.subscribe(() => setTick((t) => t + 1));
    return () => {
      unsubBle();
      unsubLang();
    };
  }, [isPaused]);

  const rawHistory = bleManager.history;
  const thresholds = bleManager.thresholds;
  const lang = langManager.lang;
  const uk = lang === 'uk';
  const t = translations[lang].chartsPage;

  // Filter history based on selected time window
  const filteredHistory = useMemo(() => {
    if (rawHistory.length === 0) return [];
    if (timeRange === 'all') return rawHistory;

    const now = Date.now();
    let durationMs = 5 * 60 * 1000;

    if (timeRange === '1h') durationMs = 60 * 60 * 1000;
    else if (timeRange === '24h') durationMs = 24 * 60 * 60 * 1000;
    else if (timeRange === '7d') durationMs = 7 * 24 * 60 * 60 * 1000;

    const cutoff = now - durationMs;
    const res = rawHistory.filter((p) => p.timestamp >= cutoff);
    return res.length > 0 ? res : rawHistory.slice(-20);
  }, [rawHistory, timeRange]);

  // Determine active sensor count (1..6) and enrich points with sanitized s1..s6 (null for fault codes)
  const { tempChartData, activeSensorCount } = useMemo(() => {
    let maxIdxWithData = 0;
    const rows = filteredHistory.map((h) => {
      const arr = getPointTemps(h);
      const row: Record<string, any> = { time: h.time };
      for (let i = 0; i < 6; i++) {
        const val = arr[i];
        if (isValidTempValue(val)) {
          row[`s${i + 1}`] = val;
          if (i + 1 > maxIdxWithData) maxIdxWithData = i + 1;
        } else {
          row[`s${i + 1}`] = null;
        }
      }
      return row;
    });
    return {
      tempChartData: rows,
      activeSensorCount: Math.min(6, Math.max(maxIdxWithData, Math.min(6, (bleManager.bmsData.temperatures || []).length))),
    };
  }, [filteredHistory, bleManager.bmsData.temperatures]);

  // Compute Statistical Summary metrics for filtered range (excluding temp fault codes)
  const stats = useMemo(() => {
    if (filteredHistory.length === 0) {
      return {
        avgVoltage: 0,
        minVoltage: 0,
        maxVoltage: 0,
        maxDischargeCurrent: 0,
        maxChargeCurrent: 0,
        minSoc: 0,
        maxSoc: 0,
        avgSoc: 0,
        minTemp: null as number | null,
        maxTemp: null as number | null,
        maxDelta: 0,
      };
    }

    const voltages = filteredHistory.map((h) => h.voltage);
    const currents = filteredHistory.map((h) => h.current);
    const socs = filteredHistory.map((h) => h.soc);
    const validTemps = filteredHistory.flatMap((h) =>
      getPointTemps(h).filter((v) => isValidTempValue(v))
    );
    const deltas = filteredHistory.map((h) => h.delta);

    const sumV = voltages.reduce((a, b) => a + b, 0);
    const sumSoc = socs.reduce((a, b) => a + b, 0);

    const dischargeCurrents = currents.filter((c) => c < 0).map((c) => Math.abs(c));
    const chargeCurrents = currents.filter((c) => c > 0);

    return {
      avgVoltage: Math.round((sumV / voltages.length) * 100) / 100,
      minVoltage: Math.min(...voltages),
      maxVoltage: Math.max(...voltages),
      maxDischargeCurrent: dischargeCurrents.length > 0 ? Math.max(...dischargeCurrents) : 0,
      maxChargeCurrent: chargeCurrents.length > 0 ? Math.max(...chargeCurrents) : 0,
      minSoc: Math.min(...socs),
      maxSoc: Math.max(...socs),
      avgSoc: Math.round(sumSoc / socs.length),
      minTemp: validTemps.length > 0 ? Math.min(...validTemps) : null,
      maxTemp: validTemps.length > 0 ? Math.max(...validTemps) : null,
      maxDelta: deltas.length > 0 ? Math.max(...deltas) : 0,
    };
  }, [filteredHistory]);

  const toggleSensorVisible = (idx: number) => {
    setHiddenSensors((prev) => ({ ...prev, [idx]: !prev[idx] }));
  };

  const handleExportCSV = () => {
    if (rawHistory.length === 0) return;
    const headers =
      'Timestamp,DateStr,Time,Voltage_V,Current_A,Power_W,SOC_%,Temp1_C,Temp2_C,Temp3_C,Temp4_C,Temp5_C,Temp6_C,MinCell_V,MaxCell_V,Delta_mV\n';
    const rows = rawHistory
      .map((p) => {
        const ts = getPointTemps(p);
        const tCols = Array.from({ length: 6 }, (_, i) =>
          Number.isFinite(ts[i]) ? ts[i] : ''
        ).join(',');
        return `${p.timestamp},"${p.dateStr}","${p.time}",${p.voltage},${p.current},${p.power},${p.soc},${tCols},${p.minCell},${p.maxCell},${p.delta}`;
      })
      .join('\n');

    const blob = new Blob([headers + rows], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `jbd_bms_telemetry_history_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleImportCSV = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const text = event.target?.result as string;
        const lines = text.split('\n');
        const headerParts = (lines[0] || '').split(',').map((s) => s.trim());
        const hasSixTemps = headerParts.includes('Temp3_C') || headerParts.length >= 16;
        const imported: TelemetryHistoryPoint[] = [];

        for (let i = 1; i < lines.length; i++) {
          const line = lines[i].trim();
          if (!line) continue;
          const parts = line.split(',');
          if (parts.length >= 8) {
            const timestamp = Number(parts[0]) || Date.now();
            const dateStr = parts[1]?.replace(/"/g, '') || new Date().toLocaleString();
            const timeStr = parts[2]?.replace(/"/g, '') || parts[0];
            const voltage = Number(parts[3]) || 0;
            const current = Number(parts[4]) || 0;
            const power = Number(parts[5]) || 0;
            const soc = Number(parts[6]) || 0;

            let temps: number[] = [];
            let minCell = 0;
            let maxCell = 0;
            let delta = 0;

            if (hasSixTemps && parts.length >= 16) {
              temps = [7, 8, 9, 10, 11, 12]
                .map((idx) => (parts[idx] !== '' ? Number(parts[idx]) : NaN))
                .filter((v) => Number.isFinite(v));
              minCell = Number(parts[13]) || 0;
              maxCell = Number(parts[14]) || 0;
              delta = Number(parts[15]) || 0;
            } else {
              const t1 = Number(parts[7]);
              const t2 = Number(parts[8]);
              temps = [t1, t2].filter((v) => Number.isFinite(v));
              minCell = Number(parts[9]) || 0;
              maxCell = Number(parts[10]) || 0;
              delta = Number(parts[11]) || 0;
            }

            imported.push({
              timestamp,
              dateStr,
              time: timeStr,
              voltage,
              current,
              power,
              soc,
              temp1: temps[0] ?? 0,
              temp2: temps[1] ?? 0,
              temps,
              minCell,
              maxCell,
              delta,
            });
          }
        }

        if (imported.length > 0) {
          const kept = bleManager.importHistory(imported);
          setTick((t) => t + 1);
          setIoNotice({ ok: true, text: `${t.importSuccess} ${kept}` });
        }
      } catch {
        setIoNotice({ ok: false, text: t.importError });
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleClearHistory = () => {
    bleManager.clearHistory();
    setConfirmClear(false);
    setTick((t) => t + 1);
  };

  return (
    <div className="space-y-6">
      {/* Top Header & Toolbar */}
      <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-6 shadow-xl flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-white flex items-center gap-2">
            <BarChart3 className="w-5 h-5 text-cyan-400" />
            <span>{t.title}</span>
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            {t.subtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Time Filter Buttons */}
          <div className="flex bg-slate-950 p-1 rounded-xl border border-slate-800">
            {[
              { id: '5m', label: t.ranges.r5m },
              { id: '1h', label: t.ranges.r1h },
              { id: '24h', label: t.ranges.r24h },
              { id: '7d', label: t.ranges.r7d },
              { id: 'all', label: t.ranges.rAll },
            ].map((range) => (
              <button
                key={range.id}
                onClick={() => setTimeRange(range.id as TimeRangeFilter)}
                className={`px-3 py-1 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
                  timeRange === range.id
                    ? 'bg-cyan-600 text-white shadow-md shadow-cyan-900/30'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {range.label}
              </button>
            ))}
          </div>

          <button
            onClick={() => setIsPaused(!isPaused)}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center space-x-1.5 transition-colors cursor-pointer ${
              isPaused
                ? 'bg-amber-600 hover:bg-amber-500 text-white'
                : 'bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700'
            }`}
          >
            {isPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
            <span>{isPaused ? t.resume : t.pause}</span>
          </button>

          <button
            onClick={handleExportCSV}
            disabled={rawHistory.length === 0}
            className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-cyan-600 hover:bg-cyan-500 text-white flex items-center space-x-1.5 shadow-sm disabled:opacity-50 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{t.exportBtn}</span>
          </button>

          <input
            type="file"
            accept=".csv"
            ref={fileInputRef}
            onChange={handleImportCSV}
            className="hidden"
          />
          <button
            onClick={() => fileInputRef.current?.click()}
            className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 flex items-center space-x-1.5 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>{t.importBtn}</span>
          </button>

          {confirmClear ? (
            <div className="flex items-center gap-1.5 bg-rose-500/15 border border-rose-500/40 px-2.5 py-1 rounded-xl">
              <span className="text-[11px] text-rose-300">{t.clearConfirm}</span>
              <button
                type="button"
                onClick={handleClearHistory}
                className="px-2 py-0.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-bold cursor-pointer"
              >
                {uk ? 'Так' : 'Yes'}
              </button>
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="px-2 py-0.5 rounded-lg bg-slate-800 text-slate-300 text-[11px] cursor-pointer"
              >
                {uk ? 'Ні' : 'No'}
              </button>
            </div>
          ) : (
            <button
              onClick={() => setConfirmClear(true)}
              disabled={rawHistory.length === 0}
              className="px-2.5 py-1.5 rounded-xl text-xs font-semibold bg-slate-800 hover:bg-rose-900/40 text-rose-400 border border-slate-700 disabled:opacity-50 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {ioNotice && (
        <div
          className={`rounded-xl border px-3 py-2 text-xs flex items-center justify-between gap-2 ${
            ioNotice.ok
              ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-300'
              : 'bg-rose-500/10 border-rose-500/40 text-rose-300'
          }`}
        >
          <span>{ioNotice.text}</span>
          <button type="button" onClick={() => setIoNotice(null)} className="font-bold opacity-80 hover:opacity-100 cursor-pointer">
            ×
          </button>
        </div>
      )}

      {/* Statistical Overview Bar for Selected Period */}
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-3">
        {/* SOC Min/Max */}
        <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-3 flex flex-col justify-between">
          <span className="text-[11px] text-slate-400 font-medium flex items-center gap-1">
            <Battery className="w-3.5 h-3.5 text-emerald-400" />
            <span>{t.stats.socTitle}</span>
          </span>
          <div className="my-1">
            <span className="text-xl font-bold font-mono text-white">{stats.avgSoc}%</span>
          </div>
          <div className="text-[10px] text-slate-400 flex justify-between font-mono">
            <span>{t.stats.min} {stats.minSoc}%</span>
            <span>{t.stats.max} {stats.maxSoc}%</span>
          </div>
        </div>

        {/* Avg Voltage */}
        <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-3 flex flex-col justify-between">
          <span className="text-[11px] text-slate-400 font-medium flex items-center gap-1">
            <Zap className="w-3.5 h-3.5 text-cyan-400" />
            <span>{t.stats.avgVoltage}</span>
          </span>
          <div className="my-1">
            <span className="text-xl font-bold font-mono text-white">{stats.avgVoltage} V</span>
          </div>
          <div className="text-[10px] text-slate-400 flex justify-between font-mono">
            <span>{t.stats.min} {stats.minVoltage}V</span>
            <span>{t.stats.max} {stats.maxVoltage}V</span>
          </div>
        </div>

        {/* Peak Discharge Current */}
        <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-3 flex flex-col justify-between">
          <span className="text-[11px] text-slate-400 font-medium flex items-center gap-1">
            <Activity className="w-3.5 h-3.5 text-amber-400" />
            <span>{t.stats.peakDischarge}</span>
          </span>
          <div className="my-1">
            <span className="text-xl font-bold font-mono text-amber-400">-{stats.maxDischargeCurrent.toFixed(1)} A</span>
          </div>
          <div className="text-[10px] text-slate-400 font-mono">{t.stats.maxOutflow}</div>
        </div>

        {/* Peak Charge Current */}
        <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-3 flex flex-col justify-between">
          <span className="text-[11px] text-slate-400 font-medium flex items-center gap-1">
            <Activity className="w-3.5 h-3.5 text-emerald-400" />
            <span>{t.stats.peakCharge}</span>
          </span>
          <div className="my-1">
            <span className="text-xl font-bold font-mono text-emerald-400">+{stats.maxChargeCurrent.toFixed(1)} A</span>
          </div>
          <div className="text-[10px] text-slate-400 font-mono">{t.stats.maxInflow}</div>
        </div>

        {/* Min / Max Temperature (faults excluded) */}
        <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-3 flex flex-col justify-between">
          <span className="text-[11px] text-slate-400 font-medium flex items-center gap-1">
            <Thermometer className="w-3.5 h-3.5 text-rose-400" />
            <span>{t.stats.maxTemp}</span>
          </span>
          <div className="my-1">
            <span className="text-xl font-bold font-mono text-white">
              {stats.maxTemp !== null ? `${stats.maxTemp.toFixed(1)} °C` : '—'}
            </span>
          </div>
          <div className="text-[10px] text-slate-400 flex justify-between font-mono">
            <span>{t.stats.min} {stats.minTemp !== null ? `${stats.minTemp.toFixed(1)}°` : '—'}</span>
            <span>{t.stats.threshold} {thresholds.tempHigh}°</span>
          </div>
        </div>

        {/* Max Cell Delta */}
        <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-3 flex flex-col justify-between">
          <span className="text-[11px] text-slate-400 font-medium flex items-center gap-1">
            <Layers className="w-3.5 h-3.5 text-purple-400" />
            <span>{t.stats.maxImbalance}</span>
          </span>
          <div className="my-1">
            <span className="text-xl font-bold font-mono text-purple-300">{stats.maxDelta} mV</span>
          </div>
          <div className="text-[10px] text-slate-400 font-mono">{t.stats.deltaDesc}</div>
        </div>
      </div>

      {/* Chart Category Switcher */}
      <div className="flex flex-wrap border-b border-slate-800 gap-2 pb-2">
        {[
          { id: 'all', label: t.tabs.all },
          { id: 'soc', label: t.tabs.soc },
          { id: 'vi', label: t.tabs.vi },
          { id: 'temp', label: t.tabs.temp },
          { id: 'cells', label: t.tabs.cells },
        ].map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id as any)}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
              activeTab === tab.id
                ? 'bg-slate-800 text-cyan-400 border border-cyan-500/30'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* GRAPH 1: SOC % */}
      {(activeTab === 'all' || activeTab === 'soc') && (
        <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-6 shadow-xl">
          <div className="flex items-center justify-between mb-4">
            <h4 className="text-sm font-bold text-slate-200 flex items-center gap-2">
              <Battery className="w-4 h-4 text-emerald-400" />
              <span>{t.graphSocTitle}</span>
            </h4>
            <span className="text-xs text-slate-400 font-mono">
              {t.pointsCount} {filteredHistory.length}
            </span>
          </div>

          <div className="h-64 w-full" role="img" aria-label={t.graphSocTitle}>
            {filteredHistory.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={filteredHistory}>
                  <defs>
                    <linearGradient id="socGradient" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#10b981" stopOpacity={0.4} />
                      <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.5} />
                  <XAxis dataKey="time" stroke="#94a3b8" fontSize={11} tickMargin={6} />
                  <YAxis stroke="#10b981" fontSize={11} domain={[0, 100]} />
                  <Tooltip
                    contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', borderRadius: '0.75rem', color: '#fff' }}
                  />
                  <ReferenceLine y={thresholds.socLow} label={{ value: `${t.lowThreshold} ${thresholds.socLow}%`, fill: '#f59e0b', fontSize: 10 }} stroke="#f59e0b" strokeDasharray="3 3" />
                  <ReferenceLine y={thresholds.socCriticalLow} label={{ value: `${t.criticalThreshold} ${thresholds.socCriticalLow}%`, fill: '#f43f5e', fontSize: 10 }} stroke="#f43f5e" strokeDasharray="3 3" />
                  <Area
                    type="monotone"
                    dataKey="soc"
                    name={t.socSeriesName}
                    stroke="#10b981"
                    strokeWidth={2}
                    fillOpacity={1}
                    fill="url(#socGradient)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center text-slate-500 text-xs">
                {t.waitingHistory}
              </div>
            )}
          </div>
        </div>
      )}

      {/* GRAPH 2: Pack Voltage & Current (Dual Y-Axis) */}
      {(activeTab === 'all' || activeTab === 'vi') && (
        <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-6 shadow-xl">
          <div className="flex items-center justify-between mb-4">
            <h4 className="text-sm font-bold text-slate-200 flex items-center gap-2">
              <Zap className="w-4 h-4 text-cyan-400" />
              <span>{t.graphViTitle}</span>
            </h4>
          </div>

          <div className="h-72 w-full" role="img" aria-label={t.graphViTitle}>
            {filteredHistory.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={filteredHistory}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.5} />
                  <XAxis dataKey="time" stroke="#94a3b8" fontSize={11} tickMargin={6} />
                  <YAxis yAxisId="left" stroke="#38bdf8" fontSize={11} domain={['dataMin - 0.5', 'dataMax + 0.5']} />
                  <YAxis yAxisId="right" orientation="right" stroke="#f59e0b" fontSize={11} />
                  <Tooltip
                    contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', borderRadius: '0.75rem', color: '#fff' }}
                  />
                  <Legend wrapperStyle={{ paddingTop: '10px' }} />
                  <Line
                    yAxisId="left"
                    type="monotone"
                    dataKey="voltage"
                    name={t.voltageSeries}
                    stroke="#38bdf8"
                    strokeWidth={2}
                    dot={false}
                  />
                  <Line
                    yAxisId="right"
                    type="monotone"
                    dataKey="current"
                    name={t.currentSeries}
                    stroke="#f59e0b"
                    strokeWidth={2}
                    dot={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center text-slate-500 text-xs">
                {t.noTelemetry}
              </div>
            )}
          </div>
        </div>
      )}

      {/* GRAPH 3: Temperature Sensors 1..6 (°C, faults excluded, toggleable) */}
      {(activeTab === 'all' || activeTab === 'temp') && (
        <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-6 shadow-xl">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <h4 className="text-sm font-bold text-slate-200 flex items-center gap-2">
              <Thermometer className="w-4 h-4 text-amber-400" />
              <span>{t.graphTempTitle}</span>
            </h4>
            {activeSensorCount > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                {Array.from({ length: activeSensorCount }, (_, idx) => {
                  const color = SENSOR_COLORS[idx % SENSOR_COLORS.length];
                  const hidden = Boolean(hiddenSensors[idx]);
                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => toggleSensorVisible(idx)}
                      className={`px-2 py-0.5 rounded-lg text-[11px] font-medium border flex items-center gap-1.5 transition-opacity cursor-pointer ${
                        hidden
                          ? 'bg-slate-950/40 border-slate-800 text-slate-500 opacity-55'
                          : 'bg-slate-950 border-slate-700 text-slate-200'
                      }`}
                    >
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: color }}
                      />
                      <span>{t.sensorSeriesPrefix} {idx + 1}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="h-64 w-full" role="img" aria-label={t.graphTempTitle}>
            {filteredHistory.length > 0 && activeSensorCount > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={tempChartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.5} />
                  <XAxis dataKey="time" stroke="#94a3b8" fontSize={11} />
                  <YAxis stroke="#f59e0b" fontSize={11} domain={['dataMin - 2', 'dataMax + 5']} />
                  <Tooltip
                    contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', borderRadius: '0.75rem', color: '#fff' }}
                    formatter={(value: any) => (typeof value === 'number' ? `${value.toFixed(1)} °C` : '—')}
                  />
                  <Legend wrapperStyle={{ paddingTop: '10px' }} />
                  <ReferenceLine
                    y={thresholds.tempHigh}
                    label={{ value: `${t.overheatThreshold} ${thresholds.tempHigh}°C`, fill: '#ef4444', fontSize: 10 }}
                    stroke="#ef4444"
                    strokeDasharray="4 4"
                  />
                  {Array.from({ length: activeSensorCount }, (_, idx) => {
                    if (hiddenSensors[idx]) return null;
                    return (
                      <Line
                        key={idx}
                        type="monotone"
                        dataKey={`s${idx + 1}`}
                        name={`${t.sensorSeriesPrefix} ${idx + 1} (°C)`}
                        stroke={SENSOR_COLORS[idx % SENSOR_COLORS.length]}
                        strokeWidth={2}
                        dot={false}
                        connectNulls={false}
                      />
                    );
                  })}
                </LineChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center text-slate-500 text-xs">
                {t.noTempData}
              </div>
            )}
          </div>
        </div>
      )}

      {/* GRAPH 4: Min/Max Cell Voltages & Delta mV */}
      {(activeTab === 'all' || activeTab === 'cells') && (
        <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-6 shadow-xl">
          <div className="flex items-center justify-between mb-4">
            <h4 className="text-sm font-bold text-slate-200 flex items-center gap-2">
              <Layers className="w-4 h-4 text-purple-400" />
              <span>{t.graphCellsTitle}</span>
            </h4>
          </div>

          <div className="h-64 w-full" role="img" aria-label={t.graphCellsTitle}>
            {filteredHistory.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={filteredHistory}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.5} />
                  <XAxis dataKey="time" stroke="#94a3b8" fontSize={11} />
                  <YAxis yAxisId="left" stroke="#a855f7" domain={['dataMin - 0.05', 'dataMax + 0.05']} fontSize={11} />
                  <YAxis yAxisId="right" orientation="right" stroke="#ec4899" fontSize={11} />
                  <Tooltip
                    contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', borderRadius: '0.75rem', color: '#fff' }}
                  />
                  <Legend wrapperStyle={{ paddingTop: '10px' }} />
                  <Line
                    yAxisId="left"
                    type="monotone"
                    dataKey="maxCell"
                    name={t.maxCellSeries}
                    stroke="#a855f7"
                    strokeWidth={2}
                    dot={false}
                  />
                  <Line
                    yAxisId="left"
                    type="monotone"
                    dataKey="minCell"
                    name={t.minCellSeries}
                    stroke="#eab308"
                    strokeWidth={2}
                    dot={false}
                  />
                  <Line
                    yAxisId="right"
                    type="monotone"
                    dataKey="delta"
                    name={t.deltaSeries}
                    stroke="#ec4899"
                    strokeWidth={1.5}
                    strokeDasharray="4 4"
                    dot={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center text-slate-500 text-xs">
                {t.noCellsData}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
