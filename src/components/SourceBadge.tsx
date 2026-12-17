import React from 'react';
import { EnergySourceKind } from '../lib/useEnergySource';
import { langManager, translations } from '../lib/i18n';

interface SourceBadgeProps {
  kind: EnergySourceKind;
  onClick?: () => void;
}

export const SourceBadge: React.FC<SourceBadgeProps> = ({ kind, onClick }) => {
  const t = translations[langManager.lang].fleetHome.sources;

  const config: Record<
    EnergySourceKind,
    { label: string; dotColor: string; bg: string; border: string; text: string }
  > = {
    wifi: {
      label: t.localWifi,
      dotColor: 'var(--accent-emerald)',
      bg: 'rgba(52, 211, 153, 0.10)',
      border: 'rgba(52, 211, 153, 0.35)',
      text: 'var(--accent-emerald)',
    },
    mqtt_online: {
      label: t.cloudMqtt,
      dotColor: 'var(--accent-emerald)',
      bg: 'rgba(52, 211, 153, 0.10)',
      border: 'rgba(52, 211, 153, 0.35)',
      text: 'var(--accent-emerald)',
    },
    mqtt_offline: {
      label: t.cloudOffline,
      dotColor: 'var(--accent-amber)',
      bg: 'rgba(251, 191, 36, 0.10)',
      border: 'rgba(251, 191, 36, 0.35)',
      text: 'var(--accent-amber)',
    },
    ble: {
      label: t.ble,
      dotColor: 'var(--accent-cyan)',
      bg: 'rgba(34, 211, 238, 0.10)',
      border: 'rgba(34, 211, 238, 0.35)',
      text: 'var(--accent-cyan)',
    },
    demo: {
      label: t.demo,
      dotColor: 'var(--accent-amber)',
      bg: 'rgba(251, 191, 36, 0.12)',
      border: 'rgba(251, 191, 36, 0.40)',
      text: 'var(--accent-amber)',
    },
    offline: {
      label: t.offline,
      dotColor: 'var(--text-muted)',
      bg: 'rgba(141, 162, 189, 0.08)',
      border: 'var(--border-card)',
      text: 'var(--text-muted)',
    },
  };

  const c = config[kind];

  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border transition-opacity hover:opacity-90 cursor-pointer shrink-0"
      style={{
        backgroundColor: c.bg,
        borderColor: c.border,
        color: c.text,
      }}
    >
      <span
        className="w-2 h-2 rounded-full shrink-0"
        style={{ backgroundColor: c.dotColor }}
      />
      <span>{c.label}</span>
    </button>
  );
};
