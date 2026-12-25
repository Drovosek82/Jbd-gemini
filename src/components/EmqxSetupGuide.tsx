import React, { useState, useEffect } from 'react';
import {
  BookOpen,
  ChevronDown,
  ChevronRight,
  Copy,
  Check,
  ExternalLink,
} from 'lucide-react';
import { langManager } from '../lib/i18n';

interface EmqxSetupGuideProps {
  isDark: boolean;
  defaultOpen?: boolean;
  compact?: boolean;
}

const TopicCopyChip: React.FC<{ topic: string; isDark: boolean }> = ({ topic, isDark }) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(topic);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Fallback for restricted clipboard contexts
      const el = document.createElement('textarea');
      el.value = topic;
      el.style.position = 'fixed';
      el.style.opacity = '0';
      document.body.appendChild(el);
      el.select();
      try {
        document.execCommand('copy');
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      } catch {
        // ignore
      }
      document.body.removeChild(el);
    }
  };

  return (
    <span className="inline-flex items-center gap-1 align-middle mx-0.5">
      <code
        className={`px-1.5 py-0.5 rounded font-mono text-[11px] font-semibold border ${
          isDark
            ? 'bg-slate-900 border-slate-700 text-cyan-300'
            : 'bg-slate-100 border-slate-300 text-cyan-800'
        }`}
      >
        {topic}
      </code>
      <button
        type="button"
        onClick={handleCopy}
        title={`Copy ${topic}`}
        className={`inline-flex items-center justify-center w-5 h-5 rounded border transition-colors cursor-pointer ${
          copied
            ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-400'
            : isDark
            ? 'border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-300'
            : 'border-slate-300 bg-white hover:bg-slate-100 text-slate-600'
        }`}
      >
        {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
      </button>
    </span>
  );
};

export const EmqxSetupGuide: React.FC<EmqxSetupGuideProps> = ({
  isDark,
  defaultOpen = false,
  compact = false,
}) => {
  const [open, setOpen] = useState(defaultOpen);
  const [, setTick] = useState(0);

  useEffect(() => {
    return langManager.subscribe(() => setTick((t) => t + 1));
  }, []);

  const uk = langManager.lang === 'uk';

  const containerClass = isDark
    ? 'bg-slate-950/70 border-slate-700/70 text-slate-200'
    : 'bg-slate-50 border-slate-200 text-slate-800';
  const stepCardClass = isDark
    ? 'bg-slate-900/70 border-slate-800'
    : 'bg-white border-slate-200';
  const mutedClass = isDark ? 'text-slate-300' : 'text-slate-600';

  return (
    <div className={`rounded-xl border overflow-hidden ${containerClass}`}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`w-full px-4 py-3 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ${
          isDark ? 'hover:bg-slate-900/80' : 'hover:bg-slate-100/80'
        }`}
      >
        <span className={`flex items-center gap-2 font-bold ${compact ? 'text-xs sm:text-sm' : 'text-sm'}`}>
          <BookOpen className="w-4 h-4 text-cyan-500 shrink-0" />
          <span>
            {uk
              ? 'Немає свого MQTT-брокера? Інструкція створення безкоштовного сервера за 5 хвилин'
              : 'No MQTT broker yet? 5-minute free EMQX Cloud setup guide'}
          </span>
        </span>
        {open ? (
          <ChevronDown className="w-4 h-4 text-cyan-500 shrink-0" />
        ) : (
          <ChevronRight className="w-4 h-4 text-cyan-500 shrink-0" />
        )}
      </button>

      {open && (
        <div
          className={`px-4 pb-4 pt-2 border-t space-y-2.5 text-xs leading-relaxed ${
            isDark ? 'border-slate-800' : 'border-slate-200'
          }`}
        >
          {/* Step 1 */}
          <div className={`rounded-lg border p-3 space-y-1 ${stepCardClass}`}>
            <p className="font-bold">
              {uk ? '1. Реєстрація та безкоштовний кластер' : '1. Registration & free cluster'}
            </p>
            <ul className={`list-disc pl-4 space-y-1 ${mutedClass}`}>
              <li>
                {uk ? 'Перейдіть на сайт ' : 'Go to '}
                <a
                  href="https://www.emqx.com/en/cloud"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 underline font-semibold text-cyan-500 hover:text-cyan-400"
                >
                  EMQX Cloud
                  <ExternalLink className="w-3 h-3" />
                </a>
                {uk
                  ? ', зареєструйтесь та натисніть «New Deployment».'
                  : ', sign up, and click "New Deployment".'}
              </li>
              <li>
                {uk ? (
                  <>
                    Оберіть тариф <b>Serverless</b> (переконайтеся, що встановлено{' '}
                    <b>Spend Limit: $0</b>), регіон <b>Europe</b> і натисніть <b>Deploy</b>.
                  </>
                ) : (
                  <>
                    Select <b>Serverless</b> (make sure <b>Spend Limit: $0</b> is set), region{' '}
                    <b>Europe</b>, and click <b>Deploy</b>.
                  </>
                )}
              </li>
            </ul>
          </div>

          {/* Step 2 */}
          <div className={`rounded-lg border p-3 space-y-1 ${stepCardClass}`}>
            <p className="font-bold">
              {uk ? '2. Отримання адреси сервера (Host)' : '2. Get the broker Host'}
            </p>
            <p className={mutedClass}>
              {uk ? (
                <>
                  Відкрийте створене розгортання (<b>Deployment Overview</b>) і скопіюйте значення{' '}
                  <b>Address</b> (без <code className="font-mono">https://</code> або{' '}
                  <code className="font-mono">mqtt://</code>). Вставте його у поле <b>Host</b> у
                  формі нижче.
                </>
              ) : (
                <>
                  Open your deployment (<b>Deployment Overview</b>) and copy <b>Address</b>{' '}
                  (without <code className="font-mono">https://</code> or{' '}
                  <code className="font-mono">mqtt://</code>). Paste it into the <b>Host</b> field.
                </>
              )}
            </p>
          </div>

          {/* Step 3 */}
          <div className={`rounded-lg border p-3 space-y-1 ${stepCardClass}`}>
            <p className="font-bold">
              {uk ? '3. Створення 3 облікових записів' : '3. Create 3 user accounts'}
            </p>
            <p className={mutedClass}>
              {uk ? (
                <>
                  У лівому меню кластера перейдіть у <b>Access Control → Authentication</b> (+ Add) і
                  створіть 3 користувачів із різними надійними паролями:
                </>
              ) : (
                <>
                  In the cluster sidebar, open <b>Access Control → Authentication</b> (+ Add) and
                  create 3 users with different strong passwords:
                </>
              )}
            </p>
            <ul className={`list-disc pl-4 space-y-1 ${mutedClass}`}>
              <li>
                <code className="font-mono font-semibold">hub_user</code> —{' '}
                {uk ? 'для самої плати ESP32 (порт ' : 'for the ESP32 board (port '}
                <code className="font-mono">8883</code>).
              </li>
              <li>
                <code className="font-mono font-semibold">viewer_user</code> —{' '}
                {uk ? 'для перегляду в браузері (порт ' : 'for browser monitoring (port '}
                <code className="font-mono">8084</code>).
              </li>
              <li>
                <code className="font-mono font-semibold">admin_user</code> —{' '}
                {uk
                  ? 'для команд керування MOSFET/EEPROM (порт '
                  : 'for MOSFET/EEPROM control commands (port '}
                <code className="font-mono">8084</code>
                {uk ? ', не зберігається в браузері).' : ', never stored in the browser).'}
              </li>
            </ul>
          </div>

          {/* Step 4 */}
          <div className={`rounded-lg border p-3 space-y-1.5 ${stepCardClass}`}>
            <p className="font-bold">
              {uk ? '4. Налаштування прав доступу (Authorization / ACL)' : '4. Configure Authorization / ACL'}
            </p>
            <p className={mutedClass}>
              {uk ? (
                <>
                  У лівому меню відкрийте <b>Access Control → Authorization</b>:
                </>
              ) : (
                <>
                  In the sidebar, open <b>Access Control → Authorization</b>:
                </>
              )}
            </p>
            <div className={`space-y-1.5 ${mutedClass}`}>
              <p>
                {uk ? '• Спочатку у вкладці ' : '• First, in the '}
                <b>Username</b> (+ Add){' '}
                {uk ? 'додайте 4 дозволи:' : 'tab, add 4 allow rules:'}
              </p>
              <ul className="space-y-1.5 pl-4">
                <li>
                  <code className="font-mono font-semibold">hub_user</code>: Topic{' '}
                  <TopicCopyChip topic="jbd/#" isDark={isDark} /> → Action{' '}
                  <code className="font-mono font-semibold">Publish</code> → Permission{' '}
                  <code className="font-mono font-semibold text-emerald-400">Allow</code>
                </li>
                <li>
                  <code className="font-mono font-semibold">hub_user</code>: Topic{' '}
                  <TopicCopyChip topic="jbd/+/hubs/+/cmd" isDark={isDark} /> → Action{' '}
                  <code className="font-mono font-semibold">Subscribe</code> → Permission{' '}
                  <code className="font-mono font-semibold text-emerald-400">Allow</code>
                </li>
                <li>
                  <code className="font-mono font-semibold">viewer_user</code>: Topic{' '}
                  <TopicCopyChip topic="jbd/#" isDark={isDark} /> → Action{' '}
                  <code className="font-mono font-semibold">Subscribe</code> → Permission{' '}
                  <code className="font-mono font-semibold text-emerald-400">Allow</code>
                </li>
                <li>
                  <code className="font-mono font-semibold">admin_user</code>: Topic{' '}
                  <TopicCopyChip topic="jbd/+/hubs/+/cmd" isDark={isDark} /> → Action{' '}
                  <code className="font-mono font-semibold">Publish</code> → Permission{' '}
                  <code className="font-mono font-semibold text-emerald-400">Allow</code>
                </li>
              </ul>
              <p>
                {uk ? '• Нижче у вкладці ' : '• Below them, in the '}
                <b>All Users</b> (+ Add){' '}
                {uk ? 'додайте заборону за замовчуванням: ' : 'tab, add the default deny rule: '}
                Topic <TopicCopyChip topic="#" isDark={isDark} /> → Action{' '}
                <code className="font-mono font-semibold">All</code> → Permission{' '}
                <code className="font-mono font-semibold text-rose-400">Deny</code>.
              </p>
              <p className="text-[11px] opacity-80">
                {uk
                  ? 'Важливо: якщо ви змінюєте префікс теми (перший сегмент перед «/»), замініть jbd у всіх правилах вище на свій префікс.'
                  : 'Note: if you change the topic prefix (the first segment before "/"), replace jbd in all rules above with your custom prefix.'}
              </p>
            </div>
          </div>

          {/* Step 5 */}
          <div className={`rounded-lg border p-3 space-y-1 ${stepCardClass}`}>
            <p className="font-bold">
              {uk ? '5. Заповнення форми та перевірка' : '5. Fill in the form & test'}
            </p>
            <p className={mutedClass}>
              {uk
                ? 'Впишіть створені паролі у форму нижче та натисніть перевірку підключення, перш ніж переходити до прошивки плати.'
                : 'Enter the created passwords in the form below and test the connection before flashing the board.'}
            </p>
          </div>
        </div>
      )}
    </div>
  );
};
