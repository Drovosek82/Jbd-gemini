import React, { useState, useEffect, useMemo } from 'react';
import {
  ShieldAlert,
  Lock,
  Unlock,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Sliders,
  Power,
  Eye,
  EyeOff,
  History,
  Trash2,
} from 'lucide-react';
import { DEFAULT_MQTT_ADMIN_USER, mqttCloudService, MqttCommandResult } from '../lib/mqttCloudService';
import {
  esp32WifiService,
  isNodeVisibleInFleet,
  getBatteryDisplayName,
  getBatterySubtitle,
} from '../lib/esp32WifiService';
import { appSettings } from '../lib/appSettings';
import { currentLimits } from '../lib/currentLimits';
import { langManager, translations } from '../lib/i18n';
import { InfoTip } from './InfoTip';

interface MqttCloudControlPanelProps {
  isDark: boolean;
}

interface EepromFieldDef {
  key: string;
  uk: string;
  en: string;
  unit: string;
  step?: number;
  min?: number;
  max?: number;
}

const EEPROM_FIELDS: EepromFieldDef[] = [
  { key: 'design_cap', uk: 'Номінальна ємність', en: 'Design capacity', unit: '10mAh', min: 100, max: 65000 },
  { key: 'cycle_cap', uk: 'Ємність циклу', en: 'Cycle capacity', unit: '10mAh', min: 100, max: 65000 },
  { key: 'cell_cnt', uk: 'Кількість комірок', en: 'Cell count', unit: 'S', min: 3, max: 32 },
  { key: 'covp', uk: 'COVP (перенапруга комірки)', en: 'COVP (cell over-voltage)', unit: 'mV', min: 2500, max: 4500 },
  { key: 'covp_rel', uk: 'COVP відновлення', en: 'COVP release', unit: 'mV', min: 2500, max: 4500 },
  { key: 'cuvp', uk: 'CUVP (перерозряд комірки)', en: 'CUVP (cell under-voltage)', unit: 'mV', min: 2000, max: 3500 },
  { key: 'cuvp_rel', uk: 'CUVP відновлення', en: 'CUVP release', unit: 'mV', min: 2000, max: 3500 },
  { key: 'povp', uk: 'POVP (перенапруга пака)', en: 'POVP (pack over-voltage)', unit: '10mV', min: 100, max: 65000 },
  { key: 'povp_rel', uk: 'POVP відновлення', en: 'POVP release', unit: '10mV', min: 100, max: 65000 },
  { key: 'puvp', uk: 'PUVP (перерозряд пака)', en: 'PUVP (pack under-voltage)', unit: '10mV', min: 100, max: 65000 },
  { key: 'puvp_rel', uk: 'PUVP відновлення', en: 'PUVP release', unit: '10mV', min: 100, max: 65000 },
  { key: 'chgoc', uk: 'CHGOC (струм заряду)', en: 'CHGOC (charge over-current)', unit: '10mA', min: 100, max: 65000 },
  { key: 'dsgoc', uk: 'DSGOC (струм розряду)', en: 'DSGOC (discharge over-current)', unit: '10mA', min: 100, max: 65000 },
  { key: 'chgot', uk: 'CHGOT (перегрів заряд)', en: 'CHGOT (charge over-temp)', unit: '°C', step: 0.1, min: -40, max: 120 },
  { key: 'chgot_rel', uk: 'CHGOT відновлення', en: 'CHGOT release', unit: '°C', step: 0.1, min: -40, max: 120 },
  { key: 'chgut', uk: 'CHGUT (переохолодж. заряд)', en: 'CHGUT (charge under-temp)', unit: '°C', step: 0.1, min: -40, max: 120 },
  { key: 'chgut_rel', uk: 'CHGUT відновлення', en: 'CHGUT release', unit: '°C', step: 0.1, min: -40, max: 120 },
  { key: 'dsgot', uk: 'DSGOT (перегрів розряд)', en: 'DSGOT (discharge over-temp)', unit: '°C', step: 0.1, min: -40, max: 120 },
  { key: 'dsgot_rel', uk: 'DSGOT відновлення', en: 'DSGOT release', unit: '°C', step: 0.1, min: -40, max: 120 },
  { key: 'dsgut', uk: 'DSGUT (переохолодж. розряд)', en: 'DSGUT (discharge under-temp)', unit: '°C', step: 0.1, min: -40, max: 120 },
  { key: 'dsgut_rel', uk: 'DSGUT відновлення', en: 'DSGUT release', unit: '°C', step: 0.1, min: -40, max: 120 },
  { key: 'bal_start', uk: 'Початок балансування', en: 'Balance start voltage', unit: 'mV', min: 2000, max: 4500 },
  { key: 'bal_window', uk: 'Поріг балансування (ΔV)', en: 'Balance window (ΔV)', unit: 'mV', min: 1, max: 500 },
];

export const MqttCloudControlPanel: React.FC<MqttCloudControlPanelProps> = ({ isDark }) => {
  const [, setTick] = useState(0);

  const prefill = mqttCloudService.getPrefilledControlCredentials();
  // Control credentials — in memory by default; persisted ONLY when user checks "Remember on this device"
  const [ctrlUser, setCtrlUser] = useState(prefill.username || DEFAULT_MQTT_ADMIN_USER);
  const [ctrlPass, setCtrlPass] = useState('');
  const [ctrlRemember, setCtrlRemember] = useState(prefill.remember);
  const [showCtrlPass, setShowCtrlPass] = useState(false);

  const [selectedNode, setSelectedNode] = useState<number>(1);
  const [mosBusy, setMosBusy] = useState(false);
  const [mosResult, setMosResult] = useState<MqttCommandResult | null>(null);

  const [eepromBusy, setEepromBusy] = useState(false);
  const [originalRegs, setOriginalRegs] = useState<Record<string, number> | null>(null);
  const [draftRegs, setDraftRegs] = useState<Record<string, string>>({});
  const [eepromResult, setEepromResult] = useState<MqttCommandResult | null>(null);
  const [confirmDiffOpen, setConfirmDiffOpen] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [panelTab, setPanelTab] = useState<'control' | 'audit'>('control');
  const [auditBusy, setAuditBusy] = useState(false);
  const [auditMsg, setAuditMsg] = useState<string | null>(null);

  useEffect(() => {
    const unsubMqtt = mqttCloudService.subscribe(() => setTick((t) => t + 1));
    const unsubLang = langManager.subscribe(() => setTick((t) => t + 1));
    const unsubWifi = esp32WifiService.subscribe(() => setTick((t) => t + 1));
    const unsubSettings = appSettings.subscribe(() => setTick((t) => t + 1));
    return () => {
      unsubMqtt();
      unsubLang();
      unsubWifi();
      unsubSettings();
    };
  }, []);

  const uk = langManager.lang === 'uk';
  const tAuth = translations[langManager.lang].controlAuth;
  const tRemote = translations[langManager.lang].eepromRemote;
  const cardClass = isDark
    ? 'bg-slate-900/80 border-slate-800 text-slate-100'
    : 'bg-white border-slate-200 text-slate-900 shadow-sm';
  const subtleClass = isDark
    ? 'bg-slate-950/60 border-slate-800 text-slate-200'
    : 'bg-slate-50 border-slate-200 text-slate-800';
  const inputClass = isDark
    ? 'bg-slate-950 border-slate-700 text-slate-100 placeholder-slate-500 focus:border-cyan-500'
    : 'bg-white border-slate-300 text-slate-900 placeholder-slate-400 focus:border-cyan-600';

  const isReaderConn = mqttCloudService.connectionState === 'connected';
  const isCtrlConn = mqttCloudService.ctrlState === 'connected';
  const allowMosfet = mqttCloudService.allowMosfet;
  const allowEeprom = mqttCloudService.allowEeprom;
  const isLegacyMqtt = mqttCloudService.legacyOnlyDetected;
  const isCmdSubBlocked = !isLegacyMqtt && mqttCloudService.isCmdSubBlocked;
  const isCmdBlocked = isLegacyMqtt || isCmdSubBlocked;
  const cmdBlockMessage = isLegacyMqtt
    ? mqttCloudService.getLegacyMqttMessage(uk)
    : isCmdSubBlocked
    ? mqttCloudService.getCmdSubFailedMessage(uk)
    : '';

  const formatCmdError = (err?: string) => {
    if (!err) return '';
    if (
      err === 'legacy_mqtt_format' ||
      err === 'cmd_not_subscribed' ||
      err === 'no_hub_selected' ||
      err === 'hub_version_unknown'
    ) {
      const block = mqttCloudService.getCommandTargetBlockError(uk);
      if (block && block.code === err) return block.message;
      if (err === 'legacy_mqtt_format') return mqttCloudService.getLegacyMqttMessage(uk);
      if (err === 'cmd_not_subscribed') return mqttCloudService.getCmdSubFailedMessage(uk);
      if (err === 'no_hub_selected') {
        return uk
          ? 'Не обрано конкретний хаб. Дочекайтеся появи хаба у списку та виберіть його вгорі.'
          : 'No specific Hub is selected. Wait for a Hub to appear and select it in the header.';
      }
      return uk
        ? 'Версія прошивки обраного хаба ще не відома. Зачекайте оновлення статусу хаба перед відправкою команди.'
        : 'The firmware version of the selected Hub is not known yet. Wait for the Hub status update before sending a command.';
    }
    const map: Record<string, { uk: string; en: string }> = {
      bms_disconnected: {
        uk: 'BMS не підключено до обраного пристрою',
        en: 'BMS is not connected on the selected device',
      },
      factory_mode_failed: {
        uk: 'Не вдалося увійти в сервісний режим BMS',
        en: 'Failed to enter BMS factory mode',
      },
      write_failed_locked: {
        uk: 'Помилка запису EEPROM (можливо, встановлено пароль BMS)',
        en: 'Failed to write EEPROM (password locked?)',
      },
      radio_unavailable: {
        uk: 'Радіо ESP-NOW хаба недоступне або триває сканування каналів',
        en: 'Hub ESP-NOW radio unavailable or channel scan in progress',
      },
      node_offline: {
        uk: 'Вузол офлайн або не прив’язаний до хаба',
        en: 'Node is offline or not bound to this Hub',
      },
      espnow_timeout: {
        uk: 'Таймаут ESP-NOW: вузол не відповів на запит',
        en: 'ESP-NOW timeout: node did not respond',
      },
      pre_read_timeout: {
        uk: 'Таймаут попереднього читання EEPROM перед записом',
        en: 'Timed out reading current EEPROM before write',
      },
      verify_read_failed: {
        uk: 'Дані записано, але не вдалося зчитати EEPROM для перевірки',
        en: 'Written, but verification re-read failed',
      },
      verify_mismatch: {
        uk: 'Після запису значення EEPROM не збігаються з очікуваними',
        en: 'Verification readback did not match written values',
      },
      rate_limited_30s: {
        uk: 'Обмеження частоти запису: зачекайте 30 секунд',
        en: 'Write rate limit: please wait 30 seconds',
      },
      disabled: {
        uk: 'Віддалений запис EEPROM або керування вимкнено в налаштуваннях хаба',
        en: 'Remote EEPROM write or control is disabled on the Hub',
      },
      missing_regs: {
        uk: 'Не передано поля регістрів для запису',
        en: 'Missing EEPROM register payload',
      },
      no_valid_regs: {
        uk: 'Не знайдено жодного коректного регістра для запису',
        en: 'No valid EEPROM registers to write',
      },
      invalid_node: {
        uk: 'Некоректний номер батареї (очікується 1–10)',
        en: 'Invalid battery node ID (expected 1–10)',
      },
      timeout: {
        uk: 'Хаб не відповів на команду вчасно',
        en: 'Hub did not respond to command in time',
      },
      cmd_timeout: {
        uk: 'Хаб не відповів на команду вчасно',
        en: 'Hub did not respond to command in time',
      },
      control_not_connected: {
        uk: 'Не підключено акаунт керування MQTT',
        en: 'MQTT control account is not connected',
      },
    };
    const known = map[err];
    if (known) return uk ? known.uk : known.en;
    return err;
  };

  const knownNodes = esp32WifiService.nodesList.filter((n) => isNodeVisibleInFleet(n, true));
  const nodeInfo = knownNodes.find((n) => n.id === selectedNode) || knownNodes[0];
  const nodeOnline = Boolean(nodeInfo?.online && nodeInfo?.bmsConnected);
  const tCtrl = translations[langManager.lang].fleetHome.controls;
  const nodeFetKnown = Boolean(nodeOnline && nodeInfo?.fetStatus !== undefined && Number.isFinite(nodeInfo.fetStatus));
  const curFet = nodeFetKnown ? nodeInfo!.fetStatus! : 0;
  const curChgOn = (curFet & 1) === 1;
  const curDsgOn = (curFet & 2) === 2;
  const nodeAgeSec = Math.max(
    typeof nodeInfo?.lastSeenSec === 'number' && nodeInfo.lastSeenSec < 9999 ? nodeInfo.lastSeenSec : 0,
    mqttCloudService.lastUpdateMs > 0
      ? Math.max(0, Math.floor((Date.now() - mqttCloudService.lastUpdateMs) / 1000))
      : 9999
  );
  const nodeFetStale = !nodeFetKnown || nodeAgeSec > 10;
  const fmtNodeFet = (on: boolean) =>
    !nodeFetKnown ? tCtrl.statusUnknown : nodeFetStale ? tCtrl.statusStale : on ? tCtrl.onWord : tCtrl.offWord;

  useEffect(() => {
    if (knownNodes.length > 0 && !knownNodes.some((n) => n.id === selectedNode)) {
      setSelectedNode(knownNodes[0].id);
    }
  }, [knownNodes.length, selectedNode]);

  const isReaderComplete = mqttCloudService.isConfigComplete();

  const handleConnectCtrl = () => {
    const enteredPass = ctrlPass;
    setCtrlPass('');
    void mqttCloudService.connectControl(ctrlUser, enteredPass, {
      remember: ctrlRemember,
      ensureReader: true,
    });
  };

  const handleDisconnectCtrl = () => {
    mqttCloudService.disconnectControl({ manual: true });
    setCtrlPass('');
  };

  const handleForgetCtrl = () => {
    mqttCloudService.forgetControlCredentials();
    setCtrlPass('');
    setCtrlRemember(false);
  };

  const runMosfetCommand = async (nextChg: boolean, nextDsg: boolean) => {
    // JBD 0xE1 mask is inverted: bit0=1 disables CHG, bit1=1 disables DSG
    let mask = 0;
    if (!nextChg) mask |= 1;
    if (!nextDsg) mask |= 2;

    setMosBusy(true);
    setMosResult(null);
    const res = await mqttCloudService.sendMosfetCommand(selectedNode, mask);
    setMosResult(res);
    setMosBusy(false);
  };

  const handleMosfetToggle = (nextChg: boolean, nextDsg: boolean) => {
    if (isCmdBlocked || !allowMosfet || !nodeOnline) return;
    const curLine = `${tCtrl.currentStateLabel}: ${tCtrl.chargeShort} — ${fmtNodeFet(curChgOn)}, ${tCtrl.dischargeShort} — ${fmtNodeFet(curDsgOn)}.`;
    const msg = uk
      ? `Вузол ${selectedNode}\n${curLine}\n\nПеремкнути ключі: Заряд — ${nextChg ? tCtrl.onWord : tCtrl.offWord}, Розряд — ${nextDsg ? tCtrl.onWord : tCtrl.offWord}?`
      : `Node ${selectedNode}\n${curLine}\n\nChange switches: Charge — ${nextChg ? tCtrl.onWord : tCtrl.offWord}, Discharge — ${nextDsg ? tCtrl.onWord : tCtrl.offWord}?`;
    if (!window.confirm(msg)) return;
    mqttCloudService.runWithControlAuth(
      () => runMosfetCommand(nextChg, nextDsg),
      uk
        ? `Вузол ${selectedNode}: ${tCtrl.chargeShort} — ${nextChg ? tCtrl.onWord : tCtrl.offWord}, ${tCtrl.dischargeShort} — ${nextDsg ? tCtrl.onWord : tCtrl.offWord}`
        : `Node ${selectedNode}: ${tCtrl.chargeShort} — ${nextChg ? tCtrl.onWord : tCtrl.offWord}, ${tCtrl.dischargeShort} — ${nextDsg ? tCtrl.onWord : tCtrl.offWord}`
    );
  };

  const runReadEeprom = async () => {
    setEepromBusy(true);
    setEepromResult(null);
    setValidationError(null);
    setConfirmDiffOpen(false);
    const res = await mqttCloudService.sendEepromReadCommand(selectedNode);
    setEepromResult(res);
    if (res.ok && res.regs) {
      const nextOrig: Record<string, number> = {};
      const nextDraft: Record<string, string> = {};
      for (const f of EEPROM_FIELDS) {
        const val = res.regs[f.key];
        if (typeof val === 'number' && Number.isFinite(val)) {
          nextOrig[f.key] = val;
          nextDraft[f.key] = String(val);
        }
      }
      setOriginalRegs(nextOrig);
      setDraftRegs(nextDraft);
      const chgA = typeof res.regs.chgoc === 'number' && res.regs.chgoc > 0 ? res.regs.chgoc / 100 : null;
      const dsgA = typeof res.regs.dsgoc === 'number' && res.regs.dsgoc > 0 ? res.regs.dsgoc / 100 : null;
      if (chgA !== null || dsgA !== null) {
        currentLimits.recordBmsProtectionLimits(selectedNode, chgA, dsgA);
      }
    }
    setEepromBusy(false);
  };

  const handleReadEeprom = () => {
    if (isCmdBlocked || !nodeOnline) return;
    mqttCloudService.runWithControlAuth(
      () => runReadEeprom(),
      uk ? `Читання EEPROM (вузол ${selectedNode})` : `Read EEPROM (node ${selectedNode})`
    );
  };

  const changes = useMemo(() => {
    if (!originalRegs) return [];
    const list: { key: string; label: string; unit: string; oldVal: number; newVal: number }[] = [];
    for (const f of EEPROM_FIELDS) {
      const oldVal = originalRegs[f.key];
      const raw = draftRegs[f.key];
      if (oldVal === undefined || raw === undefined || raw.trim() === '') continue;
      const newVal = Number(raw);
      if (!Number.isFinite(newVal)) continue;
      if (newVal !== oldVal) {
        list.push({
          key: f.key,
          label: uk ? f.uk : f.en,
          unit: f.unit,
          oldVal,
          newVal,
        });
      }
    }
    return list;
  }, [originalRegs, draftRegs, uk]);

  const validateChanges = (): string | null => {
    if (!originalRegs) return uk ? 'Спочатку прочитайте EEPROM з BMS.' : 'Read EEPROM from BMS first.';
    if (changes.length === 0) return uk ? 'Немає змін для запису.' : 'No changes to write.';

    const effCovp = draftRegs.covp !== undefined ? Number(draftRegs.covp) : originalRegs.covp;
    const effCuvp = draftRegs.cuvp !== undefined ? Number(draftRegs.cuvp) : originalRegs.cuvp;
    const effCell = draftRegs.cell_cnt !== undefined ? Number(draftRegs.cell_cnt) : originalRegs.cell_cnt;

    if (effCovp < 2500 || effCovp > 4500) {
      return uk ? 'COVP має бути в межах 2500–4500 mV.' : 'COVP must be between 2500 and 4500 mV.';
    }
    if (effCuvp < 2000 || effCuvp > 3500) {
      return uk ? 'CUVP має бути в межах 2000–3500 mV.' : 'CUVP must be between 2000 and 3500 mV.';
    }
    if (effCovp <= effCuvp) {
      return uk ? 'COVP має бути більшим за CUVP.' : 'COVP must be greater than CUVP.';
    }
    if (effCell < 3 || effCell > 32) {
      return uk ? 'Кількість комірок має бути 3–32.' : 'Cell count must be between 3 and 32.';
    }
    return null;
  };

  const handlePrepareWrite = () => {
    if (isCmdBlocked) return;
    const err = validateChanges();
    if (err) {
      setValidationError(err);
      return;
    }
    setValidationError(null);
    setConfirmDiffOpen(true);
  };

  const runWriteEeprom = async () => {
    const payload: Record<string, number> = {};
    for (const c of changes) payload[c.key] = c.newVal;

    setConfirmDiffOpen(false);
    setEepromBusy(true);
    setEepromResult(null);
    const res = await mqttCloudService.sendEepromWriteCommand(selectedNode, payload);
    setEepromResult(res);
    if (res.ok && res.verified) {
      setOriginalRegs((prev) => ({ ...(prev || {}), ...payload }));
    }
    setEepromBusy(false);
  };

  const handleConfirmWrite = () => {
    if (isCmdBlocked || !allowEeprom || !nodeOnline || changes.length === 0) return;
    mqttCloudService.runWithControlAuth(
      () => runWriteEeprom(),
      uk ? `Запис EEPROM (вузол ${selectedNode})` : `Write EEPROM (node ${selectedNode})`
    );
  };

  const handleClearAuditHistory = () => {
    if (isCmdBlocked || auditBusy) return;
    mqttCloudService.runWithControlAuth(async () => {
      setAuditBusy(true);
      setAuditMsg(null);
      const res = await mqttCloudService.sendClearAuditCommand();
      if (res.ok) {
        setAuditMsg(tRemote.auditCleared);
      } else {
        setAuditMsg(tRemote.writeErrorPrefix + formatCmdError(res.error));
      }
      setAuditBusy(false);
    }, tRemote.clearHistoryBtn);
  };

  const formatAuditTime = (ts: number) => {
    if (!ts || !Number.isFinite(ts)) return '—';
    if (ts > 1700000000) {
      return new Date(ts * 1000).toLocaleString(uk ? 'uk-UA' : 'en-US');
    }
    return `uptime ${ts}s`;
  };

  if (!appSettings.expertMode) {
    return (
      <div className={`rounded-2xl border p-5 flex items-start gap-3 ${cardClass}`}>
        <Lock className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" aria-hidden="true" />
        <div className="space-y-1 text-xs leading-relaxed">
          <div className="font-bold text-sm">
            {uk ? 'Віддалене керування приховано' : 'Remote control is hidden'}
          </div>
          <p className="opacity-80">
            {uk
              ? 'Для безпеки віддалене керування ключами заряду/розряду та запис у пам’ять BMS доступні лише в експертному режимі. Увімкніть його у розділі «Ще → Додатково → Експерт».'
              : 'For safety, remote charge/discharge switch control and BMS memory writes are available only in Expert mode. Enable it in "More → Advanced → Expert".'}
          </p>
          <p className="text-amber-400 font-medium pt-0.5">
            {uk
              ? 'Експерт відкриває небезпечні функції; для віддалених команд потрібен також вхід акаунта керування'
              : 'Expert mode unlocks dangerous features; remote commands also require signing in with the control account'}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className={`rounded-2xl border p-5 space-y-4 ${cardClass}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-base font-bold flex items-center gap-2">
          <Sliders className="w-4 h-4 text-amber-400" />
          <span>{uk ? 'Віддалене керування (ключі заряду/розряду та EEPROM)' : 'Remote control (switches & EEPROM)'}</span>
          <InfoTip term="eeprom" />
        </h3>
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
              isCtrlConn
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400'
                : 'border-slate-500/30 bg-slate-500/10 opacity-80'
            }`}
          >
            {mqttCloudService.getControlStatusLabel(uk)}
          </span>
          {isCtrlConn && mqttCloudService.ctrlUsername && (
            <span className="text-[11px] font-mono opacity-70">{mqttCloudService.ctrlUsername}</span>
          )}
        </div>
      </div>

      <p className="text-xs font-medium text-amber-400 leading-snug">
        {uk
          ? 'Експерт відкриває небезпечні функції; для віддалених команд потрібен також вхід акаунта керування'
          : 'Expert mode unlocks dangerous features; remote commands also require signing in with the control account'}
      </p>

      {/* Tabs: Control | EEPROM change history */}
      <div className="flex flex-wrap gap-2 border-b border-slate-500/20 pb-3">
        <button
          type="button"
          onClick={() => setPanelTab('control')}
          className={`px-3.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${
            panelTab === 'control'
              ? 'bg-cyan-600 text-white'
              : isDark
              ? 'bg-slate-800/80 text-slate-300 hover:bg-slate-700'
              : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
          }`}
        >
          <Sliders className="w-3.5 h-3.5" />
          <span>{tRemote.controlTabLabel}</span>
        </button>
        <button
          type="button"
          onClick={() => setPanelTab('audit')}
          className={`px-3.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${
            panelTab === 'audit'
              ? 'bg-cyan-600 text-white'
              : isDark
              ? 'bg-slate-800/80 text-slate-300 hover:bg-slate-700'
              : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
          }`}
        >
          <History className="w-3.5 h-3.5" />
          <span>{tRemote.auditTabLabel}</span>
          {mqttCloudService.auditLog.length > 0 && (
            <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-black/25">
              {mqttCloudService.auditLog.length}
            </span>
          )}
        </button>
      </div>

      {panelTab === 'control' && (
        <>
      {/* Control Credentials (password is NEVER persisted; username optional) */}
      <div className={`rounded-xl border p-4 space-y-3 ${subtleClass}`}>
        <div className="flex items-start gap-2 text-xs opacity-85">
          {isCtrlConn ? <Unlock className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" /> : <Lock className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />}
          <span>{tAuth.panelNote}</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <input
            type="text"
            value={ctrlUser}
            onChange={(e) => setCtrlUser(e.target.value)}
            placeholder={uk ? `Логін керування (напр. ${DEFAULT_MQTT_ADMIN_USER || 'admin_user'})` : `Control username (e.g. ${DEFAULT_MQTT_ADMIN_USER || 'admin_user'})`}
            autoComplete="username"
            className={`w-full px-3 py-2 rounded-xl border text-xs font-mono outline-none ${inputClass}`}
          />
          <div className="relative">
            <input
              type={showCtrlPass ? 'text' : 'password'}
              value={ctrlPass}
              onChange={(e) => setCtrlPass(e.target.value)}
              placeholder={uk ? 'Пароль керування' : 'Control password'}
              autoComplete="current-password"
              className={`w-full px-3 py-2 pr-9 rounded-xl border text-xs font-mono outline-none ${inputClass}`}
            />
            <button
              type="button"
              onClick={() => setShowCtrlPass((v) => !v)}
              className="absolute right-2.5 top-2 opacity-60 hover:opacity-100 cursor-pointer"
              aria-label={uk ? 'Показати пароль' : 'Toggle password'}
            >
              {showCtrlPass ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>

        <label className="flex items-start gap-2.5 cursor-pointer select-none text-xs">
          <input
            type="checkbox"
            checked={ctrlRemember}
            onChange={(e) => setCtrlRemember(e.target.checked)}
            className="w-4 h-4 mt-0.5 accent-amber-500 shrink-0"
          />
          <span className="space-y-0.5 leading-snug">
            <span className="block font-semibold">
              {tAuth.rememberUserTitle}
            </span>
            <span className="block text-[11px] opacity-75">
              {tAuth.rememberUserDesc}
            </span>
          </span>
        </label>

        <div className="flex flex-wrap items-center gap-2">
          {!isCtrlConn ? (
            <button
              type="button"
              onClick={handleConnectCtrl}
              disabled={!isReaderComplete || !ctrlUser.trim() || !ctrlPass || mqttCloudService.ctrlState === 'connecting'}
              className="px-4 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 disabled:opacity-40 text-white text-xs font-bold cursor-pointer"
            >
              {mqttCloudService.ctrlState === 'connecting'
                ? (uk ? 'Підключення...' : 'Connecting...')
                : (uk ? 'Увійти для керування' : 'Unlock control')}
            </button>
          ) : (
            <button
              type="button"
              onClick={handleDisconnectCtrl}
              className="px-4 py-1.5 rounded-xl border border-amber-500/40 text-amber-400 hover:bg-amber-500/10 text-xs font-bold cursor-pointer"
            >
              {uk ? 'Заблокувати (вийти)' : 'Lock (disconnect)'}
            </button>
          )}
          {(mqttCloudService.hasSavedControlCredentials || isCtrlConn) && (
            <button
              type="button"
              onClick={handleForgetCtrl}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-rose-500/40 text-rose-400 hover:bg-rose-500/10 text-xs font-bold cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{tAuth.forgetUser}</span>
            </button>
          )}
          {!isReaderConn && (
            <span className="text-[11px] opacity-70">
              {isReaderComplete
                ? (uk ? 'Читальний акаунт підключиться автоматично.' : 'Read-only account will connect automatically.')
                : (uk ? 'Спочатку заповніть налаштування хмари вище.' : 'Fill in the cloud settings above first.')}
            </span>
          )}
        </div>

        {mqttCloudService.ctrlError && (
          <p className="text-xs text-rose-400">{mqttCloudService.ctrlError}</p>
        )}
      </div>

      {/* Node Selector */}
      <div className="flex flex-wrap items-center gap-3 text-xs">
        <label className="font-semibold opacity-80">{uk ? 'Цільовий вузол:' : 'Target node:'}</label>
        <select
          value={nodeInfo?.id ?? ''}
          disabled={knownNodes.length === 0}
          onChange={(e) => {
            setSelectedNode(Number(e.target.value));
            setOriginalRegs(null);
            setDraftRegs({});
            setConfirmDiffOpen(false);
            setEepromResult(null);
            setMosResult(null);
          }}
          className={`px-3 py-1.5 rounded-xl border text-xs font-mono outline-none ${inputClass}`}
        >
          {knownNodes.length === 0 ? (
            <option value="">{uk ? 'Немає батарей: підключіть пристрій' : 'No batteries: connect a device'}</option>
          ) : (
            knownNodes.map((n) => {
              const disp = getBatteryDisplayName(n.id, n.name, n.bmsName, uk);
              const sub = getBatterySubtitle(n.id, n.name, n.bmsName, uk);
              const st = n.online && n.bmsConnected ? (uk ? 'онлайн' : 'online') : (uk ? 'офлайн' : 'offline');
              return (
                <option key={n.id} value={n.id}>
                  #{n.id} · {disp}{sub ? ` (${sub})` : ''} — {st}
                </option>
              );
            })
          )}
        </select>
        {!nodeOnline && knownNodes.length > 0 && (
          <span className="text-amber-400">
            {uk ? 'Вузол офлайн або BMS не підключено.' : 'Node offline or BMS disconnected.'}
          </span>
        )}
      </div>

      {/* MOSFET Section */}
      <div className={`rounded-xl border p-4 space-y-3 ${subtleClass}`}>
        <div className="flex items-center justify-between gap-2">
          <h4 className="text-sm font-bold flex items-center gap-2">
            <Power className="w-4 h-4 text-cyan-400" />
            <span>{uk ? 'Ключі заряду/розряду' : 'Charge / discharge switches'}</span>
            <InfoTip term="mosfet" />
          </h4>
          {nodeOnline && (
            <span className={`text-[11px] font-semibold ${nodeFetStale ? 'text-amber-400' : 'opacity-80'}`}>
              {tCtrl.chargeShort}: {fmtNodeFet(curChgOn)} · {tCtrl.dischargeShort}: {fmtNodeFet(curDsgOn)}
            </span>
          )}
        </div>

        {isCmdBlocked ? (
          <p className={`text-xs flex items-center gap-1.5 ${isCmdSubBlocked ? 'text-rose-400' : 'text-amber-400'}`}>
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>{cmdBlockMessage}</span>
          </p>
        ) : !allowMosfet ? (
          <p className="text-xs text-amber-400 flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>
              {uk
                ? 'На платі вимкнено дозвіл на віддалене керування ключами заряду/розряду — кнопки неактивні.'
                : 'Remote charge/discharge switch control is disabled on the hub — buttons are disabled.'}
            </span>
          </p>
        ) : null}

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={isCmdBlocked || !allowMosfet || !nodeOnline || mosBusy}
            onClick={() => handleMosfetToggle(!curChgOn, curDsgOn)}
            className="px-3.5 py-2 rounded-xl border border-cyan-500/40 bg-cyan-500/10 hover:bg-cyan-500/20 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-bold cursor-pointer"
          >
            {uk ? `${tCtrl.chargeShort}: ${curChgOn ? 'вимкнути' : 'увімкнути'}` : `${tCtrl.chargeShort}: turn ${curChgOn ? 'OFF' : 'ON'}`}
          </button>
          <button
            type="button"
            disabled={isCmdBlocked || !allowMosfet || !nodeOnline || mosBusy}
            onClick={() => handleMosfetToggle(curChgOn, !curDsgOn)}
            className="px-3.5 py-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-bold cursor-pointer"
          >
            {uk ? `${tCtrl.dischargeShort}: ${curDsgOn ? 'вимкнути' : 'увімкнути'}` : `${tCtrl.dischargeShort}: turn ${curDsgOn ? 'OFF' : 'ON'}`}
          </button>
          <span
            className={`text-[11px] font-semibold ${isCtrlConn ? 'text-emerald-400' : 'opacity-70'}`}
          >
            {mqttCloudService.getControlStatusLabel(uk)}
          </span>
        </div>
        {!isCmdBlocked && allowMosfet && !nodeOnline && (
          <p className="text-[11px] text-amber-400">
            {uk ? 'Причина: вузол офлайн або BMS не підключено.' : 'Reason: node is offline or BMS is disconnected.'}
          </p>
        )}
        {!isCmdBlocked && allowMosfet && nodeOnline && !isCtrlConn && (
          <div className="text-[11px] space-y-0.5">
            <div>
              <button
                type="button"
                onClick={() =>
                  mqttCloudService.runWithControlAuth(
                    () => {},
                    uk ? 'Керування ключами заряду/розряду' : 'Charge/discharge switch control'
                  )
                }
                className="font-semibold text-amber-400 underline underline-offset-2 hover:text-amber-300 cursor-pointer text-left"
              >
                {tCtrl.signInAsAdminBtn}
              </button>
              <span className="ml-1.5 opacity-75">
                ({tCtrl.signInAsAdminHint})
              </span>
            </div>
            <div className="opacity-85">
              <span>{tCtrl.hubMosfetPermLabel} </span>
              <span className="font-semibold text-emerald-400">
                {tCtrl.hubMosfetPermOn}
              </span>
            </div>
          </div>
        )}

        {mosBusy && (
          <p className="text-xs opacity-75 flex items-center gap-1.5">
            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            <span>{uk ? 'Очікування відповіді від хаба...' : 'Waiting for hub response...'}</span>
          </p>
        )}

        {mosResult && (
          <div
            className={`rounded-lg border p-2.5 text-xs flex items-center gap-2 ${
              mosResult.ok && mosResult.verified
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400'
                : mosResult.ok
                ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                : 'border-rose-500/40 bg-rose-500/10 text-rose-400'
            }`}
          >
            {mosResult.ok && mosResult.verified ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />}
            <span>
              {mosResult.ok && mosResult.verified
                ? (uk ? 'Ключі заряду/розряду перемкнено й підтверджено телеметрією.' : 'Switches updated and confirmed by telemetry.')
                : mosResult.ok
                ? (uk ? `Команду виконано, але стан ще не підтверджено (${mosResult.error || 'unconfirmed'}).` : `Command sent, state not yet confirmed (${mosResult.error || 'unconfirmed'}).`)
                : (uk ? `Помилка: ${formatCmdError(mosResult.error)}` : `Error: ${formatCmdError(mosResult.error)}`)}
            </span>
          </div>
        )}
      </div>

      {/* EEPROM Section */}
      <div className={`rounded-xl border p-4 space-y-3 ${subtleClass}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-sm font-bold flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-rose-400" />
            <span>EEPROM BMS</span>
          </h4>
          <div className="flex flex-wrap items-center gap-2">
            <span className={`text-[11px] font-semibold ${isCtrlConn ? 'text-emerald-400' : 'opacity-70'}`}>
              {mqttCloudService.getControlStatusLabel(uk)}
            </span>
            <button
              type="button"
              disabled={isCmdBlocked || !nodeOnline || eepromBusy}
              onClick={handleReadEeprom}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-bold cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${eepromBusy ? 'animate-spin' : ''}`} />
              <span>{uk ? 'Прочитати з BMS' : 'Read from BMS'}</span>
            </button>
          </div>
        </div>
        {isCmdBlocked && (
          <p className={`text-xs flex items-center gap-1.5 ${isCmdSubBlocked ? 'text-rose-400' : 'text-amber-400'}`}>
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>{cmdBlockMessage}</span>
          </p>
        )}
        {!isCmdBlocked && !nodeOnline && (
          <p className="text-[11px] text-amber-400">
            {uk ? 'Причина: вузол офлайн або BMS не підключено.' : 'Reason: node is offline or BMS is disconnected.'}
          </p>
        )}

        {!isCmdBlocked && !allowEeprom && (
          <p className="text-xs text-amber-400 flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>
              {uk
                ? 'На платі вимкнено «Дозволити віддалений запис в EEPROM BMS» — запис заблоковано (читання доступне).'
                : 'Remote EEPROM write is disabled on the hub — writing is disabled (reading is allowed).'}
            </span>
          </p>
        )}

        {originalRegs && (
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {EEPROM_FIELDS.map((f) => {
                if (originalRegs[f.key] === undefined) return null;
                const changed = draftRegs[f.key] !== String(originalRegs[f.key]);
                return (
                  <div key={f.key} className="space-y-0.5">
                    <label className="block text-[11px] opacity-80">
                      {uk ? f.uk : f.en} <span className="opacity-60">({f.unit})</span>
                    </label>
                    <input
                      type="number"
                      step={f.step ?? 1}
                      min={f.min}
                      max={f.max}
                      value={draftRegs[f.key] ?? ''}
                      onChange={(e) => {
                        setDraftRegs((prev) => ({ ...prev, [f.key]: e.target.value }));
                        setConfirmDiffOpen(false);
                      }}
                      className={`w-full px-2.5 py-1.5 rounded-lg border text-xs font-mono outline-none ${inputClass} ${
                        changed ? 'border-amber-500 ring-1 ring-amber-500/40' : ''
                      }`}
                    />
                  </div>
                );
              })}
            </div>

            {validationError && (
              <p className="text-xs text-rose-400 font-semibold">{validationError}</p>
            )}

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                disabled={isCmdBlocked || !allowEeprom || !nodeOnline || eepromBusy || changes.length === 0}
                onClick={handlePrepareWrite}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-bold cursor-pointer"
              >
                {uk
                  ? `Записати зміни (${changes.length})`
                  : `Write changes (${changes.length})`}
              </button>
              <span className="text-[11px] opacity-65">
                {isCmdBlocked
                  ? cmdBlockMessage
                  : !allowEeprom
                  ? (uk ? 'Причина: запис EEPROM вимкнено на платі.' : 'Reason: EEPROM write is disabled on board.')
                  : !nodeOnline
                  ? (uk ? 'Причина: вузол офлайн або BMS не підключено.' : 'Reason: node is offline or BMS disconnected.')
                  : changes.length === 0
                  ? (uk ? 'Причина: немає змінених параметрів.' : 'Reason: no modified parameters.')
                  : (uk ? 'Ліміт хаба: 1 запис на вузол раз на 30 с.' : 'Hub limit: 1 write per node every 30s.')}
              </span>
            </div>

            {confirmDiffOpen && changes.length > 0 && (
              <div className="rounded-xl border border-amber-500/50 bg-amber-500/10 p-3.5 space-y-2.5 text-xs">
                <p className="font-bold text-amber-300">
                  {uk
                    ? `Підтвердьте запис у EEPROM (Вузол ${selectedNode}): було → стало`
                    : `Confirm EEPROM write (Node ${selectedNode}): old → new`}
                </p>
                <table className="w-full text-[11px] text-left">
                  <thead className="text-[10px] uppercase opacity-70 border-b border-amber-500/30">
                    <tr>
                      <th className="py-1 pr-2">{tRemote.diffColParam}</th>
                      <th className="py-1 px-2 text-right">{tRemote.diffColOld}</th>
                      <th className="py-1 pl-2 text-right">{tRemote.diffColNew}</th>
                    </tr>
                  </thead>
                  <tbody className="font-mono divide-y divide-amber-500/15">
                    {changes.map((c) => (
                      <tr key={c.key} className="bg-yellow-500/10">
                        <td className="py-1 px-1.5 font-sans">{c.label}</td>
                        <td className="py-1 px-2 text-right opacity-75">{c.oldVal}</td>
                        <td className="py-1 px-1.5 text-right font-bold text-amber-300">
                          {c.newVal} {c.unit}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="flex gap-2 pt-1">
                  <button
                    type="button"
                    onClick={handleConfirmWrite}
                    className="px-3.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-bold cursor-pointer"
                  >
                    {uk ? 'Підтвердити і записати' : 'Confirm & write'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDiffOpen(false)}
                    className="px-3.5 py-1.5 rounded-lg border border-slate-500/40 font-semibold cursor-pointer"
                  >
                    {uk ? 'Скасувати' : 'Cancel'}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {eepromResult && (
          <div
            className={`rounded-lg border p-2.5 text-xs flex items-center gap-2 ${
              eepromResult.ok && eepromResult.verified
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400'
                : eepromResult.ok
                ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                : 'border-rose-500/40 bg-rose-500/10 text-rose-400'
            }`}
          >
            {eepromResult.ok && eepromResult.verified ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />}
            <span>
              {eepromResult.cmd === 'eeprom_read'
                ? (eepromResult.ok ? (uk ? 'EEPROM зчитано.' : 'EEPROM read successfully.') : (uk ? `Помилка читання: ${formatCmdError(eepromResult.error)}` : `Read failed: ${formatCmdError(eepromResult.error)}`))
                : (eepromResult.ok && eepromResult.verified
                    ? (uk ? 'Записано й перевірено (зворотне зчитування збіглося).' : 'Written and verified (readback matched).')
                    : eepromResult.ok
                    ? (uk ? `Записано, але перевірка не пройшла (${formatCmdError(eepromResult.error)}).` : `Written, but verification failed (${formatCmdError(eepromResult.error)}).`)
                    : (uk ? `Помилка: ${formatCmdError(eepromResult.error)}` : `Error: ${formatCmdError(eepromResult.error)}`))}
            </span>
          </div>
        )}
      </div>
        </>
      )}

      {/* EEPROM Audit Log Tab */}
      {panelTab === 'audit' && (
        <div className={`rounded-xl border p-4 space-y-3 ${subtleClass}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-bold flex items-center gap-2">
              <History className="w-4 h-4 text-cyan-400" />
              <span>{tRemote.auditTabLabel}</span>
            </h4>
            <button
              type="button"
              onClick={handleClearAuditHistory}
              disabled={isCmdBlocked || auditBusy || mqttCloudService.auditSupported !== true}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-rose-500/40 text-rose-400 hover:bg-rose-500/10 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-bold cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{tRemote.clearHistoryBtn}</span>
            </button>
          </div>

          {auditMsg && (
            <p className="text-xs opacity-90 font-medium">{auditMsg}</p>
          )}

          {isLegacyMqtt || mqttCloudService.auditSupported === null ? (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-300 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{tRemote.auditUnavailable}</span>
            </div>
          ) : mqttCloudService.auditLog.length === 0 ? (
            <p className="text-xs opacity-70 py-4 text-center">{tRemote.auditEmpty}</p>
          ) : (
            <div className="overflow-x-auto max-h-80 overflow-y-auto">
              <table className="w-full text-xs text-left">
                <thead className="text-[10px] uppercase opacity-70 border-b border-slate-500/25">
                  <tr>
                    <th className="py-2 pr-3">{tRemote.auditColTime}</th>
                    <th className="py-2 px-2">{tRemote.auditColNode}</th>
                    <th className="py-2 px-2">{tRemote.auditColCmd}</th>
                    <th className="py-2 px-2">{tRemote.auditColParams}</th>
                    <th className="py-2 pl-2 text-right">{tRemote.auditColResult}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-500/15 font-mono text-[11px]">
                  {[...mqttCloudService.auditLog].reverse().slice(0, 20).map((a, i) => {
                    const summary = a.params
                      ? a.params
                      : a.changes && typeof a.changes === 'object'
                      ? Object.entries(a.changes)
                          .map(([k, v]) => `${k}:${v}`)
                          .join(', ')
                      : a.error || '—';
                    return (
                      <tr key={`${a.id}-${i}`}>
                        <td className="py-2 pr-3 whitespace-nowrap opacity-80">{formatAuditTime(a.ts)}</td>
                        <td className="py-2 px-2 whitespace-nowrap">#{a.node}</td>
                        <td className="py-2 px-2 whitespace-nowrap">{a.cmd}</td>
                        <td className="py-2 px-2 max-w-[260px] truncate" title={summary}>
                          {summary}
                        </td>
                        <td className="py-2 pl-2 text-right whitespace-nowrap">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              a.ok && a.verified !== false
                                ? 'bg-emerald-500/15 text-emerald-400'
                                : 'bg-rose-500/15 text-rose-400'
                            }`}
                          >
                            {a.ok && a.verified !== false ? tRemote.auditOk : tRemote.auditError}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
