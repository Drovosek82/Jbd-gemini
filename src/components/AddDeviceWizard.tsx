import React, { useState, useEffect } from 'react';
import {
  CheckCircle2,
  Circle,
  AlertCircle,
  ArrowRight,
  ArrowLeft,
  Usb,
  Wifi,
  Radio,
  RefreshCw,
} from 'lucide-react';
import { FirmwareRole } from '../lib/espWebFlasher';
import { esp32WifiService } from '../lib/esp32WifiService';
import { mqttCloudService } from '../lib/mqttCloudService';
import { bleManager } from '../lib/bleManager';
import { langManager } from '../lib/i18n';
import { themeManager } from '../lib/themeManager';
import { OnboardingWizard } from './OnboardingWizard';
import { InfoTip } from './InfoTip';
import { ErrorHint } from './ErrorHint';
import { getFriendlyError } from '../lib/friendlyErrors';

interface AddDeviceWizardProps {
  onOpenUsbFlasher: (role: FirmwareRole) => void;
  onBack?: () => void;
  onOpenConnectModal?: () => void;
}

const RoleDiagramSvg: React.FC<{ role: FirmwareRole; isDark: boolean }> = ({ role, isDark }) => {
  const stroke = isDark ? '#9fb2ca' : '#475569';
  const boxFill = isDark ? '#0f172a' : '#f8fafc';
  const ac = isDark ? '#22d3ee' : '#0e7490';
  const em = isDark ? '#34d399' : '#047857';
  const vi = isDark ? '#a78bfa' : '#6d28d9';

  if (role === 'hub') {
    return (
      <svg viewBox="0 0 220 76" className="w-full h-16" aria-hidden="true">
        <rect x="6" y="20" width="54" height="36" rx="8" fill={boxFill} stroke={stroke} strokeWidth="1.5" />
        <text x="33" y="42" textAnchor="middle" fontSize="10" fill={stroke} fontWeight="700">BMS</text>
        <line x1="60" y1="38" x2="84" y2="38" stroke={em} strokeWidth="2" strokeDasharray="3 3" />
        <rect x="84" y="14" width="56" height="48" rx="10" fill={boxFill} stroke={ac} strokeWidth="2.2" />
        <text x="112" y="37" textAnchor="middle" fontSize="11" fill={ac} fontWeight="800">HUB</text>
        <text x="112" y="51" textAnchor="middle" fontSize="9" fill={stroke}>#1</text>
        <line x1="140" y1="38" x2="164" y2="38" stroke={ac} strokeWidth="2" />
        <rect x="164" y="20" width="50" height="36" rx="8" fill={boxFill} stroke={em} strokeWidth="1.5" />
        <text x="189" y="42" textAnchor="middle" fontSize="9.5" fill={em} fontWeight="700">Wi-Fi</text>
      </svg>
    );
  }
  if (role === 'node') {
    return (
      <svg viewBox="0 0 220 76" className="w-full h-16" aria-hidden="true">
        <rect x="6" y="20" width="54" height="36" rx="8" fill={boxFill} stroke={stroke} strokeWidth="1.5" />
        <text x="33" y="42" textAnchor="middle" fontSize="10" fill={stroke} fontWeight="700">BMS</text>
        <line x1="60" y1="38" x2="84" y2="38" stroke={em} strokeWidth="2" strokeDasharray="3 3" />
        <rect x="84" y="14" width="56" height="48" rx="10" fill={boxFill} stroke={em} strokeWidth="2.2" />
        <text x="112" y="37" textAnchor="middle" fontSize="10.5" fill={em} fontWeight="800">NODE</text>
        <text x="112" y="51" textAnchor="middle" fontSize="9" fill={stroke}>#2–10</text>
        <line x1="140" y1="38" x2="164" y2="38" stroke={ac} strokeWidth="2" strokeDasharray="4 3" />
        <rect x="164" y="20" width="50" height="36" rx="8" fill={boxFill} stroke={ac} strokeWidth="1.5" />
        <text x="189" y="42" textAnchor="middle" fontSize="10" fill={ac} fontWeight="700">HUB</text>
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 220 76" className="w-full h-16" aria-hidden="true">
      <rect x="6" y="20" width="52" height="36" rx="8" fill={boxFill} stroke={em} strokeWidth="1.5" />
      <text x="32" y="42" textAnchor="middle" fontSize="10" fill={em} fontWeight="700">NODE</text>
      <line x1="58" y1="38" x2="82" y2="38" stroke={vi} strokeWidth="2" strokeDasharray="4 3" />
      <rect x="82" y="14" width="56" height="48" rx="10" fill={boxFill} stroke={vi} strokeWidth="2.2" />
      <text x="110" y="37" textAnchor="middle" fontSize="9.5" fill={vi} fontWeight="800">RELAY</text>
      <text x="110" y="51" textAnchor="middle" fontSize="9" fill={stroke}>ESP-NOW</text>
      <line x1="138" y1="38" x2="162" y2="38" stroke={vi} strokeWidth="2" strokeDasharray="4 3" />
      <rect x="162" y="20" width="52" height="36" rx="8" fill={boxFill} stroke={ac} strokeWidth="1.5" />
      <text x="188" y="42" textAnchor="middle" fontSize="10" fill={ac} fontWeight="700">HUB</text>
    </svg>
  );
};

export const AddDeviceWizard: React.FC<AddDeviceWizardProps> = ({
  onOpenUsbFlasher,
  onBack,
  onOpenConnectModal,
}) => {
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [role, setRole] = useState<FirmwareRole>('hub');
  const [flashMarkedDone, setFlashMarkedDone] = useState(false);
  const [checking, setChecking] = useState(false);
  const [checkError, setCheckError] = useState<string | null>(null);
  const [, setTick] = useState(0);

  useEffect(() => {
    const u1 = esp32WifiService.subscribe(() => setTick((v) => v + 1));
    const u2 = mqttCloudService.subscribe(() => setTick((v) => v + 1));
    const u3 = bleManager.subscribe(() => setTick((v) => v + 1));
    const u4 = langManager.subscribe(() => setTick((v) => v + 1));
    const u5 = themeManager.subscribe(() => setTick((v) => v + 1));
    return () => {
      u1();
      u2();
      u3();
      u4();
      u5();
    };
  }, []);

  const uk = langManager.lang === 'uk';
  const isDark = themeManager.theme === 'dark';

  const isWifiOk = esp32WifiService.isConnected();
  const isMqttOk = mqttCloudService.connectionState === 'connected' && mqttCloudService.hubStatus === 'online';
  const isBleOk = bleManager.connectionState === 'connected';
  const anyConnected = isWifiOk || isMqttOk || isBleOk;
  const onlineCount = esp32WifiService.nodesList.filter((n) => n.online).length;

  const steps = [
    { num: 1 as const, label: uk ? 'Тип пристрою' : 'Device type', done: true },
    { num: 2 as const, label: uk ? 'Прошивка USB' : 'USB flash', done: flashMarkedDone },
    { num: 3 as const, label: uk ? 'Wi-Fi / ESP-NOW' : 'Wi-Fi / ESP-NOW', done: isWifiOk || isMqttOk },
    { num: 4 as const, label: uk ? 'Перевірка' : 'Verify', done: anyConnected },
  ];

  const handleRunVerify = async () => {
    setChecking(true);
    setCheckError(null);
    try {
      if (esp32WifiService.isConnected()) {
        await esp32WifiService.fetchNodes();
      }
      if (!esp32WifiService.isConnected() && mqttCloudService.connectionState !== 'connected' && bleManager.connectionState !== 'connected') {
        setCheckError(
          uk
            ? 'Поки що жоден пристрій не відповів. Перевірте живлення та Wi-Fi.'
            : 'No device responded yet. Check power and Wi-Fi.'
        );
      }
    } catch (e: any) {
      setCheckError(e?.message || String(e));
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="space-y-4 sm:space-y-5 max-w-4xl mx-auto">
      {/* Header & Back */}
      <div className="jbd-card rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-extrabold" style={{ color: 'var(--text-primary)' }}>
              {uk ? 'Додати пристрій' : 'Add device'}
            </h2>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
              {uk
                ? 'Покрокова інструкція — цей майстер можна відкривати повторно будь-коли.'
                : 'Step-by-step setup — you can reopen this wizard anytime.'}
            </p>
          </div>
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="min-h-[44px] px-3.5 py-2 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              style={{
                borderColor: 'var(--border-card)',
                color: 'var(--text-primary)',
                backgroundColor: 'var(--bg-card-alt)',
              }}
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              <span>{uk ? 'Назад' : 'Back'}</span>
            </button>
          )}
        </div>

        {/* 4-Step Progress Indicator */}
        <ol className="grid grid-cols-2 sm:grid-cols-4 gap-2" aria-label={uk ? 'Кроки майстра' : 'Wizard steps'}>
          {steps.map((s) => {
            const active = step === s.num;
            return (
              <li key={s.num}>
                <button
                  type="button"
                  onClick={() => setStep(s.num)}
                  className={`w-full min-h-[48px] px-3 py-2 rounded-xl border text-left transition-colors flex items-center gap-2 cursor-pointer ${
                    active
                      ? 'bg-cyan-600/15 border-cyan-500 text-cyan-700 dark:text-cyan-300'
                      : 'border-slate-300 dark:border-slate-700'
                  }`}
                  style={!active ? { backgroundColor: 'var(--bg-card-alt)', color: 'var(--text-primary)' } : undefined}
                >
                  {s.done && s.num !== step ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" aria-hidden="true" />
                  ) : (
                    <Circle className="w-4 h-4 shrink-0 opacity-60" aria-hidden="true" />
                  )}
                  <span className="text-xs font-bold leading-tight">
                    {s.num}. {s.label}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </div>

      {/* Step 1: Choose Role */}
      {step === 1 && (
        <div className="jbd-card rounded-2xl p-4 sm:p-5 space-y-4">
          <h3 className="text-base font-bold" style={{ color: 'var(--text-primary)' }}>
            {uk ? 'Крок 1. Оберіть тип пристрою' : 'Step 1. Choose device type'}
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {[
              {
                id: 'hub' as FirmwareRole,
                title: uk ? 'Хаб (головний)' : 'Hub (main)',
                desc: uk
                  ? 'Підключається до Wi-Fi та інтернету. Збирає дані з усіх вузлів і сам обслуговує батарею №1.'
                  : 'Connects to Wi-Fi and internet. Collects data from all nodes and monitors Battery #1 itself.',
              },
              {
                id: 'node' as FirmwareRole,
                title: uk ? 'Вузол біля батареї' : 'Battery node',
                desc: uk
                  ? 'Читає одну батарею по Bluetooth і передає дані на хаб. Номер ID: 2–10.'
                  : 'Reads one battery via Bluetooth and sends data to the Hub. ID range: 2–10.',
              },
              {
                id: 'repeater' as FirmwareRole,
                title: uk ? 'Репітер (подовжувач)' : 'Repeater (relay)',
                desc: uk
                  ? 'Розширює радіус зв’язку між далекими батареями і хабом. Wi-Fi не потрібен.'
                  : 'Extends radio range between distant batteries and the Hub. No Wi-Fi needed.',
              },
            ].map((item) => {
              const selected = role === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setRole(item.id)}
                  className={`p-4 rounded-2xl border text-left space-y-2.5 transition-colors cursor-pointer flex flex-col justify-between ${
                    selected
                      ? 'border-cyan-500 bg-cyan-500/10 ring-1 ring-cyan-500/40'
                      : 'border-slate-300 dark:border-slate-700 hover:border-cyan-500/50'
                  }`}
                  style={!selected ? { backgroundColor: 'var(--bg-card-alt)' } : undefined}
                >
                  <RoleDiagramSvg role={item.id} isDark={isDark} />
                  <div>
                    <div className="text-sm font-bold flex items-center gap-1.5" style={{ color: 'var(--text-primary)' }}>
                      {selected && <CheckCircle2 className="w-4 h-4 text-cyan-500 shrink-0" aria-hidden="true" />}
                      <span>{item.title}</span>
                    </div>
                    <p className="text-xs leading-relaxed mt-1" style={{ color: 'var(--text-muted)' }}>
                      {item.desc}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
          <div className="flex justify-end pt-2">
            <button
              type="button"
              onClick={() => setStep(2)}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-sm font-bold inline-flex items-center gap-2 cursor-pointer"
            >
              <span>{uk ? 'Далі: прошивка по USB' : 'Next: USB flash'}</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* Step 2: Flash via USB */}
      {step === 2 && (
        <div className="jbd-card rounded-2xl p-4 sm:p-5 space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-cyan-500/15 text-cyan-500 flex items-center justify-center shrink-0">
              <Usb className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <h3 className="text-base font-bold" style={{ color: 'var(--text-primary)' }}>
                {uk ? 'Крок 2. Прошивка по USB' : 'Step 2. Flash over USB'}
              </h3>
              <p className="text-xs sm:text-sm mt-1 leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                {uk
                  ? 'Підключіть плату кабелем із передачею даних до комп’ютера (браузер Chrome або Edge). Якщо плата вже прошита потрібною роллю, можна одразу перейти до кроку 3.'
                  : 'Plug the board into your computer with a data USB cable (Chrome or Edge). If it is already flashed with the right role, skip straight to step 3.'}
              </p>
            </div>
          </div>

          <div className="p-4 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3" style={{ backgroundColor: 'var(--bg-card-alt)', borderColor: 'var(--border-card)' }}>
            <div className="text-xs space-y-1">
              <div className="font-bold" style={{ color: 'var(--text-primary)' }}>
                {uk ? 'Обрана роль:' : 'Selected role:'}{' '}
                {role === 'hub' ? (uk ? 'Хаб' : 'Hub') : role === 'node' ? (uk ? 'Вузол біля батареї' : 'Battery node') : (uk ? 'Репітер' : 'Repeater')}
              </div>
              <div style={{ color: 'var(--text-muted)' }}>
                {uk ? 'Відкриється розділ оновлення пристроїв із вкладкою USB.' : 'Opens Device Updates on the USB flashing tab.'}
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setFlashMarkedDone(true);
                onOpenUsbFlasher(role);
              }}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer shrink-0"
            >
              <Usb className="w-4 h-4" aria-hidden="true" />
              <span>{uk ? 'Відкрити прошивку USB' : 'Open USB flasher'}</span>
            </button>
          </div>

          <label className="flex items-center gap-3 min-h-[44px] px-3 py-2 rounded-xl border cursor-pointer" style={{ borderColor: 'var(--border-card)' }}>
            <input
              type="checkbox"
              checked={flashMarkedDone}
              onChange={(e) => setFlashMarkedDone(e.target.checked)}
              className="w-5 h-5 accent-emerald-500"
            />
            <span className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
              {uk ? 'Плата вже прошита цією роллю' : 'Board is already flashed with this role'}
            </span>
          </label>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            <button
              type="button"
              onClick={() => setStep(1)}
              className="min-h-[44px] px-4 py-2 rounded-xl border text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer"
              style={{ borderColor: 'var(--border-card)', color: 'var(--text-primary)' }}
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              <span>{uk ? 'Назад' : 'Back'}</span>
            </button>
            <button
              type="button"
              onClick={() => setStep(3)}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-sm font-bold inline-flex items-center gap-2 cursor-pointer"
            >
              <span>{uk ? 'Далі: Wi-Fi / ESP-NOW' : 'Next: Wi-Fi / ESP-NOW'}</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* Step 3: Configure Wi-Fi / ESP-NOW */}
      {step === 3 && (
        <div className="space-y-4">
          <div className="jbd-card rounded-2xl p-4 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Wifi className="w-5 h-5 text-cyan-500 shrink-0" aria-hidden="true" />
              <h3 className="text-base font-bold" style={{ color: 'var(--text-primary)' }}>
                {uk ? 'Крок 3. Налаштування Wi-Fi та каналу' : 'Step 3. Wi-Fi & channel setup'}
              </h3>
              <InfoTip term="espnowChannel" />
            </div>
            <span className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
              {uk ? 'Лише Wi-Fi 2,4 ГГц' : '2.4 GHz Wi-Fi only'}
            </span>
          </div>

          <OnboardingWizard
            isDark={isDark}
            flashDone={flashMarkedDone}
            selectedRole={role}
            onSaveBoardIp={(ip) => {
              esp32WifiService.connectToEsp32(ip).catch(() => {});
            }}
          />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setStep(2)}
              className="min-h-[44px] px-4 py-2 rounded-xl border text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer"
              style={{ borderColor: 'var(--border-card)', color: 'var(--text-primary)' }}
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              <span>{uk ? 'Назад' : 'Back'}</span>
            </button>
            <button
              type="button"
              onClick={() => setStep(4)}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-sm font-bold inline-flex items-center gap-2 cursor-pointer"
            >
              <span>{uk ? 'Далі: перевірка' : 'Next: verify'}</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* Step 4: Verification */}
      {step === 4 && (
        <div className="jbd-card rounded-2xl p-4 sm:p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Radio className="w-5 h-5 text-emerald-500 shrink-0" aria-hidden="true" />
            <h3 className="text-base font-bold" style={{ color: 'var(--text-primary)' }}>
              {uk ? 'Крок 4. Перевірка підключення' : 'Step 4. Verify connection'}
            </h3>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {[
              { label: 'Wi-Fi', ok: isWifiOk, detail: isWifiOk ? (esp32WifiService.status.activeIp || 'OK') : (uk ? 'Не підключено' : 'Not connected') },
              { label: uk ? 'Хмара (MQTT)' : 'Cloud (MQTT)', ok: isMqttOk, detail: isMqttOk ? (uk ? 'Онлайн' : 'Online') : (uk ? 'Офлайн' : 'Offline') },
              { label: uk ? 'Батареї в мережі' : 'Online batteries', ok: onlineCount > 0 || isBleOk, detail: isBleOk ? 'Bluetooth' : `${onlineCount}/10` },
            ].map((chk) => (
              <div
                key={chk.label}
                className="p-4 rounded-xl border flex items-start gap-2.5"
                style={{ backgroundColor: 'var(--bg-card-alt)', borderColor: chk.ok ? 'var(--accent-emerald)' : 'var(--border-card)' }}
              >
                {chk.ok ? (
                  <CheckCircle2 className="w-5 h-5 text-emerald-500 shrink-0 mt-0.5" aria-hidden="true" />
                ) : (
                  <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" style={{ color: 'var(--text-muted)' }} aria-hidden="true" />
                )}
                <div>
                  <div className="text-xs font-bold" style={{ color: 'var(--text-primary)' }}>{chk.label}</div>
                  <div className="text-xs mt-0.5 tabular-nums" style={{ color: chk.ok ? 'var(--accent-emerald)' : 'var(--text-muted)' }}>
                    {chk.detail}
                  </div>
                </div>
              </div>
            ))}
          </div>

          {checkError && !anyConnected && (
            <ErrorHint
              error={getFriendlyError({ domain: 'wifi', rawError: checkError, lang: langManager.lang })}
              onRetry={handleRunVerify}
            />
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            <button
              type="button"
              onClick={() => setStep(3)}
              className="min-h-[44px] px-4 py-2 rounded-xl border text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer"
              style={{ borderColor: 'var(--border-card)', color: 'var(--text-primary)' }}
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              <span>{uk ? 'Назад' : 'Back'}</span>
            </button>

            <div className="flex flex-wrap items-center gap-2">
              {onOpenConnectModal && (
                <button
                  type="button"
                  onClick={onOpenConnectModal}
                  className="min-h-[44px] px-4 py-2 rounded-xl border text-sm font-bold cursor-pointer"
                  style={{ borderColor: 'var(--border-card)', color: 'var(--text-primary)' }}
                >
                  {uk ? 'Вікно підключення' : 'Open connect dialog'}
                </button>
              )}
              <button
                type="button"
                disabled={checking}
                onClick={handleRunVerify}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-bold inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
              >
                <RefreshCw className={`w-4 h-4 ${checking ? 'animate-spin' : ''}`} aria-hidden="true" />
                <span>{uk ? 'Перевірити з’єднання' : 'Check connection'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
