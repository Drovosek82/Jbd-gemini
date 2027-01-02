import React, { useState, useRef, useEffect } from 'react';
import { Info, X } from 'lucide-react';
import { langManager } from '../lib/i18n';
import { themeManager } from '../lib/themeManager';

export type GlossaryKey =
  | 'soc'
  | 'cellCharge'
  | 'deltaV'
  | 'balance'
  | 'eeprom'
  | 'espnowChannel'
  | 'mqtt'
  | 'mosfet'
  | 'bms';

const GLOSSARY: Record<'uk' | 'en', Record<GlossaryKey, { title: string; body: string }>> = {
  uk: {
    soc: {
      title: 'SOC (рівень заряду)',
      body: 'Показує, скільки енергії залишилося в батареї у відсотках від її повної ємності (0% — розряджена, 100% — повна).',
    },
    cellCharge: {
      title: 'Заряд комірки vs Дельта',
      body: '«Заряд комірки» показує рівень кожної комірки виключно за таблицею напруг із EEPROM BMS (крива SoC). «Дельта» (ΔV) — це різниця між найвищою і найнижчою коміркою, яка відображає балансування.',
    },
    deltaV: {
      title: 'ΔV (різниця комірок)',
      body: 'Різниця між найвищою та найнижчою напругою серед окремих комірок батареї. Чим вона менша (до 15–30 мВ), тим краще збалансована батарея.',
    },
    balance: {
      title: 'Баланс комірок',
      body: 'Автоматичне вирівнювання заряду між усіма комірками, щоб жодна не перезаряджалася і не обмежувала ємність усієї батареї.',
    },
    eeprom: {
      title: 'EEPROM (пам’ять налаштувань)',
      body: 'Внутрішня постійна пам’ять плати керування батареєю (BMS), де зберігаються захисні пороги та ємність. Невірні значення можуть заблокувати або пошкодити батарею.',
    },
    espnowChannel: {
      title: 'Канал ESP-NOW',
      body: 'Радіоканал, на якому хаб, вузли та репітери передають дані між собою без роутера. Усі пристрої однієї системи мають працювати на однаковому каналі.',
    },
    mqtt: {
      title: 'MQTT (хмарний зв’язок)',
      body: 'Захищений спосіб передавати дані з хаба через інтернет, щоб бачити стан батарей з будь-якого місця, навіть поза домашнім Wi-Fi.',
    },
    mosfet: {
      title: 'Ключі заряду/розряду',
      body: 'Електронні вимикачі всередині батареї, які окремо дозволяють або блокують заряджання та живлення інвертора чи приладів.',
    },
    bms: {
      title: 'Керування батареєю (BMS)',
      body: 'Електронна плата всередині акумулятора, яка стежить за напругою, температурою і струмом та захищає батарею від перевантаження.',
    },
  },
  en: {
    soc: {
      title: 'SOC (state of charge)',
      body: 'Shows how much energy remains in the battery as a percentage of full capacity (0% empty, 100% full).',
    },
    cellCharge: {
      title: 'Cell charge vs Delta',
      body: '"Cell charge" maps each cell strictly against the SoC voltage curve stored in BMS EEPROM. "Delta" (ΔV) is the spread between highest and lowest cells, showing balance health.',
    },
    deltaV: {
      title: 'ΔV (cell voltage spread)',
      body: 'The difference between the highest and lowest cell voltages. Lower values (under 15–30 mV) mean the battery is well balanced.',
    },
    balance: {
      title: 'Cell balancing',
      body: 'Automatically evens out the charge across all cells so none overcharges or limits the total usable capacity.',
    },
    eeprom: {
      title: 'EEPROM (settings memory)',
      body: 'Permanent memory inside the battery controller (BMS) storing protection limits and capacity. Wrong values can lock or damage the battery.',
    },
    espnowChannel: {
      title: 'ESP-NOW channel',
      body: 'The radio channel used by Hub, Nodes, and Repeaters to talk directly without a router. All devices in one system must use the same channel.',
    },
    mqtt: {
      title: 'MQTT (cloud link)',
      body: 'A secure internet link that lets you monitor your batteries from anywhere, even when you are away from home Wi-Fi.',
    },
    mosfet: {
      title: 'Charge / discharge switches',
      body: 'Electronic switches inside the battery that separately allow or stop charging and power going to your inverter or appliances.',
    },
    bms: {
      title: 'Battery management (BMS)',
      body: 'The electronic board inside the battery pack that tracks voltage, temperature, and current and protects it from faults.',
    },
  },
};

interface InfoTipProps {
  term?: GlossaryKey;
  title?: string;
  body?: string;
  className?: string;
}

export const InfoTip: React.FC<InfoTipProps> = ({ term, title, body, className = '' }) => {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onClick = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onClick);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onClick);
    };
  }, [open]);

  const lang = langManager.lang;
  const isDark = themeManager.theme === 'dark';
  const entry = term ? GLOSSARY[lang][term] : null;
  const displayTitle = title || entry?.title || '';
  const displayBody = body || entry?.body || '';

  return (
    <span ref={wrapRef} className={`relative inline-flex items-center align-middle ${className}`}>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        aria-label={lang === 'uk' ? `Пояснення: ${displayTitle}` : `Explain: ${displayTitle}`}
        aria-expanded={open}
        className="inline-flex items-center justify-center min-w-[28px] min-h-[28px] p-1 -m-1 rounded-full transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500"
        style={{ color: open ? 'var(--accent-cyan)' : 'var(--text-muted)' }}
      >
        <Info className="w-4 h-4 shrink-0" />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label={displayTitle}
          onClick={(e) => e.stopPropagation()}
          className={`fixed sm:absolute z-50 left-4 right-4 bottom-20 sm:bottom-auto sm:left-1/2 sm:-translate-x-1/2 sm:top-full sm:mt-2 sm:w-72 rounded-2xl border p-3.5 shadow-xl text-left ${
            isDark
              ? 'bg-slate-900 border-slate-700 text-slate-100'
              : 'bg-white border-slate-300 text-slate-900'
          }`}
        >
          <div className="flex items-start justify-between gap-2 mb-1">
            <span className="text-xs font-bold leading-snug">{displayTitle}</span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label={lang === 'uk' ? 'Закрити підказку' : 'Close tip'}
              className="p-1 -m-1 rounded-lg hover:bg-slate-500/15 cursor-pointer shrink-0 min-w-[32px] min-h-[32px] flex items-center justify-center"
              style={{ color: 'var(--text-muted)' }}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <p className="text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
            {displayBody}
          </p>
        </div>
      )}
    </span>
  );
};
