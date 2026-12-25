import React, { useState, useEffect } from 'react';
import { bleManager } from '../lib/bleManager';
import { esp32WifiService, isNodeVisibleInFleet } from '../lib/esp32WifiService';
import { mqttCloudService } from '../lib/mqttCloudService';
import {
  formatThresholdV,
  getBatteryChemKey,
  getChemSourceLabel,
  getManualBatteryChemistry,
  resolveCellChemistry,
} from '../lib/batteryChemistry';
import { langManager, translations } from '../lib/i18n';
import { Layers, Zap, Scale, Award, Info } from 'lucide-react';
import { InfoTip } from './InfoTip';

export const CellVoltages: React.FC = () => {
  const [, setTick] = useState(0);

  useEffect(() => {
    const unsubBle = bleManager.subscribe(() => setTick((t) => t + 1));
    const unsubWifi = esp32WifiService.subscribe(() => setTick((t) => t + 1));
    const unsubMqtt = mqttCloudService.subscribe(() => setTick((t) => t + 1));
    const unsubLang = langManager.subscribe(() => setTick((t) => t + 1));
    return () => {
      unsubBle();
      unsubWifi();
      unsubMqtt();
      unsubLang();
    };
  }, []);

  const bms = bleManager.bmsData;
  const params = bleManager.parameters;
  const lang = langManager.lang;
  const uk = lang === 'uk';
  const t = translations[lang].cellsPage;

  const isDirectBle = bleManager.connectionState === 'connected' && !bleManager.isSimulationMode;
  const isHubBacked =
    !esp32WifiService.isDemoMode &&
    (esp32WifiService.isConnected() || mqttCloudService.connectionState === 'connected');
  const activeNode = !isDirectBle
    ? esp32WifiService.nodesList.find(
        (n) => n.id === esp32WifiService.selectedNodeId && isNodeVisibleInFleet(n, isHubBacked)
      )
    : undefined;
  const batteryChemKey = getBatteryChemKey({
    isDirectBle,
    hardwareName: bms.hardwareName,
    hubId: mqttCloudService.selectedHubId,
    nodeId: esp32WifiService.selectedNodeId,
    boundMac: activeNode?.boundMac,
    mac: activeNode?.mac,
  });
  const manualChem = getManualBatteryChemistry(batteryChemKey);
  const directBleEepromCovp =
    isDirectBle && bleManager.hasLoadedEeprom && params.covp > 0 ? params.covp : undefined;
  const directBleEepromCuvp =
    isDirectBle && bleManager.hasLoadedEeprom && params.cuvp > 0 ? params.cuvp : undefined;

  const resolvedChem = resolveCellChemistry({
    manualChem,
    eepromChem: bms.chem || activeNode?.chem,
    covpMv: bms.covpMv || activeNode?.covpMv || directBleEepromCovp,
    cuvpMv: bms.cuvpMv || activeNode?.cuvpMv || directBleEepromCuvp,
    cellVoltages: bms.cells.map((c) => c.voltage),
  });

  const isChemUnknown = resolvedChem.isUnknown;
  const validVoltages = bms.cells.map((c) => c.voltage).filter((v) => v > 0);
  const obsMin = validVoltages.length > 0 ? Math.min(...validVoltages) : 0;
  const obsMax = validVoltages.length > 0 ? Math.max(...validVoltages) : 0;
  const minThreshold = isChemUnknown ? obsMin : resolvedChem.minV;
  const maxThreshold = isChemUnknown ? obsMax : resolvedChem.maxV;
  const range = maxThreshold - minThreshold;

  const balancingCells = bms.cells.filter((c) => c.isBalancing);

  return (
    <div className="space-y-6">
      {/* Summary Header Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Max Cell */}
        <div className="bg-slate-900/80 border border-purple-500/30 rounded-2xl p-4 shadow-lg flex items-center justify-between">
          <div>
            <div className="text-xs text-purple-400 font-medium">{t.maxCellTitle}</div>
            <div className="text-2xl font-extrabold font-mono text-white mt-1">
              {bms.maxCellVoltage.toFixed(3)} <span className="text-sm font-normal text-slate-400">{t.voltUnit}</span>
            </div>
            <div className="text-xs text-slate-400 mt-0.5">{t.cellNum} <span className="text-purple-300 font-semibold">#{bms.maxCellIndex}</span></div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-purple-500/10 text-purple-400 border border-purple-500/20 flex items-center justify-center">
            <Award className="w-5 h-5" />
          </div>
        </div>

        {/* Min Cell */}
        <div className="bg-slate-900/80 border border-amber-500/30 rounded-2xl p-4 shadow-lg flex items-center justify-between">
          <div>
            <div className="text-xs text-amber-400 font-medium">{t.minCellTitle}</div>
            <div className="text-2xl font-extrabold font-mono text-white mt-1">
              {bms.minCellVoltage.toFixed(3)} <span className="text-sm font-normal text-slate-400">{t.voltUnit}</span>
            </div>
            <div className="text-xs text-slate-400 mt-0.5">{t.cellNum} <span className="text-amber-300 font-semibold">#{bms.minCellIndex}</span></div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-amber-500/10 text-amber-400 border border-amber-500/20 flex items-center justify-center">
            <Scale className="w-5 h-5" />
          </div>
        </div>

        {/* Delta Voltage */}
        <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-4 shadow-lg flex items-center justify-between">
          <div>
            <div className="text-xs text-slate-400 font-medium inline-flex items-center gap-1">
              <span>{t.deltaTitle}</span>
              <InfoTip term="deltaV" />
            </div>
            <div
              className={`text-2xl font-extrabold font-mono mt-1 ${
                bms.deltaVoltage <= 15
                  ? 'text-emerald-400'
                  : bms.deltaVoltage <= 40
                  ? 'text-amber-400'
                  : 'text-rose-400'
              }`}
            >
              {bms.deltaVoltage} <span className="text-sm font-normal text-slate-400">{t.mvUnit}</span>
            </div>
            <div className="text-xs text-slate-400 mt-0.5">
              {t.thresholdsLabel} <span className="text-slate-300 font-mono">{t.normalThreshold}</span>
            </div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-cyan-500/10 text-cyan-400 border border-cyan-500/20 flex items-center justify-center">
            <Layers className="w-5 h-5" />
          </div>
        </div>

        {/* Balancing Status */}
        <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-4 shadow-lg flex items-center justify-between">
          <div>
            <div className="text-xs text-slate-400 font-medium inline-flex items-center gap-1">
              <span>{t.balancingTitle}</span>
              <InfoTip term="balance" />
            </div>
            <div className="text-xl font-bold font-mono text-white mt-1">
              {balancingCells.length > 0 ? (
                <span className="text-amber-400 flex items-center gap-1">
                  <Zap className="w-4 h-4 animate-bounce" /> {balancingCells.length} {t.cellsSuffix}
                </span>
              ) : (
                <span className="text-emerald-400">{t.passive}</span>
              )}
            </div>
            <div className="text-xs text-slate-400 mt-0.5">
              {t.balanceStart} <span className="text-slate-300 font-mono">{params.balanceStartVoltage}V</span>
            </div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-amber-500/10 text-amber-400 border border-amber-500/20 flex items-center justify-center">
            <Zap className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Main Grid of Individual Cells */}
      <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-6 shadow-xl">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between mb-6 pb-4 border-b border-slate-800 gap-3">
          <div>
            <h3 className="text-base font-bold text-white flex items-center gap-2">
              <Layers className="w-5 h-5 text-cyan-400" />
              <span>{t.gridTitle} ({bms.cellCount}S)</span>
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              {t.gridSubtitle}
            </p>
          </div>

          <div
            className={`flex items-center space-x-2 text-xs px-3 py-1.5 rounded-xl border ${
              isChemUnknown
                ? 'text-amber-300 bg-amber-500/10 border-amber-500/30'
                : 'text-slate-400 bg-slate-950/60 border-slate-800'
            }`}
          >
            <Info className={`w-3.5 h-3.5 shrink-0 ${isChemUnknown ? 'text-amber-400' : 'text-cyan-400'}`} />
            {isChemUnknown ? (
              <span>
                {t.chemistry}{' '}
                <strong className="text-amber-300">{uk ? 'невизначена' : 'unknown'}</strong>
                {' · '}
                <span className="text-amber-200/80">
                  {uk ? 'Прочитайте EEPROM або виберіть тип вручну' : 'Read EEPROM or choose chemistry manually'}
                </span>
              </span>
            ) : (
              <span>
                {t.chemistry} <strong className="text-cyan-300">{resolvedChem.label}</strong>{' '}
                <span className="text-slate-500">({getChemSourceLabel(resolvedChem.source, lang)})</span>
                {' · '}({t.minLabel} {formatThresholdV(minThreshold)}V, {t.maxLabel} {formatThresholdV(maxThreshold)}V)
              </span>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
          {bms.cells.length === 0 ? (
            <div className="col-span-full py-12 text-center text-slate-400 bg-slate-950/40 border border-slate-800 rounded-xl text-xs space-y-1">
              <p className="font-semibold text-slate-300">{t.offlineTitle}</p>
              <p className="text-slate-500">{t.offlineDesc}</p>
            </div>
          ) : (
            bms.cells.map((cell) => {
            const isMax = cell.id === bms.maxCellIndex;
            const isMin = cell.id === bms.minCellIndex;

            // Calculate progress bar percentage (when unknown chemistry, scale purely across observed min..max without threshold warnings)
            const pct = isChemUnknown
              ? range > 0.001
                ? Math.max(8, Math.min(100, ((cell.voltage - minThreshold) / range) * 100))
                : 50
              : Math.max(0, Math.min(100, ((cell.voltage - minThreshold) / Math.max(0.1, range)) * 100));

            return (
              <div
                key={cell.id}
                className={`bg-slate-950/70 border rounded-xl p-4 transition-all relative overflow-hidden ${
                  isMax
                    ? 'border-purple-500/60 ring-1 ring-purple-500/40 shadow-purple-900/20 shadow-lg'
                    : isMin
                    ? 'border-amber-500/60 ring-1 ring-amber-500/40 shadow-amber-900/20 shadow-lg'
                    : 'border-slate-800 hover:border-slate-700'
                }`}
              >
                {/* Header */}
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center space-x-1.5">
                    <span className="text-xs font-bold text-slate-300">{t.cellLabel} #{cell.id}</span>
                    {isMax && (
                      <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-purple-500/20 text-purple-300 border border-purple-500/30">
                        MAX
                      </span>
                    )}
                    {isMin && (
                      <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-amber-500/20 text-amber-300 border border-amber-500/30">
                        MIN
                      </span>
                    )}
                  </div>

                  {cell.isBalancing && (
                    <span className="flex items-center text-[10px] font-semibold text-amber-400 bg-amber-500/10 px-1.5 py-0.5 rounded border border-amber-500/30 animate-pulse">
                      <Zap className="w-3 h-3 mr-0.5" /> {t.balancingBadge}
                    </span>
                  )}
                </div>

                {/* Voltage Value */}
                <div className="my-2 flex items-baseline justify-between">
                  <span
                    className={`text-2xl font-extrabold font-mono tracking-tight ${
                      isMax ? 'text-purple-300' : isMin ? 'text-amber-300' : 'text-white'
                    }`}
                  >
                    {cell.voltage.toFixed(3)}
                  </span>
                  <span className="text-xs font-medium text-slate-400">{t.voltUnit}</span>
                </div>

                {/* Progress bar */}
                <div className="w-full bg-slate-800 h-2 rounded-full overflow-hidden mt-1">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${
                      isMax
                        ? 'bg-purple-500'
                        : isMin
                        ? 'bg-amber-500'
                        : !isChemUnknown && (cell.voltage < minThreshold || cell.voltage > maxThreshold)
                        ? 'bg-rose-500'
                        : 'bg-cyan-500'
                    }`}
                    style={{ width: `${pct}%` }}
                  ></div>
                </div>

                {/* Deviation from average */}
                <div className="mt-2 text-[11px] text-slate-500 flex justify-between">
                  <span>{t.deviation}</span>
                  <span className="font-mono text-slate-400">
                    {((cell.voltage - bms.totalVoltage / bms.cellCount) * 1000).toFixed(0)} {t.mvUnit}
                  </span>
                </div>
              </div>
            );
          })
        )}
        </div>
      </div>
    </div>
  );
};
