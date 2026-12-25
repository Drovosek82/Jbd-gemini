import React, { useState, useEffect } from 'react';
import { bleManager } from '../lib/bleManager';
import { esp32WifiService } from '../lib/esp32WifiService';
import { mqttCloudService } from '../lib/mqttCloudService';
import {
  getBatteryChemKey,
  getManualBatteryChemistry,
  resolveCellChemistry,
} from '../lib/batteryChemistry';
import { langManager, translations } from '../lib/i18n';
import {
  Clock,
  BatteryCharging,
  Battery,
  ArrowDownRight,
  Hourglass,
  Sliders,
  ShieldCheck,
  AlertTriangle,
} from 'lucide-react';

export const RuntimeEstimator: React.FC = () => {
  const [, setTick] = useState(0);
  useEffect(() => {
    const unsubBle = bleManager.subscribe(() => setTick((t) => t + 1));
    const unsubWifi = esp32WifiService.subscribe(() => setTick((t) => t + 1));
    const unsubLang = langManager.subscribe(() => setTick((t) => t + 1));
    return () => {
      unsubBle();
      unsubWifi();
      unsubLang();
    };
  }, []);

  const bms = bleManager.bmsData;
  const lang = langManager.lang;
  const t = translations[lang].runtimePage;
  const onlineNodes = esp32WifiService.nodesList.filter((n) => n.online);
  const useAggregated = onlineNodes.length > 0;
  const isDemoFleet = esp32WifiService.isDemoMode;

  const remainingCapacity = useAggregated
    ? onlineNodes.reduce((sum, n) => sum + (n.capacityRemaining || 0), 0)
    : bms.remainingCapacity;
  const nominalCapacity = useAggregated
    ? onlineNodes.reduce((sum, n) => sum + (n.capacityTotal || 0), 0)
    : bms.nominalCapacity;
  const current = useAggregated
    ? onlineNodes.reduce((sum, n) => sum + (n.current || 0), 0)
    : bms.current;
  const power = useAggregated
    ? onlineNodes.reduce((sum, n) => sum + (n.power || 0), 0)
    : bms.power;
  const packVoltages = useAggregated
    ? onlineNodes.map((n) => n.voltage).filter((v) => v > 0)
    : [];
  const totalVoltage = useAggregated
    ? (packVoltages.length > 0
        ? packVoltages.reduce((a, b) => a + b, 0) / packVoltages.length
        : 51.2)
    : bms.totalVoltage;

  const isDirectBle = bleManager.connectionState === 'connected' && !bleManager.isSimulationMode;
  const connectedOnlineNodes = onlineNodes.filter((n) => n.bmsConnected);
  const hubId = mqttCloudService.selectedHubId;
  const isChemUnknown = (() => {
    if (useAggregated) {
      if (connectedOnlineNodes.length === 0) return false;
      return connectedOnlineNodes.some((n) => {
        const key = getBatteryChemKey({
          isDirectBle: false,
          hubId,
          nodeId: n.id,
          boundMac: n.boundMac,
          mac: n.mac,
        });
        return resolveCellChemistry({
          manualChem: getManualBatteryChemistry(key),
          eepromChem: n.chem,
          covpMv: n.covpMv,
          cuvpMv: n.cuvpMv,
          cellVoltages: n.cellVoltages,
        }).isUnknown;
      });
    }
    if (bleManager.connectionState !== 'connected' && !bleManager.isSimulationMode) return false;
    const key = getBatteryChemKey({
      isDirectBle,
      hardwareName: bms.hardwareName,
      hubId,
      nodeId: esp32WifiService.selectedNodeId,
    });
    return resolveCellChemistry({
      manualChem: getManualBatteryChemistry(key),
      eepromChem: bms.chem,
      covpMv:
        bms.covpMv ||
        (isDirectBle && bleManager.hasLoadedEeprom && bleManager.parameters.covp > 0
          ? bleManager.parameters.covp
          : undefined),
      cuvpMv:
        bms.cuvpMv ||
        (isDirectBle && bleManager.hasLoadedEeprom && bleManager.parameters.cuvp > 0
          ? bleManager.parameters.cuvp
          : undefined),
      cellVoltages: bms.cells.map((c) => c.voltage),
    }).isUnknown;
  })();

  const isCharging = current > 0.1;
  const isDischarging = current < -0.1;

  // Custom simulator load state
  const [customWattLoad, setCustomWattLoad] = useState<number>(200);

  // Math for current live state
  let timeSeconds = 0;
  let etaString = '';
  let modeLabel = '';

  if (isDischarging) {
    const dischargeCurrentA = Math.abs(current);
    const hoursRemaining = remainingCapacity / (dischargeCurrentA || 0.001);
    timeSeconds = hoursRemaining * 3600;

    const etaDate = new Date(Date.now() + timeSeconds * 1000);
    etaString = etaDate.toLocaleTimeString(lang === 'uk' ? 'uk-UA' : 'en-GB', { hour: '2-digit', minute: '2-digit' });
    modeLabel = lang === 'uk' ? 'До повного розряду (0%)' : 'To empty (0%)';
  } else if (isCharging) {
    const chargeCurrentA = current;
    const missingCapacity = Math.max(0, nominalCapacity - remainingCapacity);
    // Assuming 95% charging efficiency for LiFePO4 / NMC
    const hoursToFull = (missingCapacity / (chargeCurrentA || 0.001)) * 1.05;
    timeSeconds = hoursToFull * 3600;

    const etaDate = new Date(Date.now() + timeSeconds * 1000);
    etaString = etaDate.toLocaleTimeString(lang === 'uk' ? 'uk-UA' : 'en-GB', { hour: '2-digit', minute: '2-digit' });
    modeLabel = lang === 'uk' ? 'До повного заряду (100%)' : 'To full (100%)';
  }

  // Format hours and minutes
  const formatTimeText = (seconds: number) => {
    if (seconds <= 0 || !isFinite(seconds)) return '—';
    const totalMins = Math.floor(seconds / 60);
    if (totalMins > 99 * 60) return lang === 'uk' ? '99+ годин' : '99+ hours';

    const h = Math.floor(totalMins / 60);
    const m = totalMins % 60;

    if (lang === 'uk') {
      if (h === 0) return `${m} хв`;
      if (m === 0) return `${h} год`;
      return `${h} год ${m} хв`;
    }
    if (h === 0) return `${m}m`;
    if (m === 0) return `${h}h`;
    return `${h}h ${m}m`;
  };

  // Custom Simulator Math (uses aggregated Wh / voltage when mesh nodes are online)
  const totalWhRemaining = useAggregated
    ? Math.round(onlineNodes.reduce((sum, n) => sum + (n.capacityRemaining || 0) * (n.voltage || 51.2), 0))
    : Math.round(remainingCapacity * (totalVoltage || 0));
  const totalWhNominal = useAggregated
    ? Math.round(onlineNodes.reduce((sum, n) => sum + (n.capacityTotal || 0) * (n.voltage || 51.2), 0))
    : Math.round(nominalCapacity * (totalVoltage || 0));

  const customCurrentA = customWattLoad / (totalVoltage || 51.2);
  const customHoursRemaining = totalWhRemaining > 0
    ? totalWhRemaining / (customWattLoad || 1)
    : remainingCapacity / (customCurrentA || 0.001);
  const customSeconds = customHoursRemaining * 3600;

  // Preset appliances for Ukrainian power backup scenarios
  const presets = [
    { label: lang === 'uk' ? 'Wi-Fi Роутер' : 'Wi-Fi Router', watts: 15 },
    { label: lang === 'uk' ? 'Газовий Котел' : 'Gas Boiler', watts: 100 },
    { label: lang === 'uk' ? 'Холодильник' : 'Fridge', watts: 150 },
    { label: lang === 'uk' ? 'Ноутбук + Освітлення' : 'Laptop + Lights', watts: 250 },
    { label: lang === 'uk' ? 'Інвертор 1 кВт (Сер. навантаж)' : 'Inverter 1 kW (Avg)', watts: 500 },
    { label: lang === 'uk' ? 'Повний дім (2 кВт)' : 'Full Home (2 kW)', watts: 2000 },
  ];

  const socRatePerHour = nominalCapacity > 0
    ? (isDischarging
        ? `-${((Math.abs(current) / nominalCapacity) * 100).toFixed(1)} %/${lang === 'uk' ? 'год' : 'h'}`
        : isCharging
        ? `+${((current / nominalCapacity) * 100).toFixed(1)} %/${lang === 'uk' ? 'год' : 'h'}`
        : `0 %/${lang === 'uk' ? 'год' : 'h'}`)
    : `0 %/${lang === 'uk' ? 'год' : 'h'}`;

  return (
    <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-6 shadow-xl space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 border-b border-slate-800 pb-4">
        <div>
          <h3 className="text-base font-bold text-white flex flex-wrap items-center gap-2">
            <Clock className="w-5 h-5 text-cyan-400" />
            <span>{lang === 'uk' ? 'Оцінка Часу Роботи & Зарядки' : 'Runtime & Charge Time Estimator'}</span>
            {useAggregated && (
              <span
                className={`px-2 py-0.5 text-[10px] font-bold uppercase rounded border ${
                  isDemoFleet
                    ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                    : 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30'
                }`}
              >
                {lang === 'uk'
                  ? `Агреговано: ${onlineNodes.length}/10 BMS`
                  : `Aggregated: ${onlineNodes.length}/10 BMS`}
                {isDemoFleet ? ' • DEMO' : ''}
              </span>
            )}
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">
            {useAggregated
              ? (lang === 'uk'
                  ? `Розрахунок на основі сумарної ємності, енергії та струму всіх ${onlineNodes.length} онлайн-батарей`
                  : `Calculated from combined capacity, energy, and current across all ${onlineNodes.length} online batteries`)
              : (lang === 'uk'
                  ? 'Розрахунок тривалості автономної роботи та часу повного заряду на основі вимірів струму JBD BMS'
                  : 'Calculated from current JBD BMS telemetry')}
          </p>
        </div>

        <div className="flex items-center space-x-2">
          {isCharging ? (
            <span className="px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs font-semibold flex items-center">
              <BatteryCharging className="w-4 h-4 mr-1.5 animate-pulse" />
              {lang === 'uk' ? 'Заряджання' : 'Charging'} (+{current.toFixed(1)} A)
            </span>
          ) : isDischarging ? (
            <span className="px-3 py-1 rounded-full bg-amber-500/10 border border-amber-500/30 text-amber-400 text-xs font-semibold flex items-center">
              <ArrowDownRight className="w-4 h-4 mr-1.5 animate-pulse" />
              {lang === 'uk' ? 'Розряджання' : 'Discharging'} ({current.toFixed(1)} A)
            </span>
          ) : (
            <span className="px-3 py-1 rounded-full bg-slate-800 border border-slate-700 text-slate-400 text-xs font-semibold flex items-center">
              <Battery className="w-4 h-4 mr-1.5 text-slate-500" />
              {lang === 'uk' ? 'Режим Спокою (0 A)' : 'Idle (0 A)'}
            </span>
          )}
        </div>
      </div>

      {isChemUnknown && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-200 flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <div>
            <span className="font-bold text-amber-300">
              {lang === 'uk' ? 'Хімія: невизначена.' : 'Chemistry: unknown.'}
            </span>{' '}
            <span>
              {lang === 'uk'
                ? 'Прочитайте EEPROM або виберіть тип вручну — без відомої хімії оцінка часу роботи й заряду не виконується.'
                : 'Read EEPROM or choose chemistry manually — runtime and charge time estimates are disabled until chemistry is known.'}
            </span>
          </div>
        </div>
      )}

      {/* Main Real-Time Estimation Display */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* Large Time Hero Display */}
        <div className="md:col-span-2 bg-gradient-to-br from-slate-950 via-slate-900 to-slate-950 border border-slate-800 rounded-2xl p-6 flex flex-col justify-between relative overflow-hidden">
          <div className="absolute top-0 right-0 p-6 opacity-10 pointer-events-none">
            <Hourglass className="w-32 h-32 text-cyan-400" />
          </div>

          <div className="relative z-10">
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
              <span>{isCharging ? t.expectedToFull : isDischarging ? t.expectedRemaining : t.batteryState}</span>
            </div>

            <div className="my-3 flex items-baseline space-x-3">
              <span className="text-4xl sm:text-5xl font-black text-white font-mono tracking-tight">
                {isChemUnknown
                  ? '—'
                  : isCharging || isDischarging
                  ? formatTimeText(timeSeconds)
                  : t.unlimited}
              </span>
              {!isChemUnknown && (isCharging || isDischarging) && (
                <span className="text-xs sm:text-sm text-cyan-400 font-mono font-semibold bg-cyan-950/80 px-2.5 py-1 rounded-lg border border-cyan-800/50">
                  ETA ~ {etaString}
                </span>
              )}
            </div>

            <p className="text-xs text-slate-400">
              {isChemUnknown
                ? (lang === 'uk'
                    ? 'Хімія: невизначена · Прочитайте EEPROM або виберіть тип вручну.'
                    : 'Chemistry: unknown · Read EEPROM or choose chemistry manually.')
                : isCharging
                ? (lang === 'uk'
                    ? `При поточному сумарному струмі заряду ${current.toFixed(1)}A система буде повністю заряджена приблизно о ${etaString}.`
                    : `At ${current.toFixed(1)}A total charge current, batteries will reach 100% around ${etaString}.`)
                : isDischarging
                ? (lang === 'uk'
                    ? `При поточному споживанні ${Math.abs(current).toFixed(1)}A (${Math.abs(power).toFixed(0)} Вт) система розрядиться приблизно о ${etaString}.`
                    : `At ${Math.abs(current).toFixed(1)}A (${Math.abs(power).toFixed(0)} W) load, batteries will deplete around ${etaString}.`)
                : (lang === 'uk'
                    ? 'Без навантаження акумулятори зберігають постійний рівень заряду.'
                    : 'No net load — battery charge remains steady.')}
            </p>
          </div>

          {/* Detailed Metric Strip */}
          <div className="grid grid-cols-3 gap-2 mt-4 pt-4 border-t border-slate-800/80 text-xs font-mono">
            <div>
              <span className="text-[10px] text-slate-400 block">{t.remCap}</span>
              <span className="text-slate-200 font-bold">{remainingCapacity.toFixed(1)} Ah</span>
            </div>
            <div>
              <span className="text-[10px] text-slate-400 block">{t.remEnergy}</span>
              <span className="text-cyan-300 font-bold">{totalWhRemaining} Wh</span>
            </div>
            <div>
              <span className="text-[10px] text-slate-400 block">{t.powerP}</span>
              <span className={power > 0 ? 'text-emerald-400 font-bold' : power < 0 ? 'text-amber-400 font-bold' : 'text-slate-400'}>
                {Math.abs(power).toFixed(0)} W
              </span>
            </div>
          </div>
        </div>

        {/* Battery Health & Wh Breakdown */}
        <div className="bg-slate-950/60 border border-slate-800 rounded-2xl p-5 flex flex-col justify-between">
          <div>
            <span className="text-xs font-bold text-slate-300 block mb-2">{t.energyReserve}</span>
            <div className="space-y-3 text-xs">
              <div className="flex justify-between items-center">
                <span className="text-slate-400">{t.nominalEnergy}</span>
                <span className="font-mono text-slate-200 font-semibold">{totalWhNominal} Wh</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-slate-400">{t.availableReserve}</span>
                <span className="font-mono text-cyan-400 font-bold">{totalWhRemaining} Wh</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-slate-400">{useAggregated ? t.avgVoltage : t.packVoltage}</span>
                <span className="font-mono text-slate-200">{totalVoltage.toFixed(2)} V</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-slate-400">{t.socRate}</span>
                <span className="font-mono text-slate-300 font-medium">
                  {socRatePerHour}
                </span>
              </div>
            </div>
          </div>

          <div className="mt-4 pt-3 border-t border-slate-800 text-[11px] text-slate-400 flex items-center space-x-1">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span>{t.voltageDropNote}</span>
          </div>
        </div>
      </div>

      {/* Interactive Load Simulator / Time Predictor */}
      <div className="bg-slate-950/80 border border-slate-800 rounded-2xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
          <div className="flex items-center space-x-2">
            <Sliders className="w-4 h-4 text-cyan-400" />
            <h4 className="text-sm font-bold text-slate-200">{t.simTitle}</h4>
          </div>
          <span className="text-xs text-slate-400">
            {t.simSubtitle}
          </span>
        </div>

        {/* Preset quick buttons */}
        <div className="flex flex-wrap gap-2">
          {presets.map((preset) => (
            <button
              key={preset.label}
              type="button"
              onClick={() => setCustomWattLoad(preset.watts)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all border ${
                customWattLoad === preset.watts
                  ? 'bg-cyan-600/30 text-cyan-300 border-cyan-500/50 shadow-sm'
                  : 'bg-slate-900 hover:bg-slate-800 text-slate-400 border-slate-800'
              }`}
            >
              {preset.label} ({preset.watts}W)
            </button>
          ))}
        </div>

        {/* Custom Range Slider & Output */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-center pt-2">
          <div className="sm:col-span-2 space-y-2">
            <div className="flex justify-between text-xs font-medium">
              <span className="text-slate-300">{t.powerConsumption}</span>
              <span className="text-cyan-400 font-mono font-bold">{customWattLoad} {t.wattUnit} (~{customCurrentA.toFixed(1)} A)</span>
            </div>
            <input
              type="range"
              min="10"
              max="3000"
              step="10"
              value={customWattLoad}
              onChange={(e) => setCustomWattLoad(Number(e.target.value))}
              className="w-full accent-cyan-500"
            />
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-xl p-3 text-center">
            <span className="text-[11px] text-slate-400 block font-medium">{t.predictedDuration}</span>
            <span className="text-xl font-extrabold text-cyan-300 font-mono">
              {isChemUnknown ? '—' : formatTimeText(customSeconds)}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
