import React, { useState, useEffect } from 'react';
import { bleManager } from '../lib/bleManager';
import { esp32WifiService } from '../lib/esp32WifiService';
import { BmsParameters, BatteryChemistry, BmsErrorCounts } from '../types/bms';
import {
  Settings,
  Save,
  RefreshCw,
  Upload,
  Download,
  CheckCircle,
  ShieldAlert,
  AlertTriangle,
  Thermometer,
  BatteryCharging,
  Cpu,
  Zap,
  Sliders,
} from 'lucide-react';

type SettingsTab = 'errors' | 'capacity' | 'cell' | 'pack' | 'temp' | 'config';

const ERROR_COUNTER_LABELS: { key: keyof BmsErrorCounts; label: string }[] = [
  { key: 'sc_err_cnt', label: 'Коротке замикання (SC)' },
  { key: 'chgoc_err_cnt', label: 'Перевантаження заряду (ChgOC)' },
  { key: 'dsgoc_err_cnt', label: 'Перевантаження розряду (DsgOC)' },
  { key: 'covp_err_cnt', label: 'Перенапруга комірки (COVP)' },
  { key: 'cuvp_err_cnt', label: 'Перерозряд комірки (CUVP)' },
  { key: 'chgot_err_cnt', label: 'Перегрів заряду (ChgOT)' },
  { key: 'chgut_err_cnt', label: 'Переохолодження заряду (ChgUT)' },
  { key: 'dsgot_err_cnt', label: 'Перегрів розряду (DsgOT)' },
  { key: 'dsgut_err_cnt', label: 'Переохолодження розряду (DsgUT)' },
  { key: 'povp_err_cnt', label: 'Перенапруга батареї (POVP)' },
  { key: 'puvp_err_cnt', label: 'Перерозряд батареї (PUVP)' },
];

const FUNC_CONFIG_BITS: { bit: number; key: string; label: string }[] = [
  { bit: 0, key: 'switch', label: 'Апаратний вимикач (switch)' },
  { bit: 1, key: 'scrl', label: 'Блокування КЗ (scrl)' },
  { bit: 2, key: 'balance_en', label: 'Балансир увімкнено (balance_en)' },
  { bit: 3, key: 'chg_balance_en', label: 'Балансування лише при заряді (chg_balance_en)' },
  { bit: 4, key: 'led_en', label: 'LED індикація (led_en)' },
  { bit: 5, key: 'led_num', label: 'Кількість LED (led_num)' },
];

export const ParameterSettings: React.FC = () => {
  const [, setTick] = useState(0);
  const [params, setParams] = useState<BmsParameters>({ ...bleManager.parameters });
  const [activeTab, setActiveTab] = useState<SettingsTab>('errors');
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [isReading, setIsReading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    const unsubBle = bleManager.subscribe(() => setTick((t) => t + 1));
    const unsubWifi = esp32WifiService.subscribe(() => setTick((t) => t + 1));
    return () => {
      unsubBle();
      unsubWifi();
    };
  }, []);

  const handleChange = <K extends keyof BmsParameters>(key: K, value: BmsParameters[K]) => {
    setParams((prev) => ({
      ...prev,
      [key]: value,
    }));
  };

  const toggleFuncBit = (bit: number) => {
    const next = (params.func_config || 0) ^ (1 << bit);
    handleChange('func_config', next);
  };

  const toggleNtcBit = (bit: number) => {
    const next = (params.ntc_config || 0) ^ (1 << bit);
    handleChange('ntc_config', next);
  };

  const handleSelectPreset = (chem: BatteryChemistry, sCount: number) => {
    if (chem === 'Custom') return;
    bleManager.applyChemistryPreset(chem, sCount);
    setParams({ ...bleManager.parameters });
    setErrorMsg('');
    setStatusMsg(`Застосовано шаблон ${chem} ${sCount}S (готові для запису в EEPROM)`);
    setTimeout(() => setStatusMsg(''), 3000);
  };

  const handleReadFromBms = async () => {
    setErrorMsg('');
    setStatusMsg('');
    setIsReading(true);
    try {
      const loaded = await bleManager.readAllEEPROM();
      setParams({ ...loaded });
      setStatusMsg('Усі 52 регістри EEPROM та лічильники аварій (0xAA) успішно зчитано з BMS!');
      setTimeout(() => setStatusMsg(''), 4000);
    } catch (e: any) {
      setErrorMsg('Помилка зчитування EEPROM: ' + (e.message || e));
    } finally {
      setIsReading(false);
    }
  };

  const handleConfirmWrite = async () => {
    setErrorMsg('');
    try {
      setIsSaving(true);
      await bleManager.saveParameters(params);
      setParams({ ...bleManager.parameters });
      setShowConfirmModal(false);
      setStatusMsg('Параметри успішно записані в EEPROM BMS та збережені через Factory Mode!');
      setTimeout(() => setStatusMsg(''), 4000);
    } catch (e: any) {
      setErrorMsg('Помилка запису EEPROM: ' + (e.message || e));
    } finally {
      setIsSaving(false);
    }
  };

  const handleExportJSON = () => {
    const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(params, null, 2));
    const downloadAnchor = document.createElement('a');
    downloadAnchor.setAttribute('href', dataStr);
    downloadAnchor.setAttribute('download', `jbd_bms_eeprom_${params.cell_cnt || params.cellCount}S.json`);
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
  };

  const handleImportJSON = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const imported = JSON.parse(event.target?.result as string);
        setParams({ ...params, ...imported });
        setErrorMsg('');
        setStatusMsg('Резервну копію JSON завантажено! Перевірте значення та натисніть «Записати в EEPROM».');
        setTimeout(() => setStatusMsg(''), 4000);
      } catch {
        setErrorMsg('Помилка читання JSON файлу конфігурації');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const formatMfgDate = (raw: number) => {
    if (!raw) return '—';
    const year = 2000 + ((raw >> 9) & 0x7f);
    const month = (raw >> 5) & 0x0f;
    const day = raw & 0x1f;
    return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  };

  const isEspWifi = esp32WifiService.status.state === 'connected' && !!esp32WifiService.status.activeIp;
  const isBle = bleManager.connectionState === 'connected' && !bleManager.isSimulationMode && !isEspWifi;
  const modeLabel = isEspWifi
    ? `ESP32 Wi-Fi (${esp32WifiService.status.activeIp})`
    : isBle
    ? 'Прямий BLE (Web Bluetooth)'
    : bleManager.isSimulationMode
    ? 'Демо-симуляція'
    : 'Не підключено';

  const ntcTemps = bleManager.bmsData.temperatures || [];
  const errCounts = params.error_counts_obj;

  const numInput = (
    label: string,
    regBadge: string,
    val: number,
    onChangeNum: (v: number) => void,
    unit: string,
    step = '1',
    readOnly = false
  ) => (
    <div>
      <div className="flex items-center justify-between mb-1 gap-1">
        <label className="text-xs text-slate-400 truncate">{label}</label>
        <span className="text-[10px] font-mono text-slate-500 shrink-0">{regBadge}</span>
      </div>
      <div className="relative">
        <input
          type="number"
          step={step}
          readOnly={readOnly}
          value={Number.isFinite(val) ? val : 0}
          onChange={(e) => onChangeNum(parseFloat(e.target.value) || 0)}
          className={`w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 pr-12 text-sm font-mono focus:border-cyan-500 focus:outline-none ${
            readOnly ? 'text-slate-400 cursor-default' : 'text-white'
          }`}
        />
        <span className="absolute right-3 top-2.5 text-[11px] text-slate-500">{unit}</span>
      </div>
    </div>
  );

  return (
    <div className="space-y-6">
      {/* Top Banner & Presets & Actions Bar */}
      <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-6 shadow-xl space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between pb-4 border-b border-slate-800 gap-4">
          <div>
            <h3 className="text-base font-bold text-white flex items-center gap-2">
              <Settings className="w-5 h-5 text-cyan-400" />
              <span>Налаштування EEPROM (52 регістри JBD BMS + 0xAA)</span>
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Режим каналу: <span className="text-cyan-400 font-mono">{modeLabel}</span> · Автоматичний Factory Mode
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={handleReadFromBms}
              disabled={isReading}
              className="px-3 py-2 rounded-xl text-xs font-semibold bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-200 border border-slate-700 flex items-center space-x-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isReading ? 'animate-spin' : ''}`} />
              <span>{isReading ? 'Читання...' : 'Зчитати з BMS'}</span>
            </button>

            <label className="px-3 py-2 rounded-xl text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 flex items-center space-x-1.5 cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              <span>Завантажити бекап</span>
              <input type="file" accept=".json" onChange={handleImportJSON} className="hidden" />
            </label>

            <button
              onClick={handleExportJSON}
              className="px-3 py-2 rounded-xl text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 flex items-center space-x-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Зберегти бекап (JSON)</span>
            </button>

            <button
              id="btn-save-params"
              onClick={() => {
                setErrorMsg('');
                setShowConfirmModal(true);
              }}
              className="px-4 py-2 rounded-xl text-xs font-bold bg-cyan-600 hover:bg-cyan-500 text-white flex items-center space-x-2 shadow-lg shadow-cyan-900/40"
            >
              <Save className="w-4 h-4" />
              <span>Записати в EEPROM</span>
            </button>
          </div>
        </div>

        {statusMsg && (
          <div className="bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 p-3 rounded-xl text-xs flex items-center space-x-2">
            <CheckCircle className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{statusMsg}</span>
          </div>
        )}

        {errorMsg && (
          <div className="bg-rose-500/15 border border-rose-500/30 text-rose-300 p-3 rounded-xl text-xs flex items-center space-x-2">
            <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Quick Chemistry Presets Selector */}
        <div>
          <label className="text-xs font-semibold text-slate-300 mb-2 block">
            Швидкі Шаблони Хімії (Chemistry Presets):
          </label>
          <div className="flex flex-wrap gap-2">
            {[
              { chem: 'LiFePO4', s: 4, label: 'LiFePO4 4S (12V)' },
              { chem: 'LiFePO4', s: 8, label: 'LiFePO4 8S (24V)' },
              { chem: 'LiFePO4', s: 16, label: 'LiFePO4 16S (48V)' },
              { chem: 'Li-ion', s: 3, label: 'Li-ion 3S (12V)' },
              { chem: 'Li-ion', s: 7, label: 'Li-ion 7S (24V)' },
              { chem: 'Li-ion', s: 13, label: 'Li-ion 13S (48V)' },
              { chem: 'Li-ion', s: 14, label: 'Li-ion 14S (52V)' },
              { chem: 'LTO', s: 6, label: 'LTO 6S (14V)' },
              { chem: 'LTO', s: 12, label: 'LTO 12S (28V)' },
            ].map((p) => (
              <button
                key={`${p.chem}-${p.s}`}
                onClick={() => handleSelectPreset(p.chem as BatteryChemistry, p.s)}
                className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition-all ${
                  params.chemistry === p.chem && params.cell_cnt === p.s
                    ? 'bg-cyan-600 text-white border-cyan-400 shadow'
                    : 'bg-slate-950/60 text-slate-400 border-slate-800 hover:text-slate-200 hover:bg-slate-800'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Category Navigation Tabs */}
      <div className="flex flex-wrap gap-2 bg-slate-900/60 border border-slate-800 p-1.5 rounded-2xl">
        {[
          { id: 'errors', label: 'Журнал аварій (0xAA)', icon: AlertTriangle },
          { id: 'capacity', label: 'Ємність та крива SoC', icon: BatteryCharging },
          { id: 'cell', label: 'Захист комірок', icon: Cpu },
          { id: 'pack', label: 'Батарея, струм та КЗ', icon: Zap },
          { id: 'temp', label: 'Температурні захисти', icon: Thermometer },
          { id: 'config', label: 'Балансир та конфігурація', icon: Sliders },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as SettingsTab)}
              className={`flex-1 min-w-[145px] py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
                active
                  ? 'bg-cyan-600 text-white shadow'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/70'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: Error Counters (0xAA) & Factory Info (0x15-0x17) */}
      {activeTab === 'errors' && (
        <div className="space-y-6">
          <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-2">
              <h4 className="text-sm font-bold text-cyan-400 uppercase tracking-wider">
                1. Журнал аварій BMS (Лічильники спрацювань з 0xAA)
              </h4>
              <span className="text-[10px] font-mono text-slate-500 bg-slate-950 px-2 py-0.5 rounded border border-slate-800">
                Регістр 0xAA (11 × U16)
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {ERROR_COUNTER_LABELS.map((item) => {
                const count = errCounts?.[item.key] ?? 0;
                return (
                  <div
                    key={item.key}
                    className={`rounded-xl p-3.5 border flex items-center justify-between ${
                      count > 0
                        ? 'bg-amber-500/10 border-amber-500/30'
                        : 'bg-slate-950/70 border-slate-800'
                    }`}
                  >
                    <span className="text-xs text-slate-300 pr-2">{item.label}</span>
                    <span
                      className={`text-base font-mono font-bold ${
                        count > 0 ? 'text-amber-400' : 'text-emerald-400'
                      }`}
                    >
                      {count}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-2">
              <h4 className="text-sm font-bold text-cyan-400 uppercase tracking-wider">
                Заводські дані та лічильник циклів
              </h4>
              <span className="text-[10px] font-mono text-slate-500 bg-slate-950 px-2 py-0.5 rounded border border-slate-800">
                Регістри 0x15 – 0x17
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs text-slate-400">Дата виробництва</label>
                  <span className="text-[10px] font-mono text-slate-500">0x15</span>
                </div>
                <input
                  type="text"
                  readOnly
                  value={formatMfgDate(params.mfg_date)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm font-mono text-slate-300"
                />
              </div>
              {numInput('Серійний номер', '0x16', params.serial_num, () => {}, 'ID', '1', true)}
              {numInput('Лічильник циклів', '0x17', params.cycle_cnt, (v) => handleChange('cycle_cnt', Math.round(v)), 'циклів')}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: Capacity & 11-point SoC Curve */}
      {activeTab === 'capacity' && (
        <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-6 shadow-xl space-y-5">
          <div className="flex items-center justify-between border-b border-slate-800 pb-2">
            <h4 className="text-sm font-bold text-cyan-400 uppercase tracking-wider">
              2. Ємність та 11-точкова крива SoC (100% → 0%)
            </h4>
            <span className="text-[10px] font-mono text-slate-500 bg-slate-950 px-2 py-0.5 rounded border border-slate-800">
              Регістри 0x10 – 0x14, 0x32 – 0x35, 0x42 – 0x47
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {numInput(
              'Проєктна ємність (Design Cap)',
              '0x10',
              Math.round((params.design_cap / 100) * 100) / 100,
              (v) => handleChange('design_cap', Math.round(v * 100)),
              'А·год',
              '0.1'
            )}
            {numInput(
              'Циклічна ємність (Cycle Cap)',
              '0x11',
              Math.round((params.cycle_cap / 100) * 100) / 100,
              (v) => handleChange('cycle_cap', Math.round(v * 100)),
              'А·год',
              '0.1'
            )}
            {numInput(
              'Саморозряд (Dsg Rate)',
              '0x14',
              Math.round((params.dsg_rate / 10) * 10) / 10,
              (v) => handleChange('dsg_rate', Math.round(v * 10)),
              '%',
              '0.1'
            )}
            {numInput(
              'Напруга 100% заряду (Full V)',
              '0x12',
              params.full_voltage,
              (v) => handleChange('full_voltage', Math.round(v)),
              'мВ'
            )}
            {numInput(
              'Напруга 0% розряду (End V)',
              '0x13',
              params.end_of_voltage,
              (v) => handleChange('end_of_voltage', Math.round(v)),
              'мВ'
            )}
          </div>

          <div className="pt-2 border-t border-slate-800">
            <h5 className="text-xs font-semibold text-slate-300 mb-3">
              Точки напруги комірки для кривої SoC (мВ):
            </h5>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              {numInput('100% SoC', '0x47', params.cap_100, (v) => handleChange('cap_100', Math.round(v)), 'мВ')}
              {numInput('90% SoC', '0x42', params.cap_90, (v) => handleChange('cap_90', Math.round(v)), 'мВ')}
              {numInput('80% SoC', '0x32', params.cap_80, (v) => handleChange('cap_80', Math.round(v)), 'мВ')}
              {numInput('70% SoC', '0x43', params.cap_70, (v) => handleChange('cap_70', Math.round(v)), 'мВ')}
              {numInput('60% SoC', '0x33', params.cap_60, (v) => handleChange('cap_60', Math.round(v)), 'мВ')}
              {numInput('50% SoC', '0x44', params.cap_50, (v) => handleChange('cap_50', Math.round(v)), 'мВ')}
              {numInput('40% SoC', '0x34', params.cap_40, (v) => handleChange('cap_40', Math.round(v)), 'мВ')}
              {numInput('30% SoC', '0x45', params.cap_30, (v) => handleChange('cap_30', Math.round(v)), 'мВ')}
              {numInput('20% SoC', '0x35', params.cap_20, (v) => handleChange('cap_20', Math.round(v)), 'мВ')}
              {numInput('10% SoC', '0x46', params.cap_10, (v) => handleChange('cap_10', Math.round(v)), 'мВ')}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: Cell Protections & 2nd HW Level */}
      {activeTab === 'cell' && (
        <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-6 shadow-xl space-y-5">
          <div className="flex items-center justify-between border-b border-slate-800 pb-2">
            <h4 className="text-sm font-bold text-cyan-400 uppercase tracking-wider">
              3. Захист комірок та 2-й апаратний рівень
            </h4>
            <span className="text-[10px] font-mono text-slate-500 bg-slate-950 px-2 py-0.5 rounded border border-slate-800">
              Регістри 0x24 – 0x27, 0x36 – 0x37, 0x39, 0x3D
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {numInput('COVP — Перенапруга', '0x24', params.covp, (v) => handleChange('covp', Math.round(v)), 'мВ')}
            {numInput('COVP Rel — Відновлення', '0x25', params.covp_rel, (v) => handleChange('covp_rel', Math.round(v)), 'мВ')}
            {numInput('COVP Delay — Затримка', '0x3D Hi', params.covp_delay, (v) => handleChange('covp_delay', Math.round(v)), 'сек')}

            {numInput('CUVP — Перерозряд', '0x26', params.cuvp, (v) => handleChange('cuvp', Math.round(v)), 'мВ')}
            {numInput('CUVP Rel — Відновлення', '0x27', params.cuvp_rel, (v) => handleChange('cuvp_rel', Math.round(v)), 'мВ')}
            {numInput('CUVP Delay — Затримка', '0x3D Lo', params.cuvp_delay, (v) => handleChange('cuvp_delay', Math.round(v)), 'сек')}
          </div>

          <div className="pt-2 border-t border-slate-800">
            <h5 className="text-xs font-semibold text-slate-300 mb-3">
              Апаратний 2-й рівень захисту комірок:
            </h5>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              {numInput('COVP High (2-й рівень OV)', '0x36', params.covp_high, (v) => handleChange('covp_high', Math.round(v)), 'raw')}
              {numInput('CUVP High (2-й рівень UV)', '0x37', params.cuvp_high, (v) => handleChange('cuvp_high', Math.round(v)), 'raw')}
              {numInput('Затримки 2-го рівня / КЗ', '0x39', params.cxvp_high_delay_sc_rel, (v) => handleChange('cxvp_high_delay_sc_rel', Math.round(v)), 'raw')}
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: Pack Voltage, Current Limits & Short Circuit */}
      {activeTab === 'pack' && (
        <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-6 shadow-xl space-y-5">
          <div className="flex items-center justify-between border-b border-slate-800 pb-2">
            <h4 className="text-sm font-bold text-cyan-400 uppercase tracking-wider">
              4. Захист батареї, струму та КЗ
            </h4>
            <span className="text-[10px] font-mono text-slate-500 bg-slate-950 px-2 py-0.5 rounded border border-slate-800">
              Регістри 0x20 – 0x23, 0x28 – 0x29, 0x2C, 0x38, 0x3C, 0x3E – 0x3F
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {numInput(
              'POVP — Перенапруга батареї',
              '0x20',
              Math.round((params.povp / 100) * 100) / 100,
              (v) => handleChange('povp', Math.round(v * 100)),
              'В',
              '0.1'
            )}
            {numInput(
              'POVP Rel — Відновлення',
              '0x21',
              Math.round((params.povp_rel / 100) * 100) / 100,
              (v) => handleChange('povp_rel', Math.round(v * 100)),
              'В',
              '0.1'
            )}
            {numInput('POVP Delay — Затримка', '0x3C Hi', params.povp_delay, (v) => handleChange('povp_delay', Math.round(v)), 'сек')}

            {numInput(
              'PUVP — Перерозряд батареї',
              '0x22',
              Math.round((params.puvp / 100) * 100) / 100,
              (v) => handleChange('puvp', Math.round(v * 100)),
              'В',
              '0.1'
            )}
            {numInput(
              'PUVP Rel — Відновлення',
              '0x23',
              Math.round((params.puvp_rel / 100) * 100) / 100,
              (v) => handleChange('puvp_rel', Math.round(v * 100)),
              'В',
              '0.1'
            )}
            {numInput('PUVP Delay — Затримка', '0x3C Lo', params.puvp_delay, (v) => handleChange('puvp_delay', Math.round(v)), 'сек')}
          </div>

          <div className="pt-2 border-t border-slate-800 grid grid-cols-1 sm:grid-cols-3 gap-4">
            {numInput(
              'CHGOC — Струм заряду',
              '0x28',
              Math.round((params.chgoc / 100) * 100) / 100,
              (v) => handleChange('chgoc', Math.round(v * 100)),
              'А',
              '0.1'
            )}
            {numInput('CHGOC Delay — Затримка', '0x3E Hi', params.chgoc_delay, (v) => handleChange('chgoc_delay', Math.round(v)), 'сек')}
            {numInput('CHGOC Rel — Відновлення', '0x3E Lo', params.chgoc_rel, (v) => handleChange('chgoc_rel', Math.round(v)), 'сек')}

            {numInput(
              'DSGOC — Струм розряду',
              '0x29',
              Math.round((params.dsgoc / 100) * 100) / 100,
              (v) => handleChange('dsgoc', Math.round(v * 100)),
              'А',
              '0.1'
            )}
            {numInput('DSGOC Delay — Затримка', '0x3F Hi', params.dsgoc_delay, (v) => handleChange('dsgoc_delay', Math.round(v)), 'сек')}
            {numInput('DSGOC Rel — Відновлення', '0x3F Lo', params.dsgoc_rel, (v) => handleChange('dsgoc_rel', Math.round(v)), 'сек')}
          </div>

          <div className="pt-2 border-t border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-4">
            {numInput('SC & DSGOC2 — Апаратний захист КЗ', '0x38', params.sc_dsgoc2, (v) => handleChange('sc_dsgoc2', Math.round(v)), 'raw')}
            {numInput(
              'Опір шунта (Shunt Res)',
              '0x2C',
              Math.round((params.shunt_res / 10) * 10) / 10,
              (v) => handleChange('shunt_res', Math.round(v * 10)),
              'мОм',
              '0.1'
            )}
          </div>
        </div>
      )}

      {/* TAB 5: Temperature Protections (0x18 - 0x1F, 0x3A - 0x3B) */}
      {activeTab === 'temp' && (
        <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-6 shadow-xl space-y-5">
          <div className="flex items-center justify-between border-b border-slate-800 pb-2">
            <h4 className="text-sm font-bold text-cyan-400 uppercase tracking-wider">
              5. Температурні захисти (°C) та діагностика NTC
            </h4>
            <span className="text-[10px] font-mono text-slate-500 bg-slate-950 px-2 py-0.5 rounded border border-slate-800">
              Регістри 0x18 – 0x1F, 0x3A – 0x3B
            </span>
          </div>

          {/* Live NTC sensor diagnostics */}
          {ntcTemps.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {ntcTemps.map((t, i) => {
                const isOpen = t <= -900;
                const isShort = t <= -800 && t > -900;
                return (
                  <div
                    key={i}
                    className={`rounded-xl p-3 border text-xs ${
                      isOpen || isShort
                        ? 'bg-rose-500/10 border-rose-500/40 text-rose-300'
                        : 'bg-slate-950/70 border-slate-800 text-slate-300'
                    }`}
                  >
                    <div className="text-[10px] text-slate-400">NTC{i + 1} Поточний стан</div>
                    <div className="font-mono font-bold text-sm mt-0.5">
                      {isOpen ? 'Обрив (-30°C)' : isShort ? 'КЗ (+150°C)' : `${t.toFixed(1)} °C`}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {numInput('CHGOT — Перегрів заряду', '0x18', params.chgot, (v) => handleChange('chgot', v), '°C', '0.5')}
            {numInput('CHGOT Rel — Відновлення', '0x19', params.chgot_rel, (v) => handleChange('chgot_rel', v), '°C', '0.5')}
            {numInput('CHGOT Delay — Затримка', '0x3A Hi', params.chgot_delay, (v) => handleChange('chgot_delay', Math.round(v)), 'сек')}

            {numInput('CHGUT — Переохолодж. заряду', '0x1A', params.chgut, (v) => handleChange('chgut', v), '°C', '0.5')}
            {numInput('CHGUT Rel — Відновлення', '0x1B', params.chgut_rel, (v) => handleChange('chgut_rel', v), '°C', '0.5')}
            {numInput('CHGUT Delay — Затримка', '0x3A Lo', params.chgut_delay, (v) => handleChange('chgut_delay', Math.round(v)), 'сек')}

            {numInput('DSGOT — Перегрів розряду', '0x1C', params.dsgot, (v) => handleChange('dsgot', v), '°C', '0.5')}
            {numInput('DSGOT Rel — Відновлення', '0x1D', params.dsgot_rel, (v) => handleChange('dsgot_rel', v), '°C', '0.5')}
            {numInput('DSGOT Delay — Затримка', '0x3B Hi', params.dsgot_delay, (v) => handleChange('dsgot_delay', Math.round(v)), 'сек')}

            {numInput('DSGUT — Переохолодж. розряду', '0x1E', params.dsgut, (v) => handleChange('dsgut', v), '°C', '0.5')}
            {numInput('DSGUT Rel — Відновлення', '0x1F', params.dsgut_rel, (v) => handleChange('dsgut_rel', v), '°C', '0.5')}
            {numInput('DSGUT Delay — Затримка', '0x3B Lo', params.dsgut_delay, (v) => handleChange('dsgut_delay', Math.round(v)), 'сек')}
          </div>
        </div>
      )}

      {/* TAB 6: Balancer, Hardware Config & NTC */}
      {activeTab === 'config' && (
        <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-6 shadow-xl space-y-5">
          <div className="flex items-center justify-between border-b border-slate-800 pb-2">
            <h4 className="text-sm font-bold text-cyan-400 uppercase tracking-wider">
              6. Балансир, функції та термодатчики
            </h4>
            <span className="text-[10px] font-mono text-slate-500 bg-slate-950 px-2 py-0.5 rounded border border-slate-800">
              Регістри 0x2A – 0x31
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {numInput('Початок балансування (Bal Start)', '0x2A', params.bal_start, (v) => handleChange('bal_start', Math.round(v)), 'мВ')}
            {numInput('Дельта балансу (Bal Window)', '0x2B', params.bal_window, (v) => handleChange('bal_window', Math.round(v)), 'мВ')}
            {numInput('Кількість комірок (Cell Count)', '0x2F', params.cell_cnt, (v) => handleChange('cell_cnt', Math.round(v)), 'S')}
            {numInput('Час керування FET (FET Ctrl)', '0x30', params.fet_ctrl, (v) => handleChange('fet_ctrl', Math.round(v)), 'сек')}
            {numInput('Таймер LED (LED Timer)', '0x31', params.led_timer, (v) => handleChange('led_timer', Math.round(v)), 'сек')}
          </div>

          {/* func_config (0x2D) checkboxes */}
          <div className="pt-3 border-t border-slate-800 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-300">Апаратні функції (func_config · 0x2D)</span>
              <span className="text-[10px] font-mono text-cyan-400">0x{(params.func_config || 0).toString(16).toUpperCase().padStart(2, '0')}</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {FUNC_CONFIG_BITS.map((f) => {
                const checked = ((params.func_config || 0) & (1 << f.bit)) !== 0;
                return (
                  <label
                    key={f.key}
                    className={`flex items-center gap-2.5 p-2.5 rounded-xl border text-xs cursor-pointer transition-colors ${
                      checked
                        ? 'bg-cyan-500/10 border-cyan-500/40 text-white'
                        : 'bg-slate-950/60 border-slate-800 text-slate-400'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleFuncBit(f.bit)}
                      className="w-4 h-4 accent-cyan-500 rounded"
                    />
                    <span>{f.label}</span>
                  </label>
                );
              })}
            </div>
          </div>

          {/* ntc_config (0x2E) checkboxes */}
          <div className="pt-3 border-t border-slate-800 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-300">Активні датчики температури NTC1..NTC8 (ntc_config · 0x2E)</span>
              <span className="text-[10px] font-mono text-cyan-400">0x{(params.ntc_config || 0).toString(16).toUpperCase().padStart(2, '0')}</span>
            </div>
            <div className="grid grid-cols-4 sm:grid-cols-8 gap-2">
              {Array.from({ length: 8 }, (_, bit) => {
                const checked = ((params.ntc_config || 0) & (1 << bit)) !== 0;
                return (
                  <label
                    key={bit}
                    className={`flex items-center justify-center gap-1.5 p-2 rounded-xl border text-xs cursor-pointer transition-colors ${
                      checked
                        ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-300 font-semibold'
                        : 'bg-slate-950/60 border-slate-800 text-slate-500'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleNtcBit(bit)}
                      className="w-3.5 h-3.5 accent-emerald-500 rounded"
                    />
                    <span>NTC{bit + 1}</span>
                  </label>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modal */}
      {showConfirmModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center space-x-3 text-cyan-400">
              <Save className="w-6 h-6" />
              <h3 className="font-bold text-lg text-white">Запис 52 регістрів у EEPROM</h3>
            </div>

            <p className="text-xs text-slate-300 leading-relaxed">
              Процедура автоматично увійде в Factory Mode (<code className="text-cyan-400">0x00</code>), запише змінені регістри, перевірить статус <code className="text-cyan-400">0x00</code> (захист від пароля) та збереже налаштування в пам'яті BMS (<code className="text-cyan-400">0x01</code>).
            </p>

            {errorMsg && (
              <div className="text-xs text-rose-400 flex items-center space-x-1.5 bg-rose-500/10 border border-rose-500/30 p-2.5 rounded-xl">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            <div className="flex justify-end space-x-3 pt-2">
              <button
                onClick={() => setShowConfirmModal(false)}
                disabled={isSaving}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-slate-800 text-slate-300 hover:bg-slate-700"
              >
                Скасувати
              </button>
              <button
                onClick={handleConfirmWrite}
                disabled={isSaving}
                className="px-5 py-2 rounded-xl text-xs font-bold bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white flex items-center space-x-1.5"
              >
                {isSaving ? 'Запис EEPROM...' : 'Підтвердити запис'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
