import React, { useState, useEffect } from 'react';
import { bleManager } from '../lib/bleManager';
import { esp32WifiService } from '../lib/esp32WifiService';
import {
  DEFAULT_MQTT_ADMIN_USER,
  mqttCloudService,
} from '../lib/mqttCloudService';
import {
  getBatteryChemKey,
  getChemSourceLabel,
  getManualBatteryChemistry,
  resolveCellChemistry,
  setManualBatteryChemistry,
} from '../lib/batteryChemistry';
import { langManager, translations } from '../lib/i18n';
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
  RotateCcw,
  Lock,
  Eye,
  EyeOff,
} from 'lucide-react';
import { InfoTip } from './InfoTip';

type RemoteExecPhase = 'idle' | 'sending' | 'verifying' | 'verified' | 'mismatch' | 'error';

interface SafeTemplateDef {
  id: string;
  label: string;
  chem: 'LiFePO4' | 'Li-ion';
  cellCount: number;
  covp: number;
  cuvp: number;
  chgut: number;
  chgot: number;
  dsgut: number;
  dsgot: number;
}

const SAFE_EEPROM_TEMPLATES: SafeTemplateDef[] = [
  {
    id: 'lifepo4-4s',
    label: 'LiFePO4 4S (12V)',
    chem: 'LiFePO4',
    cellCount: 4,
    covp: 3650,
    cuvp: 2500,
    chgut: 0,
    chgot: 50,
    dsgut: -20,
    dsgot: 60,
  },
  {
    id: 'liion-3s',
    label: 'Li-ion 3S (12V)',
    chem: 'Li-ion',
    cellCount: 3,
    covp: 4200,
    cuvp: 2800,
    chgut: 0,
    chgot: 45,
    dsgut: -20,
    dsgot: 60,
  },
  {
    id: 'liion-10s',
    label: 'Li-ion 10S (36V)',
    chem: 'Li-ion',
    cellCount: 10,
    covp: 4200,
    cuvp: 2800,
    chgut: 0,
    chgot: 45,
    dsgut: -20,
    dsgot: 60,
  },
  {
    id: 'liion-13s',
    label: 'Li-ion 13S (48V)',
    chem: 'Li-ion',
    cellCount: 13,
    covp: 4200,
    cuvp: 2800,
    chgut: 0,
    chgot: 45,
    dsgut: -20,
    dsgot: 60,
  },
];

const EEPROM_NUMERIC_KEYS: (keyof BmsParameters)[] = [
  'design_cap',
  'cycle_cap',
  'full_voltage',
  'end_of_voltage',
  'dsg_rate',
  'cap_100',
  'cap_90',
  'cap_80',
  'cap_70',
  'cap_60',
  'cap_50',
  'cap_40',
  'cap_30',
  'cap_20',
  'cap_10',
  'cycle_cnt',
  'chgot',
  'chgot_rel',
  'chgot_delay',
  'chgut',
  'chgut_rel',
  'chgut_delay',
  'dsgot',
  'dsgot_rel',
  'dsgot_delay',
  'dsgut',
  'dsgut_rel',
  'dsgut_delay',
  'povp',
  'povp_rel',
  'povp_delay',
  'puvp',
  'puvp_rel',
  'puvp_delay',
  'covp',
  'covp_rel',
  'covp_delay',
  'cuvp',
  'cuvp_rel',
  'cuvp_delay',
  'covp_high',
  'cuvp_high',
  'cxvp_high_delay_sc_rel',
  'chgoc',
  'chgoc_delay',
  'chgoc_rel',
  'dsgoc',
  'dsgoc_delay',
  'dsgoc_rel',
  'sc_dsgoc2',
  'bal_start',
  'bal_window',
  'shunt_res',
  'func_config',
  'ntc_config',
  'cell_cnt',
  'fet_ctrl',
  'led_timer',
];

type SettingsTab = 'errors' | 'capacity' | 'cell' | 'pack' | 'temp' | 'config';

const ERROR_COUNTER_KEYS: (keyof BmsErrorCounts)[] = [
  'sc_err_cnt',
  'chgoc_err_cnt',
  'dsgoc_err_cnt',
  'covp_err_cnt',
  'cuvp_err_cnt',
  'chgot_err_cnt',
  'chgut_err_cnt',
  'dsgot_err_cnt',
  'dsgut_err_cnt',
  'povp_err_cnt',
  'puvp_err_cnt',
];

const FUNC_CONFIG_KEYS = [
  { bit: 0, key: 'switch' },
  { bit: 1, key: 'scrl' },
  { bit: 2, key: 'balance_en' },
  { bit: 3, key: 'chg_balance_en' },
  { bit: 4, key: 'led_en' },
  { bit: 5, key: 'led_num' },
] as const;

export const ParameterSettings: React.FC = () => {
  const [, setTick] = useState(0);
  const [params, setParams] = useState<BmsParameters>({ ...bleManager.parameters });
  const [baselineParams, setBaselineParams] = useState<BmsParameters>({ ...bleManager.parameters });
  const [activeTab, setActiveTab] = useState<SettingsTab>('errors');
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [isReading, setIsReading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  // Remote MQTT EEPROM safety & live status (password strictly in memory only)
  const [remoteNodeId, setRemoteNodeId] = useState<number>(esp32WifiService.selectedNodeId || 1);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('');
  const [remoteAdminUser, setRemoteAdminUser] = useState<string>(
    mqttCloudService.getPrefilledControlCredentials().username || DEFAULT_MQTT_ADMIN_USER || 'admin_user'
  );
  const [remoteAdminPass, setRemoteAdminPass] = useState<string>('');
  const [showRemotePass, setShowRemotePass] = useState(false);
  const [riskAck, setRiskAck] = useState(false);
  const [remoteExecPhase, setRemoteExecPhase] = useState<RemoteExecPhase>('idle');
  const [remoteExecMsg, setRemoteExecMsg] = useState('');
  const [pendingImport, setPendingImport] = useState<{ regs: Partial<BmsParameters>; info: string } | null>(null);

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

  const lang = langManager.lang;
  const uk = lang === 'uk';
  const t = translations[lang].parametersPage;
  const tRemote = translations[lang].eepromRemote;

  const isEspWifi = esp32WifiService.status.state === 'connected' && !!esp32WifiService.status.activeIp;
  const isBle = bleManager.connectionState === 'connected' && !bleManager.isSimulationMode && !isEspWifi;
  const isLocalAccess = isEspWifi || isBle;
  const isMqttCloud = mqttCloudService.connectionState === 'connected' && !isLocalAccess;
  const isCtrlConn = mqttCloudService.ctrlState === 'connected';
  const cloudNodes = esp32WifiService.nodesList;
  const effectiveRemoteNode =
    cloudNodes.some((n) => n.id === remoteNodeId)
      ? remoteNodeId
      : cloudNodes[0]?.id || esp32WifiService.selectedNodeId || 1;

  const isDirectBleChem = bleManager.connectionState === 'connected' && !bleManager.isSimulationMode;
  const activeNodeChem = !isDirectBleChem
    ? esp32WifiService.nodesList.find((n) => n.id === esp32WifiService.selectedNodeId)
    : undefined;
  const batteryChemKey = getBatteryChemKey({
    isDirectBle: isDirectBleChem,
    hardwareName: bleManager.bmsData.hardwareName,
    hubId: mqttCloudService.selectedHubId,
    nodeId: esp32WifiService.selectedNodeId,
    boundMac: activeNodeChem?.boundMac,
    mac: activeNodeChem?.mac,
  });
  const manualChemOverride = getManualBatteryChemistry(batteryChemKey);
  const directBleEepromCovp =
    isDirectBleChem && bleManager.hasLoadedEeprom && params.covp > 0 ? params.covp : undefined;
  const directBleEepromCuvp =
    isDirectBleChem && bleManager.hasLoadedEeprom && params.cuvp > 0 ? params.cuvp : undefined;

  const resolvedChem = resolveCellChemistry({
    manualChem: manualChemOverride,
    eepromChem: bleManager.bmsData.chem || activeNodeChem?.chem,
    covpMv: bleManager.bmsData.covpMv || activeNodeChem?.covpMv || directBleEepromCovp,
    cuvpMv: bleManager.bmsData.cuvpMv || activeNodeChem?.cuvpMv || directBleEepromCuvp,
    cellVoltages: bleManager.bmsData.cells.map((c) => c.voltage),
  });

  const handleRestoreDefaults = () => {
    const rawChem = params.chemistry;
    let chem: 'LiFePO4' | 'Li-ion' | 'LTO' | null =
      rawChem === 'LiFePO4' || rawChem === 'Li-ion' || rawChem === 'LTO' ? rawChem : null;
    if (!chem && !resolvedChem.isUnknown && resolvedChem.label !== 'unknown') {
      chem = resolvedChem.label;
    }
    if (!chem) {
      setStatusMsg('');
      setErrorMsg(
        uk
          ? 'Хімія: невизначена. Прочитайте EEPROM або виберіть тип вручну нижче перед скиданням до заводських значень.'
          : 'Chemistry: unknown. Read EEPROM or choose a chemistry type manually below before restoring defaults.'
      );
      return;
    }
    const sCount = params.cell_cnt || params.cellCount || 16;
    bleManager.applyChemistryPreset(chem, sCount);
    setParams({ ...bleManager.parameters });
    setErrorMsg('');
    setStatusMsg(
      uk
        ? `Повернуто заводські значення для ${chem} ${sCount}S. Натисніть «Записати», щоб застосувати на батареї.`
        : `Restored factory defaults for ${chem} ${sCount}S. Press "Write" to apply them to the battery.`
    );
    setTimeout(() => setStatusMsg(''), 4500);
  };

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
    if (chem === 'Custom' || chem === 'unknown') return;
    setManualBatteryChemistry(batteryChemKey, chem);
    bleManager.applyChemistryPreset(chem, sCount);
    setParams({ ...bleManager.parameters });
    setTick((n) => n + 1);
    setErrorMsg('');
    setStatusMsg(t.presetApplied.replace('{chem}', chem).replace('{s}', String(sCount)));
    setTimeout(() => setStatusMsg(''), 3000);
  };

  const handleClearManualChem = () => {
    setManualBatteryChemistry(batteryChemKey, null);
    setTick((n) => n + 1);
    setErrorMsg('');
    setStatusMsg(
      uk
        ? 'Ручний вибір хімії скинуто — використовується автовизначення з EEPROM.'
        : 'Manual chemistry override cleared — using EEPROM auto-detection.'
    );
    setTimeout(() => setStatusMsg(''), 3000);
  };

  const handleSelectTemplate = (templateId: string) => {
    setSelectedTemplateId(templateId);
    const tpl = SAFE_EEPROM_TEMPLATES.find((x) => x.id === templateId);
    if (!tpl) return;
    setParams((prev) => {
      const next: BmsParameters = {
        ...prev,
        chemistry: tpl.chem,
        cell_cnt: tpl.cellCount,
        cellCount: tpl.cellCount,
        covp: tpl.covp,
        covp_rel: tpl.chem === 'LiFePO4' ? Math.max(tpl.covp - 150, tpl.cuvp + 100) : Math.max(tpl.covp - 100, tpl.cuvp + 100),
        cuvp: tpl.cuvp,
        cuvp_rel: tpl.cuvp + 200,
        povp: Math.round((tpl.covp * tpl.cellCount) / 10),
        povp_rel: Math.round(((tpl.covp - 100) * tpl.cellCount) / 10),
        puvp: Math.round((tpl.cuvp * tpl.cellCount) / 10),
        puvp_rel: Math.round(((tpl.cuvp + 200) * tpl.cellCount) / 10),
        chgut: tpl.chgut,
        chgut_rel: tpl.chgut + 5,
        chgot: tpl.chgot,
        chgot_rel: tpl.chgot - 5,
        dsgut: tpl.dsgut,
        dsgut_rel: tpl.dsgut + 5,
        dsgot: tpl.dsgot,
        dsgot_rel: tpl.dsgot - 5,
      };
      return next;
    });
    setErrorMsg('');
    setStatusMsg(tRemote.templateAppliedHint);
    setTimeout(() => setStatusMsg(''), 4500);
  };

  const mergeRegsIntoParams = (base: BmsParameters, regs: Record<string, any>): BmsParameters => {
    const next: BmsParameters = { ...base };
    for (const key of EEPROM_NUMERIC_KEYS) {
      if (typeof regs[key] === 'number' && Number.isFinite(regs[key])) {
        (next as any)[key] = regs[key];
      }
    }
    if (typeof regs.covpMv === 'number' && Number.isFinite(regs.covpMv)) next.covp = regs.covpMv;
    if (typeof regs.cuvpMv === 'number' && Number.isFinite(regs.cuvpMv)) next.cuvp = regs.cuvpMv;
    if (typeof regs.chgOt === 'number' && Number.isFinite(regs.chgOt)) next.chgot = regs.chgOt;
    if (typeof regs.dsgOt === 'number' && Number.isFinite(regs.dsgOt)) next.dsgot = regs.dsgOt;
    if (typeof regs.cell_cnt === 'number' && Number.isFinite(regs.cell_cnt)) {
      next.cellCount = regs.cell_cnt;
    }
    if (regs.error_counts_obj && typeof regs.error_counts_obj === 'object') {
      next.error_counts_obj = { ...base.error_counts_obj, ...regs.error_counts_obj };
    }
    return next;
  };

  const buildRemoteChangedRegs = (base: BmsParameters, draft: BmsParameters): Record<string, number> => {
    const changed: Record<string, number> = {};
    for (const key of EEPROM_NUMERIC_KEYS) {
      const oldVal = Number((base as any)[key]);
      const newVal = Number((draft as any)[key]);
      if (!Number.isFinite(newVal)) continue;
      if (oldVal !== newVal) {
        changed[key] = newVal;
      }
    }
    return changed;
  };

  const handleReadFromBms = async () => {
    setErrorMsg('');
    setStatusMsg('');
    setRemoteExecPhase('idle');
    setRemoteExecMsg('');

    if (isMqttCloud) {
      const doRemoteRead = async () => {
        setIsReading(true);
        try {
          const res = await mqttCloudService.sendEepromReadCommand(effectiveRemoteNode);
          if (!res.ok || !res.regs) {
            setErrorMsg(t.readError + (res.error || 'timeout'));
            return;
          }
          const merged = mergeRegsIntoParams(params, res.regs);
          setParams(merged);
          setBaselineParams(merged);
          esp32WifiService.applyEepromCurveForNode(effectiveRemoteNode, res.regs);
          setStatusMsg(t.readSuccess);
          setTimeout(() => setStatusMsg(''), 4000);
        } catch (e: any) {
          setErrorMsg(t.readError + (e.message || e));
        } finally {
          setIsReading(false);
        }
      };
      mqttCloudService.runWithControlAuth(
        () => doRemoteRead(),
        uk ? `Читання EEPROM (вузол ${effectiveRemoteNode})` : `Read EEPROM (node ${effectiveRemoteNode})`
      );
      return;
    }

    setIsReading(true);
    try {
      const loaded = await bleManager.readAllEEPROM();
      const snap = { ...loaded };
      setParams(snap);
      setBaselineParams(snap);
      if (esp32WifiService.isConnected()) {
        esp32WifiService.applyEepromCurveForNode(esp32WifiService.selectedNodeId, loaded as any);
      }
      setStatusMsg(t.readSuccess);
      setTimeout(() => setStatusMsg(''), 4000);
    } catch (e: any) {
      setErrorMsg(t.readError + (e.message || e));
    } finally {
      setIsReading(false);
    }
  };

  const closeConfirmModal = () => {
    if (isSaving) return;
    setShowConfirmModal(false);
    setRemoteAdminPass('');
    setShowRemotePass(false);
    setRiskAck(false);
  };

  const handleConfirmWrite = async () => {
    setErrorMsg('');
    if (isMqttCloud) {
      const payload = buildRemoteChangedRegs(baselineParams, params);
      if (Object.keys(payload).length === 0) {
        setErrorMsg(tRemote.diffEmpty);
        return;
      }
      if (!mqttCloudService.allowEeprom) {
        setErrorMsg(
          uk
            ? 'На хабі вимкнено дозвіл «Дозволити віддалений запис в EEPROM BMS».'
            : 'Remote EEPROM write is disabled in Hub settings.'
        );
        return;
      }
      if (!riskAck) {
        setErrorMsg(tRemote.riskAckCheckbox);
        return;
      }

      const enteredPass = remoteAdminPass;
      setRemoteAdminPass('');
      setIsSaving(true);
      setRemoteExecPhase('sending');
      setRemoteExecMsg(tRemote.sendingMqtt);

      try {
        if (mqttCloudService.ctrlState !== 'connected') {
          if (!enteredPass) {
            setRemoteExecPhase('error');
            setRemoteExecMsg(tRemote.writeErrorPrefix + (uk ? 'Потрібен пароль admin_user.' : 'admin_user password required.'));
            setErrorMsg(uk ? 'Введіть пароль адміністратора.' : 'Enter admin password.');
            return;
          }
          const authRes = await mqttCloudService.connectControl(
            remoteAdminUser.trim() || DEFAULT_MQTT_ADMIN_USER || 'admin_user',
            enteredPass,
            { remember: false, ensureReader: true }
          );
          if (!authRes.ok) {
            setRemoteExecPhase('error');
            const errTxt = authRes.error || (uk ? 'Помилка автентифікації' : 'Authentication failed');
            setRemoteExecMsg(tRemote.writeErrorPrefix + errTxt);
            setErrorMsg(errTxt);
            return;
          }
        }

        setShowConfirmModal(false);
        setRiskAck(false);

        const writeRes = await mqttCloudService.sendEepromWriteCommand(effectiveRemoteNode, payload, {
          keepConnected: true,
        });

        if (!writeRes.ok) {
          const errTxt = writeRes.error || 'write_failed';
          setRemoteExecPhase('error');
          setRemoteExecMsg(tRemote.writeErrorPrefix + errTxt);
          setErrorMsg(tRemote.writeErrorPrefix + errTxt);
          return;
        }

        setRemoteExecPhase('verifying');
        setRemoteExecMsg(tRemote.writeOkVerifying);

        await new Promise((r) => setTimeout(r, 2000));

        const verifyRes = await mqttCloudService.sendEepromReadCommand(effectiveRemoteNode);
        if (!verifyRes.ok || !verifyRes.regs) {
          setRemoteExecPhase('mismatch');
          setRemoteExecMsg(tRemote.verifyMismatch);
          return;
        }

        const verifiedParams = mergeRegsIntoParams(params, verifyRes.regs);
        let allMatch = true;
        for (const [k, expected] of Object.entries(payload)) {
          const actual = Number(verifyRes.regs[k]);
          if (!Number.isFinite(actual)) {
            allMatch = false;
            break;
          }
          const isTemp = k === 'chgot' || k === 'chgot_rel' || k === 'chgut' || k === 'chgut_rel' ||
                         k === 'dsgot' || k === 'dsgot_rel' || k === 'dsgut' || k === 'dsgut_rel';
          const tol = isTemp ? 0.15 : 0;
          if (Math.abs(actual - expected) > tol) {
            allMatch = false;
            break;
          }
        }

        setParams(verifiedParams);
        setBaselineParams(verifiedParams);
        if (allMatch && writeRes.verified !== false) {
          esp32WifiService.applyEepromCurveForNode(effectiveRemoteNode, verifyRes.regs);
          setRemoteExecPhase('verified');
          setRemoteExecMsg(tRemote.verifiedOk);
          setStatusMsg(tRemote.verifiedOk);
        } else {
          setRemoteExecPhase('mismatch');
          setRemoteExecMsg(tRemote.verifyMismatch);
        }
      } catch (e: any) {
        const msg = e?.message || String(e);
        setRemoteExecPhase('error');
        setRemoteExecMsg(tRemote.writeErrorPrefix + msg);
        setErrorMsg(tRemote.writeErrorPrefix + msg);
      } finally {
        mqttCloudService.disconnectControl({ manual: false });
        setIsSaving(false);
      }
      return;
    }

    try {
      setIsSaving(true);
      await bleManager.saveParameters(params);
      const snap = { ...bleManager.parameters };
      setParams(snap);
      setBaselineParams(snap);
      setShowConfirmModal(false);
      setStatusMsg(t.writeSuccess);
      setTimeout(() => setStatusMsg(''), 4000);
    } catch (e: any) {
      setErrorMsg(t.writeError + (e.message || e));
    } finally {
      setIsSaving(false);
    }
  };

  const handleExportJSON = () => {
    const dateStr = new Date().toISOString().slice(0, 10);
    const activeNode = cloudNodes.find((n) => n.id === effectiveRemoteNode);
    const backup = {
      version: '1.0',
      timestamp: new Date().toISOString(),
      bmsName: activeNode?.bmsName || bleManager.bmsData.hardwareName || 'JBD BMS',
      nodeId: isMqttCloud ? effectiveRemoteNode : esp32WifiService.selectedNodeId || 1,
      chemistry: resolvedChem.isUnknown ? params.chemistry : resolvedChem.label,
      cellCount: params.cell_cnt || params.cellCount || 0,
      regs: {
        covpMv: params.covp,
        cuvpMv: params.cuvp,
        chgOt: params.chgot,
        dsgOt: params.dsgot,
        ...EEPROM_NUMERIC_KEYS.reduce<Record<string, number>>((acc, key) => {
          const val = Number((params as any)[key]);
          if (Number.isFinite(val)) acc[key] = val;
          return acc;
        }, {}),
      },
    };
    const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(backup, null, 2));
    const downloadAnchor = document.createElement('a');
    downloadAnchor.setAttribute('href', dataStr);
    downloadAnchor.setAttribute('download', `bms-eeprom-backup-${dateStr}.json`);
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
  };

  const applyImportedRegs = (regs: Partial<BmsParameters>) => {
    setParams((prev) => ({ ...prev, ...regs }));
    setErrorMsg('');
    setStatusMsg(t.importSuccess);
    setTimeout(() => setStatusMsg(''), 4500);
  };

  const handleImportJSON = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const parsed = JSON.parse(event.target?.result as string);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          throw new Error('Invalid JSON root');
        }
        const rawRegs =
          parsed.regs && typeof parsed.regs === 'object' && !Array.isArray(parsed.regs)
            ? parsed.regs
            : parsed;
        const cleanRegs: Partial<BmsParameters> = {};
        let foundAny = false;
        for (const key of EEPROM_NUMERIC_KEYS) {
          if (typeof rawRegs[key] === 'number' && Number.isFinite(rawRegs[key])) {
            (cleanRegs as any)[key] = rawRegs[key];
            foundAny = true;
          }
        }
        if (typeof rawRegs.covpMv === 'number' && Number.isFinite(rawRegs.covpMv)) {
          cleanRegs.covp = rawRegs.covpMv;
          foundAny = true;
        }
        if (typeof rawRegs.cuvpMv === 'number' && Number.isFinite(rawRegs.cuvpMv)) {
          cleanRegs.cuvp = rawRegs.cuvpMv;
          foundAny = true;
        }
        if (typeof rawRegs.chgOt === 'number' && Number.isFinite(rawRegs.chgOt)) {
          cleanRegs.chgot = rawRegs.chgOt;
          foundAny = true;
        }
        if (typeof rawRegs.dsgOt === 'number' && Number.isFinite(rawRegs.dsgOt)) {
          cleanRegs.dsgot = rawRegs.dsgOt;
          foundAny = true;
        }
        if (!foundAny) {
          throw new Error('No valid EEPROM fields found');
        }

        const fileChem = typeof parsed.chemistry === 'string' ? parsed.chemistry : undefined;
        const fileCells = Number(parsed.cellCount || rawRegs.cell_cnt || 0);
        const curChem = resolvedChem.isUnknown ? undefined : resolvedChem.label;
        const curCells = params.cell_cnt || params.cellCount || 0;
        const chemMismatch = Boolean(fileChem && curChem && fileChem !== curChem && fileChem !== 'unknown' && fileChem !== 'Custom');
        const cellsMismatch = Boolean(fileCells > 0 && curCells > 0 && fileCells !== curCells);

        if (chemMismatch || cellsMismatch) {
          const infoParts: string[] = [];
          if (fileChem) infoParts.push(fileChem);
          if (fileCells > 0) infoParts.push(`${fileCells}S`);
          setPendingImport({ regs: cleanRegs, info: infoParts.join(' · ') });
          return;
        }

        applyImportedRegs(cleanRegs);
      } catch {
        setErrorMsg(t.importError);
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

  const modeLabel = isEspWifi
    ? `ESP32 Wi-Fi (${esp32WifiService.status.activeIp})`
    : isBle
    ? t.directBle
    : isMqttCloud
    ? `MQTT Cloud (${mqttCloudService.selectedHubId || 'EMQX'})`
    : bleManager.isSimulationMode
    ? t.demoSim
    : t.disconnected;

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
            <h3 className="text-base font-bold text-white flex flex-wrap items-center gap-2">
              <Settings className="w-5 h-5 text-cyan-400" />
              <span>{t.title}</span>
              {isMqttCloud ? (
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-500/15 border border-amber-500/40 text-amber-300">
                  {tRemote.remoteAccessBadge}
                </span>
              ) : isLocalAccess ? (
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/15 border border-emerald-500/40 text-emerald-300">
                  {tRemote.localAccessBadge}
                </span>
              ) : null}
              <InfoTip term="eeprom" />
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              {t.channelMode} <span className="text-cyan-400 font-mono">{modeLabel}</span> · {t.factoryModeSuffix}
            </p>
            {isMqttCloud && cloudNodes.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 mt-2">
                <label className="text-[11px] text-slate-400 font-semibold">
                  {tRemote.targetBatteryLabel}
                </label>
                <select
                  value={effectiveRemoteNode}
                  onChange={(e) => setRemoteNodeId(Number(e.target.value))}
                  className="bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1 text-xs font-mono text-white focus:border-cyan-500 focus:outline-none"
                >
                  {cloudNodes.map((n) => (
                    <option key={n.id} value={n.id}>
                      #{n.id} {n.bmsName || n.name || (n.id === 1 ? 'Hub' : `Node ${n.id}`)} ({n.online ? (uk ? 'онлайн' : 'online') : (uk ? 'офлайн' : 'offline')})
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={handleReadFromBms}
              disabled={isReading || isSaving}
              className="px-3 py-2 rounded-xl text-xs font-semibold bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-200 border border-slate-700 flex items-center space-x-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isReading ? 'animate-spin' : ''}`} />
              <span>{isReading ? t.reading : t.readBtn}</span>
            </button>

            <label className="px-3 py-2 rounded-xl text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 flex items-center space-x-1.5 cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              <span>{tRemote.importSettingsBtn}</span>
              <input type="file" accept=".json" onChange={handleImportJSON} className="hidden" />
            </label>

            <button
              onClick={handleExportJSON}
              className="px-3 py-2 rounded-xl text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 flex items-center space-x-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{tRemote.exportSettingsBtn}</span>
            </button>

            <button
              type="button"
              onClick={handleRestoreDefaults}
              className="min-h-[44px] px-3 py-2 rounded-xl text-xs font-semibold bg-amber-600/20 hover:bg-amber-600/30 text-amber-300 border border-amber-500/40 flex items-center space-x-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{uk ? 'Повернути заводські значення' : 'Restore factory defaults'}</span>
            </button>

            <button
              id="btn-save-params"
              onClick={() => {
                setErrorMsg('');
                setRiskAck(false);
                setRemoteAdminPass('');
                setShowRemotePass(false);
                setRemoteExecPhase('idle');
                setRemoteExecMsg('');
                setShowConfirmModal(true);
              }}
              disabled={isSaving}
              className="min-h-[44px] px-4 py-2 rounded-xl text-xs font-bold bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white flex items-center space-x-2 shadow-lg shadow-cyan-900/40 cursor-pointer"
            >
              <Save className="w-4 h-4" />
              <span>{t.writeBtn}</span>
            </button>
          </div>
        </div>

        {/* Live Remote Execution Banner */}
        {remoteExecPhase !== 'idle' && (
          <div
            className={`p-3 rounded-xl text-xs font-medium flex items-center space-x-2 border ${
              remoteExecPhase === 'verified'
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                : remoteExecPhase === 'mismatch'
                ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                : remoteExecPhase === 'error'
                ? 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                : 'bg-cyan-500/15 border-cyan-500/40 text-cyan-200'
            }`}
          >
            {(remoteExecPhase === 'sending' || remoteExecPhase === 'verifying') && (
              <RefreshCw className="w-4 h-4 animate-spin shrink-0" />
            )}
            {remoteExecPhase === 'verified' && <CheckCircle className="w-4 h-4 shrink-0" />}
            {remoteExecPhase === 'mismatch' && <AlertTriangle className="w-4 h-4 shrink-0" />}
            {remoteExecPhase === 'error' && <ShieldAlert className="w-4 h-4 shrink-0" />}
            <span>{remoteExecMsg}</span>
          </div>
        )}

        {statusMsg && remoteExecPhase === 'idle' && (
          <div className="bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 p-3 rounded-xl text-xs flex items-center space-x-2">
            <CheckCircle className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{statusMsg}</span>
          </div>
        )}

        {errorMsg && remoteExecPhase !== 'error' && (
          <div className="bg-rose-500/15 border border-rose-500/30 text-rose-300 p-3 rounded-xl text-xs flex items-center space-x-2">
            <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Safe Template Dropdown */}
        <div className="flex flex-wrap items-center gap-3 pb-3 border-b border-slate-800/70">
          <label htmlFor="eeprom-safe-template" className="text-xs font-semibold text-slate-200">
            {tRemote.templateLabel}
          </label>
          <select
            id="eeprom-safe-template"
            value={selectedTemplateId}
            onChange={(e) => handleSelectTemplate(e.target.value)}
            className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-1.5 text-xs font-medium text-white focus:border-cyan-500 focus:outline-none min-w-[200px]"
          >
            <option value="">{tRemote.templatePlaceholder}</option>
            {SAFE_EEPROM_TEMPLATES.map((tpl) => (
              <option key={tpl.id} value={tpl.id}>
                {tpl.label} — COVP {tpl.covp} / CUVP {tpl.cuvp} mV
              </option>
            ))}
          </select>
          <span className="text-[11px] text-slate-400">
            {uk
              ? 'Заповнює форму безпечними значеннями (автоматичний запис вимкнено).'
              : 'Fills the form with safe values (auto-write is disabled).'}
          </span>
        </div>

        {/* Quick Chemistry Presets Selector */}
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <div className="flex flex-wrap items-center gap-2">
              <label className="text-xs font-semibold text-slate-300 block">
                {t.presetsLabel}
              </label>
              {resolvedChem.isUnknown ? (
                <span className="px-2 py-0.5 rounded-lg text-[11px] font-medium bg-amber-500/10 border border-amber-500/30 text-amber-300">
                  {uk
                    ? 'Хімія: невизначена · Прочитайте EEPROM або виберіть тип вручну'
                    : 'Chemistry: unknown · Read EEPROM or choose manually'}
                </span>
              ) : (
                <span className="px-2 py-0.5 rounded-lg text-[11px] font-medium bg-cyan-500/10 border border-cyan-500/30 text-cyan-300">
                  {uk ? 'Хімія:' : 'Chemistry:'} <strong>{resolvedChem.label}</strong>{' '}
                  <span className="text-slate-400">({getChemSourceLabel(resolvedChem.source, lang)})</span>
                </span>
              )}
            </div>
            {manualChemOverride && (
              <button
                type="button"
                onClick={handleClearManualChem}
                className="text-[11px] font-medium text-cyan-400 hover:text-cyan-300 underline cursor-pointer"
              >
                {uk ? 'Авто (з EEPROM)' : 'Auto (from EEPROM)'}
              </button>
            )}
          </div>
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
          { id: 'errors', label: t.tabs.errors, icon: AlertTriangle },
          { id: 'capacity', label: t.tabs.capacity, icon: BatteryCharging },
          { id: 'cell', label: t.tabs.cell, icon: Cpu },
          { id: 'pack', label: t.tabs.pack, icon: Zap },
          { id: 'temp', label: t.tabs.temp, icon: Thermometer },
          { id: 'config', label: t.tabs.config, icon: Sliders },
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
                {t.errorsHeader}
              </h4>
              <span className="text-[10px] font-mono text-slate-500 bg-slate-950 px-2 py-0.5 rounded border border-slate-800">
                {t.errorsRegBadge}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {ERROR_COUNTER_KEYS.map((key) => {
                const count = errCounts?.[key] ?? 0;
                return (
                  <div
                    key={key}
                    className={`rounded-xl p-3.5 border flex items-center justify-between ${
                      count > 0
                        ? 'bg-amber-500/10 border-amber-500/30'
                        : 'bg-slate-950/70 border-slate-800'
                    }`}
                  >
                    <span className="text-xs text-slate-300 pr-2">{t.errorLabels[key]}</span>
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
                {t.factoryHeader}
              </h4>
              <span className="text-[10px] font-mono text-slate-500 bg-slate-950 px-2 py-0.5 rounded border border-slate-800">
                {t.factoryRegBadge}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs text-slate-400">{t.mfgDate}</label>
                  <span className="text-[10px] font-mono text-slate-500">0x15</span>
                </div>
                <input
                  type="text"
                  readOnly
                  value={formatMfgDate(params.mfg_date)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm font-mono text-slate-300"
                />
              </div>
              {numInput(t.serialNum, '0x16', params.serial_num, () => {}, 'ID', '1', true)}
              {numInput(t.cycleCount, '0x17', params.cycle_cnt, (v) => handleChange('cycle_cnt', Math.round(v)), t.cyclesUnit)}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: Capacity & 11-point SoC Curve */}
      {activeTab === 'capacity' && (
        <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-6 shadow-xl space-y-5">
          <div className="flex items-center justify-between border-b border-slate-800 pb-2">
            <h4 className="text-sm font-bold text-cyan-400 uppercase tracking-wider">
              {t.capacityHeader}
            </h4>
            <span className="text-[10px] font-mono text-slate-500 bg-slate-950 px-2 py-0.5 rounded border border-slate-800">
              {t.capacityRegBadge}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {numInput(
              t.designCap,
              '0x10',
              Math.round((params.design_cap / 100) * 100) / 100,
              (v) => handleChange('design_cap', Math.round(v * 100)),
              t.ahUnit,
              '0.1'
            )}
            {numInput(
              t.cycleCap,
              '0x11',
              Math.round((params.cycle_cap / 100) * 100) / 100,
              (v) => handleChange('cycle_cap', Math.round(v * 100)),
              t.ahUnit,
              '0.1'
            )}
            {numInput(
              t.dsgRate,
              '0x14',
              Math.round((params.dsg_rate / 10) * 10) / 10,
              (v) => handleChange('dsg_rate', Math.round(v * 10)),
              '%',
              '0.1'
            )}
            {numInput(
              t.fullVoltage,
              '0x12',
              params.full_voltage,
              (v) => handleChange('full_voltage', Math.round(v)),
              t.mvUnit
            )}
            {numInput(
              t.endVoltage,
              '0x13',
              params.end_of_voltage,
              (v) => handleChange('end_of_voltage', Math.round(v)),
              t.mvUnit
            )}
          </div>

          <div className="pt-2 border-t border-slate-800">
            <h5 className="text-xs font-semibold text-slate-300 mb-3">
              {t.socCurveTitle}
            </h5>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              {numInput('100% SoC', '0x47', params.cap_100, (v) => handleChange('cap_100', Math.round(v)), t.mvUnit)}
              {numInput('90% SoC', '0x42', params.cap_90, (v) => handleChange('cap_90', Math.round(v)), t.mvUnit)}
              {numInput('80% SoC', '0x32', params.cap_80, (v) => handleChange('cap_80', Math.round(v)), t.mvUnit)}
              {numInput('70% SoC', '0x43', params.cap_70, (v) => handleChange('cap_70', Math.round(v)), t.mvUnit)}
              {numInput('60% SoC', '0x33', params.cap_60, (v) => handleChange('cap_60', Math.round(v)), t.mvUnit)}
              {numInput('50% SoC', '0x44', params.cap_50, (v) => handleChange('cap_50', Math.round(v)), t.mvUnit)}
              {numInput('40% SoC', '0x34', params.cap_40, (v) => handleChange('cap_40', Math.round(v)), t.mvUnit)}
              {numInput('30% SoC', '0x45', params.cap_30, (v) => handleChange('cap_30', Math.round(v)), t.mvUnit)}
              {numInput('20% SoC', '0x35', params.cap_20, (v) => handleChange('cap_20', Math.round(v)), t.mvUnit)}
              {numInput('10% SoC', '0x46', params.cap_10, (v) => handleChange('cap_10', Math.round(v)), t.mvUnit)}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: Cell Protections & 2nd HW Level */}
      {activeTab === 'cell' && (
        <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-6 shadow-xl space-y-5">
          <div className="flex items-center justify-between border-b border-slate-800 pb-2">
            <h4 className="text-sm font-bold text-cyan-400 uppercase tracking-wider">
              {t.cellHeader}
            </h4>
            <span className="text-[10px] font-mono text-slate-500 bg-slate-950 px-2 py-0.5 rounded border border-slate-800">
              {t.cellRegBadge}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {numInput(t.covp, '0x24', params.covp, (v) => handleChange('covp', Math.round(v)), t.mvUnit)}
            {numInput(t.covpRel, '0x25', params.covp_rel, (v) => handleChange('covp_rel', Math.round(v)), t.mvUnit)}
            {numInput(t.covpDelay, '0x3D Hi', params.covp_delay, (v) => handleChange('covp_delay', Math.round(v)), t.secUnit)}

            {numInput(t.cuvp, '0x26', params.cuvp, (v) => handleChange('cuvp', Math.round(v)), t.mvUnit)}
            {numInput(t.cuvpRel, '0x27', params.cuvp_rel, (v) => handleChange('cuvp_rel', Math.round(v)), t.mvUnit)}
            {numInput(t.cuvpDelay, '0x3D Lo', params.cuvp_delay, (v) => handleChange('cuvp_delay', Math.round(v)), t.secUnit)}
          </div>

          <div className="pt-2 border-t border-slate-800">
            <h5 className="text-xs font-semibold text-slate-300 mb-3">
              {t.hw2Title}
            </h5>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              {numInput(t.covpHigh, '0x36', params.covp_high, (v) => handleChange('covp_high', Math.round(v)), 'raw')}
              {numInput(t.cuvpHigh, '0x37', params.cuvp_high, (v) => handleChange('cuvp_high', Math.round(v)), 'raw')}
              {numInput(t.hw2Delay, '0x39', params.cxvp_high_delay_sc_rel, (v) => handleChange('cxvp_high_delay_sc_rel', Math.round(v)), 'raw')}
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: Pack Voltage, Current Limits & Short Circuit */}
      {activeTab === 'pack' && (
        <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-6 shadow-xl space-y-5">
          <div className="flex items-center justify-between border-b border-slate-800 pb-2">
            <h4 className="text-sm font-bold text-cyan-400 uppercase tracking-wider">
              {t.packHeader}
            </h4>
            <span className="text-[10px] font-mono text-slate-500 bg-slate-950 px-2 py-0.5 rounded border border-slate-800">
              {t.packRegBadge}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {numInput(
              t.povp,
              '0x20',
              Math.round((params.povp / 100) * 100) / 100,
              (v) => handleChange('povp', Math.round(v * 100)),
              t.voltUnit,
              '0.1'
            )}
            {numInput(
              t.povpRel,
              '0x21',
              Math.round((params.povp_rel / 100) * 100) / 100,
              (v) => handleChange('povp_rel', Math.round(v * 100)),
              t.voltUnit,
              '0.1'
            )}
            {numInput(t.povpDelay, '0x3C Hi', params.povp_delay, (v) => handleChange('povp_delay', Math.round(v)), t.secUnit)}

            {numInput(
              t.puvp,
              '0x22',
              Math.round((params.puvp / 100) * 100) / 100,
              (v) => handleChange('puvp', Math.round(v * 100)),
              t.voltUnit,
              '0.1'
            )}
            {numInput(
              t.puvpRel,
              '0x23',
              Math.round((params.puvp_rel / 100) * 100) / 100,
              (v) => handleChange('puvp_rel', Math.round(v * 100)),
              t.voltUnit,
              '0.1'
            )}
            {numInput(t.puvpDelay, '0x3C Lo', params.puvp_delay, (v) => handleChange('puvp_delay', Math.round(v)), t.secUnit)}
          </div>

          <div className="pt-2 border-t border-slate-800 grid grid-cols-1 sm:grid-cols-3 gap-4">
            {numInput(
              t.chgoc,
              '0x28',
              Math.round((params.chgoc / 100) * 100) / 100,
              (v) => handleChange('chgoc', Math.round(v * 100)),
              t.ampUnit,
              '0.1'
            )}
            {numInput(t.chgocDelay, '0x3E Hi', params.chgoc_delay, (v) => handleChange('chgoc_delay', Math.round(v)), t.secUnit)}
            {numInput(t.chgocRel, '0x3E Lo', params.chgoc_rel, (v) => handleChange('chgoc_rel', Math.round(v)), t.secUnit)}

            {numInput(
              t.dsgoc,
              '0x29',
              Math.round((params.dsgoc / 100) * 100) / 100,
              (v) => handleChange('dsgoc', Math.round(v * 100)),
              t.ampUnit,
              '0.1'
            )}
            {numInput(t.dsgocDelay, '0x3F Hi', params.dsgoc_delay, (v) => handleChange('dsgoc_delay', Math.round(v)), t.secUnit)}
            {numInput(t.dsgocRel, '0x3F Lo', params.dsgoc_rel, (v) => handleChange('dsgoc_rel', Math.round(v)), t.secUnit)}
          </div>

          <div className="pt-2 border-t border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-4">
            {numInput(t.scDsgoc2, '0x38', params.sc_dsgoc2, (v) => handleChange('sc_dsgoc2', Math.round(v)), 'raw')}
            {numInput(
              t.shuntRes,
              '0x2C',
              Math.round((params.shunt_res / 10) * 10) / 10,
              (v) => handleChange('shunt_res', Math.round(v * 10)),
              t.mohmUnit,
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
              {t.tempHeader}
            </h4>
            <span className="text-[10px] font-mono text-slate-500 bg-slate-950 px-2 py-0.5 rounded border border-slate-800">
              {t.tempRegBadge}
            </span>
          </div>

          {/* Live NTC sensor diagnostics */}
          {ntcTemps.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {ntcTemps.map((tempVal, i) => {
                const isOpen = tempVal <= -900;
                const isShort = tempVal <= -800 && tempVal > -900;
                return (
                  <div
                    key={i}
                    className={`rounded-xl p-3 border text-xs ${
                      isOpen || isShort
                        ? 'bg-rose-500/10 border-rose-500/40 text-rose-300'
                        : 'bg-slate-950/70 border-slate-800 text-slate-300'
                    }`}
                  >
                    <div className="text-[10px] text-slate-400">NTC{i + 1} {t.ntcCurrentSuffix}</div>
                    <div className="font-mono font-bold text-sm mt-0.5">
                      {isOpen ? t.ntcOpen : isShort ? t.ntcShort : `${tempVal.toFixed(1)} °C`}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {numInput(t.chgot, '0x18', params.chgot, (v) => handleChange('chgot', v), t.degUnit, '0.5')}
            {numInput(t.chgotRel, '0x19', params.chgot_rel, (v) => handleChange('chgot_rel', v), t.degUnit, '0.5')}
            {numInput(t.chgotDelay, '0x3A Hi', params.chgot_delay, (v) => handleChange('chgot_delay', Math.round(v)), t.secUnit)}

            {numInput(t.chgut, '0x1A', params.chgut, (v) => handleChange('chgut', v), t.degUnit, '0.5')}
            {numInput(t.chgutRel, '0x1B', params.chgut_rel, (v) => handleChange('chgut_rel', v), t.degUnit, '0.5')}
            {numInput(t.chgutDelay, '0x3A Lo', params.chgut_delay, (v) => handleChange('chgut_delay', Math.round(v)), t.secUnit)}

            {numInput(t.dsgot, '0x1C', params.dsgot, (v) => handleChange('dsgot', v), t.degUnit, '0.5')}
            {numInput(t.dsgotRel, '0x1D', params.dsgot_rel, (v) => handleChange('dsgot_rel', v), t.degUnit, '0.5')}
            {numInput(t.dsgotDelay, '0x3B Hi', params.dsgot_delay, (v) => handleChange('dsgot_delay', Math.round(v)), t.secUnit)}

            {numInput(t.dsgut, '0x1E', params.dsgut, (v) => handleChange('dsgut', v), t.degUnit, '0.5')}
            {numInput(t.dsgutRel, '0x1F', params.dsgut_rel, (v) => handleChange('dsgut_rel', v), t.degUnit, '0.5')}
            {numInput(t.dsgutDelay, '0x3B Lo', params.dsgut_delay, (v) => handleChange('dsgut_delay', Math.round(v)), t.secUnit)}
          </div>
        </div>
      )}

      {/* TAB 6: Balancer, Hardware Config & NTC */}
      {activeTab === 'config' && (
        <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-6 shadow-xl space-y-5">
          <div className="flex items-center justify-between border-b border-slate-800 pb-2">
            <h4 className="text-sm font-bold text-cyan-400 uppercase tracking-wider">
              {t.configHeader}
            </h4>
            <span className="text-[10px] font-mono text-slate-500 bg-slate-950 px-2 py-0.5 rounded border border-slate-800">
              {t.configRegBadge}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {numInput(t.balStart, '0x2A', params.bal_start, (v) => handleChange('bal_start', Math.round(v)), t.mvUnit)}
            {numInput(t.balWindow, '0x2B', params.bal_window, (v) => handleChange('bal_window', Math.round(v)), t.mvUnit)}
            {numInput(t.cellCount, '0x2F', params.cell_cnt, (v) => handleChange('cell_cnt', Math.round(v)), 'S')}
            {numInput(t.fetCtrl, '0x30', params.fet_ctrl, (v) => handleChange('fet_ctrl', Math.round(v)), t.secUnit)}
            {numInput(t.ledTimer, '0x31', params.led_timer, (v) => handleChange('led_timer', Math.round(v)), t.secUnit)}
          </div>

          {/* func_config (0x2D) checkboxes */}
          <div className="pt-3 border-t border-slate-800 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-300">{t.funcConfigTitle}</span>
              <span className="text-[10px] font-mono text-cyan-400">0x{(params.func_config || 0).toString(16).toUpperCase().padStart(2, '0')}</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {FUNC_CONFIG_KEYS.map((f) => {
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
                    <span>{t.funcBits[f.key]}</span>
                  </label>
                );
              })}
            </div>
          </div>

          {/* ntc_config (0x2E) checkboxes */}
          <div className="pt-3 border-t border-slate-800 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-300">{t.ntcConfigTitle}</span>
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

      {/* Import Battery Type Mismatch Confirmation Modal */}
      {pendingImport && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-slate-900 border border-amber-500/50 rounded-2xl max-w-md w-full p-5 shadow-2xl space-y-4">
            <div className="flex items-center space-x-3 text-amber-400">
              <AlertTriangle className="w-6 h-6 shrink-0" />
              <h3 className="font-bold text-base text-white">
                {uk ? 'Невідповідність типу батареї' : 'Battery type mismatch'}
              </h3>
            </div>
            <p className="text-xs text-amber-200 leading-relaxed">
              {tRemote.importTypeMismatch}
            </p>
            <div className="rounded-xl bg-slate-950 border border-slate-800 p-3 text-xs font-mono text-slate-300">
              {uk ? 'Файл:' : 'File:'} <span className="text-amber-300">{pendingImport.info}</span>
              <br />
              {uk ? 'Поточна батарея:' : 'Current battery:'}{' '}
              <span className="text-cyan-300">
                {resolvedChem.isUnknown ? (uk ? 'невідомо' : 'unknown') : resolvedChem.label} · {params.cell_cnt || params.cellCount}S
              </span>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingImport(null)}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-slate-800 text-slate-200 hover:bg-slate-700 cursor-pointer"
              >
                {t.cancelBtn}
              </button>
              <button
                type="button"
                onClick={() => {
                  applyImportedRegs(pendingImport.regs);
                  setPendingImport(null);
                }}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-amber-600 hover:bg-amber-500 text-white cursor-pointer"
              >
                {uk ? 'Продовжити' : 'Continue'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modal with before -> after diff, remote warning, in-memory admin password & risk ack */}
      {showConfirmModal && (() => {
        const orig = isMqttCloud ? baselineParams : bleManager.parameters;
        const diffFields: { key: keyof BmsParameters; label: string; unit: string }[] = [
          { key: 'design_cap', label: t.designCap, unit: '×10 mAh' },
          { key: 'cycle_cap', label: t.cycleCap, unit: '×10 mAh' },
          { key: 'cell_cnt', label: t.cellCount, unit: 'S' },
          { key: 'covp', label: t.covp, unit: 'mV' },
          { key: 'covp_rel', label: t.covpRel, unit: 'mV' },
          { key: 'cuvp', label: t.cuvp, unit: 'mV' },
          { key: 'cuvp_rel', label: t.cuvpRel, unit: 'mV' },
          { key: 'povp', label: t.povp, unit: '×10 mV' },
          { key: 'povp_rel', label: t.povpRel, unit: '×10 mV' },
          { key: 'puvp', label: t.puvp, unit: '×10 mV' },
          { key: 'puvp_rel', label: t.puvpRel, unit: '×10 mV' },
          { key: 'chgoc', label: t.chgoc, unit: '×10 mA' },
          { key: 'dsgoc', label: t.dsgoc, unit: '×10 mA' },
          { key: 'chgot', label: t.chgot, unit: '°C' },
          { key: 'chgot_rel', label: t.chgotRel, unit: '°C' },
          { key: 'chgut', label: t.chgut, unit: '°C' },
          { key: 'chgut_rel', label: t.chgutRel, unit: '°C' },
          { key: 'dsgot', label: t.dsgot, unit: '°C' },
          { key: 'dsgot_rel', label: t.dsgotRel, unit: '°C' },
          { key: 'dsgut', label: t.dsgut, unit: '°C' },
          { key: 'dsgut_rel', label: t.dsgutRel, unit: '°C' },
          { key: 'bal_start', label: t.balStart, unit: 'mV' },
          { key: 'bal_window', label: t.balWindow, unit: 'mV' },
          { key: 'cycle_cnt', label: t.cycleCount, unit: '' },
          { key: 'func_config', label: t.funcConfigTitle, unit: 'bitmask' },
          { key: 'ntc_config', label: t.ntcConfigTitle, unit: 'bitmask' },
        ];
        const labeledKeys = new Set(diffFields.map((f) => f.key));
        const extraDiffs = EEPROM_NUMERIC_KEYS.filter(
          (k) => !labeledKeys.has(k) && orig[k] !== params[k]
        ).map((k) => ({ key: k, label: String(k), unit: '' }));
        const diffs = [
          ...diffFields.filter((f) => orig[f.key] !== params[f.key]),
          ...extraDiffs,
        ];
        const needsPassword = isMqttCloud && !isCtrlConn;
        const canAckRisk = !needsPassword || remoteAdminPass.length > 0;
        const canConfirmWrite = isMqttCloud
          ? !isSaving && mqttCloudService.allowEeprom && diffs.length > 0 && canAckRisk && riskAck
          : !isSaving;

        return (
          <div
            className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
            aria-label={isMqttCloud ? tRemote.remoteWriteTitle : t.confirmTitle}
          >
            <div className="bg-slate-900 border border-slate-700 rounded-2xl max-w-lg w-full p-5 sm:p-6 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto">
              <div className="flex items-center space-x-3 text-amber-400">
                <AlertTriangle className="w-6 h-6 shrink-0" />
                <h3 className="font-bold text-lg text-white">
                  {isMqttCloud ? tRemote.remoteWriteTitle : t.confirmTitle}
                </h3>
              </div>

              <div className="rounded-xl bg-amber-500/10 border border-amber-500/35 p-3 text-xs text-amber-200 leading-relaxed">
                <strong className="block mb-0.5">{uk ? 'Що станеться:' : 'What will happen:'}</strong>
                {isMqttCloud
                  ? tRemote.remoteWriteWarning
                  : uk
                  ? 'Ці налаштування запишуться прямо в постійну пам’ять батареї (EEPROM). Якщо пороги захисту будуть неправильними, батарея може вимикатися завчасно або не захищати комірки.'
                  : 'These settings will be written permanently into the battery controller (EEPROM). Wrong protection limits can cut power early or fail to protect cells.'}
              </div>

              {isMqttCloud && !mqttCloudService.allowEeprom && (
                <div className="rounded-xl bg-rose-500/10 border border-rose-500/40 p-3 text-xs text-rose-300 flex items-center gap-2">
                  <Lock className="w-4 h-4 shrink-0" />
                  <span>
                    {uk
                      ? 'На хабі вимкнено «Дозволити віддалений запис в EEPROM BMS». Спочатку увімкніть його локально на платі.'
                      : 'Remote EEPROM write is disabled on the Hub. Enable it locally on the board first.'}
                  </span>
                </div>
              )}

              {/* Old -> New Diff Table */}
              <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 space-y-2">
                <div className="text-xs font-bold text-slate-200">
                  {isMqttCloud
                    ? `${tRemote.diffColOld} → ${tRemote.diffColNew} (#${effectiveRemoteNode})`
                    : uk
                    ? 'Зміни (було → стало)'
                    : 'Changes (before → after)'}
                </div>
                {diffs.length === 0 ? (
                  <p className="text-xs text-slate-400">
                    {isMqttCloud
                      ? tRemote.diffEmpty
                      : uk
                      ? 'Змін не виявлено — буде перезаписано поточні значення.'
                      : 'No changed fields detected — current values will be rewritten.'}
                  </p>
                ) : (
                  <div className="max-h-48 overflow-y-auto">
                    <table className="w-full text-xs text-left">
                      <thead className="text-[10px] uppercase text-slate-400 border-b border-slate-800">
                        <tr>
                          <th className="py-1.5 pr-2">{tRemote.diffColParam}</th>
                          <th className="py-1.5 px-2 text-right">{tRemote.diffColOld}</th>
                          <th className="py-1.5 pl-2 text-right">{tRemote.diffColNew}</th>
                        </tr>
                      </thead>
                      <tbody className="font-mono divide-y divide-slate-800/70">
                        {diffs.map((d) => (
                          <tr key={String(d.key)} className="bg-yellow-500/10">
                            <td className="py-1.5 px-1.5 font-sans text-slate-200">{d.label}</td>
                            <td className="py-1.5 px-2 text-right text-slate-400">{String(orig[d.key] ?? '—')}</td>
                            <td className="py-1.5 px-1.5 text-right text-amber-300 font-bold">
                              {String(params[d.key] ?? '—')} {d.unit}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Remote Admin Password (in-memory only) */}
              {needsPassword && (
                <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 space-y-2.5">
                  <div className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                    <Lock className="w-3.5 h-3.5 text-amber-400" />
                    <span>{tRemote.adminPasswordLabel}</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={remoteAdminUser}
                      onChange={(e) => setRemoteAdminUser(e.target.value)}
                      autoComplete="username"
                      disabled={isSaving}
                      placeholder="admin_user"
                      className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs font-mono text-white focus:border-amber-500 focus:outline-none"
                    />
                    <div className="relative">
                      <input
                        type={showRemotePass ? 'text' : 'password'}
                        value={remoteAdminPass}
                        onChange={(e) => {
                          setRemoteAdminPass(e.target.value);
                          if (!e.target.value) setRiskAck(false);
                        }}
                        autoComplete="current-password"
                        disabled={isSaving}
                        placeholder={tRemote.adminPasswordPlaceholder}
                        className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 pr-9 text-xs font-mono text-white focus:border-amber-500 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowRemotePass((v) => !v)}
                        className="absolute right-2.5 top-2.5 text-slate-400 hover:text-white cursor-pointer"
                        aria-label={uk ? 'Показати пароль' : 'Toggle password'}
                      >
                        {showRemotePass ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>
                  <p className="text-[11px] text-slate-400">{tRemote.adminPasswordHint}</p>
                </div>
              )}

              {/* Risk Acknowledgement Checkbox */}
              {isMqttCloud && (
                <label
                  className={`flex items-center gap-2.5 p-2.5 rounded-xl border text-xs select-none ${
                    canAckRisk
                      ? 'border-amber-500/40 bg-amber-500/10 text-amber-200 cursor-pointer'
                      : 'border-slate-800 bg-slate-950/50 text-slate-500 cursor-not-allowed'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={riskAck}
                    disabled={!canAckRisk || isSaving}
                    onChange={(e) => setRiskAck(e.target.checked)}
                    className="w-4 h-4 accent-amber-500 rounded"
                  />
                  <span className="font-semibold">{tRemote.riskAckCheckbox}</span>
                </label>
              )}

              {errorMsg && (
                <div className="text-xs text-rose-300 flex items-center space-x-1.5 bg-rose-500/10 border border-rose-500/30 p-2.5 rounded-xl">
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <div className="flex flex-wrap justify-between gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    handleRestoreDefaults();
                    closeConfirmModal();
                  }}
                  disabled={isSaving}
                  className="min-h-[44px] px-3 py-2 rounded-xl text-xs font-semibold border border-amber-500/40 text-amber-300 hover:bg-amber-500/10 cursor-pointer"
                >
                  {uk ? 'Заводські' : 'Defaults'}
                </button>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={closeConfirmModal}
                    disabled={isSaving}
                    className="min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold bg-slate-800 text-slate-200 hover:bg-slate-700 cursor-pointer"
                  >
                    {t.cancelBtn}
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmWrite}
                    disabled={!canConfirmWrite}
                    className="min-h-[44px] px-5 py-2 rounded-xl text-xs font-bold bg-cyan-600 hover:bg-cyan-500 disabled:opacity-45 disabled:cursor-not-allowed text-white flex items-center space-x-1.5 cursor-pointer"
                  >
                    {isSaving && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                    <span>{isSaving ? t.writingBtn : t.confirmWriteBtn}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
