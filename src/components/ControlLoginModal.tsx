import React, { useEffect, useState } from 'react';
import { Lock, Eye, EyeOff, X, AlertTriangle, RefreshCw, ShieldCheck } from 'lucide-react';
import { DEFAULT_MQTT_ADMIN_USER, mqttCloudService } from '../lib/mqttCloudService';
import { langManager } from '../lib/i18n';
import { themeManager } from '../lib/themeManager';

export const ControlLoginModal: React.FC = () => {
  const [, setTick] = useState(0);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(false);
  const [showPass, setShowPass] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    const u1 = mqttCloudService.subscribe(() => setTick((t) => t + 1));
    const u2 = langManager.subscribe(() => setTick((t) => t + 1));
    const u3 = themeManager.subscribe(() => setTick((t) => t + 1));
    return () => {
      u1();
      u2();
      u3();
    };
  }, []);

  const isOpen = mqttCloudService.ctrlAuthModalOpen;

  useEffect(() => {
    if (!isOpen) return;
    const prefill = mqttCloudService.getPrefilledControlCredentials();
    setUsername(prefill.username);
    setPassword(prefill.password);
    setRemember(prefill.remember);
    setShowPass(false);
    setSubmitting(false);
    setLocalError(null);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        mqttCloudService.closeControlAuthModal();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, submitting]);

  if (!isOpen) return null;

  const uk = langManager.lang === 'uk';
  const isDark = themeManager.theme === 'dark';
  const hasPending = mqttCloudService.ctrlAuthHasPendingAction;
  const pendingLabel = mqttCloudService.ctrlAuthPendingLabel;
  const isReaderConn = mqttCloudService.connectionState === 'connected';
  const isReaderComplete = mqttCloudService.isConfigComplete();

  const cardClass = isDark
    ? 'bg-slate-900 border-slate-700 text-slate-100'
    : 'bg-white border-slate-200 text-slate-900';
  const inputClass = isDark
    ? 'bg-slate-950 border-slate-700 text-slate-100 placeholder-slate-500 focus:border-cyan-500'
    : 'bg-white border-slate-300 text-slate-900 placeholder-slate-400 focus:border-cyan-600';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    const trimmedUser = username.trim();
    if (!trimmedUser) {
      setLocalError(uk ? 'Введіть логін керування.' : 'Enter the control username.');
      return;
    }

    setSubmitting(true);
    setLocalError(null);
    const res = await mqttCloudService.connectControl(trimmedUser, password, {
      remember,
      ensureReader: true,
    });
    setSubmitting(false);

    if (!res.ok) {
      setLocalError(
        res.error || (uk ? 'Не вдалося підключити акаунт керування.' : 'Could not connect control account.')
      );
      return;
    }

    if (hasPending) {
      mqttCloudService.runPendingControlAction();
    } else {
      mqttCloudService.closeControlAuthModal();
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ctrl-login-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) {
          mqttCloudService.closeControlAuthModal();
        }
      }}
    >
      <form
        onSubmit={handleSubmit}
        className={`w-full max-w-md rounded-2xl border p-5 sm:p-6 space-y-4 shadow-2xl ${cardClass}`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-amber-500/15 text-amber-500 flex items-center justify-center shrink-0">
              <Lock className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 id="ctrl-login-title" className="text-base font-bold leading-tight">
                {uk ? 'Увійдіть як керування' : 'Sign in as control'}
              </h2>
              {pendingLabel && (
                <p className="text-xs opacity-75 truncate mt-0.5">{pendingLabel}</p>
              )}
            </div>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={() => mqttCloudService.closeControlAuthModal()}
            className="p-1.5 rounded-lg hover:bg-slate-500/15 opacity-70 hover:opacity-100 cursor-pointer disabled:opacity-40"
            aria-label={uk ? 'Закрити' : 'Close'}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs leading-relaxed opacity-85">
          {uk
            ? 'Для віддалених команд (оновлення прошивки, MOSFET, запис EEPROM) потрібен окремий акаунт MQTT з правом публікації в <префікс>/cmd.'
            : 'Remote commands (firmware updates, MOSFET switches, EEPROM writes) require a separate MQTT account with publish permission to <prefix>/cmd.'}
        </p>

        {!isReaderConn && (
          <div
            className={`rounded-xl border p-2.5 text-xs flex items-start gap-2 ${
              isReaderComplete
                ? isDark
                  ? 'bg-cyan-950/35 border-cyan-700/50 text-cyan-200'
                  : 'bg-cyan-50 border-cyan-200 text-cyan-900'
                : isDark
                ? 'bg-amber-950/35 border-amber-700/50 text-amber-200'
                : 'bg-amber-50 border-amber-200 text-amber-900'
            }`}
          >
            <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              {isReaderComplete
                ? uk
                  ? 'Читальний акаунт хмари ще не підключено — він підключиться автоматично перед виконанням команди.'
                  : 'The read-only cloud account is not connected yet — it will connect automatically first.'
                : uk
                ? 'Спочатку заповніть host, префікс і логін додатка на вкладці «Хмара (MQTT)».'
                : 'First fill in host, prefix, and app username on the "Cloud (MQTT)" tab.'}
            </span>
          </div>
        )}

        <div className="space-y-3">
          <div className="space-y-1">
            <label htmlFor="ctrl-modal-user" className="block text-xs font-semibold opacity-85">
              {uk ? 'Логін керування' : 'Control username'}
            </label>
            <input
              id="ctrl-modal-user"
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder={DEFAULT_MQTT_ADMIN_USER || 'admin_user'}
              autoComplete="username"
              autoFocus={!username}
              disabled={submitting}
              className={`w-full px-3 py-2.5 rounded-xl border text-sm font-mono outline-none ${inputClass}`}
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="ctrl-modal-pass" className="block text-xs font-semibold opacity-85">
              {uk ? 'Пароль керування' : 'Control password'}
            </label>
            <div className="relative">
              <input
                id="ctrl-modal-pass"
                type={showPass ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={uk ? 'Пароль керування' : 'Control password'}
                autoComplete="current-password"
                autoFocus={Boolean(username)}
                disabled={submitting}
                className={`w-full px-3 py-2.5 pr-10 rounded-xl border text-sm font-mono outline-none ${inputClass}`}
              />
              <button
                type="button"
                onClick={() => setShowPass((v) => !v)}
                className="absolute right-3 top-3 opacity-60 hover:opacity-100 cursor-pointer"
                aria-label={uk ? 'Показати пароль' : 'Toggle password'}
              >
                {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <label className="flex items-start gap-2.5 cursor-pointer select-none pt-0.5">
            <input
              type="checkbox"
              checked={remember}
              onChange={(e) => setRemember(e.target.checked)}
              disabled={submitting}
              className="w-4 h-4 mt-0.5 accent-amber-500 shrink-0"
            />
            <span className="space-y-1 text-xs leading-snug">
              <span className="block font-semibold">
                {uk ? 'Запам’ятати на цьому пристрої' : 'Remember on this device'}
              </span>
              <span className="block text-[11px] opacity-75">
                {uk
                  ? 'Пароль зберігатиметься в браузері цього пристрою. Вмикайте лише на власному телефоні'
                  : "The password will be stored in this device's browser. Enable only on your own phone"}
              </span>
            </span>
          </label>
        </div>

        {(localError || mqttCloudService.ctrlError) && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 text-rose-400 p-2.5 text-xs flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{localError || mqttCloudService.ctrlError}</span>
          </div>
        )}

        <div className="flex items-center justify-end gap-2.5 pt-1">
          <button
            type="button"
            disabled={submitting}
            onClick={() => mqttCloudService.closeControlAuthModal()}
            className="min-h-[42px] px-4 py-2 rounded-xl border border-slate-500/40 text-xs font-semibold hover:bg-slate-500/10 cursor-pointer disabled:opacity-40"
          >
            {uk ? 'Скасувати' : 'Cancel'}
          </button>
          <button
            type="submit"
            disabled={submitting || !username.trim() || !isReaderComplete}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 disabled:opacity-45 disabled:cursor-not-allowed text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            {submitting && <RefreshCw className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
            <span>
              {submitting
                ? uk
                  ? 'Підключення...'
                  : 'Connecting...'
                : hasPending
                ? uk
                  ? 'Підключити та виконати'
                  : 'Connect and execute'
                : uk
                ? 'Підключити'
                : 'Connect'}
            </span>
          </button>
        </div>
      </form>
    </div>
  );
};
